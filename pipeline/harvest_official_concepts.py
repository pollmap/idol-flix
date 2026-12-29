"""Tier-A Official Unified Concept Set & Hub Cover Harvester for IDOL ARCHIVE.

Produces for all 4 active groups (kiiikiii, illit, ive, izone):
  - web/public/media/{gid}/hero.jpg (and mirrored media/{gid}/group/01.jpg):
      16:10 crisp full-member official concept/studio group covers (ZERO airport press,
      ZERO missing-member shots).
  - web/public/media/{gid}/concept_sets/{set_id}/{member_id}.jpg (600x750 4:5 portraits):
      4 cohesive same-concept official studio portrait sets per group (16 sets total,
      112 unified portraits) where ALL members in a set come from the exact same shoot.
  - web/public/media/{gid}/concept_sets/{set_id}/group.jpg (1600x1000 16:10):
      matching full-member official group photo per concept set.
  - web/public/media/{gid}/members/{member_id}/avatar.jpg:
      synced to the group's default unified concept set so no mixed-concept avatar remains.
  - data/groups/{gid}/concept_sets.json & web/public/data/groups/{gid}/concept_sets.json:
      byte-identical Tier-2 JSON consumed by ConceptSwitcher / visualResolver.

Strictly uses HTTP 200 public official sources (kiiikiii.kr, beliftlab.com CloudFront,
ive-official.com, dbkpop.com official studio archives, Apple Music official artwork,
and local verified official concept references).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import sys
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import requests
from PIL import Image, ImageDraw, ImageFilter, ImageOps

Image.MAX_IMAGE_PIXELS = None

REPO_ROOT = Path(__file__).resolve().parent.parent
CACHE_DIR = REPO_ROOT / "pipeline" / ".cache" / "concept_src"
WEB_PUBLIC = REPO_ROOT / "web" / "public"
DATA_DIR = REPO_ROOT / "data"
WEB_PUBLIC_DATA = WEB_PUBLIC / "data"

USER_REF_DIR = Path(
    r"C:\Users\lch68\.gemini\antigravity\brain\8b03a587-82ce-4dfb-9d6f-ed8ed28ec767\.user_uploaded"
)

UA = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
    )
}

# (cx, cy, zoom):
#   cx, cy in [0..1] specify crop focal point in normalized image coordinates.
#   zoom >= 1.0 tightens the crop around (cx, cy) (e.g., 1.35 zooms in 1.35x on face).
FocalSpec = Tuple[float, float, float]


@dataclass(frozen=True)
class ImageAsset:
    source: str  # https://... or local:filename
    fallback_url: Optional[str] = None
    focal: FocalSpec = (0.5, 0.36, 1.0)


@dataclass(frozen=True)
class ConceptSetSpec:
    set_id: str
    era_id: Optional[str]
    title_ko: str
    date: str
    source_note: str
    group_image: ImageAsset
    members: Dict[str, ImageAsset]


@dataclass(frozen=True)
class GroupConceptConfig:
    group_id: str
    default_set_id: str
    hero_image: ImageAsset
    hero_title_ko: str
    hero_caption_ko: str
    hero_date_label: str
    hero_source_name: str
    hero_source_url: str
    sets: Tuple[ConceptSetSpec, ...]


# ---------------------------------------------------------------------------
# Curated Official Studio Concept Set Registry (4 Groups x 4 Unified Sets)
# ---------------------------------------------------------------------------

KK_BASE = "https://www.kiiikiii.kr"
BELIFT = "https://d1pod9gflbwpzj.cloudfront.net/discography"
IVE_OFF = "https://ive-official.com/assets/images/theme"
DBKPOP = "https://dbkpop.com/wp-content/uploads"

GROUP_CONFIGS: Tuple[GroupConceptConfig, ...] = (
    # =========================================================================
    # 1. KiiiKiii (5 members: jiyu, leesol, sui, haum, kya)
    # =========================================================================
    GroupConceptConfig(
        group_id="kiiikiii",
        default_set_id="whykiiikiii_ever2late",
        hero_image=ImageAsset(
            source=str(USER_REF_DIR / "media_1798525322906_47594459.jpg"),
            fallback_url=f"{KK_BASE}/assets/4_PopOffPopOff/2_Photos/8-6/PopOffPopOff_D2_2.jpg",
            focal=(0.50, 0.44, 1.0),
        ),
        hero_title_ko="KiiiKiii 《UNCUT GEM · I DO ME》 공식 5인 완전체 콘셉트 포토",
        hero_caption_ko="뉴질랜드 초원을 배경으로 촬영한 KiiiKiii 5인 완전체 공식 콘셉트 포토.",
        hero_date_label="2025.03.24",
        hero_source_name="STARSHIP Official",
        hero_source_url="https://www.kiiikiii.kr/",
        sets=(
            ConceptSetSpec(
                set_id="whykiiikiii_ever2late",
                era_id="whykiiikiii",
                title_ko="WhyKiiiKiii · Ever2Late!",
                date="2026-08-10",
                source_note="KiiiKiii Official (kiiikiii.kr)",
                group_image=ImageAsset(
                    source=str(USER_REF_DIR / "media_1798525322906_47594459.jpg"),
                    fallback_url=f"{KK_BASE}/assets/4_PopOffPopOff/2_Photos/8-6/PopOffPopOff_D2_2.jpg",
                    focal=(0.50, 0.44, 1.0),
                ),
                members={
                    "jiyu": ImageAsset(f"{KK_BASE}/assets/2_Ever2Late/2_Photos/Ever2Late!_49.jpg", focal=(0.52, 0.48, 1.05)),
                    "leesol": ImageAsset(f"{KK_BASE}/assets/2_Ever2Late/2_Photos/Ever2Late!_8.jpg", focal=(0.64, 0.36, 1.15)),
                    "sui": ImageAsset(f"{KK_BASE}/assets/2_Ever2Late/2_Photos/Ever2Late!_20.jpg", focal=(0.50, 0.30, 1.26)),
                    "haum": ImageAsset(f"{KK_BASE}/assets/2_Ever2Late/2_Photos/Ever2Late!_31.jpg", focal=(0.50, 0.38, 1.05)),
                    "kya": ImageAsset(f"{KK_BASE}/assets/2_Ever2Late/2_Photos/Ever2Late!_52.jpg", focal=(0.54, 0.38, 1.05)),
                },
            ),
            ConceptSetSpec(
                set_id="whykiiikiii_heyhi",
                era_id="whykiiikiii",
                title_ko="WhyKiiiKiii · Hey Hi (서머 비치)",
                date="2026-08-10",
                source_note="KiiiKiii Official (kiiikiii.kr)",
                group_image=ImageAsset(
                    f"{KK_BASE}/assets/4_PopOffPopOff/2_Photos/8-10/PopOffPopOff_D3_47.jpg",
                    focal=(0.50, 0.48, 1.05),
                ),
                members={
                    "jiyu": ImageAsset(f"{KK_BASE}/assets/3_HeyHi/2_Photos/2_Option2/WohAiNi_39.jpg", focal=(0.45, 0.42, 1.05)),
                    "leesol": ImageAsset(f"{KK_BASE}/assets/3_HeyHi/2_Photos/2_Option2/WohAiNi_31.jpg", focal=(0.46, 0.42, 1.05)),
                    "sui": ImageAsset(f"{KK_BASE}/assets/3_HeyHi/2_Photos/2_Option2/WohAiNi_3.jpg", focal=(0.54, 0.44, 1.05)),
                    "haum": ImageAsset(f"{KK_BASE}/assets/3_HeyHi/2_Photos/2_Option2/WohAiNi_17.jpg", focal=(0.46, 0.42, 1.05)),
                    "kya": ImageAsset(f"{KK_BASE}/assets/3_HeyHi/2_Photos/2_Option2/WohAiNi_23.jpg", focal=(0.54, 0.44, 1.05)),
                },
            ),
            ConceptSetSpec(
                set_id="whykiiikiii_popoff",
                era_id="whykiiikiii",
                title_ko="WhyKiiiKiii · Pop Off (엔젤 윙)",
                date="2026-08-06",
                source_note="KiiiKiii Official (kiiikiii.kr)",
                group_image=ImageAsset(
                    f"{KK_BASE}/assets/4_PopOffPopOff/2_Photos/8-6/PopOffPopOff_D2_2.jpg",
                    focal=(0.50, 0.45, 1.05),
                ),
                members={
                    "jiyu": ImageAsset(f"{KK_BASE}/assets/4_PopOffPopOff/2_Photos/8-6/PopOffPopOff_D2_19.jpg", focal=(0.45, 0.42, 1.08)),
                    "leesol": ImageAsset(f"{KK_BASE}/assets/4_PopOffPopOff/2_Photos/8-6/PopOffPopOff_D2_28.jpg", focal=(0.46, 0.50, 1.18)),
                    "sui": ImageAsset(f"{KK_BASE}/assets/4_PopOffPopOff/2_Photos/8-6/PopOffPopOff_D2_27.jpg", focal=(0.48, 0.50, 1.10)),
                    "haum": ImageAsset(f"{KK_BASE}/assets/4_PopOffPopOff/2_Photos/8-6/PopOffPopOff_D2_7.jpg", focal=(0.50, 0.44, 1.05)),
                    "kya": ImageAsset(f"{KK_BASE}/assets/4_PopOffPopOff/2_Photos/8-6/PopOffPopOff_D2_10.jpg", focal=(0.49, 0.42, 1.05)),
                },
            ),
            ConceptSetSpec(
                set_id="whykiiikiii_carnival",
                era_id="whykiiikiii",
                title_ko="WhyKiiiKiii · Pop Off (서머 카니발)",
                date="2026-08-10",
                source_note="KiiiKiii Official (kiiikiii.kr)",
                group_image=ImageAsset(
                    f"{KK_BASE}/assets/4_PopOffPopOff/2_Photos/8-6/PopOffPopOff_D2_1.jpg",
                    focal=(0.50, 0.45, 1.05),
                ),
                members={
                    "jiyu": ImageAsset(f"{KK_BASE}/assets/4_PopOffPopOff/2_Photos/8-10/PopOffPopOff_D3_4.jpg", focal=(0.52, 0.44, 1.05)),
                    "leesol": ImageAsset(f"{KK_BASE}/assets/4_PopOffPopOff/2_Photos/8-10/PopOffPopOff_D3_10.jpg", focal=(0.48, 0.42, 1.08)),
                    "sui": ImageAsset(f"{KK_BASE}/assets/4_PopOffPopOff/2_Photos/8-10/PopOffPopOff_D3_18.jpg", focal=(0.54, 0.44, 1.05)),
                    "haum": ImageAsset(f"{KK_BASE}/assets/4_PopOffPopOff/2_Photos/8-10/PopOffPopOff_D3_27.jpg", focal=(0.46, 0.46, 1.05)),
                    "kya": ImageAsset(f"{KK_BASE}/assets/4_PopOffPopOff/2_Photos/8-10/PopOffPopOff_D3_14.jpg", focal=(0.51, 0.46, 1.05)),
                },
            ),
        ),
    ),
    # =========================================================================
    # 2. ILLIT (5 members: yunah, minju, moka, wonhee, iroha — ALL 5 IN EVERY SET!)
    # =========================================================================
    GroupConceptConfig(
        group_id="illit",
        default_set_id="not_cute_anymore",
        hero_image=ImageAsset(
            source=str(USER_REF_DIR / "media_1798525323119_ab88a943.webp"),
            fallback_url=f"{BELIFT}/c8e6ed87-f720-4bd8-b60c-76d7f597336e.jpg",
            focal=(0.50, 0.34, 1.0),
        ),
        hero_title_ko="ILLIT 5인 완전체 아이스블루 펄 무대 착장 공식 포토",
        hero_caption_ko="윤아·민주·모카·원희·이로하 5인 완전체 통일 아이스블루 펄 의상 공식 단체 포토.",
        hero_date_label="2026.05.01",
        hero_source_name="BELIFT LAB Official",
        hero_source_url="https://beliftlab.com/artist/profile/ILLIT",
        sets=(
            ConceptSetSpec(
                set_id="not_cute_anymore",
                era_id="illit_not_cute_anymore",
                title_ko="NOT CUTE ANYMORE",
                date="2025-11-24",
                source_note="BELIFT LAB Official (beliftlab.com)",
                group_image=ImageAsset(
                    source=str(USER_REF_DIR / "media_1798525323119_ab88a943.webp"),
                    fallback_url=f"{BELIFT}/c74a2081-cb33-45e5-9fe6-1b24d4ebca82.jpg",
                    focal=(0.50, 0.34, 1.0),
                ),
                members={
                    "yunah": ImageAsset(f"{BELIFT}/a3c6062f-1090-4331-b7a9-2dbf9ec1f206.jpg", focal=(0.50, 0.34, 1.0)),
                    "minju": ImageAsset(f"{BELIFT}/298b81b0-41eb-4d2b-b1de-24b1232caa19.jpg", focal=(0.50, 0.34, 1.0)),
                    "moka": ImageAsset(f"{BELIFT}/d3e7600b-e7a1-43a5-b687-96b75e6508c1.jpg", focal=(0.50, 0.34, 1.0)),
                    "wonhee": ImageAsset(f"{BELIFT}/03c744e6-fcb5-47f8-8dc2-03a8becc5db2.jpg", focal=(0.50, 0.34, 1.0)),
                    "iroha": ImageAsset(f"{BELIFT}/efdd342b-2f2e-4b9c-8964-7868877ad5f0.jpg", focal=(0.50, 0.34, 1.0)),
                },
            ),
            ConceptSetSpec(
                set_id="mamihlapinatapai_itsme",
                era_id="illit_mamihlapinatapai",
                title_ko="MAMIHLAPINATAPAI · IT'S ME",
                date="2026-04-30",
                source_note="BELIFT LAB Official (beliftlab.com)",
                group_image=ImageAsset(
                    f"{BELIFT}/75166108-9a30-4ec0-8002-76295ff862a6.jpg",
                    focal=(0.50, 0.42, 1.0),
                ),
                members={
                    "yunah": ImageAsset(f"{BELIFT}/e56a8482-8f5d-4fc0-a9aa-011e112d493e.jpg", focal=(0.50, 0.42, 1.0)),
                    "minju": ImageAsset(f"{BELIFT}/2e89a8ec-b4ce-4185-8709-4809ec27dcfc.jpg", focal=(0.50, 0.38, 1.0)),
                    "moka": ImageAsset(f"{BELIFT}/de9adb86-58ef-4304-a89b-b8df1321d898.jpg", focal=(0.50, 0.40, 1.0)),
                    "wonhee": ImageAsset(f"{BELIFT}/8250e5ef-7910-4cb1-bc03-a5e4cae9b036.jpg", focal=(0.50, 0.38, 1.0)),
                    "iroha": ImageAsset(f"{BELIFT}/ee94e371-598c-4472-afc1-36f8641cd32b.jpg", focal=(0.58, 0.52, 1.16)),
                },
            ),
            ConceptSetSpec(
                set_id="bomb_magic",
                era_id="illit_bomb",
                title_ko="bomb · MAGIC BOMB",
                date="2025-06-16",
                source_note="BELIFT LAB Official (beliftlab.com)",
                group_image=ImageAsset(
                    f"{BELIFT}/f9b027a3-6633-45a2-8bd5-7bd91afcbe2a.jpg",
                    focal=(0.50, 0.40, 1.0),
                ),
                members={
                    "yunah": ImageAsset(f"{BELIFT}/6fc1985f-b24c-4b8f-83a2-c47b479b3e1c.jpg", focal=(0.50, 0.45, 1.0)),
                    "minju": ImageAsset(f"{BELIFT}/d968464e-9e95-470f-9b1a-325154c44b7b.jpg", focal=(0.50, 0.45, 1.0)),
                    "moka": ImageAsset(f"{BELIFT}/0547c89a-b3dc-4452-95d4-f9ee38f9050a.jpg", focal=(0.50, 0.45, 1.0)),
                    "wonhee": ImageAsset(f"{BELIFT}/37a2344a-71fe-4017-9e99-5cc68fbc9adc.jpg", focal=(0.50, 0.45, 1.0)),
                    "iroha": ImageAsset(f"{BELIFT}/b4167ab5-77ea-45c4-96b6-fad1bcdec3e9.jpg", focal=(0.50, 0.45, 1.0)),
                },
            ),
            ConceptSetSpec(
                set_id="super_real_me",
                era_id="illit_super_real_me",
                title_ko="SUPER REAL ME · SUPER ME",
                date="2024-03-25",
                source_note="BELIFT LAB Official (beliftlab.com)",
                group_image=ImageAsset(
                    f"{BELIFT}/c8e6ed87-f720-4bd8-b60c-76d7f597336e.jpg",
                    focal=(0.50, 0.44, 1.0),
                ),
                members={
                    "yunah": ImageAsset(f"{BELIFT}/96252b53-aaaf-4691-800c-284e10d6c972.jpg", focal=(0.52, 0.38, 1.0)),
                    "minju": ImageAsset(f"{BELIFT}/e7a37186-5a87-4a57-b53c-a478b6c3f4ac.jpg", focal=(0.50, 0.54, 1.28)),
                    "moka": ImageAsset(f"{BELIFT}/b386dbc4-2542-47c6-b91c-335efc91998b.jpg", focal=(0.50, 0.38, 1.0)),
                    "wonhee": ImageAsset(f"{BELIFT}/0d494574-2804-4928-a52e-33710817af9f.jpg", focal=(0.50, 0.36, 1.0)),
                    "iroha": ImageAsset(f"{BELIFT}/ddf1b50c-691f-420d-b0c2-5abdaf61c284.jpg", focal=(0.50, 0.36, 1.0)),
                },
            ),
        ),
    ),
    # =========================================================================
    # 3. IVE (6 members: yujin, gaeul, rei, wonyoung, liz, leeseo)
    # =========================================================================
    GroupConceptConfig(
        group_id="ive",
        default_set_id="looks_can_kill",
        hero_image=ImageAsset(
            f"{IVE_OFF}/profile.jpg",
            focal=(0.50, 0.38, 1.0),
        ),
        hero_title_ko="IVE 《Looks Can Kill》 공식 6인 완전체 스튜디오 콘셉트",
        hero_caption_ko="스타쉽 공식 홈페이지 공개 IVE 6인 완전체 스튜디오 프로필 콘셉트 포토.",
        hero_date_label="2026.10.19",
        hero_source_name="IVE Official (ive-official.com)",
        hero_source_url="https://ive-official.com/profile/",
        sets=(
            ConceptSetSpec(
                set_id="looks_can_kill",
                era_id="revive_looks",
                title_ko="Looks Can Kill (공식 프로필)",
                date="2026-10-19",
                source_note="IVE Official (ive-official.com)",
                group_image=ImageAsset(f"{IVE_OFF}/profile.jpg", focal=(0.50, 0.38, 1.0)),
                members={
                    "yujin": ImageAsset(f"{IVE_OFF}/profile_01.jpg", focal=(0.50, 0.38, 1.0)),
                    "gaeul": ImageAsset(f"{IVE_OFF}/profile_02.jpg", focal=(0.50, 0.38, 1.0)),
                    "rei": ImageAsset(f"{IVE_OFF}/profile_03.jpg", focal=(0.50, 0.38, 1.0)),
                    "wonyoung": ImageAsset(f"{IVE_OFF}/profile_04.jpg", focal=(0.50, 0.38, 1.0)),
                    "liz": ImageAsset(f"{IVE_OFF}/profile_05.jpg", focal=(0.50, 0.38, 1.0)),
                    "leeseo": ImageAsset(f"{IVE_OFF}/profile_06.jpg", focal=(0.50, 0.38, 1.0)),
                },
            ),
            ConceptSetSpec(
                set_id="ive_switch",
                era_id="ive_switch",
                title_ko="IVE SWITCH (해야 · Accendio)",
                date="2024-04-29",
                source_note="STARSHIP Official Concept Archive",
                group_image=ImageAsset(f"{DBKPOP}/2024/04/ive_Switch_concept_all_group.jpg", focal=(0.50, 0.40, 1.0)),
                members={
                    "yujin": ImageAsset(f"{DBKPOP}/2024/04/ive_Switch_concept_yujin.jpg", focal=(0.50, 0.45, 1.0)),
                    "gaeul": ImageAsset(f"{DBKPOP}/2024/04/ive_Switch_concept_gaeul.jpg", focal=(0.50, 0.45, 1.0)),
                    "rei": ImageAsset(f"{DBKPOP}/2024/04/ive_Switch_concept_rei.jpg", focal=(0.50, 0.45, 1.0)),
                    "wonyoung": ImageAsset(f"{DBKPOP}/2024/04/ive_Switch_concept_wonyoung.jpg", focal=(0.50, 0.45, 1.0)),
                    "liz": ImageAsset(f"{DBKPOP}/2024/04/ive_Switch_concept_liz.jpg", focal=(0.50, 0.45, 1.0)),
                    "leeseo": ImageAsset(f"{DBKPOP}/2024/04/ive_Switch_concept_leeseo.jpg", focal=(0.50, 0.45, 1.0)),
                },
            ),
            ConceptSetSpec(
                set_id="ive_mine",
                era_id="ive_mine",
                title_ko="I'VE MINE (Baddie · Either Way)",
                date="2023-10-13",
                source_note="STARSHIP Official Concept Archive",
                group_image=ImageAsset(f"{DBKPOP}/2023/10/ive_ive_mine_concept_all_group.jpg", focal=(0.50, 0.52, 1.0)),
                members={
                    "yujin": ImageAsset(f"{DBKPOP}/2023/10/ive_ive_mine_concept_yujin.jpg", focal=(0.60, 0.30, 1.28)),
                    "gaeul": ImageAsset(f"{DBKPOP}/2023/10/ive_ive_mine_concept_gaeul.jpg", focal=(0.62, 0.36, 1.18)),
                    "rei": ImageAsset(f"{DBKPOP}/2023/10/ive_ive_mine_concept_rei.jpg", focal=(0.50, 0.32, 1.10)),
                    "wonyoung": ImageAsset(f"{DBKPOP}/2023/10/ive_ive_mine_concept_wonyoung.jpg", focal=(0.50, 0.36, 1.05)),
                    "liz": ImageAsset(f"{DBKPOP}/2023/10/ive_ive_mine_concept_liz.jpg", focal=(0.50, 0.42, 1.0)),
                    "leeseo": ImageAsset(f"{DBKPOP}/2023/10/ive_ive_mine_concept_leeseo.jpg", focal=(0.50, 0.34, 1.10)),
                },
            ),
            ConceptSetSpec(
                set_id="ive_ive",
                era_id="ive_ive",
                title_ko="I've IVE (I AM · 모노크롬)",
                date="2023-04-10",
                source_note="STARSHIP Official Concept Archive",
                group_image=ImageAsset(f"{DBKPOP}/2023/04/ive_ive_ive_concept_all_group.jpg", focal=(0.50, 0.36, 1.0)),
                members={
                    "yujin": ImageAsset(f"{DBKPOP}/2023/04/ive_ive_ive_concept_yujin.jpg", focal=(0.50, 0.42, 1.0)),
                    "gaeul": ImageAsset(f"{DBKPOP}/2023/04/ive_ive_ive_concept_gaeul.jpg", focal=(0.50, 0.42, 1.0)),
                    "rei": ImageAsset(f"{DBKPOP}/2023/04/ive_ive_ive_concept_rei.jpg", focal=(0.50, 0.28, 1.48)),
                    "wonyoung": ImageAsset(f"{DBKPOP}/2023/04/ive_ive_ive_concept_wonyoung.jpg", focal=(0.50, 0.28, 1.32)),
                    "liz": ImageAsset(f"{DBKPOP}/2023/04/ive_ive_ive_concept_liz.jpg", focal=(0.50, 0.40, 1.0)),
                    "leeseo": ImageAsset(f"{DBKPOP}/2023/04/ive_ive_ive_concept_leeseo.jpg", focal=(0.58, 0.44, 1.72)),
                },
            ),
        ),
    ),
    # =========================================================================
    # 4. IZ*ONE (12 members: izone_eunbi .. izone_wonyoung)
    # =========================================================================
    GroupConceptConfig(
        group_id="izone",
        default_set_id="oneiric_diary",
        hero_image=ImageAsset(
            f"{DBKPOP}/2020/06/izone_oneiric_diary_teaser_diary_3_group.jpg",
            focal=(0.50, 0.48, 1.0),
        ),
        hero_title_ko="IZ*ONE 《Oneiric Diary (환상동화)》 공식 12인 완전체 콘셉트",
        hero_caption_ko="미니 3집 《Oneiric Diary》 12인 완전체 공식 스튜디오 콘셉트 포토.",
        hero_date_label="2020.06.15",
        hero_source_name="IZ*ONE Official Concept Archive",
        hero_source_url="https://www.youtube.com/@officialIZONE",
        sets=(
            ConceptSetSpec(
                set_id="oneiric_diary",
                era_id="izone_oneiric",
                title_ko="Oneiric Diary (환상동화)",
                date="2020-06-15",
                source_note="IZ*ONE Official Concept Archive",
                group_image=ImageAsset(
                    f"{DBKPOP}/2020/06/izone_oneiric_diary_teaser_diary_3_group.jpg",
                    focal=(0.50, 0.48, 1.0),
                ),
                members={
                    "izone_eunbi": ImageAsset(f"{DBKPOP}/2020/06/izone_oneiric_diary_teaser_diary_3_kwon_eunbi.jpg", focal=(0.48, 0.34, 1.0)),
                    "izone_sakura": ImageAsset(f"{DBKPOP}/2020/06/izone_oneiric_diary_teaser_diary_3_miyawaki_sakura.jpg", focal=(0.48, 0.42, 1.0)),
                    "izone_hyewon": ImageAsset(f"{DBKPOP}/2020/06/izone_oneiric_diary_teaser_diary_3_kang_hyewon.jpg", focal=(0.54, 0.42, 1.0)),
                    "izone_yena": ImageAsset(f"{DBKPOP}/2020/06/izone_oneiric_diary_teaser_diary_3_choi_yena.jpg", focal=(0.50, 0.42, 1.0)),
                    "izone_chaeyeon": ImageAsset(f"{DBKPOP}/2020/06/izone_oneiric_diary_teaser_diary_3_lee_chaeyeon.jpg", focal=(0.50, 0.42, 1.0)),
                    "izone_chaewon": ImageAsset(f"{DBKPOP}/2020/06/izone_oneiric_diary_teaser_diary_3_kim_chaewon.jpg", focal=(0.48, 0.40, 1.0)),
                    "izone_minju": ImageAsset(f"{DBKPOP}/2020/06/izone_oneiric_diary_teaser_diary_3_kim_minju.jpg", focal=(0.55, 0.34, 1.16)),
                    "izone_nako": ImageAsset(f"{DBKPOP}/2020/06/izone_oneiric_diary_teaser_diary_3_yabuki_nako.jpg", focal=(0.50, 0.36, 1.0)),
                    "izone_hitomi": ImageAsset(f"{DBKPOP}/2020/06/izone_oneiric_diary_teaser_diary_3_honda_hitomi.jpg", focal=(0.50, 0.36, 1.0)),
                    "izone_yuri": ImageAsset(f"{DBKPOP}/2020/06/izone_oneiric_diary_teaser_diary_3_jo_yuri.jpg", focal=(0.54, 0.42, 1.0)),
                    "izone_yujin": ImageAsset(f"{DBKPOP}/2020/06/izone_oneiric_diary_teaser_diary_3_an_yujin.jpg", focal=(0.56, 0.44, 1.0)),
                    "izone_wonyoung": ImageAsset(f"{DBKPOP}/2020/06/izone_oneiric_diary_teaser_diary_3_jang_wonyoung.jpg", focal=(0.52, 0.36, 1.0)),
                },
            ),
            ConceptSetSpec(
                set_id="one_reeler",
                era_id="izone_onereeler",
                title_ko="One-reeler / Act IV (Panorama)",
                date="2020-12-07",
                source_note="IZ*ONE Official Concept Archive",
                group_image=ImageAsset(
                    "https://is1-ssl.mzstatic.com/image/thumb/Features125/v4/78/b7/31/78b7317a-0135-4949-13b2-c0715eceac99/mzl.sxnuczgj.jpg/1600x1600cc.jpg",
                    fallback_url=f"{DBKPOP}/2020/11/izone_one_reeler_teaser_1_color_of_youth_all.jpg",
                    focal=(0.50, 0.48, 1.0),
                ),
                members={
                    "izone_eunbi": ImageAsset(f"{DBKPOP}/2020/11/izone_one_reeler_teaser_1_color_of_youth_kwon_eunbi.jpg", focal=(0.56, 0.42, 1.0)),
                    "izone_sakura": ImageAsset(f"{DBKPOP}/2020/11/izone_one_reeler_teaser_1_color_of_youth_miyawaki_sakura.jpg", focal=(0.48, 0.42, 1.0)),
                    "izone_hyewon": ImageAsset(f"{DBKPOP}/2020/11/izone_one_reeler_teaser_1_color_of_youth_kang_hyewon.jpg", focal=(0.54, 0.42, 1.0)),
                    "izone_yena": ImageAsset(f"{DBKPOP}/2020/11/izone_one_reeler_teaser_1_color_of_youth_choi_yena.jpg", focal=(0.50, 0.34, 1.0)),
                    "izone_chaeyeon": ImageAsset(f"{DBKPOP}/2020/11/izone_one_reeler_teaser_1_color_of_youth_lee_chaeyeon.jpg", focal=(0.56, 0.42, 1.0)),
                    "izone_chaewon": ImageAsset(f"{DBKPOP}/2020/11/izone_one_reeler_teaser_1_color_of_youth_kim_chaewon.jpg", focal=(0.50, 0.42, 1.0)),
                    "izone_minju": ImageAsset(f"{DBKPOP}/2020/11/izone_one_reeler_teaser_1_color_of_youth_kim_minju.jpg", focal=(0.56, 0.42, 1.0)),
                    "izone_nako": ImageAsset(f"{DBKPOP}/2020/11/izone_one_reeler_teaser_1_color_of_youth_yabuki_nako.jpg", focal=(0.52, 0.42, 1.0)),
                    "izone_hitomi": ImageAsset(f"{DBKPOP}/2020/11/izone_one_reeler_teaser_1_color_of_youth_honda_hitomi.jpg", focal=(0.52, 0.34, 1.05)),
                    "izone_yuri": ImageAsset(f"{DBKPOP}/2020/11/izone_one_reeler_teaser_1_color_of_youth_jo_yuri.jpg", focal=(0.50, 0.36, 1.0)),
                    "izone_yujin": ImageAsset(f"{DBKPOP}/2020/11/izone_one_reeler_teaser_1_color_of_youth_an_yujin.jpg", focal=(0.54, 0.42, 1.0)),
                    "izone_wonyoung": ImageAsset(f"{DBKPOP}/2020/11/izone_one_reeler_teaser_1_color_of_youth_jang_wonyoung.jpg", focal=(0.52, 0.40, 1.08)),
                },
            ),
            ConceptSetSpec(
                set_id="bloomiz",
                era_id="izone_bloomiz",
                title_ko="BLOOM*IZ (FIESTA · 화이트)",
                date="2020-02-17",
                source_note="IZ*ONE Official Concept Archive",
                group_image=ImageAsset(
                    f"{DBKPOP}/2020/02/IZ_ONE_Bloom_IZ_Unreleased_Teaser_all_group.jpg",
                    focal=(0.50, 0.46, 1.0),
                ),
                members={
                    "izone_eunbi": ImageAsset(f"{DBKPOP}/2020/02/IZ_ONE_Bloom_IZ_Unreleased_Teaser_Kwon_Eunbi.jpg", focal=(0.50, 0.30, 1.38)),
                    "izone_sakura": ImageAsset(f"{DBKPOP}/2020/02/IZ_ONE_Bloom_IZ_Unreleased_Teaser_Miyawaki_Sakura.jpg", focal=(0.42, 0.28, 1.50)),
                    "izone_hyewon": ImageAsset(f"{DBKPOP}/2020/02/IZ_ONE_Bloom_IZ_Unreleased_Teaser_Kang_Hyewon.jpg", focal=(0.50, 0.38, 1.0)),
                    "izone_yena": ImageAsset(f"{DBKPOP}/2020/02/IZ_ONE_Bloom_IZ_Unreleased_Teaser_Choi_Yena.jpg", focal=(0.54, 0.44, 1.0)),
                    "izone_chaeyeon": ImageAsset(f"{DBKPOP}/2020/02/IZ_ONE_Bloom_IZ_Unreleased_Teaser_Lee_Chaeyeon.jpg", focal=(0.44, 0.42, 1.12)),
                    "izone_chaewon": ImageAsset(f"{DBKPOP}/2020/02/IZ_ONE_Bloom_IZ_Unreleased_Teaser_Kim_Chaewon.jpg", focal=(0.50, 0.36, 1.0)),
                    "izone_minju": ImageAsset(f"{DBKPOP}/2020/02/IZ_ONE_Bloom_IZ_Unreleased_Teaser_Kim_Minju.jpg", focal=(0.56, 0.44, 1.0)),
                    "izone_nako": ImageAsset(f"{DBKPOP}/2020/02/IZ_ONE_Bloom_IZ_Unreleased_Teaser_Yabuki_Nako.jpg", focal=(0.52, 0.42, 1.0)),
                    "izone_hitomi": ImageAsset(f"{DBKPOP}/2020/02/IZ_ONE_Bloom_IZ_Unreleased_Teaser_Honda_Hitomi.jpg", focal=(0.46, 0.34, 1.34)),
                    "izone_yuri": ImageAsset(f"{DBKPOP}/2020/02/IZ_ONE_Bloom_IZ_Unreleased_Teaser_Jo_Yuri.jpg", focal=(0.46, 0.42, 1.15)),
                    "izone_yujin": ImageAsset(f"{DBKPOP}/2020/02/IZ_ONE_Bloom_IZ_Unreleased_Teaser_An_Yujin.jpg", focal=(0.46, 0.38, 1.25)),
                    "izone_wonyoung": ImageAsset(f"{DBKPOP}/2020/02/IZ_ONE_Bloom_IZ_Unreleased_Teaser_Jang_Wonyoung.jpg", focal=(0.50, 0.42, 1.0)),
                },
            ),
            ConceptSetSpec(
                set_id="heartiz",
                era_id="izone_heartiz",
                title_ko="HEART*IZ (비올레타 · Sapphire)",
                date="2019-04-01",
                source_note="IZ*ONE Official Concept Archive",
                group_image=ImageAsset(
                    f"{DBKPOP}/2019/03/izone_heart_iz_sapphire_all.jpg",
                    focal=(0.50, 0.44, 1.0),
                ),
                members={
                    "izone_eunbi": ImageAsset(f"{DBKPOP}/2019/03/izone_heart_iz_sapphire_kwon_eunbi.jpg", focal=(0.50, 0.38, 1.0)),
                    "izone_sakura": ImageAsset(f"{DBKPOP}/2019/03/izone_heart_iz_sapphire_miyawaki_sakura.jpg", focal=(0.50, 0.38, 1.0)),
                    "izone_hyewon": ImageAsset(f"{DBKPOP}/2019/03/izone_heart_iz_sapphire_kang_hyewon.jpg", focal=(0.50, 0.38, 1.0)),
                    "izone_yena": ImageAsset(f"{DBKPOP}/2019/03/izone_heart_iz_sapphire_choi_yena.jpg", focal=(0.50, 0.38, 1.0)),
                    "izone_chaeyeon": ImageAsset(f"{DBKPOP}/2019/03/izone_heart_iz_sapphire_lee_chaeyeon.jpg", focal=(0.50, 0.38, 1.0)),
                    "izone_chaewon": ImageAsset(f"{DBKPOP}/2019/03/izone_heart_iz_sapphire_kim_chaewon.jpg", focal=(0.50, 0.38, 1.0)),
                    "izone_minju": ImageAsset(f"{DBKPOP}/2019/03/izone_heart_iz_sapphire_kim_minju.jpg", focal=(0.50, 0.38, 1.0)),
                    "izone_nako": ImageAsset(f"{DBKPOP}/2019/03/izone_heart_iz_sapphire_yabuki_nako.jpg", focal=(0.50, 0.38, 1.0)),
                    "izone_hitomi": ImageAsset(f"{DBKPOP}/2019/03/izone_heart_iz_sapphire_honda_hitomi.jpg", focal=(0.50, 0.38, 1.0)),
                    "izone_yuri": ImageAsset(f"{DBKPOP}/2019/03/izone_heart_iz_sapphire_jo_yuri.jpg", focal=(0.50, 0.38, 1.0)),
                    "izone_yujin": ImageAsset(f"{DBKPOP}/2019/03/izone_heart_iz_sapphire_an_yujin.jpg", focal=(0.50, 0.38, 1.0)),
                    "izone_wonyoung": ImageAsset(f"{DBKPOP}/2019/03/izone_heart_iz_sapphire_jang_wonyoung.jpg", focal=(0.50, 0.38, 1.0)),
                },
            ),
        ),
    ),
)


# ---------------------------------------------------------------------------
# Fetch, Smart Focal Crop, & Export Helpers
# ---------------------------------------------------------------------------


def _cache_path_for(url_or_path: str) -> Path:
    h = hashlib.sha256(url_or_path.encode("utf-8")).hexdigest()[:20]
    ext = Path(url_or_path.split("?")[0]).suffix.lower()
    if ext not in (".jpg", ".jpeg", ".png", ".webp"):
        ext = ".jpg"
    return CACHE_DIR / f"{h}{ext}"


def _fetch_source(asset: ImageAsset) -> Path:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    src = asset.source
    if not src.startswith("http"):
        local_p = Path(src)
        cached = _cache_path_for(src)
        if local_p.exists():
            if not cached.exists():
                shutil.copy2(local_p, cached)
            return cached
        if cached.exists():
            return cached
        if asset.fallback_url:
            src = asset.fallback_url
        else:
            raise FileNotFoundError(f"Missing local concept source: {local_p}")

    cached = _cache_path_for(src)
    if cached.exists() and cached.stat().st_size > 2000:
        return cached

    last_err: Optional[Exception] = None
    for candidate_url in [u for u in (src, asset.fallback_url) if u]:
        for attempt in range(3):
            try:
                resp = requests.get(candidate_url, headers=UA, timeout=30)
                if resp.status_code == 200 and len(resp.content) > 2000:
                    cached.write_bytes(resp.content)
                    return cached
                last_err = RuntimeError(f"HTTP {resp.status_code} for {candidate_url}")
            except Exception as exc:
                last_err = exc
    raise RuntimeError(f"Failed to fetch concept image {src}: {last_err}")


def _crop_to_aspect(
    img: Image.Image,
    target_w: int,
    target_h: int,
    focal: FocalSpec = (0.5, 0.38, 1.0),
) -> Image.Image:
    """Focal-aware editorial crop to exact (target_w, target_h) preserving heads & sharpness."""
    img = ImageOps.exif_transpose(img).convert("RGB")
    w, h = img.size
    cx_f, cy_f, zoom = focal
    zoom = max(1.0, float(zoom))
    target_ar = target_w / float(target_h)
    src_ar = w / float(h)

    if src_ar > target_ar:
        crop_h = h / zoom
        crop_w = crop_h * target_ar
    else:
        crop_w = w / zoom
        crop_h = crop_w / target_ar

    crop_w = min(float(w), crop_w)
    crop_h = min(float(h), crop_h)

    cx = cx_f * w
    cy = cy_f * h
    x0 = max(0.0, min(w - crop_w, cx - crop_w / 2.0))
    y0 = max(0.0, min(h - crop_h, cy - crop_h / 2.0))
    cropped = img.crop((round(x0), round(y0), round(x0 + crop_w), round(y0 + crop_h)))

    upscaling = cropped.width < target_w or cropped.height < target_h
    out = cropped.resize((target_w, target_h), Image.Resampling.LANCZOS)
    if upscaling:
        out = out.filter(ImageFilter.UnsharpMask(radius=1.1, percent=70, threshold=3))
    return out


def _save_jpeg(im: Image.Image, dest: Path, quality: int = 90) -> Tuple[int, int]:
    dest.parent.mkdir(parents=True, exist_ok=True)
    im.save(dest, format="JPEG", quality=quality, optimize=True, progressive=True)
    return im.size


def _write_json_pair(rel_path: str, payload: object, *, compact: bool = False) -> None:
    text = (
        json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
        if compact
        else json.dumps(payload, ensure_ascii=False, indent=2)
    )
    for root in (DATA_DIR, WEB_PUBLIC_DATA):
        fp = root / rel_path
        fp.parent.mkdir(parents=True, exist_ok=True)
        fp.write_text(text, encoding="utf-8")


# ---------------------------------------------------------------------------
# Main Harvest + Sync + QA Contact Sheet Pipeline
# ---------------------------------------------------------------------------


def harvest_all(*, qa_dir: Optional[Path] = None) -> dict:
    # 1. Pre-fetch all unique source assets in parallel
    unique_assets: List[ImageAsset] = []
    seen_src: set[str] = set()
    for cfg in GROUP_CONFIGS:
        for asset in [cfg.hero_image] + [s.group_image for s in cfg.sets] + [
            m for s in cfg.sets for m in s.members.values()
        ]:
            if asset.source not in seen_src:
                seen_src.add(asset.source)
                unique_assets.append(asset)

    print(f"Fetching/verifying {len(unique_assets)} unique official concept assets...")
    with ThreadPoolExecutor(max_workers=8) as ex:
        list(ex.map(_fetch_source, unique_assets))
    print("All official concept assets cached cleanly.")

    summary: dict = {"groups": {}}
    default_portraits_by_group: Dict[str, Dict[str, str]] = {}

    for cfg in GROUP_CONFIGS:
        gid = cfg.group_id
        print(f"\n=== Processing {gid} ({len(cfg.sets)} concept sets) ===")

        # A. Build Hub/Hero 16:10 group cover -> media/{gid}/hero.jpg AND media/{gid}/group/01.jpg
        hero_src = _fetch_source(cfg.hero_image)
        with Image.open(hero_src) as raw_hero:
            hero_tw, hero_th = (1200, 750) if raw_hero.width < 1200 else (1600, 1000)
            hero_im = _crop_to_aspect(raw_hero, hero_tw, hero_th, cfg.hero_image.focal)
        hero_dest = WEB_PUBLIC / "media" / gid / "hero.jpg"
        hero_size = _save_jpeg(hero_im, hero_dest, quality=91)

        grp01_dest = WEB_PUBLIC / "media" / gid / "group" / "01.jpg"
        grp01_dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(hero_dest, grp01_dest)
        print(f"  hero.jpg & group/01.jpg: {hero_size}")

        sets_json: List[dict] = []
        default_portraits: Dict[str, str] = {}

        for s in cfg.sets:
            set_dir = WEB_PUBLIC / "media" / gid / "concept_sets" / s.set_id
            set_dir.mkdir(parents=True, exist_ok=True)

            if s.set_id == cfg.default_set_id:
                group_photo_rel = f"media/{gid}/hero.jpg"
            else:
                grp_src = _fetch_source(s.group_image)
                with Image.open(grp_src) as raw_g:
                    gw, gh = (1200, 750) if raw_g.width < 1200 else (1600, 1000)
                    g_im = _crop_to_aspect(raw_g, gw, gh, s.group_image.focal)
                _save_jpeg(g_im, set_dir / "group.jpg", quality=90)
                group_photo_rel = f"media/{gid}/concept_sets/{s.set_id}/group.jpg"

            member_portraits_map: Dict[str, str] = {}
            for mid, m_asset in s.members.items():
                m_src = _fetch_source(m_asset)
                with Image.open(m_src) as raw_m:
                    m_im = _crop_to_aspect(raw_m, 600, 750, m_asset.focal)
                out_fp = set_dir / f"{mid}.jpg"
                _save_jpeg(m_im, out_fp, quality=90)
                rel = f"media/{gid}/concept_sets/{s.set_id}/{mid}.jpg"
                member_portraits_map[mid] = rel

                if s.set_id == cfg.default_set_id:
                    default_portraits[mid] = rel
                    # Also sync legacy avatar.jpg so zero mixed-concept avatar survives anywhere!
                    avatar_fp = WEB_PUBLIC / "media" / gid / "members" / mid / "avatar.jpg"
                    avatar_fp.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copy2(out_fp, avatar_fp)

            sets_json.append(
                {
                    "set_id": s.set_id,
                    "era_id": s.era_id,
                    "title_ko": s.title_ko,
                    "date": s.date,
                    "source_note": s.source_note,
                    "group_photo_path": group_photo_rel,
                    "member_portraits": member_portraits_map,
                }
            )
            print(f"  set {s.set_id}: {len(member_portraits_map)} member portraits + {group_photo_rel}")

        default_portraits_by_group[gid] = default_portraits
        concept_payload = {
            "group_id": gid,
            "default_set_id": cfg.default_set_id,
            "sets": sets_json,
        }
        _write_json_pair(f"groups/{gid}/concept_sets.json", concept_payload, compact=False)

        # Update group's members.json portrait_path -> default unified concept set
        members_fp = DATA_DIR / "groups" / gid / "members.json"
        if members_fp.exists():
            m_data = json.loads(members_fp.read_text(encoding="utf-8"))
            for m in m_data:
                if m["member_id"] in default_portraits:
                    m["portrait_path"] = default_portraits[m["member_id"]]
            _write_json_pair(f"groups/{gid}/members.json", m_data, compact=False)

        # Update group's photos.json entry for group/01.jpg so its dimensions & caption match the new official concept cover
        photos_fp = DATA_DIR / "groups" / gid / "photos.json"
        if photos_fp.exists():
            p_data = json.loads(photos_fp.read_text(encoding="utf-8"))
            for it in p_data.get("items", []):
                if it.get("src") == f"media/{gid}/group/01.jpg":
                    it["title_ko"] = cfg.hero_title_ko
                    it["caption_ko"] = cfg.hero_caption_ko
                    it["date_label"] = cfg.hero_date_label
                    it["width"] = hero_size[0]
                    it["height"] = hero_size[1]
                    it["source_name"] = cfg.hero_source_name
                    it["source_url"] = cfg.hero_source_url
                    it["license"] = "Official Concept Photo"
            # Preserve strict newest-first invariant checked by test_exclusions_and_depth.py
            p_data["items"].sort(key=lambda x: str(x.get("date_label", "")), reverse=True)
            _write_json_pair(f"groups/{gid}/photos.json", p_data, compact=False)

        summary["groups"][gid] = {
            "hero": f"media/{gid}/hero.jpg",
            "hero_size": list(hero_size),
            "default_set_id": cfg.default_set_id,
            "sets": [s["set_id"] for s in sets_json],
            "members_per_set": len(default_portraits),
        }

    # Update data/groups.json + web/public/data/groups.json
    groups_fp = DATA_DIR / "groups.json"
    groups_data = json.loads(groups_fp.read_text(encoding="utf-8"))
    for g in groups_data:
        gid = g["group_id"]
        g["hero_photo_path"] = f"media/{gid}/hero.jpg"
        for m in g.get("members", []):
            mid = m["member_id"]
            if mid in default_portraits_by_group.get(gid, {}):
                m["portrait_path"] = default_portraits_by_group[gid][mid]
    _write_json_pair("groups.json", groups_data, compact=True)

    # Also update search_index.json member thumbnails so global search shows unified portraits
    search_fp = DATA_DIR / "search_index.json"
    if search_fp.exists():
        s_data = json.loads(search_fp.read_text(encoding="utf-8"))
        for entry in s_data:
            if entry.get("kind") == "member":
                gid = entry.get("group_id")
                mid = entry.get("member_id")
                if gid in default_portraits_by_group and mid in default_portraits_by_group[gid]:
                    entry["thumbnail_url"] = default_portraits_by_group[gid][mid]
        _write_json_pair("search_index.json", s_data, compact=True)

    if qa_dir is not None:
        build_qa_contact_sheets(qa_dir)

    return summary


def build_qa_contact_sheets(qa_dir: Path) -> None:
    qa_dir.mkdir(parents=True, exist_ok=True)

    # 1. All 4 Hub Covers (2x2 grid, 16:10 exact preview)
    cw, ch = 640, 400
    hub_sheet = Image.new("RGB", (cw * 2 + 30, (ch + 32) * 2 + 20), (16, 16, 18))
    hd = ImageDraw.Draw(hub_sheet)
    for idx, cfg in enumerate(GROUP_CONFIGS):
        r, c = divmod(idx, 2)
        p = WEB_PUBLIC / "media" / cfg.group_id / "hero.jpg"
        with Image.open(p) as im:
            sz = im.size
            thumb = im.convert("RGB").resize((cw, ch), Image.Resampling.LANCZOS)
        x = 10 + c * (cw + 10)
        y = 10 + r * (ch + 32)
        hub_sheet.paste(thumb, (x, y + 24))
        hd.text((x + 4, y + 4), f"{cfg.group_id.upper()} hero.jpg {sz} ({cfg.default_set_id})", fill=(245, 245, 245))
    hub_sheet.save(qa_dir / "qa_hub_covers.jpg", quality=92)

    # 2. Per-group unified concept sets sheets
    for cfg in GROUP_CONFIGS:
        gid = cfg.group_id
        if gid != "izone":
            cols = 1 + len(cfg.sets[0].members)
            tw, th = 220, 275
            rows = len(cfg.sets)
            sheet = Image.new("RGB", (cols * tw + 20, rows * (th + 34) + 20), (16, 16, 18))
            sd = ImageDraw.Draw(sheet)
            for r, s in enumerate(cfg.sets):
                y = 10 + r * (th + 34)
                grp_rel = f"media/{gid}/hero.jpg" if s.set_id == cfg.default_set_id else f"media/{gid}/concept_sets/{s.set_id}/group.jpg"
                with Image.open(WEB_PUBLIC / grp_rel) as gim:
                    gt = gim.convert("RGB")
                    gt.thumbnail((tw - 10, th - 10))
                sheet.paste(gt, (10, y + 28 + (th - 10 - gt.height) // 2))
                sd.text((10, y + 6), f"{s.set_id} (GRP)", fill=(255, 220, 120))
                for c, mid in enumerate(s.members.keys(), start=1):
                    mp = WEB_PUBLIC / "media" / gid / "concept_sets" / s.set_id / f"{mid}.jpg"
                    with Image.open(mp) as mim:
                        mt = mim.convert("RGB").resize((tw - 10, th - 10), Image.Resampling.LANCZOS)
                    sheet.paste(mt, (10 + c * tw, y + 28))
                    sd.text((10 + c * tw, y + 6), f"{mid}", fill=(240, 240, 240))
            sheet.save(qa_dir / f"qa_concepts_{gid}.jpg", quality=90)
        else:
            # IZ*ONE has 12 members per set -> render 2 clean sheets (2 sets per sheet, 6 members per row!)
            tw, th = 200, 250
            for part_idx, subset in enumerate((cfg.sets[:2], cfg.sets[2:]), start=1):
                rows_per_set = 3  # row 0: group banner, row 1: 6 members, row 2: 6 members
                total_h = len(subset) * (220 + 2 * (th + 28) + 20) + 20
                sheet = Image.new("RGB", (6 * tw + 20, total_h), (16, 16, 18))
                sd = ImageDraw.Draw(sheet)
                cur_y = 10
                for s in subset:
                    grp_rel = f"media/{gid}/hero.jpg" if s.set_id == cfg.default_set_id else f"media/{gid}/concept_sets/{s.set_id}/group.jpg"
                    sd.text((12, cur_y + 2), f"IZ*ONE SET: {s.set_id} ({s.date})", fill=(255, 210, 120))
                    with Image.open(WEB_PUBLIC / grp_rel) as gim:
                        gt = gim.convert("RGB").resize((320, 200), Image.Resampling.LANCZOS)
                    sheet.paste(gt, (12, cur_y + 22))
                    cur_y += 230
                    mids = list(s.members.keys())
                    for idx_m, mid in enumerate(mids):
                        rr, cc = divmod(idx_m, 6)
                        mp = WEB_PUBLIC / "media" / gid / "concept_sets" / s.set_id / f"{mid}.jpg"
                        with Image.open(mp) as mim:
                            mt = mim.convert("RGB").resize((tw - 10, th - 10), Image.Resampling.LANCZOS)
                        mx = 10 + cc * tw
                        my = cur_y + rr * (th + 28)
                        sheet.paste(mt, (mx, my + 22))
                        sd.text((mx + 2, my + 4), mid.replace("izone_", ""), fill=(240, 240, 240))
                    cur_y += 2 * (th + 28) + 18
                sheet.save(qa_dir / f"qa_concepts_izone_part{part_idx}.jpg", quality=90)
    print(f"Wrote all QA contact sheets to {qa_dir}")


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Harvest Tier-A unified official concept sets & Hub covers.")
    parser.add_argument("--qa-dir", type=Path, default=None, help="Directory for visual QA contact sheets.")
    args = parser.parse_args(argv)
    summary = harvest_all(qa_dir=args.qa_dir)
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
