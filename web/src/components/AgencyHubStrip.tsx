import { useEffect, useMemo, useRef } from 'react';
import { AlertCircle, Loader2, RotateCcw } from 'lucide-react';
import type {
  ActiveAgencyFilter,
  ActiveGroupFilter,
  AgencyId,
  GroupId,
  GroupMeta,
  RelationshipCatalog,
} from '../types/idol';
import {
  ANCHOR_GROUP_IDS,
  FLAGSHIP_GROUP_IDS,
  GENERATION_META,
  GROUP_FALLBACK_META,
  ORDERED_AGENCY_IDS,
  getGroupIdsInAgency,
  resolveAgencyMeta,
} from '../lib/formatters';
import { GroupLogoImg } from './BrandAssets';

export interface AgencyHubStripProps {
  groups: GroupMeta[];
  activeGroup: ActiveGroupFilter;
  activeAgency?: ActiveAgencyFilter;
  relationships?: RelationshipCatalog | null;
  onSelectGroup: (groupId: ActiveGroupFilter) => void;
  onSelectAgency?: (agencyId: ActiveAgencyFilter) => void;
  loadingGroupId?: GroupId | null;
  errorGroupId?: GroupId | null;
  errorMessage?: string | null;
  onRetryGroup?: (groupId: GroupId) => void;
}

function buildFallbackGroupMeta(id: GroupId): GroupMeta {
  const fb = GROUP_FALLBACK_META[id];
  return {
    group_id: id,
    agency_id: fb.agencyId,
    generation: fb.generation,
    is_anchor: fb.isAnchor,
    debut_date: `${fb.debutYear}-01-01`,
    years_label: fb.yearsLabel,
    title_ko: fb.titleKo,
    short_title: fb.shortTitle,
    title_en: fb.titleEn,
    fandom_name: fb.fandomName,
    lightstick_name: '',
    accent_color: fb.accentColor,
    logo_path: `brand/${id}.png`,
    summary_ko: '',
    members: [],
    platform_ecosystem: [],
    video_count: 0,
    era_count: 0,
    glossary_count: 0,
    roadmap_step_count: 4,
    self_variety_series_count: 0,
    category_counts: {
      self_variety: 0,
      mv_concept: 0,
      stage_perf: 0,
      live_vocal: 0,
      guest_variety: 0,
      behind_live: 0,
      meme_viral: 0,
      shorts_challenge: 0,
    },
  };
}

