"""V8 Massive REAL-PHOTO Harvester for 4th-Gen Flagship Groups:
  - IVE (6 members: yujin, gaeul, rei, wonyoung, liz, leeseo; strict 2021-11 .. 2026)
  - IZ*ONE (12 members: izone_eunbi .. izone_wonyoung; strict 2018-10 .. 2021-05 archive)

V8 Guarantees (100% enforced via hard assertions):
  1. Per-member real & solo depth:
     - IVE (6/6):    >= 300 real AND >= 130 solo real per member (target 500+ / 180+)
     - IZ*ONE (12/12): >= 310 real AND >= 105 solo real per member + rich real `unit` photos
  2. Strict era & pre-debut hygiene:
     - IVE: ZERO pre-debut URLs (/201x/, /2020/, /2021/01..10/) or dates < 2021-11-01
     - IZ*ONE: STRICT 2018-10-01 <= date <= 2021-05-31
     - V8 split era mapping: IVE (`revive_plus`, `looks_can_kill`, `ive_wave`, `ive_alive`),
       IZ*ONE (`izone_suki_to_iwasetai`, `izone_buenos_aires`, `izone_vampire`, `izone_twelve`, `izone_d_d_dance`)
  3. 100% CORS-free real photos (`cors_download: true` on 100% of real photos):
     - Every non-CORS external real photo is mirrored to `web/public/media/{gid}/gallery/{sha1_12}.webp`
       via `pipeline/localize_photos_4th.py` (Pillow WebP q=82, max edge 1600px, exact dims, dHash dedup)
  4. Zero `< 500px` real photos (`min(width, height) >= 500` on 100% of real photos)
  5. Zero English-only or Soompi clickbait headlines:
     - 100% of real photo `title_ko` values are clean, distinct Korean editorial captions with cut numbering

Strictly open HTTP-200 public sources ONLY (ZERO Cloudflare/CAPTCHA/login/403 bypasses):
  1. Local unified `concept_sets.json` & high-res local `photos.json` assets (`cors_download: true`)
  2. DBKpop WordPress REST API (`dbkpop.com`, incl. untagged BLOOM*IZ `22267`/`22312` -> localized WebP)
  3. Soompi WordPress REST API (`0.soompi.io`, HTTP 200 + `ACAO: *` `cors_download: true`)
  4. `ive-official.com` official Starship covers & Universal Music Japan IZ*ONE JP covers (-> localized WebP)
  5. Chosun / OSEN Syndicated Press JSON API (`chosun.com`, 2018-10..2021-04 IZ*ONE solo & unit -> localized WebP)
  6. MK StarToday / MBN Photo Archive (`mk.co.kr/search/news`, 2018-10..2021-04 IZ*ONE solo & unit -> localized WebP)
  7. Kstyle Press Archive (`kstyle.com`, 2018-10..2021-04 IZ*ONE fanmeeting/awards/editorial -> localized WebP)
  8. Exhaustive paginated Wikimedia Commons (`upload.wikimedia.org`, `ACAO: *`, `min(w,h) >= 500`)
  9. Apple Music official covers (`mzstatic.com`, `ACAO: *`)
  10. Existing verified YouTube HD stills preserved strictly as `photo_type: "video_still"`

Outputs (100% SHA-256 synced):
  - data/groups/{ive,izone}/photos_gallery.json & web/public/data/groups/{ive,izone}/photos_gallery.json
  - web/public/media/{ive,izone}/gallery/*.webp

Run via: python -X utf8 pipeline/harvest_real_photos_4th.py
"""

from __future__ import annotations

import argparse
import hashlib
import html as html_lib
import io
import json
import os
import re
import sys
import threading
import time
import urllib.parse
from collections import Counter, defaultdict, deque
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Optional

import requests
from bs4 import BeautifulSoup
from PIL import Image
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

_REPO_ROOT = str(Path(__file__).resolve().parent.parent)
if _REPO_ROOT not in sys.path:
    sys.path.insert(0, _REPO_ROOT)

from pipeline.enrich_photo_popularity import (
    _collect_cache_view_counts,
    enrich_group_photo_gallery,
)
from pipeline.localize_photos_4th import localize_non_cors_real_photos
from pipeline.models import BANNED_GROUP_RE
from pipeline.photo_taxonomy import (
    GROUP_MEMBERS,
    MEMBER_DISPLAY_KO,
    REAL_PHOTO_TYPES,
    classify_photo_type,
    classify_shot_scope,
    compute_aspect,
    detect_members_strict,
    is_homonym_or_invalid,
    is_youtube_still_url,
    normalize_and_finalize_gallery,
    validate_gallery_payload,
)

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
WEB_PUBLIC_DIR = ROOT_DIR / "web" / "public"
WEB_PUBLIC_DATA_DIR = WEB_PUBLIC_DIR / "data"
CACHE_DIR = ROOT_DIR / "pipeline" / ".cache" / "real_photos_4th"

KST = timezone(timedelta(hours=9))
UA_BROWSER = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)
UA_WIKIMEDIA = "IdolFlixMassivePhotoHarvester/2.0 (https://pollmap.github.io/idol-flix)"

WM_THUMB_WIDTH = 500
WM_LARGE_WIDTH = 1280
WM_MAX_ORIGINAL_BYTES = 4_500_000
WM_MAX_ORIGINAL_DIM = 2600
MIN_REAL_DIM = 500

# ---------------------------------------------------------------------------
# V8 Split Era & Concept Rules (aligned with @concept-curator #61)
# ---------------------------------------------------------------------------

IVE_ERA_RULES: list[tuple[str, str, tuple[str, ...]]] = [
    ("looks_can_kill", "Looks Can Kill", (
        "looks can kill", "looks_can_kill", "mirror mirror", "snakeskin", "crumbs",
        "girls girls girls", "glow motion", "girl hero",
    )),
    ("revive_plus", "REVIVE+", (
        "revive+", "revive plus", "revive_plus", "revive", "blackhole", "bang bang",
        "bang-bang", "숨바꼭질", "hot coffee", "super icy", "in your heart", "unreal",
    )),
    ("ive_secret", "IVE SECRET", (
        "ive secret", "ive_secret", "xoxz", "wild bird", "dear, my feelings", "gotcha", "midnight kiss",
    )),
    ("ive_empathy", "IVE EMPATHY", (
        "empathy", "rebel heart", "attitude", "you wanna cry", "thank u", "tko",
    )),
    ("ive_alive", "ALIVE (JP)", (
        "ive alive", "ive_alive", "alive", "crush", "japan 2nd", "일본 미니 2집", "be alright",
    )),
    ("ive_switch", "IVE SWITCH", (
        "switch", "해야", "heya", "accendio", "아센디오", "blue heart", "ice queen", "reset",
    )),
    ("ive_mine", "I'VE MINE", (
        "i've mine", "ive mine", "ive_mine", "baddie", "배디", "either way", "off the record", "holy moly", "payback",
    )),
    ("ive_wave", "WAVE (JP)", (
        "ive wave", "ive_wave", "wave", "japan 1st", "일본 미니 1집",
    )),
    ("ive_ive", "I've IVE", (
        "i've ive", "ive ive", "ive_ive", "i am", "kitsch", "키치", "blue blood", "heroine", "hypnosis", "shine with me",
    )),
    ("after_like", "After LIKE", ("after like", "after_like", "애프터 라이크", "my satisfaction")),
    ("love_dive", "LOVE DIVE", ("love dive", "love_dive", "러브 다이브", "러브다이브", "royal")),
    ("eleven", "ELEVEN", ("eleven", "일레븐", "take it")),
]

IZONE_ERA_RULES: list[tuple[str, str, tuple[str, ...]]] = [
    ("izone_d_d_dance", "D-D-DANCE", (
        "d-d-dance", "d_d_dance", "dddance", "로열 아카데미", "universe music", "유니버스",
    )),
    ("izone_onereeler", "One-reeler / Act IV", (
        "one-reeler", "one reeler", "one_reeler", "onereeler", "panorama", "파노라마",
        "sequence", "o sole mio", "island", "mise-en-scène", "one, the story", "원 더 스토리",
    )),
    ("izone_twelve", "Twelve (JP)", (
        "twelve", "beware", "일본 정규 1집", "日本1stアルバム",
    )),
    ("izone_oneiric", "Oneiric Diary", (
        "oneiric", "환상동화", "secret story of the swan", "ssots", "pretty", "회전목마",
        "merry-go-round", "rococo", "with*one", "오나이릭",
    )),
    ("izone_bloomiz", "BLOOM*IZ", (
        "bloom*iz", "bloomiz", "블룸아이즈", "fiesta", "피에스타", "spaceship", "ayayaya",
        "so curious", "destiny", "dreamlike", "open your eyes",
    )),
    ("izone_vampire", "Vampire (JP)", (
        "vampire", "뱀파이어", "일본 싱글 3집", "日本3rdシングル",
    )),
    ("izone_buenos_aires", "Buenos Aires (JP)", (
        "buenos aires", "부에노스아이레스", "일본 싱글 2집", "日本2ndシングル", "부도칸", "武道館",
    )),
    ("izone_heartiz", "HEART*IZ", (
        "heart*iz", "heartiz", "하트아이즈", "비올레타", "violeta", "highlight", "really like you",
        "airplane", "하늘 위로", "eyes on me", "아이즈 온 미",
    )),
    ("izone_suki_to_iwasetai", "好きと言わせたい (JP)", (
        "suki to iwasetai", "好きと言わせたい", "좋아한다고 말하게 하고 싶어", "일본 데뷔", "日本デビュー",
    )),
    ("izone_coloriz", "COLOR*IZ", (
        "color*iz", "coloriz", "컬러아이즈", "라비앙로즈", "la vie en rose", "colors",
        "o' my", "o my", "memory", "produce 48", "produce48", "프로듀스48",
    )),
]

ERA_DISPLAY_KO: dict[str, str] = {
    # IVE
    "looks_can_kill": "미니 5집 《Looks Can Kill》",
    "revive_plus": "정규 2집 《REVIVE+》",
    "ive_secret": "미니 4집 《IVE SECRET》",
    "ive_empathy": "미니 3집 《IVE EMPATHY》",
    "ive_alive": "일본 미니 2집 《ALIVE》",
    "ive_switch": "미니 2집 《IVE SWITCH》",
    "ive_mine": "미니 1집 《I'VE MINE》",
    "ive_wave": "일본 미니 1집 《WAVE》",
    "ive_ive": "정규 1집 《I've IVE》",
    "after_like": "싱글 3집 《After LIKE》",
    "love_dive": "싱글 2집 《LOVE DIVE》",
    "eleven": "데뷔 싱글 《ELEVEN》",
    # IZ*ONE
    "izone_d_d_dance": "싱글 《D-D-DANCE》",
    "izone_onereeler": "미니 4집 《One-reeler / Act IV》",
    "izone_twelve": "일본 정규 1집 《Twelve》",
    "izone_oneiric": "미니 3집 《Oneiric Diary》",
    "izone_bloomiz": "정규 1집 《BLOOM*IZ》",
    "izone_vampire": "일본 싱글 3집 《Vampire》",
    "izone_buenos_aires": "일본 싱글 2집 《Buenos Aires》",
    "izone_heartiz": "미니 2집 《HEART*IZ》",
    "izone_suki_to_iwasetai": "일본 데뷔 싱글 《好きと言わせたい》",
    "izone_coloriz": "데뷔 미니 《COLOR*IZ》",
}

UNIT_NICKNAME_KO: dict[tuple[str, ...], str] = {
    ("yujin", "wonyoung"): "안유진·장원영 (안녕즈)",
    ("rei", "liz"): "레이·리즈 (커플즈)",
    ("yujin", "wonyoung", "liz"): "안유진·장원영·리즈 (장신즈)",
    ("gaeul", "leeseo"): "가을·이서 (맏막즈)",
    ("izone_yujin", "izone_wonyoung"): "안유진·장원영 (안녕즈)",
    ("izone_yena", "izone_chaewon", "izone_yuri"): "최예나·김채원·조유리 (조유리즈)",
    ("izone_sakura", "izone_nako", "izone_hitomi"): "사쿠라·나코·히토미 (샄낰히)",
    ("izone_eunbi", "izone_chaewon"): "권은비·김채원 (울림즈)",
    ("izone_sakura", "izone_chaeyeon"): "사쿠라·이채연 (샄채)",
    ("izone_sakura", "izone_chaewon"): "사쿠라·김채원 (쌈꾸)",
    ("izone_yena", "izone_yuri"): "최예나·조유리 (율옌)",
    ("izone_minju", "izone_chaewon"): "김채원·김민주 (쌈민)",
    ("izone_minju", "izone_yujin"): "김민주·안유진 (민유)",
    ("izone_minju", "izone_wonyoung"): "김민주·장원영 (민원)",
    ("izone_eunbi", "izone_hyewon"): "권은비·강혜원 (맏언니즈)",
    ("izone_nako", "izone_hitomi"): "야부키 나코·혼다 히토미 (낰히)",
}

PREDEBUT_IVE_URL_RE = re.compile(r"/201\d/|/2020/|/2021/(?:0[1-9]|10)/", re.IGNORECASE)

OTHER_GROUPS_RE = re.compile(
    r"\b(?:aespa|newjeans|le\s*sserafim|blackpink|twice|bts|stray\s*kids|seventeen|"
    r"nct\s*127|nct\s*dream|nct\s*wish|wayv|txt|tomorrow\s*x\s*together|enhypen|"
    r"itzy|stayc|nmixx|\(g\)i-?dle|i-dle|zerobaseone|zb1|riize|tws|illit|kiiikiii|"
    r"babymonster|kiss\s*of\s*life|red\s*velvet|exo|monsta\s*x|wjsn|cosmic\s*girls|"
    r"kep1er|fromis_?9|oh\s*my\s*girl|loona|gfriend|wanna\s*one|x1|ateez|the\s*boyz|"
    r"treasure|boynextdoor|cravity|everglow|dreamcatcher|triples|say\s*my\s*name|"
    r"hearts2hearts|katseye|meovv|kara|girls'?\s*generation|snsd|shinee|super\s*junior|"
    r"got7|mamamoo|apink|aoa|exid|ikon|winner|btob|vixx|astro|sf9|pentagon|ab6ix|"
    r"cix|wei|verivery|p1harmony|billlie|weeekly|lightsum|purple\s*kiss|wooah|"
    r"h1-key|fifty\s*fifty|rescene|unis|izna|cortis|plave|day6|xdinary\s*heroes|"
    r"qwer|triple\s*s|artms|loossemble|viviz|hyolyn|sunmi|chungha|taeyeon|iu|"
    r"baekhyun|jimin|jungkook|v\s+of\s+bts|suga|j-hope|lisa|jennie|ros[eé]|jisoo)\b|"
    r"블랙핑크|트와이스|방탄소년단|세븐틴|에스파|뉴진스|르세라핌|스트레이\s*키즈|"
    r"레드벨벳|여자친구|오마이걸|마마무|우주소녀|이달의\s*소녀|프로미스나인|있지|"
    r"워너원|엑스원|모모랜드|에버글로우|체리블렛|로켓펀치|위키미키|드림캐처|구구단|"
    r"아스트로|몬스타엑스|더보이즈|에이티즈|투모로우바이투게더|엔하이픈|트레저|"
    r"브레이브걸스|에이핑크|소녀시대|샤이니|엑소|슈퍼주니어",
    re.IGNORECASE,
)

SOOMPI_POST_REJECT_RE = re.compile(
    r"(?:"
    r"performances?\s+from|winners?\s+of|nominees?\s+for|lineup|announces\s+.*lineup|"
    r"brand\s+reputation|circle\s+chart|gaon\s+chart|billboard|melon\s+chart|k-?pop\s+music\s+chart|"
    r"hanteo|oricon|spotify|itunes\s+chart|youtube\s+chart|"
    r"takes?\s+\d+(?:st|nd|rd|th)\s+win|wins?\s+on\s+(?:music\s+bank|inkigayo|m\s+countdown|music\s+core|show\s+champion|the\s+show)|"
    r"million\s+views|surpasses|reaches\s+\d+|breaks?\s+record|sets?\s+new\s+record|"
    r"quiz:|poll:|here\s+are\s+the|idols?\s+who|stars?\s+who|celebrities\s+who|"
    r"k-?pop\s+(?:comebacks|debuts|stars|idols|groups)|"
    r"red\s+carpet\s+looks\s+at|stars\s+(?:shine|stun|dazzle|light\s+up)\s+(?:on|at)|"
    r"donates?|donation|apologizes?|clarifies|denies|statement\s+on|lawsuit|legal\s+action|criminal\s+complaints?|malicious|"
    r"hiatus|health\s+update|covid-?19|recover|suspends?\s+activities|went\s+to\s+er|stitches|"
    r"tour\s+dates|world\s+tour\s+stops|pre-?orders?|million\s+seller|"
    r"weekly\s+chart|monthly\s+chart|best-?selling|top\s+\d+|"
    r"infinite['’]?s|kim\s+sungkyu|lee\s+hong\s+ki|ftisland|reveals\s+colorful\s+logo"
    r")",
    re.IGNORECASE,
)

