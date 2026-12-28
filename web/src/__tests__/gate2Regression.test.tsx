import fs from 'node:fs';
import path from 'node:path';
import { Profiler } from 'react';
import { fileURLToPath } from 'node:url';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  GlossaryEntry,
  GroupArchive,
  GroupBundle,
  GroupId,
  GroupMeta,
  HubIndex,
  RelationshipCatalog,
  SearchIndexEntry,
} from '../types/idol';
import { ORDERED_GROUP_IDS } from '../lib/formatters';
import { parseHashRoute } from '../lib/router';
import {
  clearIdolCache,
  setGlossaryIndexForTest,
  setGroupArchiveForTest,
  setGroupBundleForTest,
  setSearchIndexForTest,
  setTier1ForTest,
} from '../lib/idolDataLoader';
import { buildThumbnailCandidateList } from '../components/ThumbnailImage';
import { GroupHomeView } from '../components/GroupHomeView';
import { GroupMemberNetworkView } from '../components/GroupMemberNetworkView';
import { GroupCourseTimelineView } from '../components/GroupCourseTimelineView';
import { GroupRecommendView } from '../components/GroupRecommendView';
import { GlossaryBrowseView } from '../components/GlossaryBrowseView';
import { IdolHubPortal } from '../components/IdolHubPortal';
import { SearchModal } from '../components/SearchModal';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../../public/data');

function readJson<T>(relPath: string): T {
  return JSON.parse(fs.readFileSync(path.join(DATA_DIR, relPath), 'utf-8')) as T;
}

function loadRealFlagshipData(groupId: 'kiiikiii' | 'illit') {
  const groups = readJson<GroupMeta[]>('groups.json');
  const hub = readJson<HubIndex>('hub_index.json');
  const relationships = readJson<RelationshipCatalog>('relationships.json');
  const searchIndex = readJson<SearchIndexEntry[]>('search_index.json');
  const glossaryIndex = readJson<GlossaryEntry[]>('glossary_index.json');

  const meta = groups.find((g) => g.group_id === groupId)!;
  const catalog = readJson<GroupBundle['catalog']>(`groups/${groupId}/catalog.json`);
  const eras = readJson<GroupBundle['eras']>(`groups/${groupId}/eras.json`);
  const roadmap = readJson<GroupBundle['roadmap']>(`groups/${groupId}/roadmap.json`);
  const glossary = readJson<GlossaryEntry[]>(`groups/${groupId}/lore_glossary.json`);
  const archive = readJson<GroupArchive>(`groups/${groupId}/archive.json`);

  const bundle: GroupBundle = {
    group_id: groupId,
    meta,
    catalog,
    eras,
    roadmap,
    glossary,
  };

  setTier1ForTest(groups, hub, relationships);
  setSearchIndexForTest(searchIndex);
  setGlossaryIndexForTest(glossaryIndex);
  setGroupBundleForTest(groupId, bundle);
  setGroupArchiveForTest(groupId, archive);

  return { groups, hub, relationships, searchIndex, glossaryIndex, meta, bundle, archive };
}

afterEach(() => {
  cleanup();
  clearIdolCache();
});

