"""Offline verification tests for Tier-A unified concept sets and official Hub covers."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

from PIL import Image

from pipeline.models import ACTIVE_GROUP_IDS

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
DATA_DIR = REPO_ROOT / "data"
WEB_PUBLIC = REPO_ROOT / "web" / "public"
WEB_PUBLIC_DATA = WEB_PUBLIC / "data"


def test_official_hub_hero_covers_exist_and_are_high_res() -> None:
    groups_meta = json.loads((DATA_DIR / "groups.json").read_text(encoding="utf-8"))
    by_gid = {g["group_id"]: g for g in groups_meta}
    for gid in ACTIVE_GROUP_IDS:
        assert by_gid[gid]["hero_photo_path"] == f"media/{gid}/hero.jpg"
        hero_fp = WEB_PUBLIC / "media" / gid / "hero.jpg"
        assert hero_fp.exists() and hero_fp.stat().st_size > 25_000
        with Image.open(hero_fp) as im:
            w, h = im.size
            assert w >= 1200 and h >= 750
            assert 1.5 <= (w / h) <= 1.7


def test_unified_concept_sets_schema_parity_and_assets() -> None:
    groups_meta = json.loads((DATA_DIR / "groups.json").read_text(encoding="utf-8"))
    members_by_gid = {
        g["group_id"]: {m["member_id"] for m in g["members"]} for g in groups_meta
    }
    portrait_by_gid = {
        g["group_id"]: {m["member_id"]: m["portrait_path"] for m in g["members"]}
        for g in groups_meta
    }

    for gid in ACTIVE_GROUP_IDS:
        src_fp = DATA_DIR / "groups" / gid / "concept_sets.json"
        pub_fp = WEB_PUBLIC_DATA / "groups" / gid / "concept_sets.json"
        assert src_fp.exists() and pub_fp.exists()
        assert hashlib.sha256(src_fp.read_bytes()).hexdigest() == hashlib.sha256(pub_fp.read_bytes()).hexdigest()

        cs = json.loads(src_fp.read_text(encoding="utf-8"))
        assert cs["group_id"] == gid
        sets = cs["sets"]
        assert len(sets) >= 4
        set_map = {s["set_id"]: s for s in sets}
        assert cs["default_set_id"] in set_map

        # Default concept set matches groups.json primary member portrait_path
        default_set = set_map[cs["default_set_id"]]
        for mid, expected_rel in default_set["member_portraits"].items():
            assert portrait_by_gid[gid][mid] == expected_rel

        for s in sets:
            assert s["title_ko"] and s["date"] and s["source_note"]
            if s.get("group_photo_path"):
                gp = WEB_PUBLIC / s["group_photo_path"]
                assert gp.exists() and gp.stat().st_size > 15_000
            assert set(s["member_portraits"].keys()) == members_by_gid[gid]
            for mid, rel in s["member_portraits"].items():
                fp = WEB_PUBLIC / rel
                assert fp.exists() and fp.stat().st_size > 5_000
                with Image.open(fp) as im:
                    assert im.size == (600, 750)


def test_v8_required_concept_sets_and_era_links() -> None:
    expected_sets = {
        "kiiikiii": {"whykiiikiii_ever2late", "delulu_pack", "dancing_alone", "uncut_gem"},
        "illit": {"mamihlapinatapai_free_rider", "illit_break_even", "super_real_me"},
        "ive": {"looks_can_kill", "revive_plus", "ive_secret", "ive_empathy", "eleven"},
        "izone": {"one_reeler", "d_d_dance", "oneiric_diary", "bloomiz", "heartiz", "coloriz"},
    }
    for gid, req in expected_sets.items():
        cs = json.loads((DATA_DIR / "groups" / gid / "concept_sets.json").read_text(encoding="utf-8"))
        by_id = {s["set_id"]: s for s in cs["sets"]}
        missing = req - set(by_id.keys())
        assert not missing, f"{gid}: missing V8 concept sets: {missing}"
        if gid == "ive":
            assert by_id["looks_can_kill"]["era_id"] == "looks_can_kill"
            assert by_id["looks_can_kill_hero"]["era_id"] == "looks_can_kill"
            assert by_id["revive_plus"]["era_id"] == "revive_plus"
        if gid == "izone":
            assert by_id["d_d_dance"]["era_id"] == "izone_d_d_dance"
        if gid == "illit":
            assert cs["default_set_id"] == "mamihlapinatapai_free_rider"
            assert by_id["illit_break_even"]["group_photo_path"] is None


def test_no_user_uploaded_assets_reused_in_harvester() -> None:
    harvester_src = (REPO_ROOT / "pipeline" / "harvest_official_concepts.py").read_text(encoding="utf-8")
    for forbidden in (
        ".user_uploaded",
        "media_1798525322906_47594459",
        "media_1798525323119_ab88a943",
        "media_1798525323283_b0ca0b69",
        "media_1798525378373_efc81f34",
    ):
        assert forbidden not in harvester_src, f"Forbidden user-uploaded asset reference: {forbidden}"
