"""Offline end-to-end 4-group catalog integrity, Tier-1 budget, SHA-256 parity, and search tests."""

from __future__ import annotations

import hashlib
import json
import shutil
from pathlib import Path

from pipeline import probe_thumbnails, refresh_latest, youtube_verifier
from pipeline.build_idol_catalog import MAX_TIER1_BYTES, build_idol_catalog, validate_idol_catalog
from pipeline.models import (
    ACTIVE_GROUP_IDS,
    GlossaryEntry,
    GroupCatalog,
    GroupPhotos,
    GroupRoadmap,
    HubIndex,
    IdolEra,
    SearchIndexEntry,
    SyncMeta,
)

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
DATA_DIR = REPO_ROOT / "data"
WEB_PUBLIC_DATA_DIR = REPO_ROOT / "web" / "public" / "data"


def test_tier1_bundle_budget_under_limit() -> None:
    for root in (DATA_DIR, WEB_PUBLIC_DATA_DIR):
        total = (
            (root / "groups.json").stat().st_size
            + (root / "sync_meta.json").stat().st_size
            + (root / "hub_index.json").stat().st_size
        )
        assert total < MAX_TIER1_BYTES, f"Tier-1 size {total} >= {MAX_TIER1_BYTES} in {root}"


def test_sha256_parity_between_data_and_web_public_data() -> None:
    src_files = sorted(p.relative_to(DATA_DIR) for p in DATA_DIR.rglob("*.json"))
    pub_files = sorted(p.relative_to(WEB_PUBLIC_DATA_DIR) for p in WEB_PUBLIC_DATA_DIR.rglob("*.json"))
    assert src_files == pub_files
    assert len(src_files) >= 4 * 10 + 4

    for rel in src_files:
        h1 = hashlib.sha256((DATA_DIR / rel).read_bytes()).hexdigest()
        h2 = hashlib.sha256((WEB_PUBLIC_DATA_DIR / rel).read_bytes()).hexdigest()
        assert h1 == h2, f"SHA-256 mismatch on {rel}"


def test_hub_index_and_sync_meta() -> None:
    sync_meta = SyncMeta.model_validate(json.loads((DATA_DIR / "sync_meta.json").read_text(encoding="utf-8")))
    assert sync_meta.groups == list(ACTIVE_GROUP_IDS)
    assert sync_meta.total_photos >= 100
    assert sync_meta.total_fancams >= 20

    hub = HubIndex.model_validate(json.loads((DATA_DIR / "hub_index.json").read_text(encoding="utf-8")))
    assert len(hub.categories) == 8
    assert len(hub.hero_candidates) >= 8
    assert hub.hero_candidates[0].group_id == "kiiikiii"
    assert any(u.group_id == "illit" for u in hub.hero_candidates[:8])
    assert len(hub.latest_uploads) >= 12
    assert len(hub.featured_photos) >= 8
    assert len(hub.themed_rails) == 4
    for r in hub.themed_rails:
        assert len(r.items) >= 4, f"Rail {r.rail_id} too sparse: {len(r.items)}"


def test_referential_integrity_and_search_index() -> None:
    for gid in ACTIVE_GROUP_IDS:
        g_dir = DATA_DIR / "groups" / gid
        cat = GroupCatalog.model_validate(json.loads((g_dir / "catalog.json").read_text(encoding="utf-8")))
        vids = {v.video_id for v in cat.videos}
        photos = GroupPhotos.model_validate(json.loads((g_dir / "photos.json").read_text(encoding="utf-8")))
        photo_ids = {p.photo_id for p in photos.items}

        eras = [IdolEra.model_validate(x) for x in json.loads((g_dir / "eras.json").read_text(encoding="utf-8"))]
        for era in eras:
            assert len(era.tracks) >= 2
            for kvid in era.key_video_ids:
                assert kvid in vids

        rm = GroupRoadmap.model_validate(json.loads((g_dir / "roadmap.json").read_text(encoding="utf-8")))
        for step in rm.steps:
            for rvid in step.recommended_video_ids:
                assert rvid in vids
        for pair in rm.chemistry_pairs:
            if pair.highlight_video_id is not None:
                assert pair.highlight_video_id in vids

        glossary = [GlossaryEntry.model_validate(x) for x in json.loads((g_dir / "lore_glossary.json").read_text(encoding="utf-8"))]
        for entry in glossary:
            if entry.origin_video_id is not None:
                assert entry.origin_video_id in vids
            if entry.photo_id is not None:
                assert entry.photo_id in photo_ids, f"{gid}/{entry.entry_id} missing photo_id={entry.photo_id}"

        # Every group has a lightstick photo entry referenced by glossary
        assert any(entry.photo_id and "lightstick" in entry.photo_id for entry in glossary), f"{gid}: no lightstick glossary photo"

    search_entries = [SearchIndexEntry.model_validate(x) for x in json.loads((DATA_DIR / "search_index.json").read_text(encoding="utf-8"))]
    assert {e.group_id for e in search_entries} == set(ACTIVE_GROUP_IDS)
    assert {"video", "fancam", "member", "era", "photo", "term"}.issubset({e.kind for e in search_entries})
    for e in search_entries:
        if e.kind in ("video", "fancam"):
            assert e.video_id is not None and len(e.video_id) == 11, f"Missing video_id on {e.id}"


