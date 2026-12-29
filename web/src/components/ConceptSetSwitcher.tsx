import type { ConceptSet, GroupConceptSets, GroupId } from '../types/idol';
import { formatDateDot } from '../lib/formatters';

export interface ConceptSetSwitcherProps {
  groupId: GroupId;
  conceptSets?: GroupConceptSets | null;
  activeSet: ConceptSet | null;
  onSelectSet: (setId: string) => void;
  compact?: boolean;
}

/**
 * Clean editorial concept switcher allowing fans to switch all members of a group
 * simultaneously to the same official concept / era portrait shoot.
 */
export function ConceptSetSwitcher({
  groupId,
  conceptSets,
  activeSet,
  onSelectSet,
  compact = false,
}: ConceptSetSwitcherProps) {
  if (!conceptSets || conceptSets.sets.length === 0) {
    return null;
  }

  return (
    <div
      data-testid={`concept-set-switcher-${groupId}`}
      className={`flex flex-col gap-2 min-w-0 max-w-full ${
        compact ? 'py-1' : 'sm:flex-row sm:items-center justify-between py-2'
      }`}
    >
      <div className="flex items-center gap-2 min-w-0 shrink-0">
        <span className="text-[12px] font-medium text-[#767680] whitespace-nowrap">
          컨셉별 프로필
        </span>
        {activeSet?.date && (
          <span className="text-[11.5px] text-[#767680] tabular-nums whitespace-nowrap">
            · {formatDateDot(activeSet.date)}
          </span>
        )}
      </div>

      <div
        role="tablist"
        aria-label="컨셉별 프로필 전환"
        className={
          compact
            ? 'flex flex-wrap items-center gap-1.5 max-w-full min-w-0'
            : 'flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 max-w-full min-w-0'
        }
      >
        {conceptSets.sets.map((set) => {
          const isActive = activeSet?.set_id === set.set_id;
          return (
            <button
              key={set.set_id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onSelectSet(set.set_id)}
              data-testid={`concept-set-btn-${set.set_id}`}
              className={`rounded-full font-medium transition-colors cursor-pointer ${
                compact
                  ? 'px-2.5 py-1 text-[11.5px] leading-snug max-w-full break-keep text-left'
                  : 'px-3 py-1 text-[12px] whitespace-nowrap shrink-0'
              } ${
                isActive
                  ? 'bg-white text-[#0C0C0E]'
                  : 'bg-[#131316] text-[#A4A4AE] hover:text-[#F5F5F2] hover:bg-[#1A1A1E]'
              }`}
            >
              {set.title_ko}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default ConceptSetSwitcher;
