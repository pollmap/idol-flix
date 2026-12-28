import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Loader2, RotateCcw } from 'lucide-react';
import type {
  GroupArchive,
  GroupBundle,
  GroupId,
  GroupMeta,
  GroupRoomTab,
  HubIndex,
  HubTab,
  RelationshipCatalog,
  VideoCategory,
  YouTubeLinkPlan,
  YouTubeUrlMode,
} from './types/idol';
import {
  beginGroupRequestGeneration,
  getAllLoadedGroupBundles,
  getCachedGroupArchiveSync,
  getCachedTier1Sync,
  isAbortError,
  isCurrentGroupRequestGeneration,
  loadGroupArchive,
  loadGroupBundle,
  loadTier1,
  prefetchGroupBundles,
  retryGroupLoad,
} from './lib/idolDataLoader';
import {
  GROUP_FALLBACK_META,
  resolveGroupShortTitle,
} from './lib/formatters';
import {
  type AppRoute,
  loadPinnedGroups,
  parseHashRoute,
  pushHashRoute,
  savePinnedGroups,
} from './lib/router';
import { GroupLogoImg, IdolFlixLogo, resolveBrandAssetUrl } from './components/BrandAssets';
import { IdolHubPortal } from './components/IdolHubPortal';
import { GroupRoomHeader } from './components/GroupRoomHeader';
import { GroupHomeView } from './components/GroupHomeView';
import { GroupMemberNetworkView } from './components/GroupMemberNetworkView';
import {
  GroupCourseTimelineView,
  type CourseSubMode,
} from './components/GroupCourseTimelineView';
import { GlossaryBrowseView } from './components/GlossaryBrowseView';
import { GroupRecommendView } from './components/GroupRecommendView';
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

  // Two-level Architecture: Hub Portal (#/) vs Dedicated Single-Group Room (#/group/:groupId/:tab)
  const [route, setRoute] = useState<AppRoute>(() =>
    typeof window !== 'undefined' ? parseHashRoute(window.location.hash) : { kind: 'hub', hubTab: 'gate' }
  );
  const [pinnedGroups, setPinnedGroups] = useState<GroupId[]>(() =>
    typeof window !== 'undefined' ? loadPinnedGroups() : ['kiiikiii', 'illit']
  );

  const [loadedGroups, setLoadedGroups] = useState<Partial<Record<GroupId, GroupBundle>>>(
    () => getInitialLoadedGroupsMap()
  );
  const [loadedArchives, setLoadedArchives] = useState<Partial<Record<GroupId, GroupArchive>>>({});
  const [loadingArchiveGroupId, setLoadingArchiveGroupId] = useState<GroupId | null>(null);
  const [errorGroupId, setErrorGroupId] = useState<GroupId | null>(null);
  const [groupErrorMessage, setGroupErrorMessage] = useState<string | null>(null);

  // Contextual sub-state inside a dedicated group room
  const [networkFocusMemberId, setNetworkFocusMemberId] = useState<string | null>(null);
  const [courseInitialSubMode, setCourseInitialSubMode] = useState<CourseSubMode>('archive');
  const [courseInitialCategory, setCourseInitialCategory] = useState<VideoCategory | ''>('');
  const [courseInitialEraId, setCourseInitialEraId] = useState<string>('');
  const [courseInitialMember, setCourseInitialMember] = useState<string>('');
  const [recommendInitialMembers, setRecommendInitialMembers] = useState<string[]>([]);
  const [glossaryInitialQuery, setGlossaryInitialQuery] = useState<string>('');

  const [urlMode, setUrlMode] = useState<YouTubeUrlMode>(() => loadSavedUrlMode());
  const [modalSearchQuery, setModalSearchQuery] = useState('');

  // Modals
  const [selectedVideo, setSelectedVideo] = useState<DetailTarget | null>(null);
  const [searchModalOpen, setSearchModalOpen] = useState(false);
  const [guideModalOpen, setGuideModalOpen] = useState(false);
  const [modalPlan, setModalPlan] = useState<YouTubeLinkPlan | null>(null);
  const [modalPlanTitle, setModalPlanTitle] = useState('');
  const [modalInitialView, setModalInitialView] = useState<'queue' | 'guide'>('guide');

  const groupAbortRef = useRef<AbortController | null>(null);

  const navigate = useCallback((next: AppRoute) => {
    setRoute(next);
    pushHashRoute(next);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  // Listen for browser back/forward hash navigation
  useEffect(() => {
    const onHashChange = () => {
      setRoute(parseHashRoute(window.location.hash));
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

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

  // Background prefetch of flagship groups (KiiiKiii & ILLIT) for instant room entry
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

  // Load Tier-2 bundle + full archive whenever entering a dedicated group room
  const currentGroupId: GroupId | null = route.kind === 'group' ? route.groupId : null;

  useEffect(() => {
    if (!currentGroupId) return;

    // 1. Load GroupBundle (catalog, eras, roadmap, glossary)
    if (!loadedGroups[currentGroupId]) {
      groupAbortRef.current?.abort();
      const controller = new AbortController();
      groupAbortRef.current = controller;
      const gen = beginGroupRequestGeneration();
      setErrorGroupId(null);
      setGroupErrorMessage(null);

      void loadGroupBundle(currentGroupId, { signal: controller.signal })
        .then((bundle) => {
          if (!isCurrentGroupRequestGeneration(gen)) return;
          setLoadedGroups((prev) => ({ ...prev, [currentGroupId]: bundle }));
        })
        .catch((err) => {
          if (isAbortError(err) || !isCurrentGroupRequestGeneration(gen)) return;
          setErrorGroupId(currentGroupId);
          setGroupErrorMessage(
            err instanceof Error ? err.message : '그룹 전용관 데이터를 불러오지 못했습니다.'
          );
        });
    } else {
      setErrorGroupId(null);
      setGroupErrorMessage(null);
    }

    // 2. Load full GroupArchive (all official /videos + /shorts)
    const cachedArch = loadedArchives[currentGroupId] ?? getCachedGroupArchiveSync(currentGroupId);
    if (cachedArch) {
      if (!loadedArchives[currentGroupId]) {
        setLoadedArchives((prev) => ({ ...prev, [currentGroupId]: cachedArch }));
      }
      setLoadingArchiveGroupId(null);
      return;
    }

    const archController = new AbortController();
    setLoadingArchiveGroupId(currentGroupId);
    void loadGroupArchive(currentGroupId, { signal: archController.signal })
      .then((arch) => {
        setLoadedArchives((prev) => ({ ...prev, [currentGroupId]: arch }));
        setLoadingArchiveGroupId((cur) => (cur === currentGroupId ? null : cur));
      })
      .catch(() => {
        setLoadingArchiveGroupId((cur) => (cur === currentGroupId ? null : cur));
      });

    return () => {
      archController.abort();
    };
  }, [currentGroupId, loadedArchives, loadedGroups]);

  // Dynamic document title reflecting Hub vs Dedicated Group Room
  useEffect(() => {
    if (route.kind === 'hub') {
      document.title = '아이돌플릭스 · 5대 기획사 27개 K-Pop 전용관 허브';
    } else {
      const meta = groups.find((g) => g.group_id === route.groupId);
      const label = meta?.title_ko ?? GROUP_FALLBACK_META[route.groupId]?.titleKo ?? route.groupId;
      document.title = `${label} 전용관 · 아이돌플릭스`;
    }
  }, [groups, route]);

  const ensureGroupLoaded = useCallback(async (groupId: GroupId): Promise<GroupBundle> => {
    const bundle = await loadGroupBundle(groupId);
    setLoadedGroups((prev) =>
      prev[groupId] === bundle ? prev : { ...prev, [groupId]: bundle }
    );
    return bundle;
  }, []);

  const handleRetryGroup = useCallback((groupId: GroupId) => {
    groupAbortRef.current?.abort();
    const controller = new AbortController();
    groupAbortRef.current = controller;
    const gen = beginGroupRequestGeneration();
    setErrorGroupId(null);
    setGroupErrorMessage(null);

    void retryGroupLoad(groupId, { signal: controller.signal })
      .then((bundle) => {
        if (!isCurrentGroupRequestGeneration(gen)) return;
        setLoadedGroups((prev) => ({ ...prev, [groupId]: bundle }));
      })
      .catch((err) => {
        if (isAbortError(err) || !isCurrentGroupRequestGeneration(gen)) return;
        setErrorGroupId(groupId);
        setGroupErrorMessage(
          err instanceof Error ? err.message : '그룹 전용관 데이터를 불러오지 못했습니다.'
        );
      });
  }, []);

  const handleTogglePinGroup = useCallback((groupId: GroupId) => {
    setPinnedGroups((prev) => {
      const next = prev.includes(groupId)
        ? prev.filter((id) => id !== groupId)
        : [groupId, ...prev];
      savePinnedGroups(next);
      return next;
    });
  }, []);

  const handleEnterGroup = useCallback(
    (groupId: GroupId, tab: GroupRoomTab = 'home') => {
      setNetworkFocusMemberId(null);
      setCourseInitialSubMode('archive');
      setCourseInitialCategory('');
      setCourseInitialEraId('');
      setCourseInitialMember('');
      setRecommendInitialMembers([]);
      setGlossaryInitialQuery('');
      navigate({ kind: 'group', groupId, tab });
    },
    [navigate]
  );

  const handleRoomTabChange = useCallback(
    (tab: GroupRoomTab) => {
      if (route.kind !== 'group') return;
      navigate({ kind: 'group', groupId: route.groupId, tab });
    },
    [navigate, route]
  );

  const handleHubTabChange = useCallback(
    (hubTab: HubTab) => {
      navigate({ kind: 'hub', hubTab });
    },
    [navigate]
  );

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

  const currentGroupMeta = useMemo(
    () => (currentGroupId ? groups.find((g) => g.group_id === currentGroupId) : undefined),
    [currentGroupId, groups]
  );
  const currentBundle = currentGroupId ? loadedGroups[currentGroupId] ?? null : null;
  const currentArchive = currentGroupId
    ? (loadedArchives[currentGroupId] ?? getCachedGroupArchiveSync(currentGroupId) ?? null)
    : null;

  if (loadingHub) {
    return (
      <div className="min-h-screen bg-[#0B0B0D] flex items-center justify-center p-6">
        <div className="w-full max-w-[420px] text-center space-y-4">
          <img
            src={resolveBrandAssetUrl('brand/idolflix-logo.png')}
            alt="아이돌플릭스 로고"
            className="h-12 w-auto mx-auto object-contain"
          />
          <p className="text-[15px] font-extrabold text-white">
            5대 기획사 27개 아이돌 전용관을 준비하고 있습니다
          </p>
          <p className="text-[12px] text-[#B3B3B3]">
            키키·아일릿·아이브·세븐틴·샤이니·아이즈원·스테이씨 등 그룹별 전용관과 멤버 관계망을 불러오는 중입니다.
          </p>
        </div>
      </div>
    );
  }

  if (loadError || !hub || !relationships) {
    return (
      <div className="min-h-screen bg-[#0B0B0D] flex items-center justify-center p-6">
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

  return (
    <>
      {route.kind === 'hub' ? (
        <IdolHubPortal
          groups={groups}
          hub={hub}
          relationships={relationships}
          hubTab={route.hubTab}
          pinnedGroups={pinnedGroups}
          urlMode={urlMode}
          onHubTabChange={handleHubTabChange}
          onEnterGroup={handleEnterGroup}
          onTogglePinGroup={handleTogglePinGroup}
          onOpenSearch={() => setSearchModalOpen(true)}
          onOpenYouTubeGuide={handleOpenYouTubeGuide}
          onOpenDetail={setSelectedVideo}
        />
      ) : (
        <div
          data-testid={`group-room-${route.groupId}`}
          className="min-h-screen bg-[#0B0B0D] text-white flex flex-col"
        >
          <GroupRoomHeader
            groupId={route.groupId}
            groupMeta={currentGroupMeta}
            groups={groups}
            relationships={relationships}
            activeTab={route.tab}
            isPinned={pinnedGroups.includes(route.groupId)}
            urlMode={urlMode}
            onBackToHub={() => navigate({ kind: 'hub', hubTab: 'gate' })}
            onSwitchGroup={(gid) => handleEnterGroup(gid, 'home')}
            onTabChange={handleRoomTabChange}
            onTogglePin={handleTogglePinGroup}
            onOpenSearch={() => setSearchModalOpen(true)}
            onOpenYouTubeGuide={handleOpenYouTubeGuide}
          />

          <main className="flex-1 pb-20 md:pb-8">
            {!currentBundle || !currentGroupMeta ? (
              <div className="max-w-[720px] mx-auto px-4 py-20 text-center space-y-4">
                <div className="flex justify-center">
                  <GroupLogoImg groupId={route.groupId} height={44} />
                </div>
                {errorGroupId === route.groupId ? (
                  <div className="space-y-3">
                    <AlertCircle className="w-7 h-7 text-[#E50914] mx-auto" />
                    <p className="text-[15px] font-bold text-white">
                      {resolveGroupShortTitle(route.groupId, groups)} 전용관 데이터를 불러오지 못했습니다.
                    </p>
                    <p className="text-[12.5px] text-[#B3B3B3]">{groupErrorMessage}</p>
                    <button
                      type="button"
                      onClick={() => handleRetryGroup(route.groupId)}
                      className="min-h-[40px] px-5 rounded-[5px] bg-[#E50914] text-white text-[13px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4" />
                      <span>다시 불러오기</span>
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <Loader2 className="w-7 h-7 text-[#E50914] animate-spin mx-auto" />
                    <p className="text-[15px] font-bold text-[#F5F2EB]">
                      {resolveGroupShortTitle(route.groupId, groups)} 전용관에 입장하는 중입니다...
                    </p>
                    <p className="text-[12px] text-[#8A8A8A]">
                      멤버 케미 관계망 · 팬덤 사전 · 활동기 연대기 · 공식 아카이브를 불러오고 있습니다.
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <>
                {route.tab === 'home' && (
                  <GroupHomeView
                    groupId={route.groupId}
                    groupMeta={currentGroupMeta}
                    bundle={currentBundle}
                    archive={currentArchive}
                    groups={groups}
                    hub={hub}
                    relationships={relationships}
                    urlMode={urlMode}
                    onOpenDetail={setSelectedVideo}
                    onOpenQueueSheet={handleOpenQueueSheet}
                    onSwitchTab={handleRoomTabChange}
                    onFocusMemberInNetwork={(memberId) => {
                      setNetworkFocusMemberId(memberId);
                      navigate({ kind: 'group', groupId: route.groupId, tab: 'network' });
                    }}
                    onOpenTimelineCategory={(cat, eraId) => {
                      setCourseInitialSubMode('archive');
                      setCourseInitialCategory(cat);
                      setCourseInitialEraId(eraId ?? '');
                      setCourseInitialMember('');
                      navigate({ kind: 'group', groupId: route.groupId, tab: 'course' });
                    }}
                    onEnterPartnerGroup={(partnerId) => handleEnterGroup(partnerId, 'home')}
                  />
                )}

                {route.tab === 'network' && (
                  <GroupMemberNetworkView
                    groupId={route.groupId}
                    groupMeta={currentGroupMeta}
                    bundle={currentBundle}
                    archive={currentArchive}
                    groups={groups}
                    relationships={relationships}
                    initialFocusMemberId={networkFocusMemberId}
                    onOpenDetail={setSelectedVideo}
                    onJumpToMemberRecommend={(memberNameKo) => {
                      setRecommendInitialMembers([memberNameKo]);
                      navigate({ kind: 'group', groupId: route.groupId, tab: 'recommend' });
                    }}
                    onJumpToMemberTimeline={(memberNameKo) => {
                      setCourseInitialSubMode('archive');
                      setCourseInitialCategory('');
                      setCourseInitialEraId('');
                      setCourseInitialMember(memberNameKo);
                      navigate({ kind: 'group', groupId: route.groupId, tab: 'course' });
                    }}
                    onEnterPartnerGroup={(partnerId) => handleEnterGroup(partnerId, 'home')}
                  />
                )}

                {route.tab === 'course' && (
                  <GroupCourseTimelineView
                    groupId={route.groupId}
                    groupMeta={currentGroupMeta}
                    bundle={currentBundle}
                    archive={currentArchive}
                    loadingArchive={loadingArchiveGroupId === route.groupId}
                    groups={groups}
                    initialSubMode={courseInitialSubMode}
                    initialCategory={courseInitialCategory}
                    initialEraId={courseInitialEraId}
                    initialMember={courseInitialMember}
                    urlMode={urlMode}
                    onOpenDetail={setSelectedVideo}
                    onOpenQueueSheet={handleOpenQueueSheet}
                  />
                )}

                {route.tab === 'glossary' && (
                  <GlossaryBrowseView
                    groups={groups}
                    relationships={relationships}
                    loadedGroups={loadedGroups}
                    activeGroup={route.groupId}
                    activeAgency={currentGroupMeta.agency_id}
                    lockedGroupId={route.groupId}
                    initialQuery={glossaryInitialQuery}
                    onSelectGroup={() => {}}
                    onSelectAgency={() => {}}
                    onOpenDetail={setSelectedVideo}
                  />
                )}

                {route.tab === 'recommend' && (
                  <GroupRecommendView
                    groupId={route.groupId}
                    groupMeta={currentGroupMeta}
                    bundle={currentBundle}
                    archive={currentArchive}
                    loadingArchive={loadingArchiveGroupId === route.groupId}
                    groups={groups}
                    initialMembers={recommendInitialMembers}
                    urlMode={urlMode}
                    onOpenDetail={setSelectedVideo}
                    onOpenQueueSheet={handleOpenQueueSheet}
                  />
                )}
              </>
            )}
          </main>

          <footer className="hidden md:block border-t border-white/10 py-5 px-6 lg:px-10 text-[12px] text-[#808080] max-w-[1440px] w-full mx-auto">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                {currentGroupMeta?.title_ko ?? resolveGroupShortTitle(route.groupId, groups)} 전용관 ·{' '}
                팬덤 {currentGroupMeta?.fandom_name ?? ''} · 공식 아카이브{' '}
                {(
                  currentArchive?.total_count ??
                  currentGroupMeta?.archive_video_count ??
                  currentGroupMeta?.video_count ??
                  0
                ).toLocaleString()}
                편
              </span>
              <button
                type="button"
                onClick={() => navigate({ kind: 'hub', hubTab: 'gate' })}
                className="text-[#B3B3B3] hover:text-white font-bold cursor-pointer"
              >
                ← 아이돌플릭스 27개 전용관 허브로 이동
              </button>
            </div>
          </footer>
        </div>
      )}

      <DetailModal
        target={selectedVideo}
        loadedGroups={loadedGroups}
        groupArchive={currentArchive}
        groups={groups}
        hub={hub}
        relationships={relationships}
        urlMode={urlMode}
        disableEscape={searchModalOpen || guideModalOpen}
        onEnsureGroupLoaded={ensureGroupLoaded}
        onClose={() => setSelectedVideo(null)}
        onSelectTarget={setSelectedVideo}
        onSelectFilter={(filter) => {
          setSelectedVideo(null);
          setCourseInitialSubMode('archive');
          setCourseInitialCategory(filter.category ?? '');
          setCourseInitialEraId(filter.eraId ?? '');
          setCourseInitialMember('');
          navigate({ kind: 'group', groupId: filter.groupId, tab: 'course' });
        }}
        onEnterGroupRoom={(gid) => handleEnterGroup(gid, 'home')}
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
        scopedGroupId={currentGroupId}
        scopedGroupArchive={currentArchive}
        urlMode={urlMode}
        onEnsureGroupLoaded={ensureGroupLoaded}
        onOpenDetail={setSelectedVideo}
        onEnterGroupRoom={(gid) => handleEnterGroup(gid, 'home')}
        onJumpToGlossary={(gid, termKo) => {
          setGlossaryInitialQuery(termKo.split('(')[0].trim());
          navigate({ kind: 'group', groupId: gid, tab: 'glossary' });
        }}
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
    </>
  );
}
