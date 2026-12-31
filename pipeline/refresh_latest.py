"""
Live YouTube RSS + yt-dlp flat-playlist + official broadcast fancam & view-count refresh pipeline.

Supports all 4 active IdolFlix groups (kiiikiii, illit, ive, izone) cleanly via ACTIVE_GROUP_IDS.
Run live:
    python -X utf8 pipeline/refresh_latest.py
Run offline from disk caches:
    python -X utf8 pipeline/refresh_latest.py --offline
"""

from __future__ import annotations

import argparse
import json
import logging
import os
import random
import re
import sys
import threading
import time
import urllib.request
import xml.etree.ElementTree as ET
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Optional

import yt_dlp

_REPO_ROOT = str(Path(__file__).resolve().parent.parent)
if _REPO_ROOT not in sys.path:
    sys.path.insert(0, _REPO_ROOT)

from pipeline.models import (
    ACTIVE_GROUP_IDS,
    ALL_OFFICIAL_CHANNEL_IDS,
    BANNED_GROUP_RE,
    OFFICIAL_CHANNEL_IDS_BY_GROUP,
    OFFICIAL_CHANNEL_REGISTRY,
    VIDEO_CATEGORY_ORDER,
    YOUTUBE_VIDEO_ID_RE,
    ArchiveVideoItem,
    FancamItem,
    GroupArchive,
    GroupFancams,
    GroupId,
    GroupLiveFeed,
    LiveFeedItem,
    MemberProfile,
    TrendingKeyword,
    VideoCategory,
    is_official_channel_for_group,
)
from pipeline.ontology_classifier import (
    classify_archive_entry,
    classify_program_tag,
    detect_broadcast_show,
    detect_fancam_type,
    extract_song_title_hint,
    is_fancam_title,
)

logger = logging.getLogger(__name__)

CACHE_ROOT = Path(__file__).resolve().parent / ".cache"
YOUTUBE_CACHE_DIR = CACHE_ROOT / "youtube"
BULK_CACHE_DIR = CACHE_ROOT / "youtube_bulk"
RSS_CACHE_DIR = CACHE_ROOT / "youtube_rss"
FANCAM_CACHE_DIR = CACHE_ROOT / "youtube_fancams"
DETAIL_CACHE_DIR = CACHE_ROOT / "youtube_details"
PLAYLIST_CACHE_DIR = CACHE_ROOT / "youtube_playlists"

_LOCK = threading.Lock()
_KST = timezone(timedelta(hours=9))

INVALID_TITLE_RE = re.compile(
    r"^\[(?:Private|Deleted|Unavailable)\s+video\]$",
    re.IGNORECASE,
)

GROUP_FILTER_RE: dict[GroupId, re.Pattern[str]] = {
    "kiiikiii": re.compile(r"kiiikiii|(?<![가-힣])키키", re.IGNORECASE),
    "illit": re.compile(r"\billit\b|아일릿", re.IGNORECASE),
    "ive": re.compile(r"(?<![A-Za-z])ive(?![A-Za-z])|아이브", re.IGNORECASE),
    "izone": re.compile(r"iz\*?one|아이즈원", re.IGNORECASE),
}

PRIMARY_CHANNEL_KEYS: dict[GroupId, list[str]] = {
    "kiiikiii": ["kiiikiii", "starship"],
    "illit": ["illit", "hybe_labels"],
    "ive": ["ive", "starship"],
    "izone": ["izone"],
}

SHARED_BROADCAST_KEYS: tuple[str, ...] = (
    "kbs_kpop",
    "sbs_kpop",
    "mbc_kpop",
    "m2",
    "mnet_kpop",
    "studio_choom",
    "1thek",
    "1thek_originals",
    "dingo_music",
    "its_live",
)

GROUP_SEARCH_LABELS: dict[GroupId, tuple[str, str]] = {
    "kiiikiii": ("KiiiKiii", "키키"),
    "illit": ("ILLIT", "아일릿"),
    "ive": ("IVE", "아이브"),
    "izone": ("IZ*ONE", "아이즈원"),
}

_STOP_TOPIC_WORDS = {
    "official", "video", "music", "mv", "teaser", "ver", "version", "the", "and", "for",
    "with", "you", "new", "live", "stage", "kpop", "fancam", "facecam", "shorts", "full",
    "cam", "4k", "hd", "ep", "episode", "behind", "film", "special", "clip", "performance",
    "직캠", "페이스캠", "입덕직캠", "풀캠", "원테이크", "공식", "무대", "티저", "비하인드", "쇼츠",
    "예고", "영상", "라이브", "안무", "연습", "뮤비", "자체", "예능", "콘서트", "팬미팅", "컴백",
    "키키", "아일릿", "아이브", "아이즈원", "kiiikiii", "illit", "ive", "izone", "sbs", "kbs",
    "mbc", "mnet", "m2", "studio", "choom", "인기가요", "뮤직뱅크", "쇼음악중심", "엠카운트다운",
}

_MEMBER_EXTRA_ALIASES: dict[str, tuple[str, ...]] = {
    "jiyu": ("서지유", "지유", "JIYU", "JI YU", "SEO JIYU"),
    "leesol": ("이수민", "이솔", "LEESOL", "LEE SOL"),
    "sui": ("이수빈", "수이", "SUI"),
    "haum": ("곽하음", "하음", "HAUM", "HA UM"),
    "kya": ("박지우", "키야", "KYA"),
    "yunah": ("노윤아", "윤아", "YUNAH", "YUN AH"),
    "minju": ("박민주", "민주", "MINJU", "MIN JU"),
    "moka": ("사카이 모카", "김모카", "모카", "MOKA"),
    "wonhee": ("이원희", "원희", "WONHEE", "WON HEE"),
    "iroha": ("호카조노 이로하", "이로하", "IROHA"),
    "yujin": ("안유진", "유진", "AN YUJIN", "AHN YUJIN", "YU JIN", "YUJIN"),
    "gaeul": ("김가을", "가을", "GAEUL", "GA EUL"),
    "rei": ("나오이 레이", "레이", "REI"),
    "wonyoung": ("장원영", "원영", "JANG WONYOUNG", "WON YOUNG", "WONYOUNG"),
    "liz": ("김지원", "리즈", "LIZ"),
    "leeseo": ("이현서", "이서", "LEESEO", "LEE SEO"),
    "izone_eunbi": ("권은비", "은비", "KWON EUNBI", "EUN BI", "EUNBI"),
    "izone_sakura": ("미야와키 사쿠라", "미야와키사쿠라", "사쿠라", "MIYAWAKI SAKURA", "SAKURA"),
    "izone_hyewon": ("강혜원", "혜원", "KANG HYEWON", "HYE WON", "HYEWON"),
    "izone_yena": ("최예나", "예나", "CHOI YENA", "YE NA", "YENA"),
    "izone_chaeyeon": ("이채연", "채연", "LEE CHAEYEON", "CHAE YEON", "CHAEYEON"),
    "izone_chaewon": ("김채원", "채원", "KIM CHAEWON", "CHAE WON", "CHAEWON"),
    "izone_minju": ("김민주", "민주", "KIM MINJU", "MIN JU", "MINJU"),
    "izone_nako": ("야부키 나코", "야부키나코", "나코", "YABUKI NAKO", "NAKO"),
    "izone_hitomi": ("혼다 히토미", "혼다히토미", "히토미", "HONDA HITOMI", "HITOMI"),
    "izone_yuri": ("조유리", "유리", "JO YURI", "CHO YURI", "YU RI", "YURI"),
    "izone_yujin": ("안유진", "유진", "AN YUJIN", "AHN YUJIN", "YU JIN", "YUJIN"),
    "izone_wonyoung": ("장원영", "원영", "JANG WONYOUNG", "WON YOUNG", "WONYOUNG"),
}

