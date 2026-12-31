import { useCallback, useEffect, useRef, useState, type TouchEvent } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { GroupId, GroupMeta, PhotoItem } from '../types/idol';
import {
  PHOTO_TYPE_LABELS,
  SHOT_SCOPE_LABELS,
  resolveGroupShortTitle,
  resolveMemberLabels,
} from '../lib/formatters';
import { isExternalAssetUrl, resolveAssetUrl } from '../lib/visualResolver';
import {
  resolvePhotoType,
  resolveShotScope,
  sanitizeDownloadFilename,
} from '../lib/photoGalleryUtils';
import { ResilientPhotoImg } from './ResilientPhotoImg';

export interface PhotoLightboxProps {
  photos: PhotoItem[];
  activeIndex: number | null;
  groups: GroupMeta[];
  onClose: () => void;
  onChangeIndex: (index: number) => void;
  onNavigateMember?: (groupId: GroupId, memberId: string) => void;
}

export type PhotoDownloadOutcome = 'blob' | 'fallback_link';

/**
 * Reliable 1-click photo download:
 * - Uses fetch -> Blob -> ObjectURL -> <a download> when cors_download is true or local relative asset.
 * - Gracefully falls back to <a href download target="_blank" rel="noopener noreferrer">
 *   if cross-origin CORS blocks Blob fetching, so the button never silently fails.
 */
export async function triggerPhotoDownload(
  photo: PhotoItem,
  resolvedUrlOverride?: string
): Promise<PhotoDownloadOutcome> {
  const rawSource = (resolvedUrlOverride || photo.src || photo.thumb_src || '').trim();
  const url = resolveAssetUrl(rawSource);
  const filename = sanitizeDownloadFilename(
    photo.download_filename || `${photo.group_id}_${photo.photo_id}.jpg`
  );
  const isLocal = !isExternalAssetUrl(rawSource);
  const allowBlobFetch =
    isLocal ||
    photo.cors_download === true ||
    /upload\.wikimedia\.org/i.test(url);

  if (allowBlobFetch && url) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      if (blob.size > 0) {
        const objectUrl = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = objectUrl;
        link.download = filename;
        link.rel = 'noopener noreferrer';
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => {
          if (typeof URL.revokeObjectURL === 'function') {
            URL.revokeObjectURL(objectUrl);
          }
        }, 2500);
        return 'blob';
      }
    } catch {
      // Cross-origin CORS or network fallback handled below
    }
  }

  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  link.remove();
  return 'fallback_link';
}

