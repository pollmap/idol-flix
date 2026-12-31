import type {
  GlossaryEntry,
  GroupArchive,
  GroupBundle,
  GroupCatalog,
  GroupConceptSets,
  GroupFancams,
  GroupId,
  GroupLiveFeed,
  GroupMeta,
  GroupPhotoGallery,
  GroupPhotos,
  GroupRoadmap,
  HubIndex,
  IdolEra,
  IdolVideo,
  InitialHubData,
  MemberDetailProfile,
  SearchIndexEntry,
  SelfVarietySeries,
  SyncMeta,
  VideoCategory,
} from '../types/idol';
import { ORDERED_GROUP_IDS } from './formatters';

interface GroupBundleIndex {
  videosById: Map<string, IdolVideo>;
  erasById: Map<string, IdolEra>;
  seriesById: Map<string, SelfVarietySeries>;
  glossaryById: Map<string, GlossaryEntry>;
  videosByEraId: Map<string, IdolVideo[]>;
}

const VALID_GROUP_SET = new Set<string>(ORDERED_GROUP_IDS);

let cachedTier1: InitialHubData | null = null;
let inFlightTier1: Promise<InitialHubData> | null = null;

let cachedSearchIndex: SearchIndexEntry[] | null = null;
let inFlightSearchIndex: Promise<SearchIndexEntry[]> | null = null;

const groupCache = new Map<GroupId, GroupBundle>();
const inFlightGroups = new Map<GroupId, Promise<GroupBundle>>();
const groupIndexCache = new WeakMap<GroupBundle, GroupBundleIndex>();

const archiveCache = new Map<GroupId, GroupArchive>();
const inFlightArchives = new Map<GroupId, Promise<GroupArchive>>();

const fancamsCache = new Map<GroupId, GroupFancams>();
const inFlightFancams = new Map<GroupId, Promise<GroupFancams>>();

const photoGalleryCache = new Map<GroupId, GroupPhotoGallery | null>();
const inFlightPhotoGalleries = new Map<GroupId, Promise<GroupPhotoGallery | null>>();

let groupSwitchGeneration = 0;

function createEmptyCategoryCounts(): Record<VideoCategory, number> {
  return {
    self_variety: 0,
    mv_concept: 0,
    stage_perf: 0,
    live_vocal: 0,
    guest_variety: 0,
    behind_live: 0,
    meme_viral: 0,
    shorts_challenge: 0,
  };
}

function createEmptyGroupArchive(groupId: GroupId): GroupArchive {
  return {
    group_id: groupId,
    total_count: 0,
    category_counts: createEmptyCategoryCounts(),
    items: [],
  };
}

export function resolveBaseUrl(): string {
  const rawBase =
    typeof import.meta !== 'undefined' &&
    import.meta.env &&
    typeof import.meta.env.BASE_URL === 'string'
      ? import.meta.env.BASE_URL
      : '/';
  return rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
}

function createAbortError(): Error {
  if (typeof DOMException !== 'undefined') {
    return new DOMException('요청이 취소되었습니다.', 'AbortError');
  }
  const err = new Error('요청이 취소되었습니다.');
  err.name = 'AbortError';
  return err;
}

export function isAbortError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  return (error as { name?: string }).name === 'AbortError';
}

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal,
  });
  if (!response.ok) {
    throw new Error(`데이터를 불러오지 못했습니다 (${response.status}): ${url}`);
  }
  return (await response.json()) as T;
}

async function fetchOptionalJson<T>(url: string, signal?: AbortSignal): Promise<T | undefined> {
  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal,
    });
    if (!response.ok) return undefined;
    return (await response.json()) as T;
  } catch {
    return undefined;
  }
}

