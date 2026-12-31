"""
V8 Adversarial Quality & Completeness Gates across all 4 groups and 28 members.

Enforces:
  1. 28/28 members `real_photo_count >= 300` (and solo real photo floors + unified GroupMeta/SyncMeta truth)
  2. 28/28 members `fancams >= 20` (100% hydrated `published_at` and `view_count > 0`)
  3. 100% `self_variety_series` have valid `PL...` `official_playlist_id` & `>= 3` episodes
     (`123_ive >= 30`, `izone_enozi_cam >= 30`, `super_illit >= 15`, `kiki_pang_pang >= 10`)
  4. 0 English news clickbait titles in real photos, 0 `cors_download == False`, 0 `< 500px` real photos
  5. `archive.json` `published_at` coverage `>= 90%` per group (`>= 95%` overall) & `view_count > 0 >= 90%`
  6. `ive` has separate `revive_plus` and `looks_can_kill` eras (no merged `revive_looks`)
  7. `photos_preview.json` `< 40 KB` (0 `video_still`) and 100% full-archive `search_index.json` recall
  8. `.github/workflows/refresh-content.yml` 2-job split + `@v4` artifact + timestamp-churn guard
"""

from __future__ import annotations

import json
import re
from collections import Counter
from pathlib import Path

from pipeline.build_idol_catalog import MAX_PHOTOS_PREVIEW_BYTES
from pipeline.models import (
    ACTIVE_GROUP_IDS,
    GroupArchive,
    GroupCatalog,
    GroupFancams,
    GroupMeta,
    IdolEra,
    MemberDetailProfile,
    SyncMeta,
)
from pipeline.ontology_classifier import extract_song_title_hint
from pipeline.photo_taxonomy import GROUP_MEMBERS, REAL_PHOTO_TYPES, is_youtube_still_url

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
DATA_DIR = REPO_ROOT / "data"
WEB_PUBLIC_DIR = REPO_ROOT / "web" / "public"
REFRESH_WORKFLOW = REPO_ROOT / ".github" / "workflows" / "refresh-content.yml"

CLICKBAIT_HEADLINE_RE = re.compile(
    r"\b(?:Talks\s+About|Unveils|Reveals|Shares|Expresses\s+Gratitude|Ate\s+And\s+Left|Watch:)\b",
    re.IGNORECASE,
)
HANGUL_RE = re.compile(r"[가-힣]")
PLAYLIST_ID_RE = re.compile(r"^PL[A-Za-z0-9_-]{10,}$")


