import type { SelectOption } from '../../types';
import { cn } from '../../utils/cn';

export interface SegmentedControlProps<T extends string> {
  options: readonly SelectOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  className?: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  className,
}: SegmentedControlProps<T>) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        'inline-flex items-center gap-1 rounded-[10px] bg-[#ECEFED] p-1 overflow-x-auto scrollbar-none max-w-full',
        className
      )}
    >
      {options.map((option) => {
        const isActive = option.value === value;
        return (
          <button
            key={option.value}
            role="tab"
            type="button"
            aria-selected={isActive}
            onClick={() => onChange(option.value)}
            className={cn(
              'min-h-[38px] px-3.5 py-1.5 text-sm font-medium rounded-[6px] transition-[background-color,color] duration-150 whitespace-nowrap shrink-0 cursor-pointer',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D3B]',
              isActive
                ? 'bg-white text-[#161D19] shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                : 'text-[#4A524D] hover:text-[#161D19]'
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
