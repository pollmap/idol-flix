import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, GitBranch, Info, Sparkles, Tag } from 'lucide-react';
import type {
  ActiveAgencyFilter,
  GroupBundle,
  GroupId,
  GroupMeta,
  GroupRelationship,
  RelationshipCatalog,
  RelationshipType,
} from '../../types/idol';
import {
  GROUP_AGENCY_BY_ID,
  GROUP_FALLBACK_META,
  ORDERED_AGENCY_IDS,
  ORDERED_GROUP_IDS,
  RELATIONSHIP_TYPE_META,
  resolveAgencyMeta,
  resolveGroupShortTitle,
} from '../../lib/formatters';
import { AgencyBadgePill, GroupBadgePill } from '../BrandAssets';
import type { DetailTarget } from '../DetailModal';

export interface UniverseLineagePanelProps {
  groups: GroupMeta[];
  relationships: RelationshipCatalog;
  loadedGroup: GroupBundle | null;
  activeAgency?: ActiveAgencyFilter;
  onOpenDetail: (target: DetailTarget) => void;
  onSelectGroup?: (groupId: GroupId) => void;
}

const RELATION_FILTERS: ReadonlyArray<{ id: RelationshipType | 'all'; labelKo: string }> = [
  { id: 'all', labelKo: '전체 연결' },
  { id: 'direct_lineage', labelKo: '직계 계보' },
  { id: 'agency_sibling', labelKo: '소속사 자매·형제' },
  { id: 'survival_alumni', labelKo: '서바이벌 동문' },
  { id: 'producer_creative', labelKo: '제작·자컨 문법' },
  { id: 'challenge_collab', labelKo: '챌린지·합동 무대' },
  { id: 'gen_peer', labelKo: '동시대 동료' },
  { id: 'variety_crossover', labelKo: '예능·챌린지 교차' },
  { id: 'concept_twin', labelKo: '콘셉트·음악 결' },
];

const SVG_W = 920;
const SVG_H = 520;

const GROUP_ANCHORS: Record<GroupId, { x: number; y: number }> = {
  // STARSHIP (top-left)
  kiiikiii: { x: 96, y: 92 },
  ive: { x: 218, y: 92 },
  monsta_x: { x: 156, y: 164 },
  // HYBE (top-right)
  bts: { x: 382, y: 74 },
  seventeen: { x: 516, y: 74 },
  txt: { x: 650, y: 74 },
  enhypen: { x: 794, y: 74 },
  newjeans: { x: 382, y: 156 },
  illit: { x: 516, y: 156 },
  boynextdoor: { x: 656, y: 156 },
  tws: { x: 794, y: 156 },
  // SM (middle-left)
  shinee: { x: 96, y: 274 },
  red_velvet: { x: 234, y: 274 },
  nct_dream: { x: 372, y: 274 },
  aespa: { x: 96, y: 344 },
  riize: { x: 234, y: 344 },
  hearts2hearts: { x: 372, y: 344 },
  // JYP (middle-right)
  twice: { x: 576, y: 274 },
  stray_kids: { x: 752, y: 274 },
  itzy: { x: 576, y: 344 },
  nmixx: { x: 752, y: 344 },
  // YG & Premier (bottom full width)
  blackpink: { x: 102, y: 462 },
  babymonster: { x: 256, y: 462 },
  izone: { x: 404, y: 462 },
  stayc: { x: 540, y: 462 },
  idle: { x: 676, y: 462 },
  zb1: { x: 816, y: 462 },
};

const AGENCY_ZONES = [
  { id: 'starship' as const, x: 18, y: 18, w: 280, h: 176, labelX: 32, labelY: 38 },
  { id: 'hybe' as const, x: 312, y: 18, w: 590, h: 176, labelX: 326, labelY: 38 },
  { id: 'sm' as const, x: 18, y: 210, w: 438, h: 168, labelX: 32, labelY: 230 },
  { id: 'jyp' as const, x: 472, y: 210, w: 430, h: 168, labelX: 486, labelY: 230 },
  { id: 'yg_premier' as const, x: 18, y: 394, w: 884, h: 108, labelX: 32, labelY: 414 },
];

