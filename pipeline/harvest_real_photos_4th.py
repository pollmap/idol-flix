"""V7 Massive REAL-PHOTO Harvester for 4th-Gen Flagship Groups:
  - IVE (6 members: yujin, gaeul, rei, wonyoung, liz, leeseo; 2021-11 .. 2026)
  - IZ*ONE (12 members: izone_eunbi .. izone_wonyoung; pure 2018-06 .. 2021-05 archive)

Focuses on REAL high-resolution photographs (official concept shoots, teaser portraits,
magazine pictorials, red-carpet/photocall/press DSLR shots, concert/stage photos, album art),
strictly separated from preserved verified YouTube video stills (`photo_type: "video_still"`).

Normalizes & validates EVERY item through shared `pipeline/photo_taxonomy.py`:
  - Strict `photo_type`: official_concept | editorial_magazine | event_press | stage_photo | album_goods | video_still
  - Strict `shot_scope`: solo (len==1 ONLY) | unit (2..3) | group (full group)
  - Strict homonym rejection & IVE (>= 2021-11) vs IZ*ONE (<= 2021-05) boundary for Yujin & Wonyoung
  - Accurate `width`, `height`, `aspect` (`portrait` | `landscape` | `square`)

Strictly open HTTP-200 public sources ONLY (ZERO Cloudflare/CAPTCHA/login/403 bypasses):
  1. Local unified `concept_sets.json` & real local `photos.json` assets (`cors_download: true`)
  2. DBKpop WordPress REST API (`dbkpop.com`, ultra-HD studio concept shoots + fast cache thumbs)
  3. Soompi WordPress REST API (`0.soompi.io`, HTTP 200 + `ACAO: *` `cors_download: true` —
     official comeback concept photos + Vogue/Elle/Bazaar/W/Marie Claire/Cosmo/Dazed pictorials)
  4. `ive-official.com` official Starship covers & `dazedkorea.com` Korean editorial pictorials
  5. Exhaustive paginated Wikimedia Commons crawl (`cmcontinue` + `sroffset` to completion,
     standard allowed thumbnail buckets 500px / 1280px / original, `ACAO: *`)
  6. Apple Music official covers (`mzstatic.com`, `ACAO: *`)
  7. Existing verified YouTube HD stills preserved strictly as `photo_type: "video_still"`

Outputs (100% SHA-256 synced):
  - data/groups/ive/photos_gallery.json & web/public/data/groups/ive/photos_gallery.json
  - data/groups/izone/photos_gallery.json & web/public/data/groups/izone/photos_gallery.json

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

# ---------------------------------------------------------------------------
# Era & Concept Rules (REAL era_ids from data/groups/{ive,izone}/eras.json)
# ---------------------------------------------------------------------------

IVE_ERA_RULES: list[tuple[str, str, tuple[str, ...]]] = [
    ("revive_looks", "Looks Can Kill · REVIVE+", (
        "looks can kill", "mirror mirror", "snakeskin", "crumbs", "girls girls girls", "glow motion",
        "revive+", "revive", "blackhole", "bang bang", "super icy", "in your heart", "unreal",
    )),
    ("ive_secret", "IVE SECRET", (
        "ive secret", "xoxz", "wild bird", "dear, my feelings", "gotcha", "midnight kiss",
    )),
    ("ive_empathy", "IVE EMPATHY", (
        "empathy", "rebel heart", "attitude", "you wanna cry", "thank u", "tko",
    )),
    ("ive_switch", "IVE SWITCH", (
        "switch", "해야", "heya", "accendio", "아센디오", "blue heart", "ice queen", "reset",
    )),
    ("ive_mine", "I'VE MINE", (
        "i've mine", "ive mine", "baddie", "배디", "either way", "off the record", "holy moly", "payback",
    )),
    ("ive_ive", "I've IVE", (
        "i've ive", "ive ive", "i am", "kitsch", "키치", "blue blood", "heroine", "hypnosis", "shine with me", "wave",
    )),
    ("after_like", "After LIKE", ("after like", "애프터 라이크", "my satisfaction")),
    ("love_dive", "LOVE DIVE", ("love dive", "러브 다이브", "러브다이브", "royal")),
    ("eleven", "ELEVEN", ("eleven", "일레븐", "take it")),
]

IZONE_ERA_RULES: list[tuple[str, str, tuple[str, ...]]] = [
    ("izone_onereeler", "One-reeler / Act IV", (
        "one-reeler", "one reeler", "onereeler", "panorama", "파노라마", "sequence",
        "d-d-dance", "dddance", "twelve", "o sole mio", "island", "mise-en-scène", "one, the story",
    )),
    ("izone_oneiric", "Oneiric Diary", (
        "oneiric", "환상동화", "secret story of the swan", "ssots", "pretty", "회전목마", "merry-go-round", "rococo", "with*one",
    )),
    ("izone_bloomiz", "BLOOM*IZ", (
        "bloom*iz", "bloomiz", "fiesta", "피에스타", "spaceship", "ayayaya", "so curious", "destiny", "dreamlike", "open your eyes",
    )),
    ("izone_heartiz", "HEART*IZ", (
        "heart*iz", "heartiz", "비올레타", "violeta", "highlight", "really like you", "airplane", "하늘 위로",
        "buenos aires", "vampire", "suki to iwasetai", "eyes on me",
    )),
    ("izone_coloriz", "COLOR*IZ", (
        "color*iz", "coloriz", "라비앙로즈", "la vie en rose", "colors", "o' my", "o my", "memory",
        "produce 48", "produce48", "프로듀스48", "내꺼야", "pick me",
    )),
]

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
    r"baekhyun|jimin|jungkook|v\s+of\s+bts|suga|j-hope|lisa|jennie|ros[eé]|jisoo)\b",
    re.IGNORECASE,
)

# Soompi post exclusion (multi-artist roundups / chart news / quizzes / non-photo news)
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
    r"polaroid[_ ]izone|kyiv[_ ]izone|selector[_ ]pro[_ ]kyiv|chaeyeon20000111)",
    re.IGNORECASE,
)

GROUP_FILENAME_HINT_RE = re.compile(
    r"(?:^|[\W_])(?:group|all|team|ot6|ot12|members|everyone|unit[-_]?all|full[-_]?group)(?:$|[\W_])",
    re.IGNORECASE,
)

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
        if date_str >= "2026-01-01":
            return "revive_looks", "Looks Can Kill · REVIVE+"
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
        return "eleven", "ELEVEN"
    if date_str < "2019-03-15":
        return "izone_coloriz", "COLOR*IZ"
    if date_str < "2020-01-15":
        return "izone_heartiz", "HEART*IZ"
    if date_str < "2020-05-25":
        return "izone_bloomiz", "BLOOM*IZ"
    if date_str < "2020-11-15":
        return "izone_oneiric", "Oneiric Diary"
    return "izone_onereeler", "One-reeler / Act IV"


def format_ko_member_prefix(group_id: str, mids: list[str]) -> str:
    group_label = "IVE" if group_id == "ive" else "IZ*ONE"
    if len(mids) == 1:
        return MEMBER_DISPLAY_KO.get(mids[0], group_label)
    if 2 <= len(mids) <= 3:
        return "·".join(MEMBER_DISPLAY_KO.get(m, m) for m in mids)
    return group_label


def probe_image_dims_fast(url: str, *, allow_full_fallback: bool = True) -> Optional[tuple[int, int]]:
    """Fetch image header bytes to read exact PIL dimensions without downloading huge files."""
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
            if r2.status_code == 200 and len(r2.content) <= 2_000_000:
                with Image.open(io.BytesIO(r2.content)) as im:
                    return int(im.size[0]), int(im.size[1])
    except Exception:
        return None
    return None


# ---------------------------------------------------------------------------
# SOURCE 1: Local Unified Concept Sets + Real Local photos.json Media
# ---------------------------------------------------------------------------

def harvest_local_media(group_id: str) -> tuple[list[dict[str, Any]], set[str]]:
    items: list[dict[str, Any]] = []
    seen_rel: set[str] = set()
    seen_wm_files: set[str] = set()
    all_mids = list(GROUP_MEMBERS[group_id])
    group_label = "IVE" if group_id == "ive" else "IZ*ONE"

    # 1a. concept_sets.json (flagship unified same-concept studio portraits & group covers)
    cs_path = DATA_DIR / "groups" / group_id / "concept_sets.json"
    if cs_path.exists():
        cs_data = json.loads(cs_path.read_text(encoding="utf-8"))
        for cset in cs_data.get("sets", []):
            set_title = str(cset.get("title_ko") or cset.get("set_id") or "").strip()
            set_date = parse_date_from_text(str(cset.get("date") or ""), "2026-10-19" if group_id == "ive" else "2020-06-15")
            set_era = cset.get("era_id")
            set_src = str(cset.get("source_note") or f"{group_label} Official Concept Archive")
            concept_tag = set_title.split("(")[0].strip() or set_title

            g_rel = str(cset.get("group_photo_path") or "").strip()
            if g_rel and g_rel.lower() not in seen_rel and (WEB_PUBLIC_DIR / g_rel).exists():
                seen_rel.add(g_rel.lower())
                with Image.open(WEB_PUBLIC_DIR / g_rel) as im:
                    w, h = im.size
                items.append({
                    "group_id": group_id,
                    "member_ids": all_mids,
                    "photo_type": "official_concept",
                    "era_id": set_era,
                    "concept_tag": concept_tag,
                    "title_ko": sanitize_title(f"{group_label} {set_title} 완전체 공식 컨셉 포토", f"{group_label} 공식 컨셉 포토"),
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
                m_ko = MEMBER_DISPLAY_KO[mid]
                items.append({
                    "group_id": group_id,
                    "member_ids": [mid],
                    "photo_type": "official_concept",
                    "era_id": set_era,
                    "concept_tag": concept_tag,
                    "title_ko": sanitize_title(f"{m_ko} {set_title} 공식 컨셉 포트레이트", f"{m_ko} 공식 컨셉 포토"),
                    "date": set_date,
                    "width": w,
                    "height": h,
                    "thumb_url": m_rel,
                    "full_url": m_rel,
                    "source_name": set_src,
                    "cors_download": True,
                })

    # 1b. photos.json local media (honestly passing _local_source_url so YT-cropped stills become video_still!)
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
            kind = str(ph.get("kind") or "member")
            title_ko = str(ph.get("title_ko") or "").strip()
            date_iso = parse_date_from_text(str(ph.get("date_label") or ""), "2026-01-01" if group_id == "ive" else "2020-06-15")
            era_id = ph.get("era_id")
            inf_era, concept_tag = infer_era_and_tag(group_id, title_ko, date_iso)
            era_id = era_id or inf_era

            mids = [m for m in (ph.get("member_ids") or []) if m in all_mids]
            is_grp = kind in ("group", "album", "lightstick") or len(mids) >= 4 or len(mids) == 0
            if is_grp:
                mids = all_mids

            hint = "album_goods" if kind in ("album", "lightstick") else ("official_concept" if kind == "group" else None)
            items.append({
                "group_id": group_id,
                "member_ids": mids,
                "photo_type": hint,
                "era_id": era_id,
                "concept_tag": concept_tag,
                "title_ko": sanitize_title(title_ko, f"{group_label} 공식 포토"),
                "date": date_iso,
                "width": w,
                "height": h,
                "thumb_url": thumb,
                "full_url": src,
                "source_name": str(ph.get("source_name") or "Official Archive"),
                "cors_download": True,
                "_local_source_url": src_url,
                "_is_group_shot": is_grp,
            })

    print(f"  [LOCAL {group_id}] loaded {len(items)} bundled items", flush=True)
    return items, seen_wm_files


# ---------------------------------------------------------------------------
# SOURCE 2: DBKpop Exhaustive WordPress REST API Crawl
# ---------------------------------------------------------------------------

def _dbkpop_fetch_posts(tag_id: int, search_terms: tuple[str, ...], group_id: str) -> list[dict[str, Any]]:
    sess = get_session()
    posts_by_id: dict[int, dict[str, Any]] = {}

    def fetch_query(params: dict[str, Any]) -> None:
        page = 1
        while page <= 15:
            p = dict(params, per_page="100", page=str(page), _fields="id,date,title,link,content,tags")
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
                time.sleep(0.15)
            except Exception:
                break

    fetch_query({"tags": str(tag_id)})
    for q in search_terms:
        fetch_query({"search": q})

    # Strictly filter to genuine group posts
    out: list[dict[str, Any]] = []
    for post in posts_by_id.values():
        title = strip_html(post.get("title", {}).get("rendered", ""))
        date_iso = str(post.get("date") or "")[:10]
        tags = set(post.get("tags") or [])
        low = title.lower()
        if BANNED_GROUP_RE.search(title):
            continue
        if group_id == "ive":
            if date_iso < "2021-10-01":
                continue
            if tag_id not in tags and not re.search(r"(?<![a-z])ive(?![a-z])|wonyoung|an\s*yujin|gaeul|leeseo", low):
                continue
            if OTHER_GROUPS_RE.search(title) and not re.search(r"(?<![a-z])ive(?![a-z])", low):
                continue
            if re.search(r"comebacks?\s+and\s+debuts|most\s+common\s+birthdays|who['’]s\s+who.*(?:lesserafim|nmixx|aespa|newjeans)", low):
                continue
        else:
            if date_iso > "2021-05-31" or date_iso < "2018-05-01":
                continue
            if tag_id not in tags and not re.search(r"iz\*?one|izone", low):
                continue
            if OTHER_GROUPS_RE.search(title) and not re.search(r"iz\*?one|izone", low):
                continue
            if re.search(r"comebacks?\s+and\s+debuts|most\s+common\s+birthdays", low):
                continue
        out.append(post)
    return out


def harvest_dbkpop(group_id: str, *, use_cache: bool = True) -> list[dict[str, Any]]:
    cache_name = "dbkpop_ive_v2.json" if group_id == "ive" else "dbkpop_izone_v3.json"
    if use_cache:
        cached = load_cache(cache_name)
        if isinstance(cached, list) and cached:
            print(f"  [DBKpop {group_id}] loaded {len(cached)} real photos from cache", flush=True)
            return cached

    if group_id == "ive":
        posts = _dbkpop_fetch_posts(370, (), "ive")
        # Also include https://dbkpop.com/group/ive/ which embeds 2025-2026 IVE FooGalleries
        try:
            r_grp = get_session().get("https://dbkpop.com/group/ive/", timeout=15)
            if r_grp.status_code == 200:
                posts.append({
                    "id": 999370,
                    "date": "2026-11-01T00:00:00",
                    "title": {"rendered": "IVE Official Concept & Who's Who Gallery"},
                    "content": {"rendered": r_grp.text},
                })
        except Exception:
            pass
    else:
        posts = _dbkpop_fetch_posts(127, (), "izone")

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
        era_id, concept_tag = infer_era_and_tag(group_id, post_title_clean, date_iso)

        # Check if post is a solo member pictorial/profile post
        post_mids = detect_members_strict(group_id, post_title_clean, date_str=date_iso)
        post_is_solo = len(post_mids) == 1

        # 1. Anchored FooGallery / Lightbox images (best: full upload URL + cached thumb URL + caption!)
        for m in anchor_re.finditer(html):
            full_url = re.sub(r"^http://", "https://", m.group(1).strip(), flags=re.I)
            a_attrs = m.group(2)
            inner = m.group(3)
            if re.search(r"-\d+x\d+\.(?:jpg|jpeg|png|webp)$", full_url, re.I):
                continue
            low_u = full_url.lower()
            if low_u in seen_full:
                continue
            if OTHER_GROUPS_RE.search(full_url) or re.search(r"maxresdefault|hqdefault|sddefault|mqdefault|youtube", low_u):
                continue
            img_date = date_iso
            if post.get("id") == 999370:
                ym_m = re.search(r"/uploads/(202[1-6])/(\d{2})/", full_url)
                if ym_m:
                    img_date = f"{ym_m.group(1)}-{ym_m.group(2)}-15"
            img_era_id, img_concept_tag = infer_era_and_tag(group_id, full_url + " " + post_title_clean, img_date)

            cap_m = re.search(r'data-caption-title=["\']([^"\']+)["\']', a_attrs + " " + inner, re.I)
            cap = strip_html(cap_m.group(1)) if cap_m else ""
            thumb_m = re.search(r'src=["\'](https?://dbkpop\.com/wp-content/uploads/[^"\']+)["\']', inner, re.I)
            thumb_url = re.sub(r"^http://", "https://", thumb_m.group(1).strip(), flags=re.I) if thumb_m else full_url
            w_m = re.search(r'width=["\'](\d+)["\']', inner, re.I)
            h_m = re.search(r'height=["\'](\d+)["\']', inner, re.I)
            tw = int(w_m.group(1)) if w_m else 0
            th = int(h_m.group(1)) if h_m else 0

            fname = urllib.parse.unquote(full_url.rsplit("/", 1)[-1])
            fn_clean = re.sub(r"\.[A-Za-z0-9]+$", "", fname).replace("_", " ").replace("-", " ")

            # Member attribution: filename FIRST, then caption, then solo post title
            is_grp = bool(GROUP_FILENAME_HINT_RE.search(fname)) or bool(GROUP_FILENAME_HINT_RE.search(cap))
            mids = detect_members_strict(group_id, fn_clean, date_str=date_iso, url=full_url)
            if not mids and cap:
                mids = detect_members_strict(group_id, cap, date_str=date_iso, url=full_url)
            if is_grp:
                mids = all_mids
            elif not mids:
                if post_is_solo:
                    mids = post_mids
                else:
                    is_grp = True
                    mids = all_mids

            seen_full.add(low_u)
            prefix = format_ko_member_prefix(group_id, mids)
            title_ko = sanitize_title(f"{prefix} · {post_title_clean}", f"{prefix} 공식 컨셉 포토")
            raw_entries.append({
                "group_id": group_id,
                "member_ids": mids,
                "era_id": img_era_id,
                "concept_tag": img_concept_tag,
                "title_ko": title_ko,
                "date": img_date,
                "width": tw,
                "height": th,
                "thumb_url": thumb_url,
                "full_url": full_url,
                "source_name": "DBKpop Official Archive",
                "cors_download": False,
                "_is_group_shot": is_grp,
            })

        # 2. Standalone <img>s in post (not already captured via <a>)
        for m in img_standalone_re.finditer(html):
            full_url = re.sub(r"^http://", "https://", m.group(1).strip(), flags=re.I)
            attrs = m.group(2)
            # Strip WordPress resized suffix to get clean full URL
            orig_url = re.sub(r"-\d+x\d+(\.(?:jpg|jpeg|png|webp))$", r"\1", full_url, flags=re.I)
            low_u = orig_url.lower()
            if low_u in seen_full or OTHER_GROUPS_RE.search(orig_url) or re.search(r"maxresdefault|hqdefault|sddefault|mqdefault|youtube", low_u):
                continue
            fname = urllib.parse.unquote(orig_url.rsplit("/", 1)[-1])
            fn_clean = re.sub(r"\.[A-Za-z0-9]+$", "", fname).replace("_", " ").replace("-", " ")
            alt_m = re.search(r'alt=["\']([^"\']+)["\']', attrs, re.I)
            alt = strip_html(alt_m.group(1)) if alt_m else ""
            w_m = re.search(r'width=["\'](\d+)["\']', attrs, re.I)
            h_m = re.search(r'height=["\'](\d+)["\']', attrs, re.I)
            tw = int(w_m.group(1)) if w_m else 0
            th = int(h_m.group(1)) if h_m else 0

            is_grp = bool(GROUP_FILENAME_HINT_RE.search(fname)) or bool(GROUP_FILENAME_HINT_RE.search(alt))
            mids = detect_members_strict(group_id, fn_clean, date_str=date_iso, url=orig_url)
            if not mids and alt:
                mids = detect_members_strict(group_id, alt, date_str=date_iso, url=orig_url)
            if is_grp:
                mids = all_mids
            elif not mids:
                if post_is_solo:
                    mids = post_mids
                else:
                    is_grp = True
                    mids = all_mids

            seen_full.add(low_u)
            prefix = format_ko_member_prefix(group_id, mids)
            title_ko = sanitize_title(f"{prefix} · {post_title_clean}", f"{prefix} 공식 컨셉 포토")
            raw_entries.append({
                "group_id": group_id,
                "member_ids": mids,
                "era_id": era_id,
                "concept_tag": concept_tag,
                "title_ko": title_ko,
                "date": date_iso,
                "width": tw,
                "height": th,
                "thumb_url": full_url,
                "full_url": orig_url,
                "source_name": "DBKpop Official Archive",
                "cors_download": False,
                "_is_group_shot": is_grp,
            })

    # Resolve real aspect/dimensions fast using Range header on full_url (or cache thumb) for items missing dims
    need_dims = [e for e in raw_entries if e["width"] < 400 or e["height"] < 400]
    if need_dims:
        print(f"  [DBKpop {group_id}] reading real dimensions for {len(need_dims)} images (16 workers)...", flush=True)
        done = 0
        with ThreadPoolExecutor(max_workers=16) as ex:
            futs = {ex.submit(probe_image_dims_fast, e["full_url"]): e for e in need_dims}
            for fut in as_completed(futs):
                e = futs[fut]
                dims = fut.result()
                if dims == (-1, -1):
                    e["width"], e["height"] = 0, 0
                elif dims and dims[0] >= 300 and dims[1] >= 300:
                    e["width"], e["height"] = dims
                elif e["width"] > 0 and e["height"] > 0:
                    # Scale up thumbnail dims preserving exact aspect ratio
                    scale = max(1600 / max(e["width"], e["height"]), 1.0)
                    e["width"] = int(round(e["width"] * scale))
                    e["height"] = int(round(e["height"] * scale))
                else:
                    e["width"], e["height"] = (2000, 1333) if e["_is_group_shot"] else (1600, 2000)
                done += 1
                if done % 250 == 0 or done == len(need_dims):
                    print(f"    [DBKpop {group_id}] dims {done}/{len(need_dims)}", flush=True)

    # Filter out extreme aspect ratios or tiny broken items
    clean = [
        e for e in raw_entries
        if e["width"] >= 400 and e["height"] >= 400
        and max(e["width"] / e["height"], e["height"] / e["width"]) <= 2.6
    ]
    save_cache(cache_name, clean)
    print(f"  [DBKpop {group_id}] harvested {len(clean)} ultra-HD official photos", flush=True)
    return clean


# ---------------------------------------------------------------------------
# SOURCE 3: Soompi Exhaustive WordPress REST API Crawl (0.soompi.io, ACAO: *)
# ---------------------------------------------------------------------------

SOOMPI_TAGS_BY_GROUP: dict[str, list[tuple[int, Optional[str]]]] = {
    "ive": [
        (66289, None),       # IVE (1,437 posts)
        (60977, "yujin"),    # An Yu Jin
        (21159, "wonyoung"), # Jang Won Young
        (66749, "gaeul"),    # Gaeul
        (37331, "rei"),      # Rei
        (66474, "liz"),      # Liz
        (66473, "leeseo"),   # Leeseo
    ],
    "izone": [
        (60123, None),           # IZ*ONE (737 posts)
        (60977, "izone_yujin"),
        (21159, "izone_wonyoung"),
        (58529, "izone_sakura"),
        (61181, "izone_hyewon"),
        (60767, "izone_yena"),
        (20251, "izone_chaeyeon"),
        (66880, "izone_chaewon"),
        (61177, "izone_minju"),
        (60413, "izone_nako"),
        (60415, "izone_hitomi"),
        (61179, "izone_yuri"),
        (61171, "izone_eunbi"),
    ],
}


def _soompi_is_dedicated_photo_post(group_id: str, title: str, date_iso: str) -> bool:
    if not title or BANNED_GROUP_RE.search(title):
        return False
    if group_id == "ive":
        if date_iso < "2021-10-25":
            return False
    else:
        if date_iso < "2018-06-01" or date_iso > "2021-05-31":
            return False

    if SOOMPI_POST_REJECT_RE.search(title):
        return False
    if OTHER_GROUPS_RE.search(title):
        return False
    if is_homonym_or_invalid(group_id, title, date_str=date_iso):
        return False

    # Title must reference group or at least one member of group_id
    has_grp = bool(re.search(r"(?<![A-Za-z])ive(?![A-Za-z])", title, re.I)) if group_id == "ive" else bool(re.search(r"iz\*?one|izone|produce\s*48", title, re.I))
    has_mem = bool(detect_members_strict(group_id, title, date_str=date_iso))
    if not (has_grp or has_mem):
        return False
    return bool(SOOMPI_POST_ALLOW_RE.search(title))


def _extract_preceding_member_heading(group_id: str, html_prefix: str, date_iso: str) -> list[str]:
    """Check short standalone label heading right before an <img> (e.g. <h3>Wonyoung</h3> or <p><strong>Liz</strong></p>)."""
    tail = html_prefix[-320:]
    # Find the last block element (<p>, <h3>, <h4>, <h2>, <figcaption>)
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
            cleaned = [
                it for it in cached
                if not SOOMPI_POST_REJECT_RE.search(str(it.get("title_ko") or ""))
            ]
            print(f"  [Soompi {group_id}] loaded {len(cleaned)}/{len(cached)} strict-filtered real photos from cache", flush=True)
            return cleaned

    sess = get_session()
    posts_by_id: dict[int, dict[str, Any]] = {}
    date_after = "2021-10-25T00:00:00" if group_id == "ive" else "2018-06-01T00:00:00"
    date_before = "2026-12-31T23:59:59" if group_id == "ive" else "2021-05-31T23:59:59"

    for tag_id, _member_hint in SOOMPI_TAGS_BY_GROUP[group_id]:
        page = 1
        max_pages = 18 if _member_hint is None else 5
        while page <= max_pages:
            params = {
                "tags": str(tag_id),
                "per_page": "100",
                "page": str(page),
                "after": date_after,
                "before": date_before,
                "_fields": "id,date,title,link,content",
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
                    pid = int(p["id"])
                    if pid not in posts_by_id:
                        posts_by_id[pid] = p
                tot_pages = int(r.headers.get("X-WP-TotalPages") or r.headers.get("x-wp-totalpages") or 1)
                if page >= tot_pages:
                    break
                page += 1
                time.sleep(0.12)
            except Exception:
                break
        print(f"  [Soompi {group_id}] tag={tag_id} -> unique posts so far: {len(posts_by_id)}", flush=True)

    all_mids = list(GROUP_MEMBERS[group_id])
    img_re = re.compile(r"<img\b[^>]+>", re.IGNORECASE)
    seen_urls: set[str] = set()
    items: list[dict[str, Any]] = []
    kept_posts = 0

    for post in posts_by_id.values():
        post_title = strip_html(post.get("title", {}).get("rendered", ""))
        date_iso = str(post.get("date") or "")[:10]
        if not re.match(r"^\d{4}-\d{2}-\d{2}$", date_iso):
            continue
        if not _soompi_is_dedicated_photo_post(group_id, post_title, date_iso):
            continue

        html = str(post.get("content", {}).get("rendered") or "")
        # Determine if this entire article is a dedicated SOLO member article (e.g. Vogue pictorial, solo cover)
        title_mids = detect_members_strict(group_id, post_title, date_str=date_iso)
        title_has_group_comeback = bool(re.search(
            r"\b(?:comeback|concept\s*photos?|teasers?|m/?v|music\s*video|album|mini\s*album|single|debut|members)\b",
            post_title, re.I,
        ))
        is_solo_article = len(title_mids) == 1 and not (
            re.search(r"(?<![A-Za-z])ive(?![A-Za-z])|iz\*?one", post_title, re.I) and title_has_group_comeback
        )
        era_id, concept_tag = infer_era_and_tag(group_id, post_title, date_iso)

        # Clean post title prefix
        post_title_short = re.sub(r"^(?:Watch|Update|Updated|Exclusive):\s*", "", post_title, flags=re.I).strip()
        if len(post_title_short) > 78:
            post_title_short = post_title_short[:75].rstrip() + "..."

        # Determine photo_type hint for Soompi post
        if re.search(r"vogue|elle|bazaar|w\s*korea|cosmopolitan|marie\s*claire|dazed|gq|allure|singles|esquire|nylon|pictorial|magazine|editorial|campaign|ambassador|dior|miu\s*miu|fendi|bulgari|bvlgari|valentino|innisfree|amuse|tommy|rolarola|lacoste|coach|kerastase|fred|chaumet|longines|burberry", post_title, re.I):
            post_ptype_hint = "editorial_magazine"
        elif re.search(r"concept|teaser|profile|jacket|season'?s\s*greetings|photobook|comeback|debut|spin-?off|film|m/?v|music\s*video|album|single|revive|blackhole|bang\s*bang|looks\s*can\s*kill|crumbs|xoxz|rebel\s*heart|attitude|heya|accendio|baddie|either\s*way|kitsch|after\s*like|love\s*dive|eleven|panorama|fiesta|violeta|la\s*vie\s*en\s*rose|secret\s*story|d-d-dance|oneiric|one-?reeler|bloom\*iz|heart\*iz|color\*iz", post_title, re.I):
            post_ptype_hint = "official_concept"
        elif re.search(r"concert|showcase|stage|tour|lollapalooza|festival", post_title, re.I):
            post_ptype_hint = "stage_photo"
        else:
            post_ptype_hint = "event_press"

        post_img_added = 0
        for m in img_re.finditer(html):
            tag = m.group(0)
            src_m = re.search(r'src=["\'](https?://(?:0\.)?soompi\.io/wp-content/uploads/[^"\']+\.(?:jpg|jpeg|png|webp))(?:\?[^"\']*)?["\']', tag, re.I)
            if not src_m:
                continue
            raw_url = src_m.group(1).strip()
            # Strip WP thumbnail dimension suffix if any to get original full size
            full_url = re.sub(r"-\d+x\d+(\.(?:jpg|jpeg|png|webp))$", r"\1", raw_url, flags=re.I)
            low_u = full_url.lower()
            if low_u in seen_urls:
                continue
            fname = urllib.parse.unquote(full_url.rsplit("/", 1)[-1])
            if SOOMPI_IMG_REJECT_RE.search(fname) or OTHER_GROUPS_RE.search(fname):
                continue

            w_m = re.search(r'width=["\'](\d+)["\']', tag, re.I)
            h_m = re.search(r'height=["\'](\d+)["\']', tag, re.I)
            w = int(w_m.group(1)) if w_m else 0
            h = int(h_m.group(1)) if h_m else 0
            # Require crisp high-res images when dimensions are declared
            if w > 0 and h > 0:
                if w < 500 or h < 450:
                    continue
                if max(w / h, h / w) > 2.35:
                    continue
            else:
                # Reject likely banner pngs without dimensions
                if low_u.endswith(".png"):
                    continue
                w, h = 1200, 1500

            alt_m = re.search(r'alt=["\']([^"\']+)["\']', tag, re.I)
            alt = strip_html(alt_m.group(1)) if alt_m else ""
            if OTHER_GROUPS_RE.search(alt):
                continue

            fn_clean = re.sub(r"\.[A-Za-z0-9]+$", "", fname).replace("_", " ").replace("-", " ")
            fn_clean = re.sub(r"\b[0-9a-f]{6}\b", " ", fn_clean)  # strip random hex suffix like 57233e

            # Razor-sharp member attribution: filename -> alt -> solo article -> preceding heading -> group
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
            prefix = format_ko_member_prefix(group_id, mids)
            title_ko = sanitize_title(f"{prefix} · {post_title_short}", f"{prefix} 공식 포토")
            items.append({
                "group_id": group_id,
                "member_ids": mids,
                "photo_type": post_ptype_hint,
                "era_id": era_id,
                "concept_tag": concept_tag,
                "title_ko": title_ko,
                "date": date_iso,
                "width": w,
                "height": h,
                "thumb_url": full_url,
                "full_url": full_url,
                "source_name": "Soompi Official Photo",
                "cors_download": True,  # 0.soompi.io sends ACAO: *
                "_is_group_shot": is_grp,
            })
            post_img_added += 1
        if post_img_added > 0:
            kept_posts += 1

    save_cache(cache_name, items)
    print(f"  [Soompi {group_id}] harvested {len(items)} high-res photos from {kept_posts} dedicated posts", flush=True)
    return items


# ---------------------------------------------------------------------------
# SOURCE 4: ive-official.com + dazedkorea.com Editorial Pictorials
# ---------------------------------------------------------------------------

def harvest_ive_official(*, use_cache: bool = True) -> list[dict[str, Any]]:
    """Harvest official Starship high-res discography covers from ive-official.com."""
    cache_name = "ive_official_only_v1.json"
    if use_cache:
        cached = load_cache(cache_name)
        if isinstance(cached, list) and cached:
            print(f"  [IVE-Official] loaded {len(cached)} official covers from cache", flush=True)
            return cached

    sess = get_session()
    items: list[dict[str, Any]] = []
    seen: set[str] = set()
    all_ive = list(GROUP_MEMBERS["ive"])

    try:
        r = sess.get("https://ive-official.com/discography/", timeout=15)
        if r.status_code == 200:
            paths = sorted(set(re.findall(r'/assets/images/uploads/[^"\']+\.(?:jpg|jpeg|png|webp)', r.text, re.I)))
            for rel in paths:
                u = "https://ive-official.com" + rel
                if u.lower() in seen:
                    continue
                seen.add(u.lower())
                date_iso = parse_date_from_text(rel, "2025-06-15")
                era_id, tag = infer_era_and_tag("ive", rel, date_iso)
                dims = probe_image_dims_fast(u) or (1500, 1500)
                if dims == (-1, -1):
                    continue
                items.append({
                    "group_id": "ive",
                    "member_ids": all_ive,
                    "photo_type": "album_goods",
                    "era_id": era_id,
                    "concept_tag": tag,
                    "title_ko": sanitize_title(f"IVE 《{tag}》 공식 온라인 커버", "IVE 공식 앨범 커버"),
                    "date": date_iso,
                    "width": dims[0],
                    "height": dims[1],
                    "thumb_url": u,
                    "full_url": u,
                    "source_name": "IVE Official (ive-official.com)",
                    "cors_download": False,
                    "_is_group_shot": True,
                })
    except Exception:
        pass

    save_cache(cache_name, items)
    print(f"  [IVE-Official] harvested {len(items)} official covers", flush=True)
    return items


# ---------------------------------------------------------------------------
# SOURCE 5: Exhaustive Paginated Wikimedia Commons Crawl (cmcontinue + sroffset)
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
        'intitle:"Produce 48"', 'intitle:"Kwon Eun-bi" 2018', 'intitle:"Kwon Eun-bi" 2019',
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
                "action": "query",
                "list": "categorymembers",
                "cmtitle": cat,
                "cmtype": "file|subcat" if d < max_depth else "file",
                "cmlimit": "500",
            }
            if cmcontinue:
                params["cmcontinue"] = cmcontinue
            data = wm_api(params)
            for m in data.get("query", {}).get("categorymembers", []):
                ns = m.get("ns")
                t = m.get("title", "")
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


def wm_search_paginated(query: str, max_results: int = 300) -> list[str]:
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
        nxt = data.get("continue", {}).get("sroffset")
        if nxt is None:
            break
        sroffset = int(nxt)
        time.sleep(0.25)
    return titles


def wm_fetch_imageinfo(titles: list[str], thumb_width: int) -> dict[str, dict[str, Any]]:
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
            t = page.get("title")
            iis = page.get("imageinfo")
            if not t or not iis:
                continue
            out[t] = {"ii": iis[0], "cats": [c.get("title", "") for c in page.get("categories", [])]}
        time.sleep(0.05)
    return out


def harvest_wikimedia_exhaustive(group_id: str, skip_files: set[str], *, use_cache: bool = True) -> list[dict[str, Any]]:
    cache_name = f"wm_{group_id}_v2.json"
    if use_cache:
        cached = load_cache(cache_name)
        if isinstance(cached, list) and cached:
            lo_date = "2021-11-01" if group_id == "ive" else "2018-05-01"
            hi_date = "2026-12-31" if group_id == "ive" else "2021-05-31"
            cleaned = [
                it for it in cached
                if lo_date <= str(it.get("date") or "")[:10] <= hi_date
                and not WM_REJECT_RE.search(str(it.get("title_ko") or "") + " " + str(it.get("full_url") or ""))
            ]
            print(f"  [WM {group_id}] loaded {len(cleaned)}/{len(cached)} strict-filtered real photos from cache", flush=True)
            return cleaned

    members = GROUP_MEMBERS[group_id]
    file_to_members: dict[str, set[str]] = defaultdict(set)
    group_files: set[str] = set()

    for mid, cats in WM_MEMBER_CATS[group_id].items():
        for cat in cats:
            flist = wm_crawl_category(cat, max_depth=4)
            for ft in flist:
                file_to_members[ft].add(mid)
            if flist:
                print(f"  [WM {group_id}] {mid:15s} {cat} -> {len(flist)}", flush=True)

    if group_id == "ive":
        for ft in wm_crawl_category("Category:Ive", max_depth=4, skip_members=True):
            group_files.add(ft)
    else:
        for ft in wm_crawl_category("Category:Iz*One", max_depth=4, skip_members=True):
            group_files.add(ft)
        for ft in wm_crawl_category("Category:Produce 48", max_depth=3, skip_members=False):
            m_hit = detect_members_strict("izone", ft)
            for m in m_hit:
                file_to_members[ft].add(m)

    for q in WM_SEARCH_QUERIES[group_id]:
        found = wm_search_paginated(q, max_results=250)
        for ft in found:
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
        time.sleep(0.2)

    all_titles = sorted(set(file_to_members.keys()) | group_files)
    filtered: list[str] = []
    for ft in all_titles:
        low = ft.lower()
        if not low.endswith((".jpg", ".jpeg", ".png", ".webp")):
            continue
        if WM_REJECT_RE.search(low) or BANNED_GROUP_RE.search(low):
            continue
        if ft.replace(" ", "_").lower() in skip_files:
            continue
        filtered.append(ft)

    print(f"  [WM {group_id}] fetching imageinfo (500px) for {len(filtered)} candidates...", flush=True)
    info_500 = wm_fetch_imageinfo(filtered, WM_THUMB_WIDTH)

    need_1280 = [
        ft for ft, rec in info_500.items()
        if int(rec["ii"].get("width") or 0) >= 300
        and int(rec["ii"].get("height") or 0) >= 300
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
        ii = rec["ii"]
        cats = rec["cats"]
        mime = str(ii.get("mime") or "").lower()
        ow, oh = int(ii.get("width") or 0), int(ii.get("height") or 0)
        if ow < 300 or oh < 300 or mime not in ("image/jpeg", "image/png", "image/webp"):
            continue
        if max(ow / oh, oh / ow) > 2.6:
            continue

        thumb_url = str(ii.get("thumburl") or ii.get("url") or "").strip()
        if ft in info_1280 and info_1280[ft]["ii"].get("thumburl"):
            iil = info_1280[ft]["ii"]
            full_url = str(iil["thumburl"]).strip()
            w, h = int(iil.get("thumbwidth") or ow), int(iil.get("thumbheight") or oh)
        else:
            full_url = str(ii.get("url") or "").strip()
            w, h = ow, oh

        ext = ii.get("extmetadata") or {}
        dt_orig = strip_html(str((ext.get("DateTimeOriginal") or {}).get("value") or ""))
        cat_blob = " ".join(cats)
        date_iso = (
            parse_date_from_text(ft)
            or parse_date_from_text(dt_orig)
            or parse_date_from_text(cat_blob)
            or ("2024-06-15" if group_id == "ive" else "2019-10-15")
        )

        # Strict active-era date separation!
        if group_id == "ive" and date_iso < "2021-11-01":
            continue
        if group_id == "izone" and (date_iso < "2018-05-01" or date_iso > "2021-05-31"):
            continue
        if WM_REJECT_RE.search(ft + " " + full_url):
            continue
        if is_homonym_or_invalid(group_id, ft + " " + cat_blob, date_str=date_iso, url=full_url):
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

        base_fn = re.sub(r"\.[A-Za-z0-9]{2,5}$", "", ft[5:] if ft.lower().startswith("file:") else ft).replace("_", " ")
        base_fn = re.sub(r"^(?:\d{6,8}|20\d{2}[-.\s]\d{1,2}[-.\s]\d{1,2})\s*", "", base_fn).strip()
        if len(base_fn) > 68:
            base_fn = base_fn[:65].rstrip() + "..."
        prefix = format_ko_member_prefix(group_id, mids)
        title_ko = sanitize_title(f"{prefix} · {base_fn}", f"{prefix} 공식 포토")
        era_id, concept_tag = infer_era_and_tag(group_id, ft + " " + cat_blob, date_iso)

        items.append({
            "group_id": group_id,
            "member_ids": mids,
            "era_id": era_id,
            "concept_tag": concept_tag,
            "title_ko": title_ko,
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
    print(f"  [WM {group_id}] harvested {len(items)} strict-era Wikimedia real photos", flush=True)
    return items


# ---------------------------------------------------------------------------
# SOURCE 6: Apple Music Official Covers (Strict Era Boundary)
# ---------------------------------------------------------------------------

def harvest_apple_covers(group_id: str, *, use_cache: bool = True) -> list[dict[str, Any]]:
    cache_name = f"apple_{group_id}_v2.json"
    if use_cache:
        cached = load_cache(cache_name)
        if isinstance(cached, list):
            return cached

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
                if group_id == "izone" and rel_date > "2021-05-31":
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
                    "title_ko": sanitize_title(f"{aname} 《{cname}》 공식 앨범 커버", f"{aname} 앨범 커버"),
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
    print(f"  [Apple {group_id}] harvested {len(items)} official covers", flush=True)
    return items


# ---------------------------------------------------------------------------
# SOURCE 7: Preserve Verified YouTube Video Stills (STRICTLY photo_type="video_still")
# ---------------------------------------------------------------------------

def load_preserved_video_stills(group_id: str) -> list[dict[str, Any]]:
    """Keep all existing verified YouTube HD stills from V6/V6.1 strictly tagged `video_still`."""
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
        stills.append(it_copy)
    print(f"  [YT-PRESERVED {group_id}] preserved {len(stills)} verified YouTube stills (strictly video_still)", flush=True)
    return stills


# ---------------------------------------------------------------------------
# Stratified HTTP-200 Live Verification
# ---------------------------------------------------------------------------

def stratified_http_probe(payload: dict[str, Any]) -> dict[str, Any]:
    import random

    random.seed(20261229)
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
    print(f"\n==================== V7 REAL-PHOTO HARVEST: {group_id.upper()} ====================", flush=True)
    local_items, seen_wm_files = harvest_local_media(group_id)
    dbkpop_items = harvest_dbkpop(group_id, use_cache=use_cache)
    soompi_items = harvest_soompi(group_id, use_cache=use_cache)
    extra_items = harvest_ive_official(use_cache=use_cache) if group_id == "ive" else []
    wm_items = harvest_wikimedia_exhaustive(group_id, seen_wm_files, use_cache=use_cache)
    apple_items = harvest_apple_covers(group_id, use_cache=use_cache)
    yt_stills = load_preserved_video_stills(group_id)

    combined = local_items + dbkpop_items + soompi_items + extra_items + wm_items + apple_items + yt_stills
    now_kst = datetime.now(KST).replace(microsecond=0).isoformat()
    payload = normalize_and_finalize_gallery(group_id, combined, now_kst_iso=now_kst)
    validate_gallery_payload(payload)

    # Write, run V7 popularity enrichment (preserving real view_counts on video_stills only), & mirror byte-identically
    data_fp = DATA_DIR / "groups" / group_id / "photos_gallery.json"
    pub_fp = WEB_PUBLIC_DATA_DIR / "groups" / group_id / "photos_gallery.json"
    write_json_atomic(data_fp, payload, compact=True)
    cache_vc_map = _collect_cache_view_counts()
    enrich_group_photo_gallery(DATA_DIR, group_id, cache_vc_map=cache_vc_map, now_kst_iso=now_kst)
    payload = json.loads(data_fp.read_text(encoding="utf-8"))
    validate_gallery_payload(payload)
    write_json_atomic(pub_fp, payload, compact=True)
    assert sha256_file(data_fp) == sha256_file(pub_fp), f"Sync mismatch for {group_id}"

    # Source breakdown
    src_counts = Counter(it["source_name"] for it in payload["items"] if it["photo_type"] in REAL_PHOTO_TYPES)
    print(f"\n  === {group_id.upper()} V7 SUMMARY ({data_fp.stat().st_size / 1024:.1f} KB) ===", flush=True)
    print(f"  total={payload['total_count']} | REAL_PHOTOS={payload['real_photo_count']} | video_stills={payload['video_still_count']}", flush=True)
    print(f"  photo_types={payload['counts_by_photo_type']}", flush=True)
    print(f"  shot_scopes={payload['counts_by_shot_scope']}", flush=True)
    print(f"  real_sources={dict(src_counts)}", flush=True)
    for m in GROUP_MEMBERS[group_id]:
        print(
            f"    {m:16s}: total={payload['counts_by_member'][m]:4d} | "
            f"real={payload['counts_by_member_real'][m]:4d} | "
            f"solo_real={payload['counts_by_member_solo_real'][m]:4d}",
            flush=True,
        )

    if run_probe:
        probe = stratified_http_probe(payload)
        print(f"  [HTTP-200 PROBE {group_id}] {json.dumps(probe, ensure_ascii=False)}", flush=True)

    return payload


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="V7 Massive REAL-PHOTO harvester for IVE & IZ*ONE.")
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
