import { useMemo, useState, type ReactNode } from 'react';
import { ArrowRight, Heart, Play } from 'lucide-react';
import type {
  ActiveGroupFilter,
  GroupBundle,
  GroupId,
  GroupMeta,
  GroupRoomTab,
  HubIndex,
  HubVideoUnit,
  PhotoItem,
  SyncMeta,
} from '../types/idol';
import {
  GROUP_FALLBACK_META,
  ORDERED_GROUP_IDS,
  formatDateDot,
  formatKstTimestamp,
  sanitizeEditorialCopy,
} from '../lib/formatters';
import { resolvePinnedBiases, useBiasStore } from '../lib/biasStore';
import {
  resolveAssetUrl,
  resolveGroupHeroPhotoUrl,
  resolveGroupPosterStill,
  resolveLatestEra,
} from '../lib/visualResolver';
import { MemberPortraitImg } from './MemberPortrait';
import { ThumbnailImage } from './ThumbnailImage';
import { VideoCard, type PlayerTarget } from './VideoCard';

export interface ArtistHubProps {
  groups: GroupMeta[];
  hub: HubIndex;
  syncMeta: SyncMeta | null;
  loadedGroups: Partial<Record<GroupId, GroupBundle>>;
  onEnterGroup: (groupId: GroupId, tab?: GroupRoomTab) => void;
  onNavigateMember: (groupId: GroupId, memberId: string) => void;
  onOpenPlayer: (target: PlayerTarget) => void;
  onOpenPhoto: (photos: PhotoItem[], index: number) => void;
  renderBiasStrip?: () => ReactNode;
}

