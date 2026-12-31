import { useCallback, useMemo, useState } from 'react';
import { ExternalLink, Play, RefreshCw, Shuffle } from 'lucide-react';
import type { GroupMeta } from '../types/idol';
import {
  classifyProgramTag,
  formatDurationClock,
  formatViewCountKo,
  resolveGroupShortTitle,
} from '../lib/formatters';
import { buildWatchHttpsUrl } from '../lib/youtubeLink';
import { isShortVideoItem } from './ShortsVerticalRail';
import { ThumbnailImage } from './ThumbnailImage';
import { normalizeVideoToIdolVideo, type VideoCardItem } from './VideoCard';

export const RECENT_PICKS_STORAGE_KEY = 'idol_archive_recent_picks_v8';
export const RECENT_PICKS_RING_LIMIT = 40;

export type QuickMoodId = 'stage' | 'variety' | 'vocal' | 'fancam' | 'shorts';

export interface QuickMoodPickBarProps {
  items: readonly VideoCardItem[];
  groups: GroupMeta[];
  showGroupName?: boolean;
  scopeKey: string;
}

const MOOD_TABS: ReadonlyArray<{ id: QuickMoodId; label: string }> = [
  { id: 'stage', label: '무대 · 퍼포먼스' },
  { id: 'variety', label: '자체 예능' },
  { id: 'vocal', label: '보컬 라이브' },
  { id: 'fancam', label: '4K 직캠' },
  { id: 'shorts', label: '1분 쇼츠' },
];

export function readRecentPickRing(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.sessionStorage.getItem(RECENT_PICKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string' && x.length > 0)
      : [];
  } catch {
    return [];
  }
}

export function pushRecentPickRing(newIds: readonly string[]): string[] {
  const existing = readRecentPickRing();
  const merged = [...existing];
  for (const id of newIds) {
    if (!id) continue;
    const idx = merged.indexOf(id);
    if (idx !== -1) merged.splice(idx, 1);
    merged.push(id);
  }
  const trimmed = merged.slice(-RECENT_PICKS_RING_LIMIT);
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.setItem(RECENT_PICKS_STORAGE_KEY, JSON.stringify(trimmed));
    } catch {
      // Ignore storage quota errors
    }
  }
  return trimmed;
}

export function matchesQuickMood(item: VideoCardItem, mood: QuickMoodId): boolean {
  const norm = normalizeVideoToIdolVideo(item);
  const tag = classifyProgramTag({
    title: norm.title_ko,
    channelName: norm.channel_name,
    isShort: norm.category === 'shorts_challenge',
    category: norm.category,
    existingTag: norm.program_tag,
  });
  const isShort = isShortVideoItem({
    is_short: 'is_short' in item ? item.is_short : undefined,
    category: norm.category,
    program_tag: tag,
    duration_sec: norm.duration_sec,
    title_ko: norm.title_ko,
  });
  const isFancam =
    'fancam_type' in item ||
    /직캠|fancam|facecam|페이스캠|입덕직캠|원테이크|풀캠/i.test(norm.title_ko);

  if (mood === 'shorts') {
    return isShort;
  }
  if (mood === 'fancam') {
    return isFancam && !isShort;
  }
  if (mood === 'vocal') {
    return (
      !isShort &&
      (norm.category === 'live_vocal' ||
        tag === '리무진서비스' ||
        tag === '딩고' ||
        tag === '잇츠라이브' ||
        /라이브|cover|커버|보컬|킬링보이스|리무진/i.test(norm.title_ko))
    );
  }
  if (mood === 'variety') {
    return (
      !isShort &&
      (norm.category === 'self_variety' ||
        norm.category === 'guest_variety' ||
        tag === '자체 예능' ||
        /ep\.|화\b|키키팡팡|super\s*illit|1,2,3\s*ive|enozi|에노지|브이로그|비하인드/i.test(
          norm.title_ko
        ))
    );
  }
  // stage
  return (
    !isShort &&
    (norm.category === 'stage_perf' ||
      norm.category === 'mv_concept' ||
      tag === 'STUDIO CHOOM' ||
      tag === '인기가요' ||
      tag === '뮤직뱅크' ||
      tag === '쇼! 음악중심' ||
      tag === '엠카운트다운')
  );
}

