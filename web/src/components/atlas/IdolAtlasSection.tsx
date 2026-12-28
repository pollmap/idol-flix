import { useEffect, useState } from 'react';
import type {
  ActiveAgencyFilter,
  GroupBundle,
  GroupId,
  GroupMeta,
  HubIndex,
  RelationshipCatalog,
  YouTubeUrlMode,
} from '../../types/idol';
import {
  AGENCY_META,
  GROUP_FALLBACK_META,
  ORDERED_AGENCY_IDS,
  getGroupIdsInAgency,
  resolveAgencyMeta,
} from '../../lib/formatters';
import { getCachedTier1Sync } from '../../lib/idolDataLoader';
import {
  CHRONICLE_END_YEAR,
  CHRONICLE_START_YEAR,
  GenerationChroniclePanel,
} from './GenerationChroniclePanel';
import { GroupDnaRadarPanel } from './GroupDnaRadarPanel';
import { UniverseLineagePanel } from './UniverseLineagePanel';
import { ExplorerStillSheetPanel } from './ExplorerStillSheetPanel';
import type { DetailTarget } from '../DetailModal';

export interface IdolAtlasSectionProps {
  hub: HubIndex;
  groups: GroupMeta[];
  relationships?: RelationshipCatalog | null;
  loadedGroup: GroupBundle | null;
  activeAgency?: ActiveAgencyFilter;
  urlMode: YouTubeUrlMode;
  onOpenDetail: (target: DetailTarget) => void;
  onSelectYearFilter?: (groupId: GroupId, year: number) => void;
  onSelectGroup?: (groupId: GroupId) => void;
}

const CHAPTER_NAV_ITEMS = [
  { id: 'atlas-sec-chronicle', num: '01', label: '18년 K-Pop 세대 연대기 (2008–2026)' },
  { id: 'atlas-sec-radar', num: '02', label: '그룹별 덕질 DNA 8축 레이더' },
  { id: 'atlas-sec-lineage', num: '03', label: '기획사 · 세대 · 멤버 계보 관계도' },
  { id: 'atlas-sec-explorer', num: '04', label: '4차원 K-Pop 탐색기 · 35mm 스틸' },
] as const;

