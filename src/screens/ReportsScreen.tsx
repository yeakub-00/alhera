import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Trash2,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { useFirebaseSync } from '../auth/FirebaseSyncContext';
import { hasPermission } from '../auth/permissions';
import { ReceiptViewerModal } from '../components/receipts';
import {
  AppButton,
  AppCard,
  AppInput,
  BottomSheet,
  CurrencyInput,
  EmptyState,
  ErrorState,
  ListRow,
  LoadingState,
  SectionHeader,
  SegmentedControl,
  StatCard,
  StatusText,
} from '../components/ui';
import { fetchLiveFinancialSummary } from '../services/dashboardReportService';
import {
  createExpenseVoucher,
  deleteExpenseVoucher,
  fetchCashbookReport,
  fetchExpenses,
} from '../services/expenseService';
import type { CollectionPaymentMethod, IssuedReceiptRecord } from '../types';
import {
  EXPENSE_CATEGORY_LABELS,
  EXPENSE_CATEGORY_OPTIONS,
  type CreateExpenseInput,
  type ExpenseCategoryKey,
  type ExpenseRecord,
} from '../types/expenses';
import {
  bdtToPaisa,
  formatBDT,
  formatPercentBn,
  normalizeNumericInput,
  toBengaliDigits,
} from '../utils/currency';
import { formatMonthYearBn, formatShortDateBn } from '../utils/dates';
import { exportCashbookToExcel, printCashbookA4 } from '../utils/reportExportHelper';
import { PAYMENT_METHOD_LABELS } from '../validation/paymentSchema';

type DatePreset = 'today' | 'month' | 'all' | 'custom';
type ReportSubSection = 'cashbook' | 'expenses' | 'overview';

const DATE_PRESET_OPTIONS: readonly { value: DatePreset; label: string }[] = [
  { value: 'today', label: 'আজকের দৈনিক' },
  { value: 'month', label: 'এই মাস' },
  { value: 'all', label: 'সকল সময়' },
  { value: 'custom', label: 'নির্দিষ্ট তারিখ' },
];

const REPORT_SECTION_OPTIONS: readonly { value: ReportSubSection; label: string }[] = [
  { value: 'cashbook', label: 'ক্যাশবুক লেজার' },
  { value: 'expenses', label: 'খরচের ভাউচার' },
  { value: 'overview', label: 'ফি সংগ্রহ খতিয়ান' },
];

const EXPENSE_PAYMENT_METHODS: readonly {
  value: CollectionPaymentMethod;
  label: string;
}[] = [
  { value: 'cash', label: 'নগদ' },
  { value: 'bkash', label: 'বিকাশ' },
  { value: 'nagad', label: 'নগদ (অ্যাপ)' },
  { value: 'bank', label: 'ব্যাংক' },
  { value: 'other', label: 'অন্যান্য' },
];

function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function getMonthStartIso(): string {
  return `${getTodayIso().slice(0, 7)}-01`;
}

