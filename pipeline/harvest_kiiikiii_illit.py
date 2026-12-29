"""Flagship YouTube harvester, RSS Atom XML enricher, and official fancam collector for KiiiKiii & ILLIT."""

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
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional
from urllib.parse import quote_plus

import yt_dlp

_REPO_ROOT = str(Path(__file__).resolve().parent.parent)
if _REPO_ROOT not in sys.path:
    sys.path.insert(0, _REPO_ROOT)

from pipeline.models import (
    ALL_OFFICIAL_CHANNEL_IDS,
    BANNED_GROUP_RE,
    GROUP_ORDER,
    OFFICIAL_CHANNEL_IDS_BY_GROUP,
    OFFICIAL_CHANNEL_REGISTRY,
    YOUTUBE_VIDEO_ID_RE,
    GroupId,
)
from pipeline.ontology_classifier import is_fancam_title

logger = logging.getLogger(__name__)

CACHE_ROOT = Path(__file__).resolve().parent / ".cache"
BULK_CACHE_DIR = CACHE_ROOT / "youtube_bulk"
DETAIL_CACHE_DIR = CACHE_ROOT / "youtube_details"
FANCAM_CACHE_DIR = CACHE_ROOT / "youtube_fancams"
RSS_CACHE_DIR = CACHE_ROOT / "youtube_rss"

_LOCK = threading.Lock()

INVALID_TITLE_RE = re.compile(
    r"^\[(?:Private|Deleted|Unavailable)\s+video\]$",
    re.IGNORECASE,
)

GROUP_FILTER_RE: dict[GroupId, re.Pattern[str]] = {
    "kiiikiii": re.compile(r"kiiikiii|(?<![가-힣])키키", re.IGNORECASE),
    "illit": re.compile(r"\billit\b|아일릿", re.IGNORECASE),
}

GROUP_SEARCH_CFG: dict[GroupId, dict[str, Any]] = {
    "kiiikiii": {
        "agency_key": "starship",
        "queries": ("KiiiKiii", "키키"),
        "members": (
            ("jiyu", "지유", "JIYU"),
            ("leesol", "이솔", "LEESOL"),
            ("sui", "수이", "SUI"),
            ("haum", "하음", "HAUM"),
            ("kya", "키야", "KYA"),
        ),
    },
    "illit": {
        "agency_key": "hybe_labels",
        "queries": ("ILLIT", "아일릿"),
        "members": (
            ("yunah", "윤아", "YUNAH"),
            ("minju", "민주", "MINJU"),
            ("moka", "모카", "MOKA"),
            ("wonhee", "원희", "WONHEE"),
            ("iroha", "이로하", "IROHA"),
        ),
    },
}

BROADCAST_CHANNEL_KEYS: tuple[str, ...] = (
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

FANCAM_BROADCAST_KEYS: tuple[str, ...] = (
    "kbs_kpop",
    "sbs_kpop",
    "mbc_kpop",
    "m2",
    "mnet_kpop",
    "studio_choom",
)

# Additional official broadcast channel IDs occasionally returned by search (e.g. MBC/SBS/KBS sub-channels)
EXTRA_OFFICIAL_BROADCAST_IDS: set[str] = {
    "UCeLPm9yH_a_QH8n6445G-Ow",  # KBS Kpop
    "UCS_hnpJLQTvBkqALgapi_4g",  # SBSKPOP X INKIGAYO
    "UCe52oeb7Xv_KaJsEzcKXJJg",  # MBCkpop
    "UCTQVIXvcHrR9jYoJ6qaBAow",  # M2
    "UCbD8EppRX3ZwJSou-TVo90A",  # Mnet K-POP
    "UCEIi7zFR_wE23jFncVtd6-A",  # STUDIO CHOOM
    "UC5BMQOsAB8hKUyHu9KI6yig",  # KBS WORLD TV
    "UCiBr0bK06imaMbLc8sAEz0A",  # MBCentertainment
    "UCKGhUAK76DX5-596jfPwOpQ",  # SBS Entertainment
    "UCoRXPcv8XK5fAplLbk9PTww",  # ALL THE K-POP
    "UCaHGOzOyeYzLKYTrPMhcP8Q",  # SBSKPOP ZOOM (if any)
}


def _atomic_write_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f"{path.name}.{os.getpid()}.{threading.get_ident()}.tmp")
    tmp.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    for attempt in range(4):
        try:
            os.replace(tmp, path)
            break
        except PermissionError:
            if attempt == 3:
                raise
            time.sleep(0.05 * (attempt + 1))


