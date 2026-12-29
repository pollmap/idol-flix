import type { IdolVideo, SelfVarietySeries, VideoLinkPlan } from '../types/idol';

export const MAX_WATCH_LIST_SIZE = 50;

export function buildWatchHttpsUrl(videoId: string, timestampSec?: number | null): string {
  const base = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
  if (typeof timestampSec === 'number' && Number.isFinite(timestampSec) && timestampSec > 0) {
    return `${base}&t=${Math.floor(timestampSec)}s`;
  }
  return base;
}

export function buildEmbedUrl(videoId: string, timestampSec?: number | null): string {
  const params = new URLSearchParams({
    rel: '0',
    autoplay: '1',
    playsinline: '1',
  });
  if (typeof timestampSec === 'number' && Number.isFinite(timestampSec) && timestampSec > 0) {
    params.set('start', String(Math.floor(timestampSec)));
  }
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?${params.toString()}`;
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
  const primaryUrl = buildWatchHttpsUrl(cleanId, input.timestampSec);
  const shortShareUrl = buildShortShareHttpsUrl(cleanId, input.timestampSec);
  return {
    isAvailable: true,
    primaryUrl,
    shortShareUrl,
    playlistId: null,
    watchListUrls: [primaryUrl],
    totalVideos: 1,
  };
}

export function buildSeriesLinkPlan(
  series: SelfVarietySeries,
  videos: IdolVideo[]
): VideoLinkPlan {
  const byId = new Map(videos.map((v) => [v.video_id, v]));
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
  void byId;

  const watchListUrls: string[] = [];
  for (let i = 0; i < orderedIds.length; i += MAX_WATCH_LIST_SIZE) {
    watchListUrls.push(buildWatchVideosHttpsUrl(orderedIds.slice(i, i + MAX_WATCH_LIST_SIZE)));
  }

  if (series.official_playlist_id) {
    const playlistUrl = buildPlaylistHttpsUrl(series.official_playlist_id);
    return {
      isAvailable: true,
      primaryUrl: playlistUrl,
      shortShareUrl: orderedIds[0] ? buildShortShareHttpsUrl(orderedIds[0]) : playlistUrl,
      playlistId: series.official_playlist_id,
      watchListUrls: watchListUrls.length > 0 ? watchListUrls : [playlistUrl],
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
