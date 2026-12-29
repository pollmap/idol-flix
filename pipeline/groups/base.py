from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Optional

from pydantic import BaseModel, Field

from pipeline.models import (
    ANCHOR_GROUP_SET,
    GROUP_AGENCY_MAP,
    GROUP_GENERATION_MAP,
    VIDEO_CATEGORY_ORDER,
    ChemistryPair,
    CoverageReport,
    GlossaryEntry,
    GroupCatalog,
    GroupId,
    GroupMeta,
    GroupRoadmap,
    IdolEra,
    IdolVideo,
    MemberProfile,
    PlatformEcosystemItem,
    ProgramTag,
    RoadmapStep,
    SelfVarietySeries,
    ThumbnailProbeStats,
    VideoAvailability,
    VideoCategory,
    validate_video_id,
)
from pipeline.ontology_classifier import classify_program_tag
from pipeline.probe_thumbnails import resolve_thumbnails_for_ids
from pipeline.youtube_verifier import extract_video_id, verify_videos_for_group

logger = logging.getLogger(__name__)


class CuratedVideoSeed(BaseModel):
    video_id: str
    era_id: str = Field(min_length=1)
    category: VideoCategory
    program_tag: Optional[ProgramTag] = None
    availability: VideoAvailability = "official_full"
    title_ko: Optional[str] = None
    series_id: Optional[str] = None
    series_title_ko: Optional[str] = None
    episode_index: Optional[int] = Field(default=None, ge=1)
    featured_members: list[str] = Field(default_factory=list)
    tags: list[str] = Field(default_factory=list)
    summary_ko: str = Field(min_length=1)
    stanning_hook_ko: str = Field(min_length=1)
    is_recommended_entry: bool = False
    view_count: Optional[int] = Field(default=None, ge=0)


class GroupBundle(BaseModel):
    group_id: GroupId
    meta: GroupMeta
    catalog: GroupCatalog
    eras: list[IdolEra]
    roadmap: GroupRoadmap
    glossary: list[GlossaryEntry]
    thumbnail_probe_stats: ThumbnailProbeStats
    coverage_report: CoverageReport
    dropped_video_ids: list[str] = Field(default_factory=list)


def empty_category_counts() -> dict[VideoCategory, int]:
    return {cat: 0 for cat in VIDEO_CATEGORY_ORDER}


def normalize_member_refs(
    refs: list[str],
    members: list[MemberProfile],
) -> list[str]:
    """Normalize member_id / name_en / name_ko references to canonical Korean name_ko."""
    lookup: dict[str, str] = {}
    for m in members:
        lookup[m.member_id.strip().lower()] = m.name_ko
        lookup[m.name_en.strip().lower()] = m.name_ko
        lookup[m.name_ko.strip().lower()] = m.name_ko

    out: list[str] = []
    seen: set[str] = set()
    for raw in refs:
        cleaned = str(raw or "").strip()
        if not cleaned:
            continue
        canonical = lookup.get(cleaned.lower(), cleaned)
        if canonical not in seen:
            seen.add(canonical)
            out.append(canonical)
    return out


