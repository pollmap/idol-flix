import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDownUp,
  CalendarRange,
  ChevronDown,
  ListVideo,
  Loader2,
  RotateCcw,
  Search,
  Sparkles,
} from 'lucide-react';
import type {
  ActiveAgencyFilter,
  ActiveGroupFilter,
  GroupArchive,
  GroupBundle,
  GroupId,
  GroupMeta,
  HubIndex,
  IdolEra,
  RelationshipCatalog,
  SearchIndexEntry,
  VideoCategory,
  YouTubeLinkPlan,
  YouTubeUrlMode,
} from '../types/idol';
import {
  ANCHOR_GROUP_IDS,
  FLAGSHIP_GROUP_IDS,
  GROUP_FALLBACK_META,
  ORDERED_AGENCY_IDS,
  ORDERED_GROUP_IDS,
  ORDERED_VIDEO_CATEGORIES,
  VIDEO_CATEGORY_META,
  getGroupIdsInAgency,
  resolveAgencyMeta,
  resolveGroupShortTitle,
} from '../lib/formatters';
import {
  getCachedGroupArchiveSync,
  getCachedSearchIndexSync,
  loadGroupArchive,
  loadSearchIndex,
} from '../lib/idolDataLoader';
import { buildQueueLinkPlan } from '../lib/youtubeLink';
import {
  VideoCard,
  extractVideoId,
  isArchiveVideoItem,
  normalizeArchiveVideo,
  type CinemaVideoItem,
} from './VideoCard';
import type { DetailTarget } from './DetailModal';

export type TimelineSortMode = 'oldest_first' | 'newest_first';

export const TIMELINE_PAGE_SIZE = 48;

export interface TimelineBrowseViewProps {
  groups: GroupMeta[];
  hub?: HubIndex | null;
  relationships?: RelationshipCatalog | null;
  loadedGroups: Partial<Record<GroupId, GroupBundle>>;
  activeGroup: ActiveGroupFilter;
  activeAgency: ActiveAgencyFilter;
  selectedEraId: string;
  selectedYear: number | null;
  selectedCategory: VideoCategory | '';
  selectedMember: string;
  searchQuery: string;
  sortMode: TimelineSortMode;
  loadingGroupId?: GroupId | null;
  errorGroupId?: GroupId | null;
  errorMessage?: string | null;
  urlMode: YouTubeUrlMode;
  onSelectGroup: (groupId: ActiveGroupFilter) => void;
  onSelectAgency: (agencyId: ActiveAgencyFilter) => void;
  onEraChange: (eraId: string) => void;
  onYearChange: (year: number | null) => void;
  onCategoryChange: (category: VideoCategory | '') => void;
  onMemberChange: (memberName: string) => void;
  onSearchQueryChange: (q: string) => void;
  onSortModeChange: (sort: TimelineSortMode) => void;
  onResetFilters: () => void;
  onRetryGroup?: (groupId: GroupId) => void;
  onOpenDetail: (target: DetailTarget) => void;
  onOpenQueueSheet: (plan: YouTubeLinkPlan, title: string) => void;
}

const ERA_TYPE_LABELS: Record<IdolEra['era_type'], string> = {
  debut: '데뷔',
  single: '싱글',
  mini_album: '미니앨범',
  full_album: '정규앨범',
  special: '스페셜',
  unit: '유닛',
};

function getSafeCategory(item: CinemaVideoItem): VideoCategory {
  if (isArchiveVideoItem(item)) {
    return item.is_short && item.category !== 'shorts_challenge'
      ? 'shorts_challenge'
      : item.category;
  }
  return item.category;
}

function getViewCount(item: CinemaVideoItem): number {
  if ('view_count' in item && typeof item.view_count === 'number' && Number.isFinite(item.view_count)) {
    return item.view_count;
  }
  return 0;
}

