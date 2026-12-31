import type {
  ArchiveVideoItem,
  IdolVideo,
  SelfVarietySeries,
  VideoLinkPlan,
} from '../types/idol';
import { comparePublishedDate } from './formatters';

export const MAX_WATCH_LIST_SIZE = 50;

const VALID_PLAYLIST_ID_RE = /^(?:PL|OLAK5uy_|UU|RD)[A-Za-z0-9_-]{8,}$/;

export function isValidYouTubePlaylistId(playlistId?: string | null): playlistId is string {
  return Boolean(playlistId && VALID_PLAYLIST_ID_RE.test(playlistId.trim()));
}

/**
 * Builds a YouTube App Universal Link (opens native iOS/Android YouTube app with
 * continuous playlist queue when playlistId is provided).
 */
export function buildWatchHttpsUrl(
  videoId: string,
  timestampSec?: number | null,
  playlistId?: string | null
): string {
  let url = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
  if (isValidYouTubePlaylistId(playlistId)) {
    url += `&list=${encodeURIComponent(playlistId.trim())}`;
  }
  if (typeof timestampSec === 'number' && Number.isFinite(timestampSec) && timestampSec > 0) {
    url += `&t=${Math.floor(timestampSec)}s`;
  }
  return url;
}

export function buildShortShareHttpsUrl(
  videoId: string,
  timestampSec?: number | null
): string {
  const base = `https://youtu.be/${encodeURIComponent(videoId)}`;
  if (typeof timestampSec === 'number' && Number.isFinite(timestampSec) && timestampSec > 0) {
    return `${base}?t=${Math.floor(timestampSec)}`;
  }
  return base;
}

export function buildPlaylistHttpsUrl(playlistId: string): string {
  return `https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}`;
}

export function buildWatchVideosHttpsUrl(videoIds: string[]): string {
  return `https://www.youtube.com/watch_videos?video_ids=${videoIds
    .map(encodeURIComponent)
    .join(',')}`;
}

export function buildVideoLinkPlan(input: {
  videoId: string;
  timestampSec?: number | null;
  playlistId?: string | null;
}): VideoLinkPlan {
  const cleanId = input.videoId.trim();
  if (!cleanId) {
    return {
      isAvailable: false,
      primaryUrl: null,
      shortShareUrl: null,
      playlistId: null,
      watchListUrls: [],
      totalVideos: 0,
    };
  }
  const validPl = isValidYouTubePlaylistId(input.playlistId)
    ? input.playlistId.trim()
    : null;
  const primaryUrl = buildWatchHttpsUrl(cleanId, input.timestampSec, validPl);
  const shortShareUrl = buildShortShareHttpsUrl(cleanId, input.timestampSec);
  return {
    isAvailable: true,
    primaryUrl,
    shortShareUrl,
    playlistId: validPl,
    watchListUrls: [primaryUrl],
    totalVideos: 1,
  };
}

export function buildSeriesLinkPlan(
  series: SelfVarietySeries,
  videos: IdolVideo[]
): VideoLinkPlan {
  const seen = new Set<string>();
  const orderedIds: string[] = [];
  for (const id of series.episode_video_ids) {
    if (id && !seen.has(id)) {
      seen.add(id);
      orderedIds.push(id);
    }
  }
  if (orderedIds.length === 0) {
    for (const v of videos) {
      if (v.video_id && !seen.has(v.video_id)) {
        seen.add(v.video_id);
        orderedIds.push(v.video_id);
      }
    }
  }

  const watchListUrls: string[] = [];
  for (let i = 0; i < orderedIds.length; i += MAX_WATCH_LIST_SIZE) {
    watchListUrls.push(buildWatchVideosHttpsUrl(orderedIds.slice(i, i + MAX_WATCH_LIST_SIZE)));
  }

  const validPlaylistId = isValidYouTubePlaylistId(series.official_playlist_id)
    ? series.official_playlist_id.trim()
    : null;

  if (validPlaylistId) {
    const starterId = (series.starter_video_id || orderedIds[0] || '').trim();
    const universalPlayUrl = starterId
      ? buildWatchHttpsUrl(starterId, null, validPlaylistId)
      : buildPlaylistHttpsUrl(validPlaylistId);
    return {
      isAvailable: true,
      primaryUrl: universalPlayUrl,
      shortShareUrl: starterId
        ? buildShortShareHttpsUrl(starterId)
        : buildPlaylistHttpsUrl(validPlaylistId),
      playlistId: validPlaylistId,
      watchListUrls: [universalPlayUrl],
      totalVideos: Math.max(1, orderedIds.length),
    };
  }

  const primaryUrl = watchListUrls[0] ?? null;
  return {
    isAvailable: Boolean(primaryUrl),
    primaryUrl,
    shortShareUrl: orderedIds[0] ? buildShortShareHttpsUrl(orderedIds[0]) : null,
    playlistId: null,
    watchListUrls,
    totalVideos: orderedIds.length,
  };
}

