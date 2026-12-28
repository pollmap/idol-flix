"""Fetch, validate, crop (4:5 top-weighted portrait), and bundle CC-licensed real member
profile portraits for all 27 K-pop groups (177 members) in IDOLFLIX from Wikimedia Commons
and Wikipedia (en/ko).

Outputs:
  - web/public/members/{group_id}/{member_id}.jpg (400x500 progressive JPEG)
  - data/member_portraits_manifest.json
  - visual contact sheets in scratch/ for direct visual QA
"""
from __future__ import annotations

import concurrent.futures
import io
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
PUBLIC_MEMBERS_DIR = ROOT / "web" / "public" / "members"
MANIFEST_PATH = DATA_DIR / "member_portraits_manifest.json"

UA = "IdolFlixPortraitBuilder/1.0 (https://pollmap.github.io/idol-flix; contact: pollmap@users.noreply.github.com)"

GROUP_COMMONS_CAT: dict[str, list[str]] = {
    "kiiikiii": ["Category:Members of KiiiKiii"],
    "ive": ["Category:Members of Ive"],
    "monsta_x": ["Category:Members of Monsta X"],
    "illit": ["Category:Members of Illit"],
    "seventeen": ["Category:Members of Seventeen"],
    "bts": ["Category:Members of BTS"],
    "txt": ["Category:Members of Tomorrow X Together"],
    "enhypen": ["Category:Members of Enhypen"],
    "newjeans": ["Category:Members of NewJeans"],
    "boynextdoor": ["Category:BoyNextDoor", "Category:Members of BoyNextDoor"],
    "tws": ["Category:Members of TWS"],
    "shinee": ["Category:Members of SHINee"],
    "red_velvet": ["Category:Members of Red Velvet (musical group)"],
    "nct_dream": ["Category:Members of NCT Dream"],
    "aespa": ["Category:Aespa", "Category:Members of Aespa"],
    "riize": ["Category:Members of Riize"],
    "hearts2hearts": ["Category:Hearts2Hearts"],
    "twice": ["Category:Members of Twice (musical group)"],
    "stray_kids": ["Category:Members of Stray Kids"],
    "itzy": ["Category:Members of Itzy"],
    "nmixx": ["Category:Members of Nmixx"],
    "blackpink": ["Category:Blackpink", "Category:Members of Blackpink"],
    "babymonster": ["Category:BabyMonster", "Category:Babymonster"],
    "izone": ["Category:Members of Iz*One"],
    "stayc": ["Category:Members of STAYC"],
    "idle": ["Category:Members of (G)I-dle"],
    "zb1": ["Category:Members of Zerobaseone"],
}

