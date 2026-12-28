"""IDOLFLIX unified multi-tier catalog assembler, archive classifier, and offline validator."""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import re
import sys
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image

_REPO_ROOT = str(Path(__file__).resolve().parent.parent)
if _REPO_ROOT not in sys.path:
    sys.path.insert(0, _REPO_ROOT)

from pipeline.bulk_harvest import BULK_CACHE_DIR, load_bulk_cache
from pipeline.groups.base import GroupBundle, empty_category_counts, normalize_member_refs
from pipeline.groups.hybe import build_hybe_bundles
from pipeline.groups.jyp import build_jyp_bundles
from pipeline.groups.sm import build_sm_bundles
from pipeline.groups.starship import build_starship_bundles
from pipeline.groups.yg_premier import build_yg_premier_bundles
from pipeline.models import (
    ANCHOR_GROUP_SET,
    BANNED_GROUP_RE,
    CATEGORY_META_LIST,
    GROUP_AGENCY_MAP,
    GROUP_GENERATION_MAP,
    GROUP_ORDER,
    VIDEO_CATEGORY_ORDER,
    YOUTUBE_VIDEO_ID_RE,
    ArchiveVideoItem,
    CoverageReport,
    GenerationYearCell,
    GlossaryEntry,
    GroupArchive,
    GroupCatalog,
    GroupDnaAxis,
    GroupDnaProfile,
    GroupId,
    GroupMeta,
    GroupRoadmap,
    HubAtlasOverview,
    HubIndex,
    HubThemedRail,
    HubVideoUnit,
    IdolEra,
    IdolVideo,
    RelationshipCatalog,
    SearchIndexEntry,
    ThumbnailProbeStats,
    UnifiedCoverageReport,
    VideoCategory,
    assert_no_banned_group,
)
from pipeline.ontology_classifier import classify_archive_entry
from pipeline.probe_thumbnails import load_probe_cache
from pipeline.relationships import build_relationship_catalog

ROOT_DIR = Path(__file__).resolve().parent.parent
DEFAULT_DATA_DIR = ROOT_DIR / "data"
DEFAULT_WEB_PUBLIC_DATA_DIR = ROOT_DIR / "web" / "public" / "data"
DEFAULT_WEB_PUBLIC_DIR = ROOT_DIR / "web" / "public"

MAX_TIER1_BYTES = 550_000
TARGET_TIER1_BYTES = 520_000

FLAGSHIP_GROUPS: frozenset[GroupId] = frozenset({"kiiikiii", "illit"})
CORE_ANCHOR_ONLY_GROUPS: frozenset[GroupId] = frozenset(
    {"ive", "seventeen", "shinee", "izone", "stayc"}
)

GROUP_FILENAMES = (
    "catalog.json",
    "eras.json",
    "roadmap.json",
    "lore_glossary.json",
    "archive.json",
    "coverage_report.json",
)

RE_YEAR_PREFIX = re.compile(r"^(20(?:0[89]|1\d|2[0-6]))-")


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
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _truncate_summary(text: str, max_len: int = 95) -> str:
    cleaned = " ".join(text.split()).strip()
    if len(cleaned) <= max_len:
        return cleaned
    return cleaned[: max_len - 1].rstrip() + "…"


def _format_published_at(raw_date: Any) -> str | None:
    if not raw_date:
        return None
    s = str(raw_date).strip()
    if re.match(r"^\d{8}$", s):
        return f"{s[0:4]}-{s[4:6]}-{s[6:8]}"
    if re.match(r"^\d{4}-\d{2}-\d{2}$", s):
        try:
            datetime.strptime(s, "%Y-%m-%d")
            return s
        except ValueError:
            return None
    return None


def _resolve_archive_thumbs(
    video_id: str,
    probe_cache: dict[str, dict[str, Any]],
) -> tuple[str, str]:
    cached = probe_cache.get(video_id)
    if (
        cached
        and cached.get("verified_live")
        and cached.get("tier") in ("maxres", "sd", "hq")
    ):
        t1 = str(cached.get("thumbnail_url") or "")
        t2 = str(cached.get("hq_thumbnail_url") or "")
        if (
            t1
            and t2
            and "mqdefault.jpg" not in t1
            and "mqdefault.jpg" not in t2
        ):
            return t1, t2
    return (
        f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg",
        f"https://i.ytimg.com/vi/{video_id}/sddefault.jpg",
    )


