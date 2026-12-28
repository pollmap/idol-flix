import type {
  AgencyId,
  GenerationId,
  GroupArchive,
  GroupBundle,
  GroupId,
  GroupMeta,
  GroupRelationship,
  HubIndex,
  IdolVideo,
  RelationshipCatalog,
  RelationshipType,
  VideoAvailability,
  VideoCategory,
} from '../types/idol';
import { normalizeArchiveVideo } from '../components/VideoCard';
import {
  AGENCY_META,
  GENERATION_META,
  GROUP_AGENCY_BY_ID,
  GROUP_FALLBACK_META,
  RELATIONSHIP_TYPE_META,
  VIDEO_CATEGORY_META,
} from './formatters';

export interface RecommendationMatch {
  groupId: GroupId;
  videoId: string;
  titleKo: string;
  yearLabel: string;
  category: VideoCategory;
  availability: VideoAvailability;
  thumbnailUrl?: string | null;
  hqThumbnailUrl?: string | null;
  score: number;
  reasonTags: string[];
  reasonKo: string;
}

export interface RecommendationInput {
  sourceVideo: IdolVideo;
  loadedGroups: Partial<Record<GroupId, GroupBundle>>;
  hub: HubIndex;
  relationships: RelationshipCatalog;
  groups?: GroupMeta[];
  limit?: number;
}

interface CandidateItem {
  dedupeKey: string;
  groupId: GroupId;
  agencyId: AgencyId;
  generation: GenerationId;
  videoId: string;
  titleKo: string;
  yearLabel: string;
  category: VideoCategory;
  availability: VideoAvailability;
  thumbnailUrl?: string | null;
  hqThumbnailUrl?: string | null;
  members: string[];
  tags: string[];
  isRecommendedEntry: boolean;
  isBridge?: boolean;
  bridgeRoleKo?: string;
}

const RELATION_WEIGHT: Record<RelationshipType, number> = {
  direct_lineage: 6.0,
  agency_sibling: 5.0,
  survival_alumni: 4.8,
  variety_crossover: 4.5,
  challenge_collab: 4.3,
  producer_creative: 4.2,
  gen_peer: 4.0,
  concept_twin: 3.8,
};

