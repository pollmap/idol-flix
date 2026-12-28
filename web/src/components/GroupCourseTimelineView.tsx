import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownUp,
  ChevronDown,
  Info,
  ListVideo,
  Loader2,
  Play,
  Search,
} from 'lucide-react';
import type {
  DurationBucket,
  GroupArchive,
  GroupBundle,
  GroupId,
  GroupMeta,
  IdolEra,
  IdolVideo,
  VideoCategory,
  YouTubeLinkPlan,
  YouTubeUrlMode,
} from '../types/idol';
import {
  GROUP_FALLBACK_META,
  ORDERED_VIDEO_CATEGORIES,
  VIDEO_CATEGORY_META,
  formatDurationKo,
  resolveMemberLabels,
  sanitizeArchivalCopy,
} from '../lib/formatters';
import { buildQueueLinkPlan, buildSeriesLinkPlan, buildWatchUrl } from '../lib/youtubeLink';
import { ShortsChallengeBadge } from './BrandAssets';
import { MemberMiniAvatar } from './MemberPortrait';
import { ThumbnailImage } from './ThumbnailImage';
import {
  VideoCard,
  extractVideoId,
  isArchiveVideoItem,
  normalizeArchiveVideo,
  type CinemaVideoItem,
} from './VideoCard';
import type { DetailTarget } from './DetailModal';

export type CourseSubMode = 'roadmap' | 'archive';

export interface GroupCourseTimelineViewProps {
  groupId: GroupId;
  groupMeta: GroupMeta;
  bundle: GroupBundle;
  archive: GroupArchive | null;
  loadingArchive: boolean;
  groups: GroupMeta[];
  initialSubMode?: CourseSubMode;
  initialCategory?: VideoCategory | '';
  initialEraId?: string;
  initialMember?: string;
  urlMode: YouTubeUrlMode;
  onOpenDetail: (target: DetailTarget) => void;
  onOpenQueueSheet: (plan: YouTubeLinkPlan, title: string) => void;
}

const PAGE_SIZE = 48;

const COLLECTION_STEP_TITLES: Record<number, string> = {
  1: '대표곡 · MV',
  2: '자체 콘텐츠',
  3: '무대 · 라이브',
  4: '비하인드 · 케미',
};

const ERA_TYPE_LABELS: Record<IdolEra['era_type'], string> = {
  debut: '데뷔',
  single: '싱글',
  mini_album: '미니앨범',
  full_album: '정규앨범',
  special: '스페셜',
  unit: '유닛',
};

function getSafeCategory(item: CinemaVideoItem): VideoCategory {
  if (isArchiveVideoItem(item)) {
    return item.is_short && item.category !== 'shorts_challenge'
      ? 'shorts_challenge'
      : item.category;
  }
  return item.category;
}

