import { useEffect, useMemo, useState } from 'react';
import { Info, Play } from 'lucide-react';
import type {
  ActiveAgencyFilter,
  GroupBundle,
  GroupId,
  GroupMeta,
  HubIndex,
  HubVideoUnit,
  IdolVideo,
  RelationshipCatalog,
  VideoCategory,
  YouTubeUrlMode,
} from '../../types/idol';
import {
  AGENCY_META,
  AvailabilityBadge,
  GENERATION_META,
  GROUP_AGENCY_BY_ID,
  GROUP_FALLBACK_META,
  ORDERED_GROUP_IDS,
  ORDERED_VIDEO_CATEGORIES,
  VIDEO_CATEGORY_META,
  formatDurationKo,
  getGroupIdsInAgency,
  resolveGroupShortTitle,
} from '../../lib/formatters';
import { buildWatchUrl } from '../../lib/youtubeLink';
import { CategoryBadge, GroupBadgePill, ShortsChallengeBadge } from '../BrandAssets';
import { ThumbnailImage } from '../ThumbnailImage';
import type { DetailTarget } from '../DetailModal';

export interface ExplorerStillSheetPanelProps {
  hub: HubIndex;
  groups: GroupMeta[];
  loadedGroup: GroupBundle | null;
  activeAgency?: ActiveAgencyFilter;
  relationships?: RelationshipCatalog | null;
  urlMode: YouTubeUrlMode;
  onOpenDetail: (target: DetailTarget) => void;
}

type ExplorerColorMode = 'category' | 'agency' | 'generation';
type ExplorerYMetric = 'duration_min' | 'entry_priority';

interface BubbleDatum {
  videoId: string;
  groupId: GroupId;
  titleKo: string;
  dateStr: string;
  year: number;
  xPct: number;
  jitterX: number;
  jitterY: number;
  durationMin: number;
  entryScore: number;
  category: VideoCategory;
  thumbnailUrl?: string | null;
  hqThumbnailUrl?: string | null;
  isRecommended: boolean;
}

const SVG_W = 880;
const SVG_H = 360;
const PAD_L = 56;
const PAD_R = 24;
const PAD_T = 24;
const PAD_B = 40;
const PLOT_W = SVG_W - PAD_L - PAD_R;
const PLOT_H = SVG_H - PAD_T - PAD_B;

const TIMELINE_START_MS = Date.UTC(2008, 0, 1);
const TIMELINE_END_MS = Date.UTC(2027, 0, 1);
const TIMELINE_SPAN_MS = TIMELINE_END_MS - TIMELINE_START_MS;
const YEAR_TICKS = [2008, 2011, 2014, 2017, 2020, 2023, 2026] as const;

function parseDateToXPct(dateStr?: string | null): number {
  if (!dateStr) return 50;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  const ms = m
    ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
    : Date.UTC(Number(dateStr.slice(0, 4)) || 2022, 6, 1);
  const pct = ((ms - TIMELINE_START_MS) / TIMELINE_SPAN_MS) * 100;
  return Number.isFinite(pct) ? Math.max(2, Math.min(98, Math.round(pct * 100) / 100)) : 50;
}

