import { useEffect, useMemo, useState } from 'react';
import type {
  ActiveAgencyFilter,
  GroupBundle,
  GroupId,
  GroupMeta,
  HubIndex,
  RelationshipCatalog,
  VideoCategory,
} from '../../types/idol';
import {
  GENERATION_META,
  GROUP_AGENCY_BY_ID,
  GROUP_FALLBACK_META,
  ORDERED_AGENCY_IDS,
  ORDERED_GENERATION_IDS,
  ORDERED_VIDEO_CATEGORIES,
  VIDEO_CATEGORY_META,
  getGroupIdsInAgency,
  resolveAgencyMeta,
  resolveGroupShortTitle,
} from '../../lib/formatters';

export const CHRONICLE_START_YEAR = 2008;
export const CHRONICLE_END_YEAR = 2026;

export interface GenerationChroniclePanelProps {
  hub: HubIndex;
  groups: GroupMeta[];
  loadedGroup: GroupBundle | null;
  activeAgency?: ActiveAgencyFilter;
  relationships?: RelationshipCatalog | null;
  onSelectYearFilter?: (groupId: GroupId, year: number) => void;
}

type StreamViewMode = 'agency' | 'generation' | 'category';

interface StreamPoint {
  year: number;
  totalVideos: number;
  eraCount: number;
  agencyCounts: Record<string, number>;
  generationCounts: Record<string, number>;
  categoryCounts: Record<VideoCategory, number>;
  groupCounts: Partial<Record<GroupId, number>>;
}

interface Pt {
  x: number;
  y: number;
}

const SVG_W = 880;
const SVG_H = 278;
const PAD_L = 42;
const PAD_R = 24;
const PAD_T = 40;
const PAD_B = 34;
const PLOT_W = SVG_W - PAD_L - PAD_R;
const PLOT_H = SVG_H - PAD_T - PAD_B;

function emptyCategoryCounts(): Record<VideoCategory, number> {
  return {
    self_variety: 0,
    mv_concept: 0,
    stage_perf: 0,
    live_vocal: 0,
    guest_variety: 0,
    behind_live: 0,
    meme_viral: 0,
    shorts_challenge: 0,
  };
}

function buildSmoothCurveSegments(pts: Pt[]): string[] {
  if (pts.length === 0) return [];
  if (pts.length === 1) return [`M${pts[0].x} ${pts[0].y}`];
  const n = pts.length;
  const dx: number[] = [];
  const slopes: number[] = [];
  for (let i = 0; i < n - 1; i += 1) {
    const d = Math.max(1e-6, pts[i + 1].x - pts[i].x);
    dx.push(d);
    slopes.push((pts[i + 1].y - pts[i].y) / d);
  }
  const tangents: number[] = new Array(n).fill(0);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];
  for (let i = 1; i < n - 1; i += 1) {
    if (slopes[i - 1] * slopes[i] <= 0) tangents[i] = 0;
    else tangents[i] = (slopes[i - 1] + slopes[i]) / 2;
  }
  for (let i = 0; i < n - 1; i += 1) {
    if (Math.abs(slopes[i]) < 1e-6) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const a = tangents[i] / slopes[i];
      const b = tangents[i + 1] / slopes[i];
      const h = Math.hypot(a, b);
      if (h > 3) {
        const t = 3 / h;
        tangents[i] = t * a * slopes[i];
        tangents[i + 1] = t * b * slopes[i];
      }
    }
  }

  const segs: string[] = [`M${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`];
  for (let i = 0; i < n - 1; i += 1) {
    const step = dx[i] / 3;
    const c1x = pts[i].x + step;
    const c1y = pts[i].y + tangents[i] * step;
    const c2x = pts[i + 1].x - step;
    const c2y = pts[i + 1].y - tangents[i + 1] * step;
    segs.push(
      `C${c1x.toFixed(1)} ${c1y.toFixed(1)} ${c2x.toFixed(1)} ${c2y.toFixed(1)} ${pts[i + 1].x.toFixed(1)} ${pts[i + 1].y.toFixed(1)}`
    );
  }
  return segs;
}

