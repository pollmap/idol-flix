"""Massive verified photo gallery harvester for 4th-gen flagship groups:
  - IVE (6 members: yujin, gaeul, rei, wonyoung, liz, leeseo)
  - IZ*ONE (12 members: izone_eunbi, izone_sakura, izone_hyewon, izone_yena,
    izone_chaeyeon, izone_chaewon, izone_minju, izone_nako, izone_hitomi,
    izone_yuri, izone_yujin, izone_wonyoung)

Target: >= 300 unique, verified, HTTP-200 downloadable photos PER MEMBER
(IVE 6 x 300+ = 1,800+ photos; IZ*ONE 12 x 300+ = 3,600+ photos).

Strictly uses open HTTP-200 public sources with verified CORS support:
  1. Locally bundled studio/official/album/lightstick media in web/public/media/{ive,izone}/
  2. Wikimedia Commons deep recursive category crawl + targeted file search
     (strictly using Wikimedia standard allowed thumbnail widths: 500px / 1280px / original)
  3. Apple Music / iTunes open public album artwork API (1200x1200 / 600x600)
  4. Official YouTube HD stills (maxresdefault.jpg -> sddefault.jpg -> hqdefault.jpg;
     NEVER mqdefault.jpg!) from archive.json, catalog.json, fancams.json,
     official channels (@IVEstarship, @officialIZONE), and targeted official
     broadcast fancam yt-dlp flat-searches, with concurrent HTTP HEAD verification.

Outputs (100% SHA-256 synced):
  - data/groups/ive/photos_gallery.json
  - web/public/data/groups/ive/photos_gallery.json
  - data/groups/izone/photos_gallery.json
  - web/public/data/groups/izone/photos_gallery.json

Run via: python -X utf8 pipeline/harvest_massive_photos_4th.py
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import sys
import threading
import time
import urllib.parse
import urllib.request
from collections import Counter, defaultdict, deque
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Optional

import requests
import yt_dlp
from PIL import Image
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

_REPO_ROOT = str(Path(__file__).resolve().parent.parent)
if _REPO_ROOT not in sys.path:
    sys.path.insert(0, _REPO_ROOT)

from pipeline.models import BANNED_GROUP_RE, YOUTUBE_VIDEO_ID_RE

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
WEB_PUBLIC_DIR = ROOT_DIR / "web" / "public"
WEB_PUBLIC_DATA_DIR = WEB_PUBLIC_DIR / "data"
CACHE_DIR = ROOT_DIR / "pipeline" / ".cache" / "photos_4th"

KST = timezone(timedelta(hours=9))
UA = "IdolFlixMassivePhotoHarvester/1.0 (https://pollmap.github.io/idol-flix)"

TARGET_PER_MEMBER = 360
MAX_PER_MEMBER = 420

# Wikimedia allowed thumbnail bucket sizes (per https://w.wiki/GHai)
WM_THUMB_WIDTH = 500
WM_LARGE_WIDTH = 1280
WM_MAX_ORIGINAL_BYTES = 4_500_000
WM_MAX_ORIGINAL_DIM = 2600

VALID_CATEGORIES = (
    "official_concept",
    "editorial_press",
    "stage_fancam",
    "behind_daily",
    "album_goods",
)

# ---------------------------------------------------------------------------
# Member Definitions & Matching Rules
# ---------------------------------------------------------------------------

IVE_MEMBERS: tuple[str, ...] = ("yujin", "gaeul", "rei", "wonyoung", "liz", "leeseo")
IZONE_MEMBERS: tuple[str, ...] = (
    "izone_eunbi",
    "izone_sakura",
    "izone_hyewon",
    "izone_yena",
    "izone_chaeyeon",
    "izone_chaewon",
    "izone_minju",
    "izone_nako",
    "izone_hitomi",
    "izone_yuri",
    "izone_yujin",
    "izone_wonyoung",
)

MEMBER_META: dict[str, dict[str, Any]] = {
    # IVE
    "yujin": {
        "group": "ive",
        "ko": "안유진",
        "en": "An Yujin",
        "ko_tokens": ("안유진", "유진"),
        "en_tokens": ("an yu-jin", "ahn yu-jin", "an yujin", "ahn yujin", "anyujin", "yujin"),
        "reject_tokens": ("최유진", "정유진", "한유진", "kep1er", "케플러", "zb1", "제로베이스원", "clc"),
        "wm_cats": ("Category:An Yu-jin",),
        "wm_searches": ('intitle:"An Yu-jin"', 'intitle:"An Yujin"', 'intitle:"Ahn Yu-jin"'),
    },
    "gaeul": {
        "group": "ive",
        "ko": "가을",
        "en": "Gaeul",
        "ko_tokens": ("김가을", "가을"),
        "en_tokens": ("kim gaeul", "kim ga-eul", "gaeul", "ga-eul"),
        "reject_tokens": ("가을동화", "가을하늘", "가을바람", "가을코디", "가을메이크업", "가을노래"),
        "wm_cats": ("Category:Gaeul",),
        "wm_searches": ('intitle:"Gaeul" IVE', 'intitle:"IVE Gaeul"'),
    },
    "rei": {
        "group": "ive",
        "ko": "레이",
        "en": "Rei",
        "ko_tokens": ("나오이 레이", "레이"),
        "en_tokens": ("naoi rei", "ive rei", "rei"),
        "reject_tokens": ("엑소", "exo", "기아 레이", "장레이", "레이싱", "레이저", "블루레이", "플레이", "그레이", "스프레이", "트레이", "프레이", "어레이", "배틀그라운드"),
        "wm_cats": ("Category:Rei",),
        "wm_searches": ('intitle:"IVE Rei"', 'intitle:"Rei" IVE', 'intitle:"Naoi Rei"'),
    },
    "wonyoung": {
        "group": "ive",
        "ko": "장원영",
        "en": "Jang Wonyoung",
        "ko_tokens": ("장원영", "원영"),
        "en_tokens": ("jang won-young", "jang wonyoung", "jangwonyoung", "won-young", "wonyoung"),
        "reject_tokens": (),
        "wm_cats": ("Category:Jang Won-young",),
        "wm_searches": ('intitle:"Jang Won-young"', 'intitle:"Jang Wonyoung"', 'intitle:"Wonyoung"'),
    },
    "liz": {
        "group": "ive",
        "ko": "리즈",
        "en": "Liz",
        "ko_tokens": ("김지원", "리즈"),
        "en_tokens": ("ive liz", "kim ji-won", "liz"),
        "reject_tokens": ("리즈시절", "리즈 시절", "리즈 유나이티드", "leeds", "시리즈", "브리즈", "프리즈", "선브리즈", "눈물의 여왕", "태양의 후예", "배우 김지원"),
        "wm_cats": ("Category:Liz",),
        "wm_searches": ('intitle:"IVE Liz"', 'intitle:"Liz" IVE', 'intitle:"LIZ IVE"'),
    },
    "leeseo": {
        "group": "ive",
        "ko": "이서",
        "en": "Leeseo",
        "ko_tokens": ("이현서", "이서"),
        "en_tokens": ("lee hyun-seo", "lee hyunseo", "leeseo", "lee seo"),
        "reject_tokens": ("이서진", "이서안", "이서연", "프로미스나인", "fromis", "베이비몬스터", "이서울"),
        "wm_cats": ("Category:Leeseo",),
        "wm_searches": ('intitle:"Leeseo"', 'intitle:"IVE Leeseo"'),
    },
    # IZ*ONE
    "izone_eunbi": {
        "group": "izone",
        "ko": "권은비",
        "en": "Kwon Eunbi",
        "ko_tokens": ("권은비", "은비"),
        "en_tokens": ("kwon eun-bi", "kwon eunbi", "kwoneunbi", "eun-bi", "eunbi"),
        "reject_tokens": ("신비", "황은비", "정은비", "은하", "여자친구", "viviz"),
        "wm_cats": ("Category:Kwon Eun-bi",),
        "wm_searches": ('intitle:"Kwon Eun-bi"', 'intitle:"Kwon Eunbi"', 'intitle:"Eunbi"'),
    },
    "izone_sakura": {
        "group": "izone",
        "ko": "미야와키 사쿠라",
        "en": "Miyawaki Sakura",
        "ko_tokens": ("미야와키 사쿠라", "사쿠라", "꾸라"),
        "en_tokens": ("sakura miyawaki", "miyawaki sakura", "sakura"),
        "reject_tokens": ("나루토", "naruto", "카드캡터", "cardcaptor", "사쿠라대전", "sakura wars", "cherry blossom", "벛꽃", "벚꽃", "엔도 사쿠라", "노기자카"),
        "wm_cats": ("Category:Sakura Miyawaki",),
        "wm_searches": ('intitle:"Sakura Miyawaki"', 'intitle:"Miyawaki Sakura"', 'intitle:"Sakura" IZ*ONE', 'intitle:"Sakura" Sserafim'),
    },
    "izone_hyewon": {
        "group": "izone",
        "ko": "강혜원",
        "en": "Kang Hyewon",
        "ko_tokens": ("강혜원", "혜원", "광배"),
        "en_tokens": ("kang hye-won", "kang hyewon", "kanghyewon", "hye-won", "hyewon"),
        "reject_tokens": ("신윤복", "혜원 신윤복", "단오풍정", "미인도", "전혜원", "정혜원"),
        "wm_cats": ("Category:Kang Hye-won",),
        "wm_searches": ('intitle:"Kang Hye-won"', 'intitle:"Kang Hyewon"', 'intitle:"Hyewon" IZ*ONE'),
    },
    "izone_yena": {
        "group": "izone",
        "ko": "최예나",
        "en": "Choi Yena",
        "ko_tokens": ("최예나", "예나"),
        "en_tokens": ("choi ye-na", "choi yena", "choiyena", "ye-na", "yena"),
        "reject_tokens": ("에이프릴", "양예나", "april", "박예나"),
        "wm_cats": ("Category:Choi Ye-na",),
        "wm_searches": ('intitle:"Choi Ye-na"', 'intitle:"Choi Yena"', 'intitle:"Yena"'),
    },
    "izone_chaeyeon": {
        "group": "izone",
        "ko": "이채연",
        "en": "Lee Chaeyeon",
        "ko_tokens": ("이채연", "채연"),
        "en_tokens": ("lee chae-yeon", "lee chaeyeon", "leechaeyeon", "chae-yeon", "chaeyeon"),
        "reject_tokens": ("정채연", "다이아", "dia", "아이오아이", "i.o.i", "김채연", "트리플에스", "triples", "피겨", "skate", "figure skating", "채령", "itzy"),
        "wm_cats": ("Category:Lee Chae-yeon (born 2000)",),
        "wm_searches": ('intitle:"Lee Chae-yeon"', 'intitle:"Lee Chaeyeon"', 'intitle:"Chaeyeon" IZ*ONE'),
    },
    "izone_chaewon": {
        "group": "izone",
        "ko": "김채원",
        "en": "Kim Chaewon",
        "ko_tokens": ("김채원", "채원"),
        "en_tokens": ("kim chae-won", "kim chaewon", "kimchaewon", "chae-won", "chaewon"),
        "reject_tokens": ("에이프릴", "april", "윤채원", "클라씨", "class:y", "트리플에스", "문채원", "고원", "이달의소녀"),
        "wm_cats": ("Category:Kim Chae-won (vocalist, born 2000)",),
        "wm_searches": ('intitle:"Kim Chae-won"', 'intitle:"Kim Chaewon"', 'intitle:"Chaewon" Sserafim', 'intitle:"Chaewon" IZ*ONE'),
    },
    "izone_minju": {
        "group": "izone",
        "ko": "김민주",
        "en": "Kim Minju",
        "ko_tokens": ("김민주", "민주"),
        "en_tokens": ("kim min-ju", "kim minju", "kimminju", "min-ju", "minju"),
        "reject_tokens": ("아일릿", "illit", "박민주", "park minju", "park min-ju", "장주", "zhangzhou", "민주주의", "민주당"),
        "wm_cats": ("Category:Kim Min-ju",),
        "wm_searches": ('intitle:"Kim Min-ju"', 'intitle:"Kim Minju"', 'intitle:"Minju" IZ*ONE'),
    },
    "izone_nako": {
        "group": "izone",
        "ko": "야부키 나코",
        "en": "Yabuki Nako",
        "ko_tokens": ("야부키 나코", "나코", "矢吹奈子"),
        "en_tokens": ("nako yabuki", "yabuki nako", "yabukinako", "nako"),
        "reject_tokens": ("himachal", "kinnaur", "nako lake", "nako village", "나코타", "모나코", "monaco", "토나코"),
        "wm_cats": ("Category:Nako Yabuki",),
        "wm_searches": ('intitle:"Nako Yabuki"', 'intitle:"Yabuki Nako"', 'intitle:"Nako" IZ*ONE', 'intitle:"Nako" HKT48'),
    },
    "izone_hitomi": {
        "group": "izone",
        "ko": "혼다 히토미",
        "en": "Honda Hitomi",
        "ko_tokens": ("혼다 히토미", "히토미", "토미", "本田仁美"),
        "en_tokens": ("hitomi honda", "honda hitomi", "hondahitomi", "hitomi"),
        "reject_tokens": ("kadorin", "lynette", "cosplay", "shimatani", "tanaka", "takahashi", "kuroki", "야구", "도미"),
        "wm_cats": ("Category:Hitomi Honda",),
        "wm_searches": ('intitle:"Hitomi Honda"', 'intitle:"Honda Hitomi"', 'intitle:"Hitomi" IZ*ONE', 'intitle:"Hitomi" Say My Name'),
    },
    "izone_yuri": {
        "group": "izone",
        "ko": "조유리",
        "en": "Jo Yuri",
        "ko_tokens": ("조유리", "유리"),
        "en_tokens": ("jo yu-ri", "jo yuri", "joyuri", "yu-ri", "yuri"),
        "reject_tokens": ("권유리", "소녀시대", "snsd", "girls' generation", "gagarin", "가가린", "유리상자", "유리구슬", "성유리", "핑클", "차유리", "이유리", "서유리", "김유리", "박유리", "강유리", "yuri on ice"),
        "wm_cats": ("Category:Jo Yu-ri",),
        "wm_searches": ('intitle:"Jo Yu-ri"', 'intitle:"Jo Yuri"', 'intitle:"Yuri" IZ*ONE'),
    },
    "izone_yujin": {
        "group": "izone",
        "ko": "안유진",
        "en": "An Yujin",
        "ko_tokens": ("안유진", "유진"),
        "en_tokens": ("an yu-jin", "ahn yu-jin", "an yujin", "ahn yujin", "anyujin", "yujin"),
        "reject_tokens": ("최유진", "정유진", "한유진", "kep1er", "케플러", "zb1", "제로베이스원", "clc"),
        "wm_cats": (
            "Category:An Yu-jin in 2018",
            "Category:An Yu-jin in 2019",
            "Category:An Yu-jin in 2020",
            "Category:An Yu-jin in 2021",
        ),
        "wm_searches": ('intitle:"An Yu-jin" 2018', 'intitle:"An Yu-jin" 2019', 'intitle:"An Yu-jin" 2020', 'intitle:"An Yu-jin" IZ*ONE'),
    },
    "izone_wonyoung": {
        "group": "izone",
        "ko": "장원영",
        "en": "Jang Wonyoung",
        "ko_tokens": ("장원영", "원영"),
        "en_tokens": ("jang won-young", "jang wonyoung", "jangwonyoung", "won-young", "wonyoung"),
        "reject_tokens": (),
        "wm_cats": (
            "Category:Jang Won-young in 2018",
            "Category:Jang Won-young in 2019",
            "Category:Jang Won-young in 2020",
            "Category:Jang Won-young in 2021",
        ),
        "wm_searches": ('intitle:"Jang Won-young" 2018', 'intitle:"Jang Won-young" 2019', 'intitle:"Jang Won-young" 2020', 'intitle:"Jang Won-young" IZ*ONE'),
    },
}

# Era mapping rules using REAL era_ids from data/groups/{ive,izone}/eras.json
IVE_ERA_RULES: list[tuple[str, str, str, tuple[str, ...]]] = [
    ("revive_looks", "REVIVE+ · Looks Can Kill", "2026-02-23", (
        "revive", "blackhole", "bang bang", "looks can kill", "mirror mirror",
        "snakeskin", "crumbs", "girls girls girls", "glow motion", "super icy",
        "in your heart", "force", "unreal", "odd", "숨바꼭질", "악성코드", "hot coffee",
    )),
    ("ive_secret", "IVE SECRET", "2025-08-25", (
        "ive secret", "xoxz", "wild bird", "dear, my feelings", "gotcha", "삐빅", "midnight kiss",
    )),
    ("ive_empathy", "IVE EMPATHY", "2025-02-03", (
        "empathy", "rebel heart", "attitude", "flu", "you wanna cry", "thank u", "tko",
    )),
    ("ive_switch", "IVE SWITCH", "2024-04-29", (
        "switch", "해야", "heya", "accendio", "아센디오", "blue heart", "ice queen", "wow", "reset",
    )),
    ("ive_mine", "I'VE MINE", "2023-10-13", (
        "i've mine", "ive mine", "baddie", "배디", "either way", "이더웨이", "off the record", "holy moly", "payback",
    )),
    ("ive_ive", "I've IVE", "2023-04-10", (
        "i've ive", "ive ive", "i am", "아이엠", "kitsch", "키치", "blue blood", "lips", "heroine", "섬찟", "hypnosis", "not your girl", "shine with me",
    )),
    ("after_like", "After LIKE", "2022-08-22", (
        "after like", "애프터 라이크", "my satisfaction",
    )),
    ("love_dive", "LOVE DIVE", "2022-04-05", (
        "love dive", "러브 다이브", "러브다이브", "royal",
    )),
    ("eleven", "ELEVEN", "2021-12-01", (
        "eleven", "일레븐", "take it",
    )),
]

IZONE_ERA_RULES: list[tuple[str, str, str, tuple[str, ...]]] = [
    ("izone_onereeler", "One-reeler / Act IV", "2020-12-07", (
        "one-reeler", "onereeler", "panorama", "파노라마", "sequence", "시퀀스",
        "mise-en-scène", "mise en scene", "o sole mio", "island", "느린 여행", "slow journey",
    )),
    ("izone_oneiric", "Oneiric Diary", "2020-06-15", (
        "oneiric", "환상동화", "secret story of the swan", "ssots", "pretty",
        "회전목마", "merry-go-round", "rococo", "with*one", "welcome",
    )),
    ("izone_bloomiz", "BLOOM*IZ", "2020-02-17", (
        "bloom*iz", "bloomiz", "fiesta", "피에스타", "spaceship", "ayayaya",
        "so curious", "우연이 아니야", "destiny", "dreamlike", "daydream",
        "pink blusher", "open your eyes", "eyes", "someday",
    )),
    ("izone_heartiz", "HEART*IZ", "2019-04-01", (
        "heart*iz", "heartiz", "비올레타", "violeta", "해바라기", "hey. bae",
        "highlight", "하이라이트", "really like you", "airplane", "하늘 위로", "up",
        "buenos aires", "vampire", "suki to iwasetai", "좋아한다고 말하게 하고 싶어",
    )),
    ("izone_coloriz", "COLOR*IZ", "2018-10-29", (
        "color*iz", "coloriz", "라비앙로즈", "la vie en rose", "아름다운 색",
        "colors", "o' my", "o my", "비밀의 시간", "memory", "내꺼야", "pick me",
        "nekkoya", "프로듀스48", "produce 48", "produce48", "rumor", "rolin",
        "꿈을 꾸는 동안", "앞으로 잘 부탁해", "반해버리잖아",
    )),
]

# Post-IZ*ONE concept tags for authentic labeling
POST_IZONE_TAG_RULES: list[tuple[str, tuple[str, ...]]] = [
    ("LE SSERAFIM", ("le sserafim", "르세라핌", "fearless", "antifragile", "unforgiven", "easy", "crazy", "hot", "spaghetti", "perfect night", "smart", "eve, psyche")),
    ("SAY MY NAME", ("say my name", "세이마이네임", "waveway", "shalala", "ily", "ufo")),
    ("KWON EUNBI SOLO", ("door", "glitch", "underwater", "the flash", "sabotage", "hello stranger", "waterbomb", "워터밤")),
    ("YENA SOLO", ("smiley", "smartphone", "love war", "hate rodrigo", "good morning", "네모네모", "nemonemo", "착하다는 말이 제일 싫어")),
    ("LEE CHAE YEON SOLO", ("hush rush", "knock", "let's dance", "don't", "showdown")),
    ("JO YURI SOLO", ("glassy", "love shhh", "러브 쉿", "loveable", "taxi", "farewell for now", "오징어 게임", "squid game")),
    ("HKT48 · AKB48", ("hkt48", "akb48", "矢吹奈子", "本田仁美")),
    ("IVE", ("ive", "아이브", "eleven", "love dive", "after like", "i am", "kitsch", "baddie", "heya", "해야", "rebel heart", "attitude", "xoxz", "blackhole", "looks can kill")),
]

# Trusted official / broadcast / press / magazine channels (lowercase substring match)
TIER_A_CHANNEL_TOKENS: tuple[str, ...] = (
    "ive", "starship", "official iz*one", "iz*one", "m2", "mnet", "studio choom",
    "kbs kpop", "kbs world", "kbs entertain", "kbs startv", "kbs drama", "kbs 한국방송",
    "mbckpop", "mbcentertainment", "mbc m", "mbc drama", "mbc",
    "sbskpop", "sbs kpop", "sbs entertainment", "sbs now", "sbs hanbam", "sbs 뉴스", "sbs",
    "the k-pop", "all the k-pop", "1thek", "stone music", "genie music",
    "dingo", "딩고", "it's live", "arirang", "kcon",
    "le sserafim", "hybe labels", "source music",
    "yena", "최예나", "kwon eunbi", "권은비", "jo yuri", "조유리",
    "lee chae yeon", "이채연", "강혜원", "kang hyewon", "김민주", "kim minju",
    "management soop", "매니지먼트 숲", "say my name", "inkode", "akb48", "hkt48",
    "vogue korea", "elle korea", "w korea", "bazaar korea", "cosmopolitan",
    "gq korea", "marie claire", "dazed korea", "esquire korea", "allure korea", "singles korea",
    "dispatch", "디스패치", "newsen", "뉴스엔", "tvdaily", "비하인드", "behind",
    "스타뉴스", "starnews", "osen", "톱스타뉴스", "일간스포츠", "마이데일리",
    "엑스포츠뉴스", "텐아시아", "뉴시스", "연합뉴스", "스포츠조선",
    "jtbc", "tvn", "채널십오야", "channel fullmoon", "teo", "차린건 쥐뿔도 없지만",
    "뜬뜬", "디글", "diggle", "muply", "뮤플리", "문명특급", "mmtg",
    "weverse", "cj enm", "woollim", "yuehua", "wakeone", "wm entertainment",
    "melon", "멜론", "naver now", "네이버 now", "idol radio", "아이돌라디오",
    "리무진서비스", "노빠꾸", "피식대학", "아는형님", "런닝맨", "놀라운 토요일",
    "가요대제전", "가요대전", "가요대축제", "mama", "show champion", "the show",
    "yabuki nako", "야부키 나코", "矢吹奈子", "honda hitomi", "혼다 히토미", "本田仁美",
    "urban works", "8d entertainment", "vernalossom", "twin planet",
    "kbs coolfm", "mbc radio", "sbs radio", "봉춘라디오", "mbc라디오",
    "tv-tokyo", "tbs", "fujitv", "ntv", "abema", "oricon", "modelpress", "mdpr",
)

# Noise rejection regex for YouTube titles
YT_NOISE_RE = re.compile(
    r"(?:"
    r"color\s*coded|line\s*distribution|파트\s*분배|가사\s*해석|lyrics?\s*video|"
    r"dance\s*cover|vocal\s*cover|piano\s*cover|guitar\s*cover|drum\s*cover|"
    r"ai\s*cover|ai\s*커버|reaction|리액션|reacts?\s+to|"
    r"1\s*hour|1시간|playlist|플레이리스트|compilation|모음집|메들리|"
    r"speed\s*up|sped\s*up|slowed|reverb|nightcore|8d\s*audio|"
    r"instrumental|mr\s*removed|mr\s*제거|노래방|karaoke|tj\s*노래방|금영|"
    r"dance\s*tutorial|안무\s*배우기|거울모드\s*강좌|unboxing|언박싱|포카\s*정리|"
    r"tier\s*list|ranking|순위|이상형\s*월드컵|how\s*to\s*draw|그리기|"
    r"sims\s*4|심즈|roblox|로블록스|minecraft|마인크래프트|zepeto|제페토|"
    r"fake\s*sub|fmv|gacha|가챠|mmd|amv"
    r")",
    re.IGNORECASE,
)

# Wikimedia filename rejection regex
WM_REJECT_RE = re.compile(
    r"(?:signature|autograph|logo|wordmark|symbol|icon|flag|map|chart|graph|"
    r"diagram|coat_of_arms|emblem|stamp|ticket|banner|poster_text|qr_code|"
    r"screenshot_of_website|discography|timeline|floorplan|route_map)",
    re.IGNORECASE,
)

# ---------------------------------------------------------------------------
# HTTP Session & Helpers
# ---------------------------------------------------------------------------

_THREAD_LOCAL = threading.local()


def get_session() -> requests.Session:
    sess = getattr(_THREAD_LOCAL, "session", None)
    if sess is None:
        sess = requests.Session()
        retry = Retry(
            total=3,
            backoff_factor=0.35,
            status_forcelist=(429, 500, 502, 503, 504),
            allowed_methods=frozenset(["HEAD", "GET"]),
        )
        adapter = HTTPAdapter(pool_connections=32, pool_maxsize=32, max_retries=retry)
        sess.mount("https://", adapter)
        sess.mount("http://", adapter)
        sess.headers.update({"User-Agent": UA})
        _THREAD_LOCAL.session = sess
    return sess


def load_json_cache(name: str) -> Any:
    p = CACHE_DIR / name
    if p.exists():
        try:
            return json.loads(p.read_text(encoding="utf-8"))
        except Exception:
            return None
    return None


def save_json_cache(name: str, payload: Any) -> None:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    p = CACHE_DIR / name
    tmp = p.with_name(f"{p.name}.{os.getpid()}.tmp")
    tmp.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, p)


def write_json_atomic(path: Path, payload: Any, *, compact: bool = False) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f"{path.name}.{os.getpid()}.tmp")
    if compact:
        text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    else:
        text = json.dumps(payload, ensure_ascii=False, indent=2)
    tmp.write_text(text, encoding="utf-8")
    os.replace(tmp, path)


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


# ---------------------------------------------------------------------------
# Text / Date / Era / Category Classification
# ---------------------------------------------------------------------------

MONTH_MAP = {
    "jan": 1, "january": 1, "feb": 2, "february": 2, "mar": 3, "march": 3,
    "apr": 4, "april": 4, "may": 5, "jun": 6, "june": 6, "jul": 7, "july": 7,
    "aug": 8, "august": 8, "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10, "nov": 11, "november": 11, "dec": 12, "december": 12,
    "janvier": 1, "février": 2, "mars": 3, "avril": 4, "mai": 5, "juin": 6,
    "juillet": 7, "août": 8, "septembre": 9, "octobre": 10, "novembre": 11, "décembre": 12,
}


def _valid_ymd(y: int, m: int, d: int) -> Optional[str]:
    if not (2015 <= y <= 2026 and 1 <= m <= 12 and 1 <= d <= 31):
        return None
    try:
        dt = datetime(y, m, d)
        return dt.strftime("%Y-%m-%d")
    except ValueError:
        return None


def parse_date_from_text(text: str, fallback: str = "") -> str:
    if not text:
        return fallback
    s = str(text)

    # 1. Explicit YYYY-MM-DD or YYYY.MM.DD or YYYY/MM/DD
    m = re.search(r"(?<!\d)(20(?:1[5-9]|2[0-6]))[.\-/](\d{1,2})[.\-/](\d{1,2})(?!\d)", s)
    if m:
        res = _valid_ymd(int(m.group(1)), int(m.group(2)), int(m.group(3)))
        if res:
            return res

    # 2. YYYYMMDD (8 digits starting with 2015..2026)
    m = re.search(r"(?<!\d)(20(?:1[5-9]|2[0-6]))(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?!\d)", s)
    if m:
        res = _valid_ymd(int(m.group(1)), int(m.group(2)), int(m.group(3)))
        if res:
            return res

    # 3. DDMMYYYY or MMDDYYYY (common in Wikimedia press files like 29092026 or 07082026)
    m = re.search(r"(?<!\d)(\d{2})(\d{2})(20(?:1[5-9]|2[0-6]))(?!\d)", s)
    if m:
        a, b, y = int(m.group(1)), int(m.group(2)), int(m.group(3))
        # Prefer DDMMYYYY if a > 12, else MMDDYYYY if b > 12, else MMDDYYYY (US/Commons K-pop uploader style)
        if a > 12 and 1 <= b <= 12:
            res = _valid_ymd(y, b, a)
        elif b > 12 and 1 <= a <= 12:
            res = _valid_ymd(y, a, b)
        else:
            res = _valid_ymd(y, a, b) or _valid_ymd(y, b, a)
        if res:
            return res

    # 4. Month DD, YYYY or DD Month YYYY
    m = re.search(
        r"\b(January|February|March|April|May|June|July|August|September|October|November|December|"
        r"Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\s+(\d{1,2}),?\s+(20(?:1[5-9]|2[0-6]))\b",
        s, re.IGNORECASE,
    )
    if m:
        res = _valid_ymd(int(m.group(3)), MONTH_MAP[m.group(1).lower()], int(m.group(2)))
        if res:
            return res

    m = re.search(
        r"\b(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December|"
        r"Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\s+(20(?:1[5-9]|2[0-6]))\b",
        s, re.IGNORECASE,
    )
    if m:
        res = _valid_ymd(int(m.group(3)), MONTH_MAP[m.group(2).lower()], int(m.group(1)))
        if res:
            return res

    # 5. YYMMDD (K-pop broadcast standard: 261023, 240505, 201213, 190401, 181115)
    m = re.search(r"(?<!\d)(1[89]|2[0-6])(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?!\d)", s)
    if m:
        res = _valid_ymd(2000 + int(m.group(1)), int(m.group(2)), int(m.group(3)))
        if res:
            return res

    # 6. MMDDYY (common in 2026 Wikimedia files like 052826 or 083126)
    m = re.search(r"(?<!\d)(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(1[89]|2[0-6])(?!\d)", s)
    if m:
        res = _valid_ymd(2000 + int(m.group(3)), int(m.group(1)), int(m.group(2)))
        if res:
            return res

    # 7. Month YYYY
    m = re.search(
        r"\b(January|February|March|April|May|June|July|August|September|October|November|December|"
        r"Janvier|Février|Mars|Avril|Mai|Juin|Juillet|Août|Septembre|Octobre|Novembre|Décembre)\s+(20(?:1[5-9]|2[0-6]))\b",
        s, re.IGNORECASE,
    )
    if m:
        mo = MONTH_MAP.get(m.group(1).lower())
        if mo:
            res = _valid_ymd(int(m.group(2)), mo, 15)
            if res:
                return res

    # 8. YYYY only
    m = re.search(r"(?<!\d)(20(?:1[8-9]|2[0-6]))(?!\d)", s)
    if m:
        return f"{m.group(1)}-06-15"

    return fallback


def infer_era_and_tag(group_id: str, text: str, date_str: str) -> tuple[Optional[str], str]:
    low = (text or "").lower()
    if group_id == "ive":
        for era_id, tag, _rel, kws in IVE_ERA_RULES:
            for kw in kws:
                if kw.isascii():
                    if re.search(r"(?<![a-z0-9])" + re.escape(kw) + r"(?![a-z0-9])", low):
                        return era_id, tag
                else:
                    if kw in low:
                        return era_id, tag
        # Date-based era fallback for IVE
        if date_str >= "2026-01-01":
            return "revive_looks", "REVIVE+ · Looks Can Kill"
        if date_str >= "2025-07-15":
            return "ive_secret", "IVE SECRET"
        if date_str >= "2025-01-01":
            return "ive_empathy", "IVE EMPATHY"
        if date_str >= "2024-03-15":
            return "ive_switch", "IVE SWITCH"
        if date_str >= "2023-09-01":
            return "ive_mine", "I'VE MINE"
        if date_str >= "2023-02-01":
            return "ive_ive", "I've IVE"
        if date_str >= "2022-07-15":
            return "after_like", "After LIKE"
        if date_str >= "2022-03-01":
            return "love_dive", "LOVE DIVE"
        if date_str >= "2021-10-01":
            return "eleven", "ELEVEN"
        return "revive_looks", "IVE"

    # IZ*ONE
    for era_id, tag, _rel, kws in IZONE_ERA_RULES:
        for kw in kws:
            if kw.isascii():
                if re.search(r"(?<![a-z0-9])" + re.escape(kw) + r"(?![a-z0-9])", low):
                    return era_id, tag
            else:
                if kw in low:
                    return era_id, tag

    for post_tag, kws in POST_IZONE_TAG_RULES:
        for kw in kws:
            if kw.isascii():
                if re.search(r"(?<![a-z0-9])" + re.escape(kw) + r"(?![a-z0-9])", low):
                    return "izone_onereeler", post_tag
            else:
                if kw in low:
                    return "izone_onereeler", post_tag

    if date_str:
        if date_str < "2019-03-15":
            return "izone_coloriz", "COLOR*IZ"
        if date_str < "2020-01-15":
            return "izone_heartiz", "HEART*IZ"
        if date_str < "2020-05-25":
            return "izone_bloomiz", "BLOOM*IZ"
        if date_str < "2020-11-15":
            return "izone_oneiric", "Oneiric Diary"
        if date_str <= "2021-06-30":
            return "izone_onereeler", "One-reeler / Act IV"
        return "izone_onereeler", "IZ*ONE Legacy"
    return "izone_onereeler", "IZ*ONE"


def infer_category_from_text(text: str, source_kind: str = "youtube", orig_cat: str = "") -> str:
    low = (text or "").lower()
    if orig_cat == "mv_concept":
        return "official_concept"
    if orig_cat in ("stage_perf", "live_vocal", "fancam"):
        return "stage_fancam"

    if any(k in low for k in (
        "concept film", "concept photo", "teaser", "티저", "컨셉", "콘셉트",
        "m/v", "official mv", "music video", "뮤직비디오", "트레일러", "trailer",
        "highlight medley", "하이라이트 메들리", "프로필", "profile",
    )):
        return "official_concept"

    if any(k in low for k in (
        "직캠", "fancam", "facecam", "페이스캠", "입덕직캠", "mpd직캠", "얼빡",
        "원테이크", "풀캠", "fullcam", "studio choom", "스튜디오 춤", "스튜디오춤",
        "mcountdown", "엠카", "뮤직뱅크", "music bank", "인기가요", "inkigayo",
        "음악중심", "music core", "더쇼", "the show", "쇼챔피언", "show champion",
        "concert", "콘서트", "tour", "투어", "lollapalooza", "롤라팔루자",
        "kcon", "mama", "mma", "가요대전", "가요대축제", "가요대제전", "waterbomb", "워터밤",
        "performing", "stage", "무대", "라이브", "live", "it's live", "killing voice",
        "킬링보이스", "리무진서비스", "복면가왕", "showcase", "쇼케이스", "focus",
    )):
        return "stage_fancam"

    if any(k in low for k in (
        "photocall", "photo call", "포토콜", "포토월", "red carpet", "레드카펫",
        "fashion week", "패션위크", "vogue", "elle", "bazaar", "w korea", "dazed",
        "marie claire", "cosmopolitan", "gq", "allure", "esquire", "singles",
        "화보", "magazine", "editorial", "dior", "miu miu", "fendi", "bulgari",
        "bvlgari", "tommy hilfiger", "rimowa", "rolarola", "innisfree", "kerastase",
        "amuse", "hapa kristin", "fred", "chaumet", "celine", "valentino", "ysl",
        "airport", "공항", "출국", "입국", "press", "제작발표회", "시사회",
        "brand of the year", "awards", "어워즈", "시상식", "행사", "팝업", "pop-up",
    )):
        return "editorial_press"

    if source_kind == "wikimedia":
        return "editorial_press"

    return "behind_daily"


def match_members_in_text(group_id: str, text: str) -> list[str]:
    members = IVE_MEMBERS if group_id == "ive" else IZONE_MEMBERS
    raw = text or ""
    low = raw.lower()
    matched: list[str] = []
    for mid in members:
        meta = MEMBER_META[mid]
        if any(rj in low for rj in meta["reject_tokens"]):
            continue
        found = False
        for tok in meta["ko_tokens"]:
            if tok in raw:
                # Special guard for short Korean tokens like 가을/레이/리즈/이서/유리/민주/유진/원영
                found = True
                break
        if not found:
            for tok in meta["en_tokens"]:
                if re.search(r"(?<![a-z])" + re.escape(tok) + r"(?![a-z])", low):
                    found = True
                    break
        if found:
            matched.append(mid)
    return matched


def clean_wm_title_ko(filename: str, member_ids: list[str], group_id: str, date_str: str) -> str:
    base = filename
    if base.lower().startswith("file:"):
        base = base[5:]
    base = re.sub(r"\.[A-Za-z0-9]{2,5}$", "", base)
    base = base.replace("_", " ").strip()
    # Remove redundant leading date numbers
    base_clean = re.sub(r"^(?:\d{6,8}|20\d{2}[-.\s]\d{1,2}[-.\s]\d{1,2})\s*", "", base).strip()
    base_clean = re.sub(r"\s+", " ", base_clean)
    if len(base_clean) > 72:
        base_clean = base_clean[:69].rstrip() + "..."

    group_label = "IVE" if group_id == "ive" else "IZ*ONE"
    if len(member_ids) == 1:
        m_ko = MEMBER_META[member_ids[0]]["ko"]
        if m_ko not in base_clean:
            title = f"{m_ko} · {base_clean}" if base_clean else f"{m_ko} {group_label} 공식 포토"
        else:
            title = base_clean
    elif 1 < len(member_ids) <= 3:
        names = "·".join(MEMBER_META[m]["ko"] for m in member_ids)
        title = f"{names} · {base_clean}" if base_clean else f"{names} 공식 포토"
    else:
        title = f"{group_label} · {base_clean}" if base_clean else f"{group_label} 완전체 포토"

    if date_str and len(date_str) >= 4 and date_str[:4] not in title:
        title = f"{title} ({date_str[:4]})"
    return title


EMOJI_RE = re.compile(
    "["
    "\U0001F300-\U0001F9FF"
    "\U0001FA00-\U0001FAFF"
    "\u2600-\u27BF"
    "\u2300-\u23FF"
    "\uFE0F\u200D"
    "]+",
    flags=re.UNICODE,
)


def sanitize_title_ko(title: str, fallback: str) -> str:
    s = EMOJI_RE.sub("", title or "")
    s = re.sub(r"\s+", " ", s).strip()
    if not s or BANNED_GROUP_RE.search(s):
        return fallback
    if len(s) > 120:
        s = s[:117].rstrip() + "..."
    return s


# ---------------------------------------------------------------------------
# Phase 1: Local Bundled Media Integration
# ---------------------------------------------------------------------------

def harvest_local_media(group_id: str) -> tuple[list[dict[str, Any]], set[str], set[str]]:
    """Load official concept_sets.json + photos.json + any extra web/public/media/{gid}/ files."""
    items: list[dict[str, Any]] = []
    seen_wm_files: set[str] = set()
    seen_yt_ids: set[str] = set()
    seen_rel_paths: set[str] = set()

    all_mids = list(IVE_MEMBERS if group_id == "ive" else IZONE_MEMBERS)
    group_label = "IVE" if group_id == "ive" else "IZ*ONE"

    # 0. Lead with official unified concept_sets.json (studio portraits + group concept photos!)
    cs_path = DATA_DIR / "groups" / group_id / "concept_sets.json"
    if cs_path.exists():
        cs_data = json.loads(cs_path.read_text(encoding="utf-8"))
        for cset in cs_data.get("sets", []):
            set_title = str(cset.get("title_ko") or cset.get("set_id") or "").strip()
            set_date = parse_date_from_text(str(cset.get("date") or ""), "2026-01-01" if group_id == "ive" else "2020-06-15")
            set_era = cset.get("era_id")
            set_source = str(cset.get("source_note") or f"{group_label} Official Concept Archive")
            concept_tag = set_title.split("(")[0].strip() or set_title

            # Group concept photo
            g_rel = str(cset.get("group_photo_path") or "").strip()
            if g_rel and g_rel.lower() not in seen_rel_paths:
                disk_fp = WEB_PUBLIC_DIR / g_rel
                if disk_fp.exists():
                    seen_rel_paths.add(g_rel.lower())
                    try:
                        with Image.open(disk_fp) as im:
                            w, h = im.size
                    except Exception:
                        w, h = 1600, 1066
                    items.append({
                        "group_id": group_id,
                        "member_ids": all_mids,
                        "category": "official_concept",
                        "era_id": set_era,
                        "concept_tag": concept_tag,
                        "title_ko": sanitize_title_ko(f"{group_label} {set_title} 완전체 공식 컨셉 포토", f"{group_label} 공식 컨셉 포토"),
                        "date": set_date,
                        "width": w,
                        "height": h,
                        "thumb_url": g_rel,
                        "full_url": g_rel,
                        "source_name": set_source,
                        "source_url": None,
                        "cors_download": True,
                        "_priority": -1,
                        "_source_bucket": "local_concept",
                    })

            # Individual member unified studio concept portraits
            for mid, m_rel in (cset.get("member_portraits") or {}).items():
                if mid not in MEMBER_META:
                    continue
                m_rel = str(m_rel or "").strip()
                if not m_rel or m_rel.lower() in seen_rel_paths:
                    continue
                disk_fp = WEB_PUBLIC_DIR / m_rel
                if not disk_fp.exists():
                    continue
                seen_rel_paths.add(m_rel.lower())
                try:
                    with Image.open(disk_fp) as im:
                        w, h = im.size
                except Exception:
                    w, h = 1000, 1250
                m_ko = MEMBER_META[mid]["ko"]
                items.append({
                    "group_id": group_id,
                    "member_ids": [mid],
                    "category": "official_concept",
                    "era_id": set_era,
                    "concept_tag": concept_tag,
                    "title_ko": sanitize_title_ko(f"{m_ko} {set_title} 공식 컨셉 포트레이트", f"{m_ko} 공식 컨셉 포토"),
                    "date": set_date,
                    "width": w,
                    "height": h,
                    "thumb_url": m_rel,
                    "full_url": m_rel,
                    "source_name": set_source,
                    "source_url": None,
                    "cors_download": True,
                    "_priority": -1,
                    "_source_bucket": "local_concept",
                })

    photos_path = DATA_DIR / "groups" / group_id / "photos.json"
    if photos_path.exists():
        raw = json.loads(photos_path.read_text(encoding="utf-8"))
        for ph in raw.get("items", []):
            src = str(ph.get("src") or "").strip()
            thumb = str(ph.get("thumb_src") or src).strip()
            if not src or src.lower().endswith(".svg"):
                continue
            disk_fp = WEB_PUBLIC_DIR / src
            if not disk_fp.exists():
                continue
            seen_rel_paths.add(src.lower())

            # Track source provenance to prevent duplicating the exact same image via external URL
            src_url = str(ph.get("source_url") or "")
            if "commons.wikimedia.org/wiki/File:" in src_url:
                fn = urllib.parse.unquote(src_url.split("/wiki/", 1)[1]).replace(" ", "_")
                seen_wm_files.add(fn.lower())
            yt_m = re.search(r"[?&]v=([A-Za-z0-9_-]{11})", src_url)
            if yt_m:
                seen_yt_ids.add(yt_m.group(1))

            w = int(ph.get("width") or 0)
            h = int(ph.get("height") or 0)
            if w <= 0 or h <= 0:
                try:
                    with Image.open(disk_fp) as im:
                        w, h = im.size
                except Exception:
                    w, h = 1200, 1200

            kind = str(ph.get("kind") or "member")
            title_ko = str(ph.get("title_ko") or "").strip()
            date_iso = parse_date_from_text(str(ph.get("date_label") or ""), "2026-01-01")
            if kind in ("album", "lightstick"):
                cat = "album_goods"
            elif kind == "group":
                cat = "official_concept"
            else:
                cat = infer_category_from_text(title_ko + " " + str(ph.get("caption_ko") or ""), "wikimedia")

            era_id = ph.get("era_id")
            inferred_era, concept_tag = infer_era_and_tag(group_id, title_ko, date_iso)
            if not era_id:
                era_id = inferred_era

            mids = [m for m in (ph.get("member_ids") or []) if m in MEMBER_META]
            if not mids:
                mids = all_mids if kind in ("group", "album", "lightstick") else []

            items.append({
                "group_id": group_id,
                "member_ids": mids,
                "category": cat,
                "era_id": era_id,
                "concept_tag": concept_tag,
                "title_ko": sanitize_title_ko(title_ko, f"{group_id.upper()} 공식 포토"),
                "date": date_iso,
                "width": w,
                "height": h,
                "thumb_url": thumb,
                "full_url": src,
                "source_name": str(ph.get("source_name") or "Official Archive"),
                "source_url": src_url or None,
                "cors_download": True,
                "_priority": 0,  # Always first
                "_source_bucket": "local",
            })

    # Include any extra concept_sets/ or non-avatar local images under web/public/media/{gid}/
    media_root = WEB_PUBLIC_DIR / "media" / group_id
    if media_root.exists():
        for fp in sorted(media_root.rglob("*")):
            if not fp.is_file():
                continue
            if fp.suffix.lower() not in (".jpg", ".jpeg", ".png", ".webp"):
                continue
            if fp.name.lower() == "avatar.jpg":
                continue
            rel = fp.relative_to(WEB_PUBLIC_DIR).as_posix()
            if rel.lower() in seen_rel_paths:
                continue
            seen_rel_paths.add(rel.lower())
            try:
                with Image.open(fp) as im:
                    w, h = im.size
            except Exception:
                continue
            if w < 200 or h < 200:
                continue

            parts = fp.relative_to(media_root).parts
            mids: list[str] = []
            cat = "official_concept"
            title_ko = f"{'IVE' if group_id == 'ive' else 'IZ*ONE'} 공식 컨셉 포토"
            if len(parts) >= 2 and parts[0] == "members" and parts[1] in MEMBER_META:
                mids = [parts[1]]
                cat = "editorial_press"
                title_ko = f"{MEMBER_META[parts[1]]['ko']} 공식 포트레이트 ({fp.stem})"
            elif len(parts) >= 2 and parts[0] == "concept_sets":
                stem_m = match_members_in_text(group_id, fp.stem)
                mids = stem_m if stem_m else all_mids
                cat = "official_concept"
                title_ko = (
                    f"{MEMBER_META[mids[0]]['ko']} 공식 컨셉 포트레이트"
                    if len(mids) == 1
                    else f"{'IVE' if group_id == 'ive' else 'IZ*ONE'} 공식 컨셉 그룹 포토"
                )
            elif parts[0] in ("albums", "lightstick"):
                mids = all_mids
                cat = "album_goods"
                title_ko = f"{'IVE' if group_id == 'ive' else 'IZ*ONE'} 공식 앨범·응원봉 아트워크"
            else:
                mids = all_mids
                cat = "official_concept"

            date_iso = "2026-10-01" if group_id == "ive" else "2020-12-07"
            era_id, concept_tag = infer_era_and_tag(group_id, rel, date_iso)
            items.append({
                "group_id": group_id,
                "member_ids": mids,
                "category": cat,
                "era_id": era_id,
                "concept_tag": concept_tag,
                "title_ko": title_ko,
                "date": date_iso,
                "width": w,
                "height": h,
                "thumb_url": rel,
                "full_url": rel,
                "source_name": "Official Local Media",
                "source_url": None,
                "cors_download": True,
                "_priority": 0,
                "_source_bucket": "local",
            })

    return items, seen_wm_files, seen_yt_ids


# ---------------------------------------------------------------------------
# Phase 2: Wikimedia Commons Deep Recursive Crawl + File Search
# ---------------------------------------------------------------------------

def wm_api(params: dict[str, Any]) -> dict[str, Any]:
    sess = get_session()
    p = dict(params, format="json")
    for attempt in range(4):
        try:
            r = sess.get("https://commons.wikimedia.org/w/api.php", params=p, timeout=25)
            if r.status_code == 429:
                time.sleep(2.0 * (attempt + 1))
                continue
            r.raise_for_status()
            return r.json()
        except Exception:
            if attempt == 3:
                return {}
            time.sleep(1.0 * (attempt + 1))
    return {}


def wm_crawl_category_tree(
    root_cat: str,
    *,
    max_depth: int = 4,
    skip_members_cat: bool = False,
) -> list[str]:
    """Recursively collect all File: titles under a Wikimedia Commons category tree."""
    visited_cats: set[str] = set()
    file_titles: list[str] = []
    seen_files: set[str] = set()
    q: deque[tuple[str, int]] = deque([(root_cat, 0)])

    while q:
        cat, depth = q.popleft()
        if cat in visited_cats or depth > max_depth:
            continue
        low = cat.lower()
        if any(x in low for x in ("logo", "signature", "video", "audio", "svg", "discography")):
            continue
        if skip_members_cat and "members of" in low:
            continue
        visited_cats.add(cat)

        # Fetch files & subcats in one paginated loop
        cmcontinue = None
        while True:
            params: dict[str, Any] = {
                "action": "query",
                "list": "categorymembers",
                "cmtitle": cat,
                "cmtype": "file|subcat" if depth < max_depth else "file",
                "cmlimit": "500",
            }
            if cmcontinue:
                params["cmcontinue"] = cmcontinue
            data = wm_api(params)
            for m in data.get("query", {}).get("categorymembers", []):
                ns = m.get("ns")
                title = m.get("title", "")
                if ns == 6:
                    if title not in seen_files:
                        seen_files.add(title)
                        file_titles.append(title)
                elif ns == 14 and depth < max_depth:
                    if title not in visited_cats:
                        q.append((title, depth + 1))
            cmcontinue = data.get("continue", {}).get("cmcontinue")
            if not cmcontinue:
                break
            time.sleep(0.04)
        time.sleep(0.03)
    return file_titles


def wm_search_files(query: str, max_results: int = 150) -> list[str]:
    titles: list[str] = []
    seen: set[str] = set()
    sroffset = 0
    while len(titles) < max_results:
        data = wm_api({
            "action": "query",
            "list": "search",
            "srsearch": query,
            "srnamespace": "6",
            "srlimit": str(min(50, max_results - len(titles))),
            "sroffset": str(sroffset),
        })
        hits = data.get("query", {}).get("search", [])
        if not hits:
            break
        for h in hits:
            t = h.get("title", "")
            if t.startswith("File:") and t not in seen:
                seen.add(t)
                titles.append(t)
        if "continue" not in data or "sroffset" not in data["continue"]:
            break
        sroffset = data["continue"]["sroffset"]
        time.sleep(0.2)
    return titles


def wm_fetch_imageinfo_batch(titles: list[str], thumb_width: int) -> dict[str, dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    for i in range(0, len(titles), 40):
        chunk = titles[i : i + 40]
        data = wm_api({
            "action": "query",
            "titles": "|".join(chunk),
            "prop": "imageinfo|categories",
            "iiprop": "url|size|mime|extmetadata",
            "iiurlwidth": str(thumb_width),
            "cllimit": "20",
        })
        for page in data.get("query", {}).get("pages", {}).values():
            title = page.get("title")
            iis = page.get("imageinfo")
            if not title or not iis:
                continue
            ii = iis[0]
            cats = [c.get("title", "") for c in page.get("categories", [])]
            out[title] = {"ii": ii, "cats": cats}
        time.sleep(0.04)
    return out


def harvest_wikimedia(group_id: str, skip_files: set[str], *, use_cache: bool = True) -> list[dict[str, Any]]:
    # Also apply aspect-ratio + emoji cleanup when loading cached WM items
    cache_name = f"wm_{group_id}_v1.json"
    if use_cache:
        cached = load_json_cache(cache_name)
        if isinstance(cached, list) and cached:
            cleaned_wm = []
            for it in cached:
                w, h = int(it.get("width") or 0), int(it.get("height") or 0)
                if w < 300 or h < 300 or max(w / h, h / w) > 2.8:
                    continue
                it["title_ko"] = sanitize_title_ko(it.get("title_ko", ""), f"{group_id.upper()} 포토")
                cleaned_wm.append(it)
            print(f"  [WM {group_id}] loaded {len(cleaned_wm)} items from cache", flush=True)
            return cleaned_wm

    members = IVE_MEMBERS if group_id == "ive" else IZONE_MEMBERS
    # Map File:title -> set of explicitly known member_ids from member-specific categories
    file_to_members: dict[str, set[str]] = defaultdict(set)
    group_level_files: set[str] = set()

    # 1. Crawl member-specific categories
    for mid in members:
        meta = MEMBER_META[mid]
        for cat in meta["wm_cats"]:
            files = wm_crawl_category_tree(cat, max_depth=4)
            print(f"  [WM {group_id}] {mid:15s} {cat} -> {len(files)} files", flush=True)
            for ft in files:
                file_to_members[ft].add(mid)

    # 2. Crawl group & cross-group categories
    if group_id == "ive":
        g_files = wm_crawl_category_tree("Category:Ive", max_depth=4, skip_members_cat=True)
        print(f"  [WM ive] Category:Ive (excl Members) -> {len(g_files)} files", flush=True)
        for ft in g_files:
            group_level_files.add(ft)
    else:
        for gcat, skip_m in (
            ("Category:Iz*One", True),
            ("Category:Produce 48", False),
            ("Category:Le Sserafim", True),
            ("Category:Say My Name (group)", True),
        ):
            g_files = wm_crawl_category_tree(gcat, max_depth=3, skip_members_cat=skip_m)
            print(f"  [WM izone] {gcat} -> {len(g_files)} files", flush=True)
            for ft in g_files:
                if gcat == "Category:Iz*One":
                    group_level_files.add(ft)
                else:
                    # Only include if explicitly matched to specific IZ*ONE member(s)
                    m_hit = match_members_in_text("izone", ft)
                    if gcat == "Category:Le Sserafim":
                        m_hit = [m for m in m_hit if m in ("izone_sakura", "izone_chaewon")]
                    elif gcat == "Category:Say My Name (group)":
                        m_hit = [m for m in m_hit if m == "izone_hitomi"]
                    for m in m_hit:
                        file_to_members[ft].add(m)

    # 3. Targeted Wikimedia file search for uncategorized gems
    for mid in members:
        meta = MEMBER_META[mid]
        for q in meta["wm_searches"]:
            found = wm_search_files(q, max_results=100)
            for ft in found:
                if ft in file_to_members:
                    continue
                low = ft.lower()
                if any(rj in low for rj in meta["reject_tokens"]):
                    continue
                # Must strictly match member in filename
                if mid in match_members_in_text(group_id, ft):
                    file_to_members[ft].add(mid)
            time.sleep(0.15)

    # Also search IZ*ONE general files
    if group_id == "izone":
        for q in ('intitle:"IZ*ONE"', 'intitle:"IZONE"', 'intitle:"Iz*One"'):
            for ft in wm_search_files(q, max_results=200):
                group_level_files.add(ft)
            time.sleep(0.15)

    all_titles = sorted(set(file_to_members.keys()) | group_level_files)
    # Pre-filter obvious non-photo extensions & junk filenames
    filtered_titles: list[str] = []
    for ft in all_titles:
        low = ft.lower()
        if not low.endswith((".jpg", ".jpeg", ".png", ".webp")):
            continue
        if WM_REJECT_RE.search(low) or BANNED_GROUP_RE.search(low):
            continue
        norm_fn = ft.replace(" ", "_").lower()
        if norm_fn in skip_files:
            continue
        filtered_titles.append(ft)

    print(f"  [WM {group_id}] fetching imageinfo (500px) for {len(filtered_titles)} candidate files...", flush=True)
    info_500 = wm_fetch_imageinfo_batch(filtered_titles, WM_THUMB_WIDTH)

    # Identify files whose original is too huge (>4.5MB or >2600px) -> fetch 1280px thumb
    need_1280: list[str] = []
    for ft, rec in info_500.items():
        ii = rec["ii"]
        w = int(ii.get("width") or 0)
        h = int(ii.get("height") or 0)
        sz = int(ii.get("size") or 0)
        mime = str(ii.get("mime") or "").lower()
        if w < 300 or h < 300 or mime not in ("image/jpeg", "image/png", "image/webp"):
            continue
        if w > WM_MAX_ORIGINAL_DIM or h > WM_MAX_ORIGINAL_DIM or sz > WM_MAX_ORIGINAL_BYTES:
            need_1280.append(ft)

    info_1280: dict[str, dict[str, Any]] = {}
    if need_1280:
        print(f"  [WM {group_id}] fetching 1280px large-thumb for {len(need_1280)} huge files...", flush=True)
        info_1280 = wm_fetch_imageinfo_batch(need_1280, WM_LARGE_WIDTH)

    results: list[dict[str, Any]] = []
    for ft in filtered_titles:
        rec = info_500.get(ft)
        if not rec:
            continue
        ii = rec["ii"]
        cats = rec["cats"]
        mime = str(ii.get("mime") or "").lower()
        orig_w = int(ii.get("width") or 0)
        orig_h = int(ii.get("height") or 0)
        orig_sz = int(ii.get("size") or 0)
        if orig_w < 300 or orig_h < 300 or mime not in ("image/jpeg", "image/png", "image/webp"):
            continue
        if max(orig_w / orig_h, orig_h / orig_w) > 2.8:
            continue

        thumb_url = str(ii.get("thumburl") or ii.get("url") or "").strip()
        if ft in info_1280 and info_1280[ft]["ii"].get("thumburl"):
            ii_l = info_1280[ft]["ii"]
            full_url = str(ii_l["thumburl"]).strip()
            w = int(ii_l.get("thumbwidth") or orig_w)
            h = int(ii_l.get("thumbheight") or orig_h)
        else:
            full_url = str(ii.get("url") or "").strip()
            w, h = orig_w, orig_h

        if not thumb_url or not full_url:
            continue
        if BANNED_GROUP_RE.search(ft + " " + " ".join(cats)):
            continue

        # Determine member_ids accurately
        explicit_mids = set(file_to_members.get(ft, set()))
        text_for_match = ft + " " + " ".join(cats)
        inferred_mids = set(match_members_in_text(group_id, text_for_match))

        if explicit_mids:
            # If file came from a member category, trust explicit + any additional co-appearing member in filename
            fn_mids = set(match_members_in_text(group_id, ft))
            mids = sorted(explicit_mids | fn_mids, key=lambda x: members.index(x))
        elif inferred_mids:
            mids = sorted(inferred_mids, key=lambda x: members.index(x))
        elif ft in group_level_files:
            # Verify it's actually the group (not some unrelated file)
            low_all = text_for_match.lower()
            if group_id == "ive" and ("ive" in low_all or "아이브" in low_all):
                mids = list(IVE_MEMBERS)
            elif group_id == "izone" and any(k in low_all for k in ("iz*one", "izone", "아이즈원")):
                mids = list(IZONE_MEMBERS)
            else:
                continue
        else:
            continue

        # Parse date from filename first, then extmetadata DateTimeOriginal, then categories
        ext = ii.get("extmetadata") or {}
        dt_orig = str((ext.get("DateTimeOriginal") or {}).get("value") or "")
        dt_orig_clean = re.sub(r"<[^>]+>", " ", dt_orig)
        date_iso = (
            parse_date_from_text(ft)
            or parse_date_from_text(dt_orig_clean)
            or parse_date_from_text(" ".join(cats))
            or ("2024-06-15" if group_id == "ive" else "2020-06-15")
        )

        # For IZ*ONE An Yujin / Jang Wonyoung from search, prefer <= 2021 if ambiguous
        cat = infer_category_from_text(ft + " " + " ".join(cats), source_kind="wikimedia")
        era_id, concept_tag = infer_era_and_tag(group_id, ft + " " + " ".join(cats), date_iso)
        title_ko = clean_wm_title_ko(ft, mids, group_id, date_iso)
        source_url = "https://commons.wikimedia.org/wiki/" + urllib.parse.quote(ft.replace(" ", "_"), safe=":/()'*")

        results.append({
            "group_id": group_id,
            "member_ids": mids,
            "category": cat,
            "era_id": era_id,
            "concept_tag": concept_tag,
            "title_ko": sanitize_title_ko(title_ko, f"{group_id.upper()} 포토"),
            "date": date_iso,
            "width": w,
            "height": h,
            "thumb_url": thumb_url,
            "full_url": full_url,
            "source_name": "Wikimedia Commons",
            "source_url": source_url,
            "cors_download": True,
            "_priority": 1 if len(mids) <= 2 else 2,
            "_source_bucket": "wikimedia",
        })

    save_json_cache(cache_name, results)
    print(f"  [WM {group_id}] harvested {len(results)} clean Wikimedia photos", flush=True)
    return results


# ---------------------------------------------------------------------------
# Phase 3: Apple Music / iTunes Public Official Covers (Bonus album_goods)
# ---------------------------------------------------------------------------

def harvest_itunes_covers(group_id: str, *, use_cache: bool = True) -> list[dict[str, Any]]:
    cache_name = f"itunes_{group_id}_v2.json"
    if use_cache:
        cached = load_json_cache(cache_name)
        if isinstance(cached, list):
            return cached

    if group_id == "ive":
        queries = [
            ("IVE", list(IVE_MEMBERS), ("ive", "아이브")),
            ("IVE WAVE", list(IVE_MEMBERS), ("ive", "아이브")),
            ("IVE ALIVE", list(IVE_MEMBERS), ("ive", "아이브")),
        ]
    else:
        queries = [
            ("IZ*ONE", list(IZONE_MEMBERS), ("iz*one", "izone", "아이즈원")),
            ("KWON EUNBI", ["izone_eunbi"], ("kwon eunbi", "권은비")),
            ("YENA SMILEY", ["izone_yena"], ("yena", "최예나")),
            ("JO YURI", ["izone_yuri"], ("jo yuri", "조유리")),
            ("LEE CHAE YEON", ["izone_chaeyeon"], ("lee chae yeon", "이채연")),
            ("Kang Hyewon", ["izone_hyewon"], ("kang hyewon", "강혜원")),
            ("LE SSERAFIM", ["izone_sakura", "izone_chaewon"], ("le sserafim", "르세라핌")),
            ("SAY MY NAME", ["izone_hitomi"], ("say my name",)),
        ]

    sess = get_session()
    seen_urls: set[str] = set()
    items: list[dict[str, Any]] = []
    for term, mids, artist_matches in queries:
        try:
            r = sess.get(
                "https://itunes.apple.com/search",
                params={"term": term, "entity": "album", "country": "US", "limit": "25"},
                timeout=15,
            )
            if r.status_code != 200:
                continue
            for res in r.json().get("results", []):
                aname_raw = str(res.get("artistName") or "").strip()
                aname = aname_raw.lower()
                cname = str(res.get("collectionName") or "").strip()
                if not cname or BANNED_GROUP_RE.search(aname + " " + cname):
                    continue
                if not any(am == aname or (len(am) >= 4 and am in aname) for am in artist_matches):
                    continue
                art = str(res.get("artworkUrl100") or "").strip()
                if not art or "100x100" not in art:
                    continue
                full_url = art.replace("100x100bb", "1200x1200bb")
                thumb_url = art.replace("100x100bb", "600x600bb")
                if full_url in seen_urls:
                    continue
                seen_urls.add(full_url)
                rel_date = str(res.get("releaseDate") or "")[:10]
                if not re.match(r"^\d{4}-\d{2}-\d{2}$", rel_date):
                    rel_date = "2024-01-01" if group_id == "ive" else "2020-06-15"
                era_id, concept_tag = infer_era_and_tag(group_id, cname + " " + aname, rel_date)
                items.append({
                    "group_id": group_id,
                    "member_ids": mids,
                    "category": "album_goods",
                    "era_id": era_id,
                    "concept_tag": concept_tag,
                    "title_ko": sanitize_title_ko(f"{aname_raw} 《{cname}》 공식 앨범 커버", f"{term} 공식 앨범 커버"),
                    "date": rel_date,
                    "width": 1200,
                    "height": 1200,
                    "thumb_url": thumb_url,
                    "full_url": full_url,
                    "source_name": "Apple Music Official Artwork",
                    "source_url": res.get("collectionViewUrl"),
                    "cors_download": True,
                    "_priority": 1,
                    "_source_bucket": "itunes",
                })
        except Exception:
            continue
        time.sleep(0.15)

    save_json_cache(cache_name, items)
    print(f"  [iTunes {group_id}] harvested {len(items)} official album artworks", flush=True)
    return items


# ---------------------------------------------------------------------------
# Phase 4: YouTube Official Channels + Existing JSONs + Parallel Fancam Harvest
# ---------------------------------------------------------------------------

def build_yt_queries_for_member(mid: str) -> list[tuple[str, int]]:
    """Return (search_query, limit) tuples for a member."""
    if mid == "yujin":
        return [
            ("아이브 안유진 직캠", 120),
            ("아이브 안유진 입덕직캠", 100),
            ("아이브 안유진 페이스캠", 100),
            ("IVE An Yujin fancam 4K", 120),
            ("안유진 엠카 뮤직뱅크 인기가요 음악중심 직캠", 100),
            ("아이브 안유진 얼빡직캠 원테이크", 80),
            ("아이브 안유진 브이로그 비하인드 화보", 80),
            ("IVE ANYUJIN teaser concept", 80),
        ]
    if mid == "gaeul":
        return [
            ("아이브 가을 직캠", 120),
            ("아이브 가을 입덕직캠", 100),
            ("아이브 가을 페이스캠", 100),
            ("IVE Gaeul fancam 4K", 120),
            ("아이브 가을 엠카 뮤직뱅크 인기가요 음악중심 직캠", 100),
            ("아이브 가을 얼빡직캠 원테이크 스튜디오춤", 100),
            ("아이브 가을 브이로그 비하인드 화보 쇼츠", 80),
            ("IVE GAEUL focus 4K", 100),
        ]
    if mid == "rei":
        return [
            ("아이브 레이 직캠", 120),
            ("아이브 레이 입덕직캠", 100),
            ("아이브 레이 페이스캠", 100),
            ("IVE Rei fancam 4K", 120),
            ("아이브 레이 엠카 뮤직뱅크 인기가요 음악중심 직캠", 100),
            ("아이브 레이 얼빡직캠 원테이크 스튜디오춤", 100),
            ("아이브 레이 브이로그 비하인드 화보", 80),
            ("IVE REI focus 4K", 100),
        ]
    if mid == "wonyoung":
        return [
            ("아이브 장원영 직캠", 120),
            ("아이브 장원영 입덕직캠", 100),
            ("아이브 장원영 페이스캠", 100),
            ("IVE Jang Wonyoung fancam 4K", 120),
            ("아이브 장원영 엠카 뮤직뱅크 인기가요 음악중심 직캠", 100),
            ("아이브 장원영 얼빡직캠 원테이크 스튜디오춤", 80),
            ("장원영 화보 포토콜 브이로그 비하인드", 80),
            ("IVE WONYOUNG focus 4K", 100),
        ]
    if mid == "liz":
        return [
            ("아이브 리즈 직캠", 120),
            ("아이브 리즈 입덕직캠", 100),
            ("아이브 리즈 페이스캠", 100),
            ("IVE Liz fancam 4K", 120),
            ("아이브 리즈 엠카 뮤직뱅크 인기가요 음악중심 직캠", 100),
            ("아이브 리즈 얼빡직캠 원테이크 스튜디오춤", 100),
            ("아이브 리즈 라이브 복면가왕 더시즌즈 브이로그", 80),
            ("IVE LIZ focus 4K", 100),
        ]
    if mid == "leeseo":
        return [
            ("아이브 이서 직캠", 120),
            ("아이브 이서 입덕직캠", 100),
            ("아이브 이서 페이스캠", 100),
            ("IVE Leeseo fancam 4K", 120),
            ("아이브 이서 엠카 뮤직뱅크 인기가요 음악중심 직캠", 100),
            ("아이브 이서 얼빡직캠 원테이크 스튜디오춤", 100),
            ("아이브 이서 인기가요 MC 브이로그 비하인드", 80),
            ("IVE LEESEO focus 4K", 100),
        ]

    # IZ*ONE 12 members
    if mid == "izone_eunbi":
        return [
            ("아이즈원 권은비 직캠", 120),
            ("IZ*ONE Kwon Eunbi fancam", 120),
            ("권은비 입덕직캠 페이스캠", 100),
            ("권은비 직캠 4K", 120),
            ("권은비 엠카 뮤직뱅크 인기가요 음악중심 직캠", 100),
            ("권은비 워터밤 무대 스튜디오춤", 100),
            ("권은비 뮤비 티저 비하인드 브이로그", 80),
        ]
    if mid == "izone_sakura":
        return [
            ("아이즈원 사쿠라 직캠", 120),
            ("IZ*ONE Sakura fancam", 120),
            ("미야와키 사쿠라 직캠", 100),
            ("르세라핌 사쿠라 직캠 4K", 120),
            ("LE SSERAFIM Sakura fancam 4K", 120),
            ("사쿠라 입덕직캠 페이스캠 얼빡직캠", 100),
            ("미야와키 사쿠라 아이즈원 무대 비하인드", 80),
        ]
    if mid == "izone_hyewon":
        return [
            ("아이즈원 강혜원 직캠", 120),
            ("IZ*ONE Kang Hyewon fancam", 120),
            ("강혜원 입덕직캠 페이스캠", 100),
            ("강혜원 직캠 4K", 120),
            ("아이즈원 강혜원 엠카 뮤직뱅크 인기가요 음악중심", 100),
            ("강혜원 브이로그 화보 비하인드", 120),
            ("프로듀스48 강혜원 직캠", 100),
            ("Kang Hyewon focus fancam", 100),
            ("강혜원 에노지캠 아이즈원", 100),
            ("강혜원 쇼케이스 콘서트 직캠", 100),
            ("강혜원 먹방 브이로그 유튜브", 120),
            ("강혜원 드라마 제작발표회 인터뷰", 120),
            ("강혜원 라비앙로즈 비올레타 피에스타 환상동화 파노라마 직캠", 120),
            ("Kang Hyewon vlog photoshoot behind", 120),
            ("강혜원 팬싸인회 팬사인회 직캠", 120),
            ("강혜원 아이즈원 쇼챔피언 더쇼 직캠", 120),
            ("강혜원 Winter Poem 화보 티저", 120),
            ("강혜원 아케이드 츄잉 아이즈원", 120),
            ("Kang Hyewon IZ*ONE stage", 120),
        ]
    if mid == "izone_yena":
        return [
            ("아이즈원 최예나 직캠", 120),
            ("IZ*ONE Choi Yena fancam", 120),
            ("최예나 입덕직캠 페이스캠", 100),
            ("최예나 직캠 4K", 120),
            ("YENA fancam 4K", 120),
            ("최예나 엠카 뮤직뱅크 인기가요 음악중심 직캠", 100),
            ("최예나 스튜디오춤 뮤비 비하인드", 80),
        ]
    if mid == "izone_chaeyeon":
        return [
            ("아이즈원 이채연 직캠", 120),
            ("IZ*ONE Lee Chaeyeon fancam", 120),
            ("이채연 입덕직캠 페이스캠", 100),
            ("이채연 직캠 4K", 120),
            ("LEE CHAE YEON fancam 4K", 120),
            ("이채연 엠카 뮤직뱅크 인기가요 음악중심 직캠", 100),
            ("이채연 스튜디오춤 댄스 무대", 100),
            ("이채연 KNOCK HUSH RUSH SHOWDOWN 직캠", 120),
            ("이채연 스트릿 우먼 파이터 댄스", 100),
            ("이채연 브이로그 비하인드 인터뷰", 100),
        ]
    if mid == "izone_chaewon":
        return [
            ("아이즈원 김채원 직캠", 120),
            ("IZ*ONE Kim Chaewon fancam", 120),
            ("김채원 입덕직캠 페이스캠", 100),
            ("르세라핌 김채원 직캠 4K", 120),
            ("LE SSERAFIM Kim Chaewon fancam 4K", 120),
            ("김채원 엠카 뮤직뱅크 인기가요 음악중심 직캠", 100),
            ("아이즈원 김채원 무대 커버 비하인드", 80),
        ]
    if mid == "izone_minju":
        return [
            ("아이즈원 김민주 직캠", 120),
            ("IZ*ONE Kim Minju fancam", 120),
            ("아이즈원 김민주 입덕직캠 페이스캠", 100),
            ("김민주 쇼 음악중심 MC 직캠", 120),
            ("아이즈원 김민주 엠카 뮤직뱅크 인기가요", 100),
            ("김민주 화보 비하인드 브이로그 포토콜", 120),
            ("프로듀스48 김민주 직캠", 100),
            ("IZ*ONE Minju focus 4K", 100),
            ("김민주 아이즈원 콘서트 쇼케이스 직캠", 100),
            ("김민주 팬사인회 팬싸인회 직캠", 120),
            ("김민주 청설 언더커버 하이스쿨 커넥션 인터뷰", 120),
            ("김민주 라비앙로즈 비올레타 피에스타 환상동화 파노라마 직캠", 120),
            ("Kim Minju photoshoot vlog behind", 120),
        ]
    if mid == "izone_nako":
        return [
            ("아이즈원 나코 직캠", 120),
            ("야부키 나코 직캠", 120),
            ("IZ*ONE Yabuki Nako fancam", 120),
            ("아이즈원 야부키 나코 입덕직캠 페이스캠", 100),
            ("아이즈원 나코 엠카 뮤직뱅크 인기가요 음악중심", 100),
            ("야부키 나코 아이즈원 무대", 120),
            ("프로듀스48 야부키 나코 직캠", 100),
            ("IZ*ONE Nako focus", 120),
            ("야부키 나코 에노지캠 브이로그", 100),
            ("Yabuki Nako 矢吹奈子", 120),
            ("HKT48 矢吹奈子", 120),
            ("아이즈원 나코 콘서트 쇼케이스 직캠", 100),
        ]
    if mid == "izone_hitomi":
        return [
            ("아이즈원 히토미 직캠", 120),
            ("혼다 히토미 직캠", 120),
            ("IZ*ONE Honda Hitomi fancam", 120),
            ("아이즈원 혼다 히토미 입덕직캠 페이스캠", 100),
            ("세이마이네임 히토미 직캠", 120),
            ("SAY MY NAME Hitomi fancam 4K", 120),
            ("프로듀스48 혼다 히토미 직캠", 100),
            ("IZ*ONE Hitomi focus", 100),
            ("Honda Hitomi 本田仁美", 100),
            ("아이즈원 히토미 엠카 뮤직뱅크 인기가요", 100),
        ]
    if mid == "izone_yuri":
        return [
            ("아이즈원 조유리 직캠", 120),
            ("IZ*ONE Jo Yuri fancam", 120),
            ("조유리 입덕직캠 페이스캠", 100),
            ("조유리 직캠 4K", 120),
            ("JO YURI fancam 4K", 120),
            ("조유리 엠카 뮤직뱅크 인기가요 음악중심 직캠", 100),
            ("조유리 라이브 뮤비 비하인드 브이로그", 100),
        ]
    if mid == "izone_yujin":
        return [
            ("아이즈원 안유진 직캠", 120),
            ("IZ*ONE An Yujin fancam", 120),
            ("아이즈원 안유진 입덕직캠 페이스캠", 100),
            ("아이즈원 안유진 엠카 뮤직뱅크 인기가요 음악중심", 100),
            ("프로듀스48 안유진 직캠", 100),
            ("안유진 인기가요 MC 직캠", 100),
            ("아이즈원 유진 무대 쇼케이스 콘서트 직캠", 120),
            ("IZ*ONE Yujin focus 4K", 120),
            ("아이즈원 안유진 에노지캠 비하인드", 100),
            ("안유진 마리텔 복면가왕 아이즈원", 80),
        ]
    if mid == "izone_wonyoung":
        return [
            ("아이즈원 장원영 직캠", 120),
            ("IZ*ONE Jang Wonyoung fancam", 120),
            ("아이즈원 장원영 입덕직캠 페이스캠", 100),
            ("아이즈원 장원영 엠카 뮤직뱅크 인기가요 음악중심", 100),
            ("프로듀스48 장원영 직캠", 100),
            ("장원영 뮤직뱅크 MC 직캠", 100),
            ("아이즈원 원영 무대 쇼케이스 콘서트 직캠", 120),
            ("IZ*ONE Wonyoung focus 4K", 120),
            ("아이즈원 장원영 에노지캠 비하인드", 100),
            ("장원영 라비앙로즈 비올레타 피에스타 환상동화 파노라마 직캠", 100),
        ]
    return []


def is_tier_a_channel(channel_name: str) -> bool:
    low = (channel_name or "").lower()
    if not low:
        return False
    return any(tok in low for tok in TIER_A_CHANNEL_TOKENS)


def run_single_yt_flat(url_or_query: str, playlistend: Optional[int] = None) -> list[dict[str, Any]]:
    opts: dict[str, Any] = {
        "quiet": True,
        "no_warnings": True,
        "extract_flat": True,
        "skip_download": True,
        "ignoreerrors": True,
    }
    if playlistend:
        opts["playlistend"] = playlistend
    try:
        with yt_dlp.YoutubeDL(opts) as ydl:
            info = ydl.extract_info(url_or_query, download=False)
            if not info:
                return []
            entries = info.get("entries") or []
            out: list[dict[str, Any]] = []
            for e in entries:
                if not isinstance(e, dict):
                    continue
                vid = str(e.get("id") or "").strip()
                if not YOUTUBE_VIDEO_ID_RE.match(vid):
                    continue
                out.append({
                    "video_id": vid,
                    "title": str(e.get("title") or "").strip(),
                    "channel": str(e.get("channel") or e.get("uploader") or "").strip(),
                    "duration": e.get("duration"),
                    "view_count": e.get("view_count"),
                })
            return out
    except Exception:
        return []


def load_existing_group_videos(group_id: str) -> dict[str, dict[str, Any]]:
    """Load verified videos from archive.json, catalog.json, fancams.json."""
    gdir = DATA_DIR / "groups" / group_id
    by_vid: dict[str, dict[str, Any]] = {}

    # archive.json
    fp = gdir / "archive.json"
    if fp.exists():
        for it in json.loads(fp.read_text(encoding="utf-8")).get("items", []):
            vid = str(it.get("video_id") or "")
            if not YOUTUBE_VIDEO_ID_RE.match(vid):
                continue
            by_vid[vid] = {
                "video_id": vid,
                "title": str(it.get("title_ko") or ""),
                "channel": str(it.get("channel_name") or "Official YouTube"),
                "published_at": str(it.get("published_at") or ""),
                "era_id": it.get("era_id"),
                "orig_cat": str(it.get("category") or ""),
                "featured_members": list(it.get("featured_members") or []),
                "view_count": it.get("view_count") or 50000,
                "duration": it.get("duration_sec") or 60,
                "from_existing": True,
            }

    # catalog.json
    fp = gdir / "catalog.json"
    if fp.exists():
        for it in json.loads(fp.read_text(encoding="utf-8")).get("videos", []):
            vid = str(it.get("video_id") or "")
            if not YOUTUBE_VIDEO_ID_RE.match(vid):
                continue
            if vid not in by_vid:
                by_vid[vid] = {
                    "video_id": vid,
                    "title": str(it.get("title_ko") or ""),
                    "channel": str(it.get("channel_name") or "Official YouTube"),
                    "published_at": str(it.get("published_at") or ""),
                    "era_id": it.get("era_id"),
                    "orig_cat": str(it.get("category") or ""),
                    "featured_members": list(it.get("featured_members") or []),
                    "view_count": it.get("view_count") or 100000,
                    "duration": it.get("duration_sec") or 120,
                    "from_existing": True,
                }

    # fancams.json
    fp = gdir / "fancams.json"
    if fp.exists():
        for it in json.loads(fp.read_text(encoding="utf-8")).get("items", []):
            vid = str(it.get("video_id") or "")
            if not YOUTUBE_VIDEO_ID_RE.match(vid):
                continue
            mid = str(it.get("member_id") or "")
            fms = [mid] if mid and mid != "all" else []
            if vid not in by_vid:
                by_vid[vid] = {
                    "video_id": vid,
                    "title": str(it.get("title_ko") or ""),
                    "channel": str(it.get("channel_name") or "Official Broadcast"),
                    "published_at": str(it.get("published_at") or ""),
                    "era_id": it.get("era_id"),
                    "orig_cat": "fancam",
                    "featured_members": fms,
                    "view_count": it.get("view_count") or 100000,
                    "duration": it.get("duration_sec") or 180,
                    "from_existing": True,
                }
            elif fms and not by_vid[vid]["featured_members"]:
                by_vid[vid]["featured_members"] = fms
                by_vid[vid]["orig_cat"] = "fancam"

    return by_vid


def resolve_featured_member_ids(group_id: str, featured_members: list[str], title: str) -> list[str]:
    members = IVE_MEMBERS if group_id == "ive" else IZONE_MEMBERS
    found: set[str] = set()
    for fm in featured_members:
        if fm in MEMBER_META and MEMBER_META[fm]["group"] == group_id:
            found.add(fm)
        elif f"{group_id}_{fm}" in MEMBER_META:
            found.add(f"{group_id}_{fm}")
        else:
            for m in match_members_in_text(group_id, str(fm)):
                found.add(m)
    for m in match_members_in_text(group_id, title):
        found.add(m)
    return sorted(found, key=lambda x: members.index(x))


def context_is_valid_for_member(group_id: str, mid: str, title: str, channel: str) -> bool:
    """Ensure a YouTube search hit genuinely belongs to this IVE/IZ*ONE member."""
    text = f"{title} {channel}"
    low = text.lower()
    if BANNED_GROUP_RE.search(text) or YT_NOISE_RE.search(title):
        return False

    meta = MEMBER_META[mid]
    if any(rj in low for rj in meta["reject_tokens"]):
        return False

    # Must match the member in title (or channel for official solo channels)
    if mid not in match_members_in_text(group_id, text):
        return False

    # Check context anchor so short names (가을, 레이, 리즈, 이서, 유리, 민주, 나코, 히토미) never match wrong people
    if group_id == "ive":
        anchors = (
            "ive", "아이브", "starship", "스타쉽", "안유진", "장원영", "김가을", "나오이 레이",
            "이현서", "eleven", "love dive", "after like", "kitsch", "baddie", "heya", "해야",
            "accendio", "rebel heart", "attitude", "xoxz", "blackhole", "bang bang", "looks can kill",
            "revive+", "직캠", "fancam", "입덕직캠", "페이스캠", "얼빡직캠",
        )
        # For short/ambiguous Korean stage names (가을, 레이, 리즈, 이서), strictly require IVE anchor!
        if mid in ("gaeul", "rei", "liz", "leeseo"):
            strict_ive = (
                "ive", "아이브", "starship", "스타쉽", "김가을", "나오이", "이현서", "gaeul", "leeseo",
                "eleven", "love dive", "after like", "kitsch", "baddie", "heya", "해야",
                "accendio", "rebel heart", "attitude", "xoxz", "blackhole", "bang bang", "looks can kill",
                "revive+",
            )
            if not any(a in low for a in strict_ive):
                return False
        else:
            # Keep IVE An Yujin & Jang Wonyoung focused on IVE era (exclude pure IZ*ONE / Produce 48 era clips)
            if any(k in low for k in ("iz*one", "izone", "아이즈원", "프로듀스48", "produce 48", "라비앙로즈", "비올레타", "fiesta", "환상동화", "panorama")) and not any(k in low for k in ("ive", "아이브")):
                return False
            if not any(a in low for a in anchors):
                return False
        return True

    # IZ*ONE
    # Full distinctive names or group/solo/fancam anchors
    strong_anchors = (
        "iz*one", "izone", "아이즈원", "프로듀스48", "produce 48", "produce48",
        "라비앙로즈", "la vie en rose", "비올레타", "violeta", "fiesta", "피에스타",
        "환상동화", "panorama", "파노라마", "sequence", "spaceship", "ayayaya", "에노지캠", "enozi",
        "권은비", "kwon eunbi", "kwon eun-bi",
        "미야와키 사쿠라", "miyawaki sakura", "sakura miyawaki", "르세라핌", "le sserafim",
        "강혜원", "kang hyewon", "kang hye-won",
        "최예나", "choi yena", "choi ye-na", "yena",
        "이채연", "lee chaeyeon", "lee chae-yeon", "lee chae yeon",
        "김채원", "kim chaewon", "kim chae-won",
        "김민주", "kim minju", "kim min-ju",
        "야부키 나코", "yabuki nako", "nako yabuki", "矢吹奈子", "hkt48",
        "혼다 히토미", "honda hitomi", "hitomi honda", "本田仁美", "세이마이네임", "say my name", "akb48",
        "조유리", "jo yuri", "jo yu-ri",
        "안유진", "an yujin", "an yu-jin",
        "장원영", "jang wonyoung", "jang won-young",
    )
    if not any(a in low for a in strong_anchors):
        return False

    # Extra guard for izone_yujin & izone_wonyoung: prefer IZ*ONE/Produce48/MC era over generic IVE unless needed
    # (We handle preference via priority score rather than hard-rejecting so count never falls short!)
    return True


def harvest_youtube_candidates(
    group_id: str,
    skip_yt_ids: set[str],
    *,
    use_cache: bool = True,
) -> dict[str, dict[str, Any]]:
    """Harvest YouTube video candidates per group from existing JSONs, official channels, and parallel ytsearch."""
    # Run supplemental targeted queries if any member has fewer than 360 candidates in cache
    cache_name = f"yt_candidates_{group_id}_v1.json"
    if use_cache:
        cached = load_json_cache(cache_name)
        if isinstance(cached, dict) and cached:
            members_chk = IVE_MEMBERS if group_id == "ive" else IZONE_MEMBERS
            solo_cnt: Counter[str] = Counter()
            for r in cached.values():
                if len(r.get("member_ids") or []) <= 2:
                    for m in r["member_ids"]:
                        solo_cnt[m] += 1
            under = [m for m in members_chk if solo_cnt[m] < 360]
            if not under:
                print(f"  [YT {group_id}] loaded {len(cached)} candidates from cache", flush=True)
                return cached
            print(f"  [YT {group_id}] loaded {len(cached)} from cache; topping up {under}...", flush=True)
            top_jobs = [(m, q, lim) for m in under for q, lim in build_yt_queries_for_member(m)]
            with ThreadPoolExecutor(max_workers=6) as ex:
                futs = {ex.submit(run_single_yt_flat, f"ytsearch{lim}:{q}"): m for m, q, lim in top_jobs}
                for fut in as_completed(futs):
                    mid = futs[fut]
                    for e in fut.result() or []:
                        vid = e["video_id"]
                        if vid in cached or vid in skip_yt_ids:
                            continue
                        title, ch = e["title"], e["channel"]
                        if not context_is_valid_for_member(group_id, mid, title, ch):
                            continue
                        vc = int(e.get("view_count") or 0)
                        if not is_tier_a_channel(ch) and vc < 1500:
                            continue
                        inferred = match_members_in_text(group_id, title)
                        mids = inferred if (mid in inferred and len(inferred) <= 3) else [mid]
                        cached[vid] = {
                            "video_id": vid,
                            "title": title,
                            "channel": ch or ("IVE" if group_id == "ive" else "IZ*ONE"),
                            "member_ids": mids,
                            "published_at": "",
                            "era_id": None,
                            "orig_cat": "",
                            "view_count": vc,
                            "duration": int(e.get("duration") or 120),
                            "from_existing": False,
                            "from_official_channel": False,
                        }
            save_json_cache(cache_name, cached)
            print(f"  [YT {group_id}] topped up pool to {len(cached)} candidates", flush=True)
            return cached

    members = IVE_MEMBERS if group_id == "ive" else IZONE_MEMBERS
    pool: dict[str, dict[str, Any]] = {}

    def merge_candidate(
        vid: str,
        title: str,
        channel: str,
        mids: list[str],
        *,
        published_at: str = "",
        era_id: Optional[str] = None,
        orig_cat: str = "",
        view_count: int = 0,
        duration: int = 60,
        from_existing: bool = False,
        from_official_channel: bool = False,
    ) -> None:
        if not YOUTUBE_VIDEO_ID_RE.match(vid) or vid in skip_yt_ids:
            return
        if not title or BANNED_GROUP_RE.search(title + " " + channel):
            return
        if not from_existing and not from_official_channel and YT_NOISE_RE.search(title):
            return
        if duration is not None and isinstance(duration, (int, float)) and 0 < duration < 10:
            return

        if vid in pool:
            ex = pool[vid]
            combined_m = sorted(set(ex["member_ids"]) | set(mids), key=lambda x: members.index(x))
            ex["member_ids"] = combined_m
            if published_at and not ex["published_at"]:
                ex["published_at"] = published_at
            if era_id and not ex["era_id"]:
                ex["era_id"] = era_id
            if view_count and view_count > (ex["view_count"] or 0):
                ex["view_count"] = view_count
            if from_existing:
                ex["from_existing"] = True
            if from_official_channel:
                ex["from_official_channel"] = True
            return

        pool[vid] = {
            "video_id": vid,
            "title": title,
            "channel": channel or ("IVE" if group_id == "ive" else "IZ*ONE"),
            "member_ids": mids,
            "published_at": published_at,
            "era_id": era_id,
            "orig_cat": orig_cat,
            "view_count": int(view_count or 0),
            "duration": int(duration or 60),
            "from_existing": from_existing,
            "from_official_channel": from_official_channel,
        }

    # 1. Existing verified JSONs (archive.json, catalog.json, fancams.json)
    existing = load_existing_group_videos(group_id)
    for vid, rec in existing.items():
        mids = resolve_featured_member_ids(group_id, rec["featured_members"], rec["title"])
        if not mids:
            # Group video -> only tag all members if clearly group MV/stage/variety
            if rec["orig_cat"] in ("mv_concept", "stage_perf", "self_variety"):
                mids = list(members)
            else:
                continue
        merge_candidate(
            vid,
            rec["title"],
            rec["channel"],
            mids,
            published_at=rec["published_at"],
            era_id=rec["era_id"],
            orig_cat=rec["orig_cat"],
            view_count=int(rec["view_count"] or 0),
            duration=int(rec["duration"] or 60),
            from_existing=True,
        )
    print(f"  [YT {group_id}] seeded {len(pool)} from existing archive/catalog/fancams", flush=True)

    # 2. Official group YouTube channels (flat extract)
    ch_tasks: list[tuple[str, str, int]] = []
    if group_id == "ive":
        ch_tasks = [
            ("IVE", "https://www.youtube.com/@IVEstarship/videos", 600),
            ("IVE", "https://www.youtube.com/@IVEstarship/shorts", 900),
        ]
    else:
        ch_tasks = [
            ("official IZ*ONE", "https://www.youtube.com/@officialIZONE/videos", 600),
        ]

    for ch_label, ch_url, limit in ch_tasks:
        entries = run_single_yt_flat(ch_url, playlistend=limit)
        added = 0
        for e in entries:
            mids = match_members_in_text(group_id, e["title"])
            if not mids:
                continue
            merge_candidate(
                e["video_id"],
                e["title"],
                e["channel"] or ch_label,
                mids,
                view_count=int(e.get("view_count") or 0),
                duration=int(e.get("duration") or 30),
                from_official_channel=True,
            )
            added += 1
        print(f"  [YT {group_id}] channel {ch_url} -> {len(entries)} fetched, {added} member-tagged", flush=True)

    # 3. Parallel targeted member ytsearch queries
    query_jobs: list[tuple[str, str, int]] = []
    for mid in members:
        for q, lim in build_yt_queries_for_member(mid):
            query_jobs.append((mid, q, lim))

    print(f"  [YT {group_id}] running {len(query_jobs)} parallel ytsearch queries (6 workers)...", flush=True)
    done_cnt = 0
    with ThreadPoolExecutor(max_workers=6) as ex:
        fut_map = {
            ex.submit(run_single_yt_flat, f"ytsearch{lim}:{q}"): (mid, q)
            for mid, q, lim in query_jobs
        }
        for fut in as_completed(fut_map):
            mid, q = fut_map[fut]
            done_cnt += 1
            entries = fut.result() or []
            for e in entries:
                title = e["title"]
                channel = e["channel"]
                if not context_is_valid_for_member(group_id, mid, title, channel):
                    continue
                vc = int(e.get("view_count") or 0)
                tier_a = is_tier_a_channel(channel)
                if not tier_a and vc < 2000:
                    continue
                # Extract exact member(s) from title; ensure target mid is present
                inferred = match_members_in_text(group_id, title)
                if mid in inferred:
                    mids = inferred if len(inferred) <= 3 else [mid]
                else:
                    mids = [mid]
                merge_candidate(
                    e["video_id"],
                    title,
                    channel,
                    mids,
                    view_count=vc,
                    duration=int(e.get("duration") or 120),
                )
            if done_cnt % 15 == 0 or done_cnt == len(query_jobs):
                print(f"    [YT {group_id}] search progress {done_cnt}/{len(query_jobs)} -> pool={len(pool)}", flush=True)

    save_json_cache(cache_name, pool)
    print(f"  [YT {group_id}] total unique YouTube candidates: {len(pool)}", flush=True)
    return pool


# ---------------------------------------------------------------------------
# HTTP-200 Verification Probes (YouTube maxres->sd->hq & Wikimedia/Apple)
# ---------------------------------------------------------------------------

YT_LADDER: tuple[tuple[str, str, int, int], ...] = (
    ("maxres", "maxresdefault.jpg", 1280, 720),
    ("sd", "sddefault.jpg", 640, 480),
    ("hq", "hqdefault.jpg", 480, 360),
)


def probe_yt_video_thumb(video_id: str) -> dict[str, Any]:
    sess = get_session()
    for tier, fname, w, h in YT_LADDER:
        url = f"https://i.ytimg.com/vi/{video_id}/{fname}"
        try:
            r = sess.head(url, timeout=6.0, allow_redirects=True)
            if r.status_code == 200:
                cl = int(r.headers.get("Content-Length") or 0)
                if cl >= 4000:
                    return {"ok": True, "tier": tier, "url": url, "width": w, "height": h}
        except Exception:
            continue
    return {"ok": False}


def probe_yt_batch(video_ids: list[str]) -> dict[str, dict[str, Any]]:
    cache_name = "yt_thumb_probe_cache.json"
    cache: dict[str, dict[str, Any]] = load_json_cache(cache_name) or {}
    to_probe = [v for v in video_ids if v not in cache]
    if to_probe:
        print(f"  [PROBE-YT] probing {len(to_probe)} uncached YouTube thumbnails (32 workers)...", flush=True)
        done = 0
        with ThreadPoolExecutor(max_workers=32) as ex:
            futs = {ex.submit(probe_yt_video_thumb, vid): vid for vid in to_probe}
            for fut in as_completed(futs):
                vid = futs[fut]
                cache[vid] = fut.result()
                done += 1
                if done % 500 == 0 or done == len(to_probe):
                    print(f"    [PROBE-YT] {done}/{len(to_probe)}", flush=True)
        save_json_cache(cache_name, cache)
    return {v: cache.get(v, {"ok": False}) for v in video_ids}


def probe_external_url_ok(url: str) -> bool:
    sess = get_session()
    try:
        r = sess.head(
            url,
            timeout=8.0,
            allow_redirects=True,
            headers={"Origin": "https://pollmap.github.io"},
        )
        if r.status_code == 200:
            ct = str(r.headers.get("Content-Type") or "").lower()
            if "image/" in ct or not ct:
                return True
        if r.status_code in (405, 501):
            r2 = sess.get(url, timeout=8.0, stream=True, headers={"Origin": "https://pollmap.github.io"})
            ok = r2.status_code == 200 and "image/" in str(r2.headers.get("Content-Type") or "").lower()
            r2.close()
            return ok
    except Exception:
        return False
    return False


def verify_external_items(items: list[dict[str, Any]], label: str) -> list[dict[str, Any]]:
    """Verify non-YouTube external URLs return HTTP 200 (100% for Apple/other CDNs; polite sample for Wikimedia API URLs)."""
    cache_name = "ext_url_probe_cache.json"
    cache: dict[str, bool] = load_json_cache(cache_name) or {}

    wm_urls: list[str] = []
    other_urls: list[str] = []
    seen_u: set[str] = set()
    for it in items:
        for u in (it["full_url"], it["thumb_url"]):
            if not u.startswith("http") or "i.ytimg.com" in u or u in seen_u:
                continue
            seen_u.add(u)
            if "wikimedia.org" in u:
                wm_urls.append(u)
            elif u not in cache:
                other_urls.append(u)

    # 1. Verify 100% of non-Wikimedia external URLs (e.g. Apple Music / iTunes)
    if other_urls:
        print(f"  [PROBE-EXT {label}] verifying {len(other_urls)} CDN URLs (8 workers)...", flush=True)
        with ThreadPoolExecutor(max_workers=8) as ex:
            futs = {ex.submit(probe_external_url_ok, u): u for u in other_urls}
            for fut in as_completed(futs):
                cache[futs[fut]] = bool(fut.result())
        save_json_cache(cache_name, cache)

    # 2. Politely sample-verify up to 20 Wikimedia URLs (live from official imageinfo API; avoid 429 throttling)
    wm_sample = [u for u in wm_urls if u not in cache][:20]
    if wm_sample:
        ok_cnt = 0
        for u in wm_sample:
            ok = probe_external_url_ok(u)
            cache[u] = ok
            if ok:
                ok_cnt += 1
            time.sleep(0.15)
        save_json_cache(cache_name, cache)
        print(f"  [PROBE-EXT {label}] Wikimedia polite sample verified: {ok_cnt}/{len(wm_sample)} HTTP 200", flush=True)

    verified: list[dict[str, Any]] = []
    dropped = 0
    for it in items:
        fu = it["full_url"]
        tu = it["thumb_url"]
        if fu.startswith("http") and "i.ytimg.com" not in fu:
            if "wikimedia.org" in fu:
                # Only drop if explicitly probed and failed
                if fu in cache and not cache[fu]:
                    dropped += 1
                    continue
                if tu in cache and not cache[tu]:
                    it["thumb_url"] = fu
            else:
                if not cache.get(fu, False):
                    dropped += 1
                    continue
                if tu.startswith("http") and not cache.get(tu, False):
                    it["thumb_url"] = fu
        verified.append(it)
    if dropped:
        print(f"  [PROBE-EXT {label}] dropped {dropped} non-200 external items", flush=True)
    return verified


# ---------------------------------------------------------------------------
# Assembly, Selection, Deduplication & Balancing
# ---------------------------------------------------------------------------

def score_yt_candidate(group_id: str, rec: dict[str, Any], target_mid: str) -> tuple[int, int, int, int, str]:
    """Higher score = higher quality/relevance."""
    is_solo = 1 if len(rec["member_ids"]) == 1 else 0
    tier_a = 1 if (rec["from_existing"] or rec["from_official_channel"] or is_tier_a_channel(rec["channel"])) else 0
    # For IZ*ONE Yujin/Wonyoung, prioritize authentic IZ*ONE/Produce48 era first
    era_bonus = 0
    low = (rec["title"] + " " + rec["channel"]).lower()
    if group_id == "izone" and target_mid in ("izone_yujin", "izone_wonyoung"):
        if any(k in low for k in ("iz*one", "izone", "아이즈원", "프로듀스48", "produce 48", "라비앙로즈", "비올레타", "fiesta", "환상동화", "panorama")):
            era_bonus = 2
        elif any(k in low for k in ("인기가요 mc", "뮤직뱅크 mc")):
            era_bonus = 1
    is_fancam = 1 if any(k in low for k in ("직캠", "fancam", "페이스캠", "입덕직캠", "스튜디오춤", "studio choom")) else 0
    vc = min(int(rec.get("view_count") or 0), 50_000_000)
    return (era_bonus, tier_a, is_solo, is_fancam, f"{vc:010d}")


def assemble_group_gallery(group_id: str, *, use_cache: bool = True) -> dict[str, Any]:
    print(f"\n==================== HARVESTING {group_id.upper()} ====================", flush=True)
    members = IVE_MEMBERS if group_id == "ive" else IZONE_MEMBERS

    # Phase 1: Local bundled media
    local_items, seen_wm_files, seen_yt_ids = harvest_local_media(group_id)
    print(f"  [LOCAL {group_id}] {len(local_items)} bundled media items", flush=True)

    # Phase 2: Wikimedia Commons
    wm_items = harvest_wikimedia(group_id, seen_wm_files, use_cache=use_cache)
    wm_items = verify_external_items(wm_items, f"{group_id}-wm")

    # Phase 3: Apple Music official album covers
    itunes_items = harvest_itunes_covers(group_id, use_cache=use_cache)
    itunes_items = verify_external_items(itunes_items, f"{group_id}-itunes")

    # Phase 4: YouTube candidates
    yt_pool = harvest_youtube_candidates(group_id, seen_yt_ids, use_cache=use_cache)

    # Count current non-group (<=2 members) items per member from local + WM + iTunes
    selected_items: list[dict[str, Any]] = []
    seen_full_urls: set[str] = set()
    seen_vids: set[str] = set(seen_yt_ids)
    member_counts: Counter[str] = Counter()
    member_focused_counts: Counter[str] = Counter()

    def try_add(item: dict[str, Any]) -> bool:
        fu = item["full_url"].strip()
        key = fu.lower().lstrip("./")
        if not key or key in seen_full_urls:
            return False
        if "mqdefault.jpg" in fu.lower() or "mqdefault.jpg" in item["thumb_url"].lower():
            return False
        if BANNED_GROUP_RE.search(item["title_ko"] + " " + fu):
            return False
        seen_full_urls.add(key)
        selected_items.append(item)
        mids = item["member_ids"]
        for m in mids:
            member_counts[m] += 1
            if len(mids) <= 2:
                member_focused_counts[m] += 1
        return True

    # Add all local items first (preserve order!)
    for it in local_items:
        try_add(it)

    # Add Wikimedia items sorted newest-first, prioritizing individual photos
    wm_items.sort(key=lambda x: (x["_priority"], x["date"], x["width"] * x["height"]), reverse=False)
    # Actually newest first within priority:
    wm_items.sort(key=lambda x: (x["_priority"], -int(x["date"].replace("-", "")[:8] or "0"), -(x["width"] * x["height"])))
    for it in wm_items:
        try_add(it)

    # Add iTunes official album covers
    for it in itunes_items:
        try_add(it)

    print(f"  [PRE-YT {group_id}] items={len(selected_items)} focused_by_member={dict(member_focused_counts)}", flush=True)

    # Select top YouTube candidates per member to probe (oversample by 1.35x to absorb any failed thumbs)
    per_member_yt: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for vid, rec in yt_pool.items():
        if vid in seen_vids:
            continue
        for m in rec["member_ids"]:
            if len(rec["member_ids"]) <= 3 or rec["from_existing"]:
                per_member_yt[m].append(rec)

    vids_to_probe_set: set[str] = set()
    ranked_per_member: dict[str, list[dict[str, Any]]] = {}
    for m in members:
        cands = per_member_yt[m]
        cands.sort(key=lambda r: score_yt_candidate(group_id, r, m), reverse=True)
        needed = max(0, MAX_PER_MEMBER - member_focused_counts[m])
        take = min(len(cands), max(needed + 140, 420))
        ranked_per_member[m] = cands[:take]
        for r in ranked_per_member[m]:
            vids_to_probe_set.add(r["video_id"])

    # Also include existing group MVs/stages
    existing_group_recs = [
        r for r in yt_pool.values()
        if r["from_existing"] and r["video_id"] not in seen_vids and len(r["member_ids"]) > 3
    ]
    for r in existing_group_recs[:80]:
        vids_to_probe_set.add(r["video_id"])

    # Probe all selected video_ids live via HTTP HEAD!
    probe_results = probe_yt_batch(sorted(vids_to_probe_set))

    def make_yt_item(rec: dict[str, Any], probe: dict[str, Any]) -> dict[str, Any]:
        vid = rec["video_id"]
        title = rec["title"]
        ch = rec["channel"]
        date_iso = (
            rec["published_at"]
            or parse_date_from_text(title)
            or ("2025-06-15" if group_id == "ive" else "2020-06-15")
        )
        era_id = rec["era_id"]
        inferred_era, concept_tag = infer_era_and_tag(group_id, title, date_iso)
        if not era_id:
            era_id = inferred_era
        cat = infer_category_from_text(title, source_kind="youtube", orig_cat=rec["orig_cat"])

        # Prefer maxresdefault as full_url, verified url as thumb_url
        url = probe["url"]
        w, h = int(probe["width"]), int(probe["height"])
        # Use sddefault for thumb when maxres is full? Actually same maxresdefault is ~80KB and crisp 16:9 without black bars!
        return {
            "group_id": group_id,
            "member_ids": rec["member_ids"],
            "category": cat,
            "era_id": era_id,
            "concept_tag": concept_tag,
            "title_ko": sanitize_title_ko(title, f"{group_id.upper()} 공식 스틸"),
            "date": date_iso,
            "width": w,
            "height": h,
            "thumb_url": url,
            "full_url": url,
            "source_name": ch if ch else "Official YouTube",
            "source_url": f"https://www.youtube.com/watch?v={vid}",
            "cors_download": True,
            "_priority": 3 if probe.get("tier") == "maxres" else 4,
            "_source_bucket": f"youtube_{probe.get('tier', 'hq')}",
        }

    # Round-robin across members so all members grow balanced & solo-focused first
    # Pass 1: prioritize maxresdefault (1280x720) solo/duo items up to TARGET_PER_MEMBER
    # Pass 2: allow sddefault/hqdefault verified items for any member still under TARGET_PER_MEMBER
    for allow_non_maxres in (False, True):
        for m in members:
            for rec in ranked_per_member[m]:
                if member_focused_counts[m] >= TARGET_PER_MEMBER:
                    break
                vid = rec["video_id"]
                if vid in seen_vids:
                    continue
                if len(rec["member_ids"]) > 2:
                    continue
                pr = probe_results.get(vid)
                if not pr or not pr.get("ok"):
                    continue
                if not allow_non_maxres and pr.get("tier") != "maxres":
                    continue
                item = make_yt_item(rec, pr)
                if try_add(item):
                    seen_vids.add(vid)

    # Pass 3: if any member is STILL below TARGET_PER_MEMBER, allow 3-member items too
    for m in members:
        if member_focused_counts[m] >= TARGET_PER_MEMBER:
            continue
        for rec in ranked_per_member[m]:
            if member_counts[m] >= TARGET_PER_MEMBER + 20:
                break
            vid = rec["video_id"]
            if vid in seen_vids:
                continue
            pr = probe_results.get(vid)
            if not pr or not pr.get("ok"):
                continue
            item = make_yt_item(rec, pr)
            if try_add(item):
                seen_vids.add(vid)

    # Pass 4: add top curated existing group MVs/stages (bonus official_concept / stage_fancam)
    for rec in existing_group_recs[:40]:
        vid = rec["video_id"]
        if vid in seen_vids:
            continue
        pr = probe_results.get(vid)
        if not pr or not pr.get("ok") or pr.get("tier") != "maxres":
            continue
        item = make_yt_item(rec, pr)
        if try_add(item):
            seen_vids.add(vid)

    # Sort final items: local bundled media FIRST (priority 0), then Wikimedia (1-2), then YouTube HD (3-4), newest first within each tier
    selected_items.sort(
        key=lambda x: (
            x["_priority"],
            -int(re.sub(r"\D", "", x["date"])[:8].ljust(8, "0") or "0"),
            -(x["width"] * x["height"]),
            x["title_ko"],
        )
    )

    # Assign deterministic sequential IDs & strip private helper keys
    source_stats: Counter[str] = Counter()
    final_items: list[dict[str, Any]] = []
    counts_by_member: dict[str, int] = {m: 0 for m in members}
    solo_by_member: dict[str, int] = {m: 0 for m in members}
    counts_by_category: dict[str, int] = {c: 0 for c in VALID_CATEGORIES}

    prefix = f"{group_id}-ph"
    for idx, raw in enumerate(selected_items, start=1):
        source_stats[raw.get("_source_bucket", "other")] += 1
        item_out: dict[str, Any] = {
            "id": f"{prefix}-{idx:04d}",
            "group_id": group_id,
            "member_ids": raw["member_ids"],
            "category": raw["category"],
            "era_id": raw["era_id"],
            "concept_tag": raw["concept_tag"],
            "title_ko": raw["title_ko"],
            "date": raw["date"],
            "width": int(raw["width"]),
            "height": int(raw["height"]),
            "thumb_url": raw["thumb_url"],
            "full_url": raw["full_url"],
            "source_name": raw["source_name"],
            "cors_download": bool(raw["cors_download"]),
        }
        if raw.get("source_url"):
            item_out["source_url"] = raw["source_url"]
        final_items.append(item_out)

        counts_by_category[item_out["category"]] += 1
        for m in item_out["member_ids"]:
            if m in counts_by_member:
                counts_by_member[m] += 1
                if len(item_out["member_ids"]) <= 2:
                    solo_by_member[m] += 1

    now_kst = datetime.now(KST).replace(microsecond=0).isoformat()
    payload = {
        "group_id": group_id,
        "updated_at": now_kst,
        "total_count": len(final_items),
        "counts_by_member": counts_by_member,
        "counts_by_category": counts_by_category,
        "items": final_items,
    }

    print(f"\n  === {group_id.upper()} SUMMARY ===", flush=True)
    print(f"  total_count: {payload['total_count']}", flush=True)
    print(f"  sources    : {dict(source_stats)}", flush=True)
    print(f"  categories : {counts_by_category}", flush=True)
    for m in members:
        print(f"    {m:16s}: total={counts_by_member[m]:4d} (solo/duo={solo_by_member[m]:4d})", flush=True)

    return payload


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Harvest massive 300+/member photo galleries for IVE & IZ*ONE.")
    parser.add_argument("--no-cache", action="store_true", help="Ignore intermediate harvest caches.")
    parser.add_argument("--group", choices=("all", "ive", "izone"), default="all")
    args = parser.parse_args(argv)

    groups = ("ive", "izone") if args.group == "all" else (args.group,)
    for gid in groups:
        payload = assemble_group_gallery(gid, use_cache=not args.no_cache)

        # Safety assertions before writing
        raw_text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
        if BANNED_GROUP_RE.search(raw_text):
            raise ValueError(f"Banned group reference leaked into {gid} photos_gallery.json!")
        if "mqdefault.jpg" in raw_text:
            raise ValueError(f"Forbidden mqdefault.jpg leaked into {gid} photos_gallery.json!")

        data_fp = DATA_DIR / "groups" / gid / "photos_gallery.json"
        pub_fp = WEB_PUBLIC_DATA_DIR / "groups" / gid / "photos_gallery.json"
        write_json_atomic(data_fp, payload, compact=True)
        write_json_atomic(pub_fp, payload, compact=True)
        assert sha256_file(data_fp) == sha256_file(pub_fp), f"Sync mismatch for {gid}"
        print(
            f"  [WROTE] {data_fp.relative_to(ROOT_DIR)} & {pub_fp.relative_to(ROOT_DIR)} "
            f"({data_fp.stat().st_size / 1024:.1f} KB)",
            flush=True,
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
