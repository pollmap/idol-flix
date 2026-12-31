"""V8 100% CORS-Free Local WebP Gallery Mirror for IVE & IZ*ONE (`@photos-4th`).

Mirrors every non-CORS external real photograph (`dbkpop.com`, `ive-official.com`,
`arcpublishing.com`, `mk.co.kr`, `cdn.livedoor.jp`, `content-jp.umgi.net`, etc.)
into `web/public/media/{ive,izone}/gallery/{sha1_12}.webp` with:
  - Pillow EXIF transpose + Lanczos resize ONLY when max(w, h) > 1600px
  - WebP quality=82, method=4 (crisp visual fidelity, compact GitHub Pages footprint)
  - Exact verified width & height written back to item metadata
  - Strict quality floor: drops any image with min(w, h) < 500 or aspect ratio > 2.25
  - 64-bit dHash near-duplicate suppression (Hamming distance <= 3) keeping higher-res cut
  - Orphan `.webp` cleanup so `web/public/media/{gid}/gallery/` stays 100% in sync
  - Guarantees `cors_download: true` on 100% of real photos
"""

from __future__ import annotations

import hashlib
import io
import os
import threading
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any, Optional

import requests
from PIL import Image, ImageOps
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

ROOT_DIR = Path(__file__).resolve().parent.parent
WEB_PUBLIC_DIR = ROOT_DIR / "web" / "public"

UA_BROWSER = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

_TLS = threading.local()


def _get_session() -> requests.Session:
    sess = getattr(_TLS, "sess", None)
    if sess is None:
        sess = requests.Session()
        retry = Retry(
            total=3,
            backoff_factor=0.4,
            status_forcelist=(429, 500, 502, 503, 504),
            allowed_methods=frozenset(["GET"]),
        )
        adapter = HTTPAdapter(pool_connections=20, pool_maxsize=20, max_retries=retry)
        sess.mount("https://", adapter)
        sess.mount("http://", adapter)
        sess.headers.update({"User-Agent": UA_BROWSER})
        _TLS.sess = sess
    return sess


def _url_hash_name(url: str) -> str:
    norm = url.strip().split("?")[0].rstrip("/").lower()
    return hashlib.sha1(norm.encode("utf-8")).hexdigest()[:12] + ".webp"


def _compute_dhash64(im: Image.Image) -> int:
    small = im.convert("L").resize((9, 8), Image.Resampling.BILINEAR)
    px = list(small.getdata())
    bits = 0
    for row in range(8):
        off = row * 9
        for col in range(8):
            bits = (bits << 1) | (1 if px[off + col] > px[off + col + 1] else 0)
    return bits


def _hamming64(a: int, b: int) -> int:
    return (a ^ b).bit_count()


def _referer_for_url(url: str, fallback: str = "") -> str:
    if fallback:
        return fallback
    low = url.lower()
    if "mk.co.kr" in low:
        return "https://www.mk.co.kr/"
    if "kstyle" in low or "livedoor" in low:
        return "https://kstyle.com/"
    if "chosun" in low or "arcpublishing" in low:
        return "https://www.chosun.com/"
    if "dbkpop.com" in low:
        return "https://dbkpop.com/"
    if "ive-official.com" in low:
        return "https://ive-official.com/"
    if "umgi.net" in low:
        return "https://www.universal-music.co.jp/izone/"
    return "https://pollmap.github.io/idol-flix/"


