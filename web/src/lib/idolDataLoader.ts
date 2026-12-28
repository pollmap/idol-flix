import type {
  CoverageReport,
  GlossaryEntry,
  GroupArchive,
  GroupBundle,
  GroupCatalog,
  GroupId,
  GroupMeta,
  GroupRoadmap,
  HubIndex,
  IdolEra,
  IdolVideo,
  InitialHubData,
  RelationshipCatalog,
  SearchIndexEntry,
  SelfVarietySeries,
  VideoCategory,
} from '../types/idol';
import { AGENCY_META, ORDERED_AGENCY_IDS } from './formatters';

interface GroupBundleIndex {
  videosById: Map<string, IdolVideo>;
  erasById: Map<string, IdolEra>;
  seriesById: Map<string, SelfVarietySeries>;
  glossaryById: Map<string, GlossaryEntry>;
  videosByEraId: Map<string, IdolVideo[]>;
}

const PREFETCH_CONCURRENCY = 3;

let cachedTier1: InitialHubData | null = null;
let inFlightTier1: Promise<InitialHubData> | null = null;

let cachedSearchIndex: SearchIndexEntry[] | null = null;
let inFlightSearchIndex: Promise<SearchIndexEntry[]> | null = null;

let cachedGlossaryIndex: GlossaryEntry[] | null = null;
let inFlightGlossaryIndex: Promise<GlossaryEntry[]> | null = null;

const groupCache = new Map<GroupId, GroupBundle>();
const inFlightGroups = new Map<GroupId, Promise<GroupBundle>>();
const groupIndexCache = new WeakMap<GroupBundle, GroupBundleIndex>();

const archiveCache = new Map<GroupId, GroupArchive>();
const inFlightArchives = new Map<GroupId, Promise<GroupArchive>>();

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

let groupSwitchGeneration = 0;

function createFallbackRelationshipCatalog(): RelationshipCatalog {
  return {
    generated_at: '',
    agencies: ORDERED_AGENCY_IDS.map((id) => AGENCY_META[id]),
    relationships: [],
  };
}

function resolveBaseUrl(): string {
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
      const [groups, hub, relationships] = await Promise.all([
        fetchJson<GroupMeta[]>(`${dataPrefix}/groups.json`),
        fetchJson<HubIndex>(`${dataPrefix}/hub_index.json`),
        fetchJson<RelationshipCatalog>(`${dataPrefix}/relationships.json`),
      ]);
      const payload: InitialHubData = { groups, hub, relationships };
      cachedTier1 = payload;
      return payload;
    } finally {
      inFlightTier1 = null;
    }
  })();

  return inFlightTier1;
}

export async function loadSearchIndex(
  options?: { signal?: AbortSignal; forceReload?: boolean }
): Promise<SearchIndexEntry[]> {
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
      const normalized = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : [];
      cachedSearchIndex = normalized;
      return normalized;
    } finally {
      inFlightSearchIndex = null;
    }
  })();

  inFlightSearchIndex = fetchPromise;
  return raceWithSignal(fetchPromise, signal);
}

