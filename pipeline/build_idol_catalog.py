"""IDOLFLIX unified 4-group catalog assembler, live-feed/fancam/photo integrator, pruner, and offline validator."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from PIL import Image

_REPO_ROOT = str(Path(__file__).resolve().parent.parent)
if _REPO_ROOT not in sys.path:
    sys.path.insert(0, _REPO_ROOT)

from pipeline.groups import build_all_group_bundles
from pipeline.groups.base import GroupBundle
from pipeline.groups.members_data import build_member_detail_profiles
from pipeline.models import (
    ACTIVE_GROUP_IDS,
    BANNED_GROUP_RE,
    CATEGORY_META_LIST,
    GROUP_ORDER,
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
    SyncMeta,
    assert_no_banned_group,
    assert_no_lecturing_copy,
)
from pipeline.enrich_photo_popularity import enrich_all_photo_galleries
from pipeline.photo_taxonomy import validate_gallery_payload
from pipeline import refresh_latest as _refresh_latest_mod
from pipeline.refresh_latest import (
    build_group_archive_fancams_live,
    seed_caches_from_committed_data,
)

ROOT_DIR = Path(__file__).resolve().parent.parent
DEFAULT_DATA_DIR = ROOT_DIR / "data"
DEFAULT_WEB_PUBLIC_DATA_DIR = ROOT_DIR / "web" / "public" / "data"
DEFAULT_WEB_PUBLIC_DIR = ROOT_DIR / "web" / "public"

MAX_TIER1_BYTES = 450_000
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
    return GroupPhotos.model_validate(raw)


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


def build_hub_index(
    bundles: dict[GroupId, GroupBundle],
    live_feeds: dict[GroupId, GroupLiveFeed],
    photos_by_group: dict[GroupId, GroupPhotos],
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
        items = photos_by_group[gid].items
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


def build_search_index(
    bundles: dict[GroupId, GroupBundle],
    fancams_by_group: dict[GroupId, GroupFancams],
    photos_by_group: dict[GroupId, GroupPhotos],
    profiles_by_group: dict[GroupId, list[MemberDetailProfile]],
) -> list[SearchIndexEntry]:
    entries: list[SearchIndexEntry] = []
    seen_ids: set[str] = set()

    for gid in ACTIVE_GROUP_IDS:
        b = bundles[gid]

        # 1. Members
        for m in profiles_by_group[gid]:
            eid = f"member:{gid}:{m.member_id}"
            seen_ids.add(eid)
            entries.append(
                SearchIndexEntry(
                    id=eid,
                    kind="member",
                    group_id=gid,
                    title_ko=f"{m.full_name_ko} ({m.name_ko})",
                    subtitle_ko=f"{b.meta.title_ko} · {m.position_ko}",
                    member_id=m.member_id,
                    featured_members=[m.name_ko],
                    tags=m.nicknames[:4],
                    thumbnail_url=m.portrait_path,
                    route_hash=f"#/group/{gid}?tab=members&member={m.member_id}",
                )
            )

        # 2. Eras
        for era in b.eras:
            eid = f"era:{gid}:{era.era_id}"
            seen_ids.add(eid)
            entries.append(
                SearchIndexEntry(
                    id=eid,
                    kind="era",
                    group_id=gid,
                    title_ko=f"{era.title_ko} — {era.title_track}",
                    subtitle_ko=f"{b.meta.short_title} · {era.release_date}",
                    era_id=era.era_id,
                    published_at=era.release_date,
                    tags=era.tracks[:6],
                    thumbnail_url=era.cover_path,
                    route_hash=f"#/group/{gid}?tab=timeline&era={era.era_id}",
                )
            )

        # 3. Curated catalog videos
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
                    title_ko=v.title_ko,
                    subtitle_ko=_truncate_140(v.summary_ko),
                    era_id=v.era_id,
                    category=v.category,
                    program_tag=v.program_tag,
                    video_id=v.video_id,
                    channel_name=v.channel_name,
                    published_at=v.published_at,
                    duration_sec=v.duration_sec,
                    view_count=v.view_count,
                    featured_members=v.featured_members,
                    tags=v.tags,
                    thumbnail_url=v.thumbnail_url,
                    hq_thumbnail_url=v.hq_thumbnail_url,
                    route_hash=f"#/group/{gid}?tab=videos&video={v.video_id}",
                )
            )

        # 4. Official Fancams (up to 60 newest per group)
        for fc in fancams_by_group[gid].items[:60]:
            eid = f"fancam:{gid}:{fc.video_id}"
            if eid in seen_ids:
                continue
            seen_ids.add(eid)
            entries.append(
                SearchIndexEntry(
                    id=eid,
                    kind="fancam",
                    group_id=gid,
                    title_ko=fc.title_ko,
                    subtitle_ko=f"{fc.member_name_ko} · {fc.song_title} · {fc.broadcast_show}",
                    era_id=fc.era_id,
                    category="stage_perf",
                    program_tag=fc.program_tag,
                    member_id=fc.member_id,
                    video_id=fc.video_id,
                    channel_name=fc.channel_name,
                    published_at=fc.published_at,
                    duration_sec=fc.duration_sec,
                    view_count=fc.view_count,
                    featured_members=[fc.member_name_ko] if fc.member_name_ko != "전체" else [],
                    tags=[fc.broadcast_show, fc.fancam_type],
                    thumbnail_url=fc.thumbnail_url,
                    hq_thumbnail_url=fc.hq_thumbnail_url,
                    route_hash=f"#/group/{gid}?tab=fancams&member={fc.member_id}&video={fc.video_id}",
                )
            )

        # 5. Photos
        for ph in photos_by_group[gid].items:
            eid = f"photo:{gid}:{ph.photo_id}"
            seen_ids.add(eid)
            entries.append(
                SearchIndexEntry(
                    id=eid,
                    kind="photo",
                    group_id=gid,
                    title_ko=ph.title_ko,
                    subtitle_ko=f"{ph.date_label} · {ph.source_name}",
                    era_id=ph.era_id,
                    photo_id=ph.photo_id,
                    featured_members=ph.member_ids,
                    tags=[ph.kind, ph.date_label],
                    thumbnail_url=ph.thumb_src,
                    route_hash=f"#/group/{gid}?tab=photos&photo={ph.photo_id}",
                )
            )

        # 6. Glossary terms
        for term in b.glossary:
            eid = f"term:{gid}:{term.entry_id}"
            seen_ids.add(eid)
            entries.append(
                SearchIndexEntry(
                    id=eid,
                    kind="term",
                    group_id=gid,
                    title_ko=term.term_ko,
                    subtitle_ko=_truncate_140(term.meaning_ko),
                    era_id=term.era_id,
                    featured_members=term.featured_members,
                    tags=[term.category] + ([term.reading_or_alias] if term.reading_or_alias else []),
                    thumbnail_url=term.photo_path,
                    route_hash=f"#/group/{gid}?tab=glossary&term={term.entry_id}",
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
    updated_metas: list[GroupMeta] = []

    total_videos = 0
    total_fancams = 0
    total_photos = 0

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

        # Hydrate real YouTube view_count onto curated catalog.json videos (and Hub/Search derived from them)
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
        if vc_by_vid:
            hydrated_videos = []
            for v in bundle.catalog.videos:
                live_vc = vc_by_vid.get(v.video_id)
                if live_vc is not None and (v.view_count is None or live_vc > v.view_count):
                    hydrated_videos.append(v.model_copy(update={"view_count": live_vc}))
                else:
                    hydrated_videos.append(v)
            bundle = bundle.model_copy(
                update={"catalog": bundle.catalog.model_copy(update={"videos": hydrated_videos})}
            )

        meta = bundle.meta.model_copy(
            update={
                "fancam_count": fancams.total_count,
                "photo_count": photos.total_count,
            }
        )
        bundle = bundle.model_copy(update={"meta": meta})
        bundles[gid] = bundle
        updated_metas.append(meta)

        coverage = bundle.coverage_report.model_copy(
            update={
                "archive_video_count": archive.total_count,
                "fancam_count": fancams.total_count,
                "photo_count": photos.total_count,
            }
        )

        total_videos += archive.total_count
        total_fancams += fancams.total_count
        total_photos += photos.total_count

        g_dir = out_dir / "groups" / gid
        _write_json_atomic(g_dir / "catalog.json", bundle.catalog.model_dump(mode="json"))
        _write_json_atomic(g_dir / "eras.json", [e.model_dump(mode="json") for e in bundle.eras])
        _write_json_atomic(g_dir / "roadmap.json", bundle.roadmap.model_dump(mode="json"))
        _write_json_atomic(g_dir / "lore_glossary.json", [g.model_dump(mode="json") for g in bundle.glossary])
        _write_json_atomic(g_dir / "members.json", [m.model_dump(mode="json") for m in profiles_by_group[gid]])
        _write_json_atomic(g_dir / "fancams.json", fancams.model_dump(mode="json"))
        _write_json_atomic(g_dir / "photos.json", photos.model_dump(mode="json"))
        _write_json_atomic(g_dir / "live_feed.json", live_feed.model_dump(mode="json"))
        _write_json_atomic(g_dir / "archive.json", archive.model_dump(mode="json"), compact=True)
        _write_json_atomic(g_dir / "coverage_report.json", coverage.model_dump(mode="json"))

    sync_meta = SyncMeta(
        synced_at=now_iso,
        synced_at_kst=now_kst,
        groups=list(ACTIVE_GROUP_IDS),
        total_videos=total_videos,
        total_fancams=total_fancams,
        total_photos=total_photos,
    )
    hub_index = build_hub_index(bundles, live_feeds, photos_by_group, now_iso)
    search_index = build_search_index(bundles, fancams_by_group, photos_by_group, profiles_by_group)

    _write_json_atomic(out_dir / "groups.json", [m.model_dump(mode="json") for m in updated_metas], compact=True)
    _write_json_atomic(out_dir / "sync_meta.json", sync_meta.model_dump(mode="json"))
    _write_json_atomic(out_dir / "hub_index.json", hub_index.model_dump(mode="json"), compact=True)
    _write_json_atomic(out_dir / "search_index.json", [e.model_dump(mode="json") for e in search_index], compact=True)

    _prune_tree_legacy_files(out_dir)

    # Enrich/preserve real view_count & popularity_score on all photos_gallery.json files before mirroring
    enrich_all_photo_galleries(
        data_dir=out_dir,
        mirror_dir=None,
        cache_root=_refresh_latest_mod.CACHE_ROOT,
    )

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

    # Global banned group / mqdefault / lecturing safety across curated JSONs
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
                    if not (web_public_root / rel).exists():
                        raise FileNotFoundError(f"Missing media asset {web_public_root / rel} referenced by {ph.photo_id}")
            for mem in members:
                for rel in (mem.portrait_path, mem.hero_photo_path):
                    if not (web_public_root / rel).exists():
                        raise FileNotFoundError(f"Missing portrait {web_public_root / rel} referenced by {mem.member_id}")
            for era in eras:
                if not (web_public_root / era.cover_path).exists():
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

        group_summaries[gid] = {
            "curated_videos": len(catalog.videos),
            "archive_videos": archive.total_count,
            "fancams": fancams.total_count,
            "photos": photos.total_count,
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
