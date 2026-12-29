import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, ExternalLink, Play, X } from 'lucide-react';
import type {
  GlossaryEntry,
  GroupArchive,
  GroupBundle,
  GroupId,
  GroupMeta,
  IdolVideo,
} from '../types/idol';
import {
  classifyProgramTag,
  formatDateDot,
  formatDurationClock,
  formatViewCountKo,
  resolveGroupShortTitle,
  resolveMemberLabel,
  sanitizeEditorialCopy,
} from '../lib/formatters';
import { buildEmbedUrl, buildShortShareHttpsUrl, buildWatchHttpsUrl } from '../lib/youtubeLink';
import { resolveAssetUrl } from '../lib/visualResolver';
import { MemberMiniAvatar } from './MemberPortrait';
import { ThumbnailImage } from './ThumbnailImage';
import type { PlayerTarget } from './VideoCard';

export interface VideoPlayerModalProps {
  target: PlayerTarget | null;
  loadedGroups: Partial<Record<GroupId, GroupBundle>>;
  groupArchive?: GroupArchive | null;
  groups: GroupMeta[];
  disableEscape?: boolean;
  onEnsureGroupLoaded: (groupId: GroupId) => Promise<GroupBundle>;
  onClose: () => void;
  onSelectTarget: (next: PlayerTarget) => void;
  onNavigateMember?: (groupId: GroupId, memberId: string) => void;
  onJumpToArchiveTerm?: (groupId: GroupId, termKo: string) => void;
}