def test_v8_all_28_members_real_photos_cors_resolution_and_titles() -> None:
    groups_meta = {
        g.group_id: g
        for g in (
            GroupMeta.model_validate(x)
            for x in json.loads((DATA_DIR / "groups.json").read_text(encoding="utf-8"))
        )
    }
    sync_meta = SyncMeta.model_validate(json.loads((DATA_DIR / "sync_meta.json").read_text(encoding="utf-8")))

    total_real_sum = 0
    checked_members = 0

    for gid in ACTIVE_GROUP_IDS:
        g_dir = DATA_DIR / "groups" / gid
        gal = json.loads((g_dir / "photos_gallery.json").read_text(encoding="utf-8"))
        items = gal["items"]
        real_items = [it for it in items if it.get("photo_type") in REAL_PHOTO_TYPES]

        assert len(real_items) == gal["real_photo_count"]
        assert groups_meta[gid].photo_count == gal["real_photo_count"], (
            f"{gid}: GroupMeta.photo_count ({groups_meta[gid].photo_count}) != real_photo_count ({gal['real_photo_count']})"
        )
        total_real_sum += len(real_items)

        # Strict quality assertions across 100% of real photographs
        for it in real_items:
            pid = it["id"]
            full_url = str(it.get("full_url") or "")
            thumb_url = str(it.get("thumb_url") or "")
            title = str(it.get("title_ko") or "")
            w = int(it.get("width") or 0)
            h = int(it.get("height") or 0)

            assert not is_youtube_still_url(full_url) and not is_youtube_still_url(thumb_url), (
                f"{gid}/{pid}: YouTube thumbnail leaked into real photos: {full_url}"
            )
            assert it.get("cors_download") is True, (
                f"{gid}/{pid}: real photo has cors_download={it.get('cors_download')} ({full_url})"
            )
            assert min(w, h) >= 500, (
                f"{gid}/{pid}: low-res real photo {w}x{h} (< 500px): {full_url}"
            )
            assert HANGUL_RE.search(title), (
                f"{gid}/{pid}: English-only / non-Korean real photo title: {title!r}"
            )
            assert not CLICKBAIT_HEADLINE_RE.search(title), (
                f"{gid}/{pid}: English news clickbait headline leaked into photo title: {title!r}"
            )
            src_blob = f"{it.get('source_name', '')} {full_url} {it.get('source_url', '')}".lower()
            if "wikimedia" in src_blob:
                assert it.get("photo_type") != "editorial_magazine", (
                    f"{gid}/{pid}: Wikimedia Commons photo misclassified as editorial_magazine: {title!r}"
                )
                assert not re.search(r"매거진|에디토리얼\s*화보", title), (
                    f"{gid}/{pid}: Wikimedia Commons photo mistitled as magazine pictorial: {title!r}"
                )
            if not full_url.startswith("http"):
                assert (WEB_PUBLIC_DIR / full_url).exists(), (
                    f"{gid}/{pid}: localized photo missing on disk: {WEB_PUBLIC_DIR / full_url}"
                )
            if gid == "ive":
                assert not re.search(r"/20(?:1[0-9]|20)/", full_url), (
                    f"ive/{pid}: pre-debut URL leaked into IVE gallery: {full_url}"
                )

        # Per-member >= 300 real photos across all 28 members + unified profile counts
        detail_profiles = {
            p.member_id: p
            for p in (
                MemberDetailProfile.model_validate(x)
                for x in json.loads((g_dir / "members.json").read_text(encoding="utf-8"))
            )
        }
        meta_members = {m.member_id: m for m in groups_meta[gid].members}
        solo_floor = 100 if gid == "izone" else 130

        for mid in GROUP_MEMBERS[gid]:
            checked_members += 1
            m_real = gal["counts_by_member_real"][mid]
            m_solo = gal["counts_by_member_solo_real"][mid]
            assert m_real >= 300, f"{gid}/{mid}: real_photo_count={m_real} < 300"
            assert m_solo >= solo_floor, f"{gid}/{mid}: solo_photo_count={m_solo} < {solo_floor}"
            assert meta_members[mid].real_photo_count == m_real
            assert meta_members[mid].solo_photo_count == m_solo
            assert detail_profiles[mid].real_photo_count == m_real
            assert detail_profiles[mid].solo_photo_count == m_solo

    assert checked_members == 28
    assert sync_meta.total_photos == total_real_sum


def test_v8_all_28_members_fancams_and_apostrophe_song_titles() -> None:
    # Verify apostrophe preservation helper directly
    assert extract_song_title_hint("[MPD직캠] 아일릿 원희 직캠 4K 'It's Me' (ILLIT)", [], None) == "It's Me"
    assert (
        extract_song_title_hint("[얼빡직캠] 아일릿 민주 'You're Under Arrest' (ILLIT)", [], None)
        == "You're Under Arrest"
    )
    assert extract_song_title_hint('[직캠] 아일릿 모카 "I\'LL LIKE YOU" 4K', [], None) == "I'LL LIKE YOU"
    assert extract_song_title_hint("[입덕직캠] 아이즈원 사쿠라 직캠 4K 'O' My!' (IZ*ONE)", [], None) == "O' My!"

    groups_meta = {
        g.group_id: g
        for g in (
            GroupMeta.model_validate(x)
            for x in json.loads((DATA_DIR / "groups.json").read_text(encoding="utf-8"))
        )
    }

    checked_members = 0
    total_fancams = 0
    for gid in ACTIVE_GROUP_IDS:
        fc = GroupFancams.model_validate(
            json.loads((DATA_DIR / "groups" / gid / "fancams.json").read_text(encoding="utf-8"))
        )
        total_fancams += fc.total_count
        by_member = Counter(it.member_id for it in fc.items)
        meta_members = {m.member_id: m for m in groups_meta[gid].members}

        for it in fc.items:
            assert it.published_at is not None, f"{gid}/{it.video_id}: fancam missing published_at"
            assert it.view_count is not None and it.view_count > 0, (
                f"{gid}/{it.video_id}: fancam has zero/null view_count={it.view_count}"
            )
            assert it.song_title.strip(), f"{gid}/{it.video_id}: empty song_title"

        for mid in GROUP_MEMBERS[gid]:
            checked_members += 1
            assert by_member[mid] >= 20, f"{gid}/{mid}: fancam count {by_member[mid]} < 20"
            assert meta_members[mid].fancam_count == by_member[mid]

    assert checked_members == 28
    assert total_fancams >= 1100


