import { useMemo, useState, type ReactNode } from 'react';
import { ArrowRight, ExternalLink, Heart, ListVideo, Play } from 'lucide-react';
import type {
  ConceptSet,
  GalleryPhotoItem,
  GroupArchive,
  GroupBundle,
  GroupId,
  GroupMeta,
  GroupPhotoGallery,
  GroupRoomTab,
  LiveFeedVideoItem,
  PhotoItem,
  SelfVarietySeries,
  SyncMeta,
  TrendingKeyword,
} from '../types/idol';
import {
  comparePublishedDate,
  compareViewCountDesc,
  formatDateDot,
  formatKstTimestamp,
  sanitizeEditorialCopy,
} from '../lib/formatters';
import { useBiasStore } from '../lib/biasStore';
import {
  galleryItemToPhotoItem,
  getPhotoCardFraming,
  isRealPhotograph,
  mergeGroupPhotoGallery,
} from '../lib/photoGalleryUtils';
import {
  buildSeriesLinkPlan,
  buildWatchHttpsUrl,
  resolveSeriesEpisodes,
} from '../lib/youtubeLink';
import {
  resolveActiveConceptSet,
  resolveGroupHeroPhotoUrl,
  resolveLatestEra,
} from '../lib/visualResolver';
import { ConceptSetSwitcher } from './ConceptSetSwitcher';
import { MemberPortraitImg } from './MemberPortrait';
import { QuickMoodPickBar } from './QuickMoodPickBar';
import { ResilientPhotoImg } from './ResilientPhotoImg';
import { ShortsVerticalRail, isShortVideoItem } from './ShortsVerticalRail';
import { SortPillGroup, type SortOption } from './SortPillGroup';
import { ThumbnailImage } from './ThumbnailImage';
import { VideoCard, type VideoCardItem } from './VideoCard';

type FeedSortMode = 'newest' | 'popular' | 'trending' | 'oldest';

const FEED_SORT_OPTIONS: ReadonlyArray<SortOption<FeedSortMode>> = [
  { id: 'newest', label: '최신순' },
  { id: 'popular', label: '인기순' },
  { id: 'trending', label: '급상승' },
  { id: 'oldest', label: '오래된순' },
];

export interface GroupFeedViewProps {
  groupId: GroupId;
  groupMeta: GroupMeta;
  bundle: GroupBundle;
  archive: GroupArchive | null;
  photoGallery?: GroupPhotoGallery | null;
  groups: GroupMeta[];
  syncMeta: SyncMeta | null;
  activeConceptSet?: ConceptSet | null;
  onSelectConceptSet?: (setId: string) => void;
  onSwitchTab: (tab: GroupRoomTab) => void;
  onNavigateMember: (memberId: string) => void;
  onOpenPhoto?: (photos: PhotoItem[], index: number) => void;
  onOpenEpisodeDrawer?: (series: SelfVarietySeries) => void;
  onKeywordJump: (keyword: string) => void;
  renderMemberActionSlot?: (memberId: string) => ReactNode;
}

