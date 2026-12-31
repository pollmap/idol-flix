import { useMemo } from 'react';
import { ExternalLink, Play } from 'lucide-react';
import type {
  ArchiveVideoItem,
  FancamItem,
  GroupMeta,
  HubVideoUnit,
  IdolVideo,
  LiveFeedVideoItem,
  ProgramTag,
  SearchIndexEntry,
  VideoCategory,
} from '../types/idol';
import {
  classifyProgramTag,
  formatDateDot,
  formatDurationClock,
  formatViewCountKo,
  resolveFancamSongTitle,
  resolveGroupShortTitle,
  resolveMemberLabels,
} from '../lib/formatters';
import { buildWatchHttpsUrl } from '../lib/youtubeLink';
import { ThumbnailImage } from './ThumbnailImage';

export type VideoCardItem =
  | HubVideoUnit
  | IdolVideo
  | ArchiveVideoItem
  | LiveFeedVideoItem
  | FancamItem
  | SearchIndexEntry;

function isArchiveItem(item: VideoCardItem): item is ArchiveVideoItem {
  return 'is_short' in item && 'tags' in item && 'channel_id' in item;
}

function isFancamItem(item: VideoCardItem): item is FancamItem {
  return 'fancam_type' in item;
}

function isIdolVideo(item: VideoCardItem): item is IdolVideo {
  return 'availability' in item && 'channel_id' in item;
}

export function normalizeVideoToIdolVideo(item: VideoCardItem): IdolVideo {
  if (isIdolVideo(item)) {
    return item;
  }
  if (isFancamItem(item)) {
    return {
      video_id: item.video_id,
      group_id: item.group_id,
      era_id: item.era_id ?? '',
      category: 'stage_perf',
      availability: 'official_performance',
      program_tag: item.program_tag,
      title_ko: item.title_ko,
      channel_id: '',
      channel_name: item.channel_name,
      published_at: item.published_at ?? '',
      duration_sec: item.duration_sec,
      view_count: item.view_count ?? null,
      featured_members: item.member_id && item.member_id !== 'all' ? [item.member_id] : [],
      tags: [
        item.fancam_type,
        item.broadcast_show,
        resolveFancamSongTitle(item),
      ].filter(Boolean),
      summary_ko: `${item.channel_name} · ${item.broadcast_show} ${item.fancam_type}`,
      thumbnail_url: item.thumbnail_url,
      hq_thumbnail_url: item.hq_thumbnail_url,
    };
  }
  if (isArchiveItem(item)) {
    return {
      video_id: item.video_id,
      group_id: item.group_id,
      era_id: item.era_id ?? '',
      category:
        item.is_short && item.category !== 'shorts_challenge'
          ? 'shorts_challenge'
          : item.category,
      availability: item.is_short ? 'official_clip' : 'official_full',
      program_tag: item.program_tag,
      title_ko: item.title_ko,
      channel_id: item.channel_id,
      channel_name: item.channel_name,
      published_at: item.published_at ?? '',
      duration_sec: item.duration_sec,
      view_count: item.view_count ?? null,
      featured_members: item.featured_members ?? [],
      tags: item.tags ?? [],
      summary_ko: `${item.channel_name} 공식 영상`,
      thumbnail_url: item.thumbnail_url,
      hq_thumbnail_url: item.hq_thumbnail_url,
    };
  }
  const vid =
    'video_id' in item && item.video_id ? item.video_id : 'id' in item ? item.id : '';
  const isShort =
    'is_short' in item ? Boolean(item.is_short) : item.category === 'shorts_challenge';
  const channelName = item.channel_name ?? '';
  return {
    video_id: vid,
    group_id: item.group_id,
    era_id: item.era_id ?? '',
    category: item.category ?? 'stage_perf',
    availability: isShort ? 'official_clip' : 'official_full',
    program_tag: item.program_tag,
    title_ko: item.title_ko,
    channel_id: '',
    channel_name: channelName,
    published_at: item.published_at ?? '',
    duration_sec: item.duration_sec ?? 0,
    view_count: item.view_count ?? null,
    series_title_ko: 'series_title_ko' in item ? (item.series_title_ko ?? null) : null,
    featured_members: item.featured_members ?? [],
    tags: 'tags' in item && Array.isArray(item.tags) ? item.tags : [],
    summary_ko:
      'summary_ko' in item && item.summary_ko ? item.summary_ko : `${channelName} 공식 영상`,
    thumbnail_url: item.thumbnail_url ?? '',
    hq_thumbnail_url: item.hq_thumbnail_url ?? item.thumbnail_url ?? '',
  };
}

export interface VideoCardProps {
  item: VideoCardItem;
  groups: GroupMeta[];
  showGroupName?: boolean;
  showMembers?: boolean;
  layout?: 'vertical' | 'horizontal';
  testId?: string;
}

