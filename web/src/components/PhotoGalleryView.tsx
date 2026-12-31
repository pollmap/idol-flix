import { useEffect, useMemo, useState } from 'react';
import { Download, Loader2, Search } from 'lucide-react';
import type {
  ConceptSet,
  GalleryPhotoItem,
  GroupBundle,
  GroupId,
  GroupMeta,
  GroupPhotoGallery,
  PhotoItem,
  PhotoShotScope,
  PhotoType,
} from '../types/idol';
import {
  ORDERED_REAL_PHOTO_TYPES,
  PHOTO_TYPE_LABELS,
  SHOT_SCOPE_LABELS,
  formatDateDot,
} from '../lib/formatters';
import {
  buildMemberRefMatcher,
  galleryItemToPhotoItem,
  getPhotoCardFraming,
  isRealPhotograph,
  mergeGroupPhotoGallery,
  resolvePhotoType,
  resolveShotScope,
  sortGalleryPhotos,
  type PhotoWallSortMode,
} from '../lib/photoGalleryUtils';
import { MemberMiniAvatar } from './MemberPortrait';
import { triggerPhotoDownload } from './PhotoLightbox';
import { ResilientPhotoImg } from './ResilientPhotoImg';
import { SortPillGroup, type SortOption } from './SortPillGroup';

export interface PhotoGalleryViewProps {
  groupId: GroupId;
  groupMeta: GroupMeta;
  bundle: GroupBundle;
  photoGallery?: GroupPhotoGallery | null;
  loadingGallery?: boolean;
  activeConceptSet?: ConceptSet | null;
  initialQuery?: string;
  onOpenLightbox: (photos: PhotoItem[], index: number) => void;
}

export const GALLERY_PAGE_SIZE = 60;

type PhotoTypeFilter = 'real_all' | PhotoType;
type ShotScopeFilter = 'all' | PhotoShotScope;

const PHOTO_TYPE_TABS: ReadonlyArray<{ id: PhotoTypeFilter; label: string }> = [
  { id: 'real_all', label: '실사 전체' },
  ...ORDERED_REAL_PHOTO_TYPES.map((id) => ({
    id,
    label: PHOTO_TYPE_LABELS[id],
  })),
  { id: 'video_still', label: PHOTO_TYPE_LABELS.video_still },
];

const SHOT_SCOPE_OPTIONS: ReadonlyArray<SortOption<ShotScopeFilter>> = [
  { id: 'all', label: '전체' },
  { id: 'solo', label: SHOT_SCOPE_LABELS.solo },
  { id: 'unit', label: SHOT_SCOPE_LABELS.unit },
  { id: 'group', label: SHOT_SCOPE_LABELS.group },
];

const PHOTO_SORT_OPTIONS: ReadonlyArray<SortOption<PhotoWallSortMode>> = [
  { id: 'newest', label: '최신순' },
  { id: 'oldest', label: '오래된순' },
  { id: 'resolution', label: '고화질순' },
  { id: 'concept', label: '공식 컨셉순' },
];

function matchesPhotoTypeFilter(
  item: GalleryPhotoItem,
  typeFilter: PhotoTypeFilter
): boolean {
  const pType = resolvePhotoType(item);
  if (typeFilter === 'real_all') {
    return pType !== 'video_still';
  }
  return pType === typeFilter;
}

