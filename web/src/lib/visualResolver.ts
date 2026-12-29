import type {
  ConceptSet,
  GroupArchive,
  GroupBundle,
  GroupConceptSets,
  GroupId,
  GroupMeta,
  HubIndex,
  HubVideoUnit,
  IdolEra,
  IdolVideo,
  MemberDetailProfile,
  MemberProfile,
} from '../types/idol';

export interface ResolvedVisualStill {
  videoId: string;
  thumbnailUrl: string;
  hqThumbnailUrl: string;
  titleKo: string;
}

export function isExternalAssetUrl(pathOrUrl: string): boolean {
  const trimmed = pathOrUrl.trim();
  return (
    /^(https?:)?\/\//i.test(trimmed) ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:')
  );
}

export function resolveAssetUrl(relativeOrAbsolutePath: string): string {
  const trimmed = (relativeOrAbsolutePath ?? '').trim();
  if (!trimmed) return '';
  if (isExternalAssetUrl(trimmed)) {
    return trimmed;
  }
  const base =
    typeof import.meta !== 'undefined' &&
    import.meta.env &&
    typeof import.meta.env.BASE_URL === 'string'
      ? import.meta.env.BASE_URL
      : './';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}${trimmed.replace(/^\/+/, '')}`;
}

export function resolveActiveConceptSet(
  conceptSets?: GroupConceptSets | null,
  selectedSetId?: string | null
): ConceptSet | null {
  if (!conceptSets || !Array.isArray(conceptSets.sets) || conceptSets.sets.length === 0) {
    return null;
  }
  if (selectedSetId) {
    const matched = conceptSets.sets.find((s) => s.set_id === selectedSetId);
    if (matched) return matched;
  }
  if (conceptSets.default_set_id) {
    const def = conceptSets.sets.find((s) => s.set_id === conceptSets.default_set_id);
    if (def) return def;
  }
  return conceptSets.sets[0] ?? null;
}

export function resolveConceptMemberPortraitPath(
  memberId: string,
  activeConceptSet?: ConceptSet | null
): string | null {
  if (!activeConceptSet?.member_portraits) return null;
  const direct = activeConceptSet.member_portraits[memberId];
  if (direct) return direct;
  const lower = memberId.toLowerCase();
  for (const [k, v] of Object.entries(activeConceptSet.member_portraits)) {
    if (k.toLowerCase() === lower && v) {
      return v;
    }
  }
  return null;
}

export function resolveMemberPortraitUrl(
  groupId: GroupId,
  member: Pick<MemberProfile | MemberDetailProfile, 'member_id' | 'portrait_path'>,
  activeConceptSet?: ConceptSet | null
): string {
  const conceptPortrait = resolveConceptMemberPortraitPath(
    member.member_id,
    activeConceptSet
  );
  const rel =
    conceptPortrait ||
    member.portrait_path ||
    `media/${groupId}/members/${member.member_id}/avatar.jpg`;
  return resolveAssetUrl(rel);
}

export function resolveGroupHeroPhotoUrl(
  groupId: GroupId,
  groupMeta?: GroupMeta | null,
  bundle?: GroupBundle | null,
  activeConceptSet?: ConceptSet | null
): string {
  const conceptSet =
    activeConceptSet ?? resolveActiveConceptSet(bundle?.conceptSets ?? null);
  if (conceptSet?.group_photo_path) {
    return resolveAssetUrl(conceptSet.group_photo_path);
  }
  if (groupMeta?.hero_photo_path) {
    return resolveAssetUrl(groupMeta.hero_photo_path);
  }
  const groupPhoto = bundle?.photos.items.find((p) => p.kind === 'group');
  if (groupPhoto?.src) {
    return resolveAssetUrl(groupPhoto.src);
  }
  return resolveAssetUrl(`media/${groupId}/group/01.jpg`);
}

function isDisallowedMqThumb(url: string): boolean {
  return /\/mqdefault\.(jpg|webp)(\?.*)?$/i.test(url);
}

function extractYtVideoIdFromUrl(url: string): string | null {
  const match = url.match(/i\.ytimg\.com\/vi(?:_webp)?\/([^/?#]+)\/[^/?#]+(?:\?.*)?$/i);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

/**
 * Builds an ordered list of image URLs with strict YouTube HD fallback:
 * maxresdefault -> sddefault -> hqdefault (never mqdefault).
 */
export function buildResilientPhotoCandidates(
  primaryUrl?: string | null,
  secondaryUrl?: string | null
): string[] {
  const rawList: string[] = [];
  const pushUrl = (raw?: string | null) => {
    const trimmed = (raw ?? '').trim();
    if (!trimmed) return;
    const resolved = resolveAssetUrl(trimmed);
    if (!resolved) return;
    if (isDisallowedMqThumb(resolved)) {
      const ytId = extractYtVideoIdFromUrl(resolved);
      if (ytId) {
        rawList.push(`https://i.ytimg.com/vi/${encodeURIComponent(ytId)}/hqdefault.jpg`);
      }
      return;
    }
    rawList.push(resolved);
  };

  pushUrl(primaryUrl);
  pushUrl(secondaryUrl);

  const expanded: string[] = [];
  const seen = new Set<string>();
  const addUnique = (url: string) => {
    if (!url || isDisallowedMqThumb(url) || seen.has(url)) return;
    seen.add(url);
    expanded.push(url);
  };

  for (const url of rawList) {
    addUnique(url);
    const ytId = extractYtVideoIdFromUrl(url);
    if (ytId) {
      const encoded = encodeURIComponent(ytId);
      if (/\/maxresdefault\.(jpg|webp)(\?.*)?$/i.test(url)) {
        addUnique(`https://i.ytimg.com/vi/${encoded}/sddefault.jpg`);
        addUnique(`https://i.ytimg.com/vi/${encoded}/hqdefault.jpg`);
      } else if (/\/sddefault\.(jpg|webp)(\?.*)?$/i.test(url)) {
        addUnique(`https://i.ytimg.com/vi/${encoded}/hqdefault.jpg`);
      }
    }
  }

  return expanded;
}