def _load_json(path: Path, default: Any) -> Any:
    if not path.exists():
        return default
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return default


def _format_upload_date_maybe(raw_date: Any) -> Optional[str]:
    if not raw_date:
        return None
    s = str(raw_date).strip()
    if re.match(r"^\d{8}$", s):
        return f"{s[0:4]}-{s[4:6]}-{s[6:8]}"
    if re.match(r"^\d{4}-\d{2}-\d{2}", s):
        return s[:10]
    return None


def _sleep_backoff(attempt: int) -> None:
    time.sleep(min(5.0, 1.2 * (2**attempt) + random.uniform(0.0, 0.4)))


def fetch_channel_rss(channel_id: str, timeout: float = 12.0) -> list[dict[str, Any]]:
    """Parse official YouTube Atom RSS XML for exact published_at & live view_count."""
    url = f"https://www.youtube.com/feeds/videos.xml?channel_id={channel_id}"
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "IdolFlixSync/2.0 (https://pollmap.github.io/idol-flix)"},
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            xml_bytes = resp.read()
    except Exception as exc:  # noqa: BLE001
        logger.debug("RSS fetch failed for %s: %s", channel_id, exc)
        return []

    try:
        root = ET.fromstring(xml_bytes)
    except ET.ParseError:
        return []

    ns = {
        "atom": "http://www.w3.org/2005/Atom",
        "yt": "http://www.youtube.com/xml/schemas/2015",
        "media": "http://search.yahoo.com/mrss/",
    }
    ch_title = root.findtext("atom:title", default="", namespaces=ns).strip()
    out: list[dict[str, Any]] = []
    for entry in root.findall("atom:entry", ns):
        vid = entry.findtext("yt:videoId", default="", namespaces=ns).strip()
        if not YOUTUBE_VIDEO_ID_RE.match(vid):
            continue
        title = entry.findtext("atom:title", default="", namespaces=ns).strip()
        if not title or INVALID_TITLE_RE.match(title) or BANNED_GROUP_RE.search(title):
            continue
        pub_raw = entry.findtext("atom:published", default="", namespaces=ns).strip()
        pub_date = _format_upload_date_maybe(pub_raw)
        link_el = entry.find("atom:link[@rel='alternate']", ns)
        href = link_el.attrib.get("href", "") if link_el is not None else ""
        is_short = "/shorts/" in href
        stats_el = entry.find("media:group/media:community/media:statistics", ns)
        views: Optional[int] = None
        if stats_el is not None and "views" in stats_el.attrib:
            try:
                views = max(0, int(stats_el.attrib["views"]))
            except ValueError:
                views = None
        out.append(
            {
                "video_id": vid,
                "title": title,
                "channel_id": channel_id,
                "channel_name": ch_title or channel_id,
                "published_at": pub_date,
                "published_ts": pub_raw or None,
                "duration_sec": 0,
                "view_count": views,
                "url": href or f"https://www.youtube.com/watch?v={vid}",
                "is_short_tab": is_short,
                "source_channel_key": f"rss:{channel_id}",
            }
        )
    return out


