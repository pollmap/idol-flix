"""Unit tests for IDOLFLIX Pydantic models, guards, and bilingual ontology classifier."""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from pipeline.models import (
    AGENCY_ORDER,
    ANCHOR_GROUPS,
    GROUP_ORDER,
    VIDEO_CATEGORY_ORDER,
    ArchiveVideoItem,
    GenerationYearCell,
    GroupMeta,
    GroupRoadmap,
    IdolEra,
    IdolVideo,
    MemberProfile,
    RoadmapStep,
    ThumbnailProbeStats,
    assert_no_banned_group,
    reject_mqdefault_url,
    validate_iso_date,
    validate_video_id,
)
from pipeline.ontology_classifier import classify_archive_entry


def _sample_member() -> MemberProfile:
    return MemberProfile(
        member_id="jiyu",
        name_ko="지유",
        name_en="JIYU",
        birth_year=2006,
        position_ko="리더",
        emoji="🐶",
        representative_color="#F4B942",
        nicknames=["햄쮜유"],
        signature_hook_ko="단발머리 리더",
    )


def _sample_group_meta() -> GroupMeta:
    return GroupMeta(
        group_id="kiiikiii",
        agency_id="starship",
        generation="5th",
        is_anchor=True,
        debut_date="2025-03-24",
        years_label="2025–2026",
        title_ko="키키 (KiiiKiii)",
        short_title="키키",
        title_en="KiiiKiii",
        fandom_name="티키",
        lightstick_name="키키봉",
        accent_color="#FF4D8D",
        logo_path="brand/kiiikiii.png",
        summary_ko="스타쉽 5세대 걸그룹",
        members=[_sample_member()],
        platform_ecosystem=[],
        video_count=1,
        era_count=1,
        glossary_count=1,
        roadmap_step_count=4,
        self_variety_series_count=1,
        category_counts={cat: 0 for cat in VIDEO_CATEGORY_ORDER},
    )


def test_canonical_constants_shape() -> None:
    assert len(GROUP_ORDER) == 27
    assert len(set(GROUP_ORDER)) == 27
    assert len(AGENCY_ORDER) == 5
    assert len(ANCHOR_GROUPS) == 7
    assert set(ANCHOR_GROUPS) == {
        "kiiikiii",
        "illit",
        "ive",
        "seventeen",
        "shinee",
        "izone",
        "stayc",
    }
    assert len(VIDEO_CATEGORY_ORDER) == 8


def test_banned_group_and_mqdefault_guards() -> None:
    with pytest.raises(ValueError):
        assert_no_banned_group("Rescene debut clip", "test")
    with pytest.raises(ValueError):
        assert_no_banned_group({"note": "리센느 언급"}, "test")

    with pytest.raises(ValueError):
        reject_mqdefault_url("https://i.ytimg.com/vi/abcdefghijk/mqdefault.jpg")

    with pytest.raises(ValueError):
        validate_video_id("too_short")
    with pytest.raises(ValueError):
        validate_iso_date("2025/03/24")

    with pytest.raises(ValidationError):
        IdolVideo(
            video_id="abcdefghijk",
            group_id="kiiikiii",
            era_id="e1",
            category="mv_concept",
            availability="official_full",
            title_ko="I DO ME MV",
            channel_id="UCaHwGJXFb28TekZMf7iFg5Q",
            channel_name="KiiiKiii",
            published_at="2025-03-24",
            duration_sec=190,
            summary_ko="요약",
            stanning_hook_ko="입덕 포인트",
            thumbnail_url="https://i.ytimg.com/vi/abcdefghijk/mqdefault.jpg",
            hq_thumbnail_url="https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg",
        )


def test_probe_stats_and_sparse_matrix_invariants() -> None:
    with pytest.raises(ValidationError):
        ThumbnailProbeStats(mq_count=1)
    with pytest.raises(ValidationError):
        ThumbnailProbeStats(optimistic_fallback_count=1)
    with pytest.raises(ValidationError):
        GenerationYearCell(
            year=2025,
            group_id="kiiikiii",
            generation="5th",
            video_count=0,
            era_count=0,
            category_counts={cat: 0 for cat in VIDEO_CATEGORY_ORDER},
        )


def test_group_roadmap_requires_ordered_four_steps() -> None:
    steps = [
        RoadmapStep(
            step_number=i,  # type: ignore[arg-type]
            step_key="open_door",
            title_ko=f"Step {i}",
            subtitle_ko="부제",
            goal_ko="목표",
            recommended_video_ids=["abcdefghijk"],
            tip_ko="팁",
        )
        for i in (1, 2, 3, 4)
    ]
    rm = GroupRoadmap(group_id="kiiikiii", steps=steps)
    assert [s.step_number for s in rm.steps] == [1, 2, 3, 4]

    with pytest.raises(ValidationError):
        GroupRoadmap(group_id="kiiikiii", steps=list(reversed(steps)))


def test_archive_item_validation() -> None:
    item = ArchiveVideoItem(
        video_id="ie2CCd_iHn4",
        group_id="kiiikiii",
        era_id="uncut_gem",
        category="self_variety",
        title_ko="KiiiKiii HOHO INDUSTRIES",
        channel_id="UCaHwGJXFb28TekZMf7iFg5Q",
        channel_name="KiiiKiii",
        published_at=None,
        duration_sec=1893,
        featured_members=["지유"],
        tags=["자컨"],
        is_short=False,
        thumbnail_url="https://i.ytimg.com/vi/ie2CCd_iHn4/maxresdefault.jpg",
        hq_thumbnail_url="https://i.ytimg.com/vi/ie2CCd_iHn4/sddefault.jpg",
    )
    assert item.video_id == "ie2CCd_iHn4"


def test_ontology_classifier_rules() -> None:
    meta = _sample_group_meta()
    eras = [
        IdolEra(
            era_id="uncut_gem",
            group_id="kiiikiii",
            title_ko="UNCUT GEM",
            title_track="I DO ME",
            release_date="2025-03-24",
            era_type="debut",
            concept_summary_ko="데뷔 앨범",
            highlight_note_ko="I DO ME",
            key_video_ids=[],
        )
    ]

    c_short = classify_archive_entry(
        {
            "title": "I DO ME 챌린지 with 지유 #shorts",
            "channel_name": "KiiiKiii",
            "duration_sec": 24,
        },
        meta,
        eras,
        is_short_tab=True,
    )
    assert c_short.category == "shorts_challenge"
    assert c_short.is_short is True
    assert c_short.era_id == "uncut_gem"
    assert "지유" in c_short.featured_members

    c_vocal = classify_archive_entry(
        {
            "title": "KiiiKiii - I DO ME | Killing Voice 킬링보이스",
            "channel_name": "딩고 뮤직 / dingo music",
            "duration_sec": 910,
        },
        meta,
        eras,
    )
    assert c_vocal.category == "live_vocal"

    c_mv = classify_archive_entry(
        {
            "title": "KiiiKiii 'I DO ME' Official MV",
            "channel_name": "STARSHIP",
            "duration_sec": 205,
        },
        meta,
        eras,
    )
    assert c_mv.category == "mv_concept"
