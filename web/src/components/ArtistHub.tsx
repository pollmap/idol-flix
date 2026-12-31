import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowRight, Heart, Play } from 'lucide-react';
import type {
  ActiveGroupFilter,
  GroupBundle,
  GroupId,
  GroupMeta,
  GroupPhotoGallery,
  GroupRoomTab,
  HubIndex,
  HubVideoUnit,
  PhotoItem,
  SyncMeta,
} from '../types/idol';
import {
  GROUP_FALLBACK_META,
  ORDERED_GROUP_IDS,
  comparePublishedDate,
  compareViewCountDesc,
  formatDateDot,
  formatKstTimestamp,
  sanitizeEditorialCopy,
} from '../lib/formatters';
import { resolvePinnedBiases, useBiasStore } from '../lib/biasStore';
import {
  resolveActiveConceptSet,
  resolveAssetUrl,
  resolveGroupHeroPhotoUrl,
  resolveGroupPosterStill,
  resolveLatestEra,
} from '../lib/visualResolver';
import { isRealPhotograph, mergeGroupPhotoGallery } from '../lib/photoGalleryUtils';
import { buildWatchHttpsUrl } from '../lib/youtubeLink';
import { GroupLogoImg } from './BrandAssets';
import { MemberPortraitImg } from './MemberPortrait';
import { QuickMoodPickBar } from './QuickMoodPickBar';
import { ResilientPhotoImg } from './ResilientPhotoImg';
import { ShortsVerticalRail, isShortVideoItem } from './ShortsVerticalRail';
import { SortPillGroup, type SortOption } from './SortPillGroup';
import { ThumbnailImage } from './ThumbnailImage';
import { VideoCard, type VideoCardItem } from './VideoCard';

type HubVideoSortMode = 'newest' | 'popular' | 'trending';

const HUB_VIDEO_SORT_OPTIONS: ReadonlyArray<SortOption<HubVideoSortMode>> = [
  { id: 'newest', label: '최신순' },
  { id: 'popular', label: '인기순' },
  { id: 'trending', label: '급상승' },
];

export interface ArtistHubProps {
  groups: GroupMeta[];
  hub: HubIndex;
  syncMeta: SyncMeta | null;
  loadedGroups: Partial<Record<GroupId, GroupBundle>>;
  loadedPhotoGalleries?: Partial<Record<GroupId, GroupPhotoGallery | null>>;
  onEnterGroup: (groupId: GroupId, tab?: GroupRoomTab) => void;
  onNavigateMember: (groupId: GroupId, memberId: string) => void;
  onOpenPhoto: (photos: PhotoItem[], index: number) => void;
  renderBiasStrip?: () => ReactNode;
}

