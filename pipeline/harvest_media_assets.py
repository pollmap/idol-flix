"""High-resolution 2026 newest-first media asset harvester, processor, and contact-sheet QA builder
for all 4 active groups: KiiiKiii, ILLIT, IVE, and IZ*ONE (28 members, 25 eras, 4 lightsticks).

Follows deterministic Tier 1 -> Tier 2 -> Tier 3 provenance:
  Tier 1: Wikimedia Commons / Wikipedia high-res imageinfo.url (CC/openly licensed)
  Tier 2: Openly accessible official music/brand CDNs (Apple Music 1200x1200 album art, official merch lightsticks)
  Tier 3: Official YouTube maxresdefault.jpg (1280x720) with clean framing

Strictly prioritizes 2026 > 2025 > 2024 clean official/studio/photocall/editorial visuals.
Outputs:
  - web/public/media/{gid}/members/{mid}/avatar.jpg (600x750 crisp 4:5 portrait)
  - web/public/media/{gid}/members/{mid}/01.jpg ... (<=1920px long edge)
  - web/public/media/{gid}/group/01.jpg ...
  - web/public/media/{gid}/albums/{era_id}.jpg
  - web/public/media/{gid}/lightstick/lightstick.jpg
  - data/groups/{gid}/photos.json (strictly newest-first by date_label)
"""

from __future__ import annotations

import argparse
import json
import logging
import re
import sys
import time
import urllib.parse
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Optional

from PIL import Image, ImageDraw, ImageOps

_REPO_ROOT = str(Path(__file__).resolve().parent.parent)
if _REPO_ROOT not in sys.path:
    sys.path.insert(0, _REPO_ROOT)

from pipeline.models import GROUP_ORDER, GroupId, GroupPhotos, PhotoItem, PhotoKind

logger = logging.getLogger(__name__)

ROOT_DIR = Path(__file__).resolve().parent.parent
CACHE_DIR = ROOT_DIR / "pipeline" / ".cache" / "media_src"
WEB_MEDIA_DIR = ROOT_DIR / "web" / "public" / "media"
DATA_DIR = ROOT_DIR / "data"
DEFAULT_QA_DIR = Path(
    r"C:\Users\lch68\.gemini\antigravity\scratch\teamwork_tmp\c451689d-0081-4697-8cf2-3755948af346\media_qa"
)

UA = "IdolFlixMediaBuilder/2.0 (https://pollmap.github.io/idol-flix)"


@dataclass(frozen=True)
class MediaSpec:
    photo_id: str
    group_id: GroupId
    kind: PhotoKind
    member_ids: tuple[str, ...]
    era_id: Optional[str]
    title_ko: str
    caption_ko: str
    date_label: str  # YYYY.MM.DD or YYYY.MM
    source_tier: str  # "commons" | "direct" | "youtube_maxres"
    source_ref: str
    source_name: str
    source_url: str
    license: str
    is_avatar_candidate: bool = False
    crop_fracs: Optional[tuple[float, float, float, float]] = None  # (x0, y0, x1, y1) in [0..1]
    avatar_cx: float = 0.5  # horizontal focal center for landscape -> 4:5 avatar crop


# ---------------------------------------------------------------------------
# 1. Official 1200x1200 Album Covers (25 Eras across 4 Groups)
# ---------------------------------------------------------------------------

ALBUM_SPECS: list[MediaSpec] = [
    # KiiiKiii (4)
    MediaSpec("kk_album_whykiiikiii", "kiiikiii", "album", ("jiyu", "leesol", "sui", "haum", "kya"), "whykiiikiii",
              "미니 3집 《WhyKiiiKiii》 공식 커버", "KiiiKiii 미니 3집 《WhyKiiiKiii》 공식 앨범 아트워크.", "2026.08.10",
              "direct", "https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/07/82/06/078206df-b63f-d1e6-4c62-d56e69949b30/885288015478.jpg/1200x1200bb.jpg",
              "Apple Music Official Artwork", "https://music.apple.com/", "Official Album Cover"),
    MediaSpec("kk_album_delulu_pack", "kiiikiii", "album", ("jiyu", "leesol", "sui", "haum", "kya"), "delulu_pack",
              "미니 2집 《Delulu Pack》 공식 커버", "KiiiKiii 미니 2집 《Delulu Pack》 공식 앨범 아트워크.", "2026.01.26",
              "direct", "https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/1c/b4/81/1cb481b3-9b5b-83bf-e047-41e3089b0653/199806885123.jpg/1200x1200bb.jpg",
              "Apple Music Official Artwork", "https://music.apple.com/", "Official Album Cover"),
    MediaSpec("kk_album_dancing_alone", "kiiikiii", "album", ("jiyu", "leesol", "sui", "haum", "kya"), "dancing_alone",
              "디지털 싱글 《DANCING ALONE》 공식 커버", "KiiiKiii 디지털 싱글 《DANCING ALONE》 공식 앨범 아트워크.", "2025.08.06",
              "direct", "https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/f4/d2/b7/f4d2b722-8292-9123-2282-22cb2b54200a/199538356090.jpg/1200x1200bb.jpg",
              "Apple Music Official Artwork", "https://music.apple.com/", "Official Album Cover"),
    MediaSpec("kk_album_uncut_gem", "kiiikiii", "album", ("jiyu", "leesol", "sui", "haum", "kya"), "uncut_gem",
              "데뷔 미니 1집 《UNCUT GEM》 공식 커버", "KiiiKiii 데뷔 미니 1집 《UNCUT GEM》 공식 앨범 아트워크.", "2025.03.24",
              "direct", "https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/59/5f/01/595f011c-399f-90d8-27c4-c9f800efae06/199066718230.jpg/1200x1200bb.jpg",
              "Apple Music Official Artwork", "https://music.apple.com/", "Official Album Cover"),

    # ILLIT (7)
    MediaSpec("il_album_break_even", "illit", "album", ("yunah", "minju", "moka", "wonhee", "iroha"), "illit_break_even",
              "미니 5집 《BREAK EVEN》 공식 커버", "ILLIT 미니 5집 《BREAK EVEN》 공식 앨범 아트워크.", "2026.10.26",
              "direct", "https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/b9/40/bf/b940bf84-9f10-15e6-423f-3cdca2bbdd21/823375411949_Cover.jpg/1200x1200bb.jpg",
              "Apple Music Official Artwork", "https://music.apple.com/", "Official Album Cover"),
    MediaSpec("il_album_mamihlapinatapai", "illit", "album", ("yunah", "minju", "moka", "wonhee", "iroha"), "illit_mamihlapinatapai",
              "미니 4집 《MAMIHLAPINATAPAI》 공식 커버", "ILLIT 미니 4집 《MAMIHLAPINATAPAI》 공식 앨범 아트워크.", "2026.04.30",
              "direct", "https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/db/56/04/db5604ab-c7f4-b982-8c76-98ee766ac294/823375069195_Cover.jpg/1200x1200bb.jpg",
              "Apple Music Official Artwork", "https://music.apple.com/", "Official Album Cover"),
    MediaSpec("il_album_not_cute_anymore", "illit", "album", ("yunah", "minju", "moka", "wonhee", "iroha"), "illit_not_cute_anymore",
              "싱글 1집 《NOT CUTE ANYMORE》 공식 커버", "ILLIT 싱글 1집 《NOT CUTE ANYMORE》 공식 앨범 아트워크.", "2025.11.24",
              "direct", "https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/a5/de/95/a5de954b-4e07-975b-1621-7681fd218e15/198704763106_Cover.jpg/1200x1200bb.jpg",
              "Apple Music Official Artwork", "https://music.apple.com/", "Official Album Cover"),
    MediaSpec("il_album_toki_yo_tomare", "illit", "album", ("yunah", "minju", "moka", "wonhee", "iroha"), "illit_toki_yo_tomare",
              "일본 싱글 1집 《Toki Yo Tomare》 공식 커버", "ILLIT 일본 싱글 1집 《時よ止まれ》 공식 앨범 아트워크.", "2025.09.01",
              "direct", "https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/7a/dd/38/7add3855-6b63-424b-4617-7fdd80b30afe/25UM1IM06749.rgb.jpg/1200x1200bb.jpg",
              "Apple Music Official Artwork", "https://music.apple.com/", "Official Album Cover"),
    MediaSpec("il_album_bomb", "illit", "album", ("yunah", "minju", "moka", "wonhee", "iroha"), "illit_bomb",
              "미니 3집 《bomb》 공식 커버", "ILLIT 미니 3집 《bomb》 공식 앨범 아트워크.", "2025.06.16",
              "direct", "https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/e4/bc/4d/e4bc4da3-0013-9949-8e54-0eede523f9d4/198704525001_Cover.jpg/1200x1200bb.jpg",
              "Apple Music Official Artwork", "https://music.apple.com/", "Official Album Cover"),
    MediaSpec("il_album_ill_like_you", "illit", "album", ("yunah", "minju", "moka", "wonhee", "iroha"), "illit_ill_like_you",
              "미니 2집 《I'LL LIKE YOU》 공식 커버", "ILLIT 미니 2집 《I'LL LIKE YOU》 공식 앨범 아트워크.", "2024.10.21",
              "direct", "https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/e9/20/73/e9207332-1b22-18d0-5d1b-daaf370a4317/198704136962_Cover.jpg/1200x1200bb.jpg",
              "Apple Music Official Artwork", "https://music.apple.com/", "Official Album Cover"),
    MediaSpec("il_album_super_real_me", "illit", "album", ("yunah", "minju", "moka", "wonhee", "iroha"), "illit_super_real_me",
              "데뷔 미니 1집 《SUPER REAL ME》 공식 커버", "ILLIT 데뷔 미니 1집 《SUPER REAL ME》 공식 앨범 아트워크.", "2024.03.25",
              "direct", "https://is1-ssl.mzstatic.com/image/thumb/Music122/v4/3e/49/1e/3e491e43-4961-21ab-2abe-37fb1c0feb40/196922879227_Cover.jpg/1200x1200bb.jpg",
              "Apple Music Official Artwork", "https://music.apple.com/", "Official Album Cover"),

    # IVE (9)
    MediaSpec("ive_album_revive_looks", "ive", "album", ("yujin", "gaeul", "rei", "wonyoung", "liz", "leeseo"), "revive_looks",
              "정규 2집 《REVIVE+》 공식 커버", "IVE 정규 2집 《REVIVE+》 공식 앨범 아트워크.", "2026.02.23",
              "direct", "https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/9d/54/fd/9d54fd06-fc19-c30c-c9ec-3fcc20eab4a3/199806315972.jpg/1200x1200bb.jpg",
              "Apple Music Official Artwork", "https://music.apple.com/", "Official Album Cover"),
    MediaSpec("ive_album_ive_secret", "ive", "album", ("yujin", "gaeul", "rei", "wonyoung", "liz", "leeseo"), "ive_secret",
              "미니 4집 《IVE SECRET》 공식 커버", "IVE 미니 4집 《IVE SECRET》 공식 앨범 아트워크.", "2025.08.25",
              "direct", "https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/67/12/6f/67126f11-d708-33be-7052-d54b2bff3168/199538397024.jpg/1200x1200bb.jpg",
              "Apple Music Official Artwork", "https://music.apple.com/", "Official Album Cover"),
    MediaSpec("ive_album_ive_empathy", "ive", "album", ("yujin", "gaeul", "rei", "wonyoung", "liz", "leeseo"), "ive_empathy",
              "미니 3집 《IVE EMPATHY》 공식 커버", "IVE 미니 3집 《IVE EMPATHY》 공식 앨범 아트워크.", "2025.02.03",
              "direct", "https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/b5/b1/ca/b5b1cab8-4a78-cd58-eb6d-87945e20d84c/199066115046.jpg/1200x1200bb.jpg",
              "Apple Music Official Artwork", "https://music.apple.com/", "Official Album Cover"),
    MediaSpec("ive_album_ive_switch", "ive", "album", ("yujin", "gaeul", "rei", "wonyoung", "liz", "leeseo"), "ive_switch",
              "미니 2집 《IVE SWITCH》 공식 커버", "IVE 미니 2집 《IVE SWITCH》 공식 앨범 아트워크.", "2024.04.29",
              "direct", "https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/33/6d/b4/336db418-00ea-9570-1aa5-2541c07e582e/198391557965.jpg/1200x1200bb.jpg",
              "Apple Music Official Artwork", "https://music.apple.com/", "Official Album Cover"),
    MediaSpec("ive_album_ive_mine", "ive", "album", ("yujin", "gaeul", "rei", "wonyoung", "liz", "leeseo"), "ive_mine",
              "미니 1집 《I'VE MINE》 공식 커버", "IVE 미니 1집 《I'VE MINE》 공식 앨범 아트워크.", "2023.10.13",
              "direct", "https://is1-ssl.mzstatic.com/image/thumb/Music126/v4/2e/a2/87/2ea2870f-9700-bb4e-df68-abd2acfb5fb9/197189809583.jpg/1200x1200bb.jpg",
              "Apple Music Official Artwork", "https://music.apple.com/", "Official Album Cover"),
    MediaSpec("ive_album_ive_ive", "ive", "album", ("yujin", "gaeul", "rei", "wonyoung", "liz", "leeseo"), "ive_ive",
              "정규 1집 《I've IVE》 공식 커버", "IVE 정규 1집 《I've IVE》 공식 앨범 아트워크.", "2023.04.10",
              "direct", "https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/3a/23/b7/3a23b7f4-0b43-df9d-b7e4-14f992443324/197188335663.jpg/1200x1200bb.jpg",
              "Apple Music Official Artwork", "https://music.apple.com/", "Official Album Cover"),
    MediaSpec("ive_album_after_like", "ive", "album", ("yujin", "gaeul", "rei", "wonyoung", "liz", "leeseo"), "after_like",
              "싱글 3집 《After LIKE》 공식 커버", "IVE 싱글 3집 《After LIKE》 공식 앨범 아트워크.", "2022.08.22",
              "direct", "https://is1-ssl.mzstatic.com/image/thumb/Music122/v4/01/f5/0a/01f50af1-89da-cb51-a809-c613600451e9/196925429900.jpg/1200x1200bb.jpg",
              "Apple Music Official Artwork", "https://music.apple.com/", "Official Album Cover"),
    MediaSpec("ive_album_love_dive", "ive", "album", ("yujin", "gaeul", "rei", "wonyoung", "liz", "leeseo"), "love_dive",
              "싱글 2집 《LOVE DIVE》 공식 커버", "IVE 싱글 2집 《LOVE DIVE》 공식 앨범 아트워크.", "2022.04.05",
              "direct", "https://is1-ssl.mzstatic.com/image/thumb/Music112/v4/67/f8/16/67f8164a-bfc2-f29b-e241-800426a968ef/cover_KM0015013_1.jpg/1200x1200bb.jpg",
              "Apple Music Official Artwork", "https://music.apple.com/", "Official Album Cover"),
    MediaSpec("ive_album_eleven", "ive", "album", ("yujin", "gaeul", "rei", "wonyoung", "liz", "leeseo"), "eleven",
              "데뷔 싱글 1집 《ELEVEN》 공식 커버", "IVE 데뷔 싱글 1집 《ELEVEN》 공식 앨범 아트워크.", "2021.12.01",
              "direct", "https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/d3/63/4a/d3634a37-8dd2-8fc6-d138-895b3d237611/IVE_OnlineCover_fix.jpg/1200x1200bb.jpg",
              "Apple Music Official Artwork", "https://music.apple.com/", "Official Album Cover"),

    # IZ*ONE (5)
    MediaSpec("iz_album_onereeler", "izone", "album", ("izone_eunbi", "izone_sakura", "izone_hyewon", "izone_yena", "izone_chaeyeon", "izone_chaewon", "izone_minju", "izone_nako", "izone_hitomi", "izone_yuri", "izone_yujin", "izone_wonyoung"), "izone_onereeler",
              "미니 4집 《One-reeler / Act IV》 공식 커버", "IZ*ONE 미니 4집 《One-reeler / Act IV》 공식 앨범 아트워크.", "2020.12.07",
              "direct", "https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/e3/47/c2/e347c25d-0fee-35cb-1f5d-6bf651f977ae/888272071962_Cover.jpg/1200x1200bb.jpg",
              "Apple Music Official Artwork", "https://music.apple.com/", "Official Album Cover"),
    MediaSpec("iz_album_oneiric", "izone", "album", ("izone_eunbi", "izone_sakura", "izone_hyewon", "izone_yena", "izone_chaeyeon", "izone_chaewon", "izone_minju", "izone_nako", "izone_hitomi", "izone_yuri", "izone_yujin", "izone_wonyoung"), "izone_oneiric",
              "미니 3집 《Oneiric Diary (幻想日記)》 공식 커버", "IZ*ONE 미니 3집 《Oneiric Diary》 공식 앨범 아트워크.", "2020.06.15",
              "direct", "https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/2c/78/6d/2c786d9c-1ad9-8016-67b9-74a3e077addf/8809704415637_Cover.jpg/1200x1200bb.jpg",
              "Apple Music Official Artwork", "https://music.apple.com/", "Official Album Cover"),
    MediaSpec("iz_album_bloomiz", "izone", "album", ("izone_eunbi", "izone_sakura", "izone_hyewon", "izone_yena", "izone_chaeyeon", "izone_chaewon", "izone_minju", "izone_nako", "izone_hitomi", "izone_yuri", "izone_yujin", "izone_wonyoung"), "izone_bloomiz",
              "정규 1집 《BLOOM*IZ》 공식 커버", "IZ*ONE 정규 1집 《BLOOM*IZ》 공식 앨범 아트워크.", "2020.02.17",
              "direct", "https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/3c/18/cd/3c18cd7d-e4f7-bfd8-9e4a-b7c1bd48bb33/8809658318862_Cover.jpg/1200x1200bb.jpg",
              "Apple Music Official Artwork", "https://music.apple.com/", "Official Album Cover"),
    MediaSpec("iz_album_heartiz", "izone", "album", ("izone_eunbi", "izone_sakura", "izone_hyewon", "izone_yena", "izone_chaeyeon", "izone_chaewon", "izone_minju", "izone_nako", "izone_hitomi", "izone_yuri", "izone_yujin", "izone_wonyoung"), "izone_heartiz",
              "미니 2집 《HEART*IZ》 공식 커버", "IZ*ONE 미니 2집 《HEART*IZ》 공식 앨범 아트워크.", "2019.04.01",
              "direct", "https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/bc/f1/6e/bcf16eb1-7fd3-58b6-7f31-4c464efc3c04/8809658311085_Cover.jpg/1200x1200bb.jpg",
              "Apple Music Official Artwork", "https://music.apple.com/", "Official Album Cover"),
    MediaSpec("iz_album_coloriz", "izone", "album", ("izone_eunbi", "izone_sakura", "izone_hyewon", "izone_yena", "izone_chaeyeon", "izone_chaewon", "izone_minju", "izone_nako", "izone_hitomi", "izone_yuri", "izone_yujin", "izone_wonyoung"), "izone_coloriz",
              "데뷔 미니 1집 《COLOR*IZ》 공식 커버", "IZ*ONE 데뷔 미니 1집 《COLOR*IZ》 공식 앨범 아트워크.", "2018.10.29",
              "direct", "https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/ac/7a/50/ac7a5028-425b-af8e-535b-f59dd4bedba0/8809603546906_Cover.jpg/1200x1200bb.jpg",
              "Apple Music Official Artwork", "https://music.apple.com/", "Official Album Cover"),
]


