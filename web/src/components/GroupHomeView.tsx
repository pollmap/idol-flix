import { useMemo } from 'react';
import { ArrowRight, Info, ListVideo, Play } from 'lucide-react';
import type {
  GroupArchive,
  GroupBundle,
  GroupId,
  GroupMeta,
  GroupRoomTab,
  HubIndex,
  IdolVideo,
  RelationshipCatalog,
  VideoCategory,
  YouTubeLinkPlan,
  YouTubeUrlMode,
} from '../types/idol';
import {
  GENERATION_META,
  GROUP_FALLBACK_META,
  resolveAgencyMeta,
  resolveGroupShortTitle,
  sanitizeAccentHex,
  sanitizeArchivalCopy,
  sanitizeRelationCopy,
} from '../lib/formatters';
import { computeRelatedGroupBridges } from '../lib/recommendationEngine';
import { resolveMemberPortraitStill } from '../lib/visualResolver';
import { buildSeriesLinkPlan, buildWatchUrl } from '../lib/youtubeLink';
import { GroupLogoImg } from './BrandAssets';
import { ContentRail } from './ContentRail';
import { MemberPortraitImg } from './MemberPortrait';
import { ThumbnailImage } from './ThumbnailImage';
import { Top10Rail } from './Top10Rail';
import { normalizeArchiveVideo } from './VideoCard';
import type { DetailTarget } from './DetailModal';

export interface GroupHomeViewProps {
  groupId: GroupId;
  groupMeta: GroupMeta;
  bundle: GroupBundle;
  archive: GroupArchive | null;
  groups: GroupMeta[];
  hub: HubIndex;
  relationships: RelationshipCatalog;
  urlMode: YouTubeUrlMode;
  onOpenDetail: (target: DetailTarget) => void;
  onOpenQueueSheet: (plan: YouTubeLinkPlan, title: string) => void;
  onSwitchTab: (tab: GroupRoomTab) => void;
  onFocusMemberInNetwork: (memberId: string) => void;
  onOpenTimelineCategory: (category: VideoCategory | '', eraId?: string) => void;
  onEnterPartnerGroup: (partnerGroupId: GroupId) => void;
}

const SHELF_LIMIT = 18;

