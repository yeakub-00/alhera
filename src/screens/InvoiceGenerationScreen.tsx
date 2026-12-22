import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Calendar,
  CheckCircle2,
  CheckSquare,
  FileText,
  History,
  Lock,
  Search,
  Square,
  Users,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { hasPermission } from '../auth/permissions';
import { InvoiceBatchHistoryCard, InvoiceConfirmSheet } from '../components/invoices';
import {
  AppButton,
  AppCard,
  AppInput,
  EmptyState,
  ErrorState,
  LoadingState,
  SectionHeader,
  SegmentedControl,
  StatCard,
  StatusText,
} from '../components/ui';
import { syncStudentsToFeeBackend } from '../services/feeConfigService';
import {
  fetchGeneratedInvoicesAndBatches,
  fetchInvoicePreview,
  generateMonthlyInvoices,
} from '../services/invoiceService';
import { listStudents } from '../services/studentsService';
import type { GenerateInvoicesInput, InvoicePreviewItem } from '../types';
import { formatBDT, toBengaliDigits } from '../utils/currency';
import { formatMonthYearBn } from '../utils/dates';
import { FEE_MODE_LABELS } from '../validation/feeConfigSchema';
import { billingMonthToYearMonth } from '../validation/invoiceSchema';

/**
 * Canonical first-day-of-month billing_month options (YYYY-MM-01)
 */
const BILLING_MONTH_OPTIONS = [
  '2026-11-01',
  '2026-12-01',
  '2027-01-01',
  '2027-02-01',
  '2027-03-01',
  '2027-04-01',
] as const;

type InvoiceViewTab = 'preview' | 'generated' | 'batches';

const VIEW_TABS: readonly { value: InvoiceViewTab; label: string }[] = [
  { value: 'preview', label: 'ইনভয়েস প্রিভিউ ও তৈরি' },
  { value: 'generated', label: 'তৈরিকৃত মাসিক বিল' },
  { value: 'batches', label: 'ব্যাচ ইতিহাস' },
];

const INVOICE_STATUS_BN = {
  paid: { label: 'পরিশোধিত', tone: 'success' as const },
  partial: { label: 'আংশিক পরিশোধ', tone: 'warning' as const },
  unpaid: { label: 'বকেয়া', tone: 'danger' as const },
};

export interface InvoiceGenerationScreenProps {
  onOpenStudentFeeHistory?: (studentId: string) => void;
}