function intersectStrings(a: Iterable<string>, bSet: Set<string>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of a) {
    const trimmed = item.trim();
    if (trimmed && bSet.has(trimmed) && !seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out;
}

function relationshipMatchesPair(
  rel: GroupRelationship,
  sourceGroup: GroupId,
  targetGroup: GroupId
): boolean {
  if (rel.source_group_id === sourceGroup && rel.target_group_id === targetGroup) return true;
  if (rel.bidirectional && rel.target_group_id === sourceGroup && rel.source_group_id === targetGroup) {
    return true;
  }
  if (rel.target_group_id === sourceGroup && rel.source_group_id === targetGroup) return true;
  return false;
}

export function computeRecommendations({
  sourceVideo,
  loadedGroups,
  hub,
  relationships,
  groups,
  limit = 6,
}: RecommendationInput): RecommendationMatch[] {
  const sourceGroupId = sourceVideo.group_id;
  const groupMetaMap = new Map<GroupId, GroupMeta>((groups ?? []).map((g) => [g.group_id, g]));
  const sourceMeta = groupMetaMap.get(sourceGroupId);
  const sourceAgency =
    sourceMeta?.agency_id ??
    GROUP_AGENCY_BY_ID[sourceGroupId] ??
    GROUP_FALLBACK_META[sourceGroupId]?.agencyId;
  const sourceGeneration =
    sourceMeta?.generation ?? GROUP_FALLBACK_META[sourceGroupId]?.generation ?? '4th';

  const sourceMembersSet = new Set<string>(
    sourceVideo.featured_members.map((s) => s.trim()).filter(Boolean)
  );
  const sourceTagSet = new Set<string>(
    sourceVideo.tags.map((s) => s.trim().toLowerCase()).filter(Boolean)
  );

  const relsByPartnerGroup = new Map<GroupId, GroupRelationship[]>();
  const bridgeByVideoKey = new Map<string, { rel: GroupRelationship; roleKo: string }>();

  for (const rel of relationships.relationships ?? []) {
    if (rel.source_group_id !== sourceGroupId && rel.target_group_id !== sourceGroupId) continue;
    const partnerGroup =
      rel.source_group_id === sourceGroupId ? rel.target_group_id : rel.source_group_id;
    if (relationshipMatchesPair(rel, sourceGroupId, partnerGroup)) {
      const list = relsByPartnerGroup.get(partnerGroup) ?? [];
      list.push(rel);
      relsByPartnerGroup.set(partnerGroup, list);

      for (const br of rel.bridge_videos ?? []) {
        if (br.group_id !== sourceGroupId || br.video_id !== sourceVideo.video_id) {
          bridgeByVideoKey.set(`${br.group_id}:${br.video_id}`, {
            rel,
            roleKo: br.role_ko,
          });
        }
      }
    }
  }

  const candidateMap = new Map<string, CandidateItem>();

  // 1. Candidates from all loaded Tier-2 GroupBundles
  for (const [gid, bundle] of Object.entries(loadedGroups) as Array<[GroupId, GroupBundle | undefined]>) {
    if (!bundle) continue;
    const meta = groupMetaMap.get(gid) ?? bundle.meta;
    const agencyId = meta?.agency_id ?? GROUP_AGENCY_BY_ID[gid] ?? 'starship';
    const generation = meta?.generation ?? GROUP_FALLBACK_META[gid]?.generation ?? '4th';

    for (const v of bundle.catalog.videos) {
      if (gid === sourceGroupId && v.video_id === sourceVideo.video_id) continue;
      const key = `${gid}:${v.video_id}`;
      if (candidateMap.has(key)) continue;

      candidateMap.set(key, {
        dedupeKey: key,
        groupId: gid,
        agencyId,
        generation,
        videoId: v.video_id,
        titleKo: v.title_ko,
        yearLabel: (v.published_at || '').slice(0, 4) || GROUP_FALLBACK_META[gid]?.debutYear || '',
        category: v.category,
        availability: v.availability,
        thumbnailUrl: v.thumbnail_url,
        hqThumbnailUrl: v.hq_thumbnail_url,
        members: v.featured_members,
        tags: v.tags,
        isRecommendedEntry: v.is_recommended_entry,
      });
    }
  }

  // 2. Cross-group candidates from Tier-1 HubIndex (guarantees cross-group recs on very first click!)
  const hubPools = [
    ...(hub.top10_pool ?? []),
    ...(hub.hero_candidates ?? []),
    ...(hub.themed_rails ?? []).flatMap((r) => r.items),
    ...(hub.atlas_overview?.contact_sheet ?? []),
    ...(hub.random_pool ?? []),
  ];

  for (const unit of hubPools) {
    if (!unit.video_id) continue;
    if (unit.group_id === sourceGroupId && unit.video_id === sourceVideo.video_id) continue;
    const key = `${unit.group_id}:${unit.video_id}`;
    if (candidateMap.has(key)) continue;

    candidateMap.set(key, {
      dedupeKey: key,
      groupId: unit.group_id,
      agencyId: unit.agency_id ?? GROUP_AGENCY_BY_ID[unit.group_id],
      generation: unit.generation ?? GROUP_FALLBACK_META[unit.group_id]?.generation ?? '4th',
      videoId: unit.video_id,
      titleKo: unit.title_ko,
      yearLabel: (unit.published_at || '').slice(0, 4) || GROUP_FALLBACK_META[unit.group_id]?.debutYear || '',
      category: unit.category,
      availability: unit.availability,
      thumbnailUrl: unit.thumbnail_url,
      hqThumbnailUrl: unit.hq_thumbnail_url,
      members: unit.featured_members ?? [],
      tags: [],
      isRecommendedEntry: unit.is_recommended_entry,
    });
  }

  // 3. Ensure relationship bridge_videos are always present as high-signal candidates
  for (const [vidKey, { rel, roleKo }] of bridgeByVideoKey.entries()) {
    const existing = candidateMap.get(vidKey);
    if (existing) {
      existing.isBridge = true;
      existing.bridgeRoleKo = roleKo;
      continue;
    }

    const br = rel.bridge_videos.find((b) => `${b.group_id}:${b.video_id}` === vidKey);
    if (!br) continue;
    if (br.group_id === sourceGroupId && br.video_id === sourceVideo.video_id) continue;

    const bundle = loadedGroups[br.group_id];
    const v = bundle?.catalog.videos.find((item) => item.video_id === br.video_id);
    const meta = groupMetaMap.get(br.group_id);

    candidateMap.set(vidKey, {
      dedupeKey: vidKey,
      groupId: br.group_id,
      agencyId: meta?.agency_id ?? GROUP_AGENCY_BY_ID[br.group_id],
      generation: meta?.generation ?? GROUP_FALLBACK_META[br.group_id]?.generation ?? '4th',
      videoId: br.video_id,
      titleKo: v?.title_ko ?? br.title_ko,
      yearLabel:
        (v?.published_at || '').slice(0, 4) ||
        GROUP_FALLBACK_META[br.group_id]?.debutYear ||
        '',
      category: v?.category ?? 'guest_variety',
      availability: v?.availability ?? 'official_full',
      thumbnailUrl:
        v?.thumbnail_url ?? `https://i.ytimg.com/vi/${encodeURIComponent(br.video_id)}/hqdefault.jpg`,
      hqThumbnailUrl:
        v?.hq_thumbnail_url ?? `https://i.ytimg.com/vi/${encodeURIComponent(br.video_id)}/hqdefault.jpg`,
      members: v?.featured_members ?? [],
      tags: v?.tags ?? [],
      isRecommendedEntry: v?.is_recommended_entry ?? true,
      isBridge: true,
      bridgeRoleKo: roleKo,
    });
  }

  // Score every candidate across multiple signals
  const scored: RecommendationMatch[] = [];
  for (const cand of candidateMap.values()) {
    let score = 0;
    const reasonTags: string[] = [];

    if (cand.category === sourceVideo.category) {
      score += 3.5;
      reasonTags.push(VIDEO_CATEGORY_META[cand.category]?.shortKo ?? cand.category);
    }

    const sharedMembers = intersectStrings(cand.members, sourceMembersSet);
    if (sharedMembers.length > 0 && cand.groupId === sourceGroupId) {
      score += sharedMembers.length * 3.0;
      reasonTags.push(`멤버 ${sharedMembers.slice(0, 2).join('·')}`);
    }

    const sharedTags = cand.tags.filter((t) => sourceTagSet.has(t.trim().toLowerCase()));
    if (sharedTags.length > 0) {
      score += Math.min(6, sharedTags.length * 2.2);
    }

    if (cand.groupId !== sourceGroupId) {
      const rels = relsByPartnerGroup.get(cand.groupId) ?? [];
      if (rels.length > 0) {
        const bestRel = [...rels].sort(
          (a, b) => RELATION_WEIGHT[b.relationship_type] - RELATION_WEIGHT[a.relationship_type]
        )[0];
        score += RELATION_WEIGHT[bestRel.relationship_type] + bestRel.strength * 0.2;
        const relLabel =
          bestRel.label_ko ||
          RELATIONSHIP_TYPE_META[bestRel.relationship_type]?.labelKo ||
          '연결 계보';
        reasonTags.push(relLabel);
      }

      if (cand.agencyId === sourceAgency) {
        score += 3.2;
        reasonTags.push(`${AGENCY_META[cand.agencyId]?.short_title ?? ''} 패밀리`);
      }

      if (cand.generation === sourceGeneration) {
        score += 2.2;
        reasonTags.push(`${GENERATION_META[cand.generation]?.shortKo ?? ''} 동시대`);
      }
    }

    const bridgeInfo = bridgeByVideoKey.get(cand.dedupeKey);
    if (cand.isBridge || bridgeInfo) {
      score += 4.5;
      if (bridgeInfo?.roleKo) {
        reasonTags.unshift(bridgeInfo.roleKo);
      }
    }

    if (cand.isRecommendedEntry) {
      score += 1.4;
    }

    if (score <= 0) {
      score = 0.5;
    }

    const maxReasonTags = 3;
    const dedupedTags = Array.from(new Set(reasonTags)).slice(0, maxReasonTags);
    const reasonKo =
      dedupedTags.length > 0
        ? dedupedTags.join(' · ')
        : cand.groupId === sourceGroupId
          ? '같은 그룹 추천 영상'
          : '함께 입덕하기 좋은 영상';

    scored.push({
      groupId: cand.groupId,
      videoId: cand.videoId,
      titleKo: cand.titleKo,
      yearLabel: cand.yearLabel,
      category: cand.category,
      availability: cand.availability,
      thumbnailUrl: cand.thumbnailUrl,
      hqThumbnailUrl: cand.hqThumbnailUrl,
      score: Math.round(score * 10) / 10,
      reasonTags: dedupedTags,
      reasonKo,
    });
  }

  scored.sort((a, b) => b.score - a.score || a.videoId.localeCompare(b.videoId));

  const crossGroupPool = scored.filter((item) => item.groupId !== sourceGroupId);
  const sameGroupPool = scored.filter((item) => item.groupId === sourceGroupId);

  const selected: RecommendationMatch[] = [];
  const usedKeys = new Set<string>();
  const countPerGroup = new Map<GroupId, number>();

  const tryPick = (item: RecommendationMatch, maxPerGroup: number): boolean => {
    const key = `${item.groupId}:${item.videoId}`;
    if (usedKeys.has(key)) return false;
    const count = countPerGroup.get(item.groupId) ?? 0;
    if (count >= maxPerGroup) return false;
    usedKeys.add(key);
    countPerGroup.set(item.groupId, count + 1);
    selected.push(item);
    return true;
  };

  // Guarantee at least 4 cross-group recommendations when available
  const minCrossTarget = Math.min(crossGroupPool.length, Math.max(3, limit - 2));
  for (const item of crossGroupPool) {
    if (selected.length >= minCrossTarget) break;
    tryPick(item, 1);
  }

  for (const item of sameGroupPool) {
    if (selected.length >= limit) break;
    if ((countPerGroup.get(sourceGroupId) ?? 0) >= 2) break;
    tryPick(item, 2);
  }

  for (const item of scored) {
    if (selected.length >= limit) break;
    tryPick(item, 2);
  }

  for (const item of scored) {
    if (selected.length >= limit) break;
    tryPick(item, limit);
  }

  return selected.sort((a, b) => b.score - a.score).slice(0, limit);
}

export interface SameGroupNextWatchInput {
  sourceVideo: IdolVideo;
  bundle?: GroupBundle | null;
  archive?: GroupArchive | null;
  groups?: GroupMeta[];
  limit?: number;
}

/**
 * Strictly single-group next-watch recommendation algorithm:
 * 1) Next episode in the same self-variety series
 * 2) Named chemistry pair & shared featured members
 * 3) Same comeback era with complementary format diversity
 * 4) High-view official archive gems & same-category follow-ups
 */
export function computeSameGroupNextWatch({
  sourceVideo,
  bundle = null,
  archive = null,
  groups,
  limit = 6,
}: SameGroupNextWatchInput): RecommendationMatch[] {
  const gid = sourceVideo.group_id;
  if (!bundle && !archive) return [];

  const groupMeta = groups?.find((g) => g.group_id === gid) ?? bundle?.meta;
  const memberIdToKo = new Map<string, string>();
  for (const m of groupMeta?.members ?? []) {
    memberIdToKo.set(m.member_id.toLowerCase(), m.name_ko);
    memberIdToKo.set(m.name_en.toLowerCase(), m.name_ko);
    memberIdToKo.set(m.name_ko.toLowerCase(), m.name_ko);
  }

  const normalizeMemberSet = (refs: readonly string[]) =>
    new Set(
      refs
        .map((r) => memberIdToKo.get(r.trim().toLowerCase()) ?? r.trim())
        .filter(Boolean)
    );

  const sourceMembers = normalizeMemberSet(sourceVideo.featured_members);
  const sourceTags = new Set(sourceVideo.tags.map((t) => t.trim().toLowerCase()).filter(Boolean));
  const erasById = new Map((bundle?.eras ?? []).map((e) => [e.era_id, e]));

  // Detect immediate next episode in the same self-variety series
  let nextSeriesVideoId: string | null = null;
  let matchingSeriesTitle: string | null = null;
  if (bundle) {
    const ser =
      (sourceVideo.series_id
        ? bundle.catalog.self_variety_series.find((s) => s.series_id === sourceVideo.series_id)
        : undefined) ??
      bundle.catalog.self_variety_series.find((s) =>
        s.episode_video_ids.includes(sourceVideo.video_id)
      );
    if (ser) {
      matchingSeriesTitle = ser.title_ko;
      const idx = ser.episode_video_ids.indexOf(sourceVideo.video_id);
      if (idx >= 0 && idx + 1 < ser.episode_video_ids.length) {
        nextSeriesVideoId = ser.episode_video_ids[idx + 1];
      }
    }
  }

  // Merge catalog + top archive items for this group ONLY
  const poolMap = new Map<string, { video: IdolVideo; isCurated: boolean; viewCount: number }>();
  const archiveViewMap = new Map<string, number>();
  if (archive && archive.group_id === gid) {
    for (const item of archive.items) {
      if (typeof item.view_count === 'number' && Number.isFinite(item.view_count)) {
        archiveViewMap.set(item.video_id, item.view_count);
      }
    }
  }

  if (bundle) {
    for (const v of bundle.catalog.videos) {
      if (v.video_id === sourceVideo.video_id) continue;
      poolMap.set(v.video_id, {
        video: v,
        isCurated: true,
        viewCount: archiveViewMap.get(v.video_id) ?? 0,
      });
    }
  }

  if (archive && archive.group_id === gid) {
    const topArch = [...archive.items]
      .filter((it) => it.video_id !== sourceVideo.video_id && !poolMap.has(it.video_id))
      .sort((a, b) => (b.view_count ?? 0) - (a.view_count ?? 0))
      .slice(0, 120);
    for (const it of topArch) {
      poolMap.set(it.video_id, {
        video: normalizeArchiveVideo(it),
        isCurated: false,
        viewCount: it.view_count ?? 0,
      });
    }
  }

  const chemistryPairs = bundle?.roadmap.chemistry_pairs ?? [];
  const scored: RecommendationMatch[] = [];

  for (const { video, isCurated, viewCount } of poolMap.values()) {
    let score = 0;
    const reasons: string[] = [];

    // 1. Immediate next series episode
    if (nextSeriesVideoId && video.video_id === nextSeriesVideoId) {
      score += 55;
      reasons.push(`${matchingSeriesTitle ?? '시리즈'} 다음 화 이어보기`);
    } else if (
      sourceVideo.series_id &&
      video.series_id &&
      video.series_id === sourceVideo.series_id
    ) {
      score += 22;
      reasons.push(`${video.series_title_ko ?? '같은 시리즈'} 정주행`);
    }

    // 2. Shared members & chemistry pair recognition
    const candMembers = normalizeMemberSet(video.featured_members);
    const sharedMembers = Array.from(candMembers).filter((m) => sourceMembers.has(m));
    if (sharedMembers.length > 0 && sharedMembers.length < (groupMeta?.members.length ?? 99)) {
      score += Math.min(20, sharedMembers.length * 7.5);
      reasons.push(`${sharedMembers.slice(0, 2).join('·')} 출연`);
    }

    for (const pair of chemistryPairs) {
      if (pair.highlight_video_id === video.video_id) {
        const pairKo = pair.member_ids.map((id) => memberIdToKo.get(id.toLowerCase()) ?? id);
        if (pairKo.some((m) => sourceMembers.has(m))) {
          score += 14;
          reasons.push(`${pair.pair_name_ko.split('(')[0].trim()} 케미`);
          break;
        }
      }
    }

    // 3. Same comeback era
    if (sourceVideo.era_id && video.era_id === sourceVideo.era_id) {
      score += 14;
      const era = erasById.get(video.era_id);
      if (era) {
        reasons.push(era.title_ko.split('(')[0].trim());
      }
    }

    // 4. Complementary or matching category
    if (video.category === sourceVideo.category) {
      score += 7;
      reasons.push(VIDEO_CATEGORY_META[video.category]?.shortKo ?? '');
    } else if (
      (sourceVideo.category === 'mv_concept' &&
        (video.category === 'stage_perf' || video.category === 'behind_live' || video.category === 'shorts_challenge')) ||
      (sourceVideo.category === 'self_variety' &&
        (video.category === 'meme_viral' || video.category === 'guest_variety'))
    ) {
      score += 10;
      reasons.push(`${VIDEO_CATEGORY_META[video.category]?.shortKo ?? ''} 이어보기`);
    }

    // 5. Shared tags
    const sharedTags = video.tags.filter((t) => sourceTags.has(t.trim().toLowerCase()));
    if (sharedTags.length > 0) {
      score += Math.min(9, sharedTags.length * 3);
    }

    // 6. Curated quality & real view-count signal
    if (video.is_recommended_entry) score += 7;
    if (isCurated) score += 6;
    if (viewCount > 0) score += Math.min(8, Math.log10(viewCount + 1));

    const deduped = Array.from(new Set(reasons.filter(Boolean))).slice(0, 3);
    scored.push({
      groupId: gid,
      videoId: video.video_id,
      titleKo: video.title_ko,
      yearLabel: (video.published_at || '').slice(0, 4) || GROUP_FALLBACK_META[gid]?.debutYear || '',
      category: video.category,
      availability: video.availability,
      thumbnailUrl: video.thumbnail_url,
      hqThumbnailUrl: video.hq_thumbnail_url,
      score: Math.round(score * 10) / 10,
      reasonTags: deduped,
      reasonKo: deduped.join(' · ') || `${VIDEO_CATEGORY_META[video.category]?.shortKo ?? '추천'} 이어보기`,
    });
  }

  scored.sort((a, b) => b.score - a.score || a.videoId.localeCompare(b.videoId));

  // Keep #1 (e.g. next episode), then enforce category variety so all 6 aren't identical format
  const picked: RecommendationMatch[] = [];
  const catCount = new Map<VideoCategory, number>();
  for (const cand of scored) {
    if (picked.length >= limit) break;
    const c = catCount.get(cand.category) ?? 0;
    if (picked.length > 0 && c >= 2) continue;
    picked.push(cand);
    catCount.set(cand.category, c + 1);
  }
  for (const cand of scored) {
    if (picked.length >= limit) break;
    if (!picked.some((p) => p.videoId === cand.videoId)) {
      picked.push(cand);
    }
  }
  return picked.slice(0, limit);
}

export interface RelatedGroupBridgeCard {
  relationshipId: string;
  partnerGroupId: GroupId;
  relationshipType: RelationshipType;
  labelKo: string;
  titleKo: string;
  meaningKo: string;
  sharedContext: string[];
  partnerBridgeVideo?: {
    videoId: string;
    titleKo: string;
    roleKo: string;
  };
}

/**
 * Returns opt-in partner group portals directly connected to a single group.
 * Shown clearly separated from single-group feeds so users consciously choose to cross into another group's room.
 */
export function computeRelatedGroupBridges(
  groupId: GroupId,
  relationships?: RelationshipCatalog | null,
  limit = 6
): RelatedGroupBridgeCard[] {
  if (!relationships?.relationships) return [];
  const bestByPartner = new Map<GroupId, { rel: GroupRelationship; weight: number }>();

  for (const rel of relationships.relationships) {
    if (rel.source_group_id !== groupId && rel.target_group_id !== groupId) continue;
    const partnerId =
      rel.source_group_id === groupId ? rel.target_group_id : rel.source_group_id;
    const weight = RELATION_WEIGHT[rel.relationship_type] + rel.strength * 0.4;
    const existing = bestByPartner.get(partnerId);
    if (!existing || weight > existing.weight) {
      bestByPartner.set(partnerId, { rel, weight });
    }
  }

  return Array.from(bestByPartner.entries())
    .sort((a, b) => b[1].weight - a[1].weight)
    .slice(0, limit)
    .map(([partnerGroupId, { rel }]) => {
      const partnerVid =
        rel.bridge_videos.find((bv) => bv.group_id === partnerGroupId) ??
        rel.bridge_videos[0];
      return {
        relationshipId: rel.id,
        partnerGroupId,
        relationshipType: rel.relationship_type,
        labelKo: rel.label_ko || RELATIONSHIP_TYPE_META[rel.relationship_type]?.labelKo || '연결 계보',
        titleKo: rel.title_ko,
        meaningKo: rel.meaning_ko,
        sharedContext: rel.shared_context,
        partnerBridgeVideo: partnerVid
          ? {
              videoId: partnerVid.video_id,
              titleKo: partnerVid.title_ko,
              roleKo: partnerVid.role_ko,
            }
          : undefined,
      };
    });
}