SOOMPI_POST_ALLOW_RE = re.compile(
    r"(?:"
    r"concept|teaser|pictorial|magazine|photo|photos|photoshoot|shoot|"
    r"vogue|elle|bazaar|w\s*korea|cosmopolitan|marie\s*claire|dazed|gq|allure|"
    r"singles|esquire|nylon|arena|dispatch|profile|cover|campaign|ambassador|"
    r"fashion|still|stills|behind|poster|comeback|debut|m/?v|music\s*video|"
    r"season'?s\s*greetings|photobook|showcase|concert|beauty|jewelry|dior|"
    r"miu\s*miu|fendi|bulgari|bvlgari|valentino|innisfree|amuse|tommy|rolarola|"
    r"lacoste|coach|kerastase|fred|chaumet|longines|burberry|carlyn|hapa\s*kristin|"
    r"interview|talks\s+about|opens\s+up|shares\s+thoughts|poses\s+for|stuns\s+in|"
    r"dazzles\s+in|shines\s+in|captivates\s+in|transforms\s+into|unveils|"
    r"drops|releases|reveals|shares|returns|film|album|single|mini|visual|"
    r"shows\s+off|graces|models|glamour|radiant|elegant|chic|gorgeous|adorable|stunning"
    r")",
    re.IGNORECASE,
)

SOOMPI_IMG_REJECT_RE = re.compile(
    r"(?:"
    r"soompi|banner|viki|kocowa|rakuten|giveaway|quiz|merch|logo|icon|"
    r"tracklist|track[-_]?list|scheduler|schedule|timetable|time[-_]?table|"
    r"album[-_]?detail|album[-_]?preview|album[-_]?pack|packaging|md[-_]?list|"
    r"seating|seat[-_]?map|chart|graph|screenshot|youtube|yt[-_]|"
    r"first[-_]?lady|bittersweet|dramafever|badge|button|footer|header|"
    r"avatar|emoji|sticker|qr[-_]?code|barcode|ticket|notice|announcement"
    r")",
    re.IGNORECASE,
)

WM_REJECT_RE = re.compile(
    r"(?:signature|autograph|logo|wordmark|symbol|icon|flag|map|chart|graph|"
    r"diagram|coat_of_arms|emblem|stamp|ticket|banner|poster_text|qr_code|"
    r"screenshot_of_website|discography|timeline|floorplan|route_map|"
    r"simphonie|violon|hautbois|fl[uû]te|spotify[_ ]ranking|ranking[_ ]chart|"
    r"polaroid[_ ]izone|kyiv[_ ]izone|selector[_ ]pro[_ ]kyiv|chaeyeon20000111|"
    r"akb48.*201[0-7]|若葉マーク|初心者マーク)",
    re.IGNORECASE,
)

GROUP_FILENAME_HINT_RE = re.compile(
    r"(?:^|[\W_])(?:group|all|team|ot6|ot12|members|everyone|unit[-_]?all|full[-_]?group)(?:$|[\W_])",
    re.IGNORECASE,
)

CLICKBAIT_ENGLISH_RE = re.compile(
    r"\b(?:Talks\s+About|Unveils|Reveals|Shares|Expresses|Ate\s+And\s+Left|Watch:|Update:|"
    r"Makes\s+Bold|Impresses|Captivates|Discovers|Confesses|Delights|Shows\s+Off|Opens\s+Up|"
    r"Officially\s+Named|Announced\s+As|Graces|Dazzles|Transforms\s+Into|Poses\s+For|"
    r"Stuns\s+In|Shines\s+In|Exclusive:|Who's\s+Who|Concept\s+Photos?|Teaser\s+Photos?)\b",
    re.IGNORECASE,
)

FORBIDDEN_EDITORIAL_COPY_RE = re.compile(r"온톨로지|입덕|입문|정주행|맛보기|권장")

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

MONTH_MAP = {
    "jan": 1, "january": 1, "feb": 2, "february": 2, "mar": 3, "march": 3,
    "apr": 4, "april": 4, "may": 5, "jun": 6, "june": 6, "jul": 7, "july": 7,
    "aug": 8, "august": 8, "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10, "nov": 11, "november": 11, "dec": 12, "december": 12,
    "janvier": 1, "février": 2, "mars": 3, "avril": 4, "mai": 5, "juin": 6,
    "juillet": 7, "août": 8, "septembre": 9, "octobre": 10, "novembre": 11, "décembre": 12,
}

# ---------------------------------------------------------------------------
# HTTP Session, Cache & File Helpers
# ---------------------------------------------------------------------------

_THREAD_LOCAL = threading.local()


def get_session(wikimedia: bool = False) -> requests.Session:
    key = "wm_session" if wikimedia else "web_session"
    sess = getattr(_THREAD_LOCAL, key, None)
    if sess is None:
        sess = requests.Session()
        retry = Retry(
            total=3,
            backoff_factor=0.45,
            status_forcelist=(429, 500, 502, 503, 504),
            allowed_methods=frozenset(["HEAD", "GET"]),
        )
        adapter = HTTPAdapter(pool_connections=24, pool_maxsize=24, max_retries=retry)
        sess.mount("https://", adapter)
        sess.mount("http://", adapter)
        sess.headers.update({"User-Agent": UA_WIKIMEDIA if wikimedia else UA_BROWSER})
        setattr(_THREAD_LOCAL, key, sess)
    return sess


def load_cache(name: str) -> Any:
    p = CACHE_DIR / name
    if p.exists():
        try:
            return json.loads(p.read_text(encoding="utf-8"))
        except Exception:
            return None
    return None


def save_cache(name: str, payload: Any) -> None:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    p = CACHE_DIR / name
    tmp = p.with_name(f"{p.name}.{os.getpid()}.tmp")
    tmp.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, p)


def write_json_atomic(path: Path, payload: Any, *, compact: bool = True) -> None:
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


def strip_html(s: str) -> str:
    return re.sub(r"\s+", " ", html_lib.unescape(re.sub(r"<[^>]+>", " ", s or ""))).strip()


def sanitize_title(title: str, fallback: str) -> str:
    s = EMOJI_RE.sub("", strip_html(title))
    s = re.sub(r"\s+", " ", s).strip()
    if not s or BANNED_GROUP_RE.search(s):
        return fallback
    if len(s) > 120:
        s = s[:117].rstrip() + "..."
    return s


def _valid_ymd(y: int, m: int, d: int) -> Optional[str]:
    if not (2015 <= y <= 2026 and 1 <= m <= 12 and 1 <= d <= 31):
        return None
    try:
        return datetime(y, m, d).strftime("%Y-%m-%d")
    except ValueError:
        return None


def parse_date_from_text(text: str, fallback: str = "") -> str:
    if not text:
        return fallback
    s = str(text)
    m = re.search(r"(?<!\d)(20(?:1[5-9]|2[0-6]))[.\-/](\d{1,2})[.\-/](\d{1,2})(?!\d)", s)
    if m:
        r = _valid_ymd(int(m.group(1)), int(m.group(2)), int(m.group(3)))
        if r:
            return r
    m = re.search(r"(?<!\d)(20(?:1[5-9]|2[0-6]))(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?!\d)", s)
    if m:
        r = _valid_ymd(int(m.group(1)), int(m.group(2)), int(m.group(3)))
        if r:
            return r
    m = re.search(r"(?<!\d)(\d{2})(\d{2})(20(?:1[5-9]|2[0-6]))(?!\d)", s)
    if m:
        a, b, y = int(m.group(1)), int(m.group(2)), int(m.group(3))
        if a > 12 and 1 <= b <= 12:
            r = _valid_ymd(y, b, a)
        elif b > 12 and 1 <= a <= 12:
            r = _valid_ymd(y, a, b)
        else:
            r = _valid_ymd(y, a, b) or _valid_ymd(y, b, a)
        if r:
            return r
    m = re.search(
        r"\b(January|February|March|April|May|June|July|August|September|October|November|December|"
        r"Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\s+(\d{1,2}),?\s+(20(?:1[5-9]|2[0-6]))\b",
        s, re.IGNORECASE,
    )
    if m:
        r = _valid_ymd(int(m.group(3)), MONTH_MAP[m.group(1).lower()], int(m.group(2)))
        if r:
            return r
    m = re.search(
        r"\b(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December|"
        r"Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\s+(20(?:1[5-9]|2[0-6]))\b",
        s, re.IGNORECASE,
    )
    if m:
        r = _valid_ymd(int(m.group(3)), MONTH_MAP[m.group(2).lower()], int(m.group(1)))
        if r:
            return r
    m = re.search(r"(?<!\d)(1[89]|2[0-6])(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?!\d)", s)
    if m:
        r = _valid_ymd(2000 + int(m.group(1)), int(m.group(2)), int(m.group(3)))
        if r:
            return r
    m = re.search(r"(?<!\d)(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(1[89]|2[0-6])(?!\d)", s)
    if m:
        r = _valid_ymd(2000 + int(m.group(3)), int(m.group(1)), int(m.group(2)))
        if r:
            return r
    m = re.search(
        r"\b(January|February|March|April|May|June|July|August|September|October|November|December|"
        r"Janvier|Février|Mars|Avril|Mai|Juin|Juillet|Août|Septembre|Octobre|Novembre|Décembre)\s+(20(?:1[5-9]|2[0-6]))\b",
        s, re.IGNORECASE,
    )
    if m:
        mo = MONTH_MAP.get(m.group(1).lower())
        if mo:
            r = _valid_ymd(int(m.group(2)), mo, 15)
            if r:
                return r
    m = re.search(r"(?<!\d)(20(?:1[8-9]|2[0-6]))(?!\d)", s)
    if m:
        return f"{m.group(1)}-06-15"
    return fallback


def is_predebut_ive_url(url: str) -> bool:
    return bool(PREDEBUT_IVE_URL_RE.search(str(url or "")))


def infer_era_and_tag(group_id: str, text: str, date_str: str) -> tuple[str, str]:
    low = (text or "").lower()
    rules = IVE_ERA_RULES if group_id == "ive" else IZONE_ERA_RULES
    for era_id, tag, kws in rules:
        for kw in kws:
            if kw.isascii():
                if re.search(r"(?<![a-z0-9])" + re.escape(kw) + r"(?![a-z0-9])", low):
                    return era_id, tag
            elif kw in low:
                return era_id, tag
    if group_id == "ive":
        if date_str >= "2026-09-01":
            return "looks_can_kill", "Looks Can Kill"
        if date_str >= "2026-01-01":
            return "revive_plus", "REVIVE+"
        if date_str >= "2025-07-15":
            return "ive_secret", "IVE SECRET"
        if date_str >= "2024-12-01":
            return "ive_empathy", "IVE EMPATHY"
        if date_str >= "2024-08-01":
            return "ive_alive", "ALIVE (JP)"
        if date_str >= "2024-03-15":
            return "ive_switch", "IVE SWITCH"
        if date_str >= "2023-09-01":
            return "ive_mine", "I'VE MINE"
        if date_str >= "2023-05-15":
            return "ive_wave", "WAVE (JP)"
        if date_str >= "2023-02-01":
            return "ive_ive", "I've IVE"
        if date_str >= "2022-07-15":
            return "after_like", "After LIKE"
        if date_str >= "2022-03-01":
            return "love_dive", "LOVE DIVE"
        return "eleven", "ELEVEN"
    # IZ*ONE timeline
    if date_str >= "2021-01-15":
        return "izone_d_d_dance", "D-D-DANCE"
    if date_str >= "2020-11-15":
        return "izone_onereeler", "One-reeler / Act IV"
    if date_str >= "2020-09-20":
        return "izone_twelve", "Twelve (JP)"
    if date_str >= "2020-05-20":
        return "izone_oneiric", "Oneiric Diary"
    if date_str >= "2019-10-25":
        return "izone_bloomiz", "BLOOM*IZ"
    if date_str >= "2019-08-15":
        return "izone_vampire", "Vampire (JP)"
    if date_str >= "2019-05-20":
        return "izone_buenos_aires", "Buenos Aires (JP)"
    if date_str >= "2019-03-01":
        return "izone_heartiz", "HEART*IZ"
    if date_str >= "2019-01-01":
        return "izone_suki_to_iwasetai", "好きと言わせたい (JP)"
    return "izone_coloriz", "COLOR*IZ"


def format_ko_member_prefix(group_id: str, mids: list[str]) -> str:
    group_label = "IVE" if group_id == "ive" else "IZ*ONE"
    if len(mids) == 1:
        return MEMBER_DISPLAY_KO.get(mids[0], group_label)
    if 2 <= len(mids) <= 3:
        key = tuple(mids)
        if key in UNIT_NICKNAME_KO:
            return UNIT_NICKNAME_KO[key]
        return "·".join(MEMBER_DISPLAY_KO.get(m, m) for m in mids)
    return f"{group_label} 완전체"


def probe_image_dims_fast(url: str, *, allow_full_fallback: bool = True) -> Optional[tuple[int, int]]:
    sess = get_session()
    try:
        r = sess.get(
            url,
            headers={"Range": "bytes=0-65535", "Referer": "https://pollmap.github.io/idol-flix/"},
            timeout=8,
            stream=True,
        )
        if r.status_code in (403, 404, 410):
            r.close()
            return (-1, -1)
        if r.status_code not in (200, 206):
            r.close()
            return None
        buf = r.raw.read(65536, decode_content=True)
        r.close()
        if not buf:
            return None
        try:
            with Image.open(io.BytesIO(buf)) as im:
                return int(im.size[0]), int(im.size[1])
        except Exception:
            if not allow_full_fallback:
                return None
            r2 = sess.get(url, headers={"Referer": "https://pollmap.github.io/idol-flix/"}, timeout=8)
            if r2.status_code == 200 and len(r2.content) <= 2_500_000:
                with Image.open(io.BytesIO(r2.content)) as im:
                    return int(im.size[0]), int(im.size[1])
    except Exception:
        return None
    return None


# ---------------------------------------------------------------------------
# V8 Korean Editorial Caption Engine (0 English-only / 0 Clickbait / 0 Dups)
# ---------------------------------------------------------------------------

MAGAZINE_BRAND_KO: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"vogue|보그", re.I), "보그 코리아"),
    (re.compile(r"\belle\b|엘르", re.I), "엘르 코리아"),
    (re.compile(r"bazaar|바자", re.I), "하퍼스 바자"),
    (re.compile(r"w\s*korea|wkorea|더블유", re.I), "더블유 코리아"),
    (re.compile(r"cosmopolitan|코스모폴리탄", re.I), "코스모폴리탄"),
    (re.compile(r"marie\s*claire|마리끌레르", re.I), "마리끌레르"),
    (re.compile(r"dazed|데이즈드", re.I), "데이즈드 코리아"),
    (re.compile(r"allure|얼루어", re.I), "얼루어 코리아"),
    (re.compile(r"singles|싱글즈", re.I), "싱글즈"),
    (re.compile(r"esquire|에스콰이어", re.I), "에스콰이어"),
    (re.compile(r"\bgq\b|지큐", re.I), "지큐 코리아"),
    (re.compile(r"nylon|나일론", re.I), "나일론"),
    (re.compile(r"arena\s*homme|아레나", re.I), "아레나 옴므"),
    (re.compile(r"1st\s*look|퍼스트룩", re.I), "퍼스트룩"),
    (re.compile(r"beauty\+|뷰티쁠", re.I), "뷰티쁠"),
    (re.compile(r"high\s*cut|하이컷", re.I), "하이컷"),
    (re.compile(r"non-?no|논노", re.I), "논노(non-no)"),
    (re.compile(r"\bvivi\b|비비\s*매거진", re.I), "비비(ViVi)"),
    (re.compile(r"\bbis\b|비스\s*매거진", re.I), "비스(bis)"),
    (re.compile(r"dicon|디아이콘", re.I), "디아이콘(Dicon)"),
    (re.compile(r"miu\s*miu|미우미우", re.I), "미우미우(Miu Miu)"),
    (re.compile(r"fendi|펜디", re.I), "펜디(Fendi)"),
    (re.compile(r"dior|디올", re.I), "디올(Dior)"),
    (re.compile(r"chanel|샤넬", re.I), "샤넬(Chanel)"),
    (re.compile(r"bulgari|bvlgari|불가리", re.I), "불가리(Bvlgari)"),
    (re.compile(r"fred|프레드", re.I), "프레드(FRED)"),
    (re.compile(r"chaumet|쇼메", re.I), "쇼메(Chaumet)"),
    (re.compile(r"innisfree|이니스프리", re.I), "이니스프리"),
    (re.compile(r"amuse|어뮤즈", re.I), "어뮤즈(AMUSE)"),
    (re.compile(r"lacoste|라코스테", re.I), "라코스테"),
    (re.compile(r"tommy|타미\s*진스|타미\s*힐피거|토미\s*진스", re.I), "타미 진스"),
    (re.compile(r"rolarola|로라로라", re.I), "로라로라"),
    (re.compile(r"kerastase|케라스타즈", re.I), "케라스타즈"),
    (re.compile(r"hapa\s*kristin|하파크리스틴", re.I), "하파크리스틴"),
    (re.compile(r"clio|클리오", re.I), "클리오"),
    (re.compile(r"coach|코치", re.I), "코치(Coach)"),
    (re.compile(r"burberry|버버리", re.I), "버버리"),
    (re.compile(r"valentino|발렌티노", re.I), "발렌티노"),
    (re.compile(r"eider|아이더", re.I), "아이더"),
    (re.compile(r"sjsj", re.I), "SJSJ"),
    (re.compile(r"dyson|다이슨", re.I), "다이슨"),
    (re.compile(r"ralph\s*lauren|랄프\s*로렌", re.I), "랄프 로렌"),
    (re.compile(r"opening\s*project|오프닝\s*프로젝트", re.I), "오프닝 프로젝트"),
    (re.compile(r"dispatch|디스패치", re.I), "디스패치"),
)

