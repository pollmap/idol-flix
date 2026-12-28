import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Clock,
  Loader2,
  Play,
  Search,
  Sparkles,
} from 'lucide-react';
import type {
  ActiveAgencyFilter,
  ActiveGroupFilter,
  GlossaryCategory,
  GlossaryEntry,
  GroupBundle,
  GroupId,
  GroupMeta,
  RelationshipCatalog,
  SearchIndexEntry,
} from '../types/idol';
import {
  ANCHOR_GROUP_IDS,
  FLAGSHIP_GROUP_IDS,
  GLOSSARY_CATEGORY_META,
  GROUP_AGENCY_BY_ID,
  GROUP_FALLBACK_META,
  ORDERED_AGENCY_IDS,
  ORDERED_GLOSSARY_CATEGORIES,
  ORDERED_GROUP_IDS,
  formatTimestampTag,
  getGroupIdsInAgency,
  resolveAgencyMeta,
  resolveGroupShortTitle,
} from '../lib/formatters';
import {
  getCachedGlossaryIndexSync,
  getCachedSearchIndexSync,
  loadGlossaryIndex,
  loadSearchIndex,
} from '../lib/idolDataLoader';
import { GroupBadgePill } from './BrandAssets';
import type { DetailTarget } from './DetailModal';

export interface GlossaryBrowseViewProps {
  groups: GroupMeta[];
  relationships?: RelationshipCatalog | null;
  loadedGroups: Partial<Record<GroupId, GroupBundle>>;
  activeGroup: ActiveGroupFilter;
  activeAgency: ActiveAgencyFilter;
  lockedGroupId?: GroupId;
  initialQuery?: string;
  onSelectGroup: (groupId: ActiveGroupFilter) => void;
  onSelectAgency: (agencyId: ActiveAgencyFilter) => void;
  onOpenDetail: (target: DetailTarget) => void;
}

const CATEGORY_TAB_LABELS: Record<GlossaryCategory, string> = {
  fandom_term: '팬덤 용어',
  legend_meme: '전설의 밈',
  member_quote: '멤버 어록',
  nickname_chemi: '별명·케미',
  platform_culture: '소통 문화(위버스·버블·라방)',
};

