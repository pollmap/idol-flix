import { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, Play, X } from 'lucide-react';
import type { GroupId, IdolVideo, SelfVarietySeries } from '../types/idol';
import { formatDateDot, formatDurationClock, sanitizeEditorialCopy } from '../lib/formatters';
import { buildSeriesLinkPlan } from '../lib/youtubeLink';
import { ThumbnailImage } from './ThumbnailImage';
import type { PlayerTarget } from './VideoCard';

export interface EpisodeDrawerProps {
  isOpen: boolean;
  series: SelfVarietySeries | null;
  episodes: IdolVideo[];
  groupId: GroupId;
  onClose: () => void;
  onOpenPlayer: (target: PlayerTarget) => void;
}

export function EpisodeDrawer({
  isOpen,
  series,
  episodes,
  groupId,
  onClose,
  onOpenPlayer,
}: EpisodeDrawerProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setCopied(false);
  }, [series?.series_id, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !series) return null;

  const plan = buildSeriesLinkPlan(series, episodes);
  const byId = new Map(episodes.map((v) => [v.video_id, v]));
  const orderedEpisodes =
    series.episode_video_ids.length > 0
      ? series.episode_video_ids
          .map((id) => byId.get(id))
          .filter((v): v is IdolVideo => Boolean(v))
      : episodes;
  const displayEpisodes = orderedEpisodes.length > 0 ? orderedEpisodes : episodes;

  const handleCopyLink = async () => {
    const targetUrl = plan.primaryUrl ?? plan.shortShareUrl;
    if (!targetUrl) return;
    try {
      await navigator.clipboard.writeText(targetUrl);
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
      aria-label={`${series.title_ko} 회차 목록`}
      data-testid="episode-drawer"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex justify-end ed-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-[520px] h-full bg-[#0C0C0E] border-l border-white/10 flex flex-col ed-sheet-up">
        <div className="px-5 py-4 ed-hairline-b flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-[#767680] tabular-nums">
              총 {displayEpisodes.length}화
            </p>
            <h2 className="text-[18px] font-bold tracking-[-0.02em] text-[#F5F5F2] mt-0.5 break-keep">
              {series.title_ko}
            </h2>
            {series.summary_ko && (
              <p className="text-[13px] text-[#A4A4AE] mt-1.5 leading-relaxed break-keep">
                {sanitizeEditorialCopy(series.summary_ko)}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="회차 목록 닫기"
            data-testid="episode-drawer-close"
            className="w-9 h-9 rounded-full bg-[#1A1A1E] hover:bg-[#26262C] text-[#F5F5F2] inline-flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-3.5 ed-hairline-b flex flex-wrap items-center gap-2 shrink-0">
          {plan.watchListUrls.length <= 1 && plan.primaryUrl ? (
            <a
              href={plan.primaryUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[38px] px-4 rounded-full bg-white hover:bg-white/90 text-[#0C0C0E] text-[13px] font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>YouTube에서 전체 재생</span>
            </a>
          ) : (
            plan.watchListUrls.map((url, idx) => {
              const start = idx * 50 + 1;
              const end = Math.min((idx + 1) * 50, plan.totalVideos);
              return (
                <a
                  key={url}
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[38px] px-4 rounded-full bg-white hover:bg-white/90 text-[#0C0C0E] text-[13px] font-semibold inline-flex items-center gap-1.5 transition-colors tabular-nums"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>
                    {start}–{end}화 재생
                  </span>
                </a>
              );
            })
          )}

          {plan.primaryUrl && (
            <button
              type="button"
              onClick={() => void handleCopyLink()}
              className="min-h-[38px] px-3.5 rounded-full bg-[#1A1A1E] hover:bg-[#26262C] text-[#F5F5F2] text-[12.5px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? '복사됨' : '링크 복사'}</span>
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-2 divide-y divide-white/[0.08]">
          {displayEpisodes.map((ep, idx) => {
            const epNum = ep.episode_index ?? idx + 1;
            const dur = formatDurationClock(ep.duration_sec);
            const dateStr = formatDateDot(ep.published_at);
            return (
              <div key={ep.video_id} className="py-3 flex items-start gap-3.5 group">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenPlayer({
                      groupId,
                      videoId: ep.video_id,
                      previewTitle: ep.title_ko,
                      autoplay: true,
                      fallbackVideo: ep,
                    });
                  }}
                  className="relative w-[132px] shrink-0 rounded-md overflow-hidden bg-[#131316] cursor-pointer"
                >
                  <ThumbnailImage
                    thumbnailUrl={ep.thumbnail_url}
                    hqThumbnailUrl={ep.hq_thumbnail_url}
                    videoId={ep.video_id}
                    alt={ep.title_ko}
                    groupId={groupId}
                    eager
                  />
                  <span className="absolute inset-0 bg-black/25 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                    <span className="w-8 h-8 rounded-full bg-white text-[#0C0C0E] flex items-center justify-center">
                      <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                    </span>
                  </span>
                </button>

                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-semibold text-[#767680] tabular-nums">
                    EP.{epNum}
                    {dur ? ` · ${dur}` : ''}
                    {dateStr ? ` · ${dateStr}` : ''}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenPlayer({
                        groupId,
                        videoId: ep.video_id,
                        previewTitle: ep.title_ko,
                        fallbackVideo: ep,
                      });
                    }}
                    className="text-left w-full mt-0.5 cursor-pointer"
                  >
                    <h3 className="text-[13.5px] font-semibold text-[#F5F5F2] group-hover:text-white leading-snug line-clamp-2 break-keep">
                      {ep.title_ko}
                    </h3>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export default EpisodeDrawer;