# Explicit Commons category overrides where stage name differs from birth name in Commons category
MEMBER_COMMONS_OVERRIDE: dict[tuple[str, str], str] = {
    # KiiiKiii
    ("kiiikiii", "jiyu"): "Category:Jiyu",
    ("kiiikiii", "leesol"): "Category:Leesol",
    ("kiiikiii", "sui"): "Category:Sui",
    ("kiiikiii", "haum"): "Category:Haum",
    ("kiiikiii", "kya"): "Category:Kya (vocalist)",
    # ILLIT
    ("illit", "yunah"): "Category:Yunah",
    ("illit", "minju"): "Category:Park Min-ju",
    ("illit", "moka"): "Category:Sakai Moka",
    ("illit", "wonhee"): "Category:Wonhee (singer)",
    ("illit", "iroha"): "Category:Iroha Hokazono",
    # IVE
    ("ive", "yujin"): "Category:An Yu-jin",
    ("ive", "wonyoung"): "Category:Jang Won-young",
    # MONSTA X
    ("monsta_x", "im"): "Category:I.M (rapper)",
    ("monsta_x", "joohoney"): "Category:Joohoney",
    # SEVENTEEN
    ("seventeen", "scoups"): "Category:S.Coups",
    ("seventeen", "the8"): "Category:The8",
    ("seventeen", "dk"): "Category:DK (South Korean vocalist, born 1997)",
    ("seventeen", "dino"): "Category:Dino (singer)",
    # BTS
    ("bts", "jin"): "Category:Jin (vocalist)",
    ("bts", "suga"): "Category:Suga (rapper)",
    ("bts", "jhope"): "Category:J-Hope",
    ("bts", "rm"): "Category:RM (rapper)",
    ("bts", "jimin"): "Category:Park Ji-min",
    ("bts", "v"): "Category:V (vocalist)",
    ("bts", "jungkook"): "Category:Jungkook",
    # TXT
    ("txt", "hueningkai"): "Category:Huening Kai",
    # ENHYPEN
    ("enhypen", "niki"): "Category:Ni-ki",
    ("enhypen", "jay"): "Category:Jay (vocalist)",
    # BOYNEXTDOOR
    ("boynextdoor", "sungho"): "Category:Sungho (singer)",
    ("boynextdoor", "riwoo"): "Category:Riwoo",
    ("boynextdoor", "jaehyun"): "Category:Myung Jae-hyun",
    ("boynextdoor", "taesan"): "Category:Taesan",
    ("boynextdoor", "leehan"): "Category:Leehan",
    ("boynextdoor", "woonhak"): "Category:Woonhak",
    # SHINee
    ("shinee", "onew"): "Category:Onew",
    ("shinee", "jonghyun"): "Category:Kim Jong-hyun",
    ("shinee", "key"): "Category:Key (entertainer)",
    ("shinee", "minho"): "Category:Choi Min-ho",
    ("shinee", "taemin"): "Category:Lee Tae-min",
    # Red Velvet
    ("red_velvet", "irene"): "Category:Irene Bae",
    ("red_velvet", "seulgi"): "Category:Kang Seul-gi",
    ("red_velvet", "wendy"): "Category:Wendy (vocalist)",
    ("red_velvet", "joy"): "Category:Joy (vocalist)",
    ("red_velvet", "yeri"): "Category:Yeri (vocalist)",
    # aespa
    ("aespa", "karina"): "Category:Karina (vocalist)",
    ("aespa", "giselle"): "Category:Giselle (singer)",
    ("aespa", "winter"): "Category:Winter (vocalist)",
    ("aespa", "ningning"): "Category:Ningning",
    # Hearts2Hearts
    ("hearts2hearts", "carmen"): "Category:Carmen (singer)",
    ("hearts2hearts", "jiwoo"): "Category:Choi Jiwoo",
    ("hearts2hearts", "yuha"): "Category:Yuha",
    ("hearts2hearts", "stella"): "Category:Stella (South Korean pop singer)",
    ("hearts2hearts", "juun"): "Category:Juun",
    ("hearts2hearts", "a_na"): "Category:A-na",
    ("hearts2hearts", "ian"): "Category:Ian (South Korean singer)",
    ("hearts2hearts", "ye_on"): "Category:Ye-on",
    # Stray Kids
    ("stray_kids", "in"): "Category:I.N",
    ("stray_kids", "han"): "Category:Han Ji-sung",
    ("stray_kids", "felix"): "Category:Felix (rapper)",
    # ITZY
    ("itzy", "lia"): "Category:Lia (vocalist)",
    # NMIXX
    ("nmixx", "lily"): "Category:Lily (vocalist)",
    ("nmixx", "bae"): "Category:Bae (singer)",
    # BLACKPINK
    ("blackpink", "bp_jisoo"): "Category:Jisoo",
    ("blackpink", "bp_jennie"): "Category:Jennie Kim",
    ("blackpink", "bp_rose"): "Category:Rosé (vocalist)",
    ("blackpink", "bp_lisa"): "Category:Lisa (rapper)",
    # BABYMONSTER
    ("babymonster", "bm_ruka"): "Category:Ruka (Japanese singer)",
    ("babymonster", "bm_pharita"): "Category:Pharita",
    ("babymonster", "bm_asa"): "Category:Asa (Japanese singer)",
    ("babymonster", "bm_ahyeon"): "Category:Ahyeon",
    ("babymonster", "bm_rami"): "Category:Rami (singer)",
    ("babymonster", "bm_rora"): "Category:Rora (singer)",
    ("babymonster", "bm_chiquita"): "Category:Chiquita (Thai vocalist)",
    # IZ*ONE
    ("izone", "izone_yujin"): "Category:An Yu-jin",
    ("izone", "izone_wonyoung"): "Category:Jang Won-young",
    # STAYC
    ("stayc", "stayc_sumin"): "Category:Bae Su-min",
    ("stayc", "stayc_sieun"): "Category:Park Si-eun (entertainer)",
    ("stayc", "stayc_isa"): "Category:Lee Chae-young (STAYC)",
    ("stayc", "stayc_seeun"): "Category:Yoon Se-eun",
    ("stayc", "stayc_yoon"): "Category:Sim Ja-yun",
    ("stayc", "stayc_j"): "Category:Jang Ye-eun (STAYC)",
}

