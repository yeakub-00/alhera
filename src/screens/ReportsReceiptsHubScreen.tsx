import { BarChart3, Receipt } from 'lucide-react';
import type { ReportsSubTab } from '../types';
import { cn } from '../utils/cn';
import { ReceiptHistoryScreen } from './ReceiptHistoryScreen';
import { ReportsScreen } from './ReportsScreen';

export interface ReportsReceiptsHubScreenProps {
  activeSubTab: ReportsSubTab;
  onChangeSubTab: (tab: ReportsSubTab) => void;
  onNavigateToCollect?: () => void;
}

const SUB_TABS: readonly {
  key: ReportsSubTab;
  labelBn: string;
  icon: typeof Receipt;
}[] = [
  { key: 'receipts', labelBn: 'রসিদ ও পিডিএফ', icon: Receipt },
  { key: 'summary', labelBn: 'আয়-ব্যয় ও ক্যাশবুক', icon: BarChart3 },
];

export function ReportsReceiptsHubScreen({
  activeSubTab,
  onChangeSubTab,
  onNavigateToCollect,
}: ReportsReceiptsHubScreenProps) {
  return (
    <div className="space-y-5">
      {/* Clean Underline Sub-Navigation */}
      <div
        role="tablist"
        aria-label="রসিদ ও রিপোর্ট উপ-বিভাগ"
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

      {activeSubTab === 'receipts' ? (
        <ReceiptHistoryScreen onNavigateToCollect={onNavigateToCollect} />
      ) : (
        <ReportsScreen />
      )}
    </div>
  );
}
