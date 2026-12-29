import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Download, ExternalLink, Heart, Loader2, Play } from 'lucide-react';
import type {
  ArchiveVideoItem,
  FancamItem,
  GalleryPhotoCategory,
  GalleryPhotoItem,
  GroupArchive,
  GroupBundle,
  GroupId,
  GroupMeta,
  GroupPhotoGallery,
  IdolVideo,
  MemberDetailProfile,
  MemberProfile,
  PhotoItem,
} from '../types/idol';
import {
  GALLERY_CATEGORY_LABELS,
  ORDERED_GALLERY_CATEGORIES,
  comparePublishedDate,
  compareViewCountDesc,
  formatDateDot,
  resolveFancamSongTitle,
  resolveMemberLabel,
  sanitizeEditorialCopy,
} from '../lib/formatters';
import {
  resolveActiveConceptSet,
  resolveAssetUrl,
  resolveMemberPortraitStill,
} from '../lib/visualResolver';
import {
  galleryItemToPhotoItem,
  mergeGroupPhotoGallery,
  sortGalleryPhotos,
  type GalleryPhotoSortMode,
} from '../lib/photoGalleryUtils';
import { ConceptSetSwitcher } from './ConceptSetSwitcher';
import { MemberPortraitImg } from './MemberPortrait';
import { triggerPhotoDownload } from './PhotoLightbox';
import { ResilientPhotoImg } from './ResilientPhotoImg';
import { SortPillGroup, type SortOption } from './SortPillGroup';
import { VideoCard, type PlayerTarget } from './VideoCard';
import {
  FANCAM_BROADCAST_FILTERS,
  matchesFancamBroadcastFilter,
} from './FancamArchiveView';

export const MEMBER_PHOTO_PAGE_SIZE = 36;

type MemberPhotoCategoryFilter = 'all' | GalleryPhotoCategory;
type MemberVideoSortMode = 'newest' | 'popular' | 'oldest';

const MEMBER_PHOTO_SORT_OPTIONS: ReadonlyArray<SortOption<GalleryPhotoSortMode>> = [
  { id: 'newest', label: '최신순' },
  { id: 'popular', label: '인기순' },
  { id: 'oldest', label: '오래된순' },
  { id: 'resolution', label: '고화질순' },
];

const MEMBER_VIDEO_SORT_OPTIONS: ReadonlyArray<SortOption<MemberVideoSortMode>> = [
  { id: 'newest', label: '최신순' },
  { id: 'popular', label: '인기순' },
  { id: 'oldest', label: '오래된순' },
];

const MEMBER_PHOTO_CATEGORIES: ReadonlyArray<{
  id: MemberPhotoCategoryFilter;
  label: string;
}> = [
  { id: 'all', label: '전체' },
  ...ORDERED_GALLERY_CATEGORIES.map((id) => ({
    id,
    label: GALLERY_CATEGORY_LABELS[id],
  })),
];

export interface MemberDetailPageProps {
  groupId: GroupId;
  memberId: string;
  groupMeta: GroupMeta;
  bundle: GroupBundle;
  archive: GroupArchive | null;
  photoGallery?: GroupPhotoGallery | null;
  loadingPhotoGallery?: boolean;
  selectedConceptSetId?: string | null;
  onSelectConceptSet?: (setId: string) => void;
  groups: GroupMeta[];
  isBias: boolean;
  onToggleBias: () => void;
  onBack: () => void;
  onNavigateMember: (memberId: string) => void;
  onOpenPlayer: (target: PlayerTarget) => void;
  onOpenPhoto: (photos: PhotoItem[], index: number) => void;
}

function isDetailProfile(
  m: MemberProfile | MemberDetailProfile
): m is MemberDetailProfile {
  return 'full_name_ko' in m || 'vocal_performance_note_ko' in m;
}

function memberMatchesRef(
  ref: string,
  memberId: string,
  nameKo: string,
  nameEn: string
): boolean {
  const r = ref.trim().toLowerCase();
  return (
    r === memberId.toLowerCase() ||
    r === nameKo.trim().toLowerCase() ||
    r === nameEn.trim().toLowerCase()
  );
}

function titleMentionsMember(
  title: string,
  nameKo: string,
  nameEn: string
): boolean {
  const lower = title.toLowerCase();
  const koTrim = nameKo.trim();
  if (koTrim.length >= 2 && lower.includes(koTrim.toLowerCase())) {
    return true;
  }
  if (koTrim.includes(' ')) {
    const givenKo = koTrim.split(/\s+/).pop() ?? '';
    if (givenKo.length >= 2 && lower.includes(givenKo.toLowerCase())) {
      return true;
    }
  }
  const en = nameEn.trim().toLowerCase();
  if (en.length >= 3) {
    const escaped = en.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`\\b${escaped}\\b`).test(lower)) return true;
    if (en.includes(' ')) {
      const givenEn = en.split(/\s+/).pop() ?? '';
      if (givenEn.length >= 3) {
        const escapedGiven = givenEn.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        if (new RegExp(`\\b${escapedGiven}\\b`).test(lower)) return true;
      }
    }
  }
  return false;
}

