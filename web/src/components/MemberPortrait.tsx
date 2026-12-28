import { useEffect, useState } from 'react';
import type { GroupId, MemberProfile } from '../types/idol';
import {
  resolveMemberPortraitUrl,
  type ResolvedVisualStill,
} from '../lib/visualResolver';

export interface MemberPortraitImgProps {
  groupId: GroupId;
  member: MemberProfile;
  fallbackStill?: ResolvedVisualStill | null;
  className?: string;
  alt?: string;
}

/**
 * Renders a member's real bundled 4:5 profile portrait photo (object-cover object-top).
 * Falls back cleanly to a verified solo video still or typographic monogram on load error — NEVER an emoji.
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
      <div
        className="w-full h-full flex flex-col items-center justify-center bg-[#141418] text-[#F5F2EB] select-none"
        style={{
          backgroundImage: `radial-gradient(circle at 50% 30%, ${member.representative_color || '#E50914'}28 0%, #111114 72%)`,
        }}
      >
        <span className="text-[20px] font-black tracking-tight">{member.name_ko}</span>
        <span className="text-[11px] text-[#8E8E98] tabular-nums mt-0.5">{member.birth_year}</span>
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
      <div className="w-full h-full flex items-center justify-center bg-[#141418] text-[18px] font-black text-[#F5F2EB]">
        {member.name_ko}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt ?? `${member.name_ko} 프로필 사진`}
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
  member: MemberProfile;
  size?: number;
  className?: string;
}

/**
 * Circular real-photo mini avatar for filter pills, age-line lists, and member chips (ZERO emojis).
 */
export function MemberMiniAvatar({
  groupId,
  member,
  size = 20,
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
        style={{
          width: size,
          height: size,
          backgroundColor: `${member.representative_color || '#666670'}33`,
          borderColor: member.representative_color || '#666670',
        }}
        className={`inline-flex items-center justify-center rounded-full border text-[10px] font-black text-white shrink-0 ${className}`}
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
      className={`rounded-full object-cover object-top shrink-0 bg-[#1A1A1E] ring-1 ring-white/15 ${className}`}
    />
  );
}