export function VideoPlayerModal({
  target,
  loadedGroups,
  groupArchive = null,
  groups,
  disableEscape = false,
  onEnsureGroupLoaded,
  onClose,
  onSelectTarget,
  onNavigateMember,
  onJumpToArchiveTerm,
}: VideoPlayerModalProps) {
  const [embedActive, setEmbedActive] = useState(false);
  const [copied, setCopied] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  const bundle = target ? loadedGroups[target.groupId] : undefined;

  useEffect(() => {
    setEmbedActive(Boolean(target?.autoplay));
    setCopied(false);
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
  }, [target?.groupId, target?.videoId, target?.autoplay, target?.initialTimestampSec]);

  useEffect(() => {
    if (!target) return;
    if (!loadedGroups[target.groupId]) {
      void onEnsureGroupLoaded(target.groupId);
    }
  }, [loadedGroups, onEnsureGroupLoaded, target]);

  useEffect(() => {
    if (!target) return;
    window.requestAnimationFrame(() => {
      closeBtnRef.current?.focus();
    });
  }, [target]);

  useEffect(() => {
    if (!target || disableEscape) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [disableEscape, onClose, target]);

  const video: IdolVideo | undefined = useMemo(() => {
    if (!target) return undefined;
    const fromCatalog = bundle?.catalog.videos.find((v) => v.video_id === target.videoId);
    if (fromCatalog) return fromCatalog;

    if (groupArchive && groupArchive.group_id === target.groupId) {
      const fromArch = groupArchive.items.find((it) => it.video_id === target.videoId);
      if (fromArch) {
        return {
          video_id: fromArch.video_id,
          group_id: fromArch.group_id,
          era_id: fromArch.era_id ?? '',
          category: fromArch.category,
          availability: fromArch.is_short ? 'official_clip' : 'official_full',
          program_tag: fromArch.program_tag,
          title_ko: fromArch.title_ko,
          channel_id: fromArch.channel_id,
          channel_name: fromArch.channel_name,
          published_at: fromArch.published_at ?? '',
          duration_sec: fromArch.duration_sec,
          view_count: fromArch.view_count ?? null,
          featured_members: fromArch.featured_members ?? [],
          tags: fromArch.tags ?? [],
          summary_ko: `${fromArch.channel_name} 공식 영상`,
          thumbnail_url: fromArch.thumbnail_url,
          hq_thumbnail_url: fromArch.hq_thumbnail_url,
        };
      }
    }

    if (bundle?.liveFeed) {
      const fromFeed = [
        ...bundle.liveFeed.latest_uploads,
        ...bundle.liveFeed.trending_velocity,
        ...bundle.liveFeed.top_viewed,
      ].find((v) => v.video_id === target.videoId);
      if (fromFeed) {
        return {
          video_id: fromFeed.video_id,
          group_id: fromFeed.group_id,
          era_id: fromFeed.era_id ?? '',
          category: fromFeed.category ?? 'stage_perf',
          availability: fromFeed.is_short ? 'official_clip' : 'official_full',
          program_tag: fromFeed.program_tag,
          title_ko: fromFeed.title_ko,
          channel_id: '',
          channel_name: fromFeed.channel_name,
          published_at: fromFeed.published_at,
          duration_sec: fromFeed.duration_sec,
          view_count: fromFeed.view_count ?? null,
          featured_members: fromFeed.featured_members ?? [],
          tags: [],
          summary_ko: `${fromFeed.channel_name} 공식 영상`,
          thumbnail_url: fromFeed.thumbnail_url,
          hq_thumbnail_url: fromFeed.hq_thumbnail_url,
        };
      }
    }

    return target.fallbackVideo;
  }, [bundle, groupArchive, target]);

  const relatedVideos = useMemo(() => {
    if (!target || !bundle) return [];
    const pool = bundle.catalog.videos.filter((v) => v.video_id !== target.videoId);
    if (!video) return pool.slice(0, 6);

    const sameSeries = video.series_id
      ? pool.filter((v) => v.series_id === video.series_id)
      : [];
    const sameEra = video.era_id ? pool.filter((v) => v.era_id === video.era_id) : [];
    const seen = new Set<string>();
    const out: IdolVideo[] = [];
    for (const candidate of [...sameSeries, ...sameEra, ...pool]) {
      if (seen.has(candidate.video_id)) continue;
      seen.add(candidate.video_id);
      out.push(candidate);
      if (out.length >= 6) break;
    }
    return out;
  }, [bundle, target, video]);

  const relatedTerms = useMemo<GlossaryEntry[]>(() => {
    if (!target || !bundle || !video) return [];
    return bundle.glossary
      .filter(
        (g) =>
          g.origin_video_id === video.video_id ||
          (video.era_id && g.era_id === video.era_id)
      )
      .slice(0, 4);
  }, [bundle, target, video]);

  if (!target) return null;

  const groupMeta = groups.find((g) => g.group_id === target.groupId);
  const groupLabel = resolveGroupShortTitle(target.groupId, groups);
  const title = video?.title_ko ?? target.previewTitle ?? '공식 영상';
  const watchUrl = buildWatchHttpsUrl(target.videoId, target.initialTimestampSec);
  const shortUrl = buildShortShareHttpsUrl(target.videoId, target.initialTimestampSec);
  const embedUrl = buildEmbedUrl(target.videoId, target.initialTimestampSec);

  const era =
    video?.era_id && bundle ? bundle.eras.find((e) => e.era_id === video.era_id) : undefined;
  const programTag = classifyProgramTag({
    title,
    channelName: video?.channel_name,
    isShort: video?.category === 'shorts_challenge',
    category: video?.category,
    existingTag: video?.program_tag,
  });

  const dateLabel = formatDateDot(video?.published_at);
  const viewLabel = formatViewCountKo(video?.view_count);
  const durationLabel = formatDurationClock(video?.duration_sec ?? 0);

  const memberItems = (video?.featured_members ?? [])
    .map((ref) => {
      const lower = ref.trim().toLowerCase();
      const matched = groupMeta?.members.find(
        (m) =>
          m.member_id.toLowerCase() === lower ||
          m.name_ko === ref.trim() ||
          m.name_en.toLowerCase() === lower
      );
      return matched
        ? { id: matched.member_id, name: matched.name_ko, profile: matched }
        : { id: ref, name: resolveMemberLabel(target.groupId, ref, groups), profile: null };
    })
    .filter((item, idx, arr) => arr.findIndex((x) => x.name === item.name) === idx);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shortUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-testid="video-player-modal"
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-0 sm:p-6 ed-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={scrollRef}
        className="w-full max-w-[900px] max-h-full sm:max-h-[92vh] overflow-y-auto bg-[#0C0C0E] sm:rounded-xl border border-white/10 shadow-2xl ed-sheet-up"
      >
        <div className="sticky top-0 z-20 px-4 sm:px-6 py-3 bg-[#0C0C0E]/95 backdrop-blur-md ed-hairline-b flex items-center justify-between gap-3">
          <p className="text-[12px] text-[#A4A4AE] truncate tabular-nums">
            {groupLabel} · {programTag}
            {era ? ` · ${era.title_ko}` : ''}
          </p>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="영상 닫기"
            data-testid="video-player-close"
            className="w-8 h-8 rounded-full bg-[#1A1A1E] hover:bg-[#26262C] text-[#F5F5F2] inline-flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="relative aspect-video w-full bg-[#131316]">
          {embedActive ? (
            <iframe
              src={embedUrl}
              title={title}
              className="w-full h-full border-0"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              referrerPolicy="strict-origin-when-cross-origin"
              allowFullScreen
            />
          ) : (
            <div className="relative w-full h-full">
              <ThumbnailImage
                thumbnailUrl={video?.thumbnail_url}
                hqThumbnailUrl={video?.hq_thumbnail_url}
                videoId={target.videoId}
                alt={title}
                groupId={target.groupId}
                fillContainer
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0C0C0E]/85 via-black/25 to-transparent flex items-center justify-center">
                <button
                  type="button"
                  onClick={() => setEmbedActive(true)}
                  data-testid="inline-play-trigger"
                  className="min-h-[46px] px-6 rounded-full bg-white hover:bg-white/90 text-[#0C0C0E] text-[14px] font-semibold inline-flex items-center gap-2 shadow-xl transition-transform active:scale-95 cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>인라인 재생</span>
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="p-5 sm:p-7 space-y-6">
          <div className="space-y-3">
            <h2 className="text-[20px] sm:text-[22px] font-bold tracking-[-0.025em] text-[#F5F5F2] leading-snug break-keep">
              {title}
            </h2>

            <p className="text-[13px] text-[#767680] tabular-nums">
              {[video?.channel_name, dateLabel, viewLabel, durationLabel]
                .filter(Boolean)
                .join(' · ')}
            </p>

            {video?.summary_ko && (
              <p className="text-[14px] text-[#A4A4AE] leading-relaxed break-keep">
                {sanitizeEditorialCopy(video.summary_ko)}
              </p>
            )}

            <div className="pt-1 flex flex-wrap items-center gap-2.5">
              {!embedActive && (
                <button
                  type="button"
                  onClick={() => setEmbedActive(true)}
                  className="min-h-[38px] px-4 rounded-full bg-white hover:bg-white/90 text-[#0C0C0E] text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>인라인 재생</span>
                </button>
              )}

              <a
                href={watchUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="watch-on-youtube-link"
                className="min-h-[38px] px-4 rounded-full bg-[#1A1A1E] hover:bg-[#26262C] text-[#F5F5F2] text-[13px] font-semibold inline-flex items-center gap-1.5 transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>YouTube에서 보기</span>
              </a>

              <button
                type="button"
                onClick={() => void handleCopy()}
                className="min-h-[38px] px-3.5 rounded-full bg-transparent hover:bg-[#1A1A1E] text-[#A4A4AE] hover:text-[#F5F5F2] text-[12.5px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? '복사됨' : '링크 복사'}</span>
              </button>
            </div>
          </div>

          {memberItems.length > 0 && (
            <div className="pt-4 ed-hairline-t space-y-2.5">
              <h3 className="text-[12px] font-semibold text-[#767680] uppercase tracking-wider">
                출연 멤버
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                {memberItems.map((m) =>
                  m.profile && onNavigateMember ? (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        onClose();
                        onNavigateMember(target.groupId, m.profile!.member_id);
                      }}
                      className="inline-flex items-center gap-2 pl-1 pr-3 py-1 rounded-full bg-[#131316] hover:bg-[#1A1A1E] text-[12.5px] font-medium text-[#F5F5F2] transition-colors cursor-pointer"
                    >
                      <MemberMiniAvatar groupId={target.groupId} member={m.profile} size={22} />
                      <span>{m.name}</span>
                    </button>
                  ) : (
                    <span
                      key={m.id}
                      className="inline-flex items-center px-3 py-1 rounded-full bg-[#131316] text-[12.5px] text-[#A4A4AE]"
                    >
                      {m.name}
                    </span>
                  )
                )}
              </div>
            </div>
          )}

          {relatedTerms.length > 0 && (
            <div className="pt-4 ed-hairline-t space-y-2.5">
              <h3 className="text-[12px] font-semibold text-[#767680] uppercase tracking-wider">
                함께 보기
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                {relatedTerms.map((term) => (
                  <button
                    key={term.entry_id}
                    type="button"
                    onClick={() => {
                      if (onJumpToArchiveTerm) {
                        onClose();
                        onJumpToArchiveTerm(target.groupId, term.term_ko);
                      }
                    }}
                    className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#131316] hover:bg-[#1A1A1E] text-[12.5px] text-[#F5F5F2] transition-colors cursor-pointer"
                  >
                    {term.photo_path && (
                      <img
                        src={resolveAssetUrl(term.photo_path)}
                        alt=""
                        className="w-5 h-5 rounded-full object-cover shrink-0"
                      />
                    )}
                    <span>{term.term_ko}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {relatedVideos.length > 0 && (
            <div className="pt-4 ed-hairline-t space-y-3">
              <h3 className="text-[12px] font-semibold text-[#767680] uppercase tracking-wider">
                이어지는 영상
              </h3>
              <div className="divide-y divide-white/[0.08]">
                {relatedVideos.map((rel) => (
                  <button
                    key={rel.video_id}
                    type="button"
                    onClick={() =>
                      onSelectTarget({
                        groupId: target.groupId,
                        videoId: rel.video_id,
                        previewTitle: rel.title_ko,
                        fallbackVideo: rel,
                      })
                    }
                    className="w-full py-2.5 flex items-center gap-3.5 text-left group cursor-pointer"
                  >
                    <div className="w-[120px] shrink-0 rounded-md overflow-hidden bg-[#131316]">
                      <ThumbnailImage
                        thumbnailUrl={rel.thumbnail_url}
                        hqThumbnailUrl={rel.hq_thumbnail_url}
                        videoId={rel.video_id}
                        alt={rel.title_ko}
                        groupId={target.groupId}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13.5px] font-semibold text-[#F5F5F2] group-hover:text-white line-clamp-2 break-keep">
                        {rel.title_ko}
                      </p>
                      <p className="mt-1 text-[11.5px] text-[#767680] tabular-nums truncate">
                        {[
                          classifyProgramTag({
                            title: rel.title_ko,
                            channelName: rel.channel_name,
                            category: rel.category,
                            existingTag: rel.program_tag,
                          }),
                          formatDateDot(rel.published_at),
                          formatDurationClock(rel.duration_sec),
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default VideoPlayerModal;