# Explicit English/Korean Wikipedia titles for ultra-clean curated infobox portraits
WIKI_OVERRIDE: dict[tuple[str, str], tuple[str, str]] = {
    ("illit", "yunah"): ("ko", "윤아 (2004년)"),
    ("illit", "minju"): ("ko", "민주 (ILLIT의 멤버)"),
    ("illit", "moka"): ("ko", "모카 (가수)"),
    ("illit", "wonhee"): ("ko", "원희 (가수)"),
    ("illit", "iroha"): ("ko", "이로하 (가수)"),
    ("ive", "yujin"): ("en", "An Yu-jin"),
    ("ive", "wonyoung"): ("en", "Jang Won-young"),
    ("ive", "gaeul"): ("en", "Gaeul (singer)"),
    ("ive", "rei"): ("en", "Rei (singer)"),
    ("ive", "liz"): ("en", "Liz (singer)"),
    ("ive", "leeseo"): ("en", "Leeseo"),
    ("aespa", "karina"): ("en", "Karina (South Korean singer)"),
    ("aespa", "giselle"): ("en", "Giselle (singer)"),
    ("aespa", "winter"): ("en", "Winter (singer)"),
    ("aespa", "ningning"): ("en", "Ningning"),
    ("blackpink", "bp_jisoo"): ("en", "Jisoo"),
    ("blackpink", "bp_jennie"): ("en", "Jennie (singer)"),
    ("blackpink", "bp_rose"): ("en", "Rosé (singer)"),
    ("blackpink", "bp_lisa"): ("en", "Lisa (rapper)"),
    ("izone", "izone_eunbi"): ("en", "Kwon Eun-bi"),
    ("izone", "izone_sakura"): ("en", "Sakura Miyawaki"),
    ("izone", "izone_hyewon"): ("en", "Kang Hye-won"),
    ("izone", "izone_yena"): ("en", "Choi Ye-na"),
    ("izone", "izone_chaeyeon"): ("en", "Lee Chae-yeon"),
    ("izone", "izone_chaewon"): ("en", "Kim Chae-won (singer, born 2000)"),
    ("izone", "izone_minju"): ("en", "Kim Min-ju"),
    ("izone", "izone_nako"): ("en", "Nako Yabuki"),
    ("izone", "izone_hitomi"): ("en", "Hitomi Honda"),
    ("izone", "izone_yuri"): ("en", "Jo Yu-ri"),
    ("izone", "izone_yujin"): ("en", "An Yu-jin"),
    ("izone", "izone_wonyoung"): ("en", "Jang Won-young"),
    ("hearts2hearts", "carmen"): ("ko", "카르멘 (하츠투하츠)"),
}

REJECT_NAME_TOKENS = (
    "logo", "signature", "autograph", "sign_", "lightstick", "album",
    "symbol", "emblem", "icon", ".svg", ".webm", ".ogg", ".ogv", ".gif", ".pdf",
)


def http_get_json(url: str, retries: int = 4) -> dict[str, Any] | None:
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=18) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as he:
            if he.code == 429:
                time.sleep(2.0 * (attempt + 1))
                continue
            if attempt < retries - 1:
                time.sleep(0.6 * (attempt + 1))
        except Exception:
            if attempt < retries - 1:
                time.sleep(0.6 * (attempt + 1))
    return None


def http_get_bytes(url: str, retries: int = 4) -> bytes | None:
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=22) as resp:
                return resp.read()
        except urllib.error.HTTPError as he:
            if he.code == 429:
                time.sleep(2.5 * (attempt + 1))
                continue
            if attempt < retries - 1:
                time.sleep(0.8 * (attempt + 1))
        except Exception:
            if attempt < retries - 1:
                time.sleep(0.8 * (attempt + 1))
    return None


def norm_key(s: str) -> str:
    return re.sub(r"[^a-z0-9]", "", s.lower())


def list_commons_category(cat_title: str, cmtype: str = "subcat|file", limit: int = 50) -> list[dict[str, Any]]:
    params = urllib.parse.urlencode({
        "action": "query",
        "list": "categorymembers",
        "cmtitle": cat_title,
        "cmtype": cmtype,
        "cmlimit": str(limit),
        "format": "json",
    })
    d = http_get_json(f"https://commons.wikimedia.org/w/api.php?{params}")
    if not d:
        return []
    return d.get("query", {}).get("categorymembers", [])


