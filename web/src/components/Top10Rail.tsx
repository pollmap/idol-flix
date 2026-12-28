import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Play } from 'lucide-react';
import type {
  ActiveAgencyFilter,
  ActiveGroupFilter,
  GroupArchive,
  GroupBundle,
  GroupId,
  GroupMeta,
  HubIndex,
  RankedTop10Item,
  RelationshipCatalog,
  YouTubeLinkPlan,
  YouTubeUrlMode,
} from '../types/idol';
import { formatDurationKo, resolveGroupShortTitle } from '../lib/formatters';
import {
  computeTop10Ranking,
  type Top10Mode,
  type Top10Scope,
} from '../lib/top10Engine';
import { GroupBadgePill, ShortsChallengeBadge } from './BrandAssets';
import { ThumbnailImage } from './ThumbnailImage';
import { normalizeVideoItem, type CinemaVideoItem } from './VideoCard';
import type { DetailTarget } from './DetailModal';

export interface Top10RailProps {
  title: string;
  items?: CinemaVideoItem[];
  hub?: HubIndex | null;
  relationships?: RelationshipCatalog | null;
  activeGroup?: ActiveGroupFilter;
  activeAgency?: ActiveAgencyFilter;
  loadedGroups: Partial<Record<GroupId, GroupBundle>>;
  groupArchive?: GroupArchive | null;
  groups: GroupMeta[];
  urlMode: YouTubeUrlMode;
  onOpenDetail: (target: DetailTarget) => void;
  onOpenQueueSheet?: (plan: YouTubeLinkPlan, title: string) => void;
  hideGroupBadge?: boolean;
}