def _download_and_save_webp(
    url: str,
    dest_path: Path,
    *,
    referer: str = "",
    max_edge: int = 1600,
    quality: int = 82,
    min_dim: int = 500,
    max_aspect_ratio: float = 2.25,
) -> tuple[str, int, int, int]:
    """
    Ensure `dest_path` exists as a verified WebP meeting all V8 resolution & aspect gates.
    Returns `(status, width, height, dhash64)` where status is:
      - 'cached': already on disk and valid
      - 'downloaded': freshly fetched & encoded
      - 'lowres': rejected (min(w,h) < min_dim)
      - 'bad_aspect': rejected (aspect ratio > max_aspect_ratio)
      - 'failed': network/decode error
    """
    if dest_path.exists() and dest_path.stat().st_size > 1024:
        try:
            with Image.open(dest_path) as im:
                w, h = im.size
                if min(w, h) < min_dim:
                    return ("lowres", w, h, 0)
                if max(w / h, h / w) > max_aspect_ratio:
                    return ("bad_aspect", w, h, 0)
                dh = _compute_dhash64(im)
                return ("cached", w, h, dh)
        except Exception:
            try:
                dest_path.unlink(missing_ok=True)
            except OSError:
                pass

    sess = _get_session()
    try:
        r = sess.get(
            url,
            headers={"Referer": _referer_for_url(url, referer), "Accept": "image/avif,image/webp,image/*,*/*;q=0.8"},
            timeout=18,
        )
        if r.status_code != 200 or len(r.content) < 1024:
            return ("failed", 0, 0, 0)
        with Image.open(io.BytesIO(r.content)) as raw_im:
            im = ImageOps.exif_transpose(raw_im)
            if im.mode in ("RGBA", "LA", "P"):
                bg = Image.new("RGB", im.size, (255, 255, 255))
                if im.mode == "P":
                    im = im.convert("RGBA")
                bg.paste(im, mask=im.split()[-1] if im.mode in ("RGBA", "LA") else None)
                im = bg
            elif im.mode != "RGB":
                im = im.convert("RGB")

            w, h = im.size
            if min(w, h) < min_dim:
                return ("lowres", w, h, 0)
            if max(w / h, h / w) > max_aspect_ratio:
                return ("bad_aspect", w, h, 0)

            if max(w, h) > max_edge:
                scale = max_edge / float(max(w, h))
                nw = max(min_dim, int(round(w * scale)))
                nh = max(min_dim, int(round(h * scale)))
                im = im.resize((nw, nh), Image.Resampling.LANCZOS)
                w, h = im.size

            if min(w, h) < min_dim:
                return ("lowres", w, h, 0)

            dh = _compute_dhash64(im)
            dest_path.parent.mkdir(parents=True, exist_ok=True)
            tmp = dest_path.with_name(f"{dest_path.name}.{os.getpid()}.{threading.get_ident()}.tmp")
            im.save(tmp, format="WEBP", quality=quality, method=4)
            os.replace(tmp, dest_path)
            return ("downloaded", w, h, dh)
    except Exception:
        return ("failed", 0, 0, 0)


