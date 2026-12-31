"""Unit tests for IDOLFLIX 4-group Pydantic models, guards, and deterministic ontology classifier."""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from pipeline.models import (
    ACTIVE_GROUP_IDS,
    AGENCY_ORDER,
    GROUP_ORDER,
    VIDEO_CATEGORY_ORDER,
    ArchiveVideoItem,
    FancamItem,
    GroupMeta,
    GroupRoadmap,
    IdolEra,
    IdolVideo,
    MemberProfile,
    PhotoItem,
    RoadmapStep,
    SyncMeta,
    ThumbnailProbeStats,
    assert_no_banned_group,
    assert_no_lecturing_copy,
    reject_mqdefault_url,
    validate_iso_date,
    validate_video_id,
)
from pipeline.ontology_classifier import (
    classify_archive_entry,
    classify_program_tag,
    extract_song_title_hint,
)
from pipeline.refresh_latest import extract_broadcast_date_from_title


def _sample_member(member_id: str = "jiyu", name_ko: str = "지유", name_en: str = "JIYU") -> MemberProfile:
    return MemberProfile(
        member_id=member_id,
        name_ko=name_ko,
        name_en=name_en,
        birth_year=2006,
        position_ko="멤버",
        representative_color="#F4B942",
        portrait_path="media/kiiikiii/members/jiyu/avatar.jpg",
        hero_photo_path="media/kiiikiii/members/jiyu/01.jpg",
        nicknames=["햄쮜유"],
        signature_hook_ko="단발머리 리더",
    )


def _sample_group_meta() -> GroupMeta:
    members = [
        _sample_member("jiyu", "지유", "JIYU"),
        _sample_member("leesol", "이솔", "LEESOL"),
        _sample_member("sui", "수이", "SUI"),
        _sample_member("haum", "하음", "HAUM"),
        _sample_member("kya", "키야", "KYA"),
    ]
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
        accent_color="#C83E63",
        logo_path="brand/kiiikiii.png",
        hero_photo_path="media/kiiikiii/group/01.jpg",
        latest_era_id="whykiiikiii",
        summary_ko="스타쉽 5세대 걸그룹",
        members=members,
        platform_ecosystem=[],
        video_count=1,
        era_count=1,
        glossary_count=1,
        roadmap_step_count=4,
        self_variety_series_count=1,
        category_counts={cat: 0 for cat in VIDEO_CATEGORY_ORDER},
    )


def test_canonical_constants_shape() -> None:
    assert ACTIVE_GROUP_IDS == ("kiiikiii", "illit", "ive", "izone")
    assert GROUP_ORDER == ACTIVE_GROUP_IDS
    assert AGENCY_ORDER == ("starship", "hybe", "yg_premier")
    assert len(VIDEO_CATEGORY_ORDER) == 8


def test_banned_group_lecturing_and_mqdefault_guards() -> None:
    with pytest.raises(ValueError):
        assert_no_banned_group("Rescene debut clip", "test")
    with pytest.raises(ValueError):
        assert_no_banned_group({"note": "리센느 언급"}, "test")

    with pytest.raises(ValueError):
        assert_no_lecturing_copy("입덕 문 열기", "test")
    with pytest.raises(ValueError):
        assert_no_lecturing_copy("자컨 정주행 가이드", "test")
    # Official M2 '입덕직캠' format is explicitly permitted
    assert assert_no_lecturing_copy("[입덕직캠] 키키 지유 직캠 4K", "test") == "[입덕직캠] 키키 지유 직캠 4K"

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
            program_tag="공식 채널",
            availability="official_full",
            title_ko="I DO ME MV",
            channel_id="UCaHwGJXFb28TekZMf7iFg5Q",
            channel_name="KiiiKiii",
            published_at="2025-03-24",
            duration_sec=190,
            summary_ko="요약",
            stanning_hook_ko="공식 데뷔 뮤직비디오",
            thumbnail_url="https://i.ytimg.com/vi/abcdefghijk/mqdefault.jpg",
            hq_thumbnail_url="https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg",
        )


def test_probe_stats_and_roadmap_invariants() -> None:
    with pytest.raises(ValidationError):
        ThumbnailProbeStats(mq_count=1)
    with pytest.raises(ValidationError):
        ThumbnailProbeStats(optimistic_fallback_count=1)

    steps = [
        RoadmapStep(
            step_number=i,  # type: ignore[arg-type]
            step_key="open_door",
            title_ko=f"Phase {i}",
            subtitle_ko="부제",
            goal_ko="목표",
            recommended_video_ids=["abcdefghijk"],
            tip_ko="하이라이트 메모",
        )
        for i in (1, 2, 3, 4)
    ]
    rm = GroupRoadmap(group_id="kiiikiii", steps=steps)
    assert [s.step_number for s in rm.steps] == [1, 2, 3, 4]

    with pytest.raises(ValidationError):
        GroupRoadmap(group_id="kiiikiii", steps=list(reversed(steps)))