describe('Gate 2 Empirical Boundary & Regression Probes', () => {
  it('routes all 27 GroupIds, falls back invalid #/group/rescene to hub, and #/group/kiiikiii/unknown_tab to home', () => {
    expect(ORDERED_GROUP_IDS).toHaveLength(27);
    for (const gid of ORDERED_GROUP_IDS) {
      expect(parseHashRoute(`#/group/${gid}`)).toEqual({
        kind: 'group',
        groupId: gid,
        tab: 'home',
      });
      for (const tab of ['home', 'network', 'course', 'glossary', 'recommend'] as const) {
        expect(parseHashRoute(`#/group/${gid}/${tab}`)).toEqual({
          kind: 'group',
          groupId: gid,
          tab,
        });
      }
    }

    expect(parseHashRoute('#/group/rescene')).toEqual({ kind: 'hub', hubTab: 'gate' });
    expect(parseHashRoute('#/group/rescene/network')).toEqual({ kind: 'hub', hubTab: 'gate' });
    expect(parseHashRoute('#/group/kiiikiii/unknown_tab')).toEqual({
      kind: 'group',
      groupId: 'kiiikiii',
      tab: 'home',
    });
  });

  it('populates KiiiKiii & ILLIT GroupHomeView shelves with deduped video_ids, valid 3-tier thumbnails, and 0 mqdefault.jpg', { timeout: 5000 }, () => {
    for (const gid of ['kiiikiii', 'illit'] as const) {
      const { groups, hub, relationships, meta, bundle, archive } = loadRealFlagshipData(gid);
      const { container } = render(
        <GroupHomeView
          groupId={gid}
          groupMeta={meta}
          bundle={bundle}
          archive={archive}
          groups={groups}
          hub={hub}
          relationships={relationships}
          urlMode="https"
          onOpenDetail={vi.fn()}
          onOpenQueueSheet={vi.fn()}
          onSwitchTab={vi.fn()}
          onFocusMemberInNetwork={vi.fn()}
          onOpenTimelineCategory={vi.fn()}
          onEnterPartnerGroup={vi.fn()}
        />
      );

      for (const shelfId of [
        'shelf-mv',
        'shelf-variety',
        'shelf-stage-live',
        'shelf-shorts',
        'shelf-behind',
      ]) {
        const shelfEl = screen.getByTestId(shelfId);
        const cards = Array.from(shelfEl.querySelectorAll('[data-testid^="video-card-"]')).filter(
          (el) => !el.getAttribute('data-testid')?.includes('-play-') && !el.getAttribute('data-testid')?.includes('-detail-')
        );
        expect(cards.length).toBeGreaterThanOrEqual(3);
        const testIds = cards.map((c) => c.getAttribute('data-testid'));
        expect(new Set(testIds).size).toBe(testIds.length);
      }

      const imgs = Array.from(container.querySelectorAll('img'));
      for (const img of imgs) {
        const src = img.getAttribute('src') ?? '';
        expect(src).not.toContain('mqdefault');
      }

      // Check 3-tier ladder helper directly
      const candidates = buildThumbnailCandidateList(
        'https://i.ytimg.com/vi/abc12345678/mqdefault.jpg',
        null,
        'abc12345678'
      );
      expect(candidates).toEqual([
        'https://i.ytimg.com/vi/abc12345678/maxresdefault.jpg',
        'https://i.ytimg.com/vi/abc12345678/sddefault.jpg',
        'https://i.ytimg.com/vi/abc12345678/hqdefault.jpg',
      ]);

      cleanup();
      clearIdolCache();
    }
  });

  it('handles IdolHubPortal 25-group opt-in drawer toggle, GroupRecommendView multi-member chemistry & empty state, CourseTimeline & Glossary edge cases', { timeout: 5000 }, () => {
    const { groups, hub, relationships, meta, bundle, archive } = loadRealFlagshipData('kiiikiii');

    // 1. Hub 25-group opt-in drawer toggle
    render(
      <IdolHubPortal
        groups={groups}
        hub={hub}
        relationships={relationships}
        hubTab="gate"
        pinnedGroups={['kiiikiii', 'illit']}
        urlMode="https"
        onHubTabChange={vi.fn()}
        onEnterGroup={vi.fn()}
        onTogglePinGroup={vi.fn()}
        onOpenSearch={vi.fn()}
        onOpenYouTubeGuide={vi.fn()}
        onOpenDetail={vi.fn()}
      />
    );
    expect(screen.queryByTestId('hub-directory')).toBeNull();
    fireEvent.click(screen.getByTestId('hub-toggle-all-groups'));
    const directory = screen.getByTestId('hub-directory');
    expect(directory.querySelectorAll('[data-testid^="group-hub-tile-"]')).toHaveLength(27);
    fireEvent.click(screen.getByTestId('hub-toggle-all-groups'));
    expect(screen.queryByTestId('hub-directory')).toBeNull();
    cleanup();

    // 2. GroupRecommendView multi-member chemistry selection + impossible filter reset
    const stableInitialMembers: string[] = [];
    render(
      <GroupRecommendView
        groupId="kiiikiii"
        groupMeta={meta}
        bundle={bundle}
        archive={archive}
        loadingArchive={false}
        groups={groups}
        initialMembers={stableInitialMembers}
        urlMode="https"
        onOpenDetail={vi.fn()}
        onOpenQueueSheet={vi.fn()}
      />
    );
    fireEvent.click(screen.getByTestId('recommend-member-jiyu'));
    fireEvent.click(screen.getByTestId('recommend-member-leesol'));
    expect(screen.getByTestId('group-recommend-grid').querySelectorAll('article').length).toBeGreaterThan(0);

    // Impossible combo: shorts_binge mood + long duration (15m+)
    fireEvent.click(screen.getByTestId('recommend-mood-shorts_binge'));
    fireEvent.click(screen.getByTestId('recommend-duration-long'));
    expect(screen.getByTestId('group-recommend-empty')).toBeTruthy();
    fireEvent.click(screen.getByTestId('group-recommend-empty').querySelector('button')!);
    expect(screen.getByTestId('group-recommend-grid').querySelectorAll('article').length).toBe(6);
    cleanup();

    // 3. GroupCourseTimelineView empty search & roadmap view (no Step/입문 leaks)
    render(
      <GroupCourseTimelineView
        groupId="kiiikiii"
        groupMeta={meta}
        bundle={bundle}
        archive={archive}
        loadingArchive={false}
        groups={groups}
        urlMode="https"
        onOpenDetail={vi.fn()}
        onOpenQueueSheet={vi.fn()}
      />
    );
    const searchInput = screen.getByRole('searchbox') as HTMLInputElement;
    fireEvent.change(searchInput, { target: { value: '___NON_EXISTENT_QUERY_XYZ___' } });
    expect(screen.getByTestId('timeline-archive-count').textContent).toContain('0 /');
    fireEvent.click(screen.getByTestId('course-submode-roadmap'));
    const roadmapText = screen.getByTestId('course-roadmap-panel').textContent ?? '';
    expect(roadmapText).not.toContain('입문');
    expect(roadmapText).not.toContain('정주행');
    cleanup();

    // 4. GlossaryBrowseView empty search & reset
    render(
      <GlossaryBrowseView
        groups={groups}
        relationships={relationships}
        loadedGroups={{ kiiikiii: bundle }}
        activeGroup="kiiikiii"
        activeAgency="starship"
        lockedGroupId="kiiikiii"
        onSelectGroup={vi.fn()}
        onSelectAgency={vi.fn()}
        onOpenDetail={vi.fn()}
      />
    );
    fireEvent.change(screen.getByTestId('glossary-search-input'), {
      target: { value: '___NO_MATCH_999___' },
    });
    expect(screen.getByTestId('glossary-empty-state')).toBeTruthy();
    fireEvent.click(screen.getByTestId('glossary-reset-btn'));
    expect(screen.getByTestId('glossary-card-grid')).toBeTruthy();
  });

  it('REGRESSION PROBE: SearchModal empty query works, and glossary search hits must not leak unsanitized 정주행/입덕/덕질 사전', { timeout: 5000 }, () => {
    const { groups, hub, bundle } = loadRealFlagshipData('kiiikiii');

    // Empty query returns instant results
    const { rerender } = render(
      <SearchModal
        isOpen
        onClose={vi.fn()}
        query=""
        onQueryChange={vi.fn()}
        groups={groups}
        hub={hub}
        loadedGroups={{ kiiikiii: bundle }}
        scopedGroupId="kiiikiii"
        urlMode="https"
        onEnsureGroupLoaded={async () => bundle}
        onOpenDetail={vi.fn()}
      />
    );
    expect(screen.getByTestId('search-modal').querySelectorAll('[data-testid^="search-result-"]').length).toBeGreaterThan(0);

    // Search for "루틴" -> matches kiiikiii_plat_self_variety ("키키팡팡 · KiiiPoiiint 주간 정주행 루틴")
    rerender(
      <SearchModal
        isOpen
        onClose={vi.fn()}
        query="루틴"
        onQueryChange={vi.fn()}
        groups={groups}
        hub={hub}
        loadedGroups={{ kiiikiii: bundle }}
        scopedGroupId="kiiikiii"
        urlMode="https"
        onEnsureGroupLoaded={async () => bundle}
        onOpenDetail={vi.fn()}
      />
    );
    const modalText = screen.getByTestId('search-modal').textContent ?? '';
    expect(modalText).not.toContain('정주행');
    expect(modalText).not.toContain('덕질 사전');
  });

  it('REGRESSION PROBE: GroupRecommendView must not infinite-loop when initialMembers prop is omitted', () => {
    const { meta, bundle, archive, groups } = loadRealFlagshipData('kiiikiii');
    let renders = 0;
    expect(() =>
      render(
        <Profiler
          id="recommend-loop-guard"
          onRender={() => {
            renders += 1;
            if (renders > 20) {
              throw new Error(`Infinite render loop detected (${renders} renders)`);
            }
          }}
        >
          <GroupRecommendView
            groupId="kiiikiii"
            groupMeta={meta}
            bundle={bundle}
            archive={archive}
            loadingArchive={false}
            groups={groups}
            urlMode="https"
            onOpenDetail={vi.fn()}
            onOpenQueueSheet={vi.fn()}
          />
        </Profiler>
      )
    ).not.toThrow();
    expect(renders).toBeLessThanOrEqual(5);
  });

  it('REGRESSION PROBE: GroupMemberNetworkView sanitizes member signature_hook_ko (ILLIT Wonhee must not render 입덕)', () => {
    const { groups, relationships, meta, bundle, archive } = loadRealFlagshipData('illit');
    render(
      <GroupMemberNetworkView
        groupId="illit"
        groupMeta={meta}
        bundle={bundle}
        archive={archive}
        groups={groups}
        relationships={relationships}
        initialFocusMemberId="wonhee"
        onOpenDetail={vi.fn()}
        onJumpToMemberRecommend={vi.fn()}
        onJumpToMemberTimeline={vi.fn()}
        onEnterPartnerGroup={vi.fn()}
      />
    );
    const inspectorText = screen.getByTestId('member-network-inspector').textContent ?? '';
    expect(inspectorText).not.toContain('입덕');
  });
});