def build_group_archive(
    group_id: GroupId,
    bundle: GroupBundle,
    probe_cache: dict[str, dict[str, Any]],
    *,
    bulk_cache_dir: Path = BULK_CACHE_DIR,
) -> GroupArchive:
    """Classify all bulk-harvested YouTube items for one group into a validated GroupArchive."""
    bulk_data = load_bulk_cache(group_id, cache_dir=bulk_cache_dir)
    curated_by_id: dict[str, IdolVideo] = {v.video_id: v for v in bundle.catalog.videos}

    items: list[ArchiveVideoItem] = []
    seen_ids: set[str] = set()
    cat_counts = empty_category_counts()

    raw_items = bulk_data.get("items", []) if bulk_data else []
    for raw in raw_items:
        if not isinstance(raw, dict):
            continue
        vid = str(raw.get("video_id") or "").strip()
        if not YOUTUBE_VIDEO_ID_RE.match(vid) or vid in seen_ids:
            continue

        title = str(raw.get("title") or "").strip()
        channel_id = str(raw.get("channel_id") or "").strip()
        channel_name = str(raw.get("channel_name") or bundle.meta.title_en).strip()
        if not title or len(channel_id) < 5:
            continue
        if BANNED_GROUP_RE.search(title) or BANNED_GROUP_RE.search(channel_name):
            continue

        is_short_tab = bool(raw.get("is_short_tab"))
        cls = classify_archive_entry(
            raw,
            bundle.meta,
            bundle.eras,
            is_short_tab=is_short_tab,
        )

        curated = curated_by_id.get(vid)
        published_at = _format_published_at(raw.get("published_at"))
        if published_at is None and curated is not None:
            published_at = curated.published_at

        category: VideoCategory = curated.category if curated is not None else cls.category
        era_id = cls.era_id or (curated.era_id if curated is not None else None)
        featured_members = normalize_member_refs(
            list(cls.featured_members)
            if cls.featured_members
            else (list(curated.featured_members) if curated is not None else []),
            bundle.meta.members,
        )
        tags = list(cls.tags)
        if curated is not None:
            for t in curated.tags:
                if t not in tags:
                    tags.append(t)
        tags = tags[:8]

        try:
            dur_sec = max(0, int(raw.get("duration_sec") or 0))
        except (TypeError, ValueError):
            dur_sec = 0
        if dur_sec == 0 and curated is not None:
            dur_sec = curated.duration_sec

        raw_vc = raw.get("view_count")
        try:
            view_count = max(0, int(raw_vc)) if raw_vc is not None else None
        except (TypeError, ValueError):
            view_count = None

        thumb_url, hq_thumb_url = _resolve_archive_thumbs(vid, probe_cache)
        if curated is not None and "mqdefault.jpg" not in curated.thumbnail_url:
            thumb_url = curated.thumbnail_url
            hq_thumb_url = curated.hq_thumbnail_url

        item = ArchiveVideoItem(
            video_id=vid,
            group_id=group_id,
            era_id=era_id,
            category=category,
            title_ko=curated.title_ko if curated is not None else title,
            channel_id=channel_id,
            channel_name=channel_name,
            published_at=published_at,
            duration_sec=dur_sec,
            view_count=view_count,
            featured_members=featured_members,
            tags=tags,
            is_short=cls.is_short,
            thumbnail_url=thumb_url,
            hq_thumbnail_url=hq_thumb_url,
        )
        seen_ids.add(vid)
        items.append(item)
        cat_counts[item.category] += 1

    # Also ensure any curated video absent from bulk cache is preserved in archive
    for vid, curated in curated_by_id.items():
        if vid in seen_ids:
            continue
        item = ArchiveVideoItem(
            video_id=vid,
            group_id=group_id,
            era_id=curated.era_id,
            category=curated.category,
            title_ko=curated.title_ko,
            channel_id=curated.channel_id,
            channel_name=curated.channel_name,
            published_at=curated.published_at,
            duration_sec=curated.duration_sec,
            view_count=None,
            featured_members=normalize_member_refs(list(curated.featured_members), bundle.meta.members),
            tags=list(curated.tags)[:8],
            is_short=curated.category == "shorts_challenge",
            thumbnail_url=curated.thumbnail_url,
            hq_thumbnail_url=curated.hq_thumbnail_url,
        )
        seen_ids.add(vid)
        items.append(item)
        cat_counts[item.category] += 1

    return GroupArchive(
        group_id=group_id,
        total_count=len(items),
        category_counts=cat_counts,
        items=items,
    )


def _hub_unit_from_video(
    video: IdolVideo,
    *,
    summary_max_len: int = 95,
    rank_reason_ko: str | None = None,
) -> HubVideoUnit:
    return HubVideoUnit(
        id=video.video_id,
        video_id=video.video_id,
        group_id=video.group_id,
        agency_id=GROUP_AGENCY_MAP[video.group_id],
        generation=GROUP_GENERATION_MAP[video.group_id],
        era_id=video.era_id,
        category=video.category,
        availability=video.availability,
        title_ko=video.title_ko,
        summary_ko=_truncate_summary(video.summary_ko, summary_max_len),
        stanning_hook_ko=video.stanning_hook_ko,
        channel_name=video.channel_name,
        published_at=video.published_at,
        duration_sec=video.duration_sec,
        featured_members=list(video.featured_members),
        series_title_ko=video.series_title_ko,
        thumbnail_url=video.thumbnail_url,
        hq_thumbnail_url=video.hq_thumbnail_url,
        is_recommended_entry=video.is_recommended_entry,
        rank_reason_ko=rank_reason_ko,
    )


def _video_priority_score(v: IdolVideo) -> tuple[int, int, int, int, int]:
    is_maxres = 1 if "maxresdefault" in v.thumbnail_url else 0
    is_rec = 1 if v.is_recommended_entry else 0
    avail_score = {
        "official_full": 4,
        "official_live_archive": 3,
        "official_performance": 2,
        "official_clip": 1,
    }.get(v.availability, 0)
    is_long = 1 if v.duration_sec >= 120 else 0
    return (is_rec, is_maxres, avail_score, is_long, v.duration_sec)


def _pick_spaced_hub_units(
    bundles: dict[GroupId, GroupBundle],
    *,
    filter_fn: Any,
    max_items: int,
    summary_max_len: int = 95,
    priority_groups: tuple[GroupId, ...] | list[GroupId] = (),
) -> list[HubVideoUnit]:
    ordered_groups: list[GroupId] = list(priority_groups) + [
        gid for gid in GROUP_ORDER if gid not in priority_groups
    ]
    per_group: dict[GroupId, list[HubVideoUnit]] = {gid: [] for gid in ordered_groups}
    for gid in ordered_groups:
        cands = [v for v in bundles[gid].catalog.videos if filter_fn(v)]
        cands.sort(key=_video_priority_score, reverse=True)
        for v in cands[:max_items]:
            per_group[gid].append(_hub_unit_from_video(v, summary_max_len=summary_max_len))

    out: list[HubVideoUnit] = []
    seen_keys: set[tuple[GroupId, str]] = set()
    idx = 0
    while len(out) < max_items:
        added_any = False
        for gid in ordered_groups:
            lst = per_group[gid]
            if idx < len(lst):
                unit = lst[idx]
                key = (unit.group_id, unit.video_id)
                if key not in seen_keys:
                    seen_keys.add(key)
                    out.append(unit)
                    added_any = True
                    if len(out) >= max_items:
                        break
        if not added_any:
            break
        idx += 1
    return out