function buildCurvedPath(fromId: GroupId, toId: GroupId, idx: number): { d: string } {
  const a = GROUP_ANCHORS[fromId];
  const b = GROUP_ANCHORS[toId];
  if (!a || !b) return { d: '' };
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.max(1, Math.hypot(dx, dy));
  const sign = idx % 2 === 0 ? 1 : -1;
  const bow = Math.min(46, Math.max(16, dist * 0.14)) * sign;
  const cx = (a.x + b.x) / 2 + (-dy / dist) * bow;
  const cy = (a.y + b.y) / 2 + (dx / dist) * bow;
  return {
    d: `M${a.x} ${a.y} Q${cx.toFixed(1)} ${cy.toFixed(1)} ${b.x} ${b.y}`,
  };
}

export function UniverseLineagePanel({
  groups,
  relationships,
  loadedGroup,
  activeAgency = 'all',
  onOpenDetail,
  onSelectGroup,
}: UniverseLineagePanelProps) {
  const [relationFilter, setRelationFilter] = useState<RelationshipType | 'all'>('all');
  const [focusedGroupId, setFocusedGroupId] = useState<GroupId | null>(
    () => loadedGroup?.group_id ?? null
  );
  const [selectedRelId, setSelectedRelId] = useState<string | null>(null);

  useEffect(() => {
    if (loadedGroup) {
      setFocusedGroupId(loadedGroup.group_id);
      setSelectedRelId(null);
    } else {
      setFocusedGroupId(null);
      setSelectedRelId(null);
    }
  }, [loadedGroup?.group_id]);

  const countsByType = useMemo(() => {
    const counts: Record<RelationshipType, number> = {
      agency_sibling: 0,
      direct_lineage: 0,
      gen_peer: 0,
      variety_crossover: 0,
      concept_twin: 0,
      survival_alumni: 0,
      producer_creative: 0,
      challenge_collab: 0,
    };
    for (const rel of relationships.relationships) {
      if (counts[rel.relationship_type] !== undefined) {
        counts[rel.relationship_type] += 1;
      }
    }
    return counts;
  }, [relationships.relationships]);

  const visibleRelationships = useMemo(() => {
    return relationships.relationships.filter((rel) => {
      if (relationFilter !== 'all' && rel.relationship_type !== relationFilter) return false;
      if (focusedGroupId) {
        return rel.source_group_id === focusedGroupId || rel.target_group_id === focusedGroupId;
      }
      if (activeAgency !== 'all') {
        return (
          GROUP_AGENCY_BY_ID[rel.source_group_id] === activeAgency ||
          GROUP_AGENCY_BY_ID[rel.target_group_id] === activeAgency
        );
      }
      return true;
    });
  }, [activeAgency, focusedGroupId, relationFilter, relationships.relationships]);

  const fallbackAllByType = useMemo(
    () =>
      relationships.relationships.filter(
        (rel) => relationFilter === 'all' || rel.relationship_type === relationFilter
      ),
    [relationFilter, relationships.relationships]
  );

  const displayedRelationships =
    visibleRelationships.length > 0 ? visibleRelationships : fallbackAllByType;

  const activeRelationship: GroupRelationship | null = useMemo(() => {
    if (selectedRelId) {
      const exact = displayedRelationships.find((r) => r.id === selectedRelId);
      if (exact) return exact;
      const globalExact = relationships.relationships.find((r) => r.id === selectedRelId);
      if (globalExact) return globalExact;
    }
    return displayedRelationships[0] ?? relationships.relationships[0] ?? null;
  }, [displayedRelationships, relationships.relationships, selectedRelId]);

  const connectedGroupSet = useMemo(() => {
    const set = new Set<GroupId>();
    if (focusedGroupId) {
      set.add(focusedGroupId);
      for (const rel of displayedRelationships) {
        set.add(rel.source_group_id);
        set.add(rel.target_group_id);
      }
    } else if (activeRelationship) {
      set.add(activeRelationship.source_group_id);
      set.add(activeRelationship.target_group_id);
    }
    return set;
  }, [activeRelationship, displayedRelationships, focusedGroupId]);

  const pairFrequency = useMemo(() => {
    const counts = new Map<string, number>();
    for (const rel of displayedRelationships) {
      const pairKey = [rel.source_group_id, rel.target_group_id].sort().join(':');
      counts.set(pairKey, (counts.get(pairKey) ?? 0) + 1);
    }
    return counts;
  }, [displayedRelationships]);

  const totalCount = relationships.relationships.length;

  return (
    <div data-testid="atlas-lineage-panel" className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-1.5 max-w-[780px]">
          <p className="text-[11px] font-bold tracking-[0.14em] uppercase text-[#808080] tabular-nums">
            03 · AGENCY &amp; GENERATION LINEAGE · {totalCount} LINKS
          </p>
          <h3 className="text-[18px] sm:text-[22px] font-black text-[#F5F2EB] tracking-tight leading-snug break-keep">
            {loadedGroup
              ? `${resolveGroupShortTitle(loadedGroup.group_id, groups)} 기획사 · 세대 계보 관계도`
              : '03 기획사 · 세대 · 멤버 계보 관계도'}
          </h3>
          <p className="text-[13px] text-[#B3B3B3] leading-relaxed break-keep">
            아이즈원→아이브 직계 멤버, 스타쉽·하이브·SM·JYP·YG 자매/형제 계보와 5세대 동시대·챌린지 교차 연결을 누르고, 대표 연결 영상으로 바로 이동하세요.
          </p>
        </div>

        {focusedGroupId && !loadedGroup && (
          <button
            type="button"
            onClick={() => {
              setFocusedGroupId(null);
              setSelectedRelId(null);
            }}
            className="self-start lg:self-auto min-h-[34px] px-3 rounded-[4px] bg-[#242424] hover:bg-[#323232] border border-white/12 text-[12px] font-bold text-[#F5F2EB] cursor-pointer whitespace-nowrap"
          >
            전체 27그룹 관계 보기
          </button>
        )}
      </div>

      <div
        role="group"
        aria-label="계보 연결 성격 필터"
        className="flex flex-wrap items-center gap-1.5"
      >
        {RELATION_FILTERS.map((opt) => {
          const isSelected = relationFilter === opt.id;
          const count = opt.id === 'all' ? totalCount : countsByType[opt.id];
          const color =
            opt.id === 'all' ? '#E50914' : RELATIONSHIP_TYPE_META[opt.id].color;
          return (
            <button
              key={opt.id}
              type="button"
              data-testid={`rel-filter-${opt.id}`}
              aria-pressed={isSelected}
              onClick={() => {
                setRelationFilter(opt.id);
                setSelectedRelId(null);
              }}
              className={`min-h-[32px] px-3 rounded-full text-[12px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap border ${
                isSelected
                  ? 'bg-[#F5F2EB] border-[#F5F2EB] text-[#141414]'
                  : 'bg-[#181818] border-white/10 text-[#B3B3B3] hover:bg-[#242424] hover:text-white'
              }`}
            >
              {opt.id !== 'all' && (
                <span
                  aria-hidden="true"
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: color }}
                />
              )}
              <span>{opt.labelKo}</span>
              <span className="text-[11px] opacity-75 tabular-nums">({count})</span>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-7 bg-[#0E0E0E] border border-[rgba(245,242,235,0.12)] rounded-[6px] p-2.5 sm:p-3 flex flex-col justify-between gap-3">
          <svg
            viewBox={`0 0 ${SVG_W} ${SVG_H}`}
            role="img"
            aria-label="5대 기획사 27그룹 K-Pop 계보 관계도"
            className="w-full h-auto select-none block"
          >
            {AGENCY_ZONES.map((zone) => {
              const aMeta = resolveAgencyMeta(zone.id, relationships);
              const isZoneActive = activeAgency === 'all' || activeAgency === zone.id;
              return (
                <g key={zone.id} opacity={isZoneActive ? 1 : 0.42}>
                  <rect
                    x={zone.x}
                    y={zone.y}
                    width={zone.w}
                    height={zone.h}
                    rx={8}
                    fill="#141414"
                    fillOpacity={0.85}
                    stroke={aMeta.accent_color}
                    strokeOpacity={activeAgency === zone.id ? 0.55 : 0.22}
                    strokeWidth={1.2}
                    strokeDasharray="4 3"
                  />
                  <text
                    x={zone.labelX}
                    y={zone.labelY}
                    fill={aMeta.accent_color}
                    fontSize={11}
                    fontWeight={800}
                    className="pointer-events-none"
                  >
                    {aMeta.title_ko}
                  </text>
                </g>
              );
            })}

            {displayedRelationships.map((rel, idx) => {
              const isSelected = activeRelationship?.id === rel.id;
              const typeMeta = RELATIONSHIP_TYPE_META[rel.relationship_type];
              const { d } = buildCurvedPath(rel.source_group_id, rel.target_group_id, idx);
              if (!d) return null;
              const touchesFocus =
                !focusedGroupId ||
                rel.source_group_id === focusedGroupId ||
                rel.target_group_id === focusedGroupId;

              return (
                <g key={rel.id}>
                  <path
                    d={d}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={14}
                    role="button"
                    tabIndex={0}
                    aria-label={`${rel.label_ko}: ${rel.title_ko}`}
                    onClick={() => setSelectedRelId(rel.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedRelId(rel.id);
                      }
                    }}
                    className="cursor-pointer focus:outline-none"
                  />
                  <path
                    d={d}
                    fill="none"
                    data-testid={`rel-link-${rel.id}`}
                    stroke={typeMeta.color}
                    strokeWidth={isSelected ? 3.2 : touchesFocus ? 1.8 : 1.1}
                    strokeOpacity={isSelected ? 1 : touchesFocus ? 0.6 : 0.22}
                    strokeDasharray={
                      rel.relationship_type === 'concept_twin' ? '4 3' : undefined
                    }
                    className="pointer-events-none transition-opacity"
                  />
                </g>
              );
            })}

            {ORDERED_GROUP_IDS.map((gid) => {
              const pos = GROUP_ANCHORS[gid];
              if (!pos) return null;
              const meta = groups.find((g) => g.group_id === gid);
              const fb = GROUP_FALLBACK_META[gid];
              const label = meta?.short_title ?? fb.shortTitle;
              const accent = meta?.accent_color ?? fb.accentColor;
              const isFocused = focusedGroupId === gid;
              const isHighlighted =
                isFocused ||
                connectedGroupSet.has(gid) ||
                activeAgency === GROUP_AGENCY_BY_ID[gid];

              const pillW = Math.max(82, Math.min(124, label.length * 11 + 24));
              const pillH = 26;

              return (
                <g
                  key={gid}
                  data-testid={`rel-group-${gid}`}
                  role="button"
                  tabIndex={0}
                  aria-pressed={isFocused}
                  aria-label={`${label} 연결 관계 보기`}
                  onClick={() => {
                    setFocusedGroupId((prev) =>
                      prev === gid && !loadedGroup ? null : gid
                    );
                    setSelectedRelId(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setFocusedGroupId((prev) =>
                        prev === gid && !loadedGroup ? null : gid
                      );
                      setSelectedRelId(null);
                    }
                  }}
                  className="cursor-pointer focus:outline-none"
                  opacity={
                    focusedGroupId
                      ? isHighlighted
                        ? 1
                        : 0.34
                      : activeAgency !== 'all'
                        ? activeAgency === GROUP_AGENCY_BY_ID[gid] || connectedGroupSet.has(gid)
                          ? 1
                          : 0.44
                        : 1
                  }
                >
                  <rect
                    x={pos.x - pillW / 2}
                    y={pos.y - pillH / 2}
                    width={pillW}
                    height={pillH}
                    rx={5}
                    fill={isFocused ? '#F5F2EB' : '#1B1B1B'}
                    stroke={isFocused ? '#FFFFFF' : accent}
                    strokeWidth={isFocused ? 2 : 1.2}
                  />
                  <circle
                    cx={pos.x - pillW / 2 + 10}
                    cy={pos.y}
                    r={3}
                    fill={accent}
                    className="pointer-events-none"
                  />
                  <text
                    x={pos.x + 5}
                    y={pos.y + 4}
                    textAnchor="middle"
                    fill={isFocused ? '#141414' : '#F5F2EB'}
                    fontSize={10.5}
                    fontWeight={800}
                    className="pointer-events-none"
                  >
                    {label}
                  </text>
                </g>
              );
            })}
          </svg>

          <div className="pt-2 border-t border-white/8 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-[#808080] tabular-nums">
              <span>연결 계보 목록</span>
              <span>{displayedRelationships.length}건 연결</span>
            </div>
            <div
              role="list"
              aria-label="연결 계보 목록"
              className="flex items-center sm:flex-wrap gap-1.5 overflow-x-auto sm:overflow-x-visible sm:max-h-[148px] sm:overflow-y-auto no-scrollbar pb-0.5"
            >
            {displayedRelationships.map((rel) => {
              const isSelected = activeRelationship?.id === rel.id;
              const typeMeta = RELATIONSHIP_TYPE_META[rel.relationship_type];
              const fromShort = resolveGroupShortTitle(rel.source_group_id, groups);
              const toShort = resolveGroupShortTitle(rel.target_group_id, groups);
              const pairKey = [rel.source_group_id, rel.target_group_id].sort().join(':');
              const isMultiEdgePair = (pairFrequency.get(pairKey) ?? 0) > 1;
              return (
                <button
                  key={`pill-${rel.id}`}
                  type="button"
                  data-testid={`rel-item-${rel.id}`}
                  aria-pressed={isSelected}
                  onClick={() => setSelectedRelId(rel.id)}
                  className={`shrink-0 px-2.5 py-1.5 rounded-[4px] text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap border ${
                    isSelected
                      ? 'bg-[#F5F2EB] border-[#F5F2EB] text-[#141414]'
                      : 'bg-[#181818] border-white/10 text-[#D2D2D2] hover:bg-[#232323]'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: typeMeta.color }}
                  />
                  <span>
                    {fromShort} {rel.bidirectional ? '↔' : '→'} {toShort}
                    {isMultiEdgePair ? ` · ${rel.label_ko}` : ''}
                  </span>
                </button>
              );
            })}
            </div>
          </div>
        </div>

        <div
          data-testid="rel-inspector"
          className="lg:col-span-5 bg-[#161616] border border-[rgba(245,242,235,0.12)] rounded-[6px] p-4 sm:p-5 flex flex-col justify-between gap-4"
        >
          {activeRelationship ? (
            <>
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[4px] text-[11px] font-extrabold border border-white/10"
                    style={{
                      backgroundColor:
                        RELATIONSHIP_TYPE_META[activeRelationship.relationship_type]?.softBg,
                      color: RELATIONSHIP_TYPE_META[activeRelationship.relationship_type]?.color,
                    }}
                  >
                    <GitBranch className="w-3.5 h-3.5 shrink-0" />
                    <span>{activeRelationship.label_ko}</span>
                  </span>

                  <span className="text-[11px] font-bold text-[#F5C518] tabular-nums">
                    연결 강도 {'★'.repeat(Math.max(1, Math.min(5, Math.round(activeRelationship.strength / 2))))}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectGroup?.(activeRelationship.source_group_id)}
                    className="cursor-pointer hover:opacity-85 transition-opacity"
                  >
                    <GroupBadgePill
                      groupId={activeRelationship.source_group_id}
                      label={resolveGroupShortTitle(activeRelationship.source_group_id, groups)}
                      size="md"
                    />
                  </button>
                  <span className="text-[#808080] font-bold text-[13px]">
                    {activeRelationship.bidirectional ? '↔' : '→'}
                  </span>
                  <button
                    type="button"
                    onClick={() => onSelectGroup?.(activeRelationship.target_group_id)}
                    className="cursor-pointer hover:opacity-85 transition-opacity"
                  >
                    <GroupBadgePill
                      groupId={activeRelationship.target_group_id}
                      label={resolveGroupShortTitle(activeRelationship.target_group_id, groups)}
                      size="md"
                    />
                  </button>
                </div>

                <div className="space-y-1.5">
                  <h4 className="text-[16px] sm:text-[18px] font-black text-[#F5F2EB] leading-snug break-keep">
                    {activeRelationship.title_ko}
                  </h4>
                  <p
                    data-testid="rel-meaning-ko"
                    className="text-[13px] text-[#D2D2D2] leading-relaxed break-keep"
                  >
                    {activeRelationship.meaning_ko}
                  </p>
                </div>

                {activeRelationship.shared_context.length > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-white/8">
                    <div className="flex items-center gap-1.5 text-[11.5px] font-bold text-[#808080]">
                      <Tag className="w-3.5 h-3.5" />
                      <span>공통 맥락 · 키워드</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {activeRelationship.shared_context.map((ctx) => (
                        <span
                          key={ctx}
                          className="px-2 py-0.5 rounded-[4px] bg-[#222222] border border-white/10 text-[11.5px] font-semibold text-[#F5F2EB]"
                        >
                          {ctx}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {activeRelationship.bridge_videos.length > 0 && (
                  <div className="space-y-2 pt-2 border-t border-white/8">
                    <div className="flex items-center gap-1.5 text-[11.5px] font-bold text-[#808080]">
                      <Sparkles className="w-3.5 h-3.5 text-[#F5C518]" />
                      <span>연결 대표 영상 (클릭하여 상세·재생)</span>
                    </div>

                    <div className="space-y-2">
                      {activeRelationship.bridge_videos.map((br) => (
                        <button
                          key={`${br.group_id}-${br.video_id}`}
                          type="button"
                          data-testid={`rel-bridge-${br.group_id}-${br.video_id}`}
                          onClick={() =>
                            onOpenDetail({
                              groupId: br.group_id,
                              videoId: br.video_id,
                              previewTitle: br.title_ko,
                            })
                          }
                          className="w-full text-left p-2.5 rounded-[5px] bg-[#1F1F1F] hover:bg-[#292929] border border-white/10 hover:border-white/25 transition-colors flex items-center justify-between gap-2.5 cursor-pointer"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <GroupBadgePill
                                groupId={br.group_id}
                                label={resolveGroupShortTitle(br.group_id, groups)}
                                size="sm"
                              />
                              <span className="text-[11px] font-semibold text-[#F5C518]">
                                {br.role_ko}
                              </span>
                            </div>
                            <p className="text-[13px] font-bold text-white truncate">
                              {br.title_ko}
                            </p>
                          </div>
                          <span className="shrink-0 inline-flex items-center gap-1 text-[11px] font-bold text-[#E5E5E5]">
                            <Info className="w-3.5 h-3.5" />
                            <ArrowRight className="w-3.5 h-3.5 text-[#E50914]" />
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-white/8 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-[#808080]">소속 기획사</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <AgencyBadgePill
                    agencyId={GROUP_AGENCY_BY_ID[activeRelationship.source_group_id]}
                    size="sm"
                  />
                  {GROUP_AGENCY_BY_ID[activeRelationship.source_group_id] !==
                    GROUP_AGENCY_BY_ID[activeRelationship.target_group_id] && (
                    <AgencyBadgePill
                      agencyId={GROUP_AGENCY_BY_ID[activeRelationship.target_group_id]}
                      size="sm"
                    />
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="py-12 text-center space-y-2">
              <p className="text-[14px] font-bold text-[#F5F2EB]">
                선택한 조건의 연결 계보가 없습니다.
              </p>
              <p className="text-[12px] text-[#808080]">
                상단 연결 필터를 &lsquo;전체 연결&rsquo;로 바꾸어 27그룹 계보를 살펴보세요.
              </p>
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-1">
        {ORDERED_AGENCY_IDS.map((aId) => {
          const meta = resolveAgencyMeta(aId, relationships);
          return (
            <div
              key={aId}
              className="rounded-[5px] bg-[#161616] border border-white/8 p-3 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <AgencyBadgePill agencyId={aId} label={meta.short_title} size="sm" />
                <span className="text-[11px] text-[#808080] tabular-nums">
                  {meta.group_ids.length}그룹
                </span>
              </div>
              <p className="text-[11.5px] text-[#B3B3B3] leading-relaxed line-clamp-2 break-keep">
                {meta.core_dna}
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default UniverseLineagePanel;