function buildGroupIndex(bundle: GroupBundle): GroupBundleIndex {
  const videosById = new Map<string, IdolVideo>();
  const erasById = new Map<string, IdolEra>();
  const seriesById = new Map<string, SelfVarietySeries>();
  const glossaryById = new Map<string, GlossaryEntry>();
  const videosByEraId = new Map<string, IdolVideo[]>();

  for (const era of bundle.eras) {
    erasById.set(era.era_id, era);
  }
  for (const s of bundle.catalog.self_variety_series) {
    seriesById.set(s.series_id, s);
  }
  for (const g of bundle.glossary) {
    glossaryById.set(g.entry_id, g);
  }
  for (const v of bundle.catalog.videos) {
    videosById.set(v.video_id, v);
    const list = videosByEraId.get(v.era_id);
    if (list) list.push(v);
    else videosByEraId.set(v.era_id, [v]);
  }

  return {
    videosById,
    erasById,
    seriesById,
    glossaryById,
    videosByEraId,
  };
}

function getGroupIndex(bundle?: GroupBundle): GroupBundleIndex | null {
  if (!bundle) return null;
  let idx = groupIndexCache.get(bundle);
  if (!idx) {
    idx = buildGroupIndex(bundle);
    groupIndexCache.set(bundle, idx);
  }
  return idx;
}

function raceWithSignal<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(createAbortError());
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(createAbortError());
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

function filterActiveGroups(groups: GroupMeta[]): GroupMeta[] {
  return groups
    .filter((g) => VALID_GROUP_SET.has(g.group_id))
    .sort(
      (a, b) =>
        ORDERED_GROUP_IDS.indexOf(a.group_id) - ORDERED_GROUP_IDS.indexOf(b.group_id)
    );
}

function buildFallbackMembersFromMeta(meta?: GroupMeta): MemberDetailProfile[] {
  if (!meta) return [];
  return meta.members.map((m) => ({
    member_id: m.member_id,
    name_ko: m.name_ko,
    name_en: m.name_en,
    full_name_ko: m.name_ko,
    birth_date: `${m.birth_year}`,
    birth_year: m.birth_year,
    birth_place: '',
    nationality: '',
    position_ko: m.position_ko,
    portrait_path: m.portrait_path || `media/${meta.group_id}/members/${m.member_id}/avatar.jpg`,
    hero_photo_path:
      m.hero_photo_path || `media/${meta.group_id}/members/${m.member_id}/01.jpg`,
    nicknames: m.nicknames ?? [],
    signature_hook_ko: m.signature_hook_ko,
    vocal_performance_note_ko: '',
    variety_character_note_ko: '',
    solo_highlights: [],
    career_milestones: [],
    sources: [],
  }));
}

export async function loadTier1(forceReload = false): Promise<InitialHubData> {
  if (!forceReload && cachedTier1) {
    return cachedTier1;
  }
  if (!forceReload && inFlightTier1) {
    return inFlightTier1;
  }

  const base = resolveBaseUrl();
  const dataPrefix = `${base}data`;

  inFlightTier1 = (async () => {
    try {
      const [rawGroups, hub, syncMeta] = await Promise.all([
        fetchJson<GroupMeta[]>(`${dataPrefix}/groups.json`),
        fetchJson<HubIndex>(`${dataPrefix}/hub_index.json`),
        fetchOptionalJson<SyncMeta>(`${dataPrefix}/sync_meta.json`),
      ]);
      const groups = filterActiveGroups(rawGroups);
      const payload: InitialHubData = {
        groups,
        hub,
        syncMeta: syncMeta ?? null,
      };
      cachedTier1 = payload;
      return payload;
    } finally {
      inFlightTier1 = null;
    }
  })();

  return inFlightTier1;
}