# ---------------------------------------------------------------------------
# 2. Official Lightsticks (4 Groups)
# ---------------------------------------------------------------------------

LIGHTSTICK_SPECS: list[MediaSpec] = [
    MediaSpec("kk_lightstick_official", "kiiikiii", "lightstick", ("jiyu", "leesol", "sui", "haum", "kya"), "whykiiikiii",
              "KiiiKiii 공식 응원봉 (OFFICIAL LIGHT STICK)", "스타쉽 스퀘어를 통해 공개된 KiiiKiii 공식 응원봉 본체 이미지.", "2026.11",
              "direct", "https://starship-square.com/web/product/big/202611/c8e153d7a0b885e8796d2de082f6a571.jpg",
              "STARSHIP SQUARE Official Merch", "https://starship-square.com/", "Official Product Visual"),
    MediaSpec("il_lightstick_official", "illit", "lightstick", ("yunah", "minju", "moka", "wonhee", "iroha"), "illit_bomb",
              "ILLIT 공식 응원봉 (OFFICIAL LIGHT STICK)", "위버스 공식 공지를 통해 공개된 ILLIT 공식 응원봉 비주얼.", "2025.02.28",
              "direct", "https://phinf.wevpstatic.net/MjAyNTAyMjhfMTcw/MDAxNzQwNjczNzY2NTM4.38XODFPLQfNUMlHJ6E4swfGgF-oxGj9xf9R3xAqKSc0g.3Myd_o91uMC4ZUQZ12kgymdP7elNVCdBac2LFsVq2Agg.PNG/a59e9da5-7840-4da2-b7f0-6ca9176715a9.png",
              "Weverse / BELIFT LAB Official", "https://weverse.io/illit", "Official Product Visual"),
    MediaSpec("ive_lightstick_official", "ive", "lightstick", ("yujin", "gaeul", "rei", "wonyoung", "liz", "leeseo"), "ive_secret",
              "IVE 공식 응원봉 Ver.2 (다이브봉)", "스타쉽 스퀘어를 통해 공개된 IVE 공식 응원봉 Ver.2 본체 이미지.", "2025.10",
              "direct", "https://starship-square.com/web/product/big/202510/4ebd7a4de7ca042f51c390346a147de5.jpg",
              "STARSHIP SQUARE Official Merch", "https://starship-square.com/", "Official Product Visual"),
    MediaSpec("iz_lightstick_official", "izone", "lightstick", ("izone_eunbi", "izone_sakura", "izone_hyewon", "izone_yena", "izone_chaeyeon", "izone_chaewon", "izone_minju", "izone_nako", "izone_hitomi", "izone_yuri", "izone_yujin", "izone_wonyoung"), "izone_heartiz",
              "IZ*ONE 공식 응원봉 (OFFICIAL LIGHT STICK)", "12개 컬러 구슬이 투명 돔 안에 담긴 IZ*ONE 공식 응원봉 이미지.", "2019.04",
              "direct", "https://kpopusaonline.com/cdn/shop/files/777.14_d66c2544-b66b-47ca-9d98-c6b7e909cd34.png",
              "Official Merch Archive", "https://www.youtube.com/@officialIZONE", "Official Product Visual"),
]


# ---------------------------------------------------------------------------
# 3. Group Photos (4 Groups, 2026 Newest-First)
# ---------------------------------------------------------------------------