def test_v8_official_playlists_and_self_variety_series_depth() -> None:
    expected_series_floors = {
        "123_ive": 30,
        "izone_enozi_cam": 30,
        "super_illit": 15,
        "kiki_pang_pang": 10,
    }
    series_seen: dict[str, int] = {}

    for gid in ACTIVE_GROUP_IDS:
        g_dir = DATA_DIR / "groups" / gid
        cat = GroupCatalog.model_validate(json.loads((g_dir / "catalog.json").read_text(encoding="utf-8")))
        arc = GroupArchive.model_validate(json.loads((g_dir / "archive.json").read_text(encoding="utf-8")))
        known_vids = {v.video_id for v in cat.videos} | {a.video_id for a in arc.items}

        assert len(cat.self_variety_series) >= 3, f"{gid}: expected >= 3 self_variety_series"
        for ser in cat.self_variety_series:
            assert ser.official_playlist_id and PLAYLIST_ID_RE.match(ser.official_playlist_id), (
                f"{gid}/{ser.series_id}: invalid official_playlist_id={ser.official_playlist_id!r}"
            )
            assert len(ser.episode_video_ids) >= 3, (
                f"{gid}/{ser.series_id}: only {len(ser.episode_video_ids)} episodes (< 3)"
            )
            assert ser.starter_video_id in ser.episode_video_ids
            missing = [v for v in ser.episode_video_ids if v not in known_vids]
            assert not missing, f"{gid}/{ser.series_id}: unarchived episode_video_ids={missing[:5]}"
            series_seen[ser.series_id] = len(ser.episode_video_ids)

    for sid, floor in expected_series_floors.items():
        assert series_seen.get(sid, 0) >= floor, (
            f"Series {sid} has {series_seen.get(sid, 0)} episodes, expected >= {floor}"
        )


