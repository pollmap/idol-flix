import { useMemo } from 'react';
import { Info, Play } from 'lucide-react';
import type {
  ArchiveVideoItem,
  GroupId,
  GroupMeta,
  HubVideoUnit,
  IdolVideo,
  SearchIndexEntry,
  VideoAvailability,
  VideoCategory,
  YouTubeLinkPlan,
  YouTubeUrlMode,
} from '../types/idol';
import {
  AVAILABILITY_META,
  AvailabilityBadge,
  VIDEO_CATEGORY_META,
  formatDurationKo,
  resolveGroupShortTitle,
  resolveMemberLabels,
} from '../lib/formatters';
import { buildVideoLinkPlan } from '../lib/youtubeLink';
import { GroupBadgePill, ShortsChallengeBadge } from './BrandAssets';
import { ThumbnailImage } from './ThumbnailImage';
import type { DetailTarget } from './DetailModal';

export type CinemaVideoItem = HubVideoUnit | IdolVideo | SearchIndexEntry;
export type VideoCardItem = CinemaVideoItem | ArchiveVideoItem;

export function isArchiveVideoItem(item: VideoCardItem): item is ArchiveVideoItem {
  return 'is_short' in item;
}

export function normalizeArchiveVideo(item: ArchiveVideoItem): IdolVideo {
  return {
    video_id: item.video_id,
    group_id: item.group_id,
    era_id: item.era_id ?? '',
    category: item.is_short && item.category !== 'shorts_challenge' ? 'shorts_challenge' : item.category,
    availability: item.is_short ? 'official_clip' : 'official_full',
    title_ko: item.title_ko,
    channel_id: item.channel_id,
    channel_name: item.channel_name,
    published_at: item.published_at ?? '',
    duration_sec: item.duration_sec,
    series_id: null,
    series_title_ko: null,
    episode_index: null,
    featured_members: item.featured_members ?? [],
    tags: item.tags ?? [],
    summary_ko: `${item.channel_name} 공식 채널 아카이브 영상입니다.`,
    stanning_hook_ko: '',
    thumbnail_url: item.thumbnail_url,
    hq_thumbnail_url: item.hq_thumbnail_url,
    is_recommended_entry: false,
  };
}

export interface NormalizedVideoItem {
  videoId: string;
  groupId: GroupId;
  eraId: string;
  titleKo: string;
  summaryKo: string;
  channelName: string;
  publishedAt: string;
  yearLabel: string;
  durationSec: number;
  category: VideoCategory;
  availability: VideoAvailability;
  featuredMembers: string[];
  seriesTitleKo?: string | null;
  thumbnailUrl?: string | null;
  hqThumbnailUrl?: string | null;
  isRecommendedEntry: boolean;
  plan: YouTubeLinkPlan;
}

export function extractVideoId(item: VideoCardItem): string {
  if ('video_id' in item) return item.video_id;
  return item.id;
}

export function normalizeVideoItem(
  item: VideoCardItem,
  urlMode: YouTubeUrlMode
): NormalizedVideoItem {
  const resolved = isArchiveVideoItem(item) ? normalizeArchiveVideo(item) : item;
  const videoId = extractVideoId(resolved);
  const publishedAt = resolved.published_at || '';
  const yearLabel = publishedAt.slice(0, 4) || '';
  const plan = buildVideoLinkPlan({
    videoId,
    titleKo: resolved.title_ko,
    groupId: resolved.group_id,
    durationSec: resolved.duration_sec,
    channelName: resolved.channel_name,
    urlMode,
  });

  return {
    videoId,
    groupId: resolved.group_id,
    eraId: resolved.era_id,
    titleKo: resolved.title_ko,
    summaryKo: resolved.summary_ko,
    channelName: resolved.channel_name,
    publishedAt,
    yearLabel,
    durationSec: resolved.duration_sec,
    category: resolved.category,
    availability: resolved.availability,
    featuredMembers: resolved.featured_members ?? [],
    seriesTitleKo: resolved.series_title_ko ?? null,
    thumbnailUrl: resolved.thumbnail_url,
    hqThumbnailUrl: resolved.hq_thumbnail_url,
    isRecommendedEntry: 'is_recommended_entry' in resolved ? resolved.is_recommended_entry : false,
    plan,
  };
}

export interface VideoCardProps {
  item: VideoCardItem;
  groups: GroupMeta[];
  urlMode: YouTubeUrlMode;
  onOpenDetail: (target: DetailTarget) => void;
  onOpenQueueSheet?: (plan: YouTubeLinkPlan, title: string) => void;
  variant?: 'rail' | 'grid';
  cardTestId?: string;
  playTestId?: string;
  detailTestId?: string;
  showMembers?: boolean;
  hideGroupBadge?: boolean;
  hideCategoryBadge?: boolean;
}