GROUP_PHOTO_SPECS: list[MediaSpec] = [
    # KiiiKiii
    MediaSpec("kk_grp_01", "kiiikiii", "group", ("jiyu", "leesol", "sui", "haum", "kya"), "whykiiikiii",
              "KiiiKiii 2026년 8월 완전체 포토", "2026년 8월 활동기 완전체 프레스 컷.", "2026.08.07",
              "commons", "File:KiiiKiii in August 2026.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:KiiiKiii_in_August_2026.png", "CC BY 4.0"),
    MediaSpec("kk_grp_02", "kiiikiii", "group", ("jiyu", "leesol", "sui", "haum", "kya"), "whykiiikiii",
              "미니 3집 《WhyKiiiKiii》 자켓 비하인드 완전체", "미니 3집 《WhyKiiiKiii》 공식 자켓 촬영 현장 썸네일.", "2026.08.12",
              "youtube_maxres", "vbX4hYQMqbE", "KiiiKiii Official YouTube", "https://www.youtube.com/watch?v=vbX4hYQMqbE", "Official Channel Still"),
    MediaSpec("kk_grp_03", "kiiikiii", "group", ("jiyu", "leesol", "sui", "haum", "kya"), "delulu_pack",
              "미니 2집 《Delulu Pack》 자켓 촬영 완전체", "미니 2집 《Delulu Pack》 공식 자켓 촬영 현장 썸네일.", "2026.01.28",
              "youtube_maxres", "man3i15h4qY", "KiiiKiii Official YouTube", "https://www.youtube.com/watch?v=man3i15h4qY", "Official Channel Still"),
    MediaSpec("kk_grp_04", "kiiikiii", "group", ("jiyu", "leesol", "sui", "haum", "kya"), "dancing_alone",
              "KiiiKiii 2025 틱톡 어워즈 포토콜", "2025년 10월 25일 틱톡 어워즈 레드카펫 포토월 단체 컷.", "2025.10.25",
              "commons", "File:KiiiKiii 251025.jpg", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:KiiiKiii_251025.jpg", "CC BY 4.0"),
    MediaSpec("kk_grp_05", "kiiikiii", "group", ("jiyu", "leesol", "sui", "haum", "kya"), "uncut_gem",
              "KiiiKiii 루이비통 포토콜 단체 컷", "2025년 6월 4일 루이비통 포토월 완전체 출격 컷.", "2025.06.04",
              "commons", "File:Kiiikiii 250604.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Kiiikiii_250604.png", "CC BY 3.0"),
    MediaSpec("kk_grp_06", "kiiikiii", "group", ("jiyu", "leesol", "sui", "haum", "kya"), "dancing_alone",
              "KiiiKiii SBS 라디오 스튜디오 완전체 1", "2025년 11월 11일 SBS 라디오 스튜디오 완전체 고화질 컷.", "2025.11.11",
              "commons", "File:2025-11-11 KiiiKiii(키키) at SBS Radio 01.jpg", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:2025-11-11_KiiiKiii(키키)_at_SBS_Radio_01.jpg", "CC BY 4.0"),
    MediaSpec("kk_grp_07", "kiiikiii", "group", ("jiyu", "leesol", "sui", "haum", "kya"), "dancing_alone",
              "KiiiKiii SBS 라디오 스튜디오 완전체 2", "2025년 11월 11일 SBS 라디오 출연 완전체 포즈 컷.", "2025.11.11",
              "commons", "File:2025-11-11 KiiiKiii(키키) at SBS Radio 02.jpg", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:2025-11-11_KiiiKiii(키키)_at_SBS_Radio_02.jpg", "CC BY 4.0"),

    # ILLIT
    MediaSpec("il_grp_01", "illit", "group", ("yunah", "minju", "moka", "wonhee", "iroha"), "illit_break_even",
              "ILLIT 2026 TOP TEN AWARDS 완전체", "2026년 10월 29일 TOP TEN AWARDS 공식 시상식 완전체 컷.", "2026.10.29",
              "commons", "File:29102026 ILLIT TOP TEN AWARDS.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:29102026_ILLIT_TOP_TEN_AWARDS.png", "CC BY 4.0"),
    MediaSpec("il_grp_02", "illit", "group", ("yunah", "minju", "moka", "wonhee", "iroha"), "illit_break_even",
              "ILLIT 'Pop (Holiday Ver.)' 스페셜 필름 완전체", "2026년 12월 홀리데이 스페셜 필름 완전체 스틸.", "2026.12.22",
              "youtube_maxres", "9kWvsMCzyCU", "HYBE LABELS Official", "https://www.youtube.com/watch?v=9kWvsMCzyCU", "Official Channel Still"),
    MediaSpec("il_grp_03", "illit", "group", ("yunah", "minju", "moka", "wonhee", "iroha"), "illit_not_cute_anymore",
              "ILLIT 2026년 1월 공식 포토월 완전체", "2026년 1월 15일 공식 행사 화이트 드레스 완전체 컷.", "2026.01.15",
              "commons", "File:Illit in January 2026.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Illit_in_January_2026.png", "CC BY 4.0"),
    MediaSpec("il_grp_04", "illit", "group", ("yunah", "minju", "moka", "wonhee", "iroha"), "illit_not_cute_anymore",
              "ILLIT 2025년 11월 라디오 스튜디오 완전체", "2025년 11월 6일 공식 라디오 스튜디오 출연 완전체 컷.", "2025.11.06",
              "commons", "File:251106 ILLIT.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:251106_ILLIT.png", "CC BY 4.0"),
    MediaSpec("il_grp_05", "illit", "group", ("yunah", "minju", "moka", "wonhee", "iroha"), "illit_break_even",
              "ILLIT BELIFT LAB 공식 콘셉트 화보 1", "BELIFT LAB 공식 홈페이지 메인 공개 고화질 단체 콘셉트 포토.", "2026.10.26",
              "direct", "https://d1pod9gflbwpzj.cloudfront.net/main/289af2ca-d6e1-4ab0-9fcf-70413aa3e07a.jpg",
              "BELIFT LAB Official", "https://beliftlab.com/artist/profile/ILLIT", "Official Agency Photo"),
    MediaSpec("il_grp_06", "illit", "group", ("yunah", "minju", "moka", "wonhee", "iroha"), "illit_mamihlapinatapai",
              "ILLIT BELIFT LAB 공식 콘셉트 화보 2", "BELIFT LAB 공식 홈페이지 공개 고화질 단체 콘셉트 포토.", "2026.04.30",
              "direct", "https://d1pod9gflbwpzj.cloudfront.net/main/0fef432a-ce1c-4ec7-90eb-b98deabd626e.jpg",
              "BELIFT LAB Official", "https://beliftlab.com/artist/profile/ILLIT", "Official Agency Photo"),
    MediaSpec("il_grp_07", "illit", "group", ("yunah", "minju", "moka", "wonhee", "iroha"), "illit_not_cute_anymore",
              "ILLIT BELIFT LAB 디스코그래피 공식 콘셉트", "BELIFT LAB 공식 디스코그래피 공개 3000px 고화질 비주얼.", "2025.11.24",
              "direct", "https://d1pod9gflbwpzj.cloudfront.net/discography/3913b016-9001-4f23-a18a-55656a3b041a.jpg",
              "BELIFT LAB Official", "https://beliftlab.com/artist/discography/ILLIT", "Official Agency Photo"),

    # IVE
    MediaSpec("ive_grp_01", "ive", "group", ("yujin", "gaeul", "rei", "wonyoung", "liz", "leeseo"), "revive_looks",
              "IVE 2026 시애틀 투어 완전체", "2026년 월드투어 시애틀 공연 완전체 컷.", "2026.07.08",
              "commons", "File:Ive in Seattle.jpg", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Ive_in_Seattle.jpg", "CC BY 4.0"),
    MediaSpec("ive_grp_02", "ive", "group", ("yujin", "gaeul", "rei", "wonyoung", "liz", "leeseo"), "revive_looks",
              "IVE 제40회 골든디스크 어워즈 레드카펫", "2026년 1월 10일 제40회 골든디스크 어워즈 완전체 컷.", "2026.01.10",
              "commons", "File:Ive at the 40th Golden Disc Awards, January 10, 2026 (2).png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Ive_at_the_40th_Golden_Disc_Awards,_January_10,_2026_(2).png", "CC BY 4.0"),
    MediaSpec("ive_grp_03", "ive", "group", ("yujin", "gaeul", "rei", "wonyoung", "liz", "leeseo"), "revive_looks",
              "IVE 2026 'BLACKHOLE' 공식 MV 스틸", "2026년 정규 2집 《REVIVE+》 타이틀곡 'BLACKHOLE' 공식 스틸.", "2026.02.23",
              "youtube_maxres", "9qkpcLK422o", "STARSHIP Official", "https://www.youtube.com/watch?v=9qkpcLK422o", "Official Channel Still"),
    MediaSpec("ive_grp_04", "ive", "group", ("yujin", "gaeul", "rei", "wonyoung", "liz", "leeseo"), "ive_ive",
              "IVE 2023 멜론뮤직어워드 완전체", "2023 MMA 레드카펫 IVE 완전체.", "2023.12.02",
              "commons", "File:2023 MMA IVE.jpg", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:2023_MMA_IVE.jpg", "CC BY 4.0"),

    # IZ*ONE
    MediaSpec("iz_grp_01", "izone", "group", ("izone_eunbi", "izone_sakura", "izone_hyewon", "izone_yena", "izone_chaeyeon", "izone_chaewon", "izone_minju", "izone_nako", "izone_hitomi", "izone_yuri", "izone_yujin", "izone_wonyoung"), "izone_heartiz",
              "IZ*ONE 2019 공식 포토월 완전체", "2019년 10월 16일 IZ*ONE 완전체 공식 포토.", "2019.10.16",
              "commons", "File:191016 아이즈원.jpg", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:191016_아이즈원.jpg", "CC BY 4.0"),
    MediaSpec("iz_grp_02", "izone", "group", ("izone_eunbi", "izone_sakura", "izone_hyewon", "izone_yena", "izone_chaeyeon", "izone_chaewon", "izone_minju", "izone_nako", "izone_hitomi", "izone_yuri", "izone_yujin", "izone_wonyoung"), "izone_coloriz",
              "IZ*ONE 가온차트 뮤직어워즈 완전체", "2019년 1월 23일 가온차트 뮤직어워즈 레드카펫.", "2019.01.23",
              "commons", "File:190123 아이즈원(IZONE), 지나가는 바람도 반하는 미모 (GaonchartKpopAward2019).png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:190123_아이즈원(IZONE),_지나가는_바람도_반하는_미모_(GaonchartKpopAward2019).png", "CC BY 4.0"),
    MediaSpec("iz_grp_03", "izone", "group", ("izone_eunbi", "izone_sakura", "izone_hyewon", "izone_yena", "izone_chaeyeon", "izone_chaewon", "izone_minju", "izone_nako", "izone_hitomi", "izone_yuri", "izone_yujin", "izone_wonyoung"), "izone_coloriz",
              "IZ*ONE 제33회 골든디스크 시상식 완전체", "2019년 1월 6일 제33회 골든디스크 어워즈 레드카펫.", "2019.01.06",
              "commons", "File:190106 33회 골든디스크 시상식 레드카펫 아이즈원.jpg", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:190106_33회_골든디스크_시상식_레드카펫_아이즈원.jpg", "CC BY 4.0"),
    MediaSpec("iz_grp_04", "izone", "group", ("izone_eunbi", "izone_sakura", "izone_hyewon", "izone_yena", "izone_chaeyeon", "izone_chaewon", "izone_minju", "izone_nako", "izone_hitomi", "izone_yuri", "izone_yujin", "izone_wonyoung"), "izone_coloriz",
              "IZ*ONE 2018 AAA 레드카펫 완전체", "2018년 11월 28일 Asia Artist Awards 레드카펫.", "2018.11.28",
              "commons", "File:181128 아이즈원(IZ*ONE) '2018 Asia Artist Awards(AAA)' 시상식 레드카펫.jpg", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:181128_아이즈원(IZ*ONE)_'2018_Asia_Artist_Awards(AAA)'_시상식_레드카펫.jpg", "CC BY 4.0"),
]


# ---------------------------------------------------------------------------
# 4. Member Photos (28 Members across 4 Groups, 2026 Newest-First)
# ---------------------------------------------------------------------------

MEMBER_PHOTO_SPECS: list[MediaSpec] = [
    # ===== KiiiKiii (5 members x 4 photos, clean 2026 studio/editorial) =====
    MediaSpec("kk_jiyu_01", "kiiikiii", "member", ("jiyu",), "whykiiikiii", "지유 signiq 광고 촬영 스튜디오 포트레이트", "2026년 지유 signiq 브랜드 광고 촬영 현장 공식 스틸.", "2026.11.18",
              "youtube_maxres", "VsyU56COaV0", "KiiiKiii Official YouTube", "https://www.youtube.com/watch?v=VsyU56COaV0", "Official Channel Still", True, (0.04, 0.02, 0.96, 0.98), 0.48),
    MediaSpec("kk_jiyu_02", "kiiikiii", "member", ("jiyu",), "whykiiikiii", "지유 '아틀란티스 소녀' 커버 스틸", "2026년 지유 솔로 커버 'Atlantis Princess' 공식 컷.", "2026.09.15",
              "youtube_maxres", "yyT3ttaBYVw", "KiiiKiii Official YouTube", "https://www.youtube.com/watch?v=yyT3ttaBYVw", "Official Channel Still", False, (0.12, 0.0, 0.96, 0.95), 0.50),
    MediaSpec("kk_jiyu_03", "kiiikiii", "member", ("jiyu",), "delulu_pack", "지유 '404 (New Era)' 얼빡직캠 스틸", "2026년 지유 뮤직뱅크 '404 (New Era)' 클로즈업 스틸.", "2026.02.06",
              "youtube_maxres", "qWb2tGQEtzg", "KBS Kpop", "https://www.youtube.com/watch?v=qWb2tGQEtzg", "Official Broadcast Still", False, (0.24, 0.0, 0.84, 0.96), 0.52),
    MediaSpec("kk_jiyu_04", "kiiikiii", "member", ("jiyu",), "dancing_alone", "지유 3CE 뷰티 화보 스틸", "지유 3CE 뷰티 화보 촬영 현장 공식 컷.", "2025.09.10",
              "youtube_maxres", "DXxtj77PDCs", "KiiiKiii Official YouTube", "https://www.youtube.com/watch?v=DXxtj77PDCs", "Official Channel Still", False, (0.06, 0.05, 0.94, 0.94), 0.58),

    MediaSpec("kk_leesol_01", "kiiikiii", "member", ("leesol",), "whykiiikiii", "이솔 마리끌레르 화보 포트레이트", "2026년 이솔 마리끌레르(Marie Claire) 단독 화보 공식 스틸.", "2026.11.20",
              "youtube_maxres", "xpHBgALI10k", "KiiiKiii Official YouTube", "https://www.youtube.com/watch?v=xpHBgALI10k", "Official Channel Still", True, (0.05, 0.05, 0.95, 0.95), 0.52),
    MediaSpec("kk_leesol_02", "kiiikiii", "member", ("leesol",), "delulu_pack", "이솔 보그 × 에스티로더 화보 스틸", "2026년 이솔 VOGUE × Estee Lauder 뷰티 화보 스틸.", "2026.04.15",
              "youtube_maxres", "_gI1QXv4nAY", "KiiiKiii Official YouTube", "https://www.youtube.com/watch?v=_gI1QXv4nAY", "Official Channel Still", False, (0.06, 0.05, 0.94, 0.94), 0.50),
    MediaSpec("kk_leesol_03", "kiiikiii", "member", ("leesol",), "delulu_pack", "이솔 '404 (New Era)' 얼빡직캠 스틸", "2026년 이솔 뮤직뱅크 '404 (New Era)' 클로즈업 스틸.", "2026.02.06",
              "youtube_maxres", "PC3lVcr2jZQ", "KBS Kpop", "https://www.youtube.com/watch?v=PC3lVcr2jZQ", "Official Broadcast Still", False, (0.24, 0.0, 0.86, 0.96), 0.54),
    MediaSpec("kk_leesol_04", "kiiikiii", "member", ("leesol",), "uncut_gem", "이솔 'I DO ME' 스튜디오 스틸", "이솔 'I DO ME' 공식 방송 클로즈업 스틸.", "2025.03.28",
              "youtube_maxres", "CmlIeIzaZv4", "KBS Kpop", "https://www.youtube.com/watch?v=CmlIeIzaZv4", "Official Broadcast Still", False, (0.24, 0.0, 0.86, 0.96), 0.52),

    MediaSpec("kk_sui_01", "kiiikiii", "member", ("sui",), "whykiiikiii", "수이 마리끌레르 × 크리니크 화보 포트레이트", "2026년 수이 Marie Claire × CLINIQUE 단독 화보 공식 스틸.", "2026.12.05",
              "youtube_maxres", "s3nxKB_lW2s", "KiiiKiii Official YouTube", "https://www.youtube.com/watch?v=s3nxKB_lW2s", "Official Channel Still", True, (0.05, 0.05, 0.95, 0.95), 0.50),
    MediaSpec("kk_sui_02", "kiiikiii", "member", ("sui",), "whykiiikiii", "수이 '만찬가' 커버 필름 스틸", "2026년 수이 솔로 커버 '晩餐歌' 공식 영상 스틸.", "2026.07.18",
              "youtube_maxres", "7sZ3TAh0BKw", "KiiiKiii Official YouTube", "https://www.youtube.com/watch?v=7sZ3TAh0BKw", "Official Channel Still", False, (0.05, 0.02, 0.72, 0.98), 0.44),
    MediaSpec("kk_sui_03", "kiiikiii", "member", ("sui",), "delulu_pack", "수이 '우연히 봄' 커버 필름 스틸", "2026년 수이 솔로 커버 'Spring Is Gone by chance' 스틸.", "2026.04.01",
              "youtube_maxres", "xcsiT8qEeds", "KiiiKiii Official YouTube", "https://www.youtube.com/watch?v=xcsiT8qEeds", "Official Channel Still", False, (0.02, 0.02, 0.98, 0.98), 0.46),
    MediaSpec("kk_sui_04", "kiiikiii", "member", ("sui",), "delulu_pack", "수이 리무진서비스 라이브 스틸", "2026년 수이 리무진서비스 EP.199 공식 라이브 스틸.", "2026.02.10",
              "youtube_maxres", "9UrzGfh93Z0", "KBS Kpop", "https://www.youtube.com/watch?v=9UrzGfh93Z0", "Official Broadcast Still", False, (0.36, 0.04, 0.96, 0.92), 0.65),

    MediaSpec("kk_haum_01", "kiiikiii", "member", ("haum",), "whykiiikiii", "하음 레스트앤레크리에이션 뷰티 화보 포트레이트", "2026년 하음 Rest&Recreation 뷰티 화보 공식 스틸.", "2026.07.30",
              "youtube_maxres", "zlw8iT0FA5s", "KiiiKiii Official YouTube", "https://www.youtube.com/watch?v=zlw8iT0FA5s", "Official Channel Still", True, (0.08, 0.08, 0.92, 0.92), 0.44),
    MediaSpec("kk_haum_02", "kiiikiii", "member", ("haum",), "whykiiikiii", "하음 락피쉬웨더웨어 화보 스틸", "2026년 하음 Rockfish Weatherwear 화보 촬영 스틸.", "2026.08.25",
              "youtube_maxres", "g2dEPsuHJY4", "KiiiKiii Official YouTube", "https://www.youtube.com/watch?v=g2dEPsuHJY4", "Official Channel Still", False, (0.06, 0.06, 0.94, 0.94), 0.50),
    MediaSpec("kk_haum_03", "kiiikiii", "member", ("haum",), "whykiiikiii", "하음 'I Love You 3000' 커버 스틸", "2026년 하음 솔로 커버 'I Love You 3000' 공식 스틸.", "2026.10.05",
              "youtube_maxres", "kyzZ5uEzbsY", "KiiiKiii Official YouTube", "https://www.youtube.com/watch?v=kyzZ5uEzbsY", "Official Channel Still", False, (0.04, 0.02, 0.96, 0.90), 0.40),
    MediaSpec("kk_haum_04", "kiiikiii", "member", ("haum",), "delulu_pack", "하음 '404 (New Era)' 얼빡직캠 스틸", "2026년 하음 뮤직뱅크 '404 (New Era)' 클로즈업 스틸.", "2026.02.06",
              "youtube_maxres", "iFG30PikZGE", "KBS Kpop", "https://www.youtube.com/watch?v=iFG30PikZGE", "Official Broadcast Still", False, (0.24, 0.0, 0.86, 0.96), 0.52),

    MediaSpec("kk_kya_01", "kiiikiii", "member", ("kya",), "whykiiikiii", "키야 'Snowman' 커버 스튜디오 포트레이트", "2026년 12월 키야 솔로 커버 'Snowman' 공식 영상 스틸.", "2026.12.10",
              "youtube_maxres", "Zl8axv7PiIw", "KiiiKiii Official YouTube", "https://www.youtube.com/watch?v=Zl8axv7PiIw", "Official Channel Still", True, (0.15, 0.02, 0.61, 0.98), 0.56),
    MediaSpec("kk_kya_02", "kiiikiii", "member", ("kya",), "whykiiikiii", "키야 'Pop Off Pop Off' 얼빡직캠 스틸", "2026년 8월 키야 뮤직뱅크 'Pop Off Pop Off' 클로즈업 스틸.", "2026.08.14",
              "youtube_maxres", "Wu9K96jaxu8", "KBS Kpop", "https://www.youtube.com/watch?v=Wu9K96jaxu8", "Official Broadcast Still", False, (0.22, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("kk_kya_03", "kiiikiii", "member", ("kya",), "delulu_pack", "키야 '404 (New Era)' 얼빡직캠 스틸", "2026년 키야 뮤직뱅크 '404 (New Era)' 클로즈업 스틸.", "2026.02.06",
              "youtube_maxres", "QCEU5cKen2M", "KBS Kpop", "https://www.youtube.com/watch?v=QCEU5cKen2M", "Official Broadcast Still", False, (0.24, 0.0, 0.84, 0.96), 0.52),
    MediaSpec("kk_kya_04", "kiiikiii", "member", ("kya",), "dancing_alone", "키야 페리페라 뷰티 화보 스틸", "키야 peripera 뷰티 광고 촬영 현장 공식 스틸.", "2025.09.25",
              "youtube_maxres", "asLksEDohWw", "KiiiKiii Official YouTube", "https://www.youtube.com/watch?v=asLksEDohWw", "Official Channel Still", False, (0.06, 0.05, 0.94, 0.94), 0.50),

    # ===== ILLIT (5 members x 4-5 photos, clean 2026 studio/photocall) =====
    MediaSpec("il_yunah_01", "illit", "member", ("yunah",), "illit_break_even", "윤아 PRESS START 콘서트 포커스 포트레이트", "2026년 12월 PRESS START 공연 윤아 공식 포커스 스틸.", "2026.12.27",
              "youtube_maxres", "3uIqSEn7bow", "ILLIT Official YouTube", "https://www.youtube.com/watch?v=3uIqSEn7bow", "Official Channel Still", True, (0.16, 0.09, 0.65, 0.92), 0.46),
    MediaSpec("il_yunah_02", "illit", "member", ("yunah",), "illit_break_even", "윤아 2026년 10월 출국 포토", "2026년 10월 3일 해외 일정 윤아 포트레이트.", "2026.10.03",
              "commons", "File:03102026 ILLIT Yunah Airport Departure 1.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:03102026_ILLIT_Yunah_Airport_Departure_1.png", "CC BY 4.0"),
    MediaSpec("il_yunah_03", "illit", "member", ("yunah",), "illit_mamihlapinatapai", "윤아 'It's Me' 얼빡직캠 스틸", "2026년 5월 윤아 뮤직뱅크 'It's Me' 클로즈업 스틸.", "2026.05.08",
              "youtube_maxres", "pvNE8ZiCpSU", "KBS Kpop", "https://www.youtube.com/watch?v=pvNE8ZiCpSU", "Official Broadcast Still", False, (0.24, 0.0, 0.84, 0.96), 0.56),
    MediaSpec("il_yunah_04", "illit", "member", ("yunah",), "illit_not_cute_anymore", "윤아 2025년 11월 라디오 스튜디오 포트레이트", "2025년 11월 6일 공식 라디오 스튜디오 윤아 포트레이트.", "2025.11.06",
              "commons", "File:251106 Noh Yunah from ILLIT.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:251106_Noh_Yunah_from_ILLIT.png", "CC BY 4.0"),

    MediaSpec("il_minju_01", "illit", "member", ("minju",), "illit_mamihlapinatapai", "민주 케라스타즈 포토콜 컷 1", "2026년 7월 7일 케라스타즈 공식 포토콜 민주 고화질 포트레이트.", "2026.07.07",
              "commons", "File:07072026 ILLIT MINJU Kerastase PhotoCall 1.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:07072026_ILLIT_MINJU_Kerastase_PhotoCall_1.png", "CC BY 4.0", True),
    MediaSpec("il_minju_02", "illit", "member", ("minju",), "illit_mamihlapinatapai", "민주 케라스타즈 포토콜 컷 2", "2026년 7월 7일 케라스타즈 공식 포토콜 민주 클로즈업.", "2026.07.07",
              "commons", "File:07072026 ILLIT MINJU Kerastase PhotoCall 3.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:07072026_ILLIT_MINJU_Kerastase_PhotoCall_3.png", "CC BY 4.0"),
    MediaSpec("il_minju_03", "illit", "member", ("minju",), "illit_mamihlapinatapai", "민주 케라스타즈 포토콜 컷 3", "2026년 7월 7일 케라스타즈 공식 포토콜 민주 전신 컷.", "2026.07.07",
              "commons", "File:07072026 ILLIT MINJU Kerastase PhotoCall 5.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:07072026_ILLIT_MINJU_Kerastase_PhotoCall_5.png", "CC BY 4.0"),
    MediaSpec("il_minju_04", "illit", "member", ("minju",), "illit_not_cute_anymore", "민주 2025년 11월 라디오 스튜디오 포트레이트", "2025년 11월 6일 공식 라디오 출연 민주 포트레이트.", "2025.11.06",
              "commons", "File:251106 Park Minju from ILLIT.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:251106_Park_Minju_from_ILLIT.png", "CC BY 4.0"),

    MediaSpec("il_moka_01", "illit", "member", ("moka",), "illit_mamihlapinatapai", "모카 에스티로더 포토콜 컷 1", "2026년 2월 26일 에스티로더 공식 포토콜 모카 고화질 포트레이트.", "2026.02.26",
              "commons", "File:26022026 ILLIT MOKA Estee Lauder 1.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:26022026_ILLIT_MOKA_Estee_Lauder_1.png", "CC BY 4.0", True),
    MediaSpec("il_moka_02", "illit", "member", ("moka",), "illit_break_even", "모카 'silent' 커버 필름 스틸", "2026년 12월 28일 모카 솔로 커버 'silent' 공식 스틸.", "2026.12.28",
              "youtube_maxres", "vUqbTqmreOg", "ILLIT Official YouTube", "https://www.youtube.com/watch?v=vUqbTqmreOg", "Official Channel Still", False, (0.20, 0.02, 0.72, 0.98), 0.48),
    MediaSpec("il_moka_03", "illit", "member", ("moka",), "illit_mamihlapinatapai", "모카 에스티로더 포토콜 컷 2", "2026년 2월 26일 에스티로더 포토콜 모카 포트레이트.", "2026.02.26",
              "commons", "File:26022026 ILLIT MOKA Estee Lauder 3.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:26022026_ILLIT_MOKA_Estee_Lauder_3.png", "CC BY 4.0"),
    MediaSpec("il_moka_04", "illit", "member", ("moka",), "illit_mamihlapinatapai", "모카 에스티로더 포토콜 컷 3", "2026년 2월 26일 에스티로더 포토콜 모카 가로형 컷.", "2026.02.26",
              "commons", "File:ILLIT MOKA Estee Lauder.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:ILLIT_MOKA_Estee_Lauder.png", "CC BY 4.0"),

    MediaSpec("il_wonhee_01", "illit", "member", ("wonhee",), "illit_mamihlapinatapai", "원희 샤넬 포토콜 컷 1", "2026년 5월 26일 샤넬 공식 포토콜 원희 고화질 포트레이트.", "2026.05.26",
              "commons", "File:2605206 ILLIT WONHEE CHANEL Photo Call 2.jpg", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:2605206_ILLIT_WONHEE_CHANEL_Photo_Call_2.jpg", "CC BY 4.0", True),
    MediaSpec("il_wonhee_02", "illit", "member", ("wonhee",), "illit_mamihlapinatapai", "원희 샤넬 포토콜 컷 2", "2026년 5월 26일 샤넬 공식 포토콜 원희 미소 컷.", "2026.05.26",
              "commons", "File:2605206 ILLIT WONHEE CHANEL Photo Call 1.jpg", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:2605206_ILLIT_WONHEE_CHANEL_Photo_Call_1.jpg", "CC BY 4.0"),
    MediaSpec("il_wonhee_03", "illit", "member", ("wonhee",), "illit_mamihlapinatapai", "원희 샤넬 포토콜 컷 3", "2026년 5월 26일 샤넬 공식 포토콜 원희 가로형 스틸.", "2026.05.26",
              "commons", "File:ILLIT WONHEE CHANEL Photo Call.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:ILLIT_WONHEE_CHANEL_Photo_Call.png", "CC BY-SA 4.0"),
    MediaSpec("il_wonhee_04", "illit", "member", ("wonhee",), "illit_not_cute_anymore", "원희 2025년 11월 라디오 스튜디오 포트레이트", "2025년 11월 6일 공식 라디오 출연 원희 포트레이트.", "2025.11.06",
              "commons", "File:251106 Lee Wonhee from ILLIT.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:251106_Lee_Wonhee_from_ILLIT.png", "CC BY 4.0"),

    MediaSpec("il_iroha_01", "illit", "member", ("iroha",), "illit_break_even", "이로하 PRESS START 콘서트 포커스 포트레이트", "2026년 12월 PRESS START 공연 이로하 공식 포커스 스틸.", "2026.12.27",
              "youtube_maxres", "tCp1ulfkK3M", "ILLIT Official YouTube", "https://www.youtube.com/watch?v=tCp1ulfkK3M", "Official Channel Still", True, (0.18, 0.09, 0.65, 0.90), 0.46),
    MediaSpec("il_iroha_02", "illit", "member", ("iroha",), "illit_break_even", "이로하 '체포하겠어' 얼빡직캠 스틸", "2026년 10월 이로하 뮤직뱅크 '체포하겠어' 클로즈업 스틸.", "2026.10.30",
              "youtube_maxres", "PunxV2cWr4c", "KBS Kpop", "https://www.youtube.com/watch?v=PunxV2cWr4c", "Official Broadcast Still", False, (0.24, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("il_iroha_03", "illit", "member", ("iroha",), "illit_mamihlapinatapai", "이로하 2026년 8월 출국 포토", "2026년 8월 14일 해외 일정 이로하 포트레이트.", "2026.08.14",
              "commons", "File:27082026 Iroha ILLIT Airport Departure 1.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:27082026_Iroha_ILLIT_Airport_Departure_1.png", "CC BY 4.0"),
    MediaSpec("il_iroha_04", "illit", "member", ("iroha",), "illit_not_cute_anymore", "이로하 2025년 11월 라디오 스튜디오 포트레이트", "2025년 11월 6일 공식 라디오 출연 이로하 포트레이트.", "2025.11.06",
              "commons", "File:251106 Hokazono Iroha from ILLIT.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:251106_Hokazono_Iroha_from_ILLIT.png", "CC BY 4.0"),

    # ===== IVE (6 members x 4 photos, 2026 newest-first) =====
    MediaSpec("ive_yujin_01", "ive", "member", ("yujin",), "revive_looks", "안유진 2026 골든디스크 어워즈 포트레이트", "2026년 1월 제40회 골든디스크 어워즈 안유진 고화질 포트레이트.", "2026.01.10",
              "commons", "File:아이브(IVE) Yujin at the 40th Golden Disc Awards.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:아이브(IVE)_Yujin_at_the_40th_Golden_Disc_Awards.png", "CC BY 4.0", True),
    MediaSpec("ive_yujin_02", "ive", "member", ("yujin",), "revive_looks", "안유진 2026 시애틀 투어 컷 1", "2026년 월드투어 시애틀 공연 안유진 스테이지 컷.", "2026.07.08",
              "commons", "File:07082026 An Yu-jin (Ive) in Seattle 01.jpg", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:07082026_An_Yu-jin_(Ive)_in_Seattle_01.jpg", "CC BY 4.0"),
    MediaSpec("ive_yujin_03", "ive", "member", ("yujin",), "revive_looks", "안유진 2026 시애틀 투어 컷 2", "2026년 월드투어 시애틀 공연 안유진 클로즈업.", "2026.07.08",
              "commons", "File:07082026 An Yu-jin (Ive) in Seattle 02.jpg", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:07082026_An_Yu-jin_(Ive)_in_Seattle_02.jpg", "CC BY 4.0"),
    MediaSpec("ive_yujin_04", "ive", "member", ("yujin",), "ive_empathy", "안유진 2025년 4월 공식 행사 포트레이트", "2025년 4월 19일 공식 행사 안유진 컷.", "2025.04.19",
              "commons", "File:An Yu-jin of Ive, April 19, 2025.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:An_Yu-jin_of_Ive,_April_19,_2025.png", "CC BY 4.0"),

    MediaSpec("ive_gaeul_01", "ive", "member", ("gaeul",), "revive_looks", "가을 센카 팝업 이벤트 포토콜 1", "2026년 5월 19일 센카 팝업 이벤트 가을 공식 포토콜.", "2026.05.19",
              "commons", "File:Gaeul of Ive at Senka Pop-up Event, May 19, 2026 (1).png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Gaeul_of_Ive_at_Senka_Pop-up_Event,_May_19,_2026_(1).png", "CC BY 4.0", True),
    MediaSpec("ive_gaeul_02", "ive", "member", ("gaeul",), "revive_looks", "가을 센카 팝업 이벤트 포토콜 2", "2026년 5월 19일 센카 팝업 이벤트 가을 미소 컷.", "2026.05.19",
              "commons", "File:Gaeul of Ive at Senka Pop-up Event, May 19, 2026 (2).png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Gaeul_of_Ive_at_Senka_Pop-up_Event,_May_19,_2026_(2).png", "CC BY 4.0"),
    MediaSpec("ive_gaeul_03", "ive", "member", ("gaeul",), "revive_looks", "가을 2026 골든디스크 어워즈 포트레이트", "2026년 1월 제40회 골든디스크 어워즈 가을 클로즈업.", "2026.01.10",
              "commons", "File:Ive Gaeul at The 40th Golden Disc Awards, January 2026 16 (cropped).png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Ive_Gaeul_at_The_40th_Golden_Disc_Awards,_January_2026_16_(cropped).png", "CC BY 4.0"),
    MediaSpec("ive_gaeul_04", "ive", "member", ("gaeul",), "ive_secret", "가을 서울패션위크 포토월 컷", "2025년 9월 1일 서울패션위크 가을 포토월 컷.", "2025.09.01",
              "commons", "File:Ive Gaeul at Seoul Fashion Week, 1 September 2025 01.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Ive_Gaeul_at_Seoul_Fashion_Week,_1_September_2025_01.png", "CC BY 4.0"),

    MediaSpec("ive_rei_01", "ive", "member", ("rei",), "revive_looks", "레이 rom'u 포토콜 컷 1", "2026년 9월 29일 레이 rom'u 공식 포토콜 포트레이트.", "2026.09.29",
              "commons", "File:29092026 IVE REI rom'u PhotoCall 8.jpg", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:29092026_IVE_REI_rom'u_PhotoCall_8.jpg", "CC BY 4.0", True),
    MediaSpec("ive_rei_02", "ive", "member", ("rei",), "revive_looks", "레이 rom'u 포토콜 컷 2", "2026년 9월 29일 레이 rom'u 공식 포토콜 클로즈업.", "2026.09.29",
              "commons", "File:29092026 IVE REI rom'u PhotoCall 1.jpg", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:29092026_IVE_REI_rom'u_PhotoCall_1.jpg", "CC BY 4.0"),
    MediaSpec("ive_rei_03", "ive", "member", ("rei",), "revive_looks", "레이 발렌티노 이벤트 포토콜", "2026년 3월 20일 발렌티노 공식 이벤트 레이 컷.", "2026.03.20",
              "commons", "File:Rei of Ive at the Valentino event, March 20, 2026 (1).png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Rei_of_Ive_at_the_Valentino_event,_March_20,_2026_(1).png", "CC BY 4.0"),
    MediaSpec("ive_rei_04", "ive", "member", ("rei",), "revive_looks", "레이 2026 시애틀 투어 컷", "2026년 월드투어 시애틀 공연 레이 스테이지 컷.", "2026.07.08",
              "commons", "File:07082026 REI IVE in Seattle.jpg", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:07082026_REI_IVE_in_Seattle.jpg", "CC BY 4.0"),

    MediaSpec("ive_wonyoung_01", "ive", "member", ("wonyoung",), "revive_looks", "장원영 불가리 이클레티카 포토콜", "2026년 5월 12일 불가리 이클레티카 서울 이벤트 장원영 포트레이트.", "2026.05.12",
              "commons", "File:Jang Won-young at the Bulgari Eclettica event in Seoul, May 12, 2026 (1).png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Jang_Won-young_at_the_Bulgari_Eclettica_event_in_Seoul,_May_12,_2026_(1).png", "CC BY 4.0", True),
    MediaSpec("ive_wonyoung_02", "ive", "member", ("wonyoung",), "revive_looks", "장원영 로라로라 2026 포토콜", "2026년 6월 11일 로라로라 공식 포토콜 장원영 컷.", "2026.06.11",
              "commons", "File:06112026 Jang Won-young Rolarola 1.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:06112026_Jang_Won-young_Rolarola_1.png", "CC BY 4.0"),
    MediaSpec("ive_wonyoung_03", "ive", "member", ("wonyoung",), "revive_looks", "장원영 타미힐피거 포토콜 컷 1", "2026년 5월 28일 타미힐피거 포토콜 장원영 컷.", "2026.05.28",
              "commons", "File:052826 Jang Won-young at a Tommy Hilfiger photo call (1).jpg", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:052826_Jang_Won-young_at_a_Tommy_Hilfiger_photo_call_(1).jpg", "CC BY 4.0"),
    MediaSpec("ive_wonyoung_04", "ive", "member", ("wonyoung",), "revive_looks", "장원영 타미힐피거 포토콜 컷 2", "2026년 5월 28일 타미힐피거 포토콜 장원영 클로즈업.", "2026.05.28",
              "commons", "File:052826 Jang Won-young at a Tommy Hilfiger photo call (2).jpg", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:052826_Jang_Won-young_at_a_Tommy_Hilfiger_photo_call_(2).jpg", "CC BY 4.0"),

    MediaSpec("ive_liz_01", "ive", "member", ("liz",), "revive_looks", "리즈 2026 시애틀 투어 포트레이트", "2026년 7월 8일 월드투어 시애틀 공연 리즈 고화질 포트레이트.", "2026.07.08",
              "commons", "File:07082026 Liz (Ive) in Seattle 02.jpg", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:07082026_Liz_(Ive)_in_Seattle_02.jpg", "CC BY 4.0", True),
    MediaSpec("ive_liz_02", "ive", "member", ("liz",), "revive_looks", "리즈 케이스위스 플래그십 이벤트 포토콜", "2026년 5월 7일 케이스위스 플래그십 오픈 행사 리즈 컷.", "2026.05.07",
              "commons", "File:Liz of Ive at K-SWISS Flagship Store Open Event, May 7, 2026 (1).png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Liz_of_Ive_at_K-SWISS_Flagship_Store_Open_Event,_May_7,_2026_(1).png", "CC BY 4.0"),
    MediaSpec("ive_liz_03", "ive", "member", ("liz",), "revive_looks", "리즈 2026 여름 스페셜 포트레이트", "2026년 7월 19일 리즈 공식 포토 컷.", "2026.07.19",
              "commons", "File:260719 LIZ (Kim Jiwon).png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:260719_LIZ_(Kim_Jiwon).png", "CC BY 4.0"),
    MediaSpec("ive_liz_04", "ive", "member", ("liz",), "revive_looks", "리즈 쿠알라룸푸르 투어 컷", "2026년 SHOW WHAT I AM 투어 쿠알라룸푸르 리즈 컷.", "2026.05.15",
              "commons", "File:Liz of IVE \"Show What I Am\" Kuala Lumpur 01.jpg", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Liz_of_IVE_\"Show_What_I_Am\"_Kuala_Lumpur_01.jpg", "CC BY 4.0"),

    MediaSpec("ive_leeseo_01", "ive", "member", ("leeseo",), "revive_looks", "이서 2026년 3월 공식 포토콜 컷 1", "2026년 3월 19일 공식 행사 이서 고화질 포트레이트.", "2026.03.19",
              "commons", "File:Leeseo of Ive, March 19, 2026 (3).png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Leeseo_of_Ive,_March_19,_2026_(3).png", "CC BY 4.0", True),
    MediaSpec("ive_leeseo_02", "ive", "member", ("leeseo",), "revive_looks", "이서 칼린 포토콜 컷 1", "2026년 5월 29일 칼린(CARLYN) 공식 포토콜 이서 컷.", "2026.05.29",
              "commons", "File:29052026 IVE LEESEO CARLYN PHOTO CALL 1.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:29052026_IVE_LEESEO_CARLYN_PHOTO_CALL_1.png", "CC BY 4.0"),
    MediaSpec("ive_leeseo_03", "ive", "member", ("leeseo",), "revive_looks", "이서 칼린 포토콜 컷 2", "2026년 5월 29일 칼린 공식 포토콜 이서 클로즈업.", "2026.05.29",
              "commons", "File:29052026 IVE LEESEO CARLYN PHOTO CALL 2.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:29052026_IVE_LEESEO_CARLYN_PHOTO_CALL_2.png", "CC BY 4.0"),
    MediaSpec("ive_leeseo_04", "ive", "member", ("leeseo",), "revive_looks", "이서 2026 시애틀 투어 컷", "2026년 월드투어 시애틀 공연 이서 컷.", "2026.07.08",
              "commons", "File:07082026 Leeseo (Ive) in Seattle 01.jpg", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:07082026_Leeseo_(Ive)_in_Seattle_01.jpg", "CC BY 4.0"),

    # ===== IZ*ONE (12 members x 3 photos) =====
    MediaSpec("iz_eunbi_01", "izone", "member", ("izone_eunbi",), "izone_onereeler", "권은비 2026년 5월 공식 포트레이트 1", "2026년 5월 공식 행사 권은비 포트레이트.", "2026.05.15",
              "commons", "File:Kwon Eun-bi in May 2026.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Kwon_Eun-bi_in_May_2026.png", "CC BY 4.0", True),
    MediaSpec("iz_eunbi_02", "izone", "member", ("izone_eunbi",), "izone_onereeler", "권은비 2026년 5월 공식 포트레이트 2", "2026년 5월 공식 행사 권은비 미소 컷.", "2026.05.15",
              "commons", "File:Kwon Eun-bi in May 2026 02.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Kwon_Eun-bi_in_May_2026_02.png", "CC BY 4.0"),
    MediaSpec("iz_eunbi_03", "izone", "member", ("izone_eunbi",), "izone_coloriz", "권은비 2026년 9월 포토 컷", "2026년 9월 권은비 스냅 컷.", "2026.09.06",
              "commons", "File:060926 Kwon Eun-bi Incheon airport departure 01.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:060926_Kwon_Eun-bi_Incheon_airport_departure_01.png", "CC BY 4.0"),

    MediaSpec("iz_sakura_01", "izone", "member", ("izone_sakura",), "izone_onereeler", "미야와키 사쿠라 2026 골든디스크 포트레이트", "2026년 1월 10일 골든디스크 어워즈 사쿠라 포트레이트.", "2026.01.10",
              "commons", "File:20260110 Le Sserafim's Sakura Miyawaki 01.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:20260110_Le_Sserafim's_Sakura_Miyawaki_01.png", "CC BY 4.0", True),
    MediaSpec("iz_sakura_02", "izone", "member", ("izone_sakura",), "izone_onereeler", "미야와키 사쿠라 2026 골든디스크 스테이지 컷", "2026년 골든디스크 어워즈 사쿠라 무대 컷.", "2026.01.10",
              "commons", "File:Le Sserafim at 2026 Golden Disc awards.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Le_Sserafim_at_2026_Golden_Disc_awards.png", "CC BY 4.0"),
    MediaSpec("iz_sakura_03", "izone", "member", ("izone_sakura",), "izone_coloriz", "사쿠라 · 김민주 2018 패션위크 투샷", "2018년 10월 서울패션위크 사쿠라 & 김민주 컷.", "2018.10.18",
              "commons", "File:181018 사쿠라X김민주.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:181018_사쿠라X김민주.png", "CC BY 4.0"),

    MediaSpec("iz_hyewon_01", "izone", "member", ("izone_hyewon",), "izone_onereeler", "강혜원 공식 포트레이트 1", "2024년 5월 9일 강혜원 고화질 포트레이트.", "2024.05.09",
              "commons", "File:20240509 Kang Hyewon 강혜원 02.jpg", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:20240509_Kang_Hyewon_강혜원_02.jpg", "CC BY 4.0", True),
    MediaSpec("iz_hyewon_02", "izone", "member", ("izone_hyewon",), "izone_bloomiz", "강혜원 공식 포트레이트 2", "2024년 5월 9일 강혜원 행사 컷.", "2024.05.09",
              "commons", "File:20240509 Kang Hyewon 강혜원 01.jpg", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:20240509_Kang_Hyewon_강혜원_01.jpg", "CC BY 4.0"),
    MediaSpec("iz_hyewon_03", "izone", "member", ("izone_hyewon",), "izone_oneiric", "강혜원 '환상동화' 무대 스틸", "IZ*ONE 활동기 강혜원 '환상동화' 공식 영상 스틸.", "2020.06.15",
              "youtube_maxres", "nnVjsos40qk", "Stone Music", "https://www.youtube.com/watch?v=nnVjsos40qk", "Official Channel Still", False, (0.04, 0.04, 0.96, 0.96), 0.50),

    MediaSpec("iz_yena_01", "izone", "member", ("izone_yena",), "izone_onereeler", "최예나 2026 올해의 브랜드 대상 컷 1", "2026년 8월 31일 올해의 브랜드 대상 최예나 포트레이트.", "2026.08.31",
              "commons", "File:083126 Yena at the 2026 Brand of the Year Awards 01.jpg", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:083126_Yena_at_the_2026_Brand_of_the_Year_Awards_01.jpg", "CC BY 4.0", True),
    MediaSpec("iz_yena_02", "izone", "member", ("izone_yena",), "izone_onereeler", "최예나 2026 올해의 브랜드 대상 컷 2", "2026년 8월 31일 올해의 브랜드 대상 최예나 미소 컷.", "2026.08.31",
              "commons", "File:083126 Yena at the 2026 Brand of the Year Awards 02.jpg", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:083126_Yena_at_the_2026_Brand_of_the_Year_Awards_02.jpg", "CC BY 4.0"),
    MediaSpec("iz_yena_03", "izone", "member", ("izone_yena",), "izone_bloomiz", "최예나 KGMA 시상식 포트레이트", "KGMA 시상식 최예나 레드카펫 컷.", "2025.11.15",
              "commons", "File:Choi Ye-na at the KGMA.jpg", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Choi_Ye-na_at_the_KGMA.jpg", "CC BY 4.0"),

    MediaSpec("iz_chaeyeon_01", "izone", "member", ("izone_chaeyeon",), "izone_onereeler", "이채연 공식 포트레이트 1", "2024년 7월 12일 이채연 고화질 포트레이트.", "2024.07.12",
              "commons", "File:240712 Lee Chaeyeon.jpg", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:240712_Lee_Chaeyeon.jpg", "CC BY 4.0", True),
    MediaSpec("iz_chaeyeon_02", "izone", "member", ("izone_chaeyeon",), "izone_oneiric", "이채연 스튜디오 춤 아티스트 오브 더 먼스 스틸", "이채연 STUDIO CHOOM Artist Of The Month 공식 스틸.", "2020.10.20",
              "youtube_maxres", "90njxqFSrnc", "STUDIO CHOOM", "https://www.youtube.com/watch?v=90njxqFSrnc", "Official Broadcast Still", False, (0.04, 0.04, 0.96, 0.96), 0.50),
    MediaSpec("iz_chaeyeon_03", "izone", "member", ("izone_chaeyeon",), "izone_coloriz", "이채연 2019 공식 포토월 컷", "IZ*ONE 활동기 이채연 공식 행사 스틸.", "2019.04.01",
              "youtube_maxres", "6eEZ7DJMzuk", "IZ*ONE Official", "https://www.youtube.com/watch?v=6eEZ7DJMzuk", "Official Channel Still", False, (0.04, 0.04, 0.96, 0.96), 0.50),

    MediaSpec("iz_chaewon_01", "izone", "member", ("izone_chaewon",), "izone_onereeler", "김채원 공식 포트레이트 1", "2024년 3월 29일 김채원 고화질 포트레이트.", "2024.03.29",
              "commons", "File:240329 Kim Chae-won (1).jpg", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:240329_Kim_Chae-won_(1).jpg", "CC BY 4.0", True),
    MediaSpec("iz_chaewon_02", "izone", "member", ("izone_chaewon",), "izone_onereeler", "김채원 2026 투어 포트레이트", "2026년 투어 공연 김채원 클로즈업.", "2026.05.01",
              "commons", "File:Le sserafim's Chae-Won in Tacoma (cropped).jpg", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Le_sserafim's_Chae-Won_in_Tacoma_(cropped).jpg", "CC BY 4.0"),
    MediaSpec("iz_chaewon_03", "izone", "member", ("izone_chaewon",), "izone_onereeler", "김채원 2026 투어 스테이지 컷", "2026년 투어 공연 김채원 스테이지 컷.", "2026.05.01",
              "commons", "File:Le sserafim's Chae-Won in Tacoma.jpg", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Le_sserafim's_Chae-Won_in_Tacoma.jpg", "CC BY 4.0"),

    MediaSpec("iz_minju_01", "izone", "member", ("izone_minju",), "izone_onereeler", "김민주 언더커버 하이스쿨 제작발표회 컷 1", "2025년 김민주 드라마 제작발표회 고화질 포트레이트.", "2025.02.20",
              "commons", "File:Kim Min-ju at Undercover High School promotions 03.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Kim_Min-ju_at_Undercover_High_School_promotions_03.png", "CC BY 4.0", True),
    MediaSpec("iz_minju_02", "izone", "member", ("izone_minju",), "izone_onereeler", "김민주 언더커버 하이스쿨 제작발표회 컷 2", "2025년 김민주 드라마 제작발표회 클로즈업.", "2025.02.20",
              "commons", "File:Kim Min-ju at Undercover High School promotions 01.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Kim_Min-ju_at_Undercover_High_School_promotions_01.png", "CC BY 4.0"),
    MediaSpec("iz_minju_03", "izone", "member", ("izone_minju",), "izone_coloriz", "김민주 · 사쿠라 서울패션위크 투샷", "2018년 서울패션위크 김민주 & 사쿠라 컷.", "2018.10.18",
              "commons", "File:181018 사쿠라X김민주.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:181018_사쿠라X김민주.png", "CC BY 4.0"),

    MediaSpec("iz_nako_01", "izone", "member", ("izone_nako",), "izone_onereeler", "야부키 나코 MMA 레드카펫 포트레이트", "2023년 12월 MMA 레드카펫 야부키 나코 포트레이트.", "2023.12.02",
              "commons", "File:20231202 Yabuki Nako at the MMA2023 05.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:20231202_Yabuki_Nako_at_the_MMA2023_05.png", "CC BY 4.0", True),
    MediaSpec("iz_nako_02", "izone", "member", ("izone_nako",), "izone_onereeler", "야부키 나코 MMA 레드카펫 컷 2", "2023년 12월 MMA 레드카펫 야부키 나코 포즈 컷.", "2023.12.02",
              "commons", "File:20231202 Yabuki Nako at the MMA2023 01.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:20231202_Yabuki_Nako_at_the_MMA2023_01.png", "CC BY 4.0"),
    MediaSpec("iz_nako_03", "izone", "member", ("izone_nako",), "izone_bloomiz", "야부키 나코 아케이드 스페셜 스틸", "IZ*ONE 아케이드Ⅱ 나코의 Q&A 공식 스틸.", "2020.07.15",
              "youtube_maxres", "ZGRF5eVhI6A", "IZ*ONE Official", "https://www.youtube.com/watch?v=ZGRF5eVhI6A", "Official Channel Still", False, (0.04, 0.04, 0.96, 0.96), 0.50),

    MediaSpec("iz_hitomi_01", "izone", "member", ("izone_hitomi",), "izone_onereeler", "혼다 히토미 쇼케이스 포트레이트", "2024년 10월 SAY MY NAME 데뷔 쇼케이스 혼다 히토미 포트레이트.", "2024.10.15",
              "commons", "File:SAY MY NAME Honda Hitomi Debut Showcase October 2024.jpg", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:SAY_MY_NAME_Honda_Hitomi_Debut_Showcase_October_2024.jpg", "CC BY 4.0", True),
    MediaSpec("iz_hitomi_02", "izone", "member", ("izone_hitomi",), "izone_onereeler", "혼다 히토미 'Panorama' 스틸", "IZ*ONE 'Panorama' 공식 영상 스틸.", "2020.12.07",
              "youtube_maxres", "G8GaQdW2wHc", "Stone Music", "https://www.youtube.com/watch?v=G8GaQdW2wHc", "Official Channel Still", False, (0.04, 0.04, 0.96, 0.96), 0.50),
    MediaSpec("iz_hitomi_03", "izone", "member", ("izone_hitomi",), "izone_coloriz", "혼다 히토미 '라비앙로즈' 스틸", "IZ*ONE '라비앙로즈' 공식 영상 스틸.", "2018.10.29",
              "youtube_maxres", "WZwr2a_lFWY", "Stone Music", "https://www.youtube.com/watch?v=WZwr2a_lFWY", "Official Channel Still", False, (0.04, 0.04, 0.96, 0.96), 0.50),

    MediaSpec("iz_yuri_01", "izone", "member", ("izone_yuri",), "izone_onereeler", "조유리 마르디 메크르디 포토콜 포트레이트", "2025년 8월 21일 마르디 메크르디 포토콜 조유리 포트레이트.", "2025.08.21",
              "commons", "File:082125 Jo Yuri for Maradi Mercredi photo call 01.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:082125_Jo_Yuri_for_Maradi_Mercredi_photo_call_01.png", "CC BY 4.0", True),
    MediaSpec("iz_yuri_02", "izone", "member", ("izone_yuri",), "izone_onereeler", "조유리 마르디 메크르디 포토콜 컷 2", "2025년 8월 21일 마르디 메크르디 포토콜 조유리 클로즈업.", "2025.08.21",
              "commons", "File:082125 Jo Yuri for Maradi Mercredi photo call 02.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:082125_Jo_Yuri_for_Maradi_Mercredi_photo_call_02.png", "CC BY 4.0"),
    MediaSpec("iz_yuri_03", "izone", "member", ("izone_yuri",), "izone_bloomiz", "조유리 'FIESTA' 공식 무대 스틸", "IZ*ONE 활동기 조유리 공식 무대 스틸.", "2020.02.17",
              "youtube_maxres", "eDEFolvLn0A", "Stone Music", "https://www.youtube.com/watch?v=eDEFolvLn0A", "Official Channel Still", False, (0.04, 0.04, 0.96, 0.96), 0.50),

    MediaSpec("iz_yujin_01", "izone", "member", ("izone_yujin",), "izone_onereeler", "안유진 2026 골든디스크 포트레이트", "2026년 1월 골든디스크 어워즈 안유진 고화질 포트레이트.", "2026.01.10",
              "commons", "File:아이브(IVE) Yujin at the 40th Golden Disc Awards.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:아이브(IVE)_Yujin_at_the_40th_Golden_Disc_Awards.png", "CC BY 4.0", True),
    MediaSpec("iz_yujin_02", "izone", "member", ("izone_yujin",), "izone_onereeler", "안유진 2026 시애틀 투어 컷", "2026년 월드투어 시애틀 공연 안유진 스테이지 컷.", "2026.07.08",
              "commons", "File:07082026 An Yu-jin (Ive) in Seattle 01.jpg", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:07082026_An_Yu-jin_(Ive)_in_Seattle_01.jpg", "CC BY 4.0"),
    MediaSpec("iz_yujin_03", "izone", "member", ("izone_yujin",), "izone_onereeler", "안유진 2025년 4월 공식 행사 컷", "2025년 4월 공식 행사 안유진 포트레이트.", "2025.04.19",
              "commons", "File:An Yu-jin of Ive, April 19, 2025.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:An_Yu-jin_of_Ive,_April_19,_2025.png", "CC BY 4.0"),

    MediaSpec("iz_wonyoung_01", "izone", "member", ("izone_wonyoung",), "izone_onereeler", "장원영 불가리 이클레티카 포토콜", "2026년 5월 불가리 서울 이벤트 장원영 포트레이트.", "2026.05.12",
              "commons", "File:Jang Won-young at the Bulgari Eclettica event in Seoul, May 12, 2026 (1).png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Jang_Won-young_at_the_Bulgari_Eclettica_event_in_Seoul,_May_12,_2026_(1).png", "CC BY 4.0", True),
    MediaSpec("iz_wonyoung_02", "izone", "member", ("izone_wonyoung",), "izone_onereeler", "장원영 로라로라 2026 포토콜", "2026년 6월 로라로라 공식 포토콜 장원영 컷.", "2026.06.11",
              "commons", "File:06112026 Jang Won-young Rolarola 1.png", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:06112026_Jang_Won-young_Rolarola_1.png", "CC BY 4.0"),
    MediaSpec("iz_wonyoung_03", "izone", "member", ("izone_wonyoung",), "izone_onereeler", "장원영 타미힐피거 포토콜", "2026년 5월 타미힐피거 공식 포토콜 장원영 컷.", "2026.05.28",
              "commons", "File:052826 Jang Won-young at a Tommy Hilfiger photo call (1).jpg", "Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:052826_Jang_Won-young_at_a_Tommy_Hilfiger_photo_call_(1).jpg", "CC BY 4.0"),

    # ===== Expanded Multi-Era 4K Stage & Facecam Stills (KiiiKiii +3, ILLIT +3, IVE +2, IZ*ONE +2) =====
    # KiiiKiii (each -> 7 photos)
    MediaSpec("kk_jiyu_05", "kiiikiii", "member", ("jiyu",), "whykiiikiii", "지유 'Pop Off Pop Off' 4K 페이스캠 스틸", "2026년 지유 'Pop Off Pop Off' 4K 페이스캠 공식 스틸.", "2026.08.16",
              "youtube_maxres", "gNXQyPlHfkk", "SBS KPOP", "https://www.youtube.com/watch?v=gNXQyPlHfkk", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("kk_jiyu_06", "kiiikiii", "member", ("jiyu",), "uncut_gem", "지유 'I DO ME' 입덕직캠 4K 스틸", "지유 'I DO ME' M2 입덕직캠 4K 공식 스틸.", "2025.03.27",
              "youtube_maxres", "2Ry5dT1bsSI", "M2", "https://www.youtube.com/watch?v=2Ry5dT1bsSI", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("kk_jiyu_07", "kiiikiii", "member", ("jiyu",), "uncut_gem", "지유 'I DO ME' 얼빡직캠 4K 스틸", "지유 뮤직뱅크 'I DO ME' 얼빡직캠 스틸.", "2025.03.28",
              "youtube_maxres", "G4XrNQR0MdM", "KBS Kpop", "https://www.youtube.com/watch?v=G4XrNQR0MdM", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),

    MediaSpec("kk_leesol_05", "kiiikiii", "member", ("leesol",), "whykiiikiii", "이솔 'Pop Off Pop Off' 클로즈업 페이스캠 스틸", "2026년 이솔 'Pop Off Pop Off' 클로즈업 페이스캠 스틸.", "2026.08.16",
              "youtube_maxres", "r9q-W7lGCFM", "MBCkpop", "https://www.youtube.com/watch?v=r9q-W7lGCFM", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("kk_leesol_06", "kiiikiii", "member", ("leesol",), "delulu_pack", "이솔 'Delulu' 입덕직캠 4K 스틸", "2026년 이솔 M2 'Delulu' 입덕직캠 4K 공식 스틸.", "2026.02.05",
              "youtube_maxres", "MSk4CLfwKwY", "M2", "https://www.youtube.com/watch?v=MSk4CLfwKwY", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("kk_leesol_07", "kiiikiii", "member", ("leesol",), "uncut_gem", "이솔 'I DO ME' 입덕직캠 4K 스틸", "이솔 'I DO ME' M2 입덕직캠 4K 공식 스틸.", "2025.03.27",
              "youtube_maxres", "hIwVLv0qXnc", "M2", "https://www.youtube.com/watch?v=hIwVLv0qXnc", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),

    MediaSpec("kk_sui_05", "kiiikiii", "member", ("sui",), "whykiiikiii", "수이 'Pop Off Pop Off' 입덕직캠 4K 스틸", "2026년 8월 수이 M2 'Pop Off Pop Off' 입덕직캠 스틸.", "2026.08.13",
              "youtube_maxres", "0v8S4AUdB4I", "M2", "https://www.youtube.com/watch?v=0v8S4AUdB4I", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("kk_sui_06", "kiiikiii", "member", ("sui",), "whykiiikiii", "수이 'Pop Off Pop Off' 페이스캠 4K 스틸", "2026년 수이 SBS 인기가요 페이스캠 스틸.", "2026.08.16",
              "youtube_maxres", "tyYtN1dt9pc", "SBS KPOP", "https://www.youtube.com/watch?v=tyYtN1dt9pc", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("kk_sui_07", "kiiikiii", "member", ("sui",), "delulu_pack", "수이 '404 (New Era)' 입덕직캠 4K 스틸", "2026년 수이 '404 (New Era)' M2 입덕직캠 스틸.", "2026.01.29",
              "youtube_maxres", "mfI35au1b4E", "M2", "https://www.youtube.com/watch?v=mfI35au1b4E", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),

    MediaSpec("kk_haum_05", "kiiikiii", "member", ("haum",), "whykiiikiii", "하음 'Pop Off Pop Off' 입덕직캠 4K 스틸", "2026년 8월 하음 M2 'Pop Off Pop Off' 입덕직캠 스틸.", "2026.08.13",
              "youtube_maxres", "0g9M_-gdH88", "M2", "https://www.youtube.com/watch?v=0g9M_-gdH88", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("kk_haum_06", "kiiikiii", "member", ("haum",), "whykiiikiii", "하음 'Pop Off Pop Off' 얼빡직캠 4K 스틸", "2026년 하음 뮤직뱅크 'Pop Off Pop Off' 클로즈업 스틸.", "2026.08.14",
              "youtube_maxres", "4wYD5mfdmYw", "KBS Kpop", "https://www.youtube.com/watch?v=4wYD5mfdmYw", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("kk_haum_07", "kiiikiii", "member", ("haum",), "delulu_pack", "하음 '404 (New Era)' 얼빡직캠 2 스틸", "2026년 하음 '404 (New Era)' KBS 얼빡직캠 스틸.", "2026.01.30",
              "youtube_maxres", "gsZbSHVm6ks", "KBS Kpop", "https://www.youtube.com/watch?v=gsZbSHVm6ks", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),

    MediaSpec("kk_kya_05", "kiiikiii", "member", ("kya",), "delulu_pack", "키야 '404 (New Era)' 입덕직캠 4K 스틸", "2026년 키야 M2 '404 (New Era)' 입덕직캠 스틸.", "2026.01.29",
              "youtube_maxres", "k8APpynBeMs", "M2", "https://www.youtube.com/watch?v=k8APpynBeMs", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("kk_kya_06", "kiiikiii", "member", ("kya",), "delulu_pack", "키야 'Delulu' 입덕직캠 4K 스틸", "2026년 키야 M2 'Delulu' 입덕직캠 스틸.", "2026.02.05",
              "youtube_maxres", "uTSu4SiWFDU", "M2", "https://www.youtube.com/watch?v=uTSu4SiWFDU", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("kk_kya_07", "kiiikiii", "member", ("kya",), "uncut_gem", "키야 'I DO ME' 입덕직캠 4K 스틸", "키야 데뷔곡 'I DO ME' M2 입덕직캠 4K 공식 스틸.", "2025.03.27",
              "youtube_maxres", "sbVQ3iEalbU", "M2", "https://www.youtube.com/watch?v=sbVQ3iEalbU", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),

    # ILLIT (each -> 7 photos)
    MediaSpec("il_yunah_05", "illit", "member", ("yunah",), "illit_not_cute_anymore", "윤아 'NOT CUTE ANYMORE' 얼빡직캠 스틸", "2025년 윤아 'NOT CUTE ANYMORE' 뮤직뱅크 얼빡직캠 스틸.", "2025.11.28",
              "youtube_maxres", "TZpqcPWfrto", "KBS Kpop", "https://www.youtube.com/watch?v=TZpqcPWfrto", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("il_yunah_06", "illit", "member", ("yunah",), "illit_ill_like_you", "윤아 'Cherish' 얼빡직캠 4K 스틸", "윤아 'Cherish (My Love)' 뮤직뱅크 클로즈업 스틸.", "2024.10.25",
              "youtube_maxres", "CAqRGetyj6E", "KBS Kpop", "https://www.youtube.com/watch?v=CAqRGetyj6E", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("il_yunah_07", "illit", "member", ("yunah",), "illit_super_real_me", "윤아 'Magnetic' 입덕직캠 4K 스틸", "윤아 데뷔곡 'Magnetic' M2 입덕직캠 스틸.", "2024.04.04",
              "youtube_maxres", "1JZlMa_BCdk", "M2", "https://www.youtube.com/watch?v=1JZlMa_BCdk", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),

    MediaSpec("il_minju_05", "illit", "member", ("minju",), "illit_toki_yo_tomare", "민주 'Almond Chocolate' 얼빡직캠 스틸", "민주 'Almond Chocolate' 뮤직뱅크 클로즈업 스틸.", "2025.03.14",
              "youtube_maxres", "H8rXbtCDw68", "KBS Kpop", "https://www.youtube.com/watch?v=H8rXbtCDw68", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("il_minju_06", "illit", "member", ("minju",), "illit_not_cute_anymore", "민주 'NOT CUTE ANYMORE' 얼빡직캠 스틸", "민주 'NOT CUTE ANYMORE' 뮤직뱅크 클로즈업 스틸.", "2025.11.28",
              "youtube_maxres", "D7eJAPwYyXI", "KBS Kpop", "https://www.youtube.com/watch?v=D7eJAPwYyXI", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("il_minju_07", "illit", "member", ("minju",), "illit_super_real_me", "민주 'Magnetic' 입덕직캠 4K 스틸", "민주 데뷔곡 'Magnetic' M2 입덕직캠 스틸.", "2024.04.04",
              "youtube_maxres", "stnXEC9Q3B4", "M2", "https://www.youtube.com/watch?v=stnXEC9Q3B4", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),

    MediaSpec("il_moka_05", "illit", "member", ("moka",), "illit_mamihlapinatapai", "모카 'It's Me' 얼빡직캠 4K 스틸", "2026년 모카 'It's Me' 뮤직뱅크 클로즈업 스틸.", "2026.05.08",
              "youtube_maxres", "sX3ooizJQoU", "KBS Kpop", "https://www.youtube.com/watch?v=sX3ooizJQoU", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("il_moka_06", "illit", "member", ("moka",), "illit_not_cute_anymore", "모카 'NOT CUTE ANYMORE' 얼빡직캠 스틸", "모카 'NOT CUTE ANYMORE' 뮤직뱅크 클로즈업 스틸.", "2025.11.28",
              "youtube_maxres", "2nyZwX-eMLI", "KBS Kpop", "https://www.youtube.com/watch?v=2nyZwX-eMLI", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("il_moka_07", "illit", "member", ("moka",), "illit_super_real_me", "모카 'Magnetic' 입덕직캠 4K 스틸", "모카 데뷔곡 'Magnetic' M2 입덕직캠 스틸.", "2024.04.04",
              "youtube_maxres", "xO26WfiUUD0", "M2", "https://www.youtube.com/watch?v=xO26WfiUUD0", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),

    MediaSpec("il_wonhee_05", "illit", "member", ("wonhee",), "illit_mamihlapinatapai", "원희 'It's Me' 입덕직캠 4K 스틸", "2026년 원희 'It's Me' M2 입덕직캠 공식 스틸.", "2026.05.07",
              "youtube_maxres", "GAOf0eWlbSM", "M2", "https://www.youtube.com/watch?v=GAOf0eWlbSM", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("il_wonhee_06", "illit", "member", ("wonhee",), "illit_not_cute_anymore", "원희 'NOT CUTE ANYMORE' 얼빡직캠 스틸", "원희 'NOT CUTE ANYMORE' 뮤직뱅크 클로즈업 스틸.", "2025.11.28",
              "youtube_maxres", "Mt2hSLgkXx8", "KBS Kpop", "https://www.youtube.com/watch?v=Mt2hSLgkXx8", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("il_wonhee_07", "illit", "member", ("wonhee",), "illit_super_real_me", "원희 'Magnetic' 입덕직캠 4K 스틸", "원희 데뷔곡 'Magnetic' M2 입덕직캠 스틸.", "2024.04.04",
              "youtube_maxres", "cnhel_I3UcI", "M2", "https://www.youtube.com/watch?v=cnhel_I3UcI", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),

    MediaSpec("il_iroha_05", "illit", "member", ("iroha",), "illit_mamihlapinatapai", "이로하 'It's Me' 입덕직캠 4K 스틸", "2026년 이로하 'It's Me' M2 입덕직캠 스틸.", "2026.05.07",
              "youtube_maxres", "96_LMwZIqF8", "M2", "https://www.youtube.com/watch?v=96_LMwZIqF8", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("il_iroha_06", "illit", "member", ("iroha",), "illit_break_even", "이로하 클로즈업 페이스캠 스틸", "2026년 이로하 쇼! 음악중심 클로즈업 페이스캠 스틸.", "2026.10.31",
              "youtube_maxres", "iDWHsjvo-YA", "MBCkpop", "https://www.youtube.com/watch?v=iDWHsjvo-YA", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("il_iroha_07", "illit", "member", ("iroha",), "illit_super_real_me", "이로하 'Magnetic' 입덕직캠 4K 스틸", "이로하 데뷔곡 'Magnetic' M2 입덕직캠 스틸.", "2024.04.04",
              "youtube_maxres", "y17AH2S3eCE", "M2", "https://www.youtube.com/watch?v=y17AH2S3eCE", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),

    # IVE (each -> 6 photos)
    MediaSpec("ive_yujin_05", "ive", "member", ("yujin",), "revive_looks", "안유진 'Looks Can Kill' 얼빡직캠 4K 스틸", "2026년 안유진 'Looks Can Kill' 뮤직뱅크 클로즈업 스틸.", "2026.10.30",
              "youtube_maxres", "ssxf7pOGz_Q", "KBS Kpop", "https://www.youtube.com/watch?v=ssxf7pOGz_Q", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("ive_yujin_06", "ive", "member", ("yujin",), "ive_ive", "안유진 'I AM' 입덕직캠 4K 스틸", "안유진 'I AM' M2 입덕직캠 공식 스틸.", "2023.04.13",
              "youtube_maxres", "g9AmSLZdVk8", "M2", "https://www.youtube.com/watch?v=g9AmSLZdVk8", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),

    MediaSpec("ive_gaeul_05", "ive", "member", ("gaeul",), "revive_looks", "가을 'Looks Can Kill' MPD직캠 4K 스틸", "2026년 가을 'Looks Can Kill' M2 직캠 스틸.", "2026.10.29",
              "youtube_maxres", "3dzwZCA_g98", "M2", "https://www.youtube.com/watch?v=3dzwZCA_g98", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("ive_gaeul_06", "ive", "member", ("gaeul",), "ive_ive", "가을 'I AM' 입덕직캠 4K 스틸", "가을 'I AM' M2 입덕직캠 공식 스틸.", "2023.04.13",
              "youtube_maxres", "48yQAp5ra2w", "M2", "https://www.youtube.com/watch?v=48yQAp5ra2w", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),

    MediaSpec("ive_rei_05", "ive", "member", ("rei",), "revive_looks", "레이 'Looks Can Kill' 입덕직캠 4K 스틸", "2026년 레이 'Looks Can Kill' M2 입덕직캠 스틸.", "2026.10.29",
              "youtube_maxres", "8uLKIQmwO0M", "M2", "https://www.youtube.com/watch?v=8uLKIQmwO0M", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("ive_rei_06", "ive", "member", ("rei",), "ive_empathy", "레이 'ATTITUDE' 얼빡직캠 4K 스틸", "2025년 레이 'ATTITUDE' 뮤직뱅크 얼빡직캠 스틸.", "2025.02.07",
              "youtube_maxres", "sWqM2e2jmX0", "KBS Kpop", "https://www.youtube.com/watch?v=sWqM2e2jmX0", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),

    MediaSpec("ive_wonyoung_05", "ive", "member", ("wonyoung",), "revive_looks", "장원영 'Looks Can Kill' 입덕직캠 4K 스틸", "2026년 장원영 'Looks Can Kill' M2 입덕직캠 스틸.", "2026.10.29",
              "youtube_maxres", "jsag5gZ9WZU", "M2", "https://www.youtube.com/watch?v=jsag5gZ9WZU", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("ive_wonyoung_06", "ive", "member", ("wonyoung",), "revive_looks", "장원영 'BANG BANG' 입덕직캠 4K 스틸", "2026년 장원영 'BANG BANG' M2 입덕직캠 스틸.", "2026.02.26",
              "youtube_maxres", "8xiTH1H-dcc", "M2", "https://www.youtube.com/watch?v=8xiTH1H-dcc", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),

    MediaSpec("ive_liz_05", "ive", "member", ("liz",), "revive_looks", "리즈 'Looks Can Kill' 페이스캠 4K 스틸", "2026년 리즈 'Looks Can Kill' 페이스캠 4K 공식 스틸.", "2026.10.31",
              "youtube_maxres", "7KqepnXv3KU", "MBCkpop", "https://www.youtube.com/watch?v=7KqepnXv3KU", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("ive_liz_06", "ive", "member", ("liz",), "revive_looks", "리즈 'BLACKHOLE' 입덕직캠 4K 스틸", "2026년 리즈 'BLACKHOLE' M2 입덕직캠 공식 스틸.", "2026.02.26",
              "youtube_maxres", "22-ev5iBebo", "M2", "https://www.youtube.com/watch?v=22-ev5iBebo", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),

    MediaSpec("ive_leeseo_05", "ive", "member", ("leeseo",), "revive_looks", "이서 'Looks Can Kill' 얼빡직캠 4K 스틸", "2026년 이서 'Looks Can Kill' 뮤직뱅크 얼빡직캠 스틸.", "2026.10.30",
              "youtube_maxres", "k8WC88L3kUw", "KBS Kpop", "https://www.youtube.com/watch?v=k8WC88L3kUw", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("ive_leeseo_06", "ive", "member", ("leeseo",), "revive_looks", "이서 'Looks Can Kill' K-Fancam 스틸", "2026년 이서 'Looks Can Kill' KBS K-Fancam 스틸.", "2026.10.30",
              "youtube_maxres", "VKzo2DV9-1A", "KBS Kpop", "https://www.youtube.com/watch?v=VKzo2DV9-1A", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),

    # IZ*ONE (each -> 5 photos: iconic 4K M2 입덕직캠 / SBS 페이스캠 stills)
    MediaSpec("iz_eunbi_04", "izone", "member", ("izone_eunbi",), "izone_onereeler", "권은비 'Panorama' 입덕직캠 4K 스틸", "IZ*ONE 권은비 'Panorama' M2 입덕직캠 4K 스틸.", "2020.12.10",
              "youtube_maxres", "jbxtU8yb1qM", "M2", "https://www.youtube.com/watch?v=jbxtU8yb1qM", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("iz_eunbi_05", "izone", "member", ("izone_eunbi",), "izone_oneiric", "권은비 '회전목마' 입덕직캠 4K 스틸", "IZ*ONE 권은비 '회전목마' M2 입덕직캠 4K 스틸.", "2020.06.18",
              "youtube_maxres", "U68zaJecTtE", "M2", "https://www.youtube.com/watch?v=U68zaJecTtE", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),

    MediaSpec("iz_sakura_04", "izone", "member", ("izone_sakura",), "izone_onereeler", "미야와키 사쿠라 'Sequence' 입덕직캠 4K 스틸", "IZ*ONE 사쿠라 'Sequence' M2 입덕직캠 4K 스틸.", "2020.12.10",
              "youtube_maxres", "CFXWBQW2cQM", "M2", "https://www.youtube.com/watch?v=CFXWBQW2cQM", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("iz_sakura_05", "izone", "member", ("izone_sakura",), "izone_onereeler", "미야와키 사쿠라 가요대전 페이스캠 스틸", "2020 SBS 가요대전 사쿠라 페이스캠 공식 스틸.", "2020.12.25",
              "youtube_maxres", "m38KwVUQRfU", "SBS KPOP", "https://www.youtube.com/watch?v=m38KwVUQRfU", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),

    MediaSpec("iz_hyewon_04", "izone", "member", ("izone_hyewon",), "izone_onereeler", "강혜원 'Panorama' 입덕직캠 4K 스틸", "IZ*ONE 강혜원 'Panorama' M2 입덕직캠 4K 스틸.", "2020.12.10",
              "youtube_maxres", "iMKmbezlcN4", "M2", "https://www.youtube.com/watch?v=iMKmbezlcN4", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("iz_hyewon_05", "izone", "member", ("izone_hyewon",), "izone_onereeler", "강혜원 'Sequence' 입덕직캠 4K 스틸", "IZ*ONE 강혜원 'Sequence' M2 입덕직캠 4K 스틸.", "2020.12.10",
              "youtube_maxres", "GS6sXpnW1o0", "M2", "https://www.youtube.com/watch?v=GS6sXpnW1o0", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),

    MediaSpec("iz_yena_04", "izone", "member", ("izone_yena",), "izone_onereeler", "최예나 'Panorama' 페이스캠 4K 스틸", "IZ*ONE 최예나 'Panorama' SBS 페이스캠 4K 스틸.", "2020.12.13",
              "youtube_maxres", "EEc2gIcImFM", "SBS KPOP", "https://www.youtube.com/watch?v=EEc2gIcImFM", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("iz_yena_05", "izone", "member", ("izone_yena",), "izone_onereeler", "최예나 'Sequence' 입덕직캠 4K 스틸", "IZ*ONE 최예나 'Sequence' M2 입덕직캠 4K 스틸.", "2020.12.10",
              "youtube_maxres", "p6pac6p9Zhk", "M2", "https://www.youtube.com/watch?v=p6pac6p9Zhk", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),

    MediaSpec("iz_chaeyeon_04", "izone", "member", ("izone_chaeyeon",), "izone_onereeler", "이채연 'Sequence' 입덕직캠 4K 스틸", "IZ*ONE 이채연 'Sequence' M2 입덕직캠 4K 스틸.", "2020.12.10",
              "youtube_maxres", "yCiwHmFR10o", "M2", "https://www.youtube.com/watch?v=yCiwHmFR10o", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("iz_chaeyeon_05", "izone", "member", ("izone_chaeyeon",), "izone_bloomiz", "이채연 'FIESTA' 안방1열 직캠 4K 스틸", "IZ*ONE 이채연 'FIESTA' SBS 안방1열 직캠 스틸.", "2020.02.23",
              "youtube_maxres", "KrJ1YXhW-kE", "SBS KPOP", "https://www.youtube.com/watch?v=KrJ1YXhW-kE", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),

    MediaSpec("iz_chaewon_04", "izone", "member", ("izone_chaewon",), "izone_onereeler", "김채원 'Panorama' 입덕직캠 4K 스틸", "IZ*ONE 김채원 'Panorama' M2 입덕직캠 4K 스틸.", "2020.12.10",
              "youtube_maxres", "Zvt7_ISsFMA", "M2", "https://www.youtube.com/watch?v=Zvt7_ISsFMA", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("iz_chaewon_05", "izone", "member", ("izone_chaewon",), "izone_bloomiz", "김채원 'FIESTA' 페이스캠 4K 스틸", "IZ*ONE 김채원 'FIESTA' SBS 페이스캠 4K 스틸.", "2020.02.23",
              "youtube_maxres", "jEmrvBI6xC8", "SBS KPOP", "https://www.youtube.com/watch?v=jEmrvBI6xC8", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),

    MediaSpec("iz_minju_04", "izone", "member", ("izone_minju",), "izone_onereeler", "김민주 'Sequence' 입덕직캠 4K 스틸", "IZ*ONE 김민주 'Sequence' M2 입덕직캠 4K 스틸.", "2020.12.10",
              "youtube_maxres", "gd9UXP7BrvE", "M2", "https://www.youtube.com/watch?v=gd9UXP7BrvE", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("iz_minju_05", "izone", "member", ("izone_minju",), "izone_bloomiz", "김민주 'FIESTA' 입덕직캠 4K 스틸", "IZ*ONE 김민주 'FIESTA' M2 입덕직캠 4K 스틸.", "2020.02.20",
              "youtube_maxres", "5JcdG5EbgYw", "M2", "https://www.youtube.com/watch?v=5JcdG5EbgYw", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),

    MediaSpec("iz_nako_04", "izone", "member", ("izone_nako",), "izone_onereeler", "야부키 나코 'Sequence' 입덕직캠 4K 스틸", "IZ*ONE 야부키 나코 'Sequence' M2 입덕직캠 4K 스틸.", "2020.12.10",
              "youtube_maxres", "f3qXRMRPhQk", "M2", "https://www.youtube.com/watch?v=f3qXRMRPhQk", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("iz_nako_05", "izone", "member", ("izone_nako",), "izone_oneiric", "야부키 나코 'Pretty' 입덕직캠 4K 스틸", "IZ*ONE 야부키 나코 'Pretty' M2 입덕직캠 4K 스틸.", "2020.06.18",
              "youtube_maxres", "cgB1Qgye3fE", "M2", "https://www.youtube.com/watch?v=cgB1Qgye3fE", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),

    MediaSpec("iz_hitomi_04", "izone", "member", ("izone_hitomi",), "izone_onereeler", "혼다 히토미 'Sequence' 입덕직캠 4K 스틸", "IZ*ONE 혼다 히토미 'Sequence' M2 입덕직캠 4K 스틸.", "2020.12.10",
              "youtube_maxres", "nJEImrfLEWg", "M2", "https://www.youtube.com/watch?v=nJEImrfLEWg", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("iz_hitomi_05", "izone", "member", ("izone_hitomi",), "izone_bloomiz", "혼다 히토미 'FIESTA' 입덕직캠 4K 스틸", "IZ*ONE 혼다 히토미 'FIESTA' M2 입덕직캠 4K 스틸.", "2020.02.20",
              "youtube_maxres", "Nr9PdYgkmto", "M2", "https://www.youtube.com/watch?v=Nr9PdYgkmto", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),

    MediaSpec("iz_yuri_04", "izone", "member", ("izone_yuri",), "izone_onereeler", "조유리 'Panorama' 페이스캠 4K 스틸", "IZ*ONE 조유리 'Panorama' SBS 페이스캠 4K 스틸.", "2020.12.13",
              "youtube_maxres", "u542NyLRWqc", "SBS KPOP", "https://www.youtube.com/watch?v=u542NyLRWqc", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("iz_yuri_05", "izone", "member", ("izone_yuri",), "izone_onereeler", "조유리 'Sequence' 입덕직캠 4K 스틸", "IZ*ONE 조유리 'Sequence' M2 입덕직캠 4K 스틸.", "2020.12.10",
              "youtube_maxres", "ld9Ncu10Giw", "M2", "https://www.youtube.com/watch?v=ld9Ncu10Giw", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),

    MediaSpec("iz_yujin_04", "izone", "member", ("izone_yujin",), "izone_onereeler", "안유진 'Sequence' 입덕직캠 4K 스틸", "IZ*ONE 안유진 'Sequence' M2 입덕직캠 4K 스틸.", "2020.12.10",
              "youtube_maxres", "IkS7zld2sDM", "M2", "https://www.youtube.com/watch?v=IkS7zld2sDM", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("iz_yujin_05", "izone", "member", ("izone_yujin",), "izone_bloomiz", "안유진 'FIESTA' 입덕직캠 4K 스틸", "IZ*ONE 안유진 'FIESTA' M2 입덕직캠 4K 스틸.", "2020.02.20",
              "youtube_maxres", "-Bl4WpYHcQg", "M2", "https://www.youtube.com/watch?v=-Bl4WpYHcQg", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),

    MediaSpec("iz_wonyoung_04", "izone", "member", ("izone_wonyoung",), "izone_bloomiz", "장원영 'FIESTA' 입덕직캠 4K 스틸", "IZ*ONE 장원영 'FIESTA' M2 입덕직캠 4K 스틸.", "2020.02.20",
              "youtube_maxres", "zPAUb9V6owM", "M2", "https://www.youtube.com/watch?v=zPAUb9V6owM", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),
    MediaSpec("iz_wonyoung_05", "izone", "member", ("izone_wonyoung",), "izone_coloriz", "장원영 '라비앙로즈' 입덕직캠 4K 스틸", "IZ*ONE 장원영 '라비앙로즈' M2 입덕직캠 4K 스틸.", "2018.11.01",
              "youtube_maxres", "J6-wuJDp5h8", "M2", "https://www.youtube.com/watch?v=J6-wuJDp5h8", "Official Broadcast Still", False, (0.20, 0.0, 0.84, 0.96), 0.50),
]


def _get_json(url: str) -> dict[str, Any]:
    for i in range(5):
        time.sleep(0.22)
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=15) as r:
                return json.loads(r.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            if e.code == 429:
                time.sleep(2.5 * (i + 1))
                continue
            return {}
        except Exception:
            time.sleep(0.6)
    return {}


def _download_bytes(url: str) -> Optional[bytes]:
    for i in range(4):
        time.sleep(0.16)
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=20) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code == 429:
                time.sleep(2.5 * (i + 1))
                continue
            return None
        except Exception:
            time.sleep(0.5)
    return None


def _fetch_commons_info_batch(titles: list[str]) -> dict[str, dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    unique = list(dict.fromkeys(titles))
    for i in range(0, len(unique), 20):
        batch = "|".join(unique[i : i + 20])
        q = urllib.parse.urlencode({
            "action": "query",
            "titles": batch,
            "prop": "imageinfo",
            "iiprop": "url|size|mime",
            "iiurlwidth": 1920,
            "format": "json",
        })
        d = _get_json(f"https://commons.wikimedia.org/w/api.php?{q}")
        pages = d.get("query", {}).get("pages", {})
        norm_map = {n["to"]: n["from"] for n in d.get("query", {}).get("normalized", [])}
        for p in pages.values():
            ii = (p.get("imageinfo") or [{}])[0]
            t = p.get("title")
            if ii and t:
                out[t] = ii
                if t in norm_map:
                    out[norm_map[t]] = ii
    return out


def _cap_and_save_jpeg(
    src_path: Path,
    dst_path: Path,
    *,
    max_edge: int = 1920,
    crop_fracs: Optional[tuple[float, float, float, float]] = None,
) -> tuple[int, int]:
    dst_path.parent.mkdir(parents=True, exist_ok=True)
    with Image.open(src_path) as im:
        im = ImageOps.exif_transpose(im)
        if im.mode in ("RGBA", "LA", "P"):
            bg = Image.new("RGB", im.size, (255, 255, 255))
            rgba = im.convert("RGBA")
            bg.paste(rgba, mask=rgba.split()[3])
            im = bg
        else:
            im = im.convert("RGB")
        if crop_fracs is not None:
            w, h = im.size
            x0 = max(0, round(w * crop_fracs[0]))
            y0 = max(0, round(h * crop_fracs[1]))
            x1 = min(w, round(w * crop_fracs[2]))
            y1 = min(h, round(h * crop_fracs[3]))
            if x1 - x0 >= 100 and y1 - y0 >= 100:
                im = im.crop((x0, y0, x1, y1))
        w, h = im.size
        if max(w, h) > max_edge:
            scale = max_edge / float(max(w, h))
            im = im.resize(
                (max(1, round(w * scale)), max(1, round(h * scale))),
                Image.Resampling.LANCZOS,
            )
        im.save(dst_path, format="JPEG", quality=90, optimize=True, progressive=True)
        return im.size


def _make_portrait_avatar(
    src_path: Path,
    dst_path: Path,
    size: tuple[int, int] = (600, 750),
    *,
    avatar_cx: float = 0.5,
) -> None:
    dst_path.parent.mkdir(parents=True, exist_ok=True)
    with Image.open(src_path) as im:
        im = ImageOps.exif_transpose(im).convert("RGB")
        w, h = im.size
        target_ratio = size[0] / float(size[1])
        if w / float(h) > target_ratio:
            crop_h = h
            crop_w = round(crop_h * target_ratio)
            cx = round(w * avatar_cx)
            x0 = max(0, min(w - crop_w, cx - crop_w // 2))
            crop = im.crop((x0, 0, x0 + crop_w, crop_h))
        else:
            crop_w = w
            crop_h = round(crop_w / target_ratio)
            y0 = max(0, min(h - crop_h, round((h - crop_h) * 0.14)))
            crop = im.crop((0, y0, crop_w, y0 + crop_h))

        out = crop.resize(size, Image.Resampling.LANCZOS)
        out.save(dst_path, format="JPEG", quality=90, optimize=True, progressive=True)


def _date_sort_key(date_label: str) -> tuple[int, int, int]:
    parts = [int(p) for p in re.findall(r"\d+", date_label)]
    y = parts[0] if len(parts) >= 1 else 0
    m = parts[1] if len(parts) >= 2 else 0
    d = parts[2] if len(parts) >= 3 else 0
    return (y, m, d)


def harvest_all_media(*, qa_dir: Path = DEFAULT_QA_DIR) -> dict[GroupId, list[PhotoItem]]:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    WEB_MEDIA_DIR.mkdir(parents=True, exist_ok=True)
    qa_dir.mkdir(parents=True, exist_ok=True)

    all_specs = ALBUM_SPECS + LIGHTSTICK_SPECS + GROUP_PHOTO_SPECS + MEMBER_PHOTO_SPECS

    commons_titles = [s.source_ref for s in all_specs if s.source_tier == "commons"]
    commons_info = _fetch_commons_info_batch(commons_titles)

    photos_by_group: dict[GroupId, list[PhotoItem]] = {gid: [] for gid in GROUP_ORDER}
    member_seq: dict[tuple[str, str], int] = {}
    group_seq: dict[str, int] = {gid: 0 for gid in GROUP_ORDER}
    avatar_candidates: dict[tuple[str, str], tuple[Path, float]] = {}

    for spec in all_specs:
        src_file: Optional[Path] = None
        if spec.source_tier == "commons":
            cached = CACHE_DIR / f"{spec.photo_id}.img"
            if not cached.exists():
                ii = commons_info.get(spec.source_ref)
                if ii:
                    w = int(ii.get("width") or 0)
                    dl_url = ii.get("thumburl") if (w > 2200 and ii.get("thumburl")) else ii.get("url")
                    data = _download_bytes(dl_url)
                    if data:
                        cached.write_bytes(data)
            if cached.exists() and cached.stat().st_size > 1000:
                src_file = cached
        elif spec.source_tier == "direct":
            cached = CACHE_DIR / f"{spec.photo_id}.img"
            if not cached.exists():
                data = _download_bytes(spec.source_ref)
                if data:
                    cached.write_bytes(data)
            if cached.exists() and cached.stat().st_size > 1000:
                src_file = cached
        elif spec.source_tier == "youtube_maxres":
            cached = CACHE_DIR / f"yt_{spec.source_ref}.jpg"
            if not cached.exists():
                for res in ("maxresdefault.jpg", "sddefault.jpg", "hqdefault.jpg"):
                    data = _download_bytes(f"https://i.ytimg.com/vi/{spec.source_ref}/{res}")
                    if data and len(data) > 5000:
                        cached.write_bytes(data)
                        break
            if cached.exists() and cached.stat().st_size > 1000:
                src_file = cached

        if src_file is None or not src_file.exists():
            logger.warning("Skipping unresolved media asset %s (%s)", spec.photo_id, spec.source_ref)
            continue

        gid = spec.group_id
        if spec.kind == "album":
            assert spec.era_id is not None
            rel_path = f"media/{gid}/albums/{spec.era_id}.jpg"
            dl_name = f"{gid}_{spec.era_id}_cover.jpg"
        elif spec.kind == "lightstick":
            rel_path = f"media/{gid}/lightstick/lightstick.jpg"
            dl_name = f"{gid}_official_lightstick.jpg"
        elif spec.kind == "group":
            group_seq[gid] += 1
            rel_path = f"media/{gid}/group/{group_seq[gid]:02d}.jpg"
            dl_name = f"{gid}_group_{group_seq[gid]:02d}.jpg"
        else:
            mid = spec.member_ids[0]
            key = (gid, mid)
            member_seq[key] = member_seq.get(key, 0) + 1
            idx = member_seq[key]
            rel_path = f"media/{gid}/members/{mid}/{idx:02d}.jpg"
            dl_name = f"{gid}_{mid}_{idx:02d}.jpg"

        dst_path = ROOT_DIR / "web" / "public" / rel_path
        w, h = _cap_and_save_jpeg(src_file, dst_path, max_edge=1920, crop_fracs=spec.crop_fracs)

        if spec.kind == "member":
            mid = spec.member_ids[0]
            key = (gid, mid)
            if spec.is_avatar_candidate or key not in avatar_candidates:
                avatar_candidates[key] = (dst_path, spec.avatar_cx)

        photos_by_group[gid].append(
            PhotoItem(
                photo_id=spec.photo_id,
                group_id=gid,
                kind=spec.kind,
                member_ids=list(spec.member_ids),
                era_id=spec.era_id,
                title_ko=spec.title_ko,
                caption_ko=spec.caption_ko,
                date_label=spec.date_label,
                width=w,
                height=h,
                src=rel_path,
                thumb_src=rel_path,
                download_filename=dl_name,
                source_name=spec.source_name,
                source_url=spec.source_url,
                license=spec.license,
            )
        )

    for (gid, mid), (cropped_src, acx) in avatar_candidates.items():
        avatar_path = WEB_MEDIA_DIR / gid / "members" / mid / "avatar.jpg"
        _make_portrait_avatar(cropped_src, avatar_path, size=(600, 750), avatar_cx=acx)

    for gid in GROUP_ORDER:
        items = sorted(
            photos_by_group[gid],
            key=lambda p: (_date_sort_key(p.date_label), p.photo_id),
            reverse=True,
        )
        photos_by_group[gid] = items
        payload = GroupPhotos(group_id=gid, total_count=len(items), items=items).model_dump(mode="json")
        out_path = DATA_DIR / "groups" / gid / "photos.json"
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")

    _build_qa_contact_sheets(photos_by_group, qa_dir)
    return photos_by_group


def _build_qa_contact_sheets(photos_by_group: dict[GroupId, list[PhotoItem]], qa_dir: Path) -> None:
    flagship_entries: list[tuple[str, Path]] = []
    for gid in ("kiiikiii", "illit"):
        members_dir = WEB_MEDIA_DIR / gid / "members"
        if not members_dir.exists():
            continue
        for mdir in sorted(members_dir.iterdir()):
            if not mdir.is_dir():
                continue
            for fn in ("avatar.jpg", "01.jpg"):
                fp = mdir / fn
                if fp.exists():
                    flagship_entries.append((f"{gid}/{mdir.name}/{fn[:-4]}", fp))
    _render_grid_sheet(flagship_entries, qa_dir / "qa_flagship_members.jpg", cols=5, cell_w=320, cell_h=380)

    ive_iz_entries: list[tuple[str, Path]] = []
    for gid in ("ive", "izone"):
        members_dir = WEB_MEDIA_DIR / gid / "members"
        if not members_dir.exists():
            continue
        for mdir in sorted(members_dir.iterdir()):
            if not mdir.is_dir():
                continue
            fp = mdir / "avatar.jpg"
            if fp.exists():
                ive_iz_entries.append((f"{gid}/{mdir.name}", fp))
    _render_grid_sheet(ive_iz_entries, qa_dir / "qa_ive_izone_avatars.jpg", cols=6, cell_w=280, cell_h=340)

    other_entries: list[tuple[str, Path]] = []
    for gid in GROUP_ORDER:
        for p in photos_by_group[gid]:
            if p.kind in ("group", "lightstick", "album"):
                other_entries.append((f"{p.photo_id} ({p.date_label})", ROOT_DIR / "web" / "public" / p.src))
    _render_grid_sheet(other_entries, qa_dir / "qa_group_albums_lightsticks.jpg", cols=5, cell_w=320, cell_h=280)

    expanded_entries: list[tuple[str, Path]] = []
    for gid in GROUP_ORDER:
        for p in photos_by_group[gid]:
            if any(p.photo_id.endswith(sfx) for sfx in ("_05", "_06", "_07")) or p.photo_id in ("kk_grp_06", "kk_grp_07", "il_grp_05", "il_grp_06", "il_grp_07"):
                expanded_entries.append((f"{p.photo_id} ({p.date_label})", ROOT_DIR / "web" / "public" / p.src))
    _render_grid_sheet(expanded_entries, qa_dir / "qa_expanded_galleries.jpg", cols=6, cell_w=280, cell_h=260)


def _render_grid_sheet(
    entries: list[tuple[str, Path]],
    out_path: Path,
    *,
    cols: int,
    cell_w: int,
    cell_h: int,
) -> None:
    if not entries:
        return
    rows = (len(entries) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * cell_w, rows * cell_h), (16, 16, 20))
    draw = ImageDraw.Draw(sheet)
    for idx, (label, path) in enumerate(entries):
        r, c = divmod(idx, cols)
        x0, y0 = c * cell_w, r * cell_h
        try:
            with Image.open(path) as im:
                im = ImageOps.exif_transpose(im).convert("RGB")
                dim = f"{im.width}x{im.height}"
                im.thumbnail((cell_w - 16, cell_h - 44), Image.Resampling.LANCZOS)
                sheet.paste(im, (x0 + (cell_w - im.width) // 2, y0 + 8))
                draw.text((x0 + 10, y0 + cell_h - 32), f"{label} [{dim}]", fill=(240, 240, 240))
        except Exception as exc:  # noqa: BLE001
            draw.text((x0 + 10, y0 + 30), f"ERR {label}: {exc}", fill=(255, 90, 90))
    sheet.save(out_path, format="JPEG", quality=88)
    logger.info("Saved QA sheet: %s", out_path)


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    parser = argparse.ArgumentParser(description="Harvest and process high-res media assets for 4 active groups.")
    parser.add_argument("--qa-dir", type=Path, default=DEFAULT_QA_DIR)
    args = parser.parse_args(argv)
    res = harvest_all_media(qa_dir=args.qa_dir)
    for gid, items in res.items():
        print(f"{gid}: {len(items)} verified photos")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
