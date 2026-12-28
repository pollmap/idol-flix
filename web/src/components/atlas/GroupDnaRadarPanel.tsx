import { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, Info, Play } from 'lucide-react';
import type {
  ActiveAgencyFilter,
  GroupBundle,
  GroupId,
  GroupMeta,
  HubIndex,
  RelationshipCatalog,
  VideoCategory,
  YouTubeUrlMode,
} from '../../types/idol';
import {
  GROUP_FALLBACK_META,
  ORDERED_GROUP_IDS,
  ORDERED_VIDEO_CATEGORIES,
  VIDEO_CATEGORY_META,
  getGroupIdsInAgency,
  resolveGroupShortTitle,
} from '../../lib/formatters';
import { buildWatchUrl } from '../../lib/youtubeLink';
import { GroupBadgePill } from '../BrandAssets';
import { ThumbnailImage } from '../ThumbnailImage';
import type { DetailTarget } from '../DetailModal';

export interface GroupDnaRadarPanelProps {
  hub: HubIndex;
  groups: GroupMeta[];
  loadedGroup: GroupBundle | null;
  activeAgency?: ActiveAgencyFilter;
  relationships?: RelationshipCatalog | null;
  urlMode: YouTubeUrlMode;
  onOpenDetail: (target: DetailTarget) => void;
}

interface RadarAxis {
  axisId: VideoCategory;
  labelKo: string;
  value: number;
  count: number;
}

interface RadarSeries {
  id: string;
  groupId: GroupId;
  labelKo: string;
  subtitleKo: string;
  color: string;
  repVideoId: string;
  repTitle: string;
  repThumb?: string | null;
  repHqThumb?: string | null;
  axes: RadarAxis[];
}

const RADAR_W = 560;
const RADAR_H = 406;
const CX = 280;
const CY = 203;
const MAX_R = 104;
const RINGS = [25, 50, 75, 100] as const;

function polarPoint(angleRad: number, value: number): { x: number; y: number } {
  const r = (Math.max(0, Math.min(100, value)) / 100) * MAX_R;
  return {
    x: Math.round((CX + Math.cos(angleRad) * r) * 100) / 100,
    y: Math.round((CY + Math.sin(angleRad) * r) * 100) / 100,
  };
}

function polarVertexLabelPoint(angleRad: number, value: number): { x: number; y: number } {
  const r = (Math.max(0, Math.min(100, value)) / 100) * MAX_R;
  const labelR = r < 28 ? r + 13 : r - 13;
  return {
    x: Math.round((CX + Math.cos(angleRad) * labelR) * 100) / 100,
    y: Math.round((CY + Math.sin(angleRad) * labelR) * 100) / 100,
  };
}

function getLabelPlacement(angleRad: number): {
  x: number;
  y: number;
  anchor: 'start' | 'middle' | 'end';
} {
  const r = MAX_R + 20;
  const cosA = Math.cos(angleRad);
  const sinA = Math.sin(angleRad);
  const baseX = Math.round((CX + cosA * r) * 100) / 100;
  const baseY = Math.round((CY + sinA * r) * 100) / 100;
  if (Math.abs(cosA) < 0.22) {
    return {
      x: baseX,
      y: sinA < 0 ? baseY - 8 : baseY + 14,
      anchor: 'middle',
    };
  }
  if (cosA > 0) return { x: baseX + 8, y: baseY + 4, anchor: 'start' };
  return { x: baseX - 8, y: baseY + 4, anchor: 'end' };
}

function normalizeAxesFromCounts(counts: Partial<Record<VideoCategory, number>>): RadarAxis[] {
  const logVals = ORDERED_VIDEO_CATEGORIES.map((cat) => Math.log1p(counts[cat] ?? 0));
  const maxLog = Math.max(0.001, ...logVals);
  return ORDERED_VIDEO_CATEGORIES.map((cat, idx) => {
    const count = counts[cat] ?? 0;
    const score = count > 0 ? Math.min(96, Math.max(26, Math.round((logVals[idx] / maxLog) * 94))) : 8;
    return {
      axisId: cat,
      labelKo: VIDEO_CATEGORY_META[cat].shortKo,
      value: score,
      count,
    };
  });
}

