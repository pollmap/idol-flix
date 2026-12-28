import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Calendar,
  HeartHandshake,
  ListVideo,
  Network,
  Play,
  Sparkles,
  Users,
} from 'lucide-react';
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
  ORDERED_VIDEO_CATEGORIES,
  RELATIONSHIP_TYPE_META,
  VIDEO_CATEGORY_META,
  resolveAgencyMeta,
  resolveGroupShortTitle,
} from '../lib/formatters';
import { fisherYatesShuffle } from '../lib/randomPicker';
import { computeRelatedGroupBridges } from '../lib/recommendationEngine';
import { buildSeriesLinkPlan, buildWatchUrl } from '../lib/youtubeLink';
import { GroupBadgePill } from './BrandAssets';
import { HeroBillboard } from './HeroBillboard';
import { Top10Rail } from './Top10Rail';
import { ContentRail } from './ContentRail';
import { VideoCard, normalizeArchiveVideo, type CinemaVideoItem } from './VideoCard';
import { GenerationChroniclePanel } from './atlas/GenerationChroniclePanel';
import { GroupDnaRadarPanel } from './atlas/GroupDnaRadarPanel';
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
  const [heroShuffleIdx, setHeroShuffleIdx] = useState(0);

  const sortedEras = useMemo(
    () => [...bundle.eras].sort((a, b) => a.release_date.localeCompare(b.release_date)),
    [bundle.eras]
  );

  // Default era storyboard to the latest era (or first if single)
  const [selectedEraId, setSelectedEraId] = useState<string>(
    () => sortedEras[sortedEras.length - 1]?.era_id ?? ''
  );

  useEffect(() => {
    setHeroShuffleIdx(0);
    setSelectedEraId(sortedEras[sortedEras.length - 1]?.era_id ?? '');
  }, [groupId, sortedEras]);

  const fb = GROUP_FALLBACK_META[groupId];
  const accent = groupMeta.accent_color || fb.accentColor;
  const genMeta = GENERATION_META[groupMeta.generation] ?? GENERATION_META['4th'];
  const agencyMeta = resolveAgencyMeta(groupMeta.agency_id, relationships);

  const heroPool = useMemo(() => {
    const recs = bundle.catalog.videos.filter((v) => v.is_recommended_entry);
    const base = recs.length >= 3 ? recs : bundle.catalog.videos;
    return fisherYatesShuffle(base);
  }, [bundle.catalog.videos]);

  const activeHero = heroPool.length > 0 ? heroPool[heroShuffleIdx % heroPool.length] : null;

  const loadedSingleMap = useMemo(
    () => ({ [groupId]: bundle }) as Partial<Record<GroupId, GroupBundle>>,
    [bundle, groupId]
  );

  const videoMap = useMemo(
    () => new Map(bundle.catalog.videos.map((v) => [v.video_id, v])),
    [bundle.catalog.videos]
  );

  // Selected era story + videos + glossary terms born in that era
  const activeEra = useMemo(
    () => sortedEras.find((e) => e.era_id === selectedEraId) ?? sortedEras[0] ?? null,
    [selectedEraId, sortedEras]
  );

  const activeEraVideos = useMemo(() => {
    if (!activeEra) return [];
    const seen = new Set<string>();
    const out: IdolVideo[] = [];
    for (const vid of activeEra.key_video_ids) {
      const v = videoMap.get(vid);
      if (v && !seen.has(vid)) {
        seen.add(vid);
        out.push(v);
      }
    }
    for (const v of bundle.catalog.videos) {
      if (v.era_id === activeEra.era_id && !seen.has(v.video_id)) {
        seen.add(v.video_id);
        out.push(v);
      }
      if (out.length >= 8) break;
    }
    return out;
  }, [activeEra, bundle.catalog.videos, videoMap]);

  const activeEraGlossary = useMemo(() => {
    if (!activeEra) return [];
    return bundle.glossary.filter((g) => g.era_id === activeEra.era_id).slice(0, 4);
  }, [activeEra, bundle.glossary]);

  // Group-Exclusive Category Rails (curated + enriched with top-viewed archive items per category)
  const categoryRails = useMemo(() => {
    const archiveByCat = new Map<VideoCategory, IdolVideo[]>();
    if (archive && archive.group_id === groupId) {
      const curatedIds = new Set(bundle.catalog.videos.map((v) => v.video_id));
      const sortedArch = [...archive.items]
        .filter((it) => !curatedIds.has(it.video_id))
        .sort((a, b) => (b.view_count ?? 0) - (a.view_count ?? 0));
      for (const it of sortedArch) {
        const cat = it.is_short && it.category !== 'shorts_challenge' ? 'shorts_challenge' : it.category;
        const list = archiveByCat.get(cat) ?? [];
        if (list.length < 10) {
          list.push(normalizeArchiveVideo(it));
          archiveByCat.set(cat, list);
        }
      }
    }

    return ORDERED_VIDEO_CATEGORIES.map((catId) => {
      const curated = bundle.catalog.videos.filter((v) => v.category === catId);
      const extraArch = archiveByCat.get(catId) ?? [];
      const merged: CinemaVideoItem[] = [...curated, ...extraArch].slice(0, 16);
      const totalCatCount =
        (archive?.category_counts?.[catId] ?? 0) > curated.length
          ? archive!.category_counts[catId]
          : curated.length;
      return { catId, items: merged, totalCatCount };
    }).filter((entry) => entry.items.length > 0);
  }, [archive, bundle.catalog.videos, groupId]);

  const relatedBridges = useMemo(
    () => computeRelatedGroupBridges(groupId, relationships, 4),
    [groupId, relationships]
  );

  const archiveTotal = Math.max(
    groupMeta.archive_video_count ?? 0,
    archive?.total_count ?? 0,
    bundle.catalog.videos.length
  );

  return (
    <div data-testid="group-home-view" className="space-y-8 sm:space-y-10 pb-16">
      {/* 1. Group-Exclusive Hero */}
      {activeHero && (
        <HeroBillboard
          item={activeHero}
          groups={groups}
          urlMode={urlMode}
          onOpenDetail={onOpenDetail}
          onOpenQueueSheet={onOpenQueueSheet}
          onShuffleNext={() => setHeroShuffleIdx((n) => n + 1)}
        />
      )}

      {/* 2. Non-Video Identity, Member Chemistry & Fandom Culture Dashboard */}
      <section
        data-testid="group-identity-dashboard"
        className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-10 lg:-mt-4 relative z-20"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left: Members & Chemistry Snapshot */}
          <div className="lg:col-span-7 rounded-[10px] bg-[#181818] border border-white/12 p-4 sm:p-5 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4" style={{ color: accent }} />
                  <h2 className="text-[15.5px] font-black text-[#F5F2EB]">
                    {groupMeta.short_title} 멤버 {groupMeta.members.length}인 &amp; 케미 관계망
                  </h2>
                </div>
                <button
                  type="button"
                  data-testid="home-goto-network-btn"
                  onClick={() => onSwitchTab('network')}
                  className="text-[12px] font-bold text-[#F5C518] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Network className="w-3.5 h-3.5" />
                  <span>관계망 전체 보기</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>

              <p className="text-[12.5px] text-[#B3B3B3] leading-relaxed break-keep">
                {groupMeta.summary_ko}
              </p>

              {/* Full untruncated member list */}
              <div className="flex flex-wrap gap-1.5">
                {groupMeta.members.map((m) => (
                  <button
                    key={m.member_id}
                    type="button"
                    data-testid={`home-member-chip-${m.member_id}`}
                    onClick={() => onFocusMemberInNetwork(m.member_id)}
                    className="px-2.5 py-1.5 rounded-[5px] bg-[#141414] hover:bg-[#242424] border border-white/10 hover:border-white/25 text-[12px] font-bold text-[#F5F2EB] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <span aria-hidden="true">{m.emoji}</span>
                    <span>{m.name_ko}</span>
                    <span className="text-[10.5px] text-[#8A8A8A] tabular-nums">
                      '{String(m.birth_year).slice(2)}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Chemistry Pair Highlights */}
            {bundle.roadmap.chemistry_pairs.length > 0 && (
              <div className="pt-3 border-t border-white/8 flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-extrabold text-[#FF7AA8] inline-flex items-center gap-1 mr-1">
                  <HeartHandshake className="w-3.5 h-3.5" />
                  <span>대표 케미:</span>
                </span>
                {bundle.roadmap.chemistry_pairs.slice(0, 4).map((pair) => (
                  <button
                    key={pair.pair_id}
                    type="button"
                    onClick={() => onSwitchTab('network')}
                    className="px-2 py-0.5 rounded bg-[#231920] hover:bg-[#31212B] border border-[#FF4D8D]/30 text-[11.5px] font-bold text-[#F5F2EB] cursor-pointer"
                  >
                    {pair.pair_name_ko.split('(')[0].trim()}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Right: Fandom Culture & Glossary Snapshot */}
          <div className="lg:col-span-5 rounded-[10px] bg-[#181818] border border-white/12 p-4 sm:p-5 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-[#F5C518]" />
                  <h2 className="text-[15.5px] font-black text-[#F5F2EB]">
                    팬덤 입덕 필수 사전 ({bundle.glossary.length}개)
                  </h2>
                </div>
                <button
                  type="button"
                  data-testid="home-goto-glossary-btn"
                  onClick={() => onSwitchTab('glossary')}
                  className="text-[12px] font-bold text-[#F5C518] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>덕질 사전 열기</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-[#B3B3B3] tabular-nums">
                <span>
                  {agencyMeta.short_title} · <strong style={{ color: genMeta.color }}>{genMeta.shortKo}</strong>
                </span>
                <span>데뷔 {groupMeta.debut_date}</span>
                <span>
                  팬덤 <strong className="text-[#F5F2EB]">{groupMeta.fandom_name}</strong>
                </span>
              </div>

              <div className="space-y-1.5">
                {bundle.glossary.filter((_, idx) => idx < 3).map((entry) => (
                  <button
                    key={entry.entry_id}
                    type="button"
                    onClick={() =>
                      entry.origin_video_id
                        ? onOpenDetail({
                            groupId,
                            videoId: entry.origin_video_id,
                            previewTitle: entry.term_ko,
                            initialTimestampSec: entry.origin_timestamp_sec,
                          })
                        : onSwitchTab('glossary')
                    }
                    className="w-full text-left px-3 py-2 rounded-[5px] bg-[#141414] hover:bg-[#222222] border border-white/8 flex items-center justify-between gap-2 cursor-pointer transition-colors"
                  >
                    <div className="min-w-0">
                      <span className="text-[12.5px] font-extrabold text-[#F5F2EB] block truncate">
                        {entry.term_ko}
                      </span>
                      <span className="text-[11px] text-[#9A9A9A] block truncate">
                        {entry.meaning_ko}
                      </span>
                    </div>
                    <ArrowRight className="w-3.5 h-3.5 text-[#808080] shrink-0" />
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-2 border-t border-white/8 flex items-center justify-between gap-2 text-[11.5px] tabular-nums">
              <span className="text-[#8A8A8A]">
                공식 아카이브 <strong className="text-[#46D369]">{archiveTotal.toLocaleString()}편</strong>
              </span>
              <button
                type="button"
                data-testid="home-goto-recommend-btn"
                onClick={() => onSwitchTab('recommend')}
                className="px-3 py-1.5 rounded-[4px] bg-[#E50914] hover:bg-[#F6121D] text-white text-[11.5px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>맞춤 추천 받기</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 3. Group-Exclusive Category-Balanced TOP 10 */}
      <Top10Rail
        title={`${groupMeta.short_title} TOP 10`}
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
      />

      {/* 4. Story-First Comeback Era Chapters */}
      {sortedEras.length > 0 && activeEra && (
        <section
          data-testid="group-era-storyboard"
          className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-10 space-y-4"
        >
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div className="space-y-1">
              <p className="text-[11px] font-extrabold tracking-[0.14em] uppercase text-[#F5C518] flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5" />
                <span>COMEBACK ERA CHAPTERS · {sortedEras.length}개 활동기</span>
              </p>
              <h2 className="text-lg sm:text-xl font-black text-[#F5F2EB]">
                활동기(컴백)별 콘셉트 스토리 &amp; 대표 영상
              </h2>
            </div>

            <button
              type="button"
              onClick={() => onOpenTimelineCategory('', activeEra.era_id)}
              className="text-[12px] font-bold text-[#B3B3B3] hover:text-white inline-flex items-center gap-1 cursor-pointer"
            >
              <span>이 활동기 전체 아카이브 보기</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Era Selector Tabs */}
          <div
            role="tablist"
            aria-label={`${groupMeta.short_title} 활동기 선택`}
            className="flex items-center sm:flex-wrap gap-2 overflow-x-auto sm:overflow-visible no-scrollbar pb-1"
          >
            {sortedEras.map((era) => {
              const active = era.era_id === activeEra.era_id;
              return (
                <button
                  key={era.era_id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSelectedEraId(era.era_id)}
                  style={active ? { borderColor: accent, backgroundColor: '#242023' } : undefined}
                  className={`shrink-0 px-3.5 py-2 rounded-[6px] border text-left transition-colors cursor-pointer ${
                    active
                      ? 'text-white'
                      : 'bg-[#181818] border-white/10 text-[#B3B3B3] hover:bg-[#202020] hover:text-white'
                  }`}
                >
                  <span className="block text-[10.5px] font-bold opacity-75 tabular-nums">
                    {era.release_date}
                  </span>
                  <span className="block text-[12.5px] font-extrabold whitespace-nowrap">
                    {era.title_ko}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Active Era Concept Story + Key Videos */}
          <div className="rounded-[10px] bg-[#181818] border border-white/10 p-4 sm:p-5 space-y-4">
            <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
              <div className="space-y-1.5 max-w-[840px]">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="px-2 py-0.5 rounded text-[11px] font-black text-[#141414]"
                    style={{ backgroundColor: accent }}
                  >
                    타이틀곡 · {activeEra.title_track}
                  </span>
                  <span className="text-[12px] text-[#9A9A9A] tabular-nums">
                    {activeEra.release_date}
                  </span>
                </div>
                <p className="text-[13.5px] text-[#E5E5E5] leading-relaxed break-keep">
                  {activeEra.concept_summary_ko}
                </p>
                <p className="text-[12.5px] text-[#F5C518] leading-relaxed break-keep">
                  핵심 포인트: {activeEra.highlight_note_ko}
                </p>
              </div>

              {activeEraGlossary.length > 0 && (
                <div className="flex flex-wrap gap-1.5 shrink-0 md:max-w-[280px] md:justify-end">
                  {activeEraGlossary.map((g) => (
                    <button
                      key={g.entry_id}
                      type="button"
                      onClick={() => onSwitchTab('glossary')}
                      className="px-2 py-1 rounded bg-[#141414] hover:bg-[#242424] border border-white/10 text-[11px] font-bold text-[#D2D2D2] cursor-pointer"
                    >
                      📖 {g.term_ko.split('(')[0].trim()}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {activeEraVideos.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                {activeEraVideos.slice(0, 4).map((v) => (
                  <VideoCard
                    key={`${activeEra.era_id}-${v.video_id}`}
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
            )}
          </div>
        </section>
      )}

      {/* 5. Self-Variety Series Binge Strip (Starting from EP.1) */}
      {bundle.catalog.self_variety_series.length > 0 && (
        <section
          data-testid="group-series-binge"
          className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-10 space-y-3.5"
        >
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div className="space-y-0.5">
              <p className="text-[11px] font-extrabold tracking-[0.14em] uppercase text-[#46D369]">
                SELF-VARIETY SERIES · 1화부터 정주행
              </p>
              <h2 className="text-lg sm:text-xl font-black text-[#F5F2EB]">
                {groupMeta.short_title} 대표 자체 콘텐츠 정주행
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onSwitchTab('course')}
              className="text-[12px] font-bold text-[#B3B3B3] hover:text-white inline-flex items-center gap-1 cursor-pointer"
            >
              <span>4단계 입덕 코스 보기</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            {bundle.catalog.self_variety_series.map((series) => {
              const plan = buildSeriesLinkPlan(series, bundle.catalog.videos, urlMode);
              const startUrl = buildWatchUrl(series.starter_video_id, urlMode);
              return (
                <article
                  key={series.series_id}
                  className="rounded-[8px] bg-[#181818] border border-white/10 p-4 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2">
                      <h3 className="text-[16px] font-black text-[#F5F2EB]">{series.title_ko}</h3>
                      <span className="px-2 py-0.5 rounded bg-[#46D369]/15 text-[#46D369] text-[11px] font-bold tabular-nums">
                        {series.episode_video_ids.length}편 엄선
                      </span>
                    </div>
                    <p className="text-[12.5px] text-[#B3B3B3] leading-relaxed break-keep">
                      {series.summary_ko}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={startUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[36px] px-3.5 rounded-[4px] bg-white hover:bg-white/90 text-[#141414] text-[12px] font-extrabold inline-flex items-center gap-1.5"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>1화부터 재생</span>
                    </a>
                    {plan.isAvailable && (
                      <button
                        type="button"
                        onClick={() => onOpenQueueSheet(plan, series.title_ko)}
                        className="min-h-[36px] px-3.5 rounded-[4px] bg-[#262626] hover:bg-[#343434] text-white text-[12px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <ListVideo className="w-3.5 h-3.5" />
                        <span>시리즈 큐 재생</span>
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* 6. Group-Exclusive Category Rails */}
      <div className="space-y-8">
        {categoryRails.map(({ catId, items, totalCatCount }) => (
          <ContentRail
            key={`${groupId}-${catId}`}
            testId={`rail-${groupId}-${catId}`}
            title={`${groupMeta.short_title} · ${VIDEO_CATEGORY_META[catId].labelKo}`}
            subtitle={`공식 아카이브 ${totalCatCount.toLocaleString()}편`}
            items={items}
            groups={groups}
            urlMode={urlMode}
            onOpenDetail={onOpenDetail}
            onOpenQueueSheet={onOpenQueueSheet}
            onSeeAll={() => onOpenTimelineCategory(catId)}
            hideGroupBadge
          />
        ))}
      </div>

      {/* 7. Group-Exclusive Mini Atlas (Chronicle + 8-Axis DNA for THIS group only) */}
      <section className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-10 pt-8 border-t border-white/10 space-y-10">
        <GenerationChroniclePanel
          hub={hub}
          groups={groups}
          loadedGroup={bundle}
          activeAgency={groupMeta.agency_id}
          relationships={relationships}
          onSelectYearFilter={() => onSwitchTab('course')}
        />
        <div className="pt-8 border-t border-white/10">
          <GroupDnaRadarPanel
            hub={hub}
            groups={groups}
            loadedGroup={bundle}
            activeAgency={groupMeta.agency_id}
            relationships={relationships}
            urlMode={urlMode}
            onOpenDetail={onOpenDetail}
          />
        </div>
      </section>

      {/* 8. Clearly Separated Opt-In Partner Group Portals */}
      {relatedBridges.length > 0 && (
        <section
          data-testid="group-home-partner-portals"
          className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-10 pt-8 border-t border-white/10 space-y-4"
        >
          <div className="space-y-1">
            <p className="text-[11px] font-extrabold tracking-[0.14em] uppercase text-[#8A8A8A]">
              RELATED FANDOM ROOMS · 원할 때만 다른 전용관으로 이동
            </p>
            <h2 className="text-lg sm:text-xl font-black text-[#F5F2EB]">
              {groupMeta.short_title}와 이어지는 연관 그룹 전용관
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {relatedBridges.map((bridge) => {
              const typeMeta = RELATIONSHIP_TYPE_META[bridge.relationshipType];
              const partnerShort = resolveGroupShortTitle(bridge.partnerGroupId, groups);
              return (
                <button
                  key={bridge.relationshipId}
                  type="button"
                  onClick={() => onEnterPartnerGroup(bridge.partnerGroupId)}
                  className="text-left rounded-[8px] bg-[#181818] hover:bg-[#222222] border border-white/10 hover:border-white/25 p-4 space-y-2 transition-colors cursor-pointer flex flex-col justify-between"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <GroupBadgePill groupId={bridge.partnerGroupId} label={partnerShort} size="sm" />
                      <span
                        className="px-2 py-0.5 rounded text-[10px] font-extrabold"
                        style={{ backgroundColor: typeMeta.softBg, color: typeMeta.color }}
                      >
                        {bridge.labelKo}
                      </span>
                    </div>
                    <p className="text-[13.5px] font-extrabold text-[#F5F2EB] line-clamp-2 break-keep">
                      {bridge.titleKo}
                    </p>
                  </div>
                  <span className="text-[11.5px] font-bold text-[#F5C518] inline-flex items-center gap-1 pt-2">
                    <span>{partnerShort} 전용관 입장</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </span>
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
