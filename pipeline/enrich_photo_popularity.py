"""
Enrich real YouTube `view_count` and deterministic `popularity_score` across all 4 groups'
`photos_gallery.json` files (kiiikiii, illit, ive, izone).

Can run standalone:
    python -X utf8 pipeline/enrich_photo_popularity.py

And is automatically invoked by `pipeline/build_idol_catalog.py` (and therefore by
`pipeline/refresh_latest.py` and the 6-hour scheduled GitHub Actions workflow) so
`photos_gallery.json` popularity metadata stays continuously fresh and never regresses
on clean CI runners.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import re
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Optional

ROOT_DIR = Path(__file__).resolve().parent.parent
DEFAULT_DATA_DIR = ROOT_DIR / "data"
DEFAULT_WEB_PUBLIC_DATA_DIR = ROOT_DIR / "web" / "public" / "data"
CACHE_DIR = ROOT_DIR / "pipeline" / ".cache"

ACTIVE_GROUPS: tuple[str, ...] = ("kiiikiii", "illit", "ive", "izone")
REAL_PHOTO_TYPES: frozenset[str] = frozenset(
    {"official_concept", "editorial_magazine", "event_press", "stage_photo", "album_goods"}
)
_KST = timezone(timedelta(hours=9))
_YT_VID_FROM_URL_RE = re.compile(r"i\.ytimg\.com/vi/([A-Za-z0-9_-]{11})/")
_YT_VID_FROM_WATCH_RE = re.compile(r"(?:[?&]v=|youtu\.be/|/shorts/)([A-Za-z0-9_-]{11})")

logger = logging.getLogger(__name__)


def _atomic_write_json(path: Path, payload: Any, *, compact: bool = True) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f"{path.name}.{os.getpid()}.{threading.get_ident()}.tmp")
    if compact:
        text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    else:
        text = json.dumps(payload, ensure_ascii=False, indent=2)
    tmp.write_text(text, encoding="utf-8")
    os.replace(tmp, path)


def _load_json(path: Path, default: Any) -> Any:
    if not path.exists():
        return default
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return default


def _safe_pos_int(val: Any) -> Optional[int]:
    if val is None or isinstance(val, bool):
        return None
    try:
        iv = int(val)
        return iv if iv > 0 else None
    except (TypeError, ValueError):
        return None


def _extract_yt_vid(url: Optional[str]) -> Optional[str]:
    if not url:
        return None
    s = str(url)
    m = _YT_VID_FROM_URL_RE.search(s)
    if m:
        return m.group(1)
    m2 = _YT_VID_FROM_WATCH_RE.search(s)
    if m2:
        return m2.group(1)
    return None


def _percentile(sorted_vals: list[int], pct: float, fallback: int) -> int:
    if not sorted_vals:
        return fallback
    idx = int(round((len(sorted_vals) - 1) * pct))
    idx = max(0, min(len(sorted_vals) - 1, idx))
    return int(sorted_vals[idx])


def _recency_bonus(date_str: Optional[str]) -> int:
    """Small deterministic tie-breaker (0..8000) favoring newer 2024-2026 releases."""
    if not date_str:
        return 0
    m = re.match(r"^(\d{4})-(\d{2})-(\d{2})", str(date_str))
    if not m:
        return 0
    y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
    days_since_2018 = max(0, (y - 2018) * 365 + (mo - 1) * 30 + d)
    return min(8000, days_since_2018 * 2)


def _collect_cache_view_counts(cache_root: Optional[Path] = None) -> dict[str, int]:
    """Harvest all real YouTube view_counts available in pipeline/.cache/ (gracefully optional on CI)."""
    c_root = cache_root if cache_root is not None else CACHE_DIR
    vc_map: dict[str, int] = {}
    if not c_root.exists():
        return vc_map

    def _absorb(vid: Any, vc: Any) -> None:
        if not isinstance(vid, str) or len(vid) != 11:
            return
        iv = _safe_pos_int(vc)
        if iv is not None and iv > vc_map.get(vid, 0):
            vc_map[vid] = iv

    for fp in c_root.rglob("*.json"):
        raw = _load_json(fp, None)
        if raw is None:
            continue
        stack = [raw]
        while stack:
            cur = stack.pop()
            if isinstance(cur, dict):
                vid = cur.get("video_id") or cur.get("id")
                if vid is not None and "view_count" in cur:
                    _absorb(vid, cur.get("view_count"))
                for k, v in cur.items():
                    if isinstance(v, dict):
                        if len(k) == 11 and "view_count" in v:
                            _absorb(k, v.get("view_count"))
                        stack.append(v)
                    elif isinstance(v, list):
                        stack.append(v)
            elif isinstance(cur, list):
                for el in cur:
                    if isinstance(el, (dict, list)):
                        stack.append(el)
    return vc_map


def _collect_group_data_view_counts(
    data_dir: Path,
    gid: str,
    base_vc_map: dict[str, int],
) -> tuple[dict[str, int], dict[str, str], dict[str, str]]:
    """
    Build {video_id: real_view_count} and {video_id: published_at} from archive.json,
    fancams.json, catalog.json, live_feed.json, and base cache map, plus
    {local_src_path: video_id} from photos.json for locally cropped YT stills.
    """
    vc_map = dict(base_vc_map)
    date_map: dict[str, str] = {}
    gdir = data_dir / "groups" / gid

    def _absorb_item(obj: Any) -> None:
        if not isinstance(obj, dict):
            return
        vid = obj.get("video_id")
        if not isinstance(vid, str) or len(vid) != 11:
            return
        iv = _safe_pos_int(obj.get("view_count"))
        if iv is not None and iv > vc_map.get(vid, 0):
            vc_map[vid] = iv
        pub = obj.get("published_at")
        if isinstance(pub, str) and re.match(r"^\d{4}-\d{2}-\d{2}$", pub) and vid not in date_map:
            date_map[vid] = pub

    for fn, list_key in (
        ("fancams.json", "items"),
        ("catalog.json", "videos"),
        ("archive.json", "items"),
    ):
        raw = _load_json(gdir / fn, {})
        for it in raw.get(list_key) or []:
            _absorb_item(it)

    lf = _load_json(gdir / "live_feed.json", {})
    for key in ("latest_uploads", "trending_velocity", "top_viewed"):
        for it in lf.get(key) or []:
            _absorb_item(it)

    local_src_to_vid: dict[str, str] = {}
    photos_raw = _load_json(gdir / "photos.json", {})
    for ph in photos_raw.get("items") or []:
        if not isinstance(ph, dict):
            continue
        src = str(ph.get("src") or "").strip()
        vid = _extract_yt_vid(ph.get("source_url"))
        if src and vid:
            local_src_to_vid[src] = vid

    return vc_map, date_map, local_src_to_vid


def enrich_group_photo_gallery(
    data_dir: Path,
    gid: str,
    *,
    cache_vc_map: Optional[dict[str, int]] = None,
    now_kst_iso: Optional[str] = None,
) -> Optional[dict[str, Any]]:
    """
    Enrich `data_dir/groups/{gid}/photos_gallery.json` in-place with real `view_count`
    (for YouTube-sourced stills) and deterministic integer `popularity_score` (for every item).
    """
    gallery_path = data_dir / "groups" / gid / "photos_gallery.json"
    if not gallery_path.exists():
        return None

    gallery = _load_json(gallery_path, None)
    if not isinstance(gallery, dict) or not isinstance(gallery.get("items"), list):
        return None

    base_map = cache_vc_map if cache_vc_map is not None else _collect_cache_view_counts()
    vc_map, date_map, local_src_to_vid = _collect_group_data_view_counts(data_dir, gid, base_map)

    items: list[dict[str, Any]] = gallery["items"]

    # Pass 1: resolve real YouTube view_count & hydrate missing/blank gallery dates
    resolved_vcs: list[Optional[int]] = []
    matched_vcs_sorted: list[int] = []
    yt_count = 0
    yt_with_vc = 0

    for it in items:
        full_url = str(it.get("full_url") or "")
        thumb_url = str(it.get("thumb_url") or "")
        ptype = str(it.get("photo_type") or "")
        if ptype in REAL_PHOTO_TYPES:
            vid = None
        else:
            vid = _extract_yt_vid(full_url) or _extract_yt_vid(thumb_url) or local_src_to_vid.get(full_url)
        prev_vc = _safe_pos_int(it.get("view_count"))

        if vid is not None:
            yt_count += 1
            if vid in date_map and (not it.get("date") or not re.match(r"^\d{4}-\d{2}-\d{2}$", str(it.get("date")))):
                it["date"] = date_map[vid]
            live_vc = vc_map.get(vid)
            best_vc = max(prev_vc or 0, live_vc or 0)
            if best_vc > 0:
                resolved_vcs.append(best_vc)
                matched_vcs_sorted.append(best_vc)
                yt_with_vc += 1
            else:
                resolved_vcs.append(None)
        else:
            # Non-YouTube official/editorial/Wikimedia photo — never assign fake YouTube view_count
            resolved_vcs.append(None)

    matched_vcs_sorted.sort()

    # Calibrate non-YouTube flagship concept/editorial tiers against this group's real view distribution
    p30 = _percentile(matched_vcs_sorted, 0.30, 15_000)
    p45 = _percentile(matched_vcs_sorted, 0.45, 35_000)
    p50 = _percentile(matched_vcs_sorted, 0.50, 50_000)
    p60 = _percentile(matched_vcs_sorted, 0.60, 80_000)
    p80 = _percentile(matched_vcs_sorted, 0.80, 250_000)
    p81 = _percentile(matched_vcs_sorted, 0.81, 275_000)
    p83 = _percentile(matched_vcs_sorted, 0.83, 320_000)
    p84 = _percentile(matched_vcs_sorted, 0.84, 350_000)
    p85 = _percentile(matched_vcs_sorted, 0.85, 385_000)
    p86 = _percentile(matched_vcs_sorted, 0.86, 420_000)
    p88 = _percentile(matched_vcs_sorted, 0.88, 520_000)
    p92 = _percentile(matched_vcs_sorted, 0.92, 850_000)

    unmatched_yt_base = {
        "official_concept": p60,
        "album_goods": p55 if (p55 := (p50 + p60) // 2) else p50,
        "editorial_press": p50,
        "stage_fancam": p45,
        "behind_daily": p30,
    }

    # Pass 2: write real `view_count` (only when real > 0) and deterministic `popularity_score` (all items)
    for it, vc in zip(items, resolved_vcs):
        full_url = str(it.get("full_url") or "")
        source_name = str(it.get("source_name") or "")
        cat = str(it.get("category") or "behind_daily")
        w = int(it.get("width") or 0)
        h = int(it.get("height") or 0)
        res_bonus = min(40_000, (w * h) // 120)
        rec_bonus = _recency_bonus(it.get("date"))

        if vc is not None and vc > 0:
            it["view_count"] = int(vc)
            it["popularity_score"] = int(vc)
        else:
            it.pop("view_count", None)
            ptype = str(it.get("photo_type") or "")
            is_yt = (ptype == "video_still") or ("i.ytimg.com" in full_url) or ("i.ytimg.com" in str(it.get("thumb_url") or ""))
            if is_yt:
                base = unmatched_yt_base.get(cat, p30)
                it["popularity_score"] = max(1, int(base + (res_bonus // 4) + rec_bonus))
            else:
                low_url = full_url.lower()
                low_src = source_name.lower()
                if "concept_sets/" in low_url or low_url.endswith("/hero.jpg"):
                    base = p92
                elif ptype == "official_concept" or (
                    "cloudfront.net" in low_url
                    or "kiiikiii.kr" in low_url
                    or "belift" in low_src
                    or "kiiikiii official" in low_src
                    or "ive official" in low_src
                    or "dbkpop" in low_src
                ):
                    base = p88
                elif ptype == "editorial_magazine":
                    base = p86
                elif ptype == "album_goods" or cat == "album_goods" or "apple music" in low_src or "lightstick" in low_url:
                    base = p85
                elif not full_url.startswith("http"):
                    base = p84
                elif ptype == "stage_photo":
                    base = p83
                elif ptype == "event_press":
                    base = p81
                elif "wikimedia" in low_url or "wikimedia" in low_src:
                    base = p80
                else:
                    base = p80
                it["popularity_score"] = max(1, int(base + res_bonus + rec_bonus))

    if now_kst_iso:
        gallery["updated_at"] = now_kst_iso
    elif not gallery.get("updated_at"):
        gallery["updated_at"] = datetime.now(_KST).isoformat(timespec="seconds")

    _atomic_write_json(gallery_path, gallery, compact=True)

    scores = [int(it["popularity_score"]) for it in items]
    top_preview = sorted(items, key=lambda x: x["popularity_score"], reverse=True)[:3]
    return {
        "group_id": gid,
        "total_items": len(items),
        "yt_items": yt_count,
        "yt_with_real_view_count": yt_with_vc,
        "non_yt_items": len(items) - yt_count,
        "score_min": min(scores) if scores else 0,
        "score_max": max(scores) if scores else 0,
        "p92_anchor": p92,
        "top3": [
            (x["id"], x["category"], x.get("view_count"), x["popularity_score"], x["title_ko"][:40])
            for x in top_preview
        ],
    }


def enrich_all_photo_galleries(
    data_dir: Path | None = None,
    *,
    mirror_dir: Path | None = None,
    cache_root: Path | None = None,
) -> dict[str, Any]:
    """Enrich all 4 groups' photos_gallery.json and optionally sync byte-identically to mirror_dir."""
    src_dir = data_dir or DEFAULT_DATA_DIR
    now_kst_iso = datetime.now(_KST).isoformat(timespec="seconds")
    cache_vc_map = _collect_cache_view_counts(cache_root=cache_root)

    summary: dict[str, Any] = {
        "updated_at": now_kst_iso,
        "cache_view_counts_loaded": len(cache_vc_map),
        "groups": {},
    }
    for gid in ACTIVE_GROUPS:
        res = enrich_group_photo_gallery(
            src_dir,
            gid,
            cache_vc_map=cache_vc_map,
            now_kst_iso=now_kst_iso,
        )
        if res is not None:
            summary["groups"][gid] = res
            if mirror_dir is not None:
                src_fp = src_dir / "groups" / gid / "photos_gallery.json"
                dst_fp = mirror_dir / "groups" / gid / "photos_gallery.json"
                dst_fp.parent.mkdir(parents=True, exist_ok=True)
                data_bytes = src_fp.read_bytes()
                tmp = dst_fp.with_name(f"{dst_fp.name}.{os.getpid()}.tmp")
                tmp.write_bytes(data_bytes)
                os.replace(tmp, dst_fp)
                assert hashlib.sha256(src_fp.read_bytes()).hexdigest() == hashlib.sha256(dst_fp.read_bytes()).hexdigest()

    return summary


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    res = enrich_all_photo_galleries(
        data_dir=DEFAULT_DATA_DIR,
        mirror_dir=DEFAULT_WEB_PUBLIC_DATA_DIR,
    )
    print(json.dumps(res, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
