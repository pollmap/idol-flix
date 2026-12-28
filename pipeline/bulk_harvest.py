from __future__ import annotations

import argparse
import json
import logging
import os
import random
import re
import sys
import time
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
    BANNED_GROUP_RE,
    GROUP_ORDER,
    OFFICIAL_CHANNEL_REGISTRY,
    YOUTUBE_VIDEO_ID_RE,
    GroupId,
)

logger = logging.getLogger(__name__)

BULK_CACHE_DIR = Path(__file__).resolve().parent / ".cache" / "youtube_bulk"

INVALID_TITLE_RE = re.compile(
    r"^\[(?:Private|Deleted|Unavailable)\s+video\]$",
    re.IGNORECASE,
)

ANCHOR_DEEP_HARVEST_GROUPS: frozenset[GroupId] = frozenset({"kiiikiii", "illit"})

DEEP_BROADCAST_CHANNEL_KEYS: tuple[str, ...] = (
    "kbs_kpop",
    "sbs_kpop",
    "studio_choom",
    "m2",
    "1thek",
    "dingo_music",
    "its_live",
)

DEEP_GROUP_SEARCH_CONFIG: dict[GroupId, dict[str, Any]] = {
    "kiiikiii": {
        "agency_key": "starship",
        "queries": ("KiiiKiii", "키키"),
        "filter_re": re.compile(r"kiiikiii|(?<![가-힣])키키", re.IGNORECASE),
    },
    "illit": {
        "agency_key": "hybe_labels",
        "queries": ("ILLIT", "아일릿"),
        "filter_re": re.compile(r"\billit\b|아일릿", re.IGNORECASE),
    },
}


def _atomic_write_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f"{path.name}.{os.getpid()}.tmp")
    tmp.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    os.replace(tmp, path)


def _format_upload_date_maybe(raw_date: Any) -> Optional[str]:
    if not raw_date:
        return None
    s = str(raw_date).strip()
    if re.match(r"^\d{8}$", s):
        return f"{s[0:4]}-{s[4:6]}-{s[6:8]}"
    if re.match(r"^\d{4}-\d{2}-\d{2}$", s):
        return s
    return None


def _sleep_backoff(attempt: int) -> None:
    base = min(6.0, 1.5 * (2**attempt))
    time.sleep(min(6.0, base + random.uniform(0.0, 0.5)))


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
                # Tab missing on channel (e.g., no shorts tab)
                return []
            logger.warning(
                "Bulk harvest error (%s attempt %d): %s",
                url,
                attempt + 1,
                str(exc)[:140],
            )
            if attempt < max_retries:
                _sleep_backoff(attempt)

    return []


def _merge_unique_entries(
    existing: dict[str, dict[str, Any]],
    incoming: list[dict[str, Any]],
) -> None:
    for item in incoming:
        vid = item["video_id"]
        prev = existing.get(vid)
        if prev is None:
            existing[vid] = item
            continue
        # Prefer richer metadata (non-zero duration, view_count, published_at)
        merged = dict(prev)
        if item.get("duration_sec", 0) > prev.get("duration_sec", 0):
            merged["duration_sec"] = item["duration_sec"]
        if prev.get("view_count") is None and item.get("view_count") is not None:
            merged["view_count"] = item["view_count"]
        if prev.get("published_at") is None and item.get("published_at") is not None:
            merged["published_at"] = item["published_at"]
        if item.get("is_short_tab"):
            merged["is_short_tab"] = True
        existing[vid] = merged


def load_bulk_cache(
    group_id: GroupId,
    *,
    cache_dir: Path = BULK_CACHE_DIR,
) -> dict[str, Any] | None:
    path = cache_dir / f"{group_id}.json"
    if not path.exists():
        return None
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(raw, dict) and isinstance(raw.get("items"), list):
            return raw
    except (OSError, json.JSONDecodeError) as exc:
        logger.warning("Failed to read bulk cache %s: %s", path, exc)
    return None