export async function loadSearchIndex(options?: {
  signal?: AbortSignal;
  forceReload?: boolean;
}): Promise<SearchIndexEntry[]> {
  const signal = options?.signal;
  if (signal?.aborted) {
    throw createAbortError();
  }

  const forceReload = options?.forceReload ?? false;
  if (!forceReload && cachedSearchIndex) {
    return cachedSearchIndex;
  }
  if (!forceReload && inFlightSearchIndex) {
    return raceWithSignal(inFlightSearchIndex, signal);
  }

  const base = resolveBaseUrl();
  const url = `${base}data/search_index.json`;

  const fetchPromise = (async () => {
    try {
      const raw = await fetchJson<SearchIndexEntry[] | { items?: SearchIndexEntry[] }>(url);
      const arr = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : [];
      const filtered = arr.filter((item) => VALID_GROUP_SET.has(item.group_id));
      cachedSearchIndex = filtered;
      return filtered;
    } finally {
      inFlightSearchIndex = null;
    }
  })();

  inFlightSearchIndex = fetchPromise;
  return raceWithSignal(fetchPromise, signal);
}

export async function loadGroupBundle(
  groupId: GroupId,
  options?: { signal?: AbortSignal; forceReload?: boolean }
): Promise<GroupBundle> {
  const signal = options?.signal;
  if (signal?.aborted) {
    throw createAbortError();
  }

  const forceReload = options?.forceReload ?? false;
  if (!forceReload) {
    const cached = groupCache.get(groupId);
    if (cached) return cached;
    const existing = inFlightGroups.get(groupId);
    if (existing) return raceWithSignal(existing, signal);
  }

  const base = resolveBaseUrl();
  const groupPrefix = `${base}data/groups/${encodeURIComponent(groupId)}`;

  const fetchPromise = (async () => {
    try {
      const [
        catalog,
        eras,
        roadmap,
        glossary,
        membersRaw,
        photosPreviewRaw,
        conceptSetsRaw,
        liveFeedRaw,
      ] = await Promise.all([
        fetchJson<GroupCatalog>(`${groupPrefix}/catalog.json`),
        fetchJson<IdolEra[]>(`${groupPrefix}/eras.json`),
        fetchOptionalJson<GroupRoadmap>(`${groupPrefix}/roadmap.json`),
        fetchJson<GlossaryEntry[]>(`${groupPrefix}/lore_glossary.json`),
        fetchOptionalJson<MemberDetailProfile[] | { items?: MemberDetailProfile[] }>(
          `${groupPrefix}/members.json`
        ),
        fetchOptionalJson<GroupPhotoGallery>(`${groupPrefix}/photos_preview.json`),
        fetchOptionalJson<GroupConceptSets>(`${groupPrefix}/concept_sets.json`),
        fetchOptionalJson<GroupLiveFeed>(`${groupPrefix}/live_feed.json`),
      ]);

      // Only fall back to legacy photos.json when compact V8 photos_preview.json is absent
      const photosRaw = photosPreviewRaw
        ? undefined
        : await fetchOptionalJson<GroupPhotos>(`${groupPrefix}/photos.json`);

      const meta = cachedTier1?.groups.find((g) => g.group_id === groupId);
      const membersList = Array.isArray(membersRaw)
        ? membersRaw
        : Array.isArray(membersRaw?.items)
          ? membersRaw.items
          : buildFallbackMembersFromMeta(meta);

      const cachedFancams = fancamsCache.get(groupId);
      const bundle: GroupBundle = {
        group_id: groupId,
        meta,
        catalog,
        eras,
        members: membersList,
        fancams: cachedFancams ?? { group_id: groupId, total_count: 0, items: [] },
        photos: photosRaw ?? { group_id: groupId, total_count: 0, items: [] },
        photosPreview: photosPreviewRaw ?? null,
        conceptSets: conceptSetsRaw ?? null,
        liveFeed: liveFeedRaw ?? null,
        roadmap: {
          group_id: groupId,
          steps: roadmap?.steps ?? [],
          chemistry_pairs: roadmap?.chemistry_pairs ?? [],
        },
        glossary,
      };
      groupCache.set(groupId, bundle);
      groupIndexCache.set(bundle, buildGroupIndex(bundle));
      return bundle;
    } finally {
      inFlightGroups.delete(groupId);
    }
  })();

  inFlightGroups.set(groupId, fetchPromise);
  return raceWithSignal(fetchPromise, signal);
}