def get_best_file_from_commons_cat(cat_title: str) -> tuple[str, str, int, int] | None:
    members = list_commons_category(cat_title, cmtype="subcat|file", limit=60)
    if not members:
        return None

    files = [m["title"] for m in members if m.get("ns") == 6]
    subcats = [m["title"] for m in members if m.get("ns") == 14]

    # Also pull files from most recent year subcats (e.g. "Category:Jiyu in 2026", "... in 2025")
    year_subcats = sorted(
        [sc for sc in subcats if re.search(r"202[0-9]|by year|portrait|close", sc, re.I)],
        reverse=True,
    )
    for sc in year_subcats[:3]:
        sub_m = list_commons_category(sc, cmtype="subcat|file", limit=35)
        for sm in sub_m:
            if sm.get("ns") == 6:
                files.append(sm["title"])
            elif sm.get("ns") == 14 and re.search(r"202[4-7]", sm["title"]):
                sub2 = list_commons_category(sm["title"], cmtype="file", limit=20)
                files.extend(x["title"] for x in sub2 if x.get("ns") == 6)

    # Filter obvious non-portrait files
    clean_files = []
    seen = set()
    for f in files:
        fl = f.lower()
        if f in seen:
            continue
        seen.add(f)
        if any(tok in fl for tok in REJECT_NAME_TOKENS):
            continue
        if not re.search(r"\.(jpe?g|png|webp)$", fl):
            continue
        clean_files.append(f)

    if not clean_files:
        return None

    # Prioritize files with recent years or portrait-like names to query in 1 batch (max 30 titles)
    def pre_score(fname: str) -> int:
        fl = fname.lower()
        s = 0
        if "2026" in fl or "260" in fl or "261" in fl:
            s += 25
        elif "2025" in fl or "250" in fl or "251" in fl:
            s += 20
        elif "2024" in fl or "240" in fl or "241" in fl:
            s += 15
        if any(k in fl for k in ("photo call", "photocall", "press", "showcase", "portrait", "airport", "pop-up", "marie claire", "gq", "elle", "vogue", "dior", "gucci", "prada", "chanel", "celine", "miu")):
            s += 14
        if "group" in fl or "members" in fl or "back" in fl:
            s -= 20
        return s

    clean_files.sort(key=pre_score, reverse=True)
    batch = clean_files[:24]

    params = urllib.parse.urlencode({
        "action": "query",
        "titles": "|".join(batch),
        "prop": "imageinfo",
        "iiprop": "url|size|mime",
        "iiurlwidth": "520",
        "format": "json",
    })
    d = http_get_json(f"https://commons.wikimedia.org/w/api.php?{params}")
    if not d:
        return None

    best: tuple[float, str, str, int, int] | None = None
    for page in d.get("query", {}).get("pages", {}).values():
        title = str(page.get("title", ""))
        ii_list = page.get("imageinfo") or []
        if not ii_list:
            continue
        ii = ii_list[0]
        mime = str(ii.get("mime", ""))
        if mime not in ("image/jpeg", "image/png", "image/webp"):
            continue
        w = int(ii.get("width", 0))
        h = int(ii.get("height", 0))
        thumb = ii.get("thumburl") or ii.get("url")
        if not thumb or w < 220 or h < 240:
            continue

        ratio = w / h
        score = float(pre_score(title))
        # Strongly favor vertical solo portrait aspect ratios (0.55..0.92)
        if 0.58 <= ratio <= 0.88:
            score += 45.0
        elif 0.50 <= ratio <= 1.05:
            score += 28.0
        elif ratio <= 1.35:
            score += 8.0
        else:
            score -= 22.0  # wide landscape group/stage shot

        if w >= 500 and h >= 600:
            score += 12.0

        if best is None or score > best[0]:
            best = (score, title, str(thumb), w, h)

    if not best:
        return None
    return (best[1], best[2], best[3], best[4])


