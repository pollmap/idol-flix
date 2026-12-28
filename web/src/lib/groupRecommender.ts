import type {
  ArchiveVideoItem,
  DurationBucket,
  GroupArchive,
  GroupBundle,
  GroupId,
  GroupMeta,
  GroupRecommendMood,
  IdolEra,
  IdolVideo,
  VideoCategory,
} from '../types/idol';
import { VIDEO_CATEGORY_META, resolveMemberLabels } from './formatters';
import { normalizeArchiveVideo } from '../components/VideoCard';

export interface GroupRecommendCandidate {
  video: IdolVideo;
  isCurated: boolean;
  viewCount: number;
  isShort: boolean;
}

export interface GroupRecommendedItem {
  video: IdolVideo;
  isCurated: boolean;
  viewCount: number;
  score: number;
  reasonKo: string;
  reasonTags: string[];
}

export interface GroupRecommendInput {
  groupId: GroupId;
  groupMeta?: GroupMeta;
  bundle?: GroupBundle | null;
  archive?: GroupArchive | null;
  selectedMembers: readonly string[];
  selectedEraId: string;
  durationBucket: DurationBucket;
  mood: GroupRecommendMood;
  recentVideoIds?: ReadonlySet<string>;
  shuffleSeed: number;
  limit?: number;
}

export interface GroupRecommendOutput {
  totalPoolCount: number;
  matchedPoolCount: number;
  items: GroupRecommendedItem[];
}

