import type {
  GalleryPhotoCategory,
  GalleryPhotoItem,
  GroupPhotoGallery,
  GroupPhotos,
  MemberProfile,
  PhotoAspect,
  PhotoItem,
  PhotoKind,
  PhotoShotScope,
  PhotoType,
} from '../types/idol';
import { formatDateDot } from './formatters';
import { isExternalAssetUrl } from './visualResolver';

const VALID_GALLERY_CATEGORIES = new Set<string>([
  'official_concept',
  'editorial_press',
  'stage_fancam',
  'behind_daily',
  'album_goods',
]);

const VALID_PHOTO_TYPES = new Set<string>([
  'official_concept',
  'editorial_magazine',
  'event_press',
  'stage_photo',
  'album_goods',
  'video_still',
]);

const YOUTUBE_THUMB_HOST_RE = /i\.ytimg\.com|img\.youtube\.com/i;
const MAGAZINE_HINT_RE =
  /화보|매거진|magazine|marie\s*claire|vogue|elle|bazaar|wkorea|w\s*korea|gq|dazed|cosmopolitan|allure|esquire|nylon|singles|arenakorea|eyesmag|광고/i;
const STAGE_HINT_RE = /무대|콘서트|공연|쇼케이스\s*무대|페스티벌|concert|stage|performance/i;

export function isYouTubeStillUrl(url?: string | null): boolean {
  return Boolean(url && YOUTUBE_THUMB_HOST_RE.test(url));
}

export function normalizeGalleryCategory(
  raw?: string | null,
  fallbackKind?: PhotoKind
): GalleryPhotoCategory {
  if (raw && VALID_GALLERY_CATEGORIES.has(raw)) {
    return raw as GalleryPhotoCategory;
  }
  if (fallbackKind === 'album' || fallbackKind === 'lightstick') {
    return 'album_goods';
  }
  if (fallbackKind === 'group') {
    return 'official_concept';
  }
  return 'editorial_press';
}

export function resolvePhotoType(
  item: Pick<
    GalleryPhotoItem,
    'photo_type' | 'category' | 'full_url' | 'thumb_url' | 'title_ko' | 'source_name'
  >,
  fallbackKind?: PhotoKind
): PhotoType {
  // Hard guard: YouTube thumbnail URLs are always classified strictly as video_still
  if (isYouTubeStillUrl(item.full_url) || isYouTubeStillUrl(item.thumb_url)) {
    return 'video_still';
  }
  if (item.photo_type && VALID_PHOTO_TYPES.has(item.photo_type)) {
    return item.photo_type;
  }
  if (item.category === 'official_concept' || fallbackKind === 'group') {
    return 'official_concept';
  }
  if (
    item.category === 'album_goods' ||
    fallbackKind === 'album' ||
    fallbackKind === 'lightstick'
  ) {
    return 'album_goods';
  }
  const combinedText = `${item.title_ko ?? ''} ${item.source_name ?? ''}`;
  if (item.category === 'editorial_press') {
    return MAGAZINE_HINT_RE.test(combinedText) ? 'editorial_magazine' : 'event_press';
  }
  if (item.category === 'stage_fancam') {
    if (STAGE_HINT_RE.test(combinedText) && !/youtube/i.test(item.source_name ?? '')) {
      return 'stage_photo';
    }
    return 'video_still';
  }
  if (item.category === 'behind_daily') {
    return /youtube/i.test(item.source_name ?? '') ? 'video_still' : 'event_press';
  }
  return 'event_press';
}

export function isRealPhotograph(
  item: Pick<
    GalleryPhotoItem,
    'photo_type' | 'category' | 'full_url' | 'thumb_url' | 'title_ko' | 'source_name'
  >
): boolean {
  return resolvePhotoType(item) !== 'video_still';
}

