import { useEffect, useMemo, useState } from 'react';
import { Download, Play } from 'lucide-react';
import type {
  ArchiveVideoItem,
  ChemistryPair,
  CrossGroupMemberLink,
  GalleryPhotoItem,
  GroupArchive,
  GroupBundle,
  GroupId,
  GroupMeta,
  GroupPhotoGallery,
  IdolVideo,
  PhotoItem,
} from '../types/idol';
import { resolveMemberLabel, sanitizeEditorialCopy } from '../lib/formatters';
import {
  buildMemberRefMatcher,
  galleryItemToPhotoItem,
  getPhotoCardFraming,
  isRealPhotograph,
  mergeGroupPhotoGallery,
  resolveShotScope,
} from '../lib/photoGalleryUtils';
import { buildWatchHttpsUrl } from '../lib/youtubeLink';
import { triggerPhotoDownload } from './PhotoLightbox';
import { ResilientPhotoImg } from './ResilientPhotoImg';
import { VideoCard } from './VideoCard';

const FALLBACK_CROSS_GROUP_LINKS: Record<string, CrossGroupMemberLink> = {
  'ive:yujin': {
    group_id: 'izone',
    member_id: 'izone_yujin',
    label_ko: 'IZ*ONE (2018–2021) 아카이브로 이동',
  },
  'ive:wonyoung': {
    group_id: 'izone',
    member_id: 'izone_wonyoung',
    label_ko: 'IZ*ONE (2018–2021) 아카이브로 이동',
  },
  'izone:izone_yujin': {
    group_id: 'ive',
    member_id: 'yujin',
    label_ko: 'IVE (2021–2026) 아카이브로 이동',
  },
  'izone:izone_wonyoung': {
    group_id: 'ive',
    member_id: 'wonyoung',
    label_ko: 'IVE (2021–2026) 아카이브로 이동',
  },
};

export function resolveCrossGroupMemberLink(
  groupId: GroupId,
  memberId: string,
  explicitLink?: CrossGroupMemberLink | null
): CrossGroupMemberLink | null {
  if (explicitLink && explicitLink.group_id && explicitLink.member_id) {
    return explicitLink;
  }
  return FALLBACK_CROSS_GROUP_LINKS[`${groupId}:${memberId.toLowerCase()}`] ?? null;
}

export interface ChemistryMatrixSectionProps {
  groupId: GroupId;
  groupMeta: GroupMeta;
  bundle: GroupBundle;
  archive: GroupArchive | null;
  photoGallery?: GroupPhotoGallery | null;
  pairs: readonly ChemistryPair[];
  groups: GroupMeta[];
  currentMemberId?: string;
  onNavigateMember: (memberId: string) => void;
  onOpenPhoto: (photos: PhotoItem[], index: number) => void;
  testId?: string;
}

/**
 * Interactive member-pair chemistry & unit explorer showing real unit two-shots
 * (shot_scope === 'unit') and co-featured videos for each chemistry pair.
 */
