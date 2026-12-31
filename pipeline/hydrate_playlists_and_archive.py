"""
V8 YouTube Official Playlist Extractor, 28-Member Broadcast Fancam Expander,
and Full-Archive Metadata Backfill (`published_at`, `view_count`, `duration_sec`).

Caches permanently under `pipeline/.cache/`:
  - `youtube_playlists/{gid}.json`
  - `youtube_fancams/{gid}.json`
  - `youtube_bulk/{gid}.json`
  - `youtube_details/{gid}.json`

Usage:
    python -X utf8 pipeline/hydrate_playlists_and_archive.py
    python -X utf8 pipeline/hydrate_playlists_and_archive.py --groups ive izone
"""

from __future__ import annotations

import argparse
import json
import logging
import os
import re
import sys
import threading
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Optional

import requests
import yt_dlp
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

_REPO_ROOT = str(Path(__file__).resolve().parent.parent)
if _REPO_ROOT not in sys.path:
    sys.path.insert(0, _REPO_ROOT)

from pipeline.models import (
    ACTIVE_GROUP_IDS,
    ALL_OFFICIAL_CHANNEL_IDS,
    BANNED_GROUP_RE,
    OFFICIAL_CHANNEL_REGISTRY,
    YOUTUBE_VIDEO_ID_RE,
    GroupId,
    is_official_channel_for_group,
)
from pipeline.ontology_classifier import is_fancam_title
from pipeline.photo_taxonomy import GROUP_MEMBERS, MEMBER_DISPLAY_KO, MEMBER_PATTERNS

logger = logging.getLogger(__name__)

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
CACHE_ROOT = Path(__file__).resolve().parent / ".cache"
PLAYLIST_CACHE_DIR = CACHE_ROOT / "youtube_playlists"
FANCAM_CACHE_DIR = CACHE_ROOT / "youtube_fancams"
BULK_CACHE_DIR = CACHE_ROOT / "youtube_bulk"
DETAIL_CACHE_DIR = CACHE_ROOT / "youtube_details"
YOUTUBE_CACHE_DIR = CACHE_ROOT / "youtube"

INVALID_TITLE_RE = re.compile(
    r"^\[(?:Private|Deleted|Unavailable)\s+video\]$",
    re.IGNORECASE,
)

_CHANNEL_ID_TO_REG = {e.channel_id: e for e in OFFICIAL_CHANNEL_REGISTRY.values()}
_THREAD_LOCAL = threading.local()

GROUP_STRICT_RE: dict[GroupId, re.Pattern[str]] = {
    "kiiikiii": re.compile(r"kiiikiii|(?<![가-힣])키키(?![가-힣])", re.IGNORECASE),
    "illit": re.compile(r"(?<![A-Za-z])illit(?![A-Za-z])|아일릿", re.IGNORECASE),
    "ive": re.compile(r"(?<![A-Za-z])ive(?![A-Za-z])|아이브", re.IGNORECASE),
    "izone": re.compile(r"iz\*?one|iz[\s_-]?one|아이즈원", re.IGNORECASE),
}

# Cross-era / wrong-group contamination guards for broadcast channel crawls
GROUP_CROSS_REJECT_RE: dict[GroupId, re.Pattern[str]] = {
    "kiiikiii": re.compile(r"dreamcatcher|드림캐처|hearts2hearts|nmixx", re.IGNORECASE),
    "illit": re.compile(r"iz\*?one|아이즈원|소녀시대|girls'?\s*generation", re.IGNORECASE),
    "ive": re.compile(r"iz\*?one|아이즈원|produce\s*48|프로듀스\s*48", re.IGNORECASE),
    "izone": re.compile(
        r"(?<![A-Za-z])ive(?![A-Za-z])|아이브|le\s*sserafim|르세라핌",
        re.IGNORECASE,
    ),
}

# ---------------------------------------------------------------------------
# Canonical Official YouTube Playlist Registry (All 13 Self-Variety Series)
# ---------------------------------------------------------------------------

