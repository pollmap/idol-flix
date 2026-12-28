import type {
  AgencyId,
  GroupArchive,
  GroupBundle,
  GroupId,
  GroupMeta,
  HubIndex,
  HubVideoUnit,
  IdolVideo,
  RankedTop10Item,
  RelationshipCatalog,
  VideoAvailability,
  VideoCategory,
} from '../types/idol';
import { normalizeArchiveVideo } from '../components/VideoCard';
import {
  ANCHOR_GROUP_IDS,
  FLAGSHIP_GROUP_IDS,
  GENERATION_META,
  GROUP_FALLBACK_META,
  VIDEO_CATEGORY_META,
  getGroupIdsInAgency,
} from './formatters';

export type Top10Mode = 'daily' | 'all_time';

export type Top10Scope =
  | { kind: 'all' }
  | { kind: 'agency'; agencyId: AgencyId }
  | { kind: 'group'; groupId: GroupId };

export type Top10VideoItem = HubVideoUnit | IdolVideo;

export interface ComputeTop10Input {
  hub: HubIndex;
  loadedGroups: Partial<Record<GroupId, GroupBundle>>;
  groupArchive?: GroupArchive | null;
  groups?: GroupMeta[];
  relationships?: RelationshipCatalog | null;
  mode: Top10Mode;
  scope: Top10Scope;
  dateSeed?: string;
}

