import type {
  GroupArchive,
  GroupBundle,
  GroupId,
  HubIndex,
  HubVideoUnit,
  IdolVideo,
  MemberProfile,
} from '../types/idol';
import { resolveBrandAssetUrl } from '../components/BrandAssets';

export interface ResolvedVisualStill {
  videoId: string;
  thumbnailUrl: string;
  hqThumbnailUrl: string;
  titleKo: string;
}

/**
 * Returns the bundled local official portrait URL (4:5 headshot) for a member.
 */
export function resolveMemberPortraitUrl(
  groupId: GroupId,
  member: Pick<MemberProfile, 'member_id' | 'portrait_path'>
): string {
  const rel = member.portrait_path || `members/${groupId}/${member.member_id}.jpg`;
  return resolveBrandAssetUrl(rel);
}

/**
 * Picks the cleanest iconic photographic still (preferring MV / Stage over text-heavy variety thumbnails)
 * for each of the 27 groups directly from Tier-1 HubIndex.
 */
export function resolveGroupPosterStill(
  groupId: GroupId,
  hub: HubIndex
): ResolvedVisualStill | null {
  const candidates: HubVideoUnit[] = [
    ...(hub.hero_candidates ?? []),
    ...(hub.themed_rails ?? []).flatMap((r) => r.items),
    ...(hub.top10_pool ?? []),
    ...(hub.atlas_overview?.contact_sheet ?? []),
    ...(hub.random_pool ?? []),
  ].filter((u) => u.group_id === groupId && Boolean(u.video_id));

  if (candidates.length === 0) return null;

  const scoreUnit = (u: HubVideoUnit): number => {
    let s = 0;
    if (u.category === 'mv_concept') s += 40;
    else if (u.category === 'stage_perf') s += 30;
    else if (u.category === 'live_vocal') s += 20;
    else if (u.category === 'behind_live') s += 10;
    if (u.thumbnail_url.includes('maxresdefault')) s += 15;
    if (u.is_recommended_entry) s += 8;
    // Slight preference for Official MV titles (clean cinematography, minimal Korean variety text overlays)
    const t = u.title_ko.toUpperCase();
    if (t.includes('MV') || t.includes('M/V')) s += 14;
    return s;
  };

  const best = [...candidates].sort((a, b) => scoreUnit(b) - scoreUnit(a))[0];
  return {
    videoId: best.video_id,
    thumbnailUrl: best.thumbnail_url,
    hqThumbnailUrl: best.hq_thumbnail_url,
    titleKo: best.title_ko,
  };
}

/**
 * Resolves a real solo or member-focused HD video still for each member of a group
 * from Tier-2 catalog.json and (when loaded) full archive.json.
 * Never falls back to emoji placeholders.
 */
export function resolveMemberPortraitStill(
  member: MemberProfile,
  bundle: GroupBundle,
  archive?: GroupArchive | null
): ResolvedVisualStill | null {
  const nameKo = member.name_ko.trim();
  const nameKoLower = nameKo.toLowerCase();
  const nameEnLower = member.name_en.trim().toLowerCase();
  const memberIdLower = member.member_id.trim().toLowerCase();

  const matchesRef = (ref: string): boolean => {
    const r = ref.trim().toLowerCase();
    return r === nameKoLower || r === nameEnLower || r === memberIdLower;
  };

  const titleMentionsMember = (title: string): boolean => {
    const lower = title.toLowerCase();
    if (nameKo.length >= 2 && lower.includes(nameKoLower)) return true;
    if (nameEnLower.length >= 3 && new RegExp(`\\b${nameEnLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(lower)) {
      return true;
    }
    return false;
  };

  interface ScoredCandidate {
    still: ResolvedVisualStill;
    score: number;
  }

  const scored: ScoredCandidate[] = [];

  for (const v of bundle.catalog.videos) {
    const members = v.featured_members ?? [];
    const hasMember = members.some(matchesRef);
    const inTitle = titleMentionsMember(v.title_ko);
    if (!hasMember && !inTitle) continue;

    let s = 0;
    if (members.length === 1 && hasMember) s += 55;
    else if (members.length === 2 && hasMember) s += 26;
    else if (hasMember) s += 6;

    if (inTitle) s += 32;
    if (v.category === 'live_vocal' || v.category === 'stage_perf' || v.category === 'mv_concept') s += 16;
    if (v.category === 'shorts_challenge') s -= 12;
    if (v.thumbnail_url.includes('maxresdefault')) s += 14;
    if (v.title_ko.includes('Cover') || v.title_ko.includes('직캠') || v.title_ko.includes('리무진')) s += 14;

    scored.push({
      score: s,
      still: {
        videoId: v.video_id,
        thumbnailUrl: v.thumbnail_url,
        hqThumbnailUrl: v.hq_thumbnail_url,
        titleKo: v.title_ko,
      },
    });
  }

  if (archive && archive.group_id === bundle.group_id) {
    for (const it of archive.items) {
      if (it.is_short) continue;
      const members = it.featured_members ?? [];
      const hasMember = members.some(matchesRef);
      const inTitle = titleMentionsMember(it.title_ko);
      if (!inTitle && !(members.length === 1 && hasMember)) continue;

      let s = 0;
      if (members.length === 1 && hasMember) s += 50;
      else if (members.length === 2 && hasMember) s += 22;
      if (inTitle) s += 30;
      if (it.category === 'live_vocal' || it.category === 'stage_perf') s += 14;
      if (it.thumbnail_url.includes('maxresdefault')) s += 12;
      if (it.title_ko.includes('Cover') || it.title_ko.includes('직캠') || it.title_ko.includes('CAM')) s += 15;
      if (typeof it.view_count === 'number' && it.view_count > 100_000) s += 8;

      scored.push({
        score: s,
        still: {
          videoId: it.video_id,
          thumbnailUrl: it.thumbnail_url,
          hqThumbnailUrl: it.hq_thumbnail_url,
          titleKo: it.title_ko,
        },
      });
    }
  }

  if (scored.length > 0) {
    scored.sort((a, b) => b.score - a.score);
    return scored[0].still;
  }

  // Graceful fallback to group's flagship MV/recommended video
  const fallback: IdolVideo | undefined =
    bundle.catalog.videos.find((v) => v.category === 'mv_concept') ??
    bundle.catalog.videos[0];
  if (!fallback) return null;
  return {
    videoId: fallback.video_id,
    thumbnailUrl: fallback.thumbnail_url,
    hqThumbnailUrl: fallback.hq_thumbnail_url,
    titleKo: fallback.title_ko,
  };
}
