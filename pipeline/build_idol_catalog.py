"""IDOLFLIX unified 4-group catalog assembler, playlist/fancam/photo integrator, pruner, and offline validator."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import sys
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Optional

from PIL import Image

_REPO_ROOT = str(Path(__file__).resolve().parent.parent)
if _REPO_ROOT not in sys.path:
    sys.path.insert(0, _REPO_ROOT)

from pipeline import refresh_latest as _refresh_latest_mod
from pipeline.enrich_photo_popularity import enrich_all_photo_galleries
from pipeline.groups import build_all_group_bundles
from pipeline.groups.base import GroupBundle
from pipeline.groups.members_data import build_member_detail_profiles
from pipeline.hydrate_playlists_and_archive import SERIES_OFFICIAL_PLAYLIST_BY_ID
from pipeline.models import (
    ACTIVE_GROUP_IDS,
    BANNED_GROUP_RE,
    CATEGORY_META_LIST,
    LECTURING_COPY_RE,
     YOUTUBE_VIDEO_ID_RE,
    ArchiveVideoItem,
    CoverageReport,
    GlossaryEntry,
    GroupArchive,
    GroupCatalog,
    GroupFancams,
    GroupId,
    GroupLiveFeed,
    GroupMeta,
    GroupPhotos,
    GroupRoadmap,
    HubIndex,
    HubThemedRail,
    HubVideoUnit,
    IdolEra,
    MemberDetailProfile,
    PhotoItem,
    SearchIndexEntry,
    SelfVarietySeries,
    SyncMeta,
    assert_no_banned_group,
    assert_no_lecturing_copy,
)
from pipeline.photo_taxonomy import (
    GROUP_MEMBERS,
    MEMBER_DISPLAY_KO,
    REAL_PHOTO_TYPES,
    is_youtube_still_url,
    validate_gallery_payload,
)
from pipeline.refresh_latest import (
    build_group_archive_fancams_live,
    seed_caches_from_committed_data,
)

ROOT_DIR = Path(__file__).resolve().parent.parent
DEFAULT_DATA_DIR = ROOT_DIR / "data"
DEFAULT_WEB_PUBLIC_DATA_DIR = ROOT_DIR / "web" / "public" / "data"
DEFAULT_WEB_PUBLIC_DIR = ROOT_DIR / "web" / "public"

MAX_TIER1_BYTES = 450_000
MAX_PHOTOS_PREVIEW_BYTES = 40_000
PHOTOS_PREVIEW_TARGET_COUNT = 36
_KST = timezone(timedelta(hours=9))

GROUP_FILENAMES: tuple[str, ...] = (
    "catalog.json",
    "eras.json",
    "roadmap.json",
    "lore_glossary.json",
    "members.json",
    "fancams.json",
    "photos.json",
    "live_feed.json",
    "archive.json",
    "coverage_report.json",
)

OBSOLETE_TOP_LEVEL_JSONS: tuple[str, ...] = (
    "relationships.json",
    "unified_coverage.json",
    "glossary_index.json",
)

_PHOTO_TYPE_LABEL_KO: dict[str, str] = {
    "official_concept": "공식 콘셉트",
    "editorial_magazine": "화보 · 매거진",
    "event_press": "행사 · 포토콜",
    "stage_photo": "무대 · 콘서트",
    "album_goods": "앨범 · 공식 아트워크",
}


def _write_json_atomic(path: Path, payload: Any, *, compact: bool = False) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f"{path.name}.{os.getpid()}.tmp")
    if compact:
        text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    else:
        text = json.dumps(payload, ensure_ascii=False, indent=2)
    tmp.write_text(text, encoding="utf-8")
    os.replace(tmp, path)


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        while True:
            chunk = f.read(65536)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


def _sanitize_lecturing_text(text: str) -> str:
    """Keep official '입덕직캠' untouched while scrubbing banned onboarding/lecturing phrases."""
    s = str(text or "").strip()
    if not s:
        return s
    scrubbed_probe = s.replace("입덕직캠", "")
    if not LECTURING_COPY_RE.search(scrubbed_probe):
        return s
    placeholder = "__OFFICIAL_IPDUK_FANCAM__"
    out = s.replace("입덕직캠", placeholder)
    out = re.sub(r"입덕", "아카이브", out)
    out = re.sub(r"입문", "핵심", out)
    out = re.sub(r"정주행", "모아보기", out)
    out = re.sub(r"권장", "추천", out)
    out = re.sub(r"맛보기", "하이라이트", out)
    out = re.sub(r"어디에\s*뭐가\s*있나요", "아카이브 구성", out)
    out = re.sub(r"읽는\s*법", "포인트", out)
    out = re.sub(r"(?:시작해|확인해|느껴|들어|만나|찾아)\s*보세요", "감상", out)
    return out.replace(placeholder, "입덕직캠").strip()


def _prune_tree_legacy_files(tree_dir: Path) -> None:
    """Remove obsolete top-level files and any non-active group subdirectories cleanly."""
    for fname in OBSOLETE_TOP_LEVEL_JSONS:
        fp = tree_dir / fname
        if fp.exists():
            fp.unlink()
    groups_dir = tree_dir / "groups"
    if groups_dir.exists():
        active_set = set(ACTIVE_GROUP_IDS)
        for sub in list(groups_dir.iterdir()):
            if sub.is_dir() and sub.name not in active_set:
                shutil.rmtree(sub)


def _mirror_data_tree(src_dir: Path, dst_dir: Path) -> None:
    _prune_tree_legacy_files(dst_dir)
    src_files = sorted(p.relative_to(src_dir) for p in src_dir.rglob("*.json"))
    src_rel_set = set(src_files)

    for rel in src_files:
        src_fp = src_dir / rel
        dst_fp = dst_dir / rel
        dst_fp.parent.mkdir(parents=True, exist_ok=True)
        if not dst_fp.exists() or _sha256_file(src_fp) != _sha256_file(dst_fp):
            shutil.copy2(src_fp, dst_fp)

    if dst_dir.exists():
        for existing in list(dst_dir.rglob("*.json")):
            rel = existing.relative_to(dst_dir)
            if rel not in src_rel_set:
                existing.unlink()


def _load_group_photos(data_dir: Path, gid: GroupId) -> GroupPhotos:
    fp = data_dir / "groups" / gid / "photos.json"
    if not fp.exists():
        return GroupPhotos(group_id=gid, total_count=0, items=[])
    raw = json.loads(fp.read_text(encoding="utf-8"))
    gp = GroupPhotos.model_validate(raw)
    if gid == "ive":
        fixed_items = []
        for it in gp.items:
            if it.era_id == "revive_looks":
                is_lck = (
                    "looks can kill" in f"{it.title_ko} {it.caption_ko}".lower()
                    or it.date_label >= "2026-10"
                )
                fixed_items.append(it.model_copy(update={"era_id": "looks_can_kill" if is_lck else "revive_plus"}))
            else:
                fixed_items.append(it)
        gp = gp.model_copy(update={"items": fixed_items})
    return gp


def _load_group_gallery_raw(data_dir: Path, gid: GroupId) -> Optional[dict[str, Any]]:
    fp = data_dir / "groups" / gid / "photos_gallery.json"
    if not fp.exists():
        return None
    try:
        raw = json.loads(fp.read_text(encoding="utf-8"))
        if isinstance(raw, dict) and isinstance(raw.get("items"), list):
            return raw
    except (OSError, json.JSONDecodeError):
        pass
    return None


def _truncate_140(text: str) -> str:
    s = str(text or "").strip()
    if len(s) <= 140:
        return s
    return s[:137].rstrip() + "..."


def _video_to_hub_unit(v: Any, meta: GroupMeta) -> HubVideoUnit:
    return HubVideoUnit(
        id=v.video_id,
        video_id=v.video_id,
        group_id=meta.group_id,
        agency_id=meta.agency_id,
        generation=meta.generation,
        era_id=v.era_id,
        category=v.category,
        program_tag=v.program_tag,
        availability=v.availability,
        title_ko=v.title_ko,
        summary_ko=_truncate_140(v.summary_ko),
        stanning_hook_ko=v.stanning_hook_ko,
        channel_name=v.channel_name,
        published_at=v.published_at,
        duration_sec=v.duration_sec,
        view_count=v.view_count,
        featured_members=v.featured_members,
        series_title_ko=v.series_title_ko,
        thumbnail_url=v.thumbnail_url,
        hq_thumbnail_url=v.hq_thumbnail_url,
        is_recommended_entry=v.is_recommended_entry,
    )


def _enrich_self_variety_series(
    gid: GroupId,
    series_list: list[SelfVarietySeries],
    catalog_videos: list[Any],
    archive_items: list[ArchiveVideoItem],
    out_dir: Path,
) -> list[SelfVarietySeries]:
    """
    Auto-enrich `SelfVarietySeries` with verified official `PL...` playlist IDs and full
    chronological `episode_video_ids` from `pipeline/.cache/youtube_playlists/{gid}.json`
    (falling back cleanly to committed `catalog.json` + `SERIES_OFFICIAL_PLAYLIST_BY_ID` on clean CI runners).
    """
    pl_cache_path = _refresh_latest_mod.PLAYLIST_CACHE_DIR / f"{gid}.json"
    pl_series_map: dict[str, dict[str, Any]] = {}
    if pl_cache_path.exists():
        try:
            pl_raw = json.loads(pl_cache_path.read_text(encoding="utf-8"))
            if isinstance(pl_raw, dict) and isinstance(pl_raw.get("series"), dict):
                pl_series_map = pl_raw["series"]
        except (OSError, json.JSONDecodeError):
            pass

    committed_series_map: dict[str, dict[str, Any]] = {}
    committed_cat_fp = out_dir / "groups" / gid / "catalog.json"
    if committed_cat_fp.exists():
        try:
            c_raw = json.loads(committed_cat_fp.read_text(encoding="utf-8"))
            for row in (c_raw.get("self_variety_series") or []) if isinstance(c_raw, dict) else []:
                if isinstance(row, dict) and row.get("series_id"):
                    committed_series_map[str(row["series_id"])] = row
        except (OSError, json.JSONDecodeError):
            pass

    pub_by_vid: dict[str, str] = {}
    valid_vids: set[str] = set()
    for av in archive_items:
        valid_vids.add(av.video_id)
        if av.published_at:
            pub_by_vid[av.video_id] = av.published_at
    for cv in catalog_videos:
        valid_vids.add(cv.video_id)
        if cv.published_at:
            pub_by_vid[cv.video_id] = cv.published_at

    enriched: list[SelfVarietySeries] = []
    for ser in series_list:
        sid = ser.series_id
        cached_info = pl_series_map.get(sid) or {}
        comm_info = committed_series_map.get(sid) or {}

        pl_id = (
            cached_info.get("official_playlist_id")
            or ser.official_playlist_id
            or comm_info.get("official_playlist_id")
            or SERIES_OFFICIAL_PLAYLIST_BY_ID.get(sid)
        )

        combined_ids: list[str] = []
        seen: set[str] = set()
        for src_ids in (
            cached_info.get("episode_video_ids") or [],
            comm_info.get("episode_video_ids") or [],
            ser.episode_video_ids,
        ):
            for raw_vid in src_ids:
                vid = str(raw_vid).strip()
                if YOUTUBE_VIDEO_ID_RE.match(vid) and vid in valid_vids and vid not in seen:
                    seen.add(vid)
                    combined_ids.append(vid)

        if not combined_ids:
            combined_ids = list(ser.episode_video_ids)

        # Sort episodes chronologically oldest -> newest (EP.1 .. EP.N), preserving relative order on ties
        idx_lookup = {vid: i for i, vid in enumerate(combined_ids)}
        combined_ids.sort(key=lambda vid: (pub_by_vid.get(vid) or "9999-99-99", idx_lookup[vid]))

        starter = ser.starter_video_id if ser.starter_video_id in combined_ids else combined_ids[0]
        enriched.append(
            ser.model_copy(
                update={
                    "official_playlist_id": pl_id,
                    "starter_video_id": starter,
                    "episode_video_ids": combined_ids,
                }
            )
        )
    return enriched


def _gallery_item_to_photo_item(gid: GroupId, it: dict[str, Any]) -> PhotoItem:
    full_url = str(it.get("full_url") or "").strip()
    thumb_url = str(it.get("thumb_url") or full_url).strip()
    scope = str(it.get("shot_scope") or "")
    ptype = str(it.get("photo_type") or "")
    if ptype == "album_goods":
        kind = "lightstick" if "lightstick" in full_url.lower() else "album"
    elif scope == "group":
        kind = "group"
    else:
        kind = "member"

    date_str = str(it.get("date") or "2026-01-01").strip()[:10]
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", date_str):
        date_str = "2026-01-01"

    ext = Path(full_url.split("?")[0]).suffix.lower()
    if ext not in (".jpg", ".jpeg", ".png", ".webp"):
        ext = ".jpg"

    source_name = str(it.get("source_name") or "Official Concept").strip()
    raw_source_url = str(it.get("source_url") or "").strip()
    if len(raw_source_url) < 8:
        raw_source_url = (
            full_url
            if full_url.startswith("http")
            else f"https://pollmap.github.io/idol-flix/{full_url.lstrip('/')}"
        )

    title_clean = _sanitize_lecturing_text(str(it.get("title_ko") or f"{gid.upper()} Official Photo"))
    caption_clean = _sanitize_lecturing_text(
        str(it.get("caption_ko") or f"{source_name} · {date_str}")
    )

    return PhotoItem(
        photo_id=str(it["id"]),
        group_id=gid,
        kind=kind,  # type: ignore[arg-type]
        member_ids=[str(m) for m in (it.get("member_ids") or [])],
        era_id=it.get("era_id"),
        title_ko=title_clean,
        caption_ko=caption_clean,
        date_label=date_str,
        width=max(200, int(it.get("width") or 1200)),
        height=max(200, int(it.get("height") or 1500)),
        src=full_url,
        thumb_src=thumb_url,
        download_filename=f"{gid}_{it['id']}{ext}",
        source_name=source_name,
        source_url=raw_source_url,
        license=str(it.get("license") or "Official Promotional / Editorial"),
    )


def _compact_preview_item(gid: GroupId, it: dict[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {
        "id": str(it["id"]),
        "group_id": gid,
        "member_ids": list(it.get("member_ids") or []),
        "shot_scope": it.get("shot_scope") or "group",
        "photo_type": it.get("photo_type") or "official_concept",
        "category": it.get("category") or "official_concept",
        "title_ko": _sanitize_lecturing_text(str(it.get("title_ko") or "")),
        "date": str(it.get("date") or "2026-01-01")[:10],
        "width": int(it.get("width") or 1200),
        "height": int(it.get("height") or 1500),
        "aspect": it.get("aspect") or "portrait",
        "thumb_url": str(it.get("thumb_url") or it.get("full_url") or ""),
        "full_url": str(it.get("full_url") or ""),
        "source_name": str(it.get("source_name") or "Official"),
        "cors_download": bool(it.get("cors_download", True)),
    }
    if it.get("era_id"):
        out["era_id"] = it["era_id"]
    if it.get("concept_tag"):
        out["concept_tag"] = _sanitize_lecturing_text(str(it["concept_tag"]))
    if it.get("popularity_score") is not None:
        out["popularity_score"] = int(it["popularity_score"])
    return out


def _build_photos_preview_payload(
    gid: GroupId,
    gallery_raw: Optional[dict[str, Any]],
    fallback_photos: GroupPhotos,
    eras: list[IdolEra],
    now_iso: str,
) -> tuple[dict[str, Any], list[dict[str, Any]], dict[str, Any]]:
    """
    Build `< 40 KB` `photos_preview.json` (top 36 diverse real photos across official_concept /
    editorial_magazine, all members, all eras, and unit shots) plus return full `real_items` and
    exact unified photo stats for `GroupMeta`, `MemberDetailProfile`, `IdolEra`, and `SyncMeta`.
    """
    members = GROUP_MEMBERS[gid]

    if gallery_raw is not None:
        all_items: list[dict[str, Any]] = gallery_raw.get("items") or []
        real_items = [
            it
            for it in all_items
            if isinstance(it, dict)
            and it.get("photo_type") in REAL_PHOTO_TYPES
            and not is_youtube_still_url(str(it.get("full_url") or ""))
            and not is_youtube_still_url(str(it.get("thumb_url") or ""))
        ]
        real_count = len(real_items)
        still_count = sum(1 for it in all_items if isinstance(it, dict) and it.get("photo_type") == "video_still")

        member_real_counts = {
            mid: sum(1 for it in real_items if mid in (it.get("member_ids") or []))
            for mid in members
        }
        member_solo_counts = {
            mid: sum(
                1
                for it in real_items
                if it.get("shot_scope") == "solo" and (it.get("member_ids") or []) == [mid]
            )
            for mid in members
        }
        era_real_counts = {
            era.era_id: sum(1 for it in real_items if it.get("era_id") == era.era_id)
            for era in eras
        }

        ptype_rank = {
            "official_concept": 5,
            "editorial_magazine": 4,
            "stage_photo": 3,
            "event_press": 2,
            "album_goods": 1,
        }

        def _score_real(it: dict[str, Any]) -> tuple[int, int, str, int]:
            return (
                1 if it.get("cors_download", True) else 0,
                ptype_rank.get(str(it.get("photo_type") or ""), 0),
                str(it.get("date") or "0000-00-00"),
                int(it.get("popularity_score") or 0),
            )

        sorted_real = sorted(real_items, key=_score_real, reverse=True)
        selected: list[dict[str, Any]] = []
        selected_ids: set[str] = set()

        def _try_add(item: dict[str, Any], limit: int = PHOTOS_PREVIEW_TARGET_COUNT) -> bool:
            if len(selected) >= limit:
                return False
            pid = str(item.get("id") or "")
            if not pid or pid in selected_ids:
                return False
            selected_ids.add(pid)
            selected.append(item)
            return True

        # Round 1: Top 4 flagship group official_concept shots across distinct eras
        seen_group_eras: set[str] = set()
        for it in sorted_real:
            if len([x for x in selected if x.get("shot_scope") == "group"]) >= 4:
                break
            if it.get("shot_scope") == "group" and it.get("photo_type") == "official_concept":
                eid = str(it.get("era_id") or "")
                if eid not in seen_group_eras:
                    if _try_add(it):
                        seen_group_eras.add(eid)

        # Round 2: Guarantee solo real photo coverage for EVERY member (2 each for 5-6 member groups, 1-2 for IZ*ONE)
        per_member_quota = 1 if len(members) >= 10 else 2
        for mid in members:
            m_solos = [
                it
                for it in sorted_real
                if it.get("shot_scope") == "solo" and (it.get("member_ids") or []) == [mid]
            ]
            # Pick 1 official_concept + 1 editorial_magazine/other when per_member_quota == 2
            added_m = 0
            for pref_types in ({"official_concept"}, {"editorial_magazine", "stage_photo", "event_press"}):
                if added_m >= per_member_quota:
                    break
                for it in m_solos:
                    if it.get("photo_type") in pref_types and _try_add(it):
                        added_m += 1
                        break
            for it in m_solos:
                if added_m >= per_member_quota:
                    break
                if _try_add(it):
                    added_m += 1

        # Round 3: Guarantee era coverage so EraDiscographyView has instant real photos for every era
        for era in sorted(eras, key=lambda e: e.release_date, reverse=True):
            if any(x.get("era_id") == era.era_id for x in selected):
                continue
            for it in sorted_real:
                if it.get("era_id") == era.era_id and _try_add(it):
                    break

        # Round 4: Add top 3 chemistry unit shots
        unit_added = 0
        for it in sorted_real:
            if unit_added >= 3 or len(selected) >= PHOTOS_PREVIEW_TARGET_COUNT:
                break
            if it.get("shot_scope") == "unit" and _try_add(it):
                unit_added += 1

        # Round 5: Fill up to 36 with diverse official_concept & editorial_magazine highlights
        for it in sorted_real:
            if len(selected) >= PHOTOS_PREVIEW_TARGET_COUNT:
                break
            _try_add(it)

        preview_items = [_compact_preview_item(gid, it) for it in selected[:PHOTOS_PREVIEW_TARGET_COUNT]]
        preview_payload: dict[str, Any] = {
            "group_id": gid,
            "updated_at": gallery_raw.get("updated_at") or now_iso,
            "total_count": int(gallery_raw.get("total_count") or len(all_items)),
            "real_photo_count": real_count,
            "video_still_count": still_count,
            "counts_by_member": dict(gallery_raw.get("counts_by_member") or member_real_counts),
            "counts_by_member_real": member_real_counts,
            "counts_by_member_solo_real": member_solo_counts,
            "counts_by_photo_type": dict(gallery_raw.get("counts_by_photo_type") or {}),
            "counts_by_shot_scope": dict(gallery_raw.get("counts_by_shot_scope") or {}),
            "counts_by_category": dict(gallery_raw.get("counts_by_category") or {}),
            "items": preview_items,
        }
        # Trim if ever approaching 40 KB (36 items is ~20 KB, this guarantees < 40 KB hard ceiling)
        while (
            len(preview_payload["items"]) > 12
            and len(json.dumps(preview_payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
            >= MAX_PHOTOS_PREVIEW_BYTES
        ):
            preview_payload["items"].pop()

        stats = {
            "real_photo_count": real_count,
            "member_real_counts": member_real_counts,
            "member_solo_counts": member_solo_counts,
            "era_real_counts": era_real_counts,
        }
        return preview_payload, sorted_real, stats

    # Fallback when photos_gallery.json is absent (e.g. synthetic isolated unit-test fixture)
    fb_real: list[dict[str, Any]] = []
    for ph in fallback_photos.items:
        if is_youtube_still_url(ph.src):
            continue
        scope = "group" if ph.kind == "group" or len(ph.member_ids) >= 4 or len(ph.member_ids) == 0 else ("solo" if len(ph.member_ids) == 1 else "unit")
        ptype = "album_goods" if ph.kind in ("album", "lightstick") else "official_concept"
        fb_real.append(
            {
                "id": ph.photo_id,
                "group_id": gid,
                "member_ids": list(ph.member_ids),
                "shot_scope": scope,
                "photo_type": ptype,
                "category": "album_goods" if ptype == "album_goods" else "official_concept",
                "era_id": ph.era_id,
                "title_ko": ph.title_ko,
                "date": ph.date_label[:10] if len(ph.date_label) >= 10 else f"{ph.date_label[:4]}-01-01",
                "width": ph.width,
                "height": ph.height,
                "aspect": "portrait" if ph.width < ph.height else ("square" if ph.width == ph.height else "landscape"),
                "thumb_url": ph.thumb_src,
                "full_url": ph.src,
                "source_name": ph.source_name,
                "cors_download": True,
                "popularity_score": 100000,
            }
        )
    member_real_counts = {
        mid: sum(1 for it in fb_real if mid in (it.get("member_ids") or []))
        for mid in members
    }
    member_solo_counts = {
        mid: sum(1 for it in fb_real if it.get("shot_scope") == "solo" and (it.get("member_ids") or []) == [mid])
        for mid in members
    }
    era_real_counts = {
        era.era_id: sum(1 for it in fb_real if it.get("era_id") == era.era_id)
        for era in eras
    }
    preview_payload = {
        "group_id": gid,
        "updated_at": now_iso,
        "total_count": len(fb_real),
        "real_photo_count": len(fb_real),
        "video_still_count": 0,
        "counts_by_member": member_real_counts,
        "counts_by_member_real": member_real_counts,
        "counts_by_member_solo_real": member_solo_counts,
        "counts_by_photo_type": {},
        "counts_by_shot_scope": {},
        "counts_by_category": {},
        "items": [_compact_preview_item(gid, it) for it in fb_real[:PHOTOS_PREVIEW_TARGET_COUNT]],
    }
    stats = {
        "real_photo_count": len(fb_real),
        "member_real_counts": member_real_counts,
        "member_solo_counts": member_solo_counts,
        "era_real_counts": era_real_counts,
    }
    return preview_payload, fb_real, stats


def build_hub_index(
    bundles: dict[GroupId, GroupBundle],
    live_feeds: dict[GroupId, GroupLiveFeed],
    real_photos_by_group: dict[GroupId, list[dict[str, Any]]],
    fallback_photos_by_group: dict[GroupId, GroupPhotos],
    now_iso: str,
) -> HubIndex:
    hero_candidates: list[HubVideoUnit] = []
    for gid in ACTIVE_GROUP_IDS:
        b = bundles[gid]
        picks = [
            v for v in b.catalog.videos
            if v.category in ("mv_concept", "stage_perf", "live_vocal")
        ]
        picks.sort(
            key=lambda x: (x.published_at, x.is_recommended_entry, x.view_count or 0),
            reverse=True,
        )
        for v in picks[:3]:
            hero_candidates.append(_video_to_hub_unit(v, b.meta))

    all_latest = []
    all_velocity = []
    for gid in ACTIVE_GROUP_IDS:
        lf = live_feeds[gid]
        all_latest.extend(lf.latest_uploads[:8])
        all_velocity.extend(lf.trending_velocity[:8])

    all_latest.sort(key=lambda x: (x.published_at, x.view_count or 0, x.video_id), reverse=True)
    all_velocity.sort(key=lambda x: (x.views_per_day or 0.0, x.view_count or 0, x.video_id), reverse=True)

    featured_photos: list[PhotoItem] = []
    for gid in ACTIVE_GROUP_IDS:
        real_list = real_photos_by_group.get(gid) or []
        if real_list:
            group_concepts = [
                it for it in real_list
                if it.get("shot_scope") == "group" and it.get("photo_type") in ("official_concept", "editorial_magazine")
            ]
            solo_concepts = [
                it for it in real_list
                if it.get("shot_scope") == "solo" and it.get("photo_type") in ("official_concept", "editorial_magazine")
            ]
            picked_raw = (group_concepts[:2] + solo_concepts[:2]) or real_list[:4]
            for it in picked_raw[:4]:
                featured_photos.append(_gallery_item_to_photo_item(gid, it))
        else:
            items = fallback_photos_by_group[gid].items
            group_first = [p for p in items if p.kind == "group"] + [p for p in items if p.kind == "member"]
            featured_photos.extend(group_first[:3])

    def _rail_items(predicate) -> list[HubVideoUnit]:
        out: list[HubVideoUnit] = []
        for gid in ACTIVE_GROUP_IDS:
            b = bundles[gid]
            matched = [v for v in b.catalog.videos if predicate(gid, v)]
            matched.sort(key=lambda x: (x.published_at, x.view_count or 0), reverse=True)
            for v in matched[:4]:
                out.append(_video_to_hub_unit(v, b.meta))
        return out

    themed_rails = [
        HubThemedRail(
            rail_id="flagship_new_releases",
            title_ko="2026 최신 컴백 · 타이틀곡",
            subtitle_ko="KiiiKiii·ILLIT·IVE의 최신 공식 뮤직비디오와 콘셉트 필름.",
            category_filter="mv_concept",
            items=_rail_items(lambda _g, v: v.category == "mv_concept"),
        ),
        HubThemedRail(
            rail_id="all_live_stages",
            title_ko="4K 무대 · 밴드 라이브",
            subtitle_ko="리무진서비스, it's Live, STUDIO CHOOM, 음악방송 퍼포먼스.",
            category_filter="live_vocal",
            items=_rail_items(lambda _g, v: v.category in ("live_vocal", "stage_perf")),
        ),
        HubThemedRail(
            rail_id="self_variety_archive",
            title_ko="대표 자체 예능 시리즈",
            subtitle_ko="키키팡팡, SUPER ILLIT, 1,2,3 IVE, 에노지캠 핵심 회차.",
            category_filter="self_variety",
            items=_rail_items(lambda _g, v: v.category == "self_variety"),
        ),
        HubThemedRail(
            rail_id="kiiikiii_illit_focus",
            title_ko="KiiiKiii & ILLIT 집중 아카이브",
            subtitle_ko="5세대 두 플래그십 그룹의 최신 무대·라이브·자체 콘텐츠.",
            items=_rail_items(lambda g, _v: g in ("kiiikiii", "illit")),
        ),
    ]

    return HubIndex(
        generated_at=now_iso,
        categories=list(CATEGORY_META_LIST),
        hero_candidates=hero_candidates,
        latest_uploads=all_latest[:24],
        trending_velocity=all_velocity[:24],
        featured_photos=featured_photos,
        themed_rails=themed_rails,
    )


def _compact_search_entry(entry: SearchIndexEntry) -> dict[str, Any]:
    """Serialize SearchIndexEntry omitting empty/null/default fields so full-archive index stays fast."""
    dumped = entry.model_dump(mode="json", exclude_none=True, exclude_defaults=True)
    # Always preserve required SearchIndexEntry identifiers
    dumped["id"] = entry.id
    dumped["kind"] = entry.kind
    dumped["group_id"] = entry.group_id
    dumped["title_ko"] = entry.title_ko
    return dumped


def build_search_index(
    bundles: dict[GroupId, GroupBundle],
    archives_by_group: dict[GroupId, GroupArchive],
    fancams_by_group: dict[GroupId, GroupFancams],
    real_photos_by_group: dict[GroupId, list[dict[str, Any]]],
    fallback_photos_by_group: dict[GroupId, GroupPhotos],
    profiles_by_group: dict[GroupId, list[MemberDetailProfile]],
) -> list[SearchIndexEntry]:
    """
    Build 100% full-archive compact search index covering:
      - All 28 members
      - All eras + 100% of album tracks
      - 100% of curated catalog.json + 100% of archive.json videos
      - 100% of fancams.json official broadcast fancams
      - Distinct real-photo concept/shoot clusters + top member solo & unit real photos
      - All 104+ lore glossary terms
    """
    entries: list[SearchIndexEntry] = []
    seen_ids: set[str] = set()

    for gid in ACTIVE_GROUP_IDS:
        b = bundles[gid]
        member_ko_by_id = {m.member_id: m.name_ko for m in b.meta.members}

        # 1. All Members
        for m in profiles_by_group[gid]:
            eid = f"member:{gid}:{m.member_id}"
            seen_ids.add(eid)
            entries.append(
                SearchIndexEntry(
                    id=eid,
                    kind="member",
                    group_id=gid,
                    title_ko=_sanitize_lecturing_text(f"{m.full_name_ko} ({m.name_ko})"),
                    subtitle_ko=_sanitize_lecturing_text(f"{b.meta.short_title} · {m.position_ko}"),
                    member_id=m.member_id,
                    featured_members=[m.name_ko],
                    tags=[_sanitize_lecturing_text(t) for t in [m.name_en, *m.nicknames[:5]] if t],
                    thumbnail_url=m.portrait_path,
                )
            )

        # 2. All Eras + 100% of Album Tracks
        seen_track_norms: set[str] = set()
        for era in b.eras:
            track_titles = [
                (tr.get("title", "") if isinstance(tr, dict) else str(tr)).strip()
                for tr in era.tracks
            ]
            track_titles = [_sanitize_lecturing_text(t) for t in track_titles if t]
            eid = f"era:{gid}:{era.era_id}"
            seen_ids.add(eid)
            entries.append(
                SearchIndexEntry(
                    id=eid,
                    kind="era",
                    group_id=gid,
                    title_ko=_sanitize_lecturing_text(f"{era.title_ko} — {era.title_track}"),
                    subtitle_ko=_sanitize_lecturing_text(f"{b.meta.short_title} · {era.release_date}"),
                    era_id=era.era_id,
                    published_at=era.release_date,
                    tags=track_titles,
                    thumbnail_url=era.cover_path,
                )
            )
            for t_idx, tr_title in enumerate(track_titles):
                norm_tr = tr_title.lower()
                if norm_tr in seen_track_norms:
                    continue
                seen_track_norms.add(norm_tr)
                tr_eid = f"track:{gid}:{era.era_id}_{t_idx}"
                if tr_eid in seen_ids:
                    continue
                seen_ids.add(tr_eid)
                entries.append(
                    SearchIndexEntry(
                        id=tr_eid,
                        kind="era",
                        group_id=gid,
                        title_ko=_sanitize_lecturing_text(f"{tr_title} — {era.title_ko}"),
                        subtitle_ko=_sanitize_lecturing_text(f"{b.meta.short_title} 수록곡 · {era.release_date}"),
                        published_at=era.release_date,
                        tags=[tr_title, _sanitize_lecturing_text(era.title_track)],
                        thumbnail_url=era.cover_path,
                    )
                )

        # 3a. Curated catalog.json videos
        for v in b.catalog.videos:
            eid = f"video:{gid}:{v.video_id}"
            if eid in seen_ids:
                continue
            seen_ids.add(eid)
            entries.append(
                SearchIndexEntry(
                    id=eid,
                    kind="video",
                    group_id=gid,
                    title_ko=_sanitize_lecturing_text(v.title_ko),
                    category=v.category,
                    program_tag=v.program_tag,
                    video_id=v.video_id,
                    published_at=v.published_at,
                    view_count=v.view_count,
                    featured_members=v.featured_members,
                    tags=[_sanitize_lecturing_text(t) for t in v.tags[:4]],
                    thumbnail_url=v.thumbnail_url,
                )
            )

        # 3b. 100% of remaining archive.json videos (compact entries omitting unused fields)
        for av in archives_by_group[gid].items:
            eid = f"video:{gid}:{av.video_id}"
            if eid in seen_ids:
                continue
            seen_ids.add(eid)
            entries.append(
                SearchIndexEntry(
                    id=eid,
                    kind="video",
                    group_id=gid,
                    title_ko=_sanitize_lecturing_text(av.title_ko),
                    category=av.category,
                    program_tag=av.program_tag,
                    video_id=av.video_id,
                    published_at=av.published_at,
                    view_count=av.view_count,
                    featured_members=av.featured_members,
                    tags=[_sanitize_lecturing_text(t) for t in av.tags[:3]],
                    thumbnail_url=av.thumbnail_url,
                )
            )

        # 4. 100% of fancams.json official broadcast fancams
        for fc in fancams_by_group[gid].items:
            eid = f"fancam:{gid}:{fc.video_id}"
            if eid in seen_ids:
                continue
            seen_ids.add(eid)
            fc_tags = [fc.broadcast_show, fc.fancam_type]
            clean_song = _sanitize_lecturing_text(fc.song_title)
            if clean_song and clean_song not in fc_tags:
                fc_tags.append(clean_song)
            entries.append(
                SearchIndexEntry(
                    id=eid,
                    kind="fancam",
                    group_id=gid,
                    title_ko=_sanitize_lecturing_text(fc.title_ko),
                    category="stage_perf",
                    program_tag=fc.program_tag,
                    member_id=fc.member_id,
                    video_id=fc.video_id,
                    published_at=fc.published_at,
                    view_count=fc.view_count,
                    featured_members=[fc.member_name_ko] if fc.member_name_ko != "전체" else [],
                    tags=fc_tags,
                    thumbnail_url=fc.thumbnail_url,
                )
            )

        # 5. Real Photos: distinct concept/shoot clusters + top member solo & unit real photos + local photos.json
        real_list = real_photos_by_group.get(gid) or []
        picked_real: list[dict[str, Any]] = []
        picked_photo_ids: set[str] = set()

        def _add_real_photo(it: dict[str, Any]) -> None:
            pid = str(it.get("id") or "")
            if not pid or pid in picked_photo_ids:
                return
            picked_photo_ids.add(pid)
            picked_real.append(it)

        # 5a. Distinct concept / shoot clusters
        seen_clusters: set[tuple[str, str, str, str]] = set()
        for it in real_list:
            base_title = re.sub(r"\s*(?:#\d+|\(\d+\)|컷\s*\d+)\s*$", "", str(it.get("title_ko") or "")).strip()
            cluster_key = (
                str(it.get("era_id") or ""),
                str(it.get("photo_type") or ""),
                str(it.get("concept_tag") or base_title[:28]),
                str(it.get("source_name") or ""),
            )
            if cluster_key not in seen_clusters:
                seen_clusters.add(cluster_key)
                _add_real_photo(it)

        # 5b. Top 8 solo real photos per member across all 28 members
        for mid in GROUP_MEMBERS[gid]:
            m_solos = [
                it
                for it in real_list
                if it.get("shot_scope") == "solo" and (it.get("member_ids") or []) == [mid]
            ]
            for it in m_solos[:8]:
                _add_real_photo(it)

        # 5c. Top 24 unit real photos per group
        u_shots = [it for it in real_list if it.get("shot_scope") == "unit"]
        for it in u_shots[:24]:
            _add_real_photo(it)

        for it in picked_real:
            pid = str(it["id"])
            eid = f"photo:{gid}:{pid}"
            if eid in seen_ids:
                continue
            seen_ids.add(eid)
            ptype = str(it.get("photo_type") or "official_concept")
            ptype_ko = _PHOTO_TYPE_LABEL_KO.get(ptype, "실사 포토")
            date_s = str(it.get("date") or "")[:10]
            m_names = [
                member_ko_by_id.get(m, MEMBER_DISPLAY_KO.get(m, m))
                for m in (it.get("member_ids") or [])
            ]
            tags_ph = [ptype_ko]
            if it.get("concept_tag"):
                tags_ph.append(_sanitize_lecturing_text(str(it["concept_tag"])))
            if date_s:
                tags_ph.append(date_s)
            entries.append(
                SearchIndexEntry(
                    id=eid,
                    kind="photo",
                    group_id=gid,
                    title_ko=_sanitize_lecturing_text(str(it.get("title_ko") or f"{b.meta.short_title} {ptype_ko}")),
                    subtitle_ko=_sanitize_lecturing_text(
                        f"{date_s} · {it.get('source_name') or ptype_ko}".strip(" ·")
                    ),
                    era_id=it.get("era_id"),
                    photo_id=pid,
                    published_at=date_s if re.match(r"^\d{4}-\d{2}-\d{2}$", date_s) else None,
                    featured_members=m_names,
                    tags=tags_ph,
                    thumbnail_url=str(it.get("thumb_url") or it.get("full_url") or ""),
                )
            )

        # Also preserve local lightstick/album entries from photos.json if not already present
        for ph in fallback_photos_by_group[gid].items:
            if is_youtube_still_url(ph.src):
                continue
            eid = f"photo:{gid}:{ph.photo_id}"
            if eid in seen_ids:
                continue
            seen_ids.add(eid)
            m_names = [member_ko_by_id.get(m, MEMBER_DISPLAY_KO.get(m, m)) for m in ph.member_ids]
            entries.append(
                SearchIndexEntry(
                    id=eid,
                    kind="photo",
                    group_id=gid,
                    title_ko=_sanitize_lecturing_text(ph.title_ko),
                    subtitle_ko=_sanitize_lecturing_text(f"{ph.date_label} · {ph.source_name}"),
                    era_id=ph.era_id,
                    photo_id=ph.photo_id,
                    featured_members=m_names,
                    tags=[ph.kind, ph.date_label],
                    thumbnail_url=ph.thumb_src,
                )
            )

        # 6. All Glossary terms
        for term in b.glossary:
            eid = f"term:{gid}:{term.entry_id}"
            seen_ids.add(eid)
            t_tags = [term.category]
            if term.reading_or_alias:
                t_tags.append(_sanitize_lecturing_text(term.reading_or_alias))
            t_thumb = term.photo_path or (
                f"https://i.ytimg.com/vi/{term.origin_video_id}/hqdefault.jpg"
                if term.origin_video_id
                else None
            )
            entries.append(
                SearchIndexEntry(
                    id=eid,
                    kind="term",
                    group_id=gid,
                    title_ko=_sanitize_lecturing_text(term.term_ko),
                    subtitle_ko=_sanitize_lecturing_text(_truncate_140(term.meaning_ko)),
                    era_id=term.era_id,
                    featured_members=term.featured_members,
                    tags=t_tags,
                    thumbnail_url=t_thumb,
                )
            )

    return entries


def build_idol_catalog(
    *,
    offline_from_cache: bool = True,
    data_dir: Path | None = None,
    web_public_data_dir: Path | None = None,
) -> dict[str, Any]:
    out_dir = data_dir or DEFAULT_DATA_DIR
    mirror_dir = (
        web_public_data_dir
        if web_public_data_dir is not None
        else (DEFAULT_WEB_PUBLIC_DATA_DIR if data_dir is None else None)
    )

    now_dt = datetime.now(timezone.utc)
    now_iso = now_dt.strftime("%Y-%m-%dT%H:%M:%SZ")
    now_kst = now_dt.astimezone(_KST).strftime("%Y-%m-%d %H:%M KST")

    if offline_from_cache:
        seed_caches_from_committed_data(data_dir=out_dir)

    bundles = build_all_group_bundles(offline_from_cache=offline_from_cache)
    profiles_by_group = build_member_detail_profiles()

    archives: dict[GroupId, GroupArchive] = {}
    fancams_by_group: dict[GroupId, GroupFancams] = {}
    live_feeds: dict[GroupId, GroupLiveFeed] = {}
    photos_by_group: dict[GroupId, GroupPhotos] = {}

    # Pass 1: Build archives, fancams, live feeds, and write video JSONs so gallery popularity enrichment
    # sees the latest hydrated archive/fancam/catalog view counts.
    for gid in ACTIVE_GROUP_IDS:
        bundle = bundles[gid]
        photos = _load_group_photos(out_dir, gid)
        photos_by_group[gid] = photos

        archive, fancams, live_feed = build_group_archive_fancams_live(
            meta=bundle.meta,
            curated_videos=bundle.catalog.videos,
            eras=bundle.eras,
            now_iso=now_iso,
        )
        archives[gid] = archive
        fancams_by_group[gid] = fancams
        live_feeds[gid] = live_feed

        # Hydrate real YouTube view_count onto curated catalog.json videos
        vc_by_vid: dict[str, int] = {}
        det_fp = _refresh_latest_mod.DETAIL_CACHE_DIR / f"{gid}.json"
        if det_fp.exists():
            try:
                det_raw = json.loads(det_fp.read_text(encoding="utf-8"))
                if isinstance(det_raw, dict):
                    for d_vid, d_row in det_raw.items():
                        if isinstance(d_row, dict) and isinstance(d_row.get("view_count"), int) and d_row["view_count"] > 0:
                            vc_by_vid[str(d_vid)] = max(vc_by_vid.get(str(d_vid), 0), int(d_row["view_count"]))
            except (OSError, json.JSONDecodeError):
                pass
        for arc_it in archive.items:
            if arc_it.view_count is not None and arc_it.view_count > vc_by_vid.get(arc_it.video_id, 0):
                vc_by_vid[arc_it.video_id] = arc_it.view_count
        for fc_it in fancams.items:
            if fc_it.view_count is not None and fc_it.view_count > vc_by_vid.get(fc_it.video_id, 0):
                vc_by_vid[fc_it.video_id] = fc_it.view_count

        hydrated_videos = []
        for v in bundle.catalog.videos:
            live_vc = vc_by_vid.get(v.video_id)
            if live_vc is not None and (v.view_count is None or live_vc > v.view_count):
                hydrated_videos.append(v.model_copy(update={"view_count": live_vc}))
            else:
                hydrated_videos.append(v)

        # Auto-enrich SelfVarietySeries with official PL... playlist IDs and full episode lists
        enriched_series = _enrich_self_variety_series(
            gid,
            bundle.catalog.self_variety_series,
            hydrated_videos,
            archive.items,
            out_dir,
        )

        updated_catalog = bundle.catalog.model_copy(
            update={
                "videos": hydrated_videos,
                "self_variety_series": enriched_series,
            }
        )
        bundle = bundle.model_copy(update={"catalog": updated_catalog})
        bundles[gid] = bundle

        g_dir = out_dir / "groups" / gid
        _write_json_atomic(g_dir / "catalog.json", bundle.catalog.model_dump(mode="json"))
        _write_json_atomic(g_dir / "fancams.json", fancams.model_dump(mode="json"))
        _write_json_atomic(g_dir / "photos.json", photos.model_dump(mode="json"))
        _write_json_atomic(g_dir / "live_feed.json", live_feed.model_dump(mode="json"))
        _write_json_atomic(g_dir / "archive.json", archive.model_dump(mode="json"), compact=True)

    # Enrich/preserve real view_count & popularity_score on all photos_gallery.json files
    enrich_all_photo_galleries(
        data_dir=out_dir,
        mirror_dir=None,
        cache_root=_refresh_latest_mod.CACHE_ROOT,
    )

    # Pass 2: Unify photo truth from photos_gallery.json real photos, emit photos_preview.json (<40 KB),
    # and stamp exact per-member / per-era / per-group real_photo_count, solo_photo_count, and fancam_count.
    real_photos_by_group: dict[GroupId, list[dict[str, Any]]] = {}
    updated_metas: list[GroupMeta] = []
    total_videos = 0
    total_fancams = 0
    total_photos = 0

    for gid in ACTIVE_GROUP_IDS:
        bundle = bundles[gid]
        archive = archives[gid]
        fancams = fancams_by_group[gid]
        photos = photos_by_group[gid]
        gallery_raw = _load_group_gallery_raw(out_dir, gid)

        preview_payload, sorted_real, photo_stats = _build_photos_preview_payload(
            gid,
            gallery_raw,
            photos,
            bundle.eras,
            now_iso,
        )
        real_photos_by_group[gid] = sorted_real

        fancam_cnt_by_member = Counter(fc.member_id for fc in fancams.items)
        real_photo_count = int(photo_stats["real_photo_count"])
        mem_real_map: dict[str, int] = photo_stats["member_real_counts"]
        mem_solo_map: dict[str, int] = photo_stats["member_solo_counts"]
        era_real_map: dict[str, int] = photo_stats["era_real_counts"]

        updated_meta_members = [
            m.model_copy(
                update={
                    "real_photo_count": int(mem_real_map.get(m.member_id, 0)),
                    "solo_photo_count": int(mem_solo_map.get(m.member_id, 0)),
                    "fancam_count": int(fancam_cnt_by_member.get(m.member_id, 0)),
                }
            )
            for m in bundle.meta.members
        ]
        profiles_by_group[gid] = [
            mp.model_copy(
                update={
                    "real_photo_count": int(mem_real_map.get(mp.member_id, 0)),
                    "solo_photo_count": int(mem_solo_map.get(mp.member_id, 0)),
                    "fancam_count": int(fancam_cnt_by_member.get(mp.member_id, 0)),
                }
            )
            for mp in profiles_by_group[gid]
        ]
        updated_eras = [
            era.model_copy(update={"real_photo_count": int(era_real_map.get(era.era_id, 0))})
            for era in bundle.eras
        ]

        meta = bundle.meta.model_copy(
            update={
                "members": updated_meta_members,
                "archive_video_count": archive.total_count,
                "fancam_count": fancams.total_count,
                "photo_count": real_photo_count,
                "self_variety_series_count": len(bundle.catalog.self_variety_series),
            }
        )
        coverage = bundle.coverage_report.model_copy(
            update={
                "archive_video_count": archive.total_count,
                "fancam_count": fancams.total_count,
                "photo_count": real_photo_count,
                "self_variety_series_count": len(bundle.catalog.self_variety_series),
            }
        )
        bundle = bundle.model_copy(
            update={
                "meta": meta,
                "eras": updated_eras,
                "coverage_report": coverage,
            }
        )
        bundles[gid] = bundle
        updated_metas.append(meta)

        total_videos += archive.total_count
        total_fancams += fancams.total_count
        total_photos += real_photo_count

        g_dir = out_dir / "groups" / gid
        _write_json_atomic(g_dir / "eras.json", [e.model_dump(mode="json") for e in updated_eras])
        _write_json_atomic(g_dir / "roadmap.json", bundle.roadmap.model_dump(mode="json"))
        _write_json_atomic(g_dir / "lore_glossary.json", [g.model_dump(mode="json") for g in bundle.glossary])
        _write_json_atomic(g_dir / "members.json", [m.model_dump(mode="json") for m in profiles_by_group[gid]])
        _write_json_atomic(g_dir / "photos_preview.json", preview_payload, compact=True)
        _write_json_atomic(g_dir / "coverage_report.json", coverage.model_dump(mode="json"))

    sync_meta = SyncMeta(
        synced_at=now_iso,
        synced_at_kst=now_kst,
        groups=list(ACTIVE_GROUP_IDS),
        total_videos=total_videos,
        total_fancams=total_fancams,
        total_photos=total_photos,
    )
    hub_index = build_hub_index(bundles, live_feeds, real_photos_by_group, photos_by_group, now_iso)
    search_index = build_search_index(
        bundles,
        archives,
        fancams_by_group,
        real_photos_by_group,
        photos_by_group,
        profiles_by_group,
    )

    _write_json_atomic(out_dir / "groups.json", [m.model_dump(mode="json") for m in updated_metas], compact=True)
    _write_json_atomic(out_dir / "sync_meta.json", sync_meta.model_dump(mode="json"))
    _write_json_atomic(out_dir / "hub_index.json", hub_index.model_dump(mode="json"), compact=True)
    _write_json_atomic(
        out_dir / "search_index.json",
        [_compact_search_entry(e) for e in search_index],
        compact=True,
    )

    _prune_tree_legacy_files(out_dir)

    if mirror_dir is not None:
        _mirror_data_tree(out_dir, mirror_dir)

    return validate_idol_catalog(
        data_dir=out_dir,
        web_public_data_dir=mirror_dir,
        web_public_root=DEFAULT_WEB_PUBLIC_DIR if data_dir is None else None,
    )


def build_and_write_all(*, offline_from_cache: bool = True) -> dict[str, Any]:
    return build_idol_catalog(offline_from_cache=offline_from_cache)


def _check_brand_assets_and_svgs(web_public_root: Path) -> None:
    svgs = list(web_public_root.rglob("*.svg"))
    if svgs:
        raise ValueError(f"Zero-SVG policy violated: found {len(svgs)} SVG(s): {svgs[:5]}")

    legacy_members = web_public_root / "members"
    if legacy_members.exists():
        raise ValueError(f"Legacy directory {legacy_members} must be removed")

    brand_dir = web_public_root / "brand"
    required_brand = [
        brand_dir / "idolflix-logo.png",
        web_public_root / "og-image.png",
        web_public_root / "favicon.ico",
    ] + [brand_dir / f"{gid}.png" for gid in ACTIVE_GROUP_IDS]

    for fp in required_brand:
        if not fp.exists() or fp.stat().st_size == 0:
            raise FileNotFoundError(f"Missing or empty brand asset: {fp}")
        if fp.suffix.lower() == ".png":
            with Image.open(fp) as im:
                im.verify()

    allowed_png_names = {"idolflix-logo.png"} | {f"{g}.png" for g in ACTIVE_GROUP_IDS}
    extra_pngs = [p.name for p in brand_dir.glob("*.png") if p.name not in allowed_png_names]
    if extra_pngs:
        raise ValueError(f"Stale non-active brand PNGs found in {brand_dir}: {extra_pngs}")


def _validate_single_data_tree(tree_dir: Path, *, web_public_root: Path | None = None) -> dict[str, Any]:
    for ob in OBSOLETE_TOP_LEVEL_JSONS:
        if (tree_dir / ob).exists():
            raise ValueError(f"Obsolete file must be pruned from {tree_dir}: {ob}")

    groups_dir = tree_dir / "groups"
    if not groups_dir.exists():
        raise FileNotFoundError(f"Missing groups directory: {groups_dir}")
    actual_group_dirs = sorted(p.name for p in groups_dir.iterdir() if p.is_dir())
    if actual_group_dirs != sorted(ACTIVE_GROUP_IDS):
        raise ValueError(f"Expected exactly {sorted(ACTIVE_GROUP_IDS)} in {groups_dir}, got {actual_group_dirs}")

    groups_path = tree_dir / "groups.json"
    sync_path = tree_dir / "sync_meta.json"
    hub_path = tree_dir / "hub_index.json"
    search_path = tree_dir / "search_index.json"

    for p in (groups_path, sync_path, hub_path, search_path):
        if not p.exists():
            raise FileNotFoundError(f"Missing required Tier-1/search file: {p}")

    tier1_bytes = groups_path.stat().st_size + sync_path.stat().st_size + hub_path.stat().st_size
    if tier1_bytes >= MAX_TIER1_BYTES:
        raise ValueError(f"Tier-1 payload exceeded limit: {tier1_bytes} >= {MAX_TIER1_BYTES}")

    groups_meta = [GroupMeta.model_validate(x) for x in json.loads(groups_path.read_text(encoding="utf-8"))]
    if [m.group_id for m in groups_meta] != list(ACTIVE_GROUP_IDS):
        raise ValueError(f"groups.json order/set mismatch: {[m.group_id for m in groups_meta]}")

    sync_meta = SyncMeta.model_validate(json.loads(sync_path.read_text(encoding="utf-8")))
    hub = HubIndex.model_validate(json.loads(hub_path.read_text(encoding="utf-8")))
    search_entries = [SearchIndexEntry.model_validate(x) for x in json.loads(search_path.read_text(encoding="utf-8"))]

    if {e.group_id for e in search_entries} != set(ACTIVE_GROUP_IDS):
        raise ValueError("search_index.json must cover all 4 active groups")

    # Global banned group / mqdefault safety across all JSONs
    for fp in tree_dir.rglob("*.json"):
        raw_text = fp.read_text(encoding="utf-8")
        if BANNED_GROUP_RE.search(raw_text):
            raise ValueError(f"Forbidden banned group reference in {fp}")
        if "mqdefault.jpg" in raw_text:
            raise ValueError(f"Forbidden mqdefault.jpg URL in {fp}")

    group_summaries: dict[str, Any] = {}
    for gid in ACTIVE_GROUP_IDS:
        g_dir = groups_dir / gid
        for fn in GROUP_FILENAMES:
            if not (g_dir / fn).exists():
                raise FileNotFoundError(f"Missing {g_dir / fn}")

        catalog = GroupCatalog.model_validate(json.loads((g_dir / "catalog.json").read_text(encoding="utf-8")))
        eras = [IdolEra.model_validate(x) for x in json.loads((g_dir / "eras.json").read_text(encoding="utf-8"))]
        roadmap = GroupRoadmap.model_validate(json.loads((g_dir / "roadmap.json").read_text(encoding="utf-8")))
        glossary = [GlossaryEntry.model_validate(x) for x in json.loads((g_dir / "lore_glossary.json").read_text(encoding="utf-8"))]
        members = [MemberDetailProfile.model_validate(x) for x in json.loads((g_dir / "members.json").read_text(encoding="utf-8"))]
        fancams = GroupFancams.model_validate(json.loads((g_dir / "fancams.json").read_text(encoding="utf-8")))
        photos = GroupPhotos.model_validate(json.loads((g_dir / "photos.json").read_text(encoding="utf-8")))
        live_feed = GroupLiveFeed.model_validate(json.loads((g_dir / "live_feed.json").read_text(encoding="utf-8")))
        archive = GroupArchive.model_validate(json.loads((g_dir / "archive.json").read_text(encoding="utf-8")))
        cov = CoverageReport.model_validate(json.loads((g_dir / "coverage_report.json").read_text(encoding="utf-8")))

        # Zero lecturing copy in curated editorial JSONs
        assert_no_lecturing_copy([catalog, eras, roadmap, glossary, members, photos], f"{gid}.curated")
        assert_no_banned_group([catalog, eras, roadmap, glossary, members, fancams, photos, live_feed, archive], gid)

        # Verify photos & member portraits resolve on disk when web_public_root is provided
        if web_public_root is not None:
            for ph in photos.items:
                for rel in (ph.src, ph.thumb_src):
                    if not rel.startswith("http") and not (web_public_root / rel).exists():
                        raise FileNotFoundError(f"Missing media asset {web_public_root / rel} referenced by {ph.photo_id}")
            for mem in members:
                for rel in (mem.portrait_path, mem.hero_photo_path):
                    if not rel.startswith("http") and not (web_public_root / rel).exists():
                        raise FileNotFoundError(f"Missing portrait {web_public_root / rel} referenced by {mem.member_id}")
            for era in eras:
                if not era.cover_path.startswith("http") and not (web_public_root / era.cover_path).exists():
                    raise FileNotFoundError(f"Missing era cover {web_public_root / era.cover_path}")

        gallery_summary: dict[str, Any] = {}
        gal_path = g_dir / "photos_gallery.json"
        if gal_path.exists():
            gal_raw = json.loads(gal_path.read_text(encoding="utf-8"))
            if isinstance(gal_raw, dict) and "real_photo_count" in gal_raw:
                gal_stats = validate_gallery_payload(gal_raw)
                gallery_summary = {
                    "gallery_total": gal_stats["total_count"],
                    "gallery_real_photos": gal_stats["real_photo_count"],
                    "gallery_video_stills": gal_stats["video_still_count"],
                }

        preview_path = g_dir / "photos_preview.json"
        if preview_path.exists():
            prev_bytes = preview_path.stat().st_size
            if prev_bytes >= MAX_PHOTOS_PREVIEW_BYTES:
                raise ValueError(
                    f"{gid}/photos_preview.json exceeded {MAX_PHOTOS_PREVIEW_BYTES} B limit: {prev_bytes}"
                )
            prev_raw = json.loads(preview_path.read_text(encoding="utf-8"))
            prev_items = prev_raw.get("items") if isinstance(prev_raw, dict) else None
            if not isinstance(prev_items, list) or any(
                it.get("photo_type") == "video_still" or is_youtube_still_url(str(it.get("full_url") or ""))
                for it in prev_items
            ):
                raise ValueError(f"{gid}/photos_preview.json must contain only real photographs (0 video_still)")
            gallery_summary["photos_preview_items"] = len(prev_items)
            gallery_summary["photos_preview_bytes"] = prev_bytes

        group_summaries[gid] = {
            "curated_videos": len(catalog.videos),
            "self_variety_series": len(catalog.self_variety_series),
            "archive_videos": archive.total_count,
            "fancams": fancams.total_count,
            "photos": cov.photo_count,
            "members": len(members),
            "eras": len(eras),
            "glossary": len(glossary),
            "latest_upload": live_feed.latest_uploads[0].published_at if live_feed.latest_uploads else None,
            **gallery_summary,
        }

    return {
        "tier1_bytes": tier1_bytes,
        "groups_json_bytes": groups_path.stat().st_size,
        "sync_meta_json_bytes": sync_path.stat().st_size,
        "hub_index_json_bytes": hub_path.stat().st_size,
        "search_index_json_bytes": search_path.stat().st_size,
        "synced_at": sync_meta.synced_at,
        "active_groups": list(ACTIVE_GROUP_IDS),
        "total_videos": sync_meta.total_videos,
        "total_fancams": sync_meta.total_fancams,
        "total_photos": sync_meta.total_photos,
        "search_entries": len(search_entries),
        "themed_rails": len(hub.themed_rails),
        "groups": group_summaries,
    }


def validate_idol_catalog(
    *,
    data_dir: Path | None = None,
    web_public_data_dir: Path | None = None,
    web_public_dir: Path | None = None,
    web_public_root: Path | None = None,
) -> dict[str, Any]:
    src_dir = data_dir or DEFAULT_DATA_DIR
    pub_data_dir = (
        web_public_data_dir
        if web_public_data_dir is not None
        else (web_public_dir if web_public_dir is not None else (DEFAULT_WEB_PUBLIC_DATA_DIR if data_dir is None else None))
    )
    pub_root = (
        web_public_root
        if web_public_root is not None
        else (DEFAULT_WEB_PUBLIC_DIR if data_dir is None else None)
    )

    summary = _validate_single_data_tree(src_dir, web_public_root=pub_root)

    if pub_data_dir is not None:
        _validate_single_data_tree(pub_data_dir, web_public_root=pub_root)
        src_files = sorted(p.relative_to(src_dir) for p in src_dir.rglob("*.json"))
        pub_files = sorted(p.relative_to(pub_data_dir) for p in pub_data_dir.rglob("*.json"))
        if src_files != pub_files:
            raise ValueError(
                f"File tree mismatch between {src_dir} and {pub_data_dir}: "
                f"missing={set(src_files) - set(pub_files)}, extra={set(pub_files) - set(src_files)}"
            )
        for rel in src_files:
            if _sha256_file(src_dir / rel) != _sha256_file(pub_data_dir / rel):
                raise ValueError(f"SHA-256 mismatch for {rel}")
        summary["web_public_data_synced"] = True
        summary["synced_files_count"] = len(src_files)
    else:
        summary["web_public_data_synced"] = False

    if pub_root is not None:
        _check_brand_assets_and_svgs(pub_root)
        summary["brand_assets_verified"] = True

    return summary


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Assemble and validate IDOLFLIX 4-group catalog.")
    parser.add_argument("--validate-only", action="store_true", help="Validate existing data/ and web/public/data/ offline.")
    parser.add_argument("--live", action="store_true", help="Verify curated metadata live via yt-dlp instead of cache.")
    parser.add_argument("--data-dir", type=Path, default=None, help="Override canonical data directory.")
    args = parser.parse_args(argv)

    if args.validate_only:
        summary = validate_idol_catalog(data_dir=args.data_dir)
    else:
        summary = build_idol_catalog(offline_from_cache=not args.live, data_dir=args.data_dir)

    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