export function ArtistHub({
  groups,
  hub,
  syncMeta,
  loadedGroups,
  onEnterGroup,
  onNavigateMember,
  onOpenPlayer,
  onOpenPhoto,
  renderBiasStrip,
}: ArtistHubProps) {
  const [memberGroupFilter, setMemberGroupFilter] = useState<ActiveGroupFilter>('all');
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
    const fromHub = hub.latest_uploads ?? [];
    if (fromHub.length > 0) return fromHub;

    const merged: HubVideoUnit[] = [];
    const seen = new Set<string>();
    for (const gid of activeGroupIds) {
      const lf = loadedGroups[gid]?.liveFeed;
      for (const item of lf?.latest_uploads ?? []) {
        if (seen.has(item.video_id)) continue;
        seen.add(item.video_id);
        merged.push({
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
    if (merged.length > 0) {
      return merged
        .sort((a, b) => (b.published_at || '').localeCompare(a.published_at || ''))
        .slice(0, 8);
    }
    return (hub.hero_candidates ?? []).slice(0, 8);
  }, [activeGroupIds, hub.hero_candidates, hub.latest_uploads, loadedGroups]);

  const trendingVelocity = useMemo<HubVideoUnit[]>(() => {
    const fromHub = hub.trending_velocity ?? [];
    if (fromHub.length > 0) return fromHub;

    const merged: HubVideoUnit[] = [];
    const seen = new Set<string>();
    for (const gid of activeGroupIds) {
      const lf = loadedGroups[gid]?.liveFeed;
      for (const item of lf?.trending_velocity ?? []) {
        if (seen.has(item.video_id)) continue;
        seen.add(item.video_id);
        merged.push({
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
    return merged
      .sort((a, b) => (b.views_per_day ?? 0) - (a.views_per_day ?? 0))
      .slice(0, 8);
  }, [activeGroupIds, hub.trending_velocity, loadedGroups]);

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
    <main data-testid="artist-hub" className="max-w-[1320px] mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-14">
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
              const photoCount =
                bundle?.photos.items.filter((p) =>
                  p.member_ids.some((id) => refSet.has(id.trim().toLowerCase()))
                ).length ?? 0;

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
                        <button
                          type="button"
                          onClick={() =>
                            onOpenPlayer({
                              groupId: bias.groupId,
                              videoId: latestFancam.video_id,
                              previewTitle: latestFancam.title_ko,
                              autoplay: true,
                            })
                          }
                          className="px-2.5 py-1 rounded-full bg-white hover:bg-white/90 text-[#0C0C0E] text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Play className="w-3 h-3 fill-current" />
                          <span>최신 직캠</span>
                        </button>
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
            <h1 className="ed-display text-[26px] sm:text-[34px] font-bold text-[#F5F5F2]">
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
            const latestEra = bundle
              ? resolveLatestEra(bundle.eras, meta?.latest_era_id)
              : undefined;
            const posterStill = resolveGroupPosterStill(gid, hub);
            const heroPhotoUrl = resolveGroupHeroPhotoUrl(gid, meta, bundle);

            return (
              <article
                key={gid}
                data-testid={`hub-artist-panel-${gid}`}
                className="group bg-[#131316] rounded-2xl overflow-hidden flex flex-col"
              >
                <button
                  type="button"
                  onClick={() => onEnterGroup(gid, 'feed')}
                  className="relative aspect-[16/10] w-full overflow-hidden bg-[#1A1A1E] cursor-pointer text-left"
                >
                  <HubHeroImage
                    primarySrc={heroPhotoUrl}
                    fallbackStill={posterStill}
                    groupId={gid}
                    alt={meta?.title_ko ?? fallback.titleKo}
                  />
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#131316] via-black/20 to-transparent" />
                </button>

                <div className="p-5 sm:p-6 pt-3 flex-1 flex flex-col justify-between gap-5">
                  <div className="space-y-2.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-[12px] font-medium text-[#767680] tracking-wider uppercase">
                        {fallback.agencyLabel} · {meta?.years_label ?? fallback.yearsLabel}
                      </span>
                      <span className="text-[12px] text-[#767680] tabular-nums">
                        {meta?.fandom_name.split('(')[0].trim() ?? fallback.fandomName}
                      </span>
                    </div>

                    <div className="flex items-baseline justify-between gap-3">
                      <h2 className="ed-display text-[24px] sm:text-[28px] font-bold text-[#F5F5F2]">
                        {meta?.title_en ?? fallback.titleEn}
                      </h2>
                      <span className="text-[14px] text-[#A4A4AE]">
                        {meta?.title_ko ?? fallback.titleKo}
                      </span>
                    </div>

                    {latestEra ? (
                      <p className="text-[13.5px] font-medium text-[#F5F5F2]">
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
          {memberStripItems.map(({ groupId, groupLabel, member }) => (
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
                  className="w-full h-full object-cover object-top group-hover:scale-[1.04] transition-transform duration-300"
                />
              </div>
              <p className="mt-2 text-[13px] font-semibold text-[#F5F5F2] group-hover:text-white truncate">
                {member.name_ko}
              </p>
              <p className="text-[11px] text-[#767680] truncate">{groupLabel}</p>
            </button>
          ))}
        </div>
      </section>

      {/* Cross-Artist Latest Uploads */}
      {latestUploads.length > 0 && (
        <section data-testid="hub-latest-uploads" className="space-y-4">
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="ed-display text-[20px] sm:text-[22px] font-bold text-[#F5F5F2]">
              최신 업로드
            </h2>
            {syncedLabel && (
              <span className="text-[12px] text-[#767680] tabular-nums">
                업데이트: {syncedLabel}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-5 gap-y-7">
            {latestUploads.slice(0, 8).map((item) => (
              <VideoCard
                key={`hub-latest-${item.group_id}-${item.video_id}`}
                item={item}
                groups={groups}
                onOpenPlayer={onOpenPlayer}
                showGroupName
              />
            ))}
          </div>
        </section>
      )}

      {/* Cross-Artist Real Velocity Trending */}
      {trendingVelocity.length > 0 && (
        <section data-testid="hub-trending-velocity" className="space-y-4">
          <div className="flex items-baseline justify-between gap-4">
            <div>
              <h2 className="ed-display text-[20px] sm:text-[22px] font-bold text-[#F5F5F2]">
                실시간 급상승
              </h2>
              <p className="text-[12px] text-[#767680] mt-0.5">
                최근 업로드 기준 일일 조회 속도 상위 영상
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-5 gap-y-7">
            {trendingVelocity.slice(0, 4).map((item) => (
              <VideoCard
                key={`hub-trend-${item.group_id}-${item.video_id}`}
                item={item}
                groups={groups}
                onOpenPlayer={onOpenPlayer}
                showGroupName
              />
            ))}
          </div>
        </section>
      )}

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
                  <img
                    src={resolveAssetUrl(photo.thumb_src || photo.src)}
                    alt={photo.title_ko}
                    loading="lazy"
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
  fallbackStill,
  groupId,
  alt,
}: {
  primarySrc: string;
  fallbackStill: ReturnType<typeof resolveGroupPosterStill>;
  groupId: GroupId;
  alt: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed && fallbackStill) {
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

  return (
    <img
      src={primarySrc}
      alt={alt}
      loading="eager"
      onError={() => setFailed(true)}
      className="w-full h-full object-cover object-center group-hover:scale-[1.02] transition-transform duration-500"
    />
  );
}

export default ArtistHub;