/**
 * Selects up to `count` distinct videos weighted by popularity/recency while
 * avoiding IDs inside the 40-ID recent session ring buffer until exhausted.
 */
export function pickNonRepeatingVideos(
  pool: readonly VideoCardItem[],
  count = 3,
  recentIds: readonly string[] = readRecentPickRing(),
  rng: () => number = Math.random
): VideoCardItem[] {
  const deduped: VideoCardItem[] = [];
  const seen = new Set<string>();
  for (const item of pool) {
    const vid = normalizeVideoToIdolVideo(item).video_id;
    if (!vid || seen.has(vid)) continue;
    seen.add(vid);
    deduped.push(item);
  }
  if (deduped.length === 0) return [];

  const recentSet = new Set(recentIds);
  const fresh = deduped.filter((item) => !recentSet.has(normalizeVideoToIdolVideo(item).video_id));
  const primaryPool = fresh.length >= count ? fresh : deduped;

  // Deterministic weight based on views + freshness + small jitter for variety
  const scored = primaryPool.map((item) => {
    const norm = normalizeVideoToIdolVideo(item);
    const viewScore = Math.log10(Math.max(100, norm.view_count ?? 1000));
    const recencyBoost = norm.published_at?.startsWith('2026') ? 1.4 : 0.8;
    const weight = Math.max(0.5, viewScore * recencyBoost);
    return { item, key: rng() ** (1 / weight) };
  });

  scored.sort((a, b) => b.key - a.key);
  const picked = scored.slice(0, Math.min(count, scored.length)).map((s) => s.item);

  // If fresh pool had fewer than `count` items and we pulled from primaryPool, ensure fresh lead
  if (fresh.length > 0 && fresh.length < count) {
    const pickedIds = new Set(picked.map((p) => normalizeVideoToIdolVideo(p).video_id));
    const combined: VideoCardItem[] = [...fresh];
    for (const item of picked) {
      const vid = normalizeVideoToIdolVideo(item).video_id;
      if (!pickedIds.has(vid) || combined.some((c) => normalizeVideoToIdolVideo(c).video_id === vid)) {
        continue;
      }
      combined.push(item);
      if (combined.length >= count) break;
    }
    return combined.slice(0, count);
  }

  return picked;
}

