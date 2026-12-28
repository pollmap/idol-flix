import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Compass,
  ExternalLink,
  HeartHandshake,
  ListVideo,
  Loader2,
  MessageCircle,
  Play,
  RotateCcw,
  Sparkles,
  Users,
} from 'lucide-react';
import type {
  ActiveAgencyFilter,
  AgencyId,
  GroupBundle,
  GroupId,
  GroupMeta,
  IdolVideo,
  PlatformEcosystemItem,
  RelationshipCatalog,
  YouTubeLinkPlan,
  YouTubeUrlMode,
} from '../types/idol';
import {
  ANCHOR_GROUP_IDS,
  FLAGSHIP_GROUP_IDS,
  GENERATION_META,
  GROUP_FALLBACK_META,
  ORDERED_AGENCY_IDS,
  ORDERED_GROUP_IDS,
  getGroupIdsInAgency,
  resolveAgencyMeta,
  resolveGroupAgencyId,
} from '../lib/formatters';
import { buildQueueLinkPlan, buildSeriesLinkPlan, buildWatchUrl } from '../lib/youtubeLink';
import { AgencyBadgePill, GroupLogoImg } from './BrandAssets';
import { VideoCard } from './VideoCard';
import type { DetailTarget } from './DetailModal';

export interface OnboardingCourseViewProps {
  groups: GroupMeta[];
  relationships?: RelationshipCatalog | null;
  loadedGroups: Partial<Record<GroupId, GroupBundle>>;
  activeGroup: GroupId;
  activeAgency: ActiveAgencyFilter;
  loadingGroupId?: GroupId | null;
  errorGroupId?: GroupId | null;
  errorMessage?: string | null;
  urlMode: YouTubeUrlMode;
  onSelectGroup: (groupId: GroupId) => void;
  onSelectAgency: (agencyId: ActiveAgencyFilter) => void;
  onRetryGroup?: (groupId: GroupId) => void;
  onOpenDetail: (target: DetailTarget) => void;
  onOpenQueueSheet: (plan: YouTubeLinkPlan, title: string) => void;
  onJumpToMemberTimeline: (groupId: GroupId, memberName: string) => void;
}

const PLATFORM_LABELS: Record<PlatformEcosystemItem['platform'], string> = {
  weverse: 'Weverse',
  bubble: 'Bubble',
  fromm: 'fromm',
  youtube: 'YouTube',
  instagram: 'Instagram',
  tiktok: 'TikTok',
  x: 'X (구 트위터)',
};