function getLocalDateSeed(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function fnv1aHash(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function availabilityScore(availability: VideoAvailability): number {
  switch (availability) {
    case 'official_full':
      return 28;
    case 'official_live_archive':
      return 25;
    case 'official_performance':
      return 22;
    case 'official_clip':
      return 16;
    default:
      return 10;
  }
}

function categoryBoost(category: VideoCategory): number {
  switch (category) {
    case 'self_variety':
      return 12;
    case 'live_vocal':
      return 11;
    case 'stage_perf':
      return 10;
    case 'mv_concept':
      return 9;
    case 'guest_variety':
      return 8;
    case 'meme_viral':
      return 7;
    case 'shorts_challenge':
      return 6;
    case 'behind_live':
    default:
      return 5;
  }
}

function getScopeGroupSet(
  scope: Top10Scope,
  groups?: GroupMeta[],
  relationships?: RelationshipCatalog | null
): Set<GroupId> | null {
  if (scope.kind === 'all') return null;
  if (scope.kind === 'group') return new Set([scope.groupId]);
  return new Set(getGroupIdsInAgency(scope.agencyId, groups, relationships));
}

function buildRankReason(
  unit: Top10VideoItem,
  isCurated: boolean,
  mode: Top10Mode,
  groups?: GroupMeta[]
): string {
  const parts: string[] = [];
  const catShort = VIDEO_CATEGORY_META[unit.category]?.shortKo ?? '대표 영상';
  parts.push(catShort);

  const groupMeta = groups?.find((g) => g.group_id === unit.group_id);
  const genId = groupMeta?.generation ?? GROUP_FALLBACK_META[unit.group_id]?.generation ?? '4th';
  const genShort = GENERATION_META[genId]?.shortKo ?? '4세대';
  const isAnchor = groupMeta?.is_anchor ?? ANCHOR_GROUP_IDS.has(unit.group_id);

  if (FLAGSHIP_GROUP_IDS.has(unit.group_id)) {
    parts.push(`${genShort} 대표 입덕`);
  } else if (isAnchor) {
    parts.push(`${genShort} 최애 추천`);
  } else if (unit.duration_sec >= 900) {
    parts.push(`${Math.round(unit.duration_sec / 60)}분 풀버전`);
  } else {
    parts.push(genShort);
  }

  if (mode === 'daily') {
    parts.push(isCurated ? '오늘의 입덕 픽' : '오늘의 추천');
  } else {
    parts.push(isCurated ? '역대 레전드' : '아카이브 대표');
  }

  return parts.join(' · ');
}

export function computeTop10Ranking({
  hub,
  loadedGroups,
  groupArchive = null,
  groups,
  relationships,
  mode,
  scope,
  dateSeed = getLocalDateSeed(),
}: ComputeTop10Input): RankedTop10Item[] {
  const allowedGroups = getScopeGroupSet(scope, groups, relationships);

  const curatedVideoIds = new Set<string>();
  for (const unit of [...(hub.top10_pool ?? []), ...(hub.hero_candidates ?? [])]) {
    curatedVideoIds.add(`${unit.group_id}:${unit.video_id}`);
  }

  const candidateMap = new Map<string, Top10VideoItem>();
  const registerCandidate = (unit: Top10VideoItem) => {
    if (!unit.video_id) return;
    if (allowedGroups && !allowedGroups.has(unit.group_id)) return;
    const key = `${unit.group_id}:${unit.video_id}`;
    if (!candidateMap.has(key)) {
      candidateMap.set(key, unit);
    }
  };

  // Prefer Tier-2 GroupBundle videos for loaded groups
  const loadedGroupIds = new Set<GroupId>();
  for (const [gid, bundle] of Object.entries(loadedGroups) as Array<[GroupId, GroupBundle | undefined]>) {
    if (!bundle) continue;
    if (allowedGroups && !allowedGroups.has(gid)) continue;
    loadedGroupIds.add(gid);
    for (const v of bundle.catalog.videos) {
      registerCandidate(v);
    }
  }

  // Enrich with Tier-1 hub pools for unloaded groups
  const hubPools: HubVideoUnit[] = [
    ...(hub.top10_pool ?? []),
    ...(hub.hero_candidates ?? []),
    ...(hub.themed_rails ?? []).flatMap((r) => r.items),
    ...(hub.atlas_overview?.contact_sheet ?? []),
    ...(hub.random_pool ?? []),
  ];
  for (const unit of hubPools) {
    if (loadedGroupIds.has(unit.group_id)) continue;
    registerCandidate(unit);
  }

  // In single-group mode, also include top-viewed official archive videos so TOP 10 reflects real popularity & breadth
  const viewCountByKey = new Map<string, number>();
  if (scope.kind === 'group' && groupArchive && groupArchive.group_id === scope.groupId) {
    const sortedArchive = [...groupArchive.items].sort(
      (a, b) => (b.view_count ?? 0) - (a.view_count ?? 0)
    );
    for (const item of sortedArchive) {
      if (typeof item.view_count === 'number' && Number.isFinite(item.view_count)) {
        viewCountByKey.set(`${item.group_id}:${item.video_id}`, item.view_count);
      }
    }
    for (const item of sortedArchive.slice(0, 40)) {
      registerCandidate(normalizeArchiveVideo(item));
    }
  }

  const scored = Array.from(candidateMap.values()).map((unit) => {
    const key = `${unit.group_id}:${unit.video_id}`;
    const isCurated = curatedVideoIds.has(key);
    const vc = viewCountByKey.get(key) ?? 0;

    let score = availabilityScore(unit.availability) + categoryBoost(unit.category);
    if (unit.is_recommended_entry) score += 18;
    if (isCurated) score += 16;
    if (vc > 0) score += Math.min(14, Math.round(Math.log10(vc + 1) * 2.1));
    if (ANCHOR_GROUP_IDS.has(unit.group_id)) score += 6;
    if (FLAGSHIP_GROUP_IDS.has(unit.group_id)) score += 4;
    if (unit.duration_sec >= 600) score += 6;

    if (mode === 'daily') {
      score += fnv1aHash(`${dateSeed}:${unit.group_id}:${unit.video_id}`) % 25;
    } else {
      score += Math.min(10, Math.floor(unit.duration_sec / 300));
    }

    return {
      unit,
      groupId: unit.group_id,
      score,
      isCurated,
      tieKey: key,
    };
  });

  scored.sort((a, b) => b.score - a.score || a.tieKey.localeCompare(b.tieKey));

  if (scope.kind === 'group') {
    // Enforce category diversity inside a single group's TOP 10 (max 2 per category first pass, then fill)
    const byCat = new Map<VideoCategory, typeof scored>();
    for (const entry of scored) {
      const list = byCat.get(entry.unit.category);
      if (list) list.push(entry);
      else byCat.set(entry.unit.category, [entry]);
    }

    const orderedCats = Array.from(byCat.keys()).sort((ca, cb) => {
      const topA = byCat.get(ca)![0];
      const topB = byCat.get(cb)![0];
      return topB.score - topA.score || ca.localeCompare(cb);
    });

    const balanced: typeof scored = [];
    const used = new Set<string>();
    for (let round = 0; round < 2 && balanced.length < 10; round += 1) {
      for (const cat of orderedCats) {
        if (balanced.length >= 10) break;
        const list = byCat.get(cat);
        if (list && round < list.length) {
          const cand = list[round];
          balanced.push(cand);
          used.add(cand.tieKey);
        }
      }
    }
    for (const entry of scored) {
      if (balanced.length >= 10) break;
      if (!used.has(entry.tieKey)) {
        balanced.push(entry);
        used.add(entry.tieKey);
      }
    }

    return balanced.slice(0, 10).map((entry, idx) => ({
      unit: entry.unit,
      rank: idx + 1,
      score: entry.score,
      rank_reason_ko: buildRankReason(entry.unit, entry.isCurated, mode, groups),
    }));
  }

  // Round-robin group balancing across agencies/groups:
  // max 2 per group in 'all' scope, max 3 in single-agency scope
  const byGroup = new Map<GroupId, typeof scored>();
  for (const entry of scored) {
    const list = byGroup.get(entry.groupId);
    if (list) list.push(entry);
    else byGroup.set(entry.groupId, [entry]);
  }

  const perGroupCap = scope.kind === 'all' ? 2 : 3;
  const orderedGroupKeys = Array.from(byGroup.keys()).sort((ga, gb) => {
    const topA = byGroup.get(ga)![0];
    const topB = byGroup.get(gb)![0];
    if (mode === 'daily') {
      const jA = (fnv1aHash(`${dateSeed}:group:${ga}`) % 19) + topA.score;
      const jB = (fnv1aHash(`${dateSeed}:group:${gb}`) % 19) + topB.score;
      if (jB !== jA) return jB - jA;
    }
    return topB.score - topA.score || ga.localeCompare(gb);
  });

  const picked: typeof scored = [];
  const usedKeys = new Set<string>();

  for (let round = 0; round < perGroupCap && picked.length < 10; round += 1) {
    for (const gid of orderedGroupKeys) {
      if (picked.length >= 10) break;
      const list = byGroup.get(gid);
      if (list && round < list.length) {
        const cand = list[round];
        picked.push(cand);
        usedKeys.add(cand.tieKey);
      }
    }
  }

  for (const entry of scored) {
    if (picked.length >= 10) break;
    if (!usedKeys.has(entry.tieKey)) {
      picked.push(entry);
      usedKeys.add(entry.tieKey);
    }
  }

  return picked.slice(0, 10).map((entry, idx) => ({
    unit: entry.unit,
    rank: idx + 1,
    score: entry.score,
    rank_reason_ko: buildRankReason(entry.unit, entry.isCurated, mode, groups),
  }));
}