function deriveFallbackFeedItems(
  groupId: GroupId,
  bundle: GroupBundle,
  archive: GroupArchive | null
): {
  latest: VideoCardItem[];
  oldest: VideoCardItem[];
  trending: VideoCardItem[];
  topViewed: VideoCardItem[];
  keywords: TrendingKeyword[];
} {
  const seen = new Set<string>();
  const combined: Array<LiveFeedVideoItem> = [];

  const pushItem = (it: LiveFeedVideoItem) => {
    if (!it.video_id || seen.has(it.video_id) || isShortVideoItem(it)) return;
    seen.add(it.video_id);
    combined.push(it);
  };

  for (const it of archive?.items ?? []) {
    pushItem({
      video_id: it.video_id,
      group_id: groupId,
      title_ko: it.title_ko,
      channel_name: it.channel_name,
      published_at: it.published_at ?? '',
      duration_sec: it.duration_sec,
      view_count: it.view_count ?? null,
      program_tag: it.program_tag,
      category: it.category,
      era_id: it.era_id,
      featured_members: it.featured_members,
      is_short: it.is_short,
      thumbnail_url: it.thumbnail_url,
      hq_thumbnail_url: it.hq_thumbnail_url,
    });
  }

  for (const v of bundle.catalog.videos) {
    pushItem({
      video_id: v.video_id,
      group_id: groupId,
      title_ko: v.title_ko,
      channel_name: v.channel_name,
      published_at: v.published_at,
      duration_sec: v.duration_sec,
      view_count: v.view_count ?? null,
      program_tag: v.program_tag,
      category: v.category,
      era_id: v.era_id,
      featured_members: v.featured_members,
      is_short: v.category === 'shorts_challenge',
      thumbnail_url: v.thumbnail_url,
      hq_thumbnail_url: v.hq_thumbnail_url,
    });
  }

  const latest = [...combined]
    .filter((v) => Boolean(v.published_at))
    .sort((a, b) => comparePublishedDate(a.published_at, b.published_at, 'newest'))
    .slice(0, 8);

  const oldest = [...combined]
    .filter((v) => Boolean(v.published_at))
    .sort((a, b) => comparePublishedDate(a.published_at, b.published_at, 'oldest'))
    .slice(0, 8);

  const nowMs = Date.now();
  const withViews = combined.filter(
    (v) => typeof v.view_count === 'number' && v.view_count > 0
  );

  const trending = [...withViews]
    .filter((v) => Boolean(v.published_at))
    .map((v) => {
      const pubMs = Date.parse(v.published_at);
      const days = Number.isFinite(pubMs)
        ? Math.max(1, (nowMs - pubMs) / (1000 * 60 * 60 * 24))
        : 365;
      return {
        ...v,
        views_per_day: Math.round((v.view_count ?? 0) / days),
      };
    })
    .sort((a, b) => (b.views_per_day ?? 0) - (a.views_per_day ?? 0))
    .slice(0, 8);

  const topViewed = [...(withViews.length > 0 ? withViews : combined)]
    .sort((a, b) => {
      const vDiff = compareViewCountDesc(a.view_count, b.view_count);
      if (vDiff !== 0) return vDiff;
      return comparePublishedDate(a.published_at, b.published_at, 'newest');
    })
    .slice(0, 8);

  const kwMap = new Map<string, number>();
  for (const era of bundle.eras) {
    if (era.title_track) kwMap.set(era.title_track, (kwMap.get(era.title_track) ?? 0) + 10);
  }
  for (const m of groupMetaMembersFallback(bundle, groupId)) {
    kwMap.set(m, (kwMap.get(m) ?? 0) + 6);
  }
  for (const g of bundle.glossary.slice(0, 6)) {
    const clean = g.term_ko.split('(')[0].trim();
    if (clean) kwMap.set(clean, (kwMap.get(clean) ?? 0) + 4);
  }

  const keywords: TrendingKeyword[] = Array.from(kwMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([keyword, count]) => ({ keyword, count }));

  return { latest, oldest, trending, topViewed, keywords };
}

function groupMetaMembersFallback(bundle: GroupBundle, _groupId: GroupId): string[] {
  return bundle.members.map((m) => m.name_ko).filter(Boolean);
}