/**
 * Direct 1-tap YouTube handoff video card (zero in-page embeds).
 * Opens native YouTube app on mobile / YouTube watch page on desktop.
 */
export function VideoCard({
  item,
  groups,
  showGroupName = false,
  showMembers = false,
  layout = 'vertical',
  testId,
}: VideoCardProps) {
  const norm = useMemo(() => normalizeVideoToIdolVideo(item), [item]);
  const watchUrl = buildWatchHttpsUrl(norm.video_id);
  const groupShort = resolveGroupShortTitle(norm.group_id, groups);
  const programTag: ProgramTag = classifyProgramTag({
    title: norm.title_ko,
    channelName: norm.channel_name,
    isShort: norm.category === 'shorts_challenge',
    category: norm.category as VideoCategory,
    existingTag: norm.program_tag,
  });

  const dateLabel = formatDateDot(norm.published_at);
  const viewLabel = formatViewCountKo(norm.view_count);
  const durationLabel = formatDurationClock(norm.duration_sec);
  const memberNames = showMembers
    ? resolveMemberLabels(norm.group_id, norm.featured_members, groups)
    : [];

  const metaParts = [
    showGroupName ? groupShort : '',
    programTag,
    dateLabel,
    viewLabel,
  ].filter(Boolean);

  if (layout === 'horizontal') {
    return (
      <article
        data-testid={testId ?? `video-card-${norm.group_id}-${norm.video_id}`}
        className="group py-3 ed-hairline-b last:border-b-0"
      >
        <a
          href={watchUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${norm.title_ko} YouTube에서 재생`}
          className="flex items-start gap-3.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-white/60 rounded-md"
        >
          <div className="relative w-[136px] sm:w-[152px] shrink-0 rounded-md overflow-hidden bg-[#131316]">
            <ThumbnailImage
              thumbnailUrl={norm.thumbnail_url}
              hqThumbnailUrl={norm.hq_thumbnail_url}
              videoId={norm.video_id}
              alt={norm.title_ko}
              groupId={norm.group_id}
            />
            {durationLabel && (
              <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/80 text-[10px] font-medium text-[#F5F5F2] tabular-nums">
                {durationLabel}
              </span>
            )}
          </div>

          <div className="min-w-0 flex-1 py-0.5">
            <h3 className="text-[14px] font-semibold text-[#F5F5F2] group-hover:text-white leading-snug line-clamp-2 break-keep">
              {norm.title_ko}
            </h3>
            <p className="mt-1.5 text-[12px] text-[#767680] tabular-nums truncate">
              {metaParts.join(' · ')}
            </p>
            {memberNames.length > 0 && (
              <p className="mt-1 text-[11.5px] text-[#A4A4AE] truncate">
                {memberNames.join(' · ')}
              </p>
            )}
          </div>
        </a>
      </article>
    );
  }

  return (
    <article
      data-testid={testId ?? `video-card-${norm.group_id}-${norm.video_id}`}
      className="group flex flex-col"
    >
      <a
        href={watchUrl}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`${norm.title_ko} YouTube에서 재생`}
        className="flex flex-col text-left focus:outline-none focus-visible:ring-1 focus-visible:ring-white/60 rounded-lg"
      >
        <div className="relative rounded-lg overflow-hidden bg-[#131316]">
          <ThumbnailImage
            thumbnailUrl={norm.thumbnail_url}
            hqThumbnailUrl={norm.hq_thumbnail_url}
            videoId={norm.video_id}
            alt={norm.title_ko}
            groupId={norm.group_id}
            className="group-hover:scale-[1.02] transition-transform duration-300"
          />

          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-2.5 left-2.5 w-8 h-8 rounded-full bg-black/75 group-hover:bg-white text-white group-hover:text-[#0C0C0E] flex items-center justify-center opacity-90 sm:opacity-80 group-hover:opacity-100 transition-all"
          >
            <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
          </span>

          {durationLabel && (
            <span className="pointer-events-none absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/80 text-[10.5px] font-medium text-[#F5F5F2] tabular-nums">
              {durationLabel}
            </span>
          )}
        </div>

        <div className="mt-2.5 min-w-0">
          <h3 className="text-[14px] font-semibold text-[#F5F5F2] group-hover:text-white leading-snug line-clamp-2 break-keep">
            {norm.title_ko}
          </h3>
          <p className="mt-1 text-[12px] text-[#767680] tabular-nums truncate flex items-center gap-1">
            <span className="truncate">{metaParts.join(' · ')}</span>
            <ExternalLink className="w-3 h-3 shrink-0 opacity-0 group-hover:opacity-75 transition-opacity" />
          </p>
          {memberNames.length > 0 && (
            <p className="mt-0.5 text-[11.5px] text-[#A4A4AE] truncate">
              {memberNames.join(' · ')}
            </p>
          )}
        </div>
      </a>
    </article>
  );
}

export default VideoCard;
