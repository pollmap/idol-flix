import { useEffect, useMemo, useState } from 'react';
import type {
  ConceptSet,
  GroupId,
  MemberDetailProfile,
  MemberProfile,
} from '../types/idol';
import {
  resolveAssetUrl,
  resolveConceptMemberPortraitPath,
  resolveMemberPortraitUrl,
  type ResolvedVisualStill,
} from '../lib/visualResolver';

export interface MemberPortraitImgProps {
  groupId: GroupId;
  member: Pick<
    MemberProfile | MemberDetailProfile,
    'member_id' | 'name_ko' | 'birth_year' | 'portrait_path'
  >;
  activeConceptSet?: ConceptSet | null;
  fallbackStill?: ResolvedVisualStill | null;
  className?: string;
  alt?: string;
}

/**
 * Renders a member's high-res 4:5 portrait photo with zero borders or colored stripes.
 * Supports unified same-concept portrait switching with graceful fallback to member.portrait_path,
 * verified video still, or typographic monogram — never an emoji.
 */
export function MemberPortraitImg({
  groupId,
  member,
  activeConceptSet = null,
  fallbackStill = null,
  className = 'w-full h-full object-cover object-top',
  alt,
}: MemberPortraitImgProps) {
  const candidates = useMemo(() => {
    const out: string[] = [];
    const seen = new Set<string>();
    const push = (url?: string | null) => {
      if (!url || seen.has(url)) return;
      seen.add(url);
      out.push(url);
    };

    const conceptRel = resolveConceptMemberPortraitPath(
      member.member_id,
      activeConceptSet
    );
    if (conceptRel) {
      push(resolveAssetUrl(conceptRel));
    }
    push(resolveMemberPortraitUrl(groupId, member, null));
    if (fallbackStill?.thumbnailUrl) {
      push(fallbackStill.thumbnailUrl);
    }
    if (fallbackStill?.hqThumbnailUrl) {
      push(fallbackStill.hqThumbnailUrl);
    }
    return out;
  }, [activeConceptSet, fallbackStill, groupId, member]);

  const [candidateIndex, setCandidateIndex] = useState(0);

  useEffect(() => {
    setCandidateIndex(0);
  }, [candidates]);

  const src = candidateIndex < candidates.length ? candidates[candidateIndex] : null;

  if (!src) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-[#131316] text-[#F5F5F2] select-none">
        <span className="text-[18px] font-semibold tracking-tight">{member.name_ko}</span>
        <span className="text-[11px] text-[#767680] tabular-nums mt-0.5">{member.birth_year}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt ?? `${member.name_ko} 프로필`}
      loading="lazy"
      decoding="async"
      onError={() => setCandidateIndex((prev) => prev + 1)}
      className={className}
    />
  );
}

export interface MemberMiniAvatarProps {
  groupId: GroupId;
  member: Pick<MemberProfile | MemberDetailProfile, 'member_id' | 'name_ko' | 'portrait_path'>;
  activeConceptSet?: ConceptSet | null;
  size?: number;
  className?: string;
}

export function MemberMiniAvatar({
  groupId,
  member,
  activeConceptSet = null,
  size = 24,
  className = '',
}: MemberMiniAvatarProps) {
  const candidates = useMemo(() => {
    const out: string[] = [];
    const seen = new Set<string>();
    const push = (url?: string | null) => {
      if (!url || seen.has(url)) return;
      seen.add(url);
      out.push(url);
    };
    const conceptRel = resolveConceptMemberPortraitPath(
      member.member_id,
      activeConceptSet
    );
    if (conceptRel) {
      push(resolveAssetUrl(conceptRel));
    }
    push(resolveMemberPortraitUrl(groupId, member, null));
    return out;
  }, [activeConceptSet, groupId, member]);

  const [candidateIndex, setCandidateIndex] = useState(0);

  useEffect(() => {
    setCandidateIndex(0);
  }, [candidates]);

  const src = candidateIndex < candidates.length ? candidates[candidateIndex] : null;

  if (!src) {
    return (
      <span
        aria-hidden="true"
        style={{ width: size, height: size }}
        className={`inline-flex items-center justify-center rounded-full bg-[#1A1A1E] text-[10px] font-semibold text-[#F5F5F2] shrink-0 ${className}`}
      >
        {member.name_ko.slice(0, 1)}
      </span>
    );
  }

  return (
    <img
      src={src}
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      onError={() => setCandidateIndex((prev) => prev + 1)}
      style={{ width: size, height: size }}
      className={`rounded-full object-cover object-top shrink-0 bg-[#1A1A1E] ${className}`}
    />
  );
}