export function ChemistryMatrixSection({
  groupId,
  groupMeta,
  bundle,
  archive,
  photoGallery = null,
  pairs,
  groups,
  currentMemberId,
  onNavigateMember,
  onOpenPhoto,
  testId,
}: ChemistryMatrixSectionProps) {
  const [selectedPairId, setSelectedPairId] = useState<string>(() => pairs[0]?.pair_id ?? '');

  useEffect(() => {
    if (!pairs.some((p) => p.pair_id === selectedPairId)) {
      setSelectedPairId(pairs[0]?.pair_id ?? '');
    }
  }, [pairs, selectedPairId]);

  const activePair = useMemo(
    () => pairs.find((p) => p.pair_id === selectedPairId) ?? pairs[0] ?? null,
    [pairs, selectedPairId]
  );

  const memberLookup = useMemo(() => {
    const map = new Map<
      string,
      { member_id: string; name_ko: string; name_en: string; match: (ref: string) => boolean }
    >();
    for (const m of groupMeta.members) {
      const entry = {
        member_id: m.member_id,
        name_ko: m.name_ko,
        name_en: m.name_en,
        match: buildMemberRefMatcher(m),
      };
      map.set(m.member_id.toLowerCase(), entry);
      map.set(m.name_ko.trim().toLowerCase(), entry);
      map.set(m.name_en.trim().toLowerCase(), entry);
    }
    return map;
  }, [groupMeta.members]);

  const activePairMembers = useMemo(() => {
    if (!activePair) return [];
    return activePair.member_ids
      .map((raw) => memberLookup.get(raw.trim().toLowerCase()))
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [activePair, memberLookup]);

  const allRealPhotos = useMemo<GalleryPhotoItem[]>(() => {
    const sourceGallery = photoGallery ?? bundle.photosPreview ?? null;
    return mergeGroupPhotoGallery(sourceGallery, bundle.photos).filter(isRealPhotograph);
  }, [bundle.photos, bundle.photosPreview, photoGallery]);

  const pairUnitPhotos = useMemo<GalleryPhotoItem[]>(() => {
    if (activePairMembers.length < 2) return [];
    const exactUnits: GalleryPhotoItem[] = [];
    for (const ph of allRealPhotos) {
      if (resolveShotScope(ph) !== 'unit') continue;
      const matchesAll = activePairMembers.every((pm) => ph.member_ids.some(pm.match));
      if (matchesAll) {
        exactUnits.push(ph);
      }
    }
    return exactUnits.slice(0, 8);
  }, [activePairMembers, allRealPhotos]);

  const pairUnitLightboxPhotos = useMemo<PhotoItem[]>(
    () => pairUnitPhotos.map(galleryItemToPhotoItem),
    [pairUnitPhotos]
  );

  const pairVideos = useMemo<Array<IdolVideo | ArchiveVideoItem>>(() => {
    if (activePairMembers.length < 2) return [];
    const seen = new Set<string>();
    const out: Array<IdolVideo | ArchiveVideoItem> = [];

    const checkVideo = (v: IdolVideo | ArchiveVideoItem) => {
      if (!v.video_id || seen.has(v.video_id)) return;
      const featured = v.featured_members ?? [];
      const titleLower = v.title_ko.toLowerCase();
      const matchesAll = activePairMembers.every(
        (pm) =>
          featured.some(pm.match) ||
          titleLower.includes(pm.name_ko.toLowerCase()) ||
          (pm.name_en.length >= 3 && titleLower.includes(pm.name_en.toLowerCase()))
      );
      if (matchesAll) {
        seen.add(v.video_id);
        out.push(v);
      }
    };

    for (const v of bundle.catalog.videos) checkVideo(v);
    for (const it of archive?.items ?? []) checkVideo(it);

    return out
      .sort((a, b) => (b.view_count ?? 0) - (a.view_count ?? 0))
      .slice(0, 4);
  }, [activePairMembers, archive?.items, bundle.catalog.videos]);

  if (pairs.length === 0 || !activePair) return null;

  return (
    <section
      data-testid={testId ?? `members-chemistry-${groupId}`}
      className="space-y-5 pt-8 ed-hairline-t min-w-0"
    >
      <div className="space-y-1">
        <h2 className="ed-display text-[20px] font-bold text-[#F5F5F2]">
          멤버 조합 · 유닛 케미
        </h2>
        <p className="text-[13px] text-[#767680]">
          조합을 선택하면 유닛 실사 포토와 함께 출연한 영상을 바로 확인할 수 있습니다
        </p>
      </div>

      {/* Interactive Pair Selector Pills */}
      <div
        role="tablist"
        aria-label="멤버 조합 선택"
        className="flex items-center gap-1.5 overflow-x-auto sm:flex-wrap no-scrollbar pb-1 max-w-full"
      >
        {pairs.map((pair) => {
          const isActive = pair.pair_id === activePair.pair_id;
          return (
            <button
              key={pair.pair_id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setSelectedPairId(pair.pair_id)}
              data-testid={`chemistry-pair-btn-${pair.pair_id}`}
              className={`px-3.5 py-1.5 rounded-full text-[12.5px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                isActive
                  ? 'bg-white text-[#0C0C0E]'
                  : 'bg-[#131316] text-[#A4A4AE] hover:text-[#F5F5F2] hover:bg-[#1A1A1E]'
              }`}
            >
              {pair.pair_name_ko}
            </button>
          );
        })}
      </div>

      {/* Active Chemistry Pair Detail Panel */}
      <div
        data-testid={`chemistry-pair-panel-${activePair.pair_id}`}
        className="rounded-2xl bg-[#131316] p-5 sm:p-6 space-y-6 min-w-0"
      >
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
          <div className="space-y-2 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-[18px] font-bold text-[#F5F5F2]">
                {activePair.pair_name_ko}
              </h3>
              <div className="flex flex-wrap items-center gap-1.5">
                {activePair.member_ids.map((mid) => {
                  const target = memberLookup.get(mid.trim().toLowerCase());
                  const targetId = target?.member_id ?? mid;
                  const isCurrent = currentMemberId === targetId;
                  return (
                    <button
                      key={mid}
                      type="button"
                      onClick={() => onNavigateMember(targetId)}
                      className={`px-2.5 py-0.5 rounded-full text-[11.5px] font-medium transition-colors cursor-pointer ${
                        isCurrent
                          ? 'bg-[#26262C] text-[#F5F5F2]'
                          : 'bg-[#1A1A1E] hover:bg-[#26262C] text-[#A4A4AE] hover:text-[#F5F5F2]'
                      }`}
                    >
                      {target?.name_ko ?? resolveMemberLabel(groupId, mid, [groupMeta])}
                    </button>
                  );
                })}
              </div>
            </div>
            <p className="text-[14px] text-[#F5F5F2]/90 break-keep">
              {sanitizeEditorialCopy(activePair.tagline_ko)}
            </p>
            {activePair.description_ko && (
              <p className="text-[13px] text-[#A4A4AE] leading-relaxed break-keep max-w-[780px]">
                {sanitizeEditorialCopy(activePair.description_ko)}
              </p>
            )}
          </div>

          {activePair.highlight_video_id && (
            <a
              href={buildWatchHttpsUrl(activePair.highlight_video_id)}
              target="_blank"
              rel="noopener noreferrer"
              className="self-start min-h-[38px] px-4 rounded-full bg-white hover:bg-white/90 text-[#0C0C0E] text-[12.5px] font-semibold inline-flex items-center gap-1.5 transition-colors shrink-0"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>대표 영상 YouTube 재생</span>
            </a>
          )}
        </div>

        {/* Real Unit Photos (shot_scope === 'unit') */}
        {pairUnitPhotos.length > 0 && (
          <div data-testid="chemistry-unit-photos" className="space-y-3">
            <h4 className="text-[12.5px] font-semibold text-[#767680] uppercase tracking-wider">
              유닛 실사 포토 ({pairUnitPhotos.length})
            </h4>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 items-start">
              {pairUnitPhotos.map((item, idx) => {
                const photoItem = pairUnitLightboxPhotos[idx];
                const { aspectClass, objectPosClass } = getPhotoCardFraming(item);
                return (
                  <article key={item.id} className="group flex flex-col min-w-0">
                    <div
                      className={`relative ${aspectClass} rounded-lg overflow-hidden bg-[#0C0C0E]`}
                    >
                      <button
                        type="button"
                        onClick={() => onOpenPhoto(pairUnitLightboxPhotos, idx)}
                        aria-label={`${item.title_ko} 크게 보기`}
                        className="block w-full h-full cursor-pointer focus:outline-none"
                      >
                        <ResilientPhotoImg
                          primaryUrl={item.thumb_url}
                          secondaryUrl={item.full_url}
                          alt={item.title_ko}
                          groupId={groupId}
                          className={`w-full h-full group-hover:scale-[1.03] transition-transform duration-300 ${objectPosClass}`}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void triggerPhotoDownload(photoItem);
                        }}
                        aria-label={`${item.title_ko} 고화질 다운로드`}
                        className="absolute bottom-2 right-2 w-7 h-7 rounded-full bg-black/75 hover:bg-white text-white hover:text-[#0C0C0E] inline-flex items-center justify-center opacity-90 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-all cursor-pointer"
                      >
                        <Download className="w-3 h-3" />
                      </button>
                    </div>
                    <p className="mt-1.5 text-[12px] text-[#A4A4AE] truncate">
                      {item.title_ko}
                    </p>
                  </article>
                );
              })}
            </div>
          </div>
        )}

        {/* Co-Featured Videos & Shorts */}
        {pairVideos.length > 0 && (
          <div data-testid="chemistry-duo-videos" className="space-y-3 pt-2 ed-hairline-t">
            <h4 className="text-[12.5px] font-semibold text-[#767680] uppercase tracking-wider">
              함께 출연한 영상 ({pairVideos.length})
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {pairVideos.map((v) => (
                <VideoCard key={`chem-v-${v.video_id}`} item={v} groups={groups} />
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

export default ChemistryMatrixSection;
