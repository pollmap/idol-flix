from __future__ import annotations

import argparse
import json
import logging
import os
import re
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

_REPO_ROOT = str(Path(__file__).resolve().parent.parent)
if _REPO_ROOT not in sys.path:
    sys.path.insert(0, _REPO_ROOT)

from pipeline.models import ThumbnailProbeStats

logger = logging.getLogger(__name__)

DEFAULT_PROBE_CACHE_PATH = (
    Path(__file__).resolve().parent / ".cache" / "thumbnail_probe_cache.json"
)
YOUTUBE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")

# Strictly 3-step ladder: maxres -> sd -> hq. mqdefault.jpg is NEVER used.
PROBE_LADDER: tuple[tuple[str, str], ...] = (
    ("maxres", "maxresdefault.jpg"),
    ("sd", "sddefault.jpg"),
    ("hq", "hqdefault.jpg"),
)
MIN_VALID_CONTENT_LENGTH = 4000
HEAD_TIMEOUT_SEC = 6.0

_THREAD_LOCAL = threading.local()
_CACHE_WRITE_LOCK = threading.Lock()


def _get_session() -> requests.Session:
    session = getattr(_THREAD_LOCAL, "session", None)
    if session is None:
        session = requests.Session()
        retry = Retry(
            total=2,
            backoff_factor=0.3,
            status_forcelist=(429, 500, 502, 503, 504),
            allowed_methods=frozenset(["HEAD", "GET"]),
        )
        adapter = HTTPAdapter(pool_connections=16, pool_maxsize=16, max_retries=retry)
        session.mount("https://", adapter)
        session.mount("http://", adapter)
        session.headers.update(
            {"User-Agent": "Mozilla/5.0 (compatible; IdolflixProbe/1.0)"}
        )
        _THREAD_LOCAL.session = session
    return session


def thumb_url(video_id: str, filename: str) -> str:
    return f"https://i.ytimg.com/vi/{video_id}/{filename}"


def _secondary_filename(primary_tier: str) -> str:
    if primary_tier == "maxres":
        return "sddefault.jpg"
    if primary_tier == "sd":
        return "hqdefault.jpg"
    return "hqdefault.jpg"


def _probe_head_url(
    url: str,
    *,
    session: requests.Session | None = None,
    timeout: float = HEAD_TIMEOUT_SEC,
) -> tuple[bool, int]:
    sess = session or _get_session()
    try:
        resp = sess.head(url, timeout=timeout, allow_redirects=True)
        if resp.status_code != 200:
            return False, 0
        cl_raw = resp.headers.get("Content-Length")
        try:
            cl = int(cl_raw) if cl_raw is not None else 0
        except ValueError:
            cl = 0
        return cl >= MIN_VALID_CONTENT_LENGTH, cl
    except requests.RequestException:
        return False, 0


def probe_single_video(
    video_id: str,
    *,
    session: requests.Session | None = None,
    timeout: float = HEAD_TIMEOUT_SEC,
) -> dict[str, Any]:
    """
    Probe YouTube thumbnail ladder (maxres -> sd -> hq) for one 11-char video_id via HTTP HEAD.
    Returns verified metadata on first HTTP 200 & Content-Length >= 4000, or failed marker if all 3 fail.
    """
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    if not YOUTUBE_ID_RE.match(video_id):
        return {
            "video_id": video_id,
            "verified_live": False,
            "failed": True,
            "probed_at": now_iso,
        }

    for tier_name, filename in PROBE_LADDER:
        url = thumb_url(video_id, filename)
        ok, content_length = _probe_head_url(url, session=session, timeout=timeout)
        if ok:
            sec_filename = _secondary_filename(tier_name)
            return {
                "video_id": video_id,
                "tier": tier_name,
                "thumbnail_url": url,
                "hq_thumbnail_url": thumb_url(video_id, sec_filename),
                "content_length": content_length,
                "verified_live": True,
                "failed": False,
                "probed_at": now_iso,
            }

    return {
        "video_id": video_id,
        "verified_live": False,
        "failed": True,
        "probed_at": now_iso,
    }