export async function loadGroupArchive(
  groupId: GroupId,
  options?: { signal?: AbortSignal; forceReload?: boolean }
): Promise<GroupArchive> {
  const signal = options?.signal;
  if (signal?.aborted) {
    throw createAbortError();
  }

  const forceReload = options?.forceReload ?? false;
  if (!forceReload) {
    const cached = archiveCache.get(groupId);
    if (cached) return cached;
    const existing = inFlightArchives.get(groupId);
    if (existing) return raceWithSignal(existing, signal);
  }

  const base = resolveBaseUrl();
  const url = `${base}data/groups/${encodeURIComponent(groupId)}/archive.json`;

  const fetchPromise = (async () => {
    try {
      const response = await fetch(url, {
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) {
        const empty = createEmptyGroupArchive(groupId);
        archiveCache.set(groupId, empty);
        return empty;
      }
      const parsed = (await response.json()) as GroupArchive;
      const normalized: GroupArchive = {
        group_id: parsed.group_id ?? groupId,
        total_count:
          typeof parsed.total_count === 'number'
            ? parsed.total_count
            : Array.isArray(parsed.items)
              ? parsed.items.length
              : 0,
        category_counts: {
          ...createEmptyCategoryCounts(),
          ...(parsed.category_counts ?? {}),
        },
        items: Array.isArray(parsed.items) ? parsed.items : [],
      };
      archiveCache.set(groupId, normalized);
      return normalized;
    } catch {
      const empty = createEmptyGroupArchive(groupId);
      archiveCache.set(groupId, empty);
      return empty;
    } finally {
      inFlightArchives.delete(groupId);
    }
  })();

  inFlightArchives.set(groupId, fetchPromise);
  return raceWithSignal(fetchPromise, signal);
}

export async function loadGroupFancams(
  groupId: GroupId,
  options?: { signal?: AbortSignal; forceReload?: boolean }
): Promise<GroupFancams> {
  const signal = options?.signal;
  if (signal?.aborted) {
    throw createAbortError();
  }

  const forceReload = options?.forceReload ?? false;
  if (!forceReload) {
    const cached = fancamsCache.get(groupId);
    if (cached) return cached;
    const existing = inFlightFancams.get(groupId);
    if (existing) return raceWithSignal(existing, signal);
  }

  const base = resolveBaseUrl();
  const url = `${base}data/groups/${encodeURIComponent(groupId)}/fancams.json`;

  const fetchPromise = (async () => {
    try {
      const response = await fetch(url, {
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) {
        const empty: GroupFancams = { group_id: groupId, total_count: 0, items: [] };
        fancamsCache.set(groupId, empty);
        return empty;
      }
      const parsed = (await response.json()) as GroupFancams;
      const items = Array.isArray(parsed.items) ? parsed.items : [];
      const normalized: GroupFancams = {
        group_id: parsed.group_id ?? groupId,
        total_count: typeof parsed.total_count === 'number' ? parsed.total_count : items.length,
        items,
      };
      fancamsCache.set(groupId, normalized);
      return normalized;
    } catch {
      const empty: GroupFancams = { group_id: groupId, total_count: 0, items: [] };
      fancamsCache.set(groupId, empty);
      return empty;
    } finally {
      inFlightFancams.delete(groupId);
    }
  })();

  inFlightFancams.set(groupId, fetchPromise);
  return raceWithSignal(fetchPromise, signal);
}

export async function loadGroupPhotoGallery(
  groupId: GroupId,
  options?: { signal?: AbortSignal; forceReload?: boolean }
): Promise<GroupPhotoGallery | null> {
  const signal = options?.signal;
  if (signal?.aborted) {
    throw createAbortError();
  }

  const forceReload = options?.forceReload ?? false;
  if (!forceReload) {
    if (photoGalleryCache.has(groupId)) {
      return photoGalleryCache.get(groupId) ?? null;
    }
    const existing = inFlightPhotoGalleries.get(groupId);
    if (existing) return raceWithSignal(existing, signal);
  }

  const base = resolveBaseUrl();
  const url = `${base}data/groups/${encodeURIComponent(groupId)}/photos_gallery.json`;

  const fetchPromise = (async () => {
    try {
      const response = await fetch(url, {
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) {
        photoGalleryCache.set(groupId, null);
        return null;
      }
      const parsed = (await response.json()) as GroupPhotoGallery;
      const items = Array.isArray(parsed.items) ? parsed.items : [];
      const normalized: GroupPhotoGallery = {
        group_id: parsed.group_id ?? groupId,
        updated_at: parsed.updated_at,
        total_count:
          typeof parsed.total_count === 'number' ? parsed.total_count : items.length,
        real_photo_count: parsed.real_photo_count,
        video_still_count: parsed.video_still_count,
        counts_by_member: parsed.counts_by_member ?? {},
        counts_by_member_real: parsed.counts_by_member_real,
        counts_by_member_solo_real: parsed.counts_by_member_solo_real,
        counts_by_photo_type: parsed.counts_by_photo_type,
        counts_by_shot_scope: parsed.counts_by_shot_scope,
        counts_by_category: parsed.counts_by_category ?? {},
        items,
      };
      photoGalleryCache.set(groupId, normalized);
      return normalized;
    } catch {
      photoGalleryCache.set(groupId, null);
      return null;
    } finally {
      inFlightPhotoGalleries.delete(groupId);
    }
  })();

  inFlightPhotoGalleries.set(groupId, fetchPromise);
  return raceWithSignal(fetchPromise, signal);
}

export async function prefetchGroupBundles(
  groupIds: readonly GroupId[],
  concurrency = 2
): Promise<void> {
  const pending = groupIds.filter(
    (id) => !groupCache.has(id) && !inFlightGroups.has(id)
  );
  if (pending.length === 0) return;

  let cursor = 0;
  const workerCount = Math.min(Math.max(1, concurrency), pending.length);
  const runWorker = async () => {
    while (cursor < pending.length) {
      const nextId = pending[cursor];
      cursor += 1;
      try {
        await loadGroupBundle(nextId);
      } catch {
        // Prefetch failures are non-fatal
      }
    }
  };
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
}

export async function retryGroupLoad(
  groupId: GroupId,
  options?: { signal?: AbortSignal }
): Promise<GroupBundle> {
  groupCache.delete(groupId);
  inFlightGroups.delete(groupId);
  return loadGroupBundle(groupId, { signal: options?.signal, forceReload: true });
}

export function beginGroupRequestGeneration(): number {
  groupSwitchGeneration += 1;
  return groupSwitchGeneration;
}

export function isCurrentGroupRequestGeneration(generation: number): boolean {
  return generation === groupSwitchGeneration;
}

export function getCachedTier1Sync(): InitialHubData | null {
  return cachedTier1;
}

export function getCachedSearchIndexSync(): SearchIndexEntry[] | null {
  return cachedSearchIndex;
}

export function getCachedGroupBundleSync(groupId: GroupId): GroupBundle | undefined {
  return groupCache.get(groupId);
}

export function getCachedGroupArchiveSync(groupId: GroupId): GroupArchive | undefined {
  return archiveCache.get(groupId);
}

export function getCachedGroupFancamsSync(groupId: GroupId): GroupFancams | undefined {
  return fancamsCache.get(groupId);
}

export function getCachedGroupPhotoGallerySync(
  groupId: GroupId
): GroupPhotoGallery | null | undefined {
  return photoGalleryCache.get(groupId);
}

export function getAllLoadedGroupBundles(): GroupBundle[] {
  return Array.from(groupCache.values());
}

export function setTier1ForTest(
  groups: GroupMeta[],
  hub: HubIndex,
  syncMeta: SyncMeta | null = null
): void {
  cachedTier1 = {
    groups: filterActiveGroups(groups),
    hub,
    syncMeta,
  };
  inFlightTier1 = null;
}

export function setSearchIndexForTest(entries: SearchIndexEntry[]): void {
  cachedSearchIndex = entries.filter((e) => VALID_GROUP_SET.has(e.group_id));
  inFlightSearchIndex = null;
}

export function setGroupBundleForTest(groupId: GroupId, bundle: GroupBundle): void {
  const meta = bundle.meta ?? cachedTier1?.groups.find((g) => g.group_id === groupId);
  const normalized: GroupBundle = {
    ...bundle,
    group_id: groupId,
    meta,
    members:
      bundle.members && bundle.members.length > 0
        ? bundle.members
        : buildFallbackMembersFromMeta(meta),
    fancams: bundle.fancams ?? { group_id: groupId, total_count: 0, items: [] },
    photos: bundle.photos ?? { group_id: groupId, total_count: 0, items: [] },
    photosPreview: bundle.photosPreview ?? null,
    conceptSets: bundle.conceptSets ?? null,
    liveFeed: bundle.liveFeed ?? null,
    roadmap: {
      group_id: groupId,
      steps: bundle.roadmap?.steps ?? [],
      chemistry_pairs: bundle.roadmap?.chemistry_pairs ?? [],
    },
  };
  groupCache.set(groupId, normalized);
  inFlightGroups.delete(groupId);
  groupIndexCache.set(normalized, buildGroupIndex(normalized));
}

export function setGroupArchiveForTest(groupId: GroupId, archive: GroupArchive): void {
  archiveCache.set(groupId, {
    ...archive,
    group_id: groupId,
  });
  inFlightArchives.delete(groupId);
}

export function setGroupFancamsForTest(groupId: GroupId, fancams: GroupFancams): void {
  fancamsCache.set(groupId, {
    ...fancams,
    group_id: groupId,
  });
  inFlightFancams.delete(groupId);
}

export function setGroupPhotoGalleryForTest(
  groupId: GroupId,
  gallery: GroupPhotoGallery | null
): void {
  photoGalleryCache.set(groupId, gallery ? { ...gallery, group_id: groupId } : null);
  inFlightPhotoGalleries.delete(groupId);
}

export function clearIdolCache(): void {
  cachedTier1 = null;
  inFlightTier1 = null;
  cachedSearchIndex = null;
  inFlightSearchIndex = null;
  groupCache.clear();
  inFlightGroups.clear();
  archiveCache.clear();
  inFlightArchives.clear();
  fancamsCache.clear();
  inFlightFancams.clear();
  photoGalleryCache.clear();
  inFlightPhotoGalleries.clear();
  groupSwitchGeneration = 0;
}

export function getGroupMetaById(groupId: GroupId): GroupMeta | undefined {
  return cachedTier1?.groups.find((g) => g.group_id === groupId);
}

export function getVideoById(videoId: string, bundle?: GroupBundle): IdolVideo | undefined {
  if (bundle) {
    return getGroupIndex(bundle)?.videosById.get(videoId);
  }
  for (const b of groupCache.values()) {
    const found = getGroupIndex(b)?.videosById.get(videoId);
    if (found) return found;
  }
  return undefined;
}

export function getEraById(eraId: string, bundle?: GroupBundle): IdolEra | undefined {
  if (bundle) {
    return getGroupIndex(bundle)?.erasById.get(eraId);
  }
  for (const b of groupCache.values()) {
    const found = getGroupIndex(b)?.erasById.get(eraId);
    if (found) return found;
  }
  return undefined;
}

export function getVideosByEra(eraId: string, bundle?: GroupBundle): IdolVideo[] {
  if (bundle) {
    const list = getGroupIndex(bundle)?.videosByEraId.get(eraId);
    return list ? [...list] : [];
  }
  const merged: IdolVideo[] = [];
  for (const b of groupCache.values()) {
    const list = getGroupIndex(b)?.videosByEraId.get(eraId);
    if (list) merged.push(...list);
  }
  return merged;
}
