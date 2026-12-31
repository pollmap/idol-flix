import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Search, X } from 'lucide-react';
import type {
  ActiveGroupFilter,
  GroupArchive,
  GroupBundle,
  GroupId,
  GroupMeta,
  GroupPhotoGallery,
  GroupRoomTab,
  PhotoItem,
  SearchIndexEntry,
} from '../types/idol';
import {
  GROUP_FALLBACK_META,
  ORDERED_GROUP_IDS,
  classifyProgramTag,
  comparePublishedDate,
  compareViewCountDesc,
  formatDateDot,
  formatViewCountKo,
  resolveFancamSongTitle,
  resolveGroupShortTitle,
  resolveMemberLabels,
  sanitizeEditorialCopy,
} from '../lib/formatters';
import {
  getCachedSearchIndexSync,
  loadSearchIndex,
} from '../lib/idolDataLoader';
import {
  resolveActiveConceptSet,
  resolveAssetUrl,
  resolveMemberPortraitUrl,
} from '../lib/visualResolver';
import { galleryItemToPhotoItem, isRealPhotograph } from '../lib/photoGalleryUtils';
import { buildWatchHttpsUrl } from '../lib/youtubeLink';
import { SortPillGroup, type SortOption } from './SortPillGroup';
import { ThumbnailImage } from './ThumbnailImage';

type SearchTypeFilter = 'all' | 'video' | 'fancam' | 'photo' | 'member_term';
type SearchSortMode = 'relevance' | 'newest' | 'popular';

const SEARCH_SORT_OPTIONS: ReadonlyArray<SortOption<SearchSortMode>> = [
  { id: 'relevance', label: '관련도순' },
  { id: 'newest', label: '최신순' },
  { id: 'popular', label: '인기순' },
];

export interface SearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  query: string;
  onQueryChange: (q: string) => void;
  groups: GroupMeta[];
  loadedGroups: Partial<Record<GroupId, GroupBundle>>;
  loadedArchives?: Partial<Record<GroupId, GroupArchive>>;
  loadedPhotoGalleries?: Partial<Record<GroupId, GroupPhotoGallery | null>>;
  scopedGroupId?: GroupId | null;
  onEnsureGroupLoaded: (groupId: GroupId) => Promise<GroupBundle>;
  onOpenPhoto?: (photo: PhotoItem) => void;
  onNavigateMember: (groupId: GroupId, memberId: string) => void;
  onNavigateGroupTab: (groupId: GroupId, tab: GroupRoomTab, queryHint?: string) => void;
}

interface SearchHit {
  key: string;
  kind: 'video' | 'fancam' | 'photo' | 'member' | 'era' | 'term' | 'track';
  groupId: GroupId;
  titleKo: string;
  subtitleKo: string;
  dateLabel?: string;
  publishedAt?: string;
  viewCount?: number | null;
  thumbSrc?: string;
  hqThumbSrc?: string;
  videoId?: string;
  memberId?: string;
  photoItem?: PhotoItem;
  trackQuery?: string;
  score: number;
}

function scoreNeedle(
  needle: string,
  fields: {
    title: string;
    subtitle?: string;
    members?: string[];
    tags?: string[];
  }
): number {
  if (!needle) return 1;
  const titleLower = fields.title.toLowerCase();
  if (titleLower === needle) return 120;
  if (titleLower.startsWith(needle)) return 95;
  if (titleLower.includes(needle)) return 80;
  if (fields.members?.some((m) => m.toLowerCase().includes(needle))) return 68;
  if (fields.tags?.some((t) => t.toLowerCase().includes(needle))) return 60;
  if (fields.subtitle?.toLowerCase().includes(needle)) return 46;
  return 0;
}

