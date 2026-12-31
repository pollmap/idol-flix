import { Trophy } from 'lucide-react';
import type { IdolEra } from '../types/idol';
import { formatDateDot } from '../lib/formatters';

export const ERA_TYPE_DISPLAY_LABELS: Record<string, string> = {
  debut: '데뷔',
  single: '싱글',
  mini_album: '미니앨범',
  full_album: '정규앨범',
  special: '스페셜',
  unit: '유닛',
  japan_release: '일본 발매',
};

export function resolveEraTypeLabel(eraType?: string | null): string {
  if (!eraType) return '싱글 · 앨범';
  return ERA_TYPE_DISPLAY_LABELS[eraType] ?? '싱글 · 앨범';
}

export interface ChronicleTimelineViewProps {
  eras: readonly IdolEra[];
  activeEraId: string;
  onSelectEra: (eraId: string) => void;
}

/**
 * Horizontal X-axis career chronicle timeline plotting every debut, album,
 * Japanese release, and music show 1st-place win badge along the date axis.
 */
export function ChronicleTimelineView({
  eras,
  activeEraId,
  onSelectEra,
}: ChronicleTimelineViewProps) {
  if (eras.length === 0) return null;

  return (
    <div
      data-testid="chronicle-timeline"
      className="relative overflow-x-auto no-scrollbar pb-2 max-w-full"
    >
      <div className="relative inline-flex items-start gap-3 min-w-full pt-3">
        {/* Horizontal X-axis spine */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-2 right-2 top-[22px] h-px bg-white/[0.12]"
        />

        {eras.map((era) => {
          const isActive = era.era_id === activeEraId;
          const wins = era.music_show_wins_count ?? 0;
          const isJp = era.region === 'jp' || era.era_type === 'japan_release';
          const typeLabel = resolveEraTypeLabel(era.era_type);

          return (
            <button
              key={era.era_id}
              type="button"
              onClick={() => onSelectEra(era.era_id)}
              aria-pressed={isActive}
              data-testid={`timeline-node-${era.era_id}`}
              className="group relative flex flex-col items-start text-left w-[178px] sm:w-[196px] shrink-0 cursor-pointer focus:outline-none"
            >
              {/* Node dot on X-axis spine */}
              <div className="relative z-10 flex items-center gap-2 pl-1">
                <span
                  aria-hidden="true"
                  className={`w-3 h-3 rounded-full border-2 transition-transform ${
                    isActive
                      ? 'bg-white border-white scale-110'
                      : 'bg-[#0C0C0E] border-white/40 group-hover:border-white'
                  }`}
                />
                <span
                  className={`text-[11px] tabular-nums font-medium ${
                    isActive ? 'text-[#F5F5F2]' : 'text-[#767680] group-hover:text-[#A4A4AE]'
                  }`}
                >
                  {formatDateDot(era.release_date)}
                </span>
                {isJp && (
                  <span className="px-1.5 py-0.2 rounded bg-[#1A1A1E] text-[9.5px] font-semibold text-[#A4A4AE] uppercase">
                    JP
                  </span>
                )}
              </div>

              {/* Card attached under timeline node */}
              <div
                className={`mt-2.5 w-full rounded-xl p-3 transition-colors space-y-1.5 ${
                  isActive
                    ? 'bg-[#1A1A1E] text-[#F5F5F2]'
                    : 'bg-[#131316]/70 hover:bg-[#131316] text-[#A4A4AE]'
                }`}
              >
                <p className="text-[10.5px] text-[#767680] truncate">{typeLabel}</p>
                <p className="text-[13px] font-semibold leading-snug line-clamp-1 break-keep">
                  {era.title_ko}
                </p>
                <p className="text-[11.5px] text-[#767680] truncate">{era.title_track}</p>

                {(wins > 0 || (era.milestone_badges_ko && era.milestone_badges_ko.length > 0)) && (
                  <div className="pt-1 flex flex-wrap items-center gap-1">
                    {wins > 0 && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/[0.08] text-[10.5px] font-semibold text-[#F5F5F2] tabular-nums">
                        <Trophy className="w-2.5 h-2.5" />
                        <span>음방 {wins}관왕</span>
                      </span>
                    )}
                    {(era.milestone_badges_ko ?? []).slice(0, 1).map((badge) => (
                      <span
                        key={badge}
                        className="px-2 py-0.5 rounded-full bg-white/[0.05] text-[10px] text-[#A4A4AE] truncate max-w-[140px]"
                      >
                        {badge}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default ChronicleTimelineView;