export function GroupDnaRadarPanel({
  hub,
  groups,
  loadedGroup,
  activeAgency = 'all',
  relationships = null,
  urlMode,
  onOpenDetail,
}: GroupDnaRadarPanelProps) {
  const [selectedCrossGroups, setSelectedCrossGroups] = useState<GroupId[]>([
    'kiiikiii',
    'illit',
    'seventeen',
  ]);
  const [focusedCrossGroup, setFocusedCrossGroup] = useState<GroupId>('kiiikiii');

  useEffect(() => {
    if (loadedGroup) return;
    if (activeAgency === 'all') {
      setSelectedCrossGroups(['kiiikiii', 'illit', 'seventeen']);
      setFocusedCrossGroup('kiiikiii');
      return;
    }
    const agencyGroups = getGroupIdsInAgency(activeAgency, groups, relationships);
    if (agencyGroups.length > 0) {
      const maxRadarOverlays = 3;
      setSelectedCrossGroups(agencyGroups.slice(0, maxRadarOverlays));
      setFocusedCrossGroup(agencyGroups[0]);
    }
  }, [activeAgency, groups, loadedGroup, relationships]);

  const allSeries: RadarSeries[] = useMemo(() => {
    const hubPools = [
      ...(hub.hero_candidates ?? []),
      ...(hub.top10_pool ?? []),
      ...(hub.themed_rails ?? []).flatMap((r) => r.items),
      ...(hub.atlas_overview?.contact_sheet ?? []),
      ...(hub.random_pool ?? []),
    ];
    const profileMap = new Map(
      (hub.atlas_overview?.group_dna_profiles ?? []).map((p) => [p.group_id, p])
    );

    const targetGroupIds = loadedGroup ? [loadedGroup.group_id] : ORDERED_GROUP_IDS;

    return targetGroupIds.map((gid) => {
      const meta = groups.find((g) => g.group_id === gid);
      const fb = GROUP_FALLBACK_META[gid];
      const profile = profileMap.get(gid);
      const repCandidate =
        (profile?.representative_video_id
          ? hubPools.find((u) => u.group_id === gid && u.video_id === profile.representative_video_id)
          : undefined) ??
        hubPools.find((u) => u.group_id === gid) ??
        loadedGroup?.catalog.videos[0];

      let axes: RadarAxis[];
      if (profile && profile.axes.length > 0) {
        const axisMap = new Map(profile.axes.map((a) => [a.axis_id, a]));
        axes = ORDERED_VIDEO_CATEGORIES.map((cat) => {
          const found = axisMap.get(cat);
          const count = found?.count ?? meta?.category_counts?.[cat] ?? 0;
          const score =
            found && Number.isFinite(found.score)
              ? Math.max(8, Math.min(100, Math.round(found.score)))
              : count > 0
                ? 50
                : 8;
          return {
            axisId: cat,
            labelKo: VIDEO_CATEGORY_META[cat].shortKo,
            value: score,
            count,
          };
        });
      } else if (loadedGroup && loadedGroup.group_id === gid) {
        const counts: Partial<Record<VideoCategory, number>> = {};
        for (const v of loadedGroup.catalog.videos) {
          counts[v.category] = (counts[v.category] ?? 0) + 1;
        }
        axes = normalizeAxesFromCounts(counts);
      } else {
        axes = normalizeAxesFromCounts(meta?.category_counts ?? {});
      }

      return {
        id: gid,
        groupId: gid,
        labelKo: meta?.short_title ?? fb.shortTitle,
        subtitleKo: `${meta?.years_label ?? fb.yearsLabel} · ${meta?.fandom_name ?? fb.fandomName}`,
        color: meta?.accent_color ?? fb.accentColor,
        repVideoId: repCandidate?.video_id ?? '',
        repTitle: repCandidate?.title_ko ?? `${fb.shortTitle} 대표 입덕 영상`,
        repThumb: repCandidate?.thumbnail_url ?? null,
        repHqThumb: repCandidate?.hq_thumbnail_url ?? null,
        axes,
      };
    });
  }, [groups, hub, loadedGroup]);

  const activeIds = loadedGroup ? [loadedGroup.group_id] : selectedCrossGroups;
  const activeSeriesList = useMemo(() => {
    const valid = allSeries.filter((s) => activeIds.includes(s.groupId));
    return valid.length > 0 ? valid : allSeries.slice(0, 1);
  }, [activeIds, allSeries]);

  const focusedSeries = useMemo(() => {
    if (loadedGroup) return activeSeriesList[0];
    return (
      activeSeriesList.find((s) => s.groupId === focusedCrossGroup) ??
      allSeries.find((s) => s.groupId === focusedCrossGroup) ??
      activeSeriesList[0]
    );
  }, [activeSeriesList, allSeries, focusedCrossGroup, loadedGroup]);

  const averageByAxis = useMemo(() => {
    const sumMap = new Map<VideoCategory, number>();
    const cntMap = new Map<VideoCategory, number>();
    for (const s of allSeries) {
      for (const ax of s.axes) {
        sumMap.set(ax.axisId, (sumMap.get(ax.axisId) ?? 0) + ax.value);
        cntMap.set(ax.axisId, (cntMap.get(ax.axisId) ?? 0) + 1);
      }
    }
    const out = new Map<VideoCategory, number>();
    for (const cat of ORDERED_VIDEO_CATEGORIES) {
      out.set(cat, Math.round((sumMap.get(cat) ?? 0) / Math.max(1, cntMap.get(cat) ?? 1)));
    }
    return out;
  }, [allSeries]);

  const toggleGroup = (gid: GroupId) => {
    if (loadedGroup) return;
    const isSelected = selectedCrossGroups.includes(gid);
    if (isSelected) {
      if (focusedSeries?.groupId === gid && selectedCrossGroups.length > 1) {
        const next = selectedCrossGroups.filter((g) => g !== gid);
        setSelectedCrossGroups(next);
        setFocusedCrossGroup(next[next.length - 1]);
      } else {
        setFocusedCrossGroup(gid);
      }
      return;
    }
    if (selectedCrossGroups.length >= 3) {
      const replaceTarget =
        selectedCrossGroups.find((g) => g !== focusedSeries?.groupId) ?? selectedCrossGroups[0];
      setSelectedCrossGroups([
        ...selectedCrossGroups.filter((g) => g !== replaceTarget),
        gid,
      ]);
    } else {
      setSelectedCrossGroups([...selectedCrossGroups, gid]);
    }
    setFocusedCrossGroup(gid);
  };

  const axesMeta = focusedSeries?.axes ?? allSeries[0]?.axes ?? [];
  const axisAngles = axesMeta.map(
    (_, idx) => -Math.PI / 2 + (idx * 2 * Math.PI) / Math.max(1, axesMeta.length)
  );

  const orderedActiveSeries = useMemo(() => {
    if (!focusedSeries) return activeSeriesList;
    return [
      ...activeSeriesList.filter((s) => s.id !== focusedSeries.id),
      focusedSeries,
    ];
  }, [activeSeriesList, focusedSeries]);

  return (
    <div data-testid="atlas-dna-radar" className="space-y-6">
      <div className="space-y-1.5 max-w-[740px]">
        <p className="text-[11px] font-bold tracking-[0.14em] uppercase text-[#808080]">
          02 · GROUP CONTENT DNA RADAR · 8 AXES
        </p>
        <h3 className="text-[18px] sm:text-[22px] font-black text-[#F5F2EB] tracking-tight leading-snug break-keep">
          {loadedGroup
            ? `${resolveGroupShortTitle(loadedGroup.group_id, groups)} 덕질 DNA 8축 레이더`
            : '02 그룹별 덕질 DNA 8축 레이더'}
        </h3>
        <p className="text-[13px] text-[#B3B3B3] leading-relaxed break-keep">
          자체 자컨·MV 세계관·무대 퍼포먼스·라이브 보컬·웹예능·비하인드·입덕 밈·쇼츠 챌린지까지 8축 분포를 최대 3개 그룹 겹쳐 비교합니다.
        </p>
      </div>

      {!loadedGroup && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold text-[#808080] mr-1 tabular-nums">
            중첩 비교 ({activeSeriesList.length}/3):
          </span>
          {allSeries.map((s) => {
            const isSelected = activeSeriesList.some((a) => a.id === s.id);
            const isFocused = focusedSeries?.id === s.id;
            return (
              <button
                key={s.id}
                type="button"
                data-testid={`radar-toggle-${s.id}`}
                aria-pressed={isSelected}
                onClick={() => toggleGroup(s.groupId)}
                className={`px-2.5 py-1 rounded-[3px] text-[11.5px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  isFocused
                    ? 'bg-[#F5F2EB] text-[#141414]'
                    : isSelected
                      ? 'text-[#F5F2EB] border border-[rgba(245,242,235,0.22)] border-b-2'
                      : 'text-[#808080] border border-[rgba(245,242,235,0.08)] hover:text-[#F5F2EB] hover:border-[rgba(245,242,235,0.22)]'
                }`}
                style={isSelected && !isFocused ? { borderBottomColor: s.color } : undefined}
              >
                <span
                  aria-hidden="true"
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: s.color }}
                />
                <span>{s.labelKo}</span>
              </button>
            );
          })}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center border-t border-b border-[rgba(245,242,235,0.10)] py-4">
        <div className="lg:col-span-6 min-w-0 py-1 px-1">
          <svg
            viewBox={`0 0 ${RADAR_W} ${RADAR_H}`}
            role="img"
            aria-label="8축 그룹별 덕질 DNA 레이더 차트"
            className="w-full h-auto max-h-[380px] mx-auto select-none block"
          >
            {RINGS.map((ringVal) => {
              const pts = axisAngles.map((ang) => polarPoint(ang, ringVal));
              const d =
                pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x} ${p.y}`).join(' ') + ' Z';
              return (
                <path
                  key={`ring-${ringVal}`}
                  d={d}
                  fill="none"
                  stroke={
                    ringVal === 100
                      ? 'rgba(245,242,235,0.22)'
                      : 'rgba(245,242,235,0.12)'
                  }
                  strokeWidth={1}
                  strokeDasharray="2 3"
                />
              );
            })}

            {axisAngles.map((ang, idx) => {
              const end = polarPoint(ang, 100);
              return (
                <line
                  key={`spoke-${idx}`}
                  x1={CX}
                  y1={CY}
                  x2={end.x}
                  y2={end.y}
                  stroke="rgba(245,242,235,0.10)"
                  strokeWidth={1}
                />
              );
            })}

            {orderedActiveSeries.map((series) => {
              const isFocused = series.id === focusedSeries?.id;
              const pts = series.axes.map((ax, i) =>
                polarPoint(axisAngles[i] ?? 0, ax.value)
              );
              const pathD =
                pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x} ${p.y}`).join(' ') + ' Z';

              return (
                <g
                  key={`poly-${series.id}`}
                  onClick={() => !loadedGroup && setFocusedCrossGroup(series.groupId)}
                  className="cursor-pointer"
                >
                  <path
                    d={pathD}
                    fill={series.color}
                    fillOpacity={isFocused ? 0.22 : 0.06}
                    stroke={series.color}
                    strokeWidth={isFocused ? 2.2 : 1.5}
                    strokeOpacity={isFocused ? 1 : 0.65}
                    strokeLinejoin="round"
                  />
                  {pts.map((p, i) => (
                    <circle
                      key={`dot-${series.id}-${i}`}
                      cx={p.x}
                      cy={p.y}
                      r={isFocused ? 3.5 : 2.2}
                      fill={series.color}
                      stroke="#141414"
                      strokeWidth={1}
                    />
                  ))}
                  {isFocused &&
                    series.axes.map((ax, i) => {
                      const labelPos = polarVertexLabelPoint(axisAngles[i] ?? 0, ax.value);
                      return (
                        <text
                          key={`vlabel-${series.id}-${ax.axisId}`}
                          x={labelPos.x}
                          y={labelPos.y + 3}
                          textAnchor="middle"
                          fill="#F5F2EB"
                          stroke="#141414"
                          strokeWidth={3}
                          paintOrder="stroke"
                          fontSize={10}
                          fontWeight={800}
                          className="tabular-nums pointer-events-none"
                        >
                          {ax.value}
                        </text>
                      );
                    })}
                </g>
              );
            })}

            {axesMeta.map((ax, idx) => {
              const pos = getLabelPlacement(axisAngles[idx] ?? 0);
              return (
                <text
                  key={`label-${ax.axisId}`}
                  x={pos.x}
                  y={pos.y}
                  textAnchor={pos.anchor}
                  fill="#E5E2DA"
                  fontSize={11.5}
                  fontWeight={700}
                  className="pointer-events-none"
                >
                  {ax.labelKo}
                </text>
              );
            })}
          </svg>
        </div>

        {focusedSeries && (
          <div className="lg:col-span-6 min-w-0 overflow-hidden space-y-4 lg:border-l border-[rgba(245,242,235,0.10)] lg:pl-6">
            <div className="flex flex-col sm:flex-row sm:items-center gap-3.5">
              {focusedSeries.repVideoId && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenDetail({
                      groupId: focusedSeries.groupId,
                      videoId: focusedSeries.repVideoId,
                      previewTitle: focusedSeries.repTitle,
                    })
                  }
                  aria-label={`${focusedSeries.labelKo} 대표 입덕 영상 상세`}
                  className="w-full sm:w-44 shrink-0 block focus:outline-none cursor-pointer"
                >
                  <ThumbnailImage
                    thumbnailUrl={focusedSeries.repThumb}
                    hqThumbnailUrl={focusedSeries.repHqThumb}
                    videoId={focusedSeries.repVideoId}
                    alt={focusedSeries.repTitle}
                    badge={focusedSeries.labelKo}
                    placeholderTitle={focusedSeries.repTitle}
                    groupId={focusedSeries.groupId}
                  />
                </button>
              )}

              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <GroupBadgePill groupId={focusedSeries.groupId} size="sm" />
                  <h4 className="text-[16px] sm:text-[18px] font-black text-[#F5F2EB] break-keep">
                    {focusedSeries.labelKo}
                  </h4>
                </div>
                <p className="text-[12px] text-[#B3B3B3] tabular-nums">
                  {focusedSeries.subtitleKo}
                </p>
                {focusedSeries.repTitle && (
                  <p className="text-[11.5px] text-[#808080] truncate">
                    대표 입덕작: {focusedSeries.repTitle}
                  </p>
                )}
              </div>
            </div>

            <div className="divide-y divide-[rgba(245,242,235,0.06)] border-t border-b border-[rgba(245,242,235,0.10)]">
              <div className="flex items-center justify-between py-1.5 text-[10.5px] text-[#808080] tabular-nums">
                <span>8축 지표</span>
                <span>영상 수 · 점수</span>
              </div>
              {focusedSeries.axes.map((ax) => {
                const avgVal = averageByAxis.get(ax.axisId) ?? 0;
                const delta = ax.value - avgVal;
                const deltaStr = delta > 0 ? `+${delta}` : `${delta}`;
                const deltaColor =
                  delta >= 8
                    ? 'text-[#46D369]'
                    : delta <= -8
                      ? 'text-[#E50914]'
                      : 'text-[#B3B3B3]';

                return (
                  <div key={`bar-${ax.axisId}`} className="py-1.5 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[11.5px]">
                      <span className="font-semibold text-[#D2D2D2]">{ax.labelKo}</span>
                      <span className="inline-flex items-center gap-2 tabular-nums">
                        <span className="text-[10.5px] text-[#808080]">({ax.count}편)</span>
                        <strong className="text-[#F5F2EB] font-extrabold">{ax.value}</strong>
                        <span className={`font-extrabold text-[11px] min-w-[30px] text-right ${deltaColor}`}>
                          {deltaStr}
                        </span>
                      </span>
                    </div>
                    <div className="relative h-2 flex items-center">
                      <div className="w-full h-px bg-[rgba(245,242,235,0.16)]" />
                      <span
                        aria-hidden="true"
                        className="absolute top-0 bottom-0 w-px bg-[#808080]"
                        style={{ left: `${avgVal}%` }}
                      />
                      <span
                        aria-hidden="true"
                        className="absolute h-[3px] rounded-full opacity-75"
                        style={{
                          left: `${Math.min(avgVal, ax.value)}%`,
                          width: `${Math.abs(ax.value - avgVal)}%`,
                          backgroundColor: focusedSeries.color,
                        }}
                      />
                      <span
                        aria-hidden="true"
                        className="absolute w-2 h-2 rounded-full -translate-x-1/2 border border-[#141414]"
                        style={{
                          left: `${ax.value}%`,
                          backgroundColor: focusedSeries.color,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {focusedSeries.repVideoId && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    onOpenDetail({
                      groupId: focusedSeries.groupId,
                      videoId: focusedSeries.repVideoId,
                      previewTitle: focusedSeries.repTitle,
                    })
                  }
                  className="min-h-[36px] px-3.5 rounded-[4px] bg-[#242424] hover:bg-[#323232] text-[#F5F2EB] text-[12px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Info className="w-3.5 h-3.5" />
                  <span>상세 보기</span>
                </button>
                <a
                  href={buildWatchUrl(focusedSeries.repVideoId, urlMode)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[36px] px-3.5 rounded-[4px] bg-white hover:bg-white/90 text-[#141414] text-[12px] font-extrabold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>대표 영상 재생</span>
                  <ArrowUpRight className="w-3.5 h-3.5 opacity-75" />
                </a>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default GroupDnaRadarPanel;