def test_archive_fancam_photo_and_sync_meta_models() -> None:
    item = ArchiveVideoItem(
        video_id="ie2CCd_iHn4",
        group_id="kiiikiii",
        era_id="uncut_gem",
        category="self_variety",
        program_tag="자체 예능",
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

    fc = FancamItem(
        video_id="abcdefghijk",
        group_id="illit",
        member_id="minju",
        member_name_ko="민주",
        fancam_type="입덕직캠",
        broadcast_show="엠카운트다운",
        program_tag="엠카운트다운",
        song_title="Magnetic",
        era_id="illit_super_real_me",
        title_ko="[입덕직캠] 아일릿 민주 직캠 4K 'Magnetic'",
        channel_id="UCTQVIXvcHrR9jYoJ6qaBAow",
        channel_name="M2",
        published_at="2024-04-02",
        duration_sec=210,
        view_count=500000,
        thumbnail_url="https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg",
        hq_thumbnail_url="https://i.ytimg.com/vi/abcdefghijk/maxresdefault.jpg",
    )
    assert fc.program_tag == "엠카운트다운"

    ph = PhotoItem(
        photo_id="kk_jiyu_01",
        group_id="kiiikiii",
        kind="member",
        member_ids=["jiyu"],
        era_id="whykiiikiii",
        title_ko="지유 공식 포토",
        caption_ko="지유 2026 공식 포토",
        date_label="2026.08",
        width=1200,
        height=1500,
        src="media/kiiikiii/members/jiyu/01.jpg",
        thumb_src="media/kiiikiii/members/jiyu/01.jpg",
        download_filename="kiiikiii_jiyu_01.jpg",
        source_name="YouTube Official",
        source_url="https://www.youtube.com/watch?v=abcdefghijk",
        license="Official Public Release",
    )
    assert ph.width == 1200

    sm = SyncMeta(
        synced_at="2026-12-29T00:00:00Z",
        synced_at_kst="2026-12-29 09:00 KST",
        groups=list(ACTIVE_GROUP_IDS),
        total_videos=100,
        total_fancams=40,
        total_photos=146,
    )
    assert sm.groups == list(ACTIVE_GROUP_IDS)


def test_deterministic_program_tag_and_ontology_classifier() -> None:
    # SPEC §4.1: 리무진서비스 checked BEFORE 뮤직뱅크 on KBS Kpop!
    assert (
        classify_program_tag(
            "[리무진서비스] EP.162 키키 수이 | I DO ME",
            "KBS Kpop",
            "live_vocal",
        )
        == "리무진서비스"
    )
    assert (
        classify_program_tag(
            "[K-Choreo 8K] ILLIT 'Magnetic' (Music Bank)",
            "KBS Kpop",
            "stage_perf",
        )
        == "뮤직뱅크"
    )
    assert (
        classify_program_tag(
            "[입덕직캠] 아이브 장원영 직캠 4K",
            "M2",
            "stage_perf",
        )
        == "엠카운트다운"
    )
    assert (
        classify_program_tag(
            "KiiiKiii '404' | BE ORIGINAL",
            "STUDIO CHOOM [스튜디오 춤]",
            "stage_perf",
        )
        == "STUDIO CHOOM"
    )

    meta = _sample_group_meta()
    eras = [
        IdolEra(
            era_id="uncut_gem",
            group_id="kiiikiii",
            title_ko="UNCUT GEM",
            title_track="I DO ME",
            release_date="2025-03-24",
            era_type="debut",
            cover_path="media/kiiikiii/albums/uncut_gem.jpg",
            tracks=["I DO ME", "BTG"],
            concept_summary_ko="데뷔 앨범",
            highlight_note_ko="I DO ME",
            key_video_ids=[],
        )
    ]

    c_short = classify_archive_entry(
        {"title": "I DO ME 챌린지 with 지유 #shorts", "channel_name": "KiiiKiii", "duration_sec": 24},
        meta,
        eras,
        is_short_tab=True,
    )
    assert c_short.category == "shorts_challenge"
    assert c_short.program_tag == "쇼츠"
    assert c_short.is_short is True
    assert c_short.era_id == "uncut_gem"
    assert "지유" in c_short.featured_members

    c_vocal = classify_archive_entry(
        {"title": "KiiiKiii - I DO ME | Killing Voice 킬링보이스", "channel_name": "dingo music", "duration_sec": 910},
        meta,
        eras,
    )
    assert c_vocal.category == "live_vocal"
    assert c_vocal.program_tag == "딩고"

    c_mv = classify_archive_entry(
        {"title": "KiiiKiii 'I DO ME' Official MV", "channel_name": "STARSHIP", "duration_sec": 205},
        meta,
        eras,
    )
    assert c_mv.category == "mv_concept"
    assert c_mv.program_tag == "공식 채널"


def test_extract_song_title_hint_preserves_internal_apostrophes() -> None:
    assert extract_song_title_hint("[UNFILTERED CAM] 아일릿 민주(MINJU) 'It's Me' 4K 직캠", [], None) == "It's Me"
    assert extract_song_title_hint("[MPD직캠] 아일릿 직캠 4K 'It’s Me' (ILLIT FanCam)", [], None) == "It's Me"
    assert extract_song_title_hint("[안방1열 풀캠4K] 아일릿 'It’s Me ' (ILLIT FullCam)", [], None) == "It's Me"
    assert (
        extract_song_title_hint("[Facecam 4K] ILLIT WONHEE 'You're Under Arrest' @Music Bank", [], None)
        == "You're Under Arrest"
    )
    assert (
        extract_song_title_hint("[선공개 #매점1열직캠] 아일릿 'I’LL LIKE YOU' (ILLIT FanCam)", [], None)
        == "I'LL LIKE YOU"
    )


def test_extract_broadcast_date_from_title() -> None:
    assert (
        extract_broadcast_date_from_title("[얼빡직캠 4K] 아일릿 원희 'It’s Me' @뮤직뱅크 260508", "illit")
        == "2026-05-08"
    )
    assert (
        extract_broadcast_date_from_title("[MPD직캠] 아일릿 직캠 4K 'It’s Me' | @MCOUNTDOWN_2026.5.14", "illit")
        == "2026-05-14"
    )
    assert (
        extract_broadcast_date_from_title("[Facecam 4K] ILLIT WONHEE 'You're Under Arrest' @Music Bank 10/30/26", "illit")
        == "2026-10-30"
    )
    assert (
        extract_broadcast_date_from_title("[MPD직캠] 키키 지유 직캠 4K 'BTG' | @MCOUNTDOWN_2025.3.27", "kiiikiii")
        == "2025-03-27"
    )
    assert (
        extract_broadcast_date_from_title("[예능연구소 직캠] 아이즈원 장원영 '비올레타' MBC190406방송", "izone")
        == "2019-04-06"
    )
    assert extract_broadcast_date_from_title("아일릿 404 챌린지", "illit") is None


def test_v8_optional_era_and_member_extensions() -> None:
    member = _sample_member()
    assert member.real_photo_count == 0
    assert member.solo_photo_count == 0
    assert member.fancam_count == 0
    assert member.cross_group_link is None

    linked = member.model_copy(
        update={
            "real_photo_count": 350,
            "solo_photo_count": 140,
            "fancam_count": 32,
            "cross_group_link": {
                "group_id": "ive",
                "member_id": "yujin",
                "label_ko": "IVE 활동 아카이브 (2021–2026)",
            },
        }
    )
    assert linked.cross_group_link is not None
    assert linked.cross_group_link["group_id"] == "ive"

    era = IdolEra(
        era_id="ive_wave",
        group_id="ive",
        title_ko="일본 미니 1집 《WAVE》",
        title_track="WAVE",
        release_date="2023-05-31",
        era_type="mini_album",
        region="jp",
        cover_path="media/ive/albums/ive_wave.jpg",
        tracks=["WAVE", "Classic"],
        concept_summary_ko="일본 오리지널 미니 1집",
        highlight_note_ko="오리콘 주간 앨범 1위",
        key_video_ids=[],
        music_show_wins_count=0,
        encore_video_id="abcdefghijk",
        fanchant_video_id="12345678901",
        special_stage_video_ids=["abcdefghijk"],
        milestone_badges_ko=["오리콘 1위"],
        real_photo_count=42,
    )
    assert era.region == "jp"
    assert era.milestone_badges_ko == ["오리콘 1위"]
    assert era.real_photo_count == 42

    with pytest.raises(ValidationError):
        era.model_copy(update={"encore_video_id": "bad"})
        IdolEra(**{**era.model_dump(), "encore_video_id": "bad"})