function fnv1a(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function matchesDuration(video: IdolVideo, isShort: boolean, bucket: DurationBucket): boolean {
  if (bucket === 'all') return true;
  const dur = video.duration_sec || 0;
  if (bucket === 'shorts') {
    return isShort || video.category === 'shorts_challenge' || (dur > 0 && dur <= 65);
  }
  if (bucket === 'medium') {
    return !isShort && dur > 65 && dur < 900;
  }
  // long: 15분 이상 풀 자컨/예능/라이브
  return !isShort && dur >= 900;
}

const MOOD_CATEGORIES: Record<GroupRecommendMood, ReadonlySet<VideoCategory> | null> = {
  balanced: null,
  variety_laugh: new Set<VideoCategory>(['self_variety', 'guest_variety', 'meme_viral']),
  stage_live: new Set<VideoCategory>(['stage_perf', 'live_vocal', 'mv_concept']),
  shorts_binge: new Set<VideoCategory>(['shorts_challenge', 'meme_viral']),
  behind_daily: new Set<VideoCategory>(['behind_live', 'self_variety']),
  hidden_gems: null,
};

export function mergeGroupVideoPool(
  bundle?: GroupBundle | null,
  archive?: GroupArchive | null,
  groupMeta?: GroupMeta
): GroupRecommendCandidate[] {
  const byId = new Map<string, GroupRecommendCandidate>();

  const viewCountMap = new Map<string, number>();
  const shortFlagMap = new Map<string, boolean>();
  if (archive) {
    for (const item of archive.items) {
      if (typeof item.view_count === 'number' && Number.isFinite(item.view_count)) {
        viewCountMap.set(item.video_id, item.view_count);
      }
      shortFlagMap.set(item.video_id, Boolean(item.is_short));
    }
  }

  const groupsArr = groupMeta ? [groupMeta] : undefined;

  if (bundle) {
    for (const v of bundle.catalog.videos) {
      const normalizedMembers = resolveMemberLabels(v.group_id, v.featured_members, groupsArr);
      byId.set(v.video_id, {
        video:
          normalizedMembers.length > 0
            ? { ...v, featured_members: normalizedMembers }
            : v,
        isCurated: true,
        viewCount: viewCountMap.get(v.video_id) ?? 0,
        isShort:
          shortFlagMap.get(v.video_id) ??
          (v.category === 'shorts_challenge' || (v.duration_sec > 0 && v.duration_sec <= 65)),
      });
    }
  }

  if (archive) {
    for (const raw of archive.items as ArchiveVideoItem[]) {
      if (!raw.video_id || byId.has(raw.video_id)) continue;
      const norm = normalizeArchiveVideo(raw);
      const normalizedMembers = resolveMemberLabels(norm.group_id, norm.featured_members, groupsArr);
      byId.set(raw.video_id, {
        video:
          normalizedMembers.length > 0
            ? { ...norm, featured_members: normalizedMembers }
            : norm,
        isCurated: false,
        viewCount:
          typeof raw.view_count === 'number' && Number.isFinite(raw.view_count)
            ? raw.view_count
            : 0,
        isShort: Boolean(raw.is_short || raw.category === 'shorts_challenge'),
      });
    }
  }

  return Array.from(byId.values());
}

function formatCompactViewsKo(views: number): string {
  if (!Number.isFinite(views) || views < 10_000) return '';
  if (views >= 100_000_000) return `조회수 ${(views / 100_000_000).toFixed(1)}억`;
  if (views >= 10_000) return `조회수 ${Math.round(views / 10_000).toLocaleString()}만`;
  return '';
}

export function computeGroupRecommendations({
  groupId,
  groupMeta,
  bundle = null,
  archive = null,
  selectedMembers,
  selectedEraId,
  durationBucket,
  mood,
  recentVideoIds,
  shuffleSeed,
  limit = 6,
}: GroupRecommendInput): GroupRecommendOutput {
  const fullPool = mergeGroupVideoPool(bundle, archive, groupMeta);
  if (fullPool.length === 0) {
    return { totalPoolCount: 0, matchedPoolCount: 0, items: [] };
  }

  const memberSet = new Set(selectedMembers.map((m) => m.trim().toLowerCase()).filter(Boolean));
  const eraTitleMap = new Map<string, IdolEra>(
    (bundle?.eras ?? []).map((e) => [e.era_id, e])
  );
  const chemistryPairs = bundle?.roadmap.chemistry_pairs ?? [];
  const memberIdToKo = new Map<string, string>();
  for (const m of groupMeta?.members ?? []) {
    memberIdToKo.set(m.member_id.toLowerCase(), m.name_ko);
    memberIdToKo.set(m.name_en.toLowerCase(), m.name_ko);
    memberIdToKo.set(m.name_ko.toLowerCase(), m.name_ko);
  }

  const moodCats = MOOD_CATEGORIES[mood];

  // Filter strictly by hard constraints (member, era, duration, mood category)
  const filtered = fullPool.filter((cand) => {
    const { video, isShort, isCurated } = cand;
    if (selectedEraId && video.era_id !== selectedEraId) return false;
    if (!matchesDuration(video, isShort, durationBucket)) return false;

    if (mood === 'hidden_gems' && isCurated && fullPool.length > 60) {
      return false;
    }

    if (moodCats && !moodCats.has(video.category)) {
      if (!(mood === 'shorts_binge' && isShort)) return false;
    }

    if (memberSet.size > 0) {
      const vMembers = new Set(video.featured_members.map((m) => m.trim().toLowerCase()));
      let hitCount = 0;
      for (const req of memberSet) {
        if (vMembers.has(req)) hitCount += 1;
      }
      if (hitCount === 0) return false;
    }

    return true;
  });

  if (filtered.length === 0) {
    return {
      totalPoolCount: fullPool.length,
      matchedPoolCount: 0,
      items: [],
    };
  }

  const maxLogViews = Math.max(
    1,
    ...filtered.map((c) => Math.log1p(Math.max(0, c.viewCount)))
  );

  // Score every matched candidate with multi-factor stanning weights + anti-repeat + seeded exploration
  const scored = filtered.map((cand) => {
    const { video, isCurated, viewCount } = cand;
    let score = 0;
    const reasons: string[] = [];

    // 1. Member affinity & joint chemistry boost
    const matchedMembers: string[] = [];
    if (memberSet.size > 0) {
      for (const m of video.featured_members) {
        if (memberSet.has(m.trim().toLowerCase())) {
          matchedMembers.push(m);
        }
      }
      score += matchedMembers.length * 26;
      if (memberSet.size >= 2 && matchedMembers.length >= 2) {
        score += 24;
        reasons.push(`${matchedMembers.slice(0, 2).join('·')} 합동 케미`);
      } else if (matchedMembers.length === 1) {
        reasons.push(`${matchedMembers[0]} 픽`);
      }
    }

    // Named chemistry pair match
    for (const pair of chemistryPairs) {
      if (pair.highlight_video_id === video.video_id) {
        score += 18;
        const shortPair = pair.pair_name_ko.split('(')[0].trim();
        reasons.push(`${shortPair} 대표 케미`);
        break;
      }
      if (memberSet.size >= 2) {
        const pairKo = pair.member_ids
          .map((id) => memberIdToKo.get(id.toLowerCase()) ?? id)
          .map((s) => s.toLowerCase());
        const overlap = pairKo.filter((m) => memberSet.has(m)).length;
        if (overlap >= 2 && matchedMembers.length >= 2) {
          score += 14;
          const shortPair = pair.pair_name_ko.split('(')[0].trim();
          if (!reasons.some((r) => r.includes(shortPair))) {
            reasons.push(`${shortPair} 케미`);
          }
          break;
        }
      }
    }

    // 2. Curated stanning quality vs hidden-gem archive discovery
    if (mood === 'hidden_gems') {
      const viewScore = (Math.log1p(Math.max(0, viewCount)) / maxLogViews) * 28;
      score += viewScore;
      const vcLabel = formatCompactViewsKo(viewCount);
      reasons.push(vcLabel ? `숨은 아카이브 · ${vcLabel}` : '숨은 공식 아카이브 발굴');
    } else {
      if (video.is_recommended_entry) {
        score += 18;
        reasons.push('입덕 필수 1순위');
      } else if (isCurated) {
        score += 11;
      }
      if (viewCount > 0) {
        score += (Math.log1p(viewCount) / maxLogViews) * 16;
      }
    }

    // 3. Era & category context
    const era = video.era_id ? eraTitleMap.get(video.era_id) : undefined;
    if (selectedEraId && era) {
      score += 14;
      reasons.push(era.title_ko.split('(')[0].trim());
    }

    const catShort = VIDEO_CATEGORY_META[video.category]?.shortKo ?? '';
    if (catShort) {
      reasons.push(catShort);
    }

    if (video.series_title_ko) {
      score += 6;
    }

    // 4. Anti-repeat cooldown penalty
    if (recentVideoIds?.has(video.video_id)) {
      score -= 70;
    }

    // 5. Controlled exploration jitter (keeps high quality on top while surfacing fresh picks each shuffle)
    const jitter = (fnv1a(`${groupId}:${shuffleSeed}:${mood}:${video.video_id}`) % 1000) / 1000;
    const jitterAmplitude = mood === 'hidden_gems' ? 32 : 26;
    score += jitter * jitterAmplitude;

    const dedupedReasons = Array.from(new Set(reasons.filter(Boolean))).slice(0, 3);
    const vcTag = formatCompactViewsKo(viewCount);
    if (dedupedReasons.length < 3 && vcTag && !dedupedReasons.some((r) => r.includes('조회수'))) {
      dedupedReasons.push(vcTag);
    }

    return {
      video,
      isCurated,
      viewCount,
      score,
      reasonTags: dedupedReasons,
      reasonKo: dedupedReasons.join(' · ') || `${catShort || '공식 아카이브'} 맞춤 추천`,
    };
  });

  // Sort top working set and apply MMR-style greedy diversity re-ranking across category, era, and curated/archive mix
  scored.sort((a, b) => b.score - a.score || a.video.video_id.localeCompare(b.video.video_id));
  const poolCap = scored.slice(0, Math.min(scored.length, 160));

  const picked: GroupRecommendedItem[] = [];
  const remaining = [...poolCap];
  const catCounts = new Map<VideoCategory, number>();
  const eraCounts = new Map<string, number>();
  let curatedCount = 0;

  while (picked.length < limit && remaining.length > 0) {
    let bestIdx = 0;
    let bestAdjusted = Number.NEGATIVE_INFINITY;

    for (let i = 0; i < remaining.length; i += 1) {
      const cand = remaining[i];
      let adj = cand.score;

      const sameCat = catCounts.get(cand.video.category) ?? 0;
      if (mood === 'balanced' || mood === 'hidden_gems') {
        adj -= sameCat * 18;
      } else {
        adj -= sameCat * 7;
      }

      if (cand.video.era_id) {
        const sameEra = eraCounts.get(cand.video.era_id) ?? 0;
        adj -= sameEra * 9;
      }

      // When drawing from a huge archive in balanced mode, blend 3-4 curated + 2-3 archive gems
      if (mood === 'balanced' && fullPool.length > 120) {
        if (cand.isCurated && curatedCount >= 4) adj -= 16;
        if (!cand.isCurated && picked.length >= 2 && curatedCount === picked.length) adj += 12;
      }

      if (adj > bestAdjusted) {
        bestAdjusted = adj;
        bestIdx = i;
      }
    }

    const [chosen] = remaining.splice(bestIdx, 1);
    picked.push({
      ...chosen,
      score: Math.round(chosen.score * 10) / 10,
    });
    catCounts.set(chosen.video.category, (catCounts.get(chosen.video.category) ?? 0) + 1);
    if (chosen.video.era_id) {
      eraCounts.set(chosen.video.era_id, (eraCounts.get(chosen.video.era_id) ?? 0) + 1);
    }
    if (chosen.isCurated) curatedCount += 1;
  }

  return {
    totalPoolCount: fullPool.length,
    matchedPoolCount: filtered.length,
    items: picked,
  };
}