_GROUP_CROSS_CONTAMINATION_RE: dict[GroupId, re.Pattern[str]] = {
    "kiiikiii": re.compile(r"dreamcatcher|드림캐처|hearts2hearts", re.IGNORECASE),
    "illit": re.compile(r"iz\*?one|아이즈원|girls'?\s*generation|소녀시대", re.IGNORECASE),
    "ive": re.compile(r"iz\*?one|아이즈원|produce\s*48|프로듀스\s*48", re.IGNORECASE),
    "izone": re.compile(r"(?<![A-Za-z])ive(?![A-Za-z])|아이브|le\s*sserafim|르세라핌", re.IGNORECASE),
}

_CHANNEL_ID_TO_REG = {e.channel_id: e for e in OFFICIAL_CHANNEL_REGISTRY.values()}


def _atomic_write_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f"{path.name}.{os.getpid()}.{threading.get_ident()}.tmp")
    tmp.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    os.replace(tmp, path)


def _read_json_dict(path: Path) -> dict[str, Any]:
    if not path.exists():
        return {}
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        return raw if isinstance(raw, dict) else {}
    except (OSError, json.JSONDecodeError):
        return {}


_GROUP_MIN_ACTIVE_YEAR: dict[GroupId, int] = {
    "kiiikiii": 2025,
    "illit": 2023,
    "ive": 2021,
    "izone": 2018,
}


def extract_broadcast_date_from_title(
    title: str,
    gid: GroupId,
    *,
    max_date: Optional[date] = None,
) -> Optional[str]:
    """
    Extract explicit music-show / broadcast date from title_ko (e.g. '260508', '2026.5.14',
    '10/30/26', 'MBC260502방송', '240329', '190404') strictly bounded to valid group years.
    """
    if not title:
        return None
    min_y = _GROUP_MIN_ACTIVE_YEAR.get(gid, 2018)
    cap_date = max_date or datetime.now(timezone.utc).date()
    max_y = cap_date.year

    def _valid(y: int, mo: int, d: int) -> Optional[str]:
        if not (min_y <= y <= max_y and 1 <= mo <= 12 and 1 <= d <= 31):
            return None
        try:
            dt = date(y, mo, d)
        except ValueError:
            return None
        if dt > cap_date:
            return None
        return dt.isoformat()

    # 1. YYYY.M.D / YYYY-M-D / YYYY/M/D (e.g. @MCOUNTDOWN_2026.5.14)
    for m in re.finditer(r"(?<!\d)(20(?:1[89]|2[0-9]))[.\-/](\d{1,2})[.\-/](\d{1,2})(?!\d)", title):
        if res := _valid(int(m.group(1)), int(m.group(2)), int(m.group(3))):
            return res

    # 2. MM/DD/YY (e.g. @Music Bank 10/30/26)
    for m in re.finditer(r"(?<!\d)(\d{1,2})/(\d{1,2})/(1[89]|2[0-9])(?!\d)", title):
        if res := _valid(2000 + int(m.group(3)), int(m.group(1)), int(m.group(2))):
            return res

    # 3. YYYYMMDD (e.g. 20260508)
    for m in re.finditer(r"(?<!\d)(20(?:1[89]|2[0-9]))(\d{2})(\d{2})(?!\d)", title):
        if res := _valid(int(m.group(1)), int(m.group(2)), int(m.group(3))):
            return res

    # 4. MBC/KBS/SBS + YYMMDD + 방송, or delimited YYMMDD (e.g. @MusicBank 260508, 250330, 190404)
    for m in re.finditer(
        r"(?:MBC|KBS|SBS|MNET|@|\s|_|\[|\(|^)(1[89]|2[0-9])(\d{2})(\d{2})(?=$|\D)",
        title,
        re.IGNORECASE,
    ):
        if res := _valid(2000 + int(m.group(1)), int(m.group(2)), int(m.group(3))):
            return res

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


def _safe_int(val: Any) -> Optional[int]:
    if val is None or isinstance(val, bool):
        return None
    try:
        iv = int(val)
        return iv if iv >= 0 else None
    except (TypeError, ValueError):
        return None


# ---------------------------------------------------------------------------
# Clean-Runner Cache Seeding from Committed data/ Tree
# ---------------------------------------------------------------------------


def _infer_thumb_tier(url: str) -> str:
    if "maxresdefault.jpg" in url:
        return "maxres"
    if "sddefault.jpg" in url:
        return "sd"
    return "hq"