def localize_non_cors_real_photos(
    group_id: str,
    items: list[dict[str, Any]],
    *,
    max_edge: int = 1600,
    quality: int = 82,
    min_dim: int = 500,
    max_aspect_ratio: float = 2.25,
    max_workers: int = 14,
    prune_orphans: bool = True,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """
    Mirror all non-CORS external real photos in `items` into `web/public/media/{group_id}/gallery/`,
    verify exact Pillow dims >= min_dim, suppress perceptual near-duplicates (dHash <= 3),
    and prune orphaned `.webp` files.
    """
    gallery_dir = WEB_PUBLIC_DIR / "media" / group_id / "gallery"
    gallery_dir.mkdir(parents=True, exist_ok=True)

    # Split items into: passthrough (already local or CORS-* or video_still) vs needs_localization
    needs_loc: list[tuple[int, dict[str, Any], str, Path]] = []
    for idx, it in enumerate(items):
        ptype = str(it.get("photo_type") or "")
        full_u = str(it.get("full_url") or "").strip()
        is_cors = bool(it.get("cors_download"))
        if ptype == "video_still" or not full_u.startswith("http") or is_cors:
            continue
        fname = _url_hash_name(full_u)
        needs_loc.append((idx, it, fname, gallery_dir / fname))

    print(
        f"  [LOCALIZE {group_id}] mirroring {len(needs_loc)} non-CORS real photos -> {gallery_dir.relative_to(ROOT_DIR)} ...",
        flush=True,
    )

    stats: dict[str, Any] = {
        "candidates": len(needs_loc),
        "cached": 0,
        "downloaded": 0,
        "dropped_lowres": 0,
        "dropped_aspect": 0,
        "dropped_failed": 0,
        "dropped_near_dup": 0,
        "orphans_removed": 0,
    }

    results: dict[int, tuple[str, int, int, int, str]] = {}

    def _job(entry: tuple[int, dict[str, Any], str, Path]) -> tuple[int, str, int, int, int, str]:
        idx, it, fname, dest = entry
        full_u = str(it.get("full_url") or "").strip()
        ref = str(it.get("_referer") or "")
        st, w, h, dh = _download_and_save_webp(
            full_u,
            dest,
            referer=ref,
            max_edge=max_edge,
            quality=quality,
            min_dim=min_dim,
            max_aspect_ratio=max_aspect_ratio,
        )
        return (idx, st, w, h, dh, fname)

    done = 0
    with ThreadPoolExecutor(max_workers=max_workers) as pool:
        futs = [pool.submit(_job, e) for e in needs_loc]
        for fut in as_completed(futs):
            idx, st, w, h, dh, fname = fut.result()
            results[idx] = (st, w, h, dh, fname)
            if st == "cached":
                stats["cached"] += 1
            elif st == "downloaded":
                stats["downloaded"] += 1
            elif st == "lowres":
                stats["dropped_lowres"] += 1
            elif st == "bad_aspect":
                stats["dropped_aspect"] += 1
            else:
                stats["dropped_failed"] += 1
            done += 1
            if done % 200 == 0 or done == len(needs_loc):
                print(
                    f"    [LOCALIZE {group_id}] {done}/{len(needs_loc)} "
                    f"(cached={stats['cached']}, dl={stats['downloaded']}, "
                    f"lowres={stats['dropped_lowres']}, aspect={stats['dropped_aspect']}, fail={stats['dropped_failed']})",
                    flush=True,
                )

    # Perceptual near-duplicate suppression among localized items (prefer higher pixel area, then earlier item)
    # Track kept dHashes per (shot_scope_or_member_bucket) so identical syndicated shots don't repeat.
    loc_valid_indices = [
        idx for idx, (st, _w, _h, _dh, _fn) in results.items() if st in ("cached", "downloaded")
    ]
    # Sort descending by pixel area so highest-res version wins on near-duplicate collision
    loc_valid_indices.sort(
        key=lambda i: (results[i][1] * results[i][2], -i),
        reverse=True,
    )
    accepted_dhashes: list[int] = []
    accepted_loc_indices: set[int] = set()
    for idx in loc_valid_indices:
        dh = results[idx][3]
        if dh != 0 and any(_hamming64(dh, prev) <= 3 for prev in accepted_dhashes):
            stats["dropped_near_dup"] += 1
            continue
        if dh != 0:
            accepted_dhashes.append(dh)
        accepted_loc_indices.add(idx)

    out_items: list[dict[str, Any]] = []
    referenced_files: set[str] = set()
    for idx, it in enumerate(items):
        if idx in results:
            if idx not in accepted_loc_indices:
                continue
            _st, w, h, _dh, fname = results[idx]
            rel_path = f"media/{group_id}/gallery/{fname}"
            new_it = dict(it)
            new_it["thumb_url"] = rel_path
            new_it["full_url"] = rel_path
            new_it["width"] = w
            new_it["height"] = h
            new_it["cors_download"] = True
            new_it.pop("_referer", None)
            out_items.append(new_it)
            referenced_files.add(fname)
        else:
            out_items.append(it)

    if prune_orphans:
        for fp in gallery_dir.glob("*.webp"):
            if fp.name not in referenced_files:
                try:
                    fp.unlink()
                    stats["orphans_removed"] += 1
                except OSError:
                    pass

    total_bytes = sum(fp.stat().st_size for fp in gallery_dir.glob("*.webp"))
    stats["kept_localized"] = len(referenced_files)
    stats["total_gallery_mb"] = round(total_bytes / (1024 * 1024), 2)
    print(
        f"  [LOCALIZE {group_id}] DONE: kept={stats['kept_localized']} WebP files "
        f"({stats['total_gallery_mb']:.2f} MB), near_dup_dropped={stats['dropped_near_dup']}, "
        f"orphans_removed={stats['orphans_removed']}",
        flush=True,
    )
    return out_items, stats
