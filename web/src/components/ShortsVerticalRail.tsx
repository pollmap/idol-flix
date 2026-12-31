import { Play } from 'lucide-react';
import type { GroupMeta } from '../types/idol';
import {
  formatDurationClock,
  formatViewCountKo,
  resolveGroupShortTitle,
} from '../lib/formatters';
import { buildWatchHttpsUrl } from '../lib/youtubeLink';
import { ResilientPhotoImg } from './ResilientPhotoImg';
import { normalizeVideoToIdolVideo, type VideoCardItem } from './VideoCard';

const LONGFORM_TITLE_MARKER_RE =
  /\[[^\]]+\]|\||\b(?:mv|m\/v|teaser|behind|vlog|special|film|episode|ep\.?\s*\d|live|cover|ver\.|version|performance|choreography|stage|fancam|cam|interview|making|highlight|medley|challenge\s*behind|tour|concert|festival|official\s*video)\b|브이로그|비하인드|방송|직캠|라이브|커버|무대|가요대제전|가요대전|가요대축제|뮤직뱅크|인기가요|음악중심|엠카운트다운|스페셜|메이킹|인터뷰|예능|자컨|화\b/i;

/**
 * Classifies whether a video item is a vertical YouTube Short (9:16) so 16:9
 * horizontal grids never render pillarboxed Shorts and Shorts route cleanly to
 * the 9:16 ShortsVerticalRail.
 */
export function isShortVideoItem(item: {
  is_short?: boolean | null;
  category?: string | null;
  program_tag?: string | null;
  duration_sec?: number | null;
  title_ko?: string | null;
}): boolean {
  if (item.is_short === true) return true;
  if (item.category === 'shorts_challenge') return true;
  if (item.program_tag === '쇼츠') return true;
  if (typeof item.duration_sec === 'number' && item.duration_sec > 0 && item.duration_sec <= 65) {
    return true;
  }
  const title = (item.title_ko ?? '').trim();
  if (title && /#shorts\b|\bshorts\b/i.test(title)) {
    return true;
  }
  // Catch RSS-ingested vertical Shorts missing duration_sec (duration_sec === 0)
  // that lack standard long-form structural markers (brackets, pipes, MV/Behind/방송/etc.).
  if ((!item.duration_sec || item.duration_sec === 0) && title && !LONGFORM_TITLE_MARKER_RE.test(title)) {
    const hashtagMatches = title.match(/#[^\s#]+/g);
    if (hashtagMatches && hashtagMatches.length >= 2) {
      return true;
    }
    if (item.category === 'behind_live' && title.length <= 34) {
      return true;
    }
  }
  return false;
}

export interface ShortsVerticalRailProps {
  items: readonly VideoCardItem[];
  groups: GroupMeta[];
  showGroupName?: boolean;
  testId?: string;
}

/**
 * Renders vertical 9:16 YouTube Shorts cards without cropping idols into 16:9.
 * Every card hands off directly to the native YouTube app on 1 tap.
 */
export function ShortsVerticalRail({
  items,
  groups,
  showGroupName = false,
  testId = 'shorts-vertical-rail',
}: ShortsVerticalRailProps) {
  if (items.length === 0) return null;

  return (
    <div
      data-testid={testId}
      className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3.5"
    >
      {items.map((item) => {
        const norm = normalizeVideoToIdolVideo(item);
        const watchUrl = buildWatchHttpsUrl(norm.video_id);
        const dur = formatDurationClock(norm.duration_sec);
        const views = formatViewCountKo(norm.view_count);
        const groupShort = showGroupName
          ? resolveGroupShortTitle(norm.group_id, groups)
          : '';
        const primaryThumb =
          norm.hq_thumbnail_url ||
          norm.thumbnail_url ||
          `https://i.ytimg.com/vi/${encodeURIComponent(norm.video_id)}/maxresdefault.jpg`;
        const secondaryThumb =
          norm.thumbnail_url ||
          `https://i.ytimg.com/vi/${encodeURIComponent(norm.video_id)}/hqdefault.jpg`;

        return (
          <article
            key={`short-${norm.group_id}-${norm.video_id}`}
            data-testid={`short-card-${norm.video_id}`}
            className="group min-w-0"
          >
            <a
              href={watchUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`${norm.title_ko} YouTube 쇼츠 재생`}
              className="block focus:outline-none focus-visible:ring-1 focus-visible:ring-white/60 rounded-xl"
            >
              <div className="relative aspect-[9/16] rounded-xl overflow-hidden bg-[#131316]">
                <ResilientPhotoImg
                  primaryUrl={primaryThumb}
                  secondaryUrl={secondaryThumb}
                  alt={norm.title_ko}
                  groupId={norm.group_id}
                  compactFallback
                  className="w-full h-full object-cover object-center group-hover:scale-[1.03] transition-transform duration-300"
                />
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/85 via-black/35 to-transparent" />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-2.5 right-2.5 w-7 h-7 rounded-full bg-black/70 group-hover:bg-white text-white group-hover:text-[#0C0C0E] flex items-center justify-center transition-colors"
                >
                  <Play className="w-3 h-3 fill-current ml-0.5" />
                </span>
                <div className="pointer-events-none absolute inset-x-2.5 bottom-2.5 space-y-1">
                  <h3 className="text-[12.5px] font-semibold text-[#F5F5F2] leading-snug line-clamp-2 break-keep">
                    {norm.title_ko}
                  </h3>
                  <p className="text-[10.5px] text-[#D0D0D8] tabular-nums truncate">
                    {[groupShort, views, dur].filter(Boolean).join(' · ')}
                  </p>
                </div>
              </div>
            </a>
          </article>
        );
      })}
    </div>
  );
}

export default ShortsVerticalRail;
