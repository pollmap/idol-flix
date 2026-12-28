import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Clock,
  Copy,
  ExternalLink,
  ListVideo,
  Loader2,
  Play,
  RotateCcw,
  Sparkles,
  Tv,
  Users,
  X,
} from 'lucide-react';
import type {
  ArchiveVideoItem,
  GlossaryEntry,
  GroupArchive,
  GroupBundle,
  GroupId,
  GroupMeta,
  HubIndex,
  IdolVideo,
  RelationshipCatalog,
  SelfVarietySeries,
  VideoCategory,
  YouTubeLinkPlan,
  YouTubeUrlMode,
} from '../types/idol';
import {
  getCachedGroupArchiveSync,
  getCachedTier1Sync,
  getEraById,
  getVideoById,
  loadGroupArchive,
} from '../lib/idolDataLoader';
import { normalizeArchiveVideo } from './VideoCard';
import { MemberMiniAvatar } from './MemberPortrait';
import {
  computeRecommendations,
  computeRelatedGroupBridges,
  computeSameGroupNextWatch,
  type RecommendationMatch,
} from '../lib/recommendationEngine';
import { buildSeriesLinkPlan, buildVideoLinkPlan } from '../lib/youtubeLink';
import {
  AvailabilityBadge,
  GROUP_FALLBACK_META,
  GenerationBadge,
  VIDEO_CATEGORY_META,
  formatDurationKo,
  formatTimestampTag,
  resolveGroupShortTitle,
} from '../lib/formatters';
import {
  CategoryBadge,
  GroupBadgePill,
  GroupLogoImg,
  ShortsChallengeBadge,
} from './BrandAssets';
import { ThumbnailImage } from './ThumbnailImage';

export interface DetailTarget {
  groupId: GroupId;
  videoId: string;
  previewTitle?: string;
  initialTimestampSec?: number | null;
  fallbackVideo?: IdolVideo | ArchiveVideoItem;
}

export interface DetailModalProps {
  target: DetailTarget | null;
  loadedGroups: Partial<Record<GroupId, GroupBundle>>;
  groupArchive?: GroupArchive | null;
  groups: GroupMeta[];
  hub?: HubIndex | null;
  relationships?: RelationshipCatalog | null;
  urlMode: YouTubeUrlMode;
  disableEscape?: boolean;
  onEnsureGroupLoaded: (groupId: GroupId) => Promise<GroupBundle>;
  onClose: () => void;
  onSelectTarget: (next: DetailTarget) => void;
  onSelectFilter?: (filter: { groupId: GroupId; category?: VideoCategory; eraId?: string }) => void;
  onEnterGroupRoom?: (groupId: GroupId) => void;
  onOpenQueueSheet: (plan: YouTubeLinkPlan, title: string) => void;
}

