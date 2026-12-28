"""Final precision fix for the last 13 member portraits (KiiiKiii Sui, BABYMONSTER 7, BND 2, TWS 3, ZB1 Matthew)."""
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


def commons_file_url(title: str) -> str | None:
    params = urllib.parse.urlencode({
        "action": "query", "titles": title, "prop": "imageinfo",
        "iiprop": "url|size", "iiurlwidth": "520", "format": "json",
    })
    d = gjson(f"https://commons.wikimedia.org/w/api.php?{params}")
    if not d:
        return None
    for pid, p in d.get("query", {}).get("pages", {}).items():
        if str(pid).startswith("-"):
            continue
        ii = (p.get("imageinfo") or [{}])[0]
        return ii.get("thumburl") or ii.get("url")
    return None


def commons_cat_files_deep(cat: str) -> list[str]:
    files: list[str] = []
    seen: set[str] = set()
    q = [(cat, 0)]
    while q and len(files) < 50:
        cur, depth = q.pop(0)
        if cur in seen:
            continue
        seen.add(cur)
        params = urllib.parse.urlencode({
            "action": "query", "list": "categorymembers", "cmtitle": cur,
            "cmtype": "subcat|file", "cmlimit": "50", "format": "json",
        })
        d = gjson(f"https://commons.wikimedia.org/w/api.php?{params}")
        if not d:
            continue
        subs = []
        for it in d.get("query", {}).get("categorymembers", []):
            if it.get("ns") == 6:
                files.append(it["title"])
            elif it.get("ns") == 14 and depth < 3:
                subs.append(it["title"])
        subs.sort(reverse=True)
        for s in subs[:6]:
            q.append((s, depth + 1))
    return list(dict.fromkeys(files))


def pick_vertical_file(files: list[str], forbid: tuple[str, ...] = ()) -> tuple[str, str] | None:
    clean = [
        f for f in files
        if re.search(r"\.(jpe?g|png|webp)$", f, re.I)
        and not any(x in f.lower() for x in ("logo", "signature", "projector", "group", *forbid))
    ]
    if not clean:
        return None
    params = urllib.parse.urlencode({
        "action": "query", "titles": "|".join(clean[:24]),
        "prop": "imageinfo", "iiprop": "url|size|mime", "iiurlwidth": "520", "format": "json",
    })
    d = gjson(f"https://commons.wikimedia.org/w/api.php?{params}")
    if not d:
        return None
    best: tuple[float, str, str] | None = None
    for p in d.get("query", {}).get("pages", {}).values():
        t = str(p.get("title", ""))
        ii = (p.get("imageinfo") or [{}])[0]
        w, h = int(ii.get("width", 0)), int(ii.get("height", 0))
        u = ii.get("thumburl") or ii.get("url")
        if not u or w < 200 or h < 200:
            continue
        ratio = w / h
        s = (55.0 if 0.55 <= ratio <= 0.90 else 25.0 if ratio <= 1.1 else -25.0)
        if any(y in t for y in ("2026", "2025", "2024")):
            s += 15.0
        if best is None or s > best[0]:
            best = (s, t, str(u))
    return (best[1], best[2]) if best else None


def find_official_yt_solo_thumb(group_id: str, member_ko: str, member_en: str) -> tuple[str, str] | None:
    """Fallback ONLY when Commons has zero solo photos: find member's own verified official YouTube solo video thumbnail."""
    arch_path = DATA_DIR / "groups" / group_id / "archive.json"
    cat_path = DATA_DIR / "groups" / group_id / "catalog.json"
    items: list[dict[str, Any]] = []
    if cat_path.exists():
        items.extend(json.loads(cat_path.read_text(encoding="utf-8")).get("videos", []))
    if arch_path.exists():
        items.extend(json.loads(arch_path.read_text(encoding="utf-8")).get("items", []))
    best: tuple[int, str, str] | None = None
    en_low = member_en.lower()
    for it in items:
        title = str(it.get("title_ko", ""))
        tl = title.lower()
        in_ko = len(member_ko) >= 2 and member_ko in title
        in_en = len(en_low) >= 3 and re.search(rf"\b{re.escape(en_low)}\b", tl) is not None
        if not (in_ko or in_en):
            continue
        score = 0
        if it.get("is_short") is False:
            score += 20
        if any(k in tl for k in ("visual film", "teaser", "profile", "cover", "live", "fancam", "직캠", "solo", "cam", "introduction")):
            score += 35
        if len(it.get("featured_members") or []) == 1:
            score += 25
        url = str(it.get("thumbnail_url") or "")
        if "maxresdefault" in url:
            score += 15
        if not url:
            continue
        if best is None or score > best[0]:
            best = (score, f"yt:{title[:50]}", url)
    return (best[1], best[2]) if best else None