def query_wiki_pageimage(title: str, lang: str = "en") -> tuple[str, str, int, int] | None:
    params = urllib.parse.urlencode({
        "action": "query",
        "titles": title,
        "prop": "pageimages",
        "pithumbsize": "520",
        "redirects": "1",
        "format": "json",
    })
    d = http_get_json(f"https://{lang}.wikipedia.org/w/api.php?{params}")
    if not d:
        return None
    for pid, page in d.get("query", {}).get("pages", {}).items():
        if str(pid).startswith("-"):
            continue
        thumb = page.get("thumbnail")
        if not thumb or not thumb.get("source"):
            continue
        src = str(thumb["source"])
        if any(tok in src.lower() for tok in REJECT_NAME_TOKENS):
            continue
        w = int(thumb.get("width", 0))
        h = int(thumb.get("height", 0))
        if w < 180 or h < 180:
            continue
        return (f"{lang}wiki:{page.get('title', title)}", src, w, h)
    return None


def search_commons_member_cat(name_en: str, group_en: str) -> str | None:
    for q in (f"{name_en} {group_en}", name_en):
        params = urllib.parse.urlencode({
            "action": "query",
            "list": "search",
            "srnamespace": "14",
            "srsearch": q,
            "srlimit": "6",
            "format": "json",
        })
        d = http_get_json(f"https://commons.wikimedia.org/w/api.php?{params}")
        if not d:
            continue
        key = norm_key(name_en)
        for item in d.get("query", {}).get("search", []):
            t = str(item.get("title", ""))
            tl = t.lower()
            if "members of" in tl or "logos" in tl or "by year" in tl:
                continue
            if key and key in norm_key(t):
                return t
    return None


