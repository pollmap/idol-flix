"""Surgical fix for the 24 missing/mismatched/group-shot portraits identified in visual audit."""
from __future__ import annotations

import io
import json
import re
import time
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
PUBLIC_MEMBERS_DIR = ROOT / "web" / "public" / "members"
SCRATCH_DIR = Path(
    r"C:\Users\lch68\.gemini\antigravity\brain\8b03a587-82ce-4dfb-9d6f-ed8ed28ec767\scratch"
)
UA = "IdolFlixPortraitBuilder/1.0 (https://pollmap.github.io/idol-flix; contact: pollmap@users.noreply.github.com)"

REJECT_TOKENS = (
    "logo", "signature", "autograph", "lightstick", "album", "symbol",
    "emblem", "icon", ".svg", ".webm", ".ogg", ".ogv", ".gif", ".pdf",
    "projector", "slide", "conference", "screen",
)


def gjson(url: str) -> dict[str, Any] | None:
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=18) as r:
                return json.loads(r.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            time.sleep((2.2 if e.code == 429 else 0.7) * (attempt + 1))
        except Exception:
            time.sleep(0.7 * (attempt + 1))
    return None


def gbytes(url: str) -> bytes | None:
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=22) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            time.sleep((2.5 if e.code == 429 else 0.8) * (attempt + 1))
        except Exception:
            time.sleep(0.8 * (attempt + 1))
    return None


