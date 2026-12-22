import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowUpRight,
  Banknote,
  Clock,
  FileText,
  Receipt,
  RefreshCw,
  Smartphone,
  Users,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { canAccessRoute, hasPermission } from '../auth/permissions';
import { ReceiptViewerModal } from '../components/receipts';
import {
  AppButton,
  AppCard,
  EmptyState,
  ErrorState,
  ListRow,
  LoadingState,
  SectionHeader,
  StatCard,
  StatusText,
} from '../components/ui';
import { fetchLiveFinancialSummary } from '../services/dashboardReportService';
import type {
  BillingSubTab,
  IssuedReceiptRecord,
  ReportsSubTab,
  TabRoute,
} from '../types';
import { formatBDT, formatPercentBn, toBengaliDigits } from '../utils/currency';
import { formatShortDateBn } from '../utils/dates';
import { PAYMENT_METHOD_LABELS } from '../validation/paymentSchema';

export interface DashboardScreenProps {
  onNavigate: (tab: TabRoute, subTab?: BillingSubTab | ReportsSubTab) => void;
}

export function DashboardScreen({ onNavigate }: DashboardScreenProps) {
  const { profile } = useAuth();
  const [selectedReceipt, setSelectedReceipt] = useState<IssuedReceiptRecord | null>(null);

  const canCollectPayments = hasPermission(profile?.role, 'payments:collect');
  const canGenerateInvoices = canAccessRoute(profile?.role, 'billing');

  const summaryQuery = useQuery({
    queryKey: ['live-financial-summary', profile?.role],
    queryFn: () => fetchLiveFinancialSummary(profile),
    enabled: Boolean(profile),
  });

  const data = summaryQuery.data;

  return (
    <div className="space-y-6">
      {/* Refresh Action */}
      <div className="flex justify-end -mb-2">
        <AppButton
          variant="ghost"
          size="md"
          leftIcon={
            <RefreshCw
              className={`h-4 w-4 ${summaryQuery.isFetching ? 'animate-spin' : ''}`}
              strokeWidth={1.75}
            />
          }
          onClick={() => void summaryQuery.refetch()}
        >
          হালনাগাদ
        </AppButton>
      </div>

      {summaryQuery.isPending ? (
        <LoadingState label="লাইভ আর্থিক সারসংক্ষেপ লোড হচ্ছে..." rows={4} />
      ) : summaryQuery.isError || !data ? (
        <ErrorState
          title="ড্যাশবোর্ডের তথ্য পাওয়া যায়নি"
          description={
            summaryQuery.error instanceof Error
              ? summaryQuery.error.message
              : 'ডাটাবেস থেকে আদায়ের তথ্য আনতে সমস্যা হয়েছে। অনুগ্রহ করে পুনরায় চেষ্টা করুন।'
          }
          onRetry={() => void summaryQuery.refetch()}
        />
      ) : data.totalStudentsCount === 0 ? (
        <EmptyState
          title="এখনো কোনো শিক্ষার্থী নিবন্ধিত নেই"
          description="মাসিক ফি আদায় শুরু করতে প্রথমে শিক্ষার্থীদের তালিকা এবং প্রত্যেক শিক্ষার্থীর নির্ধারিত মাসিক ফি যুক্ত করুন।"
          actionLabel="শিক্ষার্থী বিভাগে যান"
          onAction={() => onNavigate('students')}
        />
      ) : (
        <>
          {/* Primary Collection Ledger Card */}
          <AppCard variant="primaryGradient" className="p-5 sm:p-6">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-5">
              <div>
                <p className="text-sm text-[#D1FAE5]">
                  মোট নিট আদায়কৃত ফি
                </p>
                <p className="mt-1.5 text-3xl sm:text-4xl font-semibold tabular-nums-bn leading-none">
                  {formatBDT(data.totalCollectedPaisa)}
                </p>
                <p className="mt-2.5 text-sm text-[#D1FAE5]/95 tabular-nums-bn">
                  মোট প্রাপ্য {formatBDT(data.totalPayablePaisa)} · আদায়ের হার{' '}
                  {data.totalPayablePaisa === 0 && data.totalCollectedPaisa === 0
                    ? '—'
                    : formatPercentBn(data.collectionPercent)}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {canCollectPayments && (
                  <AppButton
                    variant="outline"
                    className="bg-white text-[#0B5D3B] border-white hover:bg-[#F6F7F6]"
                    leftIcon={<Wallet className="h-4 w-4" strokeWidth={1.75} />}
                    onClick={() => onNavigate('collect')}
                  >
                    ফি আদায়
                  </AppButton>
                )}
                {canGenerateInvoices && (
                  <AppButton
                    variant="ghost"
                    className="text-white hover:bg-white/15"
                    leftIcon={<FileText className="h-4 w-4" strokeWidth={1.75} />}
                    onClick={() => onNavigate('billing', 'invoices')}
                  >
                    মাসিক বিল
                  </AppButton>
                )}
              </div>
            </div>

            {/* Clean Progress Bar */}
            <div className="mt-6">
              <div className="h-2 w-full rounded-[4px] bg-white/20 overflow-hidden">
                <div
                  className="h-full rounded-[4px] bg-[#A7F3D0] transition-[transform,width] duration-300"
                  style={{
                    width: `${Math.min(100, Math.round(data.collectionPercent))}%`,
                  }}
                />
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm text-[#D1FAE5] tabular-nums-bn">
                <span>পরিশোধিত {toBengaliDigits(data.paidInvoiceCount)} টি</span>
                <span aria-hidden="true">·</span>
                <span>আংশিক {toBengaliDigits(data.partialInvoiceCount)} টি</span>
                <span aria-hidden="true">·</span>
                <span>বকেয়া {toBengaliDigits(data.unpaidInvoiceCount)} টি</span>
                {data.fullyWaivedCount > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>মওকুফ {toBengaliDigits(data.fullyWaivedCount)} টি</span>
                  </>
                )}
              </div>
            </div>
          </AppCard>

          {/* 4-Column Live Financial Breakdown Grid */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <StatCard
              label="মোট বকেয়া"
              value={formatBDT(data.totalDuePaisa)}
              meta={`${toBengaliDigits(data.dueStudentCount)} জন শিক্ষার্থীর বকেয়া`}
              tone="warning"
              icon={<Clock className="h-4 w-4" />}
            />
            <StatCard
              label="নগদ রসিদ আদায়"
              value={formatBDT(data.cashCollectedPaisa)}
              meta="সরাসরি অফিসে গৃহীত"
              tone="success"
              icon={<Banknote className="h-4 w-4" />}
            />
            <StatCard
              label="ডিজিটাল রসিদ আদায়"
              value={formatBDT(data.digitalCollectedPaisa)}
              meta="বিকাশ · নগদ · ব্যাংক"
              tone="default"
              icon={<Smartphone className="h-4 w-4" />}
            />
            <StatCard
              label="সক্রিয় শিক্ষার্থী"
              value={`${toBengaliDigits(data.activeStudentsCount)} জন`}
              meta={`মোট নিবন্ধিত ${toBengaliDigits(data.totalStudentsCount)} জন`}
              tone="default"
              icon={<Users className="h-4 w-4" />}
            />
          </div>

          {/* Recent Receipts Full-Width Ledger */}
          <div className="space-y-3">
            <SectionHeader
              title="সাম্প্রতিক ফি রসিদ"
              subtitle="রসিদে ক্লিক করে প্রিন্ট বা পিডিএফ দেখুন"
              action={
                <button
                  type="button"
                  onClick={() => onNavigate('reports', 'receipts')}
                  className="inline-flex items-center gap-1 text-sm font-medium text-[#0B5D3B] hover:underline cursor-pointer whitespace-nowrap"
                >
                  <span>সব রসিদ</span>
                  <ArrowUpRight className="h-4 w-4" strokeWidth={1.75} />
                </button>
              }
            />
            {data.recentReceipts.length === 0 ? (
              <EmptyState
                title="এখনো কোনো ফি রসিদ ইস্যু হয়নি"
                description="ফি আদায় হলে প্রতিটি রসিদ এখানে যুক্ত হবে"
                icon={<Receipt className="h-5 w-5" strokeWidth={1.75} />}
              />
            ) : (
              <AppCard padded={false} className="divide-y divide-[#ECEFED] overflow-hidden">
                {data.recentReceipts.slice(0, 6).map((rcpt) => (
                  <ListRow
                    key={rcpt.id}
                    onClick={() => setSelectedReceipt(rcpt)}
                    showChevron
                    title={rcpt.studentNameBn}
                    subtitle={`${rcpt.receiptNumber} · ${PAYMENT_METHOD_LABELS[rcpt.paymentMethod]} · ${formatShortDateBn(
                      rcpt.paymentDateIso.slice(0, 10)
                    )}`}
                    leading={
                      <div className="h-9 w-9 rounded-[8px] bg-[#F1F2F1] text-[#4A524D] flex items-center justify-center font-medium text-base">
                        ৳
                      </div>
                    }
                    trailing={
                      <div className="space-y-0.5">
                        <p className="text-sm font-semibold text-[#0B5D3B] tabular-nums-bn">
                          {formatBDT(rcpt.amountReceivedPaisa)}
                        </p>
                        <StatusText tone="success" label="গৃহীত" />
                      </div>
                    }
                  />
                ))}
              </AppCard>
            )}
          </div>
        </>
      )}

      <ReceiptViewerModal
        receipt={selectedReceipt}
        onClose={() => setSelectedReceipt(null)}
      />
    </div>
  );
}