export function DetailModal({
  target,
  loadedGroups,
  groupArchive = null,
  groups,
  hub,
  relationships,
  urlMode,
  disableEscape = false,
  onEnsureGroupLoaded,
  onClose,
  onSelectTarget,
  onSelectFilter,
  onEnterGroupRoom,
  onOpenQueueSheet,
}: DetailModalProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);

  const [, setLoadingGroup] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [activeTimestampSec, setActiveTimestampSec] = useState<number | null>(
    () => target?.initialTimestampSec ?? null
  );

  useEffect(() => {
    setActiveTimestampSec(target?.initialTimestampSec ?? null);
  }, [target?.groupId, target?.videoId, target?.initialTimestampSec]);

  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const isOpen = Boolean(target);
    if (isOpen && !wasOpenRef.current) {
      previousFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      wasOpenRef.current = true;
      window.requestAnimationFrame(() => {
        closeBtnRef.current?.focus();
      });
    } else if (!isOpen && wasOpenRef.current) {
      wasOpenRef.current = false;
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && prev.isConnected) {
        prev.focus();
      }
    }
  }, [target]);

  useEffect(() => {
    return () => {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        const prev = previousFocusRef.current;
        previousFocusRef.current = null;
        if (prev && prev.isConnected) {
          prev.focus();
        }
      }
    };
  }, []);

  useEffect(() => {
    if (target && scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, [target?.groupId, target?.videoId]);

  useEffect(() => {
    if (!target) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (disableEscape) return;
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [target, disableEscape]);

  useEffect(() => {
    if (!target) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [target]);

  const [archiveMatch, setArchiveMatch] = useState<IdolVideo | undefined>(undefined);

  const bundle = target ? loadedGroups[target.groupId] : undefined;

  useEffect(() => {
    setArchiveMatch(undefined);
    if (!target || !bundle) return;
    if (getVideoById(target.videoId, bundle) || target.fallbackVideo) return;

    const cachedArch = getCachedGroupArchiveSync(target.groupId);
    const cachedHit = cachedArch?.items.find((it) => it.video_id === target.videoId);
    if (cachedHit) {
      setArchiveMatch(normalizeArchiveVideo(cachedHit));
      return;
    }

    const controller = new AbortController();
    void loadGroupArchive(target.groupId, { signal: controller.signal })
      .then((arch) => {
        const hit = arch.items.find((it) => it.video_id === target.videoId);
        if (hit) setArchiveMatch(normalizeArchiveVideo(hit));
      })
      .catch(() => {
        // Non-fatal
      });

    return () => controller.abort();
  }, [bundle, target]);

  useEffect(() => {
    if (!target || bundle) {
      setLoadingGroup(false);
      setLoadError(null);
      return;
    }
    let cancelled = false;
    setLoadingGroup(true);
    setLoadError(null);
    void onEnsureGroupLoaded(target.groupId)
      .then(() => {
        if (!cancelled) setLoadingGroup(false);
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadingGroup(false);
          setLoadError(
            err instanceof Error ? err.message : '그룹 아카이브 데이터를 불러오지 못했습니다.'
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [target?.groupId, bundle, onEnsureGroupLoaded, retryNonce]);

  const groupMeta = useMemo(
    () => (target ? groups.find((g) => g.group_id === target.groupId) ?? bundle?.meta : undefined),
    [bundle?.meta, groups, target]
  );

  const video: IdolVideo | undefined = useMemo(() => {
    if (!target) return undefined;
    if (bundle) {
      const exact = getVideoById(target.videoId, bundle);
      if (exact) return exact;
    }
    if (target.fallbackVideo) {
      return 'is_short' in target.fallbackVideo
        ? normalizeArchiveVideo(target.fallbackVideo)
        : target.fallbackVideo;
    }
    if (archiveMatch) return archiveMatch;
    return bundle?.catalog.videos[0];
  }, [archiveMatch, bundle, target]);

  // Primary: Strictly SAME-GROUP Next Watch (next episode, same chemistry, same era, complementary category)
  const recommendations: RecommendationMatch[] = useMemo(() => {
    if (!video) return [];
    const effectiveArch =
      groupArchive && groupArchive.group_id === video.group_id
        ? groupArchive
        : getCachedGroupArchiveSync(video.group_id) ?? null;

    if (bundle) {
      const sameGroupRecs = computeSameGroupNextWatch({
        sourceVideo: video,
        bundle,
        archive: effectiveArch,
        groups,
        limit: 6,
      });
      if (sameGroupRecs.length > 0) return sameGroupRecs;
    }

    const cached = getCachedTier1Sync();
    const resolvedHub = hub ?? cached?.hub;
    const resolvedRel = relationships ?? cached?.relationships;
    if (!resolvedHub || !resolvedRel) return [];
    return computeRecommendations({
      sourceVideo: video,
      loadedGroups,
      hub: resolvedHub,
      relationships: resolvedRel,
      groups,
      limit: 6,
    });
  }, [bundle, groupArchive, groups, hub, loadedGroups, relationships, video]);

  // Secondary opt-in partner group portals
  const relatedPartnerBridges = useMemo(() => {
    if (!video) return [];
    const cached = getCachedTier1Sync();
    const resolvedRel = relationships ?? cached?.relationships;
    return computeRelatedGroupBridges(video.group_id, resolvedRel, 3);
  }, [relationships, video]);

  const relatedGlossary: GlossaryEntry[] = useMemo(() => {
    if (!bundle || !video) return [];
    const featuredSet = new Set(video.featured_members.map((m) => m.trim()));
    const directMatches: GlossaryEntry[] = [];
    const secondaryMatches: GlossaryEntry[] = [];
    for (const entry of bundle.glossary) {
      if (entry.origin_video_id === video.video_id) {
        directMatches.push(entry);
      } else if (
        (entry.era_id && entry.era_id === video.era_id) ||
        entry.featured_members.some((m) => featuredSet.has(m.trim()))
      ) {
        secondaryMatches.push(entry);
      }
    }
    return [...directMatches, ...secondaryMatches].slice(0, 8);
  }, [bundle, video]);

  const matchingSeries: SelfVarietySeries | undefined = useMemo(() => {
    if (!bundle || !video) return undefined;
    if (video.series_id) {
      return bundle.catalog.self_variety_series.find((s) => s.series_id === video.series_id);
    }
    return bundle.catalog.self_variety_series.find((s) =>
      s.episode_video_ids.includes(video.video_id)
    );
  }, [bundle, video]);

  const seriesPlan = useMemo(() => {
    if (!bundle || !matchingSeries) return null;
    return buildSeriesLinkPlan(matchingSeries, bundle.catalog.videos, urlMode);
  }, [bundle, matchingSeries, urlMode]);

  if (!target) return null;

  if (!bundle || !video) {
    const fallbackMeta = GROUP_FALLBACK_META[target.groupId];
    return (
      <div
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 md:p-6"
        role="dialog"
        aria-modal="true"
        aria-label={`${target.previewTitle ?? fallbackMeta?.titleKo ?? '영상'} 상세 정보`}
        data-testid="detail-modal"
      >
        <div
          className="nf-fade-in fixed inset-0 bg-black/75 backdrop-blur-sm"
          onClick={onClose}
          aria-hidden="true"
        />
        <div className="nf-modal-in relative z-10 w-full max-w-[560px] bg-[#181818] text-white rounded-t-2xl sm:rounded-xl p-6 sm:p-8 shadow-2xl space-y-5 text-center">
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="상세 창 닫기"
            data-testid="close-detail-modal-btn"
            className="absolute top-3.5 right-3.5 w-10 h-10 rounded-full bg-[#262626] hover:bg-[#363636] text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="flex justify-center pt-2">
            <GroupLogoImg groupId={target.groupId} height={40} />
          </div>

          {loadError ? (
            <div className="space-y-3">
              <p className="text-[15px] font-bold text-white">
                {target.previewTitle ?? fallbackMeta?.titleKo} 상세 정보를 불러오지 못했습니다.
              </p>
              <p className="text-[12.5px] text-[#B3B3B3]">{loadError}</p>
              <button
                type="button"
                onClick={() => setRetryNonce((n) => n + 1)}
                className="min-h-[40px] px-4 rounded-[4px] bg-[#E50914] hover:bg-[#F6121D] text-white text-[13px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>다시 불러오기</span>
              </button>
            </div>
          ) : (
            <div className="space-y-2.5" data-testid="detail-modal-loading">
              <Loader2 className="w-6 h-6 text-[#E50914] animate-spin mx-auto" />
              <p className="text-[15px] font-bold text-white">
                {target.previewTitle ?? `${fallbackMeta?.titleKo ?? ''} 영상`} 불러오는 중...
              </p>
              <p className="text-[12px] text-[#808080]">
                {groupMeta?.short_title ?? fallbackMeta?.shortTitle} 활동 연대기와 멤버·용어 사전을 연결하고 있습니다.
              </p>
            </div>
          )}
        </div>
      </div>
    );
  }

  const groupId = bundle.group_id;
  const era = video?.era_id ? getEraById(video.era_id, bundle) : undefined;
  const publishedLabel =
    (video.published_at && video.published_at.trim()) ||
    (era?.release_date ? era.release_date : '') ||
    (era?.title_ko ? era.title_ko : '공식 채널 아카이브');
  const videoPlan = buildVideoLinkPlan({
    videoId: video.video_id,
    titleKo: video.title_ko,
    groupId,
    durationSec: video.duration_sec,
    channelName: video.channel_name,
    timestampSec: activeTimestampSec,
    urlMode,
  });

  const groupVideos = bundle.catalog.videos;
  const currentIdx = groupVideos.findIndex((v) => v.video_id === video.video_id);
  const prevVideo = currentIdx > 0 ? groupVideos[currentIdx - 1] : undefined;
  const nextVideo =
    currentIdx >= 0 && currentIdx < groupVideos.length - 1
      ? groupVideos[currentIdx + 1]
      : undefined;

  const featuredMemberSet = new Set(video.featured_members.map((m) => m.trim().toLowerCase()));
  const fullRoster = groupMeta?.members ?? [];
  const generation = groupMeta?.generation ?? GROUP_FALLBACK_META[groupId]?.generation ?? '4th';
  const durLabel = formatDurationKo(video.duration_sec);
  const catMeta = VIDEO_CATEGORY_META[video.category];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 md:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`${video.title_ko} 상세 정보`}
      data-testid="detail-modal"
    >
      <div
        className="nf-fade-in fixed inset-0 bg-black/75 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />

      <div
        ref={scrollContainerRef}
        className="nf-modal-in relative z-10 w-full max-w-[880px] max-h-[92vh] bg-[#181818] text-white rounded-t-2xl sm:rounded-xl overflow-y-auto shadow-[0_24px_64px_rgba(0,0,0,0.9)] safe-bottom-sheet"
      >
        <div className="relative w-full overflow-hidden bg-[#141414]">
          <ThumbnailImage
            key={video.video_id}
            thumbnailUrl={video.thumbnail_url}
            hqThumbnailUrl={video.hq_thumbnail_url}
            videoId={video.video_id}
            alt={`${video.title_ko} 대표 썸네일`}
            badge={catMeta?.shortKo ?? resolveGroupShortTitle(groupId, groups)}
            placeholderTitle={video.title_ko}
            placeholderSubtitle={publishedLabel}
            groupId={groupId}
            category={video.category}
            testId="detail-hero-thumbnail"
          />

          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#181818] via-[#181818]/80 to-black/30"
          />

          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="상세 창 닫기"
            data-testid="close-detail-modal-btn"
            className="absolute top-3.5 right-3.5 z-20 w-10 h-10 rounded-full bg-[#181818]/90 hover:bg-[#2C2C2C] text-white flex items-center justify-center shadow-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="relative sm:absolute sm:inset-x-0 sm:bottom-0 px-4 sm:px-7 pb-4 pt-3 sm:pt-12 z-10 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <GroupBadgePill groupId={groupId} label={groupMeta?.short_title} size="sm" onMedia />
              <GenerationBadge generation={generation} />
              <AvailabilityBadge status={video.availability} onMedia />
              <CategoryBadge category={video.category} size="sm" onMedia />
              {video.category === 'shorts_challenge' && <ShortsChallengeBadge onMedia />}
              {video.series_title_ko && (
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-[3px] bg-[#E50914] text-white border border-white/15 shadow-sm">
                  {video.series_title_ko}
                </span>
              )}
            </div>

            <h2 className="text-xl sm:text-3xl font-black text-[#F5F2EB] leading-tight break-keep drop-shadow">
              {video.title_ko}
            </h2>

            <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
              {videoPlan.isAvailable && videoPlan.primaryUrl ? (
                <a
                  href={videoPlan.primaryUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="detail-youtube-launch-link"
                  className="min-h-[42px] px-6 rounded-[4px] bg-white hover:bg-white/90 text-[#141414] text-[14px] font-extrabold inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <Play className="w-4 h-4 fill-current shrink-0" />
                  <span>
                    {activeTimestampSec && activeTimestampSec > 0
                      ? `${formatTimestampTag(activeTimestampSec)} 구간 재생`
                      : '공식 YouTube 재생'}
                  </span>
                  <ExternalLink className="w-3.5 h-3.5 opacity-70 shrink-0" />
                </a>
              ) : (
                <span
                  data-testid="detail-youtube-unavailable"
                  className="min-h-[42px] px-5 rounded-[4px] bg-[#2B2B2B] text-[#B3B3B3] text-[13px] font-semibold inline-flex items-center gap-2"
                >
                  <Tv className="w-4 h-4 shrink-0" />
                  <span>YouTube 공식 영상 미등록</span>
                </span>
              )}

              {activeTimestampSec && activeTimestampSec > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveTimestampSec(null)}
                  className="min-h-[42px] px-3.5 rounded-[4px] bg-[#2B2B2B] hover:bg-[#3A3A3A] text-[#F5C518] text-[12px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>처음부터 보기</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => onOpenQueueSheet(videoPlan, video.title_ko)}
                data-testid="detail-open-export-btn"
                className="min-h-[42px] px-4 rounded-[4px] bg-[#2B2B2B]/90 hover:bg-[#3A3A3A] text-white text-[13px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Copy className="w-4 h-4 text-[#D2D2D2]" />
                <span>링크 · ID 복사</span>
              </button>

              {matchingSeries && seriesPlan && seriesPlan.isAvailable && (
                <button
                  type="button"
                  onClick={() => onOpenQueueSheet(seriesPlan, matchingSeries.title_ko)}
                  data-testid="detail-series-queue-btn"
                  className="min-h-[42px] px-4 rounded-[4px] bg-[#E50914] hover:bg-[#F6121D] text-white text-[13px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <ListVideo className="w-4 h-4" />
                  <span>{matchingSeries.title_ko} 정주행 큐</span>
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="px-5 sm:px-7 py-5 space-y-7">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
            <div className="md:col-span-7 space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-[13px] tabular-nums">
                <span className="font-bold text-[#46D369]">{video.channel_name}</span>
                <span className="text-[#808080]">·</span>
                <span className="text-[#D2D2D2]">{publishedLabel}</span>
                {durLabel && (
                  <>
                    <span className="text-[#808080]">·</span>
                    <span className="text-[#D2D2D2]">{durLabel}</span>
                  </>
                )}
              </div>

              {video.stanning_hook_ko && (
                <div className="rounded-[4px] bg-[#E50914]/12 border border-[#E50914]/30 px-3 py-2 text-[12.5px] text-[#F5F2EB] leading-relaxed">
                  <strong className="text-[#F5C518] mr-1.5">입덕 포인트:</strong>
                  <span>{video.stanning_hook_ko}</span>
                </div>
              )}

              <p className="text-[14px] text-[#D2D2D2] leading-relaxed whitespace-pre-line break-keep">
                {video.summary_ko || '상세 영상 설명이 준비 중입니다.'}
              </p>

              {era && (
                <div
                  data-testid="detail-era-context"
                  className="rounded-[5px] bg-[#141414] border border-white/10 p-3 space-y-1"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                    <span className="font-extrabold text-[#F5C518]">
                      활동 시기 · {era.title_ko}
                    </span>
                    <span className="text-[#808080] tabular-nums">
                      타이틀곡 {era.title_track} · {era.release_date}
                    </span>
                  </div>
                  <p className="text-[12px] text-[#B3B3B3] leading-relaxed break-keep">
                    {era.concept_summary_ko}
                  </p>
                </div>
              )}

              {videoPlan.shortShareUrl && (
                <p className="text-[11.5px] text-[#808080] tabular-nums">
                  공유 링크: <code className="text-[#B3B3B3]">{videoPlan.shortShareUrl}</code>
                </p>
              )}
            </div>

            <div className="md:col-span-5 space-y-4 text-[13px]">
              {/* FULL untruncated member chips */}
              <div data-testid="detail-full-members" className="space-y-2">
                <div className="flex items-center justify-between gap-2 text-[#808080] text-[12px] font-semibold">
                  <span className="inline-flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5" />
                    <span>
                      멤버 전체 ({fullRoster.length > 0 ? fullRoster.length : video.featured_members.length}인)
                    </span>
                  </span>
                  {video.featured_members.length > 0 && fullRoster.length > 0 && (
                    <span className="text-[10.5px] text-[#F5C518]">강조 = 이 영상 주역</span>
                  )}
                </div>

                {fullRoster.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {fullRoster.map((member) => {
                      const isFeatured =
                        featuredMemberSet.has(member.member_id.toLowerCase()) ||
                        featuredMemberSet.has(member.name_ko.toLowerCase()) ||
                        featuredMemberSet.has(member.name_en.toLowerCase());
                      return (
                        <span
                          key={member.member_id}
                          data-testid={`detail-member-chip-${member.member_id}`}
                          className={`inline-flex items-center gap-1.5 pl-1 pr-2.5 py-0.5 rounded-full text-[11.5px] font-semibold border ${
                            isFeatured
                              ? 'bg-white/15 border-white/40 text-white'
                              : 'bg-white/[0.05] border-white/10 text-[#D2D2D8]'
                          }`}
                        >
                          <MemberMiniAvatar groupId={groupId} member={member} size={18} />
                          <span>{member.name_ko}</span>
                        </span>
                      );
                    })}
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {video.featured_members.map((name) => (
                      <span
                        key={name}
                        className="inline-flex items-center px-2 py-1 rounded-[4px] bg-[#222222] border border-white/10 text-[11.5px] font-semibold text-[#E5E5E5]"
                      >
                        {name}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {video.tags.length > 0 && (
                <div className="space-y-1.5">
                  <span className="block text-[#808080] text-[12px] font-semibold">
                    영상 키워드
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {video.tags.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() =>
                          onSelectFilter?.({
                            groupId,
                            category: video.category,
                            eraId: video.era_id,
                          })
                        }
                        className="min-h-[28px] px-2.5 py-0.5 rounded-[4px] bg-[#242424] hover:bg-[#E50914] text-[#D2D2D2] hover:text-white text-[11.5px] font-medium transition-colors cursor-pointer"
                      >
                        #{tag}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {relatedGlossary.length > 0 && (
            <section
              aria-label="연관 덕질 사전"
              data-testid="detail-related-glossary"
              className="space-y-3 pt-4 border-t border-[rgba(245,242,235,0.10)]"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-[#F5C518] shrink-0" />
                  <h3 className="text-[16px] font-bold text-[#F5F2EB]">
                    이 영상 속 덕질 용어 · 밈 ({relatedGlossary.length})
                  </h3>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {relatedGlossary.map((entry) => {
                  const hasTs =
                    entry.origin_video_id === video.video_id &&
                    typeof entry.origin_timestamp_sec === 'number' &&
                    entry.origin_timestamp_sec > 0;
                  return (
                    <div
                      key={entry.entry_id}
                      data-testid={`detail-glossary-chip-${entry.entry_id}`}
                      className="rounded-[5px] bg-[#141414] border border-white/10 p-3 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-extrabold text-[#F5F2EB]">
                          {entry.term_ko}
                          {entry.reading_or_alias && (
                            <span className="ml-1.5 text-[11px] font-medium text-[#808080]">
                              ({entry.reading_or_alias})
                            </span>
                          )}
                        </span>
                        {hasTs && (
                          <button
                            type="button"
                            onClick={() => setActiveTimestampSec(entry.origin_timestamp_sec!)}
                            className="px-2 py-0.5 rounded bg-[#E50914]/20 hover:bg-[#E50914] text-[#FCA5A5] hover:text-white text-[11px] font-bold tabular-nums cursor-pointer transition-colors"
                          >
                            {formatTimestampTag(entry.origin_timestamp_sec!)} 구간 적용
                          </button>
                        )}
                      </div>
                      <p className="text-[12px] text-[#B3B3B3] leading-relaxed break-keep">
                        {entry.meaning_ko}
                      </p>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {relatedPartnerBridges.length > 0 && onEnterGroupRoom && (
            <section
              aria-label="연관 그룹 전용관으로 건너가기"
              className="space-y-2.5 pt-4 border-t border-[rgba(245,242,235,0.10)]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-bold text-[#9A9A9A]">
                  원할 때만 다른 전용관으로 이동 · 연관 그룹관
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {relatedPartnerBridges.map((br) => (
                  <button
                    key={br.relationshipId}
                    type="button"
                    onClick={() => {
                      onClose();
                      onEnterGroupRoom(br.partnerGroupId);
                    }}
                    className="px-3 py-1.5 rounded-[5px] bg-[#141414] hover:bg-[#242424] border border-white/12 text-[12px] font-bold text-[#E5E5E5] hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <GroupBadgePill groupId={br.partnerGroupId} size="sm" />
                    <span className="text-[#9A9A9A] text-[11px]">{br.labelKo}</span>
                    <ArrowRight className="w-3.5 h-3.5 text-[#F5C518]" />
                  </button>
                ))}
              </div>
            </section>
          )}

          {recommendations.length > 0 && (
            <section
              aria-label="이 영상과 이어서 보기 좋은 입덕 추천"
              data-testid="detail-recommendations"
              className="space-y-3 pt-4 border-t border-[rgba(245,242,235,0.10)]"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#F5C518] shrink-0" />
                  <h3 className="text-[16px] font-bold text-[#F5F2EB]">
                    {resolveGroupShortTitle(groupId, groups)}에서 바로 이어보기
                  </h3>
                </div>
                <span className="text-[11.5px] text-[#808080] tabular-nums">
                  다음 화 · 케미 · 활동기 추천 {recommendations.length}편
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {recommendations.map((rec) => (
                  <button
                    key={`${rec.groupId}-${rec.videoId}`}
                    type="button"
                    data-testid={`detail-rec-card-${rec.groupId}-${rec.videoId}`}
                    onClick={() =>
                      onSelectTarget({
                        groupId: rec.groupId,
                        videoId: rec.videoId,
                        previewTitle: rec.titleKo,
                      })
                    }
                    className="group text-left bg-[#141414]/85 hover:bg-[#222222] border border-white/8 hover:border-white/25 rounded-[6px] overflow-hidden transition-colors cursor-pointer flex flex-col"
                  >
                    <ThumbnailImage
                      thumbnailUrl={rec.thumbnailUrl}
                      hqThumbnailUrl={rec.hqThumbnailUrl}
                      videoId={rec.videoId}
                      alt={`${rec.titleKo} 추천 썸네일`}
                      placeholderTitle={rec.titleKo}
                      placeholderSubtitle={rec.yearLabel}
                      groupId={rec.groupId}
                      category={rec.category}
                      className="rounded-none"
                    />
                    <div className="p-3 space-y-1.5 flex-1 flex flex-col justify-between">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <GroupBadgePill groupId={rec.groupId} size="sm" />
                          <span className="text-[11px] text-[#808080] tabular-nums">
                            {rec.yearLabel}
                          </span>
                        </div>
                        <p className="text-[13px] font-bold text-[#F5F2EB] line-clamp-1 break-keep">
                          {rec.titleKo}
                        </p>
                      </div>
                      <p
                        data-testid={`detail-rec-reason-${rec.groupId}-${rec.videoId}`}
                        className="text-[11px] font-semibold text-[#F5C518] line-clamp-1"
                      >
                        {rec.reasonKo}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {relatedPartnerBridges.length > 0 && onEnterGroupRoom && (
            <section
              aria-label="연관 그룹 전용관으로 건너가기"
              className="space-y-2.5 pt-4 border-t border-[rgba(245,242,235,0.10)]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-bold text-[#9A9A9A]">
                  원할 때만 다른 전용관으로 이동 · 연관 그룹관
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {relatedPartnerBridges.map((br) => (
                  <button
                    key={br.relationshipId}
                    type="button"
                    onClick={() => {
                      onClose();
                      onEnterGroupRoom(br.partnerGroupId);
                    }}
                    className="px-3 py-1.5 rounded-[5px] bg-[#141414] hover:bg-[#242424] border border-white/12 text-[12px] font-bold text-[#E5E5E5] hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <GroupBadgePill groupId={br.partnerGroupId} size="sm" />
                    <span className="text-[#9A9A9A] text-[11px]">{br.labelKo}</span>
                    <ArrowRight className="w-3.5 h-3.5 text-[#F5C518]" />
                  </button>
                ))}
              </div>
            </section>
          )}

          {(prevVideo || nextVideo) && (
            <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[rgba(245,242,235,0.10)]">
              <button
                type="button"
                disabled={!prevVideo}
                onClick={() =>
                  prevVideo &&
                  onSelectTarget({
                    groupId,
                    videoId: prevVideo.video_id,
                    previewTitle: prevVideo.title_ko,
                  })
                }
                data-testid="detail-prev-video-btn"
                className="min-h-[48px] px-3.5 py-2.5 rounded-[4px] bg-[#222222] hover:bg-[#2E2E2E] text-left disabled:opacity-35 transition-colors cursor-pointer disabled:cursor-default"
              >
                <span className="flex items-center gap-1 text-[11px] font-semibold text-[#808080]">
                  <ArrowLeft className="w-3.5 h-3.5" />
                  이전 영상
                </span>
                <span className="block text-[13px] font-bold text-white truncate mt-0.5">
                  {prevVideo ? prevVideo.title_ko : '첫 영상'}
                </span>
              </button>

              <button
                type="button"
                disabled={!nextVideo}
                onClick={() =>
                  nextVideo &&
                  onSelectTarget({
                    groupId,
                    videoId: nextVideo.video_id,
                    previewTitle: nextVideo.title_ko,
                  })
                }
                data-testid="detail-next-video-btn"
                className="min-h-[48px] px-3.5 py-2.5 rounded-[4px] bg-[#222222] hover:bg-[#2E2E2E] text-right disabled:opacity-35 transition-colors cursor-pointer disabled:cursor-default"
              >
                <span className="flex items-center justify-end gap-1 text-[11px] font-semibold text-[#808080]">
                  다음 영상
                  <ArrowRight className="w-3.5 h-3.5" />
                </span>
                <span className="block text-[13px] font-bold text-white truncate mt-0.5">
                  {nextVideo ? nextVideo.title_ko : '마지막 영상'}
                </span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default DetailModal;