def test_validate_idol_catalog_offline_gate() -> None:
    summary = validate_idol_catalog()
    assert summary["active_groups"] == list(ACTIVE_GROUP_IDS)
    assert summary["tier1_bytes"] < MAX_TIER1_BYTES
    assert summary["web_public_data_synced"] is True
    assert summary["brand_assets_verified"] is True


def test_clean_ci_runner_rebuild_without_disk_cache(tmp_path: Path, monkeypatch) -> None:
    """Simulate a clean GitHub Actions runner where pipeline/.cache/ is completely absent."""
    tmp_data = tmp_path / "data"
    tmp_pub_data = tmp_path / "web_public_data"
    tmp_cache = tmp_path / "empty_cache"
    tmp_cache.mkdir(parents=True, exist_ok=True)
    shutil.copytree(DATA_DIR, tmp_data)

    monkeypatch.setattr(refresh_latest, "CACHE_ROOT", tmp_cache)
    monkeypatch.setattr(refresh_latest, "YOUTUBE_CACHE_DIR", tmp_cache / "youtube")
    monkeypatch.setattr(refresh_latest, "BULK_CACHE_DIR", tmp_cache / "youtube_bulk")
    monkeypatch.setattr(refresh_latest, "RSS_CACHE_DIR", tmp_cache / "youtube_rss")
    monkeypatch.setattr(refresh_latest, "FANCAM_CACHE_DIR", tmp_cache / "youtube_fancams")
    monkeypatch.setattr(refresh_latest, "DETAIL_CACHE_DIR", tmp_cache / "youtube_details")
    monkeypatch.setattr(refresh_latest, "PLAYLIST_CACHE_DIR", tmp_cache / "youtube_playlists")
    monkeypatch.setattr(youtube_verifier, "YOUTUBE_CACHE_DIR", tmp_cache / "youtube")
    monkeypatch.setattr(youtube_verifier, "BULK_CACHE_DIR", tmp_cache / "youtube_bulk")
    monkeypatch.setattr(probe_thumbnails, "DEFAULT_PROBE_CACHE_PATH", tmp_cache / "thumbnail_probe_cache.json")

    summary = build_idol_catalog(
        offline_from_cache=True,
        data_dir=tmp_data,
        web_public_data_dir=tmp_pub_data,
    )
    assert summary["active_groups"] == list(ACTIVE_GROUP_IDS)
    assert summary["groups"]["kiiikiii"]["curated_videos"] >= 80
    assert summary["groups"]["izone"]["archive_videos"] >= 350
    assert summary["groups"]["izone"]["fancams"] >= 100
    assert summary["web_public_data_synced"] is True
    for gid in ACTIVE_GROUP_IDS:
        assert (tmp_data / "groups" / gid / "photos_preview.json").exists()
        rebuilt_cat = GroupCatalog.model_validate(
            json.loads((tmp_data / "groups" / gid / "catalog.json").read_text(encoding="utf-8"))
        )
        for ser in rebuilt_cat.self_variety_series:
            assert ser.official_playlist_id and ser.official_playlist_id.startswith("PL")
