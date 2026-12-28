import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, BookOpen, Loader2, Play, Search, X } from 'lucide-react';
import type {
  ActiveGroupFilter,
  GlossaryEntry,
  GroupArchive,
  GroupBundle,
  GroupId,
  GroupMeta,
  HubIndex,
  SearchIndexEntry,
  VideoAvailability,
  VideoCategory,
  YouTubeUrlMode,
} from '../types/idol';
import {
  AvailabilityBadge,
  GROUP_FALLBACK_META,
  ORDERED_GROUP_IDS,
  VIDEO_CATEGORY_META,
  formatDurationKo,
  resolveGroupShortTitle,
  resolveMemberLabels,
  sanitizeArchivalCopy,
} from '../lib/formatters';
import { buildWatchUrl } from '../lib/youtubeLink';
import {
  getCachedGlossaryIndexSync,
  getCachedSearchIndexSync,
  loadGlossaryIndex,
  loadSearchIndex,
} from '../lib/idolDataLoader';
import { CategoryBadge, GroupBadgePill, ShortsChallengeBadge } from './BrandAssets';
import { ThumbnailImage } from './ThumbnailImage';
import type { DetailTarget } from './DetailModal';

export interface SearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  query: string;
  onQueryChange: (q: string) => void;
  groups: GroupMeta[];
  hub: HubIndex;
  loadedGroups: Partial<Record<GroupId, GroupBundle>>;
  scopedGroupId?: GroupId | null;
  scopedGroupArchive?: GroupArchive | null;
  urlMode: YouTubeUrlMode;
  onEnsureGroupLoaded: (groupId: GroupId) => Promise<GroupBundle>;
  onOpenDetail: (target: DetailTarget) => void;
  onEnterGroupRoom?: (groupId: GroupId) => void;
  onJumpToGlossary?: (groupId: GroupId, termKo: string) => void;
}

interface SearchHit {
  key: string;
  kind: 'video' | 'glossary';
  groupId: GroupId;
  videoId?: string | null;
  timestampSec?: number | null;
  titleKo: string;
  subtitleKo: string;
  publishedAt: string;
  availability?: VideoAvailability;
  category?: VideoCategory;
  thumbnailUrl?: string | null;
  hqThumbnailUrl?: string | null;
  members: string[];
  score: number;
  directUrl?: string | null;
}

function scoreQuery(
  q: string,
  fields: {
    title: string;
    subtitle?: string;
    members?: string[];
    tags?: string[];
    glossaryTerms?: string[];
    date?: string;
  }
): number {
  const needle = q.trim().toLowerCase();
  if (!needle) return 1;
  const titleLower = fields.title.toLowerCase();
  if (titleLower === needle) return 120;
  if (titleLower.startsWith(needle)) return 95;
  if (titleLower.includes(needle)) return 78;
  if (fields.glossaryTerms?.some((t) => t.toLowerCase().includes(needle))) return 70;
  if (fields.members?.some((m) => m.toLowerCase().includes(needle))) return 64;
  if (fields.tags?.some((t) => t.toLowerCase().includes(needle))) return 55;
  if (fields.subtitle?.toLowerCase().includes(needle)) return 44;
  if (fields.date?.toLowerCase().includes(needle)) return 32;
  return 0;
}

