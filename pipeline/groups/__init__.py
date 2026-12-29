"""Curated group builders for the 4 active IdolFlix groups and shared helpers."""

from __future__ import annotations

from pipeline.groups.base import (
    CuratedVideoSeed,
    GroupBundle,
    build_group_bundle,
    empty_category_counts,
)
from pipeline.groups.illit import build_illit_bundle
from pipeline.groups.ive import build_ive_bundle
from pipeline.groups.izone import build_izone_bundle
from pipeline.groups.kiiikiii import build_kiiikiii_bundle
from pipeline.models import ACTIVE_GROUP_IDS, GroupId


def build_all_group_bundles(*, offline_from_cache: bool = False) -> dict[GroupId, GroupBundle]:
    builders = {
        "kiiikiii": build_kiiikiii_bundle,
        "illit": build_illit_bundle,
        "ive": build_ive_bundle,
        "izone": build_izone_bundle,
    }
    return {
        gid: builders[gid](offline_from_cache=offline_from_cache)
        for gid in ACTIVE_GROUP_IDS
    }


__all__ = [
    "CuratedVideoSeed",
    "GroupBundle",
    "build_group_bundle",
    "empty_category_counts",
    "build_kiiikiii_bundle",
    "build_illit_bundle",
    "build_ive_bundle",
    "build_izone_bundle",
    "build_all_group_bundles",
]
