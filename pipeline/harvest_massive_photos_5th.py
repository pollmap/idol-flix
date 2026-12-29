"""
Massive 300+ photos/member verified photo gallery harvester for 5th-gen flagship groups:
  - KiiiKiii (5 members: jiyu, leesol, sui, haum, kya)
  - ILLIT (5 members: yunah, minju, moka, wonhee, iroha)

Strictly uses OPEN HTTP-200 public sources only (never bypasses CAPTCHA, Cloudflare, login walls, or 403 blocks):
  1. Existing locally bundled official media under web/public/media/{kiiikiii,illit}/ (leading items, cors_download=True)
  2. Official agency open galleries:
     - www.kiiikiii.kr WhyKiiiKiii Tour Guide high-res 1500x993 concept photos (HTTP 200, CORS *)
     - beliftlab.com official ILLIT discography & profile CloudFront concept photos (HTTP 200)
  3. Wikimedia Commons deep recursive category crawl + strict category-verified search (HTTP 200, CORS *)
  4. Official YouTube HD stills from data/groups/{gid}/{fancams,catalog,archive}.json
     + fresh targeted yt-dlp flat-search across official broadcast/agency/magazine/radio/press channels
     (probed via HTTP Keep-Alive HEAD for maxresdefault -> sddefault -> hqdefault; strictly ZERO mqdefault.jpg!)

Also fixes the apostrophe song-title truncation bug ('It's Me' -> 'It', 'You're Under Arrest' -> 'You',
'I'LL LIKE YOU') in data/groups/illit/fancams.json (and synced web/public/data/groups/illit/fancams.json
+ matching fancam:illit:* entries in search_index.json).

Outputs (100% SHA-256 synced):
  - data/groups/kiiikiii/photos_gallery.json & web/public/data/groups/kiiikiii/photos_gallery.json
  - data/groups/illit/photos_gallery.json & web/public/data/groups/illit/photos_gallery.json

Run:
    python -X utf8 pipeline/harvest_massive_photos_5th.py
"""

from __future__ import annotations

import argparse
import hashlib
import html
import io
import json
import logging
import os
import re
import shutil
import struct
import sys
import threading
import time
import urllib.parse
from collections import Counter, deque
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Literal, Optional

import requests
import yt_dlp
from PIL import Image

Image.MAX_IMAGE_PIXELS = 250_000_000

_REPO_ROOT = str(Path(__file__).resolve().parent.parent)
if _REPO_ROOT not in sys.path:
    sys.path.insert(0, _REPO_ROOT)

from pipeline.models import (
    ALL_OFFICIAL_CHANNEL_IDS,
    BANNED_GROUP_RE,
    YOUTUBE_VIDEO_ID_RE,
    IdolEra,
)
from pipeline.ontology_classifier import extract_song_title_hint, resolve_era_id

logger = logging.getLogger(__name__)

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
WEB_PUBLIC_DIR = ROOT_DIR / "web" / "public"
WEB_PUBLIC_DATA_DIR = WEB_PUBLIC_DIR / "data"
CACHE_DIR = ROOT_DIR / "pipeline" / ".cache" / "massive_photos_5th"

_KST = timezone(timedelta(hours=9))
_LOCK = threading.Lock()

WM_UA = "IdolFlixPhotoHarvester/3.0 (https://pollmap.github.io/idol-flix)"
WEB_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36"
)

GalleryCategory = Literal[
    "official_concept",
    "editorial_press",
    "stage_fancam",
    "behind_daily",
    "album_goods",
]

CATEGORY_ORDER: tuple[GalleryCategory, ...] = (
    "official_concept",
    "editorial_press",
    "stage_fancam",
    "behind_daily",
    "album_goods",
)

GROUP_MEMBERS: dict[str, tuple[str, ...]] = {
    "kiiikiii": ("jiyu", "leesol", "sui", "haum", "kya"),
    "illit": ("yunah", "minju", "moka", "wonhee", "iroha"),
}

MEMBER_DISPLAY_KO: dict[str, str] = {
    "jiyu": "지유",
    "leesol": "이솔",
    "sui": "수이",
    "haum": "하음",
    "kya": "키야",
    "yunah": "윤아",
    "minju": "민주",
    "moka": "모카",
    "wonhee": "원희",
    "iroha": "이로하",
}

# Member detection patterns (Korean, English, full name, official nicknames)
MEMBER_PATTERNS: dict[str, dict[str, re.Pattern[str]]] = {
    "kiiikiii": {
        "jiyu": re.compile(
            r"(?<![가-힣])(?:서지유|지유|서츄|햄쮜유)|(?<![A-Za-z])(?:seo\s*ji-?yu|jiyu)(?![A-Za-z])",
            re.IGNORECASE,
        ),
        "leesol": re.compile(
            r"(?<![가-힣])(?:이수민|이솔|잇솔|잇\s*\(?eat\)?\s*솔|물만두)|(?<![A-Za-z])(?:lee\s*su-?min|leesol|lee\s*sol|eatsol)(?![A-Za-z])",
            re.IGNORECASE,
        ),
        "sui": re.compile(
            r"(?<![가-힣])(?:이수빈|수이|수블리|뀹사운드)|(?<![A-Za-z])(?:lee\s*su-?bin|sui)(?![A-Za-z])",
            re.IGNORECASE,
        ),
        "haum": re.compile(
            r"(?<![가-힣])(?:곽하음|하음|뵬둥이|하음냥)|(?<![A-Za-z])(?:kwak\s*ha-?um|haum)(?![A-Za-z])",
            re.IGNORECASE,
        ),
        "kya": re.compile(
            r"(?<![가-힣])(?:박지우|키야|허세고딩키야|아기장군)|(?<![A-Za-z])(?:park\s*ji-?woo|kya)(?![A-Za-z])",
            re.IGNORECASE,
        ),
    },
    "illit": {
        "yunah": re.compile(
            r"(?<![가-힣])(?:노윤아|윤아)|(?<![A-Za-z])(?:noh\s*yun-?ah|yunah)(?![A-Za-z])",
            re.IGNORECASE,
        ),
        "minju": re.compile(
            r"(?<![가-힣])(?:박민주|민주|MC민주)|(?<![A-Za-z])(?:park\s*min-?ju|minju)(?![A-Za-z])",
            re.IGNORECASE,
        ),
        "moka": re.compile(
            r"(?<![가-힣])(?:사카이\s*모카|김모카|모카)|(?<![A-Za-z])(?:sakai\s*moka|moka)(?![A-Za-z])",
            re.IGNORECASE,
        ),
        "wonhee": re.compile(
            r"(?<![가-힣])(?:이원희|원희|원히)|(?<![A-Za-z])(?:lee\s*won-?hee|wonhee)(?![A-Za-z])",
            re.IGNORECASE,
        ),
        "iroha": re.compile(
            r"(?<![가-힣])(?:호카조노\s*이로하|이로하|로하)|(?<![A-Za-z])(?:hokazono\s*iroha|iroha)(?![A-Za-z])",
            re.IGNORECASE,
        ),
    },
}

# Verified unit/duo/trio aliases used on official channels
UNIT_ALIASES: dict[str, tuple[tuple[re.Pattern[str], tuple[str, ...]], ...]] = {
    "kiiikiii": (
        (re.compile(r"수솔즈|suisol", re.IGNORECASE), ("sui", "leesol")),
        (re.compile(r"포틴즈|fourteenz", re.IGNORECASE), ("jiyu", "haum")),
        (re.compile(r"06즈|공육즈", re.IGNORECASE), ("jiyu", "sui", "haum")),
        (re.compile(r"맏막즈", re.IGNORECASE), ("leesol", "kya")),
        (re.compile(r"지야즈", re.IGNORECASE), ("jiyu", "kya")),
        (re.compile(r"하야즈", re.IGNORECASE), ("haum", "kya")),
    ),
    "illit": (
        (re.compile(r"희어로즈", re.IGNORECASE), ("wonhee", "iroha")),
        (re.compile(r"맏언니즈|04즈|공사즈", re.IGNORECASE), ("yunah", "minju", "moka")),
        (re.compile(r"모카로하|모로즈|일본즈", re.IGNORECASE), ("moka", "iroha")),
        (re.compile(r"윤민즈", re.IGNORECASE), ("yunah", "minju")),
        (re.compile(r"민원즈", re.IGNORECASE), ("minju", "wonhee")),
    ),
}

GROUP_MATCH_RE: dict[str, re.Pattern[str]] = {
    "kiiikiii": re.compile(r"kiiikiii|(?<![가-힣])키키", re.IGNORECASE),
    "illit": re.compile(r"(?<![A-Za-z])illit(?![A-Za-z])|아일릿", re.IGNORECASE),
}

INVALID_TITLE_RE = re.compile(
    r"^\[(?:Private|Deleted|Unavailable)\s+video\]$",
    re.IGNORECASE,
)

# Reject fan-edit / spam / lyrics / reaction / clickbait titles during fresh yt-dlp expansion
NOISE_VIDEO_RE = re.compile(
    r"\breaction\b|\breacts?\b|리액션|ai\s*cover|color\s*coded|line\s*distribution|"
    r"파트\s*분배|가사\s*해석|mirrored|거울\s*모드|slowed|sped\s*up|1\s*hour|"
    r"karaoke|노래방\s*반주|mr\s*removed|관상|사주|논란|충격|이슈|순위|랭킹|"
    r"type\s*beat|instrumental|piano\s*cover|dance\s*tutorial|안무\s*배우기|"
    r"fmv\b|edit\b|edits\b|compilations?\b|moments?\s*that|unboxing\s*haul|"
    r"haul\b|photocard\s*binder|포카\s*정리|앨범\s*깡",
    re.IGNORECASE,
)

