import { useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  GitBranch,
  Search,
  SlidersHorizontal,
  Star,
} from 'lucide-react';
import type {
  ActiveAgencyFilter,
  GenerationId,
  GroupId,
  GroupMeta,
  HubIndex,
  HubTab,
  RelationshipCatalog,
  YouTubeUrlMode,
} from '../types/idol';
import {
  GENERATION_META,
  GROUP_FALLBACK_META,
  ORDERED_AGENCY_IDS,
  ORDERED_GENERATION_IDS,
  getGroupIdsInAgency,
  resolveAgencyMeta,
} from '../lib/formatters';
import { resolveGroupPosterStill } from '../lib/visualResolver';
import { GroupLogoImg } from './BrandAssets';
import { MemberMiniAvatar } from './MemberPortrait';
import { ThumbnailImage } from './ThumbnailImage';
import { GenerationChroniclePanel } from './atlas/GenerationChroniclePanel';
import { GroupDnaRadarPanel } from './atlas/GroupDnaRadarPanel';
import { UniverseLineagePanel } from './atlas/UniverseLineagePanel';
import type { DetailTarget } from './DetailModal';

export interface IdolHubPortalProps {
  groups: GroupMeta[];
  hub: HubIndex;
  relationships: RelationshipCatalog;
  hubTab: HubTab;
  pinnedGroups: GroupId[];
  urlMode: YouTubeUrlMode;
  onHubTabChange: (tab: HubTab) => void;
  onEnterGroup: (
    groupId: GroupId,
    initialTab?: 'home' | 'network' | 'course' | 'glossary' | 'recommend'
  ) => void;
  onTogglePinGroup: (groupId: GroupId) => void;
  onOpenSearch: () => void;
  onOpenYouTubeGuide: () => void;
  onOpenDetail: (target: DetailTarget) => void;
}

const FLAGSHIP_ORDER: readonly GroupId[] = ['kiiikiii', 'illit'];

const FLAGSHIP_THEME: Record<
  'kiiikiii' | 'illit',
  {
    surfaceBg: string;
    borderColor: string;
    radiusClass: string;
    glowCss: string;
    topBarGradient: string;
    ctaBg: string;
    ctaText: string;
    tagLabel: string;
    tagBg: string;
    tagText: string;
    tagBorder: string;
  }
> = {
  kiiikiii: {
    surfaceBg: '#121012',
    borderColor: 'rgba(232, 197, 110, 0.28)',
    radiusClass: 'rounded-lg',
    glowCss:
      'radial-gradient(circle at 82% 18%, rgba(225, 75, 106, 0.24) 0%, rgba(232, 197, 110, 0.12) 40%, transparent 72%)',
    topBarGradient: 'linear-gradient(90deg, #E14B6A 0%, #E8C56E 100%)',
    ctaBg: '#E14B6A',
    ctaText: '#0A0A0B',
    tagLabel: 'UNCUT GEM · 2025',
    tagBg: 'rgba(18, 16, 18, 0.78)',
    tagText: '#E8C56E',
    tagBorder: 'rgba(232, 197, 110, 0.34)',
  },
  illit: {
    surfaceBg: '#0D1424',
    borderColor: 'rgba(147, 197, 253, 0.28)',
    radiusClass: 'rounded-2xl',
    glowCss:
      'radial-gradient(circle at 82% 18%, rgba(147, 197, 253, 0.22) 0%, rgba(255, 116, 164, 0.18) 42%, transparent 74%)',
    topBarGradient: 'linear-gradient(90deg, #FF74A4 0%, #93C5FD 100%)',
    ctaBg: '#FF74A4',
    ctaText: '#090C12',
    tagLabel: 'MAGNETIC · 2024',
    tagBg: 'rgba(13, 20, 36, 0.78)',
    tagText: '#CBD5E1',
    tagBorder: 'rgba(147, 197, 253, 0.34)',
  },
};

