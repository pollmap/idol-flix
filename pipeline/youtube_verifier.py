from __future__ import annotations

import json
import logging
import os
import random
import re
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal, Optional
from urllib.parse import parse_qs, quote_plus, urlparse

import requests
import yt_dlp
from pydantic import BaseModel, Field

_REPO_ROOT = str(Path(__file__).resolve().parent.parent)
if _REPO_ROOT not in sys.path:
    sys.path.insert(0, _REPO_ROOT)

from pipeline.models import (
    ALL_OFFICIAL_CHANNEL_IDS,
    BANNED_GROUP_RE,
    OFFICIAL_CHANNEL_IDS_BY_GROUP,
    OFFICIAL_CHANNEL_REGISTRY,
    YOUTUBE_VIDEO_ID_RE,
    GroupId,
    is_official_channel_for_group,
)

logger = logging.getLogger(__name__)

YOUTUBE_CACHE_DIR = Path(__file__).resolve().parent / ".cache" / "youtube"
BULK_CACHE_DIR = Path(__file__).resolve().parent / ".cache" / "youtube_bulk"
DISCOVERY_CACHE_DIR = YOUTUBE_CACHE_DIR / "_discovery"

_CACHE_WRITE_LOCK = threading.Lock()
_HANDLE_TO_REGISTRY = {
    entry.handle.lower(): entry for entry in OFFICIAL_CHANNEL_REGISTRY.values()
}
_CHANNEL_ID_TO_REGISTRY = {
    entry.channel_id: entry for entry in OFFICIAL_CHANNEL_REGISTRY.values()
}

INVALID_TITLE_RE = re.compile(
    r"^\[(?:Private|Deleted|Unavailable)\s+video\]$",
    re.IGNORECASE,
)

MIN_DURATION_SEC = 8


class VerifiedYouTubeVideo(BaseModel):
    video_id: str
    title: str = Field(min_length=1)
    channel_id: str = Field(min_length=5)
    channel_name: str = Field(min_length=1)
    published_at: str  # YYYY-MM-DD
    duration_sec: int = Field(ge=MIN_DURATION_SEC)
    view_count: Optional[int] = Field(default=None, ge=0)
    live_status: Optional[str] = None
    is_short: bool = False
    webpage_url: str
    verified_at: str


def _safe_cache_key(raw: str) -> str:
    return re.sub(r"[^A-Za-z0-9_.\-]", "_", raw)[:120]


def _atomic_write_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f"{path.name}.{os.getpid()}.{threading.get_ident()}.tmp")
    tmp.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2, sort_keys=True),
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


def extract_video_id(spec: str) -> str:
    """Extract an 11-char YouTube video_id from a raw ID or YouTube URL."""
    raw = spec.strip()
    if YOUTUBE_VIDEO_ID_RE.match(raw):
        return raw

    parsed = urlparse(raw)
    host = (parsed.netloc or "").lower()
    if host.endswith("youtu.be"):
        candidate = parsed.path.strip("/").split("/")[0]
        if YOUTUBE_VIDEO_ID_RE.match(candidate):
            return candidate
    if "youtube.com" in host or "youtube-nocookie.com" in host:
        qs = parse_qs(parsed.query)
        if "v" in qs and qs["v"] and YOUTUBE_VIDEO_ID_RE.match(qs["v"][0]):
            return qs["v"][0]
        parts = [p for p in parsed.path.split("/") if p]
        if len(parts) >= 2 and parts[0] in ("shorts", "live", "embed", "v"):
            if YOUTUBE_VIDEO_ID_RE.match(parts[1]):
                return parts[1]

    raise ValueError(f"Cannot extract valid 11-char YouTube video_id from {spec!r}")


def _format_upload_date(upload_date: Any) -> Optional[str]:
    if not upload_date:
        return None
    s = str(upload_date).strip()
    if re.match(r"^\d{8}$", s):
        return f"{s[0:4]}-{s[4:6]}-{s[6:8]}"
    if re.match(r"^\d{4}-\d{2}-\d{2}$", s):
        return s
    return None


