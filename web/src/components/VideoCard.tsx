import { useMemo } from 'react';
import { Play } from 'lucide-react';
import type {
  ArchiveVideoItem,
  FancamItem,
  GroupId,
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
import { ThumbnailImage } from './ThumbnailImage';

export type VideoCardItem =
  | HubVideoUnit
  | IdolVideo
  | ArchiveVideoItem
  | LiveFeedVideoItem
  | FancamItem
  | SearchIndexEntry;

export interface PlayerTarget {
  groupId: GroupId;
  videoId: string;
  previewTitle?: string;
  initialTimestampSec?: number | null;
  autoplay?: boolean;
  fallbackVideo?: IdolVideo;
}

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
      category: item.is_short && item.category !== 'shorts_challenge' ? 'shorts_challenge' : item.category,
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
  const vid = 'video_id' in item && item.video_id ? item.video_id : ('id' in item ? item.id : '');
  const isShort = 'is_short' in item ? Boolean(item.is_short) : item.category === 'shorts_challenge';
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
    summary_ko: 'summary_ko' in item && item.summary_ko ? item.summary_ko : `${channelName} 공식 영상`,
    thumbnail_url: item.thumbnail_url ?? '',
    hq_thumbnail_url: item.hq_thumbnail_url ?? item.thumbnail_url ?? '',
  };
}

export interface VideoCardProps {
  item: VideoCardItem;
  groups: GroupMeta[];
  onOpenPlayer: (target: PlayerTarget) => void;
  showGroupName?: boolean;
  showMembers?: boolean;
  layout?: 'vertical' | 'horizontal';
  testId?: string;
}

export function VideoCard({
  item,
  groups,
  onOpenPlayer,
  showGroupName = false,
  showMembers = false,
  layout = 'vertical',
  testId,
}: VideoCardProps) {
  const norm = useMemo(() => normalizeVideoToIdolVideo(item), [item]);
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

  const openModal = (autoplay = false) => {
    onOpenPlayer({
      groupId: norm.group_id,
      videoId: norm.video_id,
      previewTitle: norm.title_ko,
      autoplay,
      fallbackVideo: norm,
    });
  };

  if (layout === 'horizontal') {
    return (
      <article
        data-testid={testId ?? `video-card-${norm.group_id}-${norm.video_id}`}
        className="group flex items-start gap-3.5 py-3 ed-hairline-b last:border-b-0"
      >
        <button
          type="button"
          onClick={() => openModal(false)}
          className="relative w-[136px] sm:w-[152px] shrink-0 rounded-md overflow-hidden bg-[#131316] cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-white/60"
        >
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
        </button>

        <div className="min-w-0 flex-1 py-0.5">
          <button
            type="button"
            onClick={() => openModal(false)}
            className="text-left w-full cursor-pointer focus:outline-none"
          >
            <h3 className="text-[14px] font-semibold text-[#F5F5F2] group-hover:text-white leading-snug line-clamp-2 break-keep">
              {norm.title_ko}
            </h3>
          </button>
          <p className="mt-1.5 text-[12px] text-[#767680] tabular-nums truncate">
            {metaParts.join(' · ')}
          </p>
          {memberNames.length > 0 && (
            <p className="mt-1 text-[11.5px] text-[#A4A4AE] truncate">
              {memberNames.join(' · ')}
            </p>
          )}
        </div>
      </article>
    );
  }

  return (
    <article
      data-testid={testId ?? `video-card-${norm.group_id}-${norm.video_id}`}
      className="group flex flex-col"
    >
      <div className="relative rounded-lg overflow-hidden bg-[#131316]">
        <button
          type="button"
          onClick={() => openModal(false)}
          aria-label={`${norm.title_ko} 재생`}
          className="block w-full text-left cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-white/60"
        >
          <ThumbnailImage
            thumbnailUrl={norm.thumbnail_url}
            hqThumbnailUrl={norm.hq_thumbnail_url}
            videoId={norm.video_id}
            alt={norm.title_ko}
            groupId={norm.group_id}
            className="group-hover:scale-[1.02] transition-transform duration-300"
          />
        </button>

        <button
          type="button"
          onClick={() => openModal(true)}
          aria-label={`${norm.title_ko} 바로 재생`}
          className="absolute bottom-2.5 left-2.5 w-8 h-8 rounded-full bg-black/70 hover:bg-white text-white hover:text-[#0C0C0E] flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 transition-all cursor-pointer"
        >
          <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
        </button>

        {durationLabel && (
          <span className="pointer-events-none absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/80 text-[10.5px] font-medium text-[#F5F5F2] tabular-nums">
            {durationLabel}
          </span>
        )}
      </div>

      <button
        type="button"
        onClick={() => openModal(false)}
        className="mt-2.5 text-left cursor-pointer focus:outline-none"
      >
        <h3 className="text-[14px] font-semibold text-[#F5F5F2] group-hover:text-white leading-snug line-clamp-2 break-keep">
          {norm.title_ko}
        </h3>
        <p className="mt-1 text-[12px] text-[#767680] tabular-nums truncate">
          {metaParts.join(' · ')}
        </p>
        {memberNames.length > 0 && (
          <p className="mt-0.5 text-[11.5px] text-[#A4A4AE] truncate">
            {memberNames.join(' · ')}
          </p>
        )}
      </button>
    </article>
  );
}

export default VideoCard;