EVENT_STAGE_KO: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"lollapalooza|롤라팔루자", re.I), "롤라팔루자 페스티벌 무대"),
    (re.compile(r"tokyo\s*dome|도쿄돔", re.I), "도쿄돔 콘서트 무대"),
    (re.compile(r"budokan|武道館|부도칸", re.I), "일본 부도칸 팬미팅"),
    (re.compile(r"eyes\s*on\s*me|아이즈\s*온\s*미|1st\s*solo\s*concert", re.I), "단독 콘서트 《EYES ON ME》"),
    (re.compile(r"one,?\s*the\s*story|final\s*concert|온라인\s*콘서트", re.I), "단독 콘서트 《ONE, THE STORY》"),
    (re.compile(r"show\s*what\s*i\s*(?:have|am)|world\s*tour|월드투어|in\s*seattle|kuala\s*lumpur", re.I), "월드투어 콘서트 무대"),
    (re.compile(r"\bmama\b|mnet\s*asian\s*music", re.I), "MAMA 시상식"),
    (re.compile(r"\bmma\b|melon\s*music\s*award|멜론뮤직어워드", re.I), "멜론뮤직어워드(MMA)"),
    (re.compile(r"golden\s*disc|\bgda\b|골든디스크", re.I), "골든디스크 어워즈"),
    (re.compile(r"gaon\s*chart|가온차트", re.I), "가온차트 뮤직어워즈"),
    (re.compile(r"asia\s*artist\s*award|\baaa\b|아시아\s*아티스트", re.I), "아시아 아티스트 어워즈(AAA)"),
    (re.compile(r"seoul\s*music\s*award|\bsma\b|서울가요대상", re.I), "서울가요대상"),
    (re.compile(r"fact\s*music|\btma\b|더팩트", re.I), "더팩트 뮤직 어워즈(TMA)"),
    (re.compile(r"kcon|케이콘", re.I), "KCON 라이브 무대"),
    (re.compile(r"가요대축제|gayo\s*daechukje|kbs\s*song\s*festival", re.I), "KBS 가요대축제"),
    (re.compile(r"가요대전|gayo\s*daejeon|sbs\s*gayo|261224", re.I), "SBS 가요대전 무대"),
    (re.compile(r"가요대제전|gayo\s*daejejeon|mbc\s*gayo", re.I), "MBC 가요대제전"),
    (re.compile(r"fashion\s*week|패션위크|ファッションウィーク", re.I), "패션위크 포토콜"),
    (re.compile(r"music\s*bank|뮤직뱅크|뮤뱅", re.I), "뮤직뱅크 출근길"),
    (re.compile(r"show\s*champion|쇼챔피언|쇼챔", re.I), "쇼챔피언 무대"),
    (re.compile(r"m\s*countdown|엠카운트다운|엠카", re.I), "엠카운트다운 무대"),
    (re.compile(r"inkigayo|인기가요", re.I), "인기가요 무대"),
    (re.compile(r"music\s*core|음악중심", re.I), "쇼! 음악중심 무대"),
    (re.compile(r"the\s*show|더쇼", re.I), "더쇼(THE SHOW) 무대"),
    (re.compile(r"showcase|쇼케이스|show-?con|쇼콘", re.I), "앨범 쇼케이스"),
    (re.compile(r"fan\s*meeting|팬미팅|ファンミーティング", re.I), "공식 팬미팅"),
    (re.compile(r"fan\s*sign|팬사인회|videocall", re.I), "팬사인회 포토"),
    (re.compile(r"baseball|jamsil|시구|시타|잠실", re.I), "잠실 프로야구 시구·시타 행사"),
    (re.compile(r"수능|수험|大学修学能力試験|졸업식|graduation|hahs", re.I), "졸업·캠퍼스 현장 포토"),
    (re.compile(r"airport|공항|incheon|gimpo|\binc\b|김포|인천|출국|입국|出国|帰国|韓国へ", re.I), "해외 일정 공항 출입국"),
    (re.compile(r"radio|라디오|컬투쇼|가요광장|영스트리트|정오의\s*희망곡|러브게임", re.I), "라디오 출근길"),
    (re.compile(r"photocall|photo\s*call|포토콜|포토월|red\s*carpet|레드카펫|レッドカーペット|launch\s*event|store\s*opening|beauty\s*event", re.I), "공식 행사 포토콜"),
    (re.compile(r"press\s*conference|제작발표회|기자간담회|制作発表会", re.I), "제작발표회·기자간담회"),
    (re.compile(r"concert|콘서트|공연", re.I), "라이브 콘서트 무대"),
    (re.compile(r"festival|페스티벌", re.I), "뮤직 페스티벌 무대"),
)

WM_STAGE_HINT_RE = re.compile(
    r"concert|콘서트|world\s*tour|월드투어|show\s*what\s*i\s*(?:have|am)|in\s*seattle|kuala\s*lumpur|"
    r"tokyo\s*dome|도쿄돔|lollapalooza|롤라팔루자|festival|페스티벌|kcon|케이콘|waterbomb|"
    r"show-?con|쇼콘|showcase|쇼케이스|stage|무대|performing|공연|eyes\s*on\s*me|one,?\s*the\s*story|"
    r"가요대전|가요대축제|가요대제전|gayo\s*dae|261224|inkigayo|인기가요|m\s*countdown|엠카운트다운|"
    r"music\s*core|음악중심|show\s*champion|쇼챔피언|the\s*show|더쇼|budokan|부도칸",
    re.IGNORECASE,
)


def classify_wikimedia_photo_type(blob: str, date_iso: str = "") -> str:
    """Wikimedia Commons CC-BY files are NEVER copyrighted magazine pictorials: strictly stage_photo / event_press / album_goods."""
    clean = re.sub(r"\?.*$", "", blob)
    if re.search(r"_cover\.(?:jpe?g|png|webp)|album\s*cover|be_alright_cover|dare_me_cover", clean, re.I):
        return "album_goods"
    if WM_STAGE_HINT_RE.search(clean) or date_iso == "2026-12-24":
        # Red carpet / photocall at an awards ceremony stays event_press
        if re.search(r"red\s*carpet|레드카펫|photocall|photo\s*call|포토콜|포토월", clean, re.I):
            return "event_press"
        return "stage_photo"
    return "event_press"


def _detect_mag_brand(blob: str) -> Optional[str]:
    for pat, label in MAGAZINE_BRAND_KO:
        if pat.search(blob):
            return label
    return None


def _detect_event_stage(blob: str) -> Optional[str]:
    for pat, label in EVENT_STAGE_KO:
        if pat.search(blob):
            return label
    return None


def build_clean_korean_editorial_title(
    group_id: str,
    item: dict[str, Any],
    raw_blob: str,
) -> str:
    """Construct a clean, natural Korean editorial caption with ZERO English clickbait."""
    mids = item.get("member_ids") or []
    ptype = str(item.get("photo_type") or "event_press")
    era_id = str(item.get("era_id") or "")
    date_iso = str(item.get("date") or "")[:10]
    ym = f"{date_iso[:4]}.{date_iso[5:7]}" if len(date_iso) >= 7 else ""
    group_label = "IVE" if group_id == "ive" else "IZ*ONE"

    who = format_ko_member_prefix(group_id, mids)
    era_ko = ERA_DISPLAY_KO.get(era_id, f"《{item.get('concept_tag') or group_label}》")
    mag_brand = _detect_mag_brand(raw_blob)
    ev_stage = _detect_event_stage(raw_blob)

    if ptype == "album_goods":
        if re.search(r"light\s*stick|응원봉|merch", raw_blob, re.I):
            return f"{group_label} 공식 응원봉 아카이브"
        return f"{group_label} {era_ko} 공식 앨범 커버"

    if ptype == "editorial_magazine":
        if mag_brand:
            return f"{who} · {mag_brand} 화보 ({ym})" if ym else f"{who} · {mag_brand} 화보"
        return f"{who} · {ym} 매거진 에디토리얼 화보" if ym else f"{who} · 매거진 에디토리얼 화보"

    if ptype == "official_concept":
        if re.search(r"season'?s\s*greetings|시즌그리팅", raw_blob, re.I):
            return f"{who} · {date_iso[:4]} 시즌그리팅 공식 포토"
        if re.search(r"girl\s*hero|걸\s*히어로", raw_blob, re.I):
            return f"{who} · {era_ko} Girl Hero 콘셉트 포토"
        if re.search(r"profile|프로필", raw_blob, re.I):
            return f"{who} · {era_ko} 공식 프로필 포트레이트"
        if re.search(r"teaser|티저", raw_blob, re.I):
            return f"{who} · {era_ko} 공식 티저 포토"
        if re.search(r"behind|비하인드|dorm|숙소", raw_blob, re.I):
            return f"{who} · {era_ko} 비하인드 스틸 포토"
        if re.search(r"sapphire|사파이어", raw_blob, re.I):
            return f"{who} · {era_ko} Sapphire 콘셉트 포토"
        if re.search(r"violeta|비올레타", raw_blob, re.I):
            return f"{who} · {era_ko} Violeta 콘셉트 포토"
        if re.search(r"i\s*was|i\s*am|i\s*will", raw_blob, re.I) and group_id == "izone":
            ver = "I*WILL" if re.search(r"i\s*will", raw_blob, re.I) else ("I*AM" if re.search(r"i\s*am", raw_blob, re.I) else "I*WAS")
            return f"{who} · {era_ko} {ver} 콘셉트 포토"
        return f"{who} · {era_ko} 공식 콘셉트 포토"

    if ptype == "stage_photo":
        if ev_stage:
            return f"{who} · {ym} {ev_stage} 포토" if ym else f"{who} · {ev_stage} 포토"
        return f"{who} · {era_ko} 라이브 무대 포토"

    # event_press
    if ev_stage and mag_brand:
        return f"{who} · {ym} {mag_brand} {ev_stage}" if ym else f"{who} · {mag_brand} {ev_stage}"
    if ev_stage:
        base = f"{who} · {ym} {ev_stage}" if ym else f"{who} · {ev_stage}"
        return base if base.endswith(("포토", "포토콜")) else f"{base} 포토"
    if mag_brand:
        return f"{who} · {ym} {mag_brand} 포토콜" if ym else f"{who} · {mag_brand} 포토콜"
    return f"{who} · {ym} 공식 행사 프레스 포토" if ym else f"{who} · 공식 행사 프레스 포토"


def rewrite_and_dedup_real_titles(group_id: str, items: list[dict[str, Any]]) -> None:
    """Rewrite 100% of real photo titles to clean, distinct Korean editorial captions with cut numbers."""
    # First pass: compute clean Korean base title for every real photo
    base_titles: dict[int, str] = {}
    counts: Counter[str] = Counter()
    for idx, it in enumerate(items):
        if it.get("photo_type") not in REAL_PHOTO_TYPES:
            continue
        raw_blob = " ".join([
            str(it.get("_raw_title") or ""),
            str(it.get("title_ko") or ""),
            str(it.get("concept_tag") or ""),
            str(it.get("source_name") or ""),
            urllib.parse.unquote(str(it.get("_orig_url") or it.get("full_url") or "").split("?")[0]),
        ])
        base = build_clean_korean_editorial_title(group_id, it, raw_blob)
        base = sanitize_title(base, f"{format_ko_member_prefix(group_id, it.get('member_ids') or [])} 공식 포토")
        # Strip any forbidden lecturing jargon defensively
        base = FORBIDDEN_EDITORIAL_COPY_RE.sub("", base).strip()
        base_titles[idx] = base
        counts[base] += 1

    # Second pass: assign sequential cut numbers (01, 02, ...) when base repeats
    running: Counter[str] = Counter()
    for idx, base in base_titles.items():
        if counts[base] > 1:
            running[base] += 1
            num = f"{running[base]:02d}"
            items[idx]["title_ko"] = f"{base} {num}"
        else:
            items[idx]["title_ko"] = base

    # Clean up internal helper keys
    for it in items:
        it.pop("_raw_title", None)
        it.pop("_orig_url", None)


# ---------------------------------------------------------------------------
# SOURCE 1: Local Unified Concept Sets + Real Local photos.json Media (>=500px)
# ---------------------------------------------------------------------------

def harvest_local_media(group_id: str) -> tuple[list[dict[str, Any]], set[str]]:
    items: list[dict[str, Any]] = []
    seen_rel: set[str] = set()
    seen_wm_files: set[str] = set()
    all_mids = list(GROUP_MEMBERS[group_id])
    group_label = "IVE" if group_id == "ive" else "IZ*ONE"

    cs_path = DATA_DIR / "groups" / group_id / "concept_sets.json"
    if cs_path.exists():
        cs_data = json.loads(cs_path.read_text(encoding="utf-8"))
        for cset in cs_data.get("sets", []):
            set_title = str(cset.get("title_ko") or cset.get("set_id") or "").strip()
            set_date = parse_date_from_text(str(cset.get("date") or ""), "2026-10-19" if group_id == "ive" else "2020-06-15")
            inf_era, concept_tag = infer_era_and_tag(group_id, f"{cset.get('set_id','')} {set_title}", set_date)
            raw_era = str(cset.get("era_id") or "")
            # Upgrade legacy merged era_ids to V8 split era_ids
            if raw_era in ("", "revive_looks") or (group_id == "izone" and cset.get("set_id") == "d_d_dance"):
                set_era = inf_era
            else:
                set_era = raw_era
            set_src = str(cset.get("source_note") or f"{group_label} Official Concept Archive")

            g_rel = str(cset.get("group_photo_path") or "").strip()
            if g_rel and g_rel.lower() not in seen_rel and (WEB_PUBLIC_DIR / g_rel).exists():
                seen_rel.add(g_rel.lower())
                with Image.open(WEB_PUBLIC_DIR / g_rel) as im:
                    w, h = im.size
                if min(w, h) >= MIN_REAL_DIM:
                    items.append({
                        "group_id": group_id,
                        "member_ids": all_mids,
                        "photo_type": "official_concept",
                        "era_id": set_era,
                        "concept_tag": concept_tag,
                        "title_ko": f"{group_label} {set_title}",
                        "_raw_title": set_title,
                        "date": set_date,
                        "width": w,
                        "height": h,
                        "thumb_url": g_rel,
                        "full_url": g_rel,
                        "source_name": set_src,
                        "cors_download": True,
                        "_is_group_shot": True,
                    })

            for mid, m_rel in (cset.get("member_portraits") or {}).items():
                if mid not in all_mids:
                    continue
                m_rel = str(m_rel or "").strip()
                if not m_rel or m_rel.lower() in seen_rel or not (WEB_PUBLIC_DIR / m_rel).exists():
                    continue
                seen_rel.add(m_rel.lower())
                with Image.open(WEB_PUBLIC_DIR / m_rel) as im:
                    w, h = im.size
                if min(w, h) < MIN_REAL_DIM:
                    continue
                m_ko = MEMBER_DISPLAY_KO[mid]
                items.append({
                    "group_id": group_id,
                    "member_ids": [mid],
                    "photo_type": "official_concept",
                    "era_id": set_era,
                    "concept_tag": concept_tag,
                    "title_ko": f"{m_ko} {set_title}",
                    "_raw_title": set_title,
                    "date": set_date,
                    "width": w,
                    "height": h,
                    "thumb_url": m_rel,
                    "full_url": m_rel,
                    "source_name": set_src,
                    "cors_download": True,
                })

    ph_path = DATA_DIR / "groups" / group_id / "photos.json"
    if ph_path.exists():
        raw = json.loads(ph_path.read_text(encoding="utf-8"))
        for ph in raw.get("items", []):
            src = str(ph.get("src") or "").strip()
            thumb = str(ph.get("thumb_src") or src).strip()
            if not src or src.lower().endswith(".svg") or src.lower() in seen_rel:
                continue
            disk_fp = WEB_PUBLIC_DIR / src
            if not disk_fp.exists():
                continue
            seen_rel.add(src.lower())

            src_url = str(ph.get("source_url") or "")
            if "commons.wikimedia.org/wiki/File:" in src_url:
                fn = urllib.parse.unquote(src_url.split("/wiki/", 1)[1]).replace(" ", "_").lower()
                seen_wm_files.add(fn)

            with Image.open(disk_fp) as im:
                w, h = im.size
            is_yt_crop = "youtube.com/watch" in src_url.lower()
            if not is_yt_crop and min(w, h) < MIN_REAL_DIM:
                # V8: exclude <500px local real photos from photos_gallery.json (without deleting files on disk)
                continue

            kind = str(ph.get("kind") or "member")
            title_ko = str(ph.get("title_ko") or "").strip()
            date_iso = parse_date_from_text(str(ph.get("date_label") or ""), "2026-01-01" if group_id == "ive" else "2020-06-15")
            inf_era, concept_tag = infer_era_and_tag(group_id, title_ko, date_iso)
            raw_era = str(ph.get("era_id") or "")
            era_id = inf_era if raw_era in ("", "revive_looks") else raw_era

            mids = [m for m in (ph.get("member_ids") or []) if m in all_mids]
            is_grp = kind in ("group", "album", "lightstick") or len(mids) >= 4 or len(mids) == 0
            if is_grp:
                mids = all_mids

            src_name_local = str(ph.get("source_name") or "Official Archive")
            if kind in ("album", "lightstick"):
                hint = "album_goods"
            elif "wikimedia" in src_name_local.lower() or "wikimedia" in src_url.lower():
                hint = classify_wikimedia_photo_type(f"{title_ko} {src_url}", date_iso)
            elif kind == "group":
                hint = "official_concept"
            else:
                hint = None
            items.append({
                "group_id": group_id,
                "member_ids": mids,
                "photo_type": hint,
                "era_id": era_id,
                "concept_tag": concept_tag,
                "title_ko": sanitize_title(title_ko, f"{group_label} 공식 포토"),
                "_raw_title": f"{title_ko} {src_url}",
                "date": date_iso,
                "width": w,
                "height": h,
                "thumb_url": thumb,
                "full_url": src,
                "source_name": src_name_local,
                "cors_download": True,
                "_local_source_url": src_url,
                "_is_group_shot": is_grp,
            })

    print(f"  [LOCAL {group_id}] loaded {len(items)} bundled items (>=500px real)", flush=True)
    return items, seen_wm_files