export function GroupHomeView({
  groupId,
  groupMeta,
  bundle,
  archive,
  groups,
  hub,
  relationships,
  urlMode,
  onOpenDetail,
  onOpenQueueSheet,
  onSwitchTab,
  onFocusMemberInNetwork,
  onOpenTimelineCategory,
  onEnterPartnerGroup,
}: GroupHomeViewProps) {
  const fb = GROUP_FALLBACK_META[groupId];
  const accent = groupMeta.accent_color || fb.accentColor;
  const genMeta = GENERATION_META[groupMeta.generation] ?? GENERATION_META['4th'];
  const agencyMeta = resolveAgencyMeta(groupMeta.agency_id, relationships);

  const videoMap = useMemo(
    () => new Map(bundle.catalog.videos.map((v) => [v.video_id, v])),
    [bundle.catalog.videos]
  );

  // Canonical gateway MV
  const gatewayVideo: IdolVideo | null = useMemo(() => {
    const firstStepId = bundle.roadmap.steps[0]?.recommended_video_ids[0];
    if (firstStepId && videoMap.has(firstStepId)) {
      return videoMap.get(firstStepId)!;
    }
    return (
      bundle.catalog.videos.find((v) => v.category === 'mv_concept' && v.is_recommended_entry) ??
      bundle.catalog.videos.find((v) => v.category === 'mv_concept') ??
      bundle.catalog.videos[0] ??
      null
    );
  }, [bundle.catalog.videos, bundle.roadmap.steps, videoMap]);

  const flagshipSeries = bundle.catalog.self_variety_series[0] ?? null;

  const flagshipSeriesPlan = useMemo(() => {
    if (!flagshipSeries) return null;
    return buildSeriesLinkPlan(flagshipSeries, bundle.catalog.videos, urlMode);
  }, [bundle.catalog.videos, flagshipSeries, urlMode]);

  // Merge catalog.videos + archive.items, deduplicated by video_id (preferring curated catalog)
  const { mvShelf, varietyShelf, stageLiveShelf, shortsShelf, behindShelf } = useMemo(() => {
    const viewCountById = new Map<string, number>();
    const mergedMap = new Map<string, IdolVideo>();

    for (const v of bundle.catalog.videos) {
      mergedMap.set(v.video_id, v);
    }

    if (archive && archive.group_id === groupId) {
      for (const item of archive.items) {
        if (typeof item.view_count === 'number' && Number.isFinite(item.view_count)) {
          viewCountById.set(item.video_id, item.view_count);
        }
        if (!mergedMap.has(item.video_id)) {
          mergedMap.set(item.video_id, normalizeArchiveVideo(item));
        }
      }
    }

    const allVideos = Array.from(mergedMap.values());
    const compareVideos = (a: IdolVideo, b: IdolVideo): number => {
      if (a.is_recommended_entry !== b.is_recommended_entry) {
        return a.is_recommended_entry ? -1 : 1;
      }
      const va = viewCountById.get(a.video_id) ?? 0;
      const vb = viewCountById.get(b.video_id) ?? 0;
      if (va !== vb) return vb - va;
      return (b.published_at || '').localeCompare(a.published_at || '');
    };

    const mv = allVideos.filter((v) => v.category === 'mv_concept').sort(compareVideos).slice(0, SHELF_LIMIT);

    // Variety shelf: prioritize flagshipSeries EP.1..N first, then self_variety, then guest/meme if needed
    const seriesOrdered: IdolVideo[] = [];
    const seenVariety = new Set<string>();
    if (flagshipSeries) {
      for (const epId of flagshipSeries.episode_video_ids) {
        const found = mergedMap.get(epId);
        if (found && !seenVariety.has(found.video_id)) {
          seriesOrdered.push(found);
          seenVariety.add(found.video_id);
        }
      }
    }
    const restSelf = allVideos
      .filter((v) => v.category === 'self_variety' && !seenVariety.has(v.video_id))
      .sort(compareVideos);
    for (const v of restSelf) {
      seriesOrdered.push(v);
      seenVariety.add(v.video_id);
    }
    if (seriesOrdered.length < SHELF_LIMIT) {
      const extraVariety = allVideos
        .filter(
          (v) =>
            (v.category === 'guest_variety' || v.category === 'meme_viral') &&
            !seenVariety.has(v.video_id)
        )
        .sort(compareVideos);
      for (const v of extraVariety) {
        if (seriesOrdered.length >= SHELF_LIMIT) break;
        seriesOrdered.push(v);
        seenVariety.add(v.video_id);
      }
    }
    const variety = seriesOrdered.slice(0, SHELF_LIMIT);

    const stageLive = allVideos
      .filter((v) => v.category === 'stage_perf' || v.category === 'live_vocal')
      .sort(compareVideos)
      .slice(0, SHELF_LIMIT);

    const shorts = allVideos
      .filter((v) => v.category === 'shorts_challenge')
      .sort(compareVideos)
      .slice(0, SHELF_LIMIT);

    const behind = allVideos
      .filter((v) => v.category === 'behind_live')
      .sort(compareVideos)
      .slice(0, SHELF_LIMIT);

    return {
      mvShelf: mv,
      varietyShelf: variety,
      stageLiveShelf: stageLive,
      shortsShelf: shorts,
      behindShelf: behind,
    };
  }, [archive, bundle.catalog.videos, flagshipSeries, groupId]);

  const varietyShelfTitle =
    groupId === 'kiiikiii'
      ? '키키팡팡'
      : groupId === 'illit'
        ? 'SUPER ILLIT'
        : (flagshipSeries?.title_ko ?? '자체 콘텐츠');

  // Real photographic member portraits (4:5 HD stills, zero emojis)
  const memberPortraits = useMemo(
    () =>
      groupMeta.members.map((member) => ({
        member,
        still: resolveMemberPortraitStill(member, bundle, archive),
      })),
    [archive, bundle, groupMeta.members]
  );

  const loadedSingleMap = useMemo(
    () => ({ [groupId]: bundle }) as Partial<Record<GroupId, GroupBundle>>,
    [bundle, groupId]
  );

  const relatedBridges = useMemo(
    () => computeRelatedGroupBridges(groupId, relationships, 4),
    [groupId, relationships]
  );

  const gatewayWatchUrl = gatewayVideo ? buildWatchUrl(gatewayVideo.video_id, urlMode) : null;
  const fandomShort = groupMeta.fandom_name.split('(')[0].trim();

  return (
    <div
      data-testid="group-home-view"
      style={{
        backgroundColor: 'var(--group-bg, #0B0B0D)',
        color: 'var(--group-ink, #F5F2EB)',
      }}
      className="pb-20 space-y-12 sm:space-y-14"
    >
      {/* 01. FULL-BLEED HERO */}
      {gatewayVideo && (
        <section
          aria-label={groupMeta.short_title}
          data-testid="hero-billboard"
          style={{ backgroundColor: 'var(--group-bg, #0B0B0D)' }}
          className="relative w-full min-h-[390px] sm:min-h-[490px] lg:min-h-[560px] flex items-end overflow-hidden"
        >
          <div className="absolute inset-0 pointer-events-none">
            <div
              className={
                groupId === 'illit'
                  ? 'w-full h-full brightness-110 contrast-[1.08] saturate-[1.12] [&_img]:!object-[center_26%]'
                  : 'w-full h-full brightness-110 contrast-[1.04]'
              }
            >
              <ThumbnailImage
                thumbnailUrl={gatewayVideo.thumbnail_url}
                hqThumbnailUrl={gatewayVideo.hq_thumbnail_url}
                videoId={gatewayVideo.video_id}
                alt={gatewayVideo.title_ko}
                groupId={groupId}
                category={gatewayVideo.category}
                fillContainer
                testId="hero-billboard-thumbnail"
              />
            </div>
            {/* Bespoke group directional glow & constrained left 45% + bottom 32% legibility scrim */}
            <div
              aria-hidden="true"
              className="absolute inset-0"
              style={{
                backgroundImage:
                  'radial-gradient(circle at 82% 20%, var(--group-glow, rgba(229,9,20,0.18)) 0%, transparent 56%)',
              }}
            />
            <div
              aria-hidden="true"
              className="absolute inset-0"
              style={{
                backgroundImage:
                  'linear-gradient(90deg, var(--group-bg, #0B0B0D) 0%, color-mix(in srgb, var(--group-bg, #0B0B0D) 72%, transparent) 22%, transparent 45%)',
              }}
            />
            <div
              aria-hidden="true"
              className="absolute inset-x-0 bottom-0 h-[34%]"
              style={{
                backgroundImage:
                  'linear-gradient(0deg, var(--group-bg, #0B0B0D) 0%, color-mix(in srgb, var(--group-bg, #0B0B0D) 74%, transparent) 46%, transparent 100%)',
              }}
            />
          </div>

          <div className="relative z-10 w-full max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 pt-20 pb-8 sm:pb-12">
            <div className="max-w-[560px] space-y-4">
              <div className="h-10 sm:h-12 flex items-center">
                <GroupLogoImg
                  groupId={groupId}
                  height={44}
                  className="max-h-10 sm:max-h-12 w-auto max-w-[220px] object-contain drop-shadow-[0_2px_14px_rgba(0,0,0,0.95)]"
                />
              </div>

              <div className="space-y-2">
                <p className="text-[12.5px] sm:text-[13.5px] font-semibold text-[#D6DAE4] tabular-nums drop-shadow-[0_1px_6px_rgba(0,0,0,0.9)]">
                  {agencyMeta.short_title} · {genMeta.shortKo} · {groupMeta.debut_date.slice(0, 4)} · {fandomShort} · {groupMeta.members.length}인
                </p>
                <h1
                  data-testid="hero-title"
                  className="text-[24px] sm:text-[34px] lg:text-[40px] font-black text-white leading-[1.15] tracking-tight break-keep drop-shadow-[0_2px_12px_rgba(0,0,0,0.95)]"
                >
                  {gatewayVideo.title_ko}
                </h1>
                <p className="text-[14px] sm:text-[15px] text-white/90 leading-relaxed line-clamp-2 break-keep drop-shadow-[0_1px_8px_rgba(0,0,0,0.9)]">
                  {sanitizeArchivalCopy(groupMeta.summary_ko)}
                </p>
              </div>

              <div className="pt-1 flex flex-wrap items-center gap-2.5">
                {gatewayWatchUrl && (
                  <a
                    href={gatewayWatchUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="hero-launch-link"
                    style={{
                      backgroundColor: 'var(--group-btn-bg, #FFFFFF)',
                      color: 'var(--group-btn-ink, #0A0A0B)',
                    }}
                    className="min-h-[44px] px-5 sm:px-6 rounded-full hover:brightness-110 text-[13.5px] sm:text-[14.5px] font-black inline-flex items-center gap-2 transition-all shadow-lg whitespace-nowrap"
                  >
                    <Play className="w-4 h-4 fill-current shrink-0" />
                    <span>재생</span>
                  </a>
                )}

                <button
                  type="button"
                  data-testid="hero-detail-btn"
                  onClick={() =>
                    onOpenDetail({
                      groupId,
                      videoId: gatewayVideo.video_id,
                      previewTitle: gatewayVideo.title_ko,
                    })
                  }
                  style={{ borderColor: 'var(--group-border, rgba(255,255,255,0.2))' }}
                  className="min-h-[44px] px-4 sm:px-5 rounded-full bg-black/45 hover:bg-black/65 border backdrop-blur-md text-white text-[13.5px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Info className="w-4 h-4 shrink-0" />
                  <span>상세 정보</span>
                </button>

                {flagshipSeries &&
                  (flagshipSeriesPlan && flagshipSeriesPlan.isAvailable ? (
                    <button
                      type="button"
                      data-testid="hero-series-btn"
                      onClick={() =>
                        onOpenQueueSheet(flagshipSeriesPlan, flagshipSeries.title_ko)
                      }
                      style={{
                        backgroundColor: 'var(--group-pill-bg, rgba(255,255,255,0.1))',
                        borderColor: 'var(--group-border, rgba(255,255,255,0.16))',
                      }}
                      className="min-h-[44px] px-4 rounded-full border backdrop-blur-md text-white text-[13px] font-bold inline-flex items-center gap-1.5 hover:brightness-110 transition-all cursor-pointer whitespace-nowrap"
                    >
                      <ListVideo className="w-4 h-4 shrink-0" />
                      <span>{flagshipSeries.title_ko}</span>
                    </button>
                  ) : (
                    <a
                      href={buildWatchUrl(flagshipSeries.starter_video_id, urlMode)}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="hero-series-btn"
                      style={{
                        backgroundColor: 'var(--group-pill-bg, rgba(255,255,255,0.1))',
                        borderColor: 'var(--group-border, rgba(255,255,255,0.16))',
                      }}
                      className="min-h-[44px] px-4 rounded-full border backdrop-blur-md text-white text-[13px] font-bold inline-flex items-center gap-1.5 hover:brightness-110 transition-all whitespace-nowrap"
                    >
                      <ListVideo className="w-4 h-4 shrink-0" />
                      <span>{flagshipSeries.title_ko}</span>
                    </a>
                  ))}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 02. MEMBER PORTRAIT STRIP (4:5 HD Stills, Zero Emojis) */}
      <section
        data-testid="group-member-portraits"
        className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 space-y-5"
      >
        <div
          style={{ borderBottomColor: 'var(--group-border, rgba(255,255,255,0.08))' }}
          className="flex items-baseline justify-between gap-2 pb-3 border-b"
        >
          <h2 className="text-[19px] sm:text-[22px] font-black text-white tracking-tight">
            멤버
          </h2>
          <button
            type="button"
            onClick={() => onSwitchTab('network')}
            className="text-[12.5px] font-semibold text-[#B8BCC8] hover:text-white inline-flex items-center gap-1 cursor-pointer shrink-0"
          >
            <span>멤버 · 케미 ›</span>
          </button>
        </div>

        <div className="flex overflow-x-auto gap-3 pb-2 snap-x snap-mandatory no-scrollbar md:grid md:grid-cols-5 md:gap-4 md:overflow-visible md:pb-0">
          {memberPortraits.map(({ member, still }) => (
            <button
              key={member.member_id}
              type="button"
              data-testid={`home-member-chip-${member.member_id}`}
              onClick={() => onFocusMemberInNetwork(member.member_id)}
              className="group text-left space-y-2.5 focus:outline-none cursor-pointer w-[42vw] max-w-[164px] shrink-0 snap-start md:w-auto md:max-w-none"
            >
              <div
                style={{
                  backgroundColor: 'var(--group-surface, #141418)',
                  borderColor: 'var(--group-border, rgba(255,255,255,0.10))',
                  borderRadius: 'var(--group-radius, 10px)',
                }}
                className="relative aspect-[4/5] overflow-hidden border"
              >
                <MemberPortraitImg
                  groupId={groupId}
                  member={member}
                  fallbackStill={still}
                  alt={`${member.name_ko} 프로필 사진`}
                  className="w-full h-full object-cover object-top transition-transform duration-500 group-hover:scale-[1.04]"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/75 to-transparent"
                />
                <span
                  aria-hidden="true"
                  className="absolute bottom-0 inset-x-0 h-[2.5px]"
                  style={{ backgroundColor: sanitizeAccentHex(member.representative_color || accent) }}
                />
              </div>

              <div className="space-y-0.5 px-0.5">
                <div className="flex items-baseline justify-between gap-1.5">
                  <span className="text-[15.5px] font-extrabold text-white">
                    {member.name_ko}
                  </span>
                  <span className="text-[11.5px] text-[#868A96] tabular-nums">
                    {member.birth_year}
                  </span>
                </div>
                <p className="text-[12px] text-[#9A9EA8] truncate">{member.position_ko}</p>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* 03. SINGLE-GROUP BALANCED TOP 10 */}
      <Top10Rail
        title={`${groupMeta.short_title} 인기 TOP 10`}
        hub={hub}
        relationships={relationships}
        activeGroup={groupId}
        activeAgency={groupMeta.agency_id}
        loadedGroups={loadedSingleMap}
        groupArchive={archive}
        groups={groups}
        urlMode={urlMode}
        onOpenDetail={onOpenDetail}
        onOpenQueueSheet={onOpenQueueSheet}
        hideGroupBadge
      />

      {/* 04. CONTENT SHELVES */}
      <div className="space-y-10 sm:space-y-12">
        <ContentRail
          testId="shelf-mv"
          title="대표곡 · MV"
          items={mvShelf}
          groups={groups}
          urlMode={urlMode}
          onOpenDetail={onOpenDetail}
          onOpenQueueSheet={onOpenQueueSheet}
          onSeeAll={() => onOpenTimelineCategory('mv_concept')}
          hideGroupBadge
          hideCategoryBadge
        />

        <ContentRail
          testId="shelf-variety"
          title={varietyShelfTitle}
          items={varietyShelf}
          groups={groups}
          urlMode={urlMode}
          onOpenDetail={onOpenDetail}
          onOpenQueueSheet={onOpenQueueSheet}
          onSeeAll={() => onOpenTimelineCategory('self_variety')}
          hideGroupBadge
          hideCategoryBadge
        />

        <ContentRail
          testId="shelf-stage-live"
          title="무대 · 라이브"
          items={stageLiveShelf}
          groups={groups}
          urlMode={urlMode}
          onOpenDetail={onOpenDetail}
          onOpenQueueSheet={onOpenQueueSheet}
          onSeeAll={() => onOpenTimelineCategory('stage_perf')}
          hideGroupBadge
          hideCategoryBadge
        />

        <ContentRail
          testId="shelf-shorts"
          title="쇼츠 · 챌린지"
          items={shortsShelf}
          groups={groups}
          urlMode={urlMode}
          onOpenDetail={onOpenDetail}
          onOpenQueueSheet={onOpenQueueSheet}
          onSeeAll={() => onOpenTimelineCategory('shorts_challenge')}
          hideGroupBadge
          hideCategoryBadge
        />

        {behindShelf.length >= 3 && (
          <ContentRail
            testId="shelf-behind"
            title="비하인드"
            items={behindShelf}
            groups={groups}
            urlMode={urlMode}
            onOpenDetail={onOpenDetail}
            onOpenQueueSheet={onOpenQueueSheet}
            onSeeAll={() => onOpenTimelineCategory('behind_live')}
            hideGroupBadge
            hideCategoryBadge
          />
        )}
      </div>

      {/* 05. QUIET PARTNER GROUPS */}
      {relatedBridges.length > 0 && (
        <section
          data-testid="group-home-partner-portals"
          style={{ borderTopColor: 'var(--group-border, rgba(255,255,255,0.08))' }}
          className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 pt-8 border-t space-y-4"
        >
          <h2 className="text-[16px] sm:text-[18px] font-extrabold text-white">
            연관 그룹
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {relatedBridges.map((bridge) => {
              const partnerShort = resolveGroupShortTitle(bridge.partnerGroupId, groups);
              return (
                <button
                  key={bridge.relationshipId}
                  type="button"
                  onClick={() => onEnterPartnerGroup(bridge.partnerGroupId)}
                  style={{ borderTopColor: 'var(--group-border, rgba(255,255,255,0.12))' }}
                  className="group text-left pt-3 border-t hover:border-white/45 space-y-1.5 transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[15px] font-extrabold text-white">
                      {partnerShort}
                    </span>
                    <span className="text-[11px] font-semibold text-[#9A9EA8] inline-flex items-center gap-1">
                      <span>{sanitizeRelationCopy(bridge.labelKo)}</span>
                      <ArrowRight className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity" />
                    </span>
                  </div>
                  <p className="text-[12.5px] text-[#8F939E] line-clamp-2 leading-relaxed break-keep">
                    {sanitizeRelationCopy(bridge.titleKo)}
                  </p>
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

export default GroupHomeView;