export function IdolAtlasSection({
  hub,
  groups,
  relationships,
  loadedGroup,
  activeAgency = 'all',
  urlMode,
  onOpenDetail,
  onSelectYearFilter,
  onSelectGroup,
}: IdolAtlasSectionProps) {
  const [activeChapterId, setActiveChapterId] = useState<string>('atlas-sec-chronicle');

  const resolvedRelationships: RelationshipCatalog =
    relationships ??
    getCachedTier1Sync()?.relationships ?? {
      generated_at: '',
      agencies: ORDERED_AGENCY_IDS.map((id) => AGENCY_META[id]),
      relationships: [],
    };

  useEffect(() => {
    if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') {
      return;
    }

    const targets = CHAPTER_NAV_ITEMS.map((item) => document.getElementById(item.id)).filter(
      (el): el is HTMLElement => Boolean(el)
    );
    if (targets.length === 0) return;

    const visibleRatios = new Map<string, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visibleRatios.set(entry.target.id, entry.intersectionRatio);
          else visibleRatios.delete(entry.target.id);
        }
        if (visibleRatios.size > 0) {
          let bestId = '';
          let bestRatio = -1;
          for (const item of CHAPTER_NAV_ITEMS) {
            const ratio = visibleRatios.get(item.id);
            if (ratio !== undefined && ratio > bestRatio) {
              bestRatio = ratio;
              bestId = item.id;
            }
          }
          if (bestId) setActiveChapterId(bestId);
        }
      },
      {
        rootMargin: '-18% 0px -55% 0px',
        threshold: [0.05, 0.25, 0.5],
      }
    );

    for (const el of targets) observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const scopedGroups =
    !loadedGroup && activeAgency !== 'all'
      ? groups.filter((g) =>
          getGroupIdsInAgency(activeAgency, groups, resolvedRelationships).includes(g.group_id)
        )
      : groups;

  const totalVideos = loadedGroup
    ? loadedGroup.catalog.videos.length
    : scopedGroups.reduce((sum, g) => sum + g.video_count, 0);
  const totalEras = loadedGroup
    ? loadedGroup.eras.length
    : scopedGroups.reduce((sum, g) => sum + g.era_count, 0);
  const totalGlossary = loadedGroup
    ? loadedGroup.glossary.length
    : scopedGroups.reduce((sum, g) => sum + g.glossary_count, 0);

  const groupMeta = loadedGroup
    ? groups.find((g) => g.group_id === loadedGroup.group_id) ?? loadedGroup.meta
    : undefined;
  const fallbackMeta = loadedGroup ? GROUP_FALLBACK_META[loadedGroup.group_id] : undefined;
  const agencyMeta =
    !loadedGroup && activeAgency !== 'all'
      ? resolveAgencyMeta(activeAgency, resolvedRelationships)
      : null;

  const handleJump = (sectionId: string) => {
    setActiveChapterId(sectionId);
    const el = document.getElementById(sectionId);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <section
      aria-label="아이돌플릭스 K-Pop 아틀라스 2008–2026"
      data-testid="idol-atlas-section"
      className="scroll-mt-16 md:scroll-mt-20 border-t border-[rgba(245,242,235,0.12)] bg-[#141414] mt-4"
    >
      <div className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-10 pt-8 sm:pt-10 pb-6">
        <header className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-2 max-w-[780px]">
            <p className="text-[11px] font-bold tracking-[0.18em] uppercase text-[#E50914] tabular-nums">
              {loadedGroup
                ? `${groupMeta?.short_title ?? fallbackMeta?.shortTitle} ATLAS · ${groupMeta?.years_label ?? fallbackMeta?.yearsLabel}`
                : agencyMeta
                  ? `${agencyMeta.short_title} UNIVERSE ATLAS · ${CHRONICLE_START_YEAR}–${CHRONICLE_END_YEAR}`
                  : `IDOLFLIX UNIFIED ATLAS · ${CHRONICLE_START_YEAR}–${CHRONICLE_END_YEAR}`}
            </p>
            <h2 className="text-[22px] sm:text-[28px] lg:text-[32px] font-black text-[#F5F2EB] tracking-tight leading-[1.18] break-keep">
              {loadedGroup
                ? `${groupMeta?.title_ko ?? fallbackMeta?.titleKo} ${totalVideos}편 · ${totalEras}개 활동기 아틀라스`
                : agencyMeta
                  ? `${agencyMeta.title_ko} ${totalVideos.toLocaleString()}편 · ${totalEras.toLocaleString()}개 활동기 아틀라스`
                  : `18년 K-Pop 5대 기획사 27그룹 · ${totalVideos.toLocaleString()}편 입덕 아틀라스`}
            </h2>
            <p className="text-[13.5px] sm:text-[14.5px] text-[#B3B3B3] leading-relaxed break-keep">
              {loadedGroup
                ? '활동 연대기와 8축 덕질 DNA 레이더, 기획사·세대 계보 관계도, 4차원 탐색기와 35mm 스틸 시트를 한 화면에서 살핍니다.'
                : agencyMeta
                  ? `${agencyMeta.meaning_ko} ${agencyMeta.core_dna}`
                  : '2008년 샤이니부터 2025–2026년 키키·아일릿·하츠투하츠까지 27개 그룹의 연대기, 8축 콘텐츠 DNA, 계보 관계, 35mm 스틸을 펼칩니다.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[12px] text-[#808080] tabular-nums shrink-0">
            <div>
              <span className="block text-[10px] uppercase tracking-[0.12em]">수집 영상</span>
              <strong className="text-[18px] font-black text-[#F5F2EB]">
                {totalVideos.toLocaleString()}편
              </strong>
            </div>
            <div>
              <span className="block text-[10px] uppercase tracking-[0.12em]">활동 시기</span>
              <strong className="text-[18px] font-black text-[#F5F2EB]">
                {totalEras.toLocaleString()}개
              </strong>
            </div>
            <div>
              <span className="block text-[10px] uppercase tracking-[0.12em]">덕질 사전</span>
              <strong className="text-[18px] font-black text-[#46D369]">
                {totalGlossary.toLocaleString()}개
              </strong>
            </div>
          </div>
        </header>
      </div>

      <nav
        aria-label="아틀라스 장 이동"
        className="md:sticky md:top-16 z-20 bg-[#141414]/95 backdrop-blur-sm border-t border-b border-[rgba(245,242,235,0.10)]"
      >
        <div className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-10">
          <div className="flex items-center gap-1 sm:gap-2 overflow-x-auto no-scrollbar py-2">
            {CHAPTER_NAV_ITEMS.map((item) => {
              const isActive = activeChapterId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleJump(item.id)}
                  className={`shrink-0 px-3 py-1.5 rounded-[3px] text-[12px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                    isActive
                      ? 'bg-[#F5F2EB] text-[#141414]'
                      : 'text-[#B3B3B3] hover:text-[#F5F2EB] hover:bg-[#1C1C1C]'
                  }`}
                >
                  <span className={isActive ? 'text-[#E50914]' : 'text-[#808080]'}>
                    {item.num}
                  </span>
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </nav>

      <div className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-10">
        <div id="atlas-sec-chronicle" className="scroll-mt-20 md:scroll-mt-32 py-8 sm:py-10">
          <GenerationChroniclePanel
            hub={hub}
            groups={groups}
            loadedGroup={loadedGroup}
            activeAgency={activeAgency}
            relationships={resolvedRelationships}
            onSelectYearFilter={onSelectYearFilter}
          />
        </div>

        <div
          id="atlas-sec-radar"
          className="scroll-mt-20 md:scroll-mt-32 py-8 sm:py-10 border-t border-[rgba(245,242,235,0.10)]"
        >
          <GroupDnaRadarPanel
            hub={hub}
            groups={groups}
            loadedGroup={loadedGroup}
            activeAgency={activeAgency}
            relationships={resolvedRelationships}
            urlMode={urlMode}
            onOpenDetail={onOpenDetail}
          />
        </div>

        <div
          id="atlas-sec-lineage"
          className="scroll-mt-20 md:scroll-mt-32 py-8 sm:py-10 border-t border-[rgba(245,242,235,0.10)]"
        >
          <UniverseLineagePanel
            groups={groups}
            relationships={resolvedRelationships}
            loadedGroup={loadedGroup}
            activeAgency={activeAgency}
            onOpenDetail={onOpenDetail}
            onSelectGroup={onSelectGroup}
          />
        </div>

        <div
          id="atlas-sec-explorer"
          className="scroll-mt-20 md:scroll-mt-32 py-8 sm:py-10 border-t border-[rgba(245,242,235,0.10)]"
        >
          <ExplorerStillSheetPanel
            hub={hub}
            groups={groups}
            loadedGroup={loadedGroup}
            activeAgency={activeAgency}
            relationships={resolvedRelationships}
            urlMode={urlMode}
            onOpenDetail={onOpenDetail}
          />
        </div>

        <footer className="py-5 border-t border-[rgba(245,242,235,0.10)] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#808080]">
          <span>
            자료: 각 그룹·소속사 공식 YouTube 채널 &amp; 방송사 공식 음악·퍼포먼스 채널 (STUDIO CHOOM · 딩고 뮤직 · it&apos;s Live · KBS Kpop · SBSKPOP · M2 · 채널십오야 · 뜬뜬)
          </span>
          <span className="tabular-nums">2008 – 2026</span>
        </footer>
      </div>
    </section>
  );
}

export default IdolAtlasSection;
