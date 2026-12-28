import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  Clock,
  Loader2,
  Play,
  Search,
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
  GROUP_FALLBACK_META,
  ORDERED_AGENCY_IDS,
  ORDERED_GLOSSARY_CATEGORIES,
  ORDERED_GROUP_IDS,
  formatTimestampTag,
  getGroupIdsInAgency,
  resolveAgencyMeta,
  resolveGroupShortTitle,
  sanitizeArchivalCopy,
} from '../lib/formatters';
import {
  getCachedGlossaryIndexSync,
  getCachedSearchIndexSync,
  loadGlossaryIndex,
  loadSearchIndex,
} from '../lib/idolDataLoader';
import { GroupBadgePill } from './BrandAssets';
import { MemberMiniAvatar } from './MemberPortrait';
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
  nickname_chemi: '별명 · 케미',
  platform_culture: '소통 문화',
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
      style={
        lockedGroupId
          ? {
              backgroundColor: 'var(--group-bg, #0B0B0D)',
              color: 'var(--group-ink, #F5F2EB)',
            }
          : undefined
      }
      className="bg-[#0B0B0D] text-[#F5F2EB] max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 pt-8 pb-20 space-y-8"
    >
      {/* Multi-group switcher bar (rendered ONLY when not inside a dedicated group room) */}
      {!lockedGroupId && (
        <div
          data-testid="glossary-switcher-bar"
          className="pb-5 border-b border-white/[0.08] space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-[#E50914] shrink-0" />
              <span className="text-[13px] font-extrabold text-white">
                5대 기획사 · 27그룹 사전
              </span>
            </div>
          </div>

          <div
            role="group"
            aria-label="사전 기획사 필터"
            className="flex flex-wrap items-center gap-1.5"
          >
            <button
              type="button"
              data-testid="glossary-agency-all"
              aria-pressed={activeAgency === 'all'}
              onClick={() => onSelectAgency('all')}
              className={`h-8 px-3 rounded-full text-[12px] font-bold cursor-pointer whitespace-nowrap ${
                activeAgency === 'all'
                  ? 'bg-white text-[#0B0B0D]'
                  : 'bg-white/[0.06] text-[#A8A8B2] hover:text-white'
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
                  className={`h-8 px-3 rounded-full text-[12px] font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                    selected
                      ? 'bg-white text-[#0B0B0D]'
                      : 'bg-white/[0.06] text-[#A8A8B2] hover:text-white'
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

          <div
            role="tablist"
            aria-label="사전 그룹 선택"
            className="flex items-center sm:flex-wrap gap-1.5 overflow-x-auto sm:overflow-visible no-scrollbar pb-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeGroup === 'all'}
              data-testid="glossary-group-pill-all"
              onClick={() => onSelectGroup('all')}
              className={`h-8 px-3 rounded-full text-[12px] font-bold shrink-0 cursor-pointer whitespace-nowrap ${
                activeGroup === 'all'
                  ? 'bg-white text-[#0B0B0D]'
                  : 'bg-white/[0.05] text-[#A8A8B2] hover:text-white'
              }`}
            >
              전체 ({glossaryIndex.length > 0 ? glossaryIndex.length : scopedEntries.length})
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
                  className={`h-8 px-3 rounded-full text-[12px] font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer whitespace-nowrap ${
                    selected
                      ? 'bg-white text-[#0B0B0D] font-extrabold'
                      : 'bg-white/[0.05] text-[#B0B0BA] hover:text-white'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: chipAccent }}
                  />
                  <span>{meta?.short_title ?? fb.shortTitle}</span>
                  {(isFlagship || isAnchor) && !selected && (
                    <span className="text-[10px] text-[#E5C76B]">
                      {isFlagship ? '최애' : '대표'}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Editorial Header + Search + Category Tabs + Member Photo Filters */}
      <div
        className="space-y-5 pb-6 border-b"
        style={
          lockedGroupId
            ? { borderColor: 'var(--group-border, rgba(255,255,255,0.08))' }
            : { borderColor: 'rgba(255,255,255,0.08)' }
        }
      >
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <h1 className="text-[26px] sm:text-[34px] font-black text-white tracking-tight">
              {effectiveGroup !== 'all'
                ? `${resolveGroupShortTitle(effectiveGroup, groups)} 사전`
                : activeAgency !== 'all'
                  ? `${resolveAgencyMeta(activeAgency, relationships).short_title} 사전`
                  : '27그룹 사전'}
            </h1>
            <p data-testid="glossary-total-count" className="text-[13.5px] text-[#9E9EA8] tabular-nums">
              {!lockedGroupId && glossaryIndex.length > 0 && (
                <span>
                  27그룹{' '}
                  <strong className="text-white">{glossaryIndex.length.toLocaleString()}</strong>{' '}
                  ·{' '}
                </span>
              )}
              {lockedGroupId && (
                <span>
                  <strong className="text-white">{scopedEntries.length}</strong> ·{' '}
                </span>
              )}
              <strong className="text-white">{filteredEntries.length.toLocaleString()}개</strong>
              {loadingIndex ? ' · 불러오는 중...' : ''}
            </p>
          </div>

          <div className="relative flex items-center bg-white/[0.06] rounded-full px-3.5 h-10 min-w-[240px] sm:min-w-[320px]">
            <Search className="w-4 h-4 text-[#80808A] mr-2 shrink-0" />
            <input
              type="text"
              role="searchbox"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="용어·멤버 검색"
              aria-label="사전 검색어"
              data-testid="glossary-search-input"
              className="flex-1 min-w-0 bg-transparent text-[13px] text-white placeholder:text-[#7E7E88] focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                data-testid="glossary-search-clear-btn"
                className="ml-2 px-2.5 py-0.5 rounded-full bg-white/[0.12] text-[11px] font-bold text-white cursor-pointer shrink-0"
              >
                지우기
              </button>
            )}
          </div>
        </div>

        {/* 5 Category Tabs */}
        <div
          role="tablist"
          aria-label="사전 카테고리"
          className="flex items-center sm:flex-wrap gap-1.5 overflow-x-auto sm:overflow-visible no-scrollbar pb-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={selectedCategory === 'all'}
            data-testid="glossary-cat-all"
            onClick={() => setSelectedCategory('all')}
            style={
              selectedCategory === 'all' && lockedGroupId
                ? { boxShadow: '0 0 0 1.5px var(--group-accent, #FFFFFF)' }
                : undefined
            }
            className={`shrink-0 h-8 px-3.5 rounded-full text-[12.5px] font-semibold cursor-pointer whitespace-nowrap transition-colors ${
              selectedCategory === 'all'
                ? 'bg-white text-[#0B0B0D] font-bold'
                : 'bg-white/[0.05] text-[#A8A8B2] hover:text-white'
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
                className={`shrink-0 h-8 px-3.5 rounded-full text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-white text-[#0B0B0D] font-bold'
                    : 'bg-white/[0.05] text-[#A8A8B2] hover:text-white'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: meta.color }}
                />
                <span>{CATEGORY_TAB_LABELS[catId]}</span>
                <span className="text-[11px] opacity-65 tabular-nums">
                  {countsByCategory[catId] ?? 0}
                </span>
              </button>
            );
          })}
        </div>

        {/* Real-Photo Member Filters inside Group Room (ZERO Emojis) */}
        {lockedGroupMeta && lockedGroupMeta.members.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[12px] font-semibold text-[#7E7E88] mr-1">멤버</span>
            <button
              type="button"
              onClick={() => setSelectedMember('')}
              className={`h-8 px-3 rounded-full text-[12px] font-semibold cursor-pointer transition-colors ${
                !selectedMember
                  ? 'bg-white text-[#0B0B0D]'
                  : 'bg-white/[0.05] text-[#A8A8B2] hover:text-white'
              }`}
            >
              전체
            </button>
            {lockedGroupMeta.members.map((m) => {
              const active = selectedMember === m.name_ko;
              return (
                <button
                  key={m.member_id}
                  type="button"
                  onClick={() => setSelectedMember(active ? '' : m.name_ko)}
                  className={`h-8 pl-1.5 pr-3 rounded-full text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    active
                      ? 'bg-white text-[#0B0B0D]'
                      : 'bg-white/[0.05] text-[#D0D0DA] hover:text-white hover:bg-white/[0.11]'
                  }`}
                >
                  <MemberMiniAvatar groupId={lockedGroupMeta.group_id} member={m} size={20} />
                  <span>{m.name_ko}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {loadingIndex && scopedEntries.length === 0 ? (
        <div className="py-16 text-center space-y-2.5">
          <Loader2 className="w-6 h-6 text-white animate-spin mx-auto" />
          <p className="text-[14px] font-bold text-white">불러오는 중...</p>
        </div>
      ) : filteredEntries.length === 0 ? (
        <div data-testid="glossary-empty-state" className="py-14 text-center space-y-3">
          <p className="text-[15px] font-bold text-white">
            일치하는 항목이 없습니다.
          </p>
          <button
            type="button"
            data-testid="glossary-reset-btn"
            onClick={() => {
              setQuery('');
              setSelectedCategory('all');
              setSelectedMember('');
            }}
            className="h-9 px-4 rounded-full bg-white text-[#0B0B0D] text-[12.5px] font-black cursor-pointer"
          >
            초기화
          </button>
        </div>
      ) : (
        /* Clean 2-Column Editorial Lexicon Separated by Hairlines — Zero Gray-Box Clutter */
        <div
          data-testid="glossary-card-grid"
          className="grid grid-cols-1 lg:grid-cols-2 gap-x-12 gap-y-2"
        >
          {filteredEntries.map((entry) => {
            const catMeta = GLOSSARY_CATEGORY_META[entry.category];
            const eraTitle =
              entry.era_title_ko ||
              (entry.era_id
                ? eraTitleByKey.get(`${entry.group_id}:${entry.era_id}`)
                : undefined);
            const hasTimestamp =
              typeof entry.origin_timestamp_sec === 'number' &&
              entry.origin_timestamp_sec > 0;

            return (
              <article
                key={`${entry.group_id}-${entry.entry_id}`}
                data-testid={`glossary-card-${entry.entry_id}`}
                style={
                  lockedGroupId
                    ? { borderColor: 'var(--group-border, rgba(255,255,255,0.08))' }
                    : undefined
                }
                className="py-6 border-b border-white/[0.08] flex flex-col justify-between gap-3.5"
              >
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                    <div className="flex flex-wrap items-center gap-2">
                      {!lockedGroupId && (
                        <GroupBadgePill
                          groupId={entry.group_id}
                          label={resolveGroupShortTitle(entry.group_id, groups)}
                          size="sm"
                        />
                      )}
                      <span
                        className="font-bold inline-flex items-center gap-1.5"
                        style={{ color: catMeta.color }}
                      >
                        <span
                          aria-hidden="true"
                          className="w-1.5 h-1.5 rounded-full"
                          style={{ backgroundColor: catMeta.color }}
                        />
                        {catMeta.labelKo}
                      </span>
                    </div>

                    {eraTitle && (
                      <span className="text-[#7E7E88] truncate max-w-[200px]" title={eraTitle}>
                        {eraTitle}
                      </span>
                    )}
                  </div>

                  <div className="space-y-0.5">
                    <h2 className="text-[19px] sm:text-[21px] font-black text-white leading-snug break-keep">
                      {sanitizeArchivalCopy(entry.term_ko)}
                    </h2>
                    {entry.reading_or_alias && (
                      <p className="text-[12.5px] font-semibold text-[#E5C76B]">
                        {sanitizeArchivalCopy(entry.reading_or_alias)}
                      </p>
                    )}
                  </div>

                  <p className="text-[14px] text-[#E4E4EC] leading-relaxed break-keep">
                    {sanitizeArchivalCopy(entry.meaning_ko)}
                  </p>

                  {entry.context_ko && (
                    <p className="text-[12.5px] text-[#9A9AA4] leading-relaxed break-keep pl-3 border-l border-white/[0.14]">
                      {sanitizeArchivalCopy(entry.context_ko)}
                    </p>
                  )}
                </div>

                <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-[12px] text-[#8E8E98]">
                    {entry.featured_members.length > 0 && (
                      <span className="font-medium text-[#B8B8C4]">
                        {entry.featured_members
                          .map((member) => resolveMemberLabel(entry.group_id, member))
                          .join(' · ')}
                      </span>
                    )}
                    {hasTimestamp && (
                      <span className="inline-flex items-center gap-1 text-[#8E8E98] tabular-nums">
                        <Clock className="w-3 h-3" />
                        {formatTimestampTag(entry.origin_timestamp_sec!)}
                      </span>
                    )}
                  </div>

                  {entry.origin_video_id && (
                    <button
                      type="button"
                      data-testid={`glossary-origin-video-${entry.entry_id}`}
                      onClick={() => handleOpenOriginVideo(entry)}
                      className="text-[12.5px] font-bold text-[#F5F2EB] hover:text-white inline-flex items-center gap-1 cursor-pointer whitespace-nowrap group"
                    >
                      <Play className="w-3 h-3 fill-current opacity-80" />
                      <span className="group-hover:underline">원본 영상</span>
                      <ArrowUpRight className="w-3.5 h-3.5 opacity-60 group-hover:opacity-100" />
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

export default GlossaryBrowseView;
