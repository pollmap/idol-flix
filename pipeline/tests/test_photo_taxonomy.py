"""Unit tests for shared V7 photo taxonomy, strict member attribution, homonym rejection, and QA invariants."""

from __future__ import annotations

import pytest

from pipeline.photo_taxonomy import (
    classify_photo_type,
    classify_shot_scope,
    compute_aspect,
    detect_members_strict,
    is_homonym_or_invalid,
    normalize_and_finalize_gallery,
    validate_gallery_payload,
)


def test_strict_youtube_separation_from_real_photos() -> None:
    assert (
        classify_photo_type(
            "https://i.ytimg.com/vi/Vk5-c_v4gMU/maxresdefault.jpg",
            "HYBE LABELS",
            "ILLIT 'Magnetic' Official MV",
            hint="official_concept",
        )
        == "video_still"
    )
    assert (
        classify_photo_type(
            "https://www.kiiikiii.kr/assets/2_Ever2Late/2_Photos/Ever2Late!_49.jpg",
            "KiiiKiii Official",
            "지유 Ever2Late 공식 콘셉트 포토",
        )
        == "official_concept"
    )
    assert (
        classify_photo_type(
            "https://dbkpop.com/wp-content/uploads/2026/08/KiiiKiii_WhyKiiiKiii_Jiyu_01.jpg",
            "DBKpop",
            "KiiiKiii WhyKiiiKiii Jiyu concept photo",
        )
        == "official_concept"
    )
    assert (
        classify_photo_type(
            "https://upload.wikimedia.org/wikipedia/commons/1/19/07072026_ILLIT_MINJU_Kerastase_PhotoCall_1.png",
            "Wikimedia Commons",
            "ILLIT Minju Kerastase PhotoCall",
        )
        == "event_press"
    )
    assert (
        classify_photo_type(
            "https://example.com/marie-claire-leesol-01.jpg",
            "Marie Claire Korea",
            "키키 이솔 마리끌레르 화보",
        )
        == "editorial_magazine"
    )


def test_homonym_rejection_and_ive_izone_date_separation() -> None:
    # SNSD Yoona / ITZY Yuna must NOT match ILLIT Yunah
    assert is_homonym_or_invalid("illit", "Girls' Generation Yoona red carpet")
    assert is_homonym_or_invalid("illit", "ITZY Yuna Inkigayo photocall")
    assert detect_members_strict("illit", "Im Yoon-ah SNSD Yoona") == []
    assert detect_members_strict("illit", "251106 Noh Yunah from ILLIT") == ["yunah"]

    # Actress Kim Min-ju / IZ*ONE Minju must NOT match ILLIT Minju
    assert is_homonym_or_invalid("illit", "Kim Min-ju IZ*ONE photocall")
    assert detect_members_strict("illit", "07072026 ILLIT Park Min-ju Kerastase") == ["minju"]

    # Israeli cities (including apostrophe Modi'in Illit / West Bank) / KIII TV / pre-debut dates must be rejected
    assert is_homonym_or_invalid("illit", "Nazareth Illit city hall")
    assert is_homonym_or_invalid("illit", "ILLIT — Modi'in Illit in the West Bank Access Restrictions", date_str="2023-06-24")
    assert is_homonym_or_invalid("illit", "ILLIT photo", date_str="2023-08-15")
    assert is_homonym_or_invalid("kiiikiii", "KIII TV News broadcast")
    assert is_homonym_or_invalid("kiiikiii", "KiiiKiii photo", date_str="2024-12-20")

    # IVE vs IZ*ONE strict era boundary for Yujin & Wonyoung
    assert is_homonym_or_invalid("izone", "Jang Wonyoung IVE photocall", date_str="2024-05-01")
    assert is_homonym_or_invalid("ive", "IZ*ONE An Yujin BLOOM*IZ", date_str="2020-02-17")
    assert detect_members_strict("izone", "IZ*ONE Jang Wonyoung Oneiric Diary", date_str="2020-06-15") == [
        "izone_wonyoung"
    ]
    assert detect_members_strict("ive", "IVE Jang Wonyoung REVIVE+ concept photo", date_str="2026-02-23") == [
        "wonyoung"
    ]