export function ReportsScreen() {
  const { profile } = useAuth();
  const { scheduleCloudPush } = useFirebaseSync();
  const qc = useQueryClient();

  const canCreateExpense = hasPermission(profile?.role, 'payments:collect');
  const canDeleteExpense = hasPermission(profile?.role, 'settings:manage');

  const [datePreset, setDatePreset] = useState<DatePreset>('month');
  const [customFrom, setCustomFrom] = useState<string>(getMonthStartIso);
  const [customTo, setCustomTo] = useState<string>(getTodayIso);
  const [activeSection, setActiveSection] = useState<ReportSubSection>('cashbook');

  const [expSearch, setExpSearch] = useState('');
  const [expCategoryFilter, setExpCategoryFilter] = useState<string>('all');

  const [selectedReceipt, setSelectedReceipt] = useState<IssuedReceiptRecord | null>(null);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [printPageUrl, setPrintPageUrl] = useState<string | null>(null);
  const [busyExport, setBusyExport] = useState<'excel' | 'print' | null>(null);

  // Add Expense BottomSheet State
  const [expenseSheetOpen, setExpenseSheetOpen] = useState(false);
  const [expDate, setExpDate] = useState<string>(getTodayIso);
  const [expCategory, setExpCategory] = useState<ExpenseCategoryKey>('boarding_bazar');
  const [expTitle, setExpTitle] = useState('');
  const [expAmountStr, setExpAmountStr] = useState('');
  const [expMethod, setExpMethod] = useState<CollectionPaymentMethod>('cash');
  const [expPaidTo, setExpPaidTo] = useState('');
  const [expNote, setExpNote] = useState('');
  const [expFormError, setExpFormError] = useState<string | null>(null);

  // Delete Confirmation BottomSheet State
  const [deletingExpense, setDeletingExpense] = useState<ExpenseRecord | null>(null);

  const { activeDateFrom, activeDateTo, periodLabelBn } = useMemo(() => {
    const today = getTodayIso();
    const monthStart = getMonthStartIso();
    if (datePreset === 'today') {
      return {
        activeDateFrom: today,
        activeDateTo: today,
        periodLabelBn: `আজকের দৈনিক (${formatShortDateBn(today)})`,
      };
    }
    if (datePreset === 'month') {
      return {
        activeDateFrom: monthStart,
        activeDateTo: today,
        periodLabelBn: `মাসিক হিসাব (${formatMonthYearBn(today.slice(0, 7))})`,
      };
    }
    if (datePreset === 'custom') {
      return {
        activeDateFrom: customFrom || undefined,
        activeDateTo: customTo || undefined,
        periodLabelBn:
          customFrom || customTo
            ? `${customFrom ? formatShortDateBn(customFrom) : 'শুরু'} – ${
                customTo ? formatShortDateBn(customTo) : 'বর্তমান'
              }`
            : 'নির্দিষ্ট সময়কাল',
      };
    }
    return {
      activeDateFrom: undefined,
      activeDateTo: undefined,
      periodLabelBn: 'সকল সময়',
    };
  }, [datePreset, customFrom, customTo]);

  const cashbookQuery = useQuery({
    queryKey: ['cashbook-report', activeDateFrom ?? '', activeDateTo ?? '', profile?.role],
    queryFn: () =>
      fetchCashbookReport({
        dateFrom: activeDateFrom,
        dateTo: activeDateTo,
      }),
    enabled: Boolean(profile),
  });

  const expensesQuery = useQuery({
    queryKey: [
      'expense-vouchers',
      activeDateFrom ?? '',
      activeDateTo ?? '',
      expCategoryFilter,
      expSearch,
      profile?.role,
    ],
    queryFn: () =>
      fetchExpenses({
        dateFrom: activeDateFrom,
        dateTo: activeDateTo,
        category: expCategoryFilter,
        q: expSearch.trim() || undefined,
      }),
    enabled: Boolean(profile),
  });

  const summaryQuery = useQuery({
    queryKey: ['live-financial-summary', profile?.role],
    queryFn: () => fetchLiveFinancialSummary(profile),
    enabled: Boolean(profile),
  });

  const invalidateAccounting = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['cashbook-report'] }),
      qc.invalidateQueries({ queryKey: ['expense-vouchers'] }),
      qc.invalidateQueries({ queryKey: ['live-financial-summary'] }),
    ]);
    scheduleCloudPush();
  };

  const createExpenseMutation = useMutation({
    mutationFn: (input: CreateExpenseInput) => createExpenseVoucher(input),
    onSuccess: async (created) => {
      setExpFormError(null);
      setActionError(null);
      setExpenseSheetOpen(false);
      setExpTitle('');
      setExpAmountStr('');
      setExpPaidTo('');
      setExpNote('');
      setBannerMessage(
        `খরচের ভাউচার ${created.voucherNumber} (${created.titleBn} · ${formatBDT(
          created.amountPaisa
        )}) সফলভাবে সংরক্ষিত হয়েছে।`
      );
      await invalidateAccounting();
    },
    onError: (err) => {
      setExpFormError(err instanceof Error ? err.message : 'খরচ সংরক্ষণ করা যায়নি।');
    },
  });

  const deleteExpenseMutation = useMutation({
    mutationFn: (id: string) => deleteExpenseVoucher(id),
    onSuccess: async () => {
      const removedTitle = deletingExpense?.voucherNumber ?? 'ভাউচার';
      setDeletingExpense(null);
      setActionError(null);
      setBannerMessage(`${removedTitle} সফলভাবে মুছে ফেলা হয়েছে।`);
      await invalidateAccounting();
    },
    onError: (err) => {
      setDeletingExpense(null);
      setActionError(err instanceof Error ? err.message : 'ভাউচার মুছে ফেলা যায়নি।');
    },
  });

  const handleOpenExpenseModal = () => {
    setExpFormError(null);
    setExpDate(getTodayIso());
    setExpenseSheetOpen(true);
  };

  const handleSubmitExpense = (e: React.FormEvent) => {
    e.preventDefault();
    setExpFormError(null);

    if (!expDate) {
      setExpFormError('খরচের তারিখ নির্বাচন করুন।');
      return;
    }
    if (expTitle.trim().length < 2) {
      setExpFormError('খরচের বিবরণ কমপক্ষে ২ অক্ষরে লিখুন।');
      return;
    }
    const normalizedAmt = normalizeNumericInput(expAmountStr);
    const numAmt = normalizedAmt ? Number(normalizedAmt) : 0;
    const amountPaisa = Number.isFinite(numAmt) ? bdtToPaisa(numAmt) : 0;
    if (amountPaisa <= 0) {
      setExpFormError('সঠিক খরচের পরিমাণ (টাকা) লিখুন।');
      return;
    }

    createExpenseMutation.mutate({
      expenseDate: expDate,
      category: expCategory,
      titleBn: expTitle.trim(),
      amountPaisa,
      paymentMethod: expMethod,
      paidToBn: expPaidTo.trim() || null,
      noteBn: expNote.trim() || null,
    });
  };

  const cashbook = cashbookQuery.data;
  const expenseList = expensesQuery.data;
  const overview = summaryQuery.data;

  const hasCashbookRecords = Boolean(
    cashbook && (cashbook.entries.length > 0 || (expenseList?.expenses.length ?? 0) > 0)
  );

  const handleExportCashbookExcel = async () => {
    if (!cashbook || !hasCashbookRecords) return;
    setBusyExport('excel');
    setPrintPageUrl(null);
    setActionError(null);
    try {
      const filename = await exportCashbookToExcel(cashbook, expenseList?.expenses ?? [], {
        periodLabelBn,
      });
      setBannerMessage(`ক্যাশবুক Excel (.xlsx) ডাউনলোড হয়েছে: ${filename}`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Excel তৈরি করতে সমস্যা হয়েছে।');
    } finally {
      setBusyExport(null);
    }
  };

  const handlePrintCashbookA4 = async () => {
    if (!cashbook) return;
    setBusyExport('print');
    setPrintPageUrl(null);
    setActionError(null);
    try {
      const result = await printCashbookA4(cashbook, { periodLabelBn });
      if (result.status === 'blocked_in_preview') {
        setPrintPageUrl(result.printPageUrl ?? null);
      } else {
        setBannerMessage(result.messageBn);
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'প্রিন্ট প্রস্তুত করতে সমস্যা হয়েছে।');
    } finally {
      setBusyExport(null);
    }
  };

  const handleRefreshAll = () => {
    void cashbookQuery.refetch();
    void expensesQuery.refetch();
    void summaryQuery.refetch();
  };

  const isFetchingAny =
    cashbookQuery.isFetching || expensesQuery.isFetching || summaryQuery.isFetching;

  return (
    <div className="space-y-5">
      {/* Header & Action Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <SectionHeader
          title="আয়-ব্যয় ও ক্যাশবুক"
          subtitle="দৈনিক ও মাসিক ফি আদায়, খরচের ভাউচার ও ক্যাশ ব্যালেন্স"
        />
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canCreateExpense && (
            <AppButton
              variant="primary"
              size="md"
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={handleOpenExpenseModal}
            >
              নতুন খরচ যোগ করুন
            </AppButton>
          )}
          <AppButton
            variant="outline"
            size="md"
            isLoading={busyExport === 'excel'}
            disabled={!hasCashbookRecords || busyExport !== null}
            leftIcon={<Download className="h-4 w-4" />}
            onClick={() => void handleExportCashbookExcel()}
          >
            ক্যাশবুক Excel
          </AppButton>
          <AppButton
            variant="outline"
            size="md"
            isLoading={busyExport === 'print'}
            disabled={!hasCashbookRecords || busyExport !== null}
            leftIcon={<Printer className="h-4 w-4" />}
            onClick={() => void handlePrintCashbookA4()}
          >
            প্রিন্ট (A4)
          </AppButton>
          <AppButton
            variant="ghost"
            size="md"
            aria-label="হিসাব রিফ্রেশ করুন"
            leftIcon={
              <RefreshCw className={`h-4 w-4 ${isFetchingAny ? 'animate-spin' : ''}`} />
            }
            onClick={handleRefreshAll}
          >
            হালনাগাদ
          </AppButton>
        </div>
      </div>

      {/* Banners */}
      {bannerMessage && (
        <AppCard className="p-3.5 bg-[#ECFDF5] border-[#B7E2CF] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-sm font-medium text-[#0B5D3B]">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{bannerMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setBannerMessage(null)}
            className="text-xs font-semibold text-[#0B5D3B] hover:underline shrink-0 cursor-pointer"
          >
            বন্ধ করুন
          </button>
        </AppCard>
      )}

      {actionError && (
        <AppCard className="p-3.5 bg-[#FEF2F2] border-[#FECACA] text-xs font-medium text-[#B91C1C]">
          {actionError}
        </AppCard>
      )}

      {printPageUrl && (
        <AppCard className="p-3.5 bg-[#FFFBEB] border-[#FDE68A] flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs font-medium text-[#92400E]">
            প্রিভিউ ফ্রেমে সরাসরি প্রিন্ট ব্লক করা আছে। ক্যাশবুক প্রিন্ট করতে নতুন ট্যাবে প্রিন্ট পেজ খুলুন:
          </p>
          <a
            href={printPageUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 min-h-[40px] px-4 rounded-xl bg-[#0B5D3B] text-white text-xs font-semibold hover:bg-[#08472D] transition-colors"
          >
            <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>নতুন ট্যাবে প্রিন্ট করুন</span>
          </a>
        </AppCard>
      )}

      {/* Period Filter Bar — flat inline toolbar, no extra card wrapper */}
      <div className="space-y-3 pb-3 border-b border-[#E3E6E4]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SegmentedControl
            ariaLabel="সময়কাল ফিল্টার"
            options={DATE_PRESET_OPTIONS}
            value={datePreset}
            onChange={setDatePreset}
          />
          <span className="text-xs font-medium text-[#4A524D] tabular-nums-bn">
            সময়কাল: {periodLabelBn}
          </span>
        </div>

        {datePreset === 'custom' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <AppInput
              label="শুরুর তারিখ"
              type="date"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
            />
            <AppInput
              label="শেষ তারিখ"
              type="date"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
            />
          </div>
        )}
      </div>

      {/* Main Cashbook KPI Strip */}
      {cashbookQuery.isPending ? (
        <LoadingState label="আয়-ব্যয় ও ক্যাশবুক হিসাব প্রস্তুত হচ্ছে..." rows={4} />
      ) : cashbookQuery.isError || !cashbook ? (
        <ErrorState
          title="ক্যাশবুক তৈরি করতে সমস্যা হয়েছে"
          description={
            cashbookQuery.error instanceof Error
              ? cashbookQuery.error.message
              : 'সার্ভারের সাথে সংযোগ বিচ্ছিন্ন হয়েছে।'
          }
          onRetry={handleRefreshAll}
        />
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <StatCard
              label="মোট ফি আদায় (আয়)"
              value={formatBDT(cashbook.totalIncomePaisa)}
              meta={`${toBengaliDigits(cashbook.incomeCount)} টি রসিদ · নগদ ${formatBDT(
                cashbook.cashIncomePaisa
              )}`}
              tone="success"
              icon={<ArrowDownLeft className="h-4 w-4" />}
            />
            <StatCard
              label="মোট মাদ্রাসা খরচ (ব্যয়)"
              value={formatBDT(cashbook.totalExpensePaisa)}
              meta={`${toBengaliDigits(cashbook.expenseCount)} টি ভাউচার · নগদ ${formatBDT(
                cashbook.cashExpensePaisa
              )}`}
              tone="danger"
              icon={<ArrowUpRight className="h-4 w-4" />}
            />
            <StatCard
              label="নিট ক্যাশ ব্যালেন্স"
              value={formatBDT(cashbook.netBalancePaisa)}
              meta="সকল মাধ্যম মিলিয়ে (আয় − ব্যয়)"
              tone={cashbook.netBalancePaisa >= 0 ? 'success' : 'danger'}
              icon={<Wallet className="h-4 w-4" />}
            />
            <StatCard
              label="হাতে নগদ স্থিতি"
              value={formatBDT(cashbook.netCashInHandPaisa)}
              meta={`বিকাশ/ব্যাংক নিট: ${formatBDT(
                cashbook.digitalIncomePaisa - cashbook.digitalExpensePaisa
              )}`}
            />
          </div>

          {/* Section Switcher */}
          <SegmentedControl
            ariaLabel="ক্যাশবুক উপ-বিভাগ"
            options={REPORT_SECTION_OPTIONS}
            value={activeSection}
            onChange={setActiveSection}
          />

          {/* SECTION 1: INTEGRATED CASHBOOK LEDGER */}
          {activeSection === 'cashbook' && (
            <div className="space-y-4">
              {cashbook.expenseByCategory.length > 0 && (
                <div className="space-y-2.5">
                  <p className="text-xs font-medium text-[#4A524D]">
                    খাতভিত্তিক খরচ ({periodLabelBn})
                  </p>
                  <div className="rounded-2xl border border-[#E3E6E4] bg-white divide-y sm:divide-y-0 sm:grid sm:grid-cols-2 lg:grid-cols-3 overflow-hidden">
                    {cashbook.expenseByCategory.map((cat) => (
                      <div
                        key={cat.category}
                        className="px-4 py-3 border-b border-r border-[#ECEFED] flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#161D19] truncate">
                            {cat.labelBn}
                          </p>
                          <p className="text-xs text-[#666E69] tabular-nums-bn">
                            {toBengaliDigits(cat.count)} টি ভাউচার
                          </p>
                        </div>
                        <p className="text-sm font-semibold text-[#B91C1C] tabular-nums-bn shrink-0">
                          {formatBDT(cat.totalPaisa)}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <SectionHeader
                title="সমন্বিত আয়-ব্যয় লেজার"
                subtitle={`মোট ${toBengaliDigits(
                  cashbook.entries.length
                )} টি লেনদেন (তারিখের ক্রমানুসারে)`}
              />

              {cashbook.entries.length === 0 ? (
                <EmptyState
                  title="এই সময়কালে কোনো লেনদেন পাওয়া যায়নি"
                  description="অন্য সময়কাল নির্বাচন করুন অথবা নতুন ফি আদায় / খরচের ভাউচার যুক্ত করুন।"
                  icon={<FileSpreadsheet className="h-6 w-6" />}
                />
              ) : (
                <AppCard padded={false} className="divide-y divide-[#EDF2EF] overflow-hidden">
                  {cashbook.entries.map((entry) => {
                    const isIncome = entry.entryType === 'income';
                    return (
                      <div
                        key={`${entry.entryType}-${entry.id}`}
                        className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#F8FAF9] transition-colors"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <div
                            className={`h-9 w-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                              isIncome
                                ? 'bg-[#ECFDF5] text-[#0B5D3B]'
                                : 'bg-[#FEF2F2] text-[#B91C1C]'
                            }`}
                          >
                            {isIncome ? (
                              <ArrowDownLeft className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span
                                className={`text-xs font-bold tabular-nums-bn ${
                                  isIncome ? 'text-[#0B5D3B]' : 'text-[#B91C1C]'
                                }`}
                              >
                                {entry.referenceNo}
                              </span>
                              <span className="text-[#CBD7D1]" aria-hidden="true">
                                ·
                              </span>
                              <span className="text-sm font-semibold text-[#0F1F18]">
                                {entry.titleBn}
                              </span>
                            </div>
                            <p className="text-xs text-[#4A524D] truncate">
                              {entry.partyBn} · {entry.categoryOrMethodBn}
                            </p>
                            <p className="text-xs text-[#666E69] tabular-nums-bn">
                              {formatShortDateBn(entry.dateIso.slice(0, 10))} · {entry.recordedByNameBn}
                            </p>
                          </div>
                        </div>

                        <div className="text-left sm:text-right shrink-0">
                          <p
                            className={`text-base font-bold tabular-nums-bn ${
                              isIncome ? 'text-[#0B5D3B]' : 'text-[#B91C1C]'
                            }`}
                          >
                            {isIncome ? '+' : '−'} {formatBDT(entry.amountPaisa)}
                          </p>
                          <StatusText
                            tone={isIncome ? 'success' : 'danger'}
                            label={isIncome ? 'আয় (ফি আদায়)' : 'ব্যয় (খরচ)'}
                          />
                        </div>
                      </div>
                    );
                  })}
                </AppCard>
              )}
            </div>
          )}

          {/* SECTION 2: EXPENSE VOUCHERS LEDGER */}
          {activeSection === 'expenses' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                <div className="md:col-span-7">
                  <AppInput
                    value={expSearch}
                    onChange={(e) => setExpSearch(e.target.value)}
                    placeholder="ভাউচার নং, খরচের বিবরণ বা প্রাপকের নাম দিয়ে খুঁজুন..."
                    leftAdornment={<Search className="h-4 w-4" />}
                  />
                </div>
                <div className="md:col-span-5">
                  <select
                    aria-label="খরচের খাত ফিল্টার"
                    value={expCategoryFilter}
                    onChange={(e) => setExpCategoryFilter(e.target.value)}
                    className="w-full min-h-[46px] rounded-xl bg-white border border-[#CBD7D1] px-3.5 text-sm font-medium text-[#0F1F18] focus:outline-none focus:border-[#0B5D3B]"
                  >
                    <option value="all">সকল খরচের খাত</option>
                    {EXPENSE_CATEGORY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {expensesQuery.isPending ? (
                <LoadingState label="খরচের ভাউচার লোড হচ্ছে..." rows={4} />
              ) : expensesQuery.isError ? (
                <ErrorState
                  title="খরচের তালিকা লোড করা যায়নি"
                  description={
                    expensesQuery.error instanceof Error
                      ? expensesQuery.error.message
                      : 'সার্ভারের সাথে সংযোগ বিচ্ছিন্ন হয়েছে।'
                  }
                  onRetry={() => void expensesQuery.refetch()}
                />
              ) : !expenseList || expenseList.expenses.length === 0 ? (
                <EmptyState
                  title="কোনো খরচের ভাউচার পাওয়া যায়নি"
                  description="নির্বাচিত সময়কাল বা খাতে কোনো খরচ লিপিবদ্ধ নেই।"
                  icon={<FileSpreadsheet className="h-6 w-6" />}
                  actionLabel={canCreateExpense ? 'নতুন খরচ যোগ করুন' : undefined}
                  onAction={canCreateExpense ? handleOpenExpenseModal : undefined}
                />
              ) : (
                <AppCard padded={false} className="divide-y divide-[#EDF2EF] overflow-hidden">
                  {expenseList.expenses.map((exp) => (
                    <div
                      key={exp.id}
                      className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#F8FAF9] transition-colors"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="text-xs font-bold text-[#B91C1C] tabular-nums-bn">
                            {exp.voucherNumber}
                          </span>
                          <span className="text-[#CBD7D1]" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-sm font-bold text-[#0F1F18]">{exp.titleBn}</span>
                        </div>
                        <p className="text-xs text-[#44594F]">
                          খাত: <span className="font-semibold">{EXPENSE_CATEGORY_LABELS[exp.category]}</span> · মাধ্যম:{' '}
                          <span className="font-semibold">
                            {PAYMENT_METHOD_LABELS[exp.paymentMethod] ?? exp.paymentMethod}
                          </span>
                          {exp.paidToBn ? ` · প্রাপক: ${exp.paidToBn}` : ''}
                        </p>
                        <p className="text-xs text-[#666E69] tabular-nums-bn">
                          {formatShortDateBn(exp.expenseDate)} · {exp.recordedByNameBn}
                          {exp.noteBn ? ` · ${exp.noteBn}` : ''}
                        </p>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                        <div className="text-left sm:text-right">
                          <p className="text-base font-bold text-[#B91C1C] tabular-nums-bn">
                            − {formatBDT(exp.amountPaisa)}
                          </p>
                          <StatusText tone="danger" label="খরচ ভাউচার" />
                        </div>

                        {canDeleteExpense && (
                          <AppButton
                            variant="ghost"
                            size="md"
                            aria-label={`${exp.voucherNumber} মুছে ফেলুন`}
                            onClick={() => setDeletingExpense(exp)}
                            className="text-[#B91C1C] hover:bg-[#FEF2F2]"
                          >
                            <Trash2 className="h-4 w-4" />
                          </AppButton>
                        )}
                      </div>
                    </div>
                  ))}
                </AppCard>
              )}
            </div>
          )}

          {/* SECTION 3: STUDENT FEE COLLECTION OVERVIEW & RECENT RECEIPTS */}
          {activeSection === 'overview' && (
            <div className="space-y-4">
              {overview ? (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                    <StatCard
                      label="মোট নিট প্রাপ্য"
                      value={formatBDT(overview.totalPayablePaisa)}
                      meta={`${toBengaliDigits(overview.totalInvoicesCount)} টি বিল · ছাড় ${formatBDT(
                        overview.totalWaiverPaisa
                      )}`}
                    />
                    <StatCard
                      label="নিট সংগৃহীত ফি"
                      value={formatBDT(overview.totalCollectedPaisa)}
                      meta={`আদায়ের হার ${
                        overview.totalPayablePaisa === 0 && overview.totalCollectedPaisa === 0
                          ? '—'
                          : formatPercentBn(overview.collectionPercent)
                      }`}
                      tone="success"
                    />
                    <StatCard
                      label="অবশিষ্ট মোট বকেয়া"
                      value={formatBDT(overview.totalDuePaisa)}
                      meta={`${toBengaliDigits(overview.dueStudentCount)} জন শিক্ষার্থীর বকেয়া`}
                      tone="warning"
                    />
                  </div>

                  <SectionHeader
                    title="স্থায়ী রসিদ ও পেমেন্ট খতিয়ান"
                    subtitle={`মোট ${toBengaliDigits(
                      overview.totalReceiptsCount
                    )} টি রসিদ সংরক্ষিত · যেকোনো রসিদে ক্লিক করে পিডিএফ দেখুন`}
                  />

                  {overview.recentReceipts.length === 0 ? (
                    <EmptyState
                      title="এখনো কোনো লেনদেন হয়নি"
                      description="ফি গ্রহণ শুরু হলে এখানে স্বয়ংক্রিয়ভাবে মাসিক আয়, বকেয়া এবং রসিদ খতিয়ান প্রদর্শিত হবে।"
                      icon={<FileSpreadsheet className="h-6 w-6" />}
                    />
                  ) : (
                    <AppCard padded={false} className="divide-y divide-[#EDF2EF] overflow-hidden">
                      {overview.recentReceipts.map((entry) => (
                        <ListRow
                          key={entry.id}
                          onClick={() => setSelectedReceipt(entry)}
                          showChevron
                          title={`${entry.receiptNumber} · ${entry.studentNameBn}`}
                          subtitle={`${entry.classNameBn} · ${
                            PAYMENT_METHOD_LABELS[entry.paymentMethod]
                          }${
                            entry.transactionRef ? ` · রেফারেন্স: ${entry.transactionRef}` : ''
                          } · ${formatShortDateBn(entry.paymentDateIso.slice(0, 10))}`}
                          trailing={
                            <div className="space-y-0.5">
                              <p className="text-sm font-bold text-[#0F1F18] tabular-nums-bn">
                                {formatBDT(entry.amountReceivedPaisa)}
                              </p>
                              <StatusText tone="success" label="স্থায়ী রসিদ" />
                            </div>
                          }
                        />
                      ))}
                    </AppCard>
                  )}
                </>
              ) : summaryQuery.isError ? (
                <ErrorState
                  title="ফি সংগ্রহ খতিয়ান লোড করা যায়নি"
                  description={
                    summaryQuery.error instanceof Error
                      ? summaryQuery.error.message
                      : 'সার্ভারের সাথে সংযোগ বিচ্ছিন্ন হয়েছে।'
                  }
                  onRetry={() => void summaryQuery.refetch()}
                />
              ) : (
                <LoadingState label="ফি খতিয়ান লোড হচ্ছে..." rows={3} />
              )}
            </div>
          )}

        </>
      )}

      {/* Create Expense BottomSheet */}
      <BottomSheet
        open={expenseSheetOpen}
        onClose={() => setExpenseSheetOpen(false)}
        title="নতুন মাদ্রাসা খরচ যোগ করুন"
        subtitle="ভাউচার নম্বর স্বয়ংক্রিয়ভাবে তৈরি হয়ে ক্যাশবুকে সমন্বিত হবে"
        footer={
          <div className="grid grid-cols-2 gap-3">
            <AppButton
              variant="outline"
              fullWidth
              disabled={createExpenseMutation.isPending}
              onClick={() => setExpenseSheetOpen(false)}
            >
              বাতিল
            </AppButton>
            <AppButton
              type="submit"
              form="mfm-expense-form"
              variant="primary"
              fullWidth
              isLoading={createExpenseMutation.isPending}
            >
              খরচ সংরক্ষণ করুন
            </AppButton>
          </div>
        }
      >
        <form id="mfm-expense-form" onSubmit={handleSubmitExpense} className="space-y-4">
          {expFormError && (
            <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-3.5 py-2.5 text-xs font-medium text-[#B91C1C]">
              {expFormError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <AppInput
              label="খরচের তারিখ"
              type="date"
              value={expDate}
              onChange={(e) => setExpDate(e.target.value)}
              required
            />
            <div className="space-y-1.5">
              <label
                htmlFor="exp-category-select"
                className="block text-sm font-semibold text-[#0F1F18]"
              >
                খরচের খাত
              </label>
              <select
                id="exp-category-select"
                value={expCategory}
                onChange={(e) => setExpCategory(e.target.value as ExpenseCategoryKey)}
                className="w-full min-h-[46px] rounded-xl bg-white border border-[#CBD7D1] px-3.5 text-sm font-medium text-[#0F1F18] focus:outline-none focus:border-[#0B5D3B]"
              >
                {EXPENSE_CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <AppInput
            label="খরচের বিবরণ"
            placeholder="যেমন: বোর্ডিং বাজার খরচ, বিদ্যুৎ বিল বা শিক্ষক সম্মানী"
            value={expTitle}
            onChange={(e) => setExpTitle(e.target.value)}
            required
          />

          <CurrencyInput
            label="খরচের পরিমাণ (৳)"
            placeholder="0"
            value={expAmountStr}
            onChange={(e) => setExpAmountStr(e.target.value)}
            required
          />

          <div className="space-y-1.5">
            <span className="block text-sm font-semibold text-[#0F1F18]">প্রদানের মাধ্যম</span>
            <SegmentedControl
              ariaLabel="খরচ প্রদানের মাধ্যম"
              options={EXPENSE_PAYMENT_METHODS}
              value={expMethod}
              onChange={setExpMethod}
            />
          </div>

          <AppInput
            label="কাকে প্রদান করা হয়েছে (ঐচ্ছিক)"
            placeholder="ব্যক্তি, দোকান বা প্রতিষ্ঠানের নাম"
            value={expPaidTo}
            onChange={(e) => setExpPaidTo(e.target.value)}
          />

          <AppInput
            label="অতিরিক্ত নোট (ঐচ্ছিক)"
            placeholder="রসিদ নম্বর বা অতিরিক্ত তথ্য..."
            value={expNote}
            onChange={(e) => setExpNote(e.target.value)}
          />
        </form>
      </BottomSheet>

      {/* Admin Delete Expense Confirmation BottomSheet */}
      <BottomSheet
        open={Boolean(deletingExpense)}
        onClose={() => setDeletingExpense(null)}
        title="খরচের ভাউচার মুছে ফেলা নিশ্চিত করুন"
        subtitle={
          deletingExpense
            ? `${deletingExpense.voucherNumber} · ${deletingExpense.titleBn}`
            : undefined
        }
        footer={
          <div className="grid grid-cols-2 gap-3">
            <AppButton
              variant="outline"
              fullWidth
              disabled={deleteExpenseMutation.isPending}
              onClick={() => setDeletingExpense(null)}
            >
              বাতিল
            </AppButton>
            <AppButton
              variant="danger"
              fullWidth
              isLoading={deleteExpenseMutation.isPending}
              onClick={() => {
                if (deletingExpense) {
                  deleteExpenseMutation.mutate(deletingExpense.id);
                }
              }}
            >
              হ্যাঁ, মুছে ফেলুন
            </AppButton>
          </div>
        }
      >
        <p className="text-sm text-[#44594F] leading-relaxed">
          আপনি কি নিশ্চিতভাবে{' '}
          <strong className="text-[#0F1F18]">
            {deletingExpense?.voucherNumber} ({formatBDT(deletingExpense?.amountPaisa ?? 0)})
          </strong>{' '}
          খরচের ভাউচারটি স্থায়ীভাবে মুছে ফেলতে চান? এটি মুছে ফেললে ক্যাশবুকের ব্যালেন্স স্বয়ংক্রিয়ভাবে সমন্বয় হবে।
        </p>
      </BottomSheet>

      <ReceiptViewerModal
        receipt={selectedReceipt}
        onClose={() => setSelectedReceipt(null)}
      />
    </div>
  );
}