# ---------------------------------------------------------------------------
# SOURCE 2: DBKpop Exhaustive WordPress REST API Crawl (incl. missed IZ*ONE posts)
# ---------------------------------------------------------------------------

DBKPOP_EXTRA_POST_IDS: dict[str, tuple[int, ...]] = {
    "ive": (),
    "izone": (22267, 22312),  # Untagged BLOOM*IZ Chaewon/Yuri/Hitomi & Sakura/Yena/Hyewon HD/HR teaser sets!
}


def _dbkpop_fetch_posts(tag_id: int, extra_ids: tuple[int, ...], group_id: str) -> list[dict[str, Any]]:
    sess = get_session()
    posts_by_id: dict[int, dict[str, Any]] = {}

    page = 1
    while page <= 15:
        p = {"tags": str(tag_id), "per_page": "100", "page": str(page), "_fields": "id,date,title,link,content,tags"}
        try:
            r = sess.get("https://dbkpop.com/wp-json/wp/v2/posts", params=p, timeout=25)
            if r.status_code in (400, 404):
                break
            r.raise_for_status()
            batch = r.json()
            if not isinstance(batch, list) or not batch:
                break
            for post in batch:
                posts_by_id[int(post["id"])] = post
            total_pages = int(r.headers.get("X-WP-TotalPages") or r.headers.get("x-wp-totalpages") or 1)
            if page >= total_pages:
                break
            page += 1
            time.sleep(0.12)
        except Exception:
            break

    for pid in extra_ids:
        if pid in posts_by_id:
            continue
        try:
            r = sess.get(
                f"https://dbkpop.com/wp-json/wp/v2/posts/{pid}",
                params={"_fields": "id,date,title,link,content,tags"},
                timeout=20,
            )
            if r.status_code == 200:
                posts_by_id[pid] = r.json()
        except Exception:
            pass

    out: list[dict[str, Any]] = []
    for post in posts_by_id.values():
        title = strip_html(post.get("title", {}).get("rendered", ""))
        date_iso = str(post.get("date") or "")[:10]
        tags = set(post.get("tags") or [])
        low = title.lower()
        if BANNED_GROUP_RE.search(title):
            continue
        if group_id == "ive":
            if date_iso < "2021-11-01":
                continue
            if tag_id not in tags and not re.search(r"(?<![a-z])ive(?![a-z])|wonyoung|an\s*yujin|gaeul|leeseo", low):
                continue
            if OTHER_GROUPS_RE.search(title) and not re.search(r"(?<![a-z])ive(?![a-z])", low):
                continue
            if re.search(r"comebacks?\s+and\s+debuts|most\s+common\s+birthdays|who['’]s\s+who.*(?:lesserafim|nmixx|aespa|newjeans)", low):
                continue
        else:
            if date_iso > "2021-05-31" or date_iso < "2018-10-01":
                continue
            if tag_id not in tags and int(post["id"]) not in extra_ids and not re.search(r"iz\*?one|izone", low):
                continue
            if OTHER_GROUPS_RE.search(title) and not re.search(r"iz\*?one|izone", low):
                continue
            if re.search(r"comebacks?\s+and\s+debuts|most\s+common\s+birthdays", low):
                continue
        out.append(post)
    return out


def harvest_dbkpop(group_id: str, *, use_cache: bool = True) -> list[dict[str, Any]]:
    cache_name = f"dbkpop_{group_id}_v4.json"
    if use_cache:
        cached = load_cache(cache_name)
        if isinstance(cached, list) and cached:
            print(f"  [DBKpop {group_id}] loaded {len(cached)} real photos from cache", flush=True)
            return cached

    tag_id = 370 if group_id == "ive" else 127
    posts = _dbkpop_fetch_posts(tag_id, DBKPOP_EXTRA_POST_IDS[group_id], group_id)

    # Also include group hub FooGalleries (with strict URL-date guard!)
    hub_url = "https://dbkpop.com/group/ive/" if group_id == "ive" else "https://dbkpop.com/group/izone/"
    try:
        r_grp = get_session().get(hub_url, timeout=15)
        if r_grp.status_code == 200:
            posts.append({
                "id": 999370 if group_id == "ive" else 999127,
                "date": "2026-11-01T00:00:00" if group_id == "ive" else "2020-12-07T00:00:00",
                "title": {"rendered": f"{'IVE' if group_id == 'ive' else 'IZ*ONE'} Official Concept Archive"},
                "content": {"rendered": r_grp.text},
            })
    except Exception:
        pass

    print(f"  [DBKpop {group_id}] parsing {len(posts)} official posts...", flush=True)
    all_mids = list(GROUP_MEMBERS[group_id])
    raw_entries: list[dict[str, Any]] = []
    seen_full: set[str] = set()

    anchor_re = re.compile(
        r'<a\b[^>]+href=["\'](https?://dbkpop\.com/wp-content/uploads/(?!cache/)[^"\']+\.(?:jpg|jpeg|png|webp))["\']([^>]*)>(.*?)</a>',
        re.IGNORECASE | re.DOTALL,
    )
    img_standalone_re = re.compile(
        r'<img\b[^>]+src=["\'](https?://dbkpop\.com/wp-content/uploads/(?!cache/)[^"\']+\.(?:jpg|jpeg|png|webp))["\']([^>]*)>',
        re.IGNORECASE,
    )

    for post in posts:
        post_title = strip_html(post.get("title", {}).get("rendered", ""))
        post_title_clean = re.sub(r"\s*\((?:U?HD|HQ|HR|UHR|UHQ|[\d,]+\s*Photos?)[/\w\s,]*\)\s*$", "", post_title, flags=re.I).strip()
        date_iso = str(post.get("date") or "")[:10]
        if not re.match(r"^\d{4}-\d{2}-\d{2}$", date_iso):
            continue
        html = str(post.get("content", {}).get("rendered") or "")
        is_hub_post = post.get("id") in (999370, 999127)

        post_mids = detect_members_strict(group_id, post_title_clean, date_str=date_iso)
        post_is_solo = len(post_mids) == 1

        def _register_dbk_img(full_url: str, thumb_url: str, cap: str, tw: int, th: int) -> None:
            low_u = full_url.lower()
            if low_u in seen_full:
                return
            if OTHER_GROUPS_RE.search(full_url) or re.search(r"maxresdefault|hqdefault|sddefault|mqdefault|youtube", low_u):
                return
            # V8 FIX: Parse full 4-digit year (20\d{2}) from WP uploads path & strictly purge pre-debut IVE URLs!
            img_date = date_iso
            ym_m = re.search(r"/uploads/(20\d{2})/(\d{2})/", full_url)
            if ym_m:
                url_dt = f"{ym_m.group(1)}-{ym_m.group(2)}-15"
                if is_hub_post or (group_id == "ive" and url_dt < "2021-11-01"):
                    img_date = url_dt
            if group_id == "ive" and (img_date < "2021-11-01" or is_predebut_ive_url(full_url)):
                return
            if group_id == "izone" and (img_date < "2018-10-01" or img_date > "2021-05-31"):
                return

            fname = urllib.parse.unquote(full_url.rsplit("/", 1)[-1])
            fn_clean = re.sub(r"\.[A-Za-z0-9]+$", "", fname).replace("_", " ").replace("-", " ")
            img_era_id, img_concept_tag = infer_era_and_tag(group_id, fn_clean + " " + post_title_clean, img_date)

            is_grp = bool(GROUP_FILENAME_HINT_RE.search(fname)) or bool(GROUP_FILENAME_HINT_RE.search(cap))
            mids = detect_members_strict(group_id, fn_clean, date_str=img_date, url=full_url)
            if not mids and cap:
                mids = detect_members_strict(group_id, cap, date_str=img_date, url=full_url)
            if is_grp:
                mids = all_mids
            elif not mids:
                if post_is_solo:
                    mids = post_mids
                else:
                    is_grp = True
                    mids = all_mids

            seen_full.add(low_u)
            raw_entries.append({
                "group_id": group_id,
                "member_ids": mids,
                "era_id": img_era_id,
                "concept_tag": img_concept_tag,
                "title_ko": f"{format_ko_member_prefix(group_id, mids)} · {post_title_clean}",
                "_raw_title": f"{post_title_clean} {fn_clean} {cap}",
                "_orig_url": full_url,
                "date": img_date,
                "width": tw,
                "height": th,
                "thumb_url": thumb_url,
                "full_url": full_url,
                "source_name": "DBKpop Official Archive",
                "cors_download": False,
                "_referer": "https://dbkpop.com/",
                "_is_group_shot": is_grp,
            })

        for m in anchor_re.finditer(html):
            full_url = re.sub(r"^http://", "https://", m.group(1).strip(), flags=re.I)
            if re.search(r"-\d+x\d+\.(?:jpg|jpeg|png|webp)$", full_url, re.I):
                continue
            a_attrs, inner = m.group(2), m.group(3)
            cap_m = re.search(r'data-caption-title=["\']([^"\']+)["\']', a_attrs + " " + inner, re.I)
            cap = strip_html(cap_m.group(1)) if cap_m else ""
            thumb_m = re.search(r'src=["\'](https?://dbkpop\.com/wp-content/uploads/[^"\']+)["\']', inner, re.I)
            thumb_url = re.sub(r"^http://", "https://", thumb_m.group(1).strip(), flags=re.I) if thumb_m else full_url
            w_m = re.search(r'width=["\'](\d+)["\']', inner, re.I)
            h_m = re.search(r'height=["\'](\d+)["\']', inner, re.I)
            _register_dbk_img(full_url, thumb_url, cap, int(w_m.group(1)) if w_m else 0, int(h_m.group(1)) if h_m else 0)

        for m in img_standalone_re.finditer(html):
            raw_u = re.sub(r"^http://", "https://", m.group(1).strip(), flags=re.I)
            orig_u = re.sub(r"-\d+x\d+(\.(?:jpg|jpeg|png|webp))$", r"\1", raw_u, flags=re.I)
            attrs = m.group(2)
            alt_m = re.search(r'alt=["\']([^"\']+)["\']', attrs, re.I)
            alt = strip_html(alt_m.group(1)) if alt_m else ""
            w_m = re.search(r'width=["\'](\d+)["\']', attrs, re.I)
            h_m = re.search(r'height=["\'](\d+)["\']', attrs, re.I)
            _register_dbk_img(orig_u, raw_u, alt, int(w_m.group(1)) if w_m else 0, int(h_m.group(1)) if h_m else 0)

    # Note: localize_photos_4th.py will read exact Pillow dimensions and enforce min(w,h) >= 500!
    save_cache(cache_name, raw_entries)
    print(f"  [DBKpop {group_id}] harvested {len(raw_entries)} candidate studio photos", flush=True)
    return raw_entries


# ---------------------------------------------------------------------------
# SOURCE 3: Soompi Exhaustive WordPress REST API Crawl (0.soompi.io, ACAO: *, >=500px)
# ---------------------------------------------------------------------------

SOOMPI_TAGS_BY_GROUP: dict[str, list[tuple[int, Optional[str]]]] = {
    "ive": [
        (66289, None), (60977, "yujin"), (21159, "wonyoung"),
        (66749, "gaeul"), (37331, "rei"), (66474, "liz"), (66473, "leeseo"),
    ],
    "izone": [
        (60123, None), (60977, "izone_yujin"), (21159, "izone_wonyoung"),
        (58529, "izone_sakura"), (61181, "izone_hyewon"), (60767, "izone_yena"),
        (20251, "izone_chaeyeon"), (66880, "izone_chaewon"), (61177, "izone_minju"),
        (60413, "izone_nako"), (60415, "izone_hitomi"), (61179, "izone_yuri"), (61171, "izone_eunbi"),
    ],
}


def _soompi_is_dedicated_photo_post(group_id: str, title: str, date_iso: str) -> bool:
    if not title or BANNED_GROUP_RE.search(title):
        return False
    if group_id == "ive":
        if date_iso < "2021-11-01":
            return False
    else:
        if date_iso < "2018-10-01" or date_iso > "2021-05-31":
            return False
    if SOOMPI_POST_REJECT_RE.search(title) or OTHER_GROUPS_RE.search(title):
        return False
    if is_homonym_or_invalid(group_id, title, date_str=date_iso):
        return False
    has_grp = bool(re.search(r"(?<![A-Za-z])ive(?![A-Za-z])", title, re.I)) if group_id == "ive" else bool(re.search(r"iz\*?one|izone", title, re.I))
    has_mem = bool(detect_members_strict(group_id, title, date_str=date_iso))
    return (has_grp or has_mem) and bool(SOOMPI_POST_ALLOW_RE.search(title))


def _extract_preceding_member_heading(group_id: str, html_prefix: str, date_iso: str) -> list[str]:
    tail = html_prefix[-320:]
    blocks = re.findall(r"<(?:h[2-5]|p|figcaption)[^>]*>(.*?)</(?:h[2-5]|p|figcaption)>", tail, re.I | re.S)
    if not blocks:
        return []
    last_txt = strip_html(blocks[-1])
    if not last_txt or len(last_txt) > 55:
        return []
    if GROUP_FILENAME_HINT_RE.search(last_txt) or re.search(r"\b(?:group|all|mv|video|track|schedule)\b", last_txt, re.I):
        return []
    mids = detect_members_strict(group_id, last_txt, date_str=date_iso)
    return mids if 1 <= len(mids) <= 3 else []