def seed_caches_from_committed_data(
    *,
    data_dir: Path | None = None,
    cache_root: Path | None = None,
    probe_cache_path: Path | None = None,
    groups: tuple[GroupId, ...] | list[GroupId] = ACTIVE_GROUP_IDS,
) -> dict[str, int]:
    """
    On a clean CI runner (where pipeline/.cache/ is absent/ignored), backfill missing
    youtube/{gid}.json, youtube_bulk/{gid}.json, youtube_fancams/{gid}.json, and
    thumbnail_probe_cache.json strictly from committed data/groups/{gid}/*.json.
    Existing fresher cache entries are preserved untouched.
    """
    repo_root = Path(__file__).resolve().parent.parent
    src_data = data_dir or (repo_root / "data")
    c_root = cache_root or CACHE_ROOT
    yt_dir = c_root / "youtube"
    bulk_dir = c_root / "youtube_bulk"
    fancam_dir = c_root / "youtube_fancams"
    playlist_dir = c_root / "youtube_playlists"
    p_path = probe_cache_path or (c_root / "thumbnail_probe_cache.json")

    probe_cache = _read_json_dict(p_path)
    seeded_counts = {
        "yt_seeded": 0,
        "bulk_seeded": 0,
        "fancam_seeded": 0,
        "playlist_seeded": 0,
        "probe_seeded": 0,
    }
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    for gid in groups:
        g_dir = src_data / "groups" / gid
        if not g_dir.exists():
            continue

        yt_path = yt_dir / f"{gid}.json"
        yt_cache = _read_json_dict(yt_path)
        yt_dirty = False

        bulk_path = bulk_dir / f"{gid}.json"
        bulk_raw = _read_json_dict(bulk_path)
        bulk_by_id: dict[str, dict[str, Any]] = {
            str(it["video_id"]): dict(it)
            for it in (bulk_raw.get("items") or [])
            if isinstance(it, dict) and it.get("video_id")
        }
        bulk_dirty = False

        fancam_path = fancam_dir / f"{gid}.json"
        fancam_raw = _read_json_dict(fancam_path)
        fancam_by_id: dict[str, dict[str, Any]] = {
            str(it["video_id"]): dict(it)
            for it in (fancam_raw.get("items") or [])
            if isinstance(it, dict) and it.get("video_id")
        }
        fancam_dirty = False

        # 1. Seed curated catalog.json -> youtube/{gid}.json & thumbnail_probe_cache.json
        cat_raw = _read_json_dict(g_dir / "catalog.json")
        for v in cat_raw.get("videos") or []:
            if not isinstance(v, dict) or not v.get("video_id"):
                continue
            vid = str(v["video_id"])
            if vid not in yt_cache or yt_cache[vid].get("failed"):
                dur = _safe_int(v.get("duration_sec")) or 0
                if dur >= 8 and v.get("published_at") and v.get("channel_id"):
                    yt_cache[vid] = {
                        "video_id": vid,
                        "title": str(v.get("title_ko") or vid),
                        "channel_id": str(v["channel_id"]),
                        "channel_name": str(v.get("channel_name") or v["channel_id"]),
                        "published_at": str(v["published_at"]),
                        "duration_sec": dur,
                        "view_count": _safe_int(v.get("view_count")),
                        "live_status": "not_live",
                        "is_short": bool(v.get("category") == "shorts_challenge" or dur <= 65),
                        "webpage_url": f"https://www.youtube.com/watch?v={vid}",
                        "verified_at": now_iso,
                    }
                    yt_dirty = True
                    seeded_counts["yt_seeded"] += 1

            thumb = str(v.get("thumbnail_url") or "")
            hq_thumb = str(v.get("hq_thumbnail_url") or "")
            if thumb and "mqdefault.jpg" not in thumb and (vid not in probe_cache or not probe_cache[vid].get("verified_live")):
                probe_cache[vid] = {
                    "video_id": vid,
                    "tier": _infer_thumb_tier(thumb),
                    "thumbnail_url": thumb,
                    "hq_thumbnail_url": hq_thumb or thumb,
                    "verified_live": True,
                    "failed": False,
                    "probed_at": now_iso,
                }
                seeded_counts["probe_seeded"] += 1

            # Seed youtube_playlists/{gid}.json from committed catalog.self_variety_series on clean CI runners
        pl_path = playlist_dir / f"{gid}.json"
        if not pl_path.exists() and cat_raw.get("self_variety_series"):
            pl_series: dict[str, Any] = {}
            for ser in cat_raw.get("self_variety_series") or []:
                if not isinstance(ser, dict) or not ser.get("series_id"):
                    continue
                sid = str(ser["series_id"])
                ep_ids = [
                    str(x)
                    for x in (ser.get("episode_video_ids") or [])
                    if YOUTUBE_VIDEO_ID_RE.match(str(x))
                ]
                pl_series[sid] = {
                    "series_id": sid,
                    "official_playlist_id": ser.get("official_playlist_id"),
                    "starter_video_id": ser.get("starter_video_id"),
                    "episode_video_ids": ep_ids,
                    "episode_count": len(ep_ids),
                }
            if pl_series:
                _atomic_write_json(
                    pl_path,
                    {"group_id": gid, "updated_at": now_iso, "series": pl_series},
                )
                seeded_counts["playlist_seeded"] += len(pl_series)

        # 2. Seed archive.json -> youtube_bulk/{gid}.json (also preserving committed published_at & view_counts!)
        arc_raw = _read_json_dict(g_dir / "archive.json")
        for it in arc_raw.get("items") or []:
            if not isinstance(it, dict) or not it.get("video_id"):
                continue
            vid = str(it["video_id"])
            vc = _safe_int(it.get("view_count"))
            pub = _format_upload_date(it.get("published_at"))
            if vid not in bulk_by_id:
                bulk_by_id[vid] = {
                    "video_id": vid,
                    "title": str(it.get("title_ko") or vid),
                    "channel_id": str(it.get("channel_id") or ""),
                    "channel_name": str(it.get("channel_name") or ""),
                    "published_at": pub,
                    "duration_sec": _safe_int(it.get("duration_sec")) or 0,
                    "view_count": vc,
                    "is_short_tab": bool(it.get("is_short")),
                }
                bulk_dirty = True
                seeded_counts["bulk_seeded"] += 1
            else:
                if pub and not bulk_by_id[vid].get("published_at"):
                    bulk_by_id[vid]["published_at"] = pub
                    bulk_dirty = True
                if vc is not None and (_safe_int(bulk_by_id[vid].get("view_count")) or 0) < vc:
                    bulk_by_id[vid]["view_count"] = vc
                    bulk_dirty = True

        # 3. Seed fancams.json -> youtube_fancams/{gid}.json (preserving hydrated published_at & view_count)
        fc_raw = _read_json_dict(g_dir / "fancams.json")
        for it in fc_raw.get("items") or []:
            if not isinstance(it, dict) or not it.get("video_id"):
                continue
            vid = str(it["video_id"])
            vc = _safe_int(it.get("view_count"))
            pub = _format_upload_date(it.get("published_at"))
            if vid not in fancam_by_id:
                fancam_by_id[vid] = {
                    "video_id": vid,
                    "title": str(it.get("title_ko") or vid),
                    "channel_id": str(it.get("channel_id") or ""),
                    "channel_name": str(it.get("channel_name") or ""),
                    "published_at": pub,
                    "duration_sec": _safe_int(it.get("duration_sec")) or 0,
                    "view_count": vc,
                }
                fancam_dirty = True
                seeded_counts["fancam_seeded"] += 1
            else:
                if pub and not fancam_by_id[vid].get("published_at"):
                    fancam_by_id[vid]["published_at"] = pub
                    fancam_dirty = True
                if vc is not None and (_safe_int(fancam_by_id[vid].get("view_count")) or 0) < vc:
                    fancam_by_id[vid]["view_count"] = vc
                    fancam_dirty = True

        if yt_dirty:
            _atomic_write_json(yt_path, yt_cache)
        if bulk_dirty:
            _atomic_write_json(bulk_path, {"group_id": gid, "updated_at": now_iso, "items": list(bulk_by_id.values())})
        if fancam_dirty:
            _atomic_write_json(fancam_path, {"group_id": gid, "updated_at": now_iso, "items": list(fancam_by_id.values())})

    if seeded_counts["probe_seeded"] > 0:
        _atomic_write_json(p_path, probe_cache)
    return seeded_counts


# ---------------------------------------------------------------------------
# Tier A: YouTube RSS Atom XML Polling (Exact published_at + view_count)
# ---------------------------------------------------------------------------