def _build_atlas_overview(
    bundles: dict[GroupId, GroupBundle],
    archives: dict[GroupId, GroupArchive],
    *,
    summary_max_len: int = 95,
) -> HubAtlasOverview:
    # 1. Sparse generation_year_matrix (2008..2026) combining curated + unique archive dates
    matrix_cells: list[GenerationYearCell] = []
    for gid in GROUP_ORDER:
        bundle = bundles[gid]
        archive = archives[gid]
        gen = GROUP_GENERATION_MAP[gid]

        era_by_year: Counter[int] = Counter()
        for era in bundle.eras:
            m = RE_YEAR_PREFIX.match(era.release_date)
            if m:
                era_by_year[int(m.group(1))] += 1

        seen_vid: set[str] = set()
        vid_by_year: dict[int, dict[VideoCategory, int]] = {}
        total_by_year: Counter[int] = Counter()

        for v in bundle.catalog.videos:
            seen_vid.add(v.video_id)
            m = RE_YEAR_PREFIX.match(v.published_at)
            if not m:
                continue
            yr = int(m.group(1))
            total_by_year[yr] += 1
            if yr not in vid_by_year:
                vid_by_year[yr] = empty_category_counts()
            vid_by_year[yr][v.category] += 1

        for item in archive.items:
            if item.video_id in seen_vid:
                continue
            seen_vid.add(item.video_id)
            if not item.published_at:
                continue
            m = RE_YEAR_PREFIX.match(item.published_at)
            if not m:
                continue
            yr = int(m.group(1))
            total_by_year[yr] += 1
            if yr not in vid_by_year:
                vid_by_year[yr] = empty_category_counts()
            vid_by_year[yr][item.category] += 1

        active_years = sorted(set(total_by_year.keys()) | set(era_by_year.keys()))
        for yr in active_years:
            v_cnt = total_by_year.get(yr, 0)
            e_cnt = era_by_year.get(yr, 0)
            if v_cnt == 0 and e_cnt == 0:
                continue
            matrix_cells.append(
                GenerationYearCell(
                    year=yr,
                    group_id=gid,
                    generation=gen,
                    video_count=v_cnt,
                    era_count=e_cnt,
                    category_counts=vid_by_year.get(yr, empty_category_counts()),
                )
            )

    matrix_cells.sort(key=lambda c: (c.year, GROUP_ORDER.index(c.group_id)))

    # 2. Group DNA Profiles (8 axes truthfully derived via cross-group category log normalization)
    cat_label_map = {c.id: c.short_ko for c in CATEGORY_META_LIST}
    combined_by_group: dict[GroupId, dict[VideoCategory, int]] = {}
    for gid in GROUP_ORDER:
        bundle = bundles[gid]
        archive = archives[gid]

        combined_counts = empty_category_counts()
        seen_vid: set[str] = set()
        for v in bundle.catalog.videos:
            seen_vid.add(v.video_id)
            combined_counts[v.category] += 1
        for item in archive.items:
            if item.video_id in seen_vid:
                continue
            seen_vid.add(item.video_id)
            combined_counts[item.category] += 1
        combined_by_group[gid] = combined_counts

    cat_log_bounds: dict[VideoCategory, tuple[float, float]] = {}
    for cat in VIDEO_CATEGORY_ORDER:
        nonzero_logs = [
            math.log1p(combined_by_group[g][cat])
            for g in GROUP_ORDER
            if combined_by_group[g][cat] > 0
        ]
        if nonzero_logs:
            cat_log_bounds[cat] = (min(nonzero_logs), max(nonzero_logs))
        else:
            cat_log_bounds[cat] = (0.0, 0.0)

    dna_profiles: list[GroupDnaProfile] = []
    for gid in GROUP_ORDER:
        bundle = bundles[gid]
        combined_counts = combined_by_group[gid]
        axes: list[GroupDnaAxis] = []
        for cat in VIDEO_CATEGORY_ORDER:
            cnt = combined_counts[cat]
            lo, hi = cat_log_bounds[cat]
            if cnt <= 0:
                score = 8.0
            elif hi <= lo:
                score = 65.0
            else:
                norm = (math.log1p(cnt) - lo) / (hi - lo)
                score = float(round(26.0 + norm * 70.0))
            axes.append(
                GroupDnaAxis(
                    axis_id=cat,
                    label_ko=cat_label_map[cat],
                    score=score,
                    count=cnt,
                )
            )

        best_rep = sorted(bundle.catalog.videos, key=_video_priority_score, reverse=True)[0]
        dna_profiles.append(
            GroupDnaProfile(
                group_id=gid,
                axes=axes,
                representative_video_id=best_rep.video_id,
            )
        )

    # 3. 27-Group Contact Sheet (1 verified still per group)
    contact_sheet: list[HubVideoUnit] = []
    for gid in GROUP_ORDER:
        cands = sorted(
            bundles[gid].catalog.videos,
            key=lambda v: (
                1 if v.category in ("mv_concept", "stage_perf", "self_variety") else 0,
                *_video_priority_score(v),
            ),
            reverse=True,
        )
        contact_sheet.append(_hub_unit_from_video(cands[0], summary_max_len=summary_max_len))

    return HubAtlasOverview(
        generation_year_matrix=matrix_cells,
        group_dna_profiles=dna_profiles,
        contact_sheet=contact_sheet,
    )