export function AgencyHubStrip({
  groups,
  activeGroup,
  activeAgency = 'all',
  relationships = null,
  onSelectGroup,
  onSelectAgency,
  loadingGroupId = null,
  errorGroupId = null,
  errorMessage = null,
  onRetryGroup,
}: AgencyHubStripProps) {
  const groupMap = useMemo(() => new Map(groups.map((g) => [g.group_id, g])), [groups]);
  const tileRefs = useRef<Partial<Record<ActiveGroupFilter, HTMLButtonElement | null>>>({});

  useEffect(() => {
    const activeEl = tileRefs.current[activeGroup];
    if (activeEl && typeof activeEl.scrollIntoView === 'function') {
      activeEl.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
        inline: 'center',
      });
    }
  }, [activeGroup]);

  const agenciesToRender: AgencyId[] =
    activeAgency === 'all' ? [...ORDERED_AGENCY_IDS] : [activeAgency];

  const agencySections = useMemo(
    () =>
      agenciesToRender.map((agencyId) => {
        const meta = resolveAgencyMeta(agencyId, relationships);
        const ids = getGroupIdsInAgency(agencyId, groups, relationships);
        const resolvedGroups = ids.map((id) => groupMap.get(id) ?? buildFallbackGroupMeta(id));
        return {
          agencyId,
          meta,
          groups: resolvedGroups,
        };
      }),
    [agenciesToRender, groupMap, groups, relationships]
  );

  const visibleGroups = agencySections.flatMap((sec) => sec.groups);
  const totalVideos = visibleGroups.reduce((sum, g) => sum + g.video_count, 0);
  const activeAgencyMeta =
    activeAgency !== 'all' ? resolveAgencyMeta(activeAgency, relationships) : null;

  const handleSelectAgency = (nextAgency: ActiveAgencyFilter) => {
    if (onSelectAgency) {
      onSelectAgency(nextAgency);
    } else {
      onSelectGroup('all');
    }
  };

  const renderGroupTile = (group: GroupMeta, useMobileWidth = false) => {
    const isActive = activeGroup === group.group_id;
    const isLoading = loadingGroupId === group.group_id;
    const hasError = errorGroupId === group.group_id;
    const accent = group.accent_color || GROUP_FALLBACK_META[group.group_id]?.accentColor || '#E50914';
    const isFlagship = FLAGSHIP_GROUP_IDS.has(group.group_id);
    const isAnchor = group.is_anchor || ANCHOR_GROUP_IDS.has(group.group_id);
    const genMeta = GENERATION_META[group.generation] ?? GENERATION_META['4th'];

    return (
      <button
        key={group.group_id}
        ref={(el) => {
          tileRefs.current[group.group_id] = el;
        }}
        type="button"
        role="tab"
        aria-selected={isActive}
        data-testid={`group-hub-tile-${group.group_id}`}
        onClick={() => onSelectGroup(group.group_id)}
        style={
          isActive
            ? { borderColor: accent, boxShadow: `0 6px 20px ${accent}33` }
            : isFlagship
              ? { borderColor: `${accent}66` }
              : undefined
        }
        className={`group relative overflow-hidden ${
          useMobileWidth ? 'shrink-0 min-w-[148px] sm:min-w-0' : 'min-w-0'
        } px-3 py-2.5 rounded-[6px] border text-left flex flex-col justify-between gap-1.5 transition-all cursor-pointer ${
          isActive
            ? 'bg-[#232323] text-white'
            : isFlagship
              ? 'bg-[#1C181B] hover:bg-[#231D22] text-[#F5F2EB]'
              : 'bg-[#181818] border-white/10 text-[#B3B3B3] hover:bg-[#202020] hover:border-white/25 hover:text-white'
        }`}
      >
        {(isActive || isFlagship) && (
          <span
            aria-hidden="true"
            className="absolute top-0 inset-x-0 h-[2px]"
            style={{ backgroundColor: accent }}
          />
        )}

        <div className="flex items-center justify-between gap-1.5 w-full">
          <span
            className="text-[10px] font-extrabold tabular-nums whitespace-nowrap"
            style={{ color: genMeta.color }}
          >
            {genMeta.shortKo} · {group.debut_date.slice(0, 4)}
          </span>

          <div className="flex items-center gap-1 shrink-0">
            {isFlagship ? (
              <span
                data-testid={`anchor-badge-${group.group_id}`}
                className="px-1.5 py-0.5 rounded-[3px] bg-[#E50914] text-white text-[9.5px] font-black leading-none whitespace-nowrap"
              >
                ★ 입덕 최애
              </span>
            ) : isAnchor ? (
              <span
                data-testid={`anchor-badge-${group.group_id}`}
                className="px-1.5 py-0.5 rounded-[3px] bg-[#F5C518]/18 border border-[#F5C518]/40 text-[#F5C518] text-[9.5px] font-extrabold leading-none whitespace-nowrap"
              >
                ★ 대표
              </span>
            ) : null}

            {isLoading ? (
              <Loader2
                className="w-3.5 h-3.5 text-[#E50914] animate-spin shrink-0"
                aria-label="불러오는 중"
              />
            ) : hasError ? (
              <AlertCircle
                className="w-3.5 h-3.5 text-[#F5C518] shrink-0"
                aria-label="불러오기 오류"
              />
            ) : (
              !isAnchor && (
                <span
                  aria-hidden="true"
                  className="w-2 h-2 rounded-full shrink-0 transition-transform group-hover:scale-125"
                  style={{ backgroundColor: accent }}
                />
              )
            )}
          </div>
        </div>

        <div className="h-9 flex items-center justify-start">
          <GroupLogoImg
            groupId={group.group_id}
            height={30}
            className="max-w-[122px] max-h-8 w-auto object-contain"
          />
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums w-full">
          <span className="font-bold text-[#F5F2EB] truncate">{group.short_title}</span>
          {group.video_count > 0 && (
            <span className="text-[#808080] shrink-0">{group.video_count}편</span>
          )}
        </div>
      </button>
    );
  };

  return (
    <section
      aria-label="5대 기획사 27개 K-Pop 그룹 허브 선택"
      data-testid="agency-hub-strip"
      className="relative z-10 max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-10 space-y-3"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[11px] font-extrabold tracking-[0.14em] uppercase text-[#E50914] shrink-0">
            5대 기획사 · 27그룹
          </span>
          <span
            data-testid="agency-meaning-line"
            className="text-[12px] text-[#B3B3B3] truncate"
          >
            {activeAgencyMeta
              ? activeAgencyMeta.meaning_ko
              : '기획사 또는 그룹을 선택해 입덕 코스·타임라인·덕질 사전을 탐색하세요'}
          </span>
        </div>

        <button
          ref={(el) => {
            tileRefs.current.all = el;
          }}
          type="button"
          data-testid="group-hub-tile-all"
          aria-pressed={activeGroup === 'all'}
          onClick={() => onSelectGroup('all')}
          className={`self-start sm:self-auto min-h-[30px] px-3 rounded-[4px] border text-[11.5px] font-extrabold whitespace-nowrap inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
            activeGroup === 'all'
              ? 'bg-[#F5F2EB] border-[#F5F2EB] text-[#141414]'
              : 'bg-[#181818] border-white/12 text-[#B3B3B3] hover:text-white'
          }`}
        >
          <span>{activeAgencyMeta ? `${activeAgencyMeta.short_title} 전체` : '전체 27그룹'}</span>
          {totalVideos > 0 && (
            <span className="opacity-75 tabular-nums">({totalVideos.toLocaleString()}편)</span>
          )}
        </button>
      </div>

      {/* Row 1: 5-Agency Switcher Pills */}
      <div
        role="group"
        aria-label="기획사 필터"
        data-scroll-rail="true"
        className="w-full max-w-full overflow-x-auto sm:overflow-visible no-scrollbar flex items-center sm:flex-wrap gap-2 pb-0.5"
      >
        <button
          type="button"
          data-testid="agency-pill-all"
          aria-pressed={activeAgency === 'all'}
          onClick={() => handleSelectAgency('all')}
          className={`min-h-[34px] px-3.5 rounded-full text-[12px] font-extrabold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 border transition-colors cursor-pointer ${
            activeAgency === 'all'
              ? 'bg-[#E50914] border-[#E50914] text-white shadow-[0_4px_14px_rgba(229,9,20,0.28)]'
              : 'bg-[#181818] border-white/12 text-[#B3B3B3] hover:bg-[#232323] hover:text-white'
          }`}
        >
          <span>전체 5대 기획사 (27)</span>
        </button>

        {ORDERED_AGENCY_IDS.map((aId) => {
          const meta = resolveAgencyMeta(aId, relationships);
          const memberCount = getGroupIdsInAgency(aId, groups, relationships).length;
          const isSelected = activeAgency === aId;
          return (
            <button
              key={aId}
              type="button"
              data-testid={`agency-pill-${aId}`}
              aria-pressed={isSelected}
              onClick={() => handleSelectAgency(aId)}
              style={
                isSelected
                  ? {
                      borderColor: meta.accent_color,
                      backgroundColor: 'rgba(35, 35, 35, 0.96)',
                      boxShadow: `0 4px 16px ${meta.accent_color}26`,
                    }
                  : undefined
              }
              className={`min-h-[34px] px-3.5 rounded-full text-[12px] font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 border transition-colors cursor-pointer ${
                isSelected
                  ? 'text-white'
                  : 'bg-[#181818] border-white/12 text-[#B3B3B3] hover:bg-[#232323] hover:text-white'
              }`}
            >
              <span
                aria-hidden="true"
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: meta.accent_color }}
              />
              <span>{meta.short_title}</span>
              <span className="text-[11px] opacity-75 tabular-nums">({memberCount})</span>
            </button>
          );
        })}
      </div>

      {/* Row 2: 5-Agency Organized Group Grids (all 27 groups cleanly visible on desktop; swipe rail per agency on mobile) */}
      <div role="tablist" aria-label="아이돌 그룹 허브" className="space-y-3">
        {agencySections.map((sec) => (
          <div
            key={sec.agencyId}
            data-testid={`agency-section-${sec.agencyId}`}
            className="space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2 px-0.5">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  aria-hidden="true"
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: sec.meta.accent_color }}
                />
                <span className="text-[11.5px] font-extrabold text-[#F5F2EB] tracking-tight truncate">
                  {sec.meta.title_ko}
                </span>
                <span className="text-[11px] text-[#808080] tabular-nums shrink-0">
                  {sec.groups.length}그룹
                </span>
              </div>
            </div>

            <div
              data-scroll-rail="true"
              className="w-full max-w-full overflow-x-auto sm:overflow-visible no-scrollbar flex items-stretch gap-2.5 pb-1 sm:grid sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6"
            >
              {sec.groups.map((g) => renderGroupTile(g, true))}
            </div>
          </div>
        ))}
      </div>

      {errorGroupId && errorMessage && (
        <div
          role="alert"
          data-testid="group-hub-error-banner"
          className="rounded-[6px] bg-[#241B1B] border border-[#E50914]/45 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[12px]"
        >
          <div className="flex items-center gap-2 text-[#F5F2EB] min-w-0">
            <AlertCircle className="w-4 h-4 text-[#E50914] shrink-0" />
            <span className="truncate">
              <strong>{GROUP_FALLBACK_META[errorGroupId]?.shortTitle ?? errorGroupId}</strong>{' '}
              데이터를 불러오지 못했습니다: {errorMessage}
            </span>
          </div>
          {onRetryGroup && (
            <button
              type="button"
              data-testid={`retry-group-load-${errorGroupId}`}
              onClick={() => onRetryGroup(errorGroupId)}
              className="min-h-[32px] px-3 rounded-[4px] bg-[#E50914] hover:bg-[#F6121D] text-white text-[12px] font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>다시 불러오기</span>
            </button>
          )}
        </div>
      )}
    </section>
  );
}

export default AgencyHubStrip;
