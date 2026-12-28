"""Tests verifying strict RESCENE exclusion, 27-group roster completeness, and tier depth gates."""

from __future__ import annotations

import json
import re
from pathlib import Path

from pipeline.models import (
    ANCHOR_GROUP_SET,
    BANNED_GROUP_RE,
    GROUP_ORDER,
    CoverageReport,
    GlossaryEntry,
    GroupArchive,
    GroupCatalog,
    GroupMeta,
    GroupRoadmap,
    IdolEra,
    UnifiedCoverageReport,
)

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
DATA_DIR = REPO_ROOT / "data"
WEB_PUBLIC_DATA_DIR = REPO_ROOT / "web" / "public" / "data"
PIPELINE_DIR = REPO_ROOT / "pipeline"

FLAGSHIP_GROUPS = {"kiiikiii", "illit"}
CORE_ANCHOR_ONLY = {"ive", "seventeen", "shinee", "izone", "stayc"}

EXPECTED_MEMBER_COUNTS = {
    "kiiikiii": 5,
    "illit": 5,
    "ive": 6,
    "monsta_x": 6,
    "seventeen": 13,
    "bts": 7,
    "txt": 5,
    "enhypen": 7,
    "newjeans": 5,
    "boynextdoor": 6,
    "tws": 6,
    "shinee": 5,
    "red_velvet": 5,
    "nct_dream": 7,
    "aespa": 4,
    "riize": 6,
    "hearts2hearts": 8,
    "twice": 9,
    "stray_kids": 8,
    "itzy": 5,
    "nmixx": 6,
    "blackpink": 4,
    "babymonster": 7,
    "izone": 12,
    "stayc": 6,
    "idle": 5,
    "zb1": 9,
}


def test_zero_rescene_anywhere_in_data_trees_and_pipeline_sources() -> None:
    for root in (DATA_DIR, WEB_PUBLIC_DATA_DIR):
        assert root.exists(), f"Missing {root}"
        for fp in root.rglob("*.json"):
            text = fp.read_text(encoding="utf-8")
            assert not BANNED_GROUP_RE.search(text), f"Banned group string in {fp}"

    for py_name in ("relationships.py", "build_idol_catalog.py", "ontology_classifier.py"):
        src = (PIPELINE_DIR / py_name).read_text(encoding="utf-8")
        assert not re.search(r"rescene|리센느", src, re.IGNORECASE), (
            f"Unexpected excluded group reference in {py_name}"
        )


def test_all_27_groups_and_full_member_rosters() -> None:
    groups_raw = json.loads((DATA_DIR / "groups.json").read_text(encoding="utf-8"))
    groups = [GroupMeta.model_validate(item) for item in groups_raw]
    assert len(groups) == 27
    assert {g.group_id for g in groups} == set(GROUP_ORDER)

    for g in groups:
        assert g.is_anchor == (g.group_id in ANCHOR_GROUP_SET)
        expected_members = EXPECTED_MEMBER_COUNTS[g.group_id]
        assert len(g.members) == expected_members, (
            f"{g.group_id}: expected {expected_members} members, got {len(g.members)}"
        )


def test_volume_and_flagship_depth_gates() -> None:
    cov = UnifiedCoverageReport.model_validate(
        json.loads((DATA_DIR / "unified_coverage.json").read_text(encoding="utf-8"))
    )
    assert cov.total_groups == 27
    assert cov.total_videos >= 800
    assert cov.total_archive_videos >= 10_000
    assert cov.total_archive_videos >= 25_000
    assert cov.total_glossary_entries >= 250

    for gid in GROUP_ORDER:
        g_dir = DATA_DIR / "groups" / gid
        catalog = GroupCatalog.model_validate(
            json.loads((g_dir / "catalog.json").read_text(encoding="utf-8"))
        )
        eras = [
            IdolEra.model_validate(x)
            for x in json.loads((g_dir / "eras.json").read_text(encoding="utf-8"))
        ]
        roadmap = GroupRoadmap.model_validate(
            json.loads((g_dir / "roadmap.json").read_text(encoding="utf-8"))
        )
        glossary = [
            GlossaryEntry.model_validate(x)
            for x in json.loads((g_dir / "lore_glossary.json").read_text(encoding="utf-8"))
        ]
        archive = GroupArchive.model_validate(
            json.loads((g_dir / "archive.json").read_text(encoding="utf-8"))
        )
        g_cov = CoverageReport.model_validate(
            json.loads((g_dir / "coverage_report.json").read_text(encoding="utf-8"))
        )

        cats = {v.category for v in catalog.videos}
        assert len(roadmap.steps) == 4
        assert g_cov.archive_video_count == archive.total_count
        assert archive.total_count >= len(catalog.videos)

        if gid in FLAGSHIP_GROUPS:
            assert len(catalog.videos) >= 60, f"{gid} videos={len(catalog.videos)} < 60"
            assert len(cats) >= 7
            assert len(glossary) >= 15
            assert len(roadmap.chemistry_pairs) >= 2
            assert archive.total_count >= 1000
        elif gid in CORE_ANCHOR_ONLY:
            assert len(catalog.videos) >= 35, f"{gid} videos={len(catalog.videos)} < 35"
            assert len(cats) >= 7
            assert len(glossary) >= 12
            assert len(eras) >= 4
            assert len(roadmap.chemistry_pairs) >= 2
        elif gid == "hearts2hearts":
            assert len(catalog.videos) >= 15
            assert len(glossary) >= 8
            assert len(eras) >= 2
        else:
            assert len(catalog.videos) >= 20, f"{gid} videos={len(catalog.videos)} < 20"
            assert len(cats) >= 6
            assert len(glossary) >= 8
            assert len(eras) >= 3
            assert len(roadmap.chemistry_pairs) >= 1