def _build_hub_index(
    bundles: dict[GroupId, GroupBundle],
    archives: dict[GroupId, GroupArchive],
    *,
    random_per_group_cap: int = 3,
    rail_item_cap: int = 12,
    top10_per_group_cap: int = 4,
    summary_max_len: int = 95,
) -> HubIndex:
    # Hero candidates: lead with kiiikiii & illit, then core anchors, then other major groups
    hero_candidates: list[HubVideoUnit] = []
    seen_hero: set[tuple[GroupId, str]] = set()
    hero_priority: list[tuple[GroupId, int]] = [
        ("kiiikiii", 4),
        ("illit", 4),
        ("ive", 2),
        ("seventeen", 2),
        ("shinee", 2),
        ("izone", 2),
        ("stayc", 2),
        *[(gid, 1) for gid in GROUP_ORDER if gid not in ANCHOR_GROUP_SET],
    ]
    for gid, quota in hero_priority:
        cands = sorted(
            bundles[gid].catalog.videos,
            key=lambda v: (
                1 if v.category in ("mv_concept", "self_variety", "stage_perf") else 0,
                *_video_priority_score(v),
            ),
            reverse=True,
        )
        added = 0
        for v in cands:
            key = (gid, v.video_id)
            if key in seen_hero:
                continue
            seen_hero.add(key)
            hero_candidates.append(_hub_unit_from_video(v, summary_max_len=summary_max_len))
            added += 1
            if added >= quota:
                break

    # TOP 10 candidate pool: balanced across all 27 groups & 5 agencies
    top10_pool: list[HubVideoUnit] = []
    seen_top10: set[tuple[GroupId, str]] = set()
    for gid in GROUP_ORDER:
        cands = sorted(bundles[gid].catalog.videos, key=_video_priority_score, reverse=True)
        chosen: list[IdolVideo] = []
        used_cats: set[VideoCategory] = set()
        for v in cands:
            if v.category not in used_cats:
                chosen.append(v)
                used_cats.add(v.category)
            if len(chosen) >= top10_per_group_cap:
                break
        if len(chosen) < top10_per_group_cap:
            for v in cands:
                if v not in chosen:
                    chosen.append(v)
                if len(chosen) >= top10_per_group_cap:
                    break
        for v in chosen:
            key = (gid, v.video_id)
            if key not in seen_top10:
                seen_top10.add(key)
                top10_pool.append(_hub_unit_from_video(v, summary_max_len=summary_max_len))

    # 7 curated themed rails
    fifth_gen_priority: tuple[GroupId, ...] = (
        "kiiikiii",
        "illit",
        "hearts2hearts",
        "babymonster",
        "riize",
        "boynextdoor",
        "tws",
        "zb1",
    )
    themed_rails: list[HubThemedRail] = [
        HubThemedRail(
            rail_id="rail_5th_gen_picks",
            title_ko="키키·아일릿 5세대 입덕 필수",
            subtitle_ko="5세대 대표 키키·아일릿부터 하츠투하츠·베몬·라이즈·보넥도·투어스·제로베이스원까지",
            category_filter=None,
            group_filter=None,
            items=_pick_spaced_hub_units(
                bundles,
                filter_fn=lambda v: GROUP_GENERATION_MAP[v.group_id] == "5th" and v.is_recommended_entry,
                max_items=rail_item_cap,
                summary_max_len=summary_max_len,
                priority_groups=fifth_gen_priority,
            ),
        ),
        HubThemedRail(
            rail_id="rail_self_variety",
            title_ko="자컨 끝판왕 · 고잉 세븐틴 · 1,2,3 IVE · 달방",
            subtitle_ko="웃음 보장 자체 예능 시리즈 첫 화부터 레전드 회차까지",
            category_filter="self_variety",
            group_filter=None,
            items=_pick_spaced_hub_units(
                bundles,
                filter_fn=lambda v: v.category == "self_variety",
                max_items=rail_item_cap,
                summary_max_len=summary_max_len,
                priority_groups=("seventeen", "ive", "kiiikiii", "illit", "bts", "stray_kids", "stayc"),
            ),
        ),
        HubThemedRail(
            rail_id="rail_live_vocal",
            title_ko="라이브·킬링보이스 전설",
            subtitle_ko="딩고 킬링보이스, 잇츠라이브, 리무진서비스, 음방 앵콜 생라이브",
            category_filter="live_vocal",
            group_filter=None,
            items=_pick_spaced_hub_units(
                bundles,
                filter_fn=lambda v: v.category == "live_vocal",
                max_items=rail_item_cap,
                summary_max_len=summary_max_len,
                priority_groups=("shinee", "nmixx", "red_velvet", "babymonster", "ive", "seventeen", "stayc"),
            ),
        ),
        HubThemedRail(
            rail_id="rail_meme_viral",
            title_ko="입덕 밈·웃음 대폭발",
            subtitle_ko="팬덤 안에서 전설로 회자되는 웃음 지뢰·레전드 어록 모먼트",
            category_filter="meme_viral",
            group_filter=None,
            items=_pick_spaced_hub_units(
                bundles,
                filter_fn=lambda v: v.category == "meme_viral",
                max_items=rail_item_cap,
                summary_max_len=summary_max_len,
                priority_groups=("kiiikiii", "illit", "shinee", "seventeen", "nmixx", "izone", "stayc"),
            ),
        ),
        HubThemedRail(
            rail_id="rail_family_special",
            title_ko="대표 입덕 스페셜 · 샤이니·세븐틴·아이브·키키·아일릿",
            subtitle_ko="아이돌플릭스 7대 앵커 그룹의 꼭 봐야 할 입문 필람작 엄선",
            category_filter=None,
            group_filter=None,
            items=_pick_spaced_hub_units(
                bundles,
                filter_fn=lambda v: v.group_id in ANCHOR_GROUP_SET and v.is_recommended_entry,
                max_items=rail_item_cap,
                summary_max_len=summary_max_len,
                priority_groups=("kiiikiii", "illit", "ive", "seventeen", "shinee", "izone", "stayc"),
            ),
        ),
        HubThemedRail(
            rail_id="rail_stage_perf",
            title_ko="무대 장인 · 직캠 · 퍼포먼스",
            subtitle_ko="스튜디오 춤, 연말 시상식 스페셜, 안무 연습실 풀캠 모음",
            category_filter="stage_perf",
            group_filter=None,
            items=_pick_spaced_hub_units(
                bundles,
                filter_fn=lambda v: v.category == "stage_perf",
                max_items=rail_item_cap,
                summary_max_len=summary_max_len,
                priority_groups=("illit", "kiiikiii", "stray_kids", "aespa", "itzy", "enhypen", "izone"),
            ),
        ),
        HubThemedRail(
            rail_id="rail_shorts_challenges",
            title_ko="유행 챌린지 · 입덕 쇼츠 모음",
            subtitle_ko="1분 만에 입덕하는 포인트 안무 챌린지와 케미 숏폼",
            category_filter="shorts_challenge",
            group_filter=None,
            items=_pick_spaced_hub_units(
                bundles,
                filter_fn=lambda v: v.category == "shorts_challenge",
                max_items=rail_item_cap,
                summary_max_len=summary_max_len,
                priority_groups=("kiiikiii", "illit", "hearts2hearts", "ive", "tws", "riize", "boynextdoor"),
            ),
        ),
    ]

    # Balanced random_pool fallback across all 27 groups
    random_pool: list[HubVideoUnit] = []
    seen_rand: set[tuple[GroupId, str]] = set()
    for gid in GROUP_ORDER:
        cands = sorted(bundles[gid].catalog.videos, key=_video_priority_score, reverse=True)
        added = 0
        for v in cands:
            key = (gid, v.video_id)
            if key in seen_rand:
                continue
            seen_rand.add(key)
            random_pool.append(_hub_unit_from_video(v, summary_max_len=summary_max_len))
            added += 1
            if added >= random_per_group_cap:
                break

    atlas_overview = _build_atlas_overview(
        bundles,
        archives,
        summary_max_len=summary_max_len,
    )

    return HubIndex(
        generated_at=datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        categories=CATEGORY_META_LIST,
        hero_candidates=hero_candidates,
        top10_pool=top10_pool,
        themed_rails=themed_rails,
        random_pool=random_pool,
        atlas_overview=atlas_overview,
    )


