import { useEffect, useMemo, useState, type SyntheticEvent } from 'react';
import type { GroupId } from '../types/idol';
import { EditorialFallbackCover } from './BrandAssets';

export function deriveMaxresThumbnailUrl(videoId: string): string {
  return `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/maxresdefault.jpg`;
}

export function deriveSdThumbnailUrl(videoId: string): string {
  return `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/sddefault.jpg`;
}

export function deriveHqThumbnailUrl(videoId: string): string {
  return `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`;
}

export function extractVideoIdFromThumbnailUrl(url?: string | null): string | null {
  if (!url) return null;
  const match = url.match(/\/vi(?:_webp)?\/([^/?#]+)\/[^/?#]+(?:\?.*)?$/i);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

function isBannedMqUrl(url: string): boolean {
  return /\/mqdefault\.(jpg|webp)(\?.*)?$/i.test(url);
}

function thumbnailTierRank(url: string): number {
  if (/\/maxresdefault\.(jpg|webp)(\?.*)?$/i.test(url)) return 0;
  if (/\/sddefault\.(jpg|webp)(\?.*)?$/i.test(url)) return 1;
  if (/\/hqdefault\.(jpg|webp)(\?.*)?$/i.test(url)) return 2;
  return 0;
}

/**
 * Strict 3-tier YouTube thumbnail ladder:
 * maxresdefault -> sddefault -> hqdefault.
 */
export function buildThumbnailCandidateList(
  thumbnailUrl?: string | null,
  hqThumbnailUrl?: string | null,
  videoIdHint?: string | null
): string[] {
  const rawPrimary = thumbnailUrl?.trim() || null;
  const rawSecondary = hqThumbnailUrl?.trim() || null;
  const primary = rawPrimary && !isBannedMqUrl(rawPrimary) ? rawPrimary : null;
  const secondary = rawSecondary && !isBannedMqUrl(rawSecondary) ? rawSecondary : null;

  const videoId =
    videoIdHint?.trim() ||
    extractVideoIdFromThumbnailUrl(primary) ||
    extractVideoIdFromThumbnailUrl(secondary);

  const maxresUrl = videoId ? deriveMaxresThumbnailUrl(videoId) : null;
  const sdUrl = videoId ? deriveSdThumbnailUrl(videoId) : null;
  const hqUrl = videoId ? deriveHqThumbnailUrl(videoId) : null;

  const rawCandidates: Array<string | null | undefined> = [
    primary,
    secondary,
    maxresUrl,
    sdUrl,
    hqUrl,
  ];

  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const url of rawCandidates) {
    if (!url || isBannedMqUrl(url)) continue;
    if (seen.has(url)) continue;
    seen.add(url);
    deduped.push(url);
  }
  deduped.sort((a, b) => thumbnailTierRank(a) - thumbnailTierRank(b));
  return deduped;
}

export interface ThumbnailImageProps {
  thumbnailUrl?: string | null;
  hqThumbnailUrl?: string | null;
  videoId?: string | null;
  alt: string;
  placeholderTitle?: string;
  placeholderSubtitle?: string;
  groupId?: GroupId;
  className?: string;
  fillContainer?: boolean;
  compact?: boolean;
  eager?: boolean;
  testId?: string;
}

export function ThumbnailImage({
  thumbnailUrl,
  hqThumbnailUrl,
  videoId,
  alt,
  placeholderTitle,
  placeholderSubtitle,
  groupId,
  className = '',
  fillContainer = false,
  compact = false,
  eager = false,
  testId,
}: ThumbnailImageProps) {
  const candidates = useMemo(
    () => buildThumbnailCandidateList(thumbnailUrl, hqThumbnailUrl, videoId),
    [thumbnailUrl, hqThumbnailUrl, videoId]
  );

  const [candidateIndex, setCandidateIndex] = useState(0);
  const [imgDimensions, setImgDimensions] = useState<{ width: number; height: number } | null>(
    null
  );

  useEffect(() => {
    setCandidateIndex(0);
    setImgDimensions(null);
  }, [candidates]);

  const activeSrc = candidateIndex < candidates.length ? candidates[candidateIndex] : null;

  const advanceCandidate = () => {
    setImgDimensions(null);
    setCandidateIndex((prev) => prev + 1);
  };

  const handleLoad = (e: SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    if (img.naturalWidth > 0 && img.naturalWidth <= 120 && img.naturalHeight <= 90) {
      advanceCandidate();
      return;
    }
    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
      setImgDimensions({ width: img.naturalWidth, height: img.naturalHeight });
    }
  };

  const ratio =
    imgDimensions && imgDimensions.width > 0 && imgDimensions.height > 0
      ? imgDimensions.width / imgDimensions.height
      : null;
  const isFourByThree = ratio !== null && ratio < 1.5;

  const framingClass = fillContainer
    ? isFourByThree
      ? 'scale-[1.20] object-cover object-center'
      : 'object-cover object-center'
    : isFourByThree
      ? 'scale-[1.04] object-cover object-center'
      : 'object-cover object-center';

  const hasExplicitWidth = /(?:^|\s)(?:[a-z0-9-]+:)*w-(?!full\b)\S+/.test(className);
  const containerSizeClass = fillContainer
    ? hasExplicitWidth
      ? 'h-full'
      : 'w-full h-full'
    : hasExplicitWidth
      ? 'aspect-video'
      : 'aspect-video w-full';

  return (
    <div
      data-testid={testId}
      className={`${containerSizeClass} relative overflow-hidden bg-[#131316] ${className}`}
    >
      {activeSrc ? (
        <img
          src={activeSrc}
          alt={alt}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          onLoad={handleLoad}
          onError={advanceCandidate}
          className={`w-full h-full block transition-transform duration-300 ${framingClass}`}
        />
      ) : (
        <EditorialFallbackCover
          title={placeholderTitle ?? alt}
          subtitle={placeholderSubtitle}
          groupId={groupId}
          compact={compact}
          alt={alt}
        />
      )}
    </div>
  );
}