def build_group_bundle(
    *,
    group_id: GroupId,
    debut_date: str,
    years_label: str,
    title_ko: str,
    short_title: str,
    title_en: str,
    fandom_name: str,
    lightstick_name: str,
    accent_color: str,
    summary_ko: str,
    members: list[MemberProfile],
    platform_ecosystem: list[PlatformEcosystemItem],
    eras: list[IdolEra],
    video_seeds: list[CuratedVideoSeed],
    roadmap_steps: list[RoadmapStep],
    glossary_entries: list[GlossaryEntry],
    self_variety_series: list[SelfVarietySeries] | None = None,
    chemistry_pairs: list[ChemistryPair] | None = None,
    hero_photo_path: Optional[str] = None,
    latest_era_id: Optional[str] = None,
    offline_from_cache: bool = False,
    strict_channel_check: bool = True,
    strict_missing: bool = False,
    min_duration_sec: int = 8,
) -> GroupBundle:
    """
    Shared builder helper for group modules (M2a-M2e).
    Verifies candidate YouTube videos via youtube_verifier, probes thumbnails via probe_thumbnails,
    assigns real verified metadata (never invented dates/durations), and emits validated
    GroupMeta, GroupCatalog, list[IdolEra], GroupRoadmap, list[GlossaryEntry], and CoverageReport.
    """
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    era_id_set = {e.era_id for e in eras}
    for e in eras:
        if e.group_id != group_id:
            raise ValueError(f"Era {e.era_id!r} has group_id={e.group_id}, expected {group_id}")

    # Normalize seed video_ids
    normalized_seeds: list[CuratedVideoSeed] = []
    seen_seed_ids: set[str] = set()
    for seed in video_seeds:
        vid = validate_video_id(extract_video_id(seed.video_id), f"{group_id}.video_id")
        if seed.era_id not in era_id_set:
            raise ValueError(
                f"{group_id}: CuratedVideoSeed({vid}) references unknown era_id={seed.era_id!r}"
            )
        if vid in seen_seed_ids:
            continue
        seen_seed_ids.add(vid)
        normalized_seeds.append(seed.model_copy(update={"video_id": vid}))

    verified_yt = verify_videos_for_group(
        group_id,
        normalized_seeds,
        offline_from_cache=offline_from_cache,
        strict_channel_check=strict_channel_check,
        min_duration_sec=min_duration_sec,
    )

    thumb_map, thumb_stats = resolve_thumbnails_for_ids(
        list(verified_yt.keys()),
        allow_network=not offline_from_cache,
    )

    videos: list[IdolVideo] = []
    dropped_ids: list[str] = []
    cat_counts = empty_category_counts()

    for seed in normalized_seeds:
        vid = seed.video_id
        yt = verified_yt.get(vid)
        thumb = thumb_map.get(vid)
        if yt is None or thumb is None or not thumb.get("verified_live"):
            dropped_ids.append(vid)
            continue

        resolved_title = (seed.title_ko or yt.title).strip()
        resolved_program_tag = seed.program_tag or classify_program_tag(
            resolved_title,
            yt.channel_name,
            seed.category,
            is_short=(seed.category == "shorts" or yt.duration_sec <= 75),
        )
        resolved_views = yt.view_count if yt.view_count is not None else seed.view_count
        video = IdolVideo(
            video_id=vid,
            group_id=group_id,
            era_id=seed.era_id,
            category=seed.category,
            program_tag=resolved_program_tag,
            availability=seed.availability,
            title_ko=resolved_title,
            channel_id=yt.channel_id,
            channel_name=yt.channel_name,
            published_at=yt.published_at,
            duration_sec=yt.duration_sec,
            view_count=resolved_views,
            series_id=seed.series_id,
            series_title_ko=seed.series_title_ko,
            episode_index=seed.episode_index,
            featured_members=normalize_member_refs(seed.featured_members, members),
            tags=seed.tags,
            summary_ko=seed.summary_ko,
            stanning_hook_ko=seed.stanning_hook_ko,
            thumbnail_url=str(thumb["thumbnail_url"]),
            hq_thumbnail_url=str(thumb["hq_thumbnail_url"]),
            is_recommended_entry=seed.is_recommended_entry,
        )
        videos.append(video)
        cat_counts[video.category] += 1

    if dropped_ids:
        msg = f"{group_id}: {len(dropped_ids)} video(s) dropped due to verification/thumbnail failure: {dropped_ids}"
        if strict_missing:
            raise ValueError(msg)
        logger.warning(msg)

    valid_video_ids = {v.video_id for v in videos}

    # Filter SelfVarietySeries safely against valid_video_ids
    clean_series: list[SelfVarietySeries] = []
    for ser in self_variety_series or []:
        if ser.group_id != group_id:
            raise ValueError(f"SelfVarietySeries({ser.series_id}) has mismatched group_id={ser.group_id}")
        ep_ids = [vid for vid in ser.episode_video_ids if vid in valid_video_ids]
        if not ep_ids:
            if strict_missing:
                raise ValueError(f"{group_id}: SelfVarietySeries({ser.series_id}) has no verified episode_video_ids")
            continue
        starter = ser.starter_video_id if ser.starter_video_id in valid_video_ids else ep_ids[0]
        clean_series.append(
            ser.model_copy(
                update={"starter_video_id": starter, "episode_video_ids": ep_ids}
            )
        )

    # Filter Eras key_video_ids against valid_video_ids
    clean_eras: list[IdolEra] = []
    for era in eras:
        key_vids = [vid for vid in era.key_video_ids if vid in valid_video_ids]
        if not key_vids:
            key_vids = [v.video_id for v in videos if v.era_id == era.era_id][:4]
        clean_eras.append(
            era.model_copy(
                update={
                    "key_video_ids": key_vids,
                    "cover_path": era.cover_path or f"media/{group_id}/albums/{era.era_id}.jpg",
                }
            )
        )

    clean_members: list[MemberProfile] = []
    for m in members:
        clean_members.append(
            m.model_copy(
                update={
                    "portrait_path": m.portrait_path or f"media/{group_id}/members/{m.member_id}/avatar.jpg",
                    "hero_photo_path": m.hero_photo_path or f"media/{group_id}/members/{m.member_id}/01.jpg",
                }
            )
        )

    # Filter RoadmapSteps recommended_video_ids against valid_video_ids
    clean_steps: list[RoadmapStep] = []
    for step in roadmap_steps:
        rec_ids = [vid for vid in step.recommended_video_ids if vid in valid_video_ids]
        if not rec_ids:
            raise ValueError(
                f"{group_id}: RoadmapStep {step.step_number} ({step.step_key}) has 0 verified recommended_video_ids"
            )
        clean_steps.append(step.model_copy(update={"recommended_video_ids": rec_ids}))

    clean_pairs: list[ChemistryPair] = []
    for pair in chemistry_pairs or []:
        hl = pair.highlight_video_id
        if hl is not None and hl not in valid_video_ids:
            hl = None
        clean_pairs.append(pair.model_copy(update={"highlight_video_id": hl}))

    roadmap = GroupRoadmap(
        group_id=group_id,
        steps=clean_steps,
        chemistry_pairs=clean_pairs,
    )

    era_title_by_id = {e.era_id: e.title_ko for e in clean_eras}
    clean_glossary: list[GlossaryEntry] = []
    for entry in glossary_entries:
        if entry.group_id != group_id:
            raise ValueError(f"GlossaryEntry({entry.entry_id}) has mismatched group_id={entry.group_id}")
        if entry.era_id is not None and entry.era_id not in era_id_set:
            raise ValueError(
                f"{group_id}: GlossaryEntry({entry.entry_id}) references unknown era_id={entry.era_id!r}"
            )
        origin_vid = entry.origin_video_id
        origin_ts = entry.origin_timestamp_sec
        if origin_vid is not None and origin_vid not in valid_video_ids:
            if strict_missing:
                raise ValueError(
                    f"{group_id}: GlossaryEntry({entry.entry_id}) origin_video_id={origin_vid!r} not verified"
                )
            origin_vid = None
            origin_ts = None
        resolved_era_title = (
            entry.era_title_ko
            or (era_title_by_id.get(entry.era_id) if entry.era_id else None)
        )
        clean_glossary.append(
            entry.model_copy(
                update={
                    "era_title_ko": resolved_era_title,
                    "featured_members": normalize_member_refs(entry.featured_members, members),
                    "origin_video_id": origin_vid,
                    "origin_timestamp_sec": origin_ts,
                }
            )
        )

    catalog = GroupCatalog(
        group_id=group_id,
        videos=videos,
        self_variety_series=clean_series,
    )

    meta = GroupMeta(
        group_id=group_id,
        agency_id=GROUP_AGENCY_MAP[group_id],
        generation=GROUP_GENERATION_MAP[group_id],
        is_anchor=group_id in ANCHOR_GROUP_SET,
        debut_date=debut_date,
        years_label=years_label,
        title_ko=title_ko,
        short_title=short_title,
        title_en=title_en,
        fandom_name=fandom_name,
        lightstick_name=lightstick_name,
        accent_color=accent_color,
        logo_path=f"brand/{group_id}.png",
        hero_photo_path=hero_photo_path or f"media/{group_id}/group/01.jpg",
        latest_era_id=latest_era_id or (clean_eras[-1].era_id if clean_eras else None),
        summary_ko=summary_ko,
        members=clean_members,
        platform_ecosystem=platform_ecosystem,
        video_count=len(videos),
        era_count=len(clean_eras),
        glossary_count=len(clean_glossary),
        roadmap_step_count=len(roadmap.steps),
        self_variety_series_count=len(clean_series),
        category_counts=cat_counts,
    )

    coverage = CoverageReport(
        group_id=group_id,
        generated_at=now_iso,
        total_videos=len(videos),
        playable_videos=len(videos),
        era_count=len(clean_eras),
        glossary_count=len(clean_glossary),
        roadmap_step_count=len(roadmap.steps),
        self_variety_series_count=len(clean_series),
        category_counts=cat_counts,
        thumbnail_probe_stats=thumb_stats,
    )

    return GroupBundle(
        group_id=group_id,
        meta=meta,
        catalog=catalog,
        eras=clean_eras,
        roadmap=roadmap,
        glossary=clean_glossary,
        thumbnail_probe_stats=thumb_stats,
        coverage_report=coverage,
        dropped_video_ids=dropped_ids,
    )
