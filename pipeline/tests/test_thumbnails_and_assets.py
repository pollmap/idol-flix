"""Offline tests for thumbnail rules (0 mqdefault), 0 SVGs, brand assets, and 4-group high-res media files."""

from __future__ import annotations

import json
import re
from pathlib import Path

import numpy as np
from PIL import Image

from pipeline.models import (
    ACTIVE_GROUP_IDS,
    CoverageReport,
    GroupArchive,
    GroupCatalog,
    GroupFancams,
    GroupPhotos,
    IdolEra,
    MemberDetailProfile,
)

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
DATA_DIR = REPO_ROOT / "data"
WEB_PUBLIC_DIR = REPO_ROOT / "web" / "public"
WEB_PUBLIC_DATA_DIR = WEB_PUBLIC_DIR / "data"
WEB_DIST_DIR = REPO_ROOT / "web" / "dist"

ALLOWED_THUMB_RE = re.compile(
    r"^https://i\.ytimg\.com/vi/[A-Za-z0-9_-]{11}/(?:maxresdefault|sddefault|hqdefault)\.jpg$"
)


def test_zero_mqdefault_anywhere_in_data() -> None:
    for root in (DATA_DIR, WEB_PUBLIC_DATA_DIR):
        for fp in root.rglob("*.json"):
            text = fp.read_text(encoding="utf-8")
            assert "mqdefault.jpg" not in text, f"Forbidden mqdefault.jpg in {fp}"


def test_video_and_fancam_thumbnail_urls() -> None:
    for gid in ACTIVE_GROUP_IDS:
        g_dir = DATA_DIR / "groups" / gid
        cov = CoverageReport.model_validate(json.loads((g_dir / "coverage_report.json").read_text(encoding="utf-8")))
        assert cov.thumbnail_probe_stats.mq_count == 0
        assert cov.thumbnail_probe_stats.optimistic_fallback_count == 0

        catalog = GroupCatalog.model_validate(json.loads((g_dir / "catalog.json").read_text(encoding="utf-8")))
        for v in catalog.videos:
            assert ALLOWED_THUMB_RE.match(v.thumbnail_url)
            assert ALLOWED_THUMB_RE.match(v.hq_thumbnail_url)

        fancams = GroupFancams.model_validate(json.loads((g_dir / "fancams.json").read_text(encoding="utf-8")))
        for fc in fancams.items:
            assert ALLOWED_THUMB_RE.match(fc.thumbnail_url)
            assert ALLOWED_THUMB_RE.match(fc.hq_thumbnail_url)

        archive = GroupArchive.model_validate(json.loads((g_dir / "archive.json").read_text(encoding="utf-8")))
        for item in archive.items:
            assert ALLOWED_THUMB_RE.match(item.thumbnail_url)
            assert ALLOWED_THUMB_RE.match(item.hq_thumbnail_url)


def test_zero_svg_files_and_4group_brand_assets() -> None:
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

    brand_pngs = sorted(p.name for p in (WEB_PUBLIC_DIR / "brand").glob("*.png"))
    assert brand_pngs == sorted(["idolflix-logo.png"] + [f"{g}.png" for g in ACTIVE_GROUP_IDS])

    for gid in ACTIVE_GROUP_IDS:
        logo_path = WEB_PUBLIC_DIR / "brand" / f"{gid}.png"
        with Image.open(logo_path) as img:
            assert img.size == (420, 160), f"{gid}.png size {img.size} != (420, 160)"
            arr = np.asarray(img.convert("RGBA"))
            mask = arr[:, :, 3] > 40
            assert np.any(mask)
            rgb = arr[mask][:, :3].astype(float) / 255.0
            lum = float((0.2126 * rgb[:, 0] + 0.7152 * rgb[:, 1] + 0.0722 * rgb[:, 2]).mean())
            assert lum >= 0.35, f"{gid}.png opaque avg luminance {lum:.3f} < 0.35"


def test_all_media_photos_portraits_covers_and_lightsticks_exist() -> None:
    for gid in ACTIVE_GROUP_IDS:
        g_dir = DATA_DIR / "groups" / gid
        photos = GroupPhotos.model_validate(json.loads((g_dir / "photos.json").read_text(encoding="utf-8")))
        for ph in photos.items:
            assert (WEB_PUBLIC_DIR / ph.src).exists(), f"Missing {ph.src}"
            assert (WEB_PUBLIC_DIR / ph.thumb_src).exists(), f"Missing {ph.thumb_src}"

        members = [MemberDetailProfile.model_validate(x) for x in json.loads((g_dir / "members.json").read_text(encoding="utf-8"))]
        for mem in members:
            avatar = WEB_PUBLIC_DIR / mem.portrait_path
            assert avatar.exists() and avatar.stat().st_size > 2000
            hero = WEB_PUBLIC_DIR / mem.hero_photo_path
            assert hero.exists() and hero.stat().st_size > 2000

        eras = [IdolEra.model_validate(x) for x in json.loads((g_dir / "eras.json").read_text(encoding="utf-8"))]
        for era in eras:
            assert (WEB_PUBLIC_DIR / era.cover_path).exists(), f"Missing {era.cover_path}"

        assert (WEB_PUBLIC_DIR / "media" / gid / "lightstick" / "lightstick.jpg").exists()
        assert (WEB_PUBLIC_DIR / "media" / gid / "group" / "01.jpg").exists()
