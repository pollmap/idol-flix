import { useEffect, useMemo, useState } from 'react';
import { Download, Loader2, Search } from 'lucide-react';
import type {
  ConceptSet,
  GalleryPhotoCategory,
  GalleryPhotoItem,
  GroupBundle,
  GroupId,
  GroupMeta,
  GroupPhotoGallery,
  PhotoItem,
} from '../types/idol';
import {
  GALLERY_CATEGORY_LABELS,
  ORDERED_GALLERY_CATEGORIES,
  formatDateDot,
} from '../lib/formatters';
import {
  buildMemberRefMatcher,
  galleryItemToPhotoItem,
  mergeGroupPhotoGallery,
  photoDateSortKey,
} from '../lib/photoGalleryUtils';
import { MemberMiniAvatar } from './MemberPortrait';
import { triggerPhotoDownload } from './PhotoLightbox';
import { ResilientPhotoImg } from './ResilientPhotoImg';

export interface PhotoGalleryViewProps {
  groupId: GroupId;
  groupMeta: GroupMeta;
  bundle: GroupBundle;
  photoGallery?: GroupPhotoGallery | null;
  loadingGallery?: boolean;
  activeConceptSet?: ConceptSet | null;
  onOpenLightbox: (photos: PhotoItem[], index: number) => void;
}

export const GALLERY_PAGE_SIZE = 60;

type CategoryFilter = 'all' | GalleryPhotoCategory;
type GallerySortKey = 'newest' | 'oldest' | 'resolution';

const CATEGORY_TABS: ReadonlyArray<{ id: CategoryFilter; label: string }> = [
  { id: 'all', label: '전체' },
  ...ORDERED_GALLERY_CATEGORIES.map((id) => ({
    id,
    label: GALLERY_CATEGORY_LABELS[id],
  })),
];

