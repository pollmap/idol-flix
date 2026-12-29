export interface SortOption<T extends string> {
  id: T;
  label: string;
}

export interface SortPillGroupProps<T extends string> {
  options: ReadonlyArray<SortOption<T>>;
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
  testIdPrefix: string;
  size?: 'sm' | 'md';
}

/**
 * Clean editorial sort control shared across Feed, Discography, Stages,
 * Fancams, Photo Gallery, Member Detail, and Search views.
 */
export function SortPillGroup<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  testIdPrefix,
  size = 'md',
}: SortPillGroupProps<T>) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      data-testid={testIdPrefix}
      className="inline-flex items-center gap-1 overflow-x-auto no-scrollbar max-w-full min-w-0"
    >
      {options.map((opt) => {
        const active = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(opt.id)}
            data-testid={`${testIdPrefix}-${opt.id}`}
            className={`rounded-full font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              size === 'sm' ? 'px-2.5 py-1 text-[11.5px]' : 'px-3 py-1.5 text-[12px]'
            } ${
              active
                ? 'bg-white text-[#0C0C0E]'
                : 'bg-[#131316] text-[#A4A4AE] hover:text-[#F5F5F2] hover:bg-[#1A1A1E]'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export default SortPillGroup;
