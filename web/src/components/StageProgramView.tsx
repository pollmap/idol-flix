import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, ListVideo, Loader2, Search } from 'lucide-react';
import type {
  ArchiveVideoItem,
  GroupArchive,
  GroupBundle,
  GroupId,
  GroupMeta,
  IdolVideo,
  SelfVarietySeries,
} from '../types/idol';
import {
  classifyProgramTag,
  comparePublishedDate,
  compareViewCountDesc,
  resolveMemberLabel,
  sanitizeEditorialCopy,
} from '../lib/formatters';
import { buildSeriesLinkPlan, resolveSeriesEpisodes } from '../lib/youtubeLink';
import { MemberMiniAvatar } from './MemberPortrait';
import { ShortsVerticalRail } from './ShortsVerticalRail';
import { SortPillGroup, type SortOption } from './SortPillGroup';
import { ThumbnailImage } from './ThumbnailImage';
import { VideoCard } from './VideoCard';

type StageSortMode = 'newest' | 'popular' | 'oldest';
type StageFormatMode = 'longform' | 'shorts' | 'all';

const STAGE_SORT_OPTIONS: ReadonlyArray<SortOption<StageSortMode>> = [
  { id: 'newest', label: '최신순' },
  { id: 'popular', label: '인기순' },
  { id: 'oldest', label: '오래된순' },
];

const STAGE_FORMAT_OPTIONS: ReadonlyArray<SortOption<StageFormatMode>> = [
  { id: 'longform', label: '본편 영상' },
  { id: 'shorts', label: '쇼츠 · 챌린지' },
  { id: 'all', label: '전체' },
];

export interface StageProgramViewProps {
  groupId: GroupId;
  groupMeta: GroupMeta;
  bundle: GroupBundle;
  archive: GroupArchive | null;
  loadingArchive: boolean;
  groups: GroupMeta[];
  initialProgramFilter?: string;
  initialEraId?: string;
  initialMember?: string;
  initialQuery?: string;
  onOpenEpisodeDrawer: (series: SelfVarietySeries) => void;
}

const PAGE_SIZE = 36;

const SELF_VARIETY_SUBTITLE: Partial<Record<GroupId, string>> = {
  kiiikiii: '자체 예능 (키키팡팡)',
  illit: '자체 예능 (SUPER ILLIT)',
  ive: '자체 예능 (1,2,3 IVE)',
  izone: '자체 예능 (ENOZI Cam · 아이즈원 츄)',
};

const PROGRAM_FILTERS = [
  { id: 'all', label: '전체' },
  { id: '인기가요', label: '인기가요' },
  { id: '뮤직뱅크', label: '뮤직뱅크' },
  { id: '쇼! 음악중심', label: '쇼! 음악중심' },
  { id: '엠카운트다운', label: '엠카운트다운' },
  { id: 'STUDIO CHOOM', label: 'STUDIO CHOOM' },
  { id: 'vocal_shows', label: '딩고 · 리무진 · 잇츠라이브' },
  { id: '자체 예능', label: '자체 예능' },
  { id: '예능 · 비하인드', label: '예능 · 비하인드' },
  { id: '쇼츠', label: '쇼츠' },
] as const;

