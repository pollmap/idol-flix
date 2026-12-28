"""Offline end-to-end catalog integrity, Tier-1 budget, SHA-256 parity, and relationship tests."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

from pipeline.build_idol_catalog import MAX_TIER1_BYTES, validate_idol_catalog
from pipeline.models import (
    GROUP_ORDER,
    GlossaryEntry,
    GroupCatalog,
    GroupRoadmap,
    HubIndex,
    IdolEra,
    RelationshipCatalog,
    SearchIndexEntry,
)

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
DATA_DIR = REPO_ROOT / "data"
WEB_PUBLIC_DATA_DIR = REPO_ROOT / "web" / "public" / "data"

EXPECTED_RAIL_IDS = (
    "rail_5th_gen_picks",
    "rail_self_variety",
    "rail_live_vocal",
    "rail_meme_viral",
    "rail_family_special",
    "rail_stage_perf",
    "rail_shorts_challenges",
)

EXPECTED_RELATIONSHIP_TYPES = {
    "agency_sibling",
    "direct_lineage",
    "gen_peer",
    "variety_crossover",
    "concept_twin",
    "survival_alumni",
    "producer_creative",
    "challenge_collab",
}


def test_tier1_bundle_budget_under_550kb() -> None:
    for root in (DATA_DIR, WEB_PUBLIC_DATA_DIR):
        total = (
            (root / "groups.json").stat().st_size
            + (root / "hub_index.json").stat().st_size
            + (root / "relationships.json").stat().st_size
        )
        assert total < MAX_TIER1_BYTES, f"Tier-1 size {total} >= {MAX_TIER1_BYTES} in {root}"


def test_sha256_parity_between_data_and_web_public_data() -> None:
    src_files = sorted(p.relative_to(DATA_DIR) for p in DATA_DIR.rglob("*.json"))
    pub_files = sorted(
        p.relative_to(WEB_PUBLIC_DATA_DIR) for p in WEB_PUBLIC_DATA_DIR.rglob("*.json")
    )
    assert src_files == pub_files
    assert len(src_files) >= 27 * 6 + 6

    for rel in src_files:
        h1 = hashlib.sha256((DATA_DIR / rel).read_bytes()).hexdigest()
        h2 = hashlib.sha256((WEB_PUBLIC_DATA_DIR / rel).read_bytes()).hexdigest()
        assert h1 == h2, f"SHA-256 mismatch on {rel}"


def test_hub_index_rails_and_atlas_overview() -> None:
    hub = HubIndex.model_validate(
        json.loads((DATA_DIR / "hub_index.json").read_text(encoding="utf-8"))
    )
    assert len(hub.categories) == 8
    assert len(hub.hero_candidates) >= 20
    assert hub.hero_candidates[0].group_id == "kiiikiii"
    assert any(u.group_id == "illit" for u in hub.hero_candidates[:8])

    rail_ids = [r.rail_id for r in hub.themed_rails]
    for expected_id in EXPECTED_RAIL_IDS:
        assert expected_id in rail_ids, f"Missing themed rail {expected_id}"
    for r in hub.themed_rails:
        assert len(r.items) >= 6, f"Rail {r.rail_id} too sparse: {len(r.items)}"

    # Atlas overview checks
    assert len(hub.atlas_overview.contact_sheet) == 27
    assert {u.group_id for u in hub.atlas_overview.contact_sheet} == set(GROUP_ORDER)
    assert len(hub.atlas_overview.group_dna_profiles) == 27
    for prof in hub.atlas_overview.group_dna_profiles:
        assert len(prof.axes) == 8
    assert len(hub.atlas_overview.generation_year_matrix) > 0
    for cell in hub.atlas_overview.generation_year_matrix:
        assert cell.video_count > 0 or cell.era_count > 0


def test_relationships_and_referential_integrity() -> None:
    rel_cat = RelationshipCatalog.model_validate(
        json.loads((DATA_DIR / "relationships.json").read_text(encoding="utf-8"))
    )
    assert len(rel_cat.agencies) == 5
    assert len(rel_cat.relationships) >= 45

    seen_types = {r.relationship_type for r in rel_cat.relationships}
    assert seen_types == EXPECTED_RELATIONSHIP_TYPES

    covered_groups = {
        r.source_group_id for r in rel_cat.relationships
    } | {r.target_group_id for r in rel_cat.relationships}
    assert covered_groups == set(GROUP_ORDER)

    catalog_vids: dict[str, set[str]] = {}
    for gid in GROUP_ORDER:
        g_dir = DATA_DIR / "groups" / gid
        cat = GroupCatalog.model_validate(
            json.loads((g_dir / "catalog.json").read_text(encoding="utf-8"))
        )
        vids = {v.video_id for v in cat.videos}
        catalog_vids[gid] = vids

        eras = [
            IdolEra.model_validate(x)
            for x in json.loads((g_dir / "eras.json").read_text(encoding="utf-8"))
        ]
        for era in eras:
            for kvid in era.key_video_ids:
                assert kvid in vids

        rm = GroupRoadmap.model_validate(
            json.loads((g_dir / "roadmap.json").read_text(encoding="utf-8"))
        )
        for step in rm.steps:
            for rvid in step.recommended_video_ids:
                assert rvid in vids
        for pair in rm.chemistry_pairs:
            if pair.highlight_video_id is not None:
                assert pair.highlight_video_id in vids

        glossary = [
            GlossaryEntry.model_validate(x)
            for x in json.loads((g_dir / "lore_glossary.json").read_text(encoding="utf-8"))
        ]
        for g in glossary:
            if g.origin_video_id is not None:
                assert g.origin_video_id in vids

    for rel in rel_cat.relationships:
        assert len(rel.bridge_videos) >= 1
        for br in rel.bridge_videos:
            assert br.video_id in catalog_vids[br.group_id]

    # Tier-1.5 search_index & glossary_index
    search_entries = [
        SearchIndexEntry.model_validate(x)
        for x in json.loads((DATA_DIR / "search_index.json").read_text(encoding="utf-8"))
    ]
    assert len(search_entries) >= 800
    assert {e.group_id for e in search_entries} == set(GROUP_ORDER)

    glossary_index = [
        GlossaryEntry.model_validate(x)
        for x in json.loads((DATA_DIR / "glossary_index.json").read_text(encoding="utf-8"))
    ]
    assert len(glossary_index) >= 250
    assert {g.group_id for g in glossary_index} == set(GROUP_ORDER)


def test_validate_idol_catalog_offline_gate() -> None:
    summary = validate_idol_catalog()
    assert summary["total_groups"] == 27
    assert summary["tier1_bytes"] < MAX_TIER1_BYTES
    assert summary["web_public_data_synced"] is True
    assert summary["brand_assets_verified"] is True


def test_korean_member_names_and_glossary_era_titles_and_radar_spread() -> None:
    groups_raw = json.loads((DATA_DIR / "groups.json").read_text(encoding="utf-8"))
    groups_by_id = {g["group_id"]: g for g in groups_raw}

    for gid in GROUP_ORDER:
        g_meta = groups_by_id[gid]
        raw_slug_ids = {
            m["member_id"].lower()
            for m in g_meta["members"]
            if m["member_id"].lower() != m["name_ko"].lower()
        }
        g_dir = DATA_DIR / "groups" / gid
        cat = json.loads((g_dir / "catalog.json").read_text(encoding="utf-8"))
        for v in cat["videos"]:
            for fm in v.get("featured_members", []):
                assert fm.lower() not in raw_slug_ids, f"{gid}/catalog raw member slug leaked: {fm}"

        arc = json.loads((g_dir / "archive.json").read_text(encoding="utf-8"))
        for item in arc["items"]:
            for fm in item.get("featured_members", []):
                assert fm.lower() not in raw_slug_ids, f"{gid}/archive raw member slug leaked: {fm}"

        glossary = json.loads((g_dir / "lore_glossary.json").read_text(encoding="utf-8"))
        for entry in glossary:
            if entry.get("era_id"):
                assert entry.get("era_title_ko"), f"{gid}/glossary missing era_title_ko for {entry['entry_id']}"
            for fm in entry.get("featured_members", []):
                assert fm.lower() not in raw_slug_ids, f"{gid}/glossary raw member slug leaked: {fm}"

    glossary_index = json.loads((DATA_DIR / "glossary_index.json").read_text(encoding="utf-8"))
    for entry in glossary_index:
        if entry.get("era_id"):
            assert entry.get("era_title_ko"), f"glossary_index missing era_title_ko for {entry['entry_id']}"

    hub = HubIndex.model_validate(
        json.loads((DATA_DIR / "hub_index.json").read_text(encoding="utf-8"))
    )
    for prof in hub.atlas_overview.group_dna_profiles:
        distinct_scores = {ax.score for ax in prof.axes}
        assert len(distinct_scores) >= 4, f"{prof.group_id} radar collapsed: {distinct_scores}"