function buildSmoothAreaPath(topPts: Pt[], bottomPts: Pt[]): string {
  if (topPts.length === 0 || bottomPts.length === 0) return '';
  const topCmds = buildSmoothCurveSegments(topPts);
  const revBottom = [...bottomPts].reverse();
  const bottomCmds = buildSmoothCurveSegments(revBottom);
  const bottomTail = bottomCmds.slice(1).join(' ');
  return `${topCmds.join(' ')} L${revBottom[0].x.toFixed(1)} ${revBottom[0].y.toFixed(1)} ${bottomTail} Z`;
}

export function GenerationChroniclePanel({
  hub,
  groups,
  loadedGroup,
  activeAgency = 'all',
  relationships = null,
  onSelectYearFilter,
}: GenerationChroniclePanelProps) {
  const [streamMode, setStreamMode] = useState<StreamViewMode>(
    loadedGroup ? 'category' : 'agency'
  );
  const [focusedLayerId, setFocusedLayerId] = useState<string | null>(null);

  useEffect(() => {
    setStreamMode(loadedGroup ? 'category' : 'agency');
    setFocusedLayerId(null);
  }, [loadedGroup?.group_id]);

  const allowedGroups = useMemo(() => {
    if (activeAgency === 'all') return null;
    return new Set(getGroupIdsInAgency(activeAgency, groups, relationships));
  }, [activeAgency, groups, relationships]);

  const rawStreamData: StreamPoint[] = useMemo(() => {
    const byYear = new Map<number, StreamPoint>();
    for (let y = CHRONICLE_START_YEAR; y <= CHRONICLE_END_YEAR; y += 1) {
      byYear.set(y, {
        year: y,
        totalVideos: 0,
        eraCount: 0,
        agencyCounts: {},
        generationCounts: {},
        categoryCounts: emptyCategoryCounts(),
        groupCounts: {},
      });
    }

    if (loadedGroup) {
      const gid = loadedGroup.group_id;
      const agencyId = GROUP_AGENCY_BY_ID[gid] ?? 'starship';
      const genId = GROUP_FALLBACK_META[gid]?.generation ?? '4th';
      for (const v of loadedGroup.catalog.videos) {
        const yr = Number((v.published_at || '').slice(0, 4));
        const pt = byYear.get(yr);
        if (!pt) continue;
        pt.totalVideos += 1;
        pt.agencyCounts[agencyId] = (pt.agencyCounts[agencyId] ?? 0) + 1;
        pt.generationCounts[genId] = (pt.generationCounts[genId] ?? 0) + 1;
        pt.categoryCounts[v.category] = (pt.categoryCounts[v.category] ?? 0) + 1;
        pt.groupCounts[gid] = (pt.groupCounts[gid] ?? 0) + 1;
      }
      for (const era of loadedGroup.eras) {
        const yr = Number((era.release_date || '').slice(0, 4));
        const pt = byYear.get(yr);
        if (pt) pt.eraCount += 1;
      }
      return Array.from(byYear.values());
    }

    const cells = hub.atlas_overview?.generation_year_matrix ?? [];
    for (const cell of cells) {
      if (allowedGroups && !allowedGroups.has(cell.group_id)) continue;
      const pt = byYear.get(cell.year);
      if (!pt) continue;
      const agencyId = GROUP_AGENCY_BY_ID[cell.group_id] ?? 'starship';
      pt.totalVideos += cell.video_count;
      pt.eraCount += cell.era_count;
      pt.agencyCounts[agencyId] = (pt.agencyCounts[agencyId] ?? 0) + cell.video_count;
      pt.generationCounts[cell.generation] =
        (pt.generationCounts[cell.generation] ?? 0) + cell.video_count;
      pt.groupCounts[cell.group_id] = (pt.groupCounts[cell.group_id] ?? 0) + cell.video_count;
      for (const cat of ORDERED_VIDEO_CATEGORIES) {
        pt.categoryCounts[cat] += cell.category_counts?.[cat] ?? 0;
      }
    }

    return Array.from(byYear.values());
  }, [allowedGroups, hub.atlas_overview?.generation_year_matrix, loadedGroup]);

  const streamData = useMemo(() => {
    if (!loadedGroup) return rawStreamData;
    const active = rawStreamData.filter((pt) => pt.totalVideos > 0 || pt.eraCount > 0);
    if (active.length === 0) return rawStreamData;
    const minY = active[0].year;
    const maxY = active[active.length - 1].year;
    return rawStreamData.filter((pt) => pt.year >= minY && pt.year <= maxY);
  }, [loadedGroup, rawStreamData]);

  const [focusedYear, setFocusedYear] = useState<number>(2025);

  useEffect(() => {
    const active = streamData.filter((pt) => pt.totalVideos > 0);
    if (active.length > 0 && !active.some((p) => p.year === focusedYear)) {
      setFocusedYear(active[active.length - 1].year);
    }
  }, [focusedYear, streamData]);

  const activeLayers = useMemo(() => {
    if (streamMode === 'agency' && !loadedGroup) {
      const targetAgencies =
        activeAgency !== 'all' ? [activeAgency] : ORDERED_AGENCY_IDS;
      return targetAgencies.map((aId) => {
        const meta = resolveAgencyMeta(aId, relationships);
        return {
          id: aId,
          labelKo: meta.short_title,
          color: meta.accent_color,
          getValue: (pt: StreamPoint) => pt.agencyCounts[aId] ?? 0,
        };
      });
    }
    if (streamMode === 'generation' && !loadedGroup) {
      return [...ORDERED_GENERATION_IDS].reverse().map((genId) => {
        const meta = GENERATION_META[genId];
        return {
          id: genId,
          labelKo: meta.shortKo,
          color: meta.color,
          getValue: (pt: StreamPoint) => pt.generationCounts[genId] ?? 0,
        };
      });
    }
    return ORDERED_VIDEO_CATEGORIES.map((catId) => {
      const meta = VIDEO_CATEGORY_META[catId];
      return {
        id: catId,
        labelKo: meta.shortKo,
        color: meta.color,
        getValue: (pt: StreamPoint) => pt.categoryCounts[catId] ?? 0,
      };
    });
  }, [activeAgency, loadedGroup, relationships, streamMode]);

  const maxYearTotal = useMemo(
    () => Math.max(8, ...streamData.map((d) => d.totalVideos)),
    [streamData]
  );
  const yMax = Math.ceil(maxYearTotal / 5) * 5;

  const xForIdx = (idx: number) =>
    PAD_L + (idx / Math.max(1, streamData.length - 1)) * PLOT_W;
  const yForVal = (val: number) => PAD_T + PLOT_H - (val / yMax) * PLOT_H;

  const stackedPaths = useMemo(() => {
    const running = new Array(streamData.length).fill(0);
    return activeLayers.map((layer) => {
      const bottomPts: Pt[] = [];
      const topPts: Pt[] = [];
      streamData.forEach((pt, idx) => {
        const val = layer.getValue(pt);
        const y0 = running[idx];
        const y1 = y0 + val;
        running[idx] = y1;
        const x = xForIdx(idx);
        bottomPts.push({ x, y: yForVal(y0) });
        topPts.push({ x, y: yForVal(y1) });
      });
      return {
        layer,
        areaPath: buildSmoothAreaPath(topPts, bottomPts),
      };
    });
  }, [activeLayers, streamData, yMax]);

  const focusedPoint = useMemo(
    () => streamData.find((p) => p.year === focusedYear) ?? streamData[0],
    [focusedYear, streamData]
  );

  const focusedIdx = Math.max(
    0,
    streamData.findIndex((p) => p.year === focusedYear)
  );
  const focusedX = xForIdx(focusedIdx);

  const focusedBreakdown = useMemo(() => {
    if (!focusedPoint) return [];
    return activeLayers
      .map((layer) => ({
        id: layer.id,
        labelKo: layer.labelKo,
        color: layer.color,
        count: layer.getValue(focusedPoint),
      }))
      .filter((item) => item.count > 0)
      .sort((a, b) => b.count - a.count);
  }, [activeLayers, focusedPoint]);

  const focusedGroupChips = useMemo(() => {
    if (!focusedPoint) return [];
    return (Object.entries(focusedPoint.groupCounts) as Array<[GroupId, number]>)
      .filter(([, count]) => count > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([gid, count]) => ({
        groupId: gid,
        shortTitle: resolveGroupShortTitle(gid, groups),
        count,
        color: GROUP_FALLBACK_META[gid]?.accentColor ?? '#E50914',
      }));
  }, [focusedPoint, groups]);

  const yTicks = useMemo(() => {
    const rawStep = Math.max(5, Math.ceil(yMax / 4 / 5) * 5);
    const ticks: number[] = [];
    for (let v = rawStep; v <= yMax; v += rawStep) ticks.push(v);
    if (ticks.length === 0) ticks.push(yMax);
    return ticks;
  }, [yMax]);

  return (
    <div data-testid="atlas-chronicle-panel" className="space-y-4">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1.5 max-w-[760px]">
          <p className="text-[11px] font-bold tracking-[0.14em] uppercase text-[#808080] tabular-nums">
            01 · K-POP GENERATION CHRONICLE · {CHRONICLE_START_YEAR}–{CHRONICLE_END_YEAR}
          </p>
          <h3 className="text-[18px] sm:text-[22px] font-black text-[#F5F2EB] tracking-tight leading-snug break-keep">
            {loadedGroup
              ? `${resolveGroupShortTitle(loadedGroup.group_id, groups)} 연도별 활동 궤적 & 8대 포맷`
              : '01 18년 K-Pop 세대 연대기 (2008–2026)'}
          </h3>
          <p className="text-[13px] text-[#B3B3B3] leading-relaxed break-keep">
            {loadedGroup
              ? '범례를 눌러 자컨·MV·무대·보컬·쇼츠 챌린지 비중을 분리해 보고 연도별 대표 활동 시기를 확인합니다.'
              : '2008년 샤이니 데뷔부터 2025–2026년 키키·아일릿·하츠투하츠까지 18년간 K-Pop 2~5세대와 5대 기획사의 흐름을 겹쳐 봅니다.'}
          </p>
        </div>

        <div
          role="group"
          aria-label="연대기 그래프 보기 방식"
          className="inline-flex items-center self-start md:self-auto border border-[rgba(245,242,235,0.16)] rounded-[3px] p-0.5 shrink-0 overflow-x-auto no-scrollbar max-w-full"
        >
          {!loadedGroup && (
            <>
              <button
                type="button"
                aria-pressed={streamMode === 'agency'}
                onClick={() => {
                  setStreamMode('agency');
                  setFocusedLayerId(null);
                }}
                className={`px-3 py-1.5 rounded-[2px] text-[12px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  streamMode === 'agency'
                    ? 'bg-[#F5F2EB] text-[#141414]'
                    : 'text-[#B3B3B3] hover:text-[#F5F2EB]'
                }`}
              >
                기획사별
              </button>
              <button
                type="button"
                aria-pressed={streamMode === 'generation'}
                onClick={() => {
                  setStreamMode('generation');
                  setFocusedLayerId(null);
                }}
                className={`px-3 py-1.5 rounded-[2px] text-[12px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  streamMode === 'generation'
                    ? 'bg-[#F5F2EB] text-[#141414]'
                    : 'text-[#B3B3B3] hover:text-[#F5F2EB]'
                }`}
              >
                세대별 (2–5세대)
              </button>
            </>
          )}
          <button
            type="button"
            aria-pressed={streamMode === 'category'}
            onClick={() => {
              setStreamMode('category');
              setFocusedLayerId(null);
            }}
            className={`px-3 py-1.5 rounded-[2px] text-[12px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
              streamMode === 'category'
                ? 'bg-[#F5F2EB] text-[#141414]'
                : 'text-[#B3B3B3] hover:text-[#F5F2EB]'
            }`}
          >
            8대 포맷 흐름
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[11px] text-[#B3B3B3]">
        {activeLayers.map((layer) => {
          const isActive = focusedLayerId === layer.id;
          const isDimmed = Boolean(focusedLayerId && !isActive);
          return (
            <button
              key={layer.id}
              type="button"
              aria-pressed={isActive}
              onClick={() =>
                setFocusedLayerId((prev) => (prev === layer.id ? null : layer.id))
              }
              className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-[3px] transition-all cursor-pointer whitespace-nowrap ${
                isActive
                  ? 'bg-[#F5F2EB] text-[#141414] font-extrabold'
                  : isDimmed
                    ? 'opacity-45 hover:opacity-85 text-[#B3B3B3]'
                    : 'hover:bg-[rgba(245,242,235,0.06)] text-[#D2D2D2]'
              }`}
            >
              <span
                aria-hidden="true"
                className="w-2.5 h-2.5 rounded-[1.5px] shrink-0"
                style={{ backgroundColor: layer.color }}
              />
              <span>{layer.labelKo}</span>
            </button>
          );
        })}
        {focusedLayerId && (
          <button
            type="button"
            onClick={() => setFocusedLayerId(null)}
            className="px-2 py-1 text-[10.5px] font-bold text-[#808080] hover:text-[#F5F2EB] cursor-pointer whitespace-nowrap"
          >
            전체 해제
          </button>
        )}
      </div>

      <div className="border-t border-b border-[rgba(245,242,235,0.10)] py-2.5">
        <svg
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          role="img"
          aria-label="2008년부터 2026년까지 K-Pop 세대 및 기획사 연대기 흐름"
          className="w-full h-auto select-none block"
        >
          {yTicks.map((val) => {
            const y = yForVal(val);
            return (
              <g key={`ygrid-${val}`}>
                <line
                  x1={PAD_L}
                  y1={y}
                  x2={SVG_W - PAD_R}
                  y2={y}
                  stroke="rgba(245,242,235,0.08)"
                  strokeWidth={1}
                />
                <text
                  x={PAD_L - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  fill="#9A9A9A"
                  fontSize={10}
                  className="tabular-nums"
                >
                  {val}편
                </text>
              </g>
            );
          })}

          <text
            x={PAD_L - 8}
            y={PAD_T + PLOT_H + 3.5}
            textAnchor="end"
            fill="#9A9A9A"
            fontSize={10}
            className="tabular-nums"
          >
            0편
          </text>

          <line
            x1={PAD_L}
            y1={PAD_T + PLOT_H}
            x2={SVG_W - PAD_R}
            y2={PAD_T + PLOT_H}
            stroke="rgba(245,242,235,0.22)"
            strokeWidth={1}
          />

          <g>
            {stackedPaths.map(({ layer, areaPath }) => {
              const isFocused = focusedLayerId === layer.id;
              const fillOpacity = focusedLayerId ? (isFocused ? 0.92 : 0.18) : 0.78;
              return (
                <path
                  key={layer.id}
                  d={areaPath}
                  fill={layer.color}
                  fillOpacity={fillOpacity}
                  stroke={isFocused ? 'rgba(245,242,235,0.65)' : '#141414'}
                  strokeWidth={isFocused ? 1.1 : 0.8}
                  onClick={() =>
                    setFocusedLayerId((prev) => (prev === layer.id ? null : layer.id))
                  }
                  className="cursor-pointer transition-opacity"
                />
              );
            })}
          </g>

          <rect
            x={focusedX - 10}
            y={PAD_T - 2}
            width={20}
            height={PLOT_H + 2}
            rx={2}
            fill="#F5F2EB"
            fillOpacity={0.05}
            className="pointer-events-none"
          />
          <line
            x1={focusedX}
            y1={PAD_T - 6}
            x2={focusedX}
            y2={PAD_T + PLOT_H}
            stroke="#F5F2EB"
            strokeWidth={1.3}
            strokeDasharray="3 2"
            strokeOpacity={0.8}
            className="pointer-events-none"
          />
          <rect
            x={Math.max(PAD_L, Math.min(SVG_W - PAD_R - 46, focusedX - 23))}
            y={PAD_T - 26}
            width={46}
            height={18}
            rx={3}
            fill="#F5F2EB"
            className="pointer-events-none"
          />
          <text
            x={Math.max(PAD_L + 23, Math.min(SVG_W - PAD_R - 23, focusedX))}
            y={PAD_T - 13.5}
            textAnchor="middle"
            fill="#141414"
            fontSize={10}
            fontWeight={800}
            className="tabular-nums pointer-events-none"
          >
            {focusedYear}
          </text>

          {streamData.map((pt, idx) => {
            const x = xForIdx(idx);
            const stepW = PLOT_W / Math.max(1, streamData.length - 1);
            const isFocused = pt.year === focusedYear;
            const showYearTick =
              streamData.length <= 10 ||
              pt.year === streamData[0].year ||
              pt.year === streamData[streamData.length - 1].year ||
              pt.year % 2 === 0 ||
              isFocused;

            return (
              <g key={`stream-col-${pt.year}`}>
                {showYearTick && (
                  <text
                    x={x}
                    y={SVG_H - 10}
                    textAnchor="middle"
                    fill={isFocused ? '#F5F2EB' : '#B3B3B3'}
                    fontSize={isFocused ? 11.5 : 10.5}
                    fontWeight={isFocused ? 800 : 600}
                    className="tabular-nums pointer-events-none"
                  >
                    {streamData.length > 10 ? `'${String(pt.year).slice(2)}` : pt.year}
                  </text>
                )}
                <circle
                  cx={x}
                  cy={yForVal(pt.totalVideos)}
                  r={isFocused ? 4.5 : 2.2}
                  fill={isFocused ? '#E50914' : '#F5F2EB'}
                  stroke="#141414"
                  strokeWidth={1}
                  className="pointer-events-none"
                />
                <rect
                  x={x - stepW / 2}
                  y={PAD_T - 8}
                  width={stepW}
                  height={PLOT_H + 34}
                  fill="transparent"
                  role="button"
                  tabIndex={0}
                  aria-label={`${pt.year}년 아카이브 ${pt.totalVideos}편`}
                  onMouseEnter={() => setFocusedYear(pt.year)}
                  onFocus={() => setFocusedYear(pt.year)}
                  onClick={() => setFocusedYear(pt.year)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setFocusedYear(pt.year);
                    }
                  }}
                  className="cursor-pointer focus:outline-none"
                />
              </g>
            );
          })}
        </svg>
      </div>

      {focusedPoint && (
        <div className="border-b border-[rgba(245,242,235,0.10)] py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] tabular-nums">
              <span className="text-[16px] font-black text-[#F5F2EB]">
                {focusedPoint.year}년
              </span>
              <span className="text-[#B3B3B3] font-bold">
                아카이브 {focusedPoint.totalVideos}편
              </span>
              {focusedPoint.eraCount > 0 && (
                <span className="text-[#F5C518] font-semibold">
                  컴백 · 활동 시기 {focusedPoint.eraCount}개
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-[#B3B3B3] tabular-nums">
              {focusedBreakdown.map((item) => (
                <span
                  key={item.id}
                  className="inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <span
                    aria-hidden="true"
                    className="w-2 h-2 rounded-full"
                    style={{ backgroundColor: item.color }}
                  />
                  <span>
                    {item.labelKo} {item.count}편
                  </span>
                </span>
              ))}
            </div>
          </div>

          {focusedGroupChips.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {focusedGroupChips.slice(0, 8).map((chip) => (
                <button
                  key={chip.groupId}
                  type="button"
                  onClick={() => onSelectYearFilter?.(chip.groupId, focusedPoint.year)}
                  className="px-2.5 py-1 rounded-[4px] bg-[#1C1C1C] hover:bg-[#282828] border border-white/10 text-[11px] font-bold text-[#F5F2EB] inline-flex items-center gap-1.5 cursor-pointer transition-colors tabular-nums"
                >
                  <span
                    aria-hidden="true"
                    className="w-1.5 h-1.5 rounded-full"
                    style={{ backgroundColor: chip.color }}
                  />
                  <span>{chip.shortTitle}</span>
                  <span className="text-[#808080]">{chip.count}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default GenerationChroniclePanel;