def load_probe_cache(
    cache_path: Path = DEFAULT_PROBE_CACHE_PATH,
) -> dict[str, dict[str, Any]]:
    if not cache_path.exists():
        return {}
    try:
        raw = json.loads(cache_path.read_text(encoding="utf-8"))
        if isinstance(raw, dict):
            cleaned: dict[str, dict[str, Any]] = {}
            for k, v in raw.items():
                if not isinstance(v, dict):
                    continue
                t1 = str(v.get("thumbnail_url") or "")
                t2 = str(v.get("hq_thumbnail_url") or "")
                if "mqdefault.jpg" in t1 or "mqdefault.jpg" in t2:
                    continue
                if v.get("thumbnail_url") or v.get("failed"):
                    cleaned[str(k)] = dict(v)
            return cleaned
    except (OSError, json.JSONDecodeError) as exc:
        logger.warning("Failed to read thumbnail probe cache %s: %s", cache_path, exc)
    return {}


def save_probe_cache(
    cache: dict[str, dict[str, Any]],
    cache_path: Path = DEFAULT_PROBE_CACHE_PATH,
) -> None:
    cache_path.parent.mkdir(parents=True, exist_ok=True)
    with _CACHE_WRITE_LOCK:
        existing = load_probe_cache(cache_path)
        merged: dict[str, dict[str, Any]] = dict(existing)
        for vid, val in cache.items():
            if not isinstance(val, dict):
                continue
            t1 = str(val.get("thumbnail_url") or "")
            t2 = str(val.get("hq_thumbnail_url") or "")
            if "mqdefault.jpg" in t1 or "mqdefault.jpg" in t2:
                continue
            prev = merged.get(vid)
            # Keep verified_live over a stale failed marker unless new entry is verified_live
            if prev and prev.get("verified_live") and not val.get("verified_live"):
                continue
            merged[vid] = dict(val)

        tmp = cache_path.with_name(
            f"{cache_path.name}.{os.getpid()}.{threading.get_ident()}.tmp"
        )
        tmp.write_text(
            json.dumps(merged, ensure_ascii=False, indent=2, sort_keys=True),
            encoding="utf-8",
        )
        for attempt in range(4):
            try:
                os.replace(tmp, cache_path)
                break
            except PermissionError:
                if attempt == 3:
                    raise
                time.sleep(0.05 * (attempt + 1))


def probe_thumbnail_tuple(
    video_id: str,
    *,
    allow_network: bool = True,
    cache_path: Path = DEFAULT_PROBE_CACHE_PATH,
) -> tuple[str, str, str, bool]:
    """
    Convenience helper returning (thumbnail_url, hq_thumbnail_url, tier, verified_live).
    """
    resolved, _ = resolve_thumbnails_for_ids(
        [video_id],
        allow_network=allow_network,
        cache_path=cache_path,
        max_workers=1,
    )
    info = resolved.get(video_id) or {}
    return (
        str(info.get("thumbnail_url") or ""),
        str(info.get("hq_thumbnail_url") or ""),
        str(info.get("tier") or "failed"),
        bool(info.get("verified_live")),
    )


