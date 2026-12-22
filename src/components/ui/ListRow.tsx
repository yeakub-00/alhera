import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { cn } from '../../utils/cn';

export interface ListRowProps {
  title: string;
  subtitle?: string;
  leading?: ReactNode;
  trailing?: ReactNode;
  showChevron?: boolean;
  onClick?: () => void;
  className?: string;
}

export function ListRow({
  title,
  subtitle,
  leading,
  trailing,
  showChevron = false,
  onClick,
  className,
}: ListRowProps) {
  const interactive = Boolean(onClick);
  const Element = interactive ? 'button' : 'div';

  return (
    <Element
      type={interactive ? 'button' : undefined}
      onClick={onClick}
      className={cn(
        'w-full min-h-[60px] px-4 py-3 flex items-center gap-3.5 text-left transition-colors duration-150',
        interactive &&
          'hover:bg-[#F6F7F6] active:bg-[#EFF1F0] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0B5D3B]',
        className
      )}
    >
      {leading && <div className="shrink-0">{leading}</div>}
      <div className="min-w-0 flex-1">
        <p className="text-[15px] font-medium text-[#161D19] truncate">{title}</p>
        {subtitle && (
          <p className="mt-0.5 text-xs text-[#666E69] truncate tabular-nums-bn">{subtitle}</p>
        )}
      </div>
      {trailing && <div className="shrink-0 text-right">{trailing}</div>}
      {showChevron && (
        <ChevronRight className="h-4 w-4 text-[#808883] shrink-0" strokeWidth={1.75} aria-hidden="true" />
      )}
    </Element>
  );
}