export function resolveShotScope(
  item: Pick<GalleryPhotoItem, 'shot_scope' | 'member_ids'>
): PhotoShotScope {
  const count = Array.isArray(item.member_ids) ? item.member_ids.length : 0;
  if (item.shot_scope === 'solo' && count === 1) return 'solo';
  if (item.shot_scope === 'unit' && count >= 2 && count <= 3) return 'unit';
  if (item.shot_scope === 'group') return 'group';
  if (count === 1) return 'solo';
  if (count >= 2 && count <= 3) return 'unit';
  return 'group';
}

export function resolvePhotoAspect(
  item: Pick<GalleryPhotoItem, 'aspect' | 'width' | 'height' | 'photo_type' | 'shot_scope' | 'category'>
): PhotoAspect {
  if (
    item.aspect === 'portrait' ||
    item.aspect === 'landscape' ||
    item.aspect === 'square'
  ) {
    return item.aspect;
  }
  const w = item.width ?? 0;
  const h = item.height ?? 0;
  if (w > 0 && h > 0) {
    const ratio = w / h;
    if (ratio < 0.9) return 'portrait';
    if (ratio > 1.15) return 'landscape';
    return 'square';
  }
  if (item.photo_type === 'album_goods' || item.category === 'album_goods') {
    return 'square';
  }
  if (item.photo_type === 'video_still' || item.shot_scope === 'group') {
    return 'landscape';
  }
  return 'portrait';
}

export function sanitizeDownloadFilename(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!cleaned) return 'idol_archive_photo.jpg';
  if (/\.(jpe?g|png|webp)$/i.test(cleaned)) {
    return cleaned;
  }
  return `${cleaned}.jpg`;
}

export function legacyPhotoToGalleryItem(photo: PhotoItem): GalleryPhotoItem {
  const inferredCategory: GalleryPhotoCategory =
    photo.category ??
    (photo.kind === 'album' || photo.kind === 'lightstick'
      ? 'album_goods'
      : photo.kind === 'group' || /컨셉|콘셉트|concept|티저|프로필/i.test(photo.title_ko)
        ? 'official_concept'
        : 'editorial_press');

  const base: GalleryPhotoItem = {
    id: photo.photo_id,
    group_id: photo.group_id,
    member_ids: photo.member_ids ?? [],
    category: inferredCategory,
    photo_type: photo.photo_type,
    shot_scope: photo.shot_scope,
    aspect: photo.aspect,
    era_id: photo.era_id ?? null,
    concept_tag: photo.concept_tag ?? null,
    title_ko: photo.title_ko,
    date: (photo.date_label ?? '').replace(/\./g, '-'),
    width: photo.width ?? 0,
    height: photo.height ?? 0,
    thumb_url: photo.thumb_src || photo.src,
    full_url: photo.src,
    source_name: photo.source_name,
    cors_download: photo.cors_download ?? !isExternalAssetUrl(photo.src),
    source_url: photo.source_url,
    license: photo.license,
    caption_ko: photo.caption_ko,
    view_count: photo.view_count ?? null,
    popularity_score: photo.popularity_score ?? null,
  };

  return {
    ...base,
    photo_type: resolvePhotoType(base, photo.kind),
    shot_scope: resolveShotScope(base),
    aspect: resolvePhotoAspect(base),
  };
}

