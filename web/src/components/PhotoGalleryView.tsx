import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import type { GroupBundle, GroupId, GroupMeta, PhotoItem, PhotoKind } from '../types/idol';
import { resolveAssetUrl } from '../lib/visualResolver';
import { MemberMiniAvatar } from './MemberPortrait';
import { triggerPhotoDownload } from './PhotoLightbox';

export interface PhotoGalleryViewProps {
  groupId: GroupId;
  groupMeta: GroupMeta;
  bundle: GroupBundle;
  onOpenLightbox: (photos: PhotoItem[], index: number) => void;
}

const KIND_FILTERS: Array<{ id: 'all' | PhotoKind; label: string }> = [
  { id: 'all', label: '전체' },
  { id: 'member', label: '멤버별' },
  { id: 'group', label: '단체' },
  { id: 'album', label: '앨범 · 콘셉트' },
  { id: 'lightstick', label: '공식 응원봉' },
];

export function PhotoGalleryView({
  groupId,
  groupMeta,
  bundle,
  onOpenLightbox,
}: PhotoGalleryViewProps) {
  const [kindFilter, setKindFilter] = useState<'all' | PhotoKind>('all');
  const [memberFilter, setMemberFilter] = useState<string>('');

  const filteredPhotos = useMemo(() => {
    const sorted = [...bundle.photos.items].sort((a, b) =>
      (b.date_label || '').localeCompare(a.date_label || '')
    );

    return sorted.filter((p) => {
      if (kindFilter !== 'all' && p.kind !== kindFilter) return false;
      if (memberFilter && !p.member_ids.includes(memberFilter)) return false;
      return true;
    });
  }, [bundle.photos.items, kindFilter, memberFilter]);

  return (
    <div data-testid={`photos-view-${groupId}`} className="max-w-[1320px] mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-8">
      <div className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-4">
          <div>
            <h1 className="ed-display text-[22px] sm:text-[26px] font-bold text-[#F5F5F2]">
              포토 아카이브
            </h1>
            <p className="text-[13px] text-[#767680] mt-0.5 tabular-nums">
              최신순 · {filteredPhotos.length}장
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
          {KIND_FILTERS.map((kf) => (
            <button
              key={kf.id}
              type="button"
              onClick={() => {
                setKindFilter(kf.id);
                if (kf.id !== 'member' && kf.id !== 'all') {
                  setMemberFilter('');
                }
              }}
              data-testid={`photo-filter-${kf.id}`}
              className={`px-3.5 py-1.5 rounded-full text-[12.5px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                kindFilter === kf.id
                  ? 'bg-white text-[#0C0C0E]'
                  : 'bg-[#131316] text-[#A4A4AE] hover:text-[#F5F5F2]'
              }`}
            >
              {kf.label}
            </button>
          ))}
        </div>

        {(kindFilter === 'all' || kindFilter === 'member') && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
            <button
              type="button"
              onClick={() => setMemberFilter('')}
              className={`px-3 py-1 rounded-full text-[12px] font-medium whitespace-nowrap cursor-pointer ${
                memberFilter === ''
                  ? 'bg-[#26262C] text-[#F5F5F2]'
                  : 'text-[#767680] hover:text-[#A4A4AE]'
              }`}
            >
              전체 멤버
            </button>
            {groupMeta.members.map((m) => {
              const active = memberFilter === m.member_id;
              return (
                <button
                  key={m.member_id}
                  type="button"
                  onClick={() => setMemberFilter(active ? '' : m.member_id)}
                  data-testid={`photo-member-${m.member_id}`}
                  className={`inline-flex items-center gap-1.5 pl-1 pr-3 py-1 rounded-full text-[12px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#26262C] text-[#F5F5F2]'
                      : 'bg-[#131316]/60 text-[#A4A4AE] hover:text-[#F5F5F2]'
                  }`}
                >
                  <MemberMiniAvatar groupId={groupId} member={m} size={18} />
                  <span>{m.name_ko}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {filteredPhotos.length === 0 ? (
        <div className="py-16 text-center text-[14px] text-[#767680]">
          선택한 조건에 등록된 사진이 없습니다.
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-4 gap-y-7">
          {filteredPhotos.map((photo, idx) => (
            <article
              key={photo.photo_id}
              data-testid={`photo-card-${photo.photo_id}`}
              className="group flex flex-col"
            >
              <div className="relative aspect-[4/5] rounded-lg overflow-hidden bg-[#131316]">
                <button
                  type="button"
                  onClick={() => onOpenLightbox(filteredPhotos, idx)}
                  aria-label={`${photo.title_ko} 크게 보기`}
                  className="block w-full h-full cursor-pointer focus:outline-none"
                >
                  <img
                    src={resolveAssetUrl(photo.thumb_src || photo.src)}
                    alt={photo.title_ko}
                    loading="lazy"
                    className={`w-full h-full transition-transform duration-300 group-hover:scale-[1.03] ${
                      photo.kind === 'album' || photo.kind === 'lightstick'
                        ? 'object-cover object-center'
                        : 'object-cover object-top'
                    }`}
                  />
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void triggerPhotoDownload(photo);
                  }}
                  aria-label={`${photo.title_ko} 저장`}
                  data-testid={`photo-download-${photo.photo_id}`}
                  className="absolute bottom-2.5 right-2.5 w-8 h-8 rounded-full bg-black/70 hover:bg-white text-white hover:text-[#0C0C0E] inline-flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 transition-all cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => onOpenLightbox(filteredPhotos, idx)}
                className="mt-2.5 text-left cursor-pointer focus:outline-none"
              >
                <h3 className="text-[13.5px] font-semibold text-[#F5F5F2] group-hover:text-white line-clamp-1 break-keep">
                  {photo.title_ko}
                </h3>
                <p className="mt-0.5 text-[11.5px] text-[#767680] tabular-nums truncate">
                  {[
                    photo.date_label,
                    photo.width > 0 && photo.height > 0 ? `${photo.width}×${photo.height}` : '',
                    photo.source_name,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </button>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

export default PhotoGalleryView;