export function Top10Rail({
  title,
  items,
  hub,
  relationships = null,
  activeGroup = 'all',
  activeAgency = 'all',
  loadedGroups,
  groupArchive = null,
  groups,
  urlMode,
  onOpenDetail,
  hideGroupBadge = false,
}: Top10RailProps) {
  const railRef = useRef<HTMLDivElement | null>(null);
  const [mode, setMode] = useState<Top10Mode>('daily');

  const scope: Top10Scope = useMemo(() => {
    if (activeGroup !== 'all') return { kind: 'group', groupId: activeGroup };
    if (activeAgency !== 'all') return { kind: 'agency', agencyId: activeAgency };
    return { kind: 'all' };
  }, [activeAgency, activeGroup]);

  const rankedItems: RankedTop10Item[] = useMemo(() => {
    if (hub) {
      return computeTop10Ranking({
        hub,
        loadedGroups,
        groupArchive,
        groups,
        relationships,
        mode,
        scope,
      });
    }
    return (items ?? []).slice(0, 10).map((unit, idx) => ({
      unit: unit as RankedTop10Item['unit'],
      rank: idx + 1,
      score: 100 - idx,
      rank_reason_ko:
        mode === 'daily' ? '오늘 추천' : '대표작',
    }));
  }, [groupArchive, groups, hub, items, loadedGroups, mode, relationships, scope]);

  const [scrollState, setScrollState] = useState({
    canScrollLeft: false,
    canScrollRight: false,
    activePage: 0,
    totalPages: 1,
  });

  const updateScrollState = useCallback(() => {
    const el = railRef.current;
    if (!el) return;
    const { scrollLeft, scrollWidth, clientWidth } = el;
    const maxScroll = Math.max(0, scrollWidth - clientWidth);
    const canScrollLeft = scrollLeft > 4;
    const canScrollRight = maxScroll > 4 && scrollLeft < maxScroll - 4;
    const totalPages = clientWidth > 0 ? Math.max(1, Math.ceil(scrollWidth / clientWidth)) : 1;
    const activePage =
      maxScroll > 0
        ? Math.min(totalPages - 1, Math.round((scrollLeft / maxScroll) * (totalPages - 1)))
        : 0;

    setScrollState((prev) =>
      prev.canScrollLeft === canScrollLeft &&
      prev.canScrollRight === canScrollRight &&
      prev.activePage === activePage &&
      prev.totalPages === totalPages
        ? prev
        : { canScrollLeft, canScrollRight, activePage, totalPages }
    );
  }, []);

  useEffect(() => {
    const el = railRef.current;
    if (!el) return;
    updateScrollState();

    el.addEventListener('scroll', updateScrollState, { passive: true });
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(updateScrollState);
      observer.observe(el);
    }
    window.addEventListener('resize', updateScrollState);

    return () => {
      el.removeEventListener('scroll', updateScrollState);
      observer?.disconnect();
      window.removeEventListener('resize', updateScrollState);
    };
  }, [rankedItems.length, updateScrollState]);

  if (rankedItems.length === 0) {
    return null;
  }

  const scrollByAmount = (direction: -1 | 1) => {
    const el = railRef.current;
    if (!el) return;
    const step = Math.max(320, Math.round(el.clientWidth * 0.8));
    el.scrollBy({ left: direction * step, behavior: 'smooth' });
  };

  return (
    <section
      aria-label={title}
      data-testid="top10-rail"
      className="relative z-10 space-y-2 min-w-0"
    >
      <div className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-10 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            style={{ backgroundColor: 'var(--group-accent, #E50914)' }}
            className="inline-flex items-center px-1.5 py-0.5 rounded-[2px] text-white text-[10px] font-black tracking-wider leading-none shrink-0"
          >
            TOP 10
          </span>
          <h2 className="text-base sm:text-xl font-bold text-white tracking-tight truncate">
            {title}
          </h2>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div
            role="group"
            aria-label="TOP 10 정렬 기준"
            className="inline-flex items-center rounded-[4px] bg-[#181818] border border-white/12 p-0.5"
          >
            <button
              type="button"
              data-testid="top10-mode-daily"
              aria-pressed={mode === 'daily'}
              onClick={() => setMode('daily')}
              style={mode === 'daily' ? { backgroundColor: 'var(--group-accent, #E50914)' } : undefined}
              className={`px-2.5 py-1 rounded-[3px] text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'daily'
                  ? 'text-white'
                  : 'text-[#B3B3B3] hover:text-white'
              }`}
            >
              오늘 TOP 10
            </button>
            <button
              type="button"
              data-testid="top10-mode-all_time"
              aria-pressed={mode === 'all_time'}
              onClick={() => setMode('all_time')}
              className={`px-2.5 py-1 rounded-[3px] text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'all_time'
                  ? 'bg-[#F5F2EB] text-[#141414]'
                  : 'text-[#B3B3B3] hover:text-white'
              }`}
            >
              역대 TOP 10
            </button>
          </div>

          {scrollState.totalPages > 1 && (
            <div aria-hidden="true" className="hidden md:flex items-center gap-1 shrink-0">
              {Array.from({ length: Math.min(scrollState.totalPages, 6) }).map((_, idx) => (
                <span
                  key={idx}
                  className={`h-[2px] w-3 rounded-full transition-colors ${
                    idx === scrollState.activePage ? 'bg-[#E5E5E5]' : 'bg-[#4D4D4D]'
                  }`}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="nf-rail-group relative max-w-[1440px] mx-auto">
        {scrollState.canScrollLeft && (
          <button
            type="button"
            onClick={() => scrollByAmount(-1)}
            aria-label={`${title} 왼쪽으로 스크롤`}
            className="nf-rail-arrow hidden md:flex items-center justify-center absolute left-1 top-5 bottom-10 w-10 z-20 rounded-[4px] bg-black/75 hover:bg-black/95 text-white cursor-pointer"
          >
            <ChevronLeft className="w-6 h-6" />
          </button>
        )}

        <div
          ref={railRef}
          data-scroll-rail="true"
          className="w-full max-w-full overflow-x-auto no-scrollbar snap-x snap-mandatory flex items-start gap-4 sm:gap-6 px-3 sm:px-6 lg:px-10 py-5 -my-3"
        >
          {rankedItems.map((entry) => {
            const { unit, rank, rank_reason_ko } = entry;
            const norm = normalizeVideoItem(unit, urlMode);
            const groupShort = resolveGroupShortTitle(norm.groupId, groups);
            const durLabel = formatDurationKo(norm.durationSec);
            const detailTarget: DetailTarget = {
              groupId: norm.groupId,
              videoId: norm.videoId,
              previewTitle: norm.titleKo,
            };

            return (
              <article
                key={`${norm.groupId}-${norm.videoId}`}
                data-testid={`top10-item-${rank}`}
                className="group nf-card-zoom shrink-0 snap-start flex flex-col items-end relative"
              >
                <div className="flex items-end">
                  <div
                    aria-hidden="true"
                    data-testid={`top10-rank-${rank}`}
                    className={`${
                      rank >= 10 ? 'w-[96px] sm:w-[120px]' : 'w-[64px] sm:w-[82px]'
                    } h-[84px] sm:h-[106px] shrink-0 -mr-3.5 sm:-mr-4 z-0 select-none pointer-events-none flex items-end justify-end`}
                  >
                    <svg
                      viewBox={rank >= 10 ? '0 0 112 100' : '0 0 76 100'}
                      preserveAspectRatio="xMaxYMax meet"
                      className="w-full h-full overflow-visible"
                    >
                      <text
                        x={rank >= 10 ? '108' : '70'}
                        y="93"
                        textAnchor="end"
                        fill="#141414"
                        stroke="#7A766E"
                        strokeWidth="2.5"
                        vectorEffect="non-scaling-stroke"
                        strokeLinejoin="round"
                        letterSpacing={rank >= 10 ? '-5' : '0'}
                        style={{
                          fontSize: '92px',
                          fontWeight: 900,
                          fontFamily:
                            '"Pretendard Variable", "Pretendard", "Netflix Sans", sans-serif',
                        }}
                      >
                        {rank}
                      </text>
                    </svg>
                  </div>

                  {/* Single 16:9 thumbnail per TOP 10 card */}
                  <div className="w-[155px] sm:w-[195px] shrink-0 relative z-10">
                    <div className="relative aspect-video w-full rounded-[4px] overflow-hidden bg-[#181818] shadow-[0_6px_18px_rgba(0,0,0,0.65)]">
                      <button
                        type="button"
                        onClick={() => onOpenDetail(detailTarget)}
                        aria-label={`TOP ${rank} ${norm.titleKo} 상세 보기`}
                        className="w-full h-full block text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F5F2EB]/70 cursor-pointer"
                      >
                        <ThumbnailImage
                          thumbnailUrl={norm.thumbnailUrl}
                          hqThumbnailUrl={norm.hqThumbnailUrl}
                          videoId={norm.videoId}
                          alt={`${norm.titleKo} 썸네일`}
                          badge={`TOP ${rank}`}
                          placeholderTitle={norm.titleKo}
                          placeholderSubtitle={norm.yearLabel}
                          groupId={norm.groupId}
                          category={norm.category}
                          className="rounded-none"
                        />
                      </button>

                      {!hideGroupBadge && (
                        <div className="pointer-events-none absolute top-1.5 left-1.5 flex items-center gap-1">
                          <GroupBadgePill groupId={norm.groupId} label={groupShort} size="sm" onMedia />
                        </div>
                      )}

                      {norm.category === 'shorts_challenge' && (
                        <div className="pointer-events-none absolute bottom-1.5 left-1.5">
                          <ShortsChallengeBadge onMedia />
                        </div>
                      )}

                      {norm.plan.isAvailable && norm.plan.primaryUrl && (
                        <div className="absolute bottom-1.5 right-1.5 z-10">
                          <a
                            href={norm.plan.primaryUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            data-testid={`top10-play-${rank}`}
                            aria-label={`${norm.titleKo} YouTube 재생`}
                            className="w-7 h-7 rounded-full bg-white/95 hover:bg-white text-[#141414] flex items-center justify-center shadow-md transition-transform active:scale-95"
                          >
                            <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                          </a>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onOpenDetail(detailTarget)}
                  className="w-[155px] sm:w-[195px] text-left mt-1.5 focus:outline-none cursor-pointer space-y-0.5"
                >
                  <p className="text-[12px] sm:text-[13px] font-bold text-[#E5E5E5] group-hover:text-white line-clamp-1 transition-colors">
                    {norm.titleKo}
                  </p>
                  <p className="text-[10.5px] text-[#808080] tabular-nums line-clamp-1">
                    {[hideGroupBadge ? '' : groupShort, norm.yearLabel, durLabel].filter(Boolean).join(' · ')}
                  </p>
                  <p
                    data-testid={`top10-reason-${rank}`}
                    className="text-[10px] font-semibold text-[#B3B3B3] line-clamp-1"
                  >
                    {rank_reason_ko}
                  </p>
                </button>
              </article>
            );
          })}
        </div>

        {scrollState.canScrollRight && (
          <button
            type="button"
            onClick={() => scrollByAmount(1)}
            aria-label={`${title} 오른쪽으로 스크롤`}
            className="nf-rail-arrow hidden md:flex items-center justify-center absolute right-1 top-5 bottom-10 w-10 z-20 rounded-[4px] bg-black/75 hover:bg-black/95 text-white cursor-pointer"
          >
            <ChevronRight className="w-6 h-6" />
          </button>
        )}
      </div>
    </section>
  );
}

export default Top10Rail;