def fetch_rss_feed(channel_id: str, timeout: float = 12.0) -> list[dict[str, Any]]:
    url = f"https://www.youtube.com/feeds/videos.xml?channel_id={channel_id}"
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "Mozilla/5.0 (compatible; IdolFlixFeedSync/2.0)"},
    )
    xml_bytes: bytes | None = None
    for attempt in range(2):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                xml_bytes = resp.read()
            break
        except Exception as exc:  # noqa: BLE001
            if attempt == 0:
                time.sleep(0.8)
            else:
                logger.warning("RSS fetch failed for %s: %s", channel_id, exc)
                return []
    if not xml_bytes:
        return []

    try:
        root = ET.fromstring(xml_bytes)
    except ET.ParseError as exc:
        logger.warning("RSS XML parse failed for %s: %s", channel_id, exc)
        return []

    ns = {
        "atom": "http://www.w3.org/2005/Atom",
        "yt": "http://www.youtube.com/xml/schemas/2015",
        "media": "http://search.yahoo.com/mrss/",
    }
    ch_title_el = root.find("atom:title", ns)
    channel_name = (ch_title_el.text or "").strip() if ch_title_el is not None else ""
    reg = _CHANNEL_ID_TO_REG.get(channel_id)
    if reg is not None:
        channel_name = reg.channel_name

    entries: list[dict[str, Any]] = []
    for entry in root.findall("atom:entry", ns):
        vid_el = entry.find("yt:videoId", ns)
        title_el = entry.find("atom:title", ns)
        pub_el = entry.find("atom:published", ns)
        if vid_el is None or title_el is None:
            continue
        vid = (vid_el.text or "").strip()
        title = (title_el.text or "").strip()
        if not YOUTUBE_VIDEO_ID_RE.match(vid) or not title or INVALID_TITLE_RE.match(title):
            continue
        pub_date = _format_upload_date((pub_el.text or "").strip() if pub_el is not None else None)
        view_count: Optional[int] = None
        stats_el = entry.find("media:group/media:community/media:statistics", ns)
        if stats_el is not None and stats_el.attrib.get("views"):
            view_count = _safe_int(stats_el.attrib.get("views"))
        entries.append(
            {
                "video_id": vid,
                "title": title,
                "channel_id": channel_id,
                "channel_name": channel_name or channel_id,
                "published_at": pub_date,
                "view_count": view_count,
                "source": "rss_atom",
            }
        )
    return entries


# ---------------------------------------------------------------------------
# Tier B: yt-dlp Flat Playlist & Bounded Search
# ---------------------------------------------------------------------------


def _yt_flat_extract(url: str, *, playlist_end: int = 50) -> list[dict[str, Any]]:
    ydl_opts = {
        "quiet": True,
        "no_warnings": True,
        "extract_flat": True,
        "skip_download": True,
        "ignoreerrors": True,
        "playlistend": playlist_end,
        "socket_timeout": 12,
        "retries": 1,
        "extractor_retries": 1,
        "js_runtimes": {"node": {}},
        "extractor_args": {"youtube": {"player_client": ["android_vr", "web"]}},
    }
    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(url, download=False)
    except Exception as exc:  # noqa: BLE001
        logger.warning("yt-dlp flat extract failed for %s: %s", url[:80], str(exc)[:140])
        return []
    if not isinstance(info, dict):
        return []
    out: list[dict[str, Any]] = []
    ch_id = str(info.get("channel_id") or "").strip()
    ch_name = str(info.get("channel") or info.get("uploader") or "").strip()
    for ent in info.get("entries") or []:
        if not isinstance(ent, dict):
            continue
        vid = str(ent.get("id") or "").strip()
        title = str(ent.get("title") or "").strip()
        if not YOUTUBE_VIDEO_ID_RE.match(vid) or not title or INVALID_TITLE_RE.match(title):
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
    return out


def _matches_group_text(gid: GroupId, title: str, channel_id: str) -> bool:
    if BANNED_GROUP_RE.search(title):
        return False
    own_cid = OFFICIAL_CHANNEL_REGISTRY[gid].channel_id
    if channel_id == own_cid:
        return True
    cross_rej = _GROUP_CROSS_CONTAMINATION_RE.get(gid)
    if cross_rej is not None and cross_rej.search(title):
        return False
    return bool(GROUP_FILTER_RE[gid].search(title))