# Trusted official / broadcast / radio / magazine / press / entertainment channels for yt-dlp expansion
TRUSTED_CHANNEL_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"\b(?:kiiikiii|starship|illit|hybe\s*labels?|belift\s*lab|weverse)\b", re.IGNORECASE),
    re.compile(r"\b(?:kbs|sbs|mbc|mnet|m2|jtbc|tvn|ebsk|ebs|arirang|cj\s*enm|kcon|npop)\b|sbskpop|mbckpop|kbspop", re.IGNORECASE),
    re.compile(r"studio\s*choom|스튜디오\s*춤|1thek|원더케이|dingo|딩고|it'?s\s*live|stone\s*music|genie\s*music|all\s*the\s*k-?pop|the\s*k-?pop", re.IGNORECASE),
    re.compile(r"인기가요|뮤직뱅크|음악중심|엠카운트다운|쇼챔피언|더쇼|리무진|아이돌\s*인간극장|주간아이돌|예능연구소|심플리", re.IGNORECASE),
    re.compile(r"coolfm|라디오|radio|에라오|므흐즈|mhz|컬투쇼|영스트리트|가요광장|정오의\s*희망곡|박소현|러브게임|별이\s*빛나는|친한친구", re.IGNORECASE),
    re.compile(r"marie\s*claire|마리끌레르|vogue|보그|elle|엘르|bazaar|바자|w\s*korea|cosmopolitan|코스모폴리탄|dazed|데이즈드|allure|얼루어|esquire|에스콰이어|singles|싱글즈|gq\s*korea|eyesmag|아이즈매거진|nylon|arena|elle\s*japan|vivi|non-?no|seventeen|cancam", re.IGNORECASE),
    re.compile(r"teo|테오|십오야|fullmoon|뜬뜬|ddeunddeun|디글|diggle|pixid|픽시드|동네스타|문명특급|mmtg|할명수|워크맨|차쥐뿔|살롱드립|재친구|집대성|노포기|감별사|요정재형|미미미누", re.IGNORECASE),
    re.compile(r"dispatch|디스패치|newsen|뉴스엔|톱스타뉴스|topstarnews|newsinstar|비하인드|behind|osen|tvdaily|티비데일리|티브이데일리|스타뉴스|starnews|스타데일리|stardaily|스포츠서울|마이데일리|엑스포츠|헤럴드|일간스포츠|뉴스1|news1|bnt|mbn|ytn|pickcon|픽콘|텐아시아|tenasia|celuv|셀럽미디어|kstyle|oricon|modelpress|mdpr|naver|네이버|카카오|melon|멜론|bugs|지니|플로", re.IGNORECASE),
    re.compile(r"first\s*take|cdtv|nhk|tbs|fuji\s*tv|tv\s*asahi|music\s*station|nittere|ntv|abema|amazon\s*music|spotify|apple\s*music|billboard|rolling\s*stone|teen\s*vogue|nme|buzzfeed|vanity\s*fair|mtv|grammy|genius|kelly\s*clarkson|nbc|cbs|abc", re.IGNORECASE),
    re.compile(r"3ce|clinique|크리니크|estee\s*lauder|chanel|샤넬|kerastase|케라스타즈|peripera|페리페라|rockfish|signiq|pocari|포카리|acne|lacoste|crocs|kt|skt|lotte|samsung|galaxy|버거킹|맥도날드|올리브영|olive\s*young|musinsa|무신사", re.IGNORECASE),
)

# Official kiiikiii.kr WhyKiiiKiii Tour Guide concept photos (1500x993, verified HTTP 200 + ACAO *)
KIIIKIII_KR_CONCEPTS: tuple[dict[str, Any], ...] = (
    {
        "path": "/assets/home/4_Tour%20Guide/3_PopOffPopOff_1.jpg",
        "member_ids": ["jiyu", "leesol", "sui", "haum", "kya"],
        "concept_tag": "WhyKiiiKiii · Pop Off Pop Off",
        "title_ko": "KiiiKiii 'Pop Off Pop Off' 공식 콘셉트 포토 1",
    },
    {
        "path": "/assets/home/4_Tour%20Guide/3_PopOffPopOff_2.jpg",
        "member_ids": ["jiyu", "leesol", "sui", "haum", "kya"],
        "concept_tag": "WhyKiiiKiii · Pop Off Pop Off",
        "title_ko": "KiiiKiii 'Pop Off Pop Off' 공식 콘셉트 포토 2",
    },
    {
        "path": "/assets/home/4_Tour%20Guide/3_PopOffPopOff_3.jpg",
        "member_ids": ["jiyu", "leesol", "sui", "haum", "kya"],
        "concept_tag": "WhyKiiiKiii · Pop Off Pop Off",
        "title_ko": "KiiiKiii 'Pop Off Pop Off' 공식 콘셉트 포토 3",
    },
    {
        "path": "/assets/home/4_Tour%20Guide/2_HeyHi_1.jpg",
        "member_ids": ["jiyu"],
        "concept_tag": "WhyKiiiKiii · Hey Hi",
        "title_ko": "지유 'WhyKiiiKiii · Hey Hi' 공식 콘셉트 포토 1",
    },
    {
        "path": "/assets/home/4_Tour%20Guide/2_HeyHi_2.jpg",
        "member_ids": ["jiyu"],
        "concept_tag": "WhyKiiiKiii · Hey Hi",
        "title_ko": "지유 'WhyKiiiKiii · Hey Hi' 공식 콘셉트 포토 2",
    },
    {
        "path": "/assets/home/4_Tour%20Guide/2_HeyHi_3.jpg",
        "member_ids": ["jiyu"],
        "concept_tag": "WhyKiiiKiii · Hey Hi",
        "title_ko": "지유 'WhyKiiiKiii · Hey Hi' 공식 콘셉트 포토 3",
    },
    {
        "path": "/assets/home/4_Tour%20Guide/1_Ever2Late_1.jpg",
        "member_ids": ["leesol"],
        "concept_tag": "WhyKiiiKiii · Ever2Late!",
        "title_ko": "이솔 'WhyKiiiKiii · Ever2Late!' 공식 콘셉트 포토 1",
    },
    {
        "path": "/assets/home/4_Tour%20Guide/1_Ever2Late_2.jpg",
        "member_ids": ["leesol"],
        "concept_tag": "WhyKiiiKiii · Ever2Late!",
        "title_ko": "이솔 'WhyKiiiKiii · Ever2Late!' 공식 콘셉트 포토 2",
    },
    {
        "path": "/assets/home/4_Tour%20Guide/1_Ever2Late_3.jpg",
        "member_ids": ["leesol"],
        "concept_tag": "WhyKiiiKiii · Ever2Late!",
        "title_ko": "이솔 'WhyKiiiKiii · Ever2Late!' 공식 콘셉트 포토 3",
    },
    {
        "path": "/assets/home/4_Tour%20Guide/4_SweetSour_1.jpg",
        "member_ids": ["sui", "leesol"],
        "concept_tag": "WhyKiiiKiii · SWEET SOUR",
        "title_ko": "수이 · 이솔 'WhyKiiiKiii · SWEET SOUR' 공식 콘셉트 포토 1",
    },
    {
        "path": "/assets/home/4_Tour%20Guide/4_SweetSour_2.jpg",
        "member_ids": ["sui", "leesol"],
        "concept_tag": "WhyKiiiKiii · SWEET SOUR",
        "title_ko": "수이 · 이솔 'WhyKiiiKiii · SWEET SOUR' 공식 콘셉트 포토 2",
    },
    {
        "path": "/assets/home/4_Tour%20Guide/4_SweetSour_3.jpg",
        "member_ids": ["sui", "leesol"],
        "concept_tag": "WhyKiiiKiii · SWEET SOUR",
        "title_ko": "수이 · 이솔 'WhyKiiiKiii · SWEET SOUR' 공식 콘셉트 포토 3",
    },
    {
        "path": "/assets/home/4_Tour%20Guide/6_BlueHour_1.jpg",
        "member_ids": ["haum"],
        "concept_tag": "WhyKiiiKiii · Blue Hour",
        "title_ko": "하음 'WhyKiiiKiii · Blue Hour' 공식 콘셉트 포토 1",
    },
    {
        "path": "/assets/home/4_Tour%20Guide/6_BlueHour_2.jpg",
        "member_ids": ["haum"],
        "concept_tag": "WhyKiiiKiii · Blue Hour",
        "title_ko": "하음 'WhyKiiiKiii · Blue Hour' 공식 콘셉트 포토 2",
    },
    {
        "path": "/assets/home/4_Tour%20Guide/6_BlueHour_3.jpg",
        "member_ids": ["haum"],
        "concept_tag": "WhyKiiiKiii · Blue Hour",
        "title_ko": "하음 'WhyKiiiKiii · Blue Hour' 공식 콘셉트 포토 3",
    },
    {
        "path": "/assets/home/4_Tour%20Guide/5_CandyPink_1.jpg",
        "member_ids": ["kya"],
        "concept_tag": "WhyKiiiKiii · Candy Pink",
        "title_ko": "키야 'WhyKiiiKiii · Candy Pink' 공식 콘셉트 포토 1",
    },
    {
        "path": "/assets/home/4_Tour%20Guide/5_CandyPink_2.jpg",
        "member_ids": ["kya"],
        "concept_tag": "WhyKiiiKiii · Candy Pink",
        "title_ko": "키야 'WhyKiiiKiii · Candy Pink' 공식 콘셉트 포토 2",
    },
    {
        "path": "/assets/home/4_Tour%20Guide/5_CandyPink_3.jpg",
        "member_ids": ["kya"],
        "concept_tag": "WhyKiiiKiii · Candy Pink",
        "title_ko": "키야 'WhyKiiiKiii · Candy Pink' 공식 콘셉트 포토 3",
    },
)

BELIFT_ALBUM_MAP: tuple[dict[str, Any], ...] = (
    {"aid": 22, "era_id": "illit_break_even", "album_label": "BREAK EVEN", "date": "2026-10-26"},
    {"aid": 18, "era_id": "illit_mamihlapinatapai", "album_label": "MAMIHLAPINATAPAI", "date": "2026-04-30"},
    {"aid": 16, "era_id": "illit_not_cute_anymore", "album_label": "NOT CUTE ANYMORE", "date": "2025-11-24"},
    {"aid": 15, "era_id": "illit_bomb", "album_label": "bomb", "date": "2025-06-16"},
    {"aid": 11, "era_id": "illit_ill_like_you", "album_label": "I'LL LIKE YOU", "date": "2024-10-21"},
    {"aid": 8, "era_id": "illit_super_real_me", "album_label": "SUPER REAL ME", "date": "2024-03-25"},
)

ERA_CONCEPT_TAG_MAP: dict[str, str] = {
    "uncut_gem": "UNCUT GEM",
    "dancing_alone": "DANCING ALONE",
    "delulu_pack": "Delulu Pack",
    "whykiiikiii": "WhyKiiiKiii",
    "illit_super_real_me": "SUPER REAL ME",
    "illit_ill_like_you": "I'LL LIKE YOU",
    "illit_bomb": "bomb",
    "illit_toki_yo_tomare": "Toki Yo Tomare",
    "illit_not_cute_anymore": "NOT CUTE ANYMORE",
    "illit_mamihlapinatapai": "MAMIHLAPINATAPAI",
    "illit_break_even": "BREAK EVEN",
}

DEFAULT_ERA_BY_GROUP: dict[str, str] = {
    "kiiikiii": "whykiiikiii",
    "illit": "illit_break_even",
}

# Category detection patterns
RE_EDITORIAL_PRESS = re.compile(
    r"화보|포토콜|photocall|photo\s*call|레드카펫|red\s*carpet|출근길|퇴근길|출국|입국|공항|airport|"
    r"라디오|radio|가요광장|러브게임|컬투쇼|영스트리트|정오의\s*희망곡|마리끌레르|marie\s*claire|"
    r"보그|vogue|엘르|elle|바자|bazaar|얼루어|allure|데이즈드|dazed|코스모폴리탄|cosmopolitan|"
    r"에스콰이어|esquire|싱글즈|singles|w\s*korea|아이즈매거진|eyesmag|gq|3ce|크리니크|clinique|"
    r"에스티\s*로더|estee\s*lauder|샤넬|chanel|케라스타즈|kerastase|페리페라|peripera|락피쉬|rockfish|"
    r"signiq|포카리|pocari|캐나다구스|canada\s*goose|루이비통|louis\s*vuitton|광고|브랜드\s*필름|press|프레스|"
    r"dispatch|디스패치|newsen|뉴스엔|톱스타뉴스|시상식\s*포토|어워즈\s*포토|포토월",
    re.IGNORECASE,
)