export async function loadGlossaryIndex(
  options?: { signal?: AbortSignal; forceReload?: boolean }
): Promise<GlossaryEntry[]> {
  const signal = options?.signal;
  if (signal?.aborted) {
    throw createAbortError();
  }

  const forceReload = options?.forceReload ?? false;
  if (!forceReload && cachedGlossaryIndex) {
    return cachedGlossaryIndex;
  }
  if (!forceReload && inFlightGlossaryIndex) {
    return raceWithSignal(inFlightGlossaryIndex, signal);
  }

  const base = resolveBaseUrl();
  const url = `${base}data/glossary_index.json`;

  const fetchPromise = (async () => {
    try {
      const raw = await fetchJson<GlossaryEntry[] | { items?: GlossaryEntry[] }>(url);
      const normalized = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : [];
      cachedGlossaryIndex = normalized;
      return normalized;
    } finally {
      inFlightGlossaryIndex = null;
    }
  })();

  inFlightGlossaryIndex = fetchPromise;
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
    if (cached) {
      return cached;
    }
    const existing = inFlightGroups.get(groupId);
    if (existing) {
      return raceWithSignal(existing, signal);
    }
  }

  const base = resolveBaseUrl();
  const groupPrefix = `${base}data/groups/${encodeURIComponent(groupId)}`;

  const fetchPromise = (async () => {
    try {
      const [catalog, eras, roadmap, glossary, coverageReport] = await Promise.all([
        fetchJson<GroupCatalog>(`${groupPrefix}/catalog.json`),
        fetchJson<IdolEra[]>(`${groupPrefix}/eras.json`),
        fetchJson<GroupRoadmap>(`${groupPrefix}/roadmap.json`),
        fetchJson<GlossaryEntry[]>(`${groupPrefix}/lore_glossary.json`),
        fetchOptionalJson<CoverageReport>(`${groupPrefix}/coverage_report.json`),
      ]);

      const meta = cachedTier1?.groups.find((g) => g.group_id === groupId);
      const bundle: GroupBundle = {
        group_id: groupId,
        meta,
        catalog,
        eras,
        roadmap: {
          ...roadmap,
          chemistry_pairs: roadmap.chemistry_pairs ?? [],
        },
        glossary,
        coverageReport,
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

export function getCachedGroupArchiveSync(groupId: GroupId): GroupArchive | undefined {
  return archiveCache.get(groupId);
}

export function setGroupArchiveForTest(groupId: GroupId, archive: GroupArchive): void {
  archiveCache.set(groupId, {
    ...archive,
    group_id: groupId,
  });
  inFlightArchives.delete(groupId);
}

export async function prefetchGroupBundles(
  groupIds: readonly GroupId[],
  concurrency = PREFETCH_CONCURRENCY
): Promise<void> {
  const pending = groupIds.filter(
    (id) => !groupCache.has(id) && !inFlightGroups.has(id)
  );
  if (pending.length === 0) return;

  let cursor = 0;
  const workerCount = Math.min(Math.max(1, Math.min(PREFETCH_CONCURRENCY, concurrency)), pending.length);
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

export function getCachedGlossaryIndexSync(): GlossaryEntry[] | null {
  return cachedGlossaryIndex;
}

export function getCachedGroupBundleSync(groupId: GroupId): GroupBundle | undefined {
  return groupCache.get(groupId);
}

export function getAllLoadedGroupBundles(): GroupBundle[] {
  return Array.from(groupCache.values());
}

export function setTier1ForTest(
  groups: GroupMeta[],
  hub: HubIndex,
  relationships?: RelationshipCatalog
): void {
  cachedTier1 = {
    groups,
    hub,
    relationships: relationships ?? createFallbackRelationshipCatalog(),
  };
  inFlightTier1 = null;
}

export function setSearchIndexForTest(entries: SearchIndexEntry[]): void {
  cachedSearchIndex = entries;
  inFlightSearchIndex = null;
}

export function setGlossaryIndexForTest(entries: GlossaryEntry[]): void {
  cachedGlossaryIndex = entries;
  inFlightGlossaryIndex = null;
}

export function setGroupBundleForTest(groupId: GroupId, bundle: GroupBundle): void {
  const normalized: GroupBundle = {
    ...bundle,
    group_id: groupId,
    meta: bundle.meta ?? cachedTier1?.groups.find((g) => g.group_id === groupId),
    roadmap: {
      ...bundle.roadmap,
      chemistry_pairs: bundle.roadmap.chemistry_pairs ?? [],
    },
  };
  groupCache.set(groupId, normalized);
  inFlightGroups.delete(groupId);
  groupIndexCache.set(normalized, buildGroupIndex(normalized));
}

export function clearIdolCache(): void {
  cachedTier1 = null;
  inFlightTier1 = null;
  cachedSearchIndex = null;
  inFlightSearchIndex = null;
  cachedGlossaryIndex = null;
  inFlightGlossaryIndex = null;
  groupCache.clear();
  inFlightGroups.clear();
  archiveCache.clear();
  inFlightArchives.clear();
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
