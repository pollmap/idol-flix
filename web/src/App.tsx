import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Loader2, RotateCcw } from 'lucide-react';
import type {
  GroupArchive,
  GroupBundle,
  GroupFancams,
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
  getCachedGroupFancamsSync,
  getCachedGroupPhotoGallerySync,
  getCachedTier1Sync,
  isAbortError,
  isCurrentGroupRequestGeneration,
  loadGroupArchive,
  loadGroupBundle,
  loadGroupFancams,
  loadGroupPhotoGallery,
  loadTier1,
  prefetchGroupBundles,
  retryGroupLoad,
} from './lib/idolDataLoader';
import {
  GROUP_FALLBACK_META,
  resolveGroupShortTitle,
} from './lib/formatters';
import { resolvePinnedBiases, useBiasStore } from './lib/biasStore';
import {
  type AppRoute,
  parseHashRoute,
  pushHashRoute,
} from './lib/router';
import { resolveSeriesEpisodes } from './lib/youtubeLink';
import { Header, type BiasQuickJumpItem } from './components/Header';
import { ArtistHub } from './components/ArtistHub';
import { GroupRoom } from './components/GroupRoom';
import { MemberDetailPage } from './components/MemberDetailPage';
import { PhotoLightbox } from './components/PhotoLightbox';
import { EpisodeDrawer } from './components/EpisodeDrawer';
import { SearchModal } from './components/SearchModal';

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
  const [loadedFancams, setLoadedFancams] = useState<Partial<Record<GroupId, GroupFancams>>>({});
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

  // Stage / Photo / Archive filter jump state
  const [stageProgramFilter, setStageProgramFilter] = useState<string>('all');
  const [stageEraFilter, setStageEraFilter] = useState<string>('');
  const [stageMemberFilter, setStageMemberFilter] = useState<string>('');
  const [stageQueryFilter, setStageQueryFilter] = useState<string>('');
  const [photoQueryFilter, setPhotoQueryFilter] = useState<string>('');
  const [archiveQueryFilter, setArchiveQueryFilter] = useState<string>('');

  // Interactive Modals / Drawers (Photos & Series Episode List only — videos hand off directly to YouTube)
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

  // On Hub, only prefetch lightweight Tier-2 bundles for groups with pinned biases (max 2)
  useEffect(() => {
    if (!hub || groups.length === 0 || route.kind !== 'hub') return;
    const biasGroupIds = Array.from(new Set(biases.map((b) => b.groupId))).slice(0, 2);
    const pending = biasGroupIds.filter((gid) => !loadedGroups[gid]);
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
  }, [biases, groups.length, hub, loadedGroups, route.kind]);

  const currentGroupId: GroupId | null =
    route.kind === 'group' || route.kind === 'member' ? route.groupId : null;

  // Tier-2 core bundle loading on group/member entry (~250 KB, excludes heavy Tier-3 files)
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
  }, [currentGroupId, loadedGroups]);

  // Tier-3 on-demand lazy loading: fancams.json, archive.json, photos_gallery.json
  // Strictly deferred until a tab/view that requires them is opened (keeps feed < 350 KB).
  const needsFancams =
    Boolean(currentGroupId) &&
    (route.kind === 'member' ||
      (route.kind === 'group' && (route.tab === 'fancams' || route.tab === 'members')) ||
      searchModalOpen);
  const needsArchive =
    Boolean(currentGroupId) &&
    (route.kind === 'member' ||
      (route.kind === 'group' &&
        (route.tab === 'stages' || route.tab === 'eras' || route.tab === 'members')) ||
      Boolean(drawerSeries) ||
      searchModalOpen);
  const needsPhotoGallery =
    Boolean(currentGroupId) &&
    (route.kind === 'member' ||
      (route.kind === 'group' &&
        (route.tab === 'photos' || route.tab === 'members' || route.tab === 'eras')));

  useEffect(() => {
    if (!currentGroupId || !needsFancams) return;
    const cached =
      loadedFancams[currentGroupId] ?? getCachedGroupFancamsSync(currentGroupId);
    if (cached) {
      if (!loadedFancams[currentGroupId]) {
        setLoadedFancams((prev) => ({ ...prev, [currentGroupId]: cached }));
      }
      return;
    }
    const controller = new AbortController();
    void loadGroupFancams(currentGroupId, { signal: controller.signal })
      .then((fancams) => {
        setLoadedFancams((prev) => ({ ...prev, [currentGroupId]: fancams }));
      })
      .catch(() => {});
    return () => controller.abort();
  }, [currentGroupId, loadedFancams, needsFancams]);

  useEffect(() => {
    const targetGroupId = drawerGroupId ?? currentGroupId;
    if (!targetGroupId || !needsArchive) {
      setLoadingArchiveGroupId(null);
      return;
    }
    const cachedArch =
      loadedArchives[targetGroupId] ?? getCachedGroupArchiveSync(targetGroupId);
    if (cachedArch) {
      if (!loadedArchives[targetGroupId]) {
        setLoadedArchives((prev) => ({ ...prev, [targetGroupId]: cachedArch }));
      }
      setLoadingArchiveGroupId(null);
      return;
    }
    const archController = new AbortController();
    setLoadingArchiveGroupId(targetGroupId);
    void loadGroupArchive(targetGroupId, { signal: archController.signal })
      .then((arch) => {
        setLoadedArchives((prev) => ({ ...prev, [targetGroupId]: arch }));
        setLoadingArchiveGroupId((cur) => (cur === targetGroupId ? null : cur));
      })
      .catch(() => {
        setLoadingArchiveGroupId((cur) => (cur === targetGroupId ? null : cur));
      });
    return () => archController.abort();
  }, [currentGroupId, drawerGroupId, loadedArchives, needsArchive]);

  useEffect(() => {
    if (!currentGroupId || !needsPhotoGallery) {
      setLoadingPhotoGalleryGroupId(null);
      return;
    }
    const hasLoadedGallery = Object.prototype.hasOwnProperty.call(
      loadedPhotoGalleries,
      currentGroupId
    );
    const cachedGallery = getCachedGroupPhotoGallerySync(currentGroupId);
    if (hasLoadedGallery) {
      setLoadingPhotoGalleryGroupId(null);
      return;
    }
    if (cachedGallery !== undefined) {
      setLoadedPhotoGalleries((prev) => ({ ...prev, [currentGroupId]: cachedGallery }));
      setLoadingPhotoGalleryGroupId(null);
      return;
    }
    const galleryController = new AbortController();
    setLoadingPhotoGalleryGroupId(currentGroupId);
    void loadGroupPhotoGallery(currentGroupId, { signal: galleryController.signal })
      .then((gallery) => {
        setLoadedPhotoGalleries((prev) => ({ ...prev, [currentGroupId]: gallery }));
        setLoadingPhotoGalleryGroupId((cur) => (cur === currentGroupId ? null : cur));
      })
      .catch(() => {
        setLoadingPhotoGalleryGroupId((cur) => (cur === currentGroupId ? null : cur));
      });
    return () => galleryController.abort();
  }, [currentGroupId, loadedPhotoGalleries, needsPhotoGallery]);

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
      setPhotoQueryFilter('');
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
  const rawCurrentBundle = currentGroupId ? loadedGroups[currentGroupId] ?? null : null;
  const currentFancams = currentGroupId
    ? (loadedFancams[currentGroupId] ?? getCachedGroupFancamsSync(currentGroupId) ?? null)
    : null;
  const currentBundle = useMemo(() => {
    if (!rawCurrentBundle) return null;
    if (
      currentFancams &&
      currentFancams.items.length > 0 &&
      rawCurrentBundle.fancams.items.length === 0
    ) {
      return {
        ...rawCurrentBundle,
        fancams: currentFancams,
      };
    }
    return rawCurrentBundle;
  }, [currentFancams, rawCurrentBundle]);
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
    const arch = loadedArchives[drawerGroupId] ?? getCachedGroupArchiveSync(drawerGroupId);
    return resolveSeriesEpisodes(drawerSeries, b.catalog.videos, arch?.items);
  }, [drawerGroupId, drawerSeries, loadedArchives, loadedGroups]);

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
            loadedPhotoGalleries={loadedPhotoGalleries}
            onEnterGroup={handleEnterGroup}
            onNavigateMember={handleNavigateMember}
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
              initialPhotoQuery={photoQueryFilter}
              initialArchiveQuery={archiveQueryFilter}
              onTabChange={(tab) =>
                navigate({ kind: 'group', groupId: route.groupId, tab })
              }
              onNavigateMember={(mid) => handleNavigateMember(route.groupId, mid)}
              onNavigateCrossGroupMember={handleNavigateMember}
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
              onNavigateCrossGroupMember={handleNavigateMember}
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
      />

      <SearchModal
        isOpen={searchModalOpen}
        onClose={() => setSearchModalOpen(false)}
        query={searchQuery}
        onQueryChange={setSearchQuery}
        groups={groups}
        loadedGroups={loadedGroups}
        loadedArchives={loadedArchives}
        loadedPhotoGalleries={loadedPhotoGalleries}
        scopedGroupId={currentGroupId}
        onEnsureGroupLoaded={ensureGroupLoaded}
        onOpenPhoto={(photo) => handleOpenPhoto([photo], 0)}
        onNavigateMember={handleNavigateMember}
        onNavigateGroupTab={(gid, tab, queryHint) => {
          if (tab === 'archive' && queryHint) {
            setArchiveQueryFilter(queryHint);
          } else if (tab === 'photos' && queryHint) {
            setPhotoQueryFilter(queryHint);
          } else if (tab === 'stages' && queryHint) {
            setStageProgramFilter('all');
            setStageEraFilter('');
            setStageMemberFilter('');
            setStageQueryFilter(queryHint);
          }
          navigate({ kind: 'group', groupId: gid, tab });
        }}
      />
    </div>
  );
}