SERIES_PLAYLIST_SPECS: dict[GroupId, dict[str, dict[str, Any]]] = {
    "kiiikiii": {
        "kiki_pang_pang": {
            "official_playlist_id": "PL3wuLNl0lvxXGGKhicRlah4xxUbV21mDX",
            "playlist_ids": ["PL3wuLNl0lvxXGGKhicRlah4xxUbV21mDX"],
            "channel_id_default": "UCaHwGJXFb28TekZMf7iFg5Q",
            "min_duration_sec": 60,
            "title_filter": r"키키팡팡|kiki\s*pang\s*pang",
        },
        "whykiiikiii_house": {
            "official_playlist_id": "PLCO7I17ZCBwc",
            "playlist_ids": ["PLCO7I17ZCBwc"],
            "channel_id_default": "UCaHwGJXFb28TekZMf7iFg5Q",
            "min_duration_sec": 180,
            "title_filter": r"whykiiikiii\s*house|와이키키\s*하우스|reaction\s+in\s+la|whykiiikiii.*jacket\s+behind",
        },
        "kiiipoiiint": {
            "official_playlist_id": "PL3wuLNl0lvxU3S4GVS4HghRR4qEewBNkc",
            "playlist_ids": ["PL3wuLNl0lvxU3S4GVS4HghRR4qEewBNkc"],
            "channel_id_default": "UCaHwGJXFb28TekZMf7iFg5Q",
            "min_duration_sec": 60,
            "title_filter": r"kiiipoiiint|키포인트|behind",
        },
        "kiiikiii_mystery_club": {
            "official_playlist_id": "PL6NUNGdv0v-ER1JPtJcyl_xDrn-mL3c60",
            "playlist_ids": ["PL6NUNGdv0v-ER1JPtJcyl_xDrn-mL3c60"],
            "channel_id_default": "UCqq-ovGE01ErlXakPihhKDA",
            "min_duration_sec": 30,
            "title_filter": r"mystery\s*club|키미클|키키\s*미스터리\s*클럽",
            "prefer_longform_min_sec": 180,
        },
    },
    "illit": {
        "super_illit": {
            "official_playlist_id": "PLr-TseZWHDKkf9F59CdpvT2Zbj-vCwNQg",
            "playlist_ids": [
                "PLr-TseZWHDKkf9F59CdpvT2Zbj-vCwNQg",
                "PLr-TseZWHDKkW2zufgb85THhTdNO4fxCI",
            ],
            "channel_id_default": "UCEpFoWeCMCo5z3EvWaz6hQQ",
            "min_duration_sec": 120,
            "title_filter": r"super\s*(?:real\s*)?illit|슈퍼\s*아일릿|\bep\.?\s*\d+",
        },
        "ill_like_it": {
            "official_playlist_id": "PLr-TseZWHDKk_ZQVcjKZtuvwmukFCBRVi",
            "playlist_ids": ["PLr-TseZWHDKk_ZQVcjKZtuvwmukFCBRVi"],
            "channel_id_default": "UCEpFoWeCMCo5z3EvWaz6hQQ",
            "min_duration_sec": 90,
            "title_filter": r"i['’]?ll\s*like\s*it",
        },
        "night_of_illit": {
            "official_playlist_id": "PLr-TseZWHDKl0kFGW5RS5W0eWj38Ut1wQ",
            "playlist_ids": ["PLr-TseZWHDKl0kFGW5RS5W0eWj38Ut1wQ"],
            "channel_id_default": "UCEpFoWeCMCo5z3EvWaz6hQQ",
            "min_duration_sec": 60,
            "title_filter": r".*",
        },
    },
    "ive": {
        "123_ive": {
            "official_playlist_id": "PLPhtNKiHTFypb16Xu0dxP8BHOHQ1bdxTa",
            "playlist_ids": ["PLPhtNKiHTFypb16Xu0dxP8BHOHQ1bdxTa"],
            "channel_id_default": "UC-Fnix71vRP64WXeo0ikd0Q",
            "min_duration_sec": 90,
            "title_filter": r"1\s*,\s*2\s*,\s*3\s*ive",
        },
        "ive_log": {
            "official_playlist_id": "PLPhtNKiHTFyojdj9Vh58iGG2NEYxMMx1P",
            "playlist_ids": [
                "PLPhtNKiHTFyojdj9Vh58iGG2NEYxMMx1P",
                "PLPhtNKiHTFypyBh9_rBMQIW77-d0aTikK",
            ],
            "channel_id_default": "UC-Fnix71vRP64WXeo0ikd0Q",
            "min_duration_sec": 90,
            "title_filter": r"ive\s*log|ive\s*off|\blog\b",
        },
        "ive_on": {
            "official_playlist_id": "PLPhtNKiHTFyqlEdNLSkiXm6U6HDyxQOJW",
            "playlist_ids": ["PLPhtNKiHTFyqlEdNLSkiXm6U6HDyxQOJW"],
            "channel_id_default": "UC-Fnix71vRP64WXeo0ikd0Q",
            "min_duration_sec": 90,
            "title_filter": r"ive\s*on|behind",
        },
    },
    "izone": {
        "izone_enozi_cam": {
            "official_playlist_id": "PLU5NFMWc0k7lLHDm5H_WSzm8dlEfB4x9C",
            "playlist_ids": [
                "PLU5NFMWc0k7lLHDm5H_WSzm8dlEfB4x9C",
                "PLU5NFMWc0k7mceu35Uivk9lkDaFHD0i32",
            ],
            "channel_id_default": "UCe_oTYByLWQYCUmgmOMU_xw",
            "min_duration_sec": 60,
            "title_filter": r"enozi\s*cam|에너지\s*캠|에노지",
        },
        "izone_arcade": {
            "official_playlist_id": "PLU5NFMWc0k7moFTeB0pNJe3KbKq00xB3r",
            "playlist_ids": [
                "PLU5NFMWc0k7lnKMx70C_6Sml6t6gdkmXj",
                "PLU5NFMWc0k7moFTeB0pNJe3KbKq00xB3r",
            ],
            "channel_id_default": "UCe_oTYByLWQYCUmgmOMU_xw",
            "min_duration_sec": 60,
            "title_filter": r"arcade|아케이드",
        },
        "izone_chu_m2": {
            "official_playlist_id": "PLQv1U2oSD8oCR8SLuI0cXrjnYU4o107cT",
            "playlist_ids": [
                "PLQv1U2oSD8oDXbprHQmuYKps5uK9O_7RQ",
                "PLQv1U2oSD8oDXlcSTMpdeN6BLuT97TXlZ",
                "PLQv1U2oSD8oCR8SLuI0cXrjnYU4o107cT",
            ],
            "channel_id_default": "UCTQVIXvcHrR9jYoJ6qaBAow",
            "min_duration_sec": 90,
            "title_filter": r"iz\*?one|아이즈원",
            "exclude_fancams": True,
        },
    },
}

SERIES_OFFICIAL_PLAYLIST_BY_ID: dict[str, str] = {
    sid: str(spec["official_playlist_id"])
    for g_specs in SERIES_PLAYLIST_SPECS.values()
    for sid, spec in g_specs.items()
}

# Official broadcast playlists rich in group fancams
OFFICIAL_FANCAM_PLAYLISTS: dict[GroupId, list[tuple[str, str]]] = {
    "kiiikiii": [
        ("PL6NUNGdv0v-ER1JPtJcyl_xDrn-mL3c60", "UCqq-ovGE01ErlXakPihhKDA"),
    ],
    "illit": [],
    "ive": [
        ("PLQv1U2oSD8oDKkSTnPeVP3etbRDmTLhpW", "UCTQVIXvcHrR9jYoJ6qaBAow"),  # 아이브(IVE) on M2
        ("PLooMjMQKCBnUYyrwXmAf1zBfgNWuzlVQ9", "UCEIi7zFR_wE23jFncVtd6-A"),  # IVE | STUDIO CHOOM
        ("PLzJT711y0gzITIH_dmiav7Z-GYsfAqJdM", "UCS_hnpJLQTvBkqALgapi_4g"),  # 아이브 IVE (SBSKPOP)
    ],
    "izone": [
        ("PLQv1U2oSD8oCR8SLuI0cXrjnYU4o107cT", "UCTQVIXvcHrR9jYoJ6qaBAow"),  # 아이즈원(IZ*ONE) on M2
        ("PLooMjMQKCBnWr90gfAezn66Q0VXhOlwii", "UCEIi7zFR_wE23jFncVtd6-A"),  # IZ*ONE | STUDIO CHOOM
        ("PLWDz_A_ER635OtZ9AEA02O-_k-ZtwaZga", "UCe52oeb7Xv_KaJsEzcKXJJg"),  # IZ*ONE FANCAM COMPILATION (MBCkpop)
    ],
}

