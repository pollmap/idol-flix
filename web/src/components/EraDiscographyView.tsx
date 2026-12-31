import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Download, Megaphone, Play, Trophy } from 'lucide-react';
import type {
  GalleryPhotoItem,
  GroupArchive,
  GroupBundle,
  GroupId,
  GroupMeta,
  GroupPhotoGallery,
  IdolEra,
  IdolVideo,
  PhotoItem,
} from '../types/idol';
import {
  comparePublishedDate,
  compareViewCountDesc,
  formatDateDot,
  sanitizeEditorialCopy,
} from '../lib/formatters';
import {
  galleryItemToPhotoItem,
  getPhotoCardFraming,
  isRealPhotograph,
  mergeGroupPhotoGallery,
} from '../lib/photoGalleryUtils';
import { resolveEraCoverUrl } from '../lib/visualResolver';
import { buildWatchHttpsUrl } from '../lib/youtubeLink';
import { ChronicleTimelineView, resolveEraTypeLabel } from './ChronicleTimelineView';
import { triggerPhotoDownload } from './PhotoLightbox';
import { ResilientPhotoImg } from './ResilientPhotoImg';
import { SortPillGroup, type SortOption } from './SortPillGroup';
import { ThumbnailImage } from './ThumbnailImage';
import { VideoCard } from './VideoCard';

type EraOrderMode = 'newest' | 'oldest';
type EraVideoSortMode = 'newest' | 'popular' | 'oldest';

const ERA_ORDER_OPTIONS: ReadonlyArray<SortOption<EraOrderMode>> = [
  { id: 'newest', label: '최신순' },
  { id: 'oldest', label: '오래된순' },
];

const ERA_VIDEO_SORT_OPTIONS: ReadonlyArray<SortOption<EraVideoSortMode>> = [
  { id: 'newest', label: '최신순' },
  { id: 'popular', label: '인기순' },
  { id: 'oldest', label: '오래된순' },
];

export interface EraDiscographyViewProps {
  groupId: GroupId;
  bundle: GroupBundle;
  archive: GroupArchive | null;
  photoGallery?: GroupPhotoGallery | null;
  groups: GroupMeta[];
  onOpenPhoto: (photos: PhotoItem[], index: number) => void;
  onJumpToStagesForEra: (eraId: string, trackQuery?: string) => void;
}

