import type {
  GroupId,
  HubVideoUnit,
  IdolVideo,
  SelfVarietySeries,
  YouTubeExportBundle,
  YouTubeLinkPlan,
  YouTubeQueueBatch,
  YouTubeUrlMode,
} from '../types/idol';

export const MAX_WATCH_VIDEOS_BATCH = 50;

export function applyYouTubeUrlMode(
  httpsUrl: string,
  urlMode: YouTubeUrlMode = 'https'
): string {
  if (urlMode !== 'android_intent') {
    return httpsUrl;
  }

  try {
    const parsed = new URL(httpsUrl);
    const isWatch = parsed.pathname === '/watch' && parsed.searchParams.has('v');
    const isPlaylist = parsed.pathname === '/playlist' && parsed.searchParams.has('list');
    if (!isWatch && !isPlaylist) {
      return httpsUrl;
    }
    const stripped = httpsUrl.replace(/^https?:\/\//i, '');
    return `intent://${stripped}#Intent;package=com.google.android.youtube;scheme=https;end`;
  } catch {
    return httpsUrl;
  }
}

export function buildWatchHttpsUrl(videoId: string, timestampSec?: number | null): string {
  const base = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
  if (typeof timestampSec === 'number' && Number.isFinite(timestampSec) && timestampSec > 0) {
    return `${base}&t=${Math.floor(timestampSec)}s`;
  }
  return base;
}

export function buildWatchUrl(
  videoId: string,
  urlMode: YouTubeUrlMode = 'https',
  timestampSec?: number | null
): string {
  return applyYouTubeUrlMode(buildWatchHttpsUrl(videoId, timestampSec), urlMode);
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

export function formatYouTubeExport(videoIds: string[]): YouTubeExportBundle {
  const uniqueIds: string[] = [];
  const seen = new Set<string>();
  for (const id of videoIds) {
    if (id && !seen.has(id)) {
      seen.add(id);
      uniqueIds.push(id);
    }
  }

  const urls = uniqueIds.map((id) => buildWatchHttpsUrl(id));
  const watchVideosUrls: string[] = [];
  for (let i = 0; i < uniqueIds.length; i += MAX_WATCH_VIDEOS_BATCH) {
    watchVideosUrls.push(buildWatchVideosHttpsUrl(uniqueIds.slice(i, i + MAX_WATCH_VIDEOS_BATCH)));
  }

  return {
    videoIds: uniqueIds,
    idsNewline: uniqueIds.join('\n'),
    idsComma: uniqueIds.join(','),
    urlsNewline: urls.join('\n'),
    watchVideosUrls,
  };
}

export interface VideoLinkInput {
  videoId: string;
  titleKo: string;
  groupId: GroupId;
  durationSec?: number;
  channelName?: string;
  timestampSec?: number | null;
  urlMode?: YouTubeUrlMode;
}

export function buildVideoLinkPlan(input: VideoLinkInput): YouTubeLinkPlan {
  const urlMode = input.urlMode ?? 'https';
  const cleanId = input.videoId.trim();
  if (!cleanId) {
    return {
      isAvailable: false,
      level: null,
      strategyLabel: 'YouTube 공식 영상 미등록',
      primaryUrl: null,
      primaryHttpsUrl: null,
      shortShareUrl: null,
      playlistId: null,
      batches: [],
      totalVideos: 0,
      exportBundle: formatYouTubeExport([]),
      noteKo: '재생 가능한 공식 YouTube 영상 ID가 없습니다.',
    };
  }

  const hasTimestamp =
    typeof input.timestampSec === 'number' &&
    Number.isFinite(input.timestampSec) &&
    input.timestampSec > 0;
  const primaryHttpsUrl = buildWatchHttpsUrl(cleanId, input.timestampSec);
  const primaryUrl = applyYouTubeUrlMode(primaryHttpsUrl, urlMode);
  const shortShareUrl = buildShortShareHttpsUrl(cleanId, input.timestampSec);

  const batchVideo = {
    videoId: cleanId,
    title: input.titleKo,
    groupId: input.groupId,
    durationSec: input.durationSec ?? 0,
    httpsUrl: primaryHttpsUrl,
    url: primaryUrl,
  };

  return {
    isAvailable: true,
    level: 3,
    strategyLabel: hasTimestamp
      ? `공식 영상 · ${Math.floor(input.timestampSec!)}초 구간 바로 재생`
      : '공식 YouTube 바로 재생',
    primaryUrl,
    primaryHttpsUrl,
    shortShareUrl,
    playlistId: null,
    batches: [
      {
        batchIndex: 1,
        label: '공식 영상 1편',
        videoIds: [cleanId],
        httpsUrl: primaryHttpsUrl,
        url: primaryUrl,
        videos: [batchVideo],
      },
    ],
    totalVideos: 1,
    exportBundle: formatYouTubeExport([cleanId]),
    noteKo: input.channelName
      ? `${input.channelName} 공식 YouTube 채널 영상으로 모바일·데스크톱에서 즉시 재생됩니다.`
      : '공식 YouTube 채널 영상으로 모바일·데스크톱에서 즉시 재생됩니다.',
  };
}

export function buildQueueLinkPlan(
  videos: Array<Pick<IdolVideo, 'video_id' | 'title_ko' | 'group_id' | 'duration_sec'>>,
  options: {
    titleKo?: string;
    playlistId?: string | null;
    urlMode?: YouTubeUrlMode;
    labelPrefix?: string;
  } = {}
): YouTubeLinkPlan {
  const urlMode = options.urlMode ?? 'https';
  const uniqueVideos: Array<Pick<IdolVideo, 'video_id' | 'title_ko' | 'group_id' | 'duration_sec'>> = [];
  const seen = new Set<string>();
  for (const v of videos) {
    if (!v.video_id || seen.has(v.video_id)) continue;
    seen.add(v.video_id);
    uniqueVideos.push(v);
  }

  if (options.playlistId) {
    const plHttps = buildPlaylistHttpsUrl(options.playlistId);
    const allIds = uniqueVideos.map((v) => v.video_id);
    return {
      isAvailable: true,
      level: 1,
      strategyLabel: '공식 재생목록 (PL)',
      primaryUrl: applyYouTubeUrlMode(plHttps, urlMode),
      primaryHttpsUrl: plHttps,
      shortShareUrl:
        allIds[0] !== undefined ? buildShortShareHttpsUrl(allIds[0]) : null,
      playlistId: options.playlistId,
      batches: [],
      totalVideos: Math.max(1, allIds.length),
      exportBundle: formatYouTubeExport(allIds),
      noteKo: '공식 채널 재생목록으로 모바일 YouTube 앱에서 순서대로 이어서 재생됩니다.',
    };
  }

  if (uniqueVideos.length === 0) {
    return buildVideoLinkPlan({
      videoId: '',
      titleKo: options.titleKo ?? '아카이브 영상',
      groupId: 'kiiikiii',
      urlMode,
    });
  }

  if (uniqueVideos.length === 1) {
    const single = uniqueVideos[0];
    return buildVideoLinkPlan({
      videoId: single.video_id,
      titleKo: single.title_ko,
      groupId: single.group_id,
      durationSec: single.duration_sec,
      urlMode,
    });
  }

  const labelPrefix = options.labelPrefix ?? '정주행 큐';
  const batches: YouTubeQueueBatch[] = [];
  for (let i = 0; i < uniqueVideos.length; i += MAX_WATCH_VIDEOS_BATCH) {
    const slice = uniqueVideos.slice(i, i + MAX_WATCH_VIDEOS_BATCH);
    const batchIndex = Math.floor(i / MAX_WATCH_VIDEOS_BATCH) + 1;
    const ids = slice.map((v) => v.video_id);
    const httpsUrl = buildWatchVideosHttpsUrl(ids);
    batches.push({
      batchIndex,
      label: `${labelPrefix} ${batchIndex} · ${ids.length}편`,
      videoIds: ids,
      httpsUrl,
      url: httpsUrl,
      videos: slice.map((v) => ({
        videoId: v.video_id,
        title: v.title_ko,
        groupId: v.group_id,
        durationSec: v.duration_sec,
        httpsUrl: buildWatchHttpsUrl(v.video_id),
        url: buildWatchUrl(v.video_id, urlMode),
      })),
    });
  }

  const first = batches[0];
  return {
    isAvailable: true,
    level: 2,
    strategyLabel:
      batches.length > 1
        ? `${batches.length}개 배치 큐 (${uniqueVideos.length}편)`
        : `연속 재생 큐 (${uniqueVideos.length}편)`,
    primaryUrl: first.url,
    primaryHttpsUrl: first.httpsUrl,
    shortShareUrl: buildShortShareHttpsUrl(uniqueVideos[0].video_id),
    playlistId: null,
    batches,
    totalVideos: uniqueVideos.length,
    exportBundle: formatYouTubeExport(uniqueVideos.map((v) => v.video_id)),
    noteKo:
      '모바일 YouTube 앱에서 연속 재생 큐로 열립니다. iOS Safari에서 첫 편만 열릴 경우 아래 개별 영상 링크를 이용하세요.',
  };
}

export function buildSeriesLinkPlan(
  series: SelfVarietySeries,
  videos: IdolVideo[],
  urlMode: YouTubeUrlMode = 'https'
): YouTubeLinkPlan {
  const byId = new Map(videos.map((v) => [v.video_id, v]));
  const ordered = series.episode_video_ids
    .map((id) => byId.get(id))
    .filter((v): v is IdolVideo => Boolean(v));
  const targetVideos = ordered.length > 0 ? ordered : videos;

  return buildQueueLinkPlan(targetVideos, {
    titleKo: series.title_ko,
    playlistId: series.official_playlist_id,
    urlMode,
    labelPrefix: series.title_ko,
  });
}

export function buildHubVideoLinkPlan(
  unit: HubVideoUnit | IdolVideo,
  urlMode: YouTubeUrlMode = 'https',
  timestampSec?: number | null
): YouTubeLinkPlan {
  return buildVideoLinkPlan({
    videoId: unit.video_id,
    titleKo: unit.title_ko,
    groupId: unit.group_id,
    durationSec: unit.duration_sec,
    channelName: unit.channel_name,
    timestampSec,
    urlMode,
  });
}