GROUP_ERA_TRACK_QUERIES: dict[GroupId, tuple[str, ...]] = {
    "kiiikiii": ("I DO ME", "DANCING ALONE", "404", "Pop Off Pop Off"),
    "illit": ("Magnetic", "Cherish", "빌려온 고양이", "NOT CUTE ANYMORE", "It's Me", "체포하겠어"),
    "ive": (
        "ELEVEN",
        "LOVE DIVE",
        "After LIKE",
        "I AM",
        "Kitsch",
        "Baddie",
        "해야",
        "Accendio",
        "REBEL HEART",
        "ATTITUDE",
        "XOXZ",
        "BLACKHOLE",
        "BANG BANG",
        "Looks Can Kill",
    ),
    "izone": (
        "라비앙로즈",
        "비올레타",
        "FIESTA",
        "환상동화",
        "Panorama",
        "하늘 위로",
        "해바라기",
        "Sequence",
    ),
}

MEMBER_EN_SEARCH: dict[str, str] = {
    "jiyu": "JIYU",
    "leesol": "LEESOL",
    "sui": "SUI",
    "haum": "HAUM",
    "kya": "KYA",
    "yunah": "YUNAH",
    "minju": "MINJU",
    "moka": "MOKA",
    "wonhee": "WONHEE",
    "iroha": "IROHA",
    "yujin": "YUJIN",
    "gaeul": "GAEUL",
    "rei": "REI",
    "wonyoung": "WONYOUNG",
    "liz": "LIZ",
    "leeseo": "LEESEO",
    "izone_eunbi": "KWON EUNBI",
    "izone_sakura": "SAKURA",
    "izone_hyewon": "KANG HYEWON",
    "izone_yena": "CHOI YENA",
    "izone_chaeyeon": "LEE CHAEYEON",
    "izone_chaewon": "KIM CHAEWON",
    "izone_minju": "KIM MINJU",
    "izone_nako": "YABUKI NAKO",
    "izone_hitomi": "HONDA HITOMI",
    "izone_yuri": "JO YURI",
    "izone_yujin": "AN YUJIN",
    "izone_wonyoung": "JANG WONYOUNG",
}


def _atomic_write_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f"{path.name}.{os.getpid()}.{threading.get_ident()}.tmp")
    tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    for attempt in range(4):
        try:
            os.replace(tmp, path)
            break
        except PermissionError:
            if attempt == 3:
                raise
            time.sleep(0.05 * (attempt + 1))


def _read_json_dict(path: Path) -> dict[str, Any]:
    if not path.exists():
        return {}
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        return raw if isinstance(raw, dict) else {}
    except (OSError, json.JSONDecodeError):
        return {}


def _safe_int(val: Any) -> Optional[int]:
    if val is None or isinstance(val, bool):
        return None
    try:
        iv = int(val)
        return iv if iv >= 0 else None
    except (TypeError, ValueError):
        return None


def _format_upload_date(raw: Any) -> Optional[str]:
    if not raw:
        return None
    s = str(raw).strip()
    if re.match(r"^\d{4}-\d{2}-\d{2}$", s):
        return s
    if re.match(r"^\d{8}$", s):
        return f"{s[:4]}-{s[4:6]}-{s[6:8]}"
    m = re.match(r"^(\d{4}-\d{2}-\d{2})T", s)
    if m:
        return m.group(1)
    return None