export function QuickMoodPickBar({
  items,
  groups,
  showGroupName = false,
  scopeKey,
}: QuickMoodPickBarProps) {
  const [activeMood, setActiveMood] = useState<QuickMoodId | null>(null);
  const [pickedItems, setPickedItems] = useState<VideoCardItem[]>([]);

  const poolByMood = useMemo(() => {
    const map: Record<QuickMoodId, VideoCardItem[]> = {
      stage: [],
      variety: [],
      vocal: [],
      fancam: [],
      shorts: [],
    };
    for (const item of items) {
      for (const tab of MOOD_TABS) {
        if (matchesQuickMood(item, tab.id)) {
          map[tab.id].push(item);
        }
      }
    }
    return map;
  }, [items]);

  const runPick = useCallback(
    (mood: QuickMoodId | null) => {
      const pool = mood && poolByMood[mood].length > 0 ? poolByMood[mood] : items;
      const recent = readRecentPickRing();
      const next = pickNonRepeatingVideos(pool, 3, recent);
      const nextIds = next.map((it) => normalizeVideoToIdolVideo(it).video_id).filter(Boolean);
      if (nextIds.length > 0) {
        pushRecentPickRing(nextIds);
      }
      setActiveMood(mood);
      setPickedItems(next);
    },
    [items, poolByMood]
  );

  if (items.length === 0) return null;

  return (
    <section
      data-testid={`quick-mood-bar-${scopeKey}`}
      className="bg-[#131316]/85 rounded-2xl p-4 sm:p-5 space-y-4 min-w-0"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 min-w-0">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 max-w-full min-w-0">
          {MOOD_TABS.map((tab) => {
            const count = poolByMood[tab.id].length;
            const active = activeMood === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={active}
                disabled={count === 0}
                onClick={() => runPick(tab.id)}
                data-testid={`mood-pick-${tab.id}`}
                className={`px-3 py-1.5 rounded-full text-[12px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  active
                    ? 'bg-white text-[#0C0C0E]'
                    : 'bg-[#1A1A1E] text-[#A4A4AE] hover:text-[#F5F5F2] hover:bg-[#24242A]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => runPick(activeMood)}
          data-testid="mood-shuffle-btn"
          className="self-start sm:self-auto min-h-[34px] px-3.5 rounded-full bg-white hover:bg-white/90 text-[#0C0C0E] text-[12px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
        >
          {pickedItems.length > 0 ? (
            <>
              <RefreshCw className="w-3.5 h-3.5" />
              <span>다시 뽑기</span>
            </>
          ) : (
            <>
              <Shuffle className="w-3.5 h-3.5" />
              <span>셔플 픽</span>
            </>
          )}
        </button>
      </div>

      {pickedItems.length > 0 && (
        <div
          data-testid="mood-pick-strip"
          className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1 ed-fade-in"
        >
          {pickedItems.map((item) => {
            const norm = normalizeVideoToIdolVideo(item);
            const watchUrl = buildWatchHttpsUrl(norm.video_id);
            const groupShort = resolveGroupShortTitle(norm.group_id, groups);
            const dur = formatDurationClock(norm.duration_sec);
            const views = formatViewCountKo(norm.view_count);
            const meta = [showGroupName ? groupShort : '', norm.channel_name, views]
              .filter(Boolean)
              .join(' · ');

            return (
              <a
                key={`pick-${norm.group_id}-${norm.video_id}`}
                href={watchUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid={`mood-pick-card-${norm.video_id}`}
                className="group flex sm:flex-col items-start gap-3 sm:gap-2 rounded-xl bg-[#0C0C0E]/75 hover:bg-[#1A1A1E] p-2.5 transition-colors min-w-0"
              >
                <div className="relative w-[132px] sm:w-full aspect-video rounded-lg overflow-hidden bg-[#131316] shrink-0">
                  <ThumbnailImage
                    thumbnailUrl={norm.thumbnail_url}
                    hqThumbnailUrl={norm.hq_thumbnail_url}
                    videoId={norm.video_id}
                    alt={norm.title_ko}
                    groupId={norm.group_id}
                    fillContainer
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-1.5 left-1.5 w-7 h-7 rounded-full bg-black/75 group-hover:bg-white text-white group-hover:text-[#0C0C0E] flex items-center justify-center transition-colors"
                  >
                    <Play className="w-3 h-3 fill-current ml-0.5" />
                  </span>
                  {dur && (
                    <span className="pointer-events-none absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/80 text-[10px] font-medium text-[#F5F5F2] tabular-nums">
                      {dur}
                    </span>
                  )}
                </div>

                <div className="min-w-0 flex-1 w-full">
                  <h3 className="text-[13px] font-semibold text-[#F5F5F2] group-hover:text-white leading-snug line-clamp-2 break-keep">
                    {norm.title_ko}
                  </h3>
                  <p className="mt-1 text-[11.5px] text-[#767680] truncate tabular-nums inline-flex items-center gap-1 max-w-full">
                    <span className="truncate">{meta}</span>
                    <ExternalLink className="w-3 h-3 shrink-0 opacity-70" />
                  </p>
                </div>
              </a>
            );
          })}
        </div>
      )}
    </section>
  );
}

export default QuickMoodPickBar;