def harvest_group(
    group_id: GroupId,
    *,
    force: bool = False,
    cache_dir: Path = BULK_CACHE_DIR,
) -> dict[str, Any]:
    """
    Crawl official /videos and /shorts tabs for a single group via yt-dlp --flat-playlist
    using channel_id URLs from OFFICIAL_CHANNEL_REGISTRY.
    For kiiikiii & illit, uses playlistend=1500 + agency/broadcast keyword-filtered searches.
    For the other 25 groups, uses playlistend=500 (/videos) + playlistend=400 (/shorts).
    """
    if not force:
        cached = load_bulk_cache(group_id, cache_dir=cache_dir)
        if cached is not None and cached.get("total_count", 0) > 0:
            return cached

    entry = OFFICIAL_CHANNEL_REGISTRY[group_id]
    cid = entry.channel_id
    cname = entry.channel_name

    is_deep = group_id in ANCHOR_DEEP_HARVEST_GROUPS
    videos_limit = 1500 if is_deep else 500
    shorts_limit = 1500 if is_deep else 400

    by_id: dict[str, dict[str, Any]] = {}
    sources_counts: dict[str, int] = {}

    videos_url = f"https://www.youtube.com/channel/{cid}/videos"
    vids = _fetch_flat_playlist(
        videos_url,
        playlistend=videos_limit,
        default_channel_id=cid,
        default_channel_name=cname,
        is_short_tab=False,
        source_channel_key=f"{group_id}:videos",
    )
    _merge_unique_entries(by_id, vids)
    sources_counts[f"{group_id}:videos"] = len(vids)

    shorts_url = f"https://www.youtube.com/channel/{cid}/shorts"
    shorts = _fetch_flat_playlist(
        shorts_url,
        playlistend=shorts_limit,
        default_channel_id=cid,
        default_channel_name=cname,
        is_short_tab=True,
        source_channel_key=f"{group_id}:shorts",
    )
    _merge_unique_entries(by_id, shorts)
    sources_counts[f"{group_id}:shorts"] = len(shorts)

    if is_deep and group_id in DEEP_GROUP_SEARCH_CONFIG:
        cfg = DEEP_GROUP_SEARCH_CONFIG[group_id]
        filter_re: re.Pattern[str] = cfg["filter_re"]
        ext_channels: list[tuple[str, int]] = [
            (cfg["agency_key"], 250),
            *[(bk, 120) for bk in DEEP_BROADCAST_CHANNEL_KEYS],
        ]
        for ch_key, per_query_limit in ext_channels:
            ch_entry = OFFICIAL_CHANNEL_REGISTRY[ch_key]
            matched_rows: list[dict[str, Any]] = []
            for q in cfg["queries"]:
                search_url = (
                    f"https://www.youtube.com/channel/{ch_entry.channel_id}"
                    f"/search?query={quote_plus(q)}"
                )
                found = _fetch_flat_playlist(
                    search_url,
                    playlistend=per_query_limit,
                    default_channel_id=ch_entry.channel_id,
                    default_channel_name=ch_entry.channel_name,
                    is_short_tab=False,
                    source_channel_key=f"{ch_key}:search:{q}",
                )
                for row in found:
                    if filter_re.search(row["title"]):
                        matched_rows.append(row)
            _merge_unique_entries(by_id, matched_rows)
            sources_counts[f"{ch_key}:matched"] = len(matched_rows)

    items = list(by_id.values())
    payload = {
        "group_id": group_id,
        "channel_id": cid,
        "channel_name": cname,
        "harvested_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "total_count": len(items),
        "videos_tab_count": sum(1 for x in items if not x.get("is_short_tab")),
        "shorts_tab_count": sum(1 for x in items if x.get("is_short_tab")),
        "sources": sources_counts,
        "items": items,
    }
    _atomic_write_json(cache_dir / f"{group_id}.json", payload)
    logger.info(
        "Harvested %-13s: %4d total (videos=%4d, shorts=%4d)",
        group_id,
        payload["total_count"],
        payload["videos_tab_count"],
        payload["shorts_tab_count"],
    )
    return payload


def harvest_all_groups(
    group_ids: list[GroupId] | tuple[GroupId, ...] = GROUP_ORDER,
    *,
    force: bool = False,
    max_workers: int = 6,
    cache_dir: Path = BULK_CACHE_DIR,
) -> dict[GroupId, dict[str, Any]]:
    """Concurrently harvest all 27 (or selected) official group YouTube catalogs."""
    results: dict[GroupId, dict[str, Any]] = {}
    with ThreadPoolExecutor(max_workers=max(1, max_workers)) as pool:
        fut_map = {
            pool.submit(harvest_group, gid, force=force, cache_dir=cache_dir): gid
            for gid in group_ids
        }
        for fut in as_completed(fut_map):
            gid = fut_map[fut]
            results[gid] = fut.result()
    return {gid: results[gid] for gid in group_ids if gid in results}


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    parser = argparse.ArgumentParser(
        description="Bulk-harvest official YouTube /videos and /shorts catalogs for all 27 IDOLFLIX groups."
    )
    parser.add_argument(
        "--groups",
        nargs="*",
        default=list(GROUP_ORDER),
        help="Optional subset of group IDs to harvest.",
    )
    parser.add_argument("--force", action="store_true", help="Re-crawl even if cache exists.")
    parser.add_argument("--workers", type=int, default=6)
    parser.add_argument(
        "--offline-summary",
        action="store_true",
        help="Read existing bulk cache without making network requests.",
    )
    args = parser.parse_args(argv)

    valid_set = set(GROUP_ORDER)
    selected: list[GroupId] = []
    for g in args.groups:
        if g not in valid_set:
            print(f"Unknown group_id: {g}", file=sys.stderr)
            return 2
        selected.append(g)  # type: ignore[arg-type]

    t0 = time.time()
    if args.offline_summary:
        results = {}
        for gid in selected:
            cached = load_bulk_cache(gid)
            if cached:
                results[gid] = cached
    else:
        results = harvest_all_groups(selected, force=args.force, max_workers=args.workers)

    total_items = sum(int(r.get("total_count", 0)) for r in results.values())
    elapsed = round(time.time() - t0, 1)
    print(f"\n=== BULK HARVEST SUMMARY ({len(results)} groups, {total_items:,} items, {elapsed}s) ===")
    for gid in selected:
        r = results.get(gid)
        if not r:
            print(f"  {gid:<14}: MISSING")
            continue
        print(
            f"  {gid:<14}: {r['total_count']:>5,} items "
            f"(videos={r.get('videos_tab_count', 0):>4,}, shorts={r.get('shorts_tab_count', 0):>4,})"
        )
    print(f"TOTAL HARVESTED: {total_items:,}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