def _fetch_flat_playlist(
    url: str,
    *,
    playlistend: int,
    default_channel_id: str,
    default_channel_name: str,
    is_short_tab: bool,
    source_channel_key: str,
    max_retries: int = 2,
) -> list[dict[str, Any]]:
    ydl_opts = {
        "quiet": True,
        "no_warnings": True,
        "extract_flat": "in_playlist",
        "playlistend": playlistend,
        "ignoreerrors": True,
    }

    for attempt in range(max_retries + 1):
        try:
            with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                info = ydl.extract_info(url, download=False)
            if not isinstance(info, dict):
                return []

            top_cid = str(info.get("channel_id") or default_channel_id).strip()
            top_cname = str(
                info.get("channel") or info.get("uploader") or default_channel_name
            ).strip()

            out: list[dict[str, Any]] = []
            for entry in info.get("entries") or []:
                if not isinstance(entry, dict):
                    continue
                vid = entry.get("id")
                if not vid or not YOUTUBE_VIDEO_ID_RE.match(str(vid)):
                    continue
                title = str(entry.get("title") or "").strip()
                if (
                    not title
                    or INVALID_TITLE_RE.match(title)
                    or BANNED_GROUP_RE.search(title)
                ):
                    continue
                if entry.get("live_status") == "is_upcoming":
                    continue

                raw_dur = entry.get("duration")
                try:
                    dur_sec = max(0, int(raw_dur)) if raw_dur is not None else 0
                except (TypeError, ValueError):
                    dur_sec = 0

                raw_views = entry.get("view_count")
                try:
                    view_count = max(0, int(raw_views)) if raw_views is not None else None
                except (TypeError, ValueError):
                    view_count = None

                url_str = str(
                    entry.get("url")
                    or (
                        f"https://www.youtube.com/shorts/{vid}"
                        if is_short_tab
                        else f"https://www.youtube.com/watch?v={vid}"
                    )
                )
                cid = str(entry.get("channel_id") or top_cid).strip()
                cname = str(
                    entry.get("channel") or entry.get("uploader") or top_cname
                ).strip()
                pub_at = _format_upload_date_maybe(entry.get("upload_date"))

                out.append(
                    {
                        "video_id": str(vid),
                        "title": title,
                        "channel_id": cid,
                        "channel_name": cname,
                        "published_at": pub_at,
                        "duration_sec": dur_sec,
                        "view_count": view_count,
                        "url": url_str,
                        "is_short_tab": is_short_tab or ("/shorts/" in url_str),
                        "source_channel_key": source_channel_key,
                    }
                )
            return out
        except Exception as exc:  # noqa: BLE001
            msg = str(exc).lower()
            if "404" in msg or "does not have a" in msg:
                return []
            logger.warning("Flat playlist error (%s): %s", url, str(exc)[:120])
            if attempt < max_retries:
                _sleep_backoff(attempt)
    return []


