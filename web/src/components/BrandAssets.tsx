import { useState } from 'react';
import type { GroupId } from '../types/idol';
import { GROUP_FALLBACK_META } from '../lib/formatters';
import { resolveAssetUrl } from '../lib/visualResolver';

export const GROUP_LOGO_PATHS: Record<GroupId, string> = {
  kiiikiii: 'brand/kiiikiii.png',
  illit: 'brand/illit.png',
  ive: 'brand/ive.png',
  izone: 'brand/izone.png',
};

export function resolveBrandAssetUrl(relativePath: string): string {
  return resolveAssetUrl(relativePath);
}

export interface BrandWordmarkProps {
  className?: string;
}

export function BrandWordmark({ className = '' }: BrandWordmarkProps) {
  return (
    <span
      className={`inline-flex items-baseline gap-1.5 text-[14px] sm:text-[15.5px] font-bold tracking-[-0.03em] text-[#F5F5F2] select-none whitespace-nowrap ${className}`}
    >
      <span>IDOL ARCHIVE</span>
    </span>
  );
}

export interface GroupLogoImgProps {
  groupId: GroupId;
  height?: number;
  className?: string;
  alt?: string;
}

export function GroupLogoImg({
  groupId,
  height = 28,
  className = '',
  alt,
}: GroupLogoImgProps) {
  const [failed, setFailed] = useState(false);
  const src = resolveBrandAssetUrl(GROUP_LOGO_PATHS[groupId] ?? `brand/${groupId}.png`);
  const meta = GROUP_FALLBACK_META[groupId];

  if (failed) {
    return (
      <span
        className={`inline-block font-bold tracking-[-0.03em] text-[#F5F5F2] select-none ${className}`}
        style={{ fontSize: `${Math.max(16, Math.round(height * 0.72))}px` }}
      >
        {meta?.titleEn ?? groupId}
      </span>
    );
  }

  return (
    <img
      src={src}
      alt={alt ?? `${meta?.titleKo ?? groupId} 워드마크`}
      height={height}
      decoding="async"
      onError={() => setFailed(true)}
      className={`object-contain select-none shrink-0 block ${className}`}
      style={{ maxHeight: `${height}px`, width: 'auto' }}
    />
  );
}

export interface EditorialFallbackCoverProps {
  title: string;
  subtitle?: string;
  groupId?: GroupId;
  compact?: boolean;
  alt?: string;
  className?: string;
}

export function EditorialFallbackCover({
  title,
  subtitle,
  groupId = 'kiiikiii',
  compact = false,
  alt,
  className = '',
}: EditorialFallbackCoverProps) {
  const groupMeta = GROUP_FALLBACK_META[groupId];

  return (
    <div
      role="img"
      aria-label={alt ?? title}
      className={`w-full h-full bg-[#131316] text-[#F5F5F2] relative flex flex-col justify-between select-none overflow-hidden ${
        compact ? 'p-2' : 'p-4'
      } ${className}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-medium tracking-wider uppercase text-[#767680]">
          {groupMeta?.titleEn ?? groupId}
        </span>
      </div>
      <div className="min-w-0">
        <p
          className={`font-semibold text-[#F5F5F2] leading-snug line-clamp-2 break-keep ${
            compact ? 'text-[11px]' : 'text-[13px]'
          }`}
        >
          {title}
        </p>
        {!compact && subtitle && (
          <p className="text-[11px] text-[#767680] mt-1 truncate tabular-nums">{subtitle}</p>
        )}
      </div>
    </div>
  );
}