export function PhotoLightbox({
  photos,
  activeIndex,
  groups,
  onClose,
  onChangeIndex,
  onNavigateMember,
}: PhotoLightboxProps) {
  const [downloadState, setDownloadState] = useState<'idle' | 'loading' | 'saved' | 'opened'>(
    'idle'
  );
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(null);
  const [naturalDims, setNaturalDims] = useState<{ width: number; height: number } | null>(null);
  const [zoomed, setZoomed] = useState(false);

  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const lastTapRef = useRef<number>(0);

  const isOpen = activeIndex !== null && activeIndex >= 0 && activeIndex < photos.length;
  const current = isOpen ? photos[activeIndex] : null;

  useEffect(() => {
    setDownloadState('idle');
    setResolvedUrl(null);
    setNaturalDims(null);
    setZoomed(false);
  }, [current?.photo_id, activeIndex]);

  const handlePrev = useCallback(() => {
    if (activeIndex === null || photos.length === 0) return;
    onChangeIndex((activeIndex - 1 + photos.length) % photos.length);
  }, [activeIndex, onChangeIndex, photos.length]);

  const handleNext = useCallback(() => {
    if (activeIndex === null || photos.length === 0) return;
    onChangeIndex((activeIndex + 1) % photos.length);
  }, [activeIndex, onChangeIndex, photos.length]);

  // Preload adjacent prev/next photos for instant touch swiping
  useEffect(() => {
    if (!isOpen || activeIndex === null || photos.length <= 1 || typeof Image === 'undefined') {
      return;
    }
    const prevPhoto = photos[(activeIndex - 1 + photos.length) % photos.length];
    const nextPhoto = photos[(activeIndex + 1) % photos.length];
    const urls = [prevPhoto?.src, nextPhoto?.src]
      .filter((u): u is string => Boolean(u))
      .map((u) => resolveAssetUrl(u));
    for (const u of urls) {
      const pre = new Image();
      pre.src = u;
    }
  }, [activeIndex, isOpen, photos]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handlePrev();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleNext();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleNext, handlePrev, isOpen, onClose]);

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (zoomed || e.touches.length !== 1) return;
    const t = e.touches[0];
    touchStartRef.current = { x: t.clientX, y: t.clientY };
  };

  const handleTouchEnd = (e: TouchEvent<HTMLDivElement>) => {
    if (zoomed || !touchStartRef.current || e.changedTouches.length === 0) {
      touchStartRef.current = null;
      return;
    }
    const t = e.changedTouches[0];
    const dx = t.clientX - touchStartRef.current.x;
    const dy = t.clientY - touchStartRef.current.y;
    touchStartRef.current = null;

    if (photos.length > 1 && Math.abs(dx) >= 44 && Math.abs(dx) > 1.3 * Math.abs(dy)) {
      if (dx < 0) handleNext();
      else handlePrev();
      return;
    }

    // Detect clean double-tap to toggle 1x / 1.75x zoom
    if (Math.abs(dx) < 12 && Math.abs(dy) < 12) {
      const now = Date.now();
      if (now - lastTapRef.current < 300) {
        setZoomed((z) => !z);
        lastTapRef.current = 0;
      } else {
        lastTapRef.current = now;
      }
    }
  };

  if (!isOpen || !current) return null;

  const groupLabel = resolveGroupShortTitle(current.group_id, groups);
  const memberLabels = resolveMemberLabels(current.group_id, current.member_ids, groups);
  const displayWidth = current.width > 0 ? current.width : naturalDims?.width ?? 0;
  const displayHeight = current.height > 0 ? current.height : naturalDims?.height ?? 0;
  const resolvedType = resolvePhotoType(
    {
      photo_type: current.photo_type,
      category: current.category ?? 'editorial_press',
      full_url: current.src,
      thumb_url: current.thumb_src ?? current.src,
      title_ko: current.title_ko,
      source_name: current.source_name,
    },
    current.kind
  );
  const resolvedScope = resolveShotScope({
    shot_scope: current.shot_scope,
    member_ids: current.member_ids,
  });

  const handleDownload = async () => {
    if (downloadState === 'loading') return;
    setDownloadState('loading');
    try {
      const outcome = await triggerPhotoDownload(current, resolvedUrl ?? undefined);
      setDownloadState(outcome === 'blob' ? 'saved' : 'opened');
      window.setTimeout(() => {
        setDownloadState((prev) => (prev === 'saved' || prev === 'opened' ? 'idle' : prev));
      }, 2200);
    } catch {
      setDownloadState('idle');
    }
  };

  const downloadLabel =
    downloadState === 'loading'
      ? '저장 중...'
      : downloadState === 'saved'
        ? '다운로드 완료'
        : downloadState === 'opened'
          ? '새 탭에서 열림'
          : '고화질 다운로드';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={current.title_ko}
      data-testid="photo-lightbox"
      className="fixed inset-0 z-50 bg-[#0C0C0E]/96 backdrop-blur-sm flex flex-col ed-fade-in"
    >
      <div className="flex items-center justify-between gap-2 sm:gap-4 px-3 sm:px-6 py-3 ed-hairline-b shrink-0 min-w-0">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px] sm:text-[12px] text-[#767680] tabular-nums">
            <span>{groupLabel}</span>
            {current.date_label && <span>· {current.date_label}</span>}
            {displayWidth > 0 && displayHeight > 0 && (
              <span>
                · {displayWidth} × {displayHeight}
              </span>
            )}
            <span
              data-testid="lightbox-photo-type"
              className="px-2 py-0.5 rounded-full bg-[#1A1A1E] text-[#A4A4AE] text-[10.5px] font-medium"
            >
              {PHOTO_TYPE_LABELS[resolvedType]}
            </span>
            <span
              data-testid="lightbox-shot-scope"
              className="px-2 py-0.5 rounded-full bg-[#1A1A1E] text-[#A4A4AE] text-[10.5px] font-medium"
            >
              {SHOT_SCOPE_LABELS[resolvedScope]}
            </span>
            {current.concept_tag && (
              <span
                data-testid="lightbox-concept-tag"
                className="px-2 py-0.5 rounded-full bg-[#1A1A1E] text-[#F5F5F2] text-[10.5px] font-medium"
              >
                {current.concept_tag}
              </span>
            )}
          </div>
          <h2 className="text-[13.5px] sm:text-[15px] font-semibold text-[#F5F5F2] truncate mt-0.5">
            {current.title_ko}
          </h2>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setZoomed((z) => !z)}
            aria-label={zoomed ? '화면 맞춤 보기' : '확대 보기'}
            aria-pressed={zoomed}
            data-testid="lightbox-zoom-btn"
            className="w-9 h-9 rounded-full bg-[#1A1A1E] hover:bg-[#26262C] text-[#F5F5F2] inline-flex items-center justify-center cursor-pointer shrink-0"
          >
            {zoomed ? <ZoomOut className="w-4 h-4" /> : <ZoomIn className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => void handleDownload()}
            disabled={downloadState === 'loading'}
            data-testid="lightbox-download-btn"
            className="min-h-[36px] px-3 sm:px-3.5 rounded-full bg-white hover:bg-white/90 text-[#0C0C0E] text-[12px] sm:text-[12.5px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            {downloadState === 'saved' ? (
              <Check className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Download className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{downloadLabel}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="사진 닫기"
            data-testid="lightbox-close-btn"
            className="w-9 h-9 rounded-full bg-[#1A1A1E] hover:bg-[#26262C] text-[#F5F5F2] inline-flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div
        data-testid="lightbox-stage"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className={`relative flex-1 min-h-0 flex items-center justify-center p-3 sm:p-8 ${
          zoomed ? 'overflow-auto' : 'overflow-hidden'
        }`}
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        {photos.length > 1 && !zoomed && (
          <button
            type="button"
            onClick={handlePrev}
            aria-label="이전 사진"
            data-testid="lightbox-prev-btn"
            className="absolute left-2 sm:left-5 z-10 w-10 h-10 rounded-full bg-[#131316]/90 hover:bg-[#1A1A1E] text-[#F5F5F2] inline-flex items-center justify-center cursor-pointer"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}

        <div
          onDoubleClick={() => setZoomed((z) => !z)}
          className={
            zoomed
              ? 'cursor-zoom-out transition-transform duration-200 origin-center scale-[1.75]'
              : 'max-w-full max-h-full flex items-center justify-center cursor-zoom-in transition-transform duration-200'
          }
        >
          <ResilientPhotoImg
            key={`${current.photo_id}-${current.src}`}
            primaryUrl={current.src}
            secondaryUrl={current.thumb_src}
            alt={current.title_ko}
            groupId={current.group_id}
            eager
            onResolvedLoad={({ url, width, height }) => {
              setResolvedUrl(url);
              if (width > 0 && height > 0) {
                setNaturalDims({ width, height });
              }
            }}
            className="max-w-full max-h-[calc(100vh-170px)] object-contain rounded-md select-none"
          />
        </div>

        {photos.length > 1 && !zoomed && (
          <button
            type="button"
            onClick={handleNext}
            aria-label="다음 사진"
            data-testid="lightbox-next-btn"
            className="absolute right-2 sm:right-5 z-10 w-10 h-10 rounded-full bg-[#131316]/90 hover:bg-[#1A1A1E] text-[#F5F5F2] inline-flex items-center justify-center cursor-pointer"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}
      </div>

      <div className="px-3 sm:px-6 py-3 ed-hairline-t flex flex-wrap items-center justify-between gap-2.5 text-[12px] text-[#A4A4AE] shrink-0">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {current.caption_ko && <span className="truncate max-w-full">{current.caption_ko}</span>}
          {current.member_ids.length > 0 && onNavigateMember && (
            <div className="flex flex-wrap items-center gap-1.5">
              {current.member_ids.map((mid, idx) => (
                <button
                  key={mid}
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigateMember(current.group_id, mid);
                  }}
                  className="px-2 py-0.5 rounded-full bg-[#1A1A1E] hover:bg-[#26262C] text-[#F5F5F2] text-[11.5px] font-medium cursor-pointer"
                >
                  {memberLabels[idx] ?? mid}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[#767680] tabular-nums">
          <span>
            출처: {current.source_name}
            {current.license ? ` (${current.license})` : ''}
          </span>
          {current.source_url && (
            <a
              href={current.source_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[#A4A4AE] hover:text-white"
            >
              <span>원본 출처</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
          <span>
            {(activeIndex ?? 0) + 1} / {photos.length}
          </span>
        </div>
      </div>
    </div>
  );
}

export default PhotoLightbox;
