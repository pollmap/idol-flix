import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Info,
  ListVideo,
  Play,
} from 'lucide-react';
import type {
  GroupArchive,
  GroupBundle,
  GroupId,
  GroupMeta,
  GroupRoomTab,
  HubIndex,
  IdolVideo,
  RelationshipCatalog,
  VideoCategory,
  YouTubeLinkPlan,
  YouTubeUrlMode,
} from '../types/idol';
import {
  GENERATION_META,
  GROUP_FALLBACK_META,
  formatDurationKo,
  resolveAgencyMeta,
  resolveGroupShortTitle,
} from '../lib/formatters';
import { computeRelatedGroupBridges } from '../lib/recommendationEngine';
import { resolveMemberPortraitStill } from '../lib/visualResolver';
import { buildQueueLinkPlan, buildSeriesLinkPlan, buildWatchUrl } from '../lib/youtubeLink';
import { GroupLogoImg } from './BrandAssets';
import { MemberPortraitImg } from './MemberPortrait';
import { ThumbnailImage } from './ThumbnailImage';
import { Top10Rail } from './Top10Rail';
import { VideoCard } from './VideoCard';
import type { DetailTarget } from './DetailModal';

export interface GroupHomeViewProps {
  groupId: GroupId;
  groupMeta: GroupMeta;
  bundle: GroupBundle;
  archive: GroupArchive | null;
  groups: GroupMeta[];
  hub: HubIndex;
  relationships: RelationshipCatalog;
  urlMode: YouTubeUrlMode;
  onOpenDetail: (target: DetailTarget) => void;
  onOpenQueueSheet: (plan: YouTubeLinkPlan, title: string) => void;
  onSwitchTab: (tab: GroupRoomTab) => void;
  onFocusMemberInNetwork: (memberId: string) => void;
  onOpenTimelineCategory: (category: VideoCategory | '', eraId?: string) => void;
  onEnterPartnerGroup: (partnerGroupId: GroupId) => void;
}

const STEP_SHORT_LABELS: Record<number, string> = {
  1: '3분 입문곡',
  2: '자체 예능 첫 화',
  3: '라이브 · 무대',
  4: '케미 · 덕질 심화',
};