export function SearchModal({
  isOpen,
  onClose,
  query,
  onQueryChange,
  groups,
  loadedGroups,
  loadedArchives = {},
  loadedPhotoGalleries = {},
  scopedGroupId = null,
  onEnsureGroupLoaded,
  onOpenPhoto,
  onNavigateMember,
  onNavigateGroupTab,
}: SearchModalProps) {
  const [filterGroup, setFilterGroup] = useState<ActiveGroupFilter>('all');
  const [typeFilter, setTypeFilter] = useState<SearchTypeFilter>('all');
  const [sortBy, setSortBy] = useState<SearchSortMode>('relevance');
  const [searchIndex, setSearchIndex] = useState<SearchIndexEntry[]>(
    () => getCachedSearchIndexSync() ?? []
  );
  const [loadingIndex, setLoadingIndex] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return;
    setFilterGroup(scopedGroupId ?? 'all');
    window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  }, [isOpen, scopedGroupId]);

  // Load search_index.json AND ensure both KiiiKiii & ILLIT Tier-2 bundles are preloaded
  useEffect(() => {
    if (!isOpen) return;

    const cached = getCachedSearchIndexSync();
    if (cached) {
      setSearchIndex(cached);
    } else {
      const controller = new AbortController();
      setLoadingIndex(true);
      void loadSearchIndex({ signal: controller.signal })
        .then((items) => {
          setSearchIndex(items);
          setLoadingIndex(false);
        })
        .catch(() => {
          setLoadingIndex(false);
        });
    }

    for (const gid of ORDERED_GROUP_IDS) {
      if (!loadedGroups[gid]) {
        void onEnsureGroupLoaded(gid).catch(() => {});
      }
    }
  }, [isOpen, loadedGroups, onEnsureGroupLoaded]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  const hits = useMemo<SearchHit[]>(() => {
    const needle = query.trim().toLowerCase();
    const out: SearchHit[] = [];
    const seenKeys = new Set<string>();
    const targetGroups: GroupId[] =
      filterGroup === 'all' ? [...ORDERED_GROUP_IDS] : [filterGroup];

    // 1. Members across both groups
    if (typeFilter === 'all' || typeFilter === 'member_term') {
      for (const gid of targetGroups) {
        const meta = groups.find((g) => g.group_id === gid);
        const groupLabel = resolveGroupShortTitle(gid, groups);
        const bundle = loadedGroups[gid];
        const activeSet = resolveActiveConceptSet(bundle?.conceptSets);
        for (const m of meta?.members ?? []) {
          const detail = bundle?.members.find((dm) => dm.member_id === m.member_id);
          const subtitle = `${groupLabel} · ${m.position_ko}`;
          const tags = [...(m.nicknames ?? []), m.name_en, detail?.full_name_ko ?? ''];
          const s = scoreNeedle(needle, {
            title: m.name_ko,
            subtitle,
            members: [m.name_ko, m.name_en],
            tags,
          });
          if (s <= 0) continue;
          const key = `member:${gid}:${m.member_id}`;
          if (seenKeys.has(key)) continue;
          seenKeys.add(key);
          out.push({
            key,
            kind: 'member',
            groupId: gid,
            memberId: m.member_id,
            titleKo: `${m.name_ko} (${m.name_en})`,
            subtitleKo: subtitle,
            thumbSrc: resolveMemberPortraitUrl(gid, m, activeSet),
            score: s + (needle ? 15 : 10),
          });
        }
      }
    }

    // 2. Eras, Photos, Fancams, Terms from loaded Tier-2 bundles
    for (const gid of targetGroups) {
      const bundle = loadedGroups[gid];
      if (!bundle) continue;
      const groupLabel = resolveGroupShortTitle(gid, groups);

      if (typeFilter === 'all' || typeFilter === 'member_term') {
        for (const era of bundle.eras) {
          const trackTitles = (era.tracks ?? [])
            .map((t) => (typeof t === 'string' ? t : t.title))
            .filter(Boolean);
          const s = scoreNeedle(needle, {
            title: `${era.title_ko} ${era.title_track}`,
            subtitle: era.concept_summary_ko,
            tags: [era.release_date, era.title_track, ...trackTitles],
          });
          if (s > 0) {
            const key = `era:${gid}:${era.era_id}`;
            if (!seenKeys.has(key)) {
              seenKeys.add(key);
              out.push({
                key,
                kind: 'era',
                groupId: gid,
                titleKo: era.title_ko,
                subtitleKo: `${groupLabel} · ${era.title_track}`,
                dateLabel: formatDateDot(era.release_date),
                publishedAt: era.release_date,
                thumbSrc: era.cover_path ? resolveAssetUrl(era.cover_path) : undefined,
                score: s + 8,
              });
            }
          }
        }

        for (const term of bundle.glossary) {
          const s = scoreNeedle(needle, {
            title: term.term_ko,
            subtitle: term.meaning_ko,
            members: term.featured_members,
            tags: [term.reading_or_alias ?? '', term.era_title_ko ?? ''],
          });
          if (s <= 0) continue;
          const key = `term:${gid}:${term.entry_id}`;
          if (seenKeys.has(key)) continue;
          seenKeys.add(key);
          out.push({
            key,
            kind: 'term',
            groupId: gid,
            titleKo: term.term_ko,
            subtitleKo: `${groupLabel} · ${sanitizeEditorialCopy(term.meaning_ko)}`,
            thumbSrc: term.photo_path ? resolveAssetUrl(term.photo_path) : undefined,
            score: s + 2,
          });
        }
      }

      // Album tracks (B-sides & title tracks) when a search query is entered
      if (
        needle &&
        (typeFilter === 'all' || typeFilter === 'video' || typeFilter === 'member_term')
      ) {
        for (const era of bundle.eras) {
          for (const rawTrack of era.tracks ?? []) {
            const rawTitle = typeof rawTrack === 'string' ? rawTrack : rawTrack.title;
            const isTitleTrack =
              typeof rawTrack === 'string' ? false : Boolean(rawTrack.is_title_track);
            const cleanTrack = rawTitle.replace(/\s*\(타이틀\)\s*$/i, '').trim();
            if (!cleanTrack) continue;
            const s = scoreNeedle(needle, {
              title: cleanTrack,
              subtitle: `${groupLabel} ${era.title_ko} 수록곡`,
              tags: [era.title_ko, era.title_track],
            });
            if (s <= 0) continue;
            const key = `track:${gid}:${era.era_id}:${cleanTrack.toLowerCase()}`;
            if (seenKeys.has(key)) continue;
            seenKeys.add(key);
            out.push({
              key,
              kind: 'track',
              groupId: gid,
              titleKo: isTitleTrack ? `${cleanTrack} (타이틀)` : rawTitle,
              subtitleKo: `${groupLabel} 수록곡 · ${era.title_ko}`,
              dateLabel: formatDateDot(era.release_date),
              publishedAt: era.release_date,
              thumbSrc: era.cover_path ? resolveAssetUrl(era.cover_path) : undefined,
              trackQuery: cleanTrack,
              score: s + 5,
            });
          }
        }
      }

      if (typeFilter === 'all' || typeFilter === 'photo') {
        const gallerySource =
          loadedPhotoGalleries[gid] ?? bundle.photosPreview ?? null;
        if (gallerySource && gallerySource.items.length > 0) {
          let addedFromGallery = 0;
          for (const item of gallerySource.items) {
            if (!needle && (!isRealPhotograph(item) || addedFromGallery >= 6)) continue;
            const memberNames = resolveMemberLabels(gid, item.member_ids, groups);
            const s = scoreNeedle(needle, {
              title: item.title_ko,
              subtitle: `${item.concept_tag ?? ''} ${item.source_name ?? ''}`.trim(),
              members: memberNames,
              tags: [item.date ?? '', item.concept_tag ?? '', item.category ?? ''],
            });
            if (s <= 0) continue;
            const key = `photo:${gid}:${item.id}`;
            if (seenKeys.has(key)) continue;
            seenKeys.add(key);
            addedFromGallery += 1;
            const photoItem = galleryItemToPhotoItem(item);
            out.push({
              key,
              kind: 'photo',
              groupId: gid,
              titleKo: item.title_ko,
              subtitleKo: `${groupLabel} 실사 포토 · ${formatDateDot(item.date)}`,
              dateLabel: formatDateDot(item.date),
              publishedAt: item.date ?? '',
              viewCount: item.width && item.height ? item.width * item.height : null,
              thumbSrc: resolveAssetUrl(item.thumb_url || item.full_url),
              photoItem,
              score: s + (isRealPhotograph(item) ? 5 : 1),
            });
          }
        }

        for (const photo of bundle.photos.items) {
          const memberNames = resolveMemberLabels(gid, photo.member_ids, groups);
          const s = scoreNeedle(needle, {
            title: photo.title_ko,
            subtitle: photo.caption_ko ?? photo.source_name,
            members: memberNames,
            tags: [photo.date_label, photo.kind],
          });
          if (s <= 0) continue;
          const key = `photo:${gid}:${photo.photo_id}`;
          if (seenKeys.has(key)) continue;
          seenKeys.add(key);
          out.push({
            key,
            kind: 'photo',
            groupId: gid,
            titleKo: photo.title_ko,
            subtitleKo: `${groupLabel} 포토 · ${photo.date_label}`,
            dateLabel: photo.date_label,
            publishedAt: photo.date_label,
            viewCount: photo.view_count ?? photo.popularity_score ?? null,
            thumbSrc: resolveAssetUrl(photo.thumb_src || photo.src),
            photoItem: photo,
            score: s + 4,
          });
        }
      }

      if (typeFilter === 'all' || typeFilter === 'fancam') {
        for (const fc of bundle.fancams.items) {
          const memberNames = resolveMemberLabels(gid, [fc.member_id], groups);
          const cleanSong = resolveFancamSongTitle(fc);
          const s = scoreNeedle(needle, {
            title: fc.title_ko,
            subtitle: `${fc.broadcast_show} ${cleanSong}`,
            members: memberNames,
            tags: [fc.fancam_type, fc.program_tag, fc.broadcast_show, cleanSong],
          });
          if (s <= 0) continue;
          const key = `fancam:${gid}:${fc.video_id}`;
          if (seenKeys.has(key)) continue;
          seenKeys.add(key);
          out.push({
            key,
            kind: 'fancam',
            groupId: gid,
            videoId: fc.video_id,
            titleKo: fc.title_ko,
            subtitleKo: `${groupLabel} · ${fc.program_tag} · ${fc.fancam_type}`,
            dateLabel: formatDateDot(fc.published_at),
            publishedAt: fc.published_at ?? '',
            viewCount: fc.view_count ?? null,
            thumbSrc: fc.thumbnail_url,
            hqThumbSrc: fc.hq_thumbnail_url,
            score: s + 6,
          });
        }
      }
    }

    // 3. Index entries from search_index.json (properly routed by entry.kind)
    for (const entry of searchIndex) {
      if (filterGroup !== 'all' && entry.group_id !== filterGroup) continue;
      const entryKind = entry.kind;
      if (typeFilter === 'video' && entryKind !== 'video') continue;
      if (typeFilter === 'fancam' && entryKind !== 'fancam') continue;
      if (typeFilter === 'photo' && entryKind !== 'photo') continue;
      if (
        typeFilter === 'member_term' &&
        entryKind !== 'member' &&
        entryKind !== 'era' &&
        entryKind !== 'term'
      ) {
        continue;
      }

      const gid = entry.group_id;
      const groupLabel = resolveGroupShortTitle(gid, groups);
      const memberNames = resolveMemberLabels(gid, entry.featured_members ?? [], groups);
      const s = scoreNeedle(needle, {
        title: entry.title_ko,
        subtitle: entry.subtitle_ko ?? entry.channel_name ?? entry.summary_ko,
        members: memberNames,
        tags: [...(entry.tags ?? []), ...(entry.glossary_terms ?? []), entry.program_tag ?? ''],
      });
      if (s <= 0) continue;

      const tailId = entry.id.includes(':') ? (entry.id.split(':').pop() ?? '') : entry.id;

      if (entryKind === 'member') {
        const memberId = entry.member_id || tailId;
        if (!memberId) continue;
        const key = `member:${gid}:${memberId}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        const relThumb = entry.thumbnail_url || entry.src;
        out.push({
          key,
          kind: 'member',
          groupId: gid,
          memberId,
          titleKo: entry.title_ko,
          subtitleKo: entry.subtitle_ko ?? groupLabel,
          thumbSrc: relThumb ? resolveAssetUrl(relThumb) : undefined,
          score: s + 8,
        });
        continue;
      }

      if (entryKind === 'era') {
        const eraId = entry.era_id || tailId;
        if (!eraId) continue;
        const key = `era:${gid}:${eraId}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        const relThumb = entry.thumbnail_url || entry.src;
        out.push({
          key,
          kind: 'era',
          groupId: gid,
          titleKo: entry.title_ko,
          subtitleKo: entry.subtitle_ko ?? `${groupLabel} 활동기`,
          dateLabel: formatDateDot(entry.published_at),
          publishedAt: entry.published_at ?? '',
          thumbSrc: relThumb ? resolveAssetUrl(relThumb) : undefined,
          score: s + 6,
        });
        continue;
      }

      if (entryKind === 'term') {
        const termId = entry.entry_id || tailId;
        if (!termId) continue;
        const key = `term:${gid}:${termId}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        const relThumb = entry.thumbnail_url || entry.src;
        out.push({
          key,
          kind: 'term',
          groupId: gid,
          titleKo: entry.title_ko,
          subtitleKo: entry.subtitle_ko ?? `${groupLabel} 아카이브`,
          thumbSrc: relThumb ? resolveAssetUrl(relThumb) : undefined,
          score: s + 2,
        });
        continue;
      }

      if (entryKind === 'photo') {
        const photoId = entry.photo_id || tailId;
        if (!photoId) continue;
        const key = `photo:${gid}:${photoId}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        const relSrc = entry.src || entry.thumbnail_url;
        const matchedPhoto = loadedGroups[gid]?.photos.items.find(
          (p) => p.photo_id === photoId
        );
        out.push({
          key,
          kind: 'photo',
          groupId: gid,
          titleKo: entry.title_ko,
          subtitleKo: entry.subtitle_ko ?? `${groupLabel} 포토`,
          thumbSrc: relSrc ? resolveAssetUrl(relSrc) : undefined,
          photoItem: matchedPhoto,
          score: s + 4,
        });
        continue;
      }

      if (entryKind === 'video' || entryKind === 'fancam') {
        const vid = entry.video_id || tailId;
        if (!vid || vid.includes(':')) continue;
        const key = `${entryKind}:${gid}:${vid}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);

        const tag = classifyProgramTag({
          title: entry.title_ko,
          channelName: entry.channel_name,
          category: entry.category,
          existingTag: entry.program_tag,
        });
        const viewLabel = formatViewCountKo(entry.view_count);
        out.push({
          key,
          kind: entryKind,
          groupId: gid,
          videoId: vid,
          titleKo: entry.title_ko,
          subtitleKo: [groupLabel, tag, formatDateDot(entry.published_at), viewLabel]
            .filter(Boolean)
            .join(' · '),
          publishedAt: entry.published_at ?? '',
          viewCount: entry.view_count ?? null,
          thumbSrc: entry.thumbnail_url,
          hqThumbSrc: entry.hq_thumbnail_url,
          score: s,
        });
      }
    }

    // 4. Supplemental full-archive videos from loaded archives
    if (typeFilter === 'all' || typeFilter === 'video' || typeFilter === 'fancam') {
      for (const gid of targetGroups) {
        const arch = loadedArchives[gid];
        if (!arch) continue;
        const groupLabel = resolveGroupShortTitle(gid, groups);
        for (const item of arch.items) {
          if (typeFilter === 'fancam' && !/직캠|fancam/i.test(item.title_ko)) continue;
          const memberNames = resolveMemberLabels(gid, item.featured_members, groups);
          const s = scoreNeedle(needle, {
            title: item.title_ko,
            subtitle: item.channel_name,
            members: memberNames,
            tags: item.tags,
          });
          if (s <= 0) continue;
          const key = `video:${gid}:${item.video_id}`;
          if (seenKeys.has(key)) continue;
          seenKeys.add(key);
          const tag = classifyProgramTag({
            title: item.title_ko,
            channelName: item.channel_name,
            isShort: item.is_short,
            category: item.category,
            existingTag: item.program_tag,
          });
          out.push({
            key,
            kind: 'video',
            groupId: gid,
            videoId: item.video_id,
            titleKo: item.title_ko,
            subtitleKo: [
              groupLabel,
              tag,
              formatDateDot(item.published_at),
              formatViewCountKo(item.view_count),
            ]
              .filter(Boolean)
              .join(' · '),
            publishedAt: item.published_at ?? '',
            viewCount: item.view_count ?? null,
            thumbSrc: item.thumbnail_url,
            hqThumbSrc: item.hq_thumbnail_url,
            score: s - 4,
          });
        }
      }
    }

    out.sort((a, b) => {
      if (sortBy === 'newest') {
        const dDiff = comparePublishedDate(a.publishedAt, b.publishedAt, 'newest');
        if (dDiff !== 0) return dDiff;
      } else if (sortBy === 'popular') {
        const vDiff = compareViewCountDesc(a.viewCount, b.viewCount);
        if (vDiff !== 0) return vDiff;
        const dDiff = comparePublishedDate(a.publishedAt, b.publishedAt, 'newest');
        if (dDiff !== 0) return dDiff;
      }
      return b.score - a.score;
    });
    return out.slice(0, needle ? 60 : 24);
  }, [
    filterGroup,
    groups,
    loadedArchives,
    loadedGroups,
    loadedPhotoGalleries,
    query,
    searchIndex,
    sortBy,
    typeFilter,
  ]);

  if (!isOpen) return null;

  const handleSelectHit = (hit: SearchHit) => {
    onClose();
    if (hit.kind === 'member' && hit.memberId) {
      onNavigateMember(hit.groupId, hit.memberId);
      return;
    }
    if (hit.kind === 'era') {
      onNavigateGroupTab(hit.groupId, 'eras');
      return;
    }
    if (hit.kind === 'track') {
      onNavigateGroupTab(hit.groupId, 'stages', hit.trackQuery ?? hit.titleKo);
      return;
    }
    if (hit.kind === 'term') {
      onNavigateGroupTab(hit.groupId, 'archive', hit.titleKo.split('(')[0].trim());
      return;
    }
    if (hit.kind === 'photo') {
      if (hit.photoItem && onOpenPhoto) {
        onOpenPhoto(hit.photoItem);
      } else {
        onNavigateGroupTab(hit.groupId, 'photos', query.trim() || hit.titleKo);
      }
      return;
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="아카이브 통합 검색"
      data-testid="search-modal"
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-start justify-center pt-6 sm:pt-14 px-3 sm:px-6 ed-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-[780px] max-h-[85vh] bg-[#0C0C0E] border border-white/10 rounded-xl shadow-2xl flex flex-col overflow-hidden ed-sheet-up">
        <div className="px-4 sm:px-5 py-3.5 ed-hairline-b flex items-center gap-3">
          <Search className="w-4 h-4 text-[#767680] shrink-0" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder="멤버, 곡, 직캠, 자컨, 포토, 키워드 검색..."
            data-testid="search-modal-input"
            className="flex-1 min-w-0 bg-transparent text-[14.5px] text-[#F5F5F2] placeholder-[#767680] focus:outline-none"
          />
          {loadingIndex && <Loader2 className="w-4 h-4 animate-spin text-[#767680] shrink-0" />}
          <button
            type="button"
            onClick={onClose}
            aria-label="검색 닫기"
            data-testid="search-modal-close"
            className="w-8 h-8 rounded-full bg-[#131316] hover:bg-[#1A1A1E] text-[#A4A4AE] hover:text-[#F5F5F2] inline-flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 sm:px-5 py-2.5 ed-hairline-b flex flex-wrap items-center justify-between gap-2 bg-[#131316]/60">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setFilterGroup('all')}
              data-testid="search-group-all"
              className={`px-3 py-1 rounded-full text-[12px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                filterGroup === 'all'
                  ? 'bg-white text-[#0C0C0E]'
                  : 'bg-[#1A1A1E] text-[#A4A4AE] hover:text-[#F5F5F2]'
              }`}
            >
              전체
            </button>
            {ORDERED_GROUP_IDS.map((gid) => {
              const meta = groups.find((g) => g.group_id === gid);
              const label = meta?.short_title ?? GROUP_FALLBACK_META[gid].shortTitle;
              return (
                <button
                  key={gid}
                  type="button"
                  onClick={() => setFilterGroup(gid)}
                  data-testid={`search-group-${gid}`}
                  className={`px-3 py-1 rounded-full text-[12px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    filterGroup === gid
                      ? 'bg-white text-[#0C0C0E]'
                      : 'bg-[#1A1A1E] text-[#A4A4AE] hover:text-[#F5F5F2]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 w-full sm:w-auto">
            <div className="flex items-center gap-1.5 flex-wrap">
              {(
                [
                  { id: 'all', label: '전체' },
                  { id: 'video', label: '영상' },
                  { id: 'fancam', label: '직캠' },
                  { id: 'photo', label: '포토' },
                  { id: 'member_term', label: '멤버 · 키워드' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTypeFilter(opt.id)}
                  className={`px-2.5 py-1 rounded-full text-[11.5px] font-medium transition-colors cursor-pointer ${
                    typeFilter === opt.id
                      ? 'bg-[#26262C] text-[#F5F5F2]'
                      : 'text-[#767680] hover:text-[#A4A4AE]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <SortPillGroup
              options={SEARCH_SORT_OPTIONS}
              value={sortBy}
              onChange={setSortBy}
              ariaLabel="검색 결과 정렬"
              testIdPrefix="search-sort"
              size="sm"
            />
          </div>
        </div>

        <div
          data-testid="search-results-list"
          className="flex-1 overflow-y-auto px-4 sm:px-5 py-2 divide-y divide-white/[0.08]"
        >
          {hits.length === 0 ? (
            <div className="py-14 text-center text-[13px] text-[#767680]">
              일치하는 검색 결과가 없습니다.
            </div>
          ) : (
            hits.map((hit) => {
              const isDirectVideo =
                (hit.kind === 'video' || hit.kind === 'fancam') && Boolean(hit.videoId);
              const hitContent = (
                <>
                  <div className="w-[72px] sm:w-[84px] aspect-video rounded overflow-hidden bg-[#131316] shrink-0">
                    {hit.kind === 'member' ||
                    hit.kind === 'photo' ||
                    hit.kind === 'era' ||
                    hit.kind === 'track' ? (
                      hit.thumbSrc ? (
                        <img
                          src={hit.thumbSrc}
                          alt=""
                          className="w-full h-full object-cover object-top"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-[11px] font-semibold text-[#767680]">
                          {resolveGroupShortTitle(hit.groupId, groups)}
                        </div>
                      )
                    ) : isDirectVideo && hit.videoId ? (
                      <ThumbnailImage
                        thumbnailUrl={hit.thumbSrc}
                        hqThumbnailUrl={hit.hqThumbSrc}
                        videoId={hit.videoId}
                        alt={hit.titleKo}
                        groupId={hit.groupId}
                        compact
                      />
                    ) : hit.thumbSrc ? (
                      <img src={hit.thumbSrc} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-[11px] text-[#767680]">
                        용어
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <p className="text-[13.5px] font-semibold text-[#F5F5F2] group-hover:text-white line-clamp-1 break-keep">
                      {hit.titleKo}
                    </p>
                    <p className="mt-0.5 text-[12px] text-[#767680] truncate tabular-nums">
                      {hit.subtitleKo}
                    </p>
                  </div>
                </>
              );

              if (isDirectVideo && hit.videoId) {
                return (
                  <a
                    key={hit.key}
                    href={buildWatchHttpsUrl(hit.videoId)}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={onClose}
                    data-testid={`search-hit-${hit.key}`}
                    className="w-full py-2.5 flex items-center gap-3.5 text-left group"
                  >
                    {hitContent}
                  </a>
                );
              }

              return (
                <button
                  key={hit.key}
                  type="button"
                  onClick={() => handleSelectHit(hit)}
                  data-testid={`search-hit-${hit.key}`}
                  className="w-full py-2.5 flex items-center gap-3.5 text-left group cursor-pointer"
                >
                  {hitContent}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

export default SearchModal;
