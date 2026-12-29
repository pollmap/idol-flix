import { useMemo, useState } from 'react';
import { ArrowRight, Heart, Play } from 'lucide-react';
import type {
  ConceptSet,
  GroupBundle,
  GroupId,
  GroupMeta,
  GroupPhotoGallery,
} from '../types/idol';
import { formatDateDot, resolveMemberLabel, sanitizeEditorialCopy } from '../lib/formatters';
import { resolveActiveConceptSet } from '../lib/visualResolver';
import { mergeGroupPhotoGallery } from '../lib/photoGalleryUtils';
import { ConceptSetSwitcher } from './ConceptSetSwitcher';
import { MemberPortraitImg } from './MemberPortrait';
import type { PlayerTarget } from './VideoCard';

export interface MembersOverviewViewProps {
  groupId: GroupId;
  groupMeta: GroupMeta;
  bundle: GroupBundle;
  photoGallery?: GroupPhotoGallery | null;
  activeConceptSet?: ConceptSet | null;
  onSelectConceptSet?: (setId: string) => void;
  isBias: (groupId: GroupId, memberId: string) => boolean;
  onToggleBias: (groupId: GroupId, memberId: string) => void;
  onNavigateMember: (memberId: string) => void;
  onOpenPlayer: (target: PlayerTarget) => void;
}

export function MembersOverviewView({
  groupId,
  groupMeta,
  bundle,
  photoGallery = null,
  activeConceptSet = null,
  onSelectConceptSet,
  isBias,
  onToggleBias,
  onNavigateMember,
  onOpenPlayer,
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
    () => mergeGroupPhotoGallery(photoGallery, bundle.photos),
    [bundle.photos, photoGallery]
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
            const fancamCount = memberCounts.fancamMap.get(member.member_id) ?? 0;
            const photoCount = memberCounts.photoMap.get(member.member_id) ?? 0;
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
              </article>
            );
          })}
        </div>
      </section>

      {/* Chemistry Pair Editorial Strips */}
      {bundle.roadmap.chemistry_pairs.length > 0 && (
        <section
          data-testid={`members-chemistry-${groupId}`}
          className="space-y-5 pt-8 ed-hairline-t"
        >
          <div>
            <h2 className="ed-display text-[20px] font-bold text-[#F5F5F2]">
              멤버 조합
            </h2>
            <p className="text-[13px] text-[#767680] mt-0.5">
              멤버 간 유닛 · 케미스트리 조합
            </p>
          </div>

          <div className="divide-y divide-white/[0.08]">
            {bundle.roadmap.chemistry_pairs.map((pair) => (
              <article
                key={pair.pair_id}
                className="py-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-[15.5px] font-semibold text-[#F5F5F2]">
                      {pair.pair_name_ko}
                    </h3>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {pair.member_ids.map((mid) => {
                        const midLower = mid.trim().toLowerCase();
                        const targetMember = groupMeta.members.find(
                          (m) =>
                            m.member_id.toLowerCase() === midLower ||
                            m.name_ko.trim().toLowerCase() === midLower ||
                            m.name_en.trim().toLowerCase() === midLower
                        );
                        const targetId = targetMember?.member_id ?? mid;
                        return (
                          <button
                            key={mid}
                            type="button"
                            onClick={() => onNavigateMember(targetId)}
                            className="px-2.5 py-0.5 rounded-full bg-[#131316] hover:bg-[#1A1A1E] text-[11.5px] font-medium text-[#A4A4AE] hover:text-[#F5F5F2] transition-colors cursor-pointer"
                          >
                            {targetMember?.name_ko ??
                              resolveMemberLabel(groupId, mid, [groupMeta])}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <p className="text-[13.5px] text-[#F5F5F2]/90 break-keep">
                    {sanitizeEditorialCopy(pair.tagline_ko)}
                  </p>
                  {pair.description_ko && (
                    <p className="text-[13px] text-[#767680] leading-relaxed break-keep max-w-[780px]">
                      {sanitizeEditorialCopy(pair.description_ko)}
                    </p>
                  )}
                </div>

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
                    className="self-start md:self-center min-h-[36px] px-4 rounded-full bg-[#131316] hover:bg-[#1A1A1E] text-[12.5px] font-medium text-[#F5F5F2] inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                  >
                    <Play className="w-3 h-3 fill-current" />
                    <span>관련 영상 보기</span>
                  </button>
                )}
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

export default MembersOverviewView;
