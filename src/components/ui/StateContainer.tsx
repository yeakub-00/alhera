import type { ReactNode } from 'react';
import { AlertTriangle, Inbox, RefreshCw } from 'lucide-react';
import { AppButton } from './AppButton';
import { AppCard } from './AppCard';

export function LoadingState({
  label = 'তথ্য লোড হচ্ছে',
  rows = 3,
}: {
  label?: string;
  rows?: number;
}) {
  return (
    <div className="space-y-4" role="status" aria-live="polite" aria-label={label}>
      <AppCard className="p-5 space-y-3">
        <div className="h-3.5 w-28 rounded bg-[#E3E6E4]" />
        <div className="h-8 w-44 rounded bg-[#E3E6E4]" />
        <div className="h-3 w-56 rounded bg-[#F1F2F1]" />
      </AppCard>
      <AppCard padded={false} className="divide-y divide-[#ECEFED]">
        {Array.from({ length: rows }).map((_, index) => (
          <div key={index} className="p-4 flex items-center gap-3.5">
            <div className="h-10 w-10 rounded-[10px] bg-[#E3E6E4] shrink-0" />
            <div className="flex-1 space-y-2">
              <div className="h-3.5 w-36 rounded bg-[#E3E6E4]" />
              <div className="h-3 w-24 rounded bg-[#F1F2F1]" />
            </div>
            <div className="h-4 w-16 rounded bg-[#E3E6E4]" />
          </div>
        ))}
      </AppCard>
      <p className="text-center text-xs text-[#666E69]">{label}</p>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  icon,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  icon?: ReactNode;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <AppCard className="py-10 px-6 text-center flex flex-col items-center">
      <div className="h-11 w-11 rounded-[10px] bg-[#F1F2F1] text-[#666E69] flex items-center justify-center mb-4">
        {icon ?? <Inbox className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />}
      </div>
      <h3 className="text-base font-semibold text-[#161D19]">{title}</h3>
      <p className="mt-1.5 max-w-sm text-sm text-[#4A524D] leading-relaxed">
        {description}
      </p>
      {actionLabel && onAction && (
        <div className="mt-5">
          <AppButton onClick={onAction}>{actionLabel}</AppButton>
        </div>
      )}
    </AppCard>
  );
}

export function ErrorState({
  title = 'তথ্য আনতে সমস্যা হয়েছে',
  description = 'সার্ভার বা ইন্টারনেট সংযোগে সাময়িক ত্রুটি দেখা দিয়েছে। অনুগ্রহ করে পুনরায় চেষ্টা করুন।',
  onRetry,
}: {
  title?: string;
  description?: string;
  onRetry?: () => void;
}) {
  return (
    <AppCard className="py-10 px-6 text-center flex flex-col items-center border-[#FECACA] bg-[#FEF2F2]/40">
      <div className="h-11 w-11 rounded-[10px] bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center mb-4">
        <AlertTriangle className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
      </div>
      <h3 className="text-base font-semibold text-[#161D19]">{title}</h3>
      <p className="mt-1.5 max-w-sm text-sm text-[#4A524D] leading-relaxed">
        {description}
      </p>
      {onRetry && (
        <div className="mt-5">
          <AppButton
            variant="outline"
            onClick={onRetry}
            leftIcon={<RefreshCw className="h-4 w-4" />}
          >
            পুনরায় চেষ্টা করুন
          </AppButton>
        </div>
      )}
    </AppCard>
  );
}