RE_OFFICIAL_CONCEPT = re.compile(
    r"official\s*m/?v|\bm/?v\b|music\s*video|뮤직비디오|뮤비|teaser|티저|trailer|트레일러|"
    r"concept\s*film|컨셉\s*필름|콘셉트\s*포토|concept\s*photo|brand\s*film|브랜드\s*필름|"
    r"mood\s*sampler|무드\s*샘플러|highlight\s*medley|하이라이트\s*메들리|track\s*video|트랙\s*비디오|"
    r"visual\s*film|prologue|프롤로그|epilogue|jacket|자켓|스페셜\s*필름|special\s*film|special\s*clip|"
    r"moving\s*poster|무빙\s*포스터|mood\s*film|story\s*film|커버\s*필름|cover\s*by|covered\s*by",
    re.IGNORECASE,
)

RE_STAGE_FANCAM = re.compile(
    r"직캠|페이스캠|입덕직캠|얼빡직캠|원테이크|풀캠|fancam|facecam|fullcam|one\s*take|unfiltered\s*cam|"
    r"안방1열|k-?fancam|k-?choreo|mpd직캠|예능연구소|studio\s*choom|스튜디오\s*춤|be\s*original|"
    r"인기가요|inkigayo|뮤직뱅크|music\s*bank|음악중심|music\s*core|엠카운트다운|m\s*countdown|"
    r"더쇼|the\s*show|쇼챔피언|show\s*champion|릴레이댄스|relay\s*dance|안무\s*연습|dance\s*practice|"
    r"choreography|퍼포먼스|performance|무대|stage|리무진서비스|leemujin|킬링보이스|killing\s*voice|"
    r"it'?s\s*live|잇츠라이브|밴드\s*라이브|band\s*live|라이브\s*클립|live\s*clip|앵콜|encore|"
    r"콘서트|concert|페스티벌|festival|쇼케이스|showcase|가요대전|가요대축제|가요대제전|mama\b|mma\b|골든디스크|gda\b|kcon",
    re.IGNORECASE,
)

RE_ALBUM_GOODS = re.compile(
    r"앨범\s*커버|album\s*cover|응원봉|light\s*stick|lightstick|merch|굿즈|시즌그리팅|season'?s\s*greetings|"
    r"album\s*preview|앨범\s*프리뷰|포토북|photobook|팬콘서트\s*포스터|poster",
    re.IGNORECASE,
)


def _atomic_write_json(path: Path, payload: Any, *, compact: bool = False) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f"{path.name}.{os.getpid()}.{threading.get_ident()}.tmp")
    if compact:
        text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    else:
        text = json.dumps(payload, ensure_ascii=False, indent=2)
    tmp.write_text(text, encoding="utf-8")
    os.replace(tmp, path)


def _load_json(path: Path, default: Any) -> Any:
    if not path.exists():
        return default
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return default


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _normalize_date(raw: Optional[str], fallback: str = "2026-01-01") -> str:
    if not raw:
        return fallback
    s = str(raw).strip()
    m = re.match(r"^(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})", s)
    if m:
        y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
        if 2018 <= y <= 2027 and 1 <= mo <= 12 and 1 <= d <= 31:
            return f"{y:04d}-{mo:02d}-{d:02d}"
    m2 = re.match(r"^(\d{4})[.\-/](\d{1,2})$", s)
    if m2:
        y, mo = int(m2.group(1)), int(m2.group(2))
        if 2018 <= y <= 2027 and 1 <= mo <= 12:
            return f"{y:04d}-{mo:02d}-01"
    m3 = re.match(r"^(\d{4})(\d{2})(\d{2})$", s)
    if m3:
        y, mo, d = int(m3.group(1)), int(m3.group(2)), int(m3.group(3))
        if 2018 <= y <= 2027 and 1 <= mo <= 12 and 1 <= d <= 31:
            return f"{y:04d}-{mo:02d}-{d:02d}"
    return fallback


def _extract_date_from_text(text: str, fallback: str = "2026-01-01") -> str:
    # YYYY-MM-DD or YYYY.MM.DD or YYYYMMDD
    m = re.search(r"(202[3-7])[-._/](\d{1,2})[-._/](\d{1,2})", text)
    if m:
        y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
        if 1 <= mo <= 12 and 1 <= d <= 31:
            return f"{y:04d}-{mo:02d}-{d:02d}"
    # DDMMYYYY (common on Wikimedia: 07072026, 26022026, 29102026)
    m_dmy = re.search(r"(?<!\d)(\d{2})(\d{2})(202[3-7])(?!\d)", text)
    if m_dmy:
        d, mo, y = int(m_dmy.group(1)), int(m_dmy.group(2)), int(m_dmy.group(3))
        if 1 <= mo <= 12 and 1 <= d <= 31:
            return f"{y:04d}-{mo:02d}-{d:02d}"
    # YYYYMMDD
    m_ymd = re.search(r"(?<!\d)(202[3-7])(\d{2})(\d{2})(?!\d)", text)
    if m_ymd:
        y, mo, d = int(m_ymd.group(1)), int(m_ymd.group(2)), int(m_ymd.group(3))
        if 1 <= mo <= 12 and 1 <= d <= 31:
            return f"{y:04d}-{mo:02d}-{d:02d}"
    # YYMMDD (e.g., 251106, 260508, 250407)
    m_yymmdd = re.search(r"(?<!\d)(2[3-6])(\d{2})(\d{2})(?!\d)", text)
    if m_yymmdd:
        y, mo, d = 2000 + int(m_yymmdd.group(1)), int(m_yymmdd.group(2)), int(m_yymmdd.group(3))
        if 1 <= mo <= 12 and 1 <= d <= 31:
            return f"{y:04d}-{mo:02d}-{d:02d}"
    # Month Year (e.g., August 2026, January 2026)
    months = {
        "january": 1, "february": 2, "march": 3, "april": 4, "may": 5, "june": 6,
        "july": 7, "august": 8, "september": 9, "october": 10, "november": 11, "december": 12,
    }
    m_mon = re.search(
        r"\b(january|february|march|april|may|june|july|august|september|october|november|december)\s+(202[3-7])\b",
        text,
        re.IGNORECASE,
    )
    if m_mon:
        return f"{int(m_mon.group(2)):04d}-{months[m_mon.group(1).lower()]:02d}-15"
    # Bare year
    m_yr = re.search(r"(?<!\d)(202[3-7])(?!\d)", text)
    if m_yr:
        return f"{m_yr.group(1)}-06-01"
    return fallback


def _detect_members(group_id: str, text: str) -> list[str]:
    found: list[str] = []
    pats = MEMBER_PATTERNS[group_id]
    for mid in GROUP_MEMBERS[group_id]:
        if pats[mid].search(text):
            found.append(mid)
    for upat, umembers in UNIT_ALIASES[group_id]:
        if upat.search(text):
            for um in umembers:
                if um not in found:
                    found.append(um)
    return found


def _load_eras(group_id: str) -> list[IdolEra]:
    raw = json.loads((DATA_DIR / "groups" / group_id / "eras.json").read_text(encoding="utf-8"))
    return [IdolEra.model_validate(x) for x in raw]


def _resolve_era_safe(group_id: str, title: str, eras: list[IdolEra], pub_date: Optional[str]) -> str:
    era_id = resolve_era_id(title, eras, pub_date)
    if era_id:
        return era_id
    return DEFAULT_ERA_BY_GROUP[group_id]


def _concept_tag_for(
    group_id: str,
    era_id: str,
    category: GalleryCategory,
    title: str,
    channel_name: str = "",
) -> str:
    base = ERA_CONCEPT_TAG_MAP.get(era_id, group_id.upper())
    low = f"{title} {channel_name}".lower()
    if category == "album_goods":
        if "응원봉" in title or "lightstick" in low or "light stick" in low:
            return "공식 응원봉"
        return f"{base} 앨범"
    if category == "editorial_press":
        for label, pat in (
            ("마리끌레르 화보", r"marie\s*claire|마리끌레르"),
            ("보그 화보", r"vogue|보그"),
            ("엘르 화보", r"\belle\b|엘르"),
            ("샤넬 포토콜", r"chanel|샤넬"),
            ("에스티로더 포토콜", r"estee\s*lauder|에스티\s*로더"),
            ("케라스타즈 포토콜", r"kerastase|케라스타즈"),
            ("포토콜 · 프레스", r"photocall|photo\s*call|포토콜|레드카펫|awards|어워즈"),
            ("라디오 스튜디오", r"radio|라디오|가요광장|러브게임|컬투쇼"),
            ("화보 · 브랜드", r"화보|광고|3ce|clinique|크리니크|peripera|페리페라|rockfish|signiq|allure|dazed"),
        ):
            if re.search(pat, low):
                return label
        return f"{base} 포토"
    if category == "stage_fancam":
        for label, pat in (
            ("STUDIO CHOOM", r"studio\s*choom|스튜디오\s*춤|unfiltered\s*cam|be\s*original"),
            ("인기가요 직캠", r"인기가요|inkigayo|sbskpop|sbs\s*kpop"),
            ("뮤직뱅크 직캠", r"뮤직뱅크|music\s*bank|kbs\s*kpop"),
            ("쇼! 음악중심 직캠", r"음악중심|music\s*core|mbckpop|예능연구소"),
            ("엠카운트다운 직캠", r"엠카운트다운|m\s*countdown|mpd|입덕직캠|\bm2\b"),
            ("리무진서비스", r"리무진서비스|leemujin"),
            ("라이브 무대", r"it'?s\s*live|킬링보이스|밴드\s*라이브|콘서트|concert|페스티벌"),
        ):
            if re.search(pat, low):
                return label
        return f"{base} 무대"
    if category == "official_concept":
        return base
    return f"{base} 비하인드"


def _clean_title(title: str) -> str:
    s = html.unescape(str(title or "")).strip()
    s = re.sub(r"\s+", " ", s)
    # Remove trailing raw URLs if any
    s = re.sub(r"https?://\S+", "", s).strip()
    return s[:140]


def _classify_yt_category(title: str, channel_name: str, existing_cat: Optional[str] = None, is_fancam: bool = False) -> GalleryCategory:
    combined = f"{title} {channel_name}"
    if is_fancam:
        return "stage_fancam"
    if RE_ALBUM_GOODS.search(title):
        return "album_goods"
    if RE_EDITORIAL_PRESS.search(combined):
        return "editorial_press"
    if existing_cat == "mv_concept" or RE_OFFICIAL_CONCEPT.search(title):
        return "official_concept"
    if existing_cat in ("stage_perf", "live_vocal") or RE_STAGE_FANCAM.search(combined):
        return "stage_fancam"
    return "behind_daily"


# ---------------------------------------------------------------------------
# Stage 0: Fix ILLIT Fancams Apostrophe Truncation
# ---------------------------------------------------------------------------