export function InvoiceGenerationScreen({
  onOpenStudentFeeHistory,
}: InvoiceGenerationScreenProps = {}) {
  const { profile } = useAuth();
  const qc = useQueryClient();
  const canGenerate = hasPermission(profile?.role, 'fees:manage');

  const [billingMonth, setBillingMonth] = useState<string>('2026-12-01');
  const [activeTab, setActiveTab] = useState<InvoiceViewTab>('preview');
  const [excludedIds, setExcludedIds] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [classFilter, setClassFilter] = useState<string>('all');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);

  const handleChangeMonth = (nextMonth: string) => {
    setBillingMonth(nextMonth);
    setExcludedIds([]);
    setSubmitError(null);
  };

  const previewQuery = useQuery({
    queryKey: ['invoice-preview', billingMonth, excludedIds, profile?.role],
    queryFn: async () => {
      const students = await listStudents(profile?.role);
      await syncStudentsToFeeBackend(profile, students);
      return fetchInvoicePreview(profile, billingMonth, excludedIds);
    },
    enabled: Boolean(profile),
  });

  const generatedQuery = useQuery({
    queryKey: ['generated-invoices', billingMonth, profile?.role],
    queryFn: () => fetchGeneratedInvoicesAndBatches(profile, billingMonth),
    enabled: Boolean(profile),
  });

  const generateMutation = useMutation({
    mutationFn: (payload: GenerateInvoicesInput) => generateMonthlyInvoices(profile, payload),
    onSuccess: async (result) => {
      setSubmitError(null);
      setConfirmOpen(false);
      setExcludedIds([]);
      const monthBn = formatMonthYearBn(billingMonthToYearMonth(result.batch.billingMonth));
      setSuccessBanner(
        `${monthBn} (${result.batch.billingMonth}) এর জন্য ${toBengaliDigits(
          result.batch.generatedCount
        )} জন শিক্ষার্থীর মোট ${formatBDT(
          result.batch.totalNetPaisa
        )} টাকার মাসিক ইনভয়েস সফলভাবে তৈরি হয়েছে।`
      );
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['invoice-preview'] }),
        qc.invalidateQueries({ queryKey: ['generated-invoices'] }),
        qc.invalidateQueries({ queryKey: ['student-fee-history'] }),
        qc.invalidateQueries({ queryKey: ['arrears-report'] }),
        qc.invalidateQueries({ queryKey: ['payment-student-accounts'] }),
        qc.invalidateQueries({ queryKey: ['payment-class-summary'] }),
        qc.invalidateQueries({ queryKey: ['payment-class-students'] }),
        qc.invalidateQueries({ queryKey: ['student-fee-account'] }),
        qc.invalidateQueries({ queryKey: ['live-financial-summary'] }),
      ]);
    },
    onError: (err) => {
      setSubmitError(err instanceof Error ? err.message : 'ইনভয়েস তৈরি করা যায়নি।');
    },
  });

  const items = previewQuery.data?.items ?? [];
  const summary = previewQuery.data?.summary ?? null;

  const availableClasses = useMemo(() => {
    const set = new Set<string>();
    items.forEach((item) => set.add(item.classNameBn));
    return Array.from(set);
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (classFilter !== 'all' && item.classNameBn !== classFilter) return false;
      if (!q) return true;
      return (
        item.fullNameBn.toLowerCase().includes(q) ||
        item.studentCode.toLowerCase().includes(q) ||
        item.classNameBn.toLowerCase().includes(q)
      );
    });
  }, [items, searchQuery, classFilter]);

  const toggleExcludeStudent = (item: InvoicePreviewItem) => {
    if (!canGenerate || item.alreadyGenerated) return;
    setExcludedIds((prev) =>
      prev.includes(item.studentId)
        ? prev.filter((id) => id !== item.studentId)
        : [...prev, item.studentId]
    );
  };

  const includeAllEligible = () => {
    setExcludedIds([]);
  };

  const excludeAllEligible = () => {
    const eligibleIds = items.filter((i) => !i.alreadyGenerated).map((i) => i.studentId);
    setExcludedIds(eligibleIds);
  };

  const selectedMonthLabel = formatMonthYearBn(billingMonthToYearMonth(billingMonth));

  return (
    <div className="space-y-5">
      {/* Header & Billing Month Selector (First Day of Month: YYYY-MM-01) */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <SectionHeader
          title="মাসিক ফি বিল তৈরি"
          subtitle="শ্রেণি ফি, কাস্টম হার ও অনুমোদিত ছাড়সহ বিল প্রিভিউ ও তৈরি"
        />

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <label
            htmlFor="invoice-billing-month"
            className="text-xs font-semibold text-[#44594F] inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Calendar className="h-4 w-4 text-[#0B5D3B]" aria-hidden="true" />
            <span>বিলিং মাস:</span>
          </label>
          <select
            id="invoice-billing-month"
            value={billingMonth}
            onChange={(e) => handleChangeMonth(e.target.value)}
            className="min-h-[44px] rounded-xl bg-white border border-[#CBD7D1] px-3.5 text-sm font-semibold text-[#0F1F18] focus:outline-none focus:border-[#0B5D3B]"
          >
            {BILLING_MONTH_OPTIONS.map((dateStr) => (
              <option key={dateStr} value={dateStr}>
                {formatMonthYearBn(billingMonthToYearMonth(dateStr))} ({dateStr})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Confirmation Success Banner */}
      {successBanner && (
        <AppCard className="p-3.5 bg-[#ECFDF5] border-[#B7E2CF] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-sm font-medium text-[#0B5D3B]">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{successBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessBanner(null)}
            className="text-xs font-semibold text-[#0B5D3B] hover:underline shrink-0 cursor-pointer"
          >
            বন্ধ করুন
          </button>
        </AppCard>
      )}

      {previewQuery.isPending ? (
        <LoadingState label="লোড হচ্ছে..." rows={5} />
      ) : previewQuery.isError ? (
        <ErrorState
          title="ইনভয়েস প্রিভিউ লোড করা যায়নি"
          description={
            previewQuery.error instanceof Error
              ? previewQuery.error.message
              : 'ডাটাবেস বা সার্ভার সংযোগে সমস্যা হয়েছে।'
          }
          onRetry={() => void previewQuery.refetch()}
        />
      ) : summary ? (
        <>
          {/* Monthly Invoice Summary Card */}
          <AppCard variant="primaryGradient" className="p-5 sm:p-6">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="text-xs font-medium text-[#D1FAE5]">
                  প্রত্যাশিত মাসিক বিল ({selectedMonthLabel})
                </p>
                <p className="text-3xl sm:text-4xl font-semibold tabular-nums-bn leading-none">
                  {formatBDT(summary.totalNetPayablePaisa)}
                </p>
                <p className="text-xs text-[#D1FAE5] tabular-nums-bn pt-1">
                  মূল ফি {formatBDT(summary.totalGrossPaisa)} · ছাড়{' '}
                  {formatBDT(summary.totalWaiverPaisa)} · নির্বাচিত{' '}
                  {toBengaliDigits(summary.readyToGenerateCount)} জন
                </p>
              </div>

              {canGenerate && (
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                  <AppButton
                    variant="outline"
                    size="lg"
                    className="bg-white text-[#0B5D3B] border-white hover:bg-[#F6F7F6]"
                    disabled={summary.readyToGenerateCount === 0}
                    leftIcon={<FileText className="h-4 w-4" strokeWidth={1.75} />}
                    onClick={() => {
                      setSubmitError(null);
                      setConfirmOpen(true);
                    }}
                  >
                    {summary.readyToGenerateCount > 0
                      ? `বিল তৈরি (${toBengaliDigits(summary.readyToGenerateCount)})`
                      : 'নতুন বিল নেই'}
                  </AppButton>
                </div>
              )}
            </div>
          </AppCard>

          {/* Backend-Calculated KPI Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <StatCard
              label="তৈরির জন্য নির্বাচিত"
              value={`${toBengaliDigits(summary.readyToGenerateCount)} জন`}
              meta={`মোট সক্রিয় ${toBengaliDigits(summary.totalActiveStudents)} জন`}
              tone="success"
              icon={<Users className="h-4 w-4" strokeWidth={1.75} />}
            />
            <StatCard
              label="ইতোমধ্যে তৈরি"
              value={`${toBengaliDigits(summary.alreadyGeneratedCount)} জন`}
              meta="পুনরায় তৈরি হবে না"
              icon={<Lock className="h-4 w-4" strokeWidth={1.75} />}
            />
            <StatCard
              label="বাদ দেওয়া শিক্ষার্থী"
              value={`${toBengaliDigits(summary.excludedCount)} জন`}
              meta="এই বিল চক্রে বাদ"
              tone={summary.excludedCount > 0 ? 'warning' : 'default'}
            />
            <StatCard
              label="মোট অনুমোদিত ছাড়"
              value={formatBDT(summary.totalWaiverPaisa)}
              meta={`ওভাররাইড ${toBengaliDigits(summary.customOverrideCount)} · ছাড় ${toBengaliDigits(
                summary.waiverAppliedCount
              )} জন`}
              icon={<Wallet className="h-4 w-4" />}
            />
          </div>

          <SegmentedControl
            ariaLabel="ইনভয়েস বিভাগ"
            options={VIEW_TABS}
            value={activeTab}
            onChange={setActiveTab}
          />

          {activeTab === 'preview' && (
            <div className="space-y-3">
              {/* Search, Class Filter, and Bulk Include/Exclude Controls */}
              <div className="flex flex-col md:flex-row gap-3">
                <div className="flex-1">
                  <AppInput
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="শিক্ষার্থীর নাম, আইডি বা শ্রেণি দিয়ে খুঁজুন..."
                    leftAdornment={<Search className="h-4 w-4" />}
                  />
                </div>
                <div className="md:w-52">
                  <select
                    aria-label="শ্রেণি ফিল্টার"
                    value={classFilter}
                    onChange={(e) => setClassFilter(e.target.value)}
                    className="w-full min-h-[48px] rounded-xl bg-white border border-[#CBD7D1] px-3.5 text-sm font-medium text-[#0F1F18] focus:outline-none focus:border-[#0B5D3B]"
                  >
                    <option value="all">সকল শ্রেণি</option>
                    {availableClasses.map((cls) => (
                      <option key={cls} value={cls}>
                        {cls}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {canGenerate && items.some((i) => !i.alreadyGenerated) && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#44594F]">
                  <span>
                    যেকোনো সক্রিয় শিক্ষার্থীকে এই মাসের ইনভয়েস থেকে বাদ দিতে টিক চিহ্ন তুলে দিন।
                  </span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={includeAllEligible}
                      className="font-semibold text-[#0B5D3B] hover:underline cursor-pointer"
                    >
                      সকলকে অন্তর্ভুক্ত করুন
                    </button>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={excludeAllEligible}
                      className="font-semibold text-[#687C72] hover:text-[#0F1F18] hover:underline cursor-pointer"
                    >
                      সকলকে বাদ দিন
                    </button>
                  </div>
                </div>
              )}

              {filteredItems.length === 0 ? (
                <EmptyState
                  title="কোনো সক্রিয় শিক্ষার্থী পাওয়া যায়নি"
                  description="অনুসন্ধান পরিবর্তন করুন অথবা সক্রিয় শিক্ষার্থী নিবন্ধন করুন।"
                />
              ) : (
                <AppCard padded={false} className="divide-y divide-[#EDF2EF] overflow-hidden">
                  {filteredItems.map((item) => {
                    const isFullWaiver =
                      item.feeMode === 'full_waiver' || item.waiverType === 'full';
                    const isPartialWaiver = item.waiverType === 'partial';

                    const feeDescriptor = isFullWaiver
                      ? 'সম্পূর্ণ মওকুফ (৳ ০)'
                      : isPartialWaiver
                        ? `${FEE_MODE_LABELS[item.feeMode]} · ছাড় ${formatBDT(item.waiverPaisa)}`
                        : FEE_MODE_LABELS[item.feeMode];

                    const isSelected = !item.alreadyGenerated && !item.isExcluded;

                    return (
                      <div
                        key={item.studentId}
                        className={`px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                          item.isExcluded ? 'bg-[#F8FAF9] opacity-70' : 'hover:bg-[#F2F6F4]/60'
                        }`}
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          {item.alreadyGenerated ? (
                            <div
                              className="mt-0.5 h-11 w-11 rounded-xl bg-[#ECFDF5] text-[#0B5D3B] flex items-center justify-center shrink-0"
                              title="ইতোমধ্যে ইনভয়েস তৈরি হয়েছে"
                            >
                              <Lock className="h-4 w-4" aria-hidden="true" />
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={!canGenerate}
                              onClick={() => toggleExcludeStudent(item)}
                              aria-label={
                                isSelected
                                  ? `${item.fullNameBn} কে বিল থেকে বাদ দিন`
                                  : `${item.fullNameBn} কে বিলে অন্তর্ভুক্ত করুন`
                              }
                              className="h-11 w-11 rounded-xl flex items-center justify-center shrink-0 text-[#0B5D3B] hover:bg-[#ECFDF5] disabled:opacity-50 cursor-pointer"
                            >
                              {isSelected ? (
                                <CheckSquare className="h-5 w-5" aria-hidden="true" />
                              ) : (
                                <Square className="h-5 w-5 text-[#687C72]" aria-hidden="true" />
                              )}
                            </button>
                          )}

                          <div className="min-w-0">
                            <p className="text-[15px] font-medium text-[#161D19] truncate">
                              {item.fullNameBn}
                            </p>
                            <p className="mt-0.5 text-xs text-[#666E69] truncate tabular-nums-bn">
                              {item.studentCode} · {item.classNameBn} · {feeDescriptor}
                            </p>
                            <p className="mt-0.5 text-xs text-[#666E69] tabular-nums-bn">
                              মূল ফি {formatBDT(item.grossFeePaisa)}
                              {item.waiverPaisa > 0
                                ? ` − ছাড় ${formatBDT(item.waiverPaisa)}`
                                : ''}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-3 pl-14 sm:pl-0 shrink-0">
                          <div className="text-left sm:text-right space-y-0.5">
                            <p className="text-base font-bold text-[#0F1F18] tabular-nums-bn">
                              {formatBDT(item.netPayablePaisa)}
                            </p>
                            {item.alreadyGenerated ? (
                              <StatusText tone="success" label="ইতোমধ্যে তৈরি (লকড)" />
                            ) : item.isExcluded ? (
                              <StatusText tone="warning" label="বাদ দেওয়া হয়েছে" />
                            ) : (
                              <StatusText tone="neutral" label="তৈরির জন্য প্রস্তুত" />
                            )}
                          </div>

                          {onOpenStudentFeeHistory && (
                            <AppButton
                              variant="outline"
                              size="md"
                              leftIcon={<History className="h-4 w-4" />}
                              onClick={() => onOpenStudentFeeHistory(item.studentId)}
                            >
                              ইতিহাস
                            </AppButton>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </AppCard>
              )}
            </div>
          )}

          {activeTab === 'generated' && (
            <div className="space-y-3">
              {generatedQuery.isPending ? (
                <LoadingState label="তৈরিকৃত মাসিক বিল লোড হচ্ছে..." rows={4} />
              ) : (generatedQuery.data?.invoices.length ?? 0) === 0 ? (
                <EmptyState
                  title={`${selectedMonthLabel} এর কোনো বিল তৈরি হয়নি`}
                  description="প্রিভিউ ট্যাব থেকে সক্রিয় শিক্ষার্থীদের বিল যাচাই করে এক ক্লিকে তৈরি করুন।"
                  icon={<FileText className="h-6 w-6" />}
                  actionLabel="প্রিভিউ দেখুন"
                  onAction={() => setActiveTab('preview')}
                />
              ) : (
                <AppCard padded={false} className="divide-y divide-[#EDF2EF] overflow-hidden">
                  {generatedQuery.data!.invoices.map((inv) => {
                    const statusMeta = INVOICE_STATUS_BN[inv.status];
                    return (
                      <div
                        key={inv.id}
                        className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                      >
                        <div className="min-w-0">
                          <p className="text-[15px] font-semibold text-[#0F1F18] truncate">
                            {inv.fullNameBn}
                          </p>
                          <p className="mt-0.5 text-xs text-[#687C72] truncate tabular-nums-bn">
                            {inv.studentCode} · {inv.classNameBn} · বিলিং তারিখ {inv.billingMonth} ·
                            মূল {formatBDT(inv.grossFeePaisa)} · ছাড় {formatBDT(inv.waiverPaisa)}
                          </p>
                        </div>
                        <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                          <div className="text-left sm:text-right space-y-0.5">
                            <p className="text-sm font-bold text-[#0B5D3B] tabular-nums-bn">
                              {formatBDT(inv.netPayablePaisa)}
                            </p>
                            <StatusText tone={statusMeta.tone} label={statusMeta.label} />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </AppCard>
              )}
            </div>
          )}

          {activeTab === 'batches' && (
            <InvoiceBatchHistoryCard batches={generatedQuery.data?.batches ?? []} />
          )}

          <InvoiceConfirmSheet
            open={confirmOpen}
            summary={summary}
            excludedStudentIds={excludedIds}
            isSubmitting={generateMutation.isPending}
            submitError={submitError}
            onClose={() => setConfirmOpen(false)}
            onConfirm={(payload) => generateMutation.mutate(payload)}
          />
        </>
      ) : null}
    </div>
  );
}