export function GroupFeedView({
  groupId,
  groupMeta,
  bundle,
  archive,
  photoGallery = null,
  groups,
  syncMeta,
  activeConceptSet = null,
  onSelectConceptSet,
  onSwitchTab,
  onNavigateMember,
  onOpenPhoto,
  onOpenEpisodeDrawer,
  onKeywordJump,
  renderMemberActionSlot,
}: GroupFeedViewProps) {
  const { isBias, toggleBias } = useBiasStore();
  const [feedSort, setFeedSort] = useState<FeedSortMode>('newest');
  const resolvedConceptSet = useMemo(
    () => activeConceptSet ?? resolveActiveConceptSet(bundle.conceptSets),
    [activeConceptSet, bundle.conceptSets]
  );
  const latestEra = useMemo(
    () => resolveLatestEra(bundle.eras, groupMeta.latest_era_id),
    [bundle.eras, groupMeta.latest_era_id]
  );

  const heroVideo = useMemo(() => {
    const eraVideoIds = latestEra?.key_video_ids ?? [];
    for (const vid of eraVideoIds) {
      const found = bundle.catalog.videos.find((v) => v.video_id === vid);
      if (found) return found;
    }
    return (
      bundle.catalog.videos.find(
        (v) => v.era_id === latestEra?.era_id && v.category === 'mv_concept'
      ) ??
      bundle.catalog.videos.find((v) => v.category === 'mv_concept') ??
      bundle.catalog.videos[0]
    );
  }, [bundle.catalog.videos, latestEra]);

  const heroPhotoUrl = useMemo(
    () => resolveGroupHeroPhotoUrl(groupId, groupMeta, bundle),
    [bundle, groupId, groupMeta]
  );

  const feedData = useMemo(() => {
    const lf = bundle.liveFeed;
    const fallback = deriveFallbackFeedItems(groupId, bundle, archive);

    const rawKeywords =
      lf && lf.trending_keywords.length > 0 ? lf.trending_keywords : fallback.keywords;
    const seenKw = new Set<string>();
    const dedupedKeywords: TrendingKeyword[] = [];
    for (const kw of rawKeywords) {
      const normalized = kw.keyword.trim().toLowerCase();
      if (!normalized || seenKw.has(normalized)) continue;
      seenKw.add(normalized);
      dedupedKeywords.push(kw);
    }

    const dedupOldest: VideoCardItem[] = [];
    const seenOldest = new Set<string>();
    const oldestPool: VideoCardItem[] = [
      ...fallback.oldest,
      ...(lf?.latest_uploads ?? []),
      ...(lf?.top_viewed ?? []),
    ];
    for (const item of oldestPool) {
      const vid = 'video_id' in item ? item.video_id : '';
      if (!vid || seenOldest.has(vid) || isShortVideoItem(item)) continue;
      seenOldest.add(vid);
      dedupOldest.push(item);
    }
    dedupOldest.sort((a, b) =>
      comparePublishedDate(
        'published_at' in a ? a.published_at : '',
        'published_at' in b ? b.published_at : '',
        'oldest'
      )
    );

    const mergeHorizontal = (
      primary: readonly VideoCardItem[],
      secondary: readonly VideoCardItem[]
    ): VideoCardItem[] => {
      const out: VideoCardItem[] = [];
      const seen = new Set<string>();
      for (const item of [...primary, ...secondary]) {
        const vid = 'video_id' in item ? item.video_id : '';
        if (!vid || seen.has(vid) || isShortVideoItem(item)) continue;
        seen.add(vid);
        out.push(item);
      }
      return out;
    };

    const rawLatest = mergeHorizontal(lf?.latest_uploads ?? [], fallback.latest);
    const rawTopViewed = mergeHorizontal(lf?.top_viewed ?? [], fallback.topViewed);
    const rawTrending = mergeHorizontal(lf?.trending_velocity ?? [], fallback.trending);

    return {
      syncedLabel: formatKstTimestamp(lf?.synced_at, syncMeta?.synced_at_kst),
      latest: [...rawLatest].sort((a, b) =>
        comparePublishedDate(
          'published_at' in a ? a.published_at : '',
          'published_at' in b ? b.published_at : '',
          'newest'
        )
      ),
      oldest: dedupOldest.slice(0, 8),
      trending: [...rawTrending].sort(
        (a, b) =>
          (('views_per_day' in b ? b.views_per_day : 0) ?? 0) -
          (('views_per_day' in a ? a.views_per_day : 0) ?? 0)
      ),
      topViewed: [...rawTopViewed].sort((a, b) => {
        const vDiff = compareViewCountDesc(
          'view_count' in a ? a.view_count : null,
          'view_count' in b ? b.view_count : null
        );
        if (vDiff !== 0) return vDiff;
        return comparePublishedDate(
          'published_at' in a ? a.published_at : '',
          'published_at' in b ? b.published_at : '',
          'newest'
        );
      }),
      keywords: dedupedKeywords,
    };
  }, [archive, bundle, groupId, syncMeta]);

  const sortedMainFeedItems = useMemo<VideoCardItem[]>(() => {
    if (feedSort === 'popular') {
      return feedData.topViewed.length > 0 ? feedData.topViewed : feedData.latest;
    }
    if (feedSort === 'trending') {
      return feedData.trending.length > 0 ? feedData.trending : feedData.latest;
    }
    if (feedSort === 'oldest') {
      return feedData.oldest.length > 0 ? feedData.oldest : feedData.latest;
    }
    return feedData.latest;
  }, [feedData, feedSort]);

  const mainFeedHeading =
    feedSort === 'popular'
      ? '인기 영상'
      : feedSort === 'trending'
        ? '급상승 영상'
        : feedSort === 'oldest'
          ? '초기 공개 영상'
          : '최신 업로드';

  const heroWatchUrl = heroVideo ? buildWatchHttpsUrl(heroVideo.video_id) : null;

  // Multi-format Feed data: mood pick pool, concept photo preview strip, 4K fancams, shorts, self-variety
  const feedMoodPool = useMemo<VideoCardItem[]>(() => {
    const seen = new Set<string>();
    const out: VideoCardItem[] = [];
    const push = (it: VideoCardItem) => {
      const vid = 'video_id' in it && it.video_id ? it.video_id : '';
      if (!vid || seen.has(vid)) return;
      seen.add(vid);
      out.push(it);
    };
    for (const v of bundle.liveFeed?.latest_uploads ?? []) push(v);
    for (const v of bundle.liveFeed?.trending_velocity ?? []) push(v);
    for (const v of bundle.liveFeed?.top_viewed ?? []) push(v);
    for (const v of feedData.latest) push(v);
    for (const v of feedData.topViewed) push(v);
    for (const v of bundle.catalog.videos) push(v);
    for (const fc of bundle.fancams.items) push(fc);
    for (const it of archive?.items ?? []) push(it);
    return out;
  }, [
    archive?.items,
    bundle.catalog.videos,
    bundle.fancams.items,
    bundle.liveFeed?.latest_uploads,
    bundle.liveFeed?.top_viewed,
    bundle.liveFeed?.trending_velocity,
    feedData.latest,
    feedData.topViewed,
  ]);

  const feedConceptPhotos = useMemo<GalleryPhotoItem[]>(() => {
    const source = photoGallery ?? bundle.photosPreview ?? null;
    const real = mergeGroupPhotoGallery(source, bundle.photos).filter(isRealPhotograph);
    return real.slice(0, 8);
  }, [bundle.photos, bundle.photosPreview, photoGallery]);

  const feedConceptLightboxPhotos = useMemo<PhotoItem[]>(
    () => feedConceptPhotos.map(galleryItemToPhotoItem),
    [feedConceptPhotos]
  );

  const feedFancamStrip = useMemo<VideoCardItem[]>(() => {
    if (bundle.fancams.items.length > 0) {
      return [...bundle.fancams.items]
        .sort((a, b) => compareViewCountDesc(a.view_count, b.view_count))
        .slice(0, 4);
    }
    return feedMoodPool
      .filter((it) => {
        const title = it.title_ko ?? '';
        return /직캠|fancam|facecam|페이스캠|입덕직캠|studio\s*choom/i.test(title);
      })
      .sort((a, b) =>
        compareViewCountDesc(
          'view_count' in a ? a.view_count : null,
          'view_count' in b ? b.view_count : null
        )
      )
      .slice(0, 4);
  }, [bundle.fancams.items, feedMoodPool]);

  const feedShortsStrip = useMemo<VideoCardItem[]>(() => {
    return feedMoodPool.filter((it) => isShortVideoItem(it)).slice(0, 6);
  }, [feedMoodPool]);

  const seriesList = bundle.catalog.self_variety_series ?? [];

  return (
    <div data-testid={`group-feed-${groupId}`} className="max-w-[1320px] mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-12">
      {/* Latest 2026 Era Editorial Hero */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-center pb-10 ed-hairline-b">
        <div className="lg:col-span-7 relative aspect-video lg:aspect-[16/10] rounded-xl overflow-hidden bg-[#131316]">
          {heroVideo ? (
            <ThumbnailImage
              thumbnailUrl={heroVideo.thumbnail_url}
              hqThumbnailUrl={heroVideo.hq_thumbnail_url}
              videoId={heroVideo.video_id}
              alt={heroVideo.title_ko}
              groupId={groupId}
              fillContainer
            />
          ) : (
            <img
              src={heroPhotoUrl}
              alt={groupMeta.title_ko}
              className="w-full h-full object-cover object-center"
            />
          )}
          {heroVideo && heroWatchUrl && (
            <a
              href={heroWatchUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`${heroVideo.title_ko} YouTube에서 재생`}
              className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent flex items-end justify-start p-5 group"
            >
              <span className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white text-[#0C0C0E] text-[13px] font-semibold group-hover:scale-105 transition-transform">
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>YouTube에서 재생</span>
              </span>
            </a>
          )}
        </div>

        <div className="lg:col-span-5 space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-[12px] text-[#A4A4AE] tabular-nums">
            <span style={{ color: 'var(--group-accent)' }} className="font-semibold">
              {groupMeta.title_en}
            </span>
            <span>·</span>
            <span>{latestEra ? formatDateDot(latestEra.release_date) : groupMeta.years_label}</span>
            {feedData.syncedLabel && (
              <>
                <span>·</span>
                <span className="text-[#767680]">업데이트 {feedData.syncedLabel}</span>
              </>
            )}
          </div>

          <h1 className="ed-display text-[28px] sm:text-[34px] font-bold text-[#F5F5F2] leading-[1.15] break-keep">
            {latestEra ? latestEra.title_ko : groupMeta.title_ko}
          </h1>

          {latestEra?.title_track && (
            <p className="text-[14px] font-medium text-[#F5F5F2]">
              타이틀곡 · {latestEra.title_track}
            </p>
          )}

          <p className="text-[14px] text-[#A4A4AE] leading-relaxed break-keep">
            {sanitizeEditorialCopy(
              latestEra?.concept_summary_ko || groupMeta.summary_ko
            )}
          </p>

          <div className="pt-2 flex flex-wrap items-center gap-2.5">
            {heroWatchUrl && (
              <a
                href={heroWatchUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="feed-hero-youtube-btn"
                className="min-h-[40px] px-5 rounded-full bg-white hover:bg-white/90 text-[#0C0C0E] text-[13px] font-semibold inline-flex items-center gap-1.5 transition-colors"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>YouTube에서 재생</span>
              </a>
            )}
          </div>
        </div>
      </section>

      {/* Member Quick-Jump Strip */}
      <section className="space-y-4 min-w-0">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="ed-display text-[19px] sm:text-[21px] font-bold text-[#F5F5F2]">
            멤버
          </h2>
          <button
            type="button"
            onClick={() => onSwitchTab('members')}
            className="text-[12.5px] font-medium text-[#A4A4AE] hover:text-white inline-flex items-center gap-1 cursor-pointer"
          >
            <span>전체 보기</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {onSelectConceptSet && (
          <ConceptSetSwitcher
            groupId={groupId}
            conceptSets={bundle.conceptSets}
            activeSet={resolvedConceptSet}
            onSelectSet={onSelectConceptSet}
          />
        )}

        <div
          className={`grid grid-cols-2 gap-4 ${
            groupMeta.members.length === 6
              ? 'sm:grid-cols-3 lg:grid-cols-6'
              : groupMeta.members.length >= 10
                ? 'sm:grid-cols-4 lg:grid-cols-6'
                : 'sm:grid-cols-5'
          }`}
        >
          {groupMeta.members.map((member) => {
            const pinned = isBias(groupId, member.member_id);
            return (
              <div key={member.member_id} className="group flex flex-col">
                <div className="relative aspect-[4/5] rounded-lg overflow-hidden bg-[#131316]">
                  <button
                    type="button"
                    onClick={() => onNavigateMember(member.member_id)}
                    data-testid={`feed-member-${member.member_id}`}
                    className="block w-full h-full cursor-pointer focus:outline-none"
                  >
                    <MemberPortraitImg
                      groupId={groupId}
                      member={member}
                      activeConceptSet={resolvedConceptSet}
                      className="w-full h-full object-cover object-top group-hover:scale-[1.03] transition-transform duration-300"
                    />
                  </button>
                  <div className="absolute top-2 right-2">
                    {renderMemberActionSlot ? (
                      renderMemberActionSlot(member.member_id)
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleBias(groupId, member.member_id);
                        }}
                        aria-pressed={pinned}
                        aria-label={
                          pinned
                            ? `${member.name_ko} 최애 해제`
                            : `${member.name_ko} 최애 지정`
                        }
                        data-testid={`feed-bias-toggle-${groupId}-${member.member_id}`}
                        className={`h-7 px-2 rounded-full backdrop-blur-md inline-flex items-center gap-1 text-[11px] font-medium transition-colors cursor-pointer ${
                          pinned
                            ? 'bg-white text-[#0C0C0E]'
                            : 'bg-black/65 hover:bg-black/85 text-[#F5F5F2]'
                        }`}
                      >
                        <Heart className={`w-3 h-3 ${pinned ? 'fill-current' : ''}`} />
                        <span>{pinned ? '내 최애' : '최애'}</span>
                      </button>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateMember(member.member_id)}
                  className="mt-2.5 text-left cursor-pointer"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                    <span className="text-[14.5px] font-semibold text-[#F5F5F2] group-hover:text-white shrink-0 whitespace-nowrap">
                      {member.name_ko}
                    </span>
                    <span className="text-[11.5px] text-[#767680] tabular-nums shrink-0">
                      {member.birth_year}
                    </span>
                  </div>
                  <p className="text-[12px] text-[#767680] truncate mt-0.5">
                    {member.position_ko}
                  </p>
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* 2-Tap Mood/Situation Quick Pick & Non-Repeating Shuffle */}
      {feedMoodPool.length > 0 && (
        <QuickMoodPickBar
          items={feedMoodPool}
          groups={groups}
          scopeKey={`feed-${groupId}`}
        />
      )}

      {/* Sortable Main Feed (최신순 · 인기순 · 급상승 · 오래된순) */}
      {sortedMainFeedItems.length > 0 && (
        <section data-testid="feed-latest-uploads" className="space-y-4 min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div>
              <h2 className="ed-display text-[19px] sm:text-[21px] font-bold text-[#F5F5F2]">
                {mainFeedHeading}
              </h2>
              {feedData.syncedLabel && (
                <p className="text-[12px] text-[#767680] mt-0.5 tabular-nums">
                  업데이트: {feedData.syncedLabel}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3 min-w-0">
              <SortPillGroup
                options={FEED_SORT_OPTIONS}
                value={feedSort}
                onChange={setFeedSort}
                ariaLabel="피드 영상 정렬"
                testIdPrefix="feed-sort"
              />
              <button
                type="button"
                onClick={() => onSwitchTab('stages')}
                className="text-[12.5px] font-medium text-[#A4A4AE] hover:text-white inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                <span>전체 영상</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div
            data-testid="feed-main-grid"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-5 gap-y-7"
          >
            {sortedMainFeedItems.slice(0, 8).map((item) => (
              <VideoCard
                key={`feed-${feedSort}-${item.video_id}`}
                item={item}
                groups={groups}
              />
            ))}
          </div>
        </section>
      )}

      {/* Official Concept & Editorial Photo Preview Strip */}
      {feedConceptPhotos.length > 0 && (
        <section data-testid="feed-concept-photos" className="space-y-4">
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="ed-display text-[19px] sm:text-[21px] font-bold text-[#F5F5F2]">
              최신 공식 컨셉 포토
            </h2>
            <button
              type="button"
              onClick={() => onSwitchTab('photos')}
              className="text-[12.5px] font-medium text-[#A4A4AE] hover:text-white inline-flex items-center gap-1 cursor-pointer"
            >
              <span>전체 포토</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 items-start">
            {feedConceptPhotos.slice(0, 4).map((photo, idx) => {
              const { aspectClass, objectPosClass } = getPhotoCardFraming(photo);
              return (
                <button
                  key={`feed-ph-${photo.id}`}
                  type="button"
                  onClick={() => {
                    if (onOpenPhoto) onOpenPhoto(feedConceptLightboxPhotos, idx);
                    else onSwitchTab('photos');
                  }}
                  className="group text-left cursor-pointer min-w-0"
                >
                  <div className={`${aspectClass} rounded-lg overflow-hidden bg-[#131316]`}>
                    <ResilientPhotoImg
                      primaryUrl={photo.thumb_url}
                      secondaryUrl={photo.full_url}
                      alt={photo.title_ko}
                      groupId={groupId}
                      className={`w-full h-full group-hover:scale-[1.03] transition-transform duration-300 ${objectPosClass}`}
                    />
                  </div>
                  <p className="mt-2 text-[12.5px] font-medium text-[#F5F5F2] truncate">
                    {photo.title_ko}
                  </p>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* 4K Popular Fancam Strip */}
      {feedFancamStrip.length > 0 && (
        <section data-testid="feed-fancam-strip" className="space-y-4">
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="ed-display text-[19px] sm:text-[21px] font-bold text-[#F5F5F2]">
              4K 인기 직캠
            </h2>
            <button
              type="button"
              onClick={() => onSwitchTab('fancams')}
              className="text-[12.5px] font-medium text-[#A4A4AE] hover:text-white inline-flex items-center gap-1 cursor-pointer"
            >
              <span>직캠 아카이브</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-5 gap-y-7">
            {feedFancamStrip.map((item) => (
              <VideoCard
                key={`feed-fc-${'video_id' in item ? item.video_id : item.id}`}
                item={item}
                groups={groups}
                showMembers
              />
            ))}
          </div>
        </section>
      )}

      {/* Self-Variety Native Playlist Strip */}
      {seriesList.length > 0 && (
        <section data-testid="feed-series-strip" className="space-y-4">
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="ed-display text-[19px] sm:text-[21px] font-bold text-[#F5F5F2]">
              자체 예능 시리즈
            </h2>
            <button
              type="button"
              onClick={() => onSwitchTab('stages')}
              className="text-[12.5px] font-medium text-[#A4A4AE] hover:text-white inline-flex items-center gap-1 cursor-pointer"
            >
              <span>무대 · 프로그램</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {seriesList.slice(0, 3).map((series) => {
              const episodes = resolveSeriesEpisodes(
                series,
                bundle.catalog.videos,
                archive?.items
              );
              const plan = buildSeriesLinkPlan(series, episodes);
              const count = Math.max(series.episode_video_ids.length, episodes.length);
              return (
                <article
                  key={`feed-series-${series.series_id}`}
                  className="bg-[#131316] rounded-xl p-4 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1">
                    <p className="text-[11px] font-medium text-[#767680] tabular-nums">
                      총 {count}편
                    </p>
                    <h3 className="text-[15.5px] font-bold text-[#F5F5F2] break-keep">
                      {series.title_ko}
                    </h3>
                    <p className="text-[12.5px] text-[#A4A4AE] line-clamp-2 break-keep">
                      {sanitizeEditorialCopy(series.summary_ko)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {plan.isAvailable && plan.primaryUrl && (
                      <a
                        href={plan.primaryUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[34px] px-3.5 rounded-full bg-white hover:bg-white/90 text-[#0C0C0E] text-[12px] font-semibold inline-flex items-center gap-1.5"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>YouTube에서 전체 재생</span>
                      </a>
                    )}
                    {onOpenEpisodeDrawer && (
                      <button
                        type="button"
                        onClick={() => onOpenEpisodeDrawer(series)}
                        className="min-h-[34px] px-3 rounded-full bg-[#1A1A1E] hover:bg-[#26262C] text-[#F5F5F2] text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <ListVideo className="w-3 h-3" />
                        <span>회차 목록</span>
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* 9:16 Vertical Shorts Rail */}
      {feedShortsStrip.length > 0 && (
        <section data-testid="feed-shorts-section" className="space-y-4">
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="ed-display text-[19px] sm:text-[21px] font-bold text-[#F5F5F2]">
              쇼츠 · 챌린지
            </h2>
            <button
              type="button"
              onClick={() => onSwitchTab('stages')}
              className="text-[12.5px] font-medium text-[#A4A4AE] hover:text-white inline-flex items-center gap-1 cursor-pointer"
            >
              <span>전체 쇼츠</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <ShortsVerticalRail
            items={feedShortsStrip}
            groups={groups}
            testId="feed-shorts-rail"
          />
        </section>
      )}

      {/* Verified Top Viewed */}
      {feedData.topViewed.length > 0 && (
        <section data-testid="feed-top-viewed" className="space-y-4">
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="ed-display text-[19px] sm:text-[21px] font-bold text-[#F5F5F2]">
              역대 최다 조회
            </h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-10">
            {feedData.topViewed.slice(0, 8).map((item, idx) => (
              <div key={`top-${item.video_id}`} className="flex items-start gap-3">
                <span className="pt-4 w-5 text-[13px] font-bold text-[#767680] tabular-nums shrink-0">
                  {idx + 1}
                </span>
                <div className="flex-1 min-w-0">
                  <VideoCard
                    item={item}
                    groups={groups}
                    layout="horizontal"
                  />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Live Trending Keywords */}
      {feedData.keywords.length > 0 && (
        <section data-testid="feed-trending-keywords" className="space-y-4 pt-4 ed-hairline-t">
          <h2 className="ed-display text-[18px] sm:text-[20px] font-bold text-[#F5F5F2]">
            실시간 관련 키워드
          </h2>
          <div className="flex flex-wrap gap-2">
            {feedData.keywords.map((kw, idx) => (
              <button
                key={`${groupId}-${kw.keyword}-${idx}`}
                type="button"
                onClick={() => onKeywordJump(kw.keyword)}
                className="px-3.5 py-1.5 rounded-full bg-[#131316] hover:bg-[#1A1A1E] text-[13px] font-medium text-[#F5F5F2] transition-colors cursor-pointer"
              >
                <span>{kw.keyword}</span>
                {kw.count > 0 && (
                  <span className="ml-1.5 text-[11px] text-[#767680] tabular-nums">
                    {kw.count}
                  </span>
                )}
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

export default GroupFeedView;