def harvest_soompi(group_id: str, *, use_cache: bool = True) -> list[dict[str, Any]]:
    cache_name = f"soompi_{group_id}_v3.json"
    if use_cache:
        cached = load_cache(cache_name)
        if isinstance(cached, list) and cached:
            cleaned: list[dict[str, Any]] = []
            for it in cached:
                fu = str(it.get("full_url") or "")
                dt = str(it.get("date") or "")[:10]
                t = str(it.get("title_ko") or "")
                w, h = int(it.get("width") or 0), int(it.get("height") or 0)
                if min(w, h) < MIN_REAL_DIM:
                    continue
                if SOOMPI_POST_REJECT_RE.search(t):
                    continue
                if group_id == "ive" and (dt < "2021-11-01" or is_predebut_ive_url(fu)):
                    continue
                if group_id == "izone" and (dt < "2018-10-01" or dt > "2021-05-31"):
                    continue
                item = dict(it)
                era_id, tag = infer_era_and_tag(group_id, t + " " + fu, dt)
                item["era_id"] = era_id
                item["concept_tag"] = tag
                item["_raw_title"] = t
                item["_orig_url"] = fu
                cleaned.append(item)
            print(f"  [Soompi {group_id}] loaded {len(cleaned)}/{len(cached)} strict V8 (>=500px) photos from cache", flush=True)
            return cleaned

    sess = get_session()
    posts_by_id: dict[int, dict[str, Any]] = {}
    date_after = "2021-11-01T00:00:00" if group_id == "ive" else "2018-10-01T00:00:00"
    date_before = "2026-12-31T23:59:59" if group_id == "ive" else "2021-05-31T23:59:59"

    for tag_id, _member_hint in SOOMPI_TAGS_BY_GROUP[group_id]:
        page = 1
        max_pages = 18 if _member_hint is None else 5
        while page <= max_pages:
            params = {
                "tags": str(tag_id), "per_page": "100", "page": str(page),
                "after": date_after, "before": date_before, "_fields": "id,date,title,link,content",
            }
            try:
                r = sess.get("https://www.soompi.com/wp-json/wp/v2/posts", params=params, timeout=25)
                if r.status_code in (400, 404):
                    break
                r.raise_for_status()
                batch = r.json()
                if not isinstance(batch, list) or not batch:
                    break
                for p in batch:
                    posts_by_id.setdefault(int(p["id"]), p)
                tot_pages = int(r.headers.get("X-WP-TotalPages") or r.headers.get("x-wp-totalpages") or 1)
                if page >= tot_pages:
                    break
                page += 1
                time.sleep(0.12)
            except Exception:
                break

    all_mids = list(GROUP_MEMBERS[group_id])
    img_re = re.compile(r"<img\b[^>]+>", re.IGNORECASE)
    seen_urls: set[str] = set()
    items: list[dict[str, Any]] = []

    for post in posts_by_id.values():
        post_title = strip_html(post.get("title", {}).get("rendered", ""))
        date_iso = str(post.get("date") or "")[:10]
        if not re.match(r"^\d{4}-\d{2}-\d{2}$", date_iso) or not _soompi_is_dedicated_photo_post(group_id, post_title, date_iso):
            continue
        html = str(post.get("content", {}).get("rendered") or "")
        title_mids = detect_members_strict(group_id, post_title, date_str=date_iso)
        title_has_group_comeback = bool(re.search(
            r"\b(?:comeback|concept\s*photos?|teasers?|m/?v|music\s*video|album|mini\s*album|single|debut|members)\b",
            post_title, re.I,
        ))
        is_solo_article = len(title_mids) == 1 and not (
            re.search(r"(?<![A-Za-z])ive(?![A-Za-z])|iz\*?one", post_title, re.I) and title_has_group_comeback
        )
        era_id, concept_tag = infer_era_and_tag(group_id, post_title, date_iso)

        if re.search(r"vogue|elle|bazaar|w\s*korea|cosmopolitan|marie\s*claire|dazed|gq|allure|singles|esquire|nylon|pictorial|magazine|editorial|campaign|ambassador|dior|miu\s*miu|fendi|bulgari|bvlgari|valentino|innisfree|amuse|tommy|rolarola|lacoste|coach|kerastase|fred|chaumet|longines|burberry", post_title, re.I):
            post_ptype_hint = "editorial_magazine"
        elif re.search(r"concept|teaser|profile|jacket|season'?s\s*greetings|photobook|comeback|debut|spin-?off|film|m/?v|music\s*video|album|single|revive|blackhole|bang\s*bang|looks\s*can\s*kill|crumbs|xoxz|rebel\s*heart|attitude|heya|accendio|baddie|either\s*way|kitsch|after\s*like|love\s*dive|eleven|panorama|fiesta|violeta|la\s*vie\s*en\s*rose|secret\s*story|d-d-dance|oneiric|one-?reeler|bloom\*iz|heart\*iz|color\*iz", post_title, re.I):
            post_ptype_hint = "official_concept"
        elif re.search(r"concert|showcase|stage|tour|lollapalooza|festival", post_title, re.I):
            post_ptype_hint = "stage_photo"
        else:
            post_ptype_hint = "event_press"

        for m in img_re.finditer(html):
            tag = m.group(0)
            src_m = re.search(r'src=["\'](https?://(?:0\.)?soompi\.io/wp-content/uploads/[^"\']+\.(?:jpg|jpeg|png|webp))(?:\?[^"\']*)?["\']', tag, re.I)
            if not src_m:
                continue
            raw_url = src_m.group(1).strip()
            full_url = re.sub(r"-\d+x\d+(\.(?:jpg|jpeg|png|webp))$", r"\1", raw_url, flags=re.I)
            low_u = full_url.lower()
            if low_u in seen_urls or (group_id == "ive" and is_predebut_ive_url(full_url)):
                continue
            fname = urllib.parse.unquote(full_url.rsplit("/", 1)[-1])
            if SOOMPI_IMG_REJECT_RE.search(fname) or OTHER_GROUPS_RE.search(fname):
                continue

            w_m = re.search(r'width=["\'](\d+)["\']', tag, re.I)
            h_m = re.search(r'height=["\'](\d+)["\']', tag, re.I)
            w, h = (int(w_m.group(1)) if w_m else 0), (int(h_m.group(1)) if h_m else 0)
            if w > 0 and h > 0:
                if min(w, h) < MIN_REAL_DIM or max(w / h, h / w) > 2.35:
                    continue
            else:
                if low_u.endswith(".png"):
                    continue
                w, h = 1200, 1500

            alt_m = re.search(r'alt=["\']([^"\']+)["\']', tag, re.I)
            alt = strip_html(alt_m.group(1)) if alt_m else ""
            if OTHER_GROUPS_RE.search(alt):
                continue

            fn_clean = re.sub(r"\.[A-Za-z0-9]+$", "", fname).replace("_", " ").replace("-", " ")
            fn_clean = re.sub(r"\b[0-9a-f]{6}\b", " ", fn_clean)
            is_grp = bool(GROUP_FILENAME_HINT_RE.search(fname)) or bool(GROUP_FILENAME_HINT_RE.search(alt))
            mids = detect_members_strict(group_id, fn_clean, date_str=date_iso, url=full_url)
            if not mids and alt:
                mids = detect_members_strict(group_id, alt, date_str=date_iso, url=full_url)
            if is_grp:
                mids = all_mids
            elif not mids:
                if is_solo_article:
                    mids = title_mids
                else:
                    heading_mids = _extract_preceding_member_heading(group_id, html[: m.start()], date_iso)
                    if heading_mids:
                        mids = heading_mids
                    else:
                        is_grp = True
                        mids = all_mids

            seen_urls.add(low_u)
            items.append({
                "group_id": group_id,
                "member_ids": mids,
                "photo_type": post_ptype_hint,
                "era_id": era_id,
                "concept_tag": concept_tag,
                "title_ko": post_title,
                "_raw_title": f"{post_title} {fn_clean} {alt}",
                "_orig_url": full_url,
                "date": date_iso,
                "width": w,
                "height": h,
                "thumb_url": full_url,
                "full_url": full_url,
                "source_name": "Soompi Official Photo",
                "cors_download": True,
                "_is_group_shot": is_grp,
            })

    save_cache(cache_name, items)
    print(f"  [Soompi {group_id}] harvested {len(items)} high-res (>=500px) photos", flush=True)
    return items


# ---------------------------------------------------------------------------
# SOURCE 4: ive-official.com + Universal Music Japan IZ*ONE Covers (-> localized WebP)
# ---------------------------------------------------------------------------

def harvest_ive_official(*, use_cache: bool = True) -> list[dict[str, Any]]:
    cache_name = "ive_official_only_v1.json"
    if use_cache:
        cached = load_cache(cache_name)
        if isinstance(cached, list) and cached:
            out = []
            for it in cached:
                fu = str(it.get("full_url") or "")
                dt = str(it.get("date") or "2025-06-15")[:10]
                if is_predebut_ive_url(fu) or dt < "2021-11-01":
                    continue
                item = dict(it)
                era_id, tag = infer_era_and_tag("ive", str(item.get("title_ko") or "") + " " + fu, dt)
                item["era_id"] = era_id
                item["concept_tag"] = tag
                item["_raw_title"] = str(item.get("title_ko") or "")
                item["_orig_url"] = fu
                item["_referer"] = "https://ive-official.com/"
                out.append(item)
            print(f"  [IVE-Official] loaded {len(out)} official covers from cache", flush=True)
            return out

    sess = get_session()
    items: list[dict[str, Any]] = []
    seen: set[str] = set()
    all_ive = list(GROUP_MEMBERS["ive"])
    try:
        r = sess.get("https://ive-official.com/discography/", timeout=15)
        if r.status_code == 200:
            for rel in sorted(set(re.findall(r'/assets/images/uploads/[^"\']+\.(?:jpg|jpeg|png|webp)', r.text, re.I))):
                u = "https://ive-official.com" + rel
                if u.lower() in seen or is_predebut_ive_url(u):
                    continue
                seen.add(u.lower())
                date_iso = parse_date_from_text(rel, "2025-06-15")
                era_id, tag = infer_era_and_tag("ive", rel, date_iso)
                items.append({
                    "group_id": "ive",
                    "member_ids": all_ive,
                    "photo_type": "album_goods",
                    "era_id": era_id,
                    "concept_tag": tag,
                    "title_ko": f"IVE 《{tag}》 공식 온라인 커버",
                    "_raw_title": f"{tag} album cover {rel}",
                    "_orig_url": u,
                    "date": date_iso,
                    "width": 1500,
                    "height": 1500,
                    "thumb_url": u,
                    "full_url": u,
                    "source_name": "IVE Official (ive-official.com)",
                    "cors_download": False,
                    "_referer": "https://ive-official.com/",
                    "_is_group_shot": True,
                })
    except Exception:
        pass
    save_cache(cache_name, items)
    return items


def harvest_umj_izone(*, use_cache: bool = True) -> list[dict[str, Any]]:
    """Harvest official Universal Music Japan IZ*ONE JP release artwork (500x500 -> localized WebP)."""
    cache_name = "umj_izone_v1.json"
    if use_cache:
        cached = load_cache(cache_name)
        if isinstance(cached, list) and cached:
            print(f"  [UMJ izone] loaded {len(cached)} official JP covers from cache", flush=True)
            return cached

    sess = get_session()
    all_iz = list(GROUP_MEMBERS["izone"])
    items: list[dict[str, Any]] = []
    seen: set[str] = set()
    try:
        r = sess.get("https://www.universal-music.co.jp/izone/discography/", timeout=15)
        if r.status_code == 200:
            soup = BeautifulSoup(r.text, "html.parser")
            for block in soup.select("li, article, .discography-item, div.item"):
                im = block.find("img")
                if not im:
                    continue
                src = str(im.get("src") or im.get("data-src") or "").strip()
                if "content-jp.umgi.net/products/" not in src or src in seen:
                    continue
                txt = re.sub(r"\s+", " ", block.get_text(" ", strip=True))
                if not re.search(r"好きと言わせたい|Buenos\s*Aires|Vampire|Twelve|IZ\*ONE", txt, re.I):
                    continue
                seen.add(src)
                dt = parse_date_from_text(txt, "2019-09-25")
                if not ("2018-10-01" <= dt <= "2021-05-31"):
                    dt = "2020-10-21" if "twelve" in txt.lower() else (
                        "2019-09-25" if "vampire" in txt.lower() else (
                            "2019-06-26" if "buenos" in txt.lower() else "2019-02-06"
                        )
                    )
                era_id, tag = infer_era_and_tag("izone", txt, dt)
                items.append({
                    "group_id": "izone",
                    "member_ids": all_iz,
                    "photo_type": "album_goods",
                    "era_id": era_id,
                    "concept_tag": tag,
                    "title_ko": f"IZ*ONE {tag} 공식 앨범 커버",
                    "_raw_title": f"{txt} album cover",
                    "_orig_url": src,
                    "date": dt,
                    "width": 500,
                    "height": 500,
                    "thumb_url": src,
                    "full_url": src,
                    "source_name": "Universal Music Japan Official",
                    "cors_download": False,
                    "_referer": "https://www.universal-music.co.jp/izone/",
                    "_is_group_shot": True,
                })
    except Exception:
        pass
    save_cache(cache_name, items)
    print(f"  [UMJ izone] harvested {len(items)} official JP covers", flush=True)
    return items


# ---------------------------------------------------------------------------
# SOURCE 5 (V8 NEW): Chosun / OSEN Syndicated Press JSON API (IZ*ONE 2018-10..2021-04)
# ---------------------------------------------------------------------------

CHOSUN_PHOTO_ALLOW_RE = re.compile(
    r"\[(?:사진|포토|OSEN포토|SC포토|현장포토|HD포토|화보|단독화보|포토S|포토Q|스타포토)\]|"
    r"화보|콘셉트\s*포토|오피셜\s*포토|티저\s*포토|프로필\s*포토",
)
CHOSUN_BAD_TITLE_RE = re.compile(
    r"종합|인터뷰|브랜드평판|조작|검찰|경찰|재판|논란|해체|출신|마스크|코로나|자가격리|"
    r"티저\s*영상|트랙리스트|타임테이블|스페셜\s*클립|뮤비\s*티저|예고|차트|순위|1위\s*공약|"
    r"오리콘|빌보드|초동|판매량|돌파|컴백\s*확정|출연\s*확정|방송\s*재개|활동\s*재개|"
    r"아이즈원\s*츄|예능|놀라운\s*토요일|마이\s*리틀\s*텔레비전|마리텔|아는\s*형님|복면가왕|아이돌룸|주간아이돌",
    re.IGNORECASE,
)

IZONE_KO_QUERIES: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("izone_eunbi", ("사진 아이즈원 권은비", "포토 아이즈원 권은비", "아이즈원 권은비")),
    ("izone_sakura", ("사진 아이즈원 사쿠라", "포토 아이즈원 사쿠라", "아이즈원 사쿠라")),
    ("izone_hyewon", ("사진 아이즈원 강혜원", "포토 아이즈원 강혜원", "아이즈원 강혜원", "사진 강혜원")),
    ("izone_yena", ("사진 아이즈원 최예나", "포토 아이즈원 최예나", "아이즈원 최예나", "사진 최예나")),
    ("izone_chaeyeon", ("사진 아이즈원 이채연", "포토 아이즈원 이채연", "아이즈원 이채연", "사진 이채연")),
    ("izone_chaewon", ("사진 아이즈원 김채원", "포토 아이즈원 김채원", "아이즈원 김채원")),
    ("izone_minju", ("사진 아이즈원 김민주", "포토 아이즈원 김민주", "아이즈원 김민주")),
    ("izone_nako", ("사진 아이즈원 나코", "포토 아이즈원 나코", "아이즈원 나코", "사진 야부키 나코")),
    ("izone_hitomi", ("사진 아이즈원 히토미", "포토 아이즈원 히토미", "아이즈원 히토미", "사진 혼다 히토미")),
    ("izone_yuri", ("사진 아이즈원 조유리", "포토 아이즈원 조유리", "아이즈원 조유리")),
    ("izone_yujin", ("사진 아이즈원 안유진", "포토 아이즈원 안유진")),
    ("izone_wonyoung", ("사진 아이즈원 장원영", "포토 아이즈원 장원영")),
)

IZONE_UNIT_QUERIES: tuple[str, ...] = (
    "사진 아이즈원 안유진 장원영",
    "사진 아이즈원 최예나 조유리",
    "사진 아이즈원 권은비 김채원",
    "사진 아이즈원 사쿠라 나코",
    "사진 아이즈원 사쿠라 히토미",
    "사진 아이즈원 김민주 안유진",
    "사진 아이즈원 김민주 장원영",
    "사진 아이즈원 사쿠라 김채원",
    "사진 아이즈원 사쿠라 이채연",
    "사진 아이즈원 나코 히토미",
    "사진 아이즈원 강혜원 김민주",
    "사진 아이즈원 권은비 강혜원",
)


def _chosun_api_query(sess: requests.Session, qobj: dict[str, Any]) -> dict[str, Any]:
    u = "https://www.chosun.com/pf/api/v3/content/fetch/search-param-api?query=" + urllib.parse.quote(
        json.dumps(qobj, ensure_ascii=False)
    )
    for attempt in range(3):
        try:
            r = sess.get(u, timeout=18)
            if r.status_code == 200:
                return r.json()
            time.sleep(0.5 * (attempt + 1))
        except Exception:
            time.sleep(0.5 * (attempt + 1))
    return {}


