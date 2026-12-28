import { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Compass,
  GitBranch,
  Layers,
  Search,
  SlidersHorizontal,
  Sparkles,
  Star,
  Users,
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
  ANCHOR_GROUP_IDS,
  FLAGSHIP_GROUP_IDS,
  GENERATION_META,
  GROUP_FALLBACK_META,
  ORDERED_AGENCY_IDS,
  ORDERED_GENERATION_IDS,
  getGroupIdsInAgency,
  resolveAgencyMeta,
} from '../lib/formatters';
import { GroupLogoImg, IdolFlixLogo } from './BrandAssets';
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
  onEnterGroup: (groupId: GroupId, initialTab?: 'home' | 'network' | 'course' | 'glossary' | 'recommend') => void;
  onTogglePinGroup: (groupId: GroupId) => void;
  onOpenSearch: () => void;
  onOpenYouTubeGuide: () => void;
  onOpenDetail: (target: DetailTarget) => void;
}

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
  const [agencyFilter, setAgencyFilter] = useState<ActiveAgencyFilter>('all');
  const [generationFilter, setGenerationFilter] = useState<GenerationId | 'all'>('all');

  const groupMap = useMemo(() => new Map(groups.map((g) => [g.group_id, g])), [groups]);
  const pinnedSet = useMemo(() => new Set(pinnedGroups), [pinnedGroups]);

  const pinnedMetaList = useMemo(
    () =>
      pinnedGroups
        .map((gid) => groupMap.get(gid))
        .filter((g): g is GroupMeta => Boolean(g)),
    [groupMap, pinnedGroups]
  );

  const totalArchiveVideos = useMemo(
    () => groups.reduce((sum, g) => sum + (g.archive_video_count ?? g.video_count), 0),
    [groups]
  );
  const totalGlossary = useMemo(
    () => groups.reduce((sum, g) => sum + g.glossary_count, 0),
    [groups]
  );
  const totalEras = useMemo(
    () => groups.reduce((sum, g) => sum + g.era_count, 0),
    [groups]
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
    <div data-testid="idol-hub-portal" className="min-h-screen bg-[#141414] text-white flex flex-col">
      {/* Compact Hub Portal Header */}
      <header
        data-testid="hub-header"
        className="sticky top-0 z-40 bg-[#141414]/95 backdrop-blur-md border-b border-white/10"
      >
        <div className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-10 h-14 md:h-[68px] flex items-center justify-between gap-2 lg:gap-4">
          <div className="flex items-center gap-2 lg:gap-5 min-w-0">
            <button
              type="button"
              data-testid="brand-logo-btn"
              onClick={() => onHubTabChange('gate')}
              aria-label="아이돌플릭스 허브 홈"
              className="flex items-center shrink-0 focus:outline-none cursor-pointer"
            >
              <IdolFlixLogo
                height={42}
                className="h-8 min-[360px]:h-9 sm:h-10 lg:h-11 w-auto max-w-[132px] min-[360px]:max-w-[162px] sm:max-w-[215px] lg:max-w-[248px] object-contain"
              />
            </button>

            <span aria-hidden="true" className="hidden md:block h-4 w-px bg-white/15 shrink-0" />

            <nav aria-label="허브 메뉴" className="hidden md:flex items-center gap-1.5">
              <button
                type="button"
                data-testid="hub-tab-gate"
                aria-current={hubTab === 'gate' ? 'page' : undefined}
                onClick={() => onHubTabChange('gate')}
                className={`px-3 py-1.5 rounded-[4px] text-[13.5px] transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                  hubTab === 'gate'
                    ? 'bg-white/10 text-[#F5F2EB] font-extrabold'
                    : 'text-[#B3B3B3] hover:text-white font-medium'
                }`}
              >
                <Compass className="w-4 h-4 text-[#E50914]" />
                <span>그룹 전용관 입장 (27)</span>
              </button>

              <button
                type="button"
                data-testid="hub-tab-atlas"
                aria-current={hubTab === 'atlas' ? 'page' : undefined}
                onClick={() => onHubTabChange('atlas')}
                className={`px-3 py-1.5 rounded-[4px] text-[13.5px] transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                  hubTab === 'atlas'
                    ? 'bg-white/10 text-[#F5F2EB] font-extrabold'
                    : 'text-[#B3B3B3] hover:text-white font-medium'
                }`}
              >
                <GitBranch className="w-4 h-4 text-[#F5C518]" />
                <span>K-Pop 전체 계보 · 연대기</span>
              </button>
            </nav>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              data-testid="header-search-btn"
              onClick={onOpenSearch}
              aria-label="전체 27그룹 통합 검색 (Ctrl+K)"
              className="h-9 px-2.5 xl:px-3 rounded-[4px] bg-[#1D1D1D] hover:bg-[#2A2A2A] border border-white/15 text-white text-[12.5px] font-medium flex items-center gap-1.5 xl:gap-2 cursor-pointer shrink-0"
            >
              <Search className="w-4 h-4 text-[#D2D2D2] shrink-0" />
              <span className="hidden md:inline text-[#B3B3B3]">그룹·멤버·용어 찾기</span>
              <kbd className="hidden xl:inline-flex items-center px-1.5 py-0.5 rounded bg-[#2B2B2B] text-[10px] font-mono text-[#9A9A9A] border border-white/10">
                Ctrl+K
              </kbd>
            </button>

            <button
              type="button"
              data-testid="open-youtube-guide-btn"
              onClick={onOpenYouTubeGuide}
              aria-label="YouTube 재생 안내 열기"
              className="h-9 px-2.5 lg:px-3 rounded-[4px] bg-[#232323] hover:bg-[#333333] border border-white/15 text-white text-[12px] font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#E50914] shrink-0" />
              <span className="hidden lg:inline whitespace-nowrap">
                {urlMode === 'android_intent' ? 'Intent 모드' : 'YouTube 안내'}
              </span>
              <span className="lg:hidden whitespace-nowrap">안내</span>
            </button>
          </div>
        </div>

        {/* Mobile 2-tab switch */}
        <div className="md:hidden border-t border-white/8 grid grid-cols-2">
          <button
            type="button"
            onClick={() => onHubTabChange('gate')}
            className={`py-2.5 text-[12.5px] font-bold flex items-center justify-center gap-1.5 border-b-2 ${
              hubTab === 'gate'
                ? 'border-[#E50914] text-white'
                : 'border-transparent text-[#808080]'
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
            <span>27개 전용관</span>
          </button>
          <button
            type="button"
            onClick={() => onHubTabChange('atlas')}
            className={`py-2.5 text-[12.5px] font-bold flex items-center justify-center gap-1.5 border-b-2 ${
              hubTab === 'atlas'
                ? 'border-[#F5C518] text-white'
                : 'border-transparent text-[#808080]'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5" />
            <span>K-Pop 전체 계보</span>
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-3 sm:px-6 lg:px-10 py-6 sm:py-8 space-y-8">
        {hubTab === 'gate' ? (
          <>
            {/* Editorial Portal Hero — Pure Gate, Zero Mixed YouTube Soup */}
            <section className="relative overflow-hidden rounded-[12px] bg-[#181818] border border-white/10 p-5 sm:p-8">
              <div
                aria-hidden="true"
                className="absolute inset-0 pointer-events-none"
                style={{
                  background:
                    'radial-gradient(ellipse 75% 85% at 88% 12%, rgba(229,9,20,0.18) 0%, rgba(255,77,141,0.08) 38%, rgba(24,24,24,0.96) 76%)',
                }}
              />
              <div className="relative z-10 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
                <div className="space-y-2.5 max-w-[760px]">
                  <p className="text-[11px] font-extrabold tracking-[0.16em] uppercase text-[#E50914]">
                    IDOLFLIX PORTAL · 5대 기획사 27개 독립 팬덤 전용관
                  </p>
                  <h1 className="text-[24px] sm:text-[34px] lg:text-[40px] font-black text-[#F5F2EB] leading-[1.15] tracking-tight break-keep">
                    좋아하는 아이돌 전용관에 들어가 오롯이 덕질하세요
                  </h1>
                  <p className="text-[13.5px] sm:text-[15px] text-[#C8C8C8] leading-relaxed break-keep">
                    27개 그룹을 뒤섞지 않습니다. 원하는 그룹 전용관으로 입장하면 그 그룹만의{' '}
                    <strong className="text-[#F5F2EB]">멤버 케미 관계망</strong>,{' '}
                    <strong className="text-[#F5F2EB]">팬덤 용어·밈 사전</strong>,{' '}
                    <strong className="text-[#F5F2EB]">활동기 연대기</strong>,{' '}
                    <strong className="text-[#F5F2EB]">소통 문화 가이드</strong>와{' '}
                    <strong className="text-[#F5F2EB]">그룹 전용 맞춤 추천</strong>만 집중해서 탐색할 수 있습니다.
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-4 sm:gap-6 shrink-0 pt-2 lg:pt-0 border-t lg:border-t-0 border-white/10 tabular-nums">
                  <div>
                    <span className="block text-[10.5px] text-[#808080] font-semibold">독립 전용관</span>
                    <strong className="text-[20px] sm:text-[24px] font-black text-[#F5F2EB]">
                      27개
                    </strong>
                  </div>
                  <div>
                    <span className="block text-[10.5px] text-[#808080] font-semibold">팬덤 사전</span>
                    <strong className="text-[20px] sm:text-[24px] font-black text-[#F5C518]">
                      {totalGlossary.toLocaleString()}개
                    </strong>
                  </div>
                  <div>
                    <span className="block text-[10.5px] text-[#808080] font-semibold">공식 아카이브</span>
                    <strong className="text-[20px] sm:text-[24px] font-black text-[#46D369]">
                      {totalArchiveVideos.toLocaleString()}편
                    </strong>
                  </div>
                </div>
              </div>
            </section>

            {/* Section 1: Pinned Favorite Rooms (Default: KiiiKiii & ILLIT, customizable via Star) */}
            {pinnedMetaList.length > 0 && (
              <section data-testid="hub-pinned-rooms" className="space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[#FF4D8D]" />
                    <h2 className="text-[17px] sm:text-[20px] font-black text-[#F5F2EB]">
                      내 최애 전용관 바로 입장
                    </h2>
                    <span className="text-[12px] text-[#808080]">
                      아래 목록에서 ★ 버튼으로 원하는 최애관을 고정할 수 있습니다
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {pinnedMetaList.map((g) => {
                    const accent = g.accent_color || '#E50914';
                    const genMeta = GENERATION_META[g.generation] ?? GENERATION_META['5th'];
                    const agencyMeta = resolveAgencyMeta(g.agency_id, relationships);
                    const archiveCount = g.archive_video_count ?? g.video_count;
                    const isFlagship = FLAGSHIP_GROUP_IDS.has(g.group_id);

                    return (
                      <article
                        key={`pin-${g.group_id}`}
                        data-testid={`hub-pinned-card-${g.group_id}`}
                        style={{ borderColor: `${accent}66` }}
                        className="group relative overflow-hidden rounded-[10px] bg-[#1A1719] border p-5 sm:p-6 flex flex-col justify-between gap-4 transition-all hover:bg-[#211C20]"
                      >
                        <div
                          aria-hidden="true"
                          className="absolute inset-0 pointer-events-none"
                          style={{
                            background: `radial-gradient(ellipse 75% 75% at 92% 10%, ${accent}24 0%, transparent 65%)`,
                          }}
                        />
                        <div
                          aria-hidden="true"
                          className="absolute top-0 inset-x-0 h-[3px]"
                          style={{ backgroundColor: accent }}
                        />

                        <div className="relative z-10 space-y-3.5">
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex flex-wrap items-center gap-2.5">
                              <div className="h-11 px-3 rounded-[6px] bg-[#121212]/90 border border-white/10 inline-flex items-center">
                                <GroupLogoImg groupId={g.group_id} height={30} />
                              </div>
                              <div>
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-[11px] font-extrabold text-[#B3B3B3]">
                                    {agencyMeta.short_title}
                                  </span>
                                  <span className="text-[#555]">·</span>
                                  <span
                                    className="text-[11px] font-extrabold"
                                    style={{ color: genMeta.color }}
                                  >
                                    {genMeta.shortKo} · {g.debut_date.slice(0, 4)}
                                  </span>
                                  {isFlagship && (
                                    <span className="px-1.5 py-0.5 rounded-[3px] bg-[#E50914] text-white text-[9.5px] font-black leading-none">
                                      ★ 플래그십 최애
                                    </span>
                                  )}
                                </div>
                                <h3 className="text-[20px] sm:text-[22px] font-black text-[#F5F2EB] leading-snug">
                                  {g.title_ko}
                                </h3>
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => onTogglePinGroup(g.group_id)}
                              aria-label={`${g.short_title} 최애관 고정 해제`}
                              title="최애관 고정 해제"
                              className="w-8 h-8 rounded-full bg-white/8 hover:bg-white/16 text-[#F5C518] flex items-center justify-center shrink-0 cursor-pointer"
                            >
                              <Star className="w-4 h-4 fill-current" />
                            </button>
                          </div>

                          <p className="text-[13px] text-[#CFCFCF] leading-relaxed line-clamp-2 break-keep">
                            {g.summary_ko}
                          </p>

                          {/* Non-video identity: ALL members + fandom */}
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="px-2 py-0.5 rounded bg-[#141414] border border-white/10 text-[11px] font-bold text-[#F5C518]">
                              팬덤 {g.fandom_name}
                            </span>
                            {g.members.map((m) => (
                              <span
                                key={m.member_id}
                                className="px-2 py-0.5 rounded bg-[#242424] border border-white/8 text-[11px] font-semibold text-[#E5E5E5] inline-flex items-center gap-1"
                              >
                                <span aria-hidden="true">{m.emoji}</span>
                                <span>{m.name_ko}</span>
                              </span>
                            ))}
                          </div>
                        </div>

                        <div className="relative z-10 pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-[#B3B3B3] tabular-nums">
                            <span className="inline-flex items-center gap-1">
                              <Users className="w-3.5 h-3.5 text-[#38BDF8]" />
                              멤버 {g.members.length}인
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <BookOpen className="w-3.5 h-3.5 text-[#F5C518]" />
                              사전 {g.glossary_count}개
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Layers className="w-3.5 h-3.5 text-[#46D369]" />
                              아카이브 {archiveCount.toLocaleString()}편
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              data-testid={`hub-enter-network-${g.group_id}`}
                              onClick={() => onEnterGroup(g.group_id, 'network')}
                              className="min-h-[38px] px-3 rounded-[5px] bg-[#262626] hover:bg-[#343434] border border-white/12 text-[#F5F2EB] text-[12px] font-bold cursor-pointer whitespace-nowrap"
                            >
                              멤버·관계망
                            </button>
                            <button
                              type="button"
                              data-testid={`hub-enter-group-${g.group_id}`}
                              onClick={() => onEnterGroup(g.group_id, 'home')}
                              style={{ backgroundColor: accent }}
                              className="min-h-[38px] px-4 rounded-[5px] hover:opacity-90 text-[#141414] text-[12.5px] font-black inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-md"
                            >
                              <span>{g.short_title} 전용관 입장</span>
                              <ArrowRight className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Section 2: 5-Agency · 27-Group Dedicated Room Directory */}
            <section data-testid="hub-directory" className="space-y-5">
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-3 pb-3 border-b border-white/10">
                <div className="space-y-1">
                  <p className="text-[11px] font-extrabold tracking-[0.14em] uppercase text-[#808080]">
                    5 AGENCIES · 27 DEDICATED FANDOM ROOMS · {totalEras} ERAS
                  </p>
                  <h2 className="text-[19px] sm:text-[23px] font-black text-[#F5F2EB]">
                    5대 기획사 · 27개 그룹 전용관 선택
                  </h2>
                </div>

                {/* Agency + Generation Filters */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="agency-pill-all"
                    aria-pressed={agencyFilter === 'all'}
                    onClick={() => setAgencyFilter('all')}
                    className={`min-h-[32px] px-3 rounded-full text-[12px] font-extrabold border cursor-pointer whitespace-nowrap ${
                      agencyFilter === 'all'
                        ? 'bg-[#E50914] border-[#E50914] text-white'
                        : 'bg-[#181818] border-white/12 text-[#B3B3B3] hover:text-white'
                    }`}
                  >
                    전체 (27)
                  </button>
                  {ORDERED_AGENCY_IDS.map((aId) => {
                    const meta = resolveAgencyMeta(aId, relationships);
                    const count = getGroupIdsInAgency(aId, groups, relationships).length;
                    const active = agencyFilter === aId;
                    return (
                      <button
                        key={aId}
                        type="button"
                        data-testid={`agency-pill-${aId}`}
                        aria-pressed={active}
                        onClick={() => setAgencyFilter(aId)}
                        style={
                          active
                            ? { borderColor: meta.accent_color, backgroundColor: '#242424' }
                            : undefined
                        }
                        className={`min-h-[32px] px-3 rounded-full text-[12px] font-bold border inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                          active
                            ? 'text-white'
                            : 'bg-[#181818] border-white/12 text-[#B3B3B3] hover:text-white'
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: meta.accent_color }}
                        />
                        <span>{meta.short_title}</span>
                        <span className="text-[10.5px] opacity-75 tabular-nums">({count})</span>
                      </button>
                    );
                  })}

                  <span aria-hidden="true" className="h-4 w-px bg-white/12 mx-0.5 hidden sm:inline-block" />

                  <button
                    type="button"
                    aria-pressed={generationFilter === 'all'}
                    onClick={() => setGenerationFilter('all')}
                    className={`min-h-[30px] px-2.5 rounded-full text-[11.5px] font-bold border cursor-pointer ${
                      generationFilter === 'all'
                        ? 'bg-[#F5F2EB] border-[#F5F2EB] text-[#141414]'
                        : 'bg-[#181818] border-white/10 text-[#999] hover:text-white'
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
                        style={
                          active
                            ? { borderColor: gm.color, backgroundColor: '#232323', color: gm.color }
                            : undefined
                        }
                        className={`min-h-[30px] px-2.5 rounded-full text-[11.5px] font-bold border cursor-pointer ${
                          active
                            ? 'font-extrabold'
                            : 'bg-[#181818] border-white/10 text-[#999] hover:text-white'
                        }`}
                      >
                        {gm.shortKo}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-6">
                {agencySections.map((sec) => (
                  <div
                    key={sec.agencyId}
                    data-testid={`agency-section-${sec.agencyId}`}
                    className="space-y-2.5"
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: sec.meta.accent_color }}
                        />
                        <h3 className="text-[14.5px] font-black text-[#F5F2EB]">
                          {sec.meta.title_ko}
                        </h3>
                        <span className="text-[11.5px] text-[#808080] tabular-nums">
                          {sec.groups.length}그룹
                        </span>
                      </div>
                      <p className="text-[12px] text-[#9A9A9A] line-clamp-1 break-keep">
                        {sec.meta.meaning_ko}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                      {sec.groups.map((g) => {
                        const fb = GROUP_FALLBACK_META[g.group_id];
                        const accent = g.accent_color || fb.accentColor;
                        const genMeta = GENERATION_META[g.generation] ?? GENERATION_META['4th'];
                        const isFlagship = FLAGSHIP_GROUP_IDS.has(g.group_id);
                        const isAnchor = g.is_anchor || ANCHOR_GROUP_IDS.has(g.group_id);
                        const isPinned = pinnedSet.has(g.group_id);
                        const archiveCnt = g.archive_video_count ?? g.video_count;

                        return (
                          <div
                            key={g.group_id}
                            data-testid={`group-hub-tile-${g.group_id}`}
                            style={isFlagship ? { borderColor: `${accent}55` } : undefined}
                            className="group relative rounded-[8px] bg-[#181818] hover:bg-[#202020] border border-white/10 hover:border-white/25 p-4 flex flex-col justify-between gap-3 transition-all"
                          >
                            <div className="space-y-2.5">
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className="text-[10.5px] font-extrabold tabular-nums"
                                  style={{ color: genMeta.color }}
                                >
                                  {genMeta.shortKo} · {g.debut_date.slice(0, 4)}
                                </span>
                                <div className="flex items-center gap-1.5">
                                  {isFlagship ? (
                                    <span className="px-1.5 py-0.5 rounded-[3px] bg-[#E50914] text-white text-[9.5px] font-black leading-none">
                                      ★ 입덕 최애
                                    </span>
                                  ) : isAnchor ? (
                                    <span className="px-1.5 py-0.5 rounded-[3px] bg-[#F5C518]/16 border border-[#F5C518]/35 text-[#F5C518] text-[9.5px] font-extrabold leading-none">
                                      ★ 대표
                                    </span>
                                  ) : null}
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onTogglePinGroup(g.group_id);
                                    }}
                                    aria-label={
                                      isPinned
                                        ? `${g.short_title} 최애관 고정 해제`
                                        : `${g.short_title} 최애관에 고정`
                                    }
                                    title={isPinned ? '최애관 고정됨' : '최애관 상단 고정'}
                                    className={`w-6 h-6 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                                      isPinned
                                        ? 'text-[#F5C518] bg-[#F5C518]/15'
                                        : 'text-[#666] hover:text-[#F5C518] hover:bg-white/10'
                                    }`}
                                  >
                                    <Star
                                      className={`w-3.5 h-3.5 ${isPinned ? 'fill-current' : ''}`}
                                    />
                                  </button>
                                </div>
                              </div>

                              <button
                                type="button"
                                onClick={() => onEnterGroup(g.group_id, 'home')}
                                className="w-full text-left space-y-2 focus:outline-none cursor-pointer"
                              >
                                <div className="h-9 flex items-center justify-start">
                                  <GroupLogoImg
                                    groupId={g.group_id}
                                    height={30}
                                    className="max-w-[140px] max-h-8 w-auto object-contain"
                                  />
                                </div>
                                <div>
                                  <p className="text-[15.5px] font-black text-[#F5F2EB] group-hover:text-white leading-snug">
                                    {g.short_title}{' '}
                                    <span className="text-[11.5px] font-medium text-[#808080]">
                                      · {g.fandom_name.split('(')[0].trim()}
                                    </span>
                                  </p>
                                  <p className="text-[11.5px] text-[#9A9A9A] line-clamp-1 mt-0.5">
                                    {g.members.map((m) => m.name_ko).join(' · ')}
                                  </p>
                                </div>
                              </button>
                            </div>

                            <div className="pt-2.5 border-t border-white/8 flex items-center justify-between gap-2 text-[11px] tabular-nums">
                              <span className="text-[#8A8A8A]">
                                활동기 {g.era_count} · 사전 {g.glossary_count} ·{' '}
                                <strong className="text-[#D2D2D2]">
                                  {archiveCnt.toLocaleString()}편
                                </strong>
                              </span>
                              <button
                                type="button"
                                data-testid={`enter-room-btn-${g.group_id}`}
                                onClick={() => onEnterGroup(g.group_id, 'home')}
                                className="px-2.5 py-1 rounded-[4px] bg-white/8 group-hover:bg-[#F5F2EB] text-[#F5F2EB] group-hover:text-[#141414] font-extrabold inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                              >
                                <span>입장</span>
                                <ArrowRight className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </>
        ) : (
          /* Hub-Level Macro K-Pop Lineage & 18-Year Ecosystem Atlas */
          <section data-testid="hub-macro-atlas" className="space-y-10">
            <div className="space-y-2 pb-4 border-b border-white/10">
              <p className="text-[11px] font-extrabold tracking-[0.16em] uppercase text-[#F5C518]">
                MACRO K-POP ECOSYSTEM · 2008–2026 · 69 LINEAGE LINKS
              </p>
              <h1 className="text-2xl sm:text-3xl font-black text-[#F5F2EB]">
                5대 기획사 · 27그룹 전체 계보 &amp; 세대 연대기
              </h1>
              <p className="text-[13.5px] text-[#B3B3B3] max-w-[780px] leading-relaxed break-keep">
                개별 그룹 전용관과 분리된 거시 세계관 지도입니다. 아이즈원→아이브 직계 계보, 스타쉽·하이브·SM·JYP·YG 소속사 계보, 5세대 동시대 연결을 살피고 원하는 그룹을 눌러 전용관으로 바로 입장하세요.
              </p>
            </div>

            <UniverseLineagePanel
              groups={groups}
              relationships={relationships}
              loadedGroup={null}
              activeAgency="all"
              onOpenDetail={onOpenDetail}
              onSelectGroup={(gid) => onEnterGroup(gid, 'home')}
            />

            <div className="pt-8 border-t border-white/10">
              <GenerationChroniclePanel
                hub={hub}
                groups={groups}
                loadedGroup={null}
                activeAgency="all"
                relationships={relationships}
                onSelectYearFilter={(gid) => onEnterGroup(gid, 'course')}
              />
            </div>

            <div className="pt-8 border-t border-white/10">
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

      <footer className="border-t border-white/10 py-6 px-3 sm:px-6 lg:px-10 text-[12px] text-[#808080] max-w-[1440px] w-full mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>
            아이돌플릭스 허브 · 5대 기획사 27개 독립 그룹 전용관 · 공식 아카이브{' '}
            {totalArchiveVideos.toLocaleString()}편 · 덕질 사전 {totalGlossary.toLocaleString()}개
          </span>
          <span>그룹 전용관 URL(#/group/그룹명)을 북마크하거나 공유해 바로 입장할 수 있습니다.</span>
        </div>
      </footer>
    </div>
  );
}

export default IdolHubPortal;