export function GroupHomeView({
  groupId,
  groupMeta,
  bundle,
  archive,
  groups,
  hub,
  relationships,
  urlMode,
  onOpenDetail,
  onOpenQueueSheet,
  onSwitchTab,
  onFocusMemberInNetwork,
  onEnterPartnerGroup,
}: GroupHomeViewProps) {
  const [expandedStepNum, setExpandedStepNum] = useState<number | null>(null);

  useEffect(() => {
    setExpandedStepNum(null);
  }, [groupId]);

  const fb = GROUP_FALLBACK_META[groupId];
  const accent = groupMeta.accent_color || fb.accentColor;
  const genMeta = GENERATION_META[groupMeta.generation] ?? GENERATION_META['4th'];
  const agencyMeta = resolveAgencyMeta(groupMeta.agency_id, relationships);

  const videoMap = useMemo(
    () => new Map(bundle.catalog.videos.map((v) => [v.video_id, v])),
    [bundle.catalog.videos]
  );

  // 1. Canonical #1 Gateway Video (always the true entry MV, NOT a random clip!)
  const gatewayVideo: IdolVideo | null = useMemo(() => {
    const firstStepId = bundle.roadmap.steps[0]?.recommended_video_ids[0];
    if (firstStepId && videoMap.has(firstStepId)) {
      return videoMap.get(firstStepId)!;
    }
    return (
      bundle.catalog.videos.find((v) => v.category === 'mv_concept' && v.is_recommended_entry) ??
      bundle.catalog.videos.find((v) => v.category === 'mv_concept') ??
      bundle.catalog.videos[0] ??
      null
    );
  }, [bundle.catalog.videos, bundle.roadmap.steps, videoMap]);

  // 2. 4-Course Tasting Spine (1 iconic starter per step + full 4-video step array)
  const tastingCourses = useMemo(() => {
    return bundle.roadmap.steps.map((step) => {
      const stepVideos = step.recommended_video_ids
        .map((vid) => videoMap.get(vid))
        .filter((v): v is IdolVideo => Boolean(v));
      return {
        step,
        leadVideo: stepVideos[0] ?? null,
        videos: stepVideos,
      };
    });
  }, [bundle.roadmap.steps, videoMap]);

  // 4-video "3분~ 맛보기 큐" (1 lead pick from each of the 4 steps)
  const tastingQueuePlan = useMemo(() => {
    const leads = tastingCourses
      .map((c) => c.leadVideo)
      .filter((v): v is IdolVideo => Boolean(v));
    if (leads.length === 0) return null;
    return buildQueueLinkPlan(leads, {
      titleKo: `${groupMeta.short_title} 4코스 입덕 맛보기`,
      urlMode,
      labelPrefix: `${groupMeta.short_title} 맛보기`,
    });
  }, [groupMeta.short_title, tastingCourses, urlMode]);

  // Primary self-variety series (starting strictly from EP.1)
  const flagshipSeries = bundle.catalog.self_variety_series[0] ?? null;
  const flagshipSeriesEpisodes = useMemo(() => {
    if (!flagshipSeries) return [];
    return flagshipSeries.episode_video_ids
      .map((id) => videoMap.get(id))
      .filter((v): v is IdolVideo => Boolean(v))
      .slice(0, 6);
  }, [flagshipSeries, videoMap]);

  const flagshipSeriesPlan = useMemo(() => {
    if (!flagshipSeries) return null;
    return buildSeriesLinkPlan(flagshipSeries, bundle.catalog.videos, urlMode);
  }, [bundle.catalog.videos, flagshipSeries, urlMode]);

  // Real photographic member portraits (solo/member-featured HD stills, zero emoji circles!)
  const memberPortraits = useMemo(
    () =>
      groupMeta.members.map((member) => ({
        member,
        still: resolveMemberPortraitStill(member, bundle, archive),
      })),
    [archive, bundle, groupMeta.members]
  );

  const loadedSingleMap = useMemo(
    () => ({ [groupId]: bundle }) as Partial<Record<GroupId, GroupBundle>>,
    [bundle, groupId]
  );

  const relatedBridges = useMemo(
    () => computeRelatedGroupBridges(groupId, relationships, 4),
    [groupId, relationships]
  );

  const archiveTotal = Math.max(
    groupMeta.archive_video_count ?? 0,
    archive?.total_count ?? 0,
    bundle.catalog.videos.length
  );

  const gatewayWatchUrl = gatewayVideo ? buildWatchUrl(gatewayVideo.video_id, urlMode) : null;

  return (
    <div data-testid="group-home-view" className="bg-[#0B0B0D] text-[#F5F2EB] pb-20 space-y-14 sm:space-y-16">
      {/* 01. CINEMATIC ARTIST COVER — Bright Vivid Still, Clear Left Editorial Typography */}
      {gatewayVideo && (
        <section
          aria-label={`${groupMeta.short_title} 대표 입덕 커버`}
          data-testid="hero-billboard"
          className="relative w-full min-h-[380px] sm:min-h-[480px] lg:min-h-[540px] flex items-end overflow-hidden bg-[#0B0B0D]"
        >
          <div className="absolute inset-0 pointer-events-none">
            <ThumbnailImage
              thumbnailUrl={gatewayVideo.thumbnail_url}
              hqThumbnailUrl={gatewayVideo.hq_thumbnail_url}
              videoId={gatewayVideo.video_id}
              alt={`${groupMeta.title_ko} 대표 커버`}
              groupId={groupId}
              category={gatewayVideo.category}
              fillContainer
              testId="hero-billboard-thumbnail"
            />
            {/* Clean editorial directional fade: keeps the idol visual bright & clear on the right */}
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-r from-[#0B0B0D] via-[#0B0B0D]/72 sm:via-[#0B0B0D]/55 to-transparent"
            />
            <div
              aria-hidden="true"
              className="absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-[#0B0B0D] via-[#0B0B0D]/75 to-transparent"
            />
          </div>

          <div className="relative z-10 w-full max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 pt-20 pb-8 sm:pb-12">
            <div className="max-w-[600px] space-y-4">
              <div className="h-10 sm:h-12 flex items-center">
                <GroupLogoImg
                  groupId={groupId}
                  height={44}
                  className="max-h-10 sm:max-h-12 w-auto max-w-[220px] object-contain drop-shadow-[0_2px_12px_rgba(0,0,0,0.85)]"
                />
              </div>

              <div className="space-y-2">
                <p className="text-[12.5px] sm:text-[13.5px] font-semibold text-[#C8C8D2] tabular-nums">
                  {agencyMeta.short_title} · {genMeta.shortKo} · {groupMeta.debut_date.slice(0, 4)} 데뷔 · 팬덤{' '}
                  {groupMeta.fandom_name.split('(')[0].trim()} · {groupMeta.members.length}인
                </p>
                <h1
                  data-testid="hero-title"
                  className="text-[24px] sm:text-[34px] lg:text-[40px] font-black text-white leading-[1.16] tracking-tight break-keep drop-shadow"
                >
                  {groupMeta.short_title}, 처음이라면 여기서 시작하세요
                </h1>
                <p className="text-[14px] sm:text-[15.5px] text-[#E2E2EA] leading-relaxed break-keep">
                  {groupMeta.summary_ko}
                </p>
              </div>

              <div className="pt-1 flex flex-wrap items-center gap-2.5">
                {gatewayWatchUrl && (
                  <a
                    href={gatewayWatchUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="hero-launch-link"
                    className="min-h-[44px] px-5 sm:px-6 rounded-full bg-white hover:bg-white/90 text-[#0B0B0D] text-[13.5px] sm:text-[14.5px] font-black inline-flex items-center gap-2 transition-colors shadow-lg whitespace-nowrap"
                  >
                    <Play className="w-4 h-4 fill-current shrink-0" />
                    <span>입덕 1번 곡 바로 재생</span>
                  </a>
                )}

                {tastingQueuePlan && tastingQueuePlan.isAvailable && (
                  <button
                    type="button"
                    data-testid="home-tasting-queue-btn"
                    onClick={() =>
                      onOpenQueueSheet(tastingQueuePlan, `${groupMeta.short_title} 4코스 맛보기`)
                    }
                    className="min-h-[44px] px-5 rounded-full bg-white/[0.12] hover:bg-white/[0.20] backdrop-blur-md text-white text-[13.5px] font-bold inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <ListVideo className="w-4 h-4 shrink-0" />
                    <span>4코스 맛보기 큐 ({tastingQueuePlan.totalVideos}편)</span>
                  </button>
                )}

                <button
                  type="button"
                  data-testid="hero-detail-btn"
                  onClick={() =>
                    onOpenDetail({
                      groupId,
                      videoId: gatewayVideo.video_id,
                      previewTitle: gatewayVideo.title_ko,
                    })
                  }
                  className="min-h-[44px] px-4 rounded-full bg-black/45 hover:bg-black/65 backdrop-blur-md text-[#E2E2EA] hover:text-white text-[13px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Info className="w-4 h-4 shrink-0" />
                  <span>입문곡 상세</span>
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 02. THE TASTING SPINE — "처음 왔다면 이 4단계로 맛보세요" */}
      <section
        data-testid="group-tasting-spine"
        className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 space-y-6"
      >
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 pb-4 border-b border-white/[0.08]">
          <div className="space-y-1">
            <h2 className="text-[20px] sm:text-[25px] font-black text-white tracking-tight">
              처음 왔다면 이 4단계로 맛보세요
            </h2>
            <p className="text-[13.5px] text-[#9A9AA4] break-keep">
              무작정 영상을 뒤지지 않아도 됩니다. 입문곡에서 자컨, 라이브, 케미까지 {groupMeta.short_title}의 매력이 가장 빠르게 와닿는 순서입니다.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onSwitchTab('course')}
            className="text-[12.5px] font-semibold text-[#B8B8C2] hover:text-white inline-flex items-center gap-1 cursor-pointer shrink-0"
          >
            <span>전체 연대기·아카이브 보기</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {tastingCourses.map(({ step, leadVideo, videos }) => {
            const isExpanded = expandedStepNum === step.step_number;
            const numStr = String(step.step_number).padStart(2, '0');
            const leadWatchUrl = leadVideo ? buildWatchUrl(leadVideo.video_id, urlMode) : null;

            return (
              <article
                key={step.step_number}
                data-testid={`tasting-step-${step.step_number}`}
                className="flex flex-col justify-between gap-3.5"
              >
                <div className="space-y-3">
                  {/* Editorial Step Number + Label */}
                  <div className="flex items-baseline gap-2.5">
                    <span
                      className="text-[22px] font-black tabular-nums leading-none"
                      style={{ color: accent }}
                    >
                      {numStr}
                    </span>
                    <h3 className="text-[15.5px] font-extrabold text-white tracking-tight">
                      {STEP_SHORT_LABELS[step.step_number] ?? step.title_ko}
                    </h3>
                  </div>

                  {/* Lead Tasting Video Still */}
                  {leadVideo && (
                    <div className="group relative aspect-video rounded-[8px] overflow-hidden bg-[#141416]">
                      <button
                        type="button"
                        onClick={() =>
                          onOpenDetail({
                            groupId,
                            videoId: leadVideo.video_id,
                            previewTitle: leadVideo.title_ko,
                          })
                        }
                        aria-label={`${leadVideo.title_ko} 상세 보기`}
                        className="w-full h-full block focus:outline-none cursor-pointer"
                      >
                        <div className="w-full h-full transition-transform duration-500 group-hover:scale-[1.04]">
                          <ThumbnailImage
                            thumbnailUrl={leadVideo.thumbnail_url}
                            hqThumbnailUrl={leadVideo.hq_thumbnail_url}
                            videoId={leadVideo.video_id}
                            alt={leadVideo.title_ko}
                            groupId={groupId}
                            category={leadVideo.category}
                            fillContainer
                          />
                        </div>
                      </button>

                      {leadWatchUrl && (
                        <a
                          href={leadWatchUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`${leadVideo.title_ko} 바로 재생`}
                          className="absolute bottom-2.5 right-2.5 w-9 h-9 rounded-full bg-white hover:scale-105 text-[#0B0B0D] flex items-center justify-center shadow-lg transition-transform"
                        >
                          <Play className="w-4 h-4 fill-current ml-0.5" />
                        </a>
                      )}
                    </div>
                  )}

                  {/* Editorial Tasting Note */}
                  <div className="space-y-1">
                    {leadVideo && (
                      <p className="text-[14px] font-bold text-[#F5F2EB] line-clamp-1">
                        {leadVideo.title_ko}
                      </p>
                    )}
                    <p className="text-[12.5px] text-[#9E9EA8] leading-relaxed line-clamp-2 break-keep">
                      {step.subtitle_ko} — {step.tip_ko}
                    </p>
                  </div>
                </div>

                {/* Expand all 4 videos in this step inline */}
                <button
                  type="button"
                  data-testid={`tasting-expand-${step.step_number}`}
                  onClick={() =>
                    setExpandedStepNum(isExpanded ? null : step.step_number)
                  }
                  className="self-start text-[12px] font-semibold text-[#C8C8D2] hover:text-white inline-flex items-center gap-1 cursor-pointer pt-1"
                >
                  <span>
                    {isExpanded ? '접기' : `이 단계 추천 ${videos.length}편 펼치기`}
                  </span>
                  {isExpanded ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
              </article>
            );
          })}
        </div>

        {/* Inline Expanded Step Drawer */}
        {expandedStepNum !== null && (() => {
          const found = tastingCourses.find((c) => c.step.step_number === expandedStepNum);
          if (!found) return null;
          const stepPlan = buildQueueLinkPlan(found.videos, {
            titleKo: `${groupMeta.short_title} ${found.step.title_ko}`,
            urlMode,
            labelPrefix: `Step ${found.step.step_number}`,
          });
          return (
            <div
              data-testid={`tasting-expanded-panel-${expandedStepNum}`}
              className="pt-6 border-t border-white/[0.10] space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <p className="text-[15px] font-extrabold text-white">
                    {found.step.title_ko} · {found.step.subtitle_ko}
                  </p>
                  <p className="text-[12.5px] text-[#A2A2AC]">{found.step.goal_ko}</p>
                </div>
                {stepPlan.isAvailable && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenQueueSheet(stepPlan, `${groupMeta.short_title} ${found.step.title_ko}`)
                    }
                    className="h-9 px-4 rounded-full bg-white/[0.10] hover:bg-white/[0.18] text-white text-[12px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <ListVideo className="w-3.5 h-3.5" />
                    <span>이 {found.videos.length}편 큐로 연속 재생</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {found.videos.map((v) => (
                  <VideoCard
                    key={v.video_id}
                    item={v}
                    groups={groups}
                    urlMode={urlMode}
                    onOpenDetail={onOpenDetail}
                    onOpenQueueSheet={onOpenQueueSheet}
                    variant="grid"
                    hideGroupBadge
                  />
                ))}
              </div>
            </div>
          );
        })()}
      </section>

      {/* 03. CLEAR SIGNPOST MAP — "이 전용관, 어디에 뭐가 있나요?" (Borderless Editorial Index) */}
      <section
        data-testid="group-identity-dashboard"
        className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 space-y-4"
      >
        <h2 className="text-[16px] sm:text-[18px] font-extrabold text-white tracking-tight">
          {groupMeta.short_title} 전용관 안내 — 어디에 뭐가 있나요
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 border-t border-white/[0.10] pt-5">
          <button
            type="button"
            data-testid="home-goto-network-btn"
            onClick={() => onSwitchTab('network')}
            className="group text-left space-y-1.5 focus:outline-none cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <span className="text-[15px] font-extrabold text-white group-hover:underline">
                멤버 · 관계
              </span>
              <ArrowRight className="w-4 h-4 text-[#7F7F8A] group-hover:text-white transition-transform group-hover:translate-x-0.5" />
            </div>
            <p className="text-[12.5px] text-[#9A9AA4] leading-relaxed break-keep">
              {groupMeta.members.length}인 프로필·포지션·나이 서열과{' '}
              {bundle.roadmap.chemistry_pairs.length}개 공식 케미 관계도, 위버스·버블 소통 가이드
            </p>
          </button>

          <button
            type="button"
            onClick={() => onSwitchTab('course')}
            className="group text-left space-y-1.5 focus:outline-none cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <span className="text-[15px] font-extrabold text-white group-hover:underline">
                연대기 · 아카이브
              </span>
              <ArrowRight className="w-4 h-4 text-[#7F7F8A] group-hover:text-white transition-transform group-hover:translate-x-0.5" />
            </div>
            <p className="text-[12.5px] text-[#9A9AA4] leading-relaxed break-keep">
              데뷔부터 최신 컴백까지 {bundle.eras.length}개 활동기 스토리와 공식 영상{' '}
              {archiveTotal.toLocaleString()}편 전체 탐색
            </p>
          </button>

          <button
            type="button"
            data-testid="home-goto-glossary-btn"
            onClick={() => onSwitchTab('glossary')}
            className="group text-left space-y-1.5 focus:outline-none cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <span className="text-[15px] font-extrabold text-white group-hover:underline">
                덕질 사전
              </span>
              <ArrowRight className="w-4 h-4 text-[#7F7F8A] group-hover:text-white transition-transform group-hover:translate-x-0.5" />
            </div>
            <p className="text-[12.5px] text-[#9A9AA4] leading-relaxed break-keep">
              팬덤 {groupMeta.fandom_name.split('(')[0].trim()}만 아는 용어·밈·멤버 어록{' '}
              {bundle.glossary.length}개와 원본 영상 연결
            </p>
          </button>

          <button
            type="button"
            data-testid="home-goto-recommend-btn"
            onClick={() => onSwitchTab('recommend')}
            className="group text-left space-y-1.5 focus:outline-none cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <span className="text-[15px] font-extrabold text-white group-hover:underline">
                맞춤 추천
              </span>
              <ArrowRight className="w-4 h-4 text-[#7F7F8A] group-hover:text-white transition-transform group-hover:translate-x-0.5" />
            </div>
            <p className="text-[12.5px] text-[#9A9AA4] leading-relaxed break-keep">
              최애 멤버·케미·시청 길이(쇼츠/풀자컨)·무드별 전체 아카이브 실시간 큐레이션
            </p>
          </button>
        </div>
      </section>

      {/* 04. PHOTO-BACKED MEMBER LINEUP — Real HD Stills, ZERO Emoji Circles */}
      <section
        data-testid="group-member-portraits"
        className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 space-y-5"
      >
        <div className="flex items-end justify-between gap-2 pb-3 border-b border-white/[0.08]">
          <div className="space-y-0.5">
            <h2 className="text-[19px] sm:text-[22px] font-black text-white tracking-tight">
              {groupMeta.short_title} 멤버 {groupMeta.members.length}인 먼저 익히기
            </h2>
            <p className="text-[13px] text-[#9A9AA4]">
              멤버를 누르면 별명·참여 케미·대표 어록과 맞춤 영상으로 바로 이어집니다.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onSwitchTab('network')}
            className="text-[12.5px] font-semibold text-[#B8B8C2] hover:text-white inline-flex items-center gap-1 cursor-pointer shrink-0"
          >
            <span>케미 관계도 보기</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-5 gap-4 sm:gap-5">
          {memberPortraits.map(({ member, still }) => (
            <button
              key={member.member_id}
              type="button"
              data-testid={`home-member-chip-${member.member_id}`}
              onClick={() => onFocusMemberInNetwork(member.member_id)}
              className="group text-left space-y-2.5 focus:outline-none cursor-pointer"
            >
              <div className="relative aspect-[4/5] rounded-[8px] overflow-hidden bg-[#141418]">
                <MemberPortraitImg
                  groupId={groupId}
                  member={member}
                  fallbackStill={still}
                  alt={`${member.name_ko} 프로필 사진`}
                  className="w-full h-full object-cover object-top transition-transform duration-500 group-hover:scale-[1.04]"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/70 to-transparent"
                />
                <span
                  aria-hidden="true"
                  className="absolute bottom-0 inset-x-0 h-[2.5px]"
                  style={{ backgroundColor: member.representative_color || accent }}
                />
              </div>

              <div className="space-y-0.5 px-0.5">
                <div className="flex items-baseline justify-between gap-1.5">
                  <span className="text-[15.5px] font-extrabold text-white">
                    {member.name_ko}
                  </span>
                  <span className="text-[11.5px] text-[#7E7E88] tabular-nums">
                    {member.birth_year}
                  </span>
                </div>
                <p className="text-[12px] text-[#9A9AA4] truncate">{member.position_ko}</p>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* 05. FLAGSHIP SELF-VARIETY BINGE (Strictly starting from EP.1) */}
      {flagshipSeries && flagshipSeriesEpisodes.length > 0 && (
        <section
          data-testid="group-series-binge"
          className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 space-y-5"
        >
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-3 border-b border-white/[0.08]">
            <div className="space-y-1">
              <h2 className="text-[19px] sm:text-[22px] font-black text-white tracking-tight">
                맛보기 다음엔 1화부터 정주행 · {flagshipSeries.title_ko}
              </h2>
              <p className="text-[13px] text-[#9A9AA4] break-keep">{flagshipSeries.summary_ko}</p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <a
                href={buildWatchUrl(flagshipSeries.starter_video_id, urlMode)}
                target="_blank"
                rel="noopener noreferrer"
                className="h-9 px-4 rounded-full bg-white hover:bg-white/90 text-[#0B0B0D] text-[12.5px] font-black inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>1화부터 재생</span>
              </a>
              {flagshipSeriesPlan && flagshipSeriesPlan.isAvailable && (
                <button
                  type="button"
                  onClick={() => onOpenQueueSheet(flagshipSeriesPlan, flagshipSeries.title_ko)}
                  className="h-9 px-4 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-white text-[12.5px] font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <ListVideo className="w-3.5 h-3.5" />
                  <span>전편 큐</span>
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {flagshipSeriesEpisodes.map((ep, idx) => (
              <article key={ep.video_id} className="group space-y-2">
                <button
                  type="button"
                  onClick={() =>
                    onOpenDetail({
                      groupId,
                      videoId: ep.video_id,
                      previewTitle: ep.title_ko,
                    })
                  }
                  className="relative aspect-video w-full rounded-[8px] overflow-hidden bg-[#141416] block focus:outline-none cursor-pointer"
                >
                  <div className="w-full h-full transition-transform duration-500 group-hover:scale-[1.03]">
                    <ThumbnailImage
                      thumbnailUrl={ep.thumbnail_url}
                      hqThumbnailUrl={ep.hq_thumbnail_url}
                      videoId={ep.video_id}
                      alt={ep.title_ko}
                      groupId={groupId}
                      category={ep.category}
                      fillContainer
                    />
                  </div>
                  <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded bg-black/75 backdrop-blur-sm text-[11px] font-extrabold text-white tabular-nums">
                    EP.{ep.episode_index ?? idx + 1}
                  </span>
                </button>
                <div className="space-y-0.5 px-0.5">
                  <p className="text-[14px] font-bold text-[#F5F2EB] line-clamp-1">
                    {ep.title_ko}
                  </p>
                  <p className="text-[12px] text-[#8A8A94] tabular-nums">
                    {[ep.published_at?.slice(0, 4), formatDurationKo(ep.duration_sec)]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* 06. SINGLE-GROUP BALANCED TOP 10 */}
      <Top10Rail
        title={`${groupMeta.short_title} 대표 TOP 10`}
        hub={hub}
        relationships={relationships}
        activeGroup={groupId}
        activeAgency={groupMeta.agency_id}
        loadedGroups={loadedSingleMap}
        groupArchive={archive}
        groups={groups}
        urlMode={urlMode}
        onOpenDetail={onOpenDetail}
        onOpenQueueSheet={onOpenQueueSheet}
      />

      {/* 07. QUIET OPT-IN PARTNER GROUP PORTALS */}
      {relatedBridges.length > 0 && (
        <section
          data-testid="group-home-partner-portals"
          className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 pt-8 border-t border-white/[0.08] space-y-4"
        >
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-[16px] sm:text-[18px] font-extrabold text-white">
              {groupMeta.short_title}와 이어지는 다른 그룹 전용관
            </h2>
            <span className="text-[12px] text-[#7A7A84]">
              누르면 해당 그룹 전용관으로 이동합니다
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {relatedBridges.map((bridge) => {
              const partnerShort = resolveGroupShortTitle(bridge.partnerGroupId, groups);
              return (
                <button
                  key={bridge.relationshipId}
                  type="button"
                  onClick={() => onEnterPartnerGroup(bridge.partnerGroupId)}
                  className="group text-left pt-3 border-t border-white/[0.10] hover:border-white/40 space-y-1.5 transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[15px] font-extrabold text-white">
                      {partnerShort}
                    </span>
                    <span className="text-[11px] font-semibold text-[#9A9AA4]">
                      {bridge.labelKo}
                    </span>
                  </div>
                  <p className="text-[12.5px] text-[#8F8F98] line-clamp-2 leading-relaxed break-keep">
                    {bridge.titleKo}
                  </p>
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

export default GroupHomeView;