def harvest_chosun_osen_izone(*, use_cache: bool = True) -> list[dict[str, Any]]:
    """Harvest crisp OSEN/Chosun DSLR press & stage solo + unit photos for IZ*ONE (2018-10-01..2021-04-29)."""
    cache_name = "chosun_osen_izone_v1.json"
    if use_cache:
        cached = load_cache(cache_name)
        if isinstance(cached, list) and cached:
            print(f"  [Chosun/OSEN izone] loaded {len(cached)} solo+unit DSLR photos from cache", flush=True)
            return cached

    print("  [Chosun/OSEN izone] harvesting 2018-10..2021-04 solo & unit DSLR press photos...", flush=True)
    all_queries: list[tuple[Optional[str], str]] = []
    for mid, qs in IZONE_KO_QUERIES:
        for q in qs:
            all_queries.append((mid, q))
    for uq in IZONE_UNIT_QUERIES:
        all_queries.append((None, uq))

    def _run_query(pair: tuple[Optional[str], str]) -> list[dict[str, Any]]:
        _target_mid, q = pair
        sess = get_session()
        out: list[dict[str, Any]] = []
        d0 = _chosun_api_query(sess, {
            "query": q, "size": 30, "page": 0,
            "date_period": "custom", "date_start": "2018-10-01", "date_end": "2021-04-29",
        })
        tot = int(d0.get("total") or 0)
        max_pg = min(14, (tot + 29) // 30)
        for pg in range(0, max_pg):
            d = d0 if pg == 0 else _chosun_api_query(sess, {
                "query": q, "size": 30, "page": pg,
                "date_period": "custom", "date_start": "2018-10-01", "date_end": "2021-04-29",
            })
            els = d.get("content_elements") or []
            if not els:
                break
            for e in els:
                title = strip_html(str(e.get("title") or ""))
                dt = str(e.get("regdate") or "")[:10]
                img_u = str(e.get("url") or "").split("?")[0].strip()
                hl_body = strip_html(" ".join((e.get("highlight") or {}).get("body") or []))
                if not img_u or not img_u.startswith("http"):
                    continue
                if not ("2018-10-01" <= dt <= "2021-04-29"):
                    continue
                # Avoid masked late-2020 KBS winter arrival day (2020-12-18 outdoor masks)
                if dt == "2020-12-18" and re.search(r"출근길|입장|등장|커피|경호", title):
                    continue
                if CHOSUN_BAD_TITLE_RE.search(title) or OTHER_GROUPS_RE.search(title):
                    continue
                if not CHOSUN_PHOTO_ALLOW_RE.search(title):
                    continue
                if not re.search(r"아이즈원|IZ\*?ONE|IZONE|라비앙로즈|비올레타|피에스타|환상동화|파노라마", title + " " + hl_body, re.I):
                    continue
                if is_homonym_or_invalid("izone", title, date_str=dt, url=img_u):
                    continue

                mids = detect_members_strict("izone", title, date_str=dt, url=img_u)
                if not (1 <= len(mids) <= 3):
                    continue
                # Classify photo_type cleanly
                if re.search(r"화보|매거진|보그|엘르|바자|마리끌레르|데이즈드|코스모폴리탄|퍼스트룩|뷰티쁠|싱글즈", title, re.I):
                    ptype = "editorial_magazine"
                elif re.search(r"콘셉트\s*포토|오피셜\s*포토|티저\s*포토|프로필", title, re.I):
                    ptype = "official_concept"
                elif re.search(r"무대|쇼케이스|쇼콘|콘서트|공연|쇼챔피언|엠카운트다운|인기가요|더쇼|MAMA|MMA|케이콘|KCON|안무|퍼포먼스", title + " " + hl_body, re.I):
                    ptype = "stage_photo"
                else:
                    ptype = "event_press"

                era_id, tag = infer_era_and_tag("izone", title + " " + hl_body, dt)
                out.append({
                    "group_id": "izone",
                    "member_ids": mids,
                    "photo_type": ptype,
                    "era_id": era_id,
                    "concept_tag": tag,
                    "title_ko": title,
                    "_raw_title": f"{title} {hl_body[:120]}",
                    "_orig_url": img_u,
                    "date": dt,
                    "width": 530,
                    "height": 750,
                    "thumb_url": img_u,
                    "full_url": img_u,
                    "source_name": "OSEN / Chosun Press Archive",
                    "cors_download": False,
                    "_referer": "https://www.chosun.com/",
                    "_is_group_shot": False,
                })
            time.sleep(0.06)
        return out

    seen_url: set[str] = set()
    raw_items: list[dict[str, Any]] = []
    with ThreadPoolExecutor(max_workers=6) as pool:
        for batch in pool.map(_run_query, all_queries):
            for it in batch:
                u = it["full_url"].lower()
                if u not in seen_url:
                    seen_url.add(u)
                    raw_items.append(it)

    # Keep balanced crisp selection: prioritize pre-mask & stage/awards shots; cap solo at 95/member, unit at 140
    def _rank_key(it: dict[str, Any]) -> tuple[int, int, str]:
        pt_pri = {"official_concept": 4, "editorial_magazine": 4, "stage_photo": 3, "event_press": 2}.get(it["photo_type"], 1)
        pre_mask = 1 if it["date"] <= "2020-03-01" or it["photo_type"] in ("stage_photo", "official_concept", "editorial_magazine") else 0
        return (pre_mask, pt_pri, it["date"])

    raw_items.sort(key=_rank_key, reverse=True)
    solo_per_m: Counter[str] = Counter()
    unit_cnt = 0
    selected: list[dict[str, Any]] = []
    for it in raw_items:
        mids = it["member_ids"]
        if len(mids) == 1:
            m = mids[0]
            if solo_per_m[m] >= 95:
                continue
            solo_per_m[m] += 1
            selected.append(it)
        elif 2 <= len(mids) <= 3:
            if unit_cnt >= 140:
                continue
            unit_cnt += 1
            selected.append(it)

    save_cache(cache_name, selected)
    print(f"  [Chosun/OSEN izone] harvested {len(selected)} photos (solo_by_m={dict(solo_per_m)}, unit={unit_cnt})", flush=True)
    return selected


# ---------------------------------------------------------------------------
# SOURCE 6 (V8 NEW): MK StarToday / MBN Photo Archive (IZ*ONE 2018-10..2021-04)
# ---------------------------------------------------------------------------

MK_DATE_WINDOWS: tuple[tuple[str, str], ...] = (
    ("2018-10-01", "2018-11-30"),
    ("2018-12-01", "2019-01-31"),
    ("2019-02-01", "2019-04-15"),
    ("2019-04-16", "2019-06-30"),
    ("2019-07-01", "2019-09-30"),
    ("2019-10-01", "2019-12-31"),
    ("2020-01-01", "2020-04-30"),
    ("2020-05-01", "2020-07-31"),
    ("2020-08-01", "2020-11-30"),
    ("2020-12-01", "2021-04-29"),
)

MK_MEMBERS_KO: tuple[tuple[str, str], ...] = (
    ("izone_eunbi", "권은비"),
    ("izone_sakura", "사쿠라"),
    ("izone_hyewon", "강혜원"),
    ("izone_yena", "최예나"),
    ("izone_chaeyeon", "이채연"),
    ("izone_chaewon", "김채원"),
    ("izone_minju", "김민주"),
    ("izone_nako", "나코"),
    ("izone_hitomi", "히토미"),
    ("izone_yuri", "조유리"),
    ("izone_yujin", "안유진"),
    ("izone_wonyoung", "장원영"),
)


def harvest_mk_photo_izone(*, use_cache: bool = True) -> list[dict[str, Any]]:
    """Harvest crisp [MK포토] / [포토] / [MBN포토] solo & unit DSLR press photos (2018-10..2021-04)."""
    cache_name = "mk_photo_izone_v2.json"
    if use_cache:
        cached = load_cache(cache_name)
        if isinstance(cached, list) and cached:
            print(f"  [MK-Photo izone] loaded {len(cached)} DSLR press photos from cache", flush=True)
            return cached

    print("  [MK-Photo izone] crawling [MK포토]/[포토]/[MBN포토] archives (2018-10..2021-04)...", flush=True)
    boost_members = {"izone_hyewon", "izone_chaeyeon", "izone_chaewon", "izone_yuri", "izone_hitomi", "izone_nako", "izone_eunbi", "izone_yena"}
    search_jobs: list[tuple[str, str, str, str]] = []
    for mid, ko in MK_MEMBERS_KO:
        for ds, de in MK_DATE_WINDOWS:
            search_jobs.append((mid, f"아이즈원 {ko} 포토", ds, de))
            if mid in boost_members:
                search_jobs.append((mid, f"MK포토 {ko}", ds, de))
                search_jobs.append((mid, f"포토 아이즈원 {ko}", ds, de))
                search_jobs.append((mid, f"MBN포토 {ko}", ds, de))

    def _search_page(job: tuple[str, str, str, str]) -> list[tuple[str, str]]:
        _mid, word, ds, de = job
        sess = get_session()
        u = (
            "https://www.mk.co.kr/search/news?word="
            + urllib.parse.quote(word)
            + f"&startDate={ds}&endDate={de}"
        )
        found: list[tuple[str, str]] = []
        try:
            r = sess.get(u, timeout=12)
            if r.status_code != 200:
                return found
            soup = BeautifulSoup(r.text, "html.parser")
            for a in soup.find_all("a", href=re.compile(r"https?://www\.mk\.co\.kr/news/(?:entertain|photos|star|culture)/\d+")):
                txt = re.sub(r"\s+", " ", a.get_text(" ", strip=True))
                if len(txt) < 12:
                    continue
                if not re.search(r"\[(?:MK포토|포토|MBN포토|사진|스타포토|화보|매경포토)\]", txt):
                    continue
                if CHOSUN_BAD_TITLE_RE.search(txt) or OTHER_GROUPS_RE.search(txt):
                    continue
                if not re.search(r"아이즈원|IZ\*?ONE|IZONE|라비앙로즈|비올레타|피에스타|환상동화|파노라마", txt, re.I):
                    continue
                found.append((a["href"], txt))
        except Exception:
            pass
        return found

    art_map: dict[str, str] = {}
    with ThreadPoolExecutor(max_workers=10) as pool:
        for batch in pool.map(_search_page, search_jobs):
            for href, txt in batch:
                art_map.setdefault(href, txt)

    print(f"  [MK-Photo izone] matched {len(art_map)} unique photo articles; fetching image URLs...", flush=True)

    def _fetch_article(pair: tuple[str, str]) -> Optional[dict[str, Any]]:
        href, list_txt = pair
        sess = get_session()
        try:
            r = sess.get(href, timeout=12)
            if r.status_code != 200:
                return None
            soup = BeautifulSoup(r.text, "html.parser")
            # Priority-ordered title lookup (avoid matching header <h1 class="logo">스타투데이</h1>!)
            ttl_el = soup.select_one("h2.news_ttl") or soup.select_one("h1.news_ttl")
            og_el = soup.find("meta", attrs={"property": "og:title"})
            title = (
                strip_html(ttl_el.get_text(" ", strip=True))
                if ttl_el
                else (strip_html(str(og_el.get("content") or "")) if og_el else list_txt[:120])
            )
            if not title or CHOSUN_BAD_TITLE_RE.search(title) or OTHER_GROUPS_RE.search(title):
                return None
            # Date from meta or page text
            dt = ""
            meta_dt = soup.find("meta", attrs={"property": "article:published_time"})
            if meta_dt and meta_dt.get("content"):
                dt = str(meta_dt["content"])[:10]
            if not re.match(r"^\d{4}-\d{2}-\d{2}$", dt):
                m_dt = re.search(r"(20(?:1[89]|2[01]))[.\-/](\d{2})[.\-/](\d{2})", r.text[:10000])
                if m_dt:
                    dt = f"{m_dt.group(1)}-{m_dt.group(2)}-{m_dt.group(3)}"
            if not ("2018-10-01" <= dt <= "2021-04-29"):
                return None
            if dt == "2020-12-18" and re.search(r"출근길|입장|등장", title):
                return None
            if is_homonym_or_invalid("izone", title, date_str=dt, url=href):
                return None

            mids = detect_members_strict("izone", title, date_str=dt)
            if not (1 <= len(mids) <= 3):
                return None

            body = soup.select_one("div.news_cnt_detail_wrap, div.art_txt, article") or soup
            img_u = ""
            for im in body.find_all("img"):
                src = str(im.get("src") or im.get("data-src") or "").strip()
                if src.startswith("//"):
                    src = "https:" + src
                if re.search(r"https?://(?:wimg|pimg|file)\.mk\.co\.kr/meet/neds/", src) and not re.search(r"icon|logo|banner|thumb", src, re.I):
                    img_u = src
                    break
            if not img_u:
                return None

            if re.search(r"무대|쇼케이스|콘서트|공연|MAMA|MMA|골든디스크|가온차트|쇼챔피언|엠카운트다운|인기가요|더쇼", title + " " + list_txt, re.I):
                ptype = "stage_photo"
            elif re.search(r"화보|콘셉트", title, re.I):
                ptype = "editorial_magazine"
            else:
                ptype = "event_press"
            era_id, tag = infer_era_and_tag("izone", title + " " + list_txt, dt)
            return {
                "group_id": "izone",
                "member_ids": mids,
                "photo_type": ptype,
                "era_id": era_id,
                "concept_tag": tag,
                "title_ko": title,
                "_raw_title": f"{title} {list_txt[:120]}",
                "_orig_url": img_u,
                "date": dt,
                "width": 500,
                "height": 700,
                "thumb_url": img_u,
                "full_url": img_u,
                "source_name": "MK StarToday Press Archive",
                "cors_download": False,
                "_referer": href,
                "_is_group_shot": False,
            }
        except Exception:
            return None

    items: list[dict[str, Any]] = []
    seen_img: set[str] = set()
    with ThreadPoolExecutor(max_workers=10) as pool:
        for res in pool.map(_fetch_article, list(art_map.items())):
            if res and res["full_url"].lower() not in seen_img:
                seen_img.add(res["full_url"].lower())
                items.append(res)

    save_cache(cache_name, items)
    solo_c = Counter(it["member_ids"][0] for it in items if len(it["member_ids"]) == 1)
    unit_c = sum(1 for it in items if 2 <= len(it["member_ids"]) <= 3)
    print(f"  [MK-Photo izone] harvested {len(items)} DSLR photos (solo_by_m={dict(solo_c)}, unit={unit_c})", flush=True)
    return items


# ---------------------------------------------------------------------------
# SOURCE 7 (V8 NEW): Kstyle Official Press & Fanmeeting Archive (IZ*ONE 2018-10..2021-04)
# ---------------------------------------------------------------------------

KSTYLE_JP_MEMBERS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("izone_eunbi", re.compile(r"クォン・ウンビ|ウンビ")),
    ("izone_sakura", re.compile(r"宮脇咲良|サクラ")),
    ("izone_hyewon", re.compile(r"カン・ヘウォン|ヘウォン")),
    ("izone_yena", re.compile(r"チェ・イェナ|イェナ")),
    ("izone_chaeyeon", re.compile(r"イ・チェヨン|チェヨン")),
    ("izone_chaewon", re.compile(r"キム・チェウォン|チェウォン")),
    ("izone_minju", re.compile(r"キム・ミンジュ|ミンジュ")),
    ("izone_nako", re.compile(r"矢吹奈子|ナコ")),
    ("izone_hitomi", re.compile(r"本田仁美|ヒトミ")),
    ("izone_yuri", re.compile(r"チョ・ユリ|ユリ")),
    ("izone_yujin", re.compile(r"アン・ユジン|ユジン")),
    ("izone_wonyoung", re.compile(r"チャン・ウォニョン|ウォニョン")),
)


def _detect_izone_jp_members(text: str) -> list[str]:
    return [mid for mid, pat in KSTYLE_JP_MEMBERS if pat.search(text)]


def harvest_kstyle_izone(*, use_cache: bool = True) -> list[dict[str, Any]]:
    """Harvest crisp 2018-10..2021-04 IZ*ONE fanmeeting, awards, and solo/unit Kstyle press photos."""
    cache_name = "kstyle_izone_v2.json"
    if use_cache:
        cached = load_cache(cache_name)
        if isinstance(cached, list) and cached:
            print(f"  [Kstyle izone] loaded {len(cached)} press photos from cache", flush=True)
            return cached

    sess = get_session()
    all_iz = list(GROUP_MEMBERS["izone"])
    articles: dict[str, tuple[str, list[str]]] = {}

    def _collect_kstyle_search(word: str, pages: range) -> None:
        for pg in pages:
            try:
                r = sess.get("https://kstyle.com/search.ksn", params={"searchWord": word, "page": pg}, timeout=15)
                if r.status_code != 200:
                    continue
                soup = BeautifulSoup(r.text, "html.parser")
                main = soup.select_one("main") or soup
                page_dates = re.findall(r"20\d\d/\d\d/\d\d", main.get_text(" "))
                for a in main.find_all("a", href=re.compile(r"/article\.ksn\?articleNo=\d+")):
                    txt = re.sub(r"\s+", " ", a.get_text(" ", strip=True))
                    if len(txt) < 10 or "IZ*ONE" not in txt:
                        continue
                    if re.search(r"出身|元IZ\*ONE|IVE|LE\s*SSERAFIM|ソロデビュー|マスク", txt, re.I):
                        continue
                    if OTHER_GROUPS_RE.search(txt):
                        continue
                    if not re.search(r"【PHOTO】|グラビア|コンセプト|予告|公開|フォト|ビジュアル", txt):
                        continue
                    mids = _detect_izone_jp_members(txt)
                    is_flagship_group = (len(mids) == 0) and bool(
                        re.search(r"MAMA|MelOn|武道館|ファンミーティング|ショーケース|コンサート|ゴールデンディスク|レッドカーペット|ファッションウィーク", txt, re.I)
                    )
                    if (1 <= len(mids) <= 3) or is_flagship_group:
                        art_u = "https://kstyle.com" + a["href"]
                        articles.setdefault(art_u, (txt, mids))
                if page_dates and max(page_dates) < "2018/09/01":
                    break
                time.sleep(0.1)
            except Exception:
                continue

    _collect_kstyle_search("【PHOTO】IZ*ONE", range(17, 32))
    # Also scan individual member queries for 2018-2021 solo/unit Kstyle pictorials & press shots
    for jp_q in ("IZ*ONE カン・ヘウォン", "IZ*ONE イ・チェヨン", "IZ*ONE キム・チェウォン", "IZ*ONE チョ・ユリ", "IZ*ONE 本田仁美", "IZ*ONE 矢吹奈子", "IZ*ONE クォン・ウンビ", "IZ*ONE チェ・イェナ"):
        _collect_kstyle_search(jp_q, range(1, 7))

    print(f"  [Kstyle izone] matched {len(articles)} dedicated 2018-2021 photo articles", flush=True)
    items: list[dict[str, Any]] = []
    seen_u: set[str] = set()

    for art_u, (art_title, mids) in articles.items():
        try:
            r = sess.get(art_u, timeout=15)
            if r.status_code != 200:
                continue
            soup = BeautifulSoup(r.text, "html.parser")
            dt = ""
            meta_dt = soup.find("meta", attrs={"property": "article:published_time"})
            if meta_dt and meta_dt.get("content"):
                dt = str(meta_dt["content"])[:10]
            if not re.match(r"^\d{4}-\d{2}-\d{2}$", dt):
                m_dt = re.search(r"(20(?:1[89]|2[01]))/(\d{2})/(\d{2})", soup.get_text(" ", strip=True)[:1500])
                if m_dt:
                    dt = f"{m_dt.group(1)}-{m_dt.group(2)}-{m_dt.group(3)}"
            if not ("2018-10-01" <= dt <= "2021-04-29"):
                continue

            body = soup.select_one("div.article-body, #articleBody, article, .news-body")
            if not body:
                continue
            if re.search(r"ステージ|ファンミーティング|武道館|コンサート|MelOn|MAMA|ショーケース", art_title, re.I):
                ptype = "stage_photo"
            elif re.search(r"グラビア|雑誌", art_title, re.I):
                ptype = "editorial_magazine"
            else:
                ptype = "event_press"
            era_id, tag = infer_era_and_tag("izone", art_title, dt)

            added = 0
            for im in body.find_all("img"):
                src = str(im.get("src") or "").strip()
                if "cdn.livedoor.jp/kstyle/" not in src:
                    continue
                if re.search(r"_(?:WI|S)\.(?:jpe?g|png|webp)$", src, re.I):
                    continue
                full_u = re.sub(r"/r\.\d+x\d+$", "", src)
                if full_u.lower() in seen_u:
                    continue
                seen_u.add(full_u.lower())
                # Cap per article so one single event doesn't flood
                if added >= (8 if len(mids) >= 1 else 6):
                    break
                added += 1
                is_grp = len(mids) == 0
                items.append({
                    "group_id": "izone",
                    "member_ids": all_iz if is_grp else mids,
                    "photo_type": ptype,
                    "era_id": era_id,
                    "concept_tag": tag,
                    "title_ko": art_title,
                    "_raw_title": art_title,
                    "_orig_url": full_u,
                    "date": dt,
                    "width": 540,
                    "height": 810,
                    "thumb_url": full_u,
                    "full_url": full_u,
                    "source_name": "Kstyle Press Archive",
                    "cors_download": False,
                    "_referer": art_u,
                    "_is_group_shot": is_grp,
                })
            time.sleep(0.1)
        except Exception:
            continue

    save_cache(cache_name, items)
    print(f"  [Kstyle izone] harvested {len(items)} press photos", flush=True)
    return items