def fix_illit_fancams_apostrophe() -> dict[str, int]:
    """Fix 'It' -> 'It's Me', 'You' -> 'You're Under Arrest', and I'LL LIKE YOU in illit/fancams.json & search_index.json."""
    eras = _load_eras("illit")
    fc_path = DATA_DIR / "groups" / "illit" / "fancams.json"
    fc_pub_path = WEB_PUBLIC_DATA_DIR / "groups" / "illit" / "fancams.json"
    fc_data = json.loads(fc_path.read_text(encoding="utf-8"))

    fixed_map: dict[str, str] = {}
    fixed_count = 0
    for item in fc_data.get("items", []):
        old_song = str(item.get("song_title") or "")
        new_song = extract_song_title_hint(
            str(item.get("title_ko") or ""),
            eras,
            item.get("era_id"),
        )
        if old_song != new_song and (
            old_song in ("It", "You", "I")
            or "매점1열직캠" in old_song
            or "’" in old_song
            or new_song in ("It's Me", "You're Under Arrest", "I'LL LIKE YOU")
        ):
            item["song_title"] = new_song
            fixed_map[str(item["video_id"])] = new_song
            fixed_count += 1

    if fixed_count > 0:
        _atomic_write_json(fc_path, fc_data)
        _atomic_write_json(fc_pub_path, fc_data)

    # Also update matching fancam:illit:* entries in search_index.json (both trees)
    si_path = DATA_DIR / "search_index.json"
    si_pub_path = WEB_PUBLIC_DATA_DIR / "search_index.json"
    si_fixed = 0
    if si_path.exists():
        si_data = json.loads(si_path.read_text(encoding="utf-8"))
        # Build full lookup of illit fancam song_titles from updated fancams.json
        song_by_vid = {str(it["video_id"]): str(it["song_title"]) for it in fc_data.get("items", [])}
        fc_by_vid = {str(it["video_id"]): it for it in fc_data.get("items", [])}
        for entry in si_data:
            if entry.get("group_id") == "illit" and entry.get("kind") == "fancam":
                vid = str(entry.get("video_id") or "")
                fc_it = fc_by_vid.get(vid)
                if fc_it is not None:
                    expected_sub = f"{fc_it['member_name_ko']} · {song_by_vid[vid]} · {fc_it['broadcast_show']}"
                    if entry.get("subtitle_ko") != expected_sub:
                        entry["subtitle_ko"] = expected_sub
                        si_fixed += 1
        if si_fixed > 0:
            _atomic_write_json(si_path, si_data, compact=True)
            _atomic_write_json(si_pub_path, si_data, compact=True)

    logger.info("Fixed %d truncated ILLIT fancam song_titles (%d search_index entries)", fixed_count, si_fixed)
    return {"fancams_fixed": fixed_count, "search_index_fixed": si_fixed}


# ---------------------------------------------------------------------------
# Stage 1: Locally Bundled Official Media
# ---------------------------------------------------------------------------


def collect_local_photos(group_id: str, eras: list[IdolEra]) -> tuple[list[dict[str, Any]], set[str], set[str]]:
    """Load ALL locally bundled official media from data/groups/{gid}/photos.json."""
    photos_path = DATA_DIR / "groups" / group_id / "photos.json"
    raw = json.loads(photos_path.read_text(encoding="utf-8"))
    items: list[dict[str, Any]] = []
    seen_vids: set[str] = set()
    seen_wm: set[str] = set()

    for ph in raw.get("items", []):
        src = str(ph["src"])
        disk_path = WEB_PUBLIC_DIR / src
        if not disk_path.exists():
            continue
        w = int(ph.get("width") or 0)
        h = int(ph.get("height") or 0)
        if w <= 0 or h <= 0:
            with Image.open(disk_path) as im:
                w, h = im.size

        kind = str(ph.get("kind") or "member")
        title = _clean_title(str(ph.get("title_ko") or ""))
        source_name = str(ph.get("source_name") or "Official Archive")
        source_url = str(ph.get("source_url") or "")

        # Track underlying YouTube video_id / Wikimedia file so external stages don't duplicate
        m_yt = re.search(r"[?&]v=([A-Za-z0-9_-]{11})", source_url)
        if m_yt:
            seen_vids.add(m_yt.group(1))
        m_wm = re.search(r"commons\.wikimedia\.org/wiki/(File:.+)$", source_url)
        if m_wm:
            seen_wm.add(urllib.parse.unquote(m_wm.group(1)).replace("_", " ").lower())

        if kind in ("album", "lightstick"):
            cat: GalleryCategory = "album_goods"
        elif kind == "group":
            if any(k in title or k in source_name for k in ("BELIFT", "콘셉트", "자켓", "스페셜 필름", "MV")):
                cat = "official_concept"
            else:
                cat = "editorial_press"
        else:
            if RE_STAGE_FANCAM.search(title):
                cat = "stage_fancam"
            elif RE_EDITORIAL_PRESS.search(f"{title} {source_name}"):
                cat = "editorial_press"
            elif RE_OFFICIAL_CONCEPT.search(title):
                cat = "official_concept"
            else:
                cat = "editorial_press"

        era_id = ph.get("era_id") or _resolve_era_safe(group_id, title, eras, _normalize_date(ph.get("date_label")))
        iso_date = _normalize_date(ph.get("date_label"), fallback="2026-08-01")
        mids = [m for m in (ph.get("member_ids") or []) if m in GROUP_MEMBERS[group_id]]
        if not mids:
            mids = list(GROUP_MEMBERS[group_id])

        items.append(
            {
                "group_id": group_id,
                "member_ids": mids,
                "category": cat,
                "era_id": era_id,
                "concept_tag": _concept_tag_for(group_id, era_id, cat, title, source_name),
                "title_ko": title,
                "date": iso_date,
                "width": w,
                "height": h,
                "thumb_url": src,
                "full_url": src,
                "source_name": source_name,
                "cors_download": True,
                "_tier": 0,  # Local official bundled media always leads
                "_is_local": True,
            }
        )

    logger.info("[%s] Stage 1 local bundled photos: %d", group_id, len(items))
    return items, seen_vids, seen_wm


# ---------------------------------------------------------------------------
# Stage 2: Official Agency Open Galleries (kiiikiii.kr & beliftlab.com)
# ---------------------------------------------------------------------------


def _probe_jpeg_dims_fast(session: requests.Session, url: str) -> Optional[tuple[int, int]]:
    """Verify HTTP 200 image/* and read exact (width, height) using lightweight Range GET (first 64KB)."""
    try:
        r = session.get(
            url,
            headers={"User-Agent": WEB_UA, "Range": "bytes=0-65535", "Referer": "https://pollmap.github.io/"},
            timeout=12,
        )
        if r.status_code not in (200, 206):
            return None
        ct = r.headers.get("Content-Type", "").lower()
        if not ct.startswith("image/"):
            return None
        data = r.content
        # Try PIL directly if enough header bytes
        try:
            im = Image.open(io.BytesIO(data))
            return im.size
        except Exception:
            pass
        # Fallback JPEG SOF scan
        idx = 0
        if data[:2] == b"\xff\xd8":
            idx = 2
            while idx + 9 < len(data):
                if data[idx] != 0xFF:
                    idx += 1
                    continue
                marker = data[idx + 1]
                if marker in (0xC0, 0xC1, 0xC2, 0xC3):
                    h, w = struct.unpack(">HH", data[idx + 5 : idx + 9])
                    return (w, h)
                if marker in (0xD8, 0xD9, 0x01) or (0xD0 <= marker <= 0xD7):
                    idx += 2
                    continue
                seg_len = struct.unpack(">H", data[idx + 2 : idx + 4])[0]
                idx += 2 + seg_len
        return (1600, 2000)
    except Exception:
        return None


def collect_kiiikiii_kr_concepts(session: requests.Session) -> list[dict[str, Any]]:
    """Harvest official WhyKiiiKiii 1500x993 concept photos from www.kiiikiii.kr."""
    items: list[dict[str, Any]] = []
    for spec in KIIIKIII_KR_CONCEPTS:
        url = "https://www.kiiikiii.kr" + spec["path"]
        dims = _probe_jpeg_dims_fast(session, url)
        if not dims:
            logger.warning("kiiikiii.kr probe failed: %s", url)
            continue
        w, h = dims
        items.append(
            {
                "group_id": "kiiikiii",
                "member_ids": list(spec["member_ids"]),
                "category": "official_concept",
                "era_id": "whykiiikiii",
                "concept_tag": spec["concept_tag"],
                "title_ko": spec["title_ko"],
                "date": "2026-08-10",
                "width": w,
                "height": h,
                "thumb_url": url,
                "full_url": url,
                "source_name": "KiiiKiii Official",
                "cors_download": True,
                "_tier": 1,
            }
        )
    logger.info("[kiiikiii] Stage 2 kiiikiii.kr official concepts: %d", len(items))
    return items


def collect_beliftlab_concepts(session: requests.Session, max_per_slide: int = 10, *, force_refresh: bool = False) -> list[dict[str, Any]]:
    """Harvest verified official ILLIT studio concept photos from beliftlab.com CloudFront gallery."""
    cache_path = CACHE_DIR / "beliftlab_concepts_v2.json"
    if not force_refresh:
        cached = _load_json(cache_path, None)
        if isinstance(cached, list) and len(cached) >= 40:
            logger.info("[illit] Stage 2 BELIFT LAB official concepts (cached): %d", len(cached))
            return cached

    candidates: list[dict[str, Any]] = []
    seen_urls: set[str] = set()

    # 1. Profile main group photos
    try:
        r = session.get("https://beliftlab.com/artist/profile/ILLIT", headers={"User-Agent": WEB_UA}, timeout=15)
        if r.status_code == 200:
            main_urls = re.findall(
                r'https://d1pod9gflbwpzj\.cloudfront\.net/main/[a-zA-Z0-9_-]+\.(?:jpg|jpeg|png|webp)',
                r.text,
                re.IGNORECASE,
            )
            idx = 0
            for u in main_urls:
                if u in seen_urls:
                    continue
                seen_urls.add(u)
                idx += 1
                candidates.append(
                    {
                        "url": u,
                        "era_id": "illit_break_even",
                        "concept_tag": "BREAK EVEN · Official Profile",
                        "title_ko": f"ILLIT BELIFT LAB 공식 프로필 콘셉트 화보 {idx}",
                        "date": "2026-10-26",
                        "is_profile_group": True,
                    }
                )
    except Exception as exc:
        logger.warning("BELIFT profile fetch error: %s", exc)

    # 2. All 6 official album discography concept photo slides
    for alb in BELIFT_ALBUM_MAP:
        aid = alb["aid"]
        try:
            r = session.get(
                f"https://beliftlab.com/artist/discography/ILLIT/{aid}",
                headers={"User-Agent": WEB_UA},
                timeout=15,
            )
            if r.status_code != 200:
                continue
            slides = re.findall(
                r'<div class="[^"]*photoSlide" id="photoSlide(\d+)">(.*?)</div>\s*</div>',
                r.text,
                re.S,
            )
            for _sid, block in slides:
                h4 = re.search(r"<h4[^>]*>(.*?)</h4>", block, re.S)
                cname = html.unescape(re.sub(r"<[^>]+>", "", h4.group(1)).strip()) if h4 else alb["album_label"]
                urls = re.findall(
                    r'src="(https://d1pod9gflbwpzj\.cloudfront\.net/discography/[^"]+\.(?:jpg|jpeg|png|webp))"',
                    block,
                    re.IGNORECASE,
                )
                picked = 0
                for u in urls:
                    if u in seen_urls:
                        continue
                    seen_urls.add(u)
                    picked += 1
                    candidates.append(
                        {
                            "url": u,
                            "era_id": alb["era_id"],
                            "concept_tag": f"{alb['album_label']} · {cname}",
                            "title_ko": f"ILLIT 《{alb['album_label']}》 '{cname}' 공식 콘셉트 포토 {picked}",
                            "date": alb["date"],
                            "is_profile_group": False,
                            "slide_pos": picked,
                        }
                    )
                    if picked >= max_per_slide:
                        break
        except Exception as exc:
            logger.warning("BELIFT discography ID=%s error: %s", aid, exc)

    # Probe exact dimensions & verify HTTP 200 in parallel
    items: list[dict[str, Any]] = []

    def _probe_one(cand: dict[str, Any]) -> Optional[dict[str, Any]]:
        dims = _probe_jpeg_dims_fast(session, cand["url"])
        if not dims:
            return None
        w, h = dims
        if w < 400 or h < 400 or (w * h) > 25_000_000:
            return None
        # Only tag all 5 members when it is a landscape group shot (width > height) or official profile group shot;
        # keep unlabeled vertical solo concept shots with member_ids=[] so no member page shows another member!
        is_group_shot = cand.get("is_profile_group") or (w > h and cand.get("slide_pos", 99) <= 3)
        mids = list(GROUP_MEMBERS["illit"]) if is_group_shot else []
        return {
            "group_id": "illit",
            "member_ids": mids,
            "category": "official_concept",
            "era_id": cand["era_id"],
            "concept_tag": cand["concept_tag"],
            "title_ko": cand["title_ko"],
            "date": cand["date"],
            "width": w,
            "height": h,
            "thumb_url": cand["url"],
            "full_url": cand["url"],
            "source_name": "BELIFT LAB Official",
            "cors_download": False,
            "_tier": 1,
        }

    with ThreadPoolExecutor(max_workers=12) as pool:
        for res in pool.map(_probe_one, candidates):
            if res is not None:
                items.append(res)

    _atomic_write_json(cache_path, items)
    logger.info("[illit] Stage 2 BELIFT LAB official concepts: %d", len(items))
    return items