def test_shot_scope_and_aspect_invariants() -> None:
    assert classify_shot_scope(["jiyu"], "kiiikiii", title="지유 단독 콘셉트") == "solo"
    assert classify_shot_scope(["sui", "leesol"], "kiiikiii", title="수이 이솔 유닛") == "unit"
    assert classify_shot_scope(["jiyu", "leesol", "sui", "haum", "kya"], "kiiikiii") == "group"
    assert classify_shot_scope([], "illit") == "group"
    assert classify_shot_scope(["jiyu"], "kiiikiii", title="KiiiKiii group photo") == "group"

    assert compute_aspect(1200, 1800) == "portrait"
    assert compute_aspect(1920, 1080) == "landscape"
    assert compute_aspect(1200, 1200) == "square"


def test_normalize_and_validate_gallery_payload() -> None:
    payload = normalize_and_finalize_gallery(
        "kiiikiii",
        [
            {
                "member_ids": ["jiyu"],
                "era_id": "whykiiikiii",
                "concept_tag": "WhyKiiiKiii · Ever2Late!",
                "title_ko": "지유 Ever2Late 공식 콘셉트 포토",
                "date": "2026-08-10",
                "width": 1200,
                "height": 1800,
                "thumb_url": "https://www.kiiikiii.kr/assets/2_Ever2Late/2_Photos/Ever2Late!_49.jpg",
                "full_url": "https://www.kiiikiii.kr/assets/2_Ever2Late/2_Photos/Ever2Late!_49.jpg",
                "source_name": "KiiiKiii Official",
                "cors_download": True,
            },
            {
                "member_ids": ["jiyu", "leesol", "sui", "haum", "kya"],
                "era_id": "whykiiikiii",
                "concept_tag": "WhyKiiiKiii",
                "title_ko": "KiiiKiii 'Pop Off Pop Off' Official MV",
                "date": "2026-08-10",
                "width": 1280,
                "height": 720,
                "thumb_url": "https://i.ytimg.com/vi/UsbRoaH6y-Q/maxresdefault.jpg",
                "full_url": "https://i.ytimg.com/vi/UsbRoaH6y-Q/maxresdefault.jpg",
                "source_name": "KiiiKiii",
                "cors_download": True,
                "view_count": 17914399,
            },
        ],
    )
    assert payload["total_count"] == 2
    assert payload["real_photo_count"] == 1
    assert payload["video_still_count"] == 1
    assert payload["counts_by_member_solo_real"]["jiyu"] == 1
    assert payload["items"][0]["photo_type"] == "official_concept"
    assert payload["items"][0]["shot_scope"] == "solo"
    assert payload["items"][0]["aspect"] == "portrait"
    assert payload["items"][1]["photo_type"] == "video_still"
    assert payload["items"][1]["shot_scope"] == "group"

    # Mutate to invalid state and verify validator rejects it
    bad = dict(payload)
    bad["items"] = [dict(payload["items"][1], photo_type="official_concept")]
    with pytest.raises(ValueError, match="YouTube URL misclassified"):
        validate_gallery_payload(bad)

    # KiiiKiii Soompi DANCING ALONE Jiyu filename (`jiu-1.jpeg`) must NOT be falsely rejected as homonym,
    # while Dreamcatcher JiU IS rejected.
    assert not is_homonym_or_invalid("kiiikiii", "지유 DANCING ALONE 공식 콘셉트 포토", url="https://0.soompi.io/wp-content/uploads/2025/07/27080452/jiu-1.jpeg")
    assert is_homonym_or_invalid("kiiikiii", "Dreamcatcher JiU photocall")

    # Internal jargon '온톨로지' must be rejected in user-facing gallery JSON
    jargon = dict(payload)
    jargon["items"] = [dict(payload["items"][0], title_ko="온톨로지 분류 포토")] + payload["items"][1:]
    with pytest.raises(ValueError, match="온톨로지"):
        validate_gallery_payload(jargon)