def _link_glossary_terms(
    video: IdolVideo,
    glossary: list[GlossaryEntry],
) -> list[str]:
    linked: list[str] = []
    v_members = set(video.featured_members)
    hay = f"{video.title_ko} {video.summary_ko} {' '.join(video.tags)}".lower()

    for g in glossary:
        if g.origin_video_id == video.video_id:
            if g.term_ko not in linked:
                linked.append(g.term_ko)
    for g in glossary:
        if g.term_ko in linked:
            continue
        term_low = g.term_ko.split("(")[0].strip().lower()
        era_match = g.era_id == video.era_id
        member_match = bool(v_members & set(g.featured_members))
        text_match = len(term_low) >= 2 and term_low in hay
        if text_match or (era_match and member_match):
            linked.append(g.term_ko)
        if len(linked) >= 5:
            break
    return linked[:5]


def _build_search_index(bundles: dict[GroupId, GroupBundle]) -> list[dict[str, Any]]:
    entries: list[dict[str, Any]] = []
    for gid in GROUP_ORDER:
        bundle = bundles[gid]
        for v in bundle.catalog.videos:
            entry = SearchIndexEntry(
                id=v.video_id,
                kind="video",
                group_id=gid,
                agency_id=GROUP_AGENCY_MAP[gid],
                generation=GROUP_GENERATION_MAP[gid],
                era_id=v.era_id,
                category=v.category,
                availability=v.availability,
                title_ko=v.title_ko,
                channel_name=v.channel_name,
                summary_ko=_truncate_summary(v.summary_ko, 110),
                published_at=v.published_at,
                duration_sec=v.duration_sec,
                featured_members=list(v.featured_members),
                tags=list(v.tags),
                series_title_ko=v.series_title_ko,
                thumbnail_url=v.thumbnail_url,
                hq_thumbnail_url=v.hq_thumbnail_url,
                glossary_terms=_link_glossary_terms(v, bundle.glossary),
            )
            entries.append(entry.model_dump(mode="json"))
    return entries


def _build_glossary_index(bundles: dict[GroupId, GroupBundle]) -> list[dict[str, Any]]:
    entries: list[dict[str, Any]] = []
    for gid in GROUP_ORDER:
        for g in bundles[gid].glossary:
            entries.append(g.model_dump(mode="json"))
    return entries


def _mirror_data_to_web_public(data_dir: Path, web_public_dir: Path) -> None:
    if web_public_dir.exists():
        for existing in list(web_public_dir.rglob("*.json")):
            rel = existing.relative_to(web_public_dir)
            if not (data_dir / rel).exists():
                existing.unlink()

    for src in data_dir.rglob("*.json"):
        rel = src.relative_to(data_dir)
        dst = web_public_dir / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        tmp = dst.with_name(f"{dst.name}.{os.getpid()}.tmp")
        tmp.write_bytes(src.read_bytes())
        os.replace(tmp, dst)


def assemble_all_bundles(*, offline_from_cache: bool = True) -> dict[GroupId, GroupBundle]:
    bundles: dict[GroupId, GroupBundle] = {}
    bundles.update(build_starship_bundles(offline_from_cache=offline_from_cache))
    bundles.update(build_hybe_bundles(offline_from_cache=offline_from_cache))
    bundles.update(build_sm_bundles(offline_from_cache=offline_from_cache))
    bundles.update(build_jyp_bundles(offline_from_cache=offline_from_cache))
    bundles.update(build_yg_premier_bundles(offline_from_cache=offline_from_cache))
    missing = [gid for gid in GROUP_ORDER if gid not in bundles]
    if missing:
        raise ValueError(f"Missing GroupBundles: {missing}")
    return {gid: bundles[gid] for gid in GROUP_ORDER}