function hashDeterministic(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function ExplorerStillSheetPanel({
  hub,
  groups,
  loadedGroup,
  activeAgency = 'all',
  relationships = null,
  urlMode,
  onOpenDetail,
}: ExplorerStillSheetPanelProps) {
  const [yMetric, setYMetric] = useState<ExplorerYMetric>('duration_min');
  const [colorBy, setColorBy] = useState<ExplorerColorMode>('category');
  const [categoryFilter, setCategoryFilter] = useState<VideoCategory | 'all'>('all');
  const [selectedStillEraId, setSelectedStillEraId] = useState<string>('all');

  useEffect(() => {
    setCategoryFilter('all');
    setSelectedStillEraId('all');
  }, [activeAgency, loadedGroup?.group_id]);

  const allowedGroups = useMemo(() => {
    if (loadedGroup) return new Set([loadedGroup.group_id]);
    if (activeAgency !== 'all') {
      return new Set(getGroupIdsInAgency(activeAgency, groups, relationships));
    }
    return null;
  }, [activeAgency, groups, loadedGroup, relationships]);

  const rawBubbles: BubbleDatum[] = useMemo(() => {
    const sourceItems: Array<HubVideoUnit | IdolVideo> = loadedGroup
      ? loadedGroup.catalog.videos
      : [
          ...(hub.hero_candidates ?? []),
          ...(hub.top10_pool ?? []),
          ...(hub.themed_rails ?? []).flatMap((r) => r.items),
          ...(hub.atlas_overview?.contact_sheet ?? []),
        ];

    const seen = new Set<string>();
    const out: BubbleDatum[] = [];

    for (const item of sourceItems) {
      if (allowedGroups && !allowedGroups.has(item.group_id)) continue;
      const key = `${item.group_id}:${item.video_id}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const dateStr = item.published_at || `${GROUP_FALLBACK_META[item.group_id]?.debutYear ?? '2024'}-06-01`;
      const year = Number(dateStr.slice(0, 4)) || 2024;
      const durMin = Math.max(0.5, Math.min(90, Math.round((item.duration_sec / 60) * 10) / 10));
      const h = hashDeterministic(key);
      const jx = ((h % 19) - 9) * 0.16;
      const jy = (((h >> 5) % 19) - 9) * 0.35;

      out.push({
        videoId: item.video_id,
        groupId: item.group_id,
        titleKo: item.title_ko,
        dateStr,
        year,
        xPct: parseDateToXPct(dateStr),
        jitterX: jx,
        jitterY: jy,
        durationMin: durMin,
        entryScore: (item.is_recommended_entry ? 78 : 44) + (h % 20),
        category: item.category,
        thumbnailUrl: item.thumbnail_url,
        hqThumbnailUrl: item.hq_thumbnail_url,
        isRecommended: item.is_recommended_entry,
      });
    }

    return out.sort((a, b) => a.xPct - b.xPct || a.videoId.localeCompare(b.videoId));
  }, [allowedGroups, hub, loadedGroup]);

  const filteredBubbles = useMemo(
    () =>
      rawBubbles.filter((b) => categoryFilter === 'all' || b.category === categoryFilter),
    [categoryFilter, rawBubbles]
  );

  const [selectedVideoId, setSelectedVideoId] = useState<string>(
    () => filteredBubbles[0]?.videoId ?? ''
  );

  useEffect(() => {
    if (filteredBubbles.some((b) => b.videoId === selectedVideoId)) return;
    if (filteredBubbles[0]) setSelectedVideoId(filteredBubbles[0].videoId);
  }, [filteredBubbles, selectedVideoId]);

  const activeDatum = useMemo(
    () => filteredBubbles.find((b) => b.videoId === selectedVideoId) ?? filteredBubbles[0],
    [filteredBubbles, selectedVideoId]
  );

  const yScale = useMemo(() => {
    if (yMetric === 'entry_priority') {
      const ticks = [25, 50, 75, 100];
      return {
        toY: (d: BubbleDatum) => PAD_T + PLOT_H - (d.entryScore / 100) * PLOT_H,
        ticks: ticks.map((t) => ({ val: t, y: PAD_T + PLOT_H - (t / 100) * PLOT_H, label: `${t}점` })),
      };
    }
    const maxMin = Math.max(30, ...rawBubbles.map((d) => d.durationMin));
    const maxSqrt = Math.sqrt(maxMin);
    const ticks = [1, 5, 15, 30, 60].filter((t) => t <= maxMin + 5);
    return {
      toY: (d: BubbleDatum) => {
        const norm = Math.sqrt(Math.max(0.5, d.durationMin)) / Math.max(1, maxSqrt);
        return PAD_T + PLOT_H - Math.min(1, norm) * PLOT_H;
      },
      ticks: ticks.map((t) => ({
        val: t,
        y: PAD_T + PLOT_H - Math.min(1, Math.sqrt(t) / Math.max(1, maxSqrt)) * PLOT_H,
        label: `${t}분`,
      })),
    };
  }, [rawBubbles, yMetric]);

  const plottedBubbles = useMemo(
    () =>
      filteredBubbles.map((d) => {
        const x = PAD_L + (Math.max(2, Math.min(98, d.xPct + d.jitterX)) / 100) * PLOT_W;
        const y = Math.max(PAD_T + 8, Math.min(PAD_T + PLOT_H - 8, yScale.toY(d) + d.jitterY));
        const r = d.isRecommended ? 7.5 : 5.2;
        return { datum: d, x, y, r };
      }),
    [filteredBubbles, yScale]
  );

  // 35mm Still Sheet (27 groups or loaded group eras)
  const stillSheetItems = useMemo(() => {
    if (loadedGroup) {
      const vids =
        selectedStillEraId === 'all'
          ? loadedGroup.catalog.videos
          : loadedGroup.catalog.videos.filter((v) => v.era_id === selectedStillEraId);
      return vids.slice(0, 12);
    }

    const pool: HubVideoUnit[] = [
      ...(hub.atlas_overview?.contact_sheet ?? []),
      ...(hub.hero_candidates ?? []),
      ...(hub.top10_pool ?? []),
      ...(hub.themed_rails ?? []).flatMap((r) => r.items),
    ];

    const byGroup = new Map<GroupId, HubVideoUnit>();
    for (const item of pool) {
      if (allowedGroups && !allowedGroups.has(item.group_id)) continue;
      if (!byGroup.has(item.group_id)) {
        byGroup.set(item.group_id, item);
      }
    }

    return ORDERED_GROUP_IDS.map((gid) => byGroup.get(gid)).filter(
      (item): item is HubVideoUnit => Boolean(item)
    );
  }, [allowedGroups, hub, loadedGroup, selectedStillEraId]);

  return (
    <div data-testid="atlas-explorer-still-panel" className="space-y-10">
      <div data-testid="atlas-4d-explorer" className="space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-1.5 max-w-[740px]">
            <p className="text-[11px] font-bold tracking-[0.14em] uppercase text-[#808080] tabular-nums">
              04 · 4D K-POP EXPLORER · {filteredBubbles.length}편
            </p>
            <h3 className="text-[18px] sm:text-[22px] font-black text-[#F5F2EB] tracking-tight leading-snug break-keep">
              {loadedGroup
                ? `${resolveGroupShortTitle(loadedGroup.group_id, groups)} 4차원 영상 분포 탐색기`
                : '04 4차원 K-Pop 탐색기 & 35mm 아이돌 스틸 시트'}
            </h3>
            <p className="text-[13px] text-[#B3B3B3] leading-relaxed break-keep">
              가로축은 공개 연도(2008–2026), 세로축은 러닝타임·입덕 추천 지수, 색상은 8대 카테고리·기획사·세대를 뜻합니다.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-[11.5px] font-bold text-[#808080]">세로축:</span>
            {(
              [
                { id: 'duration_min', label: '러닝타임(분)' },
                { id: 'entry_priority', label: '입덕 추천 지수' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={yMetric === opt.id}
                onClick={() => setYMetric(opt.id)}
                className={`px-2.5 py-1 rounded-[3px] text-[11.5px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  yMetric === opt.id
                    ? 'bg-[#E50914] text-white'
                    : 'border border-[rgba(245,242,235,0.12)] text-[#B3B3B3] hover:text-[#F5F2EB]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {!loadedGroup && (
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="text-[11.5px] font-bold text-[#808080]">색상:</span>
              {(
                [
                  { id: 'category', label: '8대 카테고리' },
                  { id: 'agency', label: '기획사' },
                  { id: 'generation', label: '세대' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={colorBy === opt.id}
                  onClick={() => setColorBy(opt.id)}
                  className={`px-2.5 py-1 rounded-[3px] text-[11.5px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                    colorBy === opt.id
                      ? 'bg-[#F5F2EB] text-[#141414]'
                      : 'border border-[rgba(245,242,235,0.12)] text-[#B3B3B3] hover:text-[#F5F2EB]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center sm:flex-wrap gap-1.5 overflow-x-auto sm:overflow-visible no-scrollbar pb-0.5">
          <button
            type="button"
            aria-pressed={categoryFilter === 'all'}
            onClick={() => setCategoryFilter('all')}
            className={`shrink-0 px-2.5 py-1 rounded-[3px] text-[11.5px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
              categoryFilter === 'all'
                ? 'bg-[#F5F2EB] text-[#141414]'
                : 'border border-[rgba(245,242,235,0.10)] text-[#B3B3B3] hover:text-[#F5F2EB]'
            }`}
          >
            전체 8포맷
          </button>
          {ORDERED_VIDEO_CATEGORIES.map((cat) => {
            const meta = VIDEO_CATEGORY_META[cat];
            const isSelected = categoryFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                aria-pressed={isSelected}
                onClick={() => setCategoryFilter(cat)}
                className={`shrink-0 px-2.5 py-1 rounded-[3px] text-[11.5px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  isSelected
                    ? 'bg-[#F5F2EB] text-[#141414] font-bold'
                    : 'border border-[rgba(245,242,235,0.10)] text-[#B3B3B3] hover:text-[#F5F2EB]'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="w-2 h-2 rounded-full"
                  style={{ backgroundColor: meta.color }}
                />
                <span>{meta.shortKo}</span>
              </button>
            );
          })}
        </div>

        <div className="border-t border-b border-[rgba(245,242,235,0.10)] py-2.5">
          <svg
            viewBox={`0 0 ${SVG_W} ${SVG_H}`}
            role="img"
            aria-label="4차원 K-Pop 아카이브 분포 차트"
            className="w-full h-auto select-none block"
          >
            {yScale.ticks.map((tick) => (
              <g key={`y-${tick.val}`}>
                <line
                  x1={PAD_L}
                  y1={tick.y}
                  x2={SVG_W - PAD_R}
                  y2={tick.y}
                  stroke="rgba(245,242,235,0.08)"
                  strokeWidth={1}
                />
                <text
                  x={PAD_L - 8}
                  y={tick.y + 3.5}
                  textAnchor="end"
                  fill="#808080"
                  fontSize={10}
                  className="tabular-nums"
                >
                  {tick.label}
                </text>
              </g>
            ))}

            {YEAR_TICKS.map((yr) => {
              const pct = ((yr - 2008) / 19) * 100;
              const x = PAD_L + (pct / 100) * PLOT_W;
              return (
                <g key={`x-${yr}`}>
                  <line
                    x1={x}
                    y1={PAD_T}
                    x2={x}
                    y2={PAD_T + PLOT_H}
                    stroke="rgba(245,242,235,0.06)"
                    strokeWidth={1}
                  />
                  <text
                    x={x}
                    y={SVG_H - 12}
                    textAnchor="middle"
                    fill="#B3B3B3"
                    fontSize={10.5}
                    fontWeight={600}
                    className="tabular-nums"
                  >
                    {yr}
                  </text>
                </g>
              );
            })}

            <line
              x1={PAD_L}
              y1={PAD_T + PLOT_H}
              x2={SVG_W - PAD_R}
              y2={PAD_T + PLOT_H}
              stroke="rgba(245,242,235,0.18)"
              strokeWidth={1}
            />

            {plottedBubbles.map(({ datum, x, y, r }) => {
              const isSelected = activeDatum?.videoId === datum.videoId;
              const catColor = VIDEO_CATEGORY_META[datum.category]?.color ?? '#E50914';
              const agColor =
                AGENCY_META[GROUP_AGENCY_BY_ID[datum.groupId]]?.accent_color ?? catColor;
              const genColor =
                GENERATION_META[GROUP_FALLBACK_META[datum.groupId]?.generation ?? '4th']?.color ??
                catColor;
              const fillColor =
                colorBy === 'agency' ? agColor : colorBy === 'generation' ? genColor : catColor;

              return (
                <circle
                  key={`${datum.groupId}-${datum.videoId}`}
                  data-testid={`atlas-4d-bubble-${datum.videoId}`}
                  cx={x}
                  cy={y}
                  r={isSelected ? r + 2.5 : r}
                  fill={fillColor}
                  fillOpacity={isSelected ? 0.96 : 0.48}
                  stroke={isSelected ? '#FFFFFF' : '#F5F2EB'}
                  strokeOpacity={isSelected ? 1 : 0.45}
                  strokeWidth={isSelected ? 2.4 : 1}
                  role="button"
                  tabIndex={0}
                  aria-label={`${datum.titleKo} (${datum.dateStr})`}
                  onMouseEnter={() => setSelectedVideoId(datum.videoId)}
                  onFocus={() => setSelectedVideoId(datum.videoId)}
                  onClick={() => setSelectedVideoId(datum.videoId)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedVideoId(datum.videoId);
                    }
                  }}
                  className="cursor-pointer focus:outline-none transition-opacity"
                />
              );
            })}
          </svg>
        </div>

        {activeDatum && (
          <div className="border-b border-[rgba(245,242,235,0.10)] py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex flex-col sm:flex-row sm:items-center gap-4 min-w-0">
              <button
                type="button"
                onClick={() =>
                  onOpenDetail({
                    groupId: activeDatum.groupId,
                    videoId: activeDatum.videoId,
                    previewTitle: activeDatum.titleKo,
                  })
                }
                aria-label={`${activeDatum.titleKo} 상세 보기`}
                className="w-full sm:w-44 shrink-0 block focus:outline-none cursor-pointer"
              >
                <ThumbnailImage
                  thumbnailUrl={activeDatum.thumbnailUrl}
                  hqThumbnailUrl={activeDatum.hqThumbnailUrl}
                  videoId={activeDatum.videoId}
                  alt={activeDatum.titleKo}
                  groupId={activeDatum.groupId}
                  category={activeDatum.category}
                />
              </button>

              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <GroupBadgePill groupId={activeDatum.groupId} size="sm" />
                  <CategoryBadge category={activeDatum.category} size="sm" />
                  {activeDatum.category === 'shorts_challenge' && <ShortsChallengeBadge />}
                </div>
                <h4 className="text-[16px] font-black text-[#F5F2EB] leading-snug break-keep">
                  {activeDatum.titleKo}
                </h4>
                <p className="text-[12px] text-[#808080] tabular-nums">
                  {activeDatum.dateStr} · {formatDurationKo(activeDatum.durationMin * 60)}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  onOpenDetail({
                    groupId: activeDatum.groupId,
                    videoId: activeDatum.videoId,
                    previewTitle: activeDatum.titleKo,
                  })
                }
                className="min-h-[38px] px-4 rounded-[4px] bg-[#242424] hover:bg-[#323232] text-white text-[12px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Info className="w-3.5 h-3.5" />
                <span>상세 정보</span>
              </button>
              <a
                href={buildWatchUrl(activeDatum.videoId, urlMode)}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[38px] px-4 rounded-[4px] bg-white hover:bg-white/90 text-[#141414] text-[12px] font-extrabold inline-flex items-center gap-1.5"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>YouTube 재생</span>
              </a>
            </div>
          </div>
        )}
      </div>

      {/* 35mm Idol Still Contact Sheet */}
      <div data-testid="atlas-contact-sheet" className="space-y-4 pt-2">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
          <div className="space-y-1">
            <h4 className="text-[16px] sm:text-[18px] font-extrabold text-[#F5F2EB] tracking-tight">
              35mm 아이돌 스틸 시트 ({stillSheetItems.length}컷)
            </h4>
            <p className="text-[12px] text-[#808080] break-keep">
              {loadedGroup
                ? `${resolveGroupShortTitle(loadedGroup.group_id, groups)} 활동 시기별 대표 장면 스틸 시트`
                : '5대 기획사 27개 그룹의 대표 입덕 장면을 35mm 필름 시트로 펼쳐 봅니다.'}
            </p>
          </div>

          {loadedGroup && loadedGroup.eras.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              <button
                type="button"
                aria-pressed={selectedStillEraId === 'all'}
                onClick={() => setSelectedStillEraId('all')}
                className={`shrink-0 px-2.5 py-1.5 rounded-[3px] text-[11.5px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  selectedStillEraId === 'all'
                    ? 'bg-[#F5F2EB] text-[#141414]'
                    : 'border border-[rgba(245,242,235,0.12)] text-[#B3B3B3] hover:text-[#F5F2EB]'
                }`}
              >
                전체 시기
              </button>
              {loadedGroup.eras.map((era) => {
                const isSelected = selectedStillEraId === era.era_id;
                return (
                  <button
                    key={era.era_id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setSelectedStillEraId(era.era_id)}
                    className={`shrink-0 px-2.5 py-1.5 rounded-[3px] text-[11.5px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                      isSelected
                        ? 'bg-[#E50914] text-white'
                        : 'border border-[rgba(245,242,235,0.12)] text-[#B3B3B3] hover:text-[#F5F2EB]'
                    }`}
                  >
                    {era.title_ko}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="bg-[#0D0D0D] border-t border-b border-[rgba(245,242,235,0.14)] p-2.5 sm:p-3.5">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3">
            {stillSheetItems.map((item, idx) => {
              const year = (item.published_at || '').slice(0, 4);
              const frameNo = `#${String(idx + 1).padStart(2, '0')}`;
              const groupShort = resolveGroupShortTitle(item.group_id, groups);
              const target: DetailTarget = {
                groupId: item.group_id,
                videoId: item.video_id,
                previewTitle: item.title_ko,
              };

              return (
                <article
                  key={`${item.group_id}-${item.video_id}-${idx}`}
                  className="group bg-[#141414] border border-[rgba(245,242,235,0.08)] hover:border-[rgba(245,242,235,0.28)] transition-colors flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between px-2 py-1 border-b border-[rgba(245,242,235,0.08)] bg-[#0A0A0A] text-[10px] text-[#808080] font-mono tabular-nums">
                      <span className="font-bold text-[#F5C518]">{frameNo}</span>
                      <span className="text-[#B3B3B3] font-sans font-bold truncate px-1">
                        {groupShort}
                      </span>
                      <span>{year}</span>
                    </div>

                    <button
                      type="button"
                      onClick={() => onOpenDetail(target)}
                      aria-label={`${item.title_ko} 상세 보기`}
                      className="w-full block text-left focus:outline-none cursor-pointer relative"
                    >
                      <ThumbnailImage
                        thumbnailUrl={item.thumbnail_url}
                        hqThumbnailUrl={item.hq_thumbnail_url}
                        videoId={item.video_id}
                        alt={item.title_ko}
                        badge={groupShort}
                        placeholderTitle={item.title_ko}
                        placeholderSubtitle={item.published_at}
                        groupId={item.group_id}
                        category={item.category}
                      />
                    </button>

                    <div className="px-2.5 pt-2 pb-1 space-y-1 min-w-0">
                      <div className="flex items-center justify-between gap-1.5">
                        <CategoryBadge category={item.category} size="sm" />
                        <AvailabilityBadge status={item.availability} />
                      </div>
                      <h5 className="text-[12.5px] font-bold text-[#F5F2EB] leading-snug line-clamp-1 break-keep">
                        {item.title_ko}
                      </h5>
                    </div>
                  </div>

                  <div className="px-2.5 pb-2 pt-1.5 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onOpenDetail(target)}
                      className="flex-1 min-h-[30px] px-2 rounded-[2px] border border-[rgba(245,242,235,0.14)] hover:border-[rgba(245,242,235,0.35)] text-[#F5F2EB] text-[11px] font-bold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Info className="w-3 h-3" />
                      <span>상세</span>
                    </button>

                    <a
                      href={buildWatchUrl(item.video_id, urlMode)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 min-w-0 min-h-[30px] px-2 rounded-[2px] bg-[#F5F2EB] hover:bg-white text-[#141414] text-[11px] font-extrabold inline-flex items-center justify-center gap-1 transition-colors whitespace-nowrap"
                    >
                      <Play className="w-3 h-3 fill-current shrink-0" />
                      <span>재생</span>
                    </a>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

export default ExplorerStillSheetPanel;
