import { useMemo, useState } from 'react';
import {
  ArrowRight,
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
import { GroupLogoImg, IdolFlixLogo } from './BrandAssets';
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

  const posterByGroup = useMemo(() => {
    const map = new Map<GroupId, ReturnType<typeof resolveGroupPosterStill>>();
    for (const g of groups) {
      map.set(g.group_id, resolveGroupPosterStill(g.group_id, hub));
    }
    return map;
  }, [groups, hub]);

  const pinnedMetaList = useMemo(
    () =>
      pinnedGroups
        .map((gid) => groupMap.get(gid))
        .filter((g): g is GroupMeta => Boolean(g)),
    [groupMap, pinnedGroups]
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
    <div data-testid="idol-hub-portal" className="min-h-screen bg-[#0B0B0D] text-[#F5F2EB] flex flex-col">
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
              aria-label="아이돌플릭스 허브 홈"
              className="flex items-center shrink-0 focus:outline-none cursor-pointer"
            >
              <IdolFlixLogo
                height={38}
                className="h-7 min-[360px]:h-8 sm:h-9 lg:h-10 w-auto max-w-[132px] min-[360px]:max-w-[158px] sm:max-w-[200px] lg:max-w-[230px] object-contain"
              />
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
                27개 전용관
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
              aria-label="전체 27그룹 검색 (Ctrl+K)"
              className="h-9 px-3 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-[#D8D8DF] hover:text-white text-[12.5px] font-medium flex items-center gap-2 cursor-pointer transition-colors"
            >
              <Search className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">그룹·멤버·용어 찾기</span>
              <kbd className="hidden xl:inline text-[10px] font-mono text-[#8A8A93]">Ctrl+K</kbd>
            </button>

            <button
              type="button"
              data-testid="open-youtube-guide-btn"
              onClick={onOpenYouTubeGuide}
              aria-label="YouTube 재생 안내 열기"
              className="h-9 px-3 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-[#D8D8DF] hover:text-white text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">
                {urlMode === 'android_intent' ? 'Intent' : '재생 안내'}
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
            27개 전용관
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

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-8 lg:px-12 py-8 sm:py-10 space-y-12">
        {hubTab === 'gate' ? (
          <>
            {/* Editorial Title Line — Quiet, Confident, Zero SaaS Box */}
            <section className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-white/[0.08]">
              <div className="space-y-2 max-w-[680px]">
                <h1 className="text-[28px] sm:text-[38px] lg:text-[42px] font-black text-white tracking-tight leading-[1.12] break-keep">
                  어느 그룹관으로 들어가 볼까요
                </h1>
                <p className="text-[14px] sm:text-[15.5px] text-[#A2A2AB] leading-relaxed break-keep">
                  원하는 아이돌 전용관에 입장하면 그 그룹의 4단계 입덕 맛보기, 멤버 케미 관계도, 활동기 스토리, 팬덤 사전, 맞춤 추천만 조용히 집중해서 탐색할 수 있습니다.
                </p>
              </div>
              <p className="text-[12.5px] text-[#7A7A84] tabular-nums shrink-0">
                5대 기획사 · 27개 독립 전용관 · 공식 아카이브 25,708편
              </p>
            </section>

            {/* Section 1: Pinned Favorite Full-Bleed Photographic Poster Doors */}
            {pinnedMetaList.length > 0 && (
              <section data-testid="hub-pinned-rooms" className="space-y-4">
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className="text-[16px] sm:text-[18px] font-extrabold text-white tracking-tight">
                    바로 들어가는 최애 전용관
                  </h2>
                  <span className="text-[12px] text-[#7A7A84]">
                    아래 포스터에서 별표로 원하는 그룹관을 상단에 고정할 수 있습니다
                  </span>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  {pinnedMetaList.map((g) => {
                    const poster = posterByGroup.get(g.group_id);
                    const agencyMeta = resolveAgencyMeta(g.agency_id, relationships);
                    const genMeta = GENERATION_META[g.generation] ?? GENERATION_META['5th'];
                    const accent = g.accent_color || '#E50914';

                    return (
                      <article
                        key={`pin-${g.group_id}`}
                        data-testid={`hub-pinned-card-${g.group_id}`}
                        className="group relative aspect-[16/10] sm:aspect-[16/9] rounded-[12px] overflow-hidden bg-[#141416] shadow-[0_20px_50px_rgba(0,0,0,0.55)]"
                      >
                        {poster && (
                          <div className="absolute inset-0 transition-transform duration-500 group-hover:scale-[1.03]">
                            <ThumbnailImage
                              thumbnailUrl={poster.thumbnailUrl}
                              hqThumbnailUrl={poster.hqThumbnailUrl}
                              videoId={poster.videoId}
                              alt={`${g.title_ko} 대표 이미지`}
                              groupId={g.group_id}
                              fillContainer
                            />
                          </div>
                        )}

                        {/* Clean directional vignette: keeps top/right photography vivid */}
                        <div
                          aria-hidden="true"
                          className="absolute inset-0 bg-gradient-to-t from-[#0B0B0D] via-[#0B0B0D]/45 to-black/15"
                        />
                        <div
                          aria-hidden="true"
                          className="absolute inset-0 bg-gradient-to-r from-[#0B0B0D]/80 via-[#0B0B0D]/20 to-transparent"
                        />

                        {/* Pin toggle top-right */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onTogglePinGroup(g.group_id);
                          }}
                          aria-label={`${g.short_title} 최애관 고정 해제`}
                          title="최애관 고정 해제"
                          className="absolute top-3.5 right-3.5 z-20 w-8 h-8 rounded-full bg-black/50 hover:bg-black/75 backdrop-blur-md text-[#F5C518] flex items-center justify-center cursor-pointer transition-colors"
                        >
                          <Star className="w-4 h-4 fill-current" />
                        </button>

                        {/* Clickable Overlay Content */}
                        <button
                          type="button"
                          data-testid={`hub-enter-group-${g.group_id}`}
                          onClick={() => onEnterGroup(g.group_id, 'home')}
                          className="absolute inset-0 z-10 p-5 sm:p-7 flex flex-col justify-end text-left focus:outline-none cursor-pointer"
                        >
                          <div className="space-y-2.5 max-w-[85%]">
                            <div className="h-9 sm:h-11 flex items-center">
                              <GroupLogoImg
                                groupId={g.group_id}
                                height={36}
                                className="max-h-9 sm:max-h-11 w-auto max-w-[180px] object-contain drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]"
                              />
                            </div>

                            <div className="space-y-1">
                              <p className="text-[12px] font-semibold text-[#D6D6DE] tracking-wide">
                                {agencyMeta.short_title} · {genMeta.shortKo} · {g.debut_date.slice(0, 4)} · 팬덤 {g.fandom_name.split('(')[0].trim()}
                              </p>
                              <p className="text-[13.5px] sm:text-[14.5px] text-white/90 line-clamp-2 leading-snug break-keep drop-shadow">
                                {g.summary_ko}
                              </p>
                            </div>

                            <div className="pt-1 flex flex-wrap items-center justify-between gap-3">
                              <span className="text-[12px] text-[#C4C4CC]">
                                {g.members.map((m) => m.name_ko).join(' · ')}
                              </span>
                              <span
                                style={{ backgroundColor: accent }}
                                className="px-4 py-2 rounded-full text-[#0B0B0D] text-[12.5px] font-black inline-flex items-center gap-1.5 shadow-lg transition-transform group-hover:translate-x-0.5"
                              >
                                <span>{g.short_title} 입덕 맛보기</span>
                                <ArrowRight className="w-3.5 h-3.5" />
                              </span>
                            </div>
                          </div>
                        </button>
                      </article>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Section 2: 27-Group Visual Poster Gallery organized by 5 Agencies */}
            <section data-testid="hub-directory" className="space-y-8">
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
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h3 className="text-[17px] sm:text-[19px] font-black text-white tracking-tight">
                        {sec.meta.title_ko}
                      </h3>
                      <p className="text-[12.5px] text-[#8A8A93] break-keep">
                        {sec.meta.meaning_ko}
                      </p>
                    </div>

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
                                aria-label={`${g.title_ko} 전용관 입장`}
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
                                  <span className="text-[11px] font-bold text-white/85 group-hover:text-white inline-flex items-center gap-0.5 shrink-0">
                                    입장
                                    <ArrowRight className="w-3 h-3 transition-transform group-hover:translate-x-0.5" />
                                  </span>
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
                                    ? `${g.short_title} 최애관 고정 해제`
                                    : `${g.short_title} 최애관에 고정`
                                }
                                title={isPinned ? '상단 고정됨' : '최애관 상단 고정'}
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
            </section>
          </>
        ) : (
          /* Macro K-Pop Lineage & 18-Year Ecosystem Map */
          <section data-testid="hub-macro-atlas" className="space-y-12">
            <div className="space-y-2 pb-5 border-b border-white/[0.08]">
              <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
                5대 기획사 · 27그룹 K-Pop 전체 계보 지도
              </h1>
              <p className="text-[14px] text-[#A2A2AB] max-w-[740px] leading-relaxed break-keep">
                아이즈원에서 아이브로 이어지는 직계 계보, 소속사 패밀리, 5세대 동시대 연결을 한눈에 살펴보고 원하는 그룹을 클릭해 전용관으로 이동합니다.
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

      <footer className="border-t border-white/[0.08] py-7 px-4 sm:px-8 lg:px-12 text-[12px] text-[#74747D] max-w-[1440px] w-full mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>아이돌플릭스 · 5대 기획사 27개 아이돌 독립 전용관</span>
          <span>그룹별 주소(#/group/그룹명)를 그대로 공유하거나 북마크할 수 있습니다.</span>
        </div>
      </footer>
    </div>
  );
}

export default IdolHubPortal;