export function IdolHubPortal({
  groups,
  hub,
  relationships,
  hubTab,
  pinnedGroups,
  urlMode,
  onHubTabChange,
  onEnterGroup,
  onTogglePinGroup,
  onOpenSearch,
  onOpenYouTubeGuide,
  onOpenDetail,
}: IdolHubPortalProps) {
  const [showAllGroups, setShowAllGroups] = useState(false);
  const [agencyFilter, setAgencyFilter] = useState<ActiveAgencyFilter>('all');
  const [generationFilter, setGenerationFilter] = useState<GenerationId | 'all'>('all');

  const groupMap = useMemo(() => new Map(groups.map((g) => [g.group_id, g])), [groups]);
  const pinnedSet = useMemo(() => new Set(pinnedGroups), [pinnedGroups]);

  const posterByGroup = useMemo(() => {
    const map = new Map<GroupId, ReturnType<typeof resolveGroupPosterStill>>();
    for (const g of groups) {
      map.set(g.group_id, resolveGroupPosterStill(g.group_id, hub));
    }
    return map;
  }, [groups, hub]);

  const flagshipMetaList = useMemo(
    () =>
      FLAGSHIP_ORDER.map((gid) => groupMap.get(gid)).filter(
        (g): g is GroupMeta => Boolean(g)
      ),
    [groupMap]
  );

  const agencySections = useMemo(() => {
    const agencies = agencyFilter === 'all' ? [...ORDERED_AGENCY_IDS] : [agencyFilter];
    return agencies
      .map((agencyId) => {
        const meta = resolveAgencyMeta(agencyId, relationships);
        const ids = getGroupIdsInAgency(agencyId, groups, relationships);
        const matchedGroups = ids
          .map((id) => groupMap.get(id))
          .filter((g): g is GroupMeta => Boolean(g))
          .filter((g) => generationFilter === 'all' || g.generation === generationFilter);
        return { agencyId, meta, groups: matchedGroups };
      })
      .filter((sec) => sec.groups.length > 0);
  }, [agencyFilter, generationFilter, groupMap, groups, relationships]);

  return (
    <div
      data-testid="idol-hub-portal"
      className="min-h-screen bg-[#0B0B0D] text-[#F5F2EB] flex flex-col"
    >
      {/* Ultra-clean Editorial Header */}
      <header
        data-testid="hub-header"
        className="sticky top-0 z-40 bg-[#0B0B0D]/92 backdrop-blur-md border-b border-white/[0.08]"
      >
        <div className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 h-14 md:h-[64px] flex items-center justify-between gap-3">
          <div className="flex items-center gap-4 lg:gap-7 min-w-0">
            <button
              type="button"
              data-testid="brand-logo-btn"
              onClick={() => onHubTabChange('gate')}
              aria-label="아이돌플릭스 홈"
              className="flex items-center gap-2 shrink-0 focus:outline-none cursor-pointer group"
            >
              <span
                aria-hidden="true"
                className="inline-flex items-center justify-center w-6 h-6 rounded-[4px] bg-[#E50914] text-white shadow-[0_2px_10px_rgba(229,9,20,0.4)]"
              >
                <span className="w-0 h-0 border-y-[4.5px] border-y-transparent border-l-[7.5px] border-l-white ml-0.5" />
              </span>
              <span className="inline-flex items-baseline text-[19px] sm:text-[22px] font-black tracking-[-0.04em] leading-none select-none">
                <span className="text-[#F5F2EB]">IDOL</span>
                <span className="text-[#E50914]">FLIX</span>
              </span>
            </button>

            <nav aria-label="허브 메뉴" className="hidden md:flex items-center gap-5">
              <button
                type="button"
                data-testid="hub-tab-gate"
                aria-current={hubTab === 'gate' ? 'page' : undefined}
                onClick={() => onHubTabChange('gate')}
                className={`py-1.5 text-[14px] border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                  hubTab === 'gate'
                    ? 'border-[#F5F2EB] text-white font-extrabold'
                    : 'border-transparent text-[#8F8F96] hover:text-white font-medium'
                }`}
              >
                키키 · 아일릿
              </button>

              <button
                type="button"
                data-testid="hub-tab-atlas"
                aria-current={hubTab === 'atlas' ? 'page' : undefined}
                onClick={() => onHubTabChange('atlas')}
                className={`py-1.5 text-[14px] border-b-2 transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                  hubTab === 'atlas'
                    ? 'border-[#F5F2EB] text-white font-extrabold'
                    : 'border-transparent text-[#8F8F96] hover:text-white font-medium'
                }`}
              >
                <GitBranch className="w-3.5 h-3.5" />
                <span>K-Pop 계보 지도</span>
              </button>
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="header-search-btn"
              onClick={onOpenSearch}
              aria-label="검색 (Ctrl+K)"
              className="h-9 px-3 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-[#D8D8DF] hover:text-white text-[12.5px] font-medium flex items-center gap-2 cursor-pointer transition-colors"
            >
              <Search className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">검색</span>
              <kbd className="hidden xl:inline text-[10px] font-mono text-[#8A8A93]">Ctrl+K</kbd>
            </button>

            <button
              type="button"
              data-testid="open-youtube-guide-btn"
              onClick={onOpenYouTubeGuide}
              aria-label="YouTube 재생 설정"
              className="h-9 px-3 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-[#D8D8DF] hover:text-white text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">
                {urlMode === 'android_intent' ? 'Intent' : 'YouTube 설정'}
              </span>
            </button>
          </div>
        </div>

        {/* Mobile 2-tab switch */}
        <div className="md:hidden border-t border-white/[0.08] grid grid-cols-2">
          <button
            type="button"
            onClick={() => onHubTabChange('gate')}
            className={`py-2.5 text-[12.5px] font-bold border-b-2 ${
              hubTab === 'gate'
                ? 'border-white text-white'
                : 'border-transparent text-[#8A8A93]'
            }`}
          >
            키키 · 아일릿
          </button>
          <button
            type="button"
            onClick={() => onHubTabChange('atlas')}
            className={`py-2.5 text-[12.5px] font-bold border-b-2 ${
              hubTab === 'atlas'
                ? 'border-white text-white'
                : 'border-transparent text-[#8A8A93]'
            }`}
          >
            K-Pop 계보 지도
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-8 lg:px-12 py-7 sm:py-10 space-y-10">
        {hubTab === 'gate' ? (
          <>
            {/* Minimal Editorial Title */}
            <section className="flex items-baseline justify-between gap-4 pb-4 border-b border-white/[0.08]">
              <h1 className="text-[26px] sm:text-[34px] lg:text-[38px] font-black text-white tracking-tight leading-none">
                키키 · 아일릿
              </h1>
              <span className="text-[12px] text-[#7A7A84] tabular-nums shrink-0">
                STARSHIP · HYBE
              </span>
            </section>

            {/* Cinema-Grade 2-Group Flagship Stage */}
            <section
              data-testid="hub-flagship-stage"
              aria-label="키키와 아일릿"
              className="grid grid-cols-1 lg:grid-cols-2 gap-6"
            >
              {flagshipMetaList.map((g) => {
                const poster = posterByGroup.get(g.group_id);
                const agencyMeta = resolveAgencyMeta(g.agency_id, relationships);
                const genMeta = GENERATION_META[g.generation] ?? GENERATION_META['5th'];
                const theme =
                  g.group_id === 'illit' ? FLAGSHIP_THEME.illit : FLAGSHIP_THEME.kiiikiii;
                const isPinned = pinnedSet.has(g.group_id);
                const fandomShort = g.fandom_name.split('(')[0].trim();

                return (
                  <article
                    key={g.group_id}
                    data-testid={`hub-pinned-card-${g.group_id}`}
                    style={{
                      backgroundColor: theme.surfaceBg,
                      borderColor: theme.borderColor,
                    }}
                    className={`group relative ${theme.radiusClass} overflow-hidden border shadow-[0_24px_64px_rgba(0,0,0,0.68)] flex flex-col`}
                  >
                    {/* Bespoke group-specific top hairline */}
                    <div
                      aria-hidden="true"
                      className="h-[2.5px] w-full shrink-0"
                      style={{ backgroundImage: theme.topBarGradient }}
                    />

                    {/* Era/Film signature pill top-left */}
                    <span
                      style={{
                        backgroundColor: theme.tagBg,
                        color: theme.tagText,
                        borderColor: theme.tagBorder,
                      }}
                      className="absolute top-4 left-4 z-20 px-2.5 py-1 rounded-full border backdrop-blur-md text-[10.5px] font-extrabold tracking-[0.06em] pointer-events-none"
                    >
                      {theme.tagLabel}
                    </span>

                    {/* Pin toggle top-right */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onTogglePinGroup(g.group_id);
                      }}
                      aria-label={isPinned ? `${g.short_title} 고정 해제` : `${g.short_title} 고정`}
                      title={isPinned ? '고정됨' : '상단 고정'}
                      className={`absolute top-4 right-4 z-20 w-8 h-8 rounded-full bg-black/55 hover:bg-black/80 backdrop-blur-md flex items-center justify-center cursor-pointer transition-colors ${
                        isPinned ? 'text-[#F5C518]' : 'text-white/60 hover:text-[#F5C518]'
                      }`}
                    >
                      <Star className={`w-4 h-4 ${isPinned ? 'fill-current' : ''}`} />
                    </button>

                    {/* Hero Visual + Editorial Overlay */}
                    <button
                      type="button"
                      data-testid={`hub-enter-group-${g.group_id}`}
                      onClick={() => onEnterGroup(g.group_id, 'home')}
                      aria-label={`${g.title_ko} 열기`}
                      className="relative flex-1 flex flex-col text-left focus:outline-none cursor-pointer"
                    >
                      <div className="relative w-full aspect-[16/10] sm:aspect-[16/9] overflow-hidden bg-[#0A0A0B]">
                        {poster && (
                          <div className="w-full h-full brightness-105 contrast-[1.03] transition-transform duration-700 group-hover:scale-[1.03]">
                            <ThumbnailImage
                              thumbnailUrl={poster.thumbnailUrl}
                              hqThumbnailUrl={poster.hqThumbnailUrl}
                              videoId={poster.videoId}
                              alt={`${g.title_ko} 대표 스틸`}
                              groupId={g.group_id}
                              fillContainer
                            />
                          </div>
                        )}

                        {/* Group theme directional aura + strengthened bottom-left legibility scrim */}
                        <div
                          aria-hidden="true"
                          className="absolute inset-0 pointer-events-none"
                          style={{ backgroundImage: theme.glowCss }}
                        />
                        <div
                          aria-hidden="true"
                          className="absolute inset-0 pointer-events-none"
                          style={{
                            backgroundImage:
                              'linear-gradient(to top, rgba(8,8,10,0.96) 0%, rgba(8,8,10,0.68) 28%, rgba(8,8,10,0.16) 52%, transparent 100%)',
                          }}
                        />
                        <div
                          aria-hidden="true"
                          className="absolute inset-0 pointer-events-none"
                          style={{
                            backgroundImage:
                              'linear-gradient(to right, rgba(8,8,10,0.78) 0%, rgba(8,8,10,0.22) 45%, transparent 72%)',
                          }}
                        />

                        <div className="absolute inset-x-0 bottom-0 p-5 sm:p-7 flex flex-col justify-end gap-2">
                          <div className="h-9 sm:h-11 flex items-center">
                            <GroupLogoImg
                              groupId={g.group_id}
                              height={40}
                              className="max-h-9 sm:max-h-11 w-auto max-w-[190px] object-contain drop-shadow-[0_2px_14px_rgba(0,0,0,0.95)]"
                            />
                          </div>

                          <p className="text-[12px] font-semibold text-[#E2E6F0] tracking-wide tabular-nums drop-shadow-[0_1px_6px_rgba(0,0,0,0.9)]">
                            {agencyMeta.short_title} · {genMeta.shortKo} · {g.debut_date.slice(0, 4)} · {fandomShort}
                          </p>
                        </div>
                      </div>

                      {/* Lower Editorial Strip: Summary + 1-Row 5-Member Strip + Direct CTA */}
                      <div className="p-4 sm:p-6 pt-4 flex-1 flex flex-col justify-between gap-4 border-t border-white/[0.06]">
                        <p className="text-[13.5px] sm:text-[14.5px] text-white/88 line-clamp-2 leading-relaxed break-keep">
                          {g.summary_ko}
                        </p>

                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                          <div className="grid grid-cols-5 gap-1.5 w-full sm:w-auto sm:flex sm:flex-nowrap sm:items-center">
                            {g.members.map((m) => (
                              <span
                                key={m.member_id}
                                style={{
                                  backgroundColor: 'rgba(255, 255, 255, 0.05)',
                                  borderColor: 'rgba(255, 255, 255, 0.09)',
                                }}
                                className="flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 px-1 py-1.5 sm:px-2.5 sm:py-1 rounded-2xl sm:rounded-full border text-[11px] sm:text-xs font-semibold text-[#EDEAE2] whitespace-nowrap"
                              >
                                <MemberMiniAvatar
                                  groupId={g.group_id}
                                  member={m}
                                  size={20}
                                />
                                <span>{m.name_ko}</span>
                              </span>
                            ))}
                          </div>

                          <span
                            style={{
                              backgroundColor: theme.ctaBg,
                              color: theme.ctaText,
                            }}
                            className="self-end sm:self-auto px-4 py-2 rounded-full text-[13px] font-black inline-flex items-center gap-1.5 shadow-lg transition-transform group-hover:translate-x-0.5 shrink-0"
                          >
                            <span>{g.short_title}</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </span>
                        </div>
                      </div>
                    </button>
                  </article>
                );
              })}
            </section>

            {/* Quiet Collapsed Opt-In 27-Group Drawer */}
            <section
              data-testid="hub-all-groups-drawer"
              className="pt-4 border-t border-white/[0.08] space-y-6"
            >
              <div className="flex justify-center sm:justify-start">
                <button
                  type="button"
                  data-testid="hub-toggle-all-groups"
                  aria-expanded={showAllGroups}
                  onClick={() => setShowAllGroups((prev) => !prev)}
                  className="h-10 px-4 rounded-full bg-white/[0.05] hover:bg-white/[0.11] border border-white/[0.09] text-[13px] font-semibold text-[#C8C8D2] hover:text-white inline-flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <span>전체 그룹 (27)</span>
                  {showAllGroups ? (
                    <ChevronUp className="w-4 h-4" />
                  ) : (
                    <ChevronDown className="w-4 h-4" />
                  )}
                </button>
              </div>

              {showAllGroups && (
                <div data-testid="hub-directory" className="space-y-8 pt-2">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-3 border-b border-white/[0.08]">
                    <div className="flex items-center gap-5 overflow-x-auto no-scrollbar">
                      <button
                        type="button"
                        data-testid="agency-pill-all"
                        aria-pressed={agencyFilter === 'all'}
                        onClick={() => setAgencyFilter('all')}
                        className={`pb-2 text-[14px] border-b-2 whitespace-nowrap cursor-pointer transition-colors ${
                          agencyFilter === 'all'
                            ? 'border-white text-white font-extrabold'
                            : 'border-transparent text-[#8A8A93] hover:text-white font-medium'
                        }`}
                      >
                        전체 27그룹
                      </button>
                      {ORDERED_AGENCY_IDS.map((aId) => {
                        const meta = resolveAgencyMeta(aId, relationships);
                        const active = agencyFilter === aId;
                        return (
                          <button
                            key={aId}
                            type="button"
                            data-testid={`agency-pill-${aId}`}
                            aria-pressed={active}
                            onClick={() => setAgencyFilter(aId)}
                            className={`pb-2 text-[14px] border-b-2 whitespace-nowrap cursor-pointer transition-colors ${
                              active
                                ? 'border-white text-white font-extrabold'
                                : 'border-transparent text-[#8A8A93] hover:text-white font-medium'
                            }`}
                          >
                            {meta.short_title}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center gap-1.5 text-[12px]">
                      <button
                        type="button"
                        aria-pressed={generationFilter === 'all'}
                        onClick={() => setGenerationFilter('all')}
                        className={`px-2.5 py-1 rounded-full cursor-pointer transition-colors ${
                          generationFilter === 'all'
                            ? 'bg-white text-[#0B0B0D] font-extrabold'
                            : 'text-[#8A8A93] hover:text-white'
                        }`}
                      >
                        전 세대
                      </button>
                      {ORDERED_GENERATION_IDS.map((genId) => {
                        const gm = GENERATION_META[genId];
                        const active = generationFilter === genId;
                        return (
                          <button
                            key={genId}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setGenerationFilter(genId)}
                            className={`px-2.5 py-1 rounded-full cursor-pointer transition-colors ${
                              active
                                ? 'bg-white text-[#0B0B0D] font-extrabold'
                                : 'text-[#8A8A93] hover:text-white'
                            }`}
                          >
                            {gm.shortKo}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-10">
                    {agencySections.map((sec) => (
                      <div
                        key={sec.agencyId}
                        data-testid={`agency-section-${sec.agencyId}`}
                        className="space-y-4"
                      >
                        <h2 className="text-[17px] sm:text-[19px] font-black text-white tracking-tight">
                          {sec.meta.title_ko}
                        </h2>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
                          {sec.groups.map((g) => {
                            const poster = posterByGroup.get(g.group_id);
                            const fb = GROUP_FALLBACK_META[g.group_id];
                            const genMeta = GENERATION_META[g.generation] ?? GENERATION_META['4th'];
                            const isPinned = pinnedSet.has(g.group_id);
                            const archiveCnt = g.archive_video_count ?? g.video_count;

                            return (
                              <article
                                key={g.group_id}
                                data-testid={`group-hub-tile-${g.group_id}`}
                                className="group space-y-2.5"
                              >
                                <div className="relative aspect-video rounded-[8px] overflow-hidden bg-[#141416]">
                                  <button
                                    type="button"
                                    data-testid={`enter-room-btn-${g.group_id}`}
                                    onClick={() => onEnterGroup(g.group_id, 'home')}
                                    aria-label={`${g.title_ko} 열기`}
                                    className="w-full h-full block relative focus:outline-none cursor-pointer"
                                  >
                                    {poster && (
                                      <div className="w-full h-full transition-transform duration-500 group-hover:scale-[1.04]">
                                        <ThumbnailImage
                                          thumbnailUrl={poster.thumbnailUrl}
                                          hqThumbnailUrl={poster.hqThumbnailUrl}
                                          videoId={poster.videoId}
                                          alt={`${g.title_ko} 대표 장면`}
                                          groupId={g.group_id}
                                          fillContainer
                                        />
                                      </div>
                                    )}
                                    <div
                                      aria-hidden="true"
                                      className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-transparent"
                                    />
                                    <div className="absolute inset-x-3.5 bottom-3 flex items-end justify-between gap-2">
                                      <GroupLogoImg
                                        groupId={g.group_id}
                                        height={26}
                                        className="max-h-7 w-auto max-w-[130px] object-contain drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)]"
                                      />
                                      <ArrowRight className="w-3.5 h-3.5 text-white/80 group-hover:text-white transition-transform group-hover:translate-x-0.5 shrink-0" />
                                    </div>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onTogglePinGroup(g.group_id);
                                    }}
                                    aria-label={
                                      isPinned
                                        ? `${g.short_title} 고정 해제`
                                        : `${g.short_title} 고정`
                                    }
                                    title={isPinned ? '상단 고정됨' : '상단 고정'}
                                    className={`absolute top-2.5 right-2.5 z-20 w-7 h-7 rounded-full backdrop-blur-md flex items-center justify-center cursor-pointer transition-colors ${
                                      isPinned
                                        ? 'bg-black/65 text-[#F5C518]'
                                        : 'bg-black/40 text-white/60 hover:text-[#F5C518] opacity-0 group-hover:opacity-100 focus:opacity-100'
                                    }`}
                                  >
                                    <Star
                                      className={`w-3.5 h-3.5 ${isPinned ? 'fill-current' : ''}`}
                                    />
                                  </button>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => onEnterGroup(g.group_id, 'home')}
                                  className="w-full text-left px-0.5 space-y-0.5 focus:outline-none cursor-pointer"
                                >
                                  <div className="flex items-baseline justify-between gap-2">
                                    <span className="text-[15px] font-extrabold text-[#F5F2EB] group-hover:text-white truncate">
                                      {g.short_title}
                                    </span>
                                    <span className="text-[11.5px] text-[#7E7E88] tabular-nums shrink-0">
                                      {genMeta.shortKo} · {fb.debutYear} · {archiveCnt.toLocaleString()}편
                                    </span>
                                  </div>
                                  <p className="text-[12px] text-[#8F8F98] truncate">
                                    {g.members.map((m) => m.name_ko).join(' · ')}
                                  </p>
                                </button>
                              </article>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </>
        ) : (
          /* Macro K-Pop Lineage & 18-Year Ecosystem Map */
          <section data-testid="hub-macro-atlas" className="space-y-12">
            <div className="pb-5 border-b border-white/[0.08]">
              <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
                K-Pop 계보 지도
              </h1>
            </div>

            <UniverseLineagePanel
              groups={groups}
              relationships={relationships}
              loadedGroup={null}
              activeAgency="all"
              onOpenDetail={onOpenDetail}
              onSelectGroup={(gid) => onEnterGroup(gid, 'home')}
            />

            <div className="pt-10 border-t border-white/[0.08]">
              <GenerationChroniclePanel
                hub={hub}
                groups={groups}
                loadedGroup={null}
                activeAgency="all"
                relationships={relationships}
                onSelectYearFilter={(gid) => onEnterGroup(gid, 'course')}
              />
            </div>

            <div className="pt-10 border-t border-white/[0.08]">
              <GroupDnaRadarPanel
                hub={hub}
                groups={groups}
                loadedGroup={null}
                activeAgency="all"
                relationships={relationships}
                urlMode={urlMode}
                onOpenDetail={onOpenDetail}
              />
            </div>
          </section>
        )}
      </main>

      <footer className="border-t border-white/[0.08] py-6 px-4 sm:px-8 lg:px-12 text-[12px] text-[#74747D] max-w-[1440px] w-full mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>아이돌플릭스 · 키키 · 아일릿</span>
          <span className="tabular-nums">27 Groups</span>
        </div>
      </footer>
    </div>
  );
}

export default IdolHubPortal;