export function EraDiscographyView({
  groupId,
  bundle,
  archive,
  photoGallery = null,
  groups,
  onOpenPhoto,
  onJumpToStagesForEra,
}: EraDiscographyViewProps) {
  const [eraOrder, setEraOrder] = useState<EraOrderMode>('newest');
  const [videoSort, setVideoSort] = useState<EraVideoSortMode>('newest');

  const orderedEras = useMemo(
    () =>
      [...bundle.eras].sort((a, b) =>
        comparePublishedDate(a.release_date, b.release_date, eraOrder)
      ),
    [bundle.eras, eraOrder]
  );

  const [selectedEraId, setSelectedEraId] = useState<string>(() => orderedEras[0]?.era_id ?? '');

  useEffect(() => {
    if (!orderedEras.some((e) => e.era_id === selectedEraId)) {
      setSelectedEraId(orderedEras[0]?.era_id ?? '');
    }
  }, [orderedEras, selectedEraId]);

  const activeEra =
    orderedEras.find((e) => e.era_id === selectedEraId) ?? orderedEras[0];

  const eraVideos = useMemo<IdolVideo[]>(() => {
    if (!activeEra) return [];
    const byId = new Map<string, IdolVideo>();
    for (const v of bundle.catalog.videos) {
      if (v.era_id === activeEra.era_id || activeEra.key_video_ids.includes(v.video_id)) {
        byId.set(v.video_id, v);
      }
    }
    if (archive) {
      for (const it of archive.items) {
        if (it.era_id === activeEra.era_id && !byId.has(it.video_id)) {
          byId.set(it.video_id, {
            video_id: it.video_id,
            group_id: groupId,
            era_id: activeEra.era_id,
            category: it.category,
            availability: it.is_short ? 'official_clip' : 'official_full',
            program_tag: it.program_tag,
            title_ko: it.title_ko,
            channel_id: it.channel_id,
            channel_name: it.channel_name,
            published_at: it.published_at ?? '',
            duration_sec: it.duration_sec,
            view_count: it.view_count ?? null,
            featured_members: it.featured_members,
            tags: it.tags,
            summary_ko: `${it.channel_name} 공식 영상`,
            thumbnail_url: it.thumbnail_url,
            hq_thumbnail_url: it.hq_thumbnail_url,
          });
        }
      }
    }
    return Array.from(byId.values()).sort((a, b) => {
      if (videoSort === 'popular') {
        const vDiff = compareViewCountDesc(a.view_count, b.view_count);
        if (vDiff !== 0) return vDiff;
        return comparePublishedDate(a.published_at, b.published_at, 'newest');
      }
      if (videoSort === 'oldest') {
        return comparePublishedDate(a.published_at, b.published_at, 'oldest');
      }
      const dDiff = comparePublishedDate(a.published_at, b.published_at, 'newest');
      if (dDiff !== 0) return dDiff;
      const aKey = activeEra.key_video_ids.indexOf(a.video_id);
      const bKey = activeEra.key_video_ids.indexOf(b.video_id);
      if (aKey !== -1 && bKey !== -1) return aKey - bKey;
      if (aKey !== -1) return -1;
      if (bKey !== -1) return 1;
      return 0;
    });
  }, [activeEra, archive, bundle.catalog.videos, groupId, videoSort]);

  // Pull real photographs for this active Era from V7/V8 photoGallery or photosPreview
  const eraPhotos = useMemo<GalleryPhotoItem[]>(() => {
    if (!activeEra) return [];
    const source = photoGallery ?? bundle.photosPreview ?? null;
    const allReal = mergeGroupPhotoGallery(source, bundle.photos).filter(isRealPhotograph);
    const eraTokens = Array.from(
      new Set(
        [activeEra.title_ko, activeEra.title_track]
          .flatMap((s) =>
            (s ?? '')
              .replace(/[《》()]/g, '·')
              .split(/[·/]/)
              .map((part) =>
                part
                  .replace(/(?:미니|정규|싱글|일본\s*싱글|데뷔\s*싱글)\s*\d*집?/g, '')
                  .trim()
                  .toLowerCase()
              )
          )
          .filter((t) => t.length >= 2)
      )
    );

    return allReal
      .filter((p) => {
        if (p.era_id === activeEra.era_id) return true;
        const hay = `${p.concept_tag ?? ''} ${p.title_ko}`.toLowerCase();
        return eraTokens.some((tok) => hay.includes(tok));
      })
      .slice(0, 16);
  }, [activeEra, bundle.photos, bundle.photosPreview, photoGallery]);

  const eraLightboxPhotos = useMemo<PhotoItem[]>(
    () => eraPhotos.map(galleryItemToPhotoItem),
    [eraPhotos]
  );

  if (orderedEras.length === 0 || !activeEra) {
    return (
      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-16 text-center text-[14px] text-[#767680]">
        등록된 활동기 정보가 없습니다.
      </div>
    );
  }

  const coverUrl = resolveEraCoverUrl(activeEra);
  const keyMv = eraVideos.find((v) => v.category === 'mv_concept') ?? eraVideos[0];
  const winsCount = activeEra.music_show_wins_count ?? 0;
  const specialStageIds = (activeEra.special_stage_video_ids ?? []).filter(Boolean);

  return (
    <div
      data-testid={`eras-view-${groupId}`}
      className="max-w-[1320px] mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-10 min-w-0"
    >
      {/* X-Axis Career Chronicle Timeline + Order Toggle */}
      <div className="space-y-3 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[12.5px] font-medium text-[#767680] tabular-nums">
            활동기 타임라인 ({orderedEras.length})
          </span>
          <SortPillGroup
            options={ERA_ORDER_OPTIONS}
            value={eraOrder}
            onChange={setEraOrder}
            ariaLabel="활동기 정렬"
            testIdPrefix="era-order"
            size="sm"
          />
        </div>

        <ChronicleTimelineView
          eras={orderedEras}
          activeEraId={activeEra.era_id}
          onSelectEra={setSelectedEraId}
        />

        {/* Compact Cover Selector Strip (backward-compatible testids era-select-*) */}
        <div
          data-testid="era-selector-strip"
          className="flex items-stretch gap-2.5 overflow-x-auto no-scrollbar pb-1"
        >
          {orderedEras.map((era) => {
            const isActive = era.era_id === activeEra.era_id;
            return (
              <button
                key={era.era_id}
                type="button"
                onClick={() => setSelectedEraId(era.era_id)}
                data-testid={`era-select-${era.era_id}`}
                className={`group flex items-center gap-2.5 p-2 pr-3.5 rounded-xl text-left shrink-0 transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#1A1A1E] text-[#F5F5F2]'
                    : 'bg-[#131316]/60 hover:bg-[#131316] text-[#A4A4AE]'
                }`}
              >
                <div className="w-9 h-9 rounded-md overflow-hidden bg-[#131316] shrink-0">
                  <EraCoverThumb era={era} fallbackVideoId={era.key_video_ids[0]} />
                </div>
                <div className="min-w-0">
                  <p className="text-[10.5px] text-[#767680] tabular-nums">
                    {formatDateDot(era.release_date)} · {resolveEraTypeLabel(era.era_type)}
                  </p>
                  <p className="text-[12.5px] font-semibold truncate max-w-[180px]">
                    {era.title_ko}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Album / Era Detail */}
      <section className="grid grid-cols-1 md:grid-cols-12 gap-7 lg:gap-10 pb-10 ed-hairline-b items-start">
        <div className="md:col-span-4 lg:col-span-4">
          <div className="aspect-square rounded-xl overflow-hidden bg-[#131316]">
            <EraCoverThumb
              era={activeEra}
              srcOverride={coverUrl}
              fallbackVideoId={keyMv?.video_id ?? activeEra.key_video_ids[0]}
            />
          </div>
        </div>

        <div className="md:col-span-8 lg:col-span-8 space-y-5 min-w-0">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-[12.5px] font-medium text-[#A4A4AE] tabular-nums">
              <span>
                {formatDateDot(activeEra.release_date)} · {resolveEraTypeLabel(activeEra.era_type)}
              </span>
              {activeEra.region === 'jp' && (
                <span className="px-2 py-0.5 rounded-full bg-[#1A1A1E] text-[11px] font-semibold text-[#F5F5F2]">
                  일본 발매
                </span>
              )}
              {winsCount > 0 && (
                <span
                  data-testid="era-wins-badge"
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white/[0.10] text-[11.5px] font-semibold text-[#F5F5F2]"
                >
                  <Trophy className="w-3 h-3" />
                  <span>음방 {winsCount}관왕</span>
                </span>
              )}
            </div>

            <h1 className="ed-display text-[26px] sm:text-[32px] font-bold text-[#F5F5F2] leading-tight break-keep">
              {activeEra.title_ko}
            </h1>
            <p className="text-[14.5px] font-semibold text-[#F5F5F2]">
              타이틀곡 · {activeEra.title_track}
            </p>

            {activeEra.milestone_badges_ko && activeEra.milestone_badges_ko.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {activeEra.milestone_badges_ko.map((badge) => (
                  <span
                    key={badge}
                    className="px-2.5 py-0.5 rounded-full bg-[#131316] text-[11.5px] text-[#A4A4AE]"
                  >
                    {badge}
                  </span>
                ))}
              </div>
            )}
          </div>

          <p className="text-[14px] text-[#A4A4AE] leading-relaxed break-keep">
            {sanitizeEditorialCopy(activeEra.concept_summary_ko)}
          </p>

          {activeEra.highlight_note_ko && (
            <p className="text-[13.5px] text-[#767680] leading-relaxed break-keep">
              {sanitizeEditorialCopy(activeEra.highlight_note_ko)}
            </p>
          )}

          {/* Clickable Album Tracklist -> Filters StageProgramView to exact track */}
          {activeEra.tracks && activeEra.tracks.length > 0 && (
            <div className="pt-3 ed-hairline-t space-y-2">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="text-[12px] font-semibold text-[#767680] uppercase tracking-wider">
                  트랙리스트
                </h2>
                <span className="text-[11px] text-[#767680]">
                  곡을 누르면 무대 · 직캠을 바로 찾습니다
                </span>
              </div>
              <ol className="divide-y divide-white/[0.06]">
                {activeEra.tracks.map((tr, idx) => {
                  const title = typeof tr === 'string' ? tr : tr.title;
                  const num = typeof tr === 'string' ? idx + 1 : (tr.track_number ?? idx + 1);
                  const isTitle =
                    typeof tr === 'string'
                      ? activeEra.title_track.includes(title)
                      : Boolean(tr.is_title_track);
                  const dur = typeof tr === 'string' ? '' : tr.duration_label ?? '';
                  return (
                    <li key={`${num}-${title}`}>
                      <button
                        type="button"
                        onClick={() => onJumpToStagesForEra(activeEra.era_id, title)}
                        data-testid={`era-track-${idx}`}
                        className="group w-full py-2.5 flex items-center justify-between gap-3 text-[13.5px] text-left hover:bg-[#131316]/80 rounded-md px-1.5 -mx-1.5 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="w-5 text-[12px] text-[#767680] tabular-nums shrink-0">
                            {num}
                          </span>
                          <span className="text-[#F5F5F2] group-hover:text-white font-medium truncate">
                            {title}
                          </span>
                          {isTitle && (
                            <span className="px-2 py-0.5 rounded-full bg-[#1A1A1E] text-[10.5px] font-medium text-[#A4A4AE] shrink-0">
                              TITLE
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {dur && (
                            <span className="text-[12px] text-[#767680] tabular-nums">
                              {dur}
                            </span>
                          )}
                          <span className="text-[11px] text-[#767680] group-hover:text-[#F5F5F2] inline-flex items-center gap-0.5">
                            <span className="hidden sm:inline">무대</span>
                            <ArrowRight className="w-3 h-3" />
                          </span>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </div>
          )}

          {/* 1-Tap Direct YouTube Era Action Pills (MV, 응원법, 1위 앵콜, 스페셜 무대) */}
          <div className="pt-2 flex flex-wrap items-center gap-2">
            {keyMv && (
              <a
                href={buildWatchHttpsUrl(keyMv.video_id)}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[38px] px-4 rounded-full bg-white hover:bg-white/90 text-[#0C0C0E] text-[13px] font-semibold inline-flex items-center gap-1.5 transition-colors"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>YouTube에서 타이틀 재생</span>
              </a>
            )}
            {activeEra.fanchant_video_id && (
              <a
                href={buildWatchHttpsUrl(activeEra.fanchant_video_id)}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="era-fanchant-link"
                className="min-h-[38px] px-4 rounded-full bg-[#131316] hover:bg-[#1A1A1E] text-[#F5F5F2] text-[12.5px] font-medium inline-flex items-center gap-1.5 transition-colors"
              >
                <Megaphone className="w-3.5 h-3.5" />
                <span>응원법 영상</span>
              </a>
            )}
            {activeEra.encore_video_id && (
              <a
                href={buildWatchHttpsUrl(activeEra.encore_video_id)}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="era-encore-link"
                className="min-h-[38px] px-4 rounded-full bg-[#131316] hover:bg-[#1A1A1E] text-[#F5F5F2] text-[12.5px] font-medium inline-flex items-center gap-1.5 transition-colors"
              >
                <Trophy className="w-3.5 h-3.5" />
                <span>1위 앵콜 무대</span>
              </a>
            )}
            {specialStageIds.map((vid, idx) => (
              <a
                key={`spec-${vid}`}
                href={buildWatchHttpsUrl(vid)}
                target="_blank"
                rel="noopener noreferrer"
                data-testid={`era-special-stage-${idx}`}
                className="min-h-[38px] px-4 rounded-full bg-[#131316] hover:bg-[#1A1A1E] text-[#F5F5F2] text-[12.5px] font-medium inline-flex items-center gap-1.5 transition-colors"
              >
                <Play className="w-3 h-3 fill-current" />
                <span>
                  시상식 · 스페셜 무대{specialStageIds.length > 1 ? ` ${idx + 1}` : ''}
                </span>
              </a>
            ))}
            <button
              type="button"
              onClick={() => onJumpToStagesForEra(activeEra.era_id)}
              className="min-h-[38px] px-4 rounded-full bg-[#131316] hover:bg-[#1A1A1E] text-[#F5F5F2] text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span>이 활동기 무대 · 영상 모아보기</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </section>

      {/* Era Videos */}
      {eraVideos.length > 0 && (
        <section data-testid="era-videos-section" className="space-y-4 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="ed-display text-[19px] font-bold text-[#F5F5F2]">
              활동기 주요 영상 ({eraVideos.length})
            </h2>
            <SortPillGroup
              options={ERA_VIDEO_SORT_OPTIONS}
              value={videoSort}
              onChange={setVideoSort}
              ariaLabel="활동기 영상 정렬"
              testIdPrefix="era-video-sort"
            />
          </div>
          <div
            data-testid="era-videos-grid"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-5 gap-y-7"
          >
            {eraVideos.slice(0, 12).map((video) => (
              <VideoCard key={video.video_id} item={video} groups={groups} />
            ))}
          </div>
        </section>
      )}

      {/* Era Real Photographs (ResilientPhotoImg + 1-click download) */}
      {eraPhotos.length > 0 && (
        <section data-testid="era-photos-section" className="space-y-4 pt-4 ed-hairline-t">
          <h2 className="ed-display text-[19px] font-bold text-[#F5F5F2]">
            활동기 실사 포토 ({eraPhotos.length})
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 items-start">
            {eraPhotos.map((photo, idx) => {
              const photoItem = eraLightboxPhotos[idx];
              const { aspectClass, objectPosClass } = getPhotoCardFraming(photo);
              return (
                <article key={photo.id} className="group flex flex-col min-w-0">
                  <div
                    className={`relative ${aspectClass} rounded-lg overflow-hidden bg-[#131316]`}
                  >
                    <button
                      type="button"
                      onClick={() => onOpenPhoto(eraLightboxPhotos, idx)}
                      aria-label={`${photo.title_ko} 크게 보기`}
                      className="block w-full h-full cursor-pointer focus:outline-none"
                    >
                      <ResilientPhotoImg
                        primaryUrl={photo.thumb_url}
                        secondaryUrl={photo.full_url}
                        alt={photo.title_ko}
                        groupId={groupId}
                        className={`w-full h-full group-hover:scale-[1.03] transition-transform duration-300 ${objectPosClass}`}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void triggerPhotoDownload(photoItem);
                      }}
                      aria-label={`${photo.title_ko} 고화질 다운로드`}
                      className="absolute bottom-2.5 right-2.5 w-8 h-8 rounded-full bg-black/75 hover:bg-white text-white hover:text-[#0C0C0E] inline-flex items-center justify-center opacity-90 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-all cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenPhoto(eraLightboxPhotos, idx)}
                    className="mt-2 text-left cursor-pointer min-w-0"
                  >
                    <p className="text-[13px] font-medium text-[#F5F5F2] truncate">
                      {photo.title_ko}
                    </p>
                    <p className="text-[11.5px] text-[#767680] tabular-nums truncate">
                      {formatDateDot(photo.date)}
                    </p>
                  </button>
                </article>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

function EraCoverThumb({
  era,
  srcOverride,
  fallbackVideoId,
}: {
  era: IdolEra;
  srcOverride?: string;
  fallbackVideoId?: string;
}) {
  const [failed, setFailed] = useState(false);
  const src = srcOverride || resolveEraCoverUrl(era);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (failed && fallbackVideoId) {
    return (
      <ThumbnailImage
        videoId={fallbackVideoId}
        alt={era.title_ko}
        groupId={era.group_id}
        fillContainer
      />
    );
  }

  return (
    <img
      src={src}
      alt={era.title_ko}
      loading="lazy"
      onError={() => setFailed(true)}
      className="w-full h-full object-cover"
    />
  );
}

export default EraDiscographyView;