def resolve_thumbnails_for_ids(
    video_ids: list[str] | set[str],
    *,
    allow_network: bool = True,
    cache_path: Optional[Path] = None,
    max_workers: int = 16,
    force_reprobe: bool = False,
) -> tuple[dict[str, dict[str, Any]], ThumbnailProbeStats]:
    """
    Resolve verified thumbnail_url & hq_thumbnail_url for given video IDs via disk cache
    and concurrent live HTTP HEAD probing across (maxres -> sd -> hq).
    Any video_id that fails all 3 probes is marked failed (NOT given an optimistic fallback).
    """
    resolved_cache_path = cache_path or DEFAULT_PROBE_CACHE_PATH
    unique_ids = sorted({vid for vid in video_ids if vid})
    cache = {} if force_reprobe else load_probe_cache(resolved_cache_path)

    if allow_network:
        to_probe = [
            vid
            for vid in unique_ids
            if vid not in cache
            or (not cache[vid].get("verified_live") and not cache[vid].get("failed"))
        ]
        if to_probe:
            logger.info(
                "Live-probing %d YouTube thumbnails (workers=%d)...",
                len(to_probe),
                max_workers,
            )
            newly_verified = 0
            newly_failed = 0
            with ThreadPoolExecutor(max_workers=max(1, max_workers)) as pool:
                future_map = {pool.submit(probe_single_video, vid): vid for vid in to_probe}
                for fut in as_completed(future_map):
                    vid = future_map[fut]
                    try:
                        res = fut.result()
                    except Exception:
                        res = {
                            "video_id": vid,
                            "verified_live": False,
                            "failed": True,
                        }
                    cache[vid] = res
                    if res.get("verified_live"):
                        newly_verified += 1
                    else:
                        newly_failed += 1
            save_probe_cache(cache, resolved_cache_path)
            logger.info(
                "Thumbnail live probe complete: %d verified, %d failed out of %d.",
                newly_verified,
                newly_failed,
                len(to_probe),
            )

    resolved: dict[str, dict[str, Any]] = {}
    verified_live_count = 0
    rejected_count = 0
    tier_counts = {"maxres": 0, "sd": 0, "hq": 0}

    for vid in unique_ids:
        cached = cache.get(vid)
        if (
            cached
            and cached.get("verified_live")
            and cached.get("tier") in ("maxres", "sd", "hq")
        ):
            tier = str(cached["tier"])
            thumb = str(cached["thumbnail_url"])
            hq_thumb = str(
                cached.get("hq_thumbnail_url")
                or thumb_url(vid, _secondary_filename(tier))
            )
            if "mqdefault.jpg" in thumb or "mqdefault.jpg" in hq_thumb:
                resolved[vid] = {
                    "thumbnail_url": "",
                    "hq_thumbnail_url": "",
                    "tier": "failed",
                    "verified_live": False,
                    "failed": True,
                }
                rejected_count += 1
                continue
            resolved[vid] = {
                "thumbnail_url": thumb,
                "hq_thumbnail_url": hq_thumb,
                "tier": tier,
                "verified_live": True,
                "failed": False,
            }
            verified_live_count += 1
            tier_counts[tier] += 1
        else:
            resolved[vid] = {
                "thumbnail_url": "",
                "hq_thumbnail_url": "",
                "tier": "failed",
                "verified_live": False,
                "failed": True,
            }
            rejected_count += 1

    stats = ThumbnailProbeStats(
        verified_live_count=verified_live_count,
        optimistic_fallback_count=0,
        maxres_count=tier_counts["maxres"],
        sd_count=tier_counts["sd"],
        hq_count=tier_counts["hq"],
        mq_count=0,
        rejected_count=rejected_count,
    )
    return resolved, stats


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    parser = argparse.ArgumentParser(
        description="Live-probe YouTube thumbnail resolutions and update disk cache."
    )
    parser.add_argument("--video-id", action="append", default=[])
    parser.add_argument("--force", action="store_true", help="Re-probe even if cached.")
    parser.add_argument("--workers", type=int, default=16)
    args = parser.parse_args(argv)

    if not args.video_id:
        print("Provide at least one --video-id to probe.")
        return 1

    resolved, stats = resolve_thumbnails_for_ids(
        args.video_id,
        allow_network=True,
        max_workers=args.workers,
        force_reprobe=args.force,
    )
    print(json.dumps({"stats": stats.model_dump(mode="json"), "resolved": resolved}, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
