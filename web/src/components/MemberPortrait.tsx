import { useEffect, useState } from 'react';
import type { GroupId, MemberDetailProfile, MemberProfile } from '../types/idol';
import {
  resolveMemberPortraitUrl,
  type ResolvedVisualStill,
} from '../lib/visualResolver';

export interface MemberPortraitImgProps {
  groupId: GroupId;
  member: Pick<
    MemberProfile | MemberDetailProfile,
    'member_id' | 'name_ko' | 'birth_year' | 'portrait_path'
  >;
  fallbackStill?: ResolvedVisualStill | null;
  className?: string;
  alt?: string;
}

/**
 * Renders a member's high-res 4:5 portrait photo with zero borders or colored stripes.
 * Falls back cleanly to a verified video still or typographic monogram — never an emoji.
 */
export function MemberPortraitImg({
  groupId,
  member,
  fallbackStill = null,
  className = 'w-full h-full object-cover object-top',
  alt,
}: MemberPortraitImgProps) {
  const primarySrc = resolveMemberPortraitUrl(groupId, member);
  const [stage, setStage] = useState<'portrait' | 'still' | 'still_hq' | 'monogram'>('portrait');

  useEffect(() => {
    setStage('portrait');
  }, [primarySrc]);

  if (stage === 'monogram') {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-[#131316] text-[#F5F5F2] select-none">
        <span className="text-[18px] font-semibold tracking-tight">{member.name_ko}</span>
        <span className="text-[11px] text-[#767680] tabular-nums mt-0.5">{member.birth_year}</span>
      </div>
    );
  }

  const src =
    stage === 'portrait'
      ? primarySrc
      : stage === 'still' && fallbackStill
        ? fallbackStill.thumbnailUrl
        : fallbackStill?.hqThumbnailUrl ?? '';

  if (!src) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-[#131316] text-[16px] font-semibold text-[#F5F5F2]">
        {member.name_ko}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt ?? `${member.name_ko} 프로필`}
      loading="lazy"
      decoding="async"
      onError={() => {
        if (stage === 'portrait') {
          setStage(fallbackStill ? 'still' : 'monogram');
        } else if (stage === 'still') {
          setStage(fallbackStill?.hqThumbnailUrl ? 'still_hq' : 'monogram');
        } else {
          setStage('monogram');
        }
      }}
      className={className}
    />
  );
}

export interface MemberMiniAvatarProps {
  groupId: GroupId;
  member: Pick<MemberProfile | MemberDetailProfile, 'member_id' | 'name_ko' | 'portrait_path'>;
  size?: number;
  className?: string;
}

export function MemberMiniAvatar({
  groupId,
  member,
  size = 24,
  className = '',
}: MemberMiniAvatarProps) {
  const src = resolveMemberPortraitUrl(groupId, member);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (failed) {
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
      onError={() => setFailed(true)}
      style={{ width: size, height: size }}
      className={`rounded-full object-cover object-top shrink-0 bg-[#1A1A1E] ${className}`}
    />
  );
}