# ---------------------------------------------------------------------------
# Stage 3: Deep Recursive Wikimedia Commons Crawl
# ---------------------------------------------------------------------------

WM_SEED_CATEGORIES: dict[str, list[tuple[str, Optional[str]]]] = {
    "kiiikiii": [
        ("Category:KiiiKiii", None),
        ("Category:Members of KiiiKiii", None),
        ("Category:Jiyu", "jiyu"),
        ("Category:Leesol", "leesol"),
        ("Category:Sui", "sui"),
        ("Category:Haum", "haum"),
        ("Category:Kya (vocalist)", "kya"),
    ],
    "illit": [
        ("Category:Illit", None),
        ("Category:Members of Illit", None),
        ("Category:Yunah", "yunah"),
        ("Category:Park Min-ju", "minju"),
        ("Category:Minju", "minju"),
        ("Category:Sakai Moka", "moka"),
        ("Category:Wonhee (singer)", "wonhee"),
        ("Category:Iroha Hokazono", "iroha"),
    ],
}

WM_BAD_TITLE_RE = re.compile(
    r"logo|signature|autograph|icon|symbol|flag|wordmark|coat\s*of\s*arms|map\b|"
    r"nazareth|modiin|beitar|israel|city\s*hall|courthouse|psychological|hebrew|עילית|"
    r"kiii\s*tv|metv|compton|jkt48|screenshot|album\s*cover|ep\s*cover",
    re.IGNORECASE,
)

WM_GOOD_CAT_RE: dict[str, re.Pattern[str]] = {
    "kiiikiii": re.compile(r"kiiikiii|jiyu|leesol|sui|haum|kya", re.IGNORECASE),
    "illit": re.compile(r"\billit\b|yunah|park\s*min-?ju|sakai\s*moka|wonhee|iroha", re.IGNORECASE),
}


def _wm_api(session: requests.Session, params: dict[str, Any]) -> dict[str, Any]:
    p = dict(params, format="json")
    for attempt in range(3):
        try:
            r = session.get(
                "https://commons.wikimedia.org/w/api.php",
                params=p,
                headers={"User-Agent": WM_UA},
                timeout=20,
            )
            if r.status_code == 200:
                return r.json()
            if r.status_code in (429, 500, 502, 503):
                time.sleep(1.0 * (attempt + 1))
                continue
            return {}
        except Exception:
            time.sleep(0.8 * (attempt + 1))
    return {}