def commons_search_one(q: str, must: tuple[str, ...] = (), forbid: tuple[str, ...] = ()) -> tuple[str, str] | None:
    params = urllib.parse.urlencode({
        "action": "query", "list": "search", "srnamespace": "6",
        "srsearch": q, "srlimit": "15", "format": "json",
    })
    d = gjson(f"https://commons.wikimedia.org/w/api.php?{params}")
    if not d:
        return None
    titles = [x["title"] for x in d.get("query", {}).get("search", [])]
    if must:
        titles = [t for t in titles if any(m in t.lower() for m in must)]
    return pick_vertical_file(titles, forbid=forbid)


def main() -> int:
    jobs = [
        ("kiiikiii", "sui", "키키 수이", "수이", "Sui", [
            ("file", "File:250407 Sui.png"),
        ]),
        ("babymonster", "bm_asa", "베몬 아사", "아사", "Asa", [
            ("file", "File:BABYMONSTER ASA BANILA CO.png"),
            ("file", "File:Adidas Orchard Ignition Event X Babymonster - Asa 30082026.jpg"),
        ]),
        ("babymonster", "bm_ahyeon", "베몬 아현", "아현", "Ahyeon", [
            ("file", "File:Adidas Orchard Ignition Event X Babymonster - Ahyeon 30082026.jpg"),
        ]),
        ("babymonster", "bm_pharita", "베몬 파리타", "파리타", "Pharita", [
            ("file", "File:Adidas Orchard Ignition Event X Babymonster - Pharita 30082026.jpg"),
        ]),
        ("babymonster", "bm_ruka", "베몬 루카", "루카", "Ruka", [
            ("file", "File:Adidas Orchard Ignition Event X Babymonster - Ruka 30082026.jpg"),
            ("search", ("BABYMONSTER RUKA", ("ruka",), ("pharita", "chiquita", "asa"))),
            ("yt", None),
        ]),
        ("babymonster", "bm_rami", "베몬 라미", "라미", "Rami", [
            ("file", "File:Adidas Orchard Ignition Event X Babymonster - Rami 30082026.jpg"),
            ("search", ("BABYMONSTER RAMI", ("rami",), ("projector",))),
            ("yt", None),
        ]),
        ("babymonster", "bm_rora", "베몬 로라", "로라", "Rora", [
            ("file", "File:Adidas Orchard Ignition Event X Babymonster - Rora 30082026.jpg"),
            ("search", ("BABYMONSTER RORA", ("rora",), ("group",))),
            ("yt", None),
        ]),
        ("babymonster", "bm_chiquita", "베몬 치키타", "치키타", "Chiquita", [
            ("file", "File:Adidas Orchard Ignition Event X Babymonster - Chiquita 30082026.jpg"),
            ("search", ("BABYMONSTER CHIQUITA", ("chiquita",), ("ruka", "pharita"))),
            ("yt", None),
        ]),
        ("boynextdoor", "sungho", "보넥도 성호", "성호", "Sungho", [
            ("search", ("BOYNEXTDOOR Sungho", ("sungho",), ())),
            ("search", ("Golden Disc Awards (Sungho)", ("sungho",), ())),
            ("yt", None),
        ]),
        ("boynextdoor", "woonhak", "보넥도 운학", "운학", "Woonhak", [
            ("search", ("BOYNEXTDOOR Woonhak", ("woonhak",), ())),
            ("search", ("Golden Disc Awards (Woonhak)", ("woonhak",), ())),
            ("yt", None),
        ]),
        ("tws", "hanjin", "투어스 한진", "한진", "Hanjin", [
            ("cat", "Category:Hanjin (singer)"),
            ("yt", None),
        ]),
        ("tws", "jihoon", "투어스 지훈", "지훈", "Jihoon", [
            ("cat", "Category:Jihoon"),
            ("yt", None),
        ]),
        ("tws", "kyungmin", "투어스 경민", "경민", "Kyungmin", [
            ("search", ("TWS Kyungmin", ("kyungmin",), ("hanjin", "jihoon", "shinyu"))),
            ("yt", None),
        ]),
        ("zb1", "zb1_matthew", "제베원 석매튜", "석매튜", "Matthew", [
            ("cat", "Category:Matthew Seok by year"),
            ("cat", "Category:Matthew Seok"),
            ("yt", None),
        ]),
    ]

    results = []
    for gid, mid, label, mko, men, strats in jobs:
        chosen: tuple[str, str] | None = None
        for kind, arg in strats:
            if kind == "file":
                u = commons_file_url(arg)
                if u:
                    chosen = (arg, u)
                    break
            elif kind == "cat":
                files = commons_cat_files_deep(arg)
                res = pick_vertical_file(files, forbid=("hanjin_heavy", "airport", "group"))
                if res:
                    chosen = res
                    break
            elif kind == "search":
                q, must, forbid = arg
                res = commons_search_one(q, must=must, forbid=forbid)
                if res:
                    chosen = res
                    break
            elif kind == "yt":
                res = find_official_yt_solo_thumb(gid, mko, men)
                if res:
                    chosen = res
                    break

        out_path = PUBLIC_MEMBERS_DIR / gid / f"{mid}.jpg"
        if not chosen:
            print(f"[MISS] {gid}/{mid}")
            results.append((label, out_path))
            continue
        title, url = chosen
        raw = gbytes(url)
        if not raw:
            print(f"[DL_ERR] {gid}/{mid} -> {title}")
            results.append((label, out_path))
            continue
        jpeg = crop_4x5(raw)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_bytes(jpeg)
        print(f"[OK] {gid}/{mid} ({label}) -> {title} ({len(jpeg)//1024}KB)")
        results.append((label, out_path))

    # Sync portrait_path into groups.json (both data/ and web/public/data/)
    groups_path = DATA_DIR / "groups.json"
    web_groups_path = ROOT / "web" / "public" / "data" / "groups.json"
    groups = json.loads(groups_path.read_text(encoding="utf-8"))
    have = 0
    total = 0
    for g in groups:
        for m in g["members"]:
            total += 1
            rel = f"members/{g['group_id']}/{m['member_id']}.jpg"
            if (ROOT / "web" / "public" / rel).exists():
                m["portrait_path"] = rel
                have += 1
    txt = json.dumps(groups, ensure_ascii=False, indent=2) + "\n"
    groups_path.write_text(txt, encoding="utf-8")
    web_groups_path.write_text(txt, encoding="utf-8")
    print(f"\nFINAL PORTRAIT COVERAGE: {have}/{total}")

    try:
        font = ImageFont.truetype(r"C:\Windows\Fonts\malgunbd.ttf", 13)
    except Exception:
        font = ImageFont.load_default()
    cols = 7
    rows = (len(results) + cols - 1) // cols
    cw, ch, iw, ih, pad = 136, 194, 128, 160, 8
    canvas = Image.new("RGB", (cols * cw + pad * 2, rows * ch + pad * 2), (14, 14, 18))
    draw = ImageDraw.Draw(canvas)
    for idx, (label, p) in enumerate(results):
        r, c = divmod(idx, cols)
        x0, y0 = pad + c * cw, pad + r * ch
        if p.exists():
            im = Image.open(p).resize((iw, ih), Image.Resampling.LANCZOS)
            canvas.paste(im, (x0 + 4, y0 + 4))
        draw.text((x0 + 6, y0 + ih + 7), label, fill=(242, 240, 235), font=font)
    sheet = SCRATCH_DIR / "portraits_final_14.png"
    canvas.save(sheet, format="PNG")
    print("Final 14 sheet:", sheet)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
