import type { HubVideoUnit, IdolVideo, SearchIndexEntry } from '../types/idol';
import { GROUP_AGENCY_BY_ID, GROUP_FALLBACK_META } from './formatters';

export type RandomPickable = SearchIndexEntry | HubVideoUnit | IdolVideo;

function defaultRng(): number {
  if (
    typeof globalThis !== 'undefined' &&
    globalThis.crypto &&
    typeof globalThis.crypto.getRandomValues === 'function'
  ) {
    const buf = new Uint32Array(1);
    globalThis.crypto.getRandomValues(buf);
    return buf[0] / 4294967296;
  }
  return Math.random();
}

export function fisherYatesShuffle<T>(
  items: readonly T[],
  rng: () => number = defaultRng
): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const raw = rng();
    const clamped = raw >= 1 ? 0.999999999999 : raw < 0 ? 0 : raw;
    const j = Math.floor(clamped * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

interface VideoDiversityKeys {
  id: string;
  groupId: string;
  agencyId: string;
  generation: string;
  category: string;
  eraId: string;
  year: string;
}

function getUnitId(unit: RandomPickable): string {
  if ('video_id' in unit) return unit.video_id;
  return unit.id;
}

function extractKeys(unit: RandomPickable): VideoDiversityKeys {
  const groupId = unit.group_id;
  const agencyId =
    'agency_id' in unit && unit.agency_id
      ? unit.agency_id
      : (GROUP_AGENCY_BY_ID[groupId] ?? 'starship');
  const generation =
    'generation' in unit && unit.generation
      ? unit.generation
      : (GROUP_FALLBACK_META[groupId]?.generation ?? '4th');
  return {
    id: getUnitId(unit),
    groupId,
    agencyId,
    generation,
    category: unit.category,
    eraId: unit.era_id || '',
    year: (unit.published_at || '').slice(0, 4),
  };
}

export function applyDiversitySpacing<T extends RandomPickable>(
  units: readonly T[],
  lastPicked?: T | readonly T[] | null
): T[] {
  const n = units.length;
  if (n <= 1) {
    return [...units];
  }

  const history: T[] = Array.isArray(lastPicked)
    ? [...lastPicked]
    : lastPicked
      ? [lastPicked as T]
      : [];

  const historyKeys = history.map(extractKeys);
  const immediatePrev = historyKeys.length > 0 ? historyKeys[historyKeys.length - 1] : null;
  const recentIdSet = new Set(historyKeys.map((h) => h.id));

  const remaining = units.map((unit) => ({
    unit,
    keys: extractKeys(unit),
  }));

  const placed: Array<{ unit: T; keys: VideoDiversityKeys }> = [];
  const windowSize = Math.min(6, n - 1);

  const groupCounts = new Map<string, number>();
  const lastPlacedPosByGroup = new Map<string, number>();
  const agencyCounts = new Map<string, number>();
  const categoryCounts = new Map<string, number>();

  for (const item of remaining) {
    groupCounts.set(item.keys.groupId, (groupCounts.get(item.keys.groupId) ?? 0) + 1);
    agencyCounts.set(item.keys.agencyId, (agencyCounts.get(item.keys.agencyId) ?? 0) + 1);
    categoryCounts.set(item.keys.category, (categoryCounts.get(item.keys.category) ?? 0) + 1);
  }

  for (let pos = 0; pos < n; pos += 1) {
    const chunkStart = Math.floor(pos / 6) * 6;
    const chunkItems = placed.slice(chunkStart, pos);
    const remLen = remaining.length;

    let activeRemainingGroups = 0;
    for (const cnt of groupCounts.values()) {
      if (cnt > 0) activeRemainingGroups += 1;
    }

    let bestIdx = 0;
    let bestScore = Number.POSITIVE_INFINITY;

    for (let idx = 0; idx < remLen; idx += 1) {
      const cand = remaining[idx].keys;
      let score = 0;

      let groupInChunk = 0;
      let agencyInChunk = 0;
      let catInChunk = 0;
      for (const p of chunkItems) {
        if (p.keys.groupId === cand.groupId) groupInChunk += 1;
        if (p.keys.agencyId === cand.agencyId) agencyInChunk += 1;
        if (p.keys.category === cand.category) catInChunk += 1;
      }

      if (pos === 0 && immediatePrev) {
        if (cand.id === immediatePrev.id) score += 1_000_000;
        if (cand.groupId === immediatePrev.groupId && groupCounts.size > 1) score += 4_000;
        if (cand.agencyId === immediatePrev.agencyId && agencyCounts.size > 1) score += 800;
        if (cand.category === immediatePrev.category && categoryCounts.size > 1) score += 600;
      }

      if (pos < 6 && recentIdSet.has(cand.id)) {
        score += 120_000;
      }

      for (let d = 1; d <= windowSize; d += 1) {
        const prevIdx = pos - d;
        if (prevIdx < 0) break;
        const prev = placed[prevIdx].keys;
        const weight = (windowSize + 1 - d) / windowSize;

        if (cand.id === prev.id) score += 60_000 * weight;
        if (cand.groupId === prev.groupId && activeRemainingGroups > 1) {
          score += (d === 1 ? 4_500 : 1_800) * weight;
        }
        if (cand.agencyId === prev.agencyId && agencyCounts.size > 1) {
          score += 550 * weight;
        }
        if (cand.category === prev.category && categoryCounts.size > 1) {
          score += 480 * weight;
        }
        if (cand.generation === prev.generation) {
          score += 220 * weight;
        }
      }

      if (activeRemainingGroups > 1) {
        if (groupInChunk >= 1) {
          score += 35_000 * groupInChunk;
        } else {
          const lastPos = lastPlacedPosByGroup.get(cand.groupId);
          const sinceLast = lastPos === undefined ? Math.max(12, activeRemainingGroups) : pos - lastPos;
          score -= Math.min(Math.max(12, activeRemainingGroups), sinceLast) * 420;
        }
      }

      if (agencyInChunk >= 2 && agencyCounts.size > 2) score += 1_400 * agencyInChunk;
      if (catInChunk >= 2 && categoryCounts.size > 2) score += 1_200 * catInChunk;

      if (score < bestScore) {
        bestScore = score;
        bestIdx = idx;
      }
    }

    const [chosen] = remaining.splice(bestIdx, 1);
    placed.push(chosen);
    lastPlacedPosByGroup.set(chosen.keys.groupId, pos);
    groupCounts.set(chosen.keys.groupId, Math.max(0, (groupCounts.get(chosen.keys.groupId) ?? 1) - 1));
    agencyCounts.set(
      chosen.keys.agencyId,
      Math.max(0, (agencyCounts.get(chosen.keys.agencyId) ?? 1) - 1)
    );
    categoryCounts.set(
      chosen.keys.category,
      Math.max(0, (categoryCounts.get(chosen.keys.category) ?? 1) - 1)
    );
  }

  return placed.map((p) => p.unit);
}

export interface ShuffleBag<T extends RandomPickable = SearchIndexEntry> {
  next(): T | null;
  drawMany(count: number): T[];
  remaining(): number;
  reset(): void;
}

export function createShuffleBag<T extends RandomPickable>(
  units: readonly T[],
  rng: () => number = defaultRng
): ShuffleBag<T> {
  const pool: T[] = [];
  const seenPoolIds = new Set<string>();
  for (const unit of units) {
    const uid = getUnitId(unit);
    if (!seenPoolIds.has(uid)) {
      seenPoolIds.add(uid);
      pool.push(unit);
    }
  }

  const maxHistory = Math.min(6, Math.floor(pool.length / 2));
  let bag: T[] = [];
  let cursor = 0;
  let recentHistory: T[] = [];
  let lastBatchIds = new Set<string>();

  const recordPick = (picked: T) => {
    const pid = getUnitId(picked);
    if (maxHistory <= 0) {
      recentHistory = pool.length > 0 ? [picked] : [];
      return;
    }
    recentHistory = [...recentHistory.filter((u) => getUnitId(u) !== pid), picked];
    if (recentHistory.length > maxHistory) {
      recentHistory = recentHistory.slice(recentHistory.length - maxHistory);
    }
  };

  const refill = () => {
    if (pool.length === 0) {
      bag = [];
      cursor = 0;
      return;
    }
    const shuffled = fisherYatesShuffle(pool, rng);
    bag = applyDiversitySpacing(shuffled, recentHistory);
    cursor = 0;
  };

  refill();

  const next = (): T | null => {
    if (pool.length === 0) return null;
    if (cursor >= bag.length) {
      refill();
    }
    const picked = bag[cursor];
    cursor += 1;
    recordPick(picked);
    lastBatchIds = new Set([getUnitId(picked)]);
    return picked;
  };

  const drawMany = (count: number): T[] => {
    if (pool.length === 0 || !Number.isFinite(count) || count <= 0) {
      return [];
    }

    const take = Math.min(Math.floor(count), pool.length);
    const avoidPrevBatch =
      lastBatchIds.size > 0 && pool.length >= lastBatchIds.size + take;
    const drawn: T[] = [];
    const seenIds = new Set<string>();

    while (drawn.length < take) {
      if (cursor >= bag.length) {
        refill();
      }

      const currentId = getUnitId(bag[cursor]);
      const collidesCurrent = seenIds.has(currentId);
      const collidesPrevBatch = avoidPrevBatch && lastBatchIds.has(currentId);

      if (collidesCurrent || collidesPrevBatch) {
        let replacementIdx = -1;
        for (let k = cursor + 1; k < bag.length; k += 1) {
          const candId = getUnitId(bag[k]);
          if (!seenIds.has(candId) && (!avoidPrevBatch || !lastBatchIds.has(candId))) {
            replacementIdx = k;
            break;
          }
        }
        if (replacementIdx !== -1) {
          [bag[cursor], bag[replacementIdx]] = [bag[replacementIdx], bag[cursor]];
        } else if (collidesCurrent) {
          refill();
          continue;
        }
      }

      const picked = bag[cursor];
      cursor += 1;
      recordPick(picked);
      seenIds.add(getUnitId(picked));
      drawn.push(picked);
    }

    lastBatchIds = new Set(drawn.map(getUnitId));
    return drawn;
  };

  const remaining = (): number => Math.max(0, bag.length - cursor);

  const reset = (): void => {
    recentHistory = [];
    lastBatchIds = new Set();
    refill();
  };

  return {
    next,
    drawMany,
    remaining,
    reset,
  };
}