export function PhotoGalleryView({
  groupId,
  groupMeta,
  bundle,
  photoGallery = null,
  loadingGallery = false,
  activeConceptSet = null,
  initialQuery = '',
  onOpenLightbox,
}: PhotoGalleryViewProps) {
  const [typeFilter, setTypeFilter] = useState<PhotoTypeFilter>('real_all');
  const [scopeFilter, setScopeFilter] = useState<ShotScopeFilter>('all');
  const [memberFilter, setMemberFilter] = useState<string>('');
  const [eraConceptFilter, setEraConceptFilter] = useState<string>('all');
  const [query, setQuery] = useState<string>(initialQuery);
  const [sortBy, setSortBy] = useState<PhotoWallSortMode>('newest');
  const [visibleCount, setVisibleCount] = useState<number>(GALLERY_PAGE_SIZE);

  useEffect(() => {
    setTypeFilter('real_all');
    setScopeFilter('all');
    setMemberFilter('');
    setEraConceptFilter('all');
    setQuery(initialQuery);
    setSortBy('newest');
    setVisibleCount(GALLERY_PAGE_SIZE);
  }, [groupId, initialQuery]);

  useEffect(() => {
    setVisibleCount(GALLERY_PAGE_SIZE);
  }, [typeFilter, scopeFilter, memberFilter, eraConceptFilter, query, sortBy]);

  const allItems = useMemo<GalleryPhotoItem[]>(
    () => mergeGroupPhotoGallery(photoGallery, bundle.photos),
    [bundle.photos, photoGallery]
  );

  const { totalRealCount, totalVideoStillCount } = useMemo(() => {
    let real = 0;
    let stills = 0;
    for (const item of allItems) {
      if (isRealPhotograph(item)) real += 1;
      else stills += 1;
    }
    return { totalRealCount: real, totalVideoStillCount: stills };
  }, [allItems]);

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

  // Distinct high-value concept_tags from real photos for granular concept filtering
  const topConceptTags = useMemo(() => {
    const tagCounts = new Map<string, number>();
    for (const item of allItems) {
      if (!isRealPhotograph(item)) continue;
      const tag = (item.concept_tag ?? '').trim();
      if (!tag || tag.length < 2) continue;
      tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
    }
    return Array.from(tagCounts.entries())
      .filter(([, count]) => count >= 2)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 24);
  }, [allItems]);

  const matchesSearchAndEraConcept = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const isEra = eraConceptFilter.startsWith('era:');
    const isConcept = eraConceptFilter.startsWith('concept:');
    const eraId = isEra ? eraConceptFilter.slice(4) : '';
    const conceptNeedle = isConcept ? eraConceptFilter.slice(8).toLowerCase() : '';
    const era = eraId ? erasById.get(eraId) : undefined;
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
      if (isEra) {
        const directMatch = item.era_id === eraId;
        const hay = `${item.concept_tag ?? ''} ${item.title_ko}`.toLowerCase();
        const textMatch = eraTokens.some((tok) => hay.includes(tok));
        if (!directMatch && !textMatch) return false;
      } else if (isConcept) {
        const tagLower = (item.concept_tag ?? '').trim().toLowerCase();
        if (tagLower !== conceptNeedle && !item.title_ko.toLowerCase().includes(conceptNeedle)) {
          return false;
        }
      }

      if (needle) {
        const pLabel = PHOTO_TYPE_LABELS[resolvePhotoType(item)];
        const sLabel = SHOT_SCOPE_LABELS[resolveShotScope(item)];
        const hay = `${item.title_ko} ${item.concept_tag ?? ''} ${item.source_name} ${item.date ?? ''} ${pLabel} ${sLabel} ${item.member_ids.join(' ')}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }

      return true;
    };
  }, [eraConceptFilter, erasById, query]);

  // Counts per photo_type tab (scoped by active member, shot_scope, era/concept, search)
  const countsByType = useMemo(() => {
    const counts: Record<PhotoTypeFilter, number> = {
      real_all: 0,
      official_concept: 0,
      editorial_magazine: 0,
      event_press: 0,
      stage_photo: 0,
      album_goods: 0,
      video_still: 0,
    };
    const activeMatcher = memberFilter ? memberMatchers.get(memberFilter) : undefined;

    for (const item of allItems) {
      if (!matchesSearchAndEraConcept(item)) continue;
      if (activeMatcher && !item.member_ids.some(activeMatcher)) continue;
      if (scopeFilter !== 'all' && resolveShotScope(item) !== scopeFilter) continue;
      const pType = resolvePhotoType(item);
      counts[pType] += 1;
      if (pType !== 'video_still') {
        counts.real_all += 1;
      }
    }
    return counts;
  }, [allItems, matchesSearchAndEraConcept, memberFilter, memberMatchers, scopeFilter]);

  // Counts per shot_scope (scoped by active photo_type, member, era/concept, search)
  const countsByScope = useMemo(() => {
    const counts: Record<ShotScopeFilter, number> = {
      all: 0,
      solo: 0,
      unit: 0,
      group: 0,
    };
    const activeMatcher = memberFilter ? memberMatchers.get(memberFilter) : undefined;

    for (const item of allItems) {
      if (!matchesPhotoTypeFilter(item, typeFilter)) continue;
      if (!matchesSearchAndEraConcept(item)) continue;
      if (activeMatcher && !item.member_ids.some(activeMatcher)) continue;
      const scope = resolveShotScope(item);
      counts.all += 1;
      counts[scope] += 1;
    }
    return counts;
  }, [allItems, matchesSearchAndEraConcept, memberFilter, memberMatchers, typeFilter]);

  // Exact real/scoped photo counts per member
  const countsByMember = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of groupMeta.members) {
      counts.set(m.member_id, 0);
    }

    for (const item of allItems) {
      if (!matchesPhotoTypeFilter(item, typeFilter)) continue;
      if (scopeFilter !== 'all' && resolveShotScope(item) !== scopeFilter) continue;
      if (!matchesSearchAndEraConcept(item)) continue;
      for (const m of groupMeta.members) {
        const matcher = memberMatchers.get(m.member_id);
        if (matcher && item.member_ids.some(matcher)) {
          counts.set(m.member_id, (counts.get(m.member_id) ?? 0) + 1);
        }
      }
    }
    return counts;
  }, [allItems, groupMeta.members, matchesSearchAndEraConcept, memberMatchers, scopeFilter, typeFilter]);

  const filteredItems = useMemo<GalleryPhotoItem[]>(() => {
    const activeMatcher = memberFilter ? memberMatchers.get(memberFilter) : undefined;
    const filtered = allItems.filter((item) => {
      if (!matchesPhotoTypeFilter(item, typeFilter)) return false;
      if (scopeFilter !== 'all' && resolveShotScope(item) !== scopeFilter) return false;
      if (activeMatcher && !item.member_ids.some(activeMatcher)) return false;
      if (!matchesSearchAndEraConcept(item)) return false;
      return true;
    });

    return sortGalleryPhotos(filtered, sortBy);
  }, [
    allItems,
    matchesSearchAndEraConcept,
    memberFilter,
    memberMatchers,
    scopeFilter,
    sortBy,
    typeFilter,
  ]);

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

  const hasActiveFilter =
    typeFilter !== 'real_all' ||
    scopeFilter !== 'all' ||
    memberFilter !== '' ||
    eraConceptFilter !== 'all' ||
    query.trim() !== '';

  return (
    <div
      data-testid={`photos-view-${groupId}`}
      className="max-w-[1320px] mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-7 min-w-0"
    >
      <div className="space-y-4 min-w-0">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="min-w-0">
            <h1 className="ed-display text-[22px] sm:text-[26px] font-bold text-[#F5F5F2]">
              포토 아카이브
            </h1>
            <p
              data-testid="photo-source-breakdown"
              className="text-[12.5px] text-[#A4A4AE] mt-1 tabular-nums"
            >
              실사 포토 {totalRealCount.toLocaleString()}장
              {totalVideoStillCount > 0
                ? ` · 영상 스틸 ${totalVideoStillCount.toLocaleString()}장`
                : ''}
            </p>
            <p
              data-testid="photo-pagination-summary"
              className="text-[12.5px] text-[#767680] mt-0.5 tabular-nums flex items-center gap-2"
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

          {/* Search, Era/Concept, Authentic Photo Sort Controls */}
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <div className="relative w-full sm:w-[220px] min-w-0">
              <Search className="w-4 h-4 text-[#767680] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                data-testid="photo-search-input"
                placeholder="컨셉, 화보, 출처 검색..."
                className="w-full h-9 pl-9 pr-3.5 rounded-full bg-[#131316] text-[13px] text-[#F5F5F2] placeholder-[#767680] focus:outline-none focus:ring-1 focus:ring-white/30"
              />
            </div>

            {(sortedEras.length > 0 || topConceptTags.length > 0) && (
              <select
                value={eraConceptFilter}
                onChange={(e) => setEraConceptFilter(e.target.value)}
                aria-label="활동기 · 컨셉 필터"
                data-testid="photo-era-select"
                className="h-9 px-3 rounded-full bg-[#131316] text-[12.5px] text-[#F5F5F2] focus:outline-none cursor-pointer max-w-full sm:max-w-[210px] min-w-0"
              >
                <option value="all">전체 활동기 · 컨셉</option>
                {sortedEras.length > 0 && (
                  <optgroup label="활동기">
                    {sortedEras.map((era) => (
                      <option key={`era:${era.era_id}`} value={`era:${era.era_id}`}>
                        {era.title_ko}
                      </option>
                    ))}
                  </optgroup>
                )}
                {topConceptTags.length > 0 && (
                  <optgroup label="컨셉 · 촬영">
                    {topConceptTags.map(([tag, count]) => (
                      <option key={`concept:${tag}`} value={`concept:${tag}`}>
                        {tag} ({count})
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            )}

            <SortPillGroup
              options={PHOTO_SORT_OPTIONS}
              value={sortBy}
              onChange={setSortBy}
              ariaLabel="포토 정렬"
              testIdPrefix="photo-sort"
            />
          </div>
        </div>

        {/* Real-Photo-First Type Tabs (video_still separated cleanly as opt-in tab) */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 max-w-full">
          {PHOTO_TYPE_TABS.map((tab) => {
            const count = countsByType[tab.id];
            const active = typeFilter === tab.id;
            const isVideoStillTab = tab.id === 'video_still';
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTypeFilter(tab.id)}
                data-testid={`photo-type-${tab.id}`}
                className={`px-3.5 py-1.5 rounded-full text-[12.5px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer tabular-nums inline-flex items-center gap-1.5 ${
                  active
                    ? 'bg-white text-[#0C0C0E]'
                    : isVideoStillTab
                      ? 'bg-[#131316]/70 text-[#767680] hover:text-[#A4A4AE] border border-white/[0.06]'
                      : 'bg-[#131316] text-[#A4A4AE] hover:text-[#F5F5F2]'
                }`}
              >
                <span>{tab.label}</span>
                <span className={active ? 'text-[#0C0C0E]/70' : 'text-[#767680]'}>
                  {count.toLocaleString()}
                </span>
              </button>
            );
          })}
        </div>

        {/* Shot Scope Filter (전체 · 단독 컷 · 유닛 · 단체) + Member Pills */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 min-w-0">
          <div
            role="group"
            aria-label="구도 필터"
            data-testid="photo-scope-filter"
            className="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full shrink-0"
          >
            <span className="text-[11.5px] text-[#767680] mr-1 whitespace-nowrap shrink-0">
              구도
            </span>
            {SHOT_SCOPE_OPTIONS.map((opt) => {
              const active = scopeFilter === opt.id;
              const count = countsByScope[opt.id];
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setScopeFilter(opt.id)}
                  data-testid={`photo-scope-${opt.id}`}
                  className={`px-2.5 py-1 rounded-full text-[11.5px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer tabular-nums inline-flex items-center gap-1 ${
                    active
                      ? 'bg-[#26262C] text-[#F5F5F2]'
                      : 'bg-[#131316]/60 text-[#767680] hover:text-[#A4A4AE]'
                  }`}
                >
                  <span>{opt.label}</span>
                  <span className="opacity-70">{count.toLocaleString()}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Member Pills with Exact Real / Scoped Photo Counts */}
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
                setTypeFilter('real_all');
                setScopeFilter('all');
                setMemberFilter('');
                setEraConceptFilter('all');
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
            className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-4 gap-y-6 items-start"
          >
            {visibleItems.map((item, idx) => {
              const photoItem = lightboxPhotos[idx];
              const { aspectClass, objectPosClass } = getPhotoCardFraming(item);
              const photoType = resolvePhotoType(item);
              const shotScope = resolveShotScope(item);

              return (
                <article
                  key={item.id}
                  data-testid={`photo-card-${item.id}`}
                  data-photo-type={photoType}
                  data-shot-scope={shotScope}
                  className="group flex flex-col min-w-0"
                >
                  <div
                    className={`relative ${aspectClass} rounded-lg overflow-hidden bg-[#131316]`}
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
                        className={`w-full h-full transition-transform duration-300 group-hover:scale-[1.03] ${objectPosClass}`}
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
                        item.concept_tag || PHOTO_TYPE_LABELS[photoType],
                        SHOT_SCOPE_LABELS[shotScope],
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