function buildSeriesTitleMatcher(series: SelfVarietySeries): RegExp | null {
  const sid = series.series_id.toLowerCase();
  const title = series.title_ko;
  if (sid.includes('kikipangpang') || title.includes('키키팡팡')) {
    return /키키팡팡|kikipangpang/i;
  }
  if (sid.includes('whykiiikiii_house') || /whykiiikiii\s*house/i.test(title)) {
    return /whykiiikiii\s*house/i;
  }
  if (sid.includes('kiiipoiiint') || /kiiipoiiint/i.test(title)) {
    return /kiiipoiiint/i;
  }
  if (sid.includes('mystery') || /mystery\s*club/i.test(title)) {
    return /mystery\s*club|미스터리\s*클럽/i;
  }
  if (sid.includes('super_illit') || /super\s*illit/i.test(title)) {
    return /super\s*illit|슈퍼\s*아일릿/i;
  }
  if (sid.includes('ill_like_it') || /i'?ll\s*like\s*it/i.test(title)) {
    return /i'?ll\s*like\s*it/i;
  }
  if (sid.includes('night_of_illit') || /night\s*of\s*illit/i.test(title)) {
    return /night\s*of\s*illit/i;
  }
  if (sid.includes('123_ive') || /1,2,3\s*ive/i.test(title)) {
    return /1,2,3\s*ive/i;
  }
  if (sid.includes('ive_on') || /\bive\s*on\b/i.test(title)) {
    return /\bive\s*on\b/i;
  }
  if (sid.includes('ive_off') || /\bive\s*(?:off|log)\b/i.test(title)) {
    return /\bive\s*(?:off|log)\b/i;
  }
  if (sid.includes('enozi') || /enozi|에노지/i.test(title)) {
    return /enozi|에노지/i;
  }
  if (sid.includes('arcade') || /arcade|아케이드/i.test(title)) {
    return /iz\*?one\s*arcade|아이즈원\s*아케이드/i;
  }
  if (sid.includes('chu') || /아이즈원\s*츄/i.test(title)) {
    return /아이즈원\s*츄|iz\*?one\s*chu/i;
  }
  return null;
}

/**
 * Merges full series episodes from both catalog.videos and archive.items
 * (deduped by video_id, ordered by series.episode_video_ids or chronologically EP.1..EP.N).
 */
export function resolveSeriesEpisodes(
  series: SelfVarietySeries,
  catalogVideos: readonly IdolVideo[],
  archiveItems?: readonly ArchiveVideoItem[] | null
): IdolVideo[] {
  const explicitIds = new Set(series.episode_video_ids ?? []);
  const explicitOrder = new Map<string, number>();
  (series.episode_video_ids ?? []).forEach((id, idx) => {
    if (id && !explicitOrder.has(id)) explicitOrder.set(id, idx);
  });
  const titleRegex = buildSeriesTitleMatcher(series);

  const byId = new Map<string, IdolVideo>();

  for (const v of catalogVideos) {
    const matched =
      v.series_id === series.series_id ||
      explicitIds.has(v.video_id) ||
      Boolean(titleRegex && titleRegex.test(v.title_ko));
    if (matched && !byId.has(v.video_id)) {
      byId.set(v.video_id, v);
    }
  }

  for (const it of archiveItems ?? []) {
    if (byId.has(it.video_id)) continue;
    const isExplicit = explicitIds.has(it.video_id);
    const isTitleMatch = Boolean(!it.is_short && titleRegex && titleRegex.test(it.title_ko));
    if (!isExplicit && !isTitleMatch) continue;
    byId.set(it.video_id, {
      video_id: it.video_id,
      group_id: it.group_id,
      era_id: it.era_id ?? '',
      category: it.category,
      availability: it.is_short ? 'official_clip' : 'official_full',
      program_tag: it.program_tag,
      title_ko: it.title_ko,
      channel_id: it.channel_id,
      channel_name: it.channel_name,
      published_at: it.published_at ?? '',
      duration_sec: it.duration_sec,
      view_count: it.view_count ?? null,
      series_id: series.series_id,
      series_title_ko: series.title_ko,
      featured_members: it.featured_members ?? [],
      tags: it.tags ?? [],
      summary_ko: `${it.channel_name} 공식 영상`,
      thumbnail_url: it.thumbnail_url,
      hq_thumbnail_url: it.hq_thumbnail_url,
    });
  }

  return Array.from(byId.values()).sort((a, b) => {
    const aIdx = explicitOrder.get(a.video_id);
    const bIdx = explicitOrder.get(b.video_id);
    if (aIdx !== undefined && bIdx !== undefined) return aIdx - bIdx;
    if (aIdx !== undefined) return -1;
    if (bIdx !== undefined) return 1;
    if (typeof a.episode_index === 'number' && typeof b.episode_index === 'number') {
      if (a.episode_index !== b.episode_index) return a.episode_index - b.episode_index;
    }
    return comparePublishedDate(a.published_at, b.published_at, 'oldest');
  });
}
