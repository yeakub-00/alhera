import { BadgePercent, FileText, SlidersHorizontal } from 'lucide-react';
import type { BillingSubTab } from '../types';
import { cn } from '../utils/cn';
import { FeeConfigScreen } from './FeeConfigScreen';
import { InvoiceGenerationScreen } from './InvoiceGenerationScreen';
import { WaiverArrearsScreen } from './WaiverArrearsScreen';

export interface BillingHubScreenProps {
  activeSubTab: BillingSubTab;
  onChangeSubTab: (tab: BillingSubTab) => void;
  initialStudentHistoryId?: string | null;
  onClearInitialStudentHistory?: () => void;
  onOpenStudentFeeHistory: (studentId: string) => void;
  onNavigateToCollect?: () => void;
}

const SUB_TABS: readonly {
  key: BillingSubTab;
  labelBn: string;
  icon: typeof BadgePercent;
}[] = [
  { key: 'arrears', labelBn: 'বকেয়া ও ছাড়', icon: BadgePercent },
  { key: 'invoices', labelBn: 'মাসিক বিল তৈরি', icon: FileText },
  { key: 'fees', labelBn: 'ফি কাঠামো', icon: SlidersHorizontal },
];

export function BillingHubScreen({
  activeSubTab,
  onChangeSubTab,
  initialStudentHistoryId,
  onClearInitialStudentHistory,
  onOpenStudentFeeHistory,
  onNavigateToCollect,
}: BillingHubScreenProps) {
  return (
    <div className="space-y-5">
      {/* Clean Underline Sub-Navigation */}
      <div
        role="tablist"
        aria-label="বিল ও বকেয়া উপ-বিভাগ"
        className="flex items-center gap-1 border-b border-[#E3E6E4] overflow-x-auto no-scrollbar"
      >
        {SUB_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeSubTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onChangeSubTab(tab.key)}
              className={cn(
                'min-h-[44px] px-4 py-2.5 inline-flex items-center gap-2 text-sm font-medium whitespace-nowrap border-b-2 -mb-px transition-colors cursor-pointer',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D3B]/30',
                isActive
                  ? 'border-[#0B5D3B] text-[#0B5D3B]'
                  : 'border-transparent text-[#666E69] hover:text-[#161D19] hover:border-[#CFD4D1]'
              )}
            >
              <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>{tab.labelBn}</span>
            </button>
          );
        })}
      </div>

      {/* Active Sub-Screen */}
      {activeSubTab === 'arrears' && (
        <WaiverArrearsScreen onNavigateToCollect={onNavigateToCollect} />
      )}
      {activeSubTab === 'invoices' && (
        <InvoiceGenerationScreen onOpenStudentFeeHistory={onOpenStudentFeeHistory} />
      )}
      {activeSubTab === 'fees' && (
        <FeeConfigScreen
          initialStudentHistoryId={initialStudentHistoryId}
          onClearInitialStudentHistory={onClearInitialStudentHistory}
          onOpenInvoiceGeneration={() => onChangeSubTab('invoices')}
        />
      )}
    </div>
  );
}
