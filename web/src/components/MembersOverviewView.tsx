import { useMemo, useState } from 'react';
import { ArrowRight, ArrowUpRight, Heart } from 'lucide-react';
import type {
  ConceptSet,
  GroupArchive,
  GroupBundle,
  GroupId,
  GroupMeta,
  GroupPhotoGallery,
  PhotoItem,
} from '../types/idol';
import { formatDateDot, sanitizeEditorialCopy } from '../lib/formatters';
import { resolveActiveConceptSet } from '../lib/visualResolver';
import { isRealPhotograph, mergeGroupPhotoGallery } from '../lib/photoGalleryUtils';
import { ChemistryMatrixSection, resolveCrossGroupMemberLink } from './ChemistryMatrixSection';
import { ConceptSetSwitcher } from './ConceptSetSwitcher';
import { MemberPortraitImg } from './MemberPortrait';

export interface MembersOverviewViewProps {
  groupId: GroupId;
  groupMeta: GroupMeta;
  bundle: GroupBundle;
  archive?: GroupArchive | null;
  groups?: GroupMeta[];
  photoGallery?: GroupPhotoGallery | null;
  activeConceptSet?: ConceptSet | null;
  onSelectConceptSet?: (setId: string) => void;
  isBias: (groupId: GroupId, memberId: string) => boolean;
  onToggleBias: (groupId: GroupId, memberId: string) => void;
  onNavigateMember: (memberId: string) => void;
  onNavigateCrossGroupMember?: (groupId: GroupId, memberId: string) => void;
  onOpenPhoto?: (photos: PhotoItem[], index: number) => void;
}

