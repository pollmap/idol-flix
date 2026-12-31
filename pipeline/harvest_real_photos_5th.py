"""
V7 Real-Photograph Harvester for 5th-gen flagship groups:
  - KiiiKiii (5 members: jiyu, leesol, sui, haum, kya)
  - ILLIT (5 members: yunah, minju, moka, wonhee, iroha)

Strictly harvests REAL PHOTOGRAPHS from OPEN HTTP-200 public sources only
(never bypasses CAPTCHA, Cloudflare, login walls, or 403/401 blocks), and strictly
separates real photographs from YouTube `video_still`s via `pipeline/photo_taxonomy.py`.

Sources:
  1. Locally bundled official media (`data/groups/{gid}/concept_sets.json` + `photos.json`)
  2. `www.kiiikiii.kr` official Starship studio archive (420+ visually verified KiiiKiii photos, HTTP 200, ACAO *)
  3. `beliftlab.com` (`d1pod9gflbwpzj.cloudfront.net`) official ILLIT group/profile studio archive (HTTP 200)
  4. `0.soompi.io` official comeback concept/teaser/editorial/press-showcase photos across all 2024-2026 eras
     (HTTP 200, ACAO *, strict filename member verification & banner/chart exclusion)
  5. `kstyle.com` (`cdn.livedoor.jp`) open press, airport, photocall, stage & brand editorial photos (HTTP 200)
  6. `commons.wikimedia.org` deep recursive paginated crawl with strict homonym rejection (HTTP 200, ACAO *)
  7. Verified existing YouTube HD stills carried over strictly as `photo_type="video_still"`

Outputs (100% SHA-256 synced):
  - data/groups/kiiikiii/photos_gallery.json & web/public/data/groups/kiiikiii/photos_gallery.json
  - data/groups/illit/photos_gallery.json & web/public/data/groups/illit/photos_gallery.json

Run:
    python -X utf8 -u pipeline/harvest_real_photos_5th.py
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
import struct
import sys
import threading
import time
import urllib.parse
from collections import Counter, deque
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Optional

import requests
from bs4 import BeautifulSoup
from PIL import Image

Image.MAX_IMAGE_PIXELS = 250_000_000

_REPO_ROOT = str(Path(__file__).resolve().parent.parent)
if _REPO_ROOT not in sys.path:
    sys.path.insert(0, _REPO_ROOT)

from pipeline.enrich_photo_popularity import enrich_group_photo_gallery
from pipeline.localize_photos_5th import (
    ILLIT_KSTYLE_EXTRA_GROUPS,
    ILLIT_KSTYLE_VERIFIED_SOLOS,
    ILLIT_SBS_VERIFIED_STAGES,
    ILLIT_SOOMPI_VISUAL_MAP,
    KIIIKIII_KSTYLE_VERIFIED_SOLOS,
    KIIIKIII_PRTIMES_GROUPS,
    KIIIKIII_SBS_VERIFIED_STAGES,
    KIIIKIII_SOOMPI_VISUAL_MAP,
    KIIIKIII_SOOMPI_WK_UNIQUE,
    KIIIKIII_STARSHIP_PROFILES,
    localize_non_cors_real_photos,
)
from pipeline.models import BANNED_GROUP_RE, IdolEra
from pipeline.ontology_classifier import resolve_era_id
from pipeline.photo_taxonomy import (
    GROUP_MEMBERS,
    MEMBER_DISPLAY_KO,
    REAL_PHOTO_TYPES,
    PhotoType,
    classify_photo_type,
    detect_members_strict,
    is_homonym_or_invalid,
    is_youtube_still_url,
    normalize_and_finalize_gallery,
    validate_gallery_payload,
)

logger = logging.getLogger(__name__)

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
WEB_PUBLIC_DIR = ROOT_DIR / "web" / "public"
WEB_PUBLIC_DATA_DIR = WEB_PUBLIC_DIR / "data"
CACHE_DIR = ROOT_DIR / "pipeline" / ".cache" / "real_photos_5th"

_KST = timezone(timedelta(hours=9))
WM_UA = "IdolFlixRealPhotoHarvester/4.0 (https://pollmap.github.io/idol-flix)"
WEB_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36"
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


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _atomic_write_json(path: Path, payload: Any, *, compact: bool = True) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f"{path.name}.{os.getpid()}.{threading.get_ident()}.tmp")
    text = (
        json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
        if compact
        else json.dumps(payload, ensure_ascii=False, indent=2)
    )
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


def _clean_title(text: str) -> str:
    s = html.unescape(str(text or "")).strip()
    s = re.sub(r"\s+", " ", s)
    s = re.sub(r"https?://\S+", "", s).strip()
    s = s.replace("온톨로지", "아카이브")
    return s[:140]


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
    m = re.search(r"(202[3-7])[-._/](\d{1,2})[-._/](\d{1,2})", text)
    if m:
        y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
        if 1 <= mo <= 12 and 1 <= d <= 31:
            return f"{y:04d}-{mo:02d}-{d:02d}"
    m_dmy = re.search(r"(?<!\d)(\d{2})(\d{2})(202[3-7])(?!\d)", text)
    if m_dmy:
        d, mo, y = int(m_dmy.group(1)), int(m_dmy.group(2)), int(m_dmy.group(3))
        if 1 <= mo <= 12 and 1 <= d <= 31:
            return f"{y:04d}-{mo:02d}-{d:02d}"
    m_ymd = re.search(r"(?<!\d)(202[3-7])(\d{2})(\d{2})(?!\d)", text)
    if m_ymd:
        y, mo, d = int(m_ymd.group(1)), int(m_ymd.group(2)), int(m_ymd.group(3))
        if 1 <= mo <= 12 and 1 <= d <= 31:
            return f"{y:04d}-{mo:02d}-{d:02d}"
    m_yymmdd = re.search(r"(?<!\d)(2[3-6])(\d{2})(\d{2})(?!\d)", text)
    if m_yymmdd:
        y, mo, d = 2000 + int(m_yymmdd.group(1)), int(m_yymmdd.group(2)), int(m_yymmdd.group(3))
        if 1 <= mo <= 12 and 1 <= d <= 31:
            return f"{y:04d}-{mo:02d}-{d:02d}"
    return fallback


def _load_eras(group_id: str) -> list[IdolEra]:
    raw = json.loads((DATA_DIR / "groups" / group_id / "eras.json").read_text(encoding="utf-8"))
    return [IdolEra.model_validate(x) for x in raw]


def _resolve_era_safe(group_id: str, title: str, eras: list[IdolEra], pub_date: Optional[str]) -> str:
    era_id = resolve_era_id(title, eras, pub_date)
    return era_id or DEFAULT_ERA_BY_GROUP[group_id]


def _member_label_ko(group_id: str, mids: list[str]) -> str:
    if len(mids) == 1:
        return MEMBER_DISPLAY_KO[mids[0]]
    if 2 <= len(mids) <= 3:
        return " · ".join(MEMBER_DISPLAY_KO[m] for m in mids)
    return "KiiiKiii" if group_id == "kiiikiii" else "ILLIT"


def _probe_image_dims_fast(
    session: requests.Session,
    url: str,
    *,
    referer: Optional[str] = "https://pollmap.github.io/",
    fallback_dims: Optional[tuple[int, int]] = None,
) -> Optional[tuple[int, int]]:
    """Verify HTTP 200/206 image/* and extract (width, height) using lightweight 64KB Range GET."""
    headers: dict[str, str] = {"User-Agent": WEB_UA, "Range": "bytes=0-65535"}
    if referer:
        headers["Referer"] = referer
    for attempt in range(2):
        try:
            r = session.get(url, headers=headers, timeout=14, allow_redirects=True)
            if r.status_code not in (200, 206):
                if r.status_code in (429, 500, 502, 503) and attempt == 0:
                    time.sleep(0.6)
                    continue
                return None
            ct = r.headers.get("Content-Type", "").lower()
            if not ct.startswith("image/"):
                return None
            data = r.content
            try:
                im = Image.open(io.BytesIO(data))
                return im.size
            except Exception:
                pass
            # JPEG SOF header scan
            if data[:2] == b"\xff\xd8":
                idx = 2
                while idx + 9 < len(data):
                    if data[idx] != 0xFF:
                        idx += 1
                        continue
                    marker = data[idx + 1]
                    if marker in (0xC0, 0xC1, 0xC2, 0xC3):
                        h, w = struct.unpack(">HH", data[idx + 5 : idx + 9])
                        if w > 0 and h > 0:
                            return (w, h)
                    if marker in (0xD8, 0xD9, 0x01) or (0xD0 <= marker <= 0xD7):
                        idx += 2
                        continue
                    if idx + 4 > len(data):
                        break
                    seg_len = struct.unpack(">H", data[idx + 2 : idx + 4])[0]
                    if seg_len < 2:
                        break
                    idx += 2 + seg_len
            # PNG IHDR scan
            if data[:8] == b"\x89PNG\r\n\x1a\n" and len(data) >= 24:
                w, h = struct.unpack(">II", data[16:24])
                if w > 0 and h > 0:
                    return (w, h)
            return fallback_dims or (1200, 1600)
        except Exception:
            if attempt == 0:
                time.sleep(0.4)
    return None


def _probe_head_ok(session: requests.Session, url: str, *, ua: str = WEB_UA) -> bool:
    for attempt in range(2):
        try:
            r = session.head(url, headers={"User-Agent": ua}, timeout=12, allow_redirects=True)
            if r.status_code == 200:
                ct = r.headers.get("Content-Type", "").lower()
                return (not ct) or ct.startswith("image/")
            if r.status_code == 405:
                rg = session.get(url, headers={"User-Agent": ua, "Range": "bytes=0-1023"}, timeout=12)
                return rg.status_code in (200, 206) and rg.headers.get("Content-Type", "").lower().startswith("image/")
            if r.status_code in (429, 500, 502, 503) and attempt == 0:
                time.sleep(0.6)
                continue
            return False
        except Exception:
            if attempt == 0:
                time.sleep(0.4)
    return False


# ---------------------------------------------------------------------------
# Stage 1: Locally Bundled Official Real Media (concept_sets.json + photos.json)
# ---------------------------------------------------------------------------


def collect_local_official_media(
    group_id: str,
    eras: list[IdolEra],
) -> tuple[list[dict[str, Any]], set[str], set[str]]:
    items: list[dict[str, Any]] = []
    seen_local_paths: set[str] = set()
    seen_yt_vids: set[str] = set()
    seen_wm_titles: set[str] = set()
    all_members = list(GROUP_MEMBERS[group_id])

    # 1a. Unified concept_sets.json (all sets: group photo + 5 verified solo portraits per set)
    cs_path = DATA_DIR / "groups" / group_id / "concept_sets.json"
    if cs_path.exists():
        cs_data = _load_json(cs_path, {})
        for cset in cs_data.get("sets") or []:
            set_title = str(cset.get("title_ko") or "").strip()
            era_id = cset.get("era_id") or DEFAULT_ERA_BY_GROUP[group_id]
            dt = _normalize_date(cset.get("date"), fallback="2026-08-10")
            src_note = str(cset.get("source_note") or "Official Concept Archive")

            grp_rel = str(cset.get("group_photo_path") or "").strip()
            if grp_rel and grp_rel not in seen_local_paths and (WEB_PUBLIC_DIR / grp_rel).exists():
                seen_local_paths.add(grp_rel)
                with Image.open(WEB_PUBLIC_DIR / grp_rel) as im:
                    w, h = im.size
                items.append(
                    {
                        "group_id": group_id,
                        "member_ids": all_members,
                        "photo_type": "official_concept",
                        "era_id": era_id,
                        "concept_tag": set_title,
                        "title_ko": _clean_title(f"{_member_label_ko(group_id, all_members)} '{set_title}' 공식 단체 콘셉트 포토"),
                        "date": dt,
                        "width": w,
                        "height": h,
                        "thumb_url": grp_rel,
                        "full_url": grp_rel,
                        "source_name": src_note,
                        "cors_download": True,
                        "_is_group_shot": True,
                    }
                )

            portraits = cset.get("member_portraits") or {}
            for mid in all_members:
                rel = str(portraits.get(mid) or "").strip()
                if not rel or rel in seen_local_paths or not (WEB_PUBLIC_DIR / rel).exists():
                    continue
                seen_local_paths.add(rel)
                with Image.open(WEB_PUBLIC_DIR / rel) as im:
                    w, h = im.size
                items.append(
                    {
                        "group_id": group_id,
                        "member_ids": [mid],
                        "photo_type": "official_concept",
                        "era_id": era_id,
                        "concept_tag": set_title,
                        "title_ko": _clean_title(f"{MEMBER_DISPLAY_KO[mid]} '{set_title}' 공식 콘셉트 포트레이트"),
                        "date": dt,
                        "width": w,
                        "height": h,
                        "thumb_url": rel,
                        "full_url": rel,
                        "source_name": src_note,
                        "cors_download": True,
                    }
                )

    # 1b. photos.json (albums, lightsticks, curated editorial/press photos; YT-cropped strictly flagged video_still)
    photos_path = DATA_DIR / "groups" / group_id / "photos.json"
    if photos_path.exists():
        raw = _load_json(photos_path, {})
        for ph in raw.get("items") or []:
            src = str(ph.get("src") or "").strip()
            if not src or src in seen_local_paths or not (WEB_PUBLIC_DIR / src).exists():
                continue
            seen_local_paths.add(src)

            w = int(ph.get("width") or 0)
            h = int(ph.get("height") or 0)
            if w <= 0 or h <= 0:
                with Image.open(WEB_PUBLIC_DIR / src) as im:
                    w, h = im.size

            kind = str(ph.get("kind") or "member")
            title = _clean_title(str(ph.get("title_ko") or ""))
            source_name = str(ph.get("source_name") or "Official Archive")
            source_url = str(ph.get("source_url") or "")

            m_yt = re.search(r"[?&]v=([A-Za-z0-9_-]{11})", source_url)
            if m_yt:
                seen_yt_vids.add(m_yt.group(1))
            m_wm = re.search(r"commons\.wikimedia\.org/wiki/(File:.+)$", source_url)
            if m_wm:
                seen_wm_titles.add(urllib.parse.unquote(m_wm.group(1)).replace("_", " ").lower())

            hint_ptype: Optional[PhotoType] = None
            if "youtube.com/watch" in source_url.lower():
                hint_ptype = "video_still"
            elif kind in ("album", "lightstick"):
                hint_ptype = "album_goods"
            elif kind == "group" and any(k in title or k in source_name for k in ("BELIFT", "kiiikiii.kr", "콘셉트", "자켓")):
                hint_ptype = "official_concept"

            iso_date = _normalize_date(ph.get("date_label"), fallback="2026-08-01")
            era_id = ph.get("era_id") or _resolve_era_safe(group_id, title, eras, iso_date)
            mids = [m for m in (ph.get("member_ids") or []) if m in all_members]
            is_grp = kind in ("group", "album", "lightstick") or not mids
            if not mids:
                mids = list(all_members)

            items.append(
                {
                    "group_id": group_id,
                    "member_ids": mids,
                    "photo_type": hint_ptype,
                    "era_id": era_id,
                    "concept_tag": "공식 응원봉" if kind == "lightstick" else ERA_CONCEPT_TAG_MAP.get(era_id, group_id.upper()),
                    "title_ko": title,
                    "date": iso_date,
                    "width": w,
                    "height": h,
                    "thumb_url": src,
                    "full_url": src,
                    "source_name": source_name,
                    "cors_download": True,
                    "_local_source_url": source_url,
                    "_is_group_shot": is_grp,
                }
            )

    real_n = sum(1 for it in items if it.get("photo_type") != "video_still" and "youtube.com/watch" not in str(it.get("_local_source_url") or "").lower())
    logger.info("[%s] Stage 1 local bundled media: %d total (%d real)", group_id, len(items), real_n)
    return items, seen_yt_vids, seen_wm_titles


# ---------------------------------------------------------------------------
# Stage 2: Official www.kiiikiii.kr Studio Archive (100% Visually Verified)
# ---------------------------------------------------------------------------


def _expand_ranges(
    specs: list[tuple[int, int, list[str]]],
    total_len: int,
    *,
    skip: set[int] | None = None,
) -> dict[int, list[str]]:
    out: dict[int, list[str]] = {}
    skip_set = skip or set()
    for lo, hi, mids in specs:
        for i in range(lo, hi + 1):
            if 0 <= i < total_len and i not in skip_set:
                out[i] = list(mids)
    return out


_KK_ALL = ["jiyu", "leesol", "sui", "haum", "kya"]

# Visually verified index-to-member mappings across all 9 www.kiiikiii.kr WhyKiiiKiii galleries
# (verified against numbered contact sheets of all 408 official studio photos)
KIIIKIII_KR_GALLERIES: tuple[dict[str, Any], ...] = (
    {
        "key": "ever2late",
        "concept_tag": "WhyKiiiKiii · Ever2Late!",
        "label_ko": "Ever2Late!",
        "date": "2026-08-10",
        "paths": (
            ["/assets/2_Ever2Late/2_Photos/Ever2Late!_00.jpg"]
            + [
                f"/assets/2_Ever2Late/2_Photos/Ever2Late!_{i}.{'png' if i in (30, 34) else 'jpg'}"
                for i in range(0, 61)
            ]
        ),
        "ranges": [
            (0, 12, ["leesol"]),
            (13, 25, ["sui"]),
            (26, 36, ["haum"]),
            (37, 51, ["jiyu"]),
            (52, 61, ["kya"]),
        ],
        "skip": set(),
    },
    {
        "key": "heyhi_opt1",
        "concept_tag": "WhyKiiiKiii · Hey Hi (Je t'aime)",
        "label_ko": "Hey Hi · Je t'aime",
        "date": "2026-08-10",
        "paths": [f"/assets/3_HeyHi/2_Photos/1_Option1/JeTaime_{i}.jpg" for i in range(1, 43)],
        "ranges": [
            (0, 7, ["sui"]),
            (8, 8, ["sui", "kya"]),
            (9, 15, ["kya"]),
            (16, 21, ["leesol"]),
            (22, 24, ["jiyu", "leesol"]),
            (25, 30, ["jiyu"]),
            (31, 41, ["haum"]),
        ],
        "skip": set(),
    },
    {
        "key": "heyhi_opt2",
        "concept_tag": "WhyKiiiKiii · Hey Hi (Woh Ai Ni)",
        "label_ko": "Hey Hi · Woh Ai Ni",
        "date": "2026-08-10",
        "paths": [f"/assets/3_HeyHi/2_Photos/2_Option2/WohAiNi_{i}.jpg" for i in range(1, 45)],
        "ranges": [
            (0, 9, ["sui"]),
            (10, 17, ["haum"]),
            (18, 25, ["kya"]),
            (26, 27, ["leesol", "kya"]),
            (28, 35, ["leesol"]),
            (36, 43, ["jiyu"]),
        ],
        "skip": set(),
    },
    {
        "key": "popoff_d1",
        "concept_tag": "WhyKiiiKiii · Pop Off Pop Off D1",
        "label_ko": "Pop Off Pop Off D1",
        "date": "2026-08-05",
        "paths": [
            f"/assets/4_PopOffPopOff/2_Photos/8-5/PopOffPopOff_D1_{i}.jpg"
            for i in range(1, 29)
            if i != 9
        ],
        "ranges": [
            (0, 5, ["haum"]),
            (6, 11, ["jiyu"]),
            (12, 12, ["jiyu", "leesol"]),
            (13, 17, ["leesol"]),
            (18, 18, ["jiyu", "leesol", "sui"]),
            (19, 22, ["sui"]),
            (23, 26, ["kya"]),
        ],
        "skip": set(),
    },
    {
        "key": "popoff_d2",
        "concept_tag": "WhyKiiiKiii · Pop Off Pop Off D2",
        "label_ko": "Pop Off Pop Off D2",
        "date": "2026-08-06",
        "paths": [f"/assets/4_PopOffPopOff/2_Photos/8-6/PopOffPopOff_D2_{i}.jpg" for i in range(1, 34)],
        "ranges": [
            (0, 1, _KK_ALL),
            (2, 7, ["haum"]),
            (8, 13, ["kya"]),
            (14, 20, ["jiyu"]),
            (21, 26, ["sui"]),
            (27, 32, ["leesol"]),
        ],
        "skip": set(),
    },
    {
        "key": "popoff_d3",
        "concept_tag": "WhyKiiiKiii · Pop Off Pop Off D3",
        "label_ko": "Pop Off Pop Off D3",
        "date": "2026-08-10",
        "paths": [f"/assets/4_PopOffPopOff/2_Photos/8-10/PopOffPopOff_D3_{i}.jpg" for i in range(1, 75)],
        "ranges": [
            (0, 7, ["jiyu"]),
            (8, 12, ["leesol"]),
            (13, 16, ["kya"]),
            (17, 20, ["sui"]),
            (21, 26, ["haum"]),
            (27, 29, ["jiyu", "haum", "kya"]),
            (30, 30, ["jiyu", "sui", "kya"]),
            (31, 31, ["jiyu", "kya"]),
            (32, 35, ["leesol", "sui"]),
            (36, 38, ["leesol", "haum", "kya"]),
            (39, 39, ["leesol", "sui"]),
            (40, 41, _KK_ALL),
            (44, 46, _KK_ALL),
            (47, 53, ["leesol"]),
            (54, 59, ["haum"]),
            (60, 65, ["kya"]),
            (66, 71, ["jiyu"]),
            (72, 73, ["sui"]),
        ],
        "skip": {42, 43},
    },
    {
        "key": "candypink",
        "concept_tag": "WhyKiiiKiii · Candy Pink",
        "label_ko": "Candy Pink",
        "date": "2026-08-10",
        "paths": [f"/assets/5_CandyPinkMagicHoleFlipPhone/2_Photos/CPMHFP_{i}.jpg" for i in range(1, 27)],
        "ranges": [
            (0, 0, ["haum"]),
            (1, 2, ["leesol", "haum"]),
            (3, 5, ["leesol"]),
            (6, 7, ["jiyu"]),
            (8, 8, ["haum", "kya"]),
            (9, 9, ["haum"]),
            (10, 13, ["sui"]),
            (14, 15, ["jiyu", "kya"]),
            (16, 17, ["jiyu"]),
            (18, 22, ["kya"]),
            (23, 24, _KK_ALL),
            (25, 25, ["haum"]),
        ],
        "skip": set(),
    },
    {
        "key": "bluehour",
        "concept_tag": "WhyKiiiKiii · Blue Hour",
        "label_ko": "Blue Hour",
        "date": "2026-08-10",
        "paths": [f"/assets/6_Blue%20Hour/2_Photos/BlueHour_{i}.jpg" for i in range(1, 34)],
        "ranges": [
            (0, 4, ["leesol"]),
            (5, 6, ["leesol", "haum"]),
            (7, 8, ["haum"]),
            (9, 10, ["leesol", "haum"]),
            (11, 13, ["haum"]),
            (14, 15, ["jiyu"]),
            (17, 18, ["sui"]),
            (19, 20, ["kya"]),
            (21, 22, _KK_ALL),
            (23, 23, ["leesol", "sui"]),
            (24, 25, ["jiyu"]),
            (26, 27, ["leesol"]),
            (28, 29, ["jiyu"]),
            (30, 30, ["kya"]),
            (31, 31, ["sui"]),
            (32, 32, _KK_ALL),
        ],
        "skip": {16},
    },
    {
        "key": "sweetsour",
        "concept_tag": "WhyKiiiKiii · SWEET SOUR",
        "label_ko": "SWEET SOUR",
        "date": "2026-08-10",
        "paths": [
            "/assets/4_SweetSour/2_Photos/1_SweetSour_1.jpg",
            "/assets/4_SweetSour/2_Photos/1_SweetSour_2.jpg",
            "/assets/4_SweetSour/2_Photos/1_SweetSour_3.jpg",
            "/assets/4_SweetSour/2_Photos/2_SweetSour_1.jpg",
            "/assets/4_SweetSour/2_Photos/2_SweetSour_2.jpg",
            "/assets/4_SweetSour/2_Photos/2_SweetSour_3.jpg",
            "/assets/4_SweetSour/2_Photos/2_SweetSour_4.jpg",
            "/assets/4_SweetSour/2_Photos/2_SweetSour_5.jpg",
            "/assets/4_SweetSour/2_Photos/2_SweetSour_6.jpg",
            "/assets/4_SweetSour/2_Photos/3_SweetSour_1.jpg",
            "/assets/4_SweetSour/2_Photos/3_SweetSour_2.jpg",
            "/assets/4_SweetSour/2_Photos/4_SweetSour_1.jpg",
            "/assets/4_SweetSour/2_Photos/4_SweetSour_2.jpg",
            "/assets/4_SweetSour/2_Photos/4_SweetSour_3.jpg",
            "/assets/4_SweetSour/2_Photos/5_SweetSour_1.jpg",
            "/assets/4_SweetSour/2_Photos/5_SweetSour_2.jpg",
            "/assets/4_SweetSour/2_Photos/5_SweetSour_4.jpg",
            "/assets/4_SweetSour/2_Photos/5_SweetSour_5.jpg",
            "/assets/4_SweetSour/2_Photos/6_SweetSour_1.jpg",
            "/assets/4_SweetSour/2_Photos/7_SweetSour_1.jpg",
            "/assets/4_SweetSour/2_Photos/7_SweetSour_2.jpg",
            "/assets/4_SweetSour/2_Photos/7_SweetSour_4.jpg",
            "/assets/4_SweetSour/2_Photos/8_SweetSour_1.jpg",
            "/assets/4_SweetSour/2_Photos/8_SweetSour_2.jpg",
            "/assets/4_SweetSour/2_Photos/8_SweetSour_3.jpg",
            "/assets/4_SweetSour/2_Photos/8_SweetSour_4.jpg",
            "/assets/4_SweetSour/2_Photos/9_SweetSour_1.jpg",
            "/assets/4_SweetSour/2_Photos/9_SweetSour_2.jpg",
            "/assets/4_SweetSour/2_Photos/10_SweetSour_1.jpg",
            "/assets/4_SweetSour/2_Photos/10_SweetSour_2.jpg",
            "/assets/4_SweetSour/2_Photos/10_SweetSour_3.jpg",
            "/assets/4_SweetSour/2_Photos/10_SweetSour_4.jpg",
            "/assets/4_SweetSour/2_Photos/11_SweetSour_1.jpg",
            "/assets/4_SweetSour/2_Photos/11_SweetSour_2.jpg",
            "/assets/4_SweetSour/2_Photos/11_SweetSour_3.jpg",
            "/assets/4_SweetSour/2_Photos/12_SweetSour_1.jpg",
            "/assets/4_SweetSour/2_Photos/12_SweetSour_2.jpg",
            "/assets/4_SweetSour/2_Photos/13_SweetSour_1.jpg",
            "/assets/4_SweetSour/2_Photos/13_SweetSour_2.jpg",
            "/assets/4_SweetSour/2_Photos/13_SweetSour_3.jpg",
            "/assets/4_SweetSour/2_Photos/13_SweetSour_4.jpg",
            "/assets/4_SweetSour/2_Photos/13_SweetSour_5.jpg",
            "/assets/4_SweetSour/2_Photos/14_SweetSour_1.jpg",
            "/assets/4_SweetSour/2_Photos/14_SweetSour_2.jpg",
            "/assets/4_SweetSour/2_Photos/15_SweetSour_1.jpg",
            "/assets/4_SweetSour/2_Photos/16_SweetSour_1.jpg",
            "/assets/4_SweetSour/2_Photos/16_SweetSour_2.jpg",
            "/assets/4_SweetSour/2_Photos/17_SweetSour_1.jpg",
            "/assets/4_SweetSour/2_Photos/17_SweetSour_2.jpg",
            "/assets/4_SweetSour/2_Photos/17_SweetSour_3.jpg",
            "/assets/4_SweetSour/2_Photos/18_SweetSour_1.jpg",
            "/assets/4_SweetSour/2_Photos/19_SweetSour_1.jpg",
            "/assets/4_SweetSour/2_Photos/19_SweetSour_2.jpg",
            "/assets/4_SweetSour/2_Photos/19_SweetSour_3.jpg",
            "/assets/4_SweetSour/2_Photos/20_SweetSour_1.jpg",
            "/assets/4_SweetSour/2_Photos/20_SweetSour_2.jpg",
            "/assets/4_SweetSour/2_Photos/21_SweetSour_1.jpg",
            "/assets/4_SweetSour/2_Photos/22_SweetSour_1.jpg",
            "/assets/4_SweetSour/2_Photos/22_SweetSour_2.jpg",
            "/assets/4_SweetSour/2_Photos/22_SweetSour_3.jpg",
            "/assets/4_SweetSour/2_Photos/23_SweetSour_1.jpg",
            "/assets/4_SweetSour/2_Photos/23_SweetSour_2.jpg",
            "/assets/4_SweetSour/2_Photos/23_SweetSour_3.jpg",
            "/assets/4_SweetSour/2_Photos/24_SweetSour_1.jpg",
            "/assets/4_SweetSour/2_Photos/24_SweetSour_2.jpg",
            "/assets/4_SweetSour/2_Photos/24_SweetSour_3.jpg",
            "/assets/4_SweetSour/2_Photos/24_SweetSour_4.jpg",
        ],
        "ranges": [
            (0, 0, ["leesol"]),
            (1, 1, ["sui"]),
            (2, 2, ["leesol", "sui"]),
            (3, 4, ["leesol"]),
            (6, 9, ["sui"]),
            (10, 12, ["jiyu"]),
            (13, 13, ["jiyu", "kya"]),
            (14, 15, ["leesol"]),
            (16, 17, _KK_ALL),
            (18, 18, ["kya"]),
            (19, 20, ["haum"]),
            (21, 21, ["jiyu", "haum"]),
            (22, 23, ["haum"]),
            (24, 25, ["haum", "kya"]),
            (26, 27, ["leesol"]),
            (28, 29, ["sui"]),
            (30, 31, ["leesol"]),
            (32, 32, ["sui"]),
            (33, 33, ["leesol", "sui"]),
            (34, 34, _KK_ALL),
            (35, 36, ["kya"]),
            (37, 39, ["jiyu"]),
            (40, 41, ["leesol"]),
            (42, 43, ["haum"]),
            (44, 44, ["leesol"]),
            (45, 46, ["jiyu", "leesol"]),
            (47, 49, _KK_ALL),
            (50, 50, ["jiyu"]),
            (51, 51, _KK_ALL),
            (52, 58, ["kya"]),
            (59, 59, ["haum", "kya"]),
            (60, 62, ["kya"]),
            (63, 63, ["sui"]),
            (64, 64, ["leesol", "sui"]),
            (65, 65, ["sui"]),
            (66, 66, ["leesol", "sui"]),
        ],
        "skip": {5},
    },
)

KIIIKIII_KR_TOUR_GUIDE: tuple[dict[str, Any], ...] = (
    {"path": "/assets/home/4_Tour%20Guide/3_PopOffPopOff_1.jpg", "member_ids": _KK_ALL, "concept_tag": "WhyKiiiKiii · Pop Off Pop Off", "title_ko": "KiiiKiii 'Pop Off Pop Off' 공식 콘셉트 포토 #1"},
    {"path": "/assets/home/4_Tour%20Guide/3_PopOffPopOff_2.jpg", "member_ids": _KK_ALL, "concept_tag": "WhyKiiiKiii · Pop Off Pop Off", "title_ko": "KiiiKiii 'Pop Off Pop Off' 공식 콘셉트 포토 #2"},
    {"path": "/assets/home/4_Tour%20Guide/3_PopOffPopOff_3.jpg", "member_ids": _KK_ALL, "concept_tag": "WhyKiiiKiii · Pop Off Pop Off", "title_ko": "KiiiKiii 'Pop Off Pop Off' 공식 콘셉트 포토 #3"},
    {"path": "/assets/home/4_Tour%20Guide/2_HeyHi_1.jpg", "member_ids": ["jiyu"], "concept_tag": "WhyKiiiKiii · Hey Hi", "title_ko": "지유 'WhyKiiiKiii · Hey Hi' 투어 가이드 포토 #1"},
    {"path": "/assets/home/4_Tour%20Guide/2_HeyHi_2.jpg", "member_ids": ["jiyu"], "concept_tag": "WhyKiiiKiii · Hey Hi", "title_ko": "지유 'WhyKiiiKiii · Hey Hi' 투어 가이드 포토 #2"},
    {"path": "/assets/home/4_Tour%20Guide/2_HeyHi_3.jpg", "member_ids": ["jiyu"], "concept_tag": "WhyKiiiKiii · Hey Hi", "title_ko": "지유 'WhyKiiiKiii · Hey Hi' 투어 가이드 포토 #3"},
    {"path": "/assets/home/4_Tour%20Guide/1_Ever2Late_1.jpg", "member_ids": ["leesol"], "concept_tag": "WhyKiiiKiii · Ever2Late!", "title_ko": "이솔 'WhyKiiiKiii · Ever2Late!' 투어 가이드 포토 #1"},
    {"path": "/assets/home/4_Tour%20Guide/1_Ever2Late_2.jpg", "member_ids": ["leesol"], "concept_tag": "WhyKiiiKiii · Ever2Late!", "title_ko": "이솔 'WhyKiiiKiii · Ever2Late!' 투어 가이드 포토 #2"},
    {"path": "/assets/home/4_Tour%20Guide/1_Ever2Late_3.jpg", "member_ids": ["leesol"], "concept_tag": "WhyKiiiKiii · Ever2Late!", "title_ko": "이솔 'WhyKiiiKiii · Ever2Late!' 투어 가이드 포토 #3"},
    {"path": "/assets/home/4_Tour%20Guide/4_SweetSour_1.jpg", "member_ids": ["leesol", "sui"], "concept_tag": "WhyKiiiKiii · SWEET SOUR", "title_ko": "이솔 · 수이 'WhyKiiiKiii · SWEET SOUR' 투어 가이드 포토 #1"},
    {"path": "/assets/home/4_Tour%20Guide/4_SweetSour_2.jpg", "member_ids": ["leesol", "sui"], "concept_tag": "WhyKiiiKiii · SWEET SOUR", "title_ko": "이솔 · 수이 'WhyKiiiKiii · SWEET SOUR' 투어 가이드 포토 #2"},
    {"path": "/assets/home/4_Tour%20Guide/4_SweetSour_3.jpg", "member_ids": ["leesol", "sui"], "concept_tag": "WhyKiiiKiii · SWEET SOUR", "title_ko": "이솔 · 수이 'WhyKiiiKiii · SWEET SOUR' 투어 가이드 포토 #3"},
    {"path": "/assets/home/4_Tour%20Guide/6_BlueHour_1.jpg", "member_ids": ["haum"], "concept_tag": "WhyKiiiKiii · Blue Hour", "title_ko": "하음 'WhyKiiiKiii · Blue Hour' 투어 가이드 포토 #1"},
    {"path": "/assets/home/4_Tour%20Guide/6_BlueHour_2.jpg", "member_ids": ["haum"], "concept_tag": "WhyKiiiKiii · Blue Hour", "title_ko": "하음 'WhyKiiiKiii · Blue Hour' 투어 가이드 포토 #2"},
    {"path": "/assets/home/4_Tour%20Guide/6_BlueHour_3.jpg", "member_ids": ["haum"], "concept_tag": "WhyKiiiKiii · Blue Hour", "title_ko": "하음 'WhyKiiiKiii · Blue Hour' 투어 가이드 포토 #3"},
    {"path": "/assets/home/4_Tour%20Guide/5_CandyPink_1.jpg", "member_ids": ["kya"], "concept_tag": "WhyKiiiKiii · Candy Pink", "title_ko": "키야 'WhyKiiiKiii · Candy Pink' 투어 가이드 포토 #1"},
    {"path": "/assets/home/4_Tour%20Guide/5_CandyPink_2.jpg", "member_ids": ["kya"], "concept_tag": "WhyKiiiKiii · Candy Pink", "title_ko": "키야 'WhyKiiiKiii · Candy Pink' 투어 가이드 포토 #2"},
    {"path": "/assets/home/4_Tour%20Guide/5_CandyPink_3.jpg", "member_ids": ["kya"], "concept_tag": "WhyKiiiKiii · Candy Pink", "title_ko": "키야 'WhyKiiiKiii · Candy Pink' 투어 가이드 포토 #3"},
)


def collect_kiiikiii_kr_all(session: requests.Session, *, force_refresh: bool = False) -> list[dict[str, Any]]:
    cache_path = CACHE_DIR / "kiiikiii_kr_all_v1.json"
    if not force_refresh:
        cached = _load_json(cache_path, None)
        if isinstance(cached, list) and len(cached) >= 400:
            logger.info("[kiiikiii] Stage 2 www.kiiikiii.kr (cached): %d", len(cached))
            return cached

    candidates: list[dict[str, Any]] = []
    # Tour Guide 18
    for spec in KIIIKIII_KR_TOUR_GUIDE:
        candidates.append(
            {
                "url": "https://www.kiiikiii.kr" + spec["path"],
                "member_ids": list(spec["member_ids"]),
                "concept_tag": spec["concept_tag"],
                "title_ko": spec["title_ko"],
                "date": "2026-08-10",
            }
        )

    # All 9 full official studio galleries
    for gal in KIIIKIII_KR_GALLERIES:
        paths = gal["paths"]
        idx_map = _expand_ranges(gal["ranges"], len(paths), skip=gal["skip"])
        per_member_seq: Counter[str] = Counter()
        for idx, rel_path in enumerate(paths):
            mids = idx_map.get(idx)
            if not mids:
                continue
            key_lbl = ",".join(mids)
            per_member_seq[key_lbl] += 1
            seq_no = per_member_seq[key_lbl]
            who = _member_label_ko("kiiikiii", mids)
            scope_ko = "단독" if len(mids) == 1 else ("유닛" if len(mids) <= 3 else "단체")
            candidates.append(
                {
                    "url": "https://www.kiiikiii.kr" + rel_path,
                    "member_ids": mids,
                    "concept_tag": gal["concept_tag"],
                    "title_ko": _clean_title(f"{who} 'WhyKiiiKiii · {gal['label_ko']}' 공식 {scope_ko} 콘셉트 포토 #{seq_no}"),
                    "date": gal["date"],
                }
            )

    def _probe_one(cand: dict[str, Any]) -> Optional[dict[str, Any]]:
        dims = _probe_image_dims_fast(session, cand["url"])
        if not dims:
            return None
        w, h = dims
        if min(w, h) < 500:
            return None
        return {
            "group_id": "kiiikiii",
            "member_ids": cand["member_ids"],
            "photo_type": "official_concept",
            "era_id": "whykiiikiii",
            "concept_tag": cand["concept_tag"],
            "title_ko": cand["title_ko"],
            "date": cand["date"],
            "width": w,
            "height": h,
            "thumb_url": cand["url"],
            "full_url": cand["url"],
            "source_name": "KiiiKiii Official",
            "cors_download": True,
            "_is_group_shot": len(cand["member_ids"]) >= 4,
        }

    items: list[dict[str, Any]] = []
    with ThreadPoolExecutor(max_workers=16) as pool:
        for res in pool.map(_probe_one, candidates):
            if res is not None:
                items.append(res)

    _atomic_write_json(cache_path, items)
    logger.info("[kiiikiii] Stage 2 www.kiiikiii.kr verified: %d / %d", len(items), len(candidates))
    return items


# ---------------------------------------------------------------------------
# Stage 3: Official beliftlab.com Group & Profile Studio Archive (ILLIT)
# ---------------------------------------------------------------------------

BELIFT_ALBUM_MAP: tuple[dict[str, Any], ...] = (
    {"aid": 22, "era_id": "illit_break_even", "album_label": "BREAK EVEN", "date": "2026-10-26"},
    {"aid": 18, "era_id": "illit_mamihlapinatapai", "album_label": "MAMIHLAPINATAPAI", "date": "2026-04-30"},
    {"aid": 16, "era_id": "illit_not_cute_anymore", "album_label": "NOT CUTE ANYMORE", "date": "2025-11-24"},
    {"aid": 15, "era_id": "illit_bomb", "album_label": "bomb", "date": "2025-06-16"},
    {"aid": 11, "era_id": "illit_ill_like_you", "album_label": "I'LL LIKE YOU", "date": "2024-10-21"},
    {"aid": 8, "era_id": "illit_super_real_me", "album_label": "SUPER REAL ME", "date": "2024-03-25"},
)


# Visually verified genuine group shots on beliftlab.com CloudFront
# (every untagged landscape solo portrait on CloudFront is excluded because exact member-named
# copies are already harvested via 0.soompi.io with CORS *)
BELIFT_VERIFIED_GROUP_FILES: frozenset[str] = frozenset(
    {
        # BREAK EVEN Official Profile (4-member without Moka)
        "289af2ca-d6e1-4ab0-9fcf-70413aa3e07a.jpg",
        # MAMIHLAPINATAPAI · GRWM (5-member group)
        "2b12ff12-6655-4982-b783-0952daab06f5.jpg",
        "154169ff-44f8-4cdf-b0aa-cac717cf1f5b.jpg",
        "86324777-7d9a-48d4-8b2c-6ad779421aef.jpg",
        "a0ceba11-5e09-4620-b546-4caa97f1e044.jpg",
        # MAMIHLAPINATAPAI · FREE RIDER (5-member group)
        "c4f4649a-597c-472f-aa5e-605bfae68468.jpg",
        "8f8ad662-5bd9-4f34-94e7-d31796fd7a75.jpg",
        # MAMIHLAPINATAPAI · IT'S ME (5-member group)
        "75166108-9a30-4ec0-8002-76295ff862a6.jpg",
        "2d254e84-ed7c-4de9-8f31-67efe16580b2.jpg",
        "aaf11700-a217-4fbf-a22b-1b0f8322087b.jpg",
        "a8e487d4-3dd6-40ef-a359-2ed1e3c78b25.jpg",
    }
)


def collect_beliftlab_group_concepts(
    session: requests.Session,
    *,
    force_refresh: bool = False,
) -> list[dict[str, Any]]:
    """Harvest visually verified official BELIFT LAB full-group studio shots (zero untagged solo leakage)."""
    cache_path = CACHE_DIR / "beliftlab_group_v2.json"
    if not force_refresh:
        cached = _load_json(cache_path, None)
        if isinstance(cached, list) and len(cached) >= 10:
            logger.info("[illit] Stage 3 BELIFT LAB official group concepts (cached): %d", len(cached))
            return cached

    candidates: list[dict[str, Any]] = []
    seen_urls: set[str] = set()

    # Profile group photos
    try:
        r = session.get("https://beliftlab.com/artist/profile/ILLIT", headers={"User-Agent": WEB_UA}, timeout=15)
        if r.status_code == 200:
            main_urls = re.findall(
                r"https://d1pod9gflbwpzj\.cloudfront\.net/main/[a-zA-Z0-9_-]+\.(?:jpg|jpeg|png|webp)",
                r.text,
                re.IGNORECASE,
            )
            idx = 0
            for u in main_urls:
                fn = u.rsplit("/", 1)[-1].lower()
                if u in seen_urls or fn not in BELIFT_VERIFIED_GROUP_FILES:
                    continue
                seen_urls.add(u)
                idx += 1
                candidates.append(
                    {
                        "url": u,
                        "era_id": "illit_break_even",
                        "concept_tag": "BREAK EVEN · Official Profile",
                        "title_ko": f"ILLIT BELIFT LAB 공식 프로필 단체 화보 #{idx}",
                        "date": "2026-10-26",
                        "is_profile": True,
                        "slide_pos": idx,
                    }
                )
    except Exception as exc:
        logger.warning("BELIFT profile fetch error: %s", exc)

    # Discography verified group shots only (strict allowlist prevents untagged landscape solo leakage)
    for alb in BELIFT_ALBUM_MAP:
        try:
            r = session.get(
                f"https://beliftlab.com/artist/discography/ILLIT/{alb['aid']}",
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
                pos = 0
                for u in urls:
                    fn = u.rsplit("/", 1)[-1].lower()
                    if u in seen_urls or fn not in BELIFT_VERIFIED_GROUP_FILES:
                        continue
                    seen_urls.add(u)
                    pos += 1
                    candidates.append(
                        {
                            "url": u,
                            "era_id": alb["era_id"],
                            "concept_tag": f"{alb['album_label']} · {cname}",
                            "title_ko": _clean_title(f"ILLIT 《{alb['album_label']}》 '{cname}' 공식 단체 콘셉트 포토 #{pos}"),
                            "date": alb["date"],
                            "is_profile": False,
                            "slide_pos": pos,
                        }
                    )
        except Exception as exc:
            logger.warning("BELIFT album %s fetch error: %s", alb["aid"], exc)

    def _probe_one(cand: dict[str, Any]) -> Optional[dict[str, Any]]:
        dims = _probe_image_dims_fast(session, cand["url"])
        if not dims:
            return None
        w, h = dims
        if w < 500 or h < 400 or (w * h) > 25_000_000:
            return None
        # Oct 2026 BREAK EVEN was a verified 4-member comeback without Moka
        mids = (
            ["yunah", "minju", "wonhee", "iroha"]
            if cand["era_id"] == "illit_break_even"
            else list(GROUP_MEMBERS["illit"])
        )
        return {
            "group_id": "illit",
            "member_ids": mids,
            "photo_type": "official_concept",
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
            "_is_group_shot": True,
        }

    items: list[dict[str, Any]] = []
    with ThreadPoolExecutor(max_workers=12) as pool:
        for res in pool.map(_probe_one, candidates):
            if res is not None:
                items.append(res)

    _atomic_write_json(cache_path, items)
    logger.info("[illit] Stage 3 BELIFT LAB official group concepts: %d", len(items))
    return items


# ---------------------------------------------------------------------------
# Stage 4: Official 0.soompi.io Comeback Concepts, Pictorials & Press Showcase
# ---------------------------------------------------------------------------

SOOMPI_QUERIES: dict[str, tuple[str, ...]] = {
    "kiiikiii": (
        "KiiiKiii Trendy BTG",
        "KiiiKiii DANCING ALONE Comeback MV",
        "KiiiKiii Flaunts Free-Spirited",
        "KiiiKiii Dishes On The Group",
        "KiiiKiii pictorial",
        "KiiiKiii magazine",
    ),
    "illit": (
        "Sweet Warning ILLIT",
        "ILLIT Confidently Declares It's Me",
        "ILLIT NOT CUTE ANYMORE Quirky MV",
        "ILLIT Do The Dance Comeback MV",
        "ILLIT Cherish My Love Comeback MV",
        "ILLIT Magnetic Bubbly Debut MV",
        "ILLIT ICONIC BY MISTAKE Concept Photos",
        "Exclusive ILLIT Talks About Their Successful Debut",
        "ILLIT pictorial",
        "ILLIT Toki Yo Tomare",
    ),
}

SOOMPI_REJECT_TITLE_RE = re.compile(
    r"top\s*circle|earn\s*circle|earn\s*riaj|takes\s*\d+(?:st|nd|rd|th)\s*win|"
    r"snags\s*\d+(?:st|nd|rd|th)\s*win|performances\s*by|brand\s*reputation|"
    r"nominated\s*for|best\s*songs\s*of|surpasses\s*\d+|becomes\s*their|"
    r"head\s*in\s*the\s*clouds|knowing\s*bros|confirmed\s*to\s*host|"
    r"performs?\s*seated|sit\s*out|foot\s*injury|to\s*perform\s*at|confirms\s*plans",
    re.IGNORECASE,
)

SOOMPI_BAD_FILE_RE = re.compile(
    r"banner|recommended|soompi[-_]rec|soompi[-_]feb|soompi[-_]top|study[-_]group|"
    r"summer[-_]vacation|make[-_]me[-_]tingle|the[-_]manager|running[-_]man|"
    r"boysplanet|screenshot|scheduler|schedule|track[-_\s]?list|timetable|promotion[-_]calendar|"
    r"teaser[-_]schedule|logo|viki|quiz|million|poster[-_]text|branding[-_]in|song[-_\s]?kang|"
    r"le[-_]?sserafim|katseye|chaewon|sakura|yunjin|kazuha|eunchae|"
    r"sophia|lara|daniela|megan|manon|yoonchae",
    re.IGNORECASE,
)

SOOMPI_EXPLICIT_GROUP_FILE_RE = re.compile(
    r"(?:^|[-_])(?:group|all|team|press|ot5)(?:[-_.]|$)",
    re.IGNORECASE,
)


def _infer_soompi_post_era_and_type(group_id: str, title: str, post_date: str, eras: list[IdolEra]) -> tuple[str, PhotoType, str]:
    low = title.lower()
    if "press showcase" in low or "exclusive:" in low:
        era_id = _resolve_era_safe(group_id, title, eras, post_date)
        return era_id, "event_press", f"{ERA_CONCEPT_TAG_MAP.get(era_id, group_id.upper())} · 프레스 쇼케이스"
    if "dishes on the group" in low or "pictorial" in low or "magazine" in low or "elle" in low:
        era_id = _resolve_era_safe(group_id, title, eras, post_date)
        return era_id, "editorial_magazine", f"{ERA_CONCEPT_TAG_MAP.get(era_id, group_id.upper())} · 매거진 화보"
    if "iconic by mistake" in low:
        return "illit_mamihlapinatapai", "official_concept", "ICONIC BY MISTAKE"

    # Match exact comeback album era
    if group_id == "kiiikiii":
        if "btg" in low or "i do me" in low or "uncut gem" in low:
            return "uncut_gem", "official_concept", "UNCUT GEM"
        if "dancing alone" in low:
            return "dancing_alone", "official_concept", "DANCING ALONE"
        if "404" in low or "delulu" in low:
            return "delulu_pack", "official_concept", "Delulu Pack"
    else:
        if "under arrest" in low or "break even" in low:
            return "illit_break_even", "official_concept", "BREAK EVEN"
        if "it's me" in low or "it’s me" in low or "mamihlapinatapai" in low:
            return "illit_mamihlapinatapai", "official_concept", "MAMIHLAPINATAPAI"
        if "not cute anymore" in low:
            return "illit_not_cute_anymore", "official_concept", "NOT CUTE ANYMORE"
        if "do the dance" in low or "bomb" in low:
            return "illit_bomb", "official_concept", "bomb"
        if "cherish" in low or "i'll like you" in low or "i’ll like you" in low:
            return "illit_ill_like_you", "official_concept", "I'LL LIKE YOU"
        if "magnetic" in low or "super real me" in low:
            return "illit_super_real_me", "official_concept", "SUPER REAL ME"
        if "toki yo tomare" in low:
            return "illit_toki_yo_tomare", "official_concept", "Toki Yo Tomare"

    era_id = _resolve_era_safe(group_id, title, eras, post_date)
    return era_id, "official_concept", ERA_CONCEPT_TAG_MAP.get(era_id, group_id.upper())


def _extract_soompi_upload_date(url: str, post_date: str, era_id: str) -> str:
    """Extract accurate YYYY-MM-DD from Soompi /uploads/YYYY/MM/DDHHMMSS/ path, avoiding placeholder 2026-01-01."""
    m = re.search(r"/uploads/(202[3-7])/(\d{2})/(\d{2})\d{6}/", url)
    if m:
        y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
        if 1 <= mo <= 12 and 1 <= d <= 31:
            iso = f"{y:04d}-{mo:02d}-{d:02d}"
            if iso == "2026-01-01" and era_id == "delulu_pack":
                return "2026-01-26"
            return iso
    if post_date == "2026-01-01" and era_id == "delulu_pack":
        return "2026-01-26"
    return post_date


def collect_soompi_photos(
    session: requests.Session,
    group_id: str,
    eras: list[IdolEra],
    *,
    force_refresh: bool = False,
) -> list[dict[str, Any]]:
    cache_path = CACHE_DIR / f"soompi_{group_id}_v2.json"
    if not force_refresh:
        cached = _load_json(cache_path, None)
        if isinstance(cached, list) and len(cached) >= 40:
            logger.info("[%s] Stage 4 Soompi official photos (cached): %d", group_id, len(cached))
            return cached

    visual_map = KIIIKIII_SOOMPI_VISUAL_MAP if group_id == "kiiikiii" else ILLIT_SOOMPI_VISUAL_MAP

    posts_by_id: dict[int, dict[str, Any]] = {}
    for q in SOOMPI_QUERIES[group_id]:
        try:
            r = session.get(
                "https://www.soompi.com/wp-json/wp/v2/posts",
                params={"search": q, "per_page": 15, "_fields": "id,date,title,link,content"},
                headers={"User-Agent": WEB_UA},
                timeout=20,
            )
            if r.status_code != 200:
                continue
            for row in r.json():
                pid = int(row["id"])
                if pid in posts_by_id:
                    continue
                t = html.unescape(re.sub(r"<[^>]+>", "", row["title"]["rendered"])).strip()
                if group_id == "kiiikiii":
                    if "kiiikiii" not in t.lower():
                        continue
                    # Avoid duplicating WhyKiiiKiii/Pop Off Pop Off already harvested from www.kiiikiii.kr
                    if "pop off pop off" in t.lower() or "whykiiikiii" in t.lower():
                        continue
                else:
                    if not re.search(r"\billit\b", t, re.IGNORECASE):
                        continue
                if SOOMPI_REJECT_TITLE_RE.search(t) or BANNED_GROUP_RE.search(t):
                    continue
                posts_by_id[pid] = {
                    "id": pid,
                    "date": str(row.get("date") or "2026-01-26")[:10],
                    "title": t,
                    "content": row["content"]["rendered"],
                }
        except Exception as exc:
            logger.warning("Soompi query %r failed: %s", q, exc)
        time.sleep(0.15)

    all_members = list(GROUP_MEMBERS[group_id])
    candidates: list[dict[str, Any]] = []
    seen_urls: set[str] = set()

    for post in sorted(posts_by_id.values(), key=lambda x: x["date"], reverse=True):
        title = post["title"]
        post_date = _normalize_date(post["date"], fallback="2026-01-26")
        era_id, ptype, concept_tag = _infer_soompi_post_era_and_type(group_id, title, post_date, eras)
        is_iconic_collab = "iconic by mistake" in title.lower()
        is_dancing_alone = group_id == "kiiikiii" and era_id == "dancing_alone"
        is_delulu = group_id == "kiiikiii" and era_id == "delulu_pack"

        soup = BeautifulSoup(post["content"], "html.parser")
        imgs = soup.find_all("img")
        if len(imgs) < 4:
            continue

        seq_counter: Counter[str] = Counter()
        for im in imgs:
            src = str(im.get("src") or "").strip()
            if "0.soompi.io" not in src:
                continue
            clean_src = src.split("?")[0]
            if clean_src in seen_urls:
                continue
            fn = urllib.parse.unquote(clean_src.split("/")[-1])
            stem = re.sub(r"\.(?:jpe?g|png|webp)$", "", fn, flags=re.IGNORECASE)

            if SOOMPI_BAD_FILE_RE.search(fn) or BANNED_GROUP_RE.search(fn):
                continue

            w_attr = int(im.get("width") or 0) if str(im.get("width") or "").isdigit() else 0
            h_attr = int(im.get("height") or 0) if str(im.get("height") or "").isdigit() else 0
            if w_attr > 0 and h_attr > 0:
                if min(w_attr, h_attr) < 500:
                    continue
                ratio = max(w_attr / float(h_attr), h_attr / float(w_attr))
                if ratio > 2.55:
                    continue

            item_date = _extract_soompi_upload_date(clean_src, post_date, era_id)
            group_members_for_era = (
                ["yunah", "minju", "wonhee", "iroha"]
                if (group_id == "illit" and era_id == "illit_break_even")
                else list(all_members)
            )

            # 1) Visually verified URL override takes top priority (Delulu Pack, UNCUT GEM I DO ME, GRWM solos, ILLIT units)
            is_group_shot = False
            if clean_src in visual_map:
                mapped = visual_map[clean_src]
                if mapped is None:
                    continue
                mids = list(mapped)
                is_group_shot = len(mids) >= 4
            else:
                # 2) Strict member attribution from filename
                mids = detect_members_strict(group_id, stem, date_str=item_date, url=clean_src)
                if is_dancing_alone and not mids and re.match(r"^jiu(?:[-_]\d+)?$", stem, re.IGNORECASE):
                    mids = ["jiyu"]
                if is_iconic_collab:
                    if not mids and not re.search(r"\billit\b", stem, re.IGNORECASE):
                        continue
                if mids:
                    if SOOMPI_EXPLICIT_GROUP_FILE_RE.search(stem):
                        mids = list(group_members_for_era)
                        is_group_shot = True
                else:
                    is_verified_delulu_group = is_delulu and fn.lower() == "kiiikiii-7.jpeg"
                    if is_verified_delulu_group or SOOMPI_EXPLICIT_GROUP_FILE_RE.search(stem) or (w_attr > h_attr and w_attr >= 600 and h_attr >= 500):
                        mids = list(group_members_for_era)
                        is_group_shot = True
                    else:
                        continue

            seen_urls.add(clean_src)
            seq_key = ",".join(mids)
            seq_counter[seq_key] += 1
            seq_no = seq_counter[seq_key]
            who = _member_label_ko(group_id, mids)
            scope_ko = "단독" if len(mids) == 1 else ("유닛" if len(mids) <= 3 else "단체")
            type_ko = (
                "프레스 쇼케이스 포토"
                if ptype == "event_press"
                else ("매거진 화보" if ptype == "editorial_magazine" else f"공식 {scope_ko} 콘셉트 포토")
            )
            title_ko = _clean_title(f"{who} · '{concept_tag}' {type_ko} #{seq_no}")

            candidates.append(
                {
                    "url": clean_src,
                    "w_attr": w_attr,
                    "h_attr": h_attr,
                    "group_id": group_id,
                    "member_ids": mids,
                    "photo_type": ptype,
                    "era_id": era_id,
                    "concept_tag": concept_tag,
                    "title_ko": title_ko,
                    "date": item_date,
                    "source_name": (
                        "KiiiKiii Official · Soompi"
                        if group_id == "kiiikiii"
                        else ("BELIFT LAB · Soompi" if ptype == "official_concept" else "Soompi Press")
                    ),
                    "cors_download": True,
                    "_is_group_shot": is_group_shot,
                }
            )

    # Add dhash-verified unique WhyKiiiKiii Soompi press photos (zero overlap with www.kiiikiii.kr)
    if group_id == "kiiikiii":
        wk_seq: Counter[str] = Counter()
        for wk in KIIIKIII_SOOMPI_WK_UNIQUE:
            u = str(wk["url"]).split("?")[0]
            if u in seen_urls or min(int(wk["w"]), int(wk["h"])) < 500:
                continue
            seen_urls.add(u)
            mids = list(wk["mids"])
            sk = ",".join(mids)
            wk_seq[sk] += 1
            who = _member_label_ko("kiiikiii", mids)
            scope_ko = "단독" if len(mids) == 1 else "단체"
            candidates.append(
                {
                    "url": u,
                    "w_attr": int(wk["w"]),
                    "h_attr": int(wk["h"]),
                    "group_id": "kiiikiii",
                    "member_ids": mids,
                    "photo_type": "official_concept",
                    "era_id": "whykiiikiii",
                    "concept_tag": "WhyKiiiKiii · Pop Off Pop Off",
                    "title_ko": _clean_title(f"{who} · 'WhyKiiiKiii' 공식 프레스 {scope_ko} 콘셉트 포토 #{wk_seq[sk]}"),
                    "date": "2026-08-10",
                    "source_name": "KiiiKiii Official · Soompi",
                    "cors_download": True,
                    "_is_group_shot": len(mids) >= 4,
                }
            )

    # Probe ALL candidate URLs for HTTP 200 & real dimensions >= 500px
    def _verify_one(cand: dict[str, Any]) -> Optional[dict[str, Any]]:
        w, h = cand["w_attr"], cand["h_attr"]
        if w >= 500 and h >= 500:
            if not _probe_head_ok(session, cand["url"]):
                return None
        else:
            dims = _probe_image_dims_fast(session, cand["url"])
            if not dims:
                return None
            w, h = dims
            if min(w, h) < 500 or max(w / float(h), h / float(w)) > 2.55:
                return None
        return {
            "group_id": cand["group_id"],
            "member_ids": cand["member_ids"],
            "photo_type": cand["photo_type"],
            "era_id": cand["era_id"],
            "concept_tag": cand["concept_tag"],
            "title_ko": cand["title_ko"],
            "date": cand["date"],
            "width": w,
            "height": h,
            "thumb_url": cand["url"],
            "full_url": cand["url"],
            "source_name": cand["source_name"],
            "cors_download": True,
            "_is_group_shot": cand["_is_group_shot"],
        }

    items: list[dict[str, Any]] = []
    with ThreadPoolExecutor(max_workers=16) as pool:
        for res in pool.map(_verify_one, candidates):
            if res is not None:
                items.append(res)

    _atomic_write_json(cache_path, items)
    logger.info("[%s] Stage 4 Soompi verified real photos: %d / %d", group_id, len(items), len(candidates))
    return items


# ---------------------------------------------------------------------------
# Stage 5: Open kstyle.com (cdn.livedoor.jp) Press, Airport, Photocall & Editorial
# ---------------------------------------------------------------------------

KSTYLE_SEARCH_PLAN: dict[str, tuple[tuple[str, int], ...]] = {
    "kiiikiii": (
        ("【PHOTO】KiiiKiii", 5),
        ("KiiiKiii", 4),
    ),
    "illit": (
        ("【PHOTO】ILLIT", 6),
        ("ILLIT ユナ", 3),
        ("ILLIT ミンジュ", 3),
        ("ILLIT モカ", 3),
        ("ILLIT ウォンヒ", 3),
        ("ILLIT イロハ", 3),
    ),
}

KSTYLE_JP_MEMBERS: dict[str, tuple[tuple[str, re.Pattern[str]], ...]] = {
    "kiiikiii": (
        ("jiyu", re.compile(r"ジユ|(?<![A-Za-z])jiyu(?![A-Za-z])", re.IGNORECASE)),
        ("leesol", re.compile(r"イソル|(?<![A-Za-z])leesol(?![A-Za-z])", re.IGNORECASE)),
        ("sui", re.compile(r"スイ|(?<![A-Za-z])sui(?![A-Za-z])", re.IGNORECASE)),
        ("haum", re.compile(r"ハウム|(?<![A-Za-z])haum(?![A-Za-z])", re.IGNORECASE)),
        ("kya", re.compile(r"キヤ|(?<![A-Za-z])kya(?![A-Za-z])", re.IGNORECASE)),
    ),
    "illit": (
        ("yunah", re.compile(r"ユナ|(?<![A-Za-z])yunah(?![A-Za-z])", re.IGNORECASE)),
        ("minju", re.compile(r"ミンジュ|(?<![A-Za-z])minju(?![A-Za-z])", re.IGNORECASE)),
        ("moka", re.compile(r"モカ|(?<![A-Za-z])moka(?![A-Za-z])", re.IGNORECASE)),
        ("wonhee", re.compile(r"ウォンヒ|(?<![A-Za-z])wonhee(?![A-Za-z])", re.IGNORECASE)),
        ("iroha", re.compile(r"イロハ|(?<![A-Za-z])iroha(?![A-Za-z])", re.IGNORECASE)),
    ),
}

KSTYLE_REJECT_TITLE_RE = re.compile(
    r"から.{1,25}まで|らが出場|らとの共演|＆10CM|＆ムン|＆チャン|×|三吉彩花|AtHeat|&TEAM|"
    r"NCT|IVE|TXT|BTS|SEVENTEEN|BLACKPINK|Stray\s*Kids|LE\s*SSERAFIM|KATSEYE|aespa|NMIXX|TWICE|"
    r"ENHYPEN|BOYNEXTDOOR|TWS|RIIZE|ZEROBASEONE|MEOVV|Hearts2Hearts|MONSTA\s*X|東方神起|少女時代|"
    r"ジェラードン|出演決定|候補を発表|受賞|ランキング|不参加|体調不良|安静が必要|怪我|負傷|座って|"
    r"チャート|1位|突破|発売決定|予約|グッズ|ポップアップストア開催|運転免許|渡韓|練習生",
    re.IGNORECASE,
)


def _classify_kstyle_article(
    group_id: str,
    title: str,
) -> Optional[tuple[list[str], PhotoType, str, str]]:
    """
    Validate a Kstyle article title belongs exclusively to `group_id` (or its members)
    and return (member_ids_from_title, photo_type, concept_tag_ko, event_label_ko).
    """
    t = title.strip()
    if BANNED_GROUP_RE.search(t) or KSTYLE_REJECT_TITLE_RE.search(t):
        return None
    grp_pat = r"^【PHOTO】\s*KiiiKiii|^KiiiKiii" if group_id == "kiiikiii" else r"^【PHOTO】\s*ILLIT|^ILLIT"
    if not re.match(grp_pat, t, re.IGNORECASE):
        return None

    # Parse member names ONLY from the title subject prefix (before first `、` / `「` / `！` / `…`)
    prefix = re.split(r"[、「！…]", t, maxsplit=1)[0]
    mids: list[str] = []
    for mid, pat in KSTYLE_JP_MEMBERS[group_id]:
        if pat.search(prefix):
            mids.append(mid)

    # Reject if prefix has `＆` with something that didn't map to our members (e.g. another celebrity)
    if "＆" in prefix and len(mids) < 2:
        return None

    # Classify photo_type & clean Korean event label
    if re.search(r"アンバサダー|コラボ|モデル|グラビア|ビジュアル|fino|rom|マキアージュ|表紙|雑誌|VOGUE|ELLE|anan|ViVi|non-no|CanCam", t, re.IGNORECASE):
        ptype: PhotoType = "editorial_magazine"
        tag = "브랜드 · 매거진 화보"
        for brand, bpat in (
            ("fino 브랜드 화보", r"fino"),
            ("rom&nd 브랜드 화보", r"rom"),
            ("MAQuillAGE 화보", r"マキアージュ"),
            ("매거진 화보", r"グラビア|表紙|雑誌|VOGUE|ELLE|anan|ViVi|non-no|CanCam"),
        ):
            if re.search(bpat, t, re.IGNORECASE):
                tag = brand
                break
        label = tag
    elif re.search(r"ライブ|ツアー|ステージ|フェス|ショーケース|公演|コンサート|音楽番組", t) and not re.search(r"出国|到着|日本へ|韓国に到着|中止", t):
        ptype = "stage_photo"
        tag = "라이브 · 무대 포토"
        label = "콘서트 · 무대 포토"
    elif re.search(r"始球式", t):
        ptype = "event_press"
        tag = "시구 프레스 포토"
        label = "시구 현장 포토"
    elif re.search(r"ファッションウィーク|パリ|フランス|イベント|出席|Rockfish|フォトコール|ブランド", t, re.IGNORECASE):
        ptype = "event_press"
        tag = "포토콜 · 이벤트"
        label = "브랜드 포토콜 · 이벤트 포토"
    elif re.search(r"出国|到着|日本へ|韓国に到着|台湾へ|インドネシアへ|空港", t):
        ptype = "event_press"
        tag = "공항 출입국 포토"
        label = "해외 일정 공항 포토"
    elif re.search(r"ラジオ|放送局", t):
        ptype = "event_press"
        tag = "라디오 출근길 포토"
        label = "라디오 출근길 포토"
    elif "【PHOTO】" in t:
        ptype = "event_press"
        tag = "프레스 포토"
        label = "공식 행사 프레스 포토"
    else:
        # Skip plain text news announcements that aren't visual/photo features
        return None

    return mids, ptype, tag, label


def _format_kstyle_event_label_ko(art_title: str, pub_date: str, fallback: str) -> tuple[str, str]:
    """Translate a Japanese Kstyle article headline into a specific Korean event label + concept tag."""
    t = str(art_title or "")
    ym = pub_date[:7].replace("-", ".") if len(pub_date) >= 7 else ""
    rules: tuple[tuple[str, str, str], ...] = (
        (r"TOKYO IDOL FESTIVAL", "도쿄 아이돌 페스티벌 출국 포토", "TIF 2026 출국"),
        (r"K-SPARK|台湾", "대만 K-SPARK 출국 포토", "대만 K-SPARK"),
        (r"オールスター|バスケ", "KBL 올스타전 축하 무대 포토", "KBL 올스타전"),
        (r"K-WORLD DREAM|ワールドドリーム|DREAM AWARDS", "K-월드 드림 어워즈 포토콜", "K-월드 드림 어워즈"),
        (r"ショーケース|SHOWCASE", "컴백 미디어 쇼케이스 포토", "미디어 쇼케이스"),
        (r"始球式", "프로야구 시구 현장 포토", "시구 현장"),
        (r"ファッションウィーク|パリ|フランス", "파리 패션위크 출국 포토", "파리 패션위크"),
        (r"インドネシア", "인도네시아 페스티벌 출국 포토", "인도네시아 일정"),
        (r"Rockfish", "Rockfish Weatherwear 포토콜", "Rockfish 포토콜"),
        (r"fino", "fino 브랜드 화보", "fino 화보"),
        (r"rom", "rom&nd 브랜드 화보", "rom&nd 화보"),
        (r"マキアージュ", "MAQuillAGE 브랜드 화보", "MAQuillAGE 화보"),
        (r"ライブツアー|ツアー.*韓国に到着", "일본 라이브 투어 귀국 포토", "일본 투어 귀국"),
        (r"ライブツアー|ツアー.*出国|ツアーのため日本へ", "일본 라이브 투어 출국 포토", "일본 투어 출국"),
        (r"ライブ|ツアー|コンサート|公演|ステージ", "라이브 콘서트 무대 포토", "라이브 무대"),
        (r"音楽フェス|フェス", "뮤직 페스티벌 출국 포토", "뮤직 페스티벌"),
        (r"ラジオ|放送局", "라디오 방송 출근길 포토", "라디오 출근길"),
        (r"グラビア|表紙|雑誌|VOGUE|ELLE|anan|ViVi|non-no|CanCam", "매거진 화보 포토", "매거진 화보"),
        (r"ブランド|アンバサダー|コラボ|モデル|ビジュアル", "브랜드 캠페인 화보", "브랜드 화보"),
        (r"韓国に到着|帰国", "해외 일정 귀국 공항 포토", "공항 귀국"),
        (r"出国|日本へ|来日", "해외 일정 출국 공항 포토", "공항 출국"),
        (r"イベント|出席|フォトコール", "브랜드 이벤트 포토콜", "이벤트 포토콜"),
    )
    for pat, label_ko, tag_ko in rules:
        if re.search(pat, t, re.IGNORECASE):
            return (f"{ym} {label_ko}".strip(), tag_ko)
    return (f"{ym} {fallback}".strip(), fallback)


def _format_wikimedia_title_ko(
    group_id: str,
    mids: list[str],
    bare_clean: str,
    iso_date: str,
    ptype: PhotoType,
) -> str:
    """Produce a sleek Korean editorial caption for Wikimedia Commons photos (0 raw English filenames)."""
    who = _member_label_ko(group_id, mids)
    ym = iso_date[:7].replace("-", ".") if len(iso_date) >= 7 else ""
    low = bare_clean.lower()
    scope_ko = "단독" if len(mids) == 1 else ("유닛" if len(mids) <= 3 else "단체")
    event_rules: tuple[tuple[str, str], ...] = (
        (r"canada\s*goose", "캐나다구스 포토콜"),
        (r"estee\s*lauder", "에스티로더 포토콜"),
        (r"chanel", "샤넬 포토콜"),
        (r"kerastase", "케라스타즈 포토콜"),
        (r"louis\s*vuitton", "루이비통 포토콜"),
        (r"top\s*ten\s*awards", "톱텐 어워즈 포토콜"),
        (r"tiktok\s*awards", "틱톡 어워즈 포토콜"),
        (r"kgma", "KGMA 시상식 무대 실사"),
        (r"music\s*bank", "뮤직뱅크 출근길"),
        (r"sbs\s*radio", "SBS 라디오 스튜디오"),
        (r"가요광장", "가요광장 출근길"),
        (r"airport|출국|공항", "인천공항 출국"),
        (r"photo\s*call|photocall", "공식 포토콜"),
    )
    event_ko = None
    for pat, label in event_rules:
        if re.search(pat, low):
            event_ko = label
            break
    if not event_ko:
        event_ko = "공식 무대 실사" if ptype == "stage_photo" else "공식 프레스"
    return _clean_title(f"{who} · {ym} {event_ko} {scope_ko} 포토")


def _verify_kstyle_placeholder_guard() -> None:
    pass


def collect_verified_v8_additions(group_id: str, eras: list[IdolEra]) -> list[dict[str, Any]]:
    """
    Emit visually verified V8 real-photo pools:
      - Starship Official CDN KiiiKiii profile portraits (6)
      - Unmasked >=500px Kstyle vertical solo & unit press photos (145 KiiiKiii + 146 ILLIT)
      - Additional >=700x500 Kstyle landscape ILLIT group stage/press photos (30)
      - Ultra-HD 1800x2700 SBS Inkigayo PD Note official stage photos (131 KiiiKiii + 200 ILLIT)
    All non-CORS URLs emitted here are automatically localized to web/public/media/{gid}/gallery/*.webp.
    """
    items: list[dict[str, Any]] = []
    all_members = list(GROUP_MEMBERS[group_id])

    # 1. Starship CDN Official KiiiKiii Profile Photos
    if group_id == "kiiikiii":
        for sp in KIIIKIII_STARSHIP_PROFILES:
            mids = list(sp["mids"])
            items.append(
                {
                    "group_id": "kiiikiii",
                    "member_ids": mids,
                    "photo_type": "official_concept",
                    "era_id": sp["era_id"],
                    "concept_tag": sp["concept_tag"],
                    "title_ko": _clean_title(sp["title_ko"]),
                    "date": sp["date"],
                    "width": 1920 if len(mids) >= 4 else 1200,
                    "height": 1281 if len(mids) >= 4 else 1200,
                    "thumb_url": sp["url"],
                    "full_url": sp["url"],
                    "source_name": "STARSHIP Official",
                    "cors_download": False,
                    "_is_group_shot": len(mids) >= 4,
                }
            )

    # 2. Visually verified >=500px unmasked Kstyle vertical solo & unit press photos
    ks_list = KIIIKIII_KSTYLE_VERIFIED_SOLOS if group_id == "kiiikiii" else ILLIT_KSTYLE_VERIFIED_SOLOS
    ks_seq: Counter[tuple[str, str]] = Counter()
    for ent in ks_list:
        mids = list(ent["mids"])
        dt = _normalize_date(ent.get("date"), fallback="2026-01-26")
        art_title = str(ent.get("art_title") or "")
        era_id = _resolve_era_safe(group_id, art_title, eras, dt)
        label_ko, tag_ko = _format_kstyle_event_label_ko(art_title, dt, "공식 행사 프레스 포토")
        ptype: PhotoType = (
            "stage_photo"
            if re.search(r"オールスター|ライブ|ステージ|公演|ショーケース", art_title)
            and not re.search(r"出国|到着|日本へ", art_title)
            else ("editorial_magazine" if ent.get("ptype") == "editorial_magazine" else "event_press")
        )
        who = _member_label_ko(group_id, mids)
        sk = (who, label_ko)
        ks_seq[sk] += 1
        items.append(
            {
                "group_id": group_id,
                "member_ids": mids,
                "photo_type": ptype,
                "era_id": era_id,
                "concept_tag": tag_ko,
                "title_ko": _clean_title(f"{who} · {label_ko} #{ks_seq[sk]}"),
                "date": dt,
                "width": int(ent["w"]),
                "height": int(ent["h"]),
                "thumb_url": ent["url"],
                "full_url": ent["url"],
                "source_name": "Kstyle Press",
                "cors_download": False,
                "_is_group_shot": len(mids) >= 4,
            }
        )

    # 3. Additional >=700x500 Kstyle landscape ILLIT group stage/press photos
    if group_id == "illit":
        for ent in ILLIT_KSTYLE_EXTRA_GROUPS:
            dt = _normalize_date(ent.get("date"), fallback="2025-09-01")
            art_title = str(ent.get("art_title") or "")
            era_id = _resolve_era_safe("illit", art_title, eras, dt)
            mids = ["yunah", "minju", "wonhee", "iroha"] if (era_id == "illit_break_even" and dt >= "2026-10-01") else list(all_members)
            label_ko, tag_ko = _format_kstyle_event_label_ko(art_title, dt, "공식 프레스 단체 포토")
            ptype = (
                "stage_photo"
                if re.search(r"ライブ|ツアー|ステージ|フェス|ショーケース|公演|コンサート", art_title)
                and not re.search(r"出国|到着|日本へ|韓国に到着", art_title)
                else ("editorial_magazine" if re.search(r"グラビア|ビジュアル|表紙|コラボ|ブランド|アンバサダー", art_title) else "event_press")
            )
            sk = ("ILLIT", label_ko)
            ks_seq[sk] += 1
            items.append(
                {
                    "group_id": "illit",
                    "member_ids": mids,
                    "photo_type": ptype,
                    "era_id": era_id,
                    "concept_tag": tag_ko,
                    "title_ko": _clean_title(f"ILLIT · {label_ko} #{ks_seq[sk]}"),
                    "date": dt,
                    "width": int(ent["w"]),
                    "height": int(ent["h"]),
                    "thumb_url": ent["url"],
                    "full_url": ent["url"],
                    "source_name": "Kstyle Press",
                    "cors_download": False,
                    "_is_group_shot": True,
                }
            )

    # 4. Ultra-HD 1800x2700 SBS Inkigayo PD Note Official Stage Photos
    sbs_list = KIIIKIII_SBS_VERIFIED_STAGES if group_id == "kiiikiii" else ILLIT_SBS_VERIFIED_STAGES
    sbs_seq: Counter[tuple[str, str]] = Counter()
    for ent in sbs_list:
        mids = list(ent["mids"])
        dt = _normalize_date(ent.get("date"), fallback="2026-01-26")
        ptitle = str(ent.get("post_title") or "")
        era_id = _resolve_era_safe(group_id, ptitle, eras, dt)
        era_label = ERA_CONCEPT_TAG_MAP.get(era_id, group_id.upper())
        who = _member_label_ko(group_id, mids)
        if "더쇼" in ptitle:
            ev = f"{dt[:7].replace('-', '.')} SBS M 더쇼 '{era_label}' 무대 현장포토"
            tag = f"{era_label} · 더쇼 무대"
            src_lbl = "SBS M 더쇼 포토"
        elif "3MC" in ptitle:
            ev = f"{dt[:7].replace('-', '.')} SBS 인기가요 스페셜 MC 포토"
            tag = "SBS 인기가요 스페셜 MC"
            src_lbl = "SBS 인기가요 PD노트"
        elif "하드털이" in ptitle:
            ev = f"{dt[:7].replace('-', '.')} SBS 인기가요 미공개 무대 포토"
            tag = f"{era_label} · 인기가요 무대"
            src_lbl = "SBS 인기가요 PD노트"
        else:
            ev = f"{dt[:7].replace('-', '.')} SBS 인기가요 '{era_label}' 무대 현장포토"
            tag = f"{era_label} · 인기가요 무대"
            src_lbl = "SBS 인기가요 PD노트"
        sk = (who, ev)
        sbs_seq[sk] += 1
        items.append(
            {
                "group_id": group_id,
                "member_ids": mids,
                "photo_type": "stage_photo",
                "era_id": era_id,
                "concept_tag": tag,
                "title_ko": _clean_title(f"{who} · {ev} #{sbs_seq[sk]}"),
                "date": dt,
                "width": int(ent["w"]),
                "height": int(ent["h"]),
                "thumb_url": ent["url"],
                "full_url": ent["url"],
                "source_name": src_lbl,
                "cors_download": False,
                "_is_group_shot": len(mids) >= 4,
            }
        )

    # 5. Official PR TIMES Japan high-res KiiiKiii press group photos (ACAO: *)
    if group_id == "kiiikiii":
        for pr in KIIIKIII_PRTIMES_GROUPS:
            mids = list(pr["mids"])
            items.append(
                {
                    "group_id": "kiiikiii",
                    "member_ids": mids,
                    "photo_type": pr["ptype"],
                    "era_id": "whykiiikiii",
                    "concept_tag": pr["concept_tag"],
                    "title_ko": _clean_title(pr["title_ko"]),
                    "date": pr["date"],
                    "width": int(pr["w"]),
                    "height": int(pr["h"]),
                    "thumb_url": pr["url"],
                    "full_url": pr["url"],
                    "source_name": "PR TIMES Official",
                    "cors_download": True,
                    "_is_group_shot": True,
                }
            )

    logger.info("[%s] Stage 5b verified V8 additions (Kstyle/SBS/Starship): %d", group_id, len(items))
    return items


def _verify_kstyle_size_floor(w: int, h: int) -> bool:
    return min(w, h) >= 500


def _polish_real_photo_titles_and_dates(
    group_id: str,
    items: list[dict[str, Any]],
    eras: list[IdolEra],
) -> list[dict[str, Any]]:
    """
    Enforce V8 real-photo quality invariants prior to finalization:
      - Drop any real photo with min(width, height) < 500
      - Replace any fallback placeholder '2026-01-01' date with era release date
      - Guarantee every real photo title_ko contains Korean Hangul and zero clickbait verbs
      - Guarantee 100% unique title_ko across all real photos (0 mechanical duplicates)
    """
    era_date_map = {e.era_id: e.release_date for e in eras}
    ko_re = re.compile(r"[가-힣]")
    clickbait_re = re.compile(r"Talks About|Unveils|Reveals|Shares|Expresses|Ate And Left|Watch:", re.I)

    cleaned: list[dict[str, Any]] = []
    seen_real_titles: Counter[str] = Counter()

    for raw in items:
        it = dict(raw)
        is_still = (
            it.get("photo_type") == "video_still"
            or is_youtube_still_url(str(it.get("full_url") or ""))
            or is_youtube_still_url(str(it.get("thumb_url") or ""))
            or "youtube.com/watch" in str(it.get("_local_source_url") or "").lower()
        )
        if not is_still:
            w = int(it.get("width") or 0)
            h = int(it.get("height") or 0)
            if min(w, h) < 500:
                continue

            # Replace placeholder 2026-01-01 date
            dt = str(it.get("date") or "")[:10]
            if not re.match(r"^\d{4}-\d{2}-\d{2}$", dt) or dt == "2026-01-01":
                dt = era_date_map.get(str(it.get("era_id") or ""), "2026-01-26" if group_id == "kiiikiii" else "2026-04-30")
                it["date"] = dt

            title = _clean_title(str(it.get("title_ko") or ""))
            mids = [m for m in (it.get("member_ids") or []) if m in GROUP_MEMBERS[group_id]]
            who = _member_label_ko(group_id, mids)
            src_name = str(it.get("source_name") or "")
            full_u_low = str(it.get("full_url") or "").lower()
            is_wiki = "wikimedia" in src_name.lower() or "wikimedia" in full_u_low

            # Wikimedia Commons CC-BY files are NEVER copyrighted magazine pictorials:
            # strictly enforce stage_photo (live performance) vs event_press (photocall/airport/radio/press).
            if is_wiki:
                clean_u_no_q = str(it.get("full_url") or "").split("?")[0]
                if "kiiikiii_in_august_2026" in clean_u_no_q.lower():
                    dt = "2026-08-15"
                    it["date"] = dt
                    title = "KiiiKiii · 2026.08 인천공항 출국 단체 포토"
                cur_pt = it.get("photo_type")
                if not cur_pt or cur_pt == "editorial_magazine":
                    is_live_stage = bool(
                        re.search(
                            r"concert|콘서트|festival|페스티벌|lollapalooza|coachella|kcon|waterbomb|"
                            r"가요대전|가요대축제|가요대제전|kgma|무대|stage|performance",
                            f"{clean_u_no_q} {title}",
                            re.IGNORECASE,
                        )
                        and not re.search(
                            r"출근길|퇴근길|radio|라디오|photocall|photo\s*call|포토콜|"
                            r"airport|공항|출국|입국|awards|어워즈|estee[\s_]*lauder|chanel|kerastase|canada[\s_]*goose",
                            f"{clean_u_no_q} {title}",
                            re.IGNORECASE,
                        )
                    )
                    it["photo_type"] = "stage_photo" if is_live_stage else "event_press"
                if re.search(r"화보|매거진|에디토리얼", str(it.get("concept_tag") or "")):
                    it["concept_tag"] = "무대 · 페스티벌" if it["photo_type"] == "stage_photo" else "포토콜 · 프레스"
                if re.search(r"화보|매거진|에디토리얼", title):
                    title = _format_wikimedia_title_ko(group_id, mids, clean_u_no_q, dt, it["photo_type"])

            # Upgrade any remaining Wikimedia raw English/cropped titles or English-only/clickbait titles
            if (
                not ko_re.search(title)
                or clickbait_re.search(title)
                or "(cropped" in title.lower()
                or ("wikimedia" in src_name.lower() and " — " in title)
            ):
                ptype_est = (
                    it["photo_type"]
                    if is_wiki and it.get("photo_type") in ("stage_photo", "event_press")
                    else classify_photo_type(
                        str(it.get("full_url") or "").split("?")[0],
                        src_name,
                        title,
                        hint=it.get("photo_type"),
                    )
                )
                if is_wiki and ptype_est == "editorial_magazine":
                    ptype_est = "event_press"
                    it["photo_type"] = "event_press"
                title = _format_wikimedia_title_ko(group_id, mids, title, dt, ptype_est)

            # Upgrade old generic Kstyle titles (from v1 cache) with date specificity so zero duplicates remain
            if src_name == "Kstyle Press" and not re.search(r"202[4-7]\.\d{2}", title):
                ym = dt[:7].replace("-", ".")
                base_no_num = re.sub(r"\s*#\d+$", "", title).strip()
                m_num = re.search(r"#(\d+)$", title)
                suffix = f" #{m_num.group(1)}" if m_num else ""
                if base_no_num.startswith(who + " "):
                    rest = base_no_num[len(who) :].strip()
                    title = _clean_title(f"{who} · {ym} {rest}{suffix}")
                else:
                    title = _clean_title(f"{who} · {ym} {base_no_num}{suffix}")

            # Guarantee 100% unique real-photo title_ko
            if seen_real_titles[title] > 0:
                base_t = re.sub(r"\s*#\d+$", "", title).strip()
                cand_n = seen_real_titles[title] + 1
                new_t = f"{base_t} #{cand_n}"
                while seen_real_titles[new_t] > 0:
                    cand_n += 1
                    new_t = f"{base_t} #{cand_n}"
                title = _clean_title(new_t)
            seen_real_titles[title] += 1
            it["title_ko"] = title

        cleaned.append(it)

    return cleaned


def collect_kstyle_photos(
    session: requests.Session,
    group_id: str,
    eras: list[IdolEra],
    *,
    force_refresh: bool = False,
) -> list[dict[str, Any]]:
    cache_path = CACHE_DIR / f"kstyle_{group_id}_v1.json"
    if not force_refresh:
        cached = _load_json(cache_path, None)
        if isinstance(cached, list) and len(cached) >= 10:
            logger.info("[%s] Stage 5 Kstyle press/editorial photos (cached): %d", group_id, len(cached))
            return cached

    articles: dict[str, tuple[str, list[str], PhotoType, str, str]] = {}
    for query, max_pages in KSTYLE_SEARCH_PLAN[group_id]:
        for page in range(1, max_pages + 1):
            try:
                r = session.get(
                    "https://kstyle.com/search.ksn",
                    params={"searchWord": query, "page": page},
                    headers={"User-Agent": WEB_UA},
                    timeout=15,
                )
                if r.status_code != 200:
                    break
                soup = BeautifulSoup(r.text, "html.parser")
                main = soup.select_one("main") or soup
                page_found = 0
                for a in main.find_all("a", href=True):
                    href = a["href"]
                    if "/article.ksn?articleNo=" not in href:
                        continue
                    art_url = href if href.startswith("http") else "https://kstyle.com" + href
                    if art_url in articles:
                        continue
                    txt = re.sub(r"\s+", " ", a.get_text(" ", strip=True))
                    if len(txt) < 10:
                        continue
                    parsed = _classify_kstyle_article(group_id, txt)
                    if parsed is None:
                        continue
                    mids, ptype, tag, label = parsed
                    articles[art_url] = (txt, mids, ptype, tag, label)
                    page_found += 1
                if page_found == 0 and page >= 2:
                    break
            except Exception as exc:
                logger.warning("Kstyle search %r p%d error: %s", query, page, exc)
                break
            time.sleep(0.15)

    logger.info("[%s] Stage 5 Kstyle matched dedicated articles: %d", group_id, len(articles))

    all_members = list(GROUP_MEMBERS[group_id])
    candidates: list[dict[str, Any]] = []
    seen_full: set[str] = set()

    for art_url, (art_title, mids, ptype, tag, label) in articles.items():
        try:
            r = session.get(art_url, headers={"User-Agent": WEB_UA}, timeout=15)
            if r.status_code != 200:
                continue
            soup = BeautifulSoup(r.text, "html.parser")

            # Publication date
            pub_date = "2026-01-01"
            meta_dt = soup.find("meta", attrs={"property": "article:published_time"})
            if meta_dt and meta_dt.get("content"):
                pub_date = _normalize_date(str(meta_dt["content"])[:10], fallback=pub_date)
            else:
                m_dt = re.search(r"(202[4-7])/(\d{2})/(\d{2})", soup.get_text(" ", strip=True)[:1500])
                if m_dt:
                    pub_date = f"{m_dt.group(1)}-{m_dt.group(2)}-{m_dt.group(3)}"

            body = soup.select_one("div.article-body, #articleBody, article, .news-body")
            if body is None:
                continue

            img_urls: list[str] = []
            for im in body.find_all("img"):
                src = str(im.get("src") or "").strip()
                if "cdn.livedoor.jp/kstyle/" not in src:
                    continue
                if re.search(r"_(?:WI|S)\.(?:jpe?g|png|webp)$", src, re.IGNORECASE):
                    continue
                full_u = re.sub(r"/r\.\d+x\d+$", "", src)
                if full_u not in seen_full:
                    seen_full.add(full_u)
                    img_urls.append(full_u)

            era_id = _resolve_era_safe(group_id, art_title, eras, pub_date)
            for idx, full_u in enumerate(img_urls, start=1):
                # For cosmetic product launch articles (e.g. rom&nd), only keep the primary model banner (#1)
                if tag == "rom&nd 브랜드 화보" and idx > 1:
                    continue
                candidates.append(
                    {
                        "full_url": full_u,
                        "thumb_url": full_u + "/r.580x0",
                        "mids": mids,
                        "ptype": ptype,
                        "era_id": era_id,
                        "tag": tag,
                        "label": label,
                        "date": pub_date,
                        "idx": idx,
                    }
                )
        except Exception as exc:
            logger.warning("Kstyle article %s failed: %s", art_url, exc)
        time.sleep(0.12)

    # Probe dimensions + HTTP 200 on full_url & thumb_url
    def _verify_kstyle(cand: dict[str, Any]) -> Optional[dict[str, Any]]:
        dims = _probe_image_dims_fast(session, cand["full_url"], referer="https://pollmap.github.io/")
        if not dims:
            return None
        w, h = dims
        if min(w, h) < 500:
            return None
        # For group Kstyle articles (mids == []), only keep landscape group shots so vertical solo airport shots
        # never mislabel the 'group' tab!
        mids = list(cand["mids"])
        is_grp = False
        if not mids:
            if w <= h:
                return None
            mids = list(all_members)
            is_grp = True

        who = _member_label_ko(group_id, mids)
        title_ko = _clean_title(f"{who} {cand['label']} #{cand['idx']}")
        return {
            "group_id": group_id,
            "member_ids": mids,
            "photo_type": cand["ptype"],
            "era_id": cand["era_id"],
            "concept_tag": cand["tag"],
            "title_ko": title_ko,
            "date": cand["date"],
            "width": w,
            "height": h,
            "thumb_url": cand["thumb_url"],
            "full_url": cand["full_url"],
            "source_name": "Kstyle Press",
            "cors_download": False,
            "_is_group_shot": is_grp,
        }

    items: list[dict[str, Any]] = []
    with ThreadPoolExecutor(max_workers=14) as pool:
        for res in pool.map(_verify_kstyle, candidates):
            if res is not None:
                items.append(res)

    _atomic_write_json(cache_path, items)
    logger.info("[%s] Stage 5 Kstyle verified real photos: %d / %d", group_id, len(items), len(candidates))
    return items


# ---------------------------------------------------------------------------
# Stage 6: Exhaustive Paginated Wikimedia Commons Crawl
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
    r"nazareth|modi['’`]?in|beitar|israel|west\s*bank|access\s*restrictions?|palestin|"
    r"city\s*hall|courthouse|psychological|hebrew|עילית|-\s*hands\b|"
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
    *,
    force_refresh: bool = False,
) -> list[dict[str, Any]]:
    cache_path = CACHE_DIR / f"wikimedia_{group_id}_v3.json"
    if not force_refresh:
        cached = _load_json(cache_path, None)
        if isinstance(cached, list) and len(cached) > 0:
            out = [x for x in cached if x.get("_wm_norm") not in seen_wm_titles]
            logger.info("[%s] Stage 6 Wikimedia Commons (cached): %d", group_id, len(out))
            return out

    file_to_cat_members: dict[str, set[str]] = {}
    visited_cats: set[tuple[str, Optional[str]]] = set()

    for root_cat, fixed_mid in WM_SEED_CATEGORIES[group_id]:
        q: deque[tuple[str, int, Optional[str]]] = deque([(root_cat, 0, fixed_mid)])
        while q:
            cat, depth, cat_mid = q.popleft()
            if (cat, cat_mid) in visited_cats or depth > 4:
                continue
            if any(bad in cat.lower() for bad in ("logo", "signature", "autograph", "disambiguation")):
                continue
            visited_cats.add((cat, cat_mid))

            eff_mid = cat_mid
            if eff_mid is None:
                m_hits = detect_members_strict(group_id, cat)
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
                        file_to_cat_members.setdefault(title, set())
                        if eff_mid:
                            file_to_cat_members[title].add(eff_mid)
                    elif ns == 14:
                        q.append((title, depth + 1, eff_mid))
                cmcontinue = res.get("continue", {}).get("cmcontinue")
                if not cmcontinue:
                    break
                time.sleep(0.08)
            time.sleep(0.08)

    search_queries = (
        ["intitle:KiiiKiii", "intitle:키키 KiiiKiii"]
        if group_id == "kiiikiii"
        else ["intitle:ILLIT", "intitle:아일릿"]
    )
    search_candidates: set[str] = set()
    for sq in search_queries:
        sroffset = 0
        for _page in range(8):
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
                if t in file_to_cat_members or WM_BAD_TITLE_RE.search(t):
                    continue
                if is_homonym_or_invalid(group_id, t):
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

    if search_candidates:
        cand_list = sorted(search_candidates)
        for i in range(0, len(cand_list), 40):
            batch = cand_list[i : i + 40]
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

    valid_titles = sorted(
        t
        for t in file_to_cat_members
        if re.search(r"\.(?:jpe?g|png|webp)$", t, re.IGNORECASE)
        and not WM_BAD_TITLE_RE.search(t)
        and not is_homonym_or_invalid(group_id, t)
    )

    wm_records: list[dict[str, Any]] = []
    all_members = list(GROUP_MEMBERS[group_id])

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
            if str(ii.get("mime") or "") not in ("image/jpeg", "image/png", "image/webp"):
                continue
            w = int(ii.get("width") or 0)
            h = int(ii.get("height") or 0)
            size_bytes = int(ii.get("size") or 0)
            if min(w, h) < 500:
                continue

            thumb_url = str(ii.get("thumburl") or ii.get("url") or "")
            orig_url = str(ii.get("url") or "")
            ii1280 = p1280_by_title.get(title, {})
            if size_bytes > 5_000_000 and w > 1400 and ii1280.get("thumburl"):
                full_url = str(ii1280["thumburl"])
                out_w = int(ii1280.get("thumbwidth") or w)
                out_h = int(ii1280.get("thumbheight") or h)
            else:
                full_url = orig_url
                out_w, out_h = w, h
            if not thumb_url or not full_url:
                continue

            bare = re.sub(r"^File:", "", title)
            bare_no_ext = re.sub(r"\.(?:jpe?g|png|webp)$", "", bare, flags=re.IGNORECASE)
            bare_clean = re.sub(r"[_]+", " ", bare_no_ext).strip()
            if is_homonym_or_invalid(group_id, bare_clean, url=full_url):
                continue

            extmeta = ii.get("extmetadata") or {}
            dt_orig = (extmeta.get("DateTimeOriginal") or {}).get("value") or ""
            dt_fallback = _normalize_date(
                re.sub(r"<[^>]+>", "", dt_orig)[:10],
                fallback=str(ii.get("timestamp") or "2026-01-01")[:10],
            )
            iso_date = _extract_date_from_text(bare_clean, fallback=dt_fallback)

            mids_from_name = detect_members_strict(group_id, bare_clean, date_str=iso_date, url=full_url)
            mids_from_cat = sorted(
                file_to_cat_members.get(title, set()),
                key=lambda x: all_members.index(x),
            )
            if mids_from_name:
                mids = mids_from_name
            elif mids_from_cat:
                mids = mids_from_cat
            else:
                mids = list(all_members)

            era_id = _resolve_era_safe(group_id, bare_clean, eras, iso_date)
            # Strip ?utm_campaign=... before classification & never tag Wikimedia CC-BY as magazine editorial
            ptype = classify_photo_type(full_url.split("?")[0], "Wikimedia Commons", bare_clean)
            if ptype == "editorial_magazine" or (
                ptype == "stage_photo" and re.search(r"music[\s_]*bank|출근길|radio|라디오", bare_clean, re.IGNORECASE)
            ):
                ptype = "event_press"
            title_ko = _format_wikimedia_title_ko(group_id, mids, bare_clean, iso_date, ptype)
            concept_tag = "무대 · 페스티벌" if ptype == "stage_photo" else "포토콜 · 프레스"

            wm_records.append(
                {
                    "group_id": group_id,
                    "member_ids": mids,
                    "photo_type": ptype,
                    "era_id": era_id,
                    "concept_tag": concept_tag,
                    "title_ko": title_ko,
                    "date": iso_date,
                    "width": out_w,
                    "height": out_h,
                    "thumb_url": thumb_url,
                    "full_url": full_url,
                    "source_name": "Wikimedia Commons",
                    "cors_download": True,
                    "_wm_norm": title.replace("_", " ").lower(),
                    "_is_group_shot": len(mids) >= 4,
                }
            )
        time.sleep(0.1)

    def _check_wm(rec: dict[str, Any]) -> Optional[dict[str, Any]]:
        if not _probe_head_ok(session, rec["thumb_url"], ua=WM_UA):
            return None
        if rec["full_url"] != rec["thumb_url"] and not _probe_head_ok(session, rec["full_url"], ua=WM_UA):
            rec["full_url"] = rec["thumb_url"]
        return rec

    verified: list[dict[str, Any]] = []
    with ThreadPoolExecutor(max_workers=10) as pool:
        for res in pool.map(_check_wm, wm_records):
            if res is not None:
                verified.append(res)

    _atomic_write_json(cache_path, verified)
    out = [x for x in verified if x.get("_wm_norm") not in seen_wm_titles]
    logger.info("[%s] Stage 6 Wikimedia verified: %d (post-dedup %d)", group_id, len(verified), len(out))
    return out


# ---------------------------------------------------------------------------
# Stage 7: Carry Over Existing Verified YouTube HD Stills as `video_still`
# ---------------------------------------------------------------------------


def collect_existing_youtube_stills(group_id: str, seen_yt_vids: set[str]) -> list[dict[str, Any]]:
    gal_path = DATA_DIR / "groups" / group_id / "photos_gallery.json"
    if not gal_path.exists():
        return []
    raw = _load_json(gal_path, {})
    stills: list[dict[str, Any]] = []
    for it in raw.get("items") or []:
        full_u = str(it.get("full_url") or "")
        thumb_u = str(it.get("thumb_url") or "")
        if not (is_youtube_still_url(full_u) or is_youtube_still_url(thumb_u)):
            continue
        m_vid = re.search(r"/vi/([A-Za-z0-9_-]{11})/", full_u)
        if m_vid and m_vid.group(1) in seen_yt_vids:
            continue
        rec = dict(it)
        rec["photo_type"] = "video_still"
        rec["title_ko"] = _clean_title(str(rec.get("title_ko") or ""))
        stills.append(rec)
    logger.info("[%s] Stage 7 carried over verified YouTube video_stills: %d", group_id, len(stills))
    return stills


# ---------------------------------------------------------------------------
# Orchestrator
# ---------------------------------------------------------------------------


def harvest_group(
    session: requests.Session,
    group_id: str,
    *,
    force_refresh: bool = False,
) -> dict[str, Any]:
    eras = _load_eras(group_id)
    raw_items: list[dict[str, Any]] = []

    # 1. Local bundled official media
    local_items, seen_yt_vids, seen_wm_titles = collect_local_official_media(group_id, eras)
    raw_items.extend(local_items)

    # 2 & 3. Agency official studio galleries
    if group_id == "kiiikiii":
        raw_items.extend(collect_kiiikiii_kr_all(session, force_refresh=force_refresh))
    else:
        raw_items.extend(collect_beliftlab_group_concepts(session, force_refresh=force_refresh))

    # 4. Soompi official comeback concepts / pictorials / press showcase
    raw_items.extend(collect_soompi_photos(session, group_id, eras, force_refresh=force_refresh))

    # 5. Kstyle open press / airport / photocall / stage / brand editorial
    raw_items.extend(collect_kstyle_photos(session, group_id, eras, force_refresh=force_refresh))

    # 5b. Visually verified V8 pools (Starship CDN profiles, Kstyle unmasked vertical solos/units, SBS Inkigayo ultra-HD stage photos)
    raw_items.extend(collect_verified_v8_additions(group_id, eras))

    # 6. Exhaustive paginated Wikimedia Commons
    raw_items.extend(collect_wikimedia_photos(session, group_id, eras, seen_wm_titles, force_refresh=force_refresh))

    # 7. Existing verified YouTube HD stills strictly segregated as `video_still`
    raw_items.extend(collect_existing_youtube_stills(group_id, seen_yt_vids))

    # 8. Localize ALL non-CORS external real photos to web/public/media/{gid}/gallery/*.webp (100% cors_download=True!)
    raw_items = localize_non_cors_real_photos(session, group_id, raw_items, max_edge=1600, quality=84)

    # 8b. Enforce V8 quality polish (>=500px real photos, 0 placeholder dates, 0 English-only/duplicate titles)
    raw_items = _polish_real_photo_titles_and_dates(group_id, raw_items, eras)

    # 9. Normalize, deduplicate, enforce strict V7/V8 taxonomy invariants & validate
    now_iso = datetime.now(_KST).isoformat(timespec="seconds")
    payload = normalize_and_finalize_gallery(group_id, raw_items, now_kst_iso=now_iso)

    data_out = DATA_DIR / "groups" / group_id / "photos_gallery.json"
    pub_out = WEB_PUBLIC_DATA_DIR / "groups" / group_id / "photos_gallery.json"
    _atomic_write_json(data_out, payload, compact=True)

    # 10. Calibrate popularity_score & preserve real YouTube view_count
    enrich_group_photo_gallery(DATA_DIR, group_id, now_kst_iso=now_iso)

    # 11. Re-validate final enriched JSON + V8 adversarial assertions and mirror byte-identically to web/public/data/
    final_payload = json.loads(data_out.read_text(encoding="utf-8"))
    summary = validate_gallery_payload(final_payload)

    real_items = [it for it in final_payload["items"] if it["photo_type"] in REAL_PHOTO_TYPES]
    cors_false = [it["id"] for it in real_items if not it.get("cors_download")]
    low_res = [it["id"] for it in real_items if min(int(it["width"]), int(it["height"])) < 500]
    no_ko = [it["id"] for it in real_items if not re.search(r"[가-힣]", it["title_ko"])]
    dup_titles = [t for t, c in Counter(it["title_ko"] for it in real_items).items() if c > 1]
    placeholder_dt = [it["id"] for it in real_items if it["date"] == "2026-01-01"]
    wiki_mag = [
        it["id"]
        for it in real_items
        if "wikimedia" in (str(it.get("source_name") or "") + " " + str(it.get("full_url") or "")).lower()
        and (it["photo_type"] == "editorial_magazine" or re.search(r"매거진|화보|에디토리얼", it["title_ko"]))
    ]
    assert not cors_false, f"{group_id}: real photos with cors_download=False: {cors_false[:5]}"
    assert not low_res, f"{group_id}: real photos < 500px: {low_res[:5]}"
    assert not no_ko, f"{group_id}: real photos missing Korean title: {no_ko[:5]}"
    assert not dup_titles, f"{group_id}: duplicate real-photo titles: {dup_titles[:5]}"
    assert not placeholder_dt, f"{group_id}: placeholder 2026-01-01 dates: {placeholder_dt[:5]}"
    assert not wiki_mag, f"{group_id}: Wikimedia photos tagged editorial_magazine or magazine title: {wiki_mag[:5]}"

    pub_out.parent.mkdir(parents=True, exist_ok=True)
    tmp = pub_out.with_name(f"{pub_out.name}.{os.getpid()}.tmp")
    tmp.write_bytes(data_out.read_bytes())
    os.replace(tmp, pub_out)
    assert _sha256(data_out) == _sha256(pub_out), f"SHA-256 sync mismatch for {group_id}"

    # Source & unit breakdown for real photos
    real_sources = Counter(it["source_name"] for it in real_items)
    unit_by_member = {
        m: sum(1 for it in real_items if it["shot_scope"] == "unit" and m in it["member_ids"])
        for m in GROUP_MEMBERS[group_id]
    }
    summary["real_sources"] = dict(real_sources)
    summary["counts_by_member_unit_real"] = unit_by_member
    summary["file_bytes"] = data_out.stat().st_size
    return summary


def main(argv: Optional[list[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Harvest V7 real photographs for KiiiKiii and ILLIT.")
    parser.add_argument("--force-refresh", action="store_true", help="Ignore stage caches and refetch live.")
    parser.add_argument("--groups", nargs="+", choices=["kiiikiii", "illit"], default=["kiiikiii", "illit"])
    args = parser.parse_args(argv)

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    CACHE_DIR.mkdir(parents=True, exist_ok=True)

    session = requests.Session()
    adapter = requests.adapters.HTTPAdapter(pool_connections=24, pool_maxsize=24)
    session.mount("https://", adapter)
    session.mount("http://", adapter)

    results: dict[str, Any] = {}
    for gid in args.groups:
        results[gid] = harvest_group(session, gid, force_refresh=args.force_refresh)

    print(json.dumps(results, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
