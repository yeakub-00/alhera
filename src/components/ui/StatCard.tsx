import type { ReactNode } from 'react';
import { cn } from '../../utils/cn';
import { AppCard } from './AppCard';

export interface StatCardProps {
  label: string;
  value: string;
  meta?: string;
  tone?: 'default' | 'success' | 'warning' | 'danger';
  icon?: ReactNode;
}

const VALUE_TONE_CLASSES: Record<NonNullable<StatCardProps['tone']>, string> = {
  default: 'text-[#161D19]',
  success: 'text-[#0B5D3B]',
  warning: 'text-[#92400E]',
  danger: 'text-[#B91C1C]',
};

export function StatCard({
  label,
  value,
  meta,
  tone = 'default',
  icon,
}: StatCardProps) {
  return (
    <AppCard className="p-4 flex flex-col justify-between gap-2.5">
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-medium text-[#4A524D] leading-snug">{label}</span>
        {icon && (
          <span className="text-[#666E69] shrink-0 mt-0.5" aria-hidden="true">
            {icon}
          </span>
        )}
      </div>
      <div>
        <p className={cn('text-xl sm:text-[22px] font-semibold tabular-nums-bn leading-tight', VALUE_TONE_CLASSES[tone])}>
          {value}
        </p>
        {meta && (
          <p className="mt-1 text-xs text-[#666E69] leading-snug tabular-nums-bn">{meta}</p>
        )}
      </div>
    </AppCard>
  );
}