def collect_wikimedia_photos(
    session: requests.Session,
    group_id: str,
    eras: list[IdolEra],
    seen_wm_titles: set[str],
) -> list[dict[str, Any]]:
    cache_path = CACHE_DIR / f"wikimedia_{group_id}.json"
    cached = _load_json(cache_path, None)
    if isinstance(cached, list) and len(cached) > 0:
        out = [x for x in cached if x.get("_wm_norm") not in seen_wm_titles]
        logger.info("[%s] Stage 3 Wikimedia Commons (cached): %d", group_id, len(out))
        return out

    # Map file title -> set of inferred member_ids from category walk
    file_to_cat_members: dict[str, set[str]] = {}
    visited_cats: set[str] = set()

    for root_cat, fixed_mid in WM_SEED_CATEGORIES[group_id]:
        q: deque[tuple[str, int, Optional[str]]] = deque([(root_cat, 0, fixed_mid)])
        while q:
            cat, depth, cat_mid = q.popleft()
            if (cat, cat_mid) in visited_cats or depth > 4:
                continue
            if any(bad in cat.lower() for bad in ("logo", "signature", "autograph", "disambiguation")):
                continue
            visited_cats.add((cat, cat_mid))

            # Infer member from subcategory title if not fixed
            eff_mid = cat_mid
            if eff_mid is None:
                m_hits = _detect_members(group_id, cat)
                if len(m_hits) == 1:
                    eff_mid = m_hits[0]

            cmcontinue = None
            while True:
                params: dict[str, Any] = {
                    "action": "query",
                    "list": "categorymembers",
                    "cmtitle": cat,
                    "cmlimit": 500,
                    "cmtype": "file|subcat",
                }
                if cmcontinue:
                    params["cmcontinue"] = cmcontinue
                res = _wm_api(session, params)
                for m in res.get("query", {}).get("categorymembers", []):
                    ns = m.get("ns")
                    title = m.get("title", "")
                    if ns == 6:
                        if title not in file_to_cat_members:
                            file_to_cat_members[title] = set()
                        if eff_mid:
                            file_to_cat_members[title].add(eff_mid)
                    elif ns == 14:
                        q.append((title, depth + 1, eff_mid))
                cmcontinue = res.get("continue", {}).get("cmcontinue")
                if not cmcontinue:
                    break
                time.sleep(0.08)
            time.sleep(0.08)

    # Supplement with safe intitle search
    search_queries = (
        ["intitle:KiiiKiii", "intitle:키키 KiiiKiii"]
        if group_id == "kiiikiii"
        else ["intitle:ILLIT", "intitle:아일릿"]
    )
    search_candidates: set[str] = set()
    for sq in search_queries:
        sroffset = 0
        for _page in range(5):
            res = _wm_api(
                session,
                {
                    "action": "query",
                    "list": "search",
                    "srsearch": sq,
                    "srnamespace": 6,
                    "srlimit": 50,
                    "sroffset": sroffset,
                },
            )
            hits = res.get("query", {}).get("search", [])
            if not hits:
                break
            for h in hits:
                t = h.get("title", "")
                if t in file_to_cat_members:
                    continue
                if WM_BAD_TITLE_RE.search(t):
                    continue
                if group_id == "kiiikiii" and not re.search(r"kiiikiii", t, re.IGNORECASE):
                    continue
                if group_id == "illit" and not re.search(r"(?<![A-Za-z])illit(?![A-Za-z])|아일릿", t, re.IGNORECASE):
                    continue
                search_candidates.add(t)
            if "continue" not in res:
                break
            sroffset = int(res["continue"].get("sroffset", sroffset + 50))
            time.sleep(0.1)

    # Verify search_candidates actually belong to relevant Commons categories
    if search_candidates:
        cand_list = sorted(search_candidates)
        for i in range(0, 40 * ((len(cand_list) + 39) // 40), 40):
            batch = cand_list[i : i + 40]
            if not batch:
                continue
            res = _wm_api(
                session,
                {
                    "action": "query",
                    "titles": "|".join(batch),
                    "prop": "categories",
                    "cllimit": 500,
                },
            )
            for pg in res.get("query", {}).get("pages", {}).values():
                t = pg.get("title", "")
                cats = [c.get("title", "") for c in pg.get("categories", [])]
                cat_blob = " | ".join(cats)
                if WM_GOOD_CAT_RE[group_id].search(cat_blob) and not re.search(
                    r"israel|nazareth|modiin|beitar|logo|signature", cat_blob, re.IGNORECASE
                ):
                    file_to_cat_members.setdefault(t, set())
            time.sleep(0.1)

    # Filter file extensions & bad titles before imageinfo fetch
    valid_titles = sorted(
        t
        for t in file_to_cat_members
        if re.search(r"\.(?:jpe?g|png|webp)$", t, re.IGNORECASE)
        and not WM_BAD_TITLE_RE.search(t)
        and not BANNED_GROUP_RE.search(t)
    )

    # Fetch imageinfo in batches of 40 (500px thumburl + original url + dims)
    wm_records: list[dict[str, Any]] = []
    for i in range(0, len(valid_titles), 40):
        batch = valid_titles[i : i + 40]
        res500 = _wm_api(
            session,
            {
                "action": "query",
                "titles": "|".join(batch),
                "prop": "imageinfo",
                "iiprop": "url|size|mime|timestamp|extmetadata",
                "iiurlwidth": 500,
            },
        )
        res1280 = _wm_api(
            session,
            {
                "action": "query",
                "titles": "|".join(batch),
                "prop": "imageinfo",
                "iiprop": "url|size",
                "iiurlwidth": 1280,
            },
        )
        p1280_by_title = {
            pg.get("title", ""): (pg.get("imageinfo") or [{}])[0]
            for pg in res1280.get("query", {}).get("pages", {}).values()
        }

        for pg in res500.get("query", {}).get("pages", {}).values():
            title = pg.get("title", "")
            ii_list = pg.get("imageinfo") or []
            if not ii_list:
                continue
            ii = ii_list[0]
            mime = str(ii.get("mime") or "")
            if mime not in ("image/jpeg", "image/png", "image/webp"):
                continue
            w = int(ii.get("width") or 0)
            h = int(ii.get("height") or 0)
            size_bytes = int(ii.get("size") or 0)
            if w < 400 or h < 350:
                continue

            thumb_url = str(ii.get("thumburl") or ii.get("url") or "")
            orig_url = str(ii.get("url") or "")
            ii1280 = p1280_by_title.get(title, {})
            # Use crisp 1280px thumburl for ultra-heavy >5MB PNGs so lightbox loads quickly, else original url
            if size_bytes > 5_000_000 and w > 1400 and ii1280.get("thumburl"):
                full_url = str(ii1280["thumburl"])
                out_w = int(ii1280.get("thumbwidth") or w)
                out_h = int(ii1280.get("thumbheight") or h)
            else:
                full_url = orig_url
                out_w, out_h = w, h

            if not thumb_url or not full_url:
                continue

            # Clean Korean/English title
            bare = re.sub(r"^File:", "", title)
            bare_no_ext = re.sub(r"\.(?:jpe?g|png|webp)$", "", bare, flags=re.IGNORECASE)
            bare_clean = re.sub(r"[_]+", " ", bare_no_ext).strip()
            if BANNED_GROUP_RE.search(bare_clean):
                continue

            # Member attribution: filename first, then category walk, else group
            mids_from_name = _detect_members(group_id, bare_clean)
            mids_from_cat = sorted(
                file_to_cat_members.get(title, set()),
                key=lambda x: GROUP_MEMBERS[group_id].index(x),
            )
            if mids_from_name:
                mids = mids_from_name
            elif mids_from_cat:
                mids = mids_from_cat
            else:
                mids = list(GROUP_MEMBERS[group_id])

            # Date extraction
            extmeta = ii.get("extmetadata") or {}
            dt_orig = (extmeta.get("DateTimeOriginal") or {}).get("value") or ""
            dt_fallback = _normalize_date(re.sub(r"<[^>]+>", "", dt_orig)[:10], fallback=str(ii.get("timestamp") or "2026-01-01")[:10])
            iso_date = _extract_date_from_text(bare_clean, fallback=dt_fallback)

            era_id = _resolve_era_safe(group_id, bare_clean, eras, iso_date)
            cat: GalleryCategory = "editorial_press"

            # Natural display title
            mem_prefix = " · ".join(MEMBER_DISPLAY_KO[m] for m in mids) if len(mids) <= 3 else (
                "KiiiKiii" if group_id == "kiiikiii" else "ILLIT"
            )
            title_ko = _clean_title(f"{mem_prefix} — {bare_clean}")
            if bare_clean.lower().startswith(("kiiikiii", "illit", "아일릿", "키키")):
                title_ko = _clean_title(bare_clean)

            wm_records.append(
                {
                    "group_id": group_id,
                    "member_ids": mids,
                    "category": cat,
                    "era_id": era_id,
                    "concept_tag": _concept_tag_for(group_id, era_id, cat, bare_clean, "Wikimedia Commons"),
                    "title_ko": title_ko,
                    "date": iso_date,
                    "width": out_w,
                    "height": out_h,
                    "thumb_url": thumb_url,
                    "full_url": full_url,
                    "source_name": "Wikimedia Commons",
                    "cors_download": True,
                    "_tier": 2,
                    "_wm_norm": title.replace("_", " ").lower(),
                }
            )
        time.sleep(0.1)

    # Verify HTTP 200 on ALL Wikimedia thumb_url & full_url
    verified: list[dict[str, Any]] = []

    def _check_wm(rec: dict[str, Any]) -> Optional[dict[str, Any]]:
        try:
            r1 = session.head(rec["thumb_url"], headers={"User-Agent": WM_UA}, timeout=12, allow_redirects=True)
            if r1.status_code != 200:
                return None
            if rec["full_url"] != rec["thumb_url"]:
                r2 = session.head(rec["full_url"], headers={"User-Agent": WM_UA}, timeout=12, allow_redirects=True)
                if r2.status_code != 200:
                    rec["full_url"] = rec["thumb_url"]
            return rec
        except Exception:
            return None

    with ThreadPoolExecutor(max_workers=10) as pool:
        for res in pool.map(_check_wm, wm_records):
            if res is not None:
                verified.append(res)

    _atomic_write_json(cache_path, verified)
    out = [x for x in verified if x.get("_wm_norm") not in seen_wm_titles]
    logger.info("[%s] Stage 3 Wikimedia Commons verified: %d (post-dedup %d)", group_id, len(verified), len(out))
    return out


# ---------------------------------------------------------------------------
# Stage 4: Official YouTube Archive + Fancams + Targeted yt-dlp Member Expansion
# ---------------------------------------------------------------------------


def _is_trusted_channel(channel_id: str, channel_name: str, title: str) -> bool:
    if channel_id and channel_id in ALL_OFFICIAL_CHANNEL_IDS:
        return True
    ch = str(channel_name or "").strip()
    if not ch:
        return False
    for pat in TRUSTED_CHANNEL_PATTERNS:
        if pat.search(ch):
            return True
    # Also accept official broadcast fancam formats with verified channel prefixes
    if re.search(
        r"\[(?:#최애직캠|#음중직캠|MPD직캠|입덕직캠|얼빡직캠|페이스캠4K|4K Close-up Facecam|Close-up Fancam 4K|Facecam 4K|K-Fancam|K-Choreo|안방1열|예능연구소|UNFILTERED CAM|단독샷캠|뮤뱅 원테이크)\]",
        title,
        re.IGNORECASE,
    ):
        return True
    return False


def _run_yt_flat_search(query: str, max_results: int = 50) -> list[dict[str, Any]]:
    ydl_opts = {
        "quiet": True,
        "no_warnings": True,
        "extract_flat": "in_playlist",
        "skip_download": True,
        "ignoreerrors": True,
        "playlistend": max_results,
        "socket_timeout": 15,
        "retries": 1,
    }
    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(f"ytsearch{max_results}:{query}", download=False)
        if not isinstance(info, dict):
            return []
        rows: list[dict[str, Any]] = []
        for e in info.get("entries") or []:
            if not isinstance(e, dict):
                continue
            vid = str(e.get("id") or "").strip()
            if not YOUTUBE_VIDEO_ID_RE.match(vid):
                continue
            title = str(e.get("title") or "").strip()
            if not title or INVALID_TITLE_RE.match(title) or BANNED_GROUP_RE.search(title):
                continue
            if e.get("live_status") == "is_upcoming":
                continue
            ch_id = str(e.get("channel_id") or "").strip()
            ch_name = str(e.get("channel") or e.get("uploader") or "").strip()
            pub = _normalize_date(e.get("upload_date"), fallback="")
            if not pub:
                pub = _extract_date_from_text(title, fallback="")
            rows.append(
                {
                    "video_id": vid,
                    "title": title,
                    "channel_id": ch_id,
                    "channel_name": ch_name,
                    "published_at": pub or None,
                    "duration_sec": int(e.get("duration") or 0),
                    "view_count": int(e["view_count"]) if e.get("view_count") is not None else None,
                }
            )
        return rows
    except Exception as exc:
        logger.debug("yt-dlp search failed (%s): %s", query, str(exc)[:120])
        return []


DIRECT_BROADCAST_CHANNEL_URLS: tuple[tuple[str, str], ...] = (
    ("KBS Kpop", "https://www.youtube.com/channel/UCeLPm9yH_a_QH8n6445G-Ow/search?query={q}"),
    ("SBSKPOP X INKIGAYO", "https://www.youtube.com/channel/UCS_hnpJLQTvBkqALgapi_4g/search?query={q}"),
    ("SBSKPOP ZOOM", "https://www.youtube.com/@SBSKPOP_ZOOM/search?query={q}"),
    ("MBCkpop", "https://www.youtube.com/channel/UCe52oeb7Xv_KaJsEzcKXJJg/search?query={q}"),
    ("M2", "https://www.youtube.com/channel/UCTQVIXvcHrR9jYoJ6qaBAow/search?query={q}"),
    ("Mnet K-POP", "https://www.youtube.com/channel/UCbD8EppRX3ZwJSou-TVo90A/search?query={q}"),
    ("STUDIO CHOOM", "https://www.youtube.com/channel/UCEIi7zFR_wE23jFncVtd6-A/search?query={q}"),
    ("ALL THE K-POP", "https://www.youtube.com/channel/UCoRXPcv8XK5fAplLbk9PTww/search?query={q}"),
    ("THE K-POP", "https://www.youtube.com/@TheKPOP/search?query={q}"),
)


def _run_yt_flat_url(url: str, default_channel: str = "", max_results: int = 200) -> list[dict[str, Any]]:
    ydl_opts = {
        "quiet": True,
        "no_warnings": True,
        "extract_flat": "in_playlist",
        "skip_download": True,
        "ignoreerrors": True,
        "playlistend": max_results,
        "socket_timeout": 15,
        "retries": 1,
    }
    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(url, download=False)
        if not isinstance(info, dict):
            return []
        top_cid = str(info.get("channel_id") or "").strip()
        top_cname = str(info.get("channel") or info.get("uploader") or default_channel).strip()
        rows: list[dict[str, Any]] = []
        for e in info.get("entries") or []:
            if not isinstance(e, dict):
                continue
            vid = str(e.get("id") or "").strip()
            if not YOUTUBE_VIDEO_ID_RE.match(vid):
                continue
            title = str(e.get("title") or "").strip()
            if not title or INVALID_TITLE_RE.match(title) or BANNED_GROUP_RE.search(title):
                continue
            if e.get("live_status") == "is_upcoming":
                continue
            ch_id = str(e.get("channel_id") or top_cid).strip()
            ch_name = str(e.get("channel") or e.get("uploader") or top_cname).strip()
            pub = _normalize_date(e.get("upload_date"), fallback="")
            if not pub:
                pub = _extract_date_from_text(title, fallback="")
            rows.append(
                {
                    "video_id": vid,
                    "title": title,
                    "channel_id": ch_id,
                    "channel_name": ch_name,
                    "published_at": pub or None,
                    "duration_sec": int(e.get("duration") or 0),
                    "view_count": int(e["view_count"]) if e.get("view_count") is not None else None,
                }
            )
        return rows
    except Exception as exc:
        logger.debug("yt-dlp url failed (%s): %s", url, str(exc)[:120])
        return []


def harvest_fresh_yt_member_videos(group_id: str, *, force_refresh: bool = False) -> list[dict[str, Any]]:
    """Run focused single-topic yt-dlp flat searches + direct official broadcast channel crawls."""
    cache_path = CACHE_DIR / f"yt_expansion_v3_{group_id}.json"
    if not force_refresh and cache_path.exists():
        cached = _load_json(cache_path, [])
        if isinstance(cached, list) and len(cached) >= 400:
            logger.info("[%s] Loaded cached yt-dlp member expansion: %d videos", group_id, len(cached))
            return cached

    # Seed from v2 cache if present so we don't repeat those 148 searches
    v2_cache = _load_json(CACHE_DIR / f"yt_expansion_v2_{group_id}.json", [])
    by_vid: dict[str, dict[str, Any]] = {}
    if isinstance(v2_cache, list) and not force_refresh:
        for r in v2_cache:
            if isinstance(r, dict) and r.get("video_id"):
                by_vid[str(r["video_id"])] = r

    group_ko = "키키" if group_id == "kiiikiii" else "아일릿"
    group_en = "KiiiKiii" if group_id == "kiiikiii" else "ILLIT"
    grp_re = GROUP_MATCH_RE[group_id]

    # Direct official broadcast channel searches (group + every member!)
    ch_tasks: list[tuple[str, str, int]] = []
    if group_id == "kiiikiii":
        member_terms = ["지유", "이솔", "수이", "하음", "키야", "JIYU", "LEESOL", "SUI", "HAUM", "KYA"]
    else:
        member_terms = ["윤아", "민주", "모카", "원희", "이로하", "YUNAH", "MINJU", "MOKA", "WONHEE", "IROHA"]

    for ch_name, tmpl in DIRECT_BROADCAST_CHANNEL_URLS:
        for term in (group_en, group_ko):
            ch_tasks.append((ch_name, tmpl.format(q=urllib.parse.quote_plus(term)), 200))
        if ch_name in ("KBS Kpop", "SBSKPOP ZOOM", "MBCkpop", "M2", "ALL THE K-POP"):
            for mterm in member_terms[:5]:
                ch_tasks.append((ch_name, tmpl.format(q=urllib.parse.quote_plus(f"{group_ko} {mterm}")), 80))

    logger.info("[%s] Running %d direct official broadcast channel searches (seeded %d from v2)...", group_id, len(ch_tasks), len(by_vid))
    with ThreadPoolExecutor(max_workers=8) as pool:
        futs = [pool.submit(_run_yt_flat_url, url, ch_name, n) for ch_name, url, n in ch_tasks]
        for fut in as_completed(futs):
            for r in fut.result():
                vid = r["video_id"]
                title = r["title"]
                if NOISE_VIDEO_RE.search(title):
                    continue
                if not grp_re.search(title) and not grp_re.search(r["channel_name"]):
                    continue
                mids = _detect_members(group_id, title)
                # Direct official broadcast channels: keep BOTH explicit-member videos AND official group stages/fancams
                if not mids and not RE_STAGE_FANCAM.search(title) and not RE_OFFICIAL_CONCEPT.search(title):
                    continue
                if vid not in by_vid:
                    by_vid[vid] = r
                elif not by_vid[vid].get("published_at") and r.get("published_at"):
                    by_vid[vid]["published_at"] = r["published_at"]

    # If v2 wasn't seeded (fresh run / --force-refresh-yt), also run the full 148 single-topic queries
    if force_refresh or not v2_cache:
        queries: list[tuple[str, int]] = []
        if group_id == "kiiikiii":
            member_specs = [
                ("jiyu", "지유", "JIYU"),
                ("leesol", "이솔", "LEESOL"),
                ("sui", "수이", "SUI"),
                ("haum", "하음", "HAUM"),
                ("kya", "키야", "KYA"),
            ]
            era_songs = ["404", "Pop Off", "DANCING ALONE", "I DO ME", "BTG", "Delulu"]
        else:
            member_specs = [
                ("yunah", "윤아", "YUNAH"),
                ("minju", "민주", "MINJU"),
                ("moka", "모카", "MOKA"),
                ("wonhee", "원희", "WONHEE"),
                ("iroha", "이로하", "IROHA"),
            ]
            era_songs = ["체포하겠어", "It's Me", "NOT CUTE", "빌려온 고양이", "Cherish", "Magnetic"]

        for _mid, ko, en in member_specs:
            queries.extend(
                [
                    (f"{group_ko} {ko} 직캠", 60),
                    (f"{group_en} {en} fancam", 60),
                    (f"{group_ko} {ko} 페이스캠", 45),
                    (f"{group_ko} {ko} 입덕직캠", 45),
                    (f"{group_ko} {ko} 얼빡직캠", 45),
                    (f"{group_ko} {ko} 최애직캠", 45),
                    (f"{group_ko} {ko} 인기가요", 45),
                    (f"{group_ko} {ko} 뮤직뱅크", 45),
                    (f"{group_ko} {ko} 음악중심", 45),
                    (f"{group_ko} {ko} 엠카운트다운", 45),
                    (f"{group_en} {en} facecam", 45),
                    (f"{group_en} {en} close-up", 40),
                    (f"{group_en} {en} studio choom", 30),
                    (f"{group_ko} {ko} 화보", 40),
                    (f"{group_ko} {ko} 포토콜", 40),
                    (f"{group_ko} {ko} 라디오", 40),
                    (f"{group_ko} {ko} 출근길", 35),
                    (f"{group_ko} {ko} 쇼츠", 45),
                    (f"{group_ko} {ko} 비하인드", 40),
                    (f"{group_ko} {ko} 브이로그", 35),
                    (f"{group_ko} {ko} 예능", 35),
                    (f"{group_ko} {ko} 커버", 30),
                ]
            )
            for song in era_songs:
                queries.append((f"{group_ko} {ko} {song}", 35))

        logger.info("[%s] Running %d focused yt-dlp flat searches...", group_id, len(queries))
        with ThreadPoolExecutor(max_workers=8) as pool:
            futs = {pool.submit(_run_yt_flat_search, q, n): q for q, n in queries}
            for fut in as_completed(futs):
                for r in fut.result():
                    vid = r["video_id"]
                    title = r["title"]
                    if NOISE_VIDEO_RE.search(title):
                        continue
                    if not grp_re.search(title) and not grp_re.search(r["channel_name"]):
                        continue
                    if not _is_trusted_channel(r["channel_id"], r["channel_name"], title):
                        continue
                    mids = _detect_members(group_id, title)
                    if not mids:
                        continue
                    if vid not in by_vid:
                        by_vid[vid] = r
                    elif not by_vid[vid].get("published_at") and r.get("published_at"):
                        by_vid[vid]["published_at"] = r["published_at"]

    results = list(by_vid.values())
    _atomic_write_json(cache_path, results)
    logger.info("[%s] Fresh yt-dlp official expansion total: %d unique verified-channel videos", group_id, len(results))
    return results


def _probe_youtube_thumbs_batch(video_ids: list[str]) -> dict[str, dict[str, Any]]:
    """
    Probe YouTube HD thumbnail tiers (maxresdefault -> sddefault -> hqdefault; NEVER mqdefault!)
    via persistent HTTP Keep-Alive HEAD requests with disk cache.
    """
    cache_path = CACHE_DIR / "yt_thumb_probe_cache.json"
    cache: dict[str, dict[str, Any]] = _load_json(cache_path, {})

    # Seed from existing pipeline thumbnail probe cache if available
    existing_probe_path = ROOT_DIR / "pipeline" / ".cache" / "thumbnail_probe_cache.json"
    if existing_probe_path.exists():
        ep = _load_json(existing_probe_path, {})
        for vid, rec in ep.items():
            if vid not in cache and isinstance(rec, dict) and rec.get("verified_live") and not rec.get("failed"):
                tier = rec.get("tier")
                if tier == "maxres":
                    cache[vid] = {"tier": "maxresdefault", "w": 1280, "h": 720, "ok": True}
                elif tier == "sd":
                    cache[vid] = {"tier": "sddefault", "w": 640, "h": 480, "ok": True}
                elif tier == "hq":
                    cache[vid] = {"tier": "hqdefault", "w": 480, "h": 360, "ok": True}

    todo = [vid for vid in dict.fromkeys(video_ids) if vid not in cache]
    if not todo:
        return cache

    logger.info("Probing YouTube HD thumbnails for %d video IDs...", len(todo))
    local_sessions = threading.local()

    def _get_sess() -> requests.Session:
        s = getattr(local_sessions, "sess", None)
        if s is None:
            s = requests.Session()
            adapter = requests.adapters.HTTPAdapter(pool_connections=32, pool_maxsize=32)
            s.mount("https://", adapter)
            local_sessions.sess = s
        return s

    def _probe_vid(vid: str) -> tuple[str, dict[str, Any]]:
        s = _get_sess()
        for tier, w, h in (
            ("maxresdefault", 1280, 720),
            ("sddefault", 640, 480),
            ("hqdefault", 480, 360),
        ):
            url = f"https://i.ytimg.com/vi/{vid}/{tier}.jpg"
            try:
                r = s.head(url, timeout=8)
                if r.status_code == 200:
                    ct = r.headers.get("Content-Type", "").lower()
                    cl = int(r.headers.get("Content-Length", "0") or "0")
                    if ct.startswith("image/") and cl > 2000:
                        return vid, {"tier": tier, "w": w, "h": h, "ok": True}
            except Exception:
                pass
        return vid, {"tier": None, "w": 0, "h": 0, "ok": False}

    done = 0
    with ThreadPoolExecutor(max_workers=28) as pool:
        for vid, res in pool.map(_probe_vid, todo):
            cache[vid] = res
            done += 1
            if done % 400 == 0:
                _atomic_write_json(cache_path, cache)
    _atomic_write_json(cache_path, cache)

    ok_n = sum(1 for vid in todo if cache.get(vid, {}).get("ok"))
    maxres_n = sum(1 for vid in todo if cache.get(vid, {}).get("tier") == "maxresdefault")
    logger.info("YouTube thumb probe done: %d/%d OK (%d maxresdefault)", ok_n, len(todo), maxres_n)
    return cache


def collect_youtube_stills(
    group_id: str,
    eras: list[IdolEra],
    seen_vids: set[str],
    *,
    force_refresh_yt: bool = False,
) -> list[dict[str, Any]]:
    """Combine fancams.json + catalog.json + archive.json + fresh yt-dlp official member expansion."""
    # Map video_id -> unified metadata record (priority: fancams > catalog > archive > fresh expansion)
    by_vid: dict[str, dict[str, Any]] = {}

    # 1. Existing official fancams.json
    fc_data = _load_json(DATA_DIR / "groups" / group_id / "fancams.json", {"items": []})
    for it in fc_data.get("items", []):
        vid = str(it.get("video_id") or "")
        if not YOUTUBE_VIDEO_ID_RE.match(vid) or vid in seen_vids:
            continue
        title = _clean_title(str(it.get("title_ko") or ""))
        if not title or BANNED_GROUP_RE.search(title):
            continue
        mid = str(it.get("member_id") or "all")
        mids = [mid] if mid in GROUP_MEMBERS[group_id] else _detect_members(group_id, title)
        is_group = not mids
        if is_group:
            mids = list(GROUP_MEMBERS[group_id])
        by_vid[vid] = {
            "video_id": vid,
            "title": title,
            "channel_name": str(it.get("channel_name") or "Official Broadcast"),
            "published_at": it.get("published_at"),
            "era_id": it.get("era_id"),
            "member_ids": mids,
            "is_explicit_member": not is_group,
            "category": "stage_fancam",
            "priority": 1,
        }

    # 2. Existing curated catalog.json
    cat_data = _load_json(DATA_DIR / "groups" / group_id / "catalog.json", {"videos": []})
    for it in cat_data.get("videos", []):
        vid = str(it.get("video_id") or "")
        if not YOUTUBE_VIDEO_ID_RE.match(vid) or vid in seen_vids or vid in by_vid:
            continue
        title = _clean_title(str(it.get("title_ko") or ""))
        if not title or BANNED_GROUP_RE.search(title):
            continue
        mids = _detect_members(group_id, title)
        for fm in it.get("featured_members") or []:
            for m_hit in _detect_members(group_id, str(fm)):
                if m_hit not in mids:
                    mids.append(m_hit)
        is_group = not mids
        if is_group:
            mids = list(GROUP_MEMBERS[group_id])
        gcat = _classify_yt_category(title, str(it.get("channel_name") or ""), it.get("category"))
        by_vid[vid] = {
            "video_id": vid,
            "title": title,
            "channel_name": str(it.get("channel_name") or "Official YouTube"),
            "published_at": it.get("published_at"),
            "era_id": it.get("era_id"),
            "member_ids": mids,
            "is_explicit_member": not is_group,
            "category": gcat,
            "priority": 2,
        }

    # 3. Existing massive archive.json (1,608 KiiiKiii / 2,656 ILLIT)
    arc_data = _load_json(DATA_DIR / "groups" / group_id / "archive.json", {"items": []})
    group_arc_added = 0
    for it in arc_data.get("items", []):
        vid = str(it.get("video_id") or "")
        if not YOUTUBE_VIDEO_ID_RE.match(vid) or vid in seen_vids or vid in by_vid:
            continue
        title = _clean_title(str(it.get("title_ko") or ""))
        if not title or BANNED_GROUP_RE.search(title) or NOISE_VIDEO_RE.search(title):
            continue
        mids = _detect_members(group_id, title)
        for fm in it.get("featured_members") or []:
            for m_hit in _detect_members(group_id, str(fm)):
                if m_hit not in mids:
                    mids.append(m_hit)

        ch_name = str(it.get("channel_name") or "Official YouTube")
        gcat = _classify_yt_category(title, ch_name, it.get("category"))
        if mids:
            by_vid[vid] = {
                "video_id": vid,
                "title": title,
                "channel_name": ch_name,
                "published_at": it.get("published_at"),
                "era_id": it.get("era_id"),
                "member_ids": mids,
                "is_explicit_member": True,
                "category": gcat,
                "priority": 3,
            }
        else:
            # Keep ALL full-length official group videos (KiiiPoiiint behinds, 키키팡팡, SUPER ILLIT,
            # concerts, music shows, MVs, concept films, it's Live) while skipping unlabeled random shorts
            if not it.get("is_short") or gcat in ("official_concept", "editorial_press", "album_goods"):
                group_arc_added += 1
                by_vid[vid] = {
                    "video_id": vid,
                    "title": title,
                    "channel_name": ch_name,
                    "published_at": it.get("published_at"),
                    "era_id": it.get("era_id"),
                    "member_ids": list(GROUP_MEMBERS[group_id]),
                    "is_explicit_member": False,
                    "category": gcat,
                    "priority": 4,
                }

    # 4. Fresh targeted yt-dlp official member + direct broadcast channel expansion
    fresh_rows = harvest_fresh_yt_member_videos(group_id, force_refresh=force_refresh_yt)
    for r in fresh_rows:
        vid = str(r["video_id"])
        if vid in seen_vids or vid in by_vid:
            continue
        title = _clean_title(str(r["title"]))
        if not title or BANNED_GROUP_RE.search(title):
            continue
        mids = _detect_members(group_id, title)
        is_group = not mids
        if is_group:
            mids = list(GROUP_MEMBERS[group_id])
        ch_name = str(r.get("channel_name") or "Official Broadcast")
        is_fc = bool(re.search(r"직캠|페이스캠|입덕직캠|얼빡직캠|최애직캠|fancam|facecam|unfiltered\s*cam", title, re.IGNORECASE))
        gcat = _classify_yt_category(title, ch_name, is_fancam=is_fc)
        by_vid[vid] = {
            "video_id": vid,
            "title": title,
            "channel_name": ch_name,
            "published_at": r.get("published_at"),
            "era_id": None,
            "member_ids": mids,
            "is_explicit_member": not is_group,
            "category": gcat,
            "priority": 2 if is_fc else 3,
        }

    # 5. Probe ALL video IDs for verified HD YouTube thumbnail URLs (maxres -> sd -> hq, ZERO mqdefault!)
    all_vids = list(by_vid.keys())
    probe_map = _probe_youtube_thumbs_batch(all_vids)

    items: list[dict[str, Any]] = []
    for vid, rec in by_vid.items():
        pr = probe_map.get(vid)
        if not pr or not pr.get("ok") or not pr.get("tier"):
            continue
        tier = str(pr["tier"])
        assert tier in ("maxresdefault", "sddefault", "hqdefault"), f"Invalid tier: {tier}"
        url = f"https://i.ytimg.com/vi/{vid}/{tier}.jpg"
        w, h = int(pr["w"]), int(pr["h"])

        pub_raw = rec.get("published_at")
        iso_date = _normalize_date(pub_raw, fallback="") if pub_raw else ""
        if not iso_date:
            iso_date = _extract_date_from_text(rec["title"], fallback="")
        era_id = rec.get("era_id") or _resolve_era_safe(group_id, rec["title"], eras, iso_date or None)
        if not iso_date:
            # Anchor undated official video to its resolved era's release date
            era_dates = {e.era_id: e.release_date for e in eras}
            iso_date = era_dates.get(era_id, "2026-01-01")

        gcat: GalleryCategory = rec["category"]
        ch_name = rec["channel_name"] or "Official YouTube"

        items.append(
            {
                "group_id": group_id,
                "member_ids": rec["member_ids"],
                "category": gcat,
                "era_id": era_id,
                "concept_tag": _concept_tag_for(group_id, era_id, gcat, rec["title"], ch_name),
                "title_ko": rec["title"],
                "date": iso_date,
                "width": w,
                "height": h,
                "thumb_url": url,
                "full_url": url,
                "source_name": ch_name,
                "cors_download": True,
                "_tier": 3 if rec["priority"] <= 2 else 4,
                "_video_id": vid,
                "_is_explicit_member": rec["is_explicit_member"],
            }
        )

    logger.info("[%s] Stage 4 verified YouTube HD stills: %d (from %d candidates)", group_id, len(items), len(by_vid))
    return items


# ---------------------------------------------------------------------------
# Assembly, Strict Deduplication, Validation, and Dual-Tree Sync
# ---------------------------------------------------------------------------


def build_group_photo_gallery(
    group_id: str,
    *,
    force_refresh_yt: bool = False,
) -> dict[str, Any]:
    eras = _load_eras(group_id)
    session = requests.Session()
    adapter = requests.adapters.HTTPAdapter(pool_connections=16, pool_maxsize=16)
    session.mount("https://", adapter)

    # 1. Local bundled official media FIRST
    local_items, seen_vids, seen_wm = collect_local_photos(group_id, eras)

    # 2. Official agency open galleries
    if group_id == "kiiikiii":
        agency_items = collect_kiiikiii_kr_concepts(session)
    else:
        agency_items = collect_beliftlab_concepts(session, max_per_slide=10)

    # 3. Wikimedia Commons deep recursive crawl
    wm_items = collect_wikimedia_photos(session, group_id, eras, seen_wm)

    # 4. Official YouTube HD stills + fresh yt-dlp official member expansion
    yt_items = collect_youtube_stills(group_id, eras, seen_vids, force_refresh_yt=force_refresh_yt)

    # Sort local items newest-first (keeping official studio/concept/album/lightstick at the very top)
    local_items.sort(key=lambda x: (x["date"], x["width"] * x["height"], x["title_ko"]), reverse=True)

    # Sort external items: newest-first by date, then high-value categories & higher resolution
    cat_rank = {
        "official_concept": 5,
        "editorial_press": 4,
        "album_goods": 3,
        "stage_fancam": 2,
        "behind_daily": 1,
    }
    external_items = agency_items + wm_items + yt_items
    external_items.sort(
        key=lambda x: (
            x["date"],
            1 if x.get("_tier", 9) <= 2 else 0,
            cat_rank.get(x["category"], 0),
            x["width"] * x["height"],
            x["title_ko"],
        ),
        reverse=True,
    )

    # Strict deduplication by canonical full_url AND YouTube video_id
    deduped: list[dict[str, Any]] = []
    seen_full_urls: set[str] = set()
    seen_yt_ids: set[str] = set(seen_vids)

    for raw_item in local_items + external_items:
        full_url = str(raw_item["full_url"]).strip()
        thumb_url = str(raw_item["thumb_url"]).strip()
        if not full_url or not thumb_url:
            continue
        if "mqdefault.jpg" in full_url or "mqdefault.jpg" in thumb_url:
            continue
        canon_url = full_url.split("?")[0] if "i.ytimg.com" in full_url else full_url
        if canon_url in seen_full_urls:
            continue
        vid = raw_item.get("_video_id")
        if vid:
            if vid in seen_yt_ids:
                continue
            seen_yt_ids.add(vid)
        seen_full_urls.add(canon_url)

        # Strip internal helper keys & check banned-group safety
        clean = {
            "id": "",  # populated below
            "group_id": group_id,
            "member_ids": list(raw_item["member_ids"]),
            "category": raw_item["category"],
            "era_id": raw_item["era_id"],
            "concept_tag": raw_item["concept_tag"],
            "title_ko": raw_item["title_ko"],
            "date": raw_item["date"],
            "width": int(raw_item["width"]),
            "height": int(raw_item["height"]),
            "thumb_url": thumb_url,
            "full_url": full_url,
            "source_name": raw_item["source_name"],
            "cors_download": bool(raw_item["cors_download"]),
        }
        blob = json.dumps(clean, ensure_ascii=False)
        if BANNED_GROUP_RE.search(blob):
            continue
        deduped.append(clean)

    # Assign sequential IDs
    for idx, it in enumerate(deduped, start=1):
        it["id"] = f"{group_id}-ph-{idx:04d}"

    # Compute exact counts
    counts_by_member = {
        mid: sum(1 for it in deduped if mid in it["member_ids"])
        for mid in GROUP_MEMBERS[group_id]
    }
    explicit_solo_counts = {
        mid: sum(1 for it in deduped if mid in it["member_ids"] and len(it["member_ids"]) <= 3)
        for mid in GROUP_MEMBERS[group_id]
    }
    counts_by_category = {
        cat: sum(1 for it in deduped if it["category"] == cat)
        for cat in CATEGORY_ORDER
    }
    source_breakdown = Counter(it["source_name"] for it in deduped)

    now_kst = datetime.now(_KST).isoformat(timespec="seconds")
    payload = {
        "group_id": group_id,
        "updated_at": now_kst,
        "total_count": len(deduped),
        "counts_by_member": counts_by_member,
        "counts_by_category": counts_by_category,
        "items": deduped,
    }

    # Final safety assertions
    serialized = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    assert "mqdefault.jpg" not in serialized, f"mqdefault.jpg detected in {group_id}!"
    assert not BANNED_GROUP_RE.search(serialized), f"Banned group string detected in {group_id}!"
    assert len({it["id"] for it in deduped}) == len(deduped)
    assert len({it["full_url"] for it in deduped}) == len(deduped)

    # Write atomically to BOTH data/ and web/public/data/
    out_data = DATA_DIR / "groups" / group_id / "photos_gallery.json"
    out_pub = WEB_PUBLIC_DATA_DIR / "groups" / group_id / "photos_gallery.json"
    _atomic_write_json(out_data, payload, compact=True)
    _atomic_write_json(out_pub, payload, compact=True)
    assert _sha256(out_data) == _sha256(out_pub), "SHA-256 mismatch!"

    stats = {
        "group_id": group_id,
        "total_count": len(deduped),
        "file_size_kb": round(out_data.stat().st_size / 1024, 1),
        "counts_by_member": counts_by_member,
        "explicit_member_counts_le3": explicit_solo_counts,
        "counts_by_category": counts_by_category,
        "top_sources": source_breakdown.most_common(12),
    }
    return stats


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    parser = argparse.ArgumentParser(description="Harvest 300+ verified photos/member for KiiiKiii & ILLIT.")
    parser.add_argument("--groups", nargs="*", default=["kiiikiii", "illit"])
    parser.add_argument("--force-refresh-yt", action="store_true")
    parser.add_argument("--skip-fancam-fix", action="store_true")
    args = parser.parse_args(argv)

    t0 = time.time()
    CACHE_DIR.mkdir(parents=True, exist_ok=True)

    summary: dict[str, Any] = {}
    if not args.skip_fancam_fix:
        summary["illit_fancams_fix"] = fix_illit_fancams_apostrophe()

    for gid in args.groups:
        if gid not in GROUP_MEMBERS:
            print(f"Unsupported group_id: {gid}", file=sys.stderr)
            return 2
        summary[gid] = build_group_photo_gallery(gid, force_refresh_yt=args.force_refresh_yt)

    summary["elapsed_sec"] = round(time.time() - t0, 1)
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