export function StageProgramView({
  groupId,
  groupMeta,
  bundle,
  archive,
  loadingArchive,
  groups,
  initialProgramFilter = 'all',
  initialEraId = '',
  initialMember = '',
  initialQuery = '',
  onOpenEpisodeDrawer,
}: StageProgramViewProps) {
  const [programFilter, setProgramFilter] = useState(initialProgramFilter);
  const [formatMode, setFormatMode] = useState<StageFormatMode>(() =>
    initialProgramFilter === '쇼츠' ? 'shorts' : 'longform'
  );
  const [eraFilter, setEraFilter] = useState(initialEraId);
  const [memberFilter, setMemberFilter] = useState(initialMember);
  const [query, setQuery] = useState(initialQuery);
  const [sortBy, setSortBy] = useState<StageSortMode>('newest');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  useEffect(() => {
    setProgramFilter(initialProgramFilter);
    setFormatMode(initialProgramFilter === '쇼츠' ? 'shorts' : 'longform');
  }, [initialProgramFilter]);

  useEffect(() => {
    setEraFilter(initialEraId);
  }, [initialEraId]);

  useEffect(() => {
    setMemberFilter(initialMember);
  }, [initialMember]);

  useEffect(() => {
    setQuery(initialQuery);
  }, [initialQuery]);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [programFilter, formatMode, eraFilter, memberFilter, query, sortBy, groupId]);

  const allVideos = useMemo(() => {
    const map = new Map<string, IdolVideo | ArchiveVideoItem>();
    for (const v of bundle.catalog.videos) {
      map.set(v.video_id, v);
    }
    if (archive) {
      for (const it of archive.items) {
        if (!map.has(it.video_id)) {
          map.set(it.video_id, it);
        }
      }
    }
    return Array.from(map.values());
  }, [archive, bundle.catalog.videos]);

  const filteredVideos = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const list = allVideos.filter((item) => {
      const isShortItem =
        ('is_short' in item && Boolean(item.is_short)) ||
        item.category === 'shorts_challenge' ||
        (item.duration_sec > 0 && item.duration_sec <= 65);

      if (formatMode === 'longform' && isShortItem) {
        return false;
      }
      if (formatMode === 'shorts' && !isShortItem) {
        return false;
      }

      const tag = classifyProgramTag({
        title: item.title_ko,
        channelName: item.channel_name,
        isShort: isShortItem,
        category: item.category,
        existingTag: item.program_tag,
      });

      if (programFilter !== 'all') {
        if (programFilter === 'vocal_shows') {
          if (tag !== '딩고' && tag !== '리무진서비스' && tag !== '잇츠라이브') {
            return false;
          }
        } else if (programFilter === '자체 예능') {
          if (tag !== '자체 예능' && item.category !== 'self_variety') {
            return false;
          }
        } else if (tag !== programFilter) {
          return false;
        }
      }

      if (eraFilter && (item.era_id ?? '') !== eraFilter) {
        return false;
      }

      if (memberFilter) {
        const lowerM = memberFilter.toLowerCase();
        const names = (item.featured_members ?? []).map((ref) =>
          resolveMemberLabel(groupId, ref, groups).toLowerCase()
        );
        const matchesMember =
          names.includes(lowerM) ||
          (item.featured_members ?? []).some((ref) => ref.toLowerCase() === lowerM) ||
          item.title_ko.toLowerCase().includes(lowerM);
        if (!matchesMember) return false;
      }

      if (needle) {
        const hay = `${item.title_ko} ${item.channel_name} ${tag} ${(item.featured_members ?? []).join(' ')}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }

      return true;
    });

    list.sort((a, b) => {
      if (sortBy === 'popular') {
        const vDiff = compareViewCountDesc(a.view_count, b.view_count);
        if (vDiff !== 0) return vDiff;
        return comparePublishedDate(a.published_at, b.published_at, 'newest');
      }
      return comparePublishedDate(a.published_at, b.published_at, sortBy);
    });

    return list;
  }, [allVideos, eraFilter, formatMode, groupId, groups, memberFilter, programFilter, query, sortBy]);

  const seriesList = bundle.catalog.self_variety_series ?? [];

  return (
    <div data-testid={`stages-view-${groupId}`} className="max-w-[1320px] mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-10">
      {/* Self-Variety Series Strip (키키팡팡 / SUPER ILLIT) */}
      {seriesList.length > 0 && (
        <section className="space-y-4 pb-8 ed-hairline-b">
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="ed-display text-[19px] sm:text-[21px] font-bold text-[#F5F5F2]">
              자체 예능 시리즈
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {seriesList.map((series) => {
              const episodes = resolveSeriesEpisodes(
                series,
                bundle.catalog.videos,
                archive?.items
              );
              const plan = buildSeriesLinkPlan(series, episodes);
              const starter =
                episodes.find((v) => v.video_id === series.starter_video_id) ??
                bundle.catalog.videos.find((v) => v.video_id === series.starter_video_id) ??
                episodes[0];
              const count = Math.max(series.episode_video_ids.length, episodes.length);

              return (
                <article
                  key={series.series_id}
                  data-testid={`series-card-${series.series_id}`}
                  className="bg-[#131316] rounded-xl overflow-hidden flex flex-col"
                >
                  <div className="relative aspect-video bg-[#1A1A1E]">
                    <ThumbnailImage
                      thumbnailUrl={starter?.thumbnail_url}
                      hqThumbnailUrl={starter?.hq_thumbnail_url}
                      videoId={starter?.video_id ?? series.starter_video_id}
                      alt={series.title_ko}
                      groupId={groupId}
                      fillContainer
                    />
                  </div>
                  <div className="p-4 flex-1 flex flex-col justify-between gap-4">
                    <div>
                      <p className="text-[11.5px] font-medium text-[#767680] tabular-nums">
                        총 {count}편
                      </p>
                      <h3 className="text-[16px] font-bold text-[#F5F5F2] mt-0.5 break-keep">
                        {series.title_ko}
                      </h3>
                      <p className="text-[13px] text-[#A4A4AE] mt-1.5 line-clamp-2 break-keep">
                        {sanitizeEditorialCopy(series.summary_ko)}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {plan.isAvailable && plan.primaryUrl && (
                        <a
                          href={plan.primaryUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[36px] px-3.5 rounded-full bg-white hover:bg-white/90 text-[#0C0C0E] text-[12.5px] font-semibold inline-flex items-center gap-1.5"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>YouTube에서 전체 재생</span>
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenEpisodeDrawer(series)}
                        data-testid={`open-episode-drawer-${series.series_id}`}
                        className="min-h-[36px] px-3.5 rounded-full bg-[#1A1A1E] hover:bg-[#26262C] text-[#F5F5F2] text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <ListVideo className="w-3.5 h-3.5" />
                        <span>회차 목록</span>
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Filter & Search Bar */}
      <section className="space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-[420px]">
            <Search className="w-4 h-4 text-[#767680] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="무대, 곡명, 프로그램, 멤버 검색..."
              className="w-full h-10 pl-10 pr-4 rounded-full bg-[#131316] text-[13.5px] text-[#F5F5F2] placeholder-[#767680] focus:outline-none focus:ring-1 focus:ring-white/30"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <select
              value={eraFilter}
              onChange={(e) => setEraFilter(e.target.value)}
              aria-label="활동기 필터"
              className="h-9 px-3 rounded-full bg-[#131316] text-[12.5px] text-[#F5F5F2] focus:outline-none cursor-pointer max-w-full sm:max-w-[200px] min-w-0"
            >
              <option value="">전체 활동기</option>
              {bundle.eras.map((era) => (
                <option key={era.era_id} value={era.era_id}>
                  {era.title_ko}
                </option>
              ))}
            </select>

            <SortPillGroup
              options={STAGE_SORT_OPTIONS}
              value={sortBy}
              onChange={setSortBy}
              ariaLabel="무대 영상 정렬"
              testIdPrefix="stage-sort"
            />
          </div>
        </div>

        {/* Format Segmented Pill (본편 영상 | 쇼츠 · 챌린지 | 전체) */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <SortPillGroup
            options={STAGE_FORMAT_OPTIONS}
            value={formatMode}
            onChange={(nextMode) => {
              setFormatMode(nextMode);
              if (nextMode === 'shorts') {
                setProgramFilter('all');
              } else if (nextMode === 'longform' && programFilter === '쇼츠') {
                setProgramFilter('all');
              }
            }}
            ariaLabel="영상 포맷 구분"
            testIdPrefix="stage-format"
          />
        </div>

        {/* Program Filter Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
          {PROGRAM_FILTERS.map((pf) => {
            const label =
              pf.id === '자체 예능'
                ? (SELF_VARIETY_SUBTITLE[groupId] ?? pf.label)
                : pf.label;
            return (
              <button
                key={pf.id}
                type="button"
                onClick={() => {
                  setProgramFilter(pf.id);
                  if (pf.id === '쇼츠') setFormatMode('shorts');
                  else if (formatMode === 'shorts') setFormatMode('longform');
                }}
                data-testid={`program-filter-${pf.id}`}
                className={`px-3.5 py-1.5 rounded-full text-[12.5px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  programFilter === pf.id
                    ? 'bg-white text-[#0C0C0E]'
                    : 'bg-[#131316] text-[#A4A4AE] hover:text-[#F5F5F2]'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {/* Member Filter Row */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
          <button
            type="button"
            onClick={() => setMemberFilter('')}
            className={`px-3 py-1 rounded-full text-[12px] font-medium whitespace-nowrap cursor-pointer ${
              memberFilter === ''
                ? 'bg-[#26262C] text-[#F5F5F2]'
                : 'text-[#767680] hover:text-[#A4A4AE]'
            }`}
          >
            전체 멤버
          </button>
          {groupMeta.members.map((m) => {
            const active = memberFilter.toLowerCase() === m.name_ko.toLowerCase();
            return (
              <button
                key={m.member_id}
                type="button"
                onClick={() => setMemberFilter(active ? '' : m.name_ko)}
                className={`inline-flex items-center gap-1.5 pl-1 pr-3 py-1 rounded-full text-[12px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#26262C] text-[#F5F5F2]'
                    : 'bg-[#131316]/60 text-[#A4A4AE] hover:text-[#F5F5F2]'
                }`}
              >
                <MemberMiniAvatar groupId={groupId} member={m} size={18} />
                <span>{m.name_ko}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Results Count & Grid */}
      <section className="space-y-5">
        <div className="flex items-center justify-between gap-3 text-[12.5px] text-[#767680] tabular-nums">
          <span>총 {filteredVideos.length.toLocaleString()}편</span>
          {loadingArchive && (
            <span className="inline-flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>전체 아카이브 불러오는 중</span>
            </span>
          )}
        </div>

        {filteredVideos.length === 0 ? (
          <div className="py-16 text-center text-[14px] text-[#767680]">
            조건에 맞는 영상이 없습니다.
          </div>
        ) : (
          <>
            {formatMode === 'shorts' ? (
              <ShortsVerticalRail
                items={filteredVideos.slice(0, visibleCount)}
                groups={groups}
                testId="stages-shorts-rail"
              />
            ) : (
              <div
                data-testid="stages-video-grid"
                className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-5 gap-y-7"
              >
                {filteredVideos.slice(0, visibleCount).map((item) => (
                  <VideoCard
                    key={item.video_id}
                    item={item}
                    groups={groups}
                    showMembers
                  />
                ))}
              </div>
            )}

            {visibleCount < filteredVideos.length && (
              <div className="pt-4 flex justify-center">
                <button
                  type="button"
                  onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                  className="min-h-[40px] px-6 rounded-full bg-[#131316] hover:bg-[#1A1A1E] text-[#F5F5F2] text-[13px] font-medium cursor-pointer"
                >
                  더 보기 ({(filteredVideos.length - visibleCount).toLocaleString()}편 남음)
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}

export default StageProgramView;