def _fetch_single_detail(video_id: str) -> tuple[Optional[dict[str, Any]], bool]:
    """Fail-soft single-video enrichment returning (metadata_dict, hit_rate_limit)."""
    ydl_opts = {
        "quiet": True,
        "no_warnings": True,
        "skip_download": True,
        "ignoreerrors": False,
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
            return None, False
        title = str(info.get("title") or "").strip()
        cid = str(info.get("channel_id") or "").strip()
        pub = _format_upload_date(info.get("upload_date"))
        dur = _safe_int(info.get("duration")) or 0
        vc = _safe_int(info.get("view_count"))
        cname = str(info.get("channel") or info.get("uploader") or cid).strip()
        reg = _CHANNEL_ID_TO_REG.get(cid)
        if reg is not None:
            cname = reg.channel_name
        if not title or INVALID_TITLE_RE.match(title) or BANNED_GROUP_RE.search(title):
            return None, False
        return {
            "video_id": video_id,
            "title": title,
            "channel_id": cid,
            "channel_name": cname,
            "published_at": pub,
            "duration_sec": dur,
            "view_count": vc,
            "verified_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        }, False
    except Exception as exc:  # noqa: BLE001
        msg = str(exc).lower()
        is_429 = "429" in msg or "too many requests" in msg
        return None, is_429


def refresh_live_youtube_caches(
    groups: tuple[GroupId, ...] | list[GroupId] = ACTIVE_GROUP_IDS,
    *,
    max_details_per_group: int = 24,
    skip_details: bool = False,
) -> dict[str, Any]:
    """Poll RSS Atom feeds + flat playlists + fancam searches + bounded details for active groups."""
    RSS_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    FANCAM_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    DETAIL_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    BULK_CACHE_DIR.mkdir(parents=True, exist_ok=True)

    stats: dict[str, Any] = {
        "rss_entries": 0,
        "flat_entries": 0,
        "fancam_search_entries": 0,
        "details_updated": 0,
        "rate_limited": 0,
    }

    # 1. Poll shared broadcast RSS channels once
    shared_rss_by_cid: dict[str, list[dict[str, Any]]] = {}
    for ch_key in SHARED_BROADCAST_KEYS:
        reg = OFFICIAL_CHANNEL_REGISTRY.get(ch_key)
        if reg is None:
            continue
        ents = fetch_rss_feed(reg.channel_id)
        shared_rss_by_cid[reg.channel_id] = ents
        stats["rss_entries"] += len(ents)

    for gid in groups:
        logger.info("Refreshing group [%s]...", gid)
        rss_path = RSS_CACHE_DIR / f"{gid}.json"
        rss_map: dict[str, dict[str, Any]] = dict(_read_json_dict(rss_path).get("items_by_id") or {})

        # Group + agency RSS feeds
        for ch_key in PRIMARY_CHANNEL_KEYS[gid]:
            reg = OFFICIAL_CHANNEL_REGISTRY.get(ch_key)
            if reg is None:
                continue
            ents = fetch_rss_feed(reg.channel_id)
            stats["rss_entries"] += len(ents)
            for ent in ents:
                if _matches_group_text(gid, ent["title"], ent["channel_id"]):
                    rss_map[ent["video_id"]] = ent

        # Shared broadcast RSS feeds filtered to group
        for _cid, ents in shared_rss_by_cid.items():
            for ent in ents:
                if _matches_group_text(gid, ent["title"], ent["channel_id"]):
                    rss_map[ent["video_id"]] = ent

        # 2. Flat playlist (/videos & /shorts) on group's own official channel
        own_reg = OFFICIAL_CHANNEL_REGISTRY[gid]
        flat_items: list[dict[str, Any]] = []
        v_limit = 100 if gid == "izone" else 200
        flat_items.extend(_yt_flat_extract(f"https://www.youtube.com/{own_reg.handle}/videos", playlist_end=v_limit))
        if gid != "izone":
            flat_items.extend(_yt_flat_extract(f"https://www.youtube.com/{own_reg.handle}/shorts", playlist_end=80))
        stats["flat_entries"] += len(flat_items)

        # Merge into bulk cache cleanly
        bulk_path = BULK_CACHE_DIR / f"{gid}.json"
        bulk_raw = _read_json_dict(bulk_path)
        bulk_by_id: dict[str, dict[str, Any]] = {
            str(item["video_id"]): dict(item)
            for item in (bulk_raw.get("items") or [])
            if isinstance(item, dict) and item.get("video_id")
        }
        for item in flat_items:
            vid = item["video_id"]
            if BANNED_GROUP_RE.search(item["title"]):
                continue
            prev = dict(bulk_by_id.get(vid, {}))
            prev.update({k: v for k, v in item.items() if v not in (None, "", 0) or k not in prev})
            if not prev.get("channel_id"):
                prev["channel_id"] = own_reg.channel_id
                prev["channel_name"] = own_reg.channel_name
            bulk_by_id[vid] = prev

        for vid, ent in rss_map.items():
            prev = dict(bulk_by_id.get(vid, {}))
            prev.update({k: v for k, v in ent.items() if v is not None})
            bulk_by_id[vid] = prev

        # 3. Official broadcast fancam searches
        fancam_path = FANCAM_CACHE_DIR / f"{gid}.json"
        fancam_raw = _read_json_dict(fancam_path)
        fancam_by_id: dict[str, dict[str, Any]] = {
            str(item["video_id"]): dict(item)
            for item in (fancam_raw.get("items") or [])
            if isinstance(item, dict) and item.get("video_id")
        }

        en_name, ko_name = GROUP_SEARCH_LABELS[gid]
        search_queries = [
            f"ytsearch20:{ko_name} 직캠",
            f"ytsearch20:{ko_name} 페이스캠",
            f"ytsearch20:{ko_name} 입덕직캠",
        ]
        if gid != "izone":
            search_queries.append(f"ytsearch20:{en_name} 2026 직캠")
            search_queries.append(f"ytsearch15:{ko_name} 원테이크 풀캠")
        else:
            search_queries.append(f"ytsearch20:{en_name} 아이즈원 직캠")

        # Ensure every member of the group has >= 20 official broadcast fancam hits
        group_member_ids: dict[GroupId, tuple[tuple[str, str], ...]] = {
            "kiiikiii": (("jiyu", "지유"), ("leesol", "이솔"), ("sui", "수이"), ("haum", "하음"), ("kya", "키야")),
            "illit": (("yunah", "윤아"), ("minju", "민주"), ("moka", "모카"), ("wonhee", "원희"), ("iroha", "이로하")),
            "ive": (("yujin", "안유진"), ("gaeul", "가을"), ("rei", "레이"), ("wonyoung", "장원영"), ("liz", "리즈"), ("leeseo", "이서")),
            "izone": (
                ("izone_eunbi", "권은비"), ("izone_sakura", "사쿠라"), ("izone_hyewon", "강혜원"),
                ("izone_yena", "최예나"), ("izone_chaeyeon", "이채연"), ("izone_chaewon", "김채원"),
                ("izone_minju", "김민주"), ("izone_nako", "나코"), ("izone_hitomi", "히토미"),
                ("izone_yuri", "조유리"), ("izone_yujin", "안유진"), ("izone_wonyoung", "장원영"),
            ),
        }
        member_search_queries: list[str] = []
        for mid, m_ko in group_member_ids[gid]:
            aliases = _MEMBER_EXTRA_ALIASES.get(mid, (m_ko,))
            cnt = sum(
                1
                for fc in fancam_by_id.values()
                if any(a.lower() in str(fc.get("title") or "").lower() for a in aliases)
            )
            if cnt < 20:
                member_search_queries.append(f"ytsearch25:{ko_name} {m_ko} 직캠")
                member_search_queries.append(f"ytsearch20:{ko_name} {m_ko} 페이스캠")

        for q in search_queries + member_search_queries:
            found = _yt_flat_extract(q, playlist_end=20)
            stats["fancam_search_entries"] += len(found)
            for item in found:
                cid = item.get("channel_id", "")
                title = item.get("title", "")
                if cid not in ALL_OFFICIAL_CHANNEL_IDS:
                    continue
                if not _matches_group_text(gid, title, cid):
                    continue
                if not is_fancam_title(title):
                    continue
                vid = item["video_id"]
                prev = dict(fancam_by_id.get(vid, {}))
                prev.update({k: v for k, v in item.items() if v not in (None, "", 0) or k not in prev})
                fancam_by_id[vid] = prev
                bulk_by_id[vid] = {**bulk_by_id.get(vid, {}), **prev}

        # 4. Bounded fail-soft detail enrichment (newest RSS + fancams + top curated MVs missing views)
        detail_path = DETAIL_CACHE_DIR / f"{gid}.json"
        detail_map: dict[str, dict[str, Any]] = {
            str(k): dict(v)
            for k, v in _read_json_dict(detail_path).items()
            if isinstance(v, dict)
        }

        if not skip_details and max_details_per_group > 0:
            priority_ids: list[str] = []
            # Priority 1: RSS entries missing duration_sec or view_count
            for ent in sorted(rss_map.values(), key=lambda x: str(x.get("published_at") or ""), reverse=True):
                vid = ent["video_id"]
                d = detail_map.get(vid)
                if d is None or d.get("view_count") is None or not d.get("published_at"):
                    priority_ids.append(vid)
            # Priority 2: Curated catalog.json videos & youtube/{gid}.json entries missing view_count
            cat_committed = _read_json_dict(Path(__file__).resolve().parent.parent / "data" / "groups" / gid / "catalog.json")
            for cv in cat_committed.get("videos") or []:
                if not isinstance(cv, dict) or not cv.get("video_id"):
                    continue
                vid = str(cv["video_id"])
                d = detail_map.get(vid)
                b_vc = _safe_int((bulk_by_id.get(vid) or {}).get("view_count"))
                if (d is None or d.get("view_count") is None) and b_vc is None and vid not in priority_ids:
                    priority_ids.append(vid)
            yt_cached = _read_json_dict(YOUTUBE_CACHE_DIR / f"{gid}.json")
            for vid, yt_ent in yt_cached.items():
                if not isinstance(yt_ent, dict) or yt_ent.get("failed"):
                    continue
                t_low = str(yt_ent.get("title") or "").lower()
                if any(k in t_low for k in ("mv", "m/v", "music video", "official video", "안무")) or yt_ent.get("view_count") is None:
                    d = detail_map.get(vid)
                    if (d is None or d.get("view_count") is None) and vid not in priority_ids:
                        priority_ids.append(vid)
            # Priority 3: Flat uploads & fancams missing published_at or view_count
            for src_list in (flat_items, list(fancam_by_id.values())):
                for ent in src_list:
                    vid = ent["video_id"]
                    d = detail_map.get(vid)
                    if (d is None or not d.get("published_at") or d.get("view_count") is None) and vid not in priority_ids:
                        priority_ids.append(vid)

            targets = priority_ids[:max_details_per_group]
            if targets:
                rate_limited_hit = False
                with ThreadPoolExecutor(max_workers=2) as pool:
                    futures = {pool.submit(_fetch_single_detail, vid): vid for vid in targets}
                    for fut in as_completed(futures):
                        vid = futures[fut]
                        res, is_429 = fut.result()
                        if is_429:
                            stats["rate_limited"] += 1
                            rate_limited_hit = True
                            continue
                        if res is not None:
                            detail_map[vid] = res
                            stats["details_updated"] += 1
                            if vid in bulk_by_id:
                                bulk_by_id[vid].update({k: v for k, v in res.items() if v is not None})
                            if vid in fancam_by_id:
                                fancam_by_id[vid].update({k: v for k, v in res.items() if v is not None})
                    if rate_limited_hit:
                        logger.warning("%s: hit YouTube HTTP 429 during detail enrichment (fail-soft preserved caches)", gid)

        # Persist updated caches cleanly
        _atomic_write_json(
            rss_path,
            {"group_id": gid, "updated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "items_by_id": rss_map},
        )
        _atomic_write_json(
            fancam_path,
            {"group_id": gid, "updated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "items": list(fancam_by_id.values())},
        )
        _atomic_write_json(detail_path, detail_map)
        _atomic_write_json(
            bulk_path,
            {"group_id": gid, "updated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "items": list(bulk_by_id.values())},
        )

    return stats


# ---------------------------------------------------------------------------
# Deterministic Normalization: Archive + Fancams + Live Feed
# ---------------------------------------------------------------------------


def _load_merged_raw_pool(gid: GroupId, curated_videos: list[Any]) -> dict[str, dict[str, Any]]:
    """Merge youtube_bulk, youtube_fancams, youtube_rss, youtube_details, youtube/{gid}.json, and curated catalog."""
    pool: dict[str, dict[str, Any]] = {}

    def _merge(vid: str, row: dict[str, Any]) -> None:
        if not YOUTUBE_VIDEO_ID_RE.match(vid):
            return
        title = str(row.get("title") or row.get("title_ko") or "").strip()
        if not title or INVALID_TITLE_RE.match(title) or BANNED_GROUP_RE.search(title):
            return
        cid = str(row.get("channel_id") or "").strip()
        if not cid or len(cid) < 5:
            return
        if cid not in ALL_OFFICIAL_CHANNEL_IDS:
            return
        if not is_official_channel_for_group(cid, gid):
            return
        own_cid = OFFICIAL_CHANNEL_REGISTRY[gid].channel_id
        if cid != own_cid and not _matches_group_text(gid, title, cid):
            return
        if row.get("unavailable"):
            return
        prev = pool.get(vid, {"video_id": vid})
        merged = dict(prev)
        merged["title"] = title or merged.get("title", "")
        merged["channel_id"] = cid
        reg = _CHANNEL_ID_TO_REG.get(cid)
        merged["channel_name"] = (
            reg.channel_name if reg is not None else str(row.get("channel_name") or merged.get("channel_name") or cid).strip()
        )
        pub = _format_upload_date(row.get("published_at") or row.get("upload_date"))
        if pub:
            merged["published_at"] = pub
        dur = _safe_int(row.get("duration_sec") or row.get("duration"))
        if dur and dur > 0:
            merged["duration_sec"] = dur
        elif "duration_sec" not in merged:
            merged["duration_sec"] = 0
        vc = _safe_int(row.get("view_count"))
        if vc is not None:
            prev_vc = _safe_int(merged.get("view_count"))
            if prev_vc is None or vc > prev_vc:
                merged["view_count"] = vc
        if row.get("is_short_tab") or row.get("is_short"):
            merged["is_short_tab"] = True
        if row.get("era_id"):
            merged["era_id"] = row["era_id"]
        if row.get("category"):
            merged["curated_category"] = row["category"]
        if row.get("featured_members"):
            merged["curated_members"] = list(row["featured_members"])
        if row.get("tags"):
            merged["curated_tags"] = list(row["tags"])
        pool[vid] = merged

    # 1. Bulk cache
    bulk_raw = _read_json_dict(CACHE_ROOT / "youtube_bulk" / f"{gid}.json")
    for item in bulk_raw.get("items") or []:
        if isinstance(item, dict) and item.get("video_id"):
            _merge(str(item["video_id"]), item)

    # 2. Verified youtube/{gid}.json cache
    yt_raw = _read_json_dict(CACHE_ROOT / "youtube" / f"{gid}.json")
    for vid, item in yt_raw.items():
        if isinstance(item, dict) and not item.get("failed"):
            _merge(str(vid), item)

    # 3. Fancams cache
    fc_raw = _read_json_dict(CACHE_ROOT / "youtube_fancams" / f"{gid}.json")
    for item in fc_raw.get("items") or []:
        if isinstance(item, dict) and item.get("video_id"):
            _merge(str(item["video_id"]), item)

    # 4. RSS cache (fresh dates & view counts)
    rss_raw = _read_json_dict(CACHE_ROOT / "youtube_rss" / f"{gid}.json")
    for vid, item in (rss_raw.get("items_by_id") or {}).items():
        if isinstance(item, dict):
            _merge(str(vid), item)

    # 5. Detail cache (highest accuracy single-video view_count & duration)
    det_raw = _read_json_dict(CACHE_ROOT / "youtube_details" / f"{gid}.json")
    for vid, item in det_raw.items():
        if isinstance(item, dict):
            _merge(str(vid), item)

    # 6. Curated videos from GroupCatalog
    for v in curated_videos:
        _merge(
            v.video_id,
            {
                "video_id": v.video_id,
                "title": v.title_ko,
                "channel_id": v.channel_id,
                "channel_name": v.channel_name,
                "published_at": v.published_at,
                "duration_sec": v.duration_sec,
                "view_count": v.view_count,
                "is_short": v.category == "shorts",
                "era_id": v.era_id,
                "category": v.category,
                "featured_members": v.featured_members,
                "tags": v.tags,
            },
        )

    return pool


def _detect_fancam_member(title: str, members: list[MemberProfile]) -> tuple[str, str]:
    """Return (member_id, member_name_ko) or ('all', '전체') for multi/fullcam stages."""
    from pipeline.photo_taxonomy import MEMBER_PATTERNS

    low = title.lower()
    is_full = any(k in title for k in ("풀캠", "Full Cam", "단체", "전체", "원테이크")) or "fullcam" in low

    resolved_gid: Optional[str] = None
    if members:
        first_mid = members[0].member_id
        if first_mid.startswith("izone_"):
            resolved_gid = "izone"
        elif first_mid in ("jiyu", "leesol", "sui", "haum", "kya"):
            resolved_gid = "kiiikiii"
        elif first_mid in ("yunah", "minju", "moka", "wonhee", "iroha"):
            resolved_gid = "illit"
        elif first_mid in ("yujin", "gaeul", "rei", "wonyoung", "liz", "leeseo"):
            resolved_gid = "ive"

    if resolved_gid and resolved_gid in MEMBER_PATTERNS:
        pats = MEMBER_PATTERNS[resolved_gid]
        matched = [m for m in members if pats.get(m.member_id) and pats[m.member_id].search(title)]
        if is_full:
            if len(matched) == 1:
                return matched[0].member_id, matched[0].name_ko
            return "all", "전체"
        if len(matched) == 1:
            return matched[0].member_id, matched[0].name_ko
        if len(matched) > 1:
            best_m = matched[0]
            best_pos = 10**9
            for m in matched:
                hit = pats[m.member_id].search(title)
                if hit and hit.start() < best_pos:
                    best_pos = hit.start()
                    best_m = m
            return best_m.member_id, best_m.name_ko

    if is_full:
        matched_fb: list[MemberProfile] = []
        for m in members:
            aliases = _MEMBER_EXTRA_ALIASES.get(m.member_id, (m.name_ko, m.name_en))
            if any(a.lower() in low for a in aliases):
                matched_fb.append(m)
        if len(matched_fb) != 1:
            return "all", "전체"
        return matched_fb[0].member_id, matched_fb[0].name_ko

    # Single member fancam match (prefer longest alias first)
    alias_pairs: list[tuple[str, MemberProfile]] = []
    for m in members:
        aliases = _MEMBER_EXTRA_ALIASES.get(m.member_id, (m.name_ko, m.name_en))
        for a in aliases:
            alias_pairs.append((a, m))
    alias_pairs.sort(key=lambda pair: len(pair[0]), reverse=True)
    for alias, member in alias_pairs:
        if len(alias) <= 3 and alias.isascii():
            if re.search(rf"(?<![A-Za-z]){re.escape(alias)}(?![A-Za-z])", title, re.IGNORECASE):
                return member.member_id, member.name_ko
        elif alias.lower() in low:
            return member.member_id, member.name_ko
    return "all", "전체"


def build_group_archive_fancams_live(
    *,
    meta: Any,
    curated_videos: list[Any],
    eras: list[Any],
    now_iso: str,
) -> tuple[GroupArchive, GroupFancams, GroupLiveFeed]:
    gid: GroupId = meta.group_id
    pool = _load_merged_raw_pool(gid, curated_videos)
    today = datetime.now(timezone.utc).date()

    archive_items: list[ArchiveVideoItem] = []
    fancam_items: list[FancamItem] = []
    live_candidates: list[dict[str, Any]] = []
    cat_counts: dict[VideoCategory, int] = {cat: 0 for cat in VIDEO_CATEGORY_ORDER}
    era_release_by_id: dict[str, str] = {e.era_id: e.release_date for e in eras}

    for vid, row in pool.items():
        title = str(row["title"]).strip()
        is_short_flag = bool(row.get("is_short_tab")) or (0 < int(row.get("duration_sec") or 0) <= 65)
        raw_pub = row.get("published_at")
        parsed_pub = extract_broadcast_date_from_title(title, gid, max_date=today) if not raw_pub else None
        pub = raw_pub or parsed_pub
        row_for_cls = row if pub == raw_pub else {**row, "published_at": pub}
        cls = classify_archive_entry(
            row_for_cls,
            meta,
            eras,
            is_short_tab=bool(row.get("is_short_tab")),
        )
        cat: VideoCategory = row.get("curated_category") or cls.category
        prog_tag = classify_program_tag(
            title,
            row["channel_name"],
            cat,
            is_short=is_short_flag,
        )
        raw_era_id = row.get("era_id")
        era_id = (raw_era_id if raw_era_id in era_release_by_id else None) or cls.era_id
        featured_members = row.get("curated_members") or cls.featured_members
        raw_tags = row.get("curated_tags") or cls.tags
        tags = [t for t in raw_tags if "입덕" not in t or "입덕직캠" in t]

        thumb_url = f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"
        hq_thumb_url = f"https://i.ytimg.com/vi/{vid}/maxresdefault.jpg"
        dur = int(row.get("duration_sec") or 0)
        vc = _safe_int(row.get("view_count"))

        archive_items.append(
            ArchiveVideoItem(
                video_id=vid,
                group_id=gid,
                era_id=era_id,
                category=cat,
                program_tag=prog_tag,
                title_ko=title,
                channel_id=row["channel_id"],
                channel_name=row["channel_name"],
                published_at=pub,
                duration_sec=dur,
                view_count=vc,
                featured_members=featured_members,
                tags=tags,
                is_short=is_short_flag,
                thumbnail_url=thumb_url,
                hq_thumbnail_url=hq_thumb_url,
            )
        )
        cat_counts[cat] += 1

        if pub:
            views_per_day: Optional[float] = None
            if vc is not None and vc > 0:
                try:
                    days = max(1, (today - date.fromisoformat(pub)).days)
                except ValueError:
                    days = 365
                views_per_day = round(vc / days, 1)
            live_candidates.append(
                {
                    "video_id": vid,
                    "group_id": gid,
                    "era_id": era_id,
                    "category": cat,
                    "program_tag": prog_tag,
                    "title_ko": title,
                    "channel_id": row["channel_id"],
                    "channel_name": row["channel_name"],
                    "published_at": pub,
                    "duration_sec": dur,
                    "view_count": vc,
                    "views_per_day": views_per_day,
                    "featured_members": featured_members,
                    "tags": tags,
                    "is_short": is_short_flag,
                    "thumbnail_url": thumb_url,
                    "hq_thumbnail_url": hq_thumb_url,
                }
            )

        # Official broadcast fancam extraction (strictly verified: published_at present, view_count > 0, no cross-era leaks)
        if is_fancam_title(title) and (row["channel_id"] in ALL_OFFICIAL_CHANNEL_IDS):
            if not any(noise in title.lower() for noise in ("reaction", "리액션", "비하인드", "behind", "making", "메이킹")):
                fancam_pub = pub or (era_release_by_id.get(era_id) if era_id else None) or meta.debut_date
                era_boundary_ok = True
                if gid == "izone" and fancam_pub >= "2021-07-01" and not GROUP_FILTER_RE["izone"].search(title):
                    era_boundary_ok = False
                if gid == "ive" and fancam_pub < "2021-11-01":
                    era_boundary_ok = False
                if era_boundary_ok and fancam_pub and vc is not None and vc > 0:
                    mem_id, mem_name = _detect_fancam_member(title, meta.members)
                    fc_type = detect_fancam_type(title)
                    show = detect_broadcast_show(title, row["channel_name"], prog_tag)
                    song = extract_song_title_hint(title, eras, era_id)
                    fancam_items.append(
                        FancamItem(
                            video_id=vid,
                            group_id=gid,
                            member_id=mem_id,
                            member_name_ko=mem_name,
                            fancam_type=fc_type,
                            broadcast_show=show,
                            program_tag=prog_tag,
                            song_title=song,
                            era_id=era_id,
                            title_ko=title,
                            channel_id=row["channel_id"],
                            channel_name=row["channel_name"],
                            published_at=fancam_pub,
                            duration_sec=dur,
                            view_count=vc,
                            thumbnail_url=thumb_url,
                            hq_thumbnail_url=hq_thumb_url,
                        )
                    )

    archive_items.sort(
        key=lambda x: (x.published_at or "0000-00-00", x.view_count or 0, x.video_id),
        reverse=True,
    )
    fancam_items.sort(
        key=lambda x: (x.published_at or "0000-00-00", x.view_count or 0, x.video_id),
        reverse=True,
    )

    # Live feed sections
    latest_rows = sorted(
        live_candidates,
        key=lambda r: (r["published_at"], r.get("view_count") or 0, r["video_id"]),
        reverse=True,
    )[:24]
    latest_uploads = [LiveFeedItem(**r) for r in latest_rows]

    recent_cutoff = (today - timedelta(days=365)).isoformat()
    velocity_pool = [
        r for r in live_candidates
        if (r.get("views_per_day") or 0) > 0 and r["published_at"] >= recent_cutoff
    ]
    if len(velocity_pool) < 8:
        velocity_pool = [r for r in live_candidates if (r.get("views_per_day") or 0) > 0]
    velocity_rows = sorted(
        velocity_pool,
        key=lambda r: (r.get("views_per_day") or 0.0, r.get("view_count") or 0, r["video_id"]),
        reverse=True,
    )[:24]
    trending_velocity = [LiveFeedItem(**r) for r in velocity_rows]

    top_viewed_rows = sorted(
        [r for r in live_candidates if (r.get("view_count") or 0) > 0],
        key=lambda r: (r.get("view_count") or 0, r["published_at"], r["video_id"]),
        reverse=True,
    )[:24]
    top_viewed = [LiveFeedItem(**r) for r in top_viewed_rows]

    # Dynamic trending keywords from recent 80 items (strictly deduplicated by normalized keyword)
    recent_80 = sorted(
        live_candidates,
        key=lambda r: (r["published_at"], r["video_id"]),
        reverse=True,
    )[:80]
    _kind_priority = {"member": 4, "era": 3, "program": 2, "topic": 1}
    kw_buckets: dict[str, dict[str, Any]] = {}
    era_title_map = {e.era_id: e.title_track.split("/")[0].strip() for e in eras}

    def _bump(kw: str, kind: str, vid: str) -> None:
        clean_kw = str(kw).strip()
        if not clean_kw:
            return
        norm = clean_kw.lower()
        bucket = kw_buckets.get(norm)
        if bucket is None:
            bucket = {
                "keyword": clean_kw,
                "kind": kind,
                "vids": set(),
                "samples": [],
            }
            kw_buckets[norm] = bucket
        else:
            if _kind_priority.get(kind, 0) > _kind_priority.get(bucket["kind"], 0):
                bucket["kind"] = kind
                bucket["keyword"] = clean_kw
        if vid not in bucket["vids"]:
            bucket["vids"].add(vid)
            if len(bucket["samples"]) < 5:
                bucket["samples"].append(vid)

    for row in recent_80:
        vid = row["video_id"]
        eid = row.get("era_id")
        if eid and eid in era_title_map:
            _bump(era_title_map[eid], "era", vid)
        for mname in row.get("featured_members") or []:
            _bump(str(mname), "member", vid)
        ptag = row.get("program_tag")
        if ptag and ptag not in ("공식 채널", "쇼츠"):
            _bump(str(ptag), "program", vid)
        # Extract meaningful hashtag or bracketed phrase
        for tok in re.findall(r"#([A-Za-z0-9가-힣_]{2,20})", row["title_ko"]):
            low = tok.lower()
            if low not in _STOP_TOPIC_WORDS and not low.isdigit():
                _bump(tok, "topic", vid)

    sorted_buckets = sorted(
        kw_buckets.values(),
        key=lambda b: (len(b["vids"]), _kind_priority.get(b["kind"], 0), b["keyword"]),
        reverse=True,
    )[:16]
    trending_keywords: list[TrendingKeyword] = [
        TrendingKeyword(
            keyword=b["keyword"],
            count=len(b["vids"]),
            kind=b["kind"],
            sample_video_ids=b["samples"],
        )
        for b in sorted_buckets
    ]

    archive = GroupArchive(
        group_id=gid,
        total_count=len(archive_items),
        category_counts=cat_counts,
        items=archive_items,
    )
    fancams = GroupFancams(
        group_id=gid,
        total_count=len(fancam_items),
        items=fancam_items,
    )
    live_feed = GroupLiveFeed(
        group_id=gid,
        synced_at=now_iso,
        latest_uploads=latest_uploads,
        trending_velocity=trending_velocity,
        top_viewed=top_viewed,
        trending_keywords=trending_keywords,
    )
    return archive, fancams, live_feed


def main() -> None:
    parser = argparse.ArgumentParser(description="Refresh latest YouTube uploads, fancams, views, and build IdolFlix 4-group bundle.")
    parser.add_argument("--offline", action="store_true", help="Skip live network polling and rebuild cleanly from disk caches.")
    parser.add_argument("--skip-details", action="store_true", help="Poll RSS and flat-playlists without single-video detail calls.")
    parser.add_argument("--max-details", type=int, default=24, help="Max detail enrichments per group (default 24).")
    parser.add_argument("--groups", nargs="+", choices=ACTIVE_GROUP_IDS, default=["kiiikiii", "illit", "ive"], help="Target groups for live channel refresh (defaults to active groups kiiikiii, illit, ive while preserving izone archive).")
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")

    seed_info = seed_caches_from_committed_data()
    if any(seed_info.values()):
        logger.info("Seeded missing cache entries from committed data/: %s", seed_info)

    if not args.offline:
        target_groups: tuple[GroupId, ...] = tuple(args.groups)  # type: ignore[assignment]
        logger.info("Polling live YouTube RSS, flat playlists, fancams for %s...", ", ".join(target_groups))
        stats = refresh_live_youtube_caches(
            target_groups,
            max_details_per_group=max(0, args.max_details),
            skip_details=args.skip_details,
        )
        logger.info("Refresh stats: %s", stats)

    from pipeline.build_idol_catalog import build_and_write_all

    build_and_write_all(offline_from_cache=True)
    logger.info("Refresh and 4-group bundle build complete.")


if __name__ == "__main__":
    main()