def test_v8_archive_backfill_ive_split_eras_preview_and_full_search() -> None:
    # 1. IVE separate revive_plus and looks_can_kill eras
    ive_eras = [
        IdolEra.model_validate(x)
        for x in json.loads((DATA_DIR / "groups" / "ive" / "eras.json").read_text(encoding="utf-8"))
    ]
    ive_era_ids = {e.era_id for e in ive_eras}
    assert "revive_plus" in ive_era_ids, f"Missing 'revive_plus' in IVE eras: {ive_era_ids}"
    assert "looks_can_kill" in ive_era_ids, f"Missing 'looks_can_kill' in IVE eras: {ive_era_ids}"
    assert "revive_looks" not in ive_era_ids, "Merged 'revive_looks' era must be split in V8"

    # 2. Archive published_at (>= 90% per group, >= 95% overall) & view_count > 0 (>= 90%) + era_id
    total_arc = 0
    total_pub = 0
    total_vc = 0
    all_archive_video_pairs: set[tuple[str, str]] = set()
    all_fancam_pairs: set[tuple[str, str]] = set()

    for gid in ACTIVE_GROUP_IDS:
        g_dir = DATA_DIR / "groups" / gid
        arc = GroupArchive.model_validate(json.loads((g_dir / "archive.json").read_text(encoding="utf-8")))
        fc = GroupFancams.model_validate(json.loads((g_dir / "fancams.json").read_text(encoding="utf-8")))
        eras = {
            e["era_id"]
            for e in json.loads((g_dir / "eras.json").read_text(encoding="utf-8"))
        }

        pub_cnt = sum(1 for x in arc.items if x.published_at)
        vc_cnt = sum(1 for x in arc.items if (x.view_count or 0) > 0)
        era_cnt = sum(1 for x in arc.items if x.era_id in eras)

        assert pub_cnt / len(arc.items) >= 0.90, (
            f"{gid}: archive published_at coverage {pub_cnt}/{len(arc.items)} < 90%"
        )
        assert vc_cnt / len(arc.items) >= 0.90, (
            f"{gid}: archive view_count>0 coverage {vc_cnt}/{len(arc.items)} < 90%"
        )
        assert era_cnt / len(arc.items) >= 0.95, (
            f"{gid}: archive valid era_id coverage {era_cnt}/{len(arc.items)} < 95%"
        )

        total_arc += len(arc.items)
        total_pub += pub_cnt
        total_vc += vc_cnt

        for x in arc.items:
            all_archive_video_pairs.add((gid, x.video_id))
        for x in fc.items:
            all_fancam_pairs.add((gid, x.video_id))

        # 3. photos_preview.json < 40 KB and 100% real photos
        prev_fp = g_dir / "photos_preview.json"
        assert prev_fp.exists(), f"Missing {prev_fp}"
        assert prev_fp.stat().st_size < MAX_PHOTOS_PREVIEW_BYTES
        prev = json.loads(prev_fp.read_text(encoding="utf-8"))
        assert 20 <= len(prev["items"]) <= 36
        for pit in prev["items"]:
            assert pit["photo_type"] in REAL_PHOTO_TYPES
            assert not is_youtube_still_url(pit["full_url"])

    assert total_pub / total_arc >= 0.95, f"Overall archive published_at coverage {total_pub}/{total_arc} < 95%"
    assert total_vc / total_arc >= 0.90, f"Overall archive view_count coverage {total_vc}/{total_arc} < 90%"

    # 4. 100% full-archive & 100% fancam recall in search_index.json
    search_raw = json.loads((DATA_DIR / "search_index.json").read_text(encoding="utf-8"))
    indexed_videos = {
        (row["group_id"], row["video_id"])
        for row in search_raw
        if row.get("kind") == "video" and row.get("video_id")
    }
    indexed_fancams = {
        (row["group_id"], row["video_id"])
        for row in search_raw
        if row.get("kind") == "fancam" and row.get("video_id")
    }
    indexed_members = [row for row in search_raw if row.get("kind") == "member"]
    indexed_terms = [row for row in search_raw if row.get("kind") == "term"]

    assert all_archive_video_pairs.issubset(indexed_videos), (
        f"search_index.json missing {len(all_archive_video_pairs - indexed_videos)} archive videos"
    )
    assert all_fancam_pairs.issubset(indexed_fancams), (
        f"search_index.json missing {len(all_fancam_pairs - indexed_fancams)} fancams"
    )
    assert len(indexed_members) == 28
    assert len(indexed_terms) >= 104


def test_v8_refresh_workflow_two_job_and_timestamp_churn_guard() -> None:
    wf_text = REFRESH_WORKFLOW.read_text(encoding="utf-8")
    assert 'FORCE_JAVASCRIPT_ACTIONS_TO_NODE24: "true"' in wf_text
    assert "refresh-and-build:" in wf_text
    assert "needs: refresh-and-build" in wf_text
    assert "actions/upload-pages-artifact@v4" in wf_text
    assert "actions/deploy-pages@v4" in wf_text
    assert "synced_at_kst" in wf_text
    assert "photos_gallery.json" in wf_text
    assert "photos_preview.json" in wf_text
    assert "concept_sets.json" in wf_text