def _fetch_single_video_detail(video_id: str) -> Optional[dict[str, Any]]:
    ydl_opts = {
        "quiet": True,
        "no_warnings": True,
        "skip_download": True,
        "ignoreerrors": True,
    }
    url = f"https://www.youtube.com/watch?v={video_id}"
    for attempt in range(2):
        try:
            with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                info = ydl.extract_info(url, download=False)
            if not isinstance(info, dict):
                return None
            title = str(info.get("title") or "").strip()
            if not title or INVALID_TITLE_RE.match(title) or BANNED_GROUP_RE.search(title):
                return None
            if info.get("live_status") == "is_upcoming":
                return None
            pub_at = _format_upload_date_maybe(info.get("upload_date"))
            dur = int(info.get("duration") or 0)
            vc = info.get("view_count")
            view_count = max(0, int(vc)) if vc is not None else None
            cid = str(info.get("channel_id") or "").strip()
            cname = str(info.get("channel") or info.get("uploader") or "").strip()
            webpage_url = str(info.get("webpage_url") or url)
            is_short = "/shorts/" in webpage_url or (0 < dur <= 65)
            return {
                "video_id": video_id,
                "title": title,
                "channel_id": cid,
                "channel_name": cname,
                "published_at": pub_at,
                "duration_sec": dur,
                "view_count": view_count,
                "url": webpage_url,
                "is_short_tab": is_short,
                "detail_fetched_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            }
        except Exception:  # noqa: BLE001
            if attempt == 0:
                time.sleep(0.8)
    return None


def enrich_details_bounded(
    group_id: GroupId,
    video_ids: list[str],
    *,
    refresh_existing: bool = False,
    max_workers: int = 6,
) -> dict[str, dict[str, Any]]:
    cache_path = DETAIL_CACHE_DIR / f"{group_id}.json"
    cache: dict[str, dict[str, Any]] = _load_json(cache_path, {})

    todo: list[str] = []
    for vid in video_ids:
        if not YOUTUBE_VIDEO_ID_RE.match(vid):
            continue
        prev = cache.get(vid)
        if prev is None or not prev.get("published_at") or prev.get("view_count") is None:
            todo.append(vid)
        elif refresh_existing:
            todo.append(vid)

    # Deduplicate preserving order
    seen: set[str] = set()
    unique_todo: list[str] = []
    for vid in todo:
        if vid not in seen:
            seen.add(vid)
            unique_todo.append(vid)

    if unique_todo:
        logger.info("Enriching %d video details for %s...", len(unique_todo), group_id)
        done = 0
        with ThreadPoolExecutor(max_workers=max_workers) as pool:
            futs = {pool.submit(_fetch_single_video_detail, vid): vid for vid in unique_todo}
            for fut in as_completed(futs):
                vid = futs[fut]
                res = fut.result()
                if res is not None:
                    with _LOCK:
                        cache[vid] = res
                done += 1
                if done % 50 == 0:
                    with _LOCK:
                        _atomic_write_json(cache_path, cache)
        _atomic_write_json(cache_path, cache)
    return cache


def _merge_item(dst: dict[str, dict[str, Any]], item: dict[str, Any]) -> None:
    vid = str(item.get("video_id") or "").strip()
    if not YOUTUBE_VIDEO_ID_RE.match(vid):
        return
    prev = dst.get(vid)
    if prev is None:
        dst[vid] = dict(item)
        return
    merged = dict(prev)
    for k in ("title", "channel_id", "channel_name", "url"):
        if not merged.get(k) and item.get(k):
            merged[k] = item[k]
    if item.get("published_at") and not merged.get("published_at"):
        merged["published_at"] = item["published_at"]
    if item.get("published_ts"):
        merged["published_ts"] = item["published_ts"]
    if item.get("duration_sec", 0) > merged.get("duration_sec", 0):
        merged["duration_sec"] = item["duration_sec"]
    if item.get("view_count") is not None:
        prev_vc = merged.get("view_count")
        if prev_vc is None or item["view_count"] > prev_vc:
            merged["view_count"] = item["view_count"]
    if item.get("is_short_tab"):
        merged["is_short_tab"] = True
    dst[vid] = merged


def collect_rss_for_group(group_id: GroupId) -> list[dict[str, Any]]:
    cfg = GROUP_SEARCH_CFG[group_id]
    filter_re = GROUP_FILTER_RE[group_id]
    allowed_cids = OFFICIAL_CHANNEL_IDS_BY_GROUP[group_id]

    channels_to_poll: list[tuple[str, bool]] = [
        (OFFICIAL_CHANNEL_REGISTRY[group_id].channel_id, False),  # group channel: keep all
        (OFFICIAL_CHANNEL_REGISTRY[cfg["agency_key"]].channel_id, True),
        *[(OFFICIAL_CHANNEL_REGISTRY[bk].channel_id, True) for bk in BROADCAST_CHANNEL_KEYS],
    ]

    out: list[dict[str, Any]] = []
    with ThreadPoolExecutor(max_workers=6) as pool:
        futs = {
            pool.submit(fetch_channel_rss, cid): (cid, needs_filter)
            for cid, needs_filter in channels_to_poll
        }
        for fut in as_completed(futs):
            cid, needs_filter = futs[fut]
            rows = fut.result()
            for r in rows:
                if cid not in allowed_cids:
                    continue
                if needs_filter and not filter_re.search(r["title"]):
                    continue
                out.append(r)

    _atomic_write_json(
        RSS_CACHE_DIR / f"{group_id}.json",
        {
            "group_id": group_id,
            "fetched_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "items": out,
        },
    )
    return out


def harvest_fancams_for_group(group_id: GroupId) -> list[dict[str, Any]]:
    """Explicitly harvest official broadcast fancams for all 5 members of a group."""
    cfg = GROUP_SEARCH_CFG[group_id]
    filter_re = GROUP_FILTER_RE[group_id]
    allowed_cids = OFFICIAL_CHANNEL_IDS_BY_GROUP[group_id] | EXTRA_OFFICIAL_BROADCAST_IDS

    queries: list[str] = []
    group_ko = "키키" if group_id == "kiiikiii" else "아일릿"
    group_en = "KiiiKiii" if group_id == "kiiikiii" else "ILLIT"

    for _, name_ko, name_en in cfg["members"]:
        queries.append(f"ytsearch25:{group_ko} {name_ko} 직캠")
        queries.append(f"ytsearch20:{group_en} {name_en} fancam")
    queries.append(f"ytsearch25:{group_ko} 입덕직캠 페이스캠")
    queries.append(f"ytsearch25:{group_en} fullcam one take")

    by_id: dict[str, dict[str, Any]] = {}

    def _run_search(q: str) -> list[dict[str, Any]]:
        rows = _fetch_flat_playlist(
            q,
            playlistend=25,
            default_channel_id="",
            default_channel_name="",
            is_short_tab=False,
            source_channel_key=f"fancam_search:{group_id}",
        )
        valid: list[dict[str, Any]] = []
        for r in rows:
            cid = r.get("channel_id", "")
            title = r.get("title", "")
            if cid not in allowed_cids:
                continue
            if not filter_re.search(title):
                continue
            if not is_fancam_title(title):
                continue
            valid.append(r)
        return valid

    with ThreadPoolExecutor(max_workers=4) as pool:
        futs = [pool.submit(_run_search, q) for q in queries]
        for fut in as_completed(futs):
            for r in fut.result():
                _merge_item(by_id, r)

    # Also search MBCkpop, Mnet K-POP, STUDIO CHOOM directly
    for ch_key in FANCAM_BROADCAST_KEYS:
        ch_entry = OFFICIAL_CHANNEL_REGISTRY[ch_key]
        for q in cfg["queries"]:
            search_url = (
                f"https://www.youtube.com/channel/{ch_entry.channel_id}"
                f"/search?query={quote_plus(q)}"
            )
            rows = _fetch_flat_playlist(
                search_url,
                playlistend=150,
                default_channel_id=ch_entry.channel_id,
                default_channel_name=ch_entry.channel_name,
                is_short_tab=False,
                source_channel_key=f"{ch_key}:fancam:{q}",
            )
            for r in rows:
                if filter_re.search(r["title"]) and is_fancam_title(r["title"]):
                    _merge_item(by_id, r)

    items = list(by_id.values())
    _atomic_write_json(
        FANCAM_CACHE_DIR / f"{group_id}.json",
        {
            "group_id": group_id,
            "harvested_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "total_count": len(items),
            "items": items,
        },
    )
    logger.info("Harvested %d fancam candidates for %s", len(items), group_id)
    return items


def harvest_group_fresh(
    group_id: GroupId,
    *,
    sync_only: bool = False,
    enrich_limit: int = 120,
) -> dict[str, Any]:
    """Harvest fresh channel uploads, RSS Atom feeds, fancams, and enrich newest + fancam metadata."""
    entry = OFFICIAL_CHANNEL_REGISTRY[group_id]
    cfg = GROUP_SEARCH_CFG[group_id]
    filter_re = GROUP_FILTER_RE[group_id]

    bulk_path = BULK_CACHE_DIR / f"{group_id}.json"
    prev_bulk = _load_json(bulk_path, {"items": []})
    by_id: dict[str, dict[str, Any]] = {}
    for it in prev_bulk.get("items", []):
        _merge_item(by_id, it)

    # 1. RSS Atom XML (exact published_at & view_count)
    rss_items = collect_rss_for_group(group_id)
    for it in rss_items:
        _merge_item(by_id, it)

    # 2. Fresh /videos and /shorts crawl
    vid_limit = 60 if sync_only else 600
    short_limit = 60 if sync_only else 1000
    fresh_videos = _fetch_flat_playlist(
        f"https://www.youtube.com/channel/{entry.channel_id}/videos",
        playlistend=vid_limit,
        default_channel_id=entry.channel_id,
        default_channel_name=entry.channel_name,
        is_short_tab=False,
        source_channel_key=f"{group_id}:videos",
    )
    fresh_shorts = _fetch_flat_playlist(
        f"https://www.youtube.com/channel/{entry.channel_id}/shorts",
        playlistend=short_limit,
        default_channel_id=entry.channel_id,
        default_channel_name=entry.channel_name,
        is_short_tab=True,
        source_channel_key=f"{group_id}:shorts",
    )
    for it in fresh_videos + fresh_shorts:
        _merge_item(by_id, it)

    if not sync_only:
        # Agency + all 10 broadcast channels
        ext_channels = [
            (cfg["agency_key"], 250),
            *[(bk, 150) for bk in BROADCAST_CHANNEL_KEYS],
        ]
        for ch_key, limit in ext_channels:
            ch_entry = OFFICIAL_CHANNEL_REGISTRY[ch_key]
            for q in cfg["queries"]:
                search_url = (
                    f"https://www.youtube.com/channel/{ch_entry.channel_id}"
                    f"/search?query={quote_plus(q)}"
                )
                found = _fetch_flat_playlist(
                    search_url,
                    playlistend=limit,
                    default_channel_id=ch_entry.channel_id,
                    default_channel_name=ch_entry.channel_name,
                    is_short_tab=False,
                    source_channel_key=f"{ch_key}:search:{q}",
                )
                for r in found:
                    if filter_re.search(r["title"]):
                        _merge_item(by_id, r)

        fancam_cands = harvest_fancams_for_group(group_id)
        for it in fancam_cands:
            _merge_item(by_id, it)
    else:
        prev_fancams = _load_json(FANCAM_CACHE_DIR / f"{group_id}.json", {"items": []})
        for it in prev_fancams.get("items", []):
            _merge_item(by_id, it)

    # 3. Determine enrichment targets: newest ~120 uploads + all fancams + existing catalog videos
    enrich_ids: list[str] = []
    enrich_ids.extend([x["video_id"] for x in rss_items])
    enrich_ids.extend([x["video_id"] for x in fresh_videos[: min(80, enrich_limit)]])
    enrich_ids.extend([x["video_id"] for x in fresh_shorts[: min(50, enrich_limit)]])

    fancam_ids = [
        vid for vid, row in by_id.items() if is_fancam_title(str(row.get("title") or ""))
    ]
    enrich_ids.extend(fancam_ids)

    # Also include existing curated catalog video IDs so view_count is populated for top_viewed
    curated_path = _REPO_ROOT_PATH() / "data" / "groups" / group_id / "catalog.json"
    curated_data = _load_json(curated_path, {})
    for v in curated_data.get("videos", []):
        if isinstance(v, dict) and v.get("video_id"):
            enrich_ids.append(v["video_id"])

    details = enrich_details_bounded(
        group_id,
        enrich_ids,
        refresh_existing=sync_only,
        max_workers=6,
    )

    # Merge detail metadata into by_id
    for vid, det in details.items():
        _merge_item(by_id, det)

    # Re-sync fancam cache with enriched dates/views
    if FANCAM_CACHE_DIR.joinpath(f"{group_id}.json").exists():
        fc_data = _load_json(FANCAM_CACHE_DIR / f"{group_id}.json", {"items": []})
        updated_fancams: list[dict[str, Any]] = []
        seen_fc: set[str] = set()
        for vid, row in by_id.items():
            if is_fancam_title(str(row.get("title") or "")) and vid not in seen_fc:
                seen_fc.add(vid)
                updated_fancams.append(row)
        _atomic_write_json(
            FANCAM_CACHE_DIR / f"{group_id}.json",
            {
                "group_id": group_id,
                "harvested_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                "total_count": len(updated_fancams),
                "items": updated_fancams,
            },
        )

    items = list(by_id.values())
    payload = {
        "group_id": group_id,
        "channel_id": entry.channel_id,
        "channel_name": entry.channel_name,
        "harvested_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "total_count": len(items),
        "videos_tab_count": sum(1 for x in items if not x.get("is_short_tab")),
        "shorts_tab_count": sum(1 for x in items if x.get("is_short_tab")),
        "items": items,
    }
    _atomic_write_json(bulk_path, payload)
    logger.info(
        "Group %s: %d total items (%d with published_at, %d with view_count)",
        group_id,
        len(items),
        sum(1 for x in items if x.get("published_at")),
        sum(1 for x in items if x.get("view_count") is not None),
    )
    return payload


def _REPO_ROOT_PATH() -> Path:
    return Path(__file__).resolve().parent.parent


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    parser = argparse.ArgumentParser(description="Harvest fresh KiiiKiii & ILLIT videos & fancams.")
    parser.add_argument("--groups", nargs="*", default=list(GROUP_ORDER))
    parser.add_argument("--sync-only", action="store_true", help="Fast 6h RSS + recent upload sync.")
    parser.add_argument("--enrich-limit", type=int, default=120)
    args = parser.parse_args(argv)

    t0 = time.time()
    for gid in args.groups:
        if gid not in GROUP_ORDER:
            print(f"Invalid group_id: {gid}", file=sys.stderr)
            return 2
        harvest_group_fresh(
            gid,  # type: ignore[arg-type]
            sync_only=args.sync_only,
            enrich_limit=args.enrich_limit,
        )
    print(f"Harvest completed in {time.time() - t0:.1f}s")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
