import { useEffect, useMemo, useState, type SyntheticEvent } from 'react';
import type { GroupId } from '../types/idol';
import { buildResilientPhotoCandidates } from '../lib/visualResolver';
import { EditorialFallbackCover } from './BrandAssets';

export interface ResilientPhotoImgProps {
  primaryUrl?: string | null;
  secondaryUrl?: string | null;
  alt: string;
  groupId: GroupId;
  className?: string;
  eager?: boolean;
  compactFallback?: boolean;
  onResolvedLoad?: (info: { url: string; width: number; height: number }) => void;
}

/**
 * Renders gallery & lightbox images with automatic YouTube maxres -> sd -> hq fallback
 * (including detection of YouTube's 120x90 grey placeholder) and clean editorial fallback.
 */
export function ResilientPhotoImg({
  primaryUrl,
  secondaryUrl,
  alt,
  groupId,
  className = 'w-full h-full object-cover object-top',
  eager = false,
  compactFallback = false,
  onResolvedLoad,
}: ResilientPhotoImgProps) {
  const candidates = useMemo(
    () => buildResilientPhotoCandidates(primaryUrl, secondaryUrl),
    [primaryUrl, secondaryUrl]
  );

  const [candidateIndex, setCandidateIndex] = useState(0);

  useEffect(() => {
    setCandidateIndex(0);
  }, [candidates]);

  const activeSrc = candidateIndex < candidates.length ? candidates[candidateIndex] : null;

  const advance = () => {
    setCandidateIndex((prev) => prev + 1);
  };

  const handleLoad = (e: SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    if (
      activeSrc &&
      /i\.ytimg\.com\/vi/i.test(activeSrc) &&
      img.naturalWidth > 0 &&
      img.naturalWidth <= 120 &&
      img.naturalHeight <= 90
    ) {
      advance();
      return;
    }
    if (activeSrc && onResolvedLoad) {
      onResolvedLoad({
        url: activeSrc,
        width: img.naturalWidth || 0,
        height: img.naturalHeight || 0,
      });
    }
  };

  if (!activeSrc) {
    return (
      <EditorialFallbackCover
        title={alt}
        groupId={groupId}
        compact={compactFallback}
        alt={alt}
      />
    );
  }

  return (
    <img
      src={activeSrc}
      alt={alt}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      onLoad={handleLoad}
      onError={advance}
      className={className}
    />
  );
}

export default ResilientPhotoImg;