def smart_crop_portrait(raw: bytes, target_w: int = 400, target_h: int = 500) -> bytes:
    img = Image.open(io.BytesIO(raw))
    img = ImageOps.exif_transpose(img)

    if img.mode in ("RGBA", "LA", "P"):
        rgba = img.convert("RGBA")
        bg = Image.new("RGB", rgba.size, (18, 18, 22))
        bg.paste(rgba, mask=rgba.split()[-1])
        img = bg
    elif img.mode != "RGB":
        img = img.convert("RGB")

    w, h = img.size
    if w < 120 or h < 120:
        raise ValueError(f"Image too small: {w}x{h}")

    target_ratio = target_w / target_h  # 0.8 (4:5)
    cur_ratio = w / h

    if cur_ratio > target_ratio:
        new_w = int(round(h * target_ratio))
        left = max(0, (w - new_w) // 2)
        box = (left, 0, left + new_w, h)
    else:
        new_h = int(round(w / target_ratio))
        max_top = max(0, h - new_h)
        top = int(round(max_top * 0.12))  # top-weighted so idol faces/heads stay framed cleanly
        box = (0, top, w, top + new_h)

    cropped = img.crop(box).resize((target_w, target_h), Image.Resampling.LANCZOS)
    out = io.BytesIO()
    cropped.save(out, format="JPEG", quality=88, optimize=True, progressive=True)
    return out.getvalue()


def preload_group_member_subcats(groups: list[dict[str, Any]]) -> dict[str, list[str]]:
    out: dict[str, list[str]] = {}
    for g in groups:
        gid = g["group_id"]
        subcats: list[str] = []
        for cat in GROUP_COMMONS_CAT.get(gid, []):
            items = list_commons_category(cat, cmtype="subcat", limit=40)
            for it in items:
                t = it["title"]
                if not re.search(r"by year|logos|albums|songs|concerts|tours|members of", t, re.I):
                    subcats.append(t)
        out[gid] = list(dict.fromkeys(subcats))
    return out


def match_subcat_for_member(member: dict[str, Any], subcats: list[str]) -> str | None:
    keys = [
        norm_key(member["name_en"]),
        norm_key(member["member_id"].split("_")[-1]),
    ]
    # Also try last word of English full name (e.g. "Jang Wonyoung" -> "wonyoung")
    parts = member["name_en"].strip().split()
    if len(parts) >= 2:
        keys.append(norm_key(parts[-1]))
        keys.append(norm_key("".join(parts[1:])))
    keys = [k for k in dict.fromkeys(keys) if len(k) >= 2]

    for sc in subcats:
        sc_norm = norm_key(sc.replace("Category:", ""))
        for k in keys:
            if k == sc_norm or sc_norm.startswith(k) or k in sc_norm:
                return sc
    return None


def process_member(
    task: dict[str, Any],
    group_subcats: list[str],
    force: bool = False,
) -> dict[str, Any]:
    gid = task["group_id"]
    mid = task["member_id"]
    name_ko = task["name_ko"]
    name_en = task["name_en"]
    group_en = task["group_en"]

    out_dir = PUBLIC_MEMBERS_DIR / gid
    out_dir.mkdir(parents=True, exist_ok=True)
    out_file = out_dir / f"{mid}.jpg"
    rel_path = f"members/{gid}/{mid}.jpg"

    if not force and out_file.exists() and out_file.stat().st_size > 4000:
        return {
            "group_id": gid,
            "member_id": mid,
            "name_ko": name_ko,
            "status": "cached",
            "portrait_path": rel_path,
            "bytes": out_file.stat().st_size,
        }

    found: tuple[str, str, int, int] | None = None
    source_kind = ""

    # 1. Explicit Wikipedia curated infobox override (highest face quality)
    if (gid, mid) in WIKI_OVERRIDE:
        lang, wtitle = WIKI_OVERRIDE[(gid, mid)]
        res = query_wiki_pageimage(wtitle, lang=lang)
        if res:
            found = res
            source_kind = f"{lang}_wiki_override"

    # 2. Explicit Commons member category override
    if not found and (gid, mid) in MEMBER_COMMONS_OVERRIDE:
        res = get_best_file_from_commons_cat(MEMBER_COMMONS_OVERRIDE[(gid, mid)])
        if res:
            found = res
            source_kind = "commons_cat_override"

    # 3. Matched member subcategory inside Group's "Category:Members of ..."
    if not found:
        matched_cat = match_subcat_for_member(task, group_subcats)
        if matched_cat:
            res = get_best_file_from_commons_cat(matched_cat)
            if res:
                found = res
                source_kind = f"commons_group_subcat:{matched_cat}"

    # 4. English / Korean Wikipedia infobox lookup by name
    if not found:
        tc_name = name_en.title() if name_en.isupper() else name_en
        for lang, cand in [
            ("en", f"{tc_name} (singer)"),
            ("en", tc_name),
            ("ko", f"{name_ko} (가수)"),
            ("ko", f"{name_ko} ({group_en})"),
        ]:
            res = query_wiki_pageimage(cand, lang=lang)
            if res:
                found = res
                source_kind = f"{lang}_wiki_lookup"
                break

    # 5. Commons category search fallback
    if not found:
        tc_name = name_en.title() if name_en.isupper() else name_en
        sc = search_commons_member_cat(tc_name, group_en)
        if sc:
            res = get_best_file_from_commons_cat(sc)
            if res:
                found = res
                source_kind = f"commons_search:{sc}"

    if not found:
        return {
            "group_id": gid,
            "member_id": mid,
            "name_ko": name_ko,
            "status": "MISSING",
            "portrait_path": None,
        }

    file_title, img_url, orig_w, orig_h = found
    raw = http_get_bytes(img_url)
    if not raw:
        return {
            "group_id": gid,
            "member_id": mid,
            "name_ko": name_ko,
            "status": "DOWNLOAD_ERR",
            "source_kind": source_kind,
            "file_title": file_title,
            "image_url": img_url,
            "portrait_path": None,
        }

    try:
        jpeg_bytes = smart_crop_portrait(raw, 400, 500)
        out_file.write_bytes(jpeg_bytes)
    except Exception as exc:
        return {
            "group_id": gid,
            "member_id": mid,
            "name_ko": name_ko,
            "status": f"CROP_ERR:{exc}",
            "file_title": file_title,
            "image_url": img_url,
            "portrait_path": None,
        }

    return {
        "group_id": gid,
        "member_id": mid,
        "name_ko": name_ko,
        "status": "ok",
        "source_kind": source_kind,
        "file_title": file_title,
        "image_url": img_url,
        "orig_size": f"{orig_w}x{orig_h}",
        "portrait_path": rel_path,
        "bytes": len(jpeg_bytes),
    }


def make_contact_sheets(groups: list[dict[str, Any]], scratch_dir: Path) -> list[Path]:
    scratch_dir.mkdir(parents=True, exist_ok=True)
    anchor_ids = {"kiiikiii", "illit", "ive", "seventeen", "shinee", "izone", "stayc"}
    anchor_entries: list[tuple[str, str, Path]] = []
    other_entries: list[tuple[str, str, Path]] = []
    for g in groups:
        target = anchor_entries if g["group_id"] in anchor_ids else other_entries
        for m in g["members"]:
            p = PUBLIC_MEMBERS_DIR / g["group_id"] / f"{m['member_id']}.jpg"
            target.append((g["short_title"], m["name_ko"], p))

    batches = [
        ("portraits_anchors.png", anchor_entries),
        ("portraits_rest_1.png", other_entries[:65]),
        ("portraits_rest_2.png", other_entries[65:]),
    ]

    try:
        font = ImageFont.truetype(r"C:\Windows\Fonts\malgunbd.ttf", 13)
    except Exception:
        font = ImageFont.load_default()

    out_paths: list[Path] = []
    cols = 10
    cell_w, cell_h = 136, 194
    img_w, img_h = 128, 160
    pad = 8

    for fname, batch in batches:
        if not batch:
            continue
        rows = (len(batch) + cols - 1) // cols
        canvas = Image.new("RGB", (cols * cell_w + pad * 2, rows * cell_h + pad * 2), (14, 14, 18))
        draw = ImageDraw.Draw(canvas)
        for idx, (g_short, m_ko, p) in enumerate(batch):
            r, c = divmod(idx, cols)
            x0 = pad + c * cell_w
            y0 = pad + r * cell_h
            if p.exists():
                im = Image.open(p).resize((img_w, img_h), Image.Resampling.LANCZOS)
                canvas.paste(im, (x0 + 4, y0 + 4))
            else:
                draw.rectangle([x0 + 4, y0 + 4, x0 + 4 + img_w, y0 + 4 + img_h], fill=(120, 20, 20))
            draw.text((x0 + 6, y0 + img_h + 7), f"{g_short} {m_ko}", fill=(242, 240, 235), font=font)
        dest = scratch_dir / fname
        canvas.save(dest, format="PNG")
        out_paths.append(dest)
    return out_paths


def main() -> int:
    force = "--force" in sys.argv
    groups_path = DATA_DIR / "groups.json"
    web_groups_path = ROOT / "web" / "public" / "data" / "groups.json"
    groups: list[dict[str, Any]] = json.loads(groups_path.read_text(encoding="utf-8"))

    print("1/3 Preloading Wikimedia Commons member subcategories for 27 groups...")
    subcats_by_group = preload_group_member_subcats(groups)

    tasks: list[dict[str, Any]] = []
    for g in groups:
        for m in g["members"]:
            tasks.append({
                "group_id": g["group_id"],
                "group_en": g["title_en"],
                "member_id": m["member_id"],
                "name_ko": m["name_ko"],
                "name_en": m["name_en"],
            })

    print(f"2/3 Fetching & cropping Wikimedia portraits for {len(tasks)} members (4 polite workers)...")
    results: list[dict[str, Any]] = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
        futs = [
            ex.submit(process_member, t, subcats_by_group.get(t["group_id"], []), force)
            for t in tasks
        ]
        for fut in futs:
            results.append(fut.result())

    ok_count = sum(1 for r in results if r["status"] in ("ok", "cached"))
    missing = [r for r in results if r["status"] not in ("ok", "cached")]
    total_kb = sum(r.get("bytes", 0) for r in results) / 1024.0
    print(f"3/3 Done: {ok_count}/{len(tasks)} portraits saved ({total_kb:.1f} KB total).")
    if missing:
        print(f"MISSING / ERRORS ({len(missing)}):")
        for m in missing:
            print(" ", m)

    path_map = {
        (r["group_id"], r["member_id"]): r["portrait_path"]
        for r in results
        if r.get("portrait_path")
    }
    for g in groups:
        for m in g["members"]:
            p = path_map.get((g["group_id"], m["member_id"]))
            if p:
                m["portrait_path"] = p

    groups_text = json.dumps(groups, ensure_ascii=False, indent=2) + "\n"
    groups_path.write_text(groups_text, encoding="utf-8")
    if web_groups_path.exists():
        web_groups_path.write_text(groups_text, encoding="utf-8")

    MANIFEST_PATH.write_text(
        json.dumps(
            {
                "total_members": len(tasks),
                "ok_count": ok_count,
                "missing_count": len(missing),
                "total_kb": round(total_kb, 1),
                "items": results,
            },
            ensure_ascii=False,
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )

    scratch_dir = Path(
        r"C:\Users\lch68\.gemini\antigravity\brain\8b03a587-82ce-4dfb-9d6f-ed8ed28ec767\scratch"
    )
    sheets = make_contact_sheets(groups, scratch_dir)
    for s in sheets:
        print("Contact sheet:", s)
    return 0 if not missing else 1


if __name__ == "__main__":
    raise SystemExit(main())