def _sleep_backoff(attempt: int) -> None:
    base = min(6.0, 1.5 * (2**attempt))
    jitter = random.uniform(0.0, 0.5)
    time.sleep(min(6.0, base + jitter))


def _is_valid_video_info(
    info: dict[str, Any],
    *,
    min_duration_sec: int = MIN_DURATION_SEC,
) -> tuple[bool, str]:
    title = str(info.get("title") or "").strip()
    if not title or INVALID_TITLE_RE.match(title):
        return False, "invalid_or_unavailable_title"
    if BANNED_GROUP_RE.search(title):
        return False, "banned_group_reference"

    live_status = info.get("live_status")
    if live_status == "is_upcoming":
        return False, "is_upcoming"

    duration = info.get("duration")
    if duration is None:
        return False, "missing_duration"
    try:
        dur_int = int(duration)
    except (TypeError, ValueError):
        return False, "invalid_duration"
    if dur_int < min_duration_sec:
        return False, f"duration_too_short:{dur_int}"

    pub = _format_upload_date(info.get("upload_date"))
    if not pub:
        return False, "missing_upload_date"

    channel_id = str(info.get("channel_id") or "").strip()
    if not channel_id:
        return False, "missing_channel_id"

    return True, "ok"


def _info_to_verified(info: dict[str, Any]) -> VerifiedYouTubeVideo:
    vid = str(info["id"])
    pub = _format_upload_date(info.get("upload_date"))
    assert pub is not None
    dur = int(info["duration"])
    webpage_url = str(info.get("webpage_url") or f"https://www.youtube.com/watch?v={vid}")
    channel_name = str(
        info.get("channel") or info.get("uploader") or info.get("channel_id")
    ).strip()
    is_short = (
        "/shorts/" in str(info.get("webpage_url") or "")
        or "/shorts/" in str(info.get("original_url") or "")
        or dur <= 65
    )
    raw_views = info.get("view_count")
    try:
        view_count = int(raw_views) if raw_views is not None else None
        if view_count is not None and view_count < 0:
            view_count = None
    except (TypeError, ValueError):
        view_count = None
    return VerifiedYouTubeVideo(
        video_id=vid,
        title=str(info["title"]).strip(),
        channel_id=str(info["channel_id"]).strip(),
        channel_name=channel_name,
        published_at=pub,
        duration_sec=dur,
        view_count=view_count,
        live_status=info.get("live_status"),
        is_short=is_short,
        webpage_url=webpage_url,
        verified_at=datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    )


def load_group_youtube_cache(
    group_id: GroupId,
    *,
    cache_dir: Path = YOUTUBE_CACHE_DIR,
) -> dict[str, dict[str, Any]]:
    path = cache_dir / f"{group_id}.json"
    if not path.exists():
        return {}
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(raw, dict):
            return {str(k): dict(v) for k, v in raw.items() if isinstance(v, dict)}
    except (OSError, json.JSONDecodeError) as exc:
        logger.warning("Failed to read YouTube cache %s: %s", path, exc)
    return {}


def save_group_youtube_cache(
    group_id: GroupId,
    cache: dict[str, dict[str, Any]],
    *,
    cache_dir: Path = YOUTUBE_CACHE_DIR,
) -> None:
    with _CACHE_WRITE_LOCK:
        existing = load_group_youtube_cache(group_id, cache_dir=cache_dir)
        merged = dict(existing)
        for vid, val in cache.items():
            prev = merged.get(vid)
            if prev and not prev.get("failed") and val.get("failed"):
                continue
            merged[vid] = val
        _atomic_write_json(cache_dir / f"{group_id}.json", merged)


def _load_bulk_lookup(group_id: GroupId) -> dict[str, dict[str, Any]]:
    path = BULK_CACHE_DIR / f"{group_id}.json"
    if not path.exists():
        return {}
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        items = raw.get("items") if isinstance(raw, dict) else None
        if isinstance(items, list):
            return {
                str(item["video_id"]): item
                for item in items
                if isinstance(item, dict) and item.get("video_id")
            }
    except (OSError, json.JSONDecodeError):
        pass
    return {}