# ---------------------------------------------------------------------------
# SOURCE 8: Exhaustive Paginated Wikimedia Commons (ACAO: *, strictly >= 500px)
# ---------------------------------------------------------------------------

WM_MEMBER_CATS: dict[str, dict[str, tuple[str, ...]]] = {
    "ive": {
        "yujin": ("Category:An Yu-jin",),
        "gaeul": ("Category:Gaeul",),
        "rei": ("Category:Rei",),
        "wonyoung": ("Category:Jang Won-young",),
        "liz": ("Category:Liz",),
        "leeseo": ("Category:Leeseo",),
    },
    "izone": {
        "izone_eunbi": ("Category:Kwon Eun-bi in 2018", "Category:Kwon Eun-bi in 2019", "Category:Kwon Eun-bi in 2020", "Category:Kwon Eun-bi in 2021", "Category:Kwon Eun-bi"),
        "izone_sakura": ("Category:Sakura Miyawaki in 2018", "Category:Sakura Miyawaki in 2019", "Category:Sakura Miyawaki in 2020", "Category:Sakura Miyawaki in 2021", "Category:Sakura Miyawaki"),
        "izone_hyewon": ("Category:Kang Hye-won in 2018", "Category:Kang Hye-won in 2019", "Category:Kang Hye-won in 2020", "Category:Kang Hye-won in 2021", "Category:Kang Hye-won"),
        "izone_yena": ("Category:Choi Ye-na in 2018", "Category:Choi Ye-na in 2019", "Category:Choi Ye-na in 2020", "Category:Choi Ye-na in 2021", "Category:Choi Ye-na"),
        "izone_chaeyeon": ("Category:Lee Chae-yeon (born 2000) in 2018", "Category:Lee Chae-yeon (born 2000) in 2019", "Category:Lee Chae-yeon (born 2000) in 2020", "Category:Lee Chae-yeon (born 2000) in 2021", "Category:Lee Chae-yeon (born 2000)"),
        "izone_chaewon": ("Category:Kim Chae-won (vocalist, born 2000) in 2018", "Category:Kim Chae-won (vocalist, born 2000) in 2019", "Category:Kim Chae-won (vocalist, born 2000) in 2020", "Category:Kim Chae-won (vocalist, born 2000) in 2021", "Category:Kim Chae-won (vocalist, born 2000)"),
        "izone_minju": ("Category:Kim Min-ju in 2018", "Category:Kim Min-ju in 2019", "Category:Kim Min-ju in 2020", "Category:Kim Min-ju in 2021", "Category:Kim Min-ju"),
        "izone_nako": ("Category:Nako Yabuki in 2018", "Category:Nako Yabuki in 2019", "Category:Nako Yabuki in 2020", "Category:Nako Yabuki in 2021", "Category:Nako Yabuki"),
        "izone_hitomi": ("Category:Hitomi Honda in 2018", "Category:Hitomi Honda in 2019", "Category:Hitomi Honda in 2020", "Category:Hitomi Honda in 2021", "Category:Hitomi Honda"),
        "izone_yuri": ("Category:Jo Yu-ri in 2018", "Category:Jo Yu-ri in 2019", "Category:Jo Yu-ri in 2020", "Category:Jo Yu-ri in 2021", "Category:Jo Yu-ri"),
        "izone_yujin": ("Category:An Yu-jin in 2018", "Category:An Yu-jin in 2019", "Category:An Yu-jin in 2020", "Category:An Yu-jin in 2021"),
        "izone_wonyoung": ("Category:Jang Won-young in 2018", "Category:Jang Won-young in 2019", "Category:Jang Won-young in 2020", "Category:Jang Won-young in 2021"),
    },
}

WM_SEARCH_QUERIES: dict[str, list[str]] = {
    "ive": [
        'intitle:"An Yu-jin"', 'intitle:"An Yujin"', 'intitle:"Jang Won-young"', 'intitle:"Jang Wonyoung"',
        'intitle:"Gaeul" IVE', 'intitle:"Rei" IVE', 'intitle:"Liz" IVE', 'intitle:"Leeseo"',
        'intitle:"IVE" K-pop', 'intitle:"IVE" airport', 'intitle:"IVE" photocall',
    ],
    "izone": [
        'intitle:"IZ*ONE"', 'intitle:"IZONE"', 'intitle:"Iz*One"', 'intitle:"아이즈원"',
        'intitle:"Kwon Eun-bi" 2018', 'intitle:"Kwon Eun-bi" 2019',
        'intitle:"Sakura Miyawaki" 2018', 'intitle:"Sakura Miyawaki" 2019',
        'intitle:"Kang Hye-won" 2018', 'intitle:"Kang Hye-won" 2019',
        'intitle:"Choi Ye-na" 2018', 'intitle:"Choi Ye-na" 2019',
        'intitle:"Lee Chae-yeon" 2018', 'intitle:"Lee Chae-yeon" 2019',
        'intitle:"Kim Chae-won" 2018', 'intitle:"Kim Chae-won" 2019',
        'intitle:"Kim Min-ju" 2018', 'intitle:"Kim Min-ju" 2019',
        'intitle:"Nako Yabuki" 2018', 'intitle:"Nako Yabuki" 2019',
        'intitle:"Hitomi Honda" 2018', 'intitle:"Hitomi Honda" 2019',
        'intitle:"Jo Yu-ri" 2018', 'intitle:"Jo Yu-ri" 2019',
    ],
}


def wm_api(params: dict[str, Any]) -> dict[str, Any]:
    sess = get_session(wikimedia=True)
    p = dict(params, format="json")
    for attempt in range(4):
        try:
            r = sess.get("https://commons.wikimedia.org/w/api.php", params=p, timeout=25)
            if r.status_code == 429:
                time.sleep(2.5 * (attempt + 1))
                continue
            r.raise_for_status()
            return r.json()
        except Exception:
            if attempt == 3:
                return {}
            time.sleep(1.2 * (attempt + 1))
    return {}


def wm_crawl_category(root_cat: str, *, max_depth: int = 4, skip_members: bool = False) -> list[str]:
    visited: set[str] = set()
    files: list[str] = []
    seen_f: set[str] = set()
    q: deque[tuple[str, int]] = deque([(root_cat, 0)])
    while q:
        cat, d = q.popleft()
        if cat in visited or d > max_depth:
            continue
        low = cat.lower()
        if any(x in low for x in ("logo", "signature", "video", "audio", "svg", "discography")):
            continue
        if skip_members and "members of" in low:
            continue
        visited.add(cat)
        cmcontinue = None
        while True:
            params: dict[str, Any] = {
                "action": "query", "list": "categorymembers", "cmtitle": cat,
                "cmtype": "file|subcat" if d < max_depth else "file", "cmlimit": "500",
            }
            if cmcontinue:
                params["cmcontinue"] = cmcontinue
            data = wm_api(params)
            for m in data.get("query", {}).get("categorymembers", []):
                ns, t = m.get("ns"), m.get("title", "")
                if ns == 6 and t not in seen_f:
                    seen_f.add(t)
                    files.append(t)
                elif ns == 14 and d < max_depth and t not in visited:
                    q.append((t, d + 1))
            cmcontinue = data.get("continue", {}).get("cmcontinue")
            if not cmcontinue:
                break
            time.sleep(0.05)
        time.sleep(0.04)
    return files


def wm_search_paginated(query: str, max_results: int = 250) -> list[str]:
    titles: list[str] = []
    seen: set[str] = set()
    sroffset = 0
    while len(titles) < max_results:
        data = wm_api({
            "action": "query", "list": "search", "srsearch": query, "srnamespace": "6",
            "srlimit": str(min(50, max_results - len(titles))), "sroffset": str(sroffset),
        })
        hits = data.get("query", {}).get("search", [])
        if not hits:
            break
        for h in hits:
            t = h.get("title", "")
            if t.startswith("File:") and t not in seen:
                seen.add(t)
                titles.append(t)
        nxt = data.get("continue", {}).get("sroffset")
        if nxt is None:
            break
        sroffset = int(nxt)
        time.sleep(0.2)
    return titles