export function TimelineBrowseView({
  groups,
  hub = null,
  relationships = null,
  loadedGroups,
  activeGroup,
  activeAgency,
  selectedEraId,
  selectedYear,
  selectedCategory,
  selectedMember,
  searchQuery,
  sortMode,
  loadingGroupId = null,
  errorGroupId = null,
  errorMessage = null,
  urlMode,
  onSelectGroup,
  onSelectAgency,
  onEraChange,
  onYearChange,
  onCategoryChange,
  onMemberChange,
  onSearchQueryChange,
  onSortModeChange,
  onResetFilters,
  onRetryGroup,
  onOpenDetail,
  onOpenQueueSheet,
}: TimelineBrowseViewProps) {
  const [searchIndex, setSearchIndex] = useState<SearchIndexEntry[]>(
    () => getCachedSearchIndexSync() ?? []
  );
  const [loadingIndex, setLoadingIndex] = useState(false);

  const [groupArchive, setGroupArchive] = useState<GroupArchive | null>(() =>
    activeGroup !== 'all' ? getCachedGroupArchiveSync(activeGroup) ?? null : null
  );
  const [loadingArchive, setLoadingArchive] = useState(false);
  const [visibleCount, setVisibleCount] = useState(TIMELINE_PAGE_SIZE);

  // Load Tier-1.5 search_index when viewing 'all'
  useEffect(() => {
    if (activeGroup !== 'all') return;
    const cached = getCachedSearchIndexSync();
    if (cached) {
      setSearchIndex(cached);
      setLoadingIndex(false);
      return;
    }
    const controller = new AbortController();
    setLoadingIndex(true);
    void loadSearchIndex({ signal: controller.signal })
      .then((entries) => {
        setSearchIndex(entries);
        setLoadingIndex(false);
      })
      .catch(() => {
        setLoadingIndex(false);
      });
    return () => controller.abort();
  }, [activeGroup]);

  // Load per-group full archive.json (400-1,500+ items) when a specific group is selected
  useEffect(() => {
    if (activeGroup === 'all') {
      setGroupArchive(null);
      setLoadingArchive(false);
      return;
    }

    const cached = getCachedGroupArchiveSync(activeGroup);
    if (cached) {
      setGroupArchive(cached);
      setLoadingArchive(false);
      return;
    }

    setGroupArchive(null);
    const controller = new AbortController();
    setLoadingArchive(true);
    void loadGroupArchive(activeGroup, { signal: controller.signal })
      .then((arch) => {
        setGroupArchive(arch);
        setLoadingArchive(false);
      })
      .catch(() => {
        setLoadingArchive(false);
      });

    return () => controller.abort();
  }, [activeGroup]);

  // Reset pagination window whenever filters, group, or sort change
  useEffect(() => {
    setVisibleCount(TIMELINE_PAGE_SIZE);
  }, [
    activeGroup,
    activeAgency,
    selectedEraId,
    selectedYear,
    selectedCategory,
    selectedMember,
    searchQuery,
    sortMode,
  ]);

  const groupMap = useMemo(() => new Map(groups.map((g) => [g.group_id, g])), [groups]);

  const agencyGroupIds = useMemo(() => {
    if (activeAgency === 'all') return [...ORDERED_GROUP_IDS];
    return getGroupIdsInAgency(activeAgency, groups, relationships);
  }, [activeAgency, groups, relationships]);

  const activeBundle = activeGroup !== 'all' ? loadedGroups[activeGroup] : undefined;
  const activeGroupMeta =
    activeGroup !== 'all' ? (groupMap.get(activeGroup) ?? activeBundle?.meta) : undefined;

  const sortedEras = useMemo(() => {
    if (!activeBundle) return [];
    return [...activeBundle.eras].sort((a, b) => a.release_date.localeCompare(b.release_date));
  }, [activeBundle]);

  const eraOrderById = useMemo(() => {
    const map = new Map<string, number>();
    sortedEras.forEach((era, idx) => {
      map.set(era.era_id, idx);
    });
    return map;
  }, [sortedEras]);

  const selectedEra = useMemo(
    () => sortedEras.find((e) => e.era_id === selectedEraId) ?? null,
    [selectedEraId, sortedEras]
  );

  // Build merged candidate pool: curated catalog.videos (preferred) + full groupArchive.items (deduplicated by video_id)
  const rawVideos: CinemaVideoItem[] = useMemo(() => {
    if (activeGroup !== 'all') {
      const mergedMap = new Map<string, CinemaVideoItem>();

      if (activeBundle) {
        for (const v of activeBundle.catalog.videos) {
          mergedMap.set(v.video_id, v);
        }
      }

      if (groupArchive) {
        for (const item of groupArchive.items) {
          if (!item.video_id || mergedMap.has(item.video_id)) continue;
          mergedMap.set(item.video_id, normalizeArchiveVideo(item));
        }
      }

      return Array.from(mergedMap.values());
    }

    const allowedSet = new Set(agencyGroupIds);
    const itemsMap = new Map<string, CinemaVideoItem>();

    // Prefer loaded Tier-2 bundles + any cached group archives first
    for (const gid of agencyGroupIds) {
      const b = loadedGroups[gid];
      if (b) {
        for (const v of b.catalog.videos) {
          const key = `${gid}:${v.video_id}`;
          if (!itemsMap.has(key)) itemsMap.set(key, v);
        }
      }
      const cachedArch = getCachedGroupArchiveSync(gid);
      if (cachedArch) {
        for (const item of cachedArch.items) {
          const key = `${gid}:${item.video_id}`;
          if (!itemsMap.has(key)) itemsMap.set(key, normalizeArchiveVideo(item));
        }
      }
    }

    // Fill with Tier-1.5 search_index
    for (const entry of searchIndex) {
      if (!allowedSet.has(entry.group_id)) continue;
      const key = `${entry.group_id}:${entry.id}`;
      if (!itemsMap.has(key)) itemsMap.set(key, entry);
    }

    // Fallback to Tier-1 HubIndex pools if search_index hasn't loaded yet
    if (hub) {
      const hubPool = [
        ...(hub.hero_candidates ?? []),
        ...(hub.top10_pool ?? []),
        ...(hub.themed_rails ?? []).flatMap((r) => r.items),
        ...(hub.random_pool ?? []),
      ];
      for (const unit of hubPool) {
        if (!allowedSet.has(unit.group_id)) continue;
        const key = `${unit.group_id}:${unit.video_id}`;
        if (!itemsMap.has(key)) itemsMap.set(key, unit);
      }
    }

    return Array.from(itemsMap.values());
  }, [activeBundle, activeGroup, agencyGroupIds, groupArchive, hub, loadedGroups, searchIndex]);

  const availableYears = useMemo(() => {
    const years = new Set<number>();
    for (const v of rawVideos) {
      const yr = Number((v.published_at || '').slice(0, 4));
      if (Number.isFinite(yr) && yr >= 2005 && yr <= 2030) {
        years.add(yr);
      }
    }
    return Array.from(years).sort((a, b) => a - b);
  }, [rawVideos]);

  const categoryCounts = useMemo(() => {
    const counts: Record<VideoCategory, number> = {
      self_variety: 0,
      mv_concept: 0,
      stage_perf: 0,
      live_vocal: 0,
      guest_variety: 0,
      behind_live: 0,
      meme_viral: 0,
      shorts_challenge: 0,
    };
    for (const v of rawVideos) {
      const cat = getSafeCategory(v);
      if (counts[cat] !== undefined) counts[cat] += 1;
    }
    return counts;
  }, [rawVideos]);

  const memberAliasMap = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const m of activeGroupMeta?.members ?? []) {
      const keys = new Set<string>([
        m.name_ko.toLowerCase(),
        m.name_en.toLowerCase(),
        m.member_id.toLowerCase(),
      ]);
      map.set(m.name_ko, keys);
    }
    return map;
  }, [activeGroupMeta?.members]);

  const filteredVideos = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const memberKeys = selectedMember ? memberAliasMap.get(selectedMember) : null;

    const matched = rawVideos.filter((v) => {
      const vEra = v.era_id ?? '';
      if (selectedEraId && vEra !== selectedEraId) return false;

      if (selectedYear !== null) {
        const yr = Number((v.published_at || '').slice(0, 4));
        if (yr !== selectedYear) return false;
      }

      if (selectedCategory && getSafeCategory(v) !== selectedCategory) return false;

      if (selectedMember) {
        const targetLower = selectedMember.toLowerCase();
        const hitMember = v.featured_members.some((fm) => {
          const fmLower = fm.trim().toLowerCase();
          if (fmLower === targetLower || fmLower.includes(targetLower)) return true;
          return memberKeys ? memberKeys.has(fmLower) : false;
        });
        if (!hitMember) return false;
      }

      if (q) {
        const summary = 'summary_ko' in v && v.summary_ko ? v.summary_ko : '';
        const tags = 'tags' in v && Array.isArray(v.tags) ? v.tags : [];
        const haystack = [
          v.title_ko,
          summary,
          v.channel_name,
          resolveGroupShortTitle(v.group_id, groups),
          ...v.featured_members,
          ...tags,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    matched.sort((a, b) => {
      const dateA = (a.published_at || '').trim();
      const dateB = (b.published_at || '').trim();

      if (dateA && dateB && dateA !== dateB) {
        return sortMode === 'oldest_first'
          ? dateA.localeCompare(dateB)
          : dateB.localeCompare(dateA);
      }
      // Dated items always appear before undated bulk-harvested items
      if (dateA && !dateB) return -1;
      if (!dateA && dateB) return 1;

      // Both undated or same date: sort by era chronological order, then view count descending
      const eraIdxA = a.era_id ? (eraOrderById.get(a.era_id) ?? Number.MAX_SAFE_INTEGER) : Number.MAX_SAFE_INTEGER;
      const eraIdxB = b.era_id ? (eraOrderById.get(b.era_id) ?? Number.MAX_SAFE_INTEGER) : Number.MAX_SAFE_INTEGER;
      if (eraIdxA !== eraIdxB) {
        return sortMode === 'oldest_first' ? eraIdxA - eraIdxB : eraIdxB - eraIdxA;
      }

      const vcDiff = getViewCount(b) - getViewCount(a);
      if (vcDiff !== 0) return vcDiff;

      return extractVideoId(a).localeCompare(extractVideoId(b));
    });

    return matched;
  }, [
    eraOrderById,
    groups,
    memberAliasMap,
    rawVideos,
    searchQuery,
    selectedCategory,
    selectedEraId,
    selectedMember,
    selectedYear,
    sortMode,
  ]);

  const visibleVideos = useMemo(
    () => filteredVideos.slice(0, visibleCount),
    [filteredVideos, visibleCount]
  );
  const remainingCount = Math.max(0, filteredVideos.length - visibleVideos.length);

  const queuePlan = useMemo(() => {
    if (filteredVideos.length === 0) return null;
    const queueInputs = filteredVideos.slice(0, 50).map((item) => ({
      video_id: extractVideoId(item),
      title_ko: item.title_ko,
      group_id: item.group_id,
      duration_sec: item.duration_sec,
    }));
    const scopeTitle =
      activeGroup !== 'all'
        ? resolveGroupShortTitle(activeGroup, groups)
        : activeAgency !== 'all'
          ? resolveAgencyMeta(activeAgency, relationships).short_title
          : '아이돌플릭스';
    return buildQueueLinkPlan(queueInputs, {
      titleKo: `${scopeTitle} 타임라인 재생 큐`,
      urlMode,
      labelPrefix: `${scopeTitle} 타임라인`,
    });
  }, [activeAgency, activeGroup, filteredVideos, groups, relationships, urlMode]);

  const isLoadingGroup =
    activeGroup !== 'all' && loadingGroupId === activeGroup && !activeBundle;
  const hasGroupError =
    activeGroup !== 'all' && errorGroupId === activeGroup && !activeBundle && !groupArchive;

  const hasActiveFilters =
    Boolean(selectedEraId) ||
    selectedYear !== null ||
    Boolean(selectedCategory) ||
    Boolean(selectedMember) ||
    Boolean(searchQuery.trim());

  const totalArchiveBadgeCount =
    activeGroup !== 'all'
      ? Math.max(
          rawVideos.length,
          groupArchive?.total_count ?? 0,
          activeGroupMeta?.archive_video_count ?? 0
        )
      : rawVideos.length;

  return (
    <section
      data-testid="timeline-browse-view"
      className="px-3 sm:px-6 lg:px-10 pt-5 sm:pt-7 pb-14 max-w-[1440px] mx-auto space-y-6"
    >
      {/* Top 5-Agency + 27-Group Switcher Bar */}
      <div
        data-testid="timeline-switcher-bar"
        className="rounded-[8px] bg-[#181818] border border-white/10 p-3.5 sm:p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CalendarRange className="w-4 h-4 text-[#E50914] shrink-0" />
            <span className="text-[12px] font-extrabold tracking-[0.08em] uppercase text-[#F5F2EB]">
              5대 기획사 · 27그룹 전체 공식 아카이브 &amp; 연대기
            </span>
          </div>
          <span className="text-[11.5px] text-[#808080]">
            데뷔부터 2026년 컴백까지 전체 공식 영상·쇼츠 챌린지를 활동기·카테고리·멤버별로 탐색하세요
          </span>
        </div>

        {/* Agency Filter Row */}
        <div
          role="group"
          aria-label="타임라인 기획사 필터"
          className="flex flex-wrap items-center gap-1.5"
        >
          <button
            type="button"
            data-testid="timeline-agency-all"
            aria-pressed={activeAgency === 'all'}
            onClick={() => onSelectAgency('all')}
            className={`min-h-[32px] px-3 rounded-full text-[12px] font-extrabold border transition-colors cursor-pointer whitespace-nowrap ${
              activeAgency === 'all'
                ? 'bg-[#E50914] border-[#E50914] text-white'
                : 'bg-[#141414] border-white/12 text-[#B3B3B3] hover:text-white'
            }`}
          >
            전체 5대 기획사 (27)
          </button>

          {ORDERED_AGENCY_IDS.map((aId) => {
            const meta = resolveAgencyMeta(aId, relationships);
            const selected = activeAgency === aId;
            return (
              <button
                key={aId}
                type="button"
                data-testid={`timeline-agency-${aId}`}
                aria-pressed={selected}
                onClick={() => onSelectAgency(aId)}
                style={
                  selected
                    ? { borderColor: meta.accent_color, backgroundColor: '#232323' }
                    : undefined
                }
                className={`min-h-[32px] px-3 rounded-full text-[12px] font-bold border inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  selected
                    ? 'text-white'
                    : 'bg-[#141414] border-white/12 text-[#B3B3B3] hover:text-white'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: meta.accent_color }}
                />
                <span>{meta.short_title}</span>
              </button>
            );
          })}
        </div>

        {/* Group Filter Row */}
        <div
          role="tablist"
          aria-label="타임라인 그룹 선택"
          className="flex items-center sm:flex-wrap gap-1.5 overflow-x-auto sm:overflow-visible no-scrollbar pb-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeGroup === 'all'}
            data-testid="timeline-group-pill-all"
            onClick={() => onSelectGroup('all')}
            className={`min-h-[32px] px-3 rounded-[5px] text-[12px] font-extrabold border shrink-0 transition-colors cursor-pointer whitespace-nowrap ${
              activeGroup === 'all'
                ? 'bg-[#F5F2EB] border-[#F5F2EB] text-[#141414]'
                : 'bg-[#141414] border-white/12 text-[#B3B3B3] hover:text-white'
            }`}
          >
            전체 그룹 모아보기
          </button>

          {agencyGroupIds.map((gid) => {
            const meta = groupMap.get(gid);
            const fb = GROUP_FALLBACK_META[gid];
            const selected = activeGroup === gid;
            const isFlagship = FLAGSHIP_GROUP_IDS.has(gid);
            const isAnchor = meta?.is_anchor ?? ANCHOR_GROUP_IDS.has(gid);
            const chipAccent = meta?.accent_color ?? fb.accentColor;

            return (
              <button
                key={gid}
                type="button"
                role="tab"
                aria-selected={selected}
                data-testid={`timeline-group-pill-${gid}`}
                onClick={() => onSelectGroup(gid)}
                style={
                  selected
                    ? { borderColor: chipAccent, backgroundColor: '#F5F2EB', color: '#141414' }
                    : undefined
                }
                className={`min-h-[32px] px-3 rounded-[5px] text-[12px] font-bold border inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer whitespace-nowrap ${
                  selected
                    ? 'font-extrabold'
                    : isFlagship
                      ? 'bg-[#22191E] border-[#FF4D8D]/40 text-[#F5F2EB] hover:bg-[#2C2027]'
                      : 'bg-[#141414] border-white/10 text-[#B3B3B3] hover:bg-[#222222] hover:text-white'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: chipAccent }}
                />
                <span>{meta?.short_title ?? fb.shortTitle}</span>
                {isFlagship ? (
                  <span className="text-[9.5px] font-black px-1 py-0.5 rounded bg-[#E50914] text-white leading-none">
                    ★ 입덕 최애
                  </span>
                ) : isAnchor ? (
                  <span
                    className={`text-[9.5px] font-extrabold px-1 py-0.5 rounded leading-none ${
                      selected
                        ? 'bg-[#141414] text-[#F5C518]'
                        : 'bg-[#F5C518]/18 text-[#F5C518]'
                    }`}
                  >
                    ★ 대표
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      {/* Header + Search + Sort */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-4 border-b border-white/10">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-black text-[#F5F2EB] tracking-tight">
            {activeGroup !== 'all'
              ? `${activeGroupMeta?.title_ko ?? GROUP_FALLBACK_META[activeGroup].titleKo} 타임라인`
              : activeAgency !== 'all'
                ? `${resolveAgencyMeta(activeAgency, relationships).title_ko} 타임라인`
                : '27그룹 통합 타임라인 (2008–2026)'}
          </h1>
          <p
            data-testid="timeline-archive-count"
            className="text-[13px] text-[#B3B3B3] tabular-nums flex flex-wrap items-center gap-x-2 gap-y-1"
          >
            {activeGroup !== 'all' ? (
              <span>
                {resolveGroupShortTitle(activeGroup, groups)} 전체 공식 아카이브{' '}
                <strong className="text-[#46D369]">
                  {totalArchiveBadgeCount.toLocaleString()}편
                </strong>{' '}
                · 조건 일치 <strong className="text-[#F5F2EB]">{filteredVideos.length.toLocaleString()}편</strong>
              </span>
            ) : (
              <span>
                총 <strong className="text-[#F5F2EB]">{filteredVideos.length.toLocaleString()}편</strong> 표시 중
              </span>
            )}
            {(loadingArchive || (activeGroup === 'all' && loadingIndex)) && (
              <span className="inline-flex items-center gap-1 text-[#F5C518]">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>전체 아카이브 불러오는 중...</span>
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex items-center bg-[#181818] border border-white/14 rounded-[5px] px-3 h-10 min-w-[220px] sm:min-w-[270px]">
            <Search className="w-4 h-4 text-[#808080] mr-2 shrink-0" />
            <input
              type="text"
              role="searchbox"
              value={searchQuery}
              onChange={(e) => onSearchQueryChange(e.target.value)}
              placeholder="곡명·멤버·채널·키워드 필터..."
              aria-label="타임라인 내 검색"
              data-testid="timeline-search-input"
              className="flex-1 min-w-0 bg-transparent text-[13px] text-white placeholder:text-[#808080] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchQueryChange('')}
                data-testid="timeline-search-clear-btn"
                className="ml-2 px-2 py-0.5 rounded-full bg-[#2A2A2A] hover:bg-[#383838] text-[11px] font-bold text-[#D2D2D2] hover:text-white cursor-pointer shrink-0"
              >
                지우기
              </button>
            )}
          </div>

          <button
            type="button"
            data-testid="timeline-sort-toggle"
            onClick={() =>
              onSortModeChange(sortMode === 'oldest_first' ? 'newest_first' : 'oldest_first')
            }
            className="h-10 px-3.5 rounded-[5px] bg-[#181818] hover:bg-[#232323] border border-white/14 text-[12.5px] font-bold text-[#F5F2EB] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <ArrowDownUp className="w-3.5 h-3.5 text-[#F5C518]" />
            <span>{sortMode === 'oldest_first' ? '오래된 순 (데뷔부터)' : '최신 순'}</span>
          </button>

          {queuePlan && queuePlan.isAvailable && (
            <button
              type="button"
              data-testid="timeline-launch-queue"
              onClick={() =>
                onOpenQueueSheet(
                  queuePlan,
                  activeGroup !== 'all'
                    ? `${resolveGroupShortTitle(activeGroup, groups)} 타임라인 큐`
                    : '타임라인 연속 재생 큐'
                )
              }
              className="h-10 px-3.5 rounded-[5px] bg-[#E50914] hover:bg-[#F6121D] text-white text-[12.5px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <ListVideo className="w-4 h-4" />
              <span>목록 큐 재생</span>
            </button>
          )}
        </div>
      </div>

      {/* Loading / Error for selected group */}
      {isLoadingGroup && rawVideos.length === 0 && (
        <div className="rounded-[8px] bg-[#181818] border border-white/10 p-10 text-center space-y-2.5">
          <Loader2 className="w-6 h-6 text-[#E50914] animate-spin mx-auto" />
          <p className="text-[14px] font-bold text-white">
            {resolveGroupShortTitle(activeGroup, groups)} 활동기·영상 데이터를 불러오는 중...
          </p>
        </div>
      )}

      {hasGroupError && (
        <div
          role="alert"
          className="rounded-[8px] bg-[#241B1B] border border-[#E50914]/45 p-6 text-center space-y-3"
        >
          <AlertCircle className="w-6 h-6 text-[#E50914] mx-auto" />
          <p className="text-[14px] font-bold text-white">
            데이터를 불러오지 못했습니다: {errorMessage}
          </p>
          {onRetryGroup && (
            <button
              type="button"
              onClick={() => onRetryGroup(activeGroup)}
              className="min-h-[38px] px-4 rounded-[4px] bg-[#E50914] text-white text-[13px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>다시 불러오기</span>
            </button>
          )}
        </div>
      )}

      {/* Chronological Era Jump Chips (when a specific group is selected & loaded) */}
      {sortedEras.length > 0 && (
        <div data-testid="timeline-era-strip" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-extrabold text-[#F5C518] flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" />
              <span>활동기 · 컴백 타임라인 ({sortedEras.length}개 활동기)</span>
            </span>
            {selectedEraId && (
              <button
                type="button"
                onClick={() => onEraChange('')}
                className="text-[11.5px] font-bold text-[#B3B3B3] hover:text-white cursor-pointer"
              >
                전체 활동기 보기
              </button>
            )}
          </div>

          <div
            role="group"
            aria-label="활동기별 이동"
            className="flex items-center sm:flex-wrap gap-2 overflow-x-auto sm:overflow-visible no-scrollbar pb-1"
          >
            <button
              type="button"
              data-testid="timeline-era-all"
              aria-pressed={!selectedEraId}
              onClick={() => onEraChange('')}
              className={`shrink-0 px-3 py-2 rounded-[6px] border text-left transition-colors cursor-pointer ${
                !selectedEraId
                  ? 'bg-[#F5F2EB] border-[#F5F2EB] text-[#141414]'
                  : 'bg-[#181818] border-white/10 text-[#D2D2D2] hover:bg-[#232323]'
              }`}
            >
              <span className="block text-[11px] font-bold opacity-75">ALL ERAS</span>
              <span className="block text-[12.5px] font-extrabold">전체 활동기</span>
            </button>

            {sortedEras.map((era) => {
              const active = selectedEraId === era.era_id;
              return (
                <button
                  key={era.era_id}
                  type="button"
                  data-testid={`timeline-era-chip-${era.era_id}`}
                  aria-pressed={active}
                  onClick={() => onEraChange(active ? '' : era.era_id)}
                  className={`shrink-0 px-3 py-2 rounded-[6px] border text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#E50914] border-[#E50914] text-white'
                      : 'bg-[#181818] border-white/10 text-[#D2D2D2] hover:bg-[#232323]'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-[10.5px] font-bold tabular-nums opacity-85">
                    <span>{ERA_TYPE_LABELS[era.era_type]}</span>
                    <span>·</span>
                    <span>{era.release_date}</span>
                  </div>
                  <div className="text-[12.5px] font-extrabold whitespace-nowrap">
                    {era.title_ko}
                  </div>
                  <div className="text-[11px] opacity-80 whitespace-nowrap">
                    {era.title_track}
                  </div>
                </button>
              );
            })}
          </div>

          {selectedEra && (
            <div
              data-testid="timeline-era-detail-banner"
              className="rounded-[6px] bg-[#1A181D] border border-[#F5C518]/30 p-3.5 sm:p-4 space-y-1.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[14px] font-black text-[#F5F2EB]">
                  {selectedEra.title_ko} — 타이틀곡 &lsquo;{selectedEra.title_track}&rsquo;
                </span>
                <span className="text-[11.5px] font-bold text-[#F5C518] tabular-nums">
                  {ERA_TYPE_LABELS[selectedEra.era_type]} · {selectedEra.release_date}
                </span>
              </div>
              <p className="text-[12.5px] text-[#D2D2D2] leading-relaxed break-keep">
                {selectedEra.concept_summary_ko}
              </p>
              <p className="text-[12px] text-[#46D369] font-semibold break-keep">
                입덕 포인트: {selectedEra.highlight_note_ko}
              </p>
            </div>
          )}
        </div>
      )}

      {/* Year Bar + 8-Category Pills + Full Member Filter Chips */}
      <div className="space-y-3 bg-[#161616] border border-white/8 rounded-[8px] p-3.5 sm:p-4">
        {/* Year Bar */}
        {availableYears.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11.5px] font-bold text-[#808080] mr-1">연도:</span>
            <button
              type="button"
              data-testid="timeline-year-all"
              aria-pressed={selectedYear === null}
              onClick={() => onYearChange(null)}
              className={`px-2.5 py-1 rounded-[4px] text-[11.5px] font-bold tabular-nums cursor-pointer transition-colors ${
                selectedYear === null
                  ? 'bg-[#F5F2EB] text-[#141414]'
                  : 'bg-[#222222] text-[#B3B3B3] hover:text-white'
              }`}
            >
              전체 연도
            </button>
            {availableYears.map((yr) => {
              const active = selectedYear === yr;
              return (
                <button
                  key={yr}
                  type="button"
                  data-testid={`timeline-year-${yr}`}
                  aria-pressed={active}
                  onClick={() => onYearChange(active ? null : yr)}
                  className={`px-2.5 py-1 rounded-[4px] text-[11.5px] font-bold tabular-nums cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#E50914] text-white'
                      : 'bg-[#222222] text-[#B3B3B3] hover:text-white'
                  }`}
                >
                  {yr}
                </button>
              );
            })}
          </div>
        )}

        {/* 8-Category Filter Pills */}
        <div
          role="group"
          aria-label="8대 영상 카테고리 필터"
          className="flex items-center sm:flex-wrap gap-1.5 overflow-x-auto sm:overflow-visible no-scrollbar pb-0.5"
        >
          <button
            type="button"
            data-testid="timeline-category-all"
            aria-pressed={selectedCategory === ''}
            onClick={() => onCategoryChange('')}
            className={`shrink-0 min-h-[30px] px-3 rounded-full text-[11.5px] font-bold border cursor-pointer transition-colors whitespace-nowrap ${
              selectedCategory === ''
                ? 'bg-[#F5F2EB] border-[#F5F2EB] text-[#141414]'
                : 'bg-[#1F1F1F] border-white/10 text-[#B3B3B3] hover:text-white'
            }`}
          >
            전체 카테고리 ({rawVideos.length.toLocaleString()})
          </button>

          {ORDERED_VIDEO_CATEGORIES.map((catId) => {
            const meta = VIDEO_CATEGORY_META[catId];
            const active = selectedCategory === catId;
            const count = categoryCounts[catId] ?? 0;
            return (
              <button
                key={catId}
                type="button"
                data-testid={`timeline-category-${catId}`}
                aria-pressed={active}
                onClick={() => onCategoryChange(active ? '' : catId)}
                style={
                  active
                    ? { backgroundColor: meta.softBg, borderColor: meta.color, color: meta.color }
                    : undefined
                }
                className={`shrink-0 min-h-[30px] px-3 rounded-full text-[11.5px] font-bold border inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                  active
                    ? 'font-extrabold'
                    : 'bg-[#1F1F1F] border-white/10 text-[#B3B3B3] hover:text-white'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: meta.color }}
                />
                <span>{meta.shortKo}</span>
                <span className="text-[10.5px] opacity-75 tabular-nums">
                  ({count.toLocaleString()})
                </span>
              </button>
            );
          })}
        </div>

        {/* Full Member Filter Chips (sm:flex-wrap, zero truncation) */}
        {activeGroupMeta && activeGroupMeta.members.length > 0 && (
          <div
            data-testid="timeline-member-filters"
            className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-white/8"
          >
            <span className="text-[11.5px] font-bold text-[#808080] mr-1">멤버별:</span>
            <button
              type="button"
              data-testid="timeline-member-all"
              aria-pressed={!selectedMember}
              onClick={() => onMemberChange('')}
              className={`px-2.5 py-1 rounded-[4px] text-[11.5px] font-bold cursor-pointer transition-colors ${
                !selectedMember
                  ? 'bg-[#F5F2EB] text-[#141414]'
                  : 'bg-[#222222] text-[#B3B3B3] hover:text-white'
              }`}
            >
              전체 멤버 ({activeGroupMeta.members.length}인)
            </button>
            {activeGroupMeta.members.map((member) => {
              const active = selectedMember === member.name_ko;
              return (
                <button
                  key={member.member_id}
                  type="button"
                  data-testid={`timeline-member-${member.member_id}`}
                  aria-pressed={active}
                  onClick={() => onMemberChange(active ? '' : member.name_ko)}
                  className={`px-2.5 py-1 rounded-[4px] text-[11.5px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors border ${
                    active
                      ? 'bg-[#E50914] border-[#E50914] text-white'
                      : 'bg-[#222222] border-white/10 text-[#D2D2D2] hover:text-white'
                  }`}
                >
                  {member.emoji && <span aria-hidden="true">{member.emoji}</span>}
                  <span>{member.name_ko}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Results Grid + Client-Side 48-item Pagination or Honest Empty State */}
      {!isLoadingGroup && !loadingArchive && filteredVideos.length === 0 ? (
        <div
          data-testid="timeline-empty-state"
          className="rounded-[8px] bg-[#181818] border border-white/10 p-10 text-center space-y-3"
        >
          <p className="text-[15px] font-bold text-[#F5F2EB]">
            선택한 조건에 일치하는 영상이 없습니다.
          </p>
          <p className="text-[13px] text-[#808080]">
            연도, 활동기, 카테고리 또는 멤버 필터를 초기화해 전체 타임라인을 확인해 보세요.
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              data-testid="timeline-reset-filters-btn"
              onClick={onResetFilters}
              className="min-h-[40px] px-4 rounded-[4px] bg-[#F5F2EB] text-[#141414] text-[13px] font-extrabold cursor-pointer"
            >
              필터 초기화
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          <div
            data-testid="timeline-video-grid"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4"
          >
            {visibleVideos.map((item) => {
              const vid = extractVideoId(item);
              return (
                <VideoCard
                  key={`${item.group_id}-${vid}`}
                  item={item}
                  groups={groups}
                  urlMode={urlMode}
                  onOpenDetail={onOpenDetail}
                  onOpenQueueSheet={onOpenQueueSheet}
                  variant="grid"
                  showMembers
                  hideGroupBadge={activeGroup !== 'all'}
                />
              );
            })}
          </div>

          {remainingCount > 0 && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                data-testid="timeline-load-more-btn"
                onClick={() => setVisibleCount((prev) => prev + TIMELINE_PAGE_SIZE)}
                className="min-h-[44px] px-6 rounded-[6px] bg-[#222222] hover:bg-[#303030] border border-white/15 text-[#F5F2EB] text-[13.5px] font-extrabold inline-flex items-center gap-2 transition-colors cursor-pointer tabular-nums"
              >
                <ChevronDown className="w-4 h-4 text-[#E50914]" />
                <span>
                  더 보기 (48편씩 · 남은 {remainingCount.toLocaleString()}편)
                </span>
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export default TimelineBrowseView;