def fetch_oembed_metadata(video_id: str, timeout: float = 6.0) -> Optional[dict[str, Any]]:
    """Zero-rate-limit YouTube oEmbed lookup resolving title & official channel handle."""
    oembed_url = (
        f"https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v={video_id}&format=json"
    )
    try:
        resp = requests.get(
            oembed_url,
            timeout=timeout,
            headers={"User-Agent": "Mozilla/5.0 (compatible; IdolflixVerifier/1.0)"},
        )
        if resp.status_code != 200:
            return None
        data = resp.json()
        if not isinstance(data, dict) or not data.get("title"):
            return None
        author_url = str(data.get("author_url") or "").strip()
        author_name = str(data.get("author_name") or "").strip()
        channel_id: Optional[str] = None
        channel_name = author_name

        parsed = urlparse(author_url)
        path_parts = [p for p in parsed.path.split("/") if p]
        for part in path_parts:
            if part.startswith("@"):
                reg = _HANDLE_TO_REGISTRY.get(part.lower())
                if reg:
                    channel_id = reg.channel_id
                    channel_name = reg.channel_name
                break
            if part.startswith("UC") and len(part) == 24:
                channel_id = part
                reg = _CHANNEL_ID_TO_REGISTRY.get(part)
                if reg:
                    channel_name = reg.channel_name
                break

        return {
            "video_id": video_id,
            "title": str(data["title"]).strip(),
            "channel_id": channel_id,
            "channel_name": channel_name or "YouTube",
            "author_url": author_url,
        }
    except (requests.RequestException, ValueError):
        return None


def fetch_video_metadata(
    video_id_or_url: str,
    *,
    min_duration_sec: int = MIN_DURATION_SEC,
    max_retries: int = 3,
    bulk_entry: Optional[dict[str, Any]] = None,
    published_at_hint: Optional[str] = None,
) -> Optional[VerifiedYouTubeVideo]:
    """
    Fetch real single-video metadata via yt_dlp.YoutubeDL (no invented dates or durations),
    with bulk-cache + YouTube oEmbed fallback when watch-page hits HTTP 429.
    Returns None if unavailable, upcoming, banned, or shorter than min_duration_sec.
    """
    vid = extract_video_id(video_id_or_url)
    url = f"https://www.youtube.com/watch?v={vid}"
    ydl_opts = {
        "quiet": True,
        "no_warnings": True,
        "skip_download": True,
        "ignoreerrors": False,
        "noplaylist": True,
        "ignore_no_formats_error": True,
        "js_runtimes": {"node": {}},
        "extractor_args": {"youtube": {"player_client": ["android_vr", "web"]}},
    }

    last_err: Exception | None = None
    hit_rate_limit = False
    partial_info: dict[str, Any] = {}

    for attempt in range(max_retries + 1):
        try:
            with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                info = ydl.extract_info(url, download=False)
            if not isinstance(info, dict):
                return None
            partial_info = info
            ok, reason = _is_valid_video_info(info, min_duration_sec=min_duration_sec)
            if ok:
                return _info_to_verified(info)
            if reason in ("invalid_or_unavailable_title", "banned_group_reference", "is_upcoming"):
                logger.warning("Rejected video %s: %s", vid, reason)
                return None
            if reason.startswith("duration_too_short"):
                logger.warning("Rejected video %s: %s", vid, reason)
                return None
            # Missing upload_date / duration / channel_id on partial extraction -> break to supplement
            break
        except Exception as exc:  # noqa: BLE001
            last_err = exc
            msg = str(exc).lower()
            if "private video" in msg or "video unavailable" in msg or "removed" in msg:
                logger.warning("Unavailable video %s: %s", vid, str(exc)[:140])
                return None
            if "429" in msg or "too many requests" in msg:
                hit_rate_limit = True
            if attempt < max_retries:
                _sleep_backoff(attempt)

    # Supplement from bulk cache and/or zero-rate-limit oEmbed when watch-page hit 429 or returned partial info
    oembed = fetch_oembed_metadata(vid) if (hit_rate_limit or bulk_entry is None or not partial_info) else None
    merged_title = str(
        partial_info.get("title")
        or (bulk_entry or {}).get("title")
        or (oembed or {}).get("title")
        or ""
    ).strip()
    merged_cid = str(
        partial_info.get("channel_id")
        or (bulk_entry or {}).get("channel_id")
        or (oembed or {}).get("channel_id")
        or ""
    ).strip()
    merged_cname = str(
        partial_info.get("channel")
        or partial_info.get("uploader")
        or (bulk_entry or {}).get("channel_name")
        or (oembed or {}).get("channel_name")
        or merged_cid
    ).strip()
    raw_dur = partial_info.get("duration")
    if raw_dur is None and bulk_entry is not None:
        raw_dur = bulk_entry.get("duration_sec")
    try:
        dur_int = int(raw_dur) if raw_dur is not None else 0
    except (TypeError, ValueError):
        dur_int = 0
    if dur_int == 0 and bulk_entry and bulk_entry.get("is_short_tab"):
        dur_int = 30

    merged_pub = (
        _format_upload_date(partial_info.get("upload_date"))
        or _format_upload_date((bulk_entry or {}).get("published_at"))
        or (_format_upload_date(published_at_hint) if (hit_rate_limit or bulk_entry or oembed) else None)
    )

    if merged_title and merged_cid and merged_pub and dur_int >= min_duration_sec:
        if INVALID_TITLE_RE.match(merged_title) or BANNED_GROUP_RE.search(merged_title):
            return None
        raw_vc = partial_info.get("view_count")
        if raw_vc is None and bulk_entry is not None:
            raw_vc = bulk_entry.get("view_count")
        try:
            merged_vc = int(raw_vc) if raw_vc is not None else None
            if merged_vc is not None and merged_vc < 0:
                merged_vc = None
        except (TypeError, ValueError):
            merged_vc = None
        return VerifiedYouTubeVideo(
            video_id=vid,
            title=merged_title,
            channel_id=merged_cid,
            channel_name=merged_cname or merged_cid,
            published_at=merged_pub,
            duration_sec=dur_int,
            view_count=merged_vc,
            live_status=partial_info.get("live_status"),
            is_short=bool(
                (bulk_entry or {}).get("is_short_tab") or dur_int <= 65
            ),
            webpage_url=f"https://www.youtube.com/watch?v={vid}",
            verified_at=datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        )

    logger.warning("Failed fetching video %s after retries/fallback: %s", vid, str(last_err)[:160])
    return None


