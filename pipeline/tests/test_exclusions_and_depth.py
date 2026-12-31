"""Tests verifying strict exclusions, 4-group legacy pruning, zero lecturing copy, and depth gates."""

from __future__ import annotations

import json
import re
from pathlib import Path

from pipeline.models import (
    ACTIVE_GROUP_IDS,
    BANNED_GROUP_RE,
    CoverageReport,
    GlossaryEntry,
    GroupArchive,
    GroupCatalog,
    GroupFancams,
    GroupLiveFeed,
    GroupMeta,
    GroupPhotos,
    GroupRoadmap,
    IdolEra,
    MemberDetailProfile,
    assert_no_lecturing_copy,
)

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
DATA_DIR = REPO_ROOT / "data"
WEB_PUBLIC_DIR = REPO_ROOT / "web" / "public"
WEB_PUBLIC_DATA_DIR = WEB_PUBLIC_DIR / "data"
PIPELINE_DIR = REPO_ROOT / "pipeline"

EXPECTED_MEMBER_COUNTS = {
    "kiiikiii": 5,
    "illit": 5,
    "ive": 6,
    "izone": 12,
}


def test_zero_banned_groups_and_legacy_files_pruned() -> None:
    for root in (DATA_DIR, WEB_PUBLIC_DATA_DIR):
        assert root.exists(), f"Missing {root}"
        for obsolete in ("relationships.json", "unified_coverage.json", "glossary_index.json"):
            assert not (root / obsolete).exists(), f"Obsolete file must be pruned: {root / obsolete}"

        group_dirs = sorted(p.name for p in (root / "groups").iterdir() if p.is_dir())
        assert group_dirs == sorted(ACTIVE_GROUP_IDS), f"Unexpected group dirs in {root}: {group_dirs}"

        for fp in root.rglob("*.json"):
            text = fp.read_text(encoding="utf-8")
            assert not BANNED_GROUP_RE.search(text), f"Banned group string in {fp}"

    assert not (WEB_PUBLIC_DIR / "members").exists(), "Legacy web/public/members/ must be deleted"

    for py_name in ("build_idol_catalog.py", "ontology_classifier.py", "refresh_latest.py"):
        src = (PIPELINE_DIR / py_name).read_text(encoding="utf-8")
        assert not re.search(r"rescene|리센느", src, re.IGNORECASE), (
            f"Unexpected excluded group reference in {py_name}"
        )


def test_zero_lecturing_copy_across_curated_json_trees() -> None:
    for root in (DATA_DIR, WEB_PUBLIC_DATA_DIR):
        for top in ("groups.json", "hub_index.json", "search_index.json"):
            raw = json.loads((root / top).read_text(encoding="utf-8"))
            assert_no_lecturing_copy(raw, f"{root.name}/{top}")
        for gid in ACTIVE_GROUP_IDS:
            for fn in ("catalog.json", "eras.json", "roadmap.json", "lore_glossary.json", "members.json", "photos.json"):
                raw = json.loads((root / "groups" / gid / fn).read_text(encoding="utf-8"))
                assert_no_lecturing_copy(raw, f"{gid}/{fn}")


def test_all_4_groups_and_28_member_profiles() -> None:
    groups_raw = json.loads((DATA_DIR / "groups.json").read_text(encoding="utf-8"))
    groups = [GroupMeta.model_validate(item) for item in groups_raw]
    assert [g.group_id for g in groups] == list(ACTIVE_GROUP_IDS)

    total_members = 0
    for g in groups:
        expected = EXPECTED_MEMBER_COUNTS[g.group_id]
        assert len(g.members) == expected, f"{g.group_id}: expected {expected} members, got {len(g.members)}"
        profiles = [
            MemberDetailProfile.model_validate(x)
            for x in json.loads((DATA_DIR / "groups" / g.group_id / "members.json").read_text(encoding="utf-8"))
        ]
        assert len(profiles) == expected
        assert [p.member_id for p in profiles] == [m.member_id for m in g.members]
        total_members += len(profiles)
    assert total_members == 28


def test_flagship_depth_fancams_photos_and_live_feeds() -> None:
    groups_meta_by_id = {
        m.group_id: m
        for m in (
            GroupMeta.model_validate(x)
            for x in json.loads((DATA_DIR / "groups.json").read_text(encoding="utf-8"))
        )
    }
    for gid in ACTIVE_GROUP_IDS:
        g_dir = DATA_DIR / "groups" / gid
        catalog = GroupCatalog.model_validate(json.loads((g_dir / "catalog.json").read_text(encoding="utf-8")))
        eras = [IdolEra.model_validate(x) for x in json.loads((g_dir / "eras.json").read_text(encoding="utf-8"))]
        roadmap = GroupRoadmap.model_validate(json.loads((g_dir / "roadmap.json").read_text(encoding="utf-8")))
        glossary = [GlossaryEntry.model_validate(x) for x in json.loads((g_dir / "lore_glossary.json").read_text(encoding="utf-8"))]
        fancams = GroupFancams.model_validate(json.loads((g_dir / "fancams.json").read_text(encoding="utf-8")))
        photos = GroupPhotos.model_validate(json.loads((g_dir / "photos.json").read_text(encoding="utf-8")))
        live_feed = GroupLiveFeed.model_validate(json.loads((g_dir / "live_feed.json").read_text(encoding="utf-8")))
        archive = GroupArchive.model_validate(json.loads((g_dir / "archive.json").read_text(encoding="utf-8")))
        cov = CoverageReport.model_validate(json.loads((g_dir / "coverage_report.json").read_text(encoding="utf-8")))
        gal_raw = json.loads((g_dir / "photos_gallery.json").read_text(encoding="utf-8"))

        assert len(roadmap.steps) == 4
        assert len(catalog.videos) >= 40
        assert len(eras) >= 4
        assert len(glossary) >= 15
        assert archive.total_count >= len(catalog.videos)
        assert cov.archive_video_count == archive.total_count
        assert cov.fancam_count == fancams.total_count
        assert cov.photo_count == groups_meta_by_id[gid].photo_count
        assert cov.photo_count == gal_raw["real_photo_count"]

        # Fancams populated across all 4 groups and 100% hydrated with valid published_at dates
        assert fancams.total_count >= 5, f"{gid} fancams too few: {fancams.total_count}"
        undated_fancams = [fc.video_id for fc in fancams.items if not fc.published_at]
        assert not undated_fancams, f"{gid} has {len(undated_fancams)} undated fancams: {undated_fancams[:5]}"

        # Photos strictly newest-first (date_label non-increasing)
        assert photos.total_count >= 25
        labels = [p.date_label for p in photos.items]
        assert labels == sorted(labels, reverse=True), f"{gid} photos not strictly newest-first!"

        # Live feed integrity
        assert len(live_feed.latest_uploads) >= 10
        pub_dates = [it.published_at for it in live_feed.latest_uploads]
        assert pub_dates == sorted(pub_dates, reverse=True), f"{gid} latest_uploads not newest-first"

        if live_feed.top_viewed:
            views = [it.view_count or 0 for it in live_feed.top_viewed]
            assert views == sorted(views, reverse=True), f"{gid} top_viewed not sorted by view_count desc"
        assert len(live_feed.trending_keywords) >= 5
        kw_norms = [k.keyword.strip().lower() for k in live_feed.trending_keywords]
        assert len(kw_norms) == len(set(kw_norms)), f"{gid} duplicate trending_keywords: {kw_norms}"