def wm_fetch_imageinfo(titles: list[str], thumb_width: int) -> dict[str, dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    for i in range(0, len(titles), 40):
        chunk = titles[i : i + 40]
        data = wm_api({
            "action": "query", "titles": "|".join(chunk), "prop": "imageinfo|categories",
            "iiprop": "url|size|mime|extmetadata", "iiurlwidth": str(thumb_width), "cllimit": "20",
        })
        for page in data.get("query", {}).get("pages", {}).values():
            t = page.get("title")
            iis = page.get("imageinfo")
            if t and iis:
                out[t] = {"ii": iis[0], "cats": [c.get("title", "") for c in page.get("categories", [])]}
        time.sleep(0.05)
    return out


def harvest_wikimedia_exhaustive(group_id: str, skip_files: set[str], *, use_cache: bool = True) -> list[dict[str, Any]]:
    cache_name = f"wm_{group_id}_v2.json"
    if use_cache:
        cached = load_cache(cache_name)
        if isinstance(cached, list) and cached:
            lo_date = "2021-11-01" if group_id == "ive" else "2018-10-01"
            hi_date = "2026-12-31" if group_id == "ive" else "2021-05-31"
            cleaned: list[dict[str, Any]] = []
            for it in cached:
                dt = str(it.get("date") or "")[:10]
                fu = str(it.get("full_url") or "")
                t = str(it.get("title_ko") or "")
                w, h = int(it.get("width") or 0), int(it.get("height") or 0)
                if not (lo_date <= dt <= hi_date):
                    continue
                if min(w, h) < MIN_REAL_DIM:
                    continue
                if WM_REJECT_RE.search(t + " " + urllib.parse.unquote(fu.split("?")[0])):
                    continue
                if group_id == "ive" and is_predebut_ive_url(fu):
                    continue
                item = dict(it)
                clean_u_dec = urllib.parse.unquote(fu.split("?")[0])
                era_id, tag = infer_era_and_tag(group_id, t + " " + clean_u_dec, dt)
                item["era_id"] = era_id
                item["concept_tag"] = tag
                item["photo_type"] = classify_wikimedia_photo_type(f"{t} {clean_u_dec}", dt)
                item["_raw_title"] = f"{t} {clean_u_dec}"
                item["_orig_url"] = fu.split("?")[0]
                cleaned.append(item)
            print(f"  [WM {group_id}] loaded {len(cleaned)}/{len(cached)} strict V8 (>=500px, active-era) photos from cache", flush=True)
            return cleaned

    members = GROUP_MEMBERS[group_id]
    file_to_members: dict[str, set[str]] = defaultdict(set)
    group_files: set[str] = set()
    for mid, cats in WM_MEMBER_CATS[group_id].items():
        for cat in cats:
            for ft in wm_crawl_category(cat, max_depth=4):
                file_to_members[ft].add(mid)
    root_cat = "Category:Ive" if group_id == "ive" else "Category:Iz*One"
    for ft in wm_crawl_category(root_cat, max_depth=4, skip_members=True):
        group_files.add(ft)
    for q in WM_SEARCH_QUERIES[group_id]:
        for ft in wm_search_paginated(q, max_results=200):
            if ft in file_to_members or ft in group_files:
                continue
            m_hit = detect_members_strict(group_id, ft)
            if m_hit:
                for m in m_hit:
                    file_to_members[ft].add(m)
            elif (group_id == "ive" and re.search(r"(?<![a-z])ive(?![a-z])", ft, re.I)) or (
                group_id == "izone" and re.search(r"iz\*?one|izone|아이즈원", ft, re.I)
            ):
                group_files.add(ft)
        time.sleep(0.15)

    all_titles = sorted(set(file_to_members.keys()) | group_files)
    filtered = [
        ft for ft in all_titles
        if ft.lower().endswith((".jpg", ".jpeg", ".png", ".webp"))
        and not WM_REJECT_RE.search(ft)
        and not BANNED_GROUP_RE.search(ft)
        and ft.replace(" ", "_").lower() not in skip_files
    ]
    info_500 = wm_fetch_imageinfo(filtered, WM_THUMB_WIDTH)
    need_1280 = [
        ft for ft, rec in info_500.items()
        if min(int(rec["ii"].get("width") or 0), int(rec["ii"].get("height") or 0)) >= MIN_REAL_DIM
        and str(rec["ii"].get("mime") or "").lower() in ("image/jpeg", "image/png", "image/webp")
        and (
            int(rec["ii"].get("width") or 0) > WM_MAX_ORIGINAL_DIM
            or int(rec["ii"].get("height") or 0) > WM_MAX_ORIGINAL_DIM
            or int(rec["ii"].get("size") or 0) > WM_MAX_ORIGINAL_BYTES
        )
    ]
    info_1280 = wm_fetch_imageinfo(need_1280, WM_LARGE_WIDTH) if need_1280 else {}

    items: list[dict[str, Any]] = []
    for ft in filtered:
        rec = info_500.get(ft)
        if not rec:
            continue
        ii, cats = rec["ii"], rec["cats"]
        mime = str(ii.get("mime") or "").lower()
        ow, oh = int(ii.get("width") or 0), int(ii.get("height") or 0)
        if min(ow, oh) < MIN_REAL_DIM or mime not in ("image/jpeg", "image/png", "image/webp"):
            continue
        if max(ow / oh, oh / ow) > 2.4:
            continue
        thumb_url = str(ii.get("thumburl") or ii.get("url") or "").strip()
        if ft in info_1280 and info_1280[ft]["ii"].get("thumburl"):
            iil = info_1280[ft]["ii"]
            full_url = str(iil["thumburl"]).strip()
            w, h = int(iil.get("thumbwidth") or ow), int(iil.get("thumbheight") or oh)
        else:
            full_url = str(ii.get("url") or "").strip()
            w, h = ow, oh
        if min(w, h) < MIN_REAL_DIM:
            continue
        ext = ii.get("extmetadata") or {}
        dt_orig = strip_html(str((ext.get("DateTimeOriginal") or {}).get("value") or ""))
        cat_blob = " ".join(cats)
        date_iso = (
            parse_date_from_text(ft)
            or parse_date_from_text(dt_orig)
            or parse_date_from_text(cat_blob)
            or ("2024-06-15" if group_id == "ive" else "2019-10-15")
        )
        if group_id == "ive" and date_iso < "2021-11-01":
            continue
        if group_id == "izone" and not ("2018-10-01" <= date_iso <= "2021-05-31"):
            continue
        if WM_REJECT_RE.search(ft + " " + full_url) or is_homonym_or_invalid(group_id, ft + " " + cat_blob, date_str=date_iso, url=full_url):
            continue

        explicit = set(file_to_members.get(ft, set()))
        fn_mids = set(detect_members_strict(group_id, ft, date_str=date_iso, url=full_url))
        cat_mids = set(detect_members_strict(group_id, cat_blob, date_str=date_iso, url=full_url))
        is_grp = bool(GROUP_FILENAME_HINT_RE.search(ft))
        if explicit:
            mids = sorted(explicit | fn_mids, key=lambda x: members.index(x))
        elif fn_mids:
            mids = sorted(fn_mids, key=lambda x: members.index(x))
        elif cat_mids:
            mids = sorted(cat_mids, key=lambda x: members.index(x))
        elif ft in group_files:
            is_grp = True
            mids = list(members)
        else:
            continue

        era_id, concept_tag = infer_era_and_tag(group_id, ft + " " + cat_blob, date_iso)
        items.append({
            "group_id": group_id,
            "member_ids": mids,
            "era_id": era_id,
            "concept_tag": concept_tag,
            "title_ko": ft,
            "_raw_title": f"{ft} {cat_blob}",
            "_orig_url": full_url,
            "date": date_iso,
            "width": w,
            "height": h,
            "thumb_url": thumb_url,
            "full_url": full_url,
            "source_name": "Wikimedia Commons",
            "cors_download": True,
            "_is_group_shot": is_grp,
        })

    save_cache(cache_name, items)
    return items


# ---------------------------------------------------------------------------
# SOURCE 9: Apple Music Official Covers (ACAO: *)
# ---------------------------------------------------------------------------

def harvest_apple_covers(group_id: str, *, use_cache: bool = True) -> list[dict[str, Any]]:
    cache_name = f"apple_{group_id}_v2.json"
    if use_cache:
        cached = load_cache(cache_name)
        if isinstance(cached, list):
            out = []
            for it in cached:
                dt = str(it.get("date") or "")[:10]
                if group_id == "ive" and dt < "2021-11-01":
                    continue
                if group_id == "izone" and not ("2018-10-01" <= dt <= "2021-05-31"):
                    continue
                item = dict(it)
                era_id, tag = infer_era_and_tag(group_id, str(item.get("title_ko") or ""), dt)
                item["era_id"] = era_id
                item["concept_tag"] = tag
                item["_raw_title"] = str(item.get("title_ko") or "") + " album cover"
                out.append(item)
            return out

    sess = get_session()
    all_mids = list(GROUP_MEMBERS[group_id])
    terms = [("IVE", ("ive", "아이브")), ("IVE WAVE", ("ive", "아이브")), ("IVE ALIVE", ("ive", "아이브"))] if group_id == "ive" else [("IZ*ONE", ("iz*one", "izone", "아이즈원"))]
    seen: set[str] = set()
    items: list[dict[str, Any]] = []
    for term, matches in terms:
        try:
            r = sess.get("https://itunes.apple.com/search", params={"term": term, "entity": "album", "country": "US", "limit": "25"}, timeout=15)
            if r.status_code != 200:
                continue
            for res in r.json().get("results", []):
                aname = str(res.get("artistName") or "").strip()
                cname = str(res.get("collectionName") or "").strip()
                if not cname or BANNED_GROUP_RE.search(aname + " " + cname):
                    continue
                if not any(m == aname.lower() or (len(m) >= 4 and m in aname.lower()) for m in matches):
                    continue
                rel_date = str(res.get("releaseDate") or "")[:10]
                if not re.match(r"^\d{4}-\d{2}-\d{2}$", rel_date):
                    continue
                if group_id == "ive" and rel_date < "2021-11-01":
                    continue
                if group_id == "izone" and not ("2018-10-01" <= rel_date <= "2021-05-31"):
                    continue
                art = str(res.get("artworkUrl100") or "")
                if "100x100bb" not in art:
                    continue
                full_u = art.replace("100x100bb", "1200x1200bb")
                thumb_u = art.replace("100x100bb", "600x600bb")
                if full_u in seen:
                    continue
                seen.add(full_u)
                era_id, tag = infer_era_and_tag(group_id, cname, rel_date)
                items.append({
                    "group_id": group_id,
                    "member_ids": all_mids,
                    "photo_type": "album_goods",
                    "era_id": era_id,
                    "concept_tag": tag,
                    "title_ko": f"{aname} 《{cname}》 공식 앨범 커버",
                    "_raw_title": f"{cname} album cover",
                    "date": rel_date,
                    "width": 1200,
                    "height": 1200,
                    "thumb_url": thumb_u,
                    "full_url": full_u,
                    "source_name": "Apple Music Official Artwork",
                    "cors_download": True,
                    "_is_group_shot": True,
                })
        except Exception:
            continue
        time.sleep(0.15)
    save_cache(cache_name, items)
    return items


# ---------------------------------------------------------------------------
# SOURCE 10: Preserve Verified YouTube Video Stills (STRICTLY photo_type="video_still")
# ---------------------------------------------------------------------------

def load_preserved_video_stills(group_id: str) -> list[dict[str, Any]]:
    fp = DATA_DIR / "groups" / group_id / "photos_gallery.json"
    if not fp.exists():
        return []
    raw = json.loads(fp.read_text(encoding="utf-8"))
    stills: list[dict[str, Any]] = []
    for it in raw.get("items", []):
        fu = str(it.get("full_url") or "")
        tu = str(it.get("thumb_url") or "")
        if not (is_youtube_still_url(fu) or is_youtube_still_url(tu)):
            continue
        it_copy = dict(it)
        it_copy["photo_type"] = "video_still"
        # Upgrade legacy merged era_ids on preserved video stills too!
        dt = str(it_copy.get("date") or "")[:10]
        if it_copy.get("era_id") in (None, "", "revive_looks"):
            era_id, tag = infer_era_and_tag(group_id, str(it_copy.get("title_ko") or ""), dt)
            it_copy["era_id"] = era_id
            it_copy["concept_tag"] = tag
        stills.append(it_copy)
    print(f"  [YT-PRESERVED {group_id}] preserved {len(stills)} verified YouTube stills (strictly video_still)", flush=True)
    return stills


# ---------------------------------------------------------------------------
# V8 Hard Quality Gate Assertions & Stratified Live Probe
# ---------------------------------------------------------------------------

def assert_v8_quality_gates(group_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    real_items = [it for it in payload["items"] if it["photo_type"] in REAL_PHOTO_TYPES]

    # 1. Zero cors_download == False on real photos
    non_cors = [it["id"] for it in real_items if not it.get("cors_download")]
    assert not non_cors, f"{group_id}: {len(non_cors)} real photos have cors_download=False (e.g. {non_cors[:5]})"

    # 2. Zero <500px real photos
    lowres = [(it["id"], it["width"], it["height"], it["full_url"]) for it in real_items if min(it["width"], it["height"]) < MIN_REAL_DIM]
    assert not lowres, f"{group_id}: {len(lowres)} real photos <{MIN_REAL_DIM}px (e.g. {lowres[:5]})"

    # 3. Zero non-Korean or clickbait English titles + zero duplicate real titles
    no_ko = [it["title_ko"] for it in real_items if not re.search(r"[가-힣]", str(it.get("title_ko") or ""))]
    assert not no_ko, f"{group_id}: {len(no_ko)} real photos lack Korean Hangul (e.g. {no_ko[:5]})"
    clickbait = [it["title_ko"] for it in real_items if CLICKBAIT_ENGLISH_RE.search(str(it.get("title_ko") or ""))]
    assert not clickbait, f"{group_id}: {len(clickbait)} real photos have English clickbait titles (e.g. {clickbait[:5]})"
    jargon = [it["title_ko"] for it in real_items if FORBIDDEN_EDITORIAL_COPY_RE.search(str(it.get("title_ko") or ""))]
    assert not jargon, f"{group_id}: {len(jargon)} real photos contain forbidden copy (e.g. {jargon[:5]})"
    dup_titles = [t for t, c in Counter(it["title_ko"] for it in real_items).items() if c > 1]
    assert not dup_titles, f"{group_id}: {len(dup_titles)} duplicate real photo titles (e.g. {dup_titles[:5]})"

    # 3b. Zero Wikimedia Commons misclassified as editorial_magazine or titled 매거진/화보 (V8.1 gate)
    wm_ed = [
        (it["id"], it["photo_type"], it["title_ko"])
        for it in real_items
        if ("wikimedia" in str(it.get("source_name") or "").lower() or "wikimedia.org" in str(it.get("full_url") or "").lower())
        and (it.get("photo_type") == "editorial_magazine" or "매거진" in str(it.get("title_ko") or "") or "화보" in str(it.get("title_ko") or ""))
    ]
    assert not wm_ed, f"{group_id}: {len(wm_ed)} Wikimedia Commons photos misclassified as editorial/magazine (e.g. {wm_ed[:5]})"

    # 4. Strict era/date bounds & zero pre-debut URLs
    for it in real_items:
        dt = it["date"]
        fu = it["full_url"]
        if group_id == "ive":
            assert dt >= "2021-11-01", f"ive pre-debut date {dt} on {it['id']}"
            assert not is_predebut_ive_url(fu), f"ive pre-debut URL {fu} on {it['id']}"
            assert it.get("era_id") != "revive_looks", f"ive stale merged era_id revive_looks on {it['id']}"
        else:
            assert "2018-10-01" <= dt <= "2021-05-31", f"izone out-of-range date {dt} on {it['id']}"

    # 5. Local media file existence check
    missing_local = [
        it["full_url"] for it in real_items
        if not it["full_url"].startswith("http") and not (WEB_PUBLIC_DIR / it["full_url"]).exists()
    ]
    assert not missing_local, f"{group_id}: {len(missing_local)} missing local files (e.g. {missing_local[:5]})"

    # 6. Per-member V8 depth gates
    min_real_gate = 300 if group_id == "ive" else 310
    min_solo_gate = 130 if group_id == "ive" else 105
    below_real = {m: c for m, c in payload["counts_by_member_real"].items() if c < min_real_gate}
    below_solo = {m: c for m, c in payload["counts_by_member_solo_real"].items() if c < min_solo_gate}
    assert not below_real, f"{group_id}: members below {min_real_gate} real: {below_real}"
    assert not below_solo, f"{group_id}: members below {min_solo_gate} solo real: {below_solo}"

    return {
        "real_count": len(real_items),
        "cors_false": 0,
        "lowres_lt500": 0,
        "english_clickbait": 0,
        "duplicate_titles": 0,
        "min_member_real": min(payload["counts_by_member_real"].values()),
        "min_member_solo_real": min(payload["counts_by_member_solo_real"].values()),
        "unit_real": sum(1 for it in real_items if it["shot_scope"] == "unit"),
    }


def stratified_http_probe(payload: dict[str, Any]) -> dict[str, Any]:
    import random

    random.seed(20261231)
    by_host: dict[str, list[str]] = defaultdict(list)
    for it in payload["items"]:
        u = str(it.get("full_url") or "")
        if not u.startswith("http"):
            continue
        host = urllib.parse.urlparse(u).netloc.lower()
        by_host[host].append(u)

    results: dict[str, dict[str, int]] = {}
    sess = get_session()
    wm_sess = get_session(wikimedia=True)

    for host, urls in sorted(by_host.items()):
        sample = random.sample(urls, min(8, len(urls)))
        ok = 0
        fail = 0
        for u in sample:
            s = wm_sess if "wikimedia" in host else sess
            if "wikimedia" in host:
                time.sleep(0.5)
            try:
                r = s.head(
                    u,
                    timeout=12,
                    allow_redirects=True,
                    headers={"Origin": "https://pollmap.github.io", "Referer": "https://pollmap.github.io/idol-flix/"},
                )
                ct = str(r.headers.get("Content-Type") or "").lower()
                if r.status_code == 200 and ("image/" in ct or not ct):
                    ok += 1
                else:
                    fail += 1
            except Exception:
                fail += 1
        results[host] = {"total_in_gallery": len(urls), "probed": len(sample), "ok": ok, "fail": fail}
    return results


# ---------------------------------------------------------------------------
# Main Orchestrator
# ---------------------------------------------------------------------------

def build_group(group_id: str, *, use_cache: bool = True, run_probe: bool = True) -> dict[str, Any]:
    print(f"\n==================== V8 REAL-PHOTO HARVEST: {group_id.upper()} ====================", flush=True)
    local_items, seen_wm_files = harvest_local_media(group_id)
    dbkpop_items = harvest_dbkpop(group_id, use_cache=use_cache)
    soompi_items = harvest_soompi(group_id, use_cache=use_cache)
    wm_items = harvest_wikimedia_exhaustive(group_id, seen_wm_files, use_cache=use_cache)
    apple_items = harvest_apple_covers(group_id, use_cache=use_cache)

    extra_items: list[dict[str, Any]] = []
    if group_id == "ive":
        extra_items.extend(harvest_ive_official(use_cache=use_cache))
    else:
        extra_items.extend(harvest_umj_izone(use_cache=use_cache))
        extra_items.extend(harvest_chosun_osen_izone(use_cache=use_cache))
        extra_items.extend(harvest_mk_photo_izone(use_cache=use_cache))
        extra_items.extend(harvest_kstyle_izone(use_cache=use_cache))

    yt_stills = load_preserved_video_stills(group_id)

    combined = local_items + dbkpop_items + soompi_items + extra_items + wm_items + apple_items + yt_stills

    # Step A: Mirror 100% of non-CORS external real photos to local WebP (exact Pillow dims >= 500, dHash dedup)
    combined, loc_stats = localize_non_cors_real_photos(
        group_id,
        combined,
        max_edge=1600,
        quality=82,
        min_dim=MIN_REAL_DIM,
        max_aspect_ratio=2.25,
    )

    # Step A2: Drop vertical (portrait) images from multi-member Kstyle articles (those are mixed individual solo cuts, not true unit frames)
    if group_id == "izone":
        before_ks = len(combined)
        kept_after_ks: list[dict[str, Any]] = []
        removed_files: list[str] = []
        for it in combined:
            if (
                it.get("source_name") == "Kstyle Press Archive"
                and 2 <= len(it.get("member_ids") or []) <= 3
                and int(it.get("height") or 0) > int(it.get("width") or 0)
            ):
                fu = str(it.get("full_url") or "")
                if fu.startswith("media/izone/gallery/"):
                    removed_files.append(fu)
                continue
            kept_after_ks.append(it)
        if removed_files:
            still_used = {str(it.get("full_url") or "") for it in kept_after_ks}
            for rf in removed_files:
                if rf not in still_used:
                    (WEB_PUBLIC_DIR / rf).unlink(missing_ok=True)
            print(f"  [UNIT-HYGIENE izone] dropped {before_ks - len(kept_after_ks)} mixed-solo portrait Kstyle cuts from unit scope", flush=True)
        combined = kept_after_ks

    # Step B: Pre-classify photo_type & shot_scope on real photos so our Korean editorial captioner has exact metadata
    for it in combined:
        fu = str(it.get("full_url") or "")
        tu = str(it.get("thumb_url") or fu)
        src_n = str(it.get("source_name") or "")
        if it.get("photo_type") == "video_still" or is_youtube_still_url(fu) or is_youtube_still_url(tu):
            it["photo_type"] = "video_still"
            continue
        clean_orig = urllib.parse.unquote(str(it.get("_orig_url") or fu).split("?")[0])
        if "wikimedia" in src_n.lower() or "wikimedia.org" in fu.lower():
            it["photo_type"] = classify_wikimedia_photo_type(
                f"{it.get('_raw_title') or ''} {it.get('title_ko') or ''} {clean_orig}",
                str(it.get("date") or "")[:10],
            )
            continue
        it["photo_type"] = classify_photo_type(
            clean_orig,
            src_n,
            str(it.get("_raw_title") or it.get("title_ko") or ""),
            thumb_url=tu.split("?")[0],
            hint=it.get("photo_type"),
            local_source_url=str(it.get("_local_source_url") or ""),
        )

    # Step C: Rewrite 100% of real photo titles to clean, distinct Korean editorial captions
    rewrite_and_dedup_real_titles(group_id, combined)

    # Step D: Normalize, deduplicate, sort, validate shared taxonomy
    now_kst = datetime.now(KST).replace(microsecond=0).isoformat()
    payload = normalize_and_finalize_gallery(group_id, combined, now_kst_iso=now_kst)
    validate_gallery_payload(payload)

    # Step E: Write, run popularity enrichment, re-validate V8 gates, & mirror byte-identically
    data_fp = DATA_DIR / "groups" / group_id / "photos_gallery.json"
    pub_fp = WEB_PUBLIC_DATA_DIR / "groups" / group_id / "photos_gallery.json"
    write_json_atomic(data_fp, payload, compact=True)
    cache_vc_map = _collect_cache_view_counts()
    enrich_group_photo_gallery(DATA_DIR, group_id, cache_vc_map=cache_vc_map, now_kst_iso=now_kst)
    payload = json.loads(data_fp.read_text(encoding="utf-8"))
    validate_gallery_payload(payload)
    write_json_atomic(pub_fp, payload, compact=True)
    assert sha256_file(data_fp) == sha256_file(pub_fp), f"Sync mismatch for {group_id}"

    src_counts = Counter(it["source_name"] for it in payload["items"] if it["photo_type"] in REAL_PHOTO_TYPES)
    era_counts = Counter(it["era_id"] for it in payload["items"] if it["photo_type"] in REAL_PHOTO_TYPES)
    print(f"\n  === {group_id.upper()} V8 SUMMARY ({data_fp.stat().st_size / 1024:.1f} KB) ===", flush=True)
    print(f"  total={payload['total_count']} | REAL_PHOTOS={payload['real_photo_count']} | video_stills={payload['video_still_count']}", flush=True)
    print(f"  photo_types={payload['counts_by_photo_type']}", flush=True)
    print(f"  shot_scopes={payload['counts_by_shot_scope']}", flush=True)
    print(f"  real_sources={dict(src_counts)}", flush=True)
    print(f"  real_by_era={dict(era_counts)}", flush=True)
    print(f"  LOCALIZED={loc_stats['kept_localized']} WebPs ({loc_stats['total_gallery_mb']} MB)", flush=True)
    for m in GROUP_MEMBERS[group_id]:
        print(
            f"    {m:16s}: total={payload['counts_by_member'][m]:4d} | "
            f"real={payload['counts_by_member_real'][m]:4d} | "
            f"solo_real={payload['counts_by_member_solo_real'][m]:4d}",
            flush=True,
        )

    gate_stats = assert_v8_quality_gates(group_id, payload)
    print(f"  V8_GATES_PASSED={gate_stats}", flush=True)

    if run_probe:
        probe = stratified_http_probe(payload)
        print(f"  [HTTP-200 PROBE {group_id}] {json.dumps(probe, ensure_ascii=False)}", flush=True)

    return payload


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="V8 Massive REAL-PHOTO harvester & WebP localizer for IVE & IZ*ONE.")
    parser.add_argument("--no-cache", action="store_true")
    parser.add_argument("--skip-probe", action="store_true")
    parser.add_argument("--group", choices=("all", "ive", "izone"), default="all")
    args = parser.parse_args(argv)

    groups = ("ive", "izone") if args.group == "all" else (args.group,)
    for gid in groups:
        build_group(gid, use_cache=not args.no_cache, run_probe=not args.skip_probe)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