export function resolveEraCoverUrl(era: IdolEra): string {
  const rel = era.cover_path || `media/${era.group_id}/albums/${era.era_id}.jpg`;
  return resolveAssetUrl(rel);
}

export function resolveLatestEra(
  eras: readonly IdolEra[],
  latestEraId?: string | null
): IdolEra | undefined {
  if (eras.length === 0) return undefined;
  if (latestEraId) {
    const matched = eras.find((e) => e.era_id === latestEraId);
    if (matched) return matched;
  }
  return [...eras].sort((a, b) =>
    (b.release_date || '').localeCompare(a.release_date || '')
  )[0];
}

export function resolveGroupPosterStill(
  groupId: GroupId,
  hub: HubIndex
): ResolvedVisualStill | null {
  const candidates: HubVideoUnit[] = [
    ...(hub.hero_candidates ?? []),
    ...(hub.latest_uploads ?? []),
    ...(hub.themed_rails ?? []).flatMap((r) => r.items),
  ].filter((u) => u.group_id === groupId && Boolean(u.video_id));

  if (candidates.length === 0) return null;

  const scoreUnit = (u: HubVideoUnit): number => {
    let s = 0;
    if (u.category === 'mv_concept') s += 40;
    else if (u.category === 'stage_perf') s += 30;
    else if (u.category === 'live_vocal') s += 20;
    if (u.published_at?.startsWith('2026')) s += 24;
    if (u.thumbnail_url.includes('maxresdefault')) s += 15;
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

export function resolveMemberPortraitStill(
  member: Pick<MemberProfile, 'member_id' | 'name_ko' | 'name_en'>,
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
    if (
      nameEnLower.length >= 3 &&
      new RegExp(`\\b${nameEnLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(lower)
    ) {
      return true;
    }
    return false;
  };

  const scored: Array<{ still: ResolvedVisualStill; score: number }> = [];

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
    if (v.published_at?.startsWith('2026')) s += 18;
    if (v.category === 'live_vocal' || v.category === 'stage_perf' || v.category === 'mv_concept') {
      s += 16;
    }
    if (v.thumbnail_url.includes('maxresdefault')) s += 14;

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
      if (inTitle) s += 30;
      if (it.published_at?.startsWith('2026')) s += 18;
      if (it.thumbnail_url.includes('maxresdefault')) s += 12;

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

  const fallback: IdolVideo | undefined =
    bundle.catalog.videos.find((v) => v.category === 'mv_concept') ?? bundle.catalog.videos[0];
  if (!fallback) return null;
  return {
    videoId: fallback.video_id,
    thumbnailUrl: fallback.thumbnail_url,
    hqThumbnailUrl: fallback.hq_thumbnail_url,
    titleKo: fallback.title_ko,
  };
}
