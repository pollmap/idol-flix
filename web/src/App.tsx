import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ActiveAgencyFilter,
  ActiveGroupFilter,
  GroupBundle,
  GroupId,
  GroupMeta,
  HubIndex,
  NavTab,
  RelationshipCatalog,
  VideoCategory,
  YouTubeLinkPlan,
  YouTubeUrlMode,
} from './types/idol';
import {
  beginGroupRequestGeneration,
  getAllLoadedGroupBundles,
  getCachedTier1Sync,
  isAbortError,
  isCurrentGroupRequestGeneration,
  loadGroupBundle,
  loadTier1,
  prefetchGroupBundles,
  retryGroupLoad,
} from './lib/idolDataLoader';
import {
  ANCHOR_GROUP_IDS,
  FLAGSHIP_GROUP_IDS,
  ORDERED_VIDEO_CATEGORIES,
  VIDEO_CATEGORY_META,
  getGroupIdsInAgency,
  resolveAgencyMeta,
  resolveGroupAgencyId,
  resolveGroupShortTitle,
} from './lib/formatters';
import { fisherYatesShuffle } from './lib/randomPicker';
import { IdolFlixLogo, resolveBrandAssetUrl } from './components/BrandAssets';
import { NetflixHeader } from './components/NetflixHeader';
import { HeroBillboard } from './components/HeroBillboard';
import { AgencyHubStrip } from './components/AgencyHubStrip';
import { Top10Rail } from './components/Top10Rail';
import { ContentRail } from './components/ContentRail';
import type { CinemaVideoItem } from './components/VideoCard';
import { IdolAtlasSection } from './components/atlas/IdolAtlasSection';
import { OnboardingCourseView } from './components/OnboardingCourseView';
import { TimelineBrowseView, type TimelineSortMode } from './components/TimelineBrowseView';
import { GlossaryBrowseView } from './components/GlossaryBrowseView';
import { InstantRandomView } from './components/InstantRandomView';
import { DetailModal, type DetailTarget } from './components/DetailModal';
import { SearchModal } from './components/SearchModal';
import YouTubeGuideModal from './components/YouTubeGuideModal';

const URL_MODE_STORAGE_KEY = 'idolflix_youtube_url_mode';

function loadSavedUrlMode(): YouTubeUrlMode {
  try {
    const saved = window.localStorage.getItem(URL_MODE_STORAGE_KEY);
    if (saved === 'android_intent' || saved === 'https') {
      return saved;
    }
  } catch {
    // Ignore storage access failures
  }
  return 'https';
}

function getInitialLoadedGroupsMap(): Partial<Record<GroupId, GroupBundle>> {
  const map: Partial<Record<GroupId, GroupBundle>> = {};
  for (const bundle of getAllLoadedGroupBundles()) {
    map[bundle.group_id] = bundle;
  }
  return map;
}