def build_idol_catalog(
    *,
    offline_from_cache: bool = True,
    data_dir: Path | None = None,
    web_public_dir: Path | None = None,
    bulk_cache_dir: Path = BULK_CACHE_DIR,
) -> dict[str, Any]:
    out_dir = data_dir or DEFAULT_DATA_DIR
    pub_dir = (
        web_public_dir
        if web_public_dir is not None
        else (DEFAULT_WEB_PUBLIC_DATA_DIR if data_dir is None else None)
    )

    bundles = assemble_all_bundles(offline_from_cache=offline_from_cache)
    probe_cache = load_probe_cache()
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    archives: dict[GroupId, GroupArchive] = {}
    updated_coverages: dict[GroupId, CoverageReport] = {}

    for gid in GROUP_ORDER:
        bundle = bundles[gid]
        archive = build_group_archive(
            gid,
            bundle,
            probe_cache,
            bulk_cache_dir=bulk_cache_dir,
        )
        archives[gid] = archive
        cov = bundle.coverage_report.model_copy(
            update={"archive_video_count": archive.total_count}
        )
        updated_coverages[gid] = cov

        group_dir = out_dir / "groups" / gid
        _write_json_atomic(group_dir / "catalog.json", bundle.catalog.model_dump(mode="json"))
        _write_json_atomic(
            group_dir / "eras.json",
            [e.model_dump(mode="json") for e in bundle.eras],
        )
        _write_json_atomic(group_dir / "roadmap.json", bundle.roadmap.model_dump(mode="json"))
        _write_json_atomic(
            group_dir / "lore_glossary.json",
            [g.model_dump(mode="json") for g in bundle.glossary],
        )
        _write_json_atomic(
            group_dir / "archive.json",
            archive.model_dump(mode="json"),
            compact=True,
        )
        _write_json_atomic(
            group_dir / "coverage_report.json",
            cov.model_dump(mode="json"),
        )

    # Build Tier-1 groups.json payload (attaching archive_video_count for UI totals)
    groups_payload: list[dict[str, Any]] = []
    for gid in GROUP_ORDER:
        g_dict = bundles[gid].meta.model_dump(mode="json")
        g_dict["archive_video_count"] = archives[gid].total_count
        groups_payload.append(g_dict)

    rel_catalog = build_relationship_catalog(bundles)
    rel_payload = rel_catalog.model_dump(mode="json")

    groups_compact_bytes = len(
        json.dumps(groups_payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    )
    rel_compact_bytes = len(
        json.dumps(rel_payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    )

    # Adaptive Tier-1 Cap Loop (strictly < 550,000 bytes)
    hub_index: HubIndex | None = None
    compact_tier1 = False
    for rand_cap, rail_cap, sum_len, top10_cap in (
        (3, 12, 95, 4),
        (2, 10, 90, 3),
        (2, 8, 80, 3),
        (1, 7, 72, 2),
        (1, 6, 60, 2),
    ):
        cand_hub = _build_hub_index(
            bundles,
            archives,
            random_per_group_cap=rand_cap,
            rail_item_cap=rail_cap,
            top10_per_group_cap=top10_cap,
            summary_max_len=sum_len,
        )
        groups_pretty_len = len(
            json.dumps(groups_payload, ensure_ascii=False, indent=2).encode("utf-8")
        )
        rel_pretty_len = len(
            json.dumps(rel_payload, ensure_ascii=False, indent=2).encode("utf-8")
        )
        hub_pretty_len = len(
            json.dumps(cand_hub.model_dump(mode="json"), ensure_ascii=False, indent=2).encode(
                "utf-8"
            )
        )
        if groups_pretty_len + rel_pretty_len + hub_pretty_len <= TARGET_TIER1_BYTES:
            hub_index = cand_hub
            compact_tier1 = False
            break

        hub_compact_len = len(
            json.dumps(
                cand_hub.model_dump(mode="json"), ensure_ascii=False, separators=(",", ":")
            ).encode("utf-8")
        )
        hub_index = cand_hub
        compact_tier1 = True
        if groups_compact_bytes + rel_compact_bytes + hub_compact_len <= TARGET_TIER1_BYTES:
            break

    assert hub_index is not None
    _write_json_atomic(out_dir / "groups.json", groups_payload, compact=compact_tier1)
    _write_json_atomic(
        out_dir / "hub_index.json",
        hub_index.model_dump(mode="json"),
        compact=compact_tier1,
    )
    _write_json_atomic(out_dir / "relationships.json", rel_payload, compact=compact_tier1)

    # Tier-1.5 search_index.json & glossary_index.json
    search_payload = _build_search_index(bundles)
    glossary_payload = _build_glossary_index(bundles)
    _write_json_atomic(out_dir / "search_index.json", search_payload, compact=True)
    _write_json_atomic(out_dir / "glossary_index.json", glossary_payload, compact=True)

    # Aggregate UnifiedCoverageReport
    agg_probe = ThumbnailProbeStats(
        verified_live_count=sum(
            updated_coverages[gid].thumbnail_probe_stats.verified_live_count for gid in GROUP_ORDER
        ),
        optimistic_fallback_count=0,
        maxres_count=sum(
            updated_coverages[gid].thumbnail_probe_stats.maxres_count for gid in GROUP_ORDER
        ),
        sd_count=sum(
            updated_coverages[gid].thumbnail_probe_stats.sd_count for gid in GROUP_ORDER
        ),
        hq_count=sum(
            updated_coverages[gid].thumbnail_probe_stats.hq_count for gid in GROUP_ORDER
        ),
        mq_count=0,
        rejected_count=sum(
            updated_coverages[gid].thumbnail_probe_stats.rejected_count for gid in GROUP_ORDER
        ),
    )

    unified_cov = UnifiedCoverageReport(
        generated_at=now_iso,
        total_groups=len(GROUP_ORDER),
        total_videos=sum(updated_coverages[gid].total_videos for gid in GROUP_ORDER),
        total_eras=sum(updated_coverages[gid].era_count for gid in GROUP_ORDER),
        total_glossary_entries=sum(updated_coverages[gid].glossary_count for gid in GROUP_ORDER),
        groups=updated_coverages,
        overall_thumbnail_probe=agg_probe,
        total_archive_videos=sum(archives[gid].total_count for gid in GROUP_ORDER),
    )
    _write_json_atomic(out_dir / "unified_coverage.json", unified_cov.model_dump(mode="json"))

    if pub_dir is not None:
        _mirror_data_to_web_public(out_dir, pub_dir)

    return validate_idol_catalog(
        data_dir=out_dir,
        web_public_dir=pub_dir,
        web_public_root=DEFAULT_WEB_PUBLIC_DIR if data_dir is None else None,
    )


def _check_brand_assets_and_svgs(web_public_root: Path) -> None:
    if not web_public_root.exists():
        raise FileNotFoundError(f"web/public directory missing: {web_public_root}")

    svg_files = list(web_public_root.rglob("*.svg"))
    if svg_files:
        raise ValueError(f"Forbidden .svg file(s) found in {web_public_root}: {svg_files}")

    dist_dir = web_public_root.parent / "dist"
    if dist_dir.exists():
        dist_svgs = list(dist_dir.rglob("*.svg"))
        if dist_svgs:
            raise ValueError(f"Forbidden .svg file(s) found in {dist_dir}: {dist_svgs}")

    required_assets = [
        web_public_root / "favicon.ico",
        web_public_root / "og-image.png",
        web_public_root / "manifest.webmanifest",
        web_public_root / "brand" / "idolflix-logo.png",
        web_public_root / "icons" / "favicon-16.png",
        web_public_root / "icons" / "favicon-32.png",
        web_public_root / "icons" / "apple-touch-icon-180.png",
        web_public_root / "icons" / "icon-192.png",
        web_public_root / "icons" / "icon-512.png",
    ]
    for p in required_assets:
        if not p.exists():
            raise FileNotFoundError(f"Missing required brand/PWA asset: {p}")

    for gid in GROUP_ORDER:
        logo_path = web_public_root / "brand" / f"{gid}.png"
        if not logo_path.exists():
            raise FileNotFoundError(f"Missing group brand logo PNG: {logo_path}")
        arr = np.asarray(Image.open(logo_path).convert("RGBA"))
        mask = arr[:, :, 3] > 40
        if not np.any(mask):
            raise ValueError(f"Brand logo {logo_path} has no opaque pixels")
        rgb = arr[mask][:, :3].astype(float) / 255.0
        avg_lum = float((0.2126 * rgb[:, 0] + 0.7152 * rgb[:, 1] + 0.0722 * rgb[:, 2]).mean())
        if avg_lum < 0.35:
            raise ValueError(
                f"Brand logo {logo_path} opaque avg luminance {avg_lum:.3f} < 0.35"
            )


def _validate_single_data_tree(tree_dir: Path) -> dict[str, Any]:
    if not tree_dir.exists():
        raise FileNotFoundError(f"Data directory does not exist: {tree_dir}")

    groups_path = tree_dir / "groups.json"
    hub_path = tree_dir / "hub_index.json"
    rel_path = tree_dir / "relationships.json"
    search_path = tree_dir / "search_index.json"
    glossary_path = tree_dir / "glossary_index.json"
    unified_cov_path = tree_dir / "unified_coverage.json"

    for p in (groups_path, hub_path, rel_path, search_path, glossary_path, unified_cov_path):
        if not p.exists():
            raise FileNotFoundError(f"Missing required catalog file: {p}")

    tier1_bytes = groups_path.stat().st_size + hub_path.stat().st_size + rel_path.stat().st_size
    if tier1_bytes >= MAX_TIER1_BYTES:
        raise ValueError(
            f"Tier-1 size limit exceeded in {tree_dir}: "
            f"groups+hub+relationships = {tier1_bytes} bytes (limit < {MAX_TIER1_BYTES})"
        )

    raw_groups = json.loads(groups_path.read_text(encoding="utf-8"))
    groups_meta = [GroupMeta.model_validate(x) for x in raw_groups]
    if len(groups_meta) != 27 or {m.group_id for m in groups_meta} != set(GROUP_ORDER):
        raise ValueError("groups.json must contain all 27 canonical groups")

    hub = HubIndex.model_validate(json.loads(hub_path.read_text(encoding="utf-8")))
    rel_cat = RelationshipCatalog.model_validate(json.loads(rel_path.read_text(encoding="utf-8")))
    search_entries = [
        SearchIndexEntry.model_validate(x)
        for x in json.loads(search_path.read_text(encoding="utf-8"))
    ]
    glossary_index = [
        GlossaryEntry.model_validate(x)
        for x in json.loads(glossary_path.read_text(encoding="utf-8"))
    ]
    unified_cov = UnifiedCoverageReport.model_validate(
        json.loads(unified_cov_path.read_text(encoding="utf-8"))
    )

    if {e.group_id for e in search_entries} != set(GROUP_ORDER):
        raise ValueError("search_index.json does not cover all 27 groups")
    if {g.group_id for g in glossary_index} != set(GROUP_ORDER):
        raise ValueError("glossary_index.json does not cover all 27 groups")
    if unified_cov.total_groups != 27:
        raise ValueError(f"unified_coverage.total_groups must be 27, got {unified_cov.total_groups}")
    if unified_cov.total_videos < 800:
        raise ValueError(f"total_videos {unified_cov.total_videos} < 800")
    if unified_cov.total_archive_videos < 10_000:
        raise ValueError(f"total_archive_videos {unified_cov.total_archive_videos} < 10,000")
    if unified_cov.total_glossary_entries < 250:
        raise ValueError(f"total_glossary_entries {unified_cov.total_glossary_entries} < 250")
    if unified_cov.overall_thumbnail_probe.mq_count != 0:
        raise ValueError(f"mq_count != 0: {unified_cov.overall_thumbnail_probe.mq_count}")
    if unified_cov.overall_thumbnail_probe.optimistic_fallback_count != 0:
        raise ValueError("optimistic_fallback_count != 0")

    # Global string safety checks across all JSON files in tree_dir
    for fp in tree_dir.rglob("*.json"):
        raw_text = fp.read_text(encoding="utf-8")
        if BANNED_GROUP_RE.search(raw_text):
            raise ValueError(f"Forbidden excluded group reference found in {fp}")
        if "mqdefault.jpg" in raw_text:
            raise ValueError(f"Forbidden mqdefault.jpg URL found in {fp}")

    catalog_vids_by_group: dict[GroupId, set[str]] = {}
    group_summaries: dict[str, Any] = {}

    for gid in GROUP_ORDER:
        g_dir = tree_dir / "groups" / gid
        for fn in GROUP_FILENAMES:
            fp = g_dir / fn
            if not fp.exists():
                raise FileNotFoundError(f"Missing Tier-2 file: {fp}")

        catalog = GroupCatalog.model_validate(
            json.loads((g_dir / "catalog.json").read_text(encoding="utf-8"))
        )
        eras = [
            IdolEra.model_validate(x)
            for x in json.loads((g_dir / "eras.json").read_text(encoding="utf-8"))
        ]
        roadmap = GroupRoadmap.model_validate(
            json.loads((g_dir / "roadmap.json").read_text(encoding="utf-8"))
        )
        glossary = [
            GlossaryEntry.model_validate(x)
            for x in json.loads((g_dir / "lore_glossary.json").read_text(encoding="utf-8"))
        ]
        archive = GroupArchive.model_validate(
            json.loads((g_dir / "archive.json").read_text(encoding="utf-8"))
        )
        cov = CoverageReport.model_validate(
            json.loads((g_dir / "coverage_report.json").read_text(encoding="utf-8"))
        )

        assert_no_banned_group(catalog, f"{gid}.catalog")
        assert_no_banned_group(eras, f"{gid}.eras")
        assert_no_banned_group(roadmap, f"{gid}.roadmap")
        assert_no_banned_group(glossary, f"{gid}.glossary")
        assert_no_banned_group(archive, f"{gid}.archive")

        if cov.thumbnail_probe_stats.mq_count != 0:
            raise ValueError(f"{gid}: mq_count != 0")
        if cov.thumbnail_probe_stats.optimistic_fallback_count != 0:
            raise ValueError(f"{gid}: optimistic_fallback_count != 0")

        valid_vids = {v.video_id for v in catalog.videos}
        catalog_vids_by_group[gid] = valid_vids
        active_cats = {v.category for v in catalog.videos}

        # Referential integrity checks
        for ser in catalog.self_variety_series:
            if ser.starter_video_id not in valid_vids:
                raise ValueError(f"{gid}: starter_video_id {ser.starter_video_id} not in catalog")
            for ep_vid in ser.episode_video_ids:
                if ep_vid not in valid_vids:
                    raise ValueError(f"{gid}: episode_video_id {ep_vid} not in catalog")
        for era in eras:
            for kvid in era.key_video_ids:
                if kvid not in valid_vids:
                    raise ValueError(f"{gid}: era {era.era_id} key_video_id {kvid} not in catalog")
        for step in roadmap.steps:
            for rvid in step.recommended_video_ids:
                if rvid not in valid_vids:
                    raise ValueError(
                        f"{gid}: roadmap step {step.step_number} recommended_video_id {rvid} not in catalog"
                    )
        for pair in roadmap.chemistry_pairs:
            if pair.highlight_video_id is not None and pair.highlight_video_id not in valid_vids:
                raise ValueError(
                    f"{gid}: chemistry pair {pair.pair_id} highlight_video_id {pair.highlight_video_id} not in catalog"
                )
        for entry in glossary:
            if entry.origin_video_id is not None and entry.origin_video_id not in valid_vids:
                raise ValueError(
                    f"{gid}: glossary {entry.entry_id} origin_video_id {entry.origin_video_id} not in catalog"
                )

        # Tier-specific quantitative gates
        if gid in FLAGSHIP_GROUPS:
            if len(catalog.videos) < 60 or len(active_cats) < 7 or len(glossary) < 15:
                raise ValueError(
                    f"{gid} flagship gate failed: videos={len(catalog.videos)}, cats={len(active_cats)}, glossary={len(glossary)}"
                )
            if len(roadmap.chemistry_pairs) < 2:
                raise ValueError(f"{gid}: flagship chemistry_pairs < 2")
        elif gid in CORE_ANCHOR_ONLY_GROUPS:
            if (
                len(catalog.videos) < 35
                or len(active_cats) < 7
                or len(glossary) < 12
                or len(eras) < 4
            ):
                raise ValueError(
                    f"{gid} core anchor gate failed: videos={len(catalog.videos)}, cats={len(active_cats)}, glossary={len(glossary)}, eras={len(eras)}"
                )
            if len(roadmap.chemistry_pairs) < 2:
                raise ValueError(f"{gid}: core anchor chemistry_pairs < 2")
        elif gid == "hearts2hearts":
            if len(catalog.videos) < 15 or len(glossary) < 8 or len(eras) < 2:
                raise ValueError(
                    f"{gid} gate failed: videos={len(catalog.videos)}, glossary={len(glossary)}, eras={len(eras)}"
                )
        else:
            if (
                len(catalog.videos) < 20
                or len(active_cats) < 6
                or len(glossary) < 8
                or len(eras) < 3
                or len(roadmap.chemistry_pairs) < 1
            ):
                raise ValueError(
                    f"{gid} major gate failed: videos={len(catalog.videos)}, cats={len(active_cats)}, glossary={len(glossary)}, eras={len(eras)}"
                )

        group_summaries[gid] = {
            "videos": len(catalog.videos),
            "archive_videos": archive.total_count,
            "eras": len(eras),
            "glossary": len(glossary),
            "chemistry_pairs": len(roadmap.chemistry_pairs),
        }

    # Verify every RelationshipCatalog bridge_video exists in its group's catalog
    for rel in rel_cat.relationships:
        for br in rel.bridge_videos:
            if br.video_id not in catalog_vids_by_group[br.group_id]:
                raise ValueError(
                    f"Relationship {rel.id} bridge_video {br.group_id}/{br.video_id} not in catalog"
                )

    return {
        "tier1_bytes": tier1_bytes,
        "groups_json_bytes": groups_path.stat().st_size,
        "hub_index_json_bytes": hub_path.stat().st_size,
        "relationships_json_bytes": rel_path.stat().st_size,
        "search_index_json_bytes": search_path.stat().st_size,
        "glossary_index_json_bytes": glossary_path.stat().st_size,
        "total_groups": unified_cov.total_groups,
        "total_videos": unified_cov.total_videos,
        "total_archive_videos": unified_cov.total_archive_videos,
        "total_eras": unified_cov.total_eras,
        "total_glossary_entries": unified_cov.total_glossary_entries,
        "total_relationships": len(rel_cat.relationships),
        "themed_rails_count": len(hub.themed_rails),
        "contact_sheet_count": len(hub.atlas_overview.contact_sheet),
        "dna_profiles_count": len(hub.atlas_overview.group_dna_profiles),
        "generation_year_cells_count": len(hub.atlas_overview.generation_year_matrix),
        "groups": group_summaries,
    }


def validate_idol_catalog(
    *,
    data_dir: Path | None = None,
    web_public_dir: Path | None = None,
    web_public_root: Path | None = None,
) -> dict[str, Any]:
    src_dir = data_dir or DEFAULT_DATA_DIR
    pub_dir = (
        web_public_dir
        if web_public_dir is not None
        else (DEFAULT_WEB_PUBLIC_DATA_DIR if data_dir is None else None)
    )
    pub_root = (
        web_public_root
        if web_public_root is not None
        else (DEFAULT_WEB_PUBLIC_DIR if data_dir is None else None)
    )

    summary = _validate_single_data_tree(src_dir)

    if pub_dir is not None:
        _validate_single_data_tree(pub_dir)
        src_files = sorted(p.relative_to(src_dir) for p in src_dir.rglob("*.json"))
        pub_files = sorted(p.relative_to(pub_dir) for p in pub_dir.rglob("*.json"))
        if src_files != pub_files:
            raise ValueError(
                f"File tree mismatch between {src_dir} and {pub_dir}: "
                f"missing_in_pub={set(src_files) - set(pub_files)}, extra_in_pub={set(pub_files) - set(src_files)}"
            )
        for rel in src_files:
            if _sha256_file(src_dir / rel) != _sha256_file(pub_dir / rel):
                raise ValueError(
                    f"SHA-256 mismatch for {rel} between {src_dir} and {pub_dir}"
                )
        summary["web_public_data_synced"] = True
        summary["synced_files_count"] = len(src_files)
    else:
        summary["web_public_data_synced"] = False

    if pub_root is not None:
        _check_brand_assets_and_svgs(pub_root)
        summary["brand_assets_verified"] = True

    return summary


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Assemble and validate IDOLFLIX 5-agency / 27-group catalog and 25,000+ archive."
    )
    parser.add_argument(
        "--validate-only",
        action="store_true",
        help="Validate existing data/ and web/public/data/ strictly offline.",
    )
    parser.add_argument(
        "--live",
        action="store_true",
        help="Verify metadata live via yt-dlp & thumbnail HEAD probes instead of using cache.",
    )
    parser.add_argument(
        "--data-dir",
        type=Path,
        default=None,
        help="Override canonical data output directory.",
    )
    args = parser.parse_args(argv)

    if args.validate_only:
        summary = validate_idol_catalog(data_dir=args.data_dir)
    else:
        summary = build_idol_catalog(
            offline_from_cache=not args.live,
            data_dir=args.data_dir,
        )

    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