export function galleryItemToPhotoItem(item: GalleryPhotoItem): PhotoItem {
  const photoType = resolvePhotoType(item);
  const shotScope = resolveShotScope(item);
  const aspect = resolvePhotoAspect({ ...item, photo_type: photoType, shot_scope: shotScope });

  const kind: PhotoKind =
    photoType === 'album_goods' || item.category === 'album_goods'
      ? /응원봉|lightstick/i.test(item.title_ko)
        ? 'lightstick'
        : 'album'
      : shotScope === 'group'
        ? 'group'
        : 'member';

  const dateLabel = formatDateDot(item.date ?? '');
  const memberSlug = item.member_ids[0] ?? 'group';
  const extMatch = (item.full_url ?? '').match(/\.(jpe?g|png|webp)(?:[?#].*)?$/i);
  const ext = extMatch ? extMatch[1].toLowerCase() : 'jpg';
  const safeId = item.id.replace(/[^a-zA-Z0-9_-]/g, '_');

  return {
    photo_id: item.id,
    group_id: item.group_id,
    kind,
    member_ids: item.member_ids ?? [],
    era_id: item.era_id ?? null,
    concept_tag: item.concept_tag ?? null,
    category: normalizeGalleryCategory(item.category, kind),
    photo_type: photoType,
    shot_scope: shotScope,
    aspect,
    title_ko: item.title_ko,
    caption_ko: item.caption_ko,
    date_label: dateLabel,
    width: item.width ?? 0,
    height: item.height ?? 0,
    src: item.full_url || item.thumb_url,
    thumb_src: item.thumb_url || item.full_url,
    download_filename: sanitizeDownloadFilename(
      `${item.group_id}_${memberSlug}_${safeId}.${ext}`
    ),
    source_name: item.source_name,
    source_url: item.source_url,
    license: item.license,
    cors_download:
      item.cors_download !== undefined
        ? item.cors_download
        : !isExternalAssetUrl(item.full_url || item.thumb_url),
    view_count: item.view_count ?? null,
    popularity_score: item.popularity_score ?? null,
  };
}

function canonicalPhotoKey(url: string): string {
  return url.trim().replace(/^\.?\//, '').toLowerCase();
}

/**
 * Merges massive Tier-2 photos_gallery.json items with legacy photos.json items
 * while normalizing photo_type, shot_scope, and aspect cleanly without duplicates.
 */
export function mergeGroupPhotoGallery(
  gallery?: GroupPhotoGallery | null,
  legacyPhotos?: GroupPhotos | null
): GalleryPhotoItem[] {
  const out: GalleryPhotoItem[] = [];
  const seenIds = new Set<string>();
  const seenUrls = new Set<string>();

  const pushItem = (raw: GalleryPhotoItem, fallbackKind?: PhotoKind) => {
    const full = (raw.full_url || raw.thumb_url || '').trim();
    const thumb = (raw.thumb_url || raw.full_url || '').trim();
    if (!full && !thumb) return;
    const urlKey = canonicalPhotoKey(full);
    if (seenIds.has(raw.id) || seenUrls.has(urlKey)) return;
    seenIds.add(raw.id);
    seenUrls.add(urlKey);

    const memberIds = Array.isArray(raw.member_ids) ? raw.member_ids : [];
    const normalizedCat = normalizeGalleryCategory(raw.category, fallbackKind);
    const resolvedType = resolvePhotoType(
      { ...raw, category: normalizedCat, thumb_url: thumb, full_url: full },
      fallbackKind
    );
    const resolvedScope = resolveShotScope({
      shot_scope: raw.shot_scope,
      member_ids: memberIds,
    });
    const resolvedAspect = resolvePhotoAspect({
      ...raw,
      category: normalizedCat,
      photo_type: resolvedType,
      shot_scope: resolvedScope,
    });

    out.push({
      ...raw,
      category: normalizedCat,
      photo_type: resolvedType,
      shot_scope: resolvedScope,
      aspect: resolvedAspect,
      member_ids: memberIds,
      thumb_url: thumb,
      full_url: full,
    });
  };

  for (const item of gallery?.items ?? []) {
    pushItem(item);
  }

  // Canonical V7 galleries (with real_photo_count) already include all curated valid
  // local/official photos and intentionally exclude stale/cross-era legacy entries
  // (e.g., 2026 post-disbandment photos from legacy izone/photos.json).
  const isCanonicalV7Gallery =
    Boolean(gallery && gallery.items.length > 0 && typeof gallery.real_photo_count === 'number');

  if (!isCanonicalV7Gallery) {
    for (const legacy of legacyPhotos?.items ?? []) {
      pushItem(legacyPhotoToGalleryItem(legacy), legacy.kind);
    }
  }

  return out;
}

export function buildMemberRefMatcher(
  member: Pick<MemberProfile, 'member_id' | 'name_ko' | 'name_en'>
): (ref: string) => boolean {
  const idLower = member.member_id.trim().toLowerCase();
  const koLower = member.name_ko.trim().toLowerCase();
  const enLower = member.name_en.trim().toLowerCase();
  return (ref: string) => {
    const r = ref.trim().toLowerCase();
    return r === idLower || r === koLower || r === enLower;
  };
}

export function photoDateSortKey(dateStr?: string | null): string {
  const clean = (dateStr ?? '').trim().replace(/\./g, '-');
  if (!clean) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(clean)) return clean.slice(0, 10);
  if (/^\d{4}-\d{2}/.test(clean)) return `${clean.slice(0, 7)}-00`;
  if (/^\d{4}/.test(clean)) return `${clean.slice(0, 4)}-00-00`;
  return clean;
}

const CONCEPT_TYPE_RANK: Record<PhotoType, number> = {
  official_concept: 0,
  editorial_magazine: 1,
  event_press: 2,
  stage_photo: 3,
  album_goods: 4,
  video_still: 5,
};

export type PhotoWallSortMode = 'newest' | 'oldest' | 'resolution' | 'concept';

/**
 * Authentic photograph sorting (without mixing YouTube video view counts into photos):
 * - newest: newest date first (same-date ties favor official concept/editorial)
 * - oldest: earliest date first (undated items always last)
 * - resolution: highest width * height pixel area first
 * - concept: official_concept -> editorial_magazine -> event_press -> stage_photo -> album_goods -> video_still
 */
export function sortGalleryPhotos(
  items: readonly GalleryPhotoItem[],
  mode: PhotoWallSortMode
): GalleryPhotoItem[] {
  return [...items].sort((a, b) => {
    const aType = resolvePhotoType(a);
    const bType = resolvePhotoType(b);
    const aArea = Math.max(0, (a.width ?? 0) * (a.height ?? 0));
    const bArea = Math.max(0, (b.width ?? 0) * (b.height ?? 0));

    if (mode === 'concept') {
      const rankDiff = CONCEPT_TYPE_RANK[aType] - CONCEPT_TYPE_RANK[bType];
      if (rankDiff !== 0) return rankDiff;
      const aDate = photoDateSortKey(a.date);
      const bDate = photoDateSortKey(b.date);
      if (aDate !== bDate) {
        if (!aDate) return 1;
        if (!bDate) return -1;
        return bDate.localeCompare(aDate);
      }
      if (bArea !== aArea) return bArea - aArea;
      return 0;
    }

    if (mode === 'resolution') {
      if (bArea !== aArea) return bArea - aArea;
    }

    const aDate = photoDateSortKey(a.date);
    const bDate = photoDateSortKey(b.date);
    if (aDate !== bDate) {
      if (!aDate) return 1;
      if (!bDate) return -1;
      return mode === 'oldest'
        ? aDate.localeCompare(bDate)
        : bDate.localeCompare(aDate);
    }

    // Clean tie-break on identical date: official concepts lead over casual/press shots
    const rankDiff = CONCEPT_TYPE_RANK[aType] - CONCEPT_TYPE_RANK[bType];
    if (rankDiff !== 0) return rankDiff;
    return bArea - aArea;
  });
}

export function getPhotoCardFraming(item: GalleryPhotoItem): {
  aspectClass: string;
  objectPosClass: string;
} {
  const aspect = resolvePhotoAspect(item);
  const photoType = resolvePhotoType(item);
  const scope = resolveShotScope(item);

  if (photoType === 'album_goods' || aspect === 'square') {
    return {
      aspectClass: 'aspect-square',
      objectPosClass: 'object-cover object-center',
    };
  }
  if (aspect === 'landscape') {
    return {
      aspectClass:
        scope === 'group' || photoType === 'video_still'
          ? 'aspect-[16/10]'
          : 'aspect-[4/3]',
      objectPosClass: 'object-cover object-[50%_20%]',
    };
  }
  return {
    aspectClass: 'aspect-[4/5]',
    objectPosClass: 'object-cover object-top',
  };
}