def crop_4x5(raw: bytes, target_w: int = 400, target_h: int = 500) -> bytes:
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
    target_ratio = target_w / target_h
    if w / h > target_ratio:
        nw = int(round(h * target_ratio))
        left = max(0, (w - nw) // 2)
        box = (left, 0, left + nw, h)
    else:
        nh = int(round(w / target_ratio))
        top = int(round(max(0, h - nh) * 0.12))
        box = (0, top, w, top + nh)
    cropped = img.crop(box).resize((target_w, target_h), Image.Resampling.LANCZOS)
    out = io.BytesIO()
    cropped.save(out, format="JPEG", quality=88, optimize=True, progressive=True)
    return out.getvalue()


def wiki_img(lang: str, title: str) -> tuple[str, str] | None:
    params = urllib.parse.urlencode({
        "action": "query", "titles": title, "prop": "pageimages",
        "pithumbsize": "520", "redirects": "1", "format": "json",
    })
    d = gjson(f"https://{lang}.wikipedia.org/w/api.php?{params}")
    if not d:
        return None
    for pid, p in d.get("query", {}).get("pages", {}).items():
        if str(pid).startswith("-"):
            continue
        t = p.get("thumbnail", {})
        src = t.get("source")
        if src and not any(tok in src.lower() for tok in REJECT_TOKENS):
            return (f"{lang}wiki:{p.get('title')}", str(src))
    return None


def commons_cat_files_deep(cat: str, max_depth: int = 3) -> list[str]:
    files: list[str] = []
    visited: set[str] = set()
    queue: list[tuple[str, int]] = [(cat, 0)]
    while queue and len(files) < 40:
        cur, depth = queue.pop(0)
        if cur in visited:
            continue
        visited.add(cur)
        params = urllib.parse.urlencode({
            "action": "query", "list": "categorymembers", "cmtitle": cur,
            "cmtype": "subcat|file", "cmlimit": "50", "format": "json",
        })
        d = gjson(f"https://commons.wikimedia.org/w/api.php?{params}")
        if not d:
            continue
        subcats = []
        for it in d.get("query", {}).get("categorymembers", []):
            if it.get("ns") == 6:
                files.append(it["title"])
            elif it.get("ns") == 14 and depth < max_depth:
                subcats.append(it["title"])
        # Sort year subcats descending so newest photos come first
        subcats.sort(reverse=True)
        for sc in subcats[:6]:
            queue.append((sc, depth + 1))
    return list(dict.fromkeys(files))


def commons_search_files(query: str, limit: int = 12) -> list[str]:
    params = urllib.parse.urlencode({
        "action": "query", "list": "search", "srnamespace": "6",
        "srsearch": query, "srlimit": str(limit), "format": "json",
    })
    d = gjson(f"https://commons.wikimedia.org/w/api.php?{params}")
    if not d:
        return []
    return [x["title"] for x in d.get("query", {}).get("search", [])]


def pick_best_commons_file(file_titles: list[str], must_contain: tuple[str, ...] = (), forbid: tuple[str, ...] = ()) -> tuple[str, str] | None:
    clean = []
    for f in file_titles:
        fl = f.lower()
        if any(tok in fl for tok in REJECT_TOKENS):
            continue
        if not re.search(r"\.(jpe?g|png|webp)$", fl):
            continue
        if forbid and any(fb in fl for fb in forbid):
            continue
        if must_contain and not any(mc in fl for mc in must_contain):
            continue
        clean.append(f)
    if not clean:
        return None

    params = urllib.parse.urlencode({
        "action": "query", "titles": "|".join(clean[:24]),
        "prop": "imageinfo", "iiprop": "url|size|mime",
        "iiurlwidth": "520", "format": "json",
    })
    d = gjson(f"https://commons.wikimedia.org/w/api.php?{params}")
    if not d:
        return None
    best: tuple[float, str, str] | None = None
    for p in d.get("query", {}).get("pages", {}).values():
        title = str(p.get("title", ""))
        ii_list = p.get("imageinfo") or []
        if not ii_list:
            continue
        ii = ii_list[0]
        w, h = int(ii.get("width", 0)), int(ii.get("height", 0))
        thumb = ii.get("thumburl") or ii.get("url")
        if not thumb or w < 220 or h < 220:
            continue
        ratio = w / h
        score = 0.0
        if 0.56 <= ratio <= 0.88:
            score += 55.0
        elif 0.48 <= ratio <= 1.02:
            score += 32.0
        elif ratio <= 1.25:
            score += 10.0
        else:
            score -= 30.0  # strongly avoid multi-person wide group shots
        tl = title.lower()
        if any(y in tl for y in ("2026", "2025", "2024", "260", "250", "240")):
            score += 18.0
        if any(k in tl for k in ("photo", "press", "showcase", "portrait", "estee", "marie", "elle", "dior", "award", "golden disc", "red carpet")):
            score += 12.0
        if any(k in tl for k in ("group", "members", " and ", " & ", "with ", "stage")):
            score -= 18.0
        if w >= 500 and h >= 600:
            score += 10.0
        if best is None or score > best[0]:
            best = (score, title, str(thumb))
    return (best[1], best[2]) if best else None


# Exact recipe per target (group_id, member_id, label_ko, strategies)
TARGETS: list[tuple[str, str, str, list[tuple[str, Any]]]] = [
    ("kiiikiii", "sui", "키키 수이", [
        ("cat_deep", "Category:Sui"),
        ("search", ("Sui KiiiKiii", ("sui",), ())),
    ]),
    ("illit", "moka", "아일릿 모카", [
        ("file", "File:26022026 ILLIT MOKA Estee Lauder 3.png"),
        ("cat_deep", "Category:Sakai Moka"),
    ]),
    ("seventeen", "the8", "세븐틴 디에잇", [
        ("wiki", ("en", "The8")),
        ("wiki", ("ko", "디에잇")),
        ("cat_deep", "Category:Xu Minghao"),
        ("search", ("The8 Seventeen", ("the8", "minghao"), ())),
    ]),
    ("seventeen", "jun", "세븐틴 준", [
        ("wiki", ("en", "Jun (singer)")),
        ("wiki", ("ko", "준 (1996년)")),
        ("cat_deep", "Category:Wen Junhui"),
    ]),
    ("stayc", "stayc_sieun", "스테이씨 시은", [
        ("cat_deep", "Category:Park Si-eun (entertainer)"),
        ("wiki", ("en", "Park Si-eun (entertainer)")),
        ("wiki", ("ko", "박시은 (2001년)")),
    ]),
    ("bts", "suga", "방탄 슈가", [
        ("wiki", ("en", "Suga")),
        ("wiki", ("ko", "슈가 (가수)")),
    ]),
    ("bts", "jhope", "방탄 제이홉", [
        ("wiki", ("en", "J-Hope")),
        ("wiki", ("ko", "제이홉")),
    ]),
    ("bts", "rm", "방탄 RM", [
        ("wiki", ("en", "RM (musician)")),
        ("wiki", ("ko", "RM (래퍼)")),
    ]),
    ("boynextdoor", "sungho", "보넥도 성호", [
        ("search", ("BOYNEXTDOOR Sungho", ("sungho",), ())),
        ("search", ("Park Sungho BOYNEXTDOOR", ("sungho",), ())),
        ("search", ("Sungho Golden Disc", ("sungho",), ())),
        ("wiki", ("ko", "성호 (2003년)")),
    ]),
    ("boynextdoor", "leehan", "보넥도 이한", [
        ("file", "File:2026-01-16 BOYNEXTDOOR at Golden Disc Awards 11 (Leehan).png"),
        ("search", ("BOYNEXTDOOR Leehan", ("leehan",), ())),
    ]),
    ("boynextdoor", "woonhak", "보넥도 운학", [
        ("search", ("BOYNEXTDOOR Woonhak", ("woonhak",), ())),
        ("search", ("Woonhak Golden Disc", ("woonhak",), ())),
        ("wiki", ("ko", "운학")),
        ("search", ("Kim Woon-hak", ("woon",), ())),
    ]),
    ("tws", "hanjin", "투어스 한진", [
        ("cat_deep", "Category:Hanjin (TWS)"),
        ("search", ("TWS Hanjin", ("hanjin",), ("jihoon", "kyungmin", "shinyu"))),
        ("search", ("Han Jin TWS", ("hanjin", "han jin"), ())),
    ]),
    ("tws", "jihoon", "투어스 지훈", [
        ("cat_deep", "Category:Jihoon (TWS)"),
        ("search", ("TWS Jihoon", ("jihoon",), ("hanjin", "kyungmin", "shinyu"))),
        ("search", ("Han Ji-hoon TWS", ("jihoon",), ())),
    ]),
    ("tws", "kyungmin", "투어스 경민", [
        ("cat_deep", "Category:Kyungmin (TWS)"),
        ("search", ("TWS Kyungmin", ("kyungmin",), ("hanjin", "jihoon", "shinyu"))),
        ("search", ("Lee Kyung-min TWS", ("kyungmin",), ())),
    ]),
    ("twice", "mina", "트와이스 미나", [
        ("wiki", ("en", "Mina (Japanese singer)")),
        ("cat_deep", "Category:Mina Myoui"),
        ("wiki", ("ko", "미나 (1997년)")),
    ]),
    ("stray_kids", "hyunjin", "스키즈 현진", [
        ("wiki", ("en", "Hyunjin")),
        ("cat_deep", "Category:Hwang Hyun-jin"),
    ]),
    ("stray_kids", "han", "스키즈 한", [
        ("wiki", ("en", "Han (rapper)")),
        ("cat_deep", "Category:Han Ji-sung"),
    ]),
    ("stray_kids", "in", "스키즈 아이엔", [
        ("wiki", ("en", "I.N (singer)")),
        ("cat_deep", "Category:I.N"),
        ("search", ("Yang Jeong-in", ("jeongin", "jeong-in", "i.n"), ("hyunjin",))),
    ]),
    ("babymonster", "bm_ruka", "베몬 루카", [
        ("wiki", ("en", "Ruka (singer)")),
        ("wiki", ("ko", "루카 (2002년)")),
        ("search", ("Babymonster Ruka", ("ruka",), ("pharita", "chiquita", "group"))),
        ("cat_deep", "Category:Ruka (Japanese singer)"),
    ]),
    ("babymonster", "bm_pharita", "베몬 파리타", [
        ("wiki", ("en", "Pharita")),
        ("wiki", ("ko", "파리타")),
        ("search", ("Babymonster Pharita", ("pharita",), ("ruka", "group"))),
        ("cat_deep", "Category:Pharita"),
    ]),
    ("babymonster", "bm_asa", "베몬 아사", [
        ("wiki", ("en", "Asa (singer)")),
        ("wiki", ("ko", "아사 (2006년)")),
        ("search", ("Babymonster Asa", ("asa",), ("ahyeon", "group"))),
        ("cat_deep", "Category:Asa (Japanese singer)"),
    ]),
    ("babymonster", "bm_ahyeon", "베몬 아현", [
        ("wiki", ("en", "Ahyeon")),
        ("wiki", ("ko", "아현 (2007년)")),
        ("search", ("Babymonster Ahyeon", ("ahyeon",), ("asa", "group"))),
        ("cat_deep", "Category:Ahyeon"),
    ]),
    ("babymonster", "bm_rami", "베몬 라미", [
        ("wiki", ("en", "Rami (singer)")),
        ("wiki", ("ko", "라미 (2007년)")),
        ("search", ("Babymonster Rami", ("rami",), ("group",))),
        ("search", ("Shin Haram Babymonster", ("haram", "rami"), ())),
    ]),
    ("babymonster", "bm_rora", "베몬 로라", [
        ("wiki", ("en", "Rora (singer)")),
        ("wiki", ("ko", "로라 (2008년)")),
        ("search", ("Babymonster Rora", ("rora",), ("group",))),
    ]),
    ("babymonster", "bm_chiquita", "베몬 치키타", [
        ("wiki", ("en", "Chiquita (singer)")),
        ("wiki", ("ko", "치키타")),
        ("search", ("Babymonster Chiquita", ("chiquita",), ("group",))),
    ]),
    ("zb1", "zb1_matthew", "제베원 석매튜", [
        ("wiki", ("en", "Seok Matthew")),
        ("cat_deep", "Category:Matthew Seok"),
        ("search", ("Seok Matthew", ("matthew",), ("group", "airport"))),
    ]),
    ("zb1", "zb1_taerae", "제베원 김태래", [
        ("cat_deep", "Category:Kim Tae-rae"),
        ("wiki", ("en", "Kim Tae-rae")),
        ("wiki", ("ko", "김태래 (2002년)")),
    ]),
    ("zb1", "zb1_gyuvin", "제베원 김규빈", [
        ("cat_deep", "Category:Kim Gyu-vin"),
        ("file", "File:230513 Kim Gyu-vin (김규빈).jpg"),
    ]),
    ("zb1", "zb1_gunwook", "제베원 박건욱", [
        ("cat_deep", "Category:Park Gun-wook"),
        ("file", "File:230513 Park Gun-wook (박건욱).jpg"),
    ]),
]


def resolve_one(strategies: list[tuple[str, Any]]) -> tuple[str, str] | None:
    for kind, arg in strategies:
        if kind == "file":
            res = pick_best_commons_file([arg])
            if res:
                return res
        elif kind == "wiki":
            lang, title = arg
            res = wiki_img(lang, title)
            if res:
                return res
        elif kind == "cat_deep":
            files = commons_cat_files_deep(arg, max_depth=3)
            res = pick_best_commons_file(files)
            if res:
                return res
        elif kind == "search":
            q, must, forbid = arg
            files = commons_search_files(q, limit=15)
            res = pick_best_commons_file(files, must_contain=must, forbid=forbid)
            if res:
                return res
    return None


def main() -> int:
    results = []
    for gid, mid, label, strategies in TARGETS:
        res = resolve_one(strategies)
        out_path = PUBLIC_MEMBERS_DIR / gid / f"{mid}.jpg"
        if not res:
            print(f"[MISS] {gid}/{mid} ({label})")
            results.append((gid, mid, label, out_path, "MISS"))
            continue
        src_title, url = res
        raw = gbytes(url)
        if not raw:
            print(f"[DL_ERR] {gid}/{mid} ({label}) -> {src_title}")
            results.append((gid, mid, label, out_path, "DL_ERR"))
            continue
        jpeg = crop_4x5(raw)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_bytes(jpeg)
        print(f"[OK] {gid}/{mid} ({label}) -> {src_title} ({len(jpeg)//1024}KB)")
        results.append((gid, mid, label, out_path, "OK"))

    # Update portrait_path in data/groups.json & web/public/data/groups.json for ALL existing JPEGs
    groups_path = DATA_DIR / "groups.json"
    web_groups_path = ROOT / "web" / "public" / "data" / "groups.json"
    groups = json.loads(groups_path.read_text(encoding="utf-8"))
    have = 0
    total = 0
    missing_list = []
    for g in groups:
        for m in g["members"]:
            total += 1
            rel = f"members/{g['group_id']}/{m['member_id']}.jpg"
            if (ROOT / "web" / "public" / rel).exists():
                m["portrait_path"] = rel
                have += 1
            else:
                missing_list.append(f"{g['group_id']}/{m['member_id']} ({m['name_ko']})")
    txt = json.dumps(groups, ensure_ascii=False, indent=2) + "\n"
    groups_path.write_text(txt, encoding="utf-8")
    web_groups_path.write_text(txt, encoding="utf-8")
    print(f"\nTOTAL PORTRAITS PRESENT: {have}/{total}")
    if missing_list:
        print("STILL MISSING:", missing_list)

    # Render focused contact sheet of all 29 fixed targets
    try:
        font = ImageFont.truetype(r"C:\Windows\Fonts\malgunbd.ttf", 13)
    except Exception:
        font = ImageFont.load_default()
    cols = 10
    rows = (len(results) + cols - 1) // cols
    cw, ch, iw, ih, pad = 136, 194, 128, 160, 8
    canvas = Image.new("RGB", (cols * cw + pad * 2, rows * ch + pad * 2), (14, 14, 18))
    draw = ImageDraw.Draw(canvas)
    for idx, (gid, mid, label, p, st) in enumerate(results):
        r, c = divmod(idx, cols)
        x0, y0 = pad + c * cw, pad + r * ch
        if p.exists():
            im = Image.open(p).resize((iw, ih), Image.Resampling.LANCZOS)
            canvas.paste(im, (x0 + 4, y0 + 4))
        else:
            draw.rectangle([x0 + 4, y0 + 4, x0 + 4 + iw, y0 + 4 + ih], fill=(130, 20, 20))
        draw.text((x0 + 6, y0 + ih + 7), label, fill=(242, 240, 235), font=font)
    sheet = SCRATCH_DIR / "portraits_fixed_29.png"
    canvas.save(sheet, format="PNG")
    print("Fixed contact sheet:", sheet)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
