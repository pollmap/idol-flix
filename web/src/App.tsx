import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Loader2, RotateCcw } from 'lucide-react';
import type {
  GroupArchive,
  GroupBundle,
  GroupId,
  GroupMeta,
  GroupPhotoGallery,
  GroupRoomTab,
  HubIndex,
  PhotoItem,
  SelfVarietySeries,
  SyncMeta,
} from './types/idol';
import {
  beginGroupRequestGeneration,
  getAllLoadedGroupBundles,
  getCachedGroupArchiveSync,
  getCachedGroupPhotoGallerySync,
  getCachedTier1Sync,
  isAbortError,
  isCurrentGroupRequestGeneration,
  loadGroupArchive,
  loadGroupBundle,
  loadGroupPhotoGallery,
  loadTier1,
  prefetchGroupBundles,
  retryGroupLoad,
} from './lib/idolDataLoader';
import {
  GROUP_FALLBACK_META,
  ORDERED_GROUP_IDS,
  resolveGroupShortTitle,
} from './lib/formatters';
import { resolvePinnedBiases, useBiasStore } from './lib/biasStore';
import {
  type AppRoute,
  parseHashRoute,
  pushHashRoute,
} from './lib/router';
import { Header, type BiasQuickJumpItem } from './components/Header';
import { ArtistHub } from './components/ArtistHub';
import { GroupRoom } from './components/GroupRoom';
import { MemberDetailPage } from './components/MemberDetailPage';
import { PhotoLightbox } from './components/PhotoLightbox';
import { EpisodeDrawer } from './components/EpisodeDrawer';
import { VideoPlayerModal } from './components/VideoPlayerModal';
import { SearchModal } from './components/SearchModal';
import { type PlayerTarget } from './components/VideoCard';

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
  const [syncMeta, setSyncMeta] = useState<SyncMeta | null>(() => cachedTier1?.syncMeta ?? null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadingHub, setLoadingHub] = useState<boolean>(() => !cachedTier1);

  const [route, setRoute] = useState<AppRoute>(() =>
    typeof window !== 'undefined' ? parseHashRoute(window.location.hash) : { kind: 'hub' }
  );

  const [loadedGroups, setLoadedGroups] = useState<Partial<Record<GroupId, GroupBundle>>>(
    () => getInitialLoadedGroupsMap()
  );
  const [loadedArchives, setLoadedArchives] = useState<Partial<Record<GroupId, GroupArchive>>>({});
  const [loadingArchiveGroupId, setLoadingArchiveGroupId] = useState<GroupId | null>(null);
  const [loadedPhotoGalleries, setLoadedPhotoGalleries] = useState<
    Partial<Record<GroupId, GroupPhotoGallery | null>>
  >({});
  const [loadingPhotoGalleryGroupId, setLoadingPhotoGalleryGroupId] = useState<GroupId | null>(
    null
  );
  const [selectedConceptSetByGroup, setSelectedConceptSetByGroup] = useState<
    Partial<Record<GroupId, string>>
  >({});
  const [errorGroupId, setErrorGroupId] = useState<GroupId | null>(null);
  const [groupErrorMessage, setGroupErrorMessage] = useState<string | null>(null);

  // Stage / Archive filter jump state
  const [stageProgramFilter, setStageProgramFilter] = useState<string>('all');
  const [stageEraFilter, setStageEraFilter] = useState<string>('');
  const [stageMemberFilter, setStageMemberFilter] = useState<string>('');
  const [stageQueryFilter, setStageQueryFilter] = useState<string>('');
  const [archiveQueryFilter, setArchiveQueryFilter] = useState<string>('');

  // Interactive Modals / Drawers
  const [playerTarget, setPlayerTarget] = useState<PlayerTarget | null>(null);
  const [lightboxPhotos, setLightboxPhotos] = useState<PhotoItem[]>([]);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [drawerSeries, setDrawerSeries] = useState<SelfVarietySeries | null>(null);
  const [drawerGroupId, setDrawerGroupId] = useState<GroupId | null>(null);
  const [searchModalOpen, setSearchModalOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const { biases, isBias, toggleBias } = useBiasStore();
  const pinnedBiases = useMemo<BiasQuickJumpItem[]>(
    () =>
      resolvePinnedBiases(biases, groups, loadedGroups).map((b) => ({
        groupId: b.groupId,
        memberId: b.memberId,
        nameKo: b.nameKo,
        portraitPath: b.portraitPath,
      })),
    [biases, groups, loadedGroups]
  );

  const groupAbortRef = useRef<AbortController | null>(null);

  const navigate = useCallback((next: AppRoute) => {
    setRoute(next);
    pushHashRoute(next);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  useEffect(() => {
    const onHashChange = () => {
      setRoute(parseHashRoute(window.location.hash));
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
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
      setSyncMeta(initial.syncMeta);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : '데이터를 불러오지 못했습니다.'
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

  // Prefetch both flagship artists (KiiiKiii & ILLIT)
  useEffect(() => {
    if (!hub || groups.length === 0) return;
    const pending = ORDERED_GROUP_IDS.filter((gid) => !loadedGroups[gid]);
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
  }, [groups.length, hub, loadedGroups]);

  const currentGroupId: GroupId | null =
    route.kind === 'group' || route.kind === 'member' ? route.groupId : null;

  useEffect(() => {
    if (!currentGroupId) return;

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
            err instanceof Error ? err.message : '아티스트 데이터를 불러오지 못했습니다.'
          );
        });
    } else {
      setErrorGroupId(null);
      setGroupErrorMessage(null);
    }

    const cachedArch =
      loadedArchives[currentGroupId] ?? getCachedGroupArchiveSync(currentGroupId);
    const archController = new AbortController();
    if (cachedArch) {
      if (!loadedArchives[currentGroupId]) {
        setLoadedArchives((prev) => ({ ...prev, [currentGroupId]: cachedArch }));
      }
      setLoadingArchiveGroupId(null);
    } else {
      setLoadingArchiveGroupId(currentGroupId);
      void loadGroupArchive(currentGroupId, { signal: archController.signal })
        .then((arch) => {
          setLoadedArchives((prev) => ({ ...prev, [currentGroupId]: arch }));
          setLoadingArchiveGroupId((cur) => (cur === currentGroupId ? null : cur));
        })
        .catch(() => {
          setLoadingArchiveGroupId((cur) => (cur === currentGroupId ? null : cur));
        });
    }

    const hasLoadedGallery = Object.prototype.hasOwnProperty.call(
      loadedPhotoGalleries,
      currentGroupId
    );
    const cachedGallery = getCachedGroupPhotoGallerySync(currentGroupId);
    const galleryController = new AbortController();
    if (hasLoadedGallery) {
      setLoadingPhotoGalleryGroupId(null);
    } else if (cachedGallery !== undefined) {
      setLoadedPhotoGalleries((prev) => ({ ...prev, [currentGroupId]: cachedGallery }));
      setLoadingPhotoGalleryGroupId(null);
    } else {
      setLoadingPhotoGalleryGroupId(currentGroupId);
      void loadGroupPhotoGallery(currentGroupId, { signal: galleryController.signal })
        .then((gallery) => {
          setLoadedPhotoGalleries((prev) => ({ ...prev, [currentGroupId]: gallery }));
          setLoadingPhotoGalleryGroupId((cur) => (cur === currentGroupId ? null : cur));
        })
        .catch(() => {
          setLoadingPhotoGalleryGroupId((cur) => (cur === currentGroupId ? null : cur));
        });
    }

    return () => {
      archController.abort();
      galleryController.abort();
    };
  }, [currentGroupId, loadedArchives, loadedGroups, loadedPhotoGalleries]);

  useEffect(() => {
    if (route.kind === 'hub') {
      document.title = 'KiiiKiii · ILLIT · IVE · IZ*ONE | IDOL ARCHIVE';
      return;
    }
    const meta = groups.find((g) => g.group_id === route.groupId);
    const groupTitle =
      meta?.title_ko ?? GROUP_FALLBACK_META[route.groupId]?.titleKo ?? route.groupId;
    if (route.kind === 'member') {
      const member = meta?.members.find((m) => m.member_id === route.memberId);
      document.title = member
        ? `${member.name_ko} · ${groupTitle} | IDOL ARCHIVE`
        : `${groupTitle} · 멤버 | IDOL ARCHIVE`;
      return;
    }
    document.title = `${groupTitle} | IDOL ARCHIVE`;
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
          err instanceof Error ? err.message : '아티스트 데이터를 불러오지 못했습니다.'
        );
      });
  }, []);

  const handleEnterGroup = useCallback(
    (groupId: GroupId, tab: GroupRoomTab = 'feed') => {
      setStageProgramFilter('all');
      setStageEraFilter('');
      setStageMemberFilter('');
      setStageQueryFilter('');
      setArchiveQueryFilter('');
      navigate({ kind: 'group', groupId, tab });
    },
    [navigate]
  );

  const handleNavigateMember = useCallback(
    (groupId: GroupId, memberId: string) => {
      navigate({ kind: 'member', groupId, memberId });
    },
    [navigate]
  );

  const handleOpenPhoto = useCallback((photos: PhotoItem[], index: number) => {
    if (photos.length === 0) return;
    setLightboxPhotos(photos);
    setLightboxIndex(Math.max(0, Math.min(index, photos.length - 1)));
  }, []);

  const handleOpenEpisodeDrawer = useCallback(
    (groupId: GroupId, series: SelfVarietySeries) => {
      setDrawerGroupId(groupId);
      setDrawerSeries(series);
    },
    []
  );

  const currentGroupMeta = useMemo(
    () => (currentGroupId ? groups.find((g) => g.group_id === currentGroupId) : undefined),
    [currentGroupId, groups]
  );
  const currentBundle = currentGroupId ? loadedGroups[currentGroupId] ?? null : null;
  const currentArchive = currentGroupId
    ? (loadedArchives[currentGroupId] ?? getCachedGroupArchiveSync(currentGroupId) ?? null)
    : null;
  const currentPhotoGallery = currentGroupId
    ? (loadedPhotoGalleries[currentGroupId] ??
      getCachedGroupPhotoGallerySync(currentGroupId) ??
      null)
    : null;
  const currentSelectedConceptSetId = currentGroupId
    ? (selectedConceptSetByGroup[currentGroupId] ?? null)
    : null;

  const handleSelectConceptSet = useCallback((groupId: GroupId, setId: string) => {
    setSelectedConceptSetByGroup((prev) => ({ ...prev, [groupId]: setId }));
  }, []);

  const drawerEpisodes = useMemo(() => {
    if (!drawerGroupId || !drawerSeries) return [];
    const b = loadedGroups[drawerGroupId];
    if (!b) return [];
    return b.catalog.videos.filter(
      (v) =>
        v.series_id === drawerSeries.series_id ||
        drawerSeries.episode_video_ids.includes(v.video_id)
    );
  }, [drawerGroupId, drawerSeries, loadedGroups]);

  if (loadingHub) {
    return (
      <div className="min-h-screen bg-[#0C0C0E] flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <Loader2 className="w-6 h-6 animate-spin text-[#A4A4AE] mx-auto" />
          <p className="text-[13.5px] font-medium text-[#A4A4AE]">불러오는 중...</p>
        </div>
      </div>
    );
  }

  if (loadError || !hub) {
    return (
      <div className="min-h-screen bg-[#0C0C0E] flex items-center justify-center p-6">
        <div className="w-full max-w-[380px] rounded-2xl bg-[#131316] p-6 text-center space-y-4">
          <h1 className="text-[16px] font-bold text-[#F5F5F2]">데이터를 불러오지 못했습니다</h1>
          <p className="text-[12.5px] text-[#767680] leading-relaxed">
            {loadError ?? 'groups.json · hub_index.json'}
          </p>
          <button
            type="button"
            onClick={() => void fetchInitialTier1(true)}
            className="w-full min-h-[42px] rounded-full bg-white hover:bg-white/90 text-[#0C0C0E] text-[13px] font-semibold transition-colors cursor-pointer"
          >
            다시 불러오기
          </button>
        </div>
      </div>
    );
  }

  const activePlayerGroupId = playerTarget?.groupId ?? currentGroupId;
  const activePlayerArchive = activePlayerGroupId
    ? (loadedArchives[activePlayerGroupId] ??
      getCachedGroupArchiveSync(activePlayerGroupId) ??
      null)
    : null;

  return (
    <div className="min-h-screen bg-[#0C0C0E] text-[#F5F5F2] flex flex-col">
      <Header
        activeGroupId={currentGroupId}
        groups={groups}
        pinnedBiases={pinnedBiases}
        onNavigateHub={() => navigate({ kind: 'hub' })}
        onNavigateGroup={(gid) => handleEnterGroup(gid, 'feed')}
        onNavigateMember={handleNavigateMember}
        onOpenSearch={() => setSearchModalOpen(true)}
      />

      <div className="flex-1">
        {route.kind === 'hub' && (
          <ArtistHub
            groups={groups}
            hub={hub}
            syncMeta={syncMeta}
            loadedGroups={loadedGroups}
            onEnterGroup={handleEnterGroup}
            onNavigateMember={handleNavigateMember}
            onOpenPlayer={setPlayerTarget}
            onOpenPhoto={handleOpenPhoto}
          />
        )}

        {(route.kind === 'group' || route.kind === 'member') &&
          (!currentBundle || !currentGroupMeta ? (
            <div className="max-w-[640px] mx-auto px-4 py-24 text-center space-y-4">
              {errorGroupId === route.groupId ? (
                <div className="space-y-3">
                  <AlertCircle className="w-6 h-6 text-[#F5F5F2] mx-auto" />
                  <p className="text-[15px] font-semibold text-[#F5F5F2]">
                    {resolveGroupShortTitle(route.groupId, groups)} 데이터를 불러오지 못했습니다.
                  </p>
                  <p className="text-[12.5px] text-[#767680]">{groupErrorMessage}</p>
                  <button
                    type="button"
                    onClick={() => handleRetryGroup(route.groupId)}
                    className="min-h-[38px] px-5 rounded-full bg-white text-[#0C0C0E] text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>다시 불러오기</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <Loader2 className="w-6 h-6 animate-spin text-[#A4A4AE] mx-auto" />
                  <p className="text-[13.5px] text-[#A4A4AE]">
                    {resolveGroupShortTitle(route.groupId, groups)} 불러오는 중...
                  </p>
                </div>
              )}
            </div>
          ) : route.kind === 'group' ? (
            <GroupRoom
              key={route.groupId}
              groupId={route.groupId}
              groupMeta={currentGroupMeta}
              bundle={currentBundle}
              archive={currentArchive}
              loadingArchive={loadingArchiveGroupId === route.groupId}
              photoGallery={currentPhotoGallery}
              loadingPhotoGallery={loadingPhotoGalleryGroupId === route.groupId}
              selectedConceptSetId={currentSelectedConceptSetId}
              onSelectConceptSet={(setId) => handleSelectConceptSet(route.groupId, setId)}
              groups={groups}
              syncMeta={syncMeta}
              activeTab={route.tab}
              initialStageProgram={stageProgramFilter}
              initialStageEra={stageEraFilter}
              initialStageMember={stageMemberFilter}
              initialStageQuery={stageQueryFilter}
              initialArchiveQuery={archiveQueryFilter}
              onTabChange={(tab) =>
                navigate({ kind: 'group', groupId: route.groupId, tab })
              }
              onNavigateMember={(mid) => handleNavigateMember(route.groupId, mid)}
              onOpenPlayer={setPlayerTarget}
              onOpenPhoto={handleOpenPhoto}
              onOpenEpisodeDrawer={(series) =>
                handleOpenEpisodeDrawer(route.groupId, series)
              }
              onJumpToStagesWithFilter={(opts) => {
                setStageProgramFilter(opts.program ?? 'all');
                setStageEraFilter(opts.eraId ?? '');
                setStageMemberFilter(opts.member ?? '');
                setStageQueryFilter(opts.query ?? '');
                navigate({ kind: 'group', groupId: route.groupId, tab: 'stages' });
              }}
            />
          ) : (
            <MemberDetailPage
              groupId={route.groupId}
              memberId={route.memberId}
              groupMeta={currentGroupMeta}
              bundle={currentBundle}
              archive={currentArchive}
              photoGallery={currentPhotoGallery}
              loadingPhotoGallery={loadingPhotoGalleryGroupId === route.groupId}
              selectedConceptSetId={currentSelectedConceptSetId}
              onSelectConceptSet={(setId) => handleSelectConceptSet(route.groupId, setId)}
              groups={groups}
              isBias={isBias(route.groupId, route.memberId)}
              onToggleBias={() => toggleBias(route.groupId, route.memberId)}
              onBack={() => handleEnterGroup(route.groupId, 'members')}
              onNavigateMember={(mid) => handleNavigateMember(route.groupId, mid)}
              onOpenPlayer={setPlayerTarget}
              onOpenPhoto={handleOpenPhoto}
            />
          ))}
      </div>

      <footer className="ed-hairline-t py-6 px-4 sm:px-6 text-[12px] text-[#767680]">
        <div className="max-w-[1320px] mx-auto flex flex-wrap items-center justify-between gap-2">
          <span>IDOL ARCHIVE · KiiiKiii · ILLIT · IVE · IZ*ONE</span>
          {syncMeta?.synced_at_kst && (
            <span className="tabular-nums">업데이트 {syncMeta.synced_at_kst}</span>
          )}
        </div>
      </footer>

      <VideoPlayerModal
        target={playerTarget}
        loadedGroups={loadedGroups}
        groupArchive={activePlayerArchive}
        groups={groups}
        disableEscape={searchModalOpen || lightboxIndex !== null || drawerSeries !== null}
        onEnsureGroupLoaded={ensureGroupLoaded}
        onClose={() => setPlayerTarget(null)}
        onSelectTarget={setPlayerTarget}
        onNavigateMember={handleNavigateMember}
        onJumpToArchiveTerm={(gid, termKo) => {
          setArchiveQueryFilter(termKo.split('(')[0].trim());
          navigate({ kind: 'group', groupId: gid, tab: 'archive' });
        }}
      />

      <PhotoLightbox
        photos={lightboxPhotos}
        activeIndex={lightboxIndex}
        groups={groups}
        onClose={() => setLightboxIndex(null)}
        onChangeIndex={setLightboxIndex}
        onNavigateMember={handleNavigateMember}
      />

      <EpisodeDrawer
        isOpen={Boolean(drawerSeries && drawerGroupId)}
        series={drawerSeries}
        episodes={drawerEpisodes}
        groupId={drawerGroupId ?? 'kiiikiii'}
        onClose={() => setDrawerSeries(null)}
        onOpenPlayer={setPlayerTarget}
      />

      <SearchModal
        isOpen={searchModalOpen}
        onClose={() => setSearchModalOpen(false)}
        query={searchQuery}
        onQueryChange={setSearchQuery}
        groups={groups}
        loadedGroups={loadedGroups}
        loadedArchives={loadedArchives}
        scopedGroupId={currentGroupId}
        onEnsureGroupLoaded={ensureGroupLoaded}
        onOpenPlayer={setPlayerTarget}
        onOpenPhoto={(photo) => handleOpenPhoto([photo], 0)}
        onNavigateMember={handleNavigateMember}
        onNavigateGroupTab={(gid, tab, queryHint) => {
          if (tab === 'archive' && queryHint) {
            setArchiveQueryFilter(queryHint);
          }
          navigate({ kind: 'group', groupId: gid, tab });
        }}
      />
    </div>
  );
}