export function OnboardingCourseView({
  groups,
  relationships = null,
  loadedGroups,
  activeGroup,
  activeAgency,
  loadingGroupId = null,
  errorGroupId = null,
  errorMessage = null,
  urlMode,
  onSelectGroup,
  onSelectAgency,
  onRetryGroup,
  onOpenDetail,
  onOpenQueueSheet,
  onJumpToMemberTimeline,
}: OnboardingCourseViewProps) {
  const [selectedStepNum, setSelectedStepNum] = useState<1 | 2 | 3 | 4>(1);

  useEffect(() => {
    setSelectedStepNum(1);
  }, [activeGroup]);

  const groupMap = useMemo(() => new Map(groups.map((g) => [g.group_id, g])), [groups]);
  const bundle = loadedGroups[activeGroup];
  const groupMeta = groupMap.get(activeGroup) ?? bundle?.meta;
  const fallback = GROUP_FALLBACK_META[activeGroup];

  const agencyGroupIds = useMemo(() => {
    if (activeAgency === 'all') return [...ORDERED_GROUP_IDS];
    return getGroupIdsInAgency(activeAgency, groups, relationships);
  }, [activeAgency, groups, relationships]);

  const videoMap = useMemo(() => {
    const map = new Map<string, IdolVideo>();
    if (bundle) {
      for (const v of bundle.catalog.videos) {
        map.set(v.video_id, v);
      }
    }
    return map;
  }, [bundle]);

  const memberNameById = useMemo(() => {
    const map = new Map<string, { name: string; emoji: string; color: string }>();
    for (const m of groupMeta?.members ?? []) {
      map.set(m.member_id, {
        name: m.name_ko,
        emoji: m.emoji,
        color: m.representative_color,
      });
      map.set(m.name_ko, {
        name: m.name_ko,
        emoji: m.emoji,
        color: m.representative_color,
      });
    }
    return map;
  }, [groupMeta?.members]);

  const allCourseVideos = useMemo(() => {
    if (!bundle) return [];
    const seen = new Set<string>();
    const out: IdolVideo[] = [];
    for (const step of bundle.roadmap.steps) {
      for (const vid of step.recommended_video_ids) {
        const video = videoMap.get(vid);
        if (video && !seen.has(vid)) {
          seen.add(vid);
          out.push(video);
        }
      }
    }
    return out;
  }, [bundle, videoMap]);

  const fullCoursePlan = useMemo(() => {
    if (allCourseVideos.length === 0) return null;
    return buildQueueLinkPlan(allCourseVideos, {
      titleKo: `${groupMeta?.short_title ?? fallback.shortTitle} 4단계 입덕 코스`,
      urlMode,
      labelPrefix: `${groupMeta?.short_title ?? fallback.shortTitle} 입덕 코스`,
    });
  }, [allCourseVideos, fallback.shortTitle, groupMeta?.short_title, urlMode]);

  const accent = groupMeta?.accent_color ?? fallback.accentColor;
  const genId = groupMeta?.generation ?? fallback.generation;
  const genMeta = GENERATION_META[genId];
  const groupAgencyId: AgencyId =
    groupMeta?.agency_id ?? resolveGroupAgencyId(activeGroup, groups);
  const fullRoster = groupMeta?.members ?? [];

  const isLoading = loadingGroupId === activeGroup && !bundle;
  const hasError = errorGroupId === activeGroup && !bundle;

  return (
    <section
      data-testid="onboarding-course-view"
      className="px-3 sm:px-6 lg:px-10 pt-5 sm:pt-7 pb-14 max-w-[1440px] mx-auto space-y-8"
    >
      {/* 5-Agency + 27-Group Switcher Bar */}
      <div
        data-testid="onboarding-switcher-bar"
        className="rounded-[8px] bg-[#181818] border border-white/10 p-3.5 sm:p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Compass className="w-4 h-4 text-[#E50914] shrink-0" />
            <span className="text-[12px] font-extrabold tracking-[0.08em] uppercase text-[#F5F2EB]">
              5대 기획사 · 27그룹 입덕 코스 전환
            </span>
          </div>
          <span className="text-[11.5px] text-[#808080]">
            어느 그룹에서든 클릭 한 번으로 입덕 로드맵·케미·멤버·소통 가이드를 탐색합니다
          </span>
        </div>

        {/* Agency Pills */}
        <div
          role="group"
          aria-label="입덕 코스 기획사 필터"
          className="flex flex-wrap items-center gap-1.5"
        >
          <button
            type="button"
            data-testid="onboarding-agency-all"
            aria-pressed={activeAgency === 'all'}
            onClick={() => onSelectAgency('all')}
            className={`min-h-[32px] px-3 rounded-full text-[12px] font-extrabold border transition-colors cursor-pointer whitespace-nowrap ${
              activeAgency === 'all'
                ? 'bg-[#E50914] border-[#E50914] text-white'
                : 'bg-[#141414] border-white/12 text-[#B3B3B3] hover:text-white'
            }`}
          >
            전체 5대 기획사 (27)
          </button>

          {ORDERED_AGENCY_IDS.map((aId) => {
            const meta = resolveAgencyMeta(aId, relationships);
            const selected = activeAgency === aId;
            return (
              <button
                key={aId}
                type="button"
                data-testid={`onboarding-agency-${aId}`}
                aria-pressed={selected}
                onClick={() => {
                  onSelectAgency(aId);
                  const agencyGroups = getGroupIdsInAgency(aId, groups, relationships);
                  if (agencyGroups.length > 0 && !agencyGroups.includes(activeGroup)) {
                    onSelectGroup(agencyGroups[0]);
                  }
                }}
                style={
                  selected
                    ? { borderColor: meta.accent_color, backgroundColor: '#232323' }
                    : undefined
                }
                className={`min-h-[32px] px-3 rounded-full text-[12px] font-bold border inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  selected
                    ? 'text-white'
                    : 'bg-[#141414] border-white/12 text-[#B3B3B3] hover:text-white'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: meta.accent_color }}
                />
                <span>{meta.short_title}</span>
              </button>
            );
          })}
        </div>

        {/* Group Switcher Pills (sm:flex-wrap, never clipped on desktop) */}
        <div
          role="tablist"
          aria-label="입덕 코스 그룹 선택"
          className="flex items-center sm:flex-wrap gap-1.5 overflow-x-auto sm:overflow-visible no-scrollbar pb-0.5"
        >
          {agencyGroupIds.map((gid) => {
            const meta = groupMap.get(gid);
            const fb = GROUP_FALLBACK_META[gid];
            const isSelected = activeGroup === gid;
            const isFlagship = FLAGSHIP_GROUP_IDS.has(gid);
            const isAnchor = meta?.is_anchor ?? ANCHOR_GROUP_IDS.has(gid);
            const chipAccent = meta?.accent_color ?? fb.accentColor;

            return (
              <button
                key={gid}
                type="button"
                role="tab"
                aria-selected={isSelected}
                data-testid={`onboarding-group-pill-${gid}`}
                onClick={() => onSelectGroup(gid)}
                style={
                  isSelected
                    ? { borderColor: chipAccent, backgroundColor: '#F5F2EB', color: '#141414' }
                    : undefined
                }
                className={`min-h-[32px] px-3 rounded-[5px] text-[12px] font-bold border inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer whitespace-nowrap ${
                  isSelected
                    ? 'font-extrabold'
                    : isFlagship
                      ? 'bg-[#22191E] border-[#FF4D8D]/40 text-[#F5F2EB] hover:bg-[#2C2027]'
                      : 'bg-[#141414] border-white/10 text-[#B3B3B3] hover:bg-[#222222] hover:text-white'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: chipAccent }}
                />
                <span>{meta?.short_title ?? fb.shortTitle}</span>
                {isFlagship ? (
                  <span className="text-[9.5px] font-black px-1 py-0.5 rounded bg-[#E50914] text-white leading-none">
                    ★ 입덕 최애
                  </span>
                ) : isAnchor ? (
                  <span
                    className={`text-[9.5px] font-extrabold px-1 py-0.5 rounded leading-none ${
                      isSelected
                        ? 'bg-[#141414] text-[#F5C518]'
                        : 'bg-[#F5C518]/18 text-[#F5C518]'
                    }`}
                  >
                    ★ 대표
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      {/* Group Hero Header */}
      <header
        data-testid="onboarding-group-hero"
        className="relative overflow-hidden rounded-[10px] bg-[#181818] border border-white/12 p-5 sm:p-7"
      >
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none"
          style={{
            background: `radial-gradient(ellipse 80% 75% at 88% 20%, ${accent}28 0%, rgba(24,24,24,0.96) 72%)`,
          }}
        />
        <div
          aria-hidden="true"
          className="absolute top-0 inset-x-0 h-[3px]"
          style={{ backgroundColor: accent }}
        />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-3.5 max-w-[820px]">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="h-11 px-3 rounded-[6px] bg-[#141414]/85 border border-white/10 inline-flex items-center">
                <GroupLogoImg groupId={activeGroup} height={32} />
              </div>
              <AgencyBadgePill agencyId={groupAgencyId} size="sm" />
              <span
                className="px-2.5 py-0.5 rounded-[4px] border border-white/12 bg-[#141414] text-[11.5px] font-extrabold tabular-nums"
                style={{ color: genMeta.color }}
              >
                {genMeta.labelKo}
              </span>
              {FLAGSHIP_GROUP_IDS.has(activeGroup) && (
                <span className="px-2.5 py-0.5 rounded-[4px] bg-[#E50914] text-white text-[11px] font-black">
                  ★ 플래그십 입덕 최애
                </span>
              )}
            </div>

            <div className="space-y-1">
              <h1 className="text-2xl sm:text-3xl lg:text-4xl font-black text-[#F5F2EB] tracking-tight break-keep">
                {groupMeta?.title_ko ?? fallback.titleKo}{' '}
                <span className="text-[15px] sm:text-[18px] font-semibold text-[#808080]">
                  입덕 코스
                </span>
              </h1>
              {groupMeta?.summary_ko && (
                <p className="text-[13.5px] sm:text-[14.5px] text-[#D2D2D2] leading-relaxed break-keep">
                  {groupMeta.summary_ko}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[12.5px] text-[#B3B3B3] tabular-nums">
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-[#F5C518]" />
                <span>
                  데뷔일 <strong className="text-[#F5F2EB]">{groupMeta?.debut_date ?? `${fallback.debutYear}`}</strong>
                </span>
              </span>
              <span>
                팬덤명 <strong className="text-[#F5F2EB]">{groupMeta?.fandom_name || fallback.fandomName}</strong>
              </span>
              {groupMeta?.lightstick_name && (
                <span>
                  응원봉 <strong className="text-[#F5F2EB]">{groupMeta.lightstick_name}</strong>
                </span>
              )}
              <span>
                멤버 <strong className="text-[#F5F2EB]">{fullRoster.length}인</strong>
              </span>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end gap-2.5 shrink-0">
            {fullCoursePlan && fullCoursePlan.isAvailable && (
              <button
                type="button"
                data-testid="onboarding-launch-full-course"
                onClick={() =>
                  onOpenQueueSheet(
                    fullCoursePlan,
                    `${groupMeta?.short_title ?? fallback.shortTitle} 4단계 입덕 정주행`
                  )
                }
                className="min-h-[44px] px-5 rounded-[5px] bg-[#E50914] hover:bg-[#F6121D] text-white text-[13.5px] font-extrabold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap shadow-lg"
              >
                <ListVideo className="w-4 h-4 shrink-0" />
                <span>4단계 입덕 큐 한 번에 보기 ({fullCoursePlan.totalVideos}편)</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Loading / Error State */}
      {isLoading && (
        <div
          data-testid="onboarding-loading"
          className="rounded-[8px] bg-[#181818] border border-white/10 p-10 text-center space-y-3"
        >
          <Loader2 className="w-7 h-7 text-[#E50914] animate-spin mx-auto" />
          <p className="text-[15px] font-bold text-[#F5F2EB]">
            {groupMeta?.short_title ?? fallback.shortTitle} 입덕 코스 데이터를 불러오는 중입니다...
          </p>
        </div>
      )}

      {hasError && (
        <div
          role="alert"
          data-testid="onboarding-error"
          className="rounded-[8px] bg-[#241B1B] border border-[#E50914]/45 p-6 text-center space-y-3"
        >
          <AlertCircle className="w-6 h-6 text-[#E50914] mx-auto" />
          <p className="text-[14px] font-bold text-[#F5F2EB]">
            {groupMeta?.short_title ?? fallback.shortTitle} 데이터를 불러오지 못했습니다:{' '}
            {errorMessage}
          </p>
          {onRetryGroup && (
            <button
              type="button"
              onClick={() => onRetryGroup(activeGroup)}
              className="min-h-[40px] px-4 rounded-[4px] bg-[#E50914] hover:bg-[#F6121D] text-white text-[13px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>다시 불러오기</span>
            </button>
          )}
        </div>
      )}

      {bundle && (
        <>
          {/* 1. 4-Step Structured Stanning Roadmap */}
          <section data-testid="onboarding-roadmap" className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
              <div className="space-y-1">
                <p className="text-[11px] font-extrabold tracking-[0.14em] uppercase text-[#E50914]">
                  4-STEP STANNING ROADMAP
                </p>
                <h2 className="text-xl sm:text-2xl font-black text-[#F5F2EB]">
                  4단계 입덕 로드맵
                </h2>
              </div>

              <div
                role="tablist"
                aria-label="입덕 단계 바로가기"
                className="flex flex-wrap items-center gap-1.5"
              >
                {bundle.roadmap.steps.map((step) => {
                  const isFocused = selectedStepNum === step.step_number;
                  return (
                    <button
                      key={step.step_number}
                      type="button"
                      role="tab"
                      aria-selected={isFocused}
                      data-testid={`roadmap-step-tab-${step.step_number}`}
                      onClick={() => setSelectedStepNum(step.step_number)}
                      className={`min-h-[32px] px-3 rounded-full text-[12px] font-bold border transition-colors cursor-pointer whitespace-nowrap ${
                        isFocused
                          ? 'bg-[#F5F2EB] border-[#F5F2EB] text-[#141414]'
                          : 'bg-[#181818] border-white/12 text-[#B3B3B3] hover:text-white'
                      }`}
                    >
                      Step {step.step_number}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-4">
              {bundle.roadmap.steps.map((step) => {
                const stepVideos = step.recommended_video_ids
                  .map((vid) => videoMap.get(vid))
                  .filter((v): v is IdolVideo => Boolean(v));
                const stepPlan =
                  stepVideos.length > 0
                    ? buildQueueLinkPlan(stepVideos, {
                        titleKo: `${groupMeta?.short_title ?? fallback.shortTitle} ${step.title_ko}`,
                        urlMode,
                        labelPrefix: `Step ${step.step_number}`,
                      })
                    : null;
                const isSelected = selectedStepNum === step.step_number;

                return (
                  <article
                    key={step.step_number}
                    data-testid={`roadmap-step-card-${step.step_number}`}
                    style={isSelected ? { borderColor: accent } : undefined}
                    className={`rounded-[8px] bg-[#181818] border p-4 sm:p-5 space-y-4 transition-colors ${
                      isSelected ? 'shadow-[0_10px_30px_rgba(0,0,0,0.45)]' : 'border-white/10'
                    }`}
                  >
                    <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="px-2 py-0.5 rounded-[4px] text-[11px] font-black text-[#141414] tabular-nums"
                            style={{ backgroundColor: accent }}
                          >
                            STEP {step.step_number}
                          </span>
                          <h3 className="text-[17px] sm:text-[19px] font-black text-[#F5F2EB]">
                            {step.title_ko}
                          </h3>
                          <span className="text-[12.5px] font-semibold text-[#B3B3B3]">
                            {step.subtitle_ko}
                          </span>
                        </div>
                        <p className="text-[13px] text-[#D2D2D2] leading-relaxed break-keep">
                          <strong className="text-[#F5C518] mr-1.5">목표:</strong>
                          {step.goal_ko}
                        </p>
                        <p className="text-[12px] text-[#B3B3B3] leading-relaxed break-keep">
                          <strong className="text-[#46D369] mr-1.5">입덕 팁:</strong>
                          {step.tip_ko}
                        </p>
                      </div>

                      {stepPlan && stepPlan.isAvailable && (
                        <button
                          type="button"
                          data-testid={`roadmap-step-queue-${step.step_number}`}
                          onClick={() =>
                            onOpenQueueSheet(
                              stepPlan,
                              `${groupMeta?.short_title ?? fallback.shortTitle} · ${step.title_ko}`
                            )
                          }
                          className="self-start shrink-0 min-h-[38px] px-3.5 rounded-[4px] bg-[#262626] hover:bg-[#E50914] text-white text-[12px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <ListVideo className="w-3.5 h-3.5" />
                          <span>이 단계 큐로 보기 ({stepVideos.length}편)</span>
                        </button>
                      )}
                    </div>

                    {stepVideos.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
                        {stepVideos.map((video) => (
                          <VideoCard
                            key={`${step.step_number}-${video.video_id}`}
                            item={video}
                            groups={groups}
                            urlMode={urlMode}
                            onOpenDetail={onOpenDetail}
                            onOpenQueueSheet={onOpenQueueSheet}
                            variant="grid"
                            hideGroupBadge
                          />
                        ))}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </section>

          {/* 2. 케미 조합 (Chemistry Pairs) */}
          {bundle.roadmap.chemistry_pairs.length > 0 && (
            <section data-testid="onboarding-chemistry-pairs" className="space-y-4">
              <div className="space-y-1">
                <p className="text-[11px] font-extrabold tracking-[0.14em] uppercase text-[#F472B6]">
                  CHEMISTRY PAIRS
                </p>
                <h2 className="text-xl sm:text-2xl font-black text-[#F5F2EB] flex items-center gap-2">
                  <HeartHandshake className="w-5 h-5 text-[#F472B6]" />
                  <span>케미 조합</span>
                </h2>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {bundle.roadmap.chemistry_pairs.map((pair) => {
                  const highlightVideo = pair.highlight_video_id
                    ? videoMap.get(pair.highlight_video_id)
                    : undefined;

                  return (
                    <article
                      key={pair.pair_id}
                      data-testid={`chemistry-pair-card-${pair.pair_id}`}
                      className="rounded-[8px] bg-[#181818] border border-white/10 p-4 sm:p-5 flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-[17px] font-black text-[#F5F2EB]">
                            {pair.pair_name_ko}
                          </h3>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {pair.member_ids.map((mid) => {
                              const resolved = memberNameById.get(mid);
                              return (
                                <span
                                  key={mid}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] bg-[#242424] border border-white/10 text-[11.5px] font-bold text-[#F5F2EB]"
                                >
                                  {resolved?.emoji && <span aria-hidden="true">{resolved.emoji}</span>}
                                  <span>{resolved?.name ?? mid}</span>
                                </span>
                              );
                            })}
                          </div>
                        </div>

                        <p className="text-[13px] font-bold text-[#F5C518]">{pair.tagline_ko}</p>
                        <p className="text-[13px] text-[#B3B3B3] leading-relaxed break-keep">
                          {pair.description_ko}
                        </p>
                      </div>

                      {pair.highlight_video_id && (
                        <div className="pt-2 border-t border-white/8 flex items-center justify-between gap-2">
                          <span className="text-[11.5px] text-[#808080] truncate">
                            {highlightVideo?.title_ko ?? '케미 대표 모먼트'}
                          </span>
                          <button
                            type="button"
                            data-testid={`chemistry-highlight-${pair.pair_id}`}
                            onClick={() =>
                              onOpenDetail({
                                groupId: activeGroup,
                                videoId: pair.highlight_video_id!,
                                previewTitle: highlightVideo?.title_ko ?? pair.pair_name_ko,
                              })
                            }
                            className="shrink-0 min-h-[36px] px-3.5 rounded-[4px] bg-[#E50914] hover:bg-[#F6121D] text-white text-[12px] font-extrabold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Play className="w-3.5 h-3.5 fill-current" />
                            <span>대표 영상 보기</span>
                          </button>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          {/* 3. 자체 콘텐츠 정주행 (Self Variety Series) */}
          {bundle.catalog.self_variety_series.length > 0 && (
            <section data-testid="onboarding-self-variety" className="space-y-4">
              <div className="space-y-1">
                <p className="text-[11px] font-extrabold tracking-[0.14em] uppercase text-[#46D369]">
                  SELF-VARIETY BINGE
                </p>
                <h2 className="text-xl sm:text-2xl font-black text-[#F5F2EB] flex items-center gap-2">
                  <Sparkles className="w-5 h-5 text-[#46D369]" />
                  <span>자체 콘텐츠 정주행</span>
                </h2>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {bundle.catalog.self_variety_series.map((series) => {
                  const seriesVideos = series.episode_video_ids
                    .map((id) => videoMap.get(id))
                    .filter((v): v is IdolVideo => Boolean(v));
                  const seriesPlan = buildSeriesLinkPlan(series, bundle.catalog.videos, urlMode);
                  const starterUrl = buildWatchUrl(series.starter_video_id, urlMode);

                  return (
                    <article
                      key={series.series_id}
                      data-testid={`self-variety-card-${series.series_id}`}
                      className="rounded-[8px] bg-[#181818] border border-white/10 p-4 sm:p-5 space-y-4"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <h3 className="text-[17px] font-black text-[#F5F2EB]">
                              {series.title_ko}
                            </h3>
                            <span className="px-2 py-0.5 rounded bg-[#46D369]/15 text-[#46D369] text-[11px] font-bold tabular-nums">
                              {series.episode_video_ids.length}편
                            </span>
                          </div>
                          <p className="text-[13px] text-[#B3B3B3] leading-relaxed break-keep">
                            {series.summary_ko}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <a
                            href={starterUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            data-testid={`self-variety-start-${series.series_id}`}
                            className="min-h-[38px] px-3.5 rounded-[4px] bg-white hover:bg-white/90 text-[#141414] text-[12px] font-extrabold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                          >
                            <Play className="w-3.5 h-3.5 fill-current" />
                            <span>1화부터 정주행</span>
                          </a>

                          {seriesPlan.isAvailable && (
                            <button
                              type="button"
                              data-testid={`self-variety-queue-${series.series_id}`}
                              onClick={() => onOpenQueueSheet(seriesPlan, series.title_ko)}
                              className="min-h-[38px] px-3.5 rounded-[4px] bg-[#282828] hover:bg-[#363636] text-white text-[12px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <ListVideo className="w-3.5 h-3.5" />
                              <span>큐로 바로 보기</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {seriesVideos.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-2 border-t border-white/8">
                          {seriesVideos.map((ep, idx) => (
                            <button
                              key={ep.video_id}
                              type="button"
                              onClick={() =>
                                onOpenDetail({
                                  groupId: activeGroup,
                                  videoId: ep.video_id,
                                  previewTitle: ep.title_ko,
                                })
                              }
                              className="px-2.5 py-1 rounded-[4px] bg-[#141414] hover:bg-[#242424] border border-white/10 text-[11.5px] font-semibold text-[#D2D2D2] hover:text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer max-w-full"
                            >
                              <span className="text-[#46D369] font-extrabold tabular-nums">
                                #{ep.episode_index ?? idx + 1}
                              </span>
                              <span className="truncate max-w-[210px]">{ep.title_ko}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          {/* 4. 전체 멤버 프로필 (Full Untruncated Roster) */}
          {fullRoster.length > 0 && (
            <section data-testid="onboarding-members" className="space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div className="space-y-1">
                  <p className="text-[11px] font-extrabold tracking-[0.14em] uppercase text-[#38BDF8]">
                    FULL MEMBER ROSTER ({fullRoster.length})
                  </p>
                  <h2 className="text-xl sm:text-2xl font-black text-[#F5F2EB] flex items-center gap-2">
                    <Users className="w-5 h-5 text-[#38BDF8]" />
                    <span>전체 멤버 프로필 ({fullRoster.length}인)</span>
                  </h2>
                </div>
                <span className="text-[12px] text-[#808080]">
                  멤버 카드를 누르면 해당 멤버 타임라인으로 바로 이동합니다
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
                {fullRoster.map((member) => (
                  <button
                    key={member.member_id}
                    type="button"
                    data-testid={`member-profile-${member.member_id}`}
                    onClick={() => onJumpToMemberTimeline(activeGroup, member.name_ko)}
                    className="group text-left rounded-[8px] bg-[#181818] hover:bg-[#222222] border border-white/10 hover:border-white/25 p-4 space-y-2.5 transition-colors cursor-pointer flex flex-col justify-between"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-8 h-8 rounded-full flex items-center justify-center text-[16px] shrink-0 border border-white/15"
                            style={{ backgroundColor: `${member.representative_color}26` }}
                            aria-hidden="true"
                          >
                            {member.emoji || '⭐'}
                          </span>
                          <div className="min-w-0">
                            <p className="text-[15px] font-black text-[#F5F2EB] truncate">
                              {member.name_ko}
                            </p>
                            <p className="text-[11.5px] text-[#808080] truncate">
                              {member.name_en} · {member.birth_year}년생
                            </p>
                          </div>
                        </div>
                        <span
                          aria-hidden="true"
                          className="w-2.5 h-2.5 rounded-full shrink-0 mt-1"
                          style={{ backgroundColor: member.representative_color }}
                        />
                      </div>

                      <p className="text-[11.5px] font-bold text-[#F5C518]">{member.position_ko}</p>

                      {member.nicknames.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {member.nicknames.map((nick) => (
                            <span
                              key={nick}
                              className="px-2 py-0.5 rounded bg-[#141414] border border-white/10 text-[11px] font-semibold text-[#D2D2D2]"
                            >
                              {nick}
                            </span>
                          ))}
                        </div>
                      )}

                      <p className="text-[12.5px] text-[#B3B3B3] leading-relaxed break-keep">
                        {member.signature_hook_ko}
                      </p>
                    </div>

                    <span className="text-[11px] font-bold text-[#38BDF8] group-hover:underline pt-1">
                      {member.name_ko} 출연 타임라인 보기 ›
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* 5. 소통 플랫폼 생태계 가이드 */}
          {groupMeta && groupMeta.platform_ecosystem.length > 0 && (
            <section data-testid="onboarding-platforms" className="space-y-4">
              <div className="space-y-1">
                <p className="text-[11px] font-extrabold tracking-[0.14em] uppercase text-[#A78BFA]">
                  COMMUNICATION ECOSYSTEM
                </p>
                <h2 className="text-xl sm:text-2xl font-black text-[#F5F2EB] flex items-center gap-2">
                  <MessageCircle className="w-5 h-5 text-[#A78BFA]" />
                  <span>소통 플랫폼 생태계 가이드</span>
                </h2>
                <p className="text-[12px] text-[#808080]">
                  공식 커뮤니티·채널 주소와 공개 이용 흐름만 안내합니다 (유료 구독 메시지 본문은 수록하지 않습니다).
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {groupMeta.platform_ecosystem.map((item) => (
                  <div
                    key={`${item.platform}-${item.channel_name}`}
                    data-testid={`platform-card-${item.platform}`}
                    className="rounded-[8px] bg-[#181818] border border-white/10 p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-black text-[#F5F2EB]">
                          {PLATFORM_LABELS[item.platform]}
                        </span>
                        {item.is_paid_dm ? (
                          <span className="px-2 py-0.5 rounded bg-[#A78BFA]/15 border border-[#A78BFA]/35 text-[#D8B4FE] text-[10.5px] font-bold">
                            유료 DM · 공개 이용법 안내
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded bg-[#46D369]/15 border border-[#46D369]/35 text-[#46D369] text-[10.5px] font-bold">
                            공개 공식 채널
                          </span>
                        )}
                      </div>

                      <p className="text-[12.5px] font-bold text-[#F5C518]">
                        {item.channel_name}
                      </p>
                      <p className="text-[12.5px] text-[#B3B3B3] leading-relaxed break-keep">
                        {item.usage_guide_ko}
                      </p>
                    </div>

                    <a
                      href={item.official_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[34px] px-3 rounded-[4px] bg-[#242424] hover:bg-[#323232] text-[#F5F2EB] text-[12px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <span>공식 페이지 바로가기</span>
                      <ExternalLink className="w-3.5 h-3.5 opacity-80" />
                    </a>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </section>
  );
}

export default OnboardingCourseView;