export function VideoCard({
  item,
  groups,
  urlMode,
  onOpenDetail,
  variant = 'rail',
  cardTestId,
  playTestId,
  detailTestId,
  showMembers = false,
  hideGroupBadge = false,
  hideCategoryBadge = false,
}: VideoCardProps) {
  const norm = useMemo(() => normalizeVideoItem(item, urlMode), [item, urlMode]);
  const groupShort = resolveGroupShortTitle(norm.groupId, groups);
  const catMeta = VIDEO_CATEGORY_META[norm.category];
  const availabilityMeta = AVAILABILITY_META[norm.availability] ?? AVAILABILITY_META.official_full;
  const durLabel = formatDurationKo(norm.durationSec);
  const isShorts = norm.category === 'shorts_challenge';

  const detailTarget: DetailTarget = {
    groupId: norm.groupId,
    videoId: norm.videoId,
    previewTitle: norm.titleKo,
    fallbackVideo: isArchiveVideoItem(item) ? normalizeArchiveVideo(item) : undefined,
  };

  const resolvedCardTestId = cardTestId ?? `video-card-${norm.groupId}-${norm.videoId}`;
  const resolvedPlayTestId = playTestId ?? `video-card-play-${norm.groupId}-${norm.videoId}`;
  const resolvedDetailTestId = detailTestId ?? `video-card-detail-${norm.groupId}-${norm.videoId}`;

  const metaParts = [hideGroupBadge ? '' : groupShort, norm.yearLabel, durLabel].filter(Boolean);

  if (variant === 'grid') {
    return (
      <article
        data-testid={resolvedCardTestId}
        className="group bg-[#181818] hover:bg-[#202020] rounded-[4px] overflow-hidden flex flex-col transition-colors duration-200 border-b border-[rgba(245,242,235,0.08)]"
      >
        <div className="relative aspect-video w-full overflow-hidden bg-[#181818]">
          <button
            type="button"
            onClick={() => onOpenDetail(detailTarget)}
            aria-label={`${norm.titleKo} 상세 정보 보기`}
            className={`w-full h-full block text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F5F2EB]/70 cursor-pointer ${
              isShorts ? 'scale-[1.08]' : ''
            }`}
          >
            <ThumbnailImage
              thumbnailUrl={norm.thumbnailUrl}
              hqThumbnailUrl={norm.hqThumbnailUrl}
              videoId={norm.videoId}
              alt={`${norm.titleKo} 썸네일`}
              badge={catMeta?.shortKo ?? groupShort}
              placeholderTitle={norm.titleKo}
              placeholderSubtitle={norm.yearLabel}
              groupId={norm.groupId}
              category={norm.category}
              className="rounded-none"
            />
          </button>

          {!hideCategoryBadge && isShorts ? (
            <div className="pointer-events-none absolute top-1.5 left-1.5">
              <ShortsChallengeBadge onMedia />
            </div>
          ) : (
            !hideCategoryBadge &&
            norm.seriesTitleKo && (
              <div className="pointer-events-none absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-[3px] bg-[#141414]/90 border border-white/15 backdrop-blur-sm text-[10px] font-bold text-[#F5F2EB] max-w-[55%] truncate">
                {norm.seriesTitleKo}
              </div>
            )
          )}

          {!hideGroupBadge && (
            <div className="pointer-events-none absolute top-1.5 right-1.5">
              <GroupBadgePill groupId={norm.groupId} label={groupShort} size="sm" onMedia />
            </div>
          )}

          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-[#181818] to-transparent"
          />
        </div>

        <div className="p-3.5 pt-2 flex-1 flex flex-col justify-between gap-3">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-[#B3B3B3] tabular-nums truncate">
                {metaParts.join(' · ')}
              </span>
              <AvailabilityBadge status={norm.availability} />
            </div>

            <h3 className="text-[15px] font-bold text-[#F5F2EB] leading-snug line-clamp-2 break-keep">
              {norm.titleKo}
            </h3>

            {showMembers && norm.featuredMembers.length > 0 && (
              <p className="text-[12px] text-[#808080] leading-snug break-keep">
                {resolveMemberLabels(norm.groupId, norm.featuredMembers, groups).join(', ')}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2">
            {norm.plan.isAvailable && norm.plan.primaryUrl && (
              <a
                href={norm.plan.primaryUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid={resolvedPlayTestId}
                className="flex-1 min-w-0 min-h-[38px] px-3 rounded-[4px] bg-white hover:bg-white/90 text-[#141414] text-[12px] font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                <span className="truncate">재생</span>
              </a>
            )}

            <button
              type="button"
              onClick={() => onOpenDetail(detailTarget)}
              data-testid={resolvedDetailTestId}
              aria-label={`${norm.titleKo} 상세 정보`}
              className="min-h-[38px] px-3 rounded-[4px] bg-[#2E2E2E] hover:bg-[#3E3E3E] text-white text-[12px] font-semibold inline-flex items-center justify-center gap-1 shrink-0 transition-colors cursor-pointer"
            >
              <Info className="w-3.5 h-3.5" />
              <span>상세</span>
            </button>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article
      data-testid={resolvedCardTestId}
      className="group nf-card-zoom relative w-[220px] sm:w-[250px] lg:w-[270px] shrink-0 snap-start"
    >
      <div
        style={{ borderRadius: 'var(--group-radius, 6px)' }}
        className="relative aspect-video w-full overflow-hidden bg-[#181818] shadow-[0_6px_18px_rgba(0,0,0,0.45)]"
      >
        <button
          type="button"
          onClick={() => onOpenDetail(detailTarget)}
          aria-label={`${norm.titleKo} 상세 정보 보기`}
          className={`w-full h-full block text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F5F2EB]/70 cursor-pointer ${
            isShorts ? 'scale-[1.08]' : ''
          }`}
        >
          <ThumbnailImage
            thumbnailUrl={norm.thumbnailUrl}
            hqThumbnailUrl={norm.hqThumbnailUrl}
            videoId={norm.videoId}
            alt={`${norm.titleKo} 썸네일`}
            badge={catMeta?.shortKo ?? groupShort}
            placeholderTitle={norm.titleKo}
            placeholderSubtitle={norm.yearLabel}
            groupId={norm.groupId}
            category={norm.category}
            className="rounded-none"
          />
        </button>

        {!hideCategoryBadge && isShorts ? (
          <div className="pointer-events-none absolute top-1.5 left-1.5">
            <ShortsChallengeBadge onMedia />
          </div>
        ) : (
          !hideCategoryBadge &&
          norm.seriesTitleKo && (
            <div className="pointer-events-none absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-[3px] bg-[#141414]/90 border border-white/15 backdrop-blur-sm text-[10px] font-bold text-[#F5F2EB] max-w-[55%] truncate">
              {norm.seriesTitleKo}
            </div>
          )
        )}

        {!hideGroupBadge && (
          <div className="pointer-events-none absolute top-1.5 right-1.5">
            <GroupBadgePill groupId={norm.groupId} label={groupShort} size="sm" onMedia />
          </div>
        )}

        <div className="nf-touch-quickplay absolute bottom-1.5 right-1.5 z-10 items-center justify-center">
          {norm.plan.isAvailable && norm.plan.primaryUrl && (
            <a
              href={norm.plan.primaryUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`${norm.titleKo} YouTube 재생`}
              className="w-7 h-7 rounded-full bg-white/95 hover:bg-white text-[#141414] flex items-center justify-center shadow-md transition-transform active:scale-95 shrink-0"
            >
              <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
            </a>
          )}
        </div>

        <div className="nf-card-hover-overlay pointer-events-none absolute inset-0 bg-gradient-to-t from-[#141414]/95 via-[#141414]/45 to-transparent flex flex-col justify-end p-2.5">
          <div className="pointer-events-auto flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {norm.plan.isAvailable && norm.plan.primaryUrl && (
                <a
                  href={norm.plan.primaryUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid={resolvedPlayTestId}
                  aria-label={`${norm.titleKo} YouTube 재생`}
                  className="w-8 h-8 rounded-full bg-white/95 hover:bg-white text-[#141414] flex items-center justify-center shadow-md transition-transform active:scale-95 shrink-0"
                >
                  <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                </a>
              )}
              <button
                type="button"
                onClick={() => onOpenDetail(detailTarget)}
                data-testid={resolvedDetailTestId}
                aria-label={`${norm.titleKo} 상세 정보`}
                className="w-8 h-8 rounded-full border border-white/50 bg-[#181818]/85 hover:border-white hover:bg-white/15 text-white flex items-center justify-center transition-colors shrink-0 cursor-pointer"
              >
                <Info className="w-3.5 h-3.5" />
              </button>
            </div>
            {!hideCategoryBadge && (
              <span
                className="text-[10px] font-extrabold px-1.5 py-0.5 rounded-[2px] bg-black/75"
                style={{ color: availabilityMeta.color }}
              >
                {catMeta?.shortKo ?? availabilityMeta.label}
              </span>
            )}
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={() => onOpenDetail(detailTarget)}
        className="w-full text-left mt-1.5 px-0.5 focus:outline-none cursor-pointer"
      >
        <h3 className="text-[13px] font-bold text-[#E5E5E5] group-hover:text-white leading-snug line-clamp-1 transition-colors">
          {norm.titleKo}
        </h3>
        <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-[#8A8E9A] tabular-nums">
          {!hideCategoryBadge && (
            <span
              aria-hidden="true"
              className="w-1.5 h-1.5 rounded-full shrink-0"
              style={{ backgroundColor: catMeta?.color ?? '#E50914' }}
            />
          )}
          <span className="truncate">
            {metaParts.join(' · ')}
            {!hideCategoryBadge && catMeta ? ` · ${catMeta.shortKo}` : ''}
          </span>
        </div>
      </button>
    </article>
  );
}

export default VideoCard;
