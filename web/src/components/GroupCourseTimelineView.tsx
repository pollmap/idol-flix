import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownUp,
  CalendarRange,
  ChevronDown,
  Compass,
  ListVideo,
  Loader2,
  Play,
  Search,
  Sparkles,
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
  resolveMemberLabels,
} from '../lib/formatters';
import { buildQueueLinkPlan, buildSeriesLinkPlan, buildWatchUrl } from '../lib/youtubeLink';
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
  initialSubMode = 'roadmap',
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

  // Roadmap full queue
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
            titleKo: `${groupMeta.short_title} 4단계 입덕 코스`,
            urlMode,
            labelPrefix: `${groupMeta.short_title} 입덕`,
          })
        : null,
    [allCourseVideos, groupMeta.short_title, urlMode]
  );

  // Merged group archive (catalog + archive.json)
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
      className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-10 pt-6 pb-16 space-y-6"
    >
      {/* Clean 2-Mode Header (100% Scoped to THIS Group) */}
      <header className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-4 border-b border-white/10">
        <div className="space-y-1.5">
          <p className="text-[11px] font-extrabold tracking-[0.16em] uppercase" style={{ color: accent }}>
            {groupMeta.title_en} · STANNING ROADMAP &amp; COMPLETE ARCHIVE
          </p>
          <h1 className="text-2xl sm:text-3xl font-black text-[#F5F2EB] tracking-tight">
            {groupMeta.short_title} 입덕 코스 &amp; 활동기 연대기
          </h1>
          <p className="text-[13px] text-[#B3B3B3]">
            입문자용 4단계 로드맵으로 빠르게 입덕하거나, 데뷔({groupMeta.debut_date})부터 최신 컴백까지{' '}
            <strong className="text-[#46D369]">{totalCountBadge.toLocaleString()}편</strong> 공식 아카이브를 시간순으로 탐색하세요.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="입덕 코스 · 전체 연대기 전환"
          className="inline-flex rounded-[6px] bg-[#181818] border border-white/12 p-1 self-start md:self-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subMode === 'roadmap'}
            data-testid="course-submode-roadmap"
            onClick={() => setSubMode('roadmap')}
            className={`min-h-[36px] px-3.5 rounded-[4px] text-[12.5px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
              subMode === 'roadmap'
                ? 'bg-[#F5F2EB] text-[#141414]'
                : 'text-[#B3B3B3] hover:text-white'
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
            <span>4단계 입덕 코스</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={subMode === 'archive'}
            data-testid="course-submode-archive"
            onClick={() => setSubMode('archive')}
            className={`min-h-[36px] px-3.5 rounded-[4px] text-[12.5px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
              subMode === 'archive'
                ? 'bg-[#F5F2EB] text-[#141414]'
                : 'text-[#B3B3B3] hover:text-white'
            }`}
          >
            <CalendarRange className="w-3.5 h-3.5" />
            <span>연대기 · 전체 아카이브 ({totalCountBadge.toLocaleString()})</span>
          </button>
        </div>
      </header>

      {subMode === 'roadmap' ? (
        <div data-testid="course-roadmap-panel" className="space-y-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {bundle.roadmap.steps.map((step) => {
                const active = selectedStepNum === step.step_number;
                return (
                  <button
                    key={step.step_number}
                    type="button"
                    onClick={() => setSelectedStepNum(step.step_number)}
                    className={`min-h-[32px] px-3 rounded-full text-[12px] font-bold border cursor-pointer ${
                      active
                        ? 'bg-[#F5F2EB] border-[#F5F2EB] text-[#141414]'
                        : 'bg-[#181818] border-white/12 text-[#B3B3B3] hover:text-white'
                    }`}
                  >
                    Step {step.step_number}
                  </button>
                );
              })}
            </div>

            {fullCoursePlan && fullCoursePlan.isAvailable && (
              <button
                type="button"
                data-testid="onboarding-launch-full-course"
                onClick={() =>
                  onOpenQueueSheet(fullCoursePlan, `${groupMeta.short_title} 4단계 입덕 정주행`)
                }
                className="min-h-[40px] px-4 rounded-[5px] bg-[#E50914] hover:bg-[#F6121D] text-white text-[13px] font-extrabold inline-flex items-center gap-2 cursor-pointer"
              >
                <ListVideo className="w-4 h-4" />
                <span>4단계 입덕 큐 한 번에 보기 ({fullCoursePlan.totalVideos}편)</span>
              </button>
            )}
          </div>

          <div className="space-y-4">
            {bundle.roadmap.steps.map((step) => {
              const stepVideos = step.recommended_video_ids
                .map((vid) => videoMap.get(vid))
                .filter((v): v is IdolVideo => Boolean(v));
              const stepPlan =
                stepVideos.length > 0
                  ? buildQueueLinkPlan(stepVideos, {
                      titleKo: `${groupMeta.short_title} ${step.title_ko}`,
                      urlMode,
                      labelPrefix: `Step ${step.step_number}`,
                    })
                  : null;
              const isSelected = selectedStepNum === step.step_number;

              return (
                <article
                  key={step.step_number}
                  style={isSelected ? { borderColor: accent } : undefined}
                  className="rounded-[8px] bg-[#181818] border border-white/10 p-4 sm:p-5 space-y-4"
                >
                  <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className="px-2 py-0.5 rounded-[4px] text-[11px] font-black text-[#141414]"
                          style={{ backgroundColor: accent }}
                        >
                          STEP {step.step_number}
                        </span>
                        <h2 className="text-[18px] font-black text-[#F5F2EB]">{step.title_ko}</h2>
                        <span className="text-[12.5px] font-semibold text-[#B3B3B3]">
                          {step.subtitle_ko}
                        </span>
                      </div>
                      <p className="text-[13px] text-[#D2D2D2] leading-relaxed break-keep">
                        <strong className="text-[#F5C518] mr-1.5">목표:</strong>
                        {step.goal_ko}
                      </p>
                      <p className="text-[12px] text-[#B3B3B3] leading-relaxed break-keep">
                        <strong className="text-[#46D369] mr-1.5">입덕 팁:</strong>
                        {step.tip_ko}
                      </p>
                    </div>

                    {stepPlan && stepPlan.isAvailable && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenQueueSheet(stepPlan, `${groupMeta.short_title} · ${step.title_ko}`)
                        }
                        className="self-start shrink-0 min-h-[36px] px-3.5 rounded-[4px] bg-[#262626] hover:bg-[#E50914] text-white text-[12px] font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <ListVideo className="w-3.5 h-3.5" />
                        <span>이 단계 큐 ({stepVideos.length}편)</span>
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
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

          {/* Self Variety Binge Section */}
          {bundle.catalog.self_variety_series.length > 0 && (
            <div className="space-y-4 pt-4 border-t border-white/10">
              <h2 className="text-xl font-black text-[#F5F2EB] flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-[#46D369]" />
                <span>자체 콘텐츠 시리즈 정주행</span>
              </h2>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {bundle.catalog.self_variety_series.map((series) => {
                  const seriesVideos = series.episode_video_ids
                    .map((id) => videoMap.get(id))
                    .filter((v): v is IdolVideo => Boolean(v));
                  const plan = buildSeriesLinkPlan(series, bundle.catalog.videos, urlMode);
                  const starterUrl = buildWatchUrl(series.starter_video_id, urlMode);

                  return (
                    <article
                      key={series.series_id}
                      className="rounded-[8px] bg-[#181818] border border-white/10 p-4 sm:p-5 space-y-3.5"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <h3 className="text-[17px] font-black text-[#F5F2EB]">
                              {series.title_ko}
                            </h3>
                            <span className="px-2 py-0.5 rounded bg-[#46D369]/15 text-[#46D369] text-[11px] font-bold">
                              {series.episode_video_ids.length}편
                            </span>
                          </div>
                          <p className="text-[13px] text-[#B3B3B3] break-keep">{series.summary_ko}</p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <a
                            href={starterUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[36px] px-3 rounded-[4px] bg-white hover:bg-white/90 text-[#141414] text-[12px] font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <Play className="w-3.5 h-3.5 fill-current" />
                            <span>1화부터</span>
                          </a>
                          {plan.isAvailable && (
                            <button
                              type="button"
                              onClick={() => onOpenQueueSheet(plan, series.title_ko)}
                              className="min-h-[36px] px-3 rounded-[4px] bg-[#282828] hover:bg-[#363636] text-white text-[12px] font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                            >
                              <ListVideo className="w-3.5 h-3.5" />
                              <span>큐 보기</span>
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1.5 pt-2 border-t border-white/8">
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
                            className="px-2.5 py-1 rounded-[4px] bg-[#141414] hover:bg-[#242424] border border-white/10 text-[11.5px] font-semibold text-[#D2D2D2] hover:text-white inline-flex items-center gap-1.5 cursor-pointer max-w-full"
                          >
                            <span className="text-[#46D369] font-extrabold tabular-nums">
                              #{ep.episode_index ?? idx + 1}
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
        /* Mode B: Group-Exclusive Chronological Era Story & Full Official Archive */
        <div data-testid="course-archive-panel" className="space-y-5">
          {/* Era Cards */}
          {sortedEras.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-extrabold text-[#F5C518]">
                  활동기 · 컴백 타임라인 ({sortedEras.length}개 활동기)
                </span>
                {selectedEraId && (
                  <button
                    type="button"
                    onClick={() => setSelectedEraId('')}
                    className="text-[11.5px] font-bold text-[#B3B3B3] hover:text-white cursor-pointer"
                  >
                    전체 활동기 보기
                  </button>
                )}
              </div>

              <div className="flex items-center sm:flex-wrap gap-2 overflow-x-auto sm:overflow-visible no-scrollbar pb-1">
                <button
                  type="button"
                  aria-pressed={!selectedEraId}
                  onClick={() => setSelectedEraId('')}
                  className={`shrink-0 px-3 py-2 rounded-[6px] border text-left cursor-pointer ${
                    !selectedEraId
                      ? 'bg-[#F5F2EB] border-[#F5F2EB] text-[#141414]'
                      : 'bg-[#181818] border-white/10 text-[#B3B3B3] hover:text-white'
                  }`}
                >
                  <span className="block text-[10px] font-bold uppercase opacity-75">ALL ERAS</span>
                  <span className="block text-[12.5px] font-extrabold">전체 활동기</span>
                </button>

                {sortedEras.map((era) => {
                  const active = selectedEraId === era.era_id;
                  return (
                    <button
                      key={era.era_id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelectedEraId(active ? '' : era.era_id)}
                      style={active ? { borderColor: accent, backgroundColor: '#252124' } : undefined}
                      className={`shrink-0 px-3 py-2 rounded-[6px] border text-left cursor-pointer ${
                        active
                          ? 'text-white'
                          : 'bg-[#181818] border-white/10 text-[#B3B3B3] hover:text-white'
                      }`}
                    >
                      <span className="block text-[10px] font-bold opacity-75 tabular-nums">
                        {ERA_TYPE_LABELS[era.era_type]} · {era.release_date}
                      </span>
                      <span className="block text-[12.5px] font-extrabold whitespace-nowrap">
                        {era.title_ko}
                      </span>
                      <span className="block text-[11px] opacity-75 truncate max-w-[180px]">
                        {era.title_track}
                      </span>
                    </button>
                  );
                })}
              </div>

              {selectedEra && (
                <div className="rounded-[8px] bg-[#181818] border border-white/10 p-3.5 text-[12.5px] space-y-1">
                  <p className="font-bold text-[#F5F2EB]">
                    {selectedEra.title_ko} ({selectedEra.release_date}) · 타이틀곡{' '}
                    <span style={{ color: accent }}>{selectedEra.title_track}</span>
                  </p>
                  <p className="text-[#C8C8C8]">{selectedEra.concept_summary_ko}</p>
                  <p className="text-[#F5C518]">{selectedEra.highlight_note_ko}</p>
                </div>
              )}
            </div>
          )}

          {/* Filter Box: Search + Sort + Duration + Year + Category + Member */}
          <div className="rounded-[8px] bg-[#181818] border border-white/10 p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="relative flex items-center bg-[#141414] border border-white/14 rounded-[5px] px-3 h-9 flex-1 min-w-[210px] max-w-[380px]">
                <Search className="w-4 h-4 text-[#808080] mr-2 shrink-0" />
                <input
                  type="text"
                  role="searchbox"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={`${groupMeta.short_title} 곡명·자컨·멤버 키워드 필터...`}
                  className="flex-1 min-w-0 bg-transparent text-[13px] text-white placeholder:text-[#808080] focus:outline-none"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    className="ml-2 px-2 py-0.5 rounded-full bg-[#2A2A2A] text-[11px] text-[#D2D2D2] cursor-pointer"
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
                  className="h-9 px-3 rounded-[5px] bg-[#141414] hover:bg-[#242424] border border-white/14 text-[12px] font-bold text-[#F5F2EB] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowDownUp className="w-3.5 h-3.5 text-[#F5C518]" />
                  <span>{sortMode === 'oldest_first' ? '오래된 순 (데뷔부터)' : '최신 순'}</span>
                </button>

                {archiveQueuePlan && archiveQueuePlan.isAvailable && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenQueueSheet(archiveQueuePlan, `${groupMeta.short_title} 타임라인 큐`)
                    }
                    className="h-9 px-3 rounded-[5px] bg-[#E50914] hover:bg-[#F6121D] text-white text-[12px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <ListVideo className="w-3.5 h-3.5" />
                    <span>목록 큐 재생</span>
                  </button>
                )}
              </div>
            </div>

            {/* Year + Duration Row */}
            <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
              <span className="text-[#808080] font-bold mr-1">연도:</span>
              <button
                type="button"
                onClick={() => setSelectedYear(null)}
                className={`px-2.5 py-1 rounded-[4px] font-bold border cursor-pointer ${
                  selectedYear === null
                    ? 'bg-[#F5F2EB] border-[#F5F2EB] text-[#141414]'
                    : 'bg-[#141414] border-white/10 text-[#B3B3B3]'
                }`}
              >
                전체
              </button>
              {availableYears.map((yr) => (
                <button
                  key={yr}
                  type="button"
                  onClick={() => setSelectedYear(selectedYear === yr ? null : yr)}
                  className={`px-2.5 py-1 rounded-[4px] font-bold border tabular-nums cursor-pointer ${
                    selectedYear === yr
                      ? 'bg-[#F5F2EB] border-[#F5F2EB] text-[#141414]'
                      : 'bg-[#141414] border-white/10 text-[#B3B3B3] hover:text-white'
                  }`}
                >
                  {yr}
                </button>
              ))}

              <span aria-hidden="true" className="h-3.5 w-px bg-white/15 mx-1.5" />

              <span className="text-[#808080] font-bold mr-1">길이:</span>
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
                  className={`px-2.5 py-1 rounded-[4px] font-bold border cursor-pointer ${
                    durationFilter === id
                      ? 'bg-[#E50914] border-[#E50914] text-white'
                      : 'bg-[#141414] border-white/10 text-[#B3B3B3] hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Category Row */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedCategory('')}
                className={`px-3 py-1 rounded-full text-[11.5px] font-bold border cursor-pointer ${
                  !selectedCategory
                    ? 'bg-[#F5F2EB] border-[#F5F2EB] text-[#141414]'
                    : 'bg-[#141414] border-white/10 text-[#B3B3B3]'
                }`}
              >
                전체 카테고리 ({mergedVideos.length.toLocaleString()})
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
                    style={
                      active
                        ? { backgroundColor: cm.softBg, borderColor: cm.color, color: cm.color }
                        : undefined
                    }
                    className={`px-2.5 py-1 rounded-full text-[11.5px] font-bold border inline-flex items-center gap-1.5 cursor-pointer ${
                      active ? 'font-extrabold' : 'bg-[#141414] border-white/10 text-[#B3B3B3] hover:text-white'
                    }`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: cm.color }} />
                    <span>{cm.shortKo}</span>
                    <span className="opacity-70 tabular-nums">({cnt.toLocaleString()})</span>
                  </button>
                );
              })}
            </div>

            {/* Member Row */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11.5px] text-[#808080] font-bold mr-1">멤버별:</span>
              <button
                type="button"
                onClick={() => setSelectedMember('')}
                className={`px-2.5 py-1 rounded-[4px] text-[11.5px] font-bold border cursor-pointer ${
                  !selectedMember
                    ? 'bg-[#F5F2EB] border-[#F5F2EB] text-[#141414]'
                    : 'bg-[#141414] border-white/10 text-[#B3B3B3]'
                }`}
              >
                전체 멤버 ({groupMeta.members.length}인)
              </button>
              {groupMeta.members.map((m) => {
                const active = selectedMember === m.name_ko;
                return (
                  <button
                    key={m.member_id}
                    type="button"
                    onClick={() => setSelectedMember(active ? '' : m.name_ko)}
                    className={`px-2.5 py-1 rounded-[4px] text-[11.5px] font-bold border inline-flex items-center gap-1 cursor-pointer ${
                      active
                        ? 'bg-[#E50914] border-[#E50914] text-white'
                        : 'bg-[#141414] border-white/10 text-[#D2D2D2] hover:text-white'
                    }`}
                  >
                    <span aria-hidden="true">{m.emoji}</span>
                    <span>{m.name_ko}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between text-[12.5px] text-[#B3B3B3] tabular-nums">
            <span data-testid="timeline-archive-count">
              {groupMeta.short_title} 공식 아카이브{' '}
              <strong className="text-[#46D369]">{totalCountBadge.toLocaleString()}편</strong> · 조건 일치{' '}
              <strong className="text-[#F5F2EB]">{filteredVideos.length.toLocaleString()}편</strong>
            </span>
            {loadingArchive && (
              <span className="inline-flex items-center gap-1.5 text-[#F5C518]">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>전체 아카이브 불러오는 중...</span>
              </span>
            )}
          </div>

          {filteredVideos.length === 0 ? (
            <div className="rounded-[8px] bg-[#181818] border border-white/10 p-10 text-center space-y-3">
              <p className="text-[15px] font-bold text-[#F5F2EB]">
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
                className="min-h-[38px] px-4 rounded-[4px] bg-[#F5F2EB] text-[#141414] text-[12.5px] font-extrabold cursor-pointer"
              >
                필터 초기화
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {visibleVideos.map((v) => (
                  <VideoCard
                    key={v.video_id}
                    item={v}
                    groups={groups}
                    urlMode={urlMode}
                    onOpenDetail={onOpenDetail}
                    onOpenQueueSheet={onOpenQueueSheet}
                    variant="grid"
                    showMembers
                    hideGroupBadge
                  />
                ))}
              </div>

              {filteredVideos.length > visibleVideos.length && (
                <div className="pt-4 text-center">
                  <button
                    type="button"
                    data-testid="timeline-load-more-btn"
                    onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                    className="min-h-[42px] px-6 rounded-[5px] bg-[#242424] hover:bg-[#343434] border border-white/12 text-[#F5F2EB] text-[13px] font-extrabold inline-flex items-center gap-2 cursor-pointer"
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