export function SearchModal({
  isOpen,
  onClose,
  query,
  onQueryChange,
  groups,
  hub,
  loadedGroups,
  scopedGroupId = null,
  scopedGroupArchive = null,
  urlMode,
  onEnsureGroupLoaded,
  onOpenDetail,
  onEnterGroupRoom,
  onJumpToGlossary,
}: SearchModalProps) {
  const [filterGroup, setFilterGroup] = useState<ActiveGroupFilter>(
    () => scopedGroupId ?? 'all'
  );
  const [loadingGroupId, setLoadingGroupId] = useState<GroupId | null>(null);
  const [searchIndex, setSearchIndex] = useState<SearchIndexEntry[]>(
    () => getCachedSearchIndexSync() ?? []
  );
  const [glossaryIndex, setGlossaryIndex] = useState<GlossaryEntry[]>(
    () => getCachedGlossaryIndexSync() ?? []
  );
  const [loadingIndex, setLoadingIndex] = useState(false);

  // Sync default filter to current dedicated group room whenever modal opens
  useEffect(() => {
    if (isOpen) {
      setFilterGroup(scopedGroupId ?? 'all');
    }
  }, [isOpen, scopedGroupId]);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const cachedSearch = getCachedSearchIndexSync();
    const cachedGlossary = getCachedGlossaryIndexSync();
    if (cachedSearch) setSearchIndex(cachedSearch);
    if (cachedGlossary) setGlossaryIndex(cachedGlossary);
    if (cachedSearch && cachedGlossary) {
      setLoadingIndex(false);
      return;
    }

    const controller = new AbortController();
    setLoadingIndex(true);
    void Promise.all([
      cachedSearch
        ? Promise.resolve(cachedSearch)
        : loadSearchIndex({ signal: controller.signal }).catch(() => []),
      cachedGlossary
        ? Promise.resolve(cachedGlossary)
        : loadGlossaryIndex({ signal: controller.signal }).catch(() => []),
    ])
      .then(([sEntries, gEntries]) => {
        setSearchIndex(sEntries);
        setGlossaryIndex(gEntries);
        setLoadingIndex(false);
      })
      .catch(() => {
        setLoadingIndex(false);
      });

    return () => {
      controller.abort();
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 30);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen]);

  const handleSelectGroupPill = (groupId: ActiveGroupFilter) => {
    setFilterGroup(groupId);
    if (groupId !== 'all' && !loadedGroups[groupId] && searchIndex.length === 0) {
      setLoadingGroupId(groupId);
      void onEnsureGroupLoaded(groupId).finally(() => {
        setLoadingGroupId((cur) => (cur === groupId ? null : cur));
      });
    }
  };

  const results = useMemo(() => {
    const trimmed = query.trim();
    const hits = new Map<string, SearchHit>();

    // 1. Loaded Tier-2 GroupBundles
    const bundlesToSearch =
      filterGroup === 'all'
        ? (Object.values(loadedGroups).filter(Boolean) as GroupBundle[])
        : loadedGroups[filterGroup]
          ? [loadedGroups[filterGroup]!]
          : [];

    for (const bundle of bundlesToSearch) {
      const groupShort = resolveGroupShortTitle(bundle.group_id, groups);
      for (const v of bundle.catalog.videos) {
          const resolvedMembers = resolveMemberLabels(bundle.group_id, v.featured_members, groups);
          const score = scoreQuery(trimmed, {
            title: v.title_ko,
            subtitle: `${v.summary_ko} ${v.stanning_hook_ko}`,
            members: [...v.featured_members, ...resolvedMembers],
            tags: v.tags,
            date: v.published_at,
          });
          if (score <= 0) continue;
          const durLabel = formatDurationKo(v.duration_sec);
          hits.set(`v:${bundle.group_id}:${v.video_id}`, {
            key: `v:${bundle.group_id}:${v.video_id}`,
            kind: 'video',
            groupId: bundle.group_id,
            videoId: v.video_id,
            titleKo: v.title_ko,
            subtitleKo: [groupShort, v.channel_name, v.published_at, durLabel]
              .filter(Boolean)
              .join(' · '),
            publishedAt: v.published_at,
            availability: v.availability,
            category: v.category,
            thumbnailUrl: v.thumbnail_url,
            hqThumbnailUrl: v.hq_thumbnail_url,
            members: resolvedMembers,
            score: score + 4,
            directUrl: buildWatchUrl(v.video_id, urlMode),
          });
      }

      if (trimmed) {
        for (const g of bundle.glossary) {
          const resolvedMembers = resolveMemberLabels(bundle.group_id, g.featured_members, groups);
          const score = scoreQuery(trimmed, {
            title: g.term_ko,
            subtitle: `${g.meaning_ko} ${g.context_ko}`,
            members: [...g.featured_members, ...resolvedMembers],
            glossaryTerms: g.reading_or_alias ? [g.reading_or_alias] : [],
          });
          if (score <= 0) continue;
          const cleanTerm = sanitizeArchivalCopy(g.term_ko);
          const cleanAlias = g.reading_or_alias ? sanitizeArchivalCopy(g.reading_or_alias) : '';
          const cleanMeaning = sanitizeArchivalCopy(g.meaning_ko);
          hits.set(`g:${bundle.group_id}:${g.entry_id}`, {
            key: `g:${bundle.group_id}:${g.entry_id}`,
            kind: 'glossary',
            groupId: bundle.group_id,
            videoId: g.origin_video_id,
            timestampSec: g.origin_timestamp_sec,
            titleKo: `${cleanTerm}${cleanAlias ? ` (${cleanAlias})` : ''}`,
            subtitleKo: `${groupShort} 사전 · ${cleanMeaning}`,
            publishedAt: '',
            members: resolvedMembers,
            score: score + 2,
            directUrl: g.origin_video_id
              ? buildWatchUrl(g.origin_video_id, urlMode, g.origin_timestamp_sec)
              : null,
          });
        }
      }
    }

    // 1b. Full Group Archive when searching inside a specific group room (searches all 1,500–2,600 items!)
    if (
      scopedGroupArchive &&
      (filterGroup === scopedGroupArchive.group_id ||
        (filterGroup === 'all' && scopedGroupId === scopedGroupArchive.group_id))
    ) {
      const groupShort = resolveGroupShortTitle(scopedGroupArchive.group_id, groups);
      for (const item of scopedGroupArchive.items) {
        const key = `v:${scopedGroupArchive.group_id}:${item.video_id}`;
        if (hits.has(key)) continue;
        const resolvedMembers = resolveMemberLabels(
          scopedGroupArchive.group_id,
          item.featured_members,
          groups
        );
        const score = scoreQuery(trimmed, {
          title: item.title_ko,
          subtitle: item.channel_name,
          members: [...item.featured_members, ...resolvedMembers],
          tags: item.tags,
          date: item.published_at ?? '',
        });
        if (score <= 0) continue;
        const durLabel = formatDurationKo(item.duration_sec);
        hits.set(key, {
          key,
          kind: 'video',
          groupId: scopedGroupArchive.group_id,
          videoId: item.video_id,
          titleKo: item.title_ko,
          subtitleKo: [groupShort, item.channel_name, item.published_at ?? '', durLabel]
            .filter(Boolean)
            .join(' · '),
          publishedAt: item.published_at ?? '',
          availability: item.is_short ? 'official_clip' : 'official_full',
          category: item.is_short ? 'shorts_challenge' : item.category,
          thumbnailUrl: item.thumbnail_url,
          hqThumbnailUrl: item.hq_thumbnail_url,
          members: resolvedMembers,
          score: score + 1,
          directUrl: buildWatchUrl(item.video_id, urlMode),
        });
      }
    }

    // 2. Tier-1.5 search_index.json across all 27 groups
    for (const entry of searchIndex) {
      if (filterGroup !== 'all' && entry.group_id !== filterGroup) continue;
      const key = `v:${entry.group_id}:${entry.id}`;
      if (hits.has(key)) continue;

      const resolvedMembers = resolveMemberLabels(entry.group_id, entry.featured_members, groups);
      const score = scoreQuery(trimmed, {
        title: entry.title_ko,
        subtitle: entry.summary_ko,
        members: [...entry.featured_members, ...resolvedMembers],
        tags: entry.tags,
        glossaryTerms: entry.glossary_terms,
        date: entry.published_at,
      });
      if (score <= 0) continue;

      const groupShort = resolveGroupShortTitle(entry.group_id, groups);
      const durLabel = formatDurationKo(entry.duration_sec);
      hits.set(key, {
        key,
        kind: 'video',
        groupId: entry.group_id,
        videoId: entry.id,
        titleKo: entry.title_ko,
        subtitleKo: [groupShort, entry.channel_name, entry.published_at, durLabel]
          .filter(Boolean)
          .join(' · '),
        publishedAt: entry.published_at,
        availability: entry.availability,
        category: entry.category,
        thumbnailUrl: entry.thumbnail_url,
        hqThumbnailUrl: entry.hq_thumbnail_url,
        members: resolvedMembers,
        score,
        directUrl: buildWatchUrl(entry.id, urlMode),
      });
    }

    // 3. Tier-1.5 glossary_index.json
    if (trimmed) {
      for (const g of glossaryIndex) {
        if (filterGroup !== 'all' && g.group_id !== filterGroup) continue;
        const key = `g:${g.group_id}:${g.entry_id}`;
        if (hits.has(key)) continue;
        const resolvedMembers = resolveMemberLabels(g.group_id, g.featured_members, groups);
        const score = scoreQuery(trimmed, {
          title: g.term_ko,
          subtitle: `${g.meaning_ko} ${g.context_ko}`,
          members: [...g.featured_members, ...resolvedMembers],
          glossaryTerms: g.reading_or_alias ? [g.reading_or_alias] : [],
        });
        if (score <= 0) continue;

        const groupShort = resolveGroupShortTitle(g.group_id, groups);
        const cleanTerm = sanitizeArchivalCopy(g.term_ko);
        const cleanAlias = g.reading_or_alias ? sanitizeArchivalCopy(g.reading_or_alias) : '';
        const cleanMeaning = sanitizeArchivalCopy(g.meaning_ko);
        hits.set(key, {
          key,
          kind: 'glossary',
          groupId: g.group_id,
          videoId: g.origin_video_id,
          timestampSec: g.origin_timestamp_sec,
          titleKo: `${cleanTerm}${cleanAlias ? ` (${cleanAlias})` : ''}`,
          subtitleKo: `${groupShort} 사전 · ${cleanMeaning}`,
          publishedAt: '',
          members: resolvedMembers,
          score: score - 1,
          directUrl: g.origin_video_id
            ? buildWatchUrl(g.origin_video_id, urlMode, g.origin_timestamp_sec)
            : null,
        });
      }
    }

    // 4. Tier-1 HubIndex curated highlights (instant fallback)
    const hubPools = [
      ...(hub.top10_pool ?? []),
      ...(hub.hero_candidates ?? []),
      ...(hub.themed_rails ?? []).flatMap((r) => r.items),
      ...(hub.atlas_overview?.contact_sheet ?? []),
      ...(hub.random_pool ?? []),
    ];
    for (const unit of hubPools) {
      if (filterGroup !== 'all' && unit.group_id !== filterGroup) continue;
      const key = `v:${unit.group_id}:${unit.video_id}`;
      if (hits.has(key)) continue;

      const resolvedMembers = resolveMemberLabels(unit.group_id, unit.featured_members, groups);
      const score = scoreQuery(trimmed, {
        title: unit.title_ko,
        subtitle: `${unit.summary_ko} ${unit.stanning_hook_ko}`,
        members: [...unit.featured_members, ...resolvedMembers],
        date: unit.published_at,
      });
      if (score <= 0) continue;

      const groupShort = resolveGroupShortTitle(unit.group_id, groups);
      const durLabel = formatDurationKo(unit.duration_sec);
      hits.set(key, {
        key,
        kind: 'video',
        groupId: unit.group_id,
        videoId: unit.video_id,
        titleKo: unit.title_ko,
        subtitleKo: [groupShort, unit.channel_name, unit.published_at, durLabel]
          .filter(Boolean)
          .join(' · '),
        publishedAt: unit.published_at,
        availability: unit.availability,
        category: unit.category,
        thumbnailUrl: unit.thumbnail_url,
        hqThumbnailUrl: unit.hq_thumbnail_url,
        members: resolvedMembers,
        score: score - 2,
        directUrl: buildWatchUrl(unit.video_id, urlMode),
      });
    }

    return Array.from(hits.values())
      .sort((a, b) => b.score - a.score || b.publishedAt.localeCompare(a.publishedAt))
      .slice(0, 60);
  }, [filterGroup, glossaryIndex, groups, hub, loadedGroups, query, scopedGroupArchive, scopedGroupId, searchIndex, urlMode]);

  // Quick room jump matches when searching by group name / fandom / member in hub or cross-group mode
  const matchingGroupRooms = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || !onEnterGroupRoom) return [];
    return groups
      .filter((g) => {
        if (scopedGroupId && filterGroup === scopedGroupId) return false;
        const hay = [
          g.title_ko,
          g.short_title,
          g.title_en,
          g.fandom_name,
          ...g.members.map((m) => m.name_ko),
        ]
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 4);
  }, [filterGroup, groups, onEnterGroupRoom, query, scopedGroupId]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center p-0 sm:p-6 md:pt-14"
      role="dialog"
      aria-modal="true"
      aria-label="아이돌플릭스 27그룹 통합 검색"
      data-testid="search-modal"
    >
      <div
        className="nf-fade-in fixed inset-0 bg-black/80 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="nf-modal-in relative z-10 w-full max-w-[880px] max-h-[92vh] sm:max-h-[84vh] bg-[#181818] text-white sm:rounded-xl flex flex-col overflow-hidden border border-white/12 shadow-[0_24px_64px_rgba(0,0,0,0.9)]">
        <div className="px-4 sm:px-5 py-3.5 border-b border-white/10 flex items-center gap-3 bg-[#141414]">
          <Search className="w-5 h-5 text-[#E50914] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            role="searchbox"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder={
              scopedGroupId && filterGroup === scopedGroupId
                ? `${resolveGroupShortTitle(scopedGroupId, groups)} 검색`
                : '그룹·멤버·영상·용어 검색'
            }
            aria-label="27그룹 통합 검색어"
            data-testid="search-modal-input"
            className="flex-1 min-w-0 bg-transparent text-[15px] text-white placeholder:text-[#808080] focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => onQueryChange('')}
              data-testid="search-modal-clear-btn"
              aria-label="검색어 지우기"
              className="h-7 px-2.5 rounded-full bg-[#262626] hover:bg-[#363636] text-[11.5px] font-semibold text-[#D2D2D2] hover:text-white shrink-0 cursor-pointer transition-colors"
            >
              지우기
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="검색 창 닫기"
            data-testid="close-search-modal-btn"
            className="w-9 h-9 rounded-full bg-[#262626] hover:bg-[#363636] flex items-center justify-center text-white shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div
          role="group"
          aria-label="검색 그룹 필터"
          className="px-4 sm:px-5 py-2.5 border-b border-white/10 flex items-center sm:flex-wrap gap-1.5 overflow-x-auto sm:overflow-visible no-scrollbar bg-[#161616] shrink-0"
        >
          <button
            type="button"
            onClick={() => handleSelectGroupPill('all')}
            data-testid="search-filter-all"
            aria-pressed={filterGroup === 'all'}
            className={`min-h-[28px] px-2.5 rounded-full text-[11.5px] font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              filterGroup === 'all'
                ? 'bg-[#E50914] text-white'
                : 'bg-[#232323] text-[#B3B3B3] hover:text-white'
            }`}
          >
            전체 27그룹
          </button>

          {ORDERED_GROUP_IDS.map((id) => {
            const active = filterGroup === id;
            const meta = groups.find((g) => g.group_id === id);
            const label = meta?.short_title ?? GROUP_FALLBACK_META[id]?.shortTitle ?? id;
            const isLoaded = Boolean(loadedGroups[id]) || searchIndex.length > 0;
            return (
              <button
                key={id}
                type="button"
                onClick={() => handleSelectGroupPill(id)}
                data-testid={`search-filter-${id}`}
                aria-pressed={active}
                className={`min-h-[28px] px-2.5 rounded-full text-[11.5px] font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1 cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#F5F2EB] text-[#141414]'
                    : 'bg-[#232323] text-[#B3B3B3] hover:text-white'
                }`}
              >
                <span>{label}</span>
                {loadingGroupId === id && <Loader2 className="w-3 h-3 animate-spin" />}
                {!isLoaded && loadingGroupId !== id && (
                  <span className="w-1.5 h-1.5 rounded-full bg-[#808080]" aria-hidden="true" />
                )}
              </button>
            );
          })}
        </div>

        <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-1 text-[11.5px] text-[#808080] tabular-nums">
            <span>
              {query.trim()
                ? `"${query.trim()}" 검색 결과 ${results.length}건`
                : `추천 아카이브 ${results.length}건`}
            </span>
            {loadingIndex ? (
              <span className="inline-flex items-center gap-1.5 text-[#B3B3B3]">
                <Loader2 className="w-3 h-3 animate-spin" />
                <span>27그룹 통합 색인 불러오는 중...</span>
              </span>
            ) : (
              searchIndex.length > 0 && (
                <span className="text-[11px] text-[#46D369] font-semibold">
                  27그룹 {searchIndex.length.toLocaleString()}건 통합 검색 활성
                </span>
              )
            )}
          </div>

          {matchingGroupRooms.length > 0 && onEnterGroupRoom && (
            <div className="px-1 pb-2 space-y-1.5">
              <span className="text-[11px] font-bold text-[#E5C76B]">
                그룹 전용관
              </span>
              <div className="flex flex-wrap gap-1.5">
                {matchingGroupRooms.map((g) => (
                  <button
                    key={`jump-${g.group_id}`}
                    type="button"
                    onClick={() => {
                      onClose();
                      onEnterGroupRoom(g.group_id);
                    }}
                    className="px-3 py-1.5 rounded-[5px] bg-[#18181D] hover:bg-[#232329] border border-white/12 text-[12px] font-extrabold text-[#F5F2EB] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <span>{g.short_title}</span>
                    <ArrowRight className="w-3.5 h-3.5 text-[#E5C76B]" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {results.length === 0 ? (
            <div className="py-12 text-center">
              <p className="text-[14px] font-bold text-white">검색 결과가 없습니다.</p>
            </div>
          ) : (
            <div className="divide-y divide-white/8 bg-[#141414]/70 rounded-lg overflow-hidden">
              {results.map((item) => {
                const handleOpen = () => {
                  onClose();
                  if (item.videoId) {
                    onOpenDetail({
                      groupId: item.groupId,
                      videoId: item.videoId,
                      previewTitle: item.titleKo,
                      initialTimestampSec: item.timestampSec,
                    });
                  } else if (item.kind === 'glossary' && onJumpToGlossary) {
                    onJumpToGlossary(item.groupId, item.titleKo);
                  }
                };

                return (
                  <div
                    key={item.key}
                    data-testid={`search-result-${item.key}`}
                    className="p-2.5 sm:p-3 hover:bg-[#202020] transition-colors flex items-center gap-3"
                  >
                    {item.kind === 'video' ? (
                      <button
                        type="button"
                        onClick={handleOpen}
                        className="w-28 sm:w-32 shrink-0 rounded overflow-hidden cursor-pointer focus:outline-none"
                        aria-label={`${item.titleKo} 상세 보기`}
                      >
                        <ThumbnailImage
                          thumbnailUrl={item.thumbnailUrl}
                          hqThumbnailUrl={item.hqThumbnailUrl}
                          videoId={item.videoId}
                          alt={item.titleKo}
                          groupId={item.groupId}
                          category={item.category}
                          compact
                        />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleOpen}
                        className="w-28 sm:w-32 aspect-video shrink-0 rounded bg-[#18181D] border border-white/12 flex flex-col items-center justify-center gap-1 cursor-pointer"
                        aria-label={`${item.titleKo} 용어 보기`}
                      >
                        <BookOpen className="w-5 h-5 text-[#E5C76B]" />
                        <span className="text-[10px] font-bold text-[#E5C76B]">사전</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={handleOpen}
                      className="min-w-0 flex-1 text-left space-y-1 cursor-pointer focus:outline-none"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <GroupBadgePill groupId={item.groupId} size="sm" />
                        {item.category && (
                          <CategoryBadge
                            category={item.category}
                            label={VIDEO_CATEGORY_META[item.category]?.shortKo}
                            size="sm"
                          />
                        )}
                        {item.category === 'shorts_challenge' && <ShortsChallengeBadge />}
                        {item.availability && <AvailabilityBadge status={item.availability} />}
                        {item.kind === 'glossary' && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-[3px] text-[10.5px] font-bold bg-[#E5C76B]/15 text-[#E5C76B] border border-[#E5C76B]/30 whitespace-nowrap">
                            용어
                          </span>
                        )}
                      </div>
                      <p className="text-[14px] font-bold text-[#F5F2EB] line-clamp-1 break-keep">
                        {item.titleKo}
                      </p>
                      <p className="text-[11.5px] text-[#808080] truncate tabular-nums">
                        {item.subtitleKo}
                        {item.members.length > 0 ? ` · ${item.members.join(', ')}` : ''}
                      </p>
                    </button>

                    <div className="shrink-0 flex items-center gap-1.5">
                      {item.directUrl && (
                        <a
                          href={item.directUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[34px] px-3 rounded-[4px] bg-white hover:bg-white/90 text-[#141414] text-[12px] font-extrabold inline-flex items-center gap-1 whitespace-nowrap"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                          <span className="hidden sm:inline">재생</span>
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default SearchModal;