export function MemberDetailPage({
  groupId,
  memberId,
  groupMeta,
  bundle,
  archive,
  photoGallery = null,
  loadingPhotoGallery = false,
  selectedConceptSetId = null,
  onSelectConceptSet,
  groups,
  isBias,
  onToggleBias,
  onBack,
  onNavigateMember,
  onOpenPlayer,
  onOpenPhoto,
}: MemberDetailPageProps) {
  const [fancamSongFilter, setFancamSongFilter] = useState<string>('all');
  const [fancamShowFilter, setFancamShowFilter] = useState<string>('all');
  const [fancamSort, setFancamSort] = useState<MemberVideoSortMode>('newest');
  const [clipsSort, setClipsSort] = useState<MemberVideoSortMode>('newest');
  const [showAllClips, setShowAllClips] = useState<boolean>(false);
  const [photoCategoryFilter, setPhotoCategoryFilter] =
    useState<MemberPhotoCategoryFilter>('all');
  const [photoSort, setPhotoSort] = useState<GalleryPhotoSortMode>('newest');
  const [visiblePhotoCount, setVisiblePhotoCount] = useState<number>(MEMBER_PHOTO_PAGE_SIZE);
  const [localConceptSetId, setLocalConceptSetId] = useState<string | null>(null);

  const activeConceptSet = useMemo(
    () =>
      resolveActiveConceptSet(
        bundle.conceptSets,
        selectedConceptSetId ?? localConceptSetId
      ),
    [bundle.conceptSets, localConceptSetId, selectedConceptSetId]
  );
  const handleSelectConceptSet = onSelectConceptSet ?? setLocalConceptSetId;

  useEffect(() => {
    setFancamSongFilter('all');
    setFancamShowFilter('all');
    setFancamSort('newest');
    setClipsSort('newest');
    setShowAllClips(false);
    setPhotoCategoryFilter('all');
    setPhotoSort('newest');
    setVisiblePhotoCount(MEMBER_PHOTO_PAGE_SIZE);
  }, [groupId, memberId]);

  useEffect(() => {
    setVisiblePhotoCount(MEMBER_PHOTO_PAGE_SIZE);
  }, [photoCategoryFilter, photoSort]);

  const detail = useMemo(
    () => bundle.members.find((m) => m.member_id === memberId),
    [bundle.members, memberId]
  );
  const summary = useMemo(
    () => groupMeta.members.find((m) => m.member_id === memberId),
    [groupMeta.members, memberId]
  );
  const member = detail ?? summary;

  const fallbackStill = useMemo(
    () =>
      member
        ? resolveMemberPortraitStill(member, bundle, archive)
        : null,
    [archive, bundle, member]
  );

  // Member Photos (merged 300+ photos_gallery.json + bundle.photos)
  const memberAllGalleryPhotos = useMemo<GalleryPhotoItem[]>(() => {
    if (!member) return [];
    const merged = mergeGroupPhotoGallery(photoGallery, bundle.photos);
    return merged.filter((p) =>
      p.member_ids.some((id) =>
        memberMatchesRef(id, memberId, member.name_ko, member.name_en)
      )
    );
  }, [bundle.photos, member, memberId, photoGallery]);

  const memberPhotoCategoryCounts = useMemo(() => {
    const counts: Record<MemberPhotoCategoryFilter, number> = {
      all: memberAllGalleryPhotos.length,
      official_concept: 0,
      editorial_press: 0,
      stage_fancam: 0,
      behind_daily: 0,
      album_goods: 0,
    };
    for (const item of memberAllGalleryPhotos) {
      if (item.category in counts) {
        counts[item.category] += 1;
      }
    }
    return counts;
  }, [memberAllGalleryPhotos]);

  const filteredMemberPhotos = useMemo<GalleryPhotoItem[]>(() => {
    const list =
      photoCategoryFilter === 'all'
        ? memberAllGalleryPhotos
        : memberAllGalleryPhotos.filter((p) => p.category === photoCategoryFilter);

    return sortGalleryPhotos(list, photoSort);
  }, [memberAllGalleryPhotos, photoCategoryFilter, photoSort]);

  const memberLightboxPhotos = useMemo<PhotoItem[]>(
    () => filteredMemberPhotos.map(galleryItemToPhotoItem),
    [filteredMemberPhotos]
  );

  const visibleMemberPhotos = useMemo(
    () => filteredMemberPhotos.slice(0, visiblePhotoCount),
    [filteredMemberPhotos, visiblePhotoCount]
  );

  // Member Fancams
  const memberFancams = useMemo(() => {
    if (!member) return [];
    return bundle.fancams.items.filter((fc) => {
      if (memberMatchesRef(fc.member_id, memberId, member.name_ko, member.name_en)) {
        return true;
      }
      if (
        fc.member_id === 'all' &&
        titleMentionsMember(fc.title_ko, member.name_ko, member.name_en)
      ) {
        return true;
      }
      return false;
    });
  }, [bundle.fancams.items, member, memberId]);

  const fancamSongOptions = useMemo(() => {
    const opts: Array<{ value: string; label: string }> = [];
    const seenSongLower = new Set<string>();
    const sortedEras = [...bundle.eras].sort((a, b) =>
      (b.release_date || '').localeCompare(a.release_date || '')
    );
    for (const era of sortedEras) {
      const hasMatch = memberFancams.some((fc) => {
        const cleanSong = resolveFancamSongTitle(fc);
        return (
          fc.era_id === era.era_id ||
          (era.title_track &&
            (cleanSong.toLowerCase().includes(era.title_track.toLowerCase()) ||
              fc.title_ko.toLowerCase().includes(era.title_track.toLowerCase())))
        );
      });
      if (hasMatch) {
        opts.push({
          value: `era:${era.era_id}`,
          label: era.title_track ? `${era.title_track} · ${era.title_ko}` : era.title_ko,
        });
        if (era.title_track) seenSongLower.add(era.title_track.toLowerCase());
      }
    }
    const extraSongs = new Set<string>();
    for (const fc of memberFancams) {
      const st = resolveFancamSongTitle(fc);
      if (!st || seenSongLower.has(st.toLowerCase()) || extraSongs.has(st)) continue;
      extraSongs.add(st);
      opts.push({ value: `song:${st}`, label: st });
    }
    return opts;
  }, [bundle.eras, memberFancams]);

  const filteredFancams = useMemo(() => {
    const erasById = new Map(bundle.eras.map((e) => [e.era_id, e]));
    const list = memberFancams.filter((fc: FancamItem) => {
      const cleanSong = resolveFancamSongTitle(fc);
      if (fancamSongFilter !== 'all') {
        if (fancamSongFilter.startsWith('era:')) {
          const eid = fancamSongFilter.slice(4);
          const era = erasById.get(eid);
          const trackLower = era?.title_track?.toLowerCase() ?? '';
          const matchEra =
            fc.era_id === eid ||
            (trackLower !== '' &&
              (cleanSong.toLowerCase().includes(trackLower) ||
                fc.title_ko.toLowerCase().includes(trackLower)));
          if (!matchEra) return false;
        } else if (fancamSongFilter.startsWith('song:')) {
          const songLower = fancamSongFilter.slice(5).toLowerCase();
          const matchSong =
            cleanSong.toLowerCase() === songLower ||
            fc.title_ko.toLowerCase().includes(songLower);
          if (!matchSong) return false;
        }
      }
      if (!matchesFancamBroadcastFilter(fc, fancamShowFilter)) {
        return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (fancamSort === 'popular') {
        const diff = compareViewCountDesc(a.view_count, b.view_count);
        if (diff !== 0) return diff;
        return comparePublishedDate(a.published_at, b.published_at, 'newest');
      }
      return comparePublishedDate(a.published_at, b.published_at, fancamSort);
    });
  }, [bundle.eras, fancamShowFilter, fancamSongFilter, fancamSort, memberFancams]);

  // Solo highlights + member featured clips/shorts
  const { soloHighlightVideos, memberFeaturedClips } = useMemo(() => {
    if (!member) {
      return {
        soloHighlightVideos: [] as IdolVideo[],
        memberFeaturedClips: [] as Array<IdolVideo | ArchiveVideoItem>,
      };
    }
    const fancamVideoIds = new Set(memberFancams.map((f) => f.video_id));
    const catalogById = new Map(bundle.catalog.videos.map((v) => [v.video_id, v]));
    const archiveById = new Map((archive?.items ?? []).map((it) => [it.video_id, it]));

    const soloOut: IdolVideo[] = [];
    const soloSeen = new Set<string>();

    if (isDetailProfile(member)) {
      for (const sh of member.solo_highlights ?? []) {
        if (!sh.video_id || soloSeen.has(sh.video_id)) continue;
        soloSeen.add(sh.video_id);
        const cat = catalogById.get(sh.video_id);
        if (cat) {
          soloOut.push({
            ...cat,
            summary_ko: sh.note_ko || cat.summary_ko,
          });
          continue;
        }
        const arch = archiveById.get(sh.video_id);
        if (arch) {
          soloOut.push({
            video_id: arch.video_id,
            group_id: groupId,
            era_id: arch.era_id ?? '',
            category: arch.category,
            availability: arch.is_short ? 'official_clip' : 'official_full',
            program_tag: arch.program_tag,
            title_ko: sh.title_ko || arch.title_ko,
            channel_id: arch.channel_id,
            channel_name: arch.channel_name,
            published_at: sh.published_at || arch.published_at || '',
            duration_sec: arch.duration_sec,
            view_count: arch.view_count ?? null,
            featured_members: [memberId],
            tags: arch.tags,
            summary_ko: sh.note_ko || `${arch.channel_name} 공식 영상`,
            thumbnail_url: arch.thumbnail_url,
            hq_thumbnail_url: arch.hq_thumbnail_url,
          });
          continue;
        }
        soloOut.push({
          video_id: sh.video_id,
          group_id: groupId,
          era_id: '',
          category: (sh.category as IdolVideo['category']) || 'live_vocal',
          availability: 'official_live_archive',
          title_ko: sh.title_ko,
          channel_id: '',
          channel_name: groupMeta.title_en,
          published_at: sh.published_at ?? '',
          duration_sec: 0,
          view_count: null,
          featured_members: [memberId],
          tags: [],
          summary_ko: sh.note_ko ?? '',
          thumbnail_url: `https://i.ytimg.com/vi/${sh.video_id}/hqdefault.jpg`,
          hq_thumbnail_url: `https://i.ytimg.com/vi/${sh.video_id}/maxresdefault.jpg`,
        });
      }
    }

    const clipsMap = new Map<string, IdolVideo | ArchiveVideoItem>();
    const addIfMatches = (item: IdolVideo | ArchiveVideoItem) => {
      if (fancamVideoIds.has(item.video_id) || soloSeen.has(item.video_id)) return;
      if (clipsMap.has(item.video_id)) return;
      const featured = item.featured_members ?? [];
      const hasMember = featured.some((ref) =>
        memberMatchesRef(ref, memberId, member.name_ko, member.name_en)
      );
      const inTitle = titleMentionsMember(item.title_ko, member.name_ko, member.name_en);
      if (hasMember || inTitle) {
        clipsMap.set(item.video_id, item);
      }
    };

    for (const v of bundle.catalog.videos) {
      addIfMatches(v);
    }
    for (const it of archive?.items ?? []) {
      addIfMatches(it);
    }

    const sortedClips = Array.from(clipsMap.values()).sort((a, b) => {
      if (clipsSort === 'popular') {
        const vDiff = compareViewCountDesc(a.view_count, b.view_count);
        if (vDiff !== 0) return vDiff;
        return comparePublishedDate(a.published_at, b.published_at, 'newest');
      }
      if (clipsSort === 'oldest') {
        return comparePublishedDate(a.published_at, b.published_at, 'oldest');
      }
      const dDiff = comparePublishedDate(a.published_at, b.published_at, 'newest');
      if (dDiff !== 0) return dDiff;
      const aSoloBoost =
        (a.featured_members ?? []).length === 1 ||
        titleMentionsMember(a.title_ko, member.name_ko, member.name_en)
          ? 1
          : 0;
      const bSoloBoost =
        (b.featured_members ?? []).length === 1 ||
        titleMentionsMember(b.title_ko, member.name_ko, member.name_en)
          ? 1
          : 0;
      return bSoloBoost - aSoloBoost;
    });

    return {
      soloHighlightVideos: soloOut,
      memberFeaturedClips: sortedClips,
    };
  }, [
    archive?.items,
    bundle.catalog.videos,
    clipsSort,
    groupId,
    groupMeta.title_en,
    member,
    memberFancams,
    memberId,
  ]);

  // Chemistry pairs containing this member
  const memberChemistry = useMemo(() => {
    if (!member) return [];
    return bundle.roadmap.chemistry_pairs.filter((pair) =>
      pair.member_ids.some((id) =>
        memberMatchesRef(id, memberId, member.name_ko, member.name_en)
      )
    );
  }, [bundle.roadmap.chemistry_pairs, member, memberId]);

  // Related fandom glossary entries
  const memberGlossary = useMemo(() => {
    if (!member) return [];
    const nameLower = member.name_ko.toLowerCase();
    const midLower = memberId.toLowerCase();
    return bundle.glossary.filter((entry) => {
      const hasFeatured = entry.featured_members.some((ref) =>
        memberMatchesRef(ref, memberId, member.name_ko, member.name_en)
      );
      if (hasFeatured) return true;
      const text = `${entry.term_ko} ${entry.meaning_ko} ${entry.context_ko}`.toLowerCase();
      return text.includes(nameLower) || text.includes(midLower);
    });
  }, [bundle.glossary, member, memberId]);

  const photosById = useMemo(
    () => new Map(bundle.photos.items.map((p) => [p.photo_id, p])),
    [bundle.photos.items]
  );

  if (!member) {
    return (
      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-16 text-center space-y-4">
        <p className="text-[14px] text-[#A4A4AE]">멤버 정보를 찾을 수 없습니다.</p>
        <button
          type="button"
          onClick={onBack}
          className="px-4 py-2 rounded-full bg-[#131316] text-[13px] font-medium text-[#F5F5F2] cursor-pointer"
        >
          목록으로 돌아가기
        </button>
      </div>
    );
  }

  const profileDetail = isDetailProfile(member) ? member : detail;

  // Build Namuwiki-grade verified profile rows (omitting missing/unverified fields)
  const profileRows: Array<{ label: string; value: string; tabular?: boolean }> = [];
  if (profileDetail?.full_name_ko) {
    const hanja = profileDetail.full_name_hanja ? ` (${profileDetail.full_name_hanja})` : '';
    profileRows.push({
      label: '본명',
      value: `${profileDetail.full_name_ko}${hanja}`,
    });
  }
  if (profileDetail?.birth_date || member.birth_year) {
    profileRows.push({
      label: '생년월일',
      value: profileDetail?.birth_date
        ? formatDateDot(profileDetail.birth_date)
        : `${member.birth_year}년`,
      tabular: true,
    });
  }
  const originParts = [profileDetail?.birth_place, profileDetail?.nationality].filter(Boolean);
  if (originParts.length > 0) {
    profileRows.push({
      label: '출생지 · 국적',
      value: originParts.join(' · '),
    });
  }
  if (member.position_ko) {
    profileRows.push({
      label: '포지션',
      value: member.position_ko,
    });
  }
  const rawBlood = profileDetail?.blood_type?.trim() ?? '';
  const bloodLabel = rawBlood
    ? rawBlood.endsWith('형')
      ? rawBlood
      : `${rawBlood}형`
    : '';
  const bodySpecs = [
    profileDetail?.height_cm ? `${profileDetail.height_cm}cm` : '',
    profileDetail?.mbti ?? '',
    bloodLabel,
  ].filter(Boolean);
  if (bodySpecs.length > 0) {
    profileRows.push({
      label: '신체 · MBTI · 혈액형',
      value: bodySpecs.join(' · '),
      tabular: true,
    });
  }
  if (profileDetail?.education) {
    profileRows.push({
      label: '학력',
      value: profileDetail.education,
    });
  }
  if (profileDetail?.agency_role_note) {
    profileRows.push({
      label: '소속 · 활동',
      value: sanitizeEditorialCopy(profileDetail.agency_role_note),
    });
  }
  if (member.nicknames && member.nicknames.length > 0) {
    profileRows.push({
      label: '별명',
      value: member.nicknames.join(', '),
    });
  }

  const visibleClips = showAllClips
    ? memberFeaturedClips
    : memberFeaturedClips.slice(0, 12);

  return (
    <main
      data-testid={`member-detail-${groupId}-${memberId}`}
      data-group={groupId}
      className="max-w-[1320px] mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-12 min-w-0"
    >
      {/* Top breadcrumb + Sibling member quick-switch */}
      <div className="flex flex-wrap items-center justify-between gap-3 min-w-0">
        <button
          type="button"
          onClick={onBack}
          data-testid="member-back-btn"
          className="inline-flex items-center gap-1.5 text-[13px] text-[#A4A4AE] hover:text-white cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{groupMeta.title_ko} 멤버</span>
        </button>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full min-w-0">
          {groupMeta.members.map((m) => {
            const active = m.member_id === memberId;
            return (
              <button
                key={m.member_id}
                type="button"
                onClick={() => onNavigateMember(m.member_id)}
                className={`px-3 py-1 rounded-full text-[12px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-white text-[#0C0C0E]'
                    : 'bg-[#131316] text-[#A4A4AE] hover:text-[#F5F5F2]'
                }`}
              >
                {m.name_ko}
              </button>
            );
          })}
        </div>
      </div>

      {/* Member Hero */}
      <section className="grid grid-cols-1 md:grid-cols-12 gap-7 lg:gap-10 items-start pb-10 ed-hairline-b min-w-0">
        <div className="md:col-span-4 lg:col-span-4 space-y-3 min-w-0">
          <div className="aspect-[4/5] rounded-xl overflow-hidden bg-[#131316]">
            <MemberPortraitImg
              groupId={groupId}
              member={member}
              activeConceptSet={activeConceptSet}
              fallbackStill={fallbackStill}
              className="w-full h-full object-cover object-top"
            />
          </div>
          <ConceptSetSwitcher
            groupId={groupId}
            conceptSets={bundle.conceptSets}
            activeSet={activeConceptSet}
            onSelectSet={handleSelectConceptSet}
            compact
          />
        </div>

        <div className="md:col-span-8 lg:col-span-8 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-2">
              <p className="text-[12.5px] font-medium text-[#A4A4AE] tabular-nums">
                <span style={{ color: 'var(--group-accent)' }} className="font-semibold">
                  {groupMeta.title_en}
                </span>
                {' · '}
                {member.position_ko}
              </p>
              <h1 className="ed-display text-[30px] sm:text-[38px] font-bold text-[#F5F5F2] leading-tight">
                {member.name_ko}{' '}
                <span className="text-[18px] sm:text-[22px] font-normal text-[#767680]">
                  {member.name_en}
                </span>
              </h1>
            </div>

            <button
              type="button"
              onClick={onToggleBias}
              aria-pressed={isBias}
              data-testid={`bias-pin-btn-${groupId}-${memberId}`}
              className={`min-h-[40px] px-4 rounded-full text-[13px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
                isBias
                  ? 'bg-white text-[#0C0C0E] hover:bg-white/90'
                  : 'bg-[#131316] hover:bg-[#1A1A1E] text-[#F5F5F2]'
              }`}
            >
              <Heart className={`w-4 h-4 ${isBias ? 'fill-current' : ''}`} />
              <span>{isBias ? '내 최애' : '최애 지정'}</span>
            </button>
          </div>

          <p className="text-[14.5px] text-[#A4A4AE] leading-relaxed break-keep max-w-[740px]">
            {sanitizeEditorialCopy(member.signature_hook_ko)}
          </p>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[12.5px] text-[#767680] tabular-nums">
            <span>직캠 {memberFancams.length.toLocaleString()}편</span>
            <span>포토 {memberAllGalleryPhotos.length.toLocaleString()}장</span>
            <span>
              출연 · 관련 영상 {(soloHighlightVideos.length + memberFeaturedClips.length).toLocaleString()}편
            </span>
          </div>

          {/* Namuwiki-Grade Profile Table (2-column hairline definition list) */}
          {profileRows.length > 0 && (
            <dl
              data-testid="member-profile-table"
              className="pt-2 ed-hairline-t grid grid-cols-1 sm:grid-cols-2 gap-x-8 text-[13.5px] min-w-0"
            >
              {profileRows.map((row) => (
                <div
                  key={row.label}
                  className="py-2.5 ed-hairline-b flex items-baseline justify-between gap-4 min-w-0"
                >
                  <dt className="text-[#767680] shrink-0">{row.label}</dt>
                  <dd
                    className={`text-[#F5F5F2] font-medium text-right break-words min-w-0 ${
                      row.tabular ? 'tabular-nums' : ''
                    }`}
                  >
                    {row.value}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </section>

      {/* Editorial Bio Notes, Milestones & Verified Sources */}
      {profileDetail &&
        (profileDetail.vocal_performance_note_ko ||
          profileDetail.variety_character_note_ko ||
          profileDetail.career_milestones.length > 0 ||
          profileDetail.sources.length > 0) && (
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 pb-10 ed-hairline-b">
            <div className="lg:col-span-6 space-y-6">
              {profileDetail.vocal_performance_note_ko && (
                <div className="space-y-1.5">
                  <h2 className="text-[12.5px] font-semibold text-[#767680] uppercase tracking-wider">
                    보컬 · 퍼포먼스 특징
                  </h2>
                  <p className="text-[14px] text-[#F5F5F2]/90 leading-relaxed break-keep">
                    {sanitizeEditorialCopy(profileDetail.vocal_performance_note_ko)}
                  </p>
                </div>
              )}

              {profileDetail.variety_character_note_ko && (
                <div className="space-y-1.5">
                  <h2 className="text-[12.5px] font-semibold text-[#767680] uppercase tracking-wider">
                    예능 · 캐릭터
                  </h2>
                  <p className="text-[14px] text-[#F5F5F2]/90 leading-relaxed break-keep">
                    {sanitizeEditorialCopy(profileDetail.variety_character_note_ko)}
                  </p>
                </div>
              )}

              {profileDetail.sources.length > 0 && (
                <div className="space-y-2 pt-2">
                  <h2 className="text-[12.5px] font-semibold text-[#767680] uppercase tracking-wider">
                    참고 출처
                  </h2>
                  <div className="flex flex-wrap gap-2">
                    {profileDetail.sources.map((src) => (
                      <a
                        key={`${src.label}-${src.url}`}
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#131316] hover:bg-[#1A1A1E] text-[12px] text-[#A4A4AE] hover:text-[#F5F5F2] transition-colors"
                      >
                        <span>{src.label}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {profileDetail.career_milestones.length > 0 && (
              <div className="lg:col-span-6 space-y-3">
                <h2 className="text-[12.5px] font-semibold text-[#767680] uppercase tracking-wider">
                  주요 활동 이력
                </h2>
                <ol className="divide-y divide-white/[0.08]">
                  {profileDetail.career_milestones.map((ms, idx) => {
                    const milestoneDesc =
                      (ms as { note_ko?: string; detail_ko?: string }).note_ko ??
                      ms.detail_ko;
                    return (
                      <li
                        key={`${ms.date}-${idx}`}
                        className="py-2.5 flex items-baseline gap-4 text-[13.5px]"
                      >
                        <span className="w-[84px] shrink-0 text-[12px] text-[#767680] tabular-nums">
                          {formatDateDot(ms.date)}
                        </span>
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <p className="font-medium text-[#F5F5F2] break-keep">
                            {sanitizeEditorialCopy(ms.title_ko)}
                          </p>
                          {milestoneDesc && (
                            <p className="text-[12.5px] text-[#A4A4AE] break-keep">
                              {sanitizeEditorialCopy(milestoneDesc)}
                            </p>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </div>
            )}
          </section>
        )}

      {/* Member High-Res Photo Gallery (300+ photos paginated 36/page with category tabs + 1-click download) */}
      {(memberAllGalleryPhotos.length > 0 || loadingPhotoGallery) && (
        <section data-testid="member-photos-section" className="space-y-5 min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div>
              <h2 className="ed-display text-[20px] sm:text-[22px] font-bold text-[#F5F5F2]">
                포토 ({memberAllGalleryPhotos.length.toLocaleString()})
              </h2>
              <p
                data-testid="member-photo-pagination-summary"
                className="text-[12.5px] text-[#767680] mt-0.5 tabular-nums flex items-center gap-2"
              >
                <span>
                  총 {filteredMemberPhotos.length.toLocaleString()}장 중{' '}
                  {visibleMemberPhotos.length.toLocaleString()}장 표시 · 클릭 시 고화질 보기
                </span>
                {loadingPhotoGallery && (
                  <span className="inline-flex items-center gap-1 text-[#A4A4AE]">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    <span>갤러리 불러오는 중</span>
                  </span>
                )}
              </p>
            </div>

            <SortPillGroup
              options={MEMBER_PHOTO_SORT_OPTIONS}
              value={photoSort}
              onChange={setPhotoSort}
              ariaLabel="멤버 포토 정렬"
              testIdPrefix="member-photo-sort"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 max-w-full">
            {MEMBER_PHOTO_CATEGORIES.map((cat) => {
              const count = memberPhotoCategoryCounts[cat.id];
              const active = photoCategoryFilter === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setPhotoCategoryFilter(cat.id)}
                  data-testid={`member-photo-cat-${cat.id}`}
                  className={`px-3 py-1 rounded-full text-[12px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer tabular-nums inline-flex items-center gap-1.5 ${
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

          {filteredMemberPhotos.length === 0 ? (
            <div className="py-10 text-center text-[13.5px] text-[#767680]">
              선택한 카테고리에 등록된 사진이 없습니다.
            </div>
          ) : (
            <>
              <div
                data-testid="member-photo-grid"
                className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-4 gap-y-6"
              >
                {visibleMemberPhotos.map((item, idx) => {
                  const photoItem = memberLightboxPhotos[idx];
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
                    <article key={item.id} className="group flex flex-col min-w-0">
                      <div className="relative aspect-[4/5] rounded-lg overflow-hidden bg-[#131316]">
                        <button
                          type="button"
                          onClick={() => onOpenPhoto(memberLightboxPhotos, idx)}
                          aria-label={`${item.title_ko} 크게 보기`}
                          className="block w-full h-full cursor-pointer focus:outline-none"
                        >
                          <ResilientPhotoImg
                            primaryUrl={item.thumb_url}
                            secondaryUrl={item.full_url}
                            alt={item.title_ko}
                            groupId={groupId}
                            className={`w-full h-full group-hover:scale-[1.03] transition-transform duration-300 ${objPosClass}`}
                          />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void triggerPhotoDownload(photoItem);
                          }}
                          aria-label={`${item.title_ko} 고화질 다운로드`}
                          data-testid={`member-photo-download-${item.id}`}
                          className="absolute bottom-2.5 right-2.5 w-8 h-8 rounded-full bg-black/75 hover:bg-white text-white hover:text-[#0C0C0E] inline-flex items-center justify-center opacity-90 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-all cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenPhoto(memberLightboxPhotos, idx)}
                        className="mt-2 text-left cursor-pointer min-w-0"
                      >
                        <p className="text-[13px] font-medium text-[#F5F5F2] truncate">
                          {item.title_ko}
                        </p>
                        <p className="text-[11.5px] text-[#767680] tabular-nums truncate">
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

              {visiblePhotoCount < filteredMemberPhotos.length && (
                <div className="pt-2 flex justify-center">
                  <button
                    type="button"
                    onClick={() =>
                      setVisiblePhotoCount((prev) => prev + MEMBER_PHOTO_PAGE_SIZE)
                    }
                    data-testid="member-photo-load-more-btn"
                    className="min-h-[40px] px-6 rounded-full bg-[#131316] hover:bg-[#1A1A1E] text-[#F5F5F2] text-[13px] font-semibold transition-colors cursor-pointer tabular-nums"
                  >
                    {Math.min(
                      MEMBER_PHOTO_PAGE_SIZE,
                      filteredMemberPhotos.length - visiblePhotoCount
                    )}
                    장 더 보기 (
                    {(filteredMemberPhotos.length - visiblePhotoCount).toLocaleString()}장
                    남음)
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* Member Fancam Archive */}
      <section data-testid="member-fancams-section" className="space-y-5 pt-4 ed-hairline-t">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h2 className="ed-display text-[20px] sm:text-[22px] font-bold text-[#F5F5F2]">
              직캠 · 페이스캠 · 입덕직캠 ({filteredFancams.length})
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {fancamSongOptions.length > 0 && (
              <select
                value={fancamSongFilter}
                onChange={(e) => setFancamSongFilter(e.target.value)}
                aria-label="곡 · 활동기 필터"
                data-testid="member-fancam-song-select"
                className="h-9 px-3 rounded-full bg-[#131316] text-[12.5px] text-[#F5F5F2] focus:outline-none cursor-pointer max-w-full sm:max-w-[220px] min-w-0"
              >
                <option value="all">전체 곡 · 활동기</option>
                {fancamSongOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            )}

            <SortPillGroup
              options={MEMBER_VIDEO_SORT_OPTIONS}
              value={fancamSort}
              onChange={setFancamSort}
              ariaLabel="멤버 직캠 정렬"
              testIdPrefix="member-fancam-sort"
            />
          </div>
        </div>

        {memberFancams.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
            {FANCAM_BROADCAST_FILTERS.map((bf) => (
              <button
                key={bf.id}
                type="button"
                onClick={() => setFancamShowFilter(bf.id)}
                className={`px-3 py-1 rounded-full text-[12px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  fancamShowFilter === bf.id
                    ? 'bg-white text-[#0C0C0E]'
                    : 'bg-[#131316] text-[#A4A4AE] hover:text-[#F5F5F2]'
                }`}
              >
                {bf.label}
              </button>
            ))}
          </div>
        )}

        {filteredFancams.length === 0 ? (
          <div className="py-10 text-center text-[13.5px] text-[#767680]">
            {memberFancams.length === 0
              ? '등록된 공식 직캠이 없습니다.'
              : '선택한 필터와 일치하는 직캠이 없습니다.'}
          </div>
        ) : (
          <div
            data-testid="member-fancams-grid"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-5 gap-y-7"
          >
            {filteredFancams.map((fc) => (
              <div key={`${fc.video_id}-${fc.member_id}`} className="flex flex-col">
                <VideoCard
                  item={fc}
                  groups={groups}
                  onOpenPlayer={onOpenPlayer}
                />
                {fc.fancam_type && (
                  <p className="mt-0.5 text-[11px] text-[#767680] truncate">
                    {[fc.fancam_type, resolveFancamSongTitle(fc)]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Solo Vocal / Covers / Variety / Shorts */}
      {(soloHighlightVideos.length > 0 || memberFeaturedClips.length > 0) && (
        <section data-testid="member-clips-section" className="space-y-6 pt-4 ed-hairline-t">
          {soloHighlightVideos.length > 0 && (
            <div className="space-y-4">
              <h2 className="ed-display text-[20px] sm:text-[22px] font-bold text-[#F5F5F2]">
                솔로 보컬 · 대표 출연
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-5 gap-y-7">
                {soloHighlightVideos.map((v) => (
                  <div key={`solo-${v.video_id}`} className="flex flex-col">
                    <VideoCard
                      item={v}
                      groups={groups}
                      onOpenPlayer={onOpenPlayer}
                    />
                    {v.summary_ko && (
                      <p className="mt-1 text-[11.5px] text-[#A4A4AE] line-clamp-2 break-keep">
                        {sanitizeEditorialCopy(v.summary_ko)}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {memberFeaturedClips.length > 0 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="ed-display text-[19px] sm:text-[21px] font-bold text-[#F5F5F2]">
                  출연 무대 · 예능 · 쇼츠 ({memberFeaturedClips.length})
                </h2>
                <SortPillGroup
                  options={MEMBER_VIDEO_SORT_OPTIONS}
                  value={clipsSort}
                  onChange={setClipsSort}
                  ariaLabel="멤버 출연 영상 정렬"
                  testIdPrefix="member-clips-sort"
                />
              </div>
              <div
                data-testid="member-clips-grid"
                className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-5 gap-y-7"
              >
                {visibleClips.map((item) => (
                  <VideoCard
                    key={`clip-${item.video_id}`}
                    item={item}
                    groups={groups}
                    onOpenPlayer={onOpenPlayer}
                  />
                ))}
              </div>
              {memberFeaturedClips.length > 12 && !showAllClips && (
                <div className="pt-2 flex justify-center">
                  <button
                    type="button"
                    onClick={() => setShowAllClips(true)}
                    className="min-h-[38px] px-5 rounded-full bg-[#131316] hover:bg-[#1A1A1E] text-[13px] font-medium text-[#F5F5F2] cursor-pointer"
                  >
                    전체 보기 ({memberFeaturedClips.length}편)
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Chemistry & Related Vocabulary (Clean Hairline Editorial Rows) */}
      {(memberChemistry.length > 0 || memberGlossary.length > 0) && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 pt-6 ed-hairline-t">
          {memberChemistry.length > 0 && (
            <div className="lg:col-span-6 space-y-4">
              <h2 className="ed-display text-[19px] font-bold text-[#F5F5F2]">
                멤버 조합
              </h2>
              <div className="divide-y divide-white/[0.08]">
                {memberChemistry.map((pair) => (
                  <div key={pair.pair_id} className="py-3.5 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-[15px] font-semibold text-[#F5F5F2]">
                        {pair.pair_name_ko}
                      </h3>
                      <div className="flex items-center gap-1.5">
                        {pair.member_ids.map((pid) => {
                          const targetMember = groupMeta.members.find((m) =>
                            memberMatchesRef(pid, m.member_id, m.name_ko, m.name_en)
                          );
                          const targetId = targetMember?.member_id ?? pid;
                          const isCurrent = targetId === memberId;
                          return (
                            <button
                              key={pid}
                              type="button"
                              onClick={() => onNavigateMember(targetId)}
                              className={`px-2.5 py-0.5 rounded-full text-[11.5px] font-medium cursor-pointer ${
                                isCurrent
                                  ? 'bg-[#26262C] text-[#F5F5F2]'
                                  : 'bg-[#131316] hover:bg-[#1A1A1E] text-[#A4A4AE] hover:text-white'
                              }`}
                            >
                              {targetMember?.name_ko ??
                                resolveMemberLabel(groupId, pid, [groupMeta])}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <p className="text-[13px] text-[#A4A4AE] break-keep">
                      {sanitizeEditorialCopy(pair.tagline_ko)}
                    </p>
                    {pair.highlight_video_id && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenPlayer({
                            groupId,
                            videoId: pair.highlight_video_id!,
                            previewTitle: pair.pair_name_ko,
                            autoplay: true,
                          })
                        }
                        className="inline-flex items-center gap-1 text-[12px] font-medium text-[#F5F5F2] hover:underline cursor-pointer pt-0.5"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        <span>관련 영상 보기</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {memberGlossary.length > 0 && (
            <div className="lg:col-span-6 space-y-4">
              <h2 className="ed-display text-[19px] font-bold text-[#F5F5F2]">
                관련 키워드 · 별명 기록
              </h2>
              <div className="divide-y divide-white/[0.08]">
                {memberGlossary.slice(0, 8).map((entry) => {
                  const linkedPhoto = entry.photo_id
                    ? photosById.get(entry.photo_id)
                    : undefined;
                  const photoRel = entry.photo_path || linkedPhoto?.src;

                  return (
                    <div key={entry.entry_id} className="py-3.5 flex items-start gap-4">
                      {photoRel && (
                        <button
                          type="button"
                          onClick={() => {
                            if (linkedPhoto) {
                              onOpenPhoto([linkedPhoto], 0);
                            }
                          }}
                          className="w-16 aspect-square rounded-md overflow-hidden bg-[#131316] shrink-0 cursor-pointer"
                        >
                          <img
                            src={resolveAssetUrl(photoRel)}
                            alt={entry.term_ko}
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                        </button>
                      )}
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-baseline gap-2">
                          <h3 className="text-[14.5px] font-semibold text-[#F5F5F2]">
                            {entry.term_ko}
                          </h3>
                          {entry.reading_or_alias && (
                            <span className="text-[12px] text-[#767680]">
                              {entry.reading_or_alias}
                            </span>
                          )}
                        </div>
                        <p className="text-[13px] text-[#A4A4AE] leading-relaxed break-keep">
                          {sanitizeEditorialCopy(entry.meaning_ko)}
                        </p>
                        {entry.origin_video_id && (
                          <button
                            type="button"
                            onClick={() =>
                              onOpenPlayer({
                                groupId,
                                videoId: entry.origin_video_id!,
                                initialTimestampSec: entry.origin_timestamp_sec ?? null,
                                previewTitle: entry.term_ko,
                              })
                            }
                            className="inline-flex items-center gap-1 text-[12px] font-medium text-[#F5F5F2] hover:underline cursor-pointer"
                          >
                            <Play className="w-3 h-3 fill-current" />
                            <span>관련 영상 보기</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}
    </main>
  );
}

export default MemberDetailPage;