export function MembersOverviewView({
  groupId,
  groupMeta,
  bundle,
  archive = null,
  groups,
  photoGallery = null,
  activeConceptSet = null,
  onSelectConceptSet,
  isBias,
  onToggleBias,
  onNavigateMember,
  onNavigateCrossGroupMember,
  onOpenPhoto,
}: MembersOverviewViewProps) {
  const [localConceptSetId, setLocalConceptSetId] = useState<string | null>(null);
  const resolvedConceptSet = useMemo(
    () =>
      activeConceptSet ??
      resolveActiveConceptSet(bundle.conceptSets, localConceptSetId),
    [activeConceptSet, bundle.conceptSets, localConceptSetId]
  );
  const handleSelectSet = onSelectConceptSet ?? setLocalConceptSetId;

  const detailById = useMemo(
    () => new Map(bundle.members.map((m) => [m.member_id, m])),
    [bundle.members]
  );

  const mergedGalleryItems = useMemo(
    () => mergeGroupPhotoGallery(photoGallery ?? bundle.photosPreview ?? null, bundle.photos),
    [bundle.photos, bundle.photosPreview, photoGallery]
  );

  const memberCounts = useMemo(() => {
    const fancamMap = new Map<string, number>();
    const photoMap = new Map<string, number>();
    const refToId = new Map<string, string>();
    for (const m of groupMeta.members) {
      fancamMap.set(m.member_id, 0);
      photoMap.set(m.member_id, 0);
      refToId.set(m.member_id.toLowerCase(), m.member_id);
      refToId.set(m.name_ko.trim().toLowerCase(), m.member_id);
      refToId.set(m.name_en.trim().toLowerCase(), m.member_id);
    }
    for (const fc of bundle.fancams.items) {
      const canonical = refToId.get((fc.member_id ?? '').trim().toLowerCase());
      if (canonical && fancamMap.has(canonical)) {
        fancamMap.set(canonical, (fancamMap.get(canonical) ?? 0) + 1);
      }
    }
    for (const ph of mergedGalleryItems) {
      if (!isRealPhotograph(ph)) continue;
      const countedForPhoto = new Set<string>();
      for (const ref of ph.member_ids) {
        const canonical = refToId.get(ref.trim().toLowerCase());
        if (canonical && photoMap.has(canonical) && !countedForPhoto.has(canonical)) {
          countedForPhoto.add(canonical);
          photoMap.set(canonical, (photoMap.get(canonical) ?? 0) + 1);
        }
      }
    }
    return { fancamMap, photoMap };
  }, [bundle.fancams.items, groupMeta.members, mergedGalleryItems]);

  const memberGridClass =
    groupMeta.members.length === 5
      ? 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-x-5 gap-y-8'
      : groupMeta.members.length === 6
        ? 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-x-4 gap-y-8'
        : 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-5 gap-y-8';

  return (
    <div
      data-testid={`members-view-${groupId}`}
      className="max-w-[1320px] mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-12"
    >
      {/* Editorial Member Directory */}
      <section className="space-y-5 min-w-0">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <div>
            <h1 className="ed-display text-[22px] sm:text-[26px] font-bold text-[#F5F5F2]">
              {groupMeta.title_ko} 멤버
            </h1>
            <p className="text-[13px] text-[#767680] mt-0.5 tabular-nums">
              {groupMeta.members.length}명 · 프로필, 고화질 포토, 직캠, 활동 이력
            </p>
          </div>
        </div>

        <ConceptSetSwitcher
          groupId={groupId}
          conceptSets={bundle.conceptSets}
          activeSet={resolvedConceptSet}
          onSelectSet={handleSelectSet}
        />

        <div className={memberGridClass}>
          {groupMeta.members.map((member) => {
            const detail = detailById.get(member.member_id);
            const pinned = isBias(groupId, member.member_id);
            const computedFancamCount = memberCounts.fancamMap.get(member.member_id) ?? 0;
            const fancamCount =
              bundle.fancams.items.length > 0
                ? computedFancamCount
                : (detail?.fancam_count ?? member.fancam_count ?? computedFancamCount);
            const computedPhotoCount = memberCounts.photoMap.get(member.member_id) ?? 0;
            const photoCount = photoGallery
              ? computedPhotoCount
              : Math.max(
                  computedPhotoCount,
                  detail?.real_photo_count ?? member.real_photo_count ?? 0
                );
            const crossLink = resolveCrossGroupMemberLink(
              groupId,
              member.member_id,
              detail?.cross_group_link ?? member.cross_group_link
            );
            const birthDisplay = detail?.birth_date
              ? formatDateDot(detail.birth_date)
              : String(member.birth_year);
            const quickTags = [
              member.position_ko,
              detail?.mbti ? `MBTI ${detail.mbti}` : '',
            ].filter(Boolean);

            return (
              <article
                key={member.member_id}
                data-testid={`member-overview-card-${groupId}-${member.member_id}`}
                className="group flex flex-col"
              >
                <div className="relative aspect-[4/5] rounded-lg overflow-hidden bg-[#131316]">
                  <button
                    type="button"
                    onClick={() => onNavigateMember(member.member_id)}
                    aria-label={`${member.name_ko} 상세 페이지 열기`}
                    className="block w-full h-full cursor-pointer focus:outline-none"
                  >
                    <MemberPortraitImg
                      groupId={groupId}
                      member={detail ?? member}
                      activeConceptSet={resolvedConceptSet}
                      className="w-full h-full object-cover object-top group-hover:scale-[1.03] transition-transform duration-300"
                    />
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleBias(groupId, member.member_id);
                    }}
                    aria-pressed={pinned}
                    aria-label={pinned ? `${member.name_ko} 최애 해제` : `${member.name_ko} 최애 지정`}
                    data-testid={`member-bias-toggle-${groupId}-${member.member_id}`}
                    className={`absolute top-2.5 right-2.5 h-8 px-2.5 rounded-full backdrop-blur-md inline-flex items-center gap-1 text-[11.5px] font-medium transition-colors cursor-pointer ${
                      pinned
                        ? 'bg-white text-[#0C0C0E]'
                        : 'bg-black/65 hover:bg-black/85 text-[#F5F5F2]'
                    }`}
                  >
                    <Heart className={`w-3.5 h-3.5 ${pinned ? 'fill-current' : ''}`} />
                    <span>{pinned ? '내 최애' : '최애'}</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => onNavigateMember(member.member_id)}
                  className="mt-3 text-left cursor-pointer space-y-1.5 flex-1 flex flex-col justify-between"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                      <span className="text-[15.5px] sm:text-[16px] font-bold text-[#F5F5F2] group-hover:text-white shrink-0 whitespace-nowrap">
                        {member.name_ko}
                      </span>
                      <span className="text-[11px] text-[#767680] tabular-nums shrink-0">
                        {birthDisplay}
                      </span>
                    </div>

                    {member.name_en && (
                      <p className="text-[11.5px] text-[#767680] truncate">
                        {member.name_en}
                      </p>
                    )}

                    {quickTags.length > 0 && (
                      <p className="text-[12px] text-[#A4A4AE] truncate">
                        {quickTags.join(' · ')}
                      </p>
                    )}

                    <p className="text-[12.5px] text-[#767680] line-clamp-2 leading-relaxed break-keep">
                      {sanitizeEditorialCopy(
                        detail?.signature_hook_ko || member.signature_hook_ko
                      )}
                    </p>
                  </div>

                  <div className="pt-2 flex items-center justify-between gap-2 text-[11.5px] text-[#A4A4AE] tabular-nums">
                    <span>
                      직캠 {fancamCount.toLocaleString()}편 · 포토 {photoCount.toLocaleString()}장
                    </span>
                    <span className="inline-flex items-center gap-0.5 text-[#F5F5F2] font-medium shrink-0">
                      <span>더 보기</span>
                      <ArrowRight className="w-3 h-3" />
                    </span>
                  </div>
                </button>

                {crossLink && onNavigateCrossGroupMember && (
                  <button
                    type="button"
                    onClick={() =>
                      onNavigateCrossGroupMember(crossLink.group_id, crossLink.member_id)
                    }
                    data-testid={`member-cross-link-${groupId}-${member.member_id}`}
                    className="mt-2 self-start inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#131316] hover:bg-[#1A1A1E] text-[11px] font-medium text-[#A4A4AE] hover:text-[#F5F5F2] transition-colors cursor-pointer"
                  >
                    <span>
                      {crossLink.group_id === 'izone' ? 'IZ*ONE 아카이브' : 'IVE 아카이브'}
                    </span>
                    <ArrowUpRight className="w-3 h-3" />
                  </button>
                )}
              </article>
            );
          })}
        </div>
      </section>

      {/* Interactive Chemistry & Unit Matrix */}
      {bundle.roadmap.chemistry_pairs.length > 0 && (
        <ChemistryMatrixSection
          groupId={groupId}
          groupMeta={groupMeta}
          bundle={bundle}
          archive={archive}
          photoGallery={photoGallery}
          pairs={bundle.roadmap.chemistry_pairs}
          groups={groups ?? [groupMeta]}
          onNavigateMember={onNavigateMember}
          onOpenPhoto={onOpenPhoto ?? (() => {})}
          testId={`members-chemistry-${groupId}`}
        />
      )}
    </div>
  );
}

export default MembersOverviewView;