def _yt_flat_extract(
    url: str,
    *,
    playlist_end: int = 300,
    default_channel_id: str = "",
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    ydl_opts = {
        "quiet": True,
        "no_warnings": True,
        "extract_flat": True,
        "skip_download": True,
        "ignoreerrors": True,
        "playlistend": playlist_end,
        "socket_timeout": 15,
        "retries": 2,
        "extractor_retries": 2,
        "js_runtimes": {"node": {}},
        "extractor_args": {"youtube": {"player_client": ["android_vr", "web"]}},
    }
    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(url, download=False)
    except Exception as exc:  # noqa: BLE001
        logger.warning("yt-dlp flat extract failed for %s: %s", url[:80], str(exc)[:140])
        return {}, []
    if not isinstance(info, dict):
        return {}, []

    ch_id = str(info.get("channel_id") or default_channel_id or "").strip()
    ch_name = str(info.get("channel") or info.get("uploader") or "").strip()
    meta = {
        "id": info.get("id"),
        "title": info.get("title"),
        "channel_id": ch_id,
        "channel_name": ch_name,
    }
    out: list[dict[str, Any]] = []
    for ent in info.get("entries") or []:
        if not isinstance(ent, dict):
            continue
        vid = str(ent.get("id") or "").strip()
        title = str(ent.get("title") or "").strip()
        if not YOUTUBE_VIDEO_ID_RE.match(vid) or not title or INVALID_TITLE_RE.match(title):
            continue
        if BANNED_GROUP_RE.search(title):
            continue
        e_cid = str(ent.get("channel_id") or ch_id or "").strip()
        e_cname = str(ent.get("channel") or ent.get("uploader") or ch_name or e_cid).strip()
        reg = _CHANNEL_ID_TO_REG.get(e_cid)
        if reg is not None:
            e_cname = reg.channel_name
        out.append(
            {
                "video_id": vid,
                "title": title,
                "channel_id": e_cid,
                "channel_name": e_cname,
                "published_at": _format_upload_date(ent.get("upload_date")),
                "duration_sec": _safe_int(ent.get("duration")) or 0,
                "view_count": _safe_int(ent.get("view_count")),
                "is_short_tab": "/shorts" in url,
            }
        )
    return meta, out


def _is_valid_group_fancam_candidate(gid: GroupId, item: dict[str, Any]) -> bool:
    cid = str(item.get("channel_id") or "").strip()
    title = str(item.get("title") or "").strip()
    if not cid or cid not in ALL_OFFICIAL_CHANNEL_IDS:
        return False
    if not is_official_channel_for_group(cid, gid):
        return False
    if BANNED_GROUP_RE.search(title):
        return False
    rej = GROUP_CROSS_REJECT_RE.get(gid)
    if rej and rej.search(title):
        return False
    own_cid = OFFICIAL_CHANNEL_REGISTRY[gid].channel_id
    if cid != own_cid and not GROUP_STRICT_RE[gid].search(title):
        return False
    if not is_fancam_title(title):
        return False
    low = title.lower()
    if any(noise in low for noise in ("reaction", "리액션", "비하인드", "behind", "making", "메이킹")):
        return False
    pub = item.get("published_at")
    if isinstance(pub, str) and re.match(r"^\d{4}-\d{2}-\d{2}$", pub):
        if gid == "izone" and pub >= "2021-07-01" and not GROUP_STRICT_RE["izone"].search(title):
            return False
        if gid == "ive" and pub < "2021-11-01":
            return False
    return True


def detect_single_fancam_member_id(gid: GroupId, title: str) -> str:
    """Strict member detector matching refresh_latest._detect_fancam_member + photo_taxonomy patterns."""
    low = title.lower()
    is_full = any(k in title for k in ("풀캠", "Full Cam", "단체", "전체", "원테이크")) or "fullcam" in low
    pats = MEMBER_PATTERNS[gid]
    matched = [mid for mid in GROUP_MEMBERS[gid] if pats[mid].search(title)]
    if is_full:
        return matched[0] if len(matched) == 1 else "all"
    if len(matched) == 1:
        return matched[0]
    if len(matched) > 1:
        # Check which member name appears earliest in the title (usually "[직캠] 아이브 이서 직캠...")
        best_mid = matched[0]
        best_pos = 10**9
        for mid in matched:
            m = pats[mid].search(title)
            if m and m.start() < best_pos:
                best_pos = m.start()
                best_mid = mid
        return best_mid
    return "all"


# ---------------------------------------------------------------------------
# Step 1: Extract Official Playlists & Series Episode Lists
# ---------------------------------------------------------------------------


def hydrate_group_playlists(gid: GroupId) -> dict[str, Any]:
    PLAYLIST_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    BULK_CACHE_DIR.mkdir(parents=True, exist_ok=True)

    own_reg = OFFICIAL_CHANNEL_REGISTRY[gid]
    _, ch_playlists = _yt_flat_extract(
        f"https://www.youtube.com/{own_reg.handle}/playlists",
        playlist_end=80,
        default_channel_id=own_reg.channel_id,
    )

    bulk_path = BULK_CACHE_DIR / f"{gid}.json"
    bulk_raw = _read_json_dict(bulk_path)
    bulk_by_id: dict[str, dict[str, Any]] = {
        str(it["video_id"]): dict(it)
        for it in (bulk_raw.get("items") or [])
        if isinstance(it, dict) and it.get("video_id")
    }

    committed_cat = _read_json_dict(DATA_DIR / "groups" / gid / "catalog.json")
    committed_series_by_id: dict[str, dict[str, Any]] = {
        str(s["series_id"]): s
        for s in (committed_cat.get("self_variety_series") or [])
        if isinstance(s, dict) and s.get("series_id")
    }

    extracted_playlists: dict[str, dict[str, Any]] = {}
    series_map: dict[str, dict[str, Any]] = {}

    for sid, spec in SERIES_PLAYLIST_SPECS[gid].items():
        official_pl_id = str(spec["official_playlist_id"])
        default_cid = str(spec["channel_id_default"])
        min_dur = int(spec.get("min_duration_sec", 60))
        title_pat = re.compile(str(spec["title_filter"]), re.IGNORECASE)
        exclude_fc = bool(spec.get("exclude_fancams", False))
        prefer_long_sec = spec.get("prefer_longform_min_sec")

        combined_entries: list[dict[str, Any]] = []
        seen_vids: set[str] = set()

        for pl_id in spec["playlist_ids"]:
            if pl_id not in extracted_playlists:
                pl_meta, pl_items = _yt_flat_extract(
                    f"https://www.youtube.com/playlist?list={pl_id}",
                    playlist_end=350,
                    default_channel_id=default_cid,
                )
                extracted_playlists[pl_id] = {
                    "playlist_id": pl_id,
                    "title": pl_meta.get("title") or pl_id,
                    "channel_id": pl_meta.get("channel_id") or default_cid,
                    "item_count": len(pl_items),
                    "items": pl_items,
                }
                # Absorb official-channel playlist items into bulk archive pool
                for it in pl_items:
                    cid = it.get("channel_id") or default_cid
                    if cid not in ALL_OFFICIAL_CHANNEL_IDS:
                        continue
                    if not is_official_channel_for_group(cid, gid):
                        continue
                    if cid != own_reg.channel_id and not GROUP_STRICT_RE[gid].search(it["title"]):
                        continue
                    vid = it["video_id"]
                    prev = dict(bulk_by_id.get(vid, {}))
                    for k, v in it.items():
                        if v not in (None, "", 0) or k not in prev:
                            prev[k] = v
                    bulk_by_id[vid] = prev

            for it in extracted_playlists[pl_id]["items"]:
                vid = it["video_id"]
                if vid in seen_vids:
                    continue
                seen_vids.add(vid)
                combined_entries.append(it)

        # Filter to true series episodes
        matched_eps: list[dict[str, Any]] = []
        for it in combined_entries:
            t = it["title"]
            dur = int(it.get("duration_sec") or 0)
            if exclude_fc and is_fancam_title(t):
                continue
            if not title_pat.search(t):
                continue
            if 0 < dur < min_dur:
                continue
            if re.search(r"#\s*shorts\b", t, re.IGNORECASE) and dur <= 70:
                continue
            matched_eps.append(it)

        if prefer_long_sec:
            long_only = [it for it in matched_eps if int(it.get("duration_sec") or 0) >= int(prefer_long_sec)]
            if len(long_only) >= 3:
                matched_eps = long_only

        # Always retain any pre-curated starter / episode video_ids so nothing regresses
        cur_ser = committed_series_by_id.get(sid) or {}
        existing_ep_ids = [
            str(v)
            for v in (cur_ser.get("episode_video_ids") or [])
            if YOUTUBE_VIDEO_ID_RE.match(str(v))
        ]
        starter_vid = str(cur_ser.get("starter_video_id") or "")
        if YOUTUBE_VIDEO_ID_RE.match(starter_vid) and starter_vid not in existing_ep_ids:
            existing_ep_ids.insert(0, starter_vid)

        # Playlists on YouTube often list newest->oldest; reverse playlist order so base order is oldest->newest
        ordered_ids: list[str] = []
        for vid in existing_ep_ids:
            if vid not in ordered_ids:
                ordered_ids.append(vid)
        for it in reversed(matched_eps):
            vid = it["video_id"]
            if vid not in ordered_ids:
                ordered_ids.append(vid)

        series_map[sid] = {
            "series_id": sid,
            "official_playlist_id": official_pl_id,
            "starter_video_id": starter_vid if starter_vid in ordered_ids else (ordered_ids[0] if ordered_ids else ""),
            "episode_video_ids": ordered_ids,
            "episode_count": len(ordered_ids),
        }
        logger.info(
            "[%s] series %s -> playlist=%s episodes=%d",
            gid,
            sid,
            official_pl_id,
            len(ordered_ids),
        )

    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    payload = {
        "group_id": gid,
        "updated_at": now_iso,
        "channel_playlists": ch_playlists,
        "series": series_map,
        "playlists": {
            pl_id: {
                "playlist_id": pl_data["playlist_id"],
                "title": pl_data["title"],
                "channel_id": pl_data["channel_id"],
                "item_count": pl_data["item_count"],
                "video_ids": [x["video_id"] for x in pl_data["items"]],
            }
            for pl_id, pl_data in extracted_playlists.items()
        },
    }
    _atomic_write_json(PLAYLIST_CACHE_DIR / f"{gid}.json", payload)
    _atomic_write_json(
        bulk_path,
        {"group_id": gid, "updated_at": now_iso, "items": list(bulk_by_id.values())},
    )
    return payload


# ---------------------------------------------------------------------------
# Step 2: Expand Official Broadcast Fancams (All 28 Members >= 25..60+)
# ---------------------------------------------------------------------------


def expand_group_fancams(gid: GroupId, *, target_per_member: int = 30) -> dict[str, int]:
    FANCAM_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    BULK_CACHE_DIR.mkdir(parents=True, exist_ok=True)

    fc_path = FANCAM_CACHE_DIR / f"{gid}.json"
    fc_raw = _read_json_dict(fc_path)
    fancam_by_id: dict[str, dict[str, Any]] = {
        str(it["video_id"]): dict(it)
        for it in (fc_raw.get("items") or [])
        if isinstance(it, dict) and it.get("video_id")
    }

    bulk_path = BULK_CACHE_DIR / f"{gid}.json"
    bulk_raw = _read_json_dict(bulk_path)
    bulk_by_id: dict[str, dict[str, Any]] = {
        str(it["video_id"]): dict(it)
        for it in (bulk_raw.get("items") or [])
        if isinstance(it, dict) and it.get("video_id")
    }

    def _ingest_candidates(items: list[dict[str, Any]]) -> int:
        added = 0
        for it in items:
            if not _is_valid_group_fancam_candidate(gid, it):
                continue
            vid = it["video_id"]
            is_new = vid not in fancam_by_id
            prev = dict(fancam_by_id.get(vid, {}))
            for k, v in it.items():
                if v not in (None, "", 0) or k not in prev:
                    prev[k] = v
            fancam_by_id[vid] = prev
            b_prev = dict(bulk_by_id.get(vid, {}))
            for k, v in prev.items():
                if v not in (None, "", 0) or k not in b_prev:
                    b_prev[k] = v
            bulk_by_id[vid] = b_prev
            if is_new:
                added += 1
        return added

    # Pass 0: scan existing bulk cache for any fancams not yet in fancam_by_id
    _ingest_candidates(list(bulk_by_id.values()))

    # Pass 1: crawl official broadcast fancam playlists (M2, STUDIO CHOOM, SBSKPOP, MBCkpop)
    for pl_id, default_cid in OFFICIAL_FANCAM_PLAYLISTS.get(gid, []):
        _, pl_items = _yt_flat_extract(
            f"https://www.youtube.com/playlist?list={pl_id}",
            playlist_end=450,
            default_channel_id=default_cid,
        )
        added = _ingest_candidates(pl_items)
        logger.info("[%s] broadcast playlist %s -> +%d new fancams (pool=%d)", gid, pl_id, added, len(fancam_by_id))

    def _member_counts() -> Counter[str]:
        cnt: Counter[str] = Counter()
        for it in fancam_by_id.values():
            if not _is_valid_group_fancam_candidate(gid, it):
                continue
            mid = detect_single_fancam_member_id(gid, str(it.get("title") or ""))
            cnt[mid] += 1
        return cnt

    ko_group = {"kiiikiii": "키키", "illit": "아일릿", "ive": "아이브", "izone": "아이즈원"}[gid]
    en_group = {"kiiikiii": "KiiiKiii", "illit": "ILLIT", "ive": "IVE", "izone": "IZ*ONE"}[gid]

    # Pass 2: targeted per-member general broadcast fancam queries for any member < target_per_member
    counts = _member_counts()
    for mid in GROUP_MEMBERS[gid]:
        if counts[mid] >= target_per_member:
            continue
        m_ko = MEMBER_DISPLAY_KO[mid]
        m_short_ko = m_ko.split()[-1]  # e.g. "사쿠라", "나코", "히토미"
        m_en = MEMBER_EN_SEARCH[mid]
        queries = [
            f"ytsearch30:{ko_group} {m_ko} 직캠",
            f"ytsearch25:{ko_group} {m_short_ko} 페이스캠",
            f"ytsearch20:{ko_group} {m_short_ko} 입덕직캠",
            f"ytsearch25:{en_group} {m_en} FanCam",
            f"ytsearch20:{ko_group} {m_short_ko} 뮤직뱅크 직캠",
            f"ytsearch20:{ko_group} {m_short_ko} 음악중심 직캠",
            f"ytsearch20:{ko_group} {m_short_ko} 인기가요 직캠",
            f"ytsearch20:{ko_group} {m_short_ko} MPD직캠",
        ]
        for q in queries:
            if _member_counts()[mid] >= target_per_member:
                break
            _, found = _yt_flat_extract(q, playlist_end=30)
            _ingest_candidates(found)

    # Pass 3: per-member x era title track queries if still < target_per_member
    counts = _member_counts()
    for mid in GROUP_MEMBERS[gid]:
        if counts[mid] >= target_per_member:
            continue
        m_short_ko = MEMBER_DISPLAY_KO[mid].split()[-1]
        m_en = MEMBER_EN_SEARCH[mid]
        for track in GROUP_ERA_TRACK_QUERIES[gid]:
            if _member_counts()[mid] >= target_per_member:
                break
            _, found = _yt_flat_extract(
                f"ytsearch15:{ko_group} {m_short_ko} {track} 직캠",
                playlist_end=15,
            )
            _ingest_candidates(found)
            if _member_counts()[mid] < target_per_member:
                _, found2 = _yt_flat_extract(
                    f"ytsearch15:{en_group} {m_en} {track} FanCam",
                    playlist_end=15,
                )
                _ingest_candidates(found2)

    # Purge any invalid entries that may have existed in legacy cache
    clean_fancams = {
        vid: it
        for vid, it in fancam_by_id.items()
        if _is_valid_group_fancam_candidate(gid, it)
    }

    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    _atomic_write_json(
        fc_path,
        {"group_id": gid, "updated_at": now_iso, "items": list(clean_fancams.values())},
    )
    _atomic_write_json(
        bulk_path,
        {"group_id": gid, "updated_at": now_iso, "items": list(bulk_by_id.values())},
    )

    final_counts = Counter(
        detect_single_fancam_member_id(gid, str(it.get("title") or ""))
        for it in clean_fancams.values()
    )
    logger.info("[%s] final fancam pool=%d | per-member=%s", gid, len(clean_fancams), dict(final_counts))
    return dict(final_counts)


# ---------------------------------------------------------------------------
# Step 3: Multi-Threaded Full-Archive Detail Backfill (`published_at` + `view_count`)
# ---------------------------------------------------------------------------

_MONTH_MAP = {
    "jan": 1,
    "feb": 2,
    "mar": 3,
    "apr": 4,
    "may": 5,
    "jun": 6,
    "jul": 7,
    "aug": 8,
    "sep": 9,
    "oct": 10,
    "nov": 11,
    "dec": 12,
}


def _parse_en_date(raw: Optional[str]) -> Optional[str]:
    if not raw:
        return None
    m_iso = re.search(r"(20(?:1[89]|2[0-9])-\d{2}-\d{2})", raw)
    if m_iso:
        return m_iso.group(1)
    m = re.search(r"([A-Za-z]{3})\s+(\d{1,2}),\s*(20(?:1[89]|2[0-9]))", raw)
    if m:
        mo = _MONTH_MAP.get(m.group(1).lower())
        if mo:
            return f"{int(m.group(3)):04d}-{mo:02d}-{int(m.group(2)):02d}"
    return None


def _get_http_session() -> requests.Session:
    sess = getattr(_THREAD_LOCAL, "session", None)
    if sess is None:
        sess = requests.Session()
        retry = Retry(
            total=2,
            backoff_factor=0.5,
            status_forcelist=(429, 500, 502, 503, 504),
            allowed_methods=frozenset(["GET", "POST"]),
        )
        adapter = HTTPAdapter(pool_connections=16, pool_maxsize=16, max_retries=retry)
        sess.mount("https://", adapter)
        sess.headers.update(
            {
                "User-Agent": (
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
                ),
                "Accept-Language": "en-US,en;q=0.9",
            }
        )
        _THREAD_LOCAL.session = sess
    return sess


def fetch_youtube_next_meta(video_id: str) -> tuple[Optional[dict[str, Any]], bool]:
    """
    Lightweight official YouTube `/youtubei/v1/next` lookup returning
    `(meta_dict, hit_rate_limit)` with exact `published_at` and `view_count`.
    Never bypasses 403/CAPTCHAs; backs off cleanly if rate-limited.
    """
    sess = _get_http_session()
    payload = {
        "context": {
            "client": {
                "clientName": "WEB",
                "clientVersion": "2.20250101.00.00",
                "hl": "en",
                "gl": "US",
            }
        },
        "videoId": video_id,
    }
    try:
        resp = sess.post(
            "https://www.youtube.com/youtubei/v1/next?prettyPrint=false",
            json=payload,
            timeout=10,
        )
        if resp.status_code in (429, 403):
            return None, True
        if resp.status_code != 200:
            return None, False
        txt = resp.text

        m_date = (
            re.search(r'"dateText":\{"simpleText":"([^"]+)"\}', txt)
            or re.search(r'"publishDate":\{"simpleText":"([^"]+)"\}', txt)
            or re.search(r'"publishDate":"([^"]+)"', txt)
        )
        pub = _parse_en_date(m_date.group(1)) if m_date else None

        m_vc = re.search(
            r'"viewCount":\{"videoViewCountRenderer":\{"viewCount":\{"simpleText":"([\d,]+)',
            txt,
        ) or re.search(r'"originalViewCount":"(\d+)"', txt)
        vc = int(m_vc.group(1).replace(",", "")) if m_vc else None

        m_cid = re.search(r'"browseEndpoint":\{"browseId":"(UC[A-Za-z0-9_-]{22})"', txt)
        cid = m_cid.group(1) if m_cid else None

        if pub is None and vc is None:
            if '"Video unavailable"' in txt or '"Private video"' in txt or '"This video has been removed"' in txt:
                return {"video_id": video_id, "unavailable": True}, False
            return None, False

        return {
            "video_id": video_id,
            "published_at": pub,
            "view_count": vc,
            "channel_id": cid,
            "verified_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        }, False
    except requests.RequestException:
        return None, False


def _fetch_ytdlp_fallback(video_id: str) -> Optional[dict[str, Any]]:
    ydl_opts = {
        "quiet": True,
        "no_warnings": True,
        "skip_download": True,
        "noplaylist": True,
        "ignore_no_formats_error": True,
        "socket_timeout": 10,
        "retries": 0,
        "extractor_retries": 0,
        "js_runtimes": {"node": {}},
        "extractor_args": {"youtube": {"player_client": ["android_vr", "web"]}},
    }
    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(f"https://www.youtube.com/watch?v={video_id}", download=False)
        if not isinstance(info, dict):
            return None
        return {
            "video_id": video_id,
            "title": str(info.get("title") or "").strip(),
            "channel_id": str(info.get("channel_id") or "").strip(),
            "channel_name": str(info.get("channel") or info.get("uploader") or "").strip(),
            "published_at": _format_upload_date(info.get("upload_date")),
            "duration_sec": _safe_int(info.get("duration")) or 0,
            "view_count": _safe_int(info.get("view_count")),
            "verified_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        }
    except Exception:  # noqa: BLE001
        return None


def backfill_group_archive_details(
    gid: GroupId,
    *,
    max_workers: int = 10,
    checkpoint_every: int = 200,
) -> dict[str, int]:
    DETAIL_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    detail_path = DETAIL_CACHE_DIR / f"{gid}.json"
    detail_map: dict[str, dict[str, Any]] = {
        str(k): dict(v)
        for k, v in _read_json_dict(detail_path).items()
        if isinstance(v, dict)
    }

    bulk_path = BULK_CACHE_DIR / f"{gid}.json"
    bulk_raw = _read_json_dict(bulk_path)
    bulk_by_id: dict[str, dict[str, Any]] = {
        str(it["video_id"]): dict(it)
        for it in (bulk_raw.get("items") or [])
        if isinstance(it, dict) and it.get("video_id")
    }

    fc_path = FANCAM_CACHE_DIR / f"{gid}.json"
    fc_raw = _read_json_dict(fc_path)
    fc_by_id: dict[str, dict[str, Any]] = {
        str(it["video_id"]): dict(it)
        for it in (fc_raw.get("items") or [])
        if isinstance(it, dict) and it.get("video_id")
    }

    yt_cache = _read_json_dict(YOUTUBE_CACHE_DIR / f"{gid}.json")

    # Pre-seed detail_map with any known published_at / view_count from youtube/{gid}.json & committed data
    for vid, yt_row in yt_cache.items():
        if not isinstance(yt_row, dict) or yt_row.get("failed"):
            continue
        pub = _format_upload_date(yt_row.get("published_at"))
        vc = _safe_int(yt_row.get("view_count"))
        dur = _safe_int(yt_row.get("duration_sec"))
        if pub or vc:
            prev = dict(detail_map.get(vid, {"video_id": vid}))
            if pub and not prev.get("published_at"):
                prev["published_at"] = pub
            if vc and vc > (_safe_int(prev.get("view_count")) or 0):
                prev["view_count"] = vc
            if dur and not prev.get("duration_sec"):
                prev["duration_sec"] = dur
            detail_map[vid] = prev

    for fn, list_key in (("archive.json", "items"), ("fancams.json", "items"), ("catalog.json", "videos")):
        committed = _read_json_dict(DATA_DIR / "groups" / gid / fn)
        for row in committed.get(list_key) or []:
            if not isinstance(row, dict) or not row.get("video_id"):
                continue
            vid = str(row["video_id"])
            pub = _format_upload_date(row.get("published_at"))
            vc = _safe_int(row.get("view_count"))
            dur = _safe_int(row.get("duration_sec"))
            if pub or vc:
                prev = dict(detail_map.get(vid, {"video_id": vid}))
                if pub and not prev.get("published_at"):
                    prev["published_at"] = pub
                if vc and vc > (_safe_int(prev.get("view_count")) or 0):
                    prev["view_count"] = vc
                if dur and not prev.get("duration_sec"):
                    prev["duration_sec"] = dur
                detail_map[vid] = prev

    all_ids: list[str] = []
    seen_ids: set[str] = set()
    # Prioritize fancams first (100% must have published_at & view_count > 0), then bulk archive
    for vid in list(fc_by_id.keys()) + list(bulk_by_id.keys()):
        if YOUTUBE_VIDEO_ID_RE.match(vid) and vid not in seen_ids:
            seen_ids.add(vid)
            all_ids.append(vid)

    need_hydrate: list[str] = []
    for vid in all_ids:
        det = detail_map.get(vid) or {}
        if det.get("unavailable"):
            continue
        b_row = bulk_by_id.get(vid) or {}
        f_row = fc_by_id.get(vid) or {}
        has_pub = bool(
            _format_upload_date(det.get("published_at"))
            or _format_upload_date(b_row.get("published_at"))
            or _format_upload_date(f_row.get("published_at"))
        )
        best_vc = max(
            _safe_int(det.get("view_count")) or 0,
            _safe_int(b_row.get("view_count")) or 0,
            _safe_int(f_row.get("view_count")) or 0,
        )
        if not has_pub or best_vc <= 0:
            need_hydrate.append(vid)

    logger.info(
        "[%s] total pool=%d | needing published_at/view_count backfill=%d",
        gid,
        len(all_ids),
        len(need_hydrate),
    )

    hydrated_ok = 0
    unavailable_cnt = 0
    rate_limited = 0

    if need_hydrate:
        # Process in chunks of checkpoint_every so disk cache is continuously checkpointed
        for start in range(0, len(need_hydrate), checkpoint_every):
            chunk = need_hydrate[start : start + checkpoint_every]
            chunk_rl = False
            with ThreadPoolExecutor(max_workers=max(1, max_workers)) as pool:
                futs = {pool.submit(fetch_youtube_next_meta, vid): vid for vid in chunk}
                for fut in as_completed(futs):
                    vid = futs[fut]
                    res, hit_rl = fut.result()
                    if hit_rl:
                        rate_limited += 1
                        chunk_rl = True
                        continue
                    if res is None:
                        continue
                    if res.get("unavailable"):
                        unavailable_cnt += 1
                        detail_map[vid] = res
                        continue
                    prev = dict(detail_map.get(vid, {"video_id": vid}))
                    if res.get("published_at"):
                        prev["published_at"] = res["published_at"]
                    if res.get("view_count") is not None and res["view_count"] >= (_safe_int(prev.get("view_count")) or 0):
                        prev["view_count"] = res["view_count"]
                    if res.get("channel_id") and not prev.get("channel_id"):
                        prev["channel_id"] = res["channel_id"]
                    prev["verified_at"] = res["verified_at"]
                    detail_map[vid] = prev
                    hydrated_ok += 1

            _atomic_write_json(detail_path, detail_map)
            logger.info(
                "[%s] checkpoint %d/%d -> hydrated=%d unavailable=%d rl=%d",
                gid,
                min(start + checkpoint_every, len(need_hydrate)),
                len(need_hydrate),
                hydrated_ok,
                unavailable_cnt,
                rate_limited,
            )
            if chunk_rl:
                logger.warning("[%s] rate limit signal observed; pausing 5s before continuing...", gid)
                time.sleep(5.0)

    # Secondary fallback via yt-dlp for any fancam STILL missing published_at or view_count > 0
    fancams_still_missing = [
        vid
        for vid in fc_by_id
        if not (detail_map.get(vid) or {}).get("unavailable")
        and (
            not (
                _format_upload_date((detail_map.get(vid) or {}).get("published_at"))
                or _format_upload_date(fc_by_id[vid].get("published_at"))
            )
            or max(
                _safe_int((detail_map.get(vid) or {}).get("view_count")) or 0,
                _safe_int(fc_by_id[vid].get("view_count")) or 0,
            )
            <= 0
        )
    ]
    if fancams_still_missing:
        logger.info("[%s] running yt-dlp fallback on %d fancams...", gid, len(fancams_still_missing))
        for vid in fancams_still_missing[:60]:
            fb = _fetch_ytdlp_fallback(vid)
            if fb:
                prev = dict(detail_map.get(vid, {"video_id": vid}))
                for k, v in fb.items():
                    if v not in (None, "", 0):
                        prev[k] = v
                detail_map[vid] = prev
                hydrated_ok += 1
            else:
                detail_map[vid] = {"video_id": vid, "unavailable": True}
                unavailable_cnt += 1
        _atomic_write_json(detail_path, detail_map)

    # Sync hydrated published_at & view_count back into bulk_by_id and fc_by_id (and drop dead/unavailable fancams)
    unavailable_vids = {vid for vid, d in detail_map.items() if d.get("unavailable")}
    for vid in list(bulk_by_id.keys()):
        if vid in unavailable_vids:
            # Keep curated catalog videos untouched; drop dead uncurated bulk scrapes
            if vid not in yt_cache:
                del bulk_by_id[vid]
            continue
        det = detail_map.get(vid)
        if det:
            if det.get("published_at") and not bulk_by_id[vid].get("published_at"):
                bulk_by_id[vid]["published_at"] = det["published_at"]
            d_vc = _safe_int(det.get("view_count"))
            if d_vc is not None and d_vc > (_safe_int(bulk_by_id[vid].get("view_count")) or 0):
                bulk_by_id[vid]["view_count"] = d_vc
            d_dur = _safe_int(det.get("duration_sec"))
            if d_dur and not bulk_by_id[vid].get("duration_sec"):
                bulk_by_id[vid]["duration_sec"] = d_dur

    for vid in list(fc_by_id.keys()):
        if vid in unavailable_vids:
            del fc_by_id[vid]
            continue
        det = detail_map.get(vid)
        if det:
            if det.get("published_at") and not fc_by_id[vid].get("published_at"):
                fc_by_id[vid]["published_at"] = det["published_at"]
            d_vc = _safe_int(det.get("view_count"))
            if d_vc is not None and d_vc > (_safe_int(fc_by_id[vid].get("view_count")) or 0):
                fc_by_id[vid]["view_count"] = d_vc
            d_dur = _safe_int(det.get("duration_sec"))
            if d_dur and not fc_by_id[vid].get("duration_sec"):
                fc_by_id[vid]["duration_sec"] = d_dur
        #Re-verify date boundary on izone/ive fancams once real published_at is hydrated!
        if not _is_valid_group_fancam_candidate(gid, fc_by_id[vid]):
            del fc_by_id[vid]

    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    _atomic_write_json(detail_path, detail_map)
    _atomic_write_json(bulk_path, {"group_id": gid, "updated_at": now_iso, "items": list(bulk_by_id.values())})
    _atomic_write_json(fc_path, {"group_id": gid, "updated_at": now_iso, "items": list(fc_by_id.values())})

    pub_covered = sum(1 for it in bulk_by_id.values() if _format_upload_date(it.get("published_at")))
    vc_covered = sum(1 for it in bulk_by_id.values() if (_safe_int(it.get("view_count")) or 0) > 0)
    total_bulk = max(1, len(bulk_by_id))
    summary = {
        "total_bulk": len(bulk_by_id),
        "total_fancams": len(fc_by_id),
        "hydrated_new": hydrated_ok,
        "unavailable_pruned": unavailable_cnt,
        "rate_limited": rate_limited,
        "pub_covered": pub_covered,
        "pub_pct": round(pub_covered * 100.0 / total_bulk, 2),
        "vc_covered": vc_covered,
        "vc_pct": round(vc_covered * 100.0 / total_bulk, 2),
    }
    logger.info("[%s] backfill summary: %s", gid, summary)
    return summary


def main(argv: Optional[list[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Hydrate V8 official playlists, 28-member fancams, and archive metadata.")
    parser.add_argument("--groups", nargs="+", choices=ACTIVE_GROUP_IDS, default=list(ACTIVE_GROUP_IDS))
    parser.add_argument("--target-fancams", type=int, default=30)
    parser.add_argument("--workers", type=int, default=10)
    parser.add_argument("--skip-playlists", action="store_true")
    parser.add_argument("--skip-fancams", action="store_true")
    parser.add_argument("--skip-backfill", action="store_true")
    args = parser.parse_args(argv)

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")

    from pipeline.refresh_latest import seed_caches_from_committed_data

    seed_caches_from_committed_data()

    report: dict[str, Any] = {}
    for gid in args.groups:
        g_rep: dict[str, Any] = {}
        if not args.skip_playlists:
            pl_res = hydrate_group_playlists(gid)
            g_rep["series"] = {
                k: {"playlist": v["official_playlist_id"], "episodes": v["episode_count"]}
                for k, v in pl_res["series"].items()
            }
        if not args.skip_fancams:
            g_rep["fancams_by_member"] = expand_group_fancams(gid, target_per_member=args.target_fancams)
        if not args.skip_backfill:
            g_rep["backfill"] = backfill_group_archive_details(gid, max_workers=args.workers)
        report[gid] = g_rep

    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
