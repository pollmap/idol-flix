"""Offline tests for thumbnail probe rules (0 mqdefault) and raster brand PNG assets."""

from __future__ import annotations

import json
import re
from pathlib import Path

import numpy as np
from PIL import Image

from pipeline.models import (
    GROUP_ORDER,
    CoverageReport,
    GroupArchive,
    GroupCatalog,
    UnifiedCoverageReport,
)

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
DATA_DIR = REPO_ROOT / "data"
WEB_PUBLIC_DIR = REPO_ROOT / "web" / "public"
WEB_PUBLIC_DATA_DIR = WEB_PUBLIC_DIR / "data"
WEB_DIST_DIR = REPO_ROOT / "web" / "dist"
THUMB_CACHE_PATH = REPO_ROOT / "pipeline" / ".cache" / "thumbnail_probe_cache.json"

ALLOWED_THUMB_RE = re.compile(
    r"^https://i\.ytimg\.com/vi/[A-Za-z0-9_-]{11}/(?:maxresdefault|sddefault|hqdefault)\.jpg$"
)


def test_zero_mqdefault_anywhere_in_data_and_cache() -> None:
    for root in (DATA_DIR, WEB_PUBLIC_DATA_DIR):
        for fp in root.rglob("*.json"):
            text = fp.read_text(encoding="utf-8")
            assert "mqdefault.jpg" not in text, f"Forbidden mqdefault.jpg in {fp}"

    if THUMB_CACHE_PATH.exists():
        assert "mqdefault.jpg" not in THUMB_CACHE_PATH.read_text(encoding="utf-8")


def test_thumbnail_probe_stats_and_video_urls() -> None:
    unified = UnifiedCoverageReport.model_validate(
        json.loads((DATA_DIR / "unified_coverage.json").read_text(encoding="utf-8"))
    )
    assert unified.overall_thumbnail_probe.mq_count == 0
    assert unified.overall_thumbnail_probe.optimistic_fallback_count == 0
    assert unified.overall_thumbnail_probe.verified_live_count >= 800

    for gid in GROUP_ORDER:
        g_dir = DATA_DIR / "groups" / gid
        cov = CoverageReport.model_validate(
            json.loads((g_dir / "coverage_report.json").read_text(encoding="utf-8"))
        )
        assert cov.thumbnail_probe_stats.mq_count == 0
        assert cov.thumbnail_probe_stats.optimistic_fallback_count == 0

        catalog = GroupCatalog.model_validate(
            json.loads((g_dir / "catalog.json").read_text(encoding="utf-8"))
        )
        for v in catalog.videos:
            assert ALLOWED_THUMB_RE.match(v.thumbnail_url), f"Bad thumb URL: {v.thumbnail_url}"
            assert ALLOWED_THUMB_RE.match(v.hq_thumbnail_url), f"Bad hq thumb URL: {v.hq_thumbnail_url}"

        archive = GroupArchive.model_validate(
            json.loads((g_dir / "archive.json").read_text(encoding="utf-8"))
        )
        for item in archive.items:
            assert ALLOWED_THUMB_RE.match(item.thumbnail_url), f"Bad archive thumb URL: {item.thumbnail_url}"
            assert ALLOWED_THUMB_RE.match(item.hq_thumbnail_url), f"Bad archive hq thumb URL: {item.hq_thumbnail_url}"


def test_zero_svg_files_and_all_brand_assets_luminance() -> None:
    assert list(WEB_PUBLIC_DIR.rglob("*.svg")) == []
    if WEB_DIST_DIR.exists():
        assert list(WEB_DIST_DIR.rglob("*.svg")) == []

    required_files = [
        WEB_PUBLIC_DIR / "favicon.ico",
        WEB_PUBLIC_DIR / "og-image.png",
        WEB_PUBLIC_DIR / "manifest.webmanifest",
        WEB_PUBLIC_DIR / "brand" / "idolflix-logo.png",
        WEB_PUBLIC_DIR / "icons" / "favicon-16.png",
        WEB_PUBLIC_DIR / "icons" / "favicon-32.png",
        WEB_PUBLIC_DIR / "icons" / "apple-touch-icon-180.png",
        WEB_PUBLIC_DIR / "icons" / "icon-192.png",
        WEB_PUBLIC_DIR / "icons" / "icon-512.png",
    ]
    for path in required_files:
        assert path.exists(), f"Missing asset: {path}"

    with Image.open(WEB_PUBLIC_DIR / "brand" / "idolflix-logo.png") as lockup:
        assert lockup.size == (840, 200)

    for gid in GROUP_ORDER:
        logo_path = WEB_PUBLIC_DIR / "brand" / f"{gid}.png"
        assert logo_path.exists(), f"Missing brand logo: {logo_path}"
        with Image.open(logo_path) as img:
            assert img.size == (420, 160), f"{gid}.png size {img.size} != (420, 160)"
            arr = np.asarray(img.convert("RGBA"))
            mask = arr[:, :, 3] > 40
            assert np.any(mask), f"{gid}.png has no opaque pixels"
            rgb = arr[mask][:, :3].astype(float) / 255.0
            lum = float((0.2126 * rgb[:, 0] + 0.7152 * rgb[:, 1] + 0.0722 * rgb[:, 2]).mean())
            assert lum >= 0.35, f"{gid}.png opaque avg luminance {lum:.3f} < 0.35"