export function GlossaryBrowseView({
  groups,
  relationships = null,
  loadedGroups,
  activeGroup,
  activeAgency,
  lockedGroupId,
  initialQuery = '',
  onSelectGroup,
  onSelectAgency,
  onOpenDetail,
}: GlossaryBrowseViewProps) {
  const effectiveGroup: ActiveGroupFilter = lockedGroupId ?? activeGroup;
  const [glossaryIndex, setGlossaryIndex] = useState<GlossaryEntry[]>(
    () => getCachedGlossaryIndexSync() ?? []
  );
  const [searchIndex, setSearchIndex] = useState<SearchIndexEntry[]>(
    () => getCachedSearchIndexSync() ?? []
  );
  const [loadingIndex, setLoadingIndex] = useState(false);
  const [query, setQuery] = useState(initialQuery);
  const [selectedCategory, setSelectedCategory] = useState<GlossaryCategory | 'all'>('all');
  const [selectedMember, setSelectedMember] = useState<string>('');

  useEffect(() => {
    setSelectedMember('');
  }, [effectiveGroup]);

  useEffect(() => {
    if (initialQuery) {
      setQuery(initialQuery);
    }
  }, [initialQuery]);

  useEffect(() => {
    const cachedGlossary = getCachedGlossaryIndexSync();
    const cachedSearch = getCachedSearchIndexSync();
    if (cachedGlossary) setGlossaryIndex(cachedGlossary);
    if (cachedSearch) setSearchIndex(cachedSearch);
    if (cachedGlossary && cachedSearch) {
      setLoadingIndex(false);
      return;
    }

    const controller = new AbortController();
    setLoadingIndex(true);
    void Promise.all([
      cachedGlossary
        ? Promise.resolve(cachedGlossary)
        : loadGlossaryIndex({ signal: controller.signal }).catch(() => []),
      cachedSearch
        ? Promise.resolve(cachedSearch)
        : loadSearchIndex({ signal: controller.signal }).catch(() => []),
    ])
      .then(([gEntries, sEntries]) => {
        setGlossaryIndex(gEntries);
        setSearchIndex(sEntries);
        setLoadingIndex(false);
      })
      .catch(() => {
        setLoadingIndex(false);
      });

    return () => controller.abort();
  }, []);

  const groupMap = useMemo(() => new Map(groups.map((g) => [g.group_id, g])), [groups]);

  const agencyGroupIds = useMemo(() => {
    if (activeAgency === 'all') return [...ORDERED_GROUP_IDS];
    return getGroupIdsInAgency(activeAgency, groups, relationships);
  }, [activeAgency, groups, relationships]);

  // Lookup maps for resolving origin video preview title & era label quickly
  const videoTitleByKey = useMemo(() => {
    const map = new Map<string, string>();
    for (const entry of searchIndex) {
      map.set(`${entry.group_id}:${entry.id}`, entry.title_ko);
    }
    for (const bundle of Object.values(loadedGroups)) {
      if (!bundle) continue;
      for (const v of bundle.catalog.videos) {
        map.set(`${bundle.group_id}:${v.video_id}`, v.title_ko);
      }
    }
    return map;
  }, [loadedGroups, searchIndex]);

  const eraTitleByKey = useMemo(() => {
    const map = new Map<string, string>();
    for (const bundle of Object.values(loadedGroups)) {
      if (!bundle) continue;
      for (const era of bundle.eras) {
        map.set(`${bundle.group_id}:${era.era_id}`, era.title_ko);
      }
    }
    return map;
  }, [loadedGroups]);

  // Combine Tier-1.5 glossary_index + any loaded Tier-2 glossary entries (deduped by entry_id)
  const scopedEntries = useMemo(() => {
    const byKey = new Map<string, GlossaryEntry>();
    const allowedGroupSet =
      effectiveGroup !== 'all'
        ? new Set<GroupId>([effectiveGroup])
        : activeAgency !== 'all'
          ? new Set<GroupId>(agencyGroupIds)
          : null;

    const register = (entry: GlossaryEntry) => {
      if (allowedGroupSet && !allowedGroupSet.has(entry.group_id)) return;
      const key = `${entry.group_id}:${entry.entry_id}`;
      if (!byKey.has(key)) {
        byKey.set(key, entry);
      }
    };

    if (effectiveGroup !== 'all' && loadedGroups[effectiveGroup]) {
      for (const e of loadedGroups[effectiveGroup]!.glossary) {
        register(e);
      }
    }

    for (const e of glossaryIndex) {
      register(e);
    }

    for (const bundle of Object.values(loadedGroups)) {
      if (!bundle) continue;
      for (const e of bundle.glossary) {
        register(e);
      }
    }

    return Array.from(byKey.values());
  }, [activeAgency, agencyGroupIds, effectiveGroup, glossaryIndex, loadedGroups]);

  const countsByCategory = useMemo(() => {
    const counts: Record<GlossaryCategory, number> = {
      fandom_term: 0,
      legend_meme: 0,
      member_quote: 0,
      nickname_chemi: 0,
      platform_culture: 0,
    };
    for (const e of scopedEntries) {
      if (counts[e.category] !== undefined) counts[e.category] += 1;
    }
    return counts;
  }, [scopedEntries]);

  const resolveMemberLabel = (groupId: GroupId, memberRef: string): string => {
    const group = groupMap.get(groupId);
    const trimmed = memberRef.trim();
    const lower = trimmed.toLowerCase();
    return (
      group?.members.find(
        (mem) =>
          mem.member_id === trimmed ||
          mem.member_id.toLowerCase() === lower ||
          mem.name_ko === trimmed ||
          mem.name_en.toLowerCase() === lower
      )?.name_ko ?? memberRef
    );
  };

  const filteredEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    const memberLower = selectedMember.trim().toLowerCase();
    return scopedEntries.filter((entry) => {
      if (selectedCategory !== 'all' && entry.category !== selectedCategory) return false;
      const resolvedMembers = entry.featured_members.map((m) =>
        resolveMemberLabel(entry.group_id, m)
      );
      if (memberLower) {
        const hitMem = [...entry.featured_members, ...resolvedMembers].some(
          (m) => m.trim().toLowerCase() === memberLower
        );
        if (!hitMem) return false;
      }
      if (!q) return true;
      const haystack = [
        entry.term_ko,
        entry.reading_or_alias ?? '',
        entry.meaning_ko,
        entry.context_ko,
        resolveGroupShortTitle(entry.group_id, groups),
        ...entry.featured_members,
        ...resolvedMembers,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [groupMap, groups, query, scopedEntries, selectedCategory, selectedMember]);

  const lockedGroupMeta = lockedGroupId ? groupMap.get(lockedGroupId) : undefined;

  const handleOpenOriginVideo = (entry: GlossaryEntry) => {
    if (!entry.origin_video_id) return;
    const previewTitle =
      videoTitleByKey.get(`${entry.group_id}:${entry.origin_video_id}`) ??
      `${entry.term_ko} 원본 영상`;
    onOpenDetail({
      groupId: entry.group_id,
      videoId: entry.origin_video_id,
      previewTitle,
      initialTimestampSec: entry.origin_timestamp_sec,
    });
  };

  return (
    <section
      data-testid="glossary-browse-view"
      className="px-3 sm:px-6 lg:px-10 pt-5 sm:pt-7 pb-14 max-w-[1440px] mx-auto space-y-6"
    >
      {/* Top 5-Agency + 27-Group Switcher Bar (hidden inside dedicated group room) */}
      {!lockedGroupId && (
      <div
        data-testid="glossary-switcher-bar"
        className="rounded-[8px] bg-[#181818] border border-white/10 p-3.5 sm:p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[#E50914] shrink-0" />
            <span className="text-[12px] font-extrabold tracking-[0.08em] uppercase text-[#F5F2EB]">
              5대 기획사 · 27그룹 덕질 사전
            </span>
          </div>
          <span className="text-[11.5px] text-[#808080]">
            팬덤 용어·전설의 밈·어록·케미·위버스/버블/라방 소통 문화를 원본 영상과 함께 확인하세요
          </span>
        </div>

        {/* Agency Filter Row */}
        <div
          role="group"
          aria-label="덕질 사전 기획사 필터"
          className="flex flex-wrap items-center gap-1.5"
        >
          <button
            type="button"
            data-testid="glossary-agency-all"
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
                data-testid={`glossary-agency-${aId}`}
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
          aria-label="덕질 사전 그룹 선택"
          className="flex items-center sm:flex-wrap gap-1.5 overflow-x-auto sm:overflow-visible no-scrollbar pb-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeGroup === 'all'}
            data-testid="glossary-group-pill-all"
            onClick={() => onSelectGroup('all')}
            className={`min-h-[32px] px-3 rounded-[5px] text-[12px] font-extrabold border shrink-0 transition-colors cursor-pointer whitespace-nowrap ${
              activeGroup === 'all'
                ? 'bg-[#F5F2EB] border-[#F5F2EB] text-[#141414]'
                : 'bg-[#141414] border-white/12 text-[#B3B3B3] hover:text-white'
            }`}
          >
            전체 사전 ({glossaryIndex.length > 0 ? glossaryIndex.length : scopedEntries.length})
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
                data-testid={`glossary-group-pill-${gid}`}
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
      )}

      {/* Header + Search + 5 Category Tabs */}
      <div className="space-y-4 pb-4 border-b border-white/10">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1">
            {lockedGroupMeta && (
              <p
                className="text-[11px] font-extrabold tracking-[0.16em] uppercase"
                style={{ color: lockedGroupMeta.accent_color }}
              >
                {lockedGroupMeta.title_en} · FANDOM DICTIONARY &amp; LORE
              </p>
            )}
            <h1 className="text-2xl sm:text-3xl font-black text-[#F5F2EB] tracking-tight">
              {effectiveGroup !== 'all'
                ? `${resolveGroupShortTitle(effectiveGroup, groups)} 덕질 사전`
                : activeAgency !== 'all'
                  ? `${resolveAgencyMeta(activeAgency, relationships).short_title} 덕질 사전`
                  : '27그룹 통합 덕질 사전'}
            </h1>
            <p data-testid="glossary-total-count" className="text-[13px] text-[#B3B3B3] tabular-nums">
              {!lockedGroupId && glossaryIndex.length > 0 && (
                <span>
                  전체 27그룹 수록{' '}
                  <strong className="text-[#46D369]">
                    {glossaryIndex.length.toLocaleString()}개
                  </strong>{' '}
                  ·{' '}
                </span>
              )}
              {lockedGroupId && (
                <span>
                  {resolveGroupShortTitle(lockedGroupId, groups)} 전용 사전{' '}
                  <strong className="text-[#46D369]">{scopedEntries.length}개</strong> ·{' '}
                </span>
              )}
              표시 중인 용어{' '}
              <strong className="text-[#F5F2EB]">{filteredEntries.length.toLocaleString()}개</strong>
              {loadingIndex ? ' · 전체 사전 불러오는 중...' : ''}
            </p>
          </div>

          <div className="relative flex items-center bg-[#181818] border border-white/14 rounded-[5px] px-3 h-10 min-w-[240px] sm:min-w-[320px]">
            <Search className="w-4 h-4 text-[#808080] mr-2 shrink-0" />
            <input
              type="text"
              role="searchbox"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="용어, 밈, 별명, 멤버명으로 바로 검색..."
              aria-label="덕질 사전 검색어"
              data-testid="glossary-search-input"
              className="flex-1 min-w-0 bg-transparent text-[13px] text-white placeholder:text-[#808080] focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                data-testid="glossary-search-clear-btn"
                className="ml-2 px-2.5 py-0.5 rounded-full bg-[#2A2A2A] hover:bg-[#383838] text-[11px] font-bold text-[#D2D2D2] hover:text-white cursor-pointer shrink-0"
              >
                지우기
              </button>
            )}
          </div>
        </div>

        {/* 5 Category Tabs */}
        <div
          role="tablist"
          aria-label="덕질 사전 카테고리"
          className="flex items-center sm:flex-wrap gap-1.5 overflow-x-auto sm:overflow-visible no-scrollbar pb-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={selectedCategory === 'all'}
            data-testid="glossary-cat-all"
            onClick={() => setSelectedCategory('all')}
            className={`shrink-0 min-h-[32px] px-3.5 rounded-full text-[12px] font-bold border transition-colors cursor-pointer whitespace-nowrap ${
              selectedCategory === 'all'
                ? 'bg-[#F5F2EB] border-[#F5F2EB] text-[#141414]'
                : 'bg-[#181818] border-white/12 text-[#B3B3B3] hover:text-white'
            }`}
          >
            전체 ({scopedEntries.length})
          </button>

          {ORDERED_GLOSSARY_CATEGORIES.map((catId) => {
            const meta = GLOSSARY_CATEGORY_META[catId];
            const active = selectedCategory === catId;
            return (
              <button
                key={catId}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`glossary-cat-${catId}`}
                onClick={() => setSelectedCategory(catId)}
                style={
                  active
                    ? { backgroundColor: meta.softBg, borderColor: meta.color, color: meta.color }
                    : undefined
                }
                className={`shrink-0 min-h-[32px] px-3.5 rounded-full text-[12px] font-bold border inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'font-extrabold'
                    : 'bg-[#181818] border-white/12 text-[#B3B3B3] hover:text-white'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: meta.color }}
                />
                <span>{CATEGORY_TAB_LABELS[catId]}</span>
                <span className="text-[11px] opacity-75 tabular-nums">
                  ({countsByCategory[catId] ?? 0})
                </span>
              </button>
            );
          })}
        </div>

        {/* Member-Specific Filter inside Group Room */}
        {lockedGroupMeta && lockedGroupMeta.members.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-[11.5px] font-bold text-[#808080] mr-1">멤버별 용어·어록:</span>
            <button
              type="button"
              onClick={() => setSelectedMember('')}
              className={`px-2.5 py-1 rounded-[4px] text-[11.5px] font-bold border cursor-pointer ${
                !selectedMember
                  ? 'bg-[#F5F2EB] border-[#F5F2EB] text-[#141414]'
                  : 'bg-[#181818] border-white/10 text-[#B3B3B3] hover:text-white'
              }`}
            >
              전체 멤버
            </button>
            {lockedGroupMeta.members.map((m) => {
              const active = selectedMember === m.name_ko;
              return (
                <button
                  key={m.member_id}
                  type="button"
                  onClick={() => setSelectedMember(active ? '' : m.name_ko)}
                  className={`px-2.5 py-1 rounded-[4px] text-[11.5px] font-bold border inline-flex items-center gap-1 cursor-pointer ${
                    active
                      ? 'bg-[#E50914] border-[#E50914] text-white'
                      : 'bg-[#181818] border-white/10 text-[#D2D2D2] hover:text-white'
                  }`}
                >
                  <span aria-hidden="true">{m.emoji}</span>
                  <span>{m.name_ko}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {loadingIndex && scopedEntries.length === 0 ? (
        <div className="rounded-[8px] bg-[#181818] border border-white/10 p-10 text-center space-y-2.5">
          <Loader2 className="w-6 h-6 text-[#E50914] animate-spin mx-auto" />
          <p className="text-[14px] font-bold text-white">27그룹 덕질 사전을 불러오는 중...</p>
        </div>
      ) : filteredEntries.length === 0 ? (
        <div
          data-testid="glossary-empty-state"
          className="rounded-[8px] bg-[#181818] border border-white/10 p-10 text-center space-y-3"
        >
          <p className="text-[15px] font-bold text-[#F5F2EB]">
            일치하는 용어나 밈 항목이 없습니다.
          </p>
          <p className="text-[13px] text-[#808080]">
            검색어를 지우거나 전체 카테고리·전체 그룹으로 넓혀 확인해 보세요.
          </p>
          <button
            type="button"
            data-testid="glossary-reset-btn"
            onClick={() => {
              setQuery('');
              setSelectedCategory('all');
              setSelectedMember('');
            }}
            className="min-h-[40px] px-4 rounded-[4px] bg-[#F5F2EB] text-[#141414] text-[13px] font-extrabold cursor-pointer"
          >
            필터 초기화
          </button>
        </div>
      ) : (
        <div
          data-testid="glossary-card-grid"
          className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4"
        >
          {filteredEntries.map((entry) => {
            const catMeta = GLOSSARY_CATEGORY_META[entry.category];
            const eraTitle =
              entry.era_title_ko ||
              (entry.era_id
                ? eraTitleByKey.get(`${entry.group_id}:${entry.era_id}`)
                : undefined);
            const agencyColor =
              resolveAgencyMeta(GROUP_AGENCY_BY_ID[entry.group_id], relationships)
                ?.accent_color ?? '#E50914';
            const hasTimestamp =
              typeof entry.origin_timestamp_sec === 'number' &&
              entry.origin_timestamp_sec > 0;

            return (
              <article
                key={`${entry.group_id}-${entry.entry_id}`}
                data-testid={`glossary-card-${entry.entry_id}`}
                className="rounded-[8px] bg-[#181818] border border-white/10 p-4 sm:p-5 flex flex-col justify-between gap-4 hover:border-white/25 transition-colors"
              >
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <GroupBadgePill
                        groupId={entry.group_id}
                        label={resolveGroupShortTitle(entry.group_id, groups)}
                        size="sm"
                      />
                      <span
                        className="px-2 py-0.5 rounded-[4px] text-[11px] font-bold border border-white/10"
                        style={{ backgroundColor: catMeta.softBg, color: catMeta.color }}
                      >
                        {catMeta.labelKo}
                      </span>
                    </div>

                    {eraTitle && (
                      <span
                        className="px-2 py-0.5 rounded-[4px] bg-[#141414] border border-white/10 text-[10.5px] font-semibold text-[#B3B3B3] truncate max-w-[160px]"
                        style={{ borderColor: `${agencyColor}44` }}
                        title={eraTitle}
                      >
                        {eraTitle}
                      </span>
                    )}
                  </div>

                  <div className="space-y-1">
                    <h2 className="text-[18px] font-black text-[#F5F2EB] leading-snug break-keep">
                      {entry.term_ko}
                    </h2>
                    {entry.reading_or_alias && (
                      <p className="text-[12px] font-semibold text-[#F5C518]">
                        별칭 · 표기: {entry.reading_or_alias}
                      </p>
                    )}
                  </div>

                  <p className="text-[13.5px] text-[#E5E5E5] leading-relaxed break-keep">
                    {entry.meaning_ko}
                  </p>

                  {entry.context_ko && (
                    <div className="rounded-[5px] bg-[#141414] border border-white/8 p-2.5 text-[12px] text-[#B3B3B3] leading-relaxed break-keep">
                      <Sparkles className="w-3.5 h-3.5 text-[#F5C518] inline mr-1.5 -mt-0.5" />
                      <span>{entry.context_ko}</span>
                    </div>
                  )}

                  {entry.featured_members.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {entry.featured_members.map((member) => (
                        <span
                          key={member}
                          className="px-2 py-0.5 rounded bg-[#222222] border border-white/10 text-[11px] font-semibold text-[#D2D2D2]"
                        >
                          {resolveMemberLabel(entry.group_id, member)}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {entry.origin_video_id && (
                  <div className="pt-2.5 border-t border-white/8 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-[#808080] inline-flex items-center gap-1 tabular-nums">
                      {hasTimestamp ? (
                        <>
                          <Clock className="w-3.5 h-3.5 text-[#46D369]" />
                          <span>{formatTimestampTag(entry.origin_timestamp_sec!)} 출처 구간</span>
                        </>
                      ) : (
                        <span>공식 원본 영상 연결</span>
                      )}
                    </span>

                    <button
                      type="button"
                      data-testid={`glossary-origin-video-${entry.entry_id}`}
                      onClick={() => handleOpenOriginVideo(entry)}
                      className="min-h-[36px] px-3.5 rounded-[4px] bg-[#E50914] hover:bg-[#F6121D] text-white text-[12px] font-extrabold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>원본 영상 보기</span>
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

export default GlossaryBrowseView;