export function GroupCourseTimelineView({
  groupId,
  groupMeta,
  bundle,
  archive,
  loadingArchive,
  groups,
  initialSubMode = 'archive',
  initialCategory = '',
  initialEraId = '',
  initialMember = '',
  urlMode,
  onOpenDetail,
  onOpenQueueSheet,
}: GroupCourseTimelineViewProps) {
  const [subMode, setSubMode] = useState<CourseSubMode>(initialSubMode);
  const [selectedStepNum, setSelectedStepNum] = useState<1 | 2 | 3 | 4>(1);
  const [selectedEraId, setSelectedEraId] = useState<string>(initialEraId);
  const [selectedYear, setSelectedYear] = useState<number | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<VideoCategory | ''>(initialCategory);
  const [selectedMember, setSelectedMember] = useState<string>(initialMember);
  const [durationFilter, setDurationFilter] = useState<DurationBucket>('all');
  const [query, setQuery] = useState('');
  const [sortMode, setSortMode] = useState<'oldest_first' | 'newest_first'>('oldest_first');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  useEffect(() => {
    setSubMode(initialSubMode);
  }, [initialSubMode]);

  useEffect(() => {
    setSelectedCategory(initialCategory);
    if (initialCategory) setSubMode('archive');
  }, [initialCategory]);

  useEffect(() => {
    setSelectedEraId(initialEraId);
    if (initialEraId) setSubMode('archive');
  }, [initialEraId]);

  useEffect(() => {
    setSelectedMember(initialMember);
    if (initialMember) setSubMode('archive');
  }, [initialMember]);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [groupId, selectedEraId, selectedYear, selectedCategory, selectedMember, durationFilter, query, sortMode]);

  const accent = groupMeta.accent_color || GROUP_FALLBACK_META[groupId].accentColor;
  const videoMap = useMemo(
    () => new Map(bundle.catalog.videos.map((v) => [v.video_id, v])),
    [bundle.catalog.videos]
  );

  const sortedEras = useMemo(
    () => [...bundle.eras].sort((a, b) => a.release_date.localeCompare(b.release_date)),
    [bundle.eras]
  );

  const eraOrderMap = useMemo(() => {
    const m = new Map<string, number>();
    sortedEras.forEach((e, idx) => m.set(e.era_id, idx));
    return m;
  }, [sortedEras]);

  const eraTitleMap = useMemo(
    () => new Map(sortedEras.map((e) => [e.era_id, e.title_ko])),
    [sortedEras]
  );

  const eraCoverMap = useMemo(() => {
    const map = new Map<string, IdolVideo>();
    for (const era of sortedEras) {
      const fromKey = era.key_video_ids
        .map((id) => videoMap.get(id))
        .find((v): v is IdolVideo => Boolean(v));
      const fromEra =
        fromKey ??
        bundle.catalog.videos.find((v) => v.era_id === era.era_id && v.category === 'mv_concept') ??
        bundle.catalog.videos.find((v) => v.era_id === era.era_id) ??
        bundle.catalog.videos[0];
      if (fromEra) map.set(era.era_id, fromEra);
    }
    return map;
  }, [bundle.catalog.videos, sortedEras, videoMap]);

  const allCourseVideos = useMemo(() => {
    const seen = new Set<string>();
    const out: IdolVideo[] = [];
    for (const step of bundle.roadmap.steps) {
      for (const vid of step.recommended_video_ids) {
        const v = videoMap.get(vid);
        if (v && !seen.has(vid)) {
          seen.add(vid);
          out.push(v);
        }
      }
    }
    return out;
  }, [bundle.roadmap.steps, videoMap]);

  const fullCoursePlan = useMemo(
    () =>
      allCourseVideos.length > 0
        ? buildQueueLinkPlan(allCourseVideos, {
            titleKo: `${groupMeta.short_title} 대표 컬렉션`,
            urlMode,
            labelPrefix: `${groupMeta.short_title} 컬렉션`,
          })
        : null,
    [allCourseVideos, groupMeta.short_title, urlMode]
  );

  const mergedVideos = useMemo(() => {
    const map = new Map<string, { video: IdolVideo; isShort: boolean; viewCount: number }>();
    const viewMap = new Map<string, number>();
    if (archive && archive.group_id === groupId) {
      for (const it of archive.items) {
        if (typeof it.view_count === 'number') viewMap.set(it.video_id, it.view_count);
      }
    }
    for (const v of bundle.catalog.videos) {
      map.set(v.video_id, {
        video: v,
        isShort: v.category === 'shorts_challenge' || (v.duration_sec > 0 && v.duration_sec <= 65),
        viewCount: viewMap.get(v.video_id) ?? 0,
      });
    }
    if (archive && archive.group_id === groupId) {
      for (const it of archive.items) {
        if (!it.video_id || map.has(it.video_id)) continue;
        map.set(it.video_id, {
          video: normalizeArchiveVideo(it),
          isShort: Boolean(it.is_short || it.category === 'shorts_challenge'),
          viewCount: it.view_count ?? 0,
        });
      }
    }
    return Array.from(map.values());
  }, [archive, bundle.catalog.videos, groupId]);

  const availableYears = useMemo(() => {
    const yrs = new Set<number>();
    for (const { video } of mergedVideos) {
      const yr = Number((video.published_at || '').slice(0, 4));
      if (Number.isFinite(yr) && yr >= 2005 && yr <= 2030) yrs.add(yr);
    }
    return Array.from(yrs).sort((a, b) => a - b);
  }, [mergedVideos]);

  const catCounts = useMemo(() => {
    const c: Record<VideoCategory, number> = {
      self_variety: 0,
      mv_concept: 0,
      stage_perf: 0,
      live_vocal: 0,
      guest_variety: 0,
      behind_live: 0,
      meme_viral: 0,
      shorts_challenge: 0,
    };
    for (const { video } of mergedVideos) {
      const cat = getSafeCategory(video);
      if (c[cat] !== undefined) c[cat] += 1;
    }
    return c;
  }, [mergedVideos]);

  const filteredVideos = useMemo(() => {
    const q = query.trim().toLowerCase();
    const targetMemberLower = selectedMember.trim().toLowerCase();

    const matched = mergedVideos.filter(({ video, isShort }) => {
      if (selectedEraId && video.era_id !== selectedEraId) return false;
      if (selectedYear !== null) {
        const yr = Number((video.published_at || '').slice(0, 4));
        if (yr !== selectedYear) return false;
      }
      if (selectedCategory && getSafeCategory(video) !== selectedCategory) return false;

      if (durationFilter === 'shorts' && !isShort) return false;
      if (durationFilter === 'medium' && (isShort || video.duration_sec >= 900)) return false;
      if (durationFilter === 'long' && (isShort || video.duration_sec < 900)) return false;

      if (targetMemberLower) {
        const resolved = resolveMemberLabels(groupId, video.featured_members, groups);
        const hit = [...video.featured_members, ...resolved].some(
          (m) => m.trim().toLowerCase() === targetMemberLower
        );
        if (!hit) return false;
      }

      if (q) {
        const hay = [
          video.title_ko,
          video.summary_ko,
          video.channel_name,
          ...video.featured_members,
          ...video.tags,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    matched.sort((a, b) => {
      const dA = (a.video.published_at || '').trim();
      const dB = (b.video.published_at || '').trim();
      if (dA && dB && dA !== dB) {
        return sortMode === 'oldest_first' ? dA.localeCompare(dB) : dB.localeCompare(dA);
      }
      if (dA && !dB) return -1;
      if (!dA && dB) return 1;
      const eA = a.video.era_id ? (eraOrderMap.get(a.video.era_id) ?? 999) : 999;
      const eB = b.video.era_id ? (eraOrderMap.get(b.video.era_id) ?? 999) : 999;
      if (eA !== eB) return sortMode === 'oldest_first' ? eA - eB : eB - eA;
      return b.viewCount - a.viewCount || extractVideoId(a.video).localeCompare(extractVideoId(b.video));
    });

    return matched.map((m) => m.video);
  }, [
    durationFilter,
    eraOrderMap,
    groupId,
    groups,
    mergedVideos,
    query,
    selectedCategory,
    selectedEraId,
    selectedMember,
    selectedYear,
    sortMode,
  ]);

  const visibleVideos = useMemo(
    () => filteredVideos.slice(0, visibleCount),
    [filteredVideos, visibleCount]
  );

  const archiveQueuePlan = useMemo(() => {
    if (filteredVideos.length === 0) return null;
    return buildQueueLinkPlan(filteredVideos.slice(0, 50), {
      titleKo: `${groupMeta.short_title} 타임라인 큐`,
      urlMode,
      labelPrefix: `${groupMeta.short_title} 타임라인`,
    });
  }, [filteredVideos, groupMeta.short_title, urlMode]);

  const totalCountBadge = Math.max(
    mergedVideos.length,
    archive?.total_count ?? 0,
    groupMeta.archive_video_count ?? 0
  );

  const selectedEra = sortedEras.find((e) => e.era_id === selectedEraId) ?? null;

  return (
    <section
      data-testid="group-course-timeline-view"
      style={{
        backgroundColor: 'var(--group-bg, #0B0B0D)',
        color: 'var(--group-ink, #F5F2EB)',
      }}
      className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 pt-8 pb-20 space-y-10"
    >
      {/* Editorial Header + Clean Underline Submode Switcher */}
      <header
        className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b"
        style={{ borderColor: 'var(--group-border, rgba(255,255,255,0.08))' }}
      >
        <div className="space-y-1.5">
          <h1 className="text-[26px] sm:text-[34px] font-black text-white tracking-tight">
            {groupMeta.short_title} 활동기 · 영상
          </h1>
          <p className="text-[13.5px] text-[#9E9EA8] leading-relaxed tabular-nums">
            {sortedEras.length}개 활동기 · {totalCountBadge.toLocaleString()}편
          </p>
        </div>

        <div
          role="tablist"
          aria-label="활동기 · 대표 컬렉션 전환"
          className="inline-flex items-center gap-1 rounded-full p-1 self-start md:self-auto"
          style={{ backgroundColor: 'var(--group-surface, rgba(255,255,255,0.05))' }}
        >
          <button
            type="button"
            role="tab"
            aria-selected={subMode === 'archive'}
            data-testid="course-submode-archive"
            onClick={() => setSubMode('archive')}
            style={
              subMode === 'archive'
                ? { boxShadow: '0 0 0 1.5px var(--group-accent, #FFFFFF)' }
                : undefined
            }
            className={`h-9 px-4 rounded-full text-[12.5px] font-bold cursor-pointer whitespace-nowrap transition-colors ${
              subMode === 'archive'
                ? 'bg-white text-[#0B0B0D] font-black'
                : 'text-[#A0A0AA] hover:text-white'
            }`}
          >
            전체 ({totalCountBadge.toLocaleString()})
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={subMode === 'roadmap'}
            data-testid="course-submode-roadmap"
            onClick={() => setSubMode('roadmap')}
            style={
              subMode === 'roadmap'
                ? { boxShadow: '0 0 0 1.5px var(--group-accent, #FFFFFF)' }
                : undefined
            }
            className={`h-9 px-4 rounded-full text-[12.5px] font-bold cursor-pointer whitespace-nowrap transition-colors ${
              subMode === 'roadmap'
                ? 'bg-white text-[#0B0B0D] font-black'
                : 'text-[#A0A0AA] hover:text-white'
            }`}
          >
            대표 컬렉션
          </button>
        </div>
      </header>

      {subMode === 'roadmap' ? (
        <div data-testid="course-roadmap-panel" className="space-y-10">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {bundle.roadmap.steps.map((step) => {
                const active = selectedStepNum === step.step_number;
                const colTitle = COLLECTION_STEP_TITLES[step.step_number] ?? step.title_ko;
                return (
                  <button
                    key={step.step_number}
                    type="button"
                    onClick={() => setSelectedStepNum(step.step_number)}
                    style={
                      active
                        ? { boxShadow: '0 0 0 1.5px var(--group-accent, #FFFFFF)' }
                        : undefined
                    }
                    className={`h-8 px-3.5 rounded-full text-[12.5px] font-bold cursor-pointer transition-colors ${
                      active
                        ? 'bg-white text-[#0B0B0D] font-black'
                        : 'bg-white/[0.06] text-[#B0B0BA] hover:text-white'
                    }`}
                  >
                    0{step.step_number} · {colTitle}
                  </button>
                );
              })}
            </div>

            {fullCoursePlan && fullCoursePlan.isAvailable && (
              <button
                type="button"
                data-testid="onboarding-launch-full-course"
                onClick={() =>
                  onOpenQueueSheet(fullCoursePlan, `${groupMeta.short_title} 대표 컬렉션`)
                }
                className="h-10 px-4 rounded-full bg-white hover:bg-white/90 text-[#0B0B0D] text-[13px] font-black inline-flex items-center gap-2 cursor-pointer"
              >
                <ListVideo className="w-4 h-4" />
                <span>전체 큐 ({fullCoursePlan.totalVideos}편)</span>
              </button>
            )}
          </div>

          <div className="divide-y divide-white/[0.08]">
            {bundle.roadmap.steps.map((step) => {
              const colTitle = COLLECTION_STEP_TITLES[step.step_number] ?? step.title_ko;
              const stepVideos = step.recommended_video_ids
                .map((vid) => videoMap.get(vid))
                .filter((v): v is IdolVideo => Boolean(v));
              const stepPlan =
                stepVideos.length > 0
                  ? buildQueueLinkPlan(stepVideos, {
                      titleKo: `${groupMeta.short_title} ${colTitle}`,
                      urlMode,
                      labelPrefix: `컬렉션 ${step.step_number}`,
                    })
                  : null;
              const isSelected = selectedStepNum === step.step_number;

              return (
                <article
                  key={step.step_number}
                  className={`py-8 first:pt-2 space-y-5 transition-opacity ${
                    isSelected ? 'opacity-100' : 'opacity-90'
                  }`}
                >
                  <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
                    <div className="flex items-baseline gap-2.5 flex-wrap">
                      <span
                        className="text-[13px] font-black tabular-nums"
                        style={{ color: `var(--group-accent, ${accent})` }}
                      >
                        0{step.step_number}
                      </span>
                      <h2 className="text-[20px] sm:text-[22px] font-black text-white">
                        {colTitle}
                      </h2>
                    </div>

                    {stepPlan && stepPlan.isAvailable && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenQueueSheet(stepPlan, `${groupMeta.short_title} · ${colTitle}`)
                        }
                        className="self-start shrink-0 h-9 px-4 rounded-full bg-white/[0.08] hover:bg-white hover:text-[#0B0B0D] text-white text-[12px] font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
                      >
                        <ListVideo className="w-3.5 h-3.5" />
                        <span>이 컬렉션 큐 ({stepVideos.length}편)</span>
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                    {stepVideos.map((v) => (
                      <VideoCard
                        key={`${step.step_number}-${v.video_id}`}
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
                </article>
              );
            })}
          </div>

          {bundle.catalog.self_variety_series.length > 0 && (
            <div
              className="space-y-5 pt-4 border-t"
              style={{ borderColor: 'var(--group-border, rgba(255,255,255,0.08))' }}
            >
              <h2 className="text-[20px] font-black text-white">자체 콘텐츠 시리즈</h2>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                {bundle.catalog.self_variety_series.map((series) => {
                  const seriesVideos = series.episode_video_ids
                    .map((id) => videoMap.get(id))
                    .filter((v): v is IdolVideo => Boolean(v));
                  const plan = buildSeriesLinkPlan(series, bundle.catalog.videos, urlMode);
                  const starterUrl = buildWatchUrl(series.starter_video_id, urlMode);

                  return (
                    <article
                      key={series.series_id}
                      className="pt-4 border-t border-white/[0.08] space-y-4"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex items-baseline gap-2">
                            <h3 className="text-[17px] font-black text-white">{series.title_ko}</h3>
                            <span className="text-[12px] font-semibold text-[#8E8E98] tabular-nums">
                              {series.episode_video_ids.length}편
                            </span>
                          </div>
                          <p className="text-[13px] text-[#9A9AA4] break-keep">
                            {sanitizeArchivalCopy(series.summary_ko)}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <a
                            href={starterUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="h-9 px-4 rounded-full bg-white hover:bg-white/90 text-[#0B0B0D] text-[12px] font-black inline-flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <Play className="w-3.5 h-3.5 fill-current" />
                            <span>1화부터</span>
                          </a>
                          {plan.isAvailable && (
                            <button
                              type="button"
                              onClick={() => onOpenQueueSheet(plan, series.title_ko)}
                              className="h-9 px-3.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-white text-[12px] font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                            >
                              <ListVideo className="w-3.5 h-3.5" />
                              <span>큐</span>
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {seriesVideos.map((ep, idx) => (
                          <button
                            key={ep.video_id}
                            type="button"
                            onClick={() =>
                              onOpenDetail({
                                groupId,
                                videoId: ep.video_id,
                                previewTitle: ep.title_ko,
                              })
                            }
                            className="px-2.5 py-1 rounded-full bg-white/[0.05] hover:bg-white/[0.12] text-[11.5px] font-medium text-[#D2D2DA] hover:text-white inline-flex items-center gap-1.5 cursor-pointer max-w-full"
                          >
                            <span className="text-[#8E8E98] font-bold tabular-nums">
                              {ep.episode_index ?? idx + 1}화
                            </span>
                            <span className="truncate max-w-[200px]">{ep.title_ko}</span>
                          </button>
                        ))}
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ) : (
        /* Mode A (Default): Visual Comeback Era Storyboard + Full Official Archive */
        <div data-testid="course-archive-panel" className="space-y-8">
          {/* Visual Era Chronicle with Real MV/Key Video Covers */}
          {sortedEras.length > 0 && (
            <div className="space-y-4">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="text-[17px] font-extrabold text-white">
                  활동기 ({sortedEras.length})
                </h2>
                {selectedEraId && (
                  <button
                    type="button"
                    onClick={() => setSelectedEraId('')}
                    className="text-[12px] font-semibold text-[#B0B0BA] hover:text-white cursor-pointer"
                  >
                    전체
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                {sortedEras.map((era) => {
                  const active = selectedEraId === era.era_id;
                  const cover = eraCoverMap.get(era.era_id);
                  return (
                    <button
                      key={era.era_id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelectedEraId(active ? '' : era.era_id)}
                      className={`group text-left space-y-2.5 focus:outline-none cursor-pointer transition-opacity ${
                        !selectedEraId || active ? 'opacity-100' : 'opacity-55 hover:opacity-100'
                      }`}
                    >
                      <div
                        className="relative aspect-[16/9] rounded-[8px] overflow-hidden bg-[#141418]"
                        style={{
                          boxShadow: active ? `0 0 0 2px ${accent}` : 'none',
                        }}
                      >
                        {cover && (
                          <div className="w-full h-full transition-transform duration-500 group-hover:scale-[1.04]">
                            <ThumbnailImage
                              thumbnailUrl={cover.thumbnail_url}
                              hqThumbnailUrl={cover.hq_thumbnail_url}
                              videoId={cover.video_id}
                              alt={`${era.title_ko} 대표 장면`}
                              groupId={groupId}
                              fillContainer
                            />
                          </div>
                        )}
                        <div
                          aria-hidden="true"
                          className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent"
                        />
                        <span className="absolute bottom-2 left-2.5 text-[11px] font-bold text-white/90 tabular-nums">
                          {ERA_TYPE_LABELS[era.era_type]} · {era.release_date}
                        </span>
                      </div>

                      <div className="space-y-0.5 px-0.5">
                        <p className="text-[14.5px] font-extrabold text-white truncate">
                          {era.title_ko}
                        </p>
                        <p className="text-[12px] font-semibold truncate" style={{ color: accent }}>
                          {era.title_track}
                        </p>
                        <p className="text-[12px] text-[#8E8E98] line-clamp-2 break-keep leading-relaxed">
                          {sanitizeArchivalCopy(era.concept_summary_ko)}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>

              {selectedEra && (
                <div className="py-4 border-y border-white/[0.08] space-y-1">
                  <p className="text-[15px] font-extrabold text-white">
                    {selectedEra.title_ko} ({selectedEra.release_date}) · 타이틀곡{' '}
                    <span style={{ color: accent }}>{selectedEra.title_track}</span>
                  </p>
                  <p className="text-[13px] text-[#C8C8D2]">
                    {sanitizeArchivalCopy(selectedEra.concept_summary_ko)}
                  </p>
                  <p className="text-[12.5px] text-[#E5C76B]">
                    {sanitizeArchivalCopy(selectedEra.highlight_note_ko)}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Clean Borderless Editorial Filter Strip */}
          <div className="space-y-4 py-5 border-y border-white/[0.08]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex items-center bg-white/[0.05] rounded-full px-3.5 h-10 flex-1 min-w-[220px] max-w-[400px]">
                <Search className="w-4 h-4 text-[#80808A] mr-2 shrink-0" />
                <input
                  type="text"
                  role="searchbox"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="제목·멤버 검색"
                  className="flex-1 min-w-0 bg-transparent text-[13px] text-white placeholder:text-[#7E7E88] focus:outline-none"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    className="ml-2 px-2.5 py-0.5 rounded-full bg-white/[0.12] text-[11px] text-white cursor-pointer"
                  >
                    지우기
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setSortMode((m) => (m === 'oldest_first' ? 'newest_first' : 'oldest_first'))
                  }
                  className="h-9 px-3.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-[12px] font-bold text-[#F5F2EB] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowDownUp className="w-3.5 h-3.5 text-[#E5C76B]" />
                  <span>{sortMode === 'oldest_first' ? '오래된 순' : '최신 순'}</span>
                </button>

                {archiveQueuePlan && archiveQueuePlan.isAvailable && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenQueueSheet(archiveQueuePlan, `${groupMeta.short_title} 타임라인 큐`)
                    }
                    className="h-9 px-4 rounded-full bg-white hover:bg-white/90 text-[#0B0B0D] text-[12px] font-black inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <ListVideo className="w-3.5 h-3.5" />
                    <span>목록 큐 재생</span>
                  </button>
                )}
              </div>
            </div>

            {/* Year + Duration */}
            <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
              <span className="text-[#7E7E88] font-semibold mr-1">연도</span>
              <button
                type="button"
                onClick={() => setSelectedYear(null)}
                className={`px-3 py-1 rounded-full font-semibold cursor-pointer transition-colors ${
                  selectedYear === null
                    ? 'bg-white text-[#0B0B0D]'
                    : 'bg-white/[0.05] text-[#A8A8B2] hover:text-white'
                }`}
              >
                전체
              </button>
              {availableYears.map((yr) => (
                <button
                  key={yr}
                  type="button"
                  onClick={() => setSelectedYear(selectedYear === yr ? null : yr)}
                  className={`px-3 py-1 rounded-full font-semibold tabular-nums cursor-pointer transition-colors ${
                    selectedYear === yr
                      ? 'bg-white text-[#0B0B0D]'
                      : 'bg-white/[0.05] text-[#A8A8B2] hover:text-white'
                  }`}
                >
                  {yr}
                </button>
              ))}

              <span aria-hidden="true" className="h-3.5 w-px bg-white/[0.12] mx-1.5" />

              <span className="text-[#7E7E88] font-semibold mr-1">길이</span>
              {(
                [
                  ['all', '전체'],
                  ['shorts', '쇼츠 (~1분)'],
                  ['medium', '중편 (1~15분)'],
                  ['long', '풀자컨 (15분+)'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setDurationFilter(id)}
                  className={`px-3 py-1 rounded-full font-semibold cursor-pointer transition-colors ${
                    durationFilter === id
                      ? 'bg-white text-[#0B0B0D]'
                      : 'bg-white/[0.05] text-[#A8A8B2] hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Category Pills */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedCategory('')}
                className={`px-3 py-1 rounded-full text-[12px] font-semibold cursor-pointer transition-colors ${
                  !selectedCategory
                    ? 'bg-white text-[#0B0B0D]'
                    : 'bg-white/[0.05] text-[#A8A8B2] hover:text-white'
                }`}
              >
                전체 ({mergedVideos.length.toLocaleString()})
              </button>
              {ORDERED_VIDEO_CATEGORIES.map((catId) => {
                const cm = VIDEO_CATEGORY_META[catId];
                const cnt = catCounts[catId] ?? 0;
                if (cnt === 0) return null;
                const active = selectedCategory === catId;
                return (
                  <button
                    key={catId}
                    type="button"
                    onClick={() => setSelectedCategory(active ? '' : catId)}
                    className={`px-3 py-1 rounded-full text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                      active
                        ? 'bg-white text-[#0B0B0D]'
                        : 'bg-white/[0.05] text-[#A8A8B2] hover:text-white'
                    }`}
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: cm.color }}
                    />
                    <span>{cm.shortKo}</span>
                    <span className="opacity-65 tabular-nums">{cnt.toLocaleString()}</span>
                  </button>
                );
              })}
            </div>

            {/* Real Photo Avatar Member Pills (ZERO Emojis) */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[12px] text-[#7E7E88] font-semibold mr-1">멤버</span>
              <button
                type="button"
                onClick={() => setSelectedMember('')}
                className={`h-8 px-3 rounded-full text-[12px] font-semibold cursor-pointer transition-colors ${
                  !selectedMember
                    ? 'bg-white text-[#0B0B0D]'
                    : 'bg-white/[0.05] text-[#A8A8B2] hover:text-white'
                }`}
              >
                전체 ({groupMeta.members.length}인)
              </button>
              {groupMeta.members.map((m) => {
                const active = selectedMember === m.name_ko;
                return (
                  <button
                    key={m.member_id}
                    type="button"
                    onClick={() => setSelectedMember(active ? '' : m.name_ko)}
                    className={`h-8 pl-1.5 pr-3 rounded-full text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                      active
                        ? 'bg-white text-[#0B0B0D]'
                        : 'bg-white/[0.05] text-[#D0D0DA] hover:text-white hover:bg-white/[0.11]'
                    }`}
                  >
                    <MemberMiniAvatar groupId={groupId} member={m} size={20} />
                    <span>{m.name_ko}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between text-[12.5px] text-[#9A9AA4] tabular-nums">
            <span data-testid="timeline-archive-count">
              <strong className="text-white">{filteredVideos.length.toLocaleString()}</strong> /{' '}
              <strong className="text-white">{totalCountBadge.toLocaleString()}편</strong>
            </span>
            {loadingArchive && (
              <span className="inline-flex items-center gap-1.5 text-[#E5C76B]">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>전체 아카이브 불러오는 중...</span>
              </span>
            )}
          </div>

          {filteredVideos.length === 0 ? (
            <div className="py-12 text-center space-y-3 border-t border-white/[0.08]">
              <p className="text-[15px] font-bold text-white">
                선택한 조건과 일치하는 {groupMeta.short_title} 영상이 없습니다.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSelectedEraId('');
                  setSelectedYear(null);
                  setSelectedCategory('');
                  setSelectedMember('');
                  setDurationFilter('all');
                  setQuery('');
                }}
                className="h-9 px-4 rounded-full bg-white text-[#0B0B0D] text-[12.5px] font-black cursor-pointer"
              >
                필터 초기화
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-5 gap-y-7">
                {visibleVideos.map((v) => {
                  const cat = getSafeCategory(v);
                  const catMeta = VIDEO_CATEGORY_META[cat];
                  const durLabel = formatDurationKo(v.duration_sec);
                  const dateLabel = (v.published_at || '').slice(0, 10) || (v.era_id ? eraTitleMap.get(v.era_id) ?? '' : '');
                  const resolvedMembers = resolveMemberLabels(groupId, v.featured_members, groups);
                  const watchUrl = buildWatchUrl(v.video_id, urlMode);
                  const detailTarget: DetailTarget = {
                    groupId,
                    videoId: v.video_id,
                    previewTitle: v.title_ko,
                    fallbackVideo: v,
                  };

                  return (
                    <article
                      key={v.video_id}
                      className="group flex flex-col justify-between gap-2.5"
                    >
                      <div className="space-y-2.5">
                        <button
                          type="button"
                          onClick={() => onOpenDetail(detailTarget)}
                          className="relative w-full aspect-[16/9] rounded-[8px] overflow-hidden bg-[#141418] text-left cursor-pointer focus:outline-none block"
                        >
                          <div className="w-full h-full transition-transform duration-500 group-hover:scale-[1.04]">
                            <ThumbnailImage
                              thumbnailUrl={v.thumbnail_url}
                              hqThumbnailUrl={v.hq_thumbnail_url}
                              videoId={v.video_id}
                              alt={v.title_ko}
                              placeholderTitle={v.title_ko}
                              placeholderSubtitle={dateLabel}
                              groupId={groupId}
                              category={cat}
                              fillContainer
                            />
                          </div>
                          {cat === 'shorts_challenge' && (
                            <div className="pointer-events-none absolute top-2 left-2">
                              <ShortsChallengeBadge onMedia />
                            </div>
                          )}
                          {durLabel && (
                            <span className="pointer-events-none absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/75 text-[11px] font-bold text-white tabular-nums">
                              {durLabel}
                            </span>
                          )}
                        </button>

                        <div className="space-y-1 px-0.5">
                          <div className="flex items-center gap-1.5 text-[11.5px] text-[#8E8E98] tabular-nums line-clamp-1">
                            {catMeta && (
                              <span className="inline-flex items-center gap-1 font-semibold text-[#B4B4BE] shrink-0">
                                <span
                                  aria-hidden="true"
                                  className="w-1.5 h-1.5 rounded-full"
                                  style={{ backgroundColor: catMeta.color }}
                                />
                                {catMeta.shortKo}
                              </span>
                            )}
                            {dateLabel && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="truncate">{dateLabel}</span>
                              </>
                            )}
                            {resolvedMembers.length > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="truncate text-[#A4A4B0]">
                                  {resolvedMembers.join(' · ')}
                                </span>
                              </>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => onOpenDetail(detailTarget)}
                            className="text-left w-full focus:outline-none cursor-pointer"
                          >
                            <h3 className="text-[14.5px] font-extrabold text-white leading-snug line-clamp-2 break-keep group-hover:underline">
                              {v.title_ko}
                            </h3>
                          </button>
                        </div>
                      </div>

                      <div
                        className="pt-2 border-t flex items-center justify-between gap-2"
                        style={{ borderColor: 'var(--group-border, rgba(255,255,255,0.06))' }}
                      >
                        <a
                          href={watchUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{
                            borderColor: 'color-mix(in srgb, var(--group-accent, #FFFFFF) 48%, transparent)',
                          }}
                          className="h-7 px-3 rounded-full border bg-white/[0.06] hover:bg-white/[0.14] text-[12px] font-bold text-white inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                        >
                          <Play
                            className="w-3 h-3 fill-current shrink-0"
                            style={{ color: 'var(--group-accent, #FFFFFF)' }}
                          />
                          <span>재생</span>
                        </a>

                        <button
                          type="button"
                          onClick={() => onOpenDetail(detailTarget)}
                          className="h-7 px-2.5 rounded-full text-[12px] font-semibold text-[#A0A0AC] hover:text-white hover:bg-white/[0.08] inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Info className="w-3.5 h-3.5 shrink-0" />
                          <span>상세</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>

              {filteredVideos.length > visibleVideos.length && (
                <div className="pt-4 text-center">
                  <button
                    type="button"
                    data-testid="timeline-load-more-btn"
                    onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                    className="h-11 px-6 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-white text-[13px] font-bold inline-flex items-center gap-2 cursor-pointer transition-colors"
                  >
                    <ChevronDown className="w-4 h-4" />
                    <span>
                      더 보기 (남은 {(filteredVideos.length - visibleVideos.length).toLocaleString()}편)
                    </span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}

export default GroupCourseTimelineView;
