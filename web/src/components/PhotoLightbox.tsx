import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, ExternalLink, X } from 'lucide-react';
import type { GroupId, GroupMeta, PhotoItem } from '../types/idol';
import { resolveGroupShortTitle, resolveMemberLabels } from '../lib/formatters';
import { resolveAssetUrl } from '../lib/visualResolver';

export interface PhotoLightboxProps {
  photos: PhotoItem[];
  activeIndex: number | null;
  groups: GroupMeta[];
  onClose: () => void;
  onChangeIndex: (index: number) => void;
  onNavigateMember?: (groupId: GroupId, memberId: string) => void;
}

export async function triggerPhotoDownload(photo: PhotoItem): Promise<void> {
  const url = resolveAssetUrl(photo.src);
  const filename = photo.download_filename || `${photo.photo_id}.jpg`;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error('fetch failed');
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
  } catch {
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }
}

export function PhotoLightbox({
  photos,
  activeIndex,
  groups,
  onClose,
  onChangeIndex,
  onNavigateMember,
}: PhotoLightboxProps) {
  const [downloading, setDownloading] = useState(false);

  const isOpen = activeIndex !== null && activeIndex >= 0 && activeIndex < photos.length;
  const current = isOpen ? photos[activeIndex] : null;

  const handlePrev = useCallback(() => {
    if (activeIndex === null || photos.length === 0) return;
    onChangeIndex((activeIndex - 1 + photos.length) % photos.length);
  }, [activeIndex, onChangeIndex, photos.length]);

  const handleNext = useCallback(() => {
    if (activeIndex === null || photos.length === 0) return;
    onChangeIndex((activeIndex + 1) % photos.length);
  }, [activeIndex, onChangeIndex, photos.length]);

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

  if (!isOpen || !current) return null;

  const imgSrc = resolveAssetUrl(current.src);
  const groupLabel = resolveGroupShortTitle(current.group_id, groups);
  const memberLabels = resolveMemberLabels(current.group_id, current.member_ids, groups);

  const handleDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      await triggerPhotoDownload(current);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={current.title_ko}
      data-testid="photo-lightbox"
      className="fixed inset-0 z-50 bg-[#0C0C0E]/96 backdrop-blur-sm flex flex-col ed-fade-in"
    >
      <div className="flex items-center justify-between gap-4 px-4 sm:px-6 py-3.5 ed-hairline-b shrink-0">
        <div className="min-w-0">
          <p className="text-[12px] text-[#767680] tabular-nums">
            {groupLabel} · {current.date_label}
            {current.width > 0 && current.height > 0
              ? ` · ${current.width} × ${current.height}`
              : ''}
          </p>
          <h2 className="text-[14px] sm:text-[15px] font-semibold text-[#F5F5F2] truncate">
            {current.title_ko}
          </h2>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleDownload()}
            disabled={downloading}
            data-testid="lightbox-download-btn"
            className="min-h-[36px] px-3.5 rounded-full bg-white hover:bg-white/90 text-[#0C0C0E] text-[12.5px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{downloading ? '저장 중...' : '원본 저장'}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="사진 닫기"
            data-testid="lightbox-close-btn"
            className="w-9 h-9 rounded-full bg-[#1A1A1E] hover:bg-[#26262C] text-[#F5F5F2] inline-flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="relative flex-1 min-h-0 flex items-center justify-center p-4 sm:p-8">
        {photos.length > 1 && (
          <button
            type="button"
            onClick={handlePrev}
            aria-label="이전 사진"
            className="absolute left-3 sm:left-5 z-10 w-10 h-10 rounded-full bg-[#131316]/90 hover:bg-[#1A1A1E] text-[#F5F5F2] inline-flex items-center justify-center cursor-pointer"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}

        <img
          src={imgSrc}
          alt={current.title_ko}
          className="max-w-full max-h-full object-contain rounded-md select-none"
        />

        {photos.length > 1 && (
          <button
            type="button"
            onClick={handleNext}
            aria-label="다음 사진"
            className="absolute right-3 sm:right-5 z-10 w-10 h-10 rounded-full bg-[#131316]/90 hover:bg-[#1A1A1E] text-[#F5F5F2] inline-flex items-center justify-center cursor-pointer"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}
      </div>

      <div className="px-4 sm:px-6 py-3 ed-hairline-t flex flex-wrap items-center justify-between gap-3 text-[12px] text-[#A4A4AE] shrink-0">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {current.caption_ko && <span className="truncate">{current.caption_ko}</span>}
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

        <div className="flex items-center gap-3 text-[#767680] tabular-nums">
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