export default function App() {
  const cachedTier1 = getCachedTier1Sync();
  const [groups, setGroups] = useState<GroupMeta[]>(() => cachedTier1?.groups ?? []);
  const [hub, setHub] = useState<HubIndex | null>(() => cachedTier1?.hub ?? null);
  const [relationships, setRelationships] = useState<RelationshipCatalog | null>(
    () => cachedTier1?.relationships ?? null
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadingHub, setLoadingHub] = useState<boolean>(() => !cachedTier1);

  const [loadedGroups, setLoadedGroups] = useState<Partial<Record<GroupId, GroupBundle>>>(
    () => getInitialLoadedGroupsMap()
  );
  const [activeAgency, setActiveAgency] = useState<ActiveAgencyFilter>('all');
  const [activeGroup, setActiveGroup] = useState<ActiveGroupFilter>('all');
  const [loadingGroupId, setLoadingGroupId] = useState<GroupId | null>(null);
  const [errorGroupId, setErrorGroupId] = useState<GroupId | null>(null);
  const [groupErrorMessage, setGroupErrorMessage] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [urlMode, setUrlMode] = useState<YouTubeUrlMode>(() => loadSavedUrlMode());

  // Isolated search modal query (never leaks into sub-view filters)
  const [modalSearchQuery, setModalSearchQuery] = useState('');

  // Timeline sub-view filters
  const [timelineEraId, setTimelineEraId] = useState('');
  const [timelineYear, setTimelineYear] = useState<number | null>(null);
  const [timelineCategory, setTimelineCategory] = useState<VideoCategory | ''>('');
  const [timelineMember, setTimelineMember] = useState('');
  const [timelineQuery, setTimelineQuery] = useState('');
  const [timelineSort, setTimelineSort] = useState<TimelineSortMode>('oldest_first');

  // Glossary initial jump query
  const [glossaryInitialQuery, setGlossaryInitialQuery] = useState('');

  // Hero shuffle index
  const [heroShuffleIndex, setHeroShuffleIndex] = useState(0);

  // Modals
  const [selectedVideo, setSelectedVideo] = useState<DetailTarget | null>(null);
  const [searchModalOpen, setSearchModalOpen] = useState(false);
  const [guideModalOpen, setGuideModalOpen] = useState(false);
  const [modalPlan, setModalPlan] = useState<YouTubeLinkPlan | null>(null);
  const [modalPlanTitle, setModalPlanTitle] = useState('');
  const [modalInitialView, setModalInitialView] = useState<'queue' | 'guide'>('guide');

  const groupAbortRef = useRef<AbortController | null>(null);

  const fetchInitialTier1 = useCallback(async (force = false) => {
    setLoadingHub(true);
    setLoadError(null);
    try {
      const initial = await loadTier1(force);
      setGroups(initial.groups);
      setHub(initial.hub);
      setRelationships(initial.relationships);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : '아이돌플릭스 허브 데이터를 불러오지 못했습니다.'
      );
    } finally {
      setLoadingHub(false);
    }
  }, []);

  useEffect(() => {
    if (!hub || groups.length === 0) {
      void fetchInitialTier1(false);
    }
  }, [fetchInitialTier1, groups.length, hub]);

  useEffect(() => {
    return () => {
      groupAbortRef.current?.abort();
    };
  }, []);

  // Background prefetch of flagship groups (KiiiKiii & ILLIT) after Tier-1 settles
  useEffect(() => {
    if (!hub || groups.length === 0) return;
    const flagshipTargets: GroupId[] = ['kiiikiii', 'illit'];
    const pending = flagshipTargets.filter((gid) => !loadedGroups[gid]);
    if (pending.length === 0) return;
    void prefetchGroupBundles(pending, 2).then(() => {
      setLoadedGroups((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const bundle of getAllLoadedGroupBundles()) {
          if (next[bundle.group_id] !== bundle) {
            next[bundle.group_id] = bundle;
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    });
  }, [groups.length, hub]);

  const ensureGroupLoaded = useCallback(async (groupId: GroupId): Promise<GroupBundle> => {
    const bundle = await loadGroupBundle(groupId);
    setLoadedGroups((prev) =>
      prev[groupId] === bundle ? prev : { ...prev, [groupId]: bundle }
    );
    return bundle;
  }, []);

  const handleSelectGroup = useCallback(
    (nextGroup: ActiveGroupFilter) => {
      setActiveGroup(nextGroup);
      setHeroShuffleIndex(0);
      setTimelineEraId('');
      setTimelineYear(null);
      setTimelineMember('');
      setErrorGroupId(null);
      setGroupErrorMessage(null);

      if (nextGroup === 'all') {
        groupAbortRef.current?.abort();
        groupAbortRef.current = null;
        beginGroupRequestGeneration();
        setLoadingGroupId(null);
        return;
      }

      setActiveAgency(resolveGroupAgencyId(nextGroup, groups));

      if (loadedGroups[nextGroup]) {
        groupAbortRef.current?.abort();
        groupAbortRef.current = null;
        beginGroupRequestGeneration();
        setLoadingGroupId(null);
        return;
      }

      groupAbortRef.current?.abort();
      const controller = new AbortController();
      groupAbortRef.current = controller;
      const gen = beginGroupRequestGeneration();
      setLoadingGroupId(nextGroup);

      void loadGroupBundle(nextGroup, { signal: controller.signal })
        .then((bundle) => {
          if (!isCurrentGroupRequestGeneration(gen)) return;
          setLoadedGroups((prev) => ({ ...prev, [nextGroup]: bundle }));
          setLoadingGroupId(null);
        })
        .catch((err) => {
          if (isAbortError(err) || !isCurrentGroupRequestGeneration(gen)) return;
          setLoadingGroupId(null);
          setErrorGroupId(nextGroup);
          setGroupErrorMessage(
            err instanceof Error ? err.message : '그룹 아카이브 데이터를 불러오지 못했습니다.'
          );
        });
    },
    [groups, loadedGroups]
  );

  const handleSelectAgency = useCallback((nextAgency: ActiveAgencyFilter) => {
    setActiveAgency(nextAgency);
    setActiveGroup('all');
    setHeroShuffleIndex(0);
    setTimelineEraId('');
    setTimelineYear(null);
    setTimelineMember('');
    setErrorGroupId(null);
    setGroupErrorMessage(null);
    groupAbortRef.current?.abort();
    groupAbortRef.current = null;
    beginGroupRequestGeneration();
    setLoadingGroupId(null);
  }, []);

  const handleRetryGroup = useCallback((groupId: GroupId) => {
    groupAbortRef.current?.abort();
    const controller = new AbortController();
    groupAbortRef.current = controller;
    const gen = beginGroupRequestGeneration();
    setLoadingGroupId(groupId);
    setErrorGroupId(null);
    setGroupErrorMessage(null);

    void retryGroupLoad(groupId, { signal: controller.signal })
      .then((bundle) => {
        if (!isCurrentGroupRequestGeneration(gen)) return;
        setLoadedGroups((prev) => ({ ...prev, [groupId]: bundle }));
        setLoadingGroupId(null);
      })
      .catch((err) => {
        if (isAbortError(err) || !isCurrentGroupRequestGeneration(gen)) return;
        setLoadingGroupId(null);
        setErrorGroupId(groupId);
        setGroupErrorMessage(
          err instanceof Error ? err.message : '그룹 아카이브 데이터를 불러오지 못했습니다.'
        );
      });
  }, []);

  // Resolve target group when user enters Onboarding tab
  const onboardingGroupId: GroupId = useMemo(() => {
    if (activeGroup !== 'all') return activeGroup;
    if (activeAgency !== 'all') {
      const agencyGroups = getGroupIdsInAgency(activeAgency, groups, relationships);
      if (agencyGroups.length > 0) return agencyGroups[0];
    }
    return 'kiiikiii';
  }, [activeAgency, activeGroup, groups, relationships]);

  useEffect(() => {
    if (activeTab !== 'onboarding') return;
    if (loadedGroups[onboardingGroupId]) return;
    if (loadingGroupId === onboardingGroupId || errorGroupId === onboardingGroupId) return;

    const controller = new AbortController();
    const gen = beginGroupRequestGeneration();
    setLoadingGroupId(onboardingGroupId);

    void loadGroupBundle(onboardingGroupId, { signal: controller.signal })
      .then((bundle) => {
        if (!isCurrentGroupRequestGeneration(gen)) return;
        setLoadedGroups((prev) => ({ ...prev, [onboardingGroupId]: bundle }));
        setLoadingGroupId(null);
      })
      .catch((err) => {
        if (isAbortError(err) || !isCurrentGroupRequestGeneration(gen)) return;
        setLoadingGroupId(null);
        setErrorGroupId(onboardingGroupId);
        setGroupErrorMessage(
          err instanceof Error ? err.message : '그룹 아카이브 데이터를 불러오지 못했습니다.'
        );
      });

    return () => controller.abort();
  }, [activeTab, errorGroupId, loadedGroups, loadingGroupId, onboardingGroupId]);

  const activeLoadedGroup: GroupBundle | null =
    activeGroup !== 'all' ? (loadedGroups[activeGroup] ?? null) : null;

  const activeAgencyGroupSet = useMemo(() => {
    if (activeAgency === 'all') return null;
    return new Set(getGroupIdsInAgency(activeAgency, groups, relationships));
  }, [activeAgency, groups, relationships]);

  // Hero pool: prioritizes flagship KiiiKiii / ILLIT + anchors first on unified home
  const heroPool: CinemaVideoItem[] = useMemo(() => {
    if (activeLoadedGroup && activeLoadedGroup.catalog.videos.length > 0) {
      const recommended = activeLoadedGroup.catalog.videos.filter(
        (v) => v.is_recommended_entry
      );
      const base =
        recommended.length >= 3 ? recommended : activeLoadedGroup.catalog.videos;
      return fisherYatesShuffle(base);
    }

    if (!hub) return [];
    let base = hub.hero_candidates ?? [];
    if (activeGroup !== 'all') {
      base = base.filter((u) => u.group_id === activeGroup);
    } else if (activeAgencyGroupSet) {
      base = base.filter((u) => activeAgencyGroupSet.has(u.group_id));
    }

    const candidates = base.length > 0 ? base : (hub.hero_candidates ?? []);
    const flagships = fisherYatesShuffle(
      candidates.filter((u) => FLAGSHIP_GROUP_IDS.has(u.group_id))
    );
    const anchors = fisherYatesShuffle(
      candidates.filter(
        (u) => !FLAGSHIP_GROUP_IDS.has(u.group_id) && ANCHOR_GROUP_IDS.has(u.group_id)
      )
    );
    const others = fisherYatesShuffle(
      candidates.filter(
        (u) => !FLAGSHIP_GROUP_IDS.has(u.group_id) && !ANCHOR_GROUP_IDS.has(u.group_id)
      )
    );
    return [...flagships, ...anchors, ...others];
  }, [activeAgencyGroupSet, activeGroup, activeLoadedGroup, hub]);

  const activeHeroItem: CinemaVideoItem | null =
    heroPool.length > 0 ? heroPool[heroShuffleIndex % heroPool.length] : null;

  // Curated Home Rails
  const homeRails = useMemo(() => {
    if (!hub) return [];

    if (activeLoadedGroup && activeLoadedGroup.catalog.videos.length > 0) {
      const groupShort = resolveGroupShortTitle(activeLoadedGroup.group_id, groups);
      return ORDERED_VIDEO_CATEGORIES.map((catId) => {
        const items = activeLoadedGroup.catalog.videos.filter(
          (v) => v.category === catId
        );
        return { catId, items };
      })
        .filter((entry) => entry.items.length > 0)
        .map(({ catId, items }) => ({
          testId: `rail-${activeLoadedGroup.group_id}-${catId}`,
          title: `${groupShort} · ${VIDEO_CATEGORY_META[catId].labelKo}`,
          subtitle: `${items.length}편의 공식 아카이브`,
          items: items.slice(0, 18) as CinemaVideoItem[],
          onSeeAll: () => {
            setTimelineQuery('');
            setTimelineCategory(catId);
            setTimelineEraId('');
            setTimelineYear(null);
            setTimelineMember('');
            setActiveTab('timeline');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          },
        }));
    }

    const themed = hub.themed_rails ?? [];
    if (activeGroup !== 'all') {
      const scoped = themed
        .map((r) => ({
          ...r,
          items: r.items.filter((it) => it.group_id === activeGroup),
        }))
        .filter((r) => r.items.length > 0);
      if (scoped.length > 0) {
        return scoped.map((r) => ({
          testId: `rail-${r.rail_id}`,
          title: r.title_ko,
          subtitle: r.subtitle_ko,
          items: r.items as CinemaVideoItem[],
          onSeeAll: () => {
            setTimelineQuery('');
            setTimelineCategory(r.category_filter ?? '');
            setActiveTab('timeline');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          },
        }));
      }
    }

    if (activeAgencyGroupSet) {
      const scoped = themed
        .map((r) => ({
          ...r,
          items: r.items.filter((it) => activeAgencyGroupSet.has(it.group_id)),
        }))
        .filter((r) => r.items.length > 0);
      if (scoped.length > 0) {
        return scoped.map((r) => ({
          testId: `rail-${r.rail_id}`,
          title: r.title_ko,
          subtitle: r.subtitle_ko,
          items: r.items as CinemaVideoItem[],
          onSeeAll: () => {
            setTimelineQuery('');
            setTimelineCategory(r.category_filter ?? '');
            setActiveTab('timeline');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          },
        }));
      }
    }

    return themed.map((r) => ({
      testId: `rail-${r.rail_id}`,
      title: r.title_ko,
      subtitle: r.subtitle_ko,
      items: r.items as CinemaVideoItem[],
      onSeeAll: () => {
        if (r.group_filter) {
          handleSelectGroup(r.group_filter);
        }
        setTimelineQuery('');
        setTimelineCategory(r.category_filter ?? '');
        setTimelineEraId('');
        setTimelineYear(null);
        setTimelineMember('');
        setActiveTab('timeline');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
    }));
  }, [activeAgencyGroupSet, activeGroup, activeLoadedGroup, groups, handleSelectGroup, hub]);

  const handleUrlModeChange = (nextMode: YouTubeUrlMode) => {
    setUrlMode(nextMode);
    try {
      window.localStorage.setItem(URL_MODE_STORAGE_KEY, nextMode);
    } catch {
      // Ignore storage access failures
    }
  };

  const handleOpenQueueSheet = useCallback((plan: YouTubeLinkPlan, title: string) => {
    setModalPlan(plan);
    setModalPlanTitle(title);
    setModalInitialView('queue');
    setGuideModalOpen(true);
  }, []);

  const handleOpenYouTubeGuide = useCallback(() => {
    setModalPlan(null);
    setModalPlanTitle('');
    setModalInitialView('guide');
    setGuideModalOpen(true);
  }, []);

  const handleShuffleHero = () => {
    setHeroShuffleIndex((prev) => prev + 1);
  };

  const handleHeaderShufflePick = () => {
    handleShuffleHero();
    setActiveTab('home');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleJumpToMemberTimeline = useCallback(
    (groupId: GroupId, memberName: string) => {
      handleSelectGroup(groupId);
      setTimelineQuery('');
      setTimelineCategory('');
      setTimelineEraId('');
      setTimelineYear(null);
      setTimelineMember(memberName);
      setActiveTab('timeline');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [handleSelectGroup]
  );

  const handleResetTimelineFilters = useCallback(() => {
    setTimelineEraId('');
    setTimelineYear(null);
    setTimelineCategory('');
    setTimelineMember('');
    setTimelineQuery('');
  }, []);

  const handleSelectFilterFromModal = useCallback(
    (filter: { groupId: GroupId; category?: VideoCategory; eraId?: string }) => {
      setSelectedVideo(null);
      handleSelectGroup(filter.groupId);
      setTimelineQuery('');
      setTimelineCategory(filter.category ?? '');
      setTimelineEraId(filter.eraId ?? '');
      setTimelineYear(null);
      setTimelineMember('');
      setActiveTab('timeline');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [handleSelectGroup]
  );

  const handleJumpToGlossary = useCallback(
    (groupId: GroupId, termKo: string) => {
      handleSelectGroup(groupId);
      setGlossaryInitialQuery(termKo.split('(')[0].trim());
      setActiveTab('glossary');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [handleSelectGroup]
  );

  if (loadingHub) {
    return (
      <div className="min-h-screen bg-[#141414] flex items-center justify-center p-6">
        <div className="w-full max-w-[420px] text-center space-y-4">
          <img
            src={resolveBrandAssetUrl('brand/idolflix-logo.png')}
            alt="아이돌플릭스 로고"
            className="h-12 w-auto mx-auto object-contain"
          />
          <p className="text-[15px] font-extrabold text-white">
            5대 기획사 27개 K-Pop 대표 그룹 입덕 아카이브를 불러오는 중입니다
          </p>
          <p className="text-[12px] text-[#B3B3B3]">
            키키·아일릿·아이브·세븐틴·샤이니·아이즈원·스테이씨 등 입덕 코스와 덕질 사전을 준비하고 있습니다.
          </p>
        </div>
      </div>
    );
  }

  if (loadError || !hub) {
    return (
      <div className="min-h-screen bg-[#141414] flex items-center justify-center p-6">
        <div className="w-full max-w-[400px] rounded-xl bg-[#181818] p-6 text-center space-y-3 shadow-2xl border border-white/10">
          <IdolFlixLogo height={34} className="mx-auto" />
          <h1 className="text-[16px] font-extrabold text-white">데이터를 불러오지 못했습니다</h1>
          <p className="text-[12px] text-[#B3B3B3] leading-relaxed">
            {loadError ?? 'groups.json, hub_index.json 및 relationships.json 파일을 확인해 주세요.'}
          </p>
          <button
            type="button"
            onClick={() => void fetchInitialTier1(true)}
            className="w-full min-h-[44px] rounded-[4px] bg-[#E50914] hover:bg-[#F6121D] text-white text-[13px] font-extrabold transition-colors cursor-pointer"
          >
            다시 불러오기
          </button>
        </div>
      </div>
    );
  }

  const totalCatalogVideos = groups.reduce(
    (sum, g) => sum + (g.archive_video_count ?? g.video_count),
    0
  );
  const totalGlossaryCount = groups.reduce((sum, g) => sum + g.glossary_count, 0);

  const top10Title =
    activeGroup !== 'all'
      ? `${resolveGroupShortTitle(activeGroup, groups)} TOP 10`
      : activeAgency !== 'all'
        ? `${resolveAgencyMeta(activeAgency, relationships).short_title} TOP 10`
        : '아이돌플릭스 TOP 10';

  return (
    <div className="min-h-screen bg-[#141414] text-white flex flex-col">
      <NetflixHeader
        activeTab={activeTab}
        onTabChange={(tab) => {
          setActiveTab(tab);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        searchQuery={modalSearchQuery}
        onOpenSearch={() => setSearchModalOpen(true)}
        onShufflePick={handleHeaderShufflePick}
        urlMode={urlMode}
        onOpenYouTubeGuide={handleOpenYouTubeGuide}
      />

      <main className="flex-1 pb-20 md:pb-12">
        {activeTab === 'home' && (
          <div className="space-y-8 sm:space-y-10">
            {activeHeroItem && (
              <HeroBillboard
                item={activeHeroItem}
                groups={groups}
                urlMode={urlMode}
                onOpenDetail={setSelectedVideo}
                onOpenQueueSheet={handleOpenQueueSheet}
                onShuffleNext={handleShuffleHero}
              />
            )}

            <div className="lg:-mt-6 relative z-20">
              <AgencyHubStrip
                groups={groups}
                activeGroup={activeGroup}
                activeAgency={activeAgency}
                relationships={relationships}
                onSelectGroup={handleSelectGroup}
                onSelectAgency={handleSelectAgency}
                loadingGroupId={loadingGroupId}
                errorGroupId={errorGroupId}
                errorMessage={groupErrorMessage}
                onRetryGroup={handleRetryGroup}
              />
            </div>

            <Top10Rail
              title={top10Title}
              hub={hub}
              relationships={relationships}
              activeGroup={activeGroup}
              activeAgency={activeAgency}
              loadedGroups={loadedGroups}
              groups={groups}
              urlMode={urlMode}
              onOpenDetail={setSelectedVideo}
              onOpenQueueSheet={handleOpenQueueSheet}
            />

            <div className="space-y-8 sm:space-y-10">
              {homeRails.map((rail) => (
                <ContentRail
                  key={rail.testId}
                  testId={rail.testId}
                  title={rail.title}
                  subtitle={rail.subtitle}
                  items={rail.items}
                  groups={groups}
                  urlMode={urlMode}
                  onOpenDetail={setSelectedVideo}
                  onOpenQueueSheet={handleOpenQueueSheet}
                  onSeeAll={rail.onSeeAll}
                  hideGroupBadge={activeGroup !== 'all'}
                />
              ))}
            </div>

            <IdolAtlasSection
              hub={hub}
              groups={groups}
              relationships={relationships}
              loadedGroup={activeLoadedGroup}
              activeAgency={activeAgency}
              urlMode={urlMode}
              onOpenDetail={setSelectedVideo}
              onSelectGroup={(gid) => handleSelectGroup(gid)}
              onSelectYearFilter={(groupId, year) => {
                handleSelectGroup(groupId);
                setTimelineQuery('');
                setTimelineCategory('');
                setTimelineEraId('');
                setTimelineMember('');
                setTimelineYear(year);
                setActiveTab('timeline');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          </div>
        )}

        {activeTab === 'onboarding' && (
          <OnboardingCourseView
            groups={groups}
            relationships={relationships}
            loadedGroups={loadedGroups}
            activeGroup={onboardingGroupId}
            activeAgency={activeAgency}
            loadingGroupId={loadingGroupId}
            errorGroupId={errorGroupId}
            errorMessage={groupErrorMessage}
            urlMode={urlMode}
            onSelectGroup={(gid) => handleSelectGroup(gid)}
            onSelectAgency={handleSelectAgency}
            onRetryGroup={handleRetryGroup}
            onOpenDetail={setSelectedVideo}
            onOpenQueueSheet={handleOpenQueueSheet}
            onJumpToMemberTimeline={handleJumpToMemberTimeline}
          />
        )}

        {activeTab === 'timeline' && (
          <TimelineBrowseView
            groups={groups}
            hub={hub}
            relationships={relationships}
            loadedGroups={loadedGroups}
            activeGroup={activeGroup}
            activeAgency={activeAgency}
            selectedEraId={timelineEraId}
            selectedYear={timelineYear}
            selectedCategory={timelineCategory}
            selectedMember={timelineMember}
            searchQuery={timelineQuery}
            sortMode={timelineSort}
            loadingGroupId={loadingGroupId}
            errorGroupId={errorGroupId}
            errorMessage={groupErrorMessage}
            urlMode={urlMode}
            onSelectGroup={handleSelectGroup}
            onSelectAgency={handleSelectAgency}
            onEraChange={setTimelineEraId}
            onYearChange={setTimelineYear}
            onCategoryChange={setTimelineCategory}
            onMemberChange={setTimelineMember}
            onSearchQueryChange={setTimelineQuery}
            onSortModeChange={setTimelineSort}
            onResetFilters={handleResetTimelineFilters}
            onRetryGroup={handleRetryGroup}
            onOpenDetail={setSelectedVideo}
            onOpenQueueSheet={handleOpenQueueSheet}
          />
        )}

        {activeTab === 'glossary' && (
          <GlossaryBrowseView
            groups={groups}
            relationships={relationships}
            loadedGroups={loadedGroups}
            activeGroup={activeGroup}
            activeAgency={activeAgency}
            initialQuery={glossaryInitialQuery}
            onSelectGroup={handleSelectGroup}
            onSelectAgency={handleSelectAgency}
            onOpenDetail={setSelectedVideo}
          />
        )}

        {activeTab === 'random' && (
          <InstantRandomView
            groups={groups}
            hub={hub}
            relationships={relationships}
            loadedGroups={loadedGroups}
            activeGroup={activeGroup}
            activeAgency={activeAgency}
            urlMode={urlMode}
            onOpenDetail={setSelectedVideo}
            onOpenQueueSheet={handleOpenQueueSheet}
          />
        )}
      </main>

      <footer className="hidden md:block border-t border-white/10 py-6 px-6 lg:px-10 text-[12px] text-[#808080] max-w-[1440px] w-full mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>
            아이돌플릭스 · 5대 기획사 27그룹 · 총 {totalCatalogVideos.toLocaleString()}편 공식 아카이브 · 덕질 사전 {totalGlossaryCount.toLocaleString()}개
          </span>
          <span>
            모든 영상은 공식 채널 YouTube 정식 링크로만 연결됩니다.
          </span>
        </div>
      </footer>

      <DetailModal
        target={selectedVideo}
        loadedGroups={loadedGroups}
        groups={groups}
        hub={hub}
        relationships={relationships}
        urlMode={urlMode}
        disableEscape={searchModalOpen || guideModalOpen}
        onEnsureGroupLoaded={ensureGroupLoaded}
        onClose={() => setSelectedVideo(null)}
        onSelectTarget={setSelectedVideo}
        onSelectFilter={handleSelectFilterFromModal}
        onOpenQueueSheet={handleOpenQueueSheet}
      />

      <SearchModal
        isOpen={searchModalOpen}
        onClose={() => setSearchModalOpen(false)}
        query={modalSearchQuery}
        onQueryChange={setModalSearchQuery}
        groups={groups}
        hub={hub}
        loadedGroups={loadedGroups}
        urlMode={urlMode}
        onEnsureGroupLoaded={ensureGroupLoaded}
        onOpenDetail={setSelectedVideo}
        onJumpToGlossary={handleJumpToGlossary}
      />

      <YouTubeGuideModal
        isOpen={guideModalOpen}
        onClose={() => setGuideModalOpen(false)}
        urlMode={urlMode}
        onUrlModeChange={handleUrlModeChange}
        activePlan={modalPlan}
        activePlanTitle={modalPlanTitle}
        initialView={modalInitialView}
      />
    </div>
  );
}