export function PhotoGalleryView({
  groupId,
  groupMeta,
  bundle,
  photoGallery = null,
  loadingGallery = false,
  activeConceptSet = null,
  onOpenLightbox,
}: PhotoGalleryViewProps) {
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [memberFilter, setMemberFilter] = useState<string>('');
  const [eraFilter, setEraFilter] = useState<string>('all');
  const [query, setQuery] = useState<string>('');
  const [sortBy, setSortBy] = useState<GallerySortKey>('newest');
  const [visibleCount, setVisibleCount] = useState<number>(GALLERY_PAGE_SIZE);

  useEffect(() => {
    setCategoryFilter('all');
    setMemberFilter('');
    setEraFilter('all');
    setQuery('');
    setSortBy('newest');
    setVisibleCount(GALLERY_PAGE_SIZE);
  }, [groupId]);

  useEffect(() => {
    setVisibleCount(GALLERY_PAGE_SIZE);
  }, [categoryFilter, memberFilter, eraFilter, query, sortBy]);

  const allItems = useMemo<GalleryPhotoItem[]>(
    () => mergeGroupPhotoGallery(photoGallery, bundle.photos),
    [bundle.photos, photoGallery]
  );

  const memberMatchers = useMemo(() => {
    const map = new Map<string, (ref: string) => boolean>();
    for (const m of groupMeta.members) {
      map.set(m.member_id, buildMemberRefMatcher(m));
    }
    return map;
  }, [groupMeta.members]);

  const erasById = useMemo(
    () => new Map(bundle.eras.map((e) => [e.era_id, e])),
    [bundle.eras]
  );

  const sortedEras = useMemo(
    () =>
      [...bundle.eras].sort((a, b) =>
        (b.release_date || '').localeCompare(a.release_date || '')
      ),
    [bundle.eras]
  );

  const matchesSearchAndEra = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const era = eraFilter !== 'all' ? erasById.get(eraFilter) : undefined;
    const eraTokens = era
      ? Array.from(
          new Set(
            [era.title_ko, era.title_track]
              .flatMap((s) =>
                (s ?? '')
                  .replace(/[《》()]/g, '·')
                  .split(/[·/]/)
                  .map((part) =>
                    part
                      .replace(/(?:미니|정규|싱글|일본\s*싱글|데뷔\s*싱글)\s*\d*집?/g, '')
                      .trim()
                      .toLowerCase()
                  )
              )
              .filter((t) => t.length >= 2)
          )
        )
      : [];

    return (item: GalleryPhotoItem): boolean => {
      if (eraFilter !== 'all') {
        const directMatch = item.era_id === eraFilter;
        const hay = `${item.concept_tag ?? ''} ${item.title_ko}`.toLowerCase();
        const textMatch = eraTokens.some((tok) => hay.includes(tok));
        if (!directMatch && !textMatch) return false;
      }

      if (needle) {
        const hay = `${item.title_ko} ${item.concept_tag ?? ''} ${item.source_name} ${item.date ?? ''} ${item.member_ids.join(' ')}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }

      return true;
    };
  }, [eraFilter, erasById, query]);

  // Exact counts per category (scoped by active member/era/search)
  const countsByCategory = useMemo(() => {
    const counts: Record<CategoryFilter, number> = {
      all: 0,
      official_concept: 0,
      editorial_press: 0,
      stage_fancam: 0,
      behind_daily: 0,
      album_goods: 0,
    };
    const activeMatcher = memberFilter ? memberMatchers.get(memberFilter) : undefined;

    for (const item of allItems) {
      if (!matchesSearchAndEra(item)) continue;
      if (activeMatcher && !item.member_ids.some(activeMatcher)) continue;
      counts.all += 1;
      if (item.category in counts) {
        counts[item.category] += 1;
      }
    }
    return counts;
  }, [allItems, matchesSearchAndEra, memberFilter, memberMatchers]);

  // Exact real photo counts per member (scoped by active category/era/search)
  const countsByMember = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of groupMeta.members) {
      counts.set(m.member_id, 0);
    }

    for (const item of allItems) {
      if (!matchesSearchAndEra(item)) continue;
      if (categoryFilter !== 'all' && item.category !== categoryFilter) continue;
      for (const m of groupMeta.members) {
        const matcher = memberMatchers.get(m.member_id);
        if (matcher && item.member_ids.some(matcher)) {
          counts.set(m.member_id, (counts.get(m.member_id) ?? 0) + 1);
        }
      }
    }
    return counts;
  }, [allItems, categoryFilter, groupMeta.members, matchesSearchAndEra, memberMatchers]);

  const filteredItems = useMemo<GalleryPhotoItem[]>(() => {
    const activeMatcher = memberFilter ? memberMatchers.get(memberFilter) : undefined;
    const filtered = allItems.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (activeMatcher && !item.member_ids.some(activeMatcher)) return false;
      if (!matchesSearchAndEra(item)) return false;
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'resolution') {
        const areaA = (a.width ?? 0) * (a.height ?? 0);
        const areaB = (b.width ?? 0) * (b.height ?? 0);
        if (areaB !== areaA) return areaB - areaA;
        return photoDateSortKey(b.date).localeCompare(photoDateSortKey(a.date));
      }
      if (sortBy === 'oldest') {
        const diff = photoDateSortKey(a.date).localeCompare(photoDateSortKey(b.date));
        if (diff !== 0) return diff;
        return a.id.localeCompare(b.id);
      }
      const diff = photoDateSortKey(b.date).localeCompare(photoDateSortKey(a.date));
      if (diff !== 0) return diff;
      return a.id.localeCompare(b.id);
    });
  }, [allItems, categoryFilter, matchesSearchAndEra, memberFilter, memberMatchers, sortBy]);

  const lightboxPhotos = useMemo<PhotoItem[]>(
    () => filteredItems.map(galleryItemToPhotoItem),
    [filteredItems]
  );

  const visibleItems = useMemo(
    () => filteredItems.slice(0, visibleCount),
    [filteredItems, visibleCount]
  );

  const shownCount = visibleItems.length;
  const remainingCount = Math.max(0, filteredItems.length - shownCount);

  const cardAspectClass =
    categoryFilter === 'stage_fancam' || categoryFilter === 'behind_daily'
      ? 'aspect-[4/3]'
      : categoryFilter === 'album_goods'
        ? 'aspect-square'
        : 'aspect-[4/5]';

  const hasActiveFilter =
    categoryFilter !== 'all' ||
    memberFilter !== '' ||
    eraFilter !== 'all' ||
    query.trim() !== '';

  return (
    <div
      data-testid={`photos-view-${groupId}`}
      className="max-w-[1320px] mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-7 min-w-0"
    >
      <div className="space-y-4 min-w-0">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="min-w-0">
            <h1 className="ed-display text-[22px] sm:text-[26px] font-bold text-[#F5F5F2]">
              포토 아카이브
            </h1>
            <p
              data-testid="photo-pagination-summary"
              className="text-[13px] text-[#767680] mt-0.5 tabular-nums flex items-center gap-2"
            >
              <span>
                총 {filteredItems.length.toLocaleString()}장 중 {shownCount.toLocaleString()}장 표시
              </span>
              {loadingGallery && (
                <span className="inline-flex items-center gap-1 text-[#A4A4AE]">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  <span>갤러리 불러오는 중</span>
                </span>
              )}
            </p>
          </div>

          {/* Search, Era, Sort Controls */}
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <div className="relative w-full sm:w-[230px] min-w-0">
              <Search className="w-4 h-4 text-[#767680] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                data-testid="photo-search-input"
                placeholder="컨셉, 제목, 출처 검색..."
                className="w-full h-9 pl-9 pr-3.5 rounded-full bg-[#131316] text-[13px] text-[#F5F5F2] placeholder-[#767680] focus:outline-none focus:ring-1 focus:ring-white/30"
              />
            </div>

            {sortedEras.length > 0 && (
              <select
                value={eraFilter}
                onChange={(e) => setEraFilter(e.target.value)}
                aria-label="활동기 필터"
                data-testid="photo-era-select"
                className="h-9 px-3 rounded-full bg-[#131316] text-[12.5px] text-[#F5F5F2] focus:outline-none cursor-pointer max-w-full sm:max-w-[190px] min-w-0"
              >
                <option value="all">전체 활동기</option>
                {sortedEras.map((era) => (
                  <option key={era.era_id} value={era.era_id}>
                    {era.title_ko}
                  </option>
                ))}
              </select>
            )}

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as GallerySortKey)}
              aria-label="정렬 기준"
              data-testid="photo-sort-select"
              className="h-9 px-3 rounded-full bg-[#131316] text-[12.5px] text-[#F5F5F2] focus:outline-none cursor-pointer"
            >
              <option value="newest">최신순</option>
              <option value="oldest">오래된순</option>
              <option value="resolution">고화질순</option>
            </select>
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 max-w-full">
          {CATEGORY_TABS.map((cat) => {
            const count = countsByCategory[cat.id];
            const active = categoryFilter === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryFilter(cat.id)}
                data-testid={`photo-category-${cat.id}`}
                className={`px-3.5 py-1.5 rounded-full text-[12.5px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer tabular-nums inline-flex items-center gap-1.5 ${
                  active
                    ? 'bg-white text-[#0C0C0E]'
                    : 'bg-[#131316] text-[#A4A4AE] hover:text-[#F5F5F2]'
                }`}
              >
                <span>{cat.label}</span>
                <span className={active ? 'text-[#0C0C0E]/70' : 'text-[#767680]'}>
                  {count.toLocaleString()}
                </span>
              </button>
            );
          })}
        </div>

        {/* Member Pills with Exact Real Photo Counts */}
        <div className="flex items-center gap-1.5 overflow-x-auto sm:flex-wrap no-scrollbar pb-1 max-w-full">
          <button
            type="button"
            onClick={() => setMemberFilter('')}
            data-testid="photo-member-all"
            className={`px-3 py-1 rounded-full text-[12px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              memberFilter === ''
                ? 'bg-[#26262C] text-[#F5F5F2]'
                : 'bg-[#131316]/60 text-[#767680] hover:text-[#A4A4AE]'
            }`}
          >
            전체 멤버
          </button>
          {groupMeta.members.map((m) => {
            const active = memberFilter === m.member_id;
            const count = countsByMember.get(m.member_id) ?? 0;
            return (
              <button
                key={m.member_id}
                type="button"
                onClick={() => setMemberFilter(active ? '' : m.member_id)}
                data-testid={`photo-member-${m.member_id}`}
                className={`inline-flex items-center gap-1.5 pl-1 pr-3 py-1 rounded-full text-[12px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors tabular-nums ${
                  active
                    ? 'bg-white text-[#0C0C0E]'
                    : 'bg-[#131316] text-[#A4A4AE] hover:text-[#F5F5F2]'
                }`}
              >
                <MemberMiniAvatar
                  groupId={groupId}
                  member={m}
                  activeConceptSet={activeConceptSet}
                  size={18}
                />
                <span>{m.name_ko}</span>
                <span className={active ? 'text-[#0C0C0E]/70' : 'text-[#767680]'}>
                  {count.toLocaleString()}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {filteredItems.length === 0 ? (
        <div className="py-16 text-center space-y-3">
          <p className="text-[14px] text-[#767680]">
            선택한 조건에 등록된 사진이 없습니다.
          </p>
          {hasActiveFilter && (
            <button
              type="button"
              onClick={() => {
                setCategoryFilter('all');
                setMemberFilter('');
                setEraFilter('all');
                setQuery('');
              }}
              className="px-4 py-2 rounded-full bg-[#131316] hover:bg-[#1A1A1E] text-[12.5px] font-medium text-[#F5F5F2] cursor-pointer"
            >
              필터 초기화
            </button>
          )}
        </div>
      ) : (
        <>
          <div
            data-testid="photo-gallery-grid"
            className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-4 gap-y-6"
          >
            {visibleItems.map((item, idx) => {
              const photoItem = lightboxPhotos[idx];
              const isLandscape =
                (item.width ?? 0) > 0 &&
                (item.height ?? 0) > 0 &&
                (item.width ?? 0) > (item.height ?? 0) * 1.15;
              const objPosClass =
                item.category === 'album_goods'
                  ? 'object-cover object-center'
                  : isLandscape
                    ? 'object-cover object-[50%_20%]'
                    : 'object-cover object-top';

              return (
                <article
                  key={item.id}
                  data-testid={`photo-card-${item.id}`}
                  className="group flex flex-col min-w-0"
                >
                  <div
                    className={`relative ${cardAspectClass} rounded-lg overflow-hidden bg-[#131316]`}
                  >
                    <button
                      type="button"
                      onClick={() => onOpenLightbox(lightboxPhotos, idx)}
                      aria-label={`${item.title_ko} 크게 보기`}
                      className="block w-full h-full cursor-pointer focus:outline-none"
                    >
                      <ResilientPhotoImg
                        primaryUrl={item.thumb_url}
                        secondaryUrl={item.full_url}
                        alt={item.title_ko}
                        groupId={groupId}
                        className={`w-full h-full transition-transform duration-300 group-hover:scale-[1.03] ${objPosClass}`}
                      />
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void triggerPhotoDownload(photoItem);
                      }}
                      aria-label={`${item.title_ko} 고화질 다운로드`}
                      data-testid={`photo-download-${item.id}`}
                      className="absolute bottom-2.5 right-2.5 w-8 h-8 rounded-full bg-black/75 hover:bg-white text-white hover:text-[#0C0C0E] inline-flex items-center justify-center opacity-90 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-all cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenLightbox(lightboxPhotos, idx)}
                    className="mt-2.5 text-left cursor-pointer focus:outline-none min-w-0"
                  >
                    <h3 className="text-[13.5px] font-semibold text-[#F5F5F2] group-hover:text-white line-clamp-1 break-keep">
                      {item.title_ko}
                    </h3>
                    <p className="mt-0.5 text-[11.5px] text-[#767680] tabular-nums truncate">
                      {[
                        item.concept_tag || GALLERY_CATEGORY_LABELS[item.category],
                        formatDateDot(item.date),
                        (item.width ?? 0) > 0 && (item.height ?? 0) > 0
                          ? `${item.width}×${item.height}`
                          : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </button>
                </article>
              );
            })}
          </div>

          {remainingCount > 0 && (
            <div className="pt-4 flex flex-col items-center gap-2">
              <p className="text-[12px] text-[#767680] tabular-nums">
                총 {filteredItems.length.toLocaleString()}장 중 {shownCount.toLocaleString()}장 표시
              </p>
              <button
                type="button"
                onClick={() => setVisibleCount((prev) => prev + GALLERY_PAGE_SIZE)}
                data-testid="photo-load-more-btn"
                className="min-h-[42px] px-6 rounded-full bg-[#131316] hover:bg-[#1A1A1E] text-[#F5F5F2] text-[13px] font-semibold transition-colors cursor-pointer tabular-nums"
              >
                {Math.min(GALLERY_PAGE_SIZE, remainingCount)}장 더 보기 ({remainingCount.toLocaleString()}장 남음)
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default PhotoGalleryView;