export function ArtistHub({
  groups,
  hub,
  syncMeta,
  loadedGroups,
  loadedPhotoGalleries = {},
  onEnterGroup,
  onNavigateMember,
  onOpenPhoto,
  renderBiasStrip,
}: ArtistHubProps) {
  const [memberGroupFilter, setMemberGroupFilter] = useState<ActiveGroupFilter>('all');
  const [hubVideoSort, setHubVideoSort] = useState<HubVideoSortMode>('newest');
  const { biases, toggleBias } = useBiasStore();
  const resolvedBiases = useMemo(
    () => resolvePinnedBiases(biases, groups, loadedGroups),
    [biases, groups, loadedGroups]
  );
  const syncedLabel = formatKstTimestamp(
    hub.synced_at ?? syncMeta?.synced_at,
    syncMeta?.synced_at_kst || hub.synced_at_kst
  );

  const activeGroupIds = useMemo<GroupId[]>(() => {
    const present = ORDERED_GROUP_IDS.filter((gid) =>
      groups.some((g) => g.group_id === gid)
    );
    return present.length > 0 ? [...present] : [...ORDERED_GROUP_IDS];
  }, [groups]);

  const latestUploads = useMemo<HubVideoUnit[]>(() => {
    const out: HubVideoUnit[] = [];
    const seen = new Set<string>();
    const pushIfHorizontal = (u: HubVideoUnit) => {
      if (!u.video_id || seen.has(u.video_id) || isShortVideoItem(u)) return;
      seen.add(u.video_id);
      out.push(u);
    };

    for (const u of hub.latest_uploads ?? []) pushIfHorizontal(u);

    if (out.length < 8) {
      const extras: HubVideoUnit[] = [];
      for (const u of hub.trending_velocity ?? []) extras.push(u);
      for (const u of hub.hero_candidates ?? []) extras.push(u);
      for (const rail of hub.themed_rails ?? []) {
        for (const u of rail.items ?? []) extras.push(u);
      }
      for (const gid of activeGroupIds) {
        const lf = loadedGroups[gid]?.liveFeed;
        for (const item of lf?.latest_uploads ?? []) {
          extras.push({
            id: item.video_id,
            video_id: item.video_id,
            group_id: gid,
            era_id: item.era_id ?? '',
            category: item.category ?? 'stage_perf',
            program_tag: item.program_tag,
            title_ko: item.title_ko,
            channel_name: item.channel_name,
            published_at: item.published_at,
            duration_sec: item.duration_sec,
            view_count: item.view_count,
            featured_members: item.featured_members ?? [],
            thumbnail_url: item.thumbnail_url,
            hq_thumbnail_url: item.hq_thumbnail_url,
          });
        }
      }
      extras
        .sort((a, b) => comparePublishedDate(a.published_at, b.published_at, 'newest'))
        .forEach(pushIfHorizontal);
    }

    return out
      .sort((a, b) => comparePublishedDate(a.published_at, b.published_at, 'newest'))
      .slice(0, 8);
  }, [
    activeGroupIds,
    hub.hero_candidates,
    hub.latest_uploads,
    hub.themed_rails,
    hub.trending_velocity,
    loadedGroups,
  ]);

  const trendingVelocity = useMemo<HubVideoUnit[]>(() => {
    const out: HubVideoUnit[] = [];
    const seen = new Set<string>();
    const pushIfHorizontal = (u: HubVideoUnit) => {
      if (!u.video_id || seen.has(u.video_id) || isShortVideoItem(u)) return;
      seen.add(u.video_id);
      out.push(u);
    };

    for (const u of hub.trending_velocity ?? []) pushIfHorizontal(u);

    if (out.length < 8) {
      const extras: HubVideoUnit[] = [];
      for (const gid of activeGroupIds) {
        const lf = loadedGroups[gid]?.liveFeed;
        for (const item of lf?.trending_velocity ?? []) {
          extras.push({
            id: item.video_id,
            video_id: item.video_id,
            group_id: gid,
            era_id: item.era_id ?? '',
            category: item.category ?? 'stage_perf',
            program_tag: item.program_tag,
            title_ko: item.title_ko,
            channel_name: item.channel_name,
            published_at: item.published_at,
            duration_sec: item.duration_sec,
            view_count: item.view_count,
            views_per_day: item.views_per_day,
            featured_members: item.featured_members ?? [],
            thumbnail_url: item.thumbnail_url,
            hq_thumbnail_url: item.hq_thumbnail_url,
          });
        }
      }
      extras
        .sort((a, b) => (b.views_per_day ?? 0) - (a.views_per_day ?? 0))
        .forEach(pushIfHorizontal);
    }

    return out
      .sort((a, b) => (b.views_per_day ?? 0) - (a.views_per_day ?? 0))
      .slice(0, 8);
  }, [activeGroupIds, hub.trending_velocity, loadedGroups]);

  const hubMainVideos = useMemo<HubVideoUnit[]>(() => {
    if (hubVideoSort === 'trending') {
      return trendingVelocity.length > 0 ? trendingVelocity : latestUploads;
    }
    if (hubVideoSort === 'popular') {
      const seen = new Set<string>();
      const pool: HubVideoUnit[] = [];
      const push = (u: HubVideoUnit) => {
        if (!u.video_id || seen.has(u.video_id) || isShortVideoItem(u)) return;
        seen.add(u.video_id);
        pool.push(u);
      };
      for (const u of latestUploads) push(u);
      for (const u of trendingVelocity) push(u);
      for (const u of hub.hero_candidates ?? []) push(u);
      for (const gid of activeGroupIds) {
        const lf = loadedGroups[gid]?.liveFeed;
        for (const item of lf?.top_viewed ?? []) {
          push({
            id: item.video_id,
            video_id: item.video_id,
            group_id: gid,
            era_id: item.era_id ?? '',
            category: item.category ?? 'stage_perf',
            program_tag: item.program_tag,
            title_ko: item.title_ko,
            channel_name: item.channel_name,
            published_at: item.published_at,
            duration_sec: item.duration_sec,
            view_count: item.view_count,
            featured_members: item.featured_members ?? [],
            thumbnail_url: item.thumbnail_url,
            hq_thumbnail_url: item.hq_thumbnail_url,
          });
        }
      }
      return pool
        .sort((a, b) => {
          const vDiff = compareViewCountDesc(a.view_count, b.view_count);
          if (vDiff !== 0) return vDiff;
          return comparePublishedDate(a.published_at, b.published_at, 'newest');
        })
        .slice(0, 8);
    }
    return latestUploads;
  }, [
    activeGroupIds,
    hub.hero_candidates,
    hubVideoSort,
    latestUploads,
    loadedGroups,
    trendingVelocity,
  ]);

  const hubMoodPool = useMemo<VideoCardItem[]>(() => {
    const seen = new Set<string>();
    const pool: VideoCardItem[] = [];
    const push = (it: VideoCardItem) => {
      const vid = 'video_id' in it && it.video_id ? it.video_id : '';
      if (!vid || seen.has(vid)) return;
      seen.add(vid);
      pool.push(it);
    };
    for (const u of hub.latest_uploads ?? []) push(u);
    for (const u of hub.trending_velocity ?? []) push(u);
    for (const u of hub.hero_candidates ?? []) push(u);
    for (const rail of hub.themed_rails ?? []) {
      for (const u of rail.items ?? []) push(u);
    }
    for (const gid of activeGroupIds) {
      const b = loadedGroups[gid];
      if (!b) continue;
      for (const item of b.liveFeed?.latest_uploads ?? []) push(item);
      for (const v of b.catalog.videos) push(v);
      for (const fc of b.fancams.items) push(fc);
    }
    return pool;
  }, [
    activeGroupIds,
    hub.hero_candidates,
    hub.latest_uploads,
    hub.themed_rails,
    hub.trending_velocity,
    loadedGroups,
  ]);

  const hubShorts = useMemo<VideoCardItem[]>(() => {
    const seen = new Set<string>();
    const out: VideoCardItem[] = [];
    for (const it of hubMoodPool) {
      const vid = 'video_id' in it && it.video_id ? it.video_id : '';
      if (!vid || seen.has(vid) || !isShortVideoItem(it)) continue;
      seen.add(vid);
      out.push(it);
    }
    return out
      .sort((a, b) => {
        const dDiff = comparePublishedDate(
          'published_at' in a ? a.published_at : '',
          'published_at' in b ? b.published_at : '',
          'newest'
        );
        if (dDiff !== 0) return dDiff;
        return compareViewCountDesc(
          'view_count' in a ? a.view_count : null,
          'view_count' in b ? b.view_count : null
        );
      })
      .slice(0, 6);
  }, [hubMoodPool]);

  const featuredPhotos = useMemo<PhotoItem[]>(() => {
    const fromBundles = activeGroupIds.flatMap(
      (gid) => loadedGroups[gid]?.photos.items ?? []
    );
    const pool =
      hub.featured_photos && hub.featured_photos.length > 0
        ? hub.featured_photos
        : fromBundles;

    const seen = new Set<string>();
    return [...pool]
      .filter((p) => {
        if (seen.has(p.photo_id)) return false;
        seen.add(p.photo_id);
        return true;
      })
      .sort((a, b) => (b.date_label || '').localeCompare(a.date_label || ''))
      .slice(0, 8);
  }, [activeGroupIds, hub.featured_photos, loadedGroups]);

  const memberStripItems = useMemo(() => {
    const targetGroups =
      memberGroupFilter === 'all' ? activeGroupIds : [memberGroupFilter];
    return targetGroups.flatMap((gid) => {
      const meta = groups.find((g) => g.group_id === gid);
      const groupLabel = meta?.short_title ?? GROUP_FALLBACK_META[gid].shortTitle;
      return (meta?.members ?? []).map((member) => ({
        groupId: gid,
        groupLabel,
        member,
      }));
    });
  }, [activeGroupIds, groups, memberGroupFilter]);

  const totalMemberCount = useMemo(
    () =>
      activeGroupIds.reduce((acc, gid) => {
        const meta = groups.find((g) => g.group_id === gid);
        return acc + (meta?.members.length ?? 0);
      }, 0),
    [activeGroupIds, groups]
  );

  return (
    <main data-testid="artist-hub" className="max-w-[1320px] mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-14 min-w-0">
      {/* Bias Quick-Jump Strip */}
      {renderBiasStrip ? (
        renderBiasStrip()
      ) : resolvedBiases.length > 0 ? (
        <section data-testid="hub-bias-strip" className="space-y-4">
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="ed-display text-[20px] sm:text-[22px] font-bold text-[#F5F5F2]">
              최애 바로가기
            </h2>
            <span className="text-[12px] text-[#767680] tabular-nums">
              {resolvedBiases.length}명 지정됨
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {resolvedBiases.map((bias) => {
              const bundle = loadedGroups[bias.groupId];
              const groupMeta = groups.find((g) => g.group_id === bias.groupId);
              const metaMember = groupMeta?.members.find(
                (m) => m.member_id === bias.memberId
              );
              const refSet = new Set(
                [bias.memberId, bias.nameKo, bias.nameEn]
                  .map((s) => s.trim().toLowerCase())
                  .filter(Boolean)
              );
              const latestFancam = bundle?.fancams.items
                .filter((fc) => refSet.has((fc.member_id ?? '').trim().toLowerCase()))
                .sort((a, b) =>
                  (b.published_at || '').localeCompare(a.published_at || '')
                )[0];
              const galleryCounts =
                loadedPhotoGalleries[bias.groupId]?.counts_by_member_real;
              const previewRealCount = bundle
                ? mergeGroupPhotoGallery(
                    bundle.photosPreview ?? null,
                    bundle.photos
                  ).filter(
                    (p) =>
                      isRealPhotograph(p) &&
                      p.member_ids.some((id) => refSet.has(id.trim().toLowerCase()))
                  ).length
                : 0;
              const photoCount =
                (typeof metaMember?.real_photo_count === 'number' &&
                metaMember.real_photo_count > 0
                  ? metaMember.real_photo_count
                  : undefined) ??
                (typeof galleryCounts?.[bias.memberId] === 'number'
                  ? galleryCounts[bias.memberId]
                  : undefined) ??
                previewRealCount;

              return (
                <article
                  key={`${bias.groupId}:${bias.memberId}`}
                  data-testid={`hub-bias-card-${bias.groupId}-${bias.memberId}`}
                  className="bg-[#131316] rounded-xl p-3.5 flex items-center gap-4"
                >
                  <button
                    type="button"
                    onClick={() => onNavigateMember(bias.groupId, bias.memberId)}
                    className="w-16 h-20 rounded-lg overflow-hidden bg-[#1A1A1E] shrink-0 cursor-pointer"
                  >
                    <MemberPortraitImg
                      groupId={bias.groupId}
                      member={{
                        member_id: bias.memberId,
                        name_ko: bias.nameKo,
                        birth_year: metaMember?.birth_year ?? 2004,
                        portrait_path: bias.portraitPath,
                      }}
                      activeConceptSet={resolveActiveConceptSet(bundle?.conceptSets)}
                      className="w-full h-full object-cover object-top"
                    />
                  </button>

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onNavigateMember(bias.groupId, bias.memberId)}
                        className="text-left min-w-0 cursor-pointer group"
                      >
                        <p className="text-[11.5px] text-[#767680]">
                          {bias.groupShortTitle}
                          {bias.positionKo ? ` · ${bias.positionKo}` : ''}
                        </p>
                        <p className="text-[16px] font-bold text-[#F5F5F2] group-hover:text-white truncate">
                          {bias.nameKo}{' '}
                          <span className="text-[12px] font-normal text-[#767680]">
                            {bias.nameEn}
                          </span>
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => toggleBias(bias.groupId, bias.memberId)}
                        aria-label={`${bias.nameKo} 최애 해제`}
                        data-testid={`hub-bias-unpin-${bias.groupId}-${bias.memberId}`}
                        className="w-7 h-7 rounded-full bg-[#1A1A1E] hover:bg-[#26262C] text-[#F5F5F2] inline-flex items-center justify-center shrink-0 cursor-pointer"
                      >
                        <Heart className="w-3.5 h-3.5 fill-current" />
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => onNavigateMember(bias.groupId, bias.memberId)}
                        className="px-2.5 py-1 rounded-full bg-[#1A1A1E] hover:bg-[#26262C] text-[11.5px] font-medium text-[#F5F5F2] cursor-pointer tabular-nums"
                      >
                        {photoCount > 0 ? `프로필 · 포토 ${photoCount}장` : '멤버 페이지'}
                      </button>
                      {latestFancam && (
                        <a
                          href={buildWatchHttpsUrl(latestFancam.video_id)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1 rounded-full bg-white hover:bg-white/90 text-[#0C0C0E] text-[11.5px] font-semibold inline-flex items-center gap-1"
                        >
                          <Play className="w-3 h-3 fill-current" />
                          <span>최신 직캠</span>
                        </a>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Extensible 4-Group Editorial Stage (KiiiKiii & ILLIT flagship priority + IVE & IZ*ONE) */}
      <section data-testid="dual-artist-stage" className="space-y-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h1 className="ed-display text-[22px] sm:text-[34px] font-bold text-[#F5F5F2] break-words">
              KiiiKiii · ILLIT · IVE · IZ*ONE
            </h1>
            <p className="text-[13.5px] text-[#A4A4AE] mt-1">
              공식 영상, 직캠, 멤버 아카이브, 디스코그래피, 고화질 포토
            </p>
          </div>
          {syncedLabel && (
            <p className="text-[12px] text-[#767680] tabular-nums">
              업데이트: {syncedLabel}
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {activeGroupIds.map((gid) => {
            const meta = groups.find((g) => g.group_id === gid);
            const fallback = GROUP_FALLBACK_META[gid];
            const bundle = loadedGroups[gid];
            const defaultConceptSet = resolveActiveConceptSet(bundle?.conceptSets);
            const latestEra = bundle
              ? resolveLatestEra(bundle.eras, meta?.latest_era_id)
              : undefined;
            const posterStill = resolveGroupPosterStill(gid, hub);
            const heroPhotoUrl = resolveGroupHeroPhotoUrl(
              gid,
              meta,
              bundle,
              defaultConceptSet
            );
            const secondaryHeroUrl = meta?.hero_photo_path
              ? resolveAssetUrl(meta.hero_photo_path)
              : undefined;

            return (
              <article
                key={gid}
                data-testid={`hub-artist-panel-${gid}`}
                className="group bg-[#131316] rounded-2xl overflow-hidden flex flex-col min-w-0"
              >
                <button
                  type="button"
                  onClick={() => onEnterGroup(gid, 'feed')}
                  aria-label={`${meta?.title_ko ?? fallback.titleKo} 페이지 들어가기`}
                  className="relative aspect-[16/10] w-full overflow-hidden bg-[#1A1A1E] cursor-pointer text-left"
                >
                  <HubHeroImage
                    primarySrc={heroPhotoUrl}
                    secondarySrc={secondaryHeroUrl}
                    fallbackStill={posterStill}
                    groupId={gid}
                    alt={meta?.title_ko ?? fallback.titleKo}
                  />
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#131316] via-black/15 to-transparent" />
                </button>

                <div className="p-5 sm:p-6 pt-3.5 flex-1 flex flex-col justify-between gap-5 min-w-0">
                  <div className="space-y-2.5 min-w-0">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-[11.5px] sm:text-[12px] font-medium text-[#767680] tracking-wider uppercase truncate">
                        {fallback.agencyLabel} · {meta?.years_label ?? fallback.yearsLabel}
                      </span>
                      <span className="text-[11.5px] sm:text-[12px] text-[#767680] tabular-nums shrink-0">
                        {meta?.fandom_name.split('(')[0].trim() ?? fallback.fandomName}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-3 min-w-0">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <GroupLogoImg
                          groupId={gid}
                          height={28}
                          className="h-6 sm:h-7 max-w-[132px] w-auto object-contain"
                          alt={meta?.title_en ?? fallback.titleEn}
                        />
                        <h2 className="sr-only">
                          {meta?.title_en ?? fallback.titleEn}
                        </h2>
                      </div>
                      <span className="text-[13.5px] sm:text-[14px] text-[#A4A4AE] truncate">
                        {meta?.title_ko ?? fallback.titleKo}
                      </span>
                    </div>

                    {latestEra ? (
                      <p className="text-[13.5px] font-medium text-[#F5F5F2] truncate">
                        대표 활동 · {latestEra.title_ko} ({formatDateDot(latestEra.release_date)})
                      </p>
                    ) : null}

                    <p className="text-[13.5px] text-[#A4A4AE] leading-relaxed line-clamp-2 break-keep">
                      {sanitizeEditorialCopy(meta?.summary_ko ?? '')}
                    </p>
                  </div>

                  <div className="pt-3 ed-hairline-t flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(meta?.members ?? []).slice(0, 6).map((m) => (
                        <button
                          key={m.member_id}
                          type="button"
                          onClick={() => onNavigateMember(gid, m.member_id)}
                          className="px-2.5 py-1 rounded-full bg-[#1A1A1E] hover:bg-[#26262C] text-[12px] font-medium text-[#F5F5F2] transition-colors cursor-pointer"
                        >
                          {m.name_ko}
                        </button>
                      ))}
                      {(meta?.members.length ?? 0) > 6 && (
                        <button
                          type="button"
                          onClick={() => onEnterGroup(gid, 'members')}
                          className="px-2.5 py-1 rounded-full bg-[#1A1A1E] hover:bg-[#26262C] text-[12px] text-[#A4A4AE] cursor-pointer tabular-nums"
                        >
                          +{(meta?.members.length ?? 0) - 6}명
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => onEnterGroup(gid, 'feed')}
                      data-testid={`enter-group-${gid}`}
                      className="min-h-[38px] px-4 rounded-full bg-white hover:bg-white/90 text-[#0C0C0E] text-[13px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                    >
                      <span>들어가기</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Filterable 28-Member Editorial Strip */}
      <section data-testid="hub-member-strip" className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="ed-display text-[20px] sm:text-[22px] font-bold text-[#F5F5F2]">
            멤버 아카이브
          </h2>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
            <button
              type="button"
              onClick={() => setMemberGroupFilter('all')}
              data-testid="hub-member-filter-all"
              className={`px-3 py-1 rounded-full text-[12px] font-medium whitespace-nowrap cursor-pointer tabular-nums transition-colors ${
                memberGroupFilter === 'all'
                  ? 'bg-white text-[#0C0C0E]'
                  : 'bg-[#131316] text-[#A4A4AE] hover:text-[#F5F5F2]'
              }`}
            >
              전체 ({totalMemberCount})
            </button>
            {activeGroupIds.map((gid) => {
              const meta = groups.find((g) => g.group_id === gid);
              const label = meta?.title_en ?? GROUP_FALLBACK_META[gid].titleEn;
              const count = meta?.members.length ?? 0;
              return (
                <button
                  key={gid}
                  type="button"
                  onClick={() => setMemberGroupFilter(gid)}
                  data-testid={`hub-member-filter-${gid}`}
                  className={`px-3 py-1 rounded-full text-[12px] font-medium whitespace-nowrap cursor-pointer tabular-nums transition-colors ${
                    memberGroupFilter === gid
                      ? 'bg-white text-[#0C0C0E]'
                      : 'bg-[#131316] text-[#A4A4AE] hover:text-[#F5F5F2]'
                  }`}
                >
                  {label} ({count})
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex sm:grid sm:grid-cols-5 lg:grid-cols-7 gap-3.5 overflow-x-auto sm:overflow-visible no-scrollbar pb-2 sm:pb-0 snap-x sm:snap-none">
          {memberStripItems.map(({ groupId, groupLabel, member }) => {
            const groupConceptSet = resolveActiveConceptSet(
              loadedGroups[groupId]?.conceptSets
            );
            return (
              <button
                key={`${groupId}-${member.member_id}`}
                type="button"
                onClick={() => onNavigateMember(groupId, member.member_id)}
                data-testid={`hub-member-${groupId}-${member.member_id}`}
                className="group w-[112px] sm:w-auto shrink-0 snap-start text-left cursor-pointer focus:outline-none"
              >
                <div className="aspect-[4/5] rounded-lg overflow-hidden bg-[#131316]">
                  <MemberPortraitImg
                    groupId={groupId}
                    member={member}
                    activeConceptSet={groupConceptSet}
                    className="w-full h-full object-cover object-top group-hover:scale-[1.04] transition-transform duration-300"
                  />
                </div>
                <p className="mt-2 text-[13px] font-semibold text-[#F5F5F2] group-hover:text-white truncate">
                  {member.name_ko}
                </p>
                <p className="text-[11px] text-[#767680] truncate">{groupLabel}</p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Cross-Artist Sortable Videos (최신순 · 인기순 · 급상승) */}
      {hubMainVideos.length > 0 && (
        <section data-testid="hub-latest-uploads" className="space-y-4 min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div>
              <h2 className="ed-display text-[20px] sm:text-[22px] font-bold text-[#F5F5F2]">
                {hubVideoSort === 'popular'
                  ? '인기 영상'
                  : hubVideoSort === 'trending'
                    ? '급상승 영상'
                    : '최신 업로드'}
              </h2>
              {syncedLabel && (
                <p className="text-[12px] text-[#767680] mt-0.5 tabular-nums">
                  업데이트: {syncedLabel}
                </p>
              )}
            </div>
            <SortPillGroup
              options={HUB_VIDEO_SORT_OPTIONS}
              value={hubVideoSort}
              onChange={setHubVideoSort}
              ariaLabel="허브 영상 정렬"
              testIdPrefix="hub-video-sort"
            />
          </div>

          <div
            data-testid="hub-latest-grid"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-5 gap-y-7"
          >
            {hubMainVideos.slice(0, 8).map((item) => (
              <VideoCard
                key={`hub-${hubVideoSort}-${item.group_id}-${item.video_id}`}
                item={item}
                groups={groups}
                showGroupName
              />
            ))}
          </div>
        </section>
      )}

      {/* 2-Tap Mood/Situation Quick Pick & Non-Repeating Shuffle */}
      {hubMoodPool.length > 0 && (
        <QuickMoodPickBar
          items={hubMoodPool}
          groups={groups}
          showGroupName
          scopeKey="hub"
        />
      )}

      {/* Dedicated 9:16 Vertical Shorts Rail (kept separate from 16:9 grids) */}
      {hubShorts.length > 0 && (
        <section data-testid="hub-shorts-section" className="space-y-4">
          <div className="flex items-baseline justify-between gap-4">
            <div>
              <h2 className="ed-display text-[20px] sm:text-[22px] font-bold text-[#F5F5F2]">
                쇼츠 · 챌린지
              </h2>
              <p className="text-[12.5px] text-[#767680] mt-0.5">
                세로 9:16 포맷 · 클릭 시 YouTube 앱 바로 재생
              </p>
            </div>
          </div>

          <ShortsVerticalRail
            items={hubShorts}
            groups={groups}
            showGroupName
            testId="hub-shorts-rail"
          />
        </section>
      )}

      {/* Curated Themed Rails from Hub Index (horizontal 16:9 videos only) */}
      {(hub.themed_rails ?? [])
        .map((rail) => ({
          ...rail,
          horizontalItems: (rail.items ?? []).filter((u) => !isShortVideoItem(u)),
        }))
        .filter((rail) => rail.horizontalItems.length > 0)
        .slice(0, 2)
        .map((rail) => (
          <section
            key={rail.rail_id}
            data-testid={`hub-themed-rail-${rail.rail_id}`}
            className="space-y-4"
          >
            <div>
              <h2 className="ed-display text-[20px] sm:text-[22px] font-bold text-[#F5F5F2]">
                {sanitizeEditorialCopy(rail.title_ko)}
              </h2>
              {rail.subtitle_ko && (
                <p className="text-[12.5px] text-[#767680] mt-0.5">
                  {sanitizeEditorialCopy(rail.subtitle_ko)}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-5 gap-y-7">
              {rail.horizontalItems.slice(0, 4).map((item) => (
                <VideoCard
                  key={`rail-${rail.rail_id}-${item.group_id}-${item.video_id}`}
                  item={item}
                  groups={groups}
                  showGroupName
                />
              ))}
            </div>
          </section>
        ))}

      {/* Photo Archive Highlights */}
      {featuredPhotos.length > 0 && (
        <section data-testid="hub-photo-highlights" className="space-y-4 pt-4 ed-hairline-t">
          <div className="flex flex-wrap items-baseline justify-between gap-4">
            <h2 className="ed-display text-[20px] sm:text-[22px] font-bold text-[#F5F5F2]">
              포토 아카이브
            </h2>
            <div className="flex flex-wrap items-center gap-3 text-[12.5px]">
              {activeGroupIds.map((gid) => {
                const meta = groups.find((g) => g.group_id === gid);
                const label = meta?.short_title ?? GROUP_FALLBACK_META[gid].shortTitle;
                return (
                  <button
                    key={gid}
                    type="button"
                    onClick={() => onEnterGroup(gid, 'photos')}
                    className="text-[#A4A4AE] hover:text-white cursor-pointer"
                  >
                    {label} 포토
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {featuredPhotos.map((photo, idx) => (
              <button
                key={photo.photo_id}
                type="button"
                onClick={() => onOpenPhoto(featuredPhotos, idx)}
                className="group text-left cursor-pointer"
              >
                <div className="aspect-[4/5] rounded-lg overflow-hidden bg-[#131316]">
                  <ResilientPhotoImg
                    primaryUrl={photo.thumb_src || photo.src}
                    secondaryUrl={photo.src}
                    alt={photo.title_ko}
                    groupId={photo.group_id}
                    className="w-full h-full object-cover object-top group-hover:scale-[1.03] transition-transform duration-300"
                  />
                </div>
                <p className="mt-2 text-[13px] font-medium text-[#F5F5F2] truncate">
                  {photo.title_ko}
                </p>
                <p className="text-[11.5px] text-[#767680] tabular-nums">
                  {GROUP_FALLBACK_META[photo.group_id]?.shortTitle ?? photo.group_id} ·{' '}
                  {photo.date_label}
                </p>
              </button>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}

function HubHeroImage({
  primarySrc,
  secondarySrc,
  fallbackStill,
  groupId,
  alt,
}: {
  primarySrc: string;
  secondarySrc?: string;
  fallbackStill: ReturnType<typeof resolveGroupPosterStill>;
  groupId: GroupId;
  alt: string;
}) {
  const candidates = useMemo(() => {
    const out: string[] = [];
    if (primarySrc) out.push(primarySrc);
    if (secondarySrc && secondarySrc !== primarySrc) out.push(secondarySrc);
    return out;
  }, [primarySrc, secondarySrc]);

  const [idx, setIdx] = useState(0);

  useEffect(() => {
    setIdx(0);
  }, [primarySrc, secondarySrc]);

  if (idx >= candidates.length && fallbackStill) {
    return (
      <ThumbnailImage
        thumbnailUrl={fallbackStill.thumbnailUrl}
        hqThumbnailUrl={fallbackStill.hqThumbnailUrl}
        videoId={fallbackStill.videoId}
        alt={alt}
        groupId={groupId}
        fillContainer
      />
    );
  }

  const activeSrc = candidates[Math.min(idx, Math.max(0, candidates.length - 1))] ?? primarySrc;

  return (
    <img
      src={activeSrc}
      alt={alt}
      loading="eager"
      onError={() => setIdx((prev) => prev + 1)}
      className="w-full h-full object-cover object-[50%_20%] group-hover:scale-[1.02] transition-transform duration-500"
    />
  );
}

export default ArtistHub;
