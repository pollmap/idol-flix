import type {
  GalleryPhotoCategory,
  GalleryPhotoItem,
  GroupPhotoGallery,
  GroupPhotos,
  MemberProfile,
  PhotoItem,
  PhotoKind,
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

  return {
    id: photo.photo_id,
    group_id: photo.group_id,
    member_ids: photo.member_ids ?? [],
    category: inferredCategory,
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
  };
}

export function galleryItemToPhotoItem(item: GalleryPhotoItem): PhotoItem {
  const kind: PhotoKind =
    item.category === 'album_goods'
      ? /응원봉|lightstick/i.test(item.title_ko)
        ? 'lightstick'
        : 'album'
      : item.member_ids.length > 0
        ? 'member'
        : 'group';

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
  };
}

function canonicalPhotoKey(url: string): string {
  return url.trim().replace(/^\.?\//, '').toLowerCase();
}

/**
 * Merges massive Tier-2 photos_gallery.json items with legacy photos.json items
 * without losing local studio/album/lightstick photos and without duplicating URLs.
 */
export function mergeGroupPhotoGallery(
  gallery?: GroupPhotoGallery | null,
  legacyPhotos?: GroupPhotos | null
): GalleryPhotoItem[] {
  const out: GalleryPhotoItem[] = [];
  const seenIds = new Set<string>();
  const seenUrls = new Set<string>();

  const pushItem = (raw: GalleryPhotoItem) => {
    const full = (raw.full_url || raw.thumb_url || '').trim();
    const thumb = (raw.thumb_url || raw.full_url || '').trim();
    if (!full && !thumb) return;
    const urlKey = canonicalPhotoKey(full);
    if (seenIds.has(raw.id) || seenUrls.has(urlKey)) return;
    seenIds.add(raw.id);
    seenUrls.add(urlKey);
    out.push({
      ...raw,
      category: normalizeGalleryCategory(raw.category),
      member_ids: Array.isArray(raw.member_ids) ? raw.member_ids : [],
      thumb_url: thumb,
      full_url: full,
    });
  };

  for (const item of gallery?.items ?? []) {
    pushItem(item);
  }
  for (const legacy of legacyPhotos?.items ?? []) {
    pushItem(legacyPhotoToGalleryItem(legacy));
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
  if (!clean) return '0000-00-00';
  if (/^\d{4}-\d{2}-\d{2}/.test(clean)) return clean.slice(0, 10);
  if (/^\d{4}-\d{2}/.test(clean)) return `${clean.slice(0, 7)}-00`;
  if (/^\d{4}/.test(clean)) return `${clean.slice(0, 4)}-00-00`;
  return clean;
}