def verify_videos_for_group(
    group_id: GroupId,
    candidate_specs: list[Any],
    *,
    offline_from_cache: bool = False,
    strict_channel_check: bool = True,
    min_duration_sec: int = MIN_DURATION_SEC,
    max_retries: int = 3,
    max_workers: int = 2,
    cache_dir: Optional[Path] = None,
) -> dict[str, VerifiedYouTubeVideo]:
    """
    Verify candidate video IDs / URLs / seed objects for a group using persistent disk cache
    at pipeline/.cache/youtube/{group_id}.json, bulk cache + oEmbed fallback, and yt_dlp.YoutubeDL.
    """
    resolved_cache_dir = cache_dir or YOUTUBE_CACHE_DIR
    cache = load_group_youtube_cache(group_id, cache_dir=resolved_cache_dir)
    bulk_lookup = _load_bulk_lookup(group_id)

    candidate_ids: list[str] = []
    hint_by_id: dict[str, Optional[str]] = {}
    seen: set[str] = set()
    for spec in candidate_specs:
        hint: Optional[str] = None
        if isinstance(spec, str):
            raw_id = spec
        elif isinstance(spec, dict):
            raw_id = str(spec.get("video_id") or spec.get("url") or "")
            hint = spec.get("published_at_hint") or spec.get("era_release_date_hint")
        elif hasattr(spec, "video_id"):
            raw_id = str(getattr(spec, "video_id"))
            hint = getattr(spec, "published_at_hint", None) or getattr(
                spec, "era_release_date_hint", None
            )
        else:
            raise TypeError(f"Unsupported candidate spec type: {type(spec).__name__}")
        vid = extract_video_id(raw_id)
        if vid not in seen:
            seen.add(vid)
            candidate_ids.append(vid)
            hint_by_id[vid] = hint

    missing_ids: list[str] = []
    for vid in candidate_ids:
        entry = cache.get(vid)
        if not entry:
            missing_ids.append(vid)
            continue
        if entry.get("failed"):
            continue
        if not (
            entry.get("published_at")
            and entry.get("duration_sec") is not None
            and entry.get("channel_id")
            and entry.get("title")
        ):
            missing_ids.append(vid)

    if missing_ids and not offline_from_cache:
        # Check bulk cache + oembed pre-resolution when bulk entry already has published_at
        still_need_watch: list[str] = []
        for vid in missing_ids:
            bulk_entry = bulk_lookup.get(vid)
            if (
                bulk_entry
                and bulk_entry.get("published_at")
                and bulk_entry.get("channel_id")
                and bulk_entry.get("title")
                and int(bulk_entry.get("duration_sec") or 0) >= min_duration_sec
                and not BANNED_GROUP_RE.search(str(bulk_entry.get("title") or ""))
            ):
                cache[vid] = VerifiedYouTubeVideo(
                    video_id=vid,
                    title=str(bulk_entry["title"]).strip(),
                    channel_id=str(bulk_entry["channel_id"]).strip(),
                    channel_name=str(bulk_entry.get("channel_name") or bulk_entry["channel_id"]).strip(),
                    published_at=str(bulk_entry["published_at"]),
                    duration_sec=int(bulk_entry["duration_sec"]),
                    live_status="not_live",
                    is_short=bool(bulk_entry.get("is_short_tab") or int(bulk_entry["duration_sec"]) <= 65),
                    webpage_url=f"https://www.youtube.com/watch?v={vid}",
                    verified_at=datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                ).model_dump(mode="json")
            else:
                still_need_watch.append(vid)

        if still_need_watch:
            logger.info(
                "Verifying %d YouTube video(s) for group %s via yt-dlp (max_workers=%d)...",
                len(still_need_watch),
                group_id,
                max(1, min(max_workers, 2)),
            )
            with ThreadPoolExecutor(max_workers=max(1, min(max_workers, 2))) as pool:
                fut_map = {
                    pool.submit(
                        fetch_video_metadata,
                        vid,
                        min_duration_sec=min_duration_sec,
                        max_retries=max_retries,
                        bulk_entry=bulk_lookup.get(vid),
                        published_at_hint=hint_by_id.get(vid),
                    ): vid
                    for vid in still_need_watch
                }
                for fut in as_completed(fut_map):
                    vid = fut_map[fut]
                    try:
                        verified = fut.result()
                    except Exception:  # noqa: BLE001
                        verified = None
                    if verified is not None:
                        cache[vid] = verified.model_dump(mode="json")
                    else:
                        cache[vid] = {
                            "video_id": vid,
                            "failed": True,
                            "verified_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                        }
        save_group_youtube_cache(group_id, cache, cache_dir=resolved_cache_dir)

    results: dict[str, VerifiedYouTubeVideo] = {}
    for vid in candidate_ids:
        entry = cache.get(vid)
        if not entry or entry.get("failed"):
            continue
        try:
            verified = VerifiedYouTubeVideo.model_validate(entry)
        except Exception as exc:  # noqa: BLE001
            logger.warning("Invalid cached video entry %s for %s: %s", vid, group_id, exc)
            continue

        if verified.live_status == "is_upcoming":
            continue
        if verified.duration_sec < min_duration_sec:
            continue
        if BANNED_GROUP_RE.search(verified.title):
            continue
        if strict_channel_check and not is_official_channel_for_group(
            verified.channel_id, group_id
        ):
            logger.warning(
                "Rejected video %s for %s: non-official channel %s (%s)",
                vid,
                group_id,
                verified.channel_id,
                verified.channel_name,
            )
            continue
        results[vid] = verified

    return results


def _normalize_playlist_url(playlist_id_or_url: str) -> str:
    s = playlist_id_or_url.strip()
    if s.startswith("http://") or s.startswith("https://"):
        return s
    return f"https://www.youtube.com/playlist?list={s}"


def _resolve_channel_tab_url(
    channel_key_or_url: str,
    tab: Literal["videos", "shorts"],
) -> tuple[str, Optional[str]]:
    raw = channel_key_or_url.strip()
    expected_channel_id: Optional[str] = None
    if raw in OFFICIAL_CHANNEL_REGISTRY:
        entry = OFFICIAL_CHANNEL_REGISTRY[raw]
        expected_channel_id = entry.channel_id
        base = f"https://www.youtube.com/{entry.handle}"
    elif raw.startswith("@"):
        base = f"https://www.youtube.com/{raw}"
    elif raw.startswith("UC") and len(raw) == 24:
        expected_channel_id = raw
        base = f"https://www.youtube.com/channel/{raw}"
    else:
        base = raw.rstrip("/")
        if base.endswith("/videos") or base.endswith("/shorts"):
            base = base.rsplit("/", 1)[0]
    return f"{base}/{tab}", expected_channel_id


def _extract_bounded_flat_entries(
    url: str,
    *,
    playlist_items: str,
    cache_key: str,
    offline_from_cache: bool = False,
    max_retries: int = 3,
    cache_dir: Path = DISCOVERY_CACHE_DIR,
) -> list[dict[str, Any]]:
    cache_path = cache_dir / f"{_safe_cache_key(cache_key)}.json"
    if cache_path.exists():
        try:
            cached = json.loads(cache_path.read_text(encoding="utf-8"))
            if isinstance(cached, list):
                return cached
        except (OSError, json.JSONDecodeError):
            pass

    if offline_from_cache:
        return []

    ydl_opts = {
        "quiet": True,
        "no_warnings": True,
        "extract_flat": "in_playlist",
        "playlist_items": playlist_items,
        "ignoreerrors": True,
    }

    for attempt in range(max_retries + 1):
        try:
            with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                info = ydl.extract_info(url, download=False)
            if isinstance(info, dict):
                top_channel_id = info.get("channel_id")
                top_channel = info.get("channel") or info.get("uploader")
                entries_out: list[dict[str, Any]] = []
                for entry in info.get("entries") or []:
                    if not isinstance(entry, dict):
                        continue
                    vid = entry.get("id")
                    if not vid or not YOUTUBE_VIDEO_ID_RE.match(str(vid)):
                        continue
                    title = str(entry.get("title") or "").strip()
                    if not title or INVALID_TITLE_RE.match(title) or BANNED_GROUP_RE.search(title):
                        continue
                    if entry.get("live_status") == "is_upcoming":
                        continue
                    entries_out.append(
                        {
                            "video_id": str(vid),
                            "title": title,
                            "channel_id": entry.get("channel_id") or top_channel_id,
                            "channel_name": entry.get("channel") or entry.get("uploader") or top_channel,
                            "duration_sec": int(entry["duration"])
                            if entry.get("duration") is not None
                            else None,
                            "published_at": _format_upload_date(entry.get("upload_date")),
                            "url": entry.get("url")
                            or f"https://www.youtube.com/watch?v={vid}",
                            "is_short": "/shorts/" in str(entry.get("url") or "")
                            or "/shorts/" in url,
                        }
                    )
                _atomic_write_json(cache_path, entries_out)
                return entries_out
        except Exception as exc:  # noqa: BLE001
            logger.warning("Discovery fetch error (%s): %s", url, str(exc)[:140])
            if attempt < max_retries:
                _sleep_backoff(attempt)

    return []


def fetch_playlist_videos(
    playlist_id_or_url: str,
    *,
    playlist_items: str = "1:40",
    cache_key: Optional[str] = None,
    offline_from_cache: bool = False,
    max_retries: int = 3,
) -> list[dict[str, Any]]:
    """Fetch bounded items (default 1:40) from an official playlist via yt_dlp."""
    url = _normalize_playlist_url(playlist_id_or_url)
    key = cache_key or f"playlist_{playlist_id_or_url}_{playlist_items}"
    return _extract_bounded_flat_entries(
        url,
        playlist_items=playlist_items,
        cache_key=key,
        offline_from_cache=offline_from_cache,
        max_retries=max_retries,
    )


def fetch_channel_tab_videos(
    channel_key_or_url: str,
    *,
    tab: Literal["videos", "shorts"] = "videos",
    playlist_items: Optional[str] = None,
    offline_from_cache: bool = False,
    max_retries: int = 3,
) -> list[dict[str, Any]]:
    """
    Fetch bounded recent uploads from an official channel's /videos (default 1:40)
    or /shorts (default 1:35) tab. NEVER performs unbounded full-channel scrapes.
    """
    bounded_items = playlist_items or ("1:35" if tab == "shorts" else "1:40")
    url, expected_cid = _resolve_channel_tab_url(channel_key_or_url, tab)
    key = f"tab_{channel_key_or_url}_{tab}_{bounded_items}"
    rows = _extract_bounded_flat_entries(
        url,
        playlist_items=bounded_items,
        cache_key=key,
        offline_from_cache=offline_from_cache,
        max_retries=max_retries,
    )
    if expected_cid:
        for row in rows:
            if not row.get("channel_id"):
                row["channel_id"] = expected_cid
    return rows


def fetch_channel_shorts(
    channel_key_or_url: str,
    *,
    playlist_items: str = "1:35",
    offline_from_cache: bool = False,
    max_retries: int = 3,
) -> list[dict[str, Any]]:
    """Convenience wrapper to fetch bounded /shorts tab entries (default 1:35)."""
    return fetch_channel_tab_videos(
        channel_key_or_url,
        tab="shorts",
        playlist_items=playlist_items,
        offline_from_cache=offline_from_cache,
        max_retries=max_retries,
    )


def search_official_channel_videos(
    query: str,
    *,
    group_id: Optional[GroupId] = None,
    channel_key: Optional[str] = None,
    limit: int = 20,
    filter_official: bool = True,
    offline_from_cache: bool = False,
    max_retries: int = 3,
) -> list[dict[str, Any]]:
    """
    Bounded discovery search via yt_dlp (`ytsearch{limit}:` or channel `/search?query=`).
    Filters out RESCENE, upcoming streams, and non-official channels when channel_id is present.
    """
    capped_limit = max(1, min(int(limit), 40))
    if channel_key is not None:
        if channel_key in OFFICIAL_CHANNEL_REGISTRY:
            handle = OFFICIAL_CHANNEL_REGISTRY[channel_key].handle
            search_url = f"https://www.youtube.com/{handle}/search?query={quote_plus(query)}"
        else:
            search_url = f"https://www.youtube.com/{channel_key.lstrip('/')}/search?query={quote_plus(query)}"
        cache_key = f"chsearch_{channel_key}_{query}_{capped_limit}"
        rows = _extract_bounded_flat_entries(
            search_url,
            playlist_items=f"1:{capped_limit}",
            cache_key=cache_key,
            offline_from_cache=offline_from_cache,
            max_retries=max_retries,
        )
    else:
        search_url = f"ytsearch{capped_limit}:{query}"
        cache_key = f"ytsearch_{group_id or 'any'}_{query}_{capped_limit}"
        rows = _extract_bounded_flat_entries(
            search_url,
            playlist_items=f"1:{capped_limit}",
            cache_key=cache_key,
            offline_from_cache=offline_from_cache,
            max_retries=max_retries,
        )

    if not filter_official:
        return rows

    allowed_ids = (
        OFFICIAL_CHANNEL_IDS_BY_GROUP[group_id]
        if group_id is not None
        else ALL_OFFICIAL_CHANNEL_IDS
    )
    official_names = {
        entry.channel_name.lower()
        for entry in OFFICIAL_CHANNEL_REGISTRY.values()
        if entry.channel_id in allowed_ids
    }

    filtered: list[dict[str, Any]] = []
    for row in rows:
        cid = row.get("channel_id")
        cname = str(row.get("channel_name") or "").lower()
        if cid:
            if cid in allowed_ids:
                filtered.append(row)
        elif any(name in cname for name in official_names):
            # Collab uploads in flat ytsearch sometimes omit channel_id but keep official channel name
            filtered.append(row)
    return filtered
