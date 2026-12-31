import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  BadgePercent,
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  ExternalLink,
  FileSpreadsheet,
  MessageCircle,
  Plus,
  Printer,
  Search,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { useFirebaseSync } from '../auth/FirebaseSyncContext';
import { hasPermission } from '../auth/permissions';
import { WaiverDecisionSheet, WaiverRequestSheet } from '../components/waivers';
import { UnpaidStudentsSheet } from '../components/students/UnpaidStudentsSheet';
import {
  AppButton,
  AppCard,
  AppInput,
  EmptyState,
  ErrorState,
  ListRow,
  LoadingState,
  SectionHeader,
  SegmentedControl,
  StatCard,
  StatusText,
} from '../components/ui';
import { isSupabaseConfigured } from '../lib/supabase';
import { syncStudentsToFeeBackend } from '../services/feeConfigService';
import { listStudents } from '../services/studentsService';
import {
  decideFeeWaiver,
  fetchArrearsReport,
  fetchWaiverReport,
  submitWaiverRequest,
} from '../services/waiverArrearsService';
import type {
  CreateWaiverRequestInput,
  DecideWaiverInput,
  FeeWaiverRecord,
  WaiverApprovalStatus,
} from '../types';
import { formatBDT, toBengaliDigits } from '../utils/currency';
import { formatMonthYearBn, formatShortDateBn } from '../utils/dates';
import { exportDueListToExcel, printDueListA4 } from '../utils/reportExportHelper';
import {
  buildDueReminderWhatsAppMessage,
  buildWhatsAppChatUrl,
} from '../utils/whatsappHelper';
import { billingMonthToYearMonth } from '../validation/invoiceSchema';
import { WAIVER_STATUS_LABELS } from '../validation/waiverSchema';

type ActiveSubView = 'arrears' | 'waivers' | 'waiver-report';

const SUB_VIEW_TABS: readonly { value: ActiveSubView; label: string }[] = [
  { value: 'arrears', label: 'বকেয়া তালিকা' },
  { value: 'waivers', label: 'ফি ছাড়' },
  { value: 'waiver-report', label: 'ছাড়ের হিসাব' },
];

const WAIVER_STATUS_FILTERS: readonly {
  value: 'all' | WaiverApprovalStatus;
  label: string;
}[] = [
  { value: 'all', label: 'সকল' },
  { value: 'pending', label: 'অপেক্ষমাণ' },
  { value: 'approved', label: 'অনুমোদিত' },
  { value: 'rejected', label: 'প্রত্যাখ্যাত' },
];

const WAIVER_STATUS_TONE: Record<WaiverApprovalStatus, 'warning' | 'success' | 'danger'> = {
  pending: 'warning',
  approved: 'success',
  rejected: 'danger',
};

export interface WaiverArrearsScreenProps {
  onNavigateToCollect?: () => void;
}

export function WaiverArrearsScreen({
  onNavigateToCollect,
}: WaiverArrearsScreenProps = {}) {
  const { profile } = useAuth();
  const { scheduleCloudPush } = useFirebaseSync();
  const qc = useQueryClient();

  const isAdmin = hasPermission(profile?.role, 'waivers_refunds:approve');
  const canRequestWaiver = hasPermission(profile?.role, 'payments:collect');

  const [activeView, setActiveView] = useState<ActiveSubView>('arrears');

  // Arrears filters
  const [arrearSearch, setArrearSearch] = useState('');
  const [arrearClass, setArrearClass] = useState('all');
  const [arrearMonth, setArrearMonth] = useState('all');

  // Waiver filters & modals
  const [waiverStatusFilter, setWaiverStatusFilter] = useState<'all' | WaiverApprovalStatus>('all');
  const [waiverClassFilter, setWaiverClassFilter] = useState('all');
  const [requestOpen, setRequestOpen] = useState(false);
  const [unpaidOpen, setUnpaidOpen] = useState(false);
  const [decidingWaiver, setDecidingWaiver] = useState<FeeWaiverRecord | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);
  const [printPageUrl, setPrintPageUrl] = useState<string | null>(null);
  const [busyExport, setBusyExport] = useState<'excel' | 'print' | null>(null);

  const studentsQuery = useQuery({
    queryKey: ['students', profile?.role],
    queryFn: () => listStudents(profile?.role),
    enabled: Boolean(profile),
  });

  const studentPhoneMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of studentsQuery.data ?? []) {
      if (s.guardianPhone) {
        map.set(s.id, s.guardianPhone);
      }
    }
    return map;
  }, [studentsQuery.data]);

  const arrearsQuery = useQuery({
    queryKey: ['arrears-ledger', arrearClass, arrearMonth, arrearSearch, profile?.role],
    queryFn: async () => {
      if (isSupabaseConfigured) {
        const students = await listStudents(profile?.role);
        await syncStudentsToFeeBackend(profile, students);
      }
      return fetchArrearsReport(profile, {
        classNameBn: arrearClass,
        billingMonth: arrearMonth,
        q: arrearSearch,
      });
    },
    enabled: Boolean(profile),
  });

  const waiverReportQuery = useQuery({
    queryKey: ['waiver-report', waiverClassFilter, waiverStatusFilter, profile?.role],
    queryFn: () =>
      fetchWaiverReport(profile, {
        classNameBn: waiverClassFilter,
        status: waiverStatusFilter,
      }),
    enabled: Boolean(profile),
  });

  const requestMutation = useMutation({
    mutationFn: (payload: CreateWaiverRequestInput) => submitWaiverRequest(profile, payload),
    onSuccess: async (created) => {
      setActionError(null);
      setRequestOpen(false);
      setBannerMessage(
        created.approvalStatus === 'approved'
          ? `${created.fullNameBn} এর ফি ছাড় (${formatBDT(
              created.waiverPaisa
            )}) সরাসরি অনুমোদিত ও কার্যকর শিডিউলে সংরক্ষিত হয়েছে।`
          : `${created.fullNameBn} এর ফি ছাড় আবেদন অ্যাডমিনের অনুমোদনের জন্য জমা দেওয়া হয়েছে।`
      );
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['waiver-report'] }),
        qc.invalidateQueries({ queryKey: ['fee-config-overview'] }),
        qc.invalidateQueries({ queryKey: ['student-fee-history'] }),
        qc.invalidateQueries({ queryKey: ['invoice-preview'] }),
        qc.invalidateQueries({ queryKey: ['live-financial-summary'] }),
      ]);
      scheduleCloudPush();
    },
    onError: (err) => {
      setActionError(err instanceof Error ? err.message : 'ফি ছাড় আবেদন জমা দেওয়া যায়নি।');
    },
  });

  const decideMutation = useMutation({
    mutationFn: (payload: DecideWaiverInput) => decideFeeWaiver(profile, payload),
    onSuccess: async (updated) => {
      setActionError(null);
      setDecidingWaiver(null);
      setBannerMessage(
        updated.approvalStatus === 'approved'
          ? `${updated.fullNameBn} এর ফি ছাড় অনুমোদন সম্পন্ন হয়েছে (${formatMonthYearBn(
              billingMonthToYearMonth(updated.effectiveBillingMonth)
            )} থেকে কার্যকর)।`
          : `${updated.fullNameBn} এর ফি ছাড় আবেদন প্রত্যাখ্যাত হিসেবে নথিভুক্ত হয়েছে।`
      );
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['waiver-report'] }),
        qc.invalidateQueries({ queryKey: ['fee-config-overview'] }),
        qc.invalidateQueries({ queryKey: ['student-fee-history'] }),
        qc.invalidateQueries({ queryKey: ['invoice-preview'] }),
        qc.invalidateQueries({ queryKey: ['live-financial-summary'] }),
      ]);
      scheduleCloudPush();
    },
    onError: (err) => {
      setActionError(err instanceof Error ? err.message : 'সিদ্ধান্ত সংরক্ষণ করা যায়নি।');
    },
  });

  const arrears = arrearsQuery.data;
  const waiverReport = waiverReportQuery.data;

  const handleExportDueExcel = async () => {
    if (!arrears || arrears.items.length === 0) return;
    setBusyExport('excel');
    setPrintPageUrl(null);
    try {
      const filename = await exportDueListToExcel(arrears.items, {
        classNameBn: arrearClass,
        billingMonth: arrearMonth,
        totalOutstandingPaisa: arrears.summary.totalOutstandingPaisa,
      });
      setBannerMessage(`বকেয়া তালিকা Excel (.xlsx) ডাউনলোড হয়েছে: ${filename}`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Excel তৈরি করতে সমস্যা হয়েছে।');
    } finally {
      setBusyExport(null);
    }
  };

  const handlePrintDueA4 = async () => {
    if (!arrears || arrears.items.length === 0) return;
    setBusyExport('print');
    setPrintPageUrl(null);
    try {
      const result = await printDueListA4(arrears.items, {
        classNameBn: arrearClass,
        billingMonth: arrearMonth,
        totalOutstandingPaisa: arrears.summary.totalOutstandingPaisa,
      });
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

  return (
    <div className="space-y-5">
      {/* Top Header & Sub-View Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-sm text-[#666E69]">
          অনুমোদিত মওকুফ, ছাড়ের প্রতিবেদন ও বকেয়া তালিকা
        </p>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <AppButton
            variant="secondary"
            size="md"
            leftIcon={<ClipboardList className="h-4 w-4" />}
            onClick={() => setUnpaidOpen(true)}
          >
            কে বেতন দেয়নি?
          </AppButton>
          {canRequestWaiver && (
            <AppButton
              size="md"
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={() => {
                setActionError(null);
                setRequestOpen(true);
              }}
            >
              নতুন ফি ছাড়
            </AppButton>
          )}
        </div>
      </div>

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

      <SegmentedControl
        ariaLabel="ফি ছাড় ও বকেয়া বিভাগ"
        options={SUB_VIEW_TABS}
        value={activeView}
        onChange={setActiveView}
      />

      {/* ================= VIEW 1: ARREARS MANAGEMENT ================= */}
      {activeView === 'arrears' && (
        <div className="space-y-4">
          {arrearsQuery.isPending ? (
            <LoadingState label="লোড হচ্ছে..." rows={5} />
          ) : arrearsQuery.isError || !arrears ? (
            <ErrorState
              title="বকেয়া তালিকা লোড করা যায়নি"
              description={
                arrearsQuery.error instanceof Error
                  ? arrearsQuery.error.message
                  : 'সার্ভারের সাথে সংযোগ করতে সমস্যা হয়েছে।'
              }
              onRetry={() => void arrearsQuery.refetch()}
            />
          ) : (
            <>
              {/* Arrears Summary Card */}
              <AppCard variant="primaryGradient" className="p-5 sm:p-6">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <p className="text-xs font-medium text-[#D1FAE5]">
                      মোট বকেয়া পরিমাণ
                    </p>
                    <p className="text-3xl sm:text-4xl font-semibold tabular-nums-bn leading-none">
                      {formatBDT(arrears.summary.totalOutstandingPaisa)}
                    </p>
                    <p className="text-xs text-[#D1FAE5] tabular-nums-bn pt-1">
                      বকেয়া মাস {toBengaliDigits(arrears.summary.totalUnpaidMonthsCount)} টি ·
                      শিক্ষার্থী {toBengaliDigits(arrears.summary.affectedStudentCount)} জন
                    </p>
                  </div>

                  {onNavigateToCollect && hasPermission(profile?.role, 'payments:collect') && (
                    <AppButton
                      variant="outline"
                      size="lg"
                      className="bg-white text-[#0B5D3B] border-white hover:bg-[#F6F7F6]"
                      leftIcon={<Wallet className="h-4 w-4" strokeWidth={1.75} />}
                      onClick={onNavigateToCollect}
                    >
                      বকেয়া ফি আদায়
                    </AppButton>
                  )}
                </div>
              </AppCard>

              {/* KPI Strip */}
              <div
                className={`grid grid-cols-1 gap-3.5 ${
                  arrears.summary.totalRefundReversalsPaisa > 0
                    ? 'sm:grid-cols-2 lg:grid-cols-4'
                    : 'sm:grid-cols-3'
                }`}
              >
                <StatCard
                  label="সম্পূর্ণ বকেয়া"
                  value={`${toBengaliDigits(arrears.summary.unpaidInvoiceCount)} টি`}
                  meta="টাকা জমা হয়নি"
                  tone="danger"
                  icon={<AlertCircle className="h-4 w-4" strokeWidth={1.75} />}
                />
                <StatCard
                  label="আংশিক জমা"
                  value={`${toBengaliDigits(arrears.summary.partialInvoiceCount)} টি`}
                  meta="বাকি রয়ে গেছে"
                  tone="warning"
                  icon={<Clock className="h-4 w-4" strokeWidth={1.75} />}
                />
                <StatCard
                  label="সম্পূর্ণ মওকুফ"
                  value={`${toBengaliDigits(arrears.summary.fullyWaivedExcludedCount)} টি`}
                  meta="বকেয়ার বাইরে"
                  tone="success"
                  icon={<BadgePercent className="h-4 w-4" strokeWidth={1.75} />}
                />
                {arrears.summary.totalRefundReversalsPaisa > 0 && (
                  <StatCard
                    label="সমন্বয়"
                    value={formatBDT(arrears.summary.totalRefundReversalsPaisa)}
                    meta="রিফান্ড / রিভার্সাল"
                  />
                )}
              </div>

              {/* Filters & Export Toolbar */}
              <div className="space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                  <div className="md:col-span-6">
                    <AppInput
                      value={arrearSearch}
                      onChange={(e) => setArrearSearch(e.target.value)}
                      placeholder="শিক্ষার্থীর নাম বা আইডি দিয়ে খুঁজুন..."
                      leftAdornment={<Search className="h-4 w-4" />}
                    />
                  </div>
                  <div className="md:col-span-3">
                    <select
                      aria-label="শ্রেণি অনুযায়ী বকেয়া ফিল্টার"
                      value={arrearClass}
                      onChange={(e) => setArrearClass(e.target.value)}
                      className="w-full min-h-[46px] rounded-xl bg-white border border-[#CBD7D1] px-3.5 text-sm font-medium text-[#0F1F18] focus:outline-none focus:border-[#0B5D3B]"
                    >
                      <option value="all">সকল শ্রেণি</option>
                      {arrears.availableClasses.map((cls) => (
                        <option key={cls} value={cls}>
                          {cls}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="md:col-span-3">
                    <select
                      aria-label="বিলিং মাস অনুযায়ী বকেয়া ফিল্টার"
                      value={arrearMonth}
                      onChange={(e) => setArrearMonth(e.target.value)}
                      className="w-full min-h-[46px] rounded-xl bg-white border border-[#CBD7D1] px-3.5 text-sm font-medium text-[#0F1F18] focus:outline-none focus:border-[#0B5D3B]"
                    >
                      <option value="all">সকল বিলিং মাস</option>
                      {arrears.availableBillingMonths.map((month) => (
                        <option key={month} value={month}>
                          {formatMonthYearBn(billingMonthToYearMonth(month))}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <p className="text-xs text-[#687C72] tabular-nums-bn">
                    ফিল্টারকৃত বকেয়া বিল: {toBengaliDigits(arrears.items.length)} টি
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <AppButton
                      variant="outline"
                      size="md"
                      isLoading={busyExport === 'excel'}
                      disabled={arrears.items.length === 0 || busyExport !== null}
                      leftIcon={<Download className="h-4 w-4" />}
                      onClick={() => void handleExportDueExcel()}
                    >
                      Excel ডাউনলোড
                    </AppButton>
                    <AppButton
                      variant="outline"
                      size="md"
                      isLoading={busyExport === 'print'}
                      disabled={arrears.items.length === 0 || busyExport !== null}
                      leftIcon={<Printer className="h-4 w-4" />}
                      onClick={() => void handlePrintDueA4()}
                    >
                      প্রিন্ট
                    </AppButton>
                  </div>
                </div>

                {printPageUrl && (
                  <AppCard className="p-3.5 bg-[#FFFBEB] border-[#FDE68A] flex flex-wrap items-center justify-between gap-3">
                    <p className="text-xs font-medium text-[#92400E]">
                      প্রিভিউ ফ্রেমে সরাসরি প্রিন্ট ব্লক করা আছে। প্রিন্ট করতে নতুন ট্যাবে প্রিন্ট পেজ খুলুন:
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
              </div>

              {/* Arrears Invoice List */}
              {arrears.items.length === 0 ? (
                <EmptyState
                  title="কোনো বকেয়া বিল পাওয়া যায়নি"
                  description="নির্বাচিত ফিল্টারে কোনো অপরিশোধিত বা আংশিক পরিশোধিত বিল নেই। সম্পূর্ণ মওকুফকৃত বিল বকেয়া হিসেবে গণ্য হয় না।"
                  icon={<CheckCircle2 className="h-6 w-6" />}
                />
              ) : (
                <AppCard padded={false} className="divide-y divide-[#ECEFED] overflow-hidden">
                  {arrears.items.map((item) => {
                    const resolvedPhone =
                      item.guardianPhone ?? studentPhoneMap.get(item.studentId) ?? null;
                    const waUrl = buildWhatsAppChatUrl(
                      resolvedPhone,
                      buildDueReminderWhatsAppMessage({
                        studentNameBn: item.fullNameBn,
                        classNameBn: item.classNameBn,
                        dueAmountPaisa: item.outstandingBalancePaisa,
                        monthLabelBn: formatMonthYearBn(item.invoiceMonth),
                        unpaidMonthsCount: item.studentUnpaidMonthsCount,
                      })
                    );
                    return (
                      <div
                        key={item.invoiceId}
                        className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#F6F7F6] transition-colors"
                      >
                        <div className="min-w-0">
                          <p className="text-[15px] font-medium text-[#161D19] truncate">
                            {item.fullNameBn}
                          </p>
                          <p className="mt-0.5 text-xs text-[#666E69] truncate tabular-nums-bn">
                            {item.studentCode} · {item.classNameBn} ·{' '}
                            {formatMonthYearBn(item.invoiceMonth)} ·{' '}
                            {toBengaliDigits(item.studentUnpaidMonthsCount)} মাস বকেয়া
                          </p>
                          <p className="mt-0.5 text-xs text-[#4A524D] tabular-nums-bn">
                            নিট {formatBDT(item.netPayablePaisa)} − পরিশোধ{' '}
                            {formatBDT(item.successfulAllocationsPaisa)}
                            {item.refundReversalsPaisa > 0
                              ? ` + রিভার্সাল ${formatBDT(item.refundReversalsPaisa)}`
                              : ''}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2.5 shrink-0">
                          <div className="text-left sm:text-right space-y-0.5 mr-1">
                            <p className="text-base font-bold text-[#B91C1C] tabular-nums-bn">
                              {formatBDT(item.outstandingBalancePaisa)}
                            </p>
                            <StatusText
                              tone={item.arrearStatus === 'partial' ? 'warning' : 'danger'}
                              label={
                                item.arrearStatus === 'partial' ? 'আংশিক পরিশোধিত' : 'অপরিশোধিত'
                              }
                            />
                          </div>

                          {waUrl && (
                            <a
                              href={waUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`${item.fullNameBn} কে হোয়াটসঅ্যাপ রিমাইন্ডার পাঠান`}
                              className="min-h-[44px] px-3 rounded-xl bg-[#ECFDF5] border border-[#B7E2CF] text-[#15803D] hover:bg-[#D1FAE5] inline-flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16A34A]/40"
                            >
                              <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                              <span>হোয়াটসঅ্যাপ</span>
                            </a>
                          )}

                          {onNavigateToCollect && hasPermission(profile?.role, 'payments:collect') && (
                            <AppButton variant="outline" size="md" onClick={onNavigateToCollect}>
                              আদায়
                            </AppButton>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </AppCard>
              )}
            </>
          )}
        </div>
      )}

      {/* ================= VIEW 2: WAIVER APPROVAL & HISTORY ================= */}
      {activeView === 'waivers' && (
        <div className="space-y-4">
          {waiverReportQuery.isPending ? (
            <LoadingState label="ফি ছাড়ের ইতিহাস লোড হচ্ছে..." rows={4} />
          ) : waiverReportQuery.isError || !waiverReport ? (
            <ErrorState
              title="ফি ছাড়ের তালিকা লোড করা যায়নি"
              onRetry={() => void waiverReportQuery.refetch()}
            />
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <SegmentedControl
                  ariaLabel="ছাড়ের অবস্থা ফিল্টার"
                  options={WAIVER_STATUS_FILTERS}
                  value={waiverStatusFilter}
                  onChange={setWaiverStatusFilter}
                />
                <select
                  aria-label="শ্রেণি অনুযায়ী ছাড় ফিল্টার"
                  value={waiverClassFilter}
                  onChange={(e) => setWaiverClassFilter(e.target.value)}
                  className="min-h-[44px] rounded-xl bg-white border border-[#CBD7D1] px-3 text-sm font-medium text-[#0F1F18] focus:outline-none focus:border-[#0B5D3B]"
                >
                  <option value="all">সকল শ্রেণি</option>
                  {Array.from(
                    new Set((studentsQuery.data ?? []).map((s) => s.classNameBn))
                  ).map((cls) => (
                    <option key={cls} value={cls}>
                      {cls}
                    </option>
                  ))}
                </select>
              </div>

              {waiverReport.waivers.length === 0 ? (
                <EmptyState
                  title="কোনো ফি ছাড়ের রেকর্ড নেই"
                  description="নতুন পূর্ণ বা আংশিক ফি ছাড়ের আবেদন জমা দিন"
                  icon={<BadgePercent className="h-5 w-5" strokeWidth={1.75} />}
                />
              ) : (
                <AppCard padded={false} className="divide-y divide-[#ECEFED] overflow-hidden">
                  {waiverReport.waivers.map((w) => (
                    <div
                      key={w.id}
                      className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-[15px] font-medium text-[#161D19] truncate">
                          {w.fullNameBn} ·{' '}
                          <span className="text-[#0B5D3B]">
                            {w.waiverType === 'full' ? 'সম্পূর্ণ মওকুফ' : 'আংশিক ছাড়'}
                          </span>
                        </p>
                        <p className="text-xs text-[#666E69] tabular-nums-bn">
                          {w.studentCode} · {w.classNameBn} · কার্যকর:{' '}
                          {formatMonthYearBn(billingMonthToYearMonth(w.effectiveBillingMonth))}
                        </p>
                        <p className="text-xs text-[#4A524D]">কারণ: {w.reasonBn}</p>
                        <p className="text-xs text-[#666E69]">
                          আবেদনকারী: {w.requestedByNameBn} ({formatShortDateBn(w.requestedAtIso.slice(0, 10))})
                          {w.decidedByNameBn
                            ? ` · সিদ্ধান্ত: ${w.decidedByNameBn}${
                                w.decisionNoteBn ? ` (${w.decisionNoteBn})` : ''
                              }`
                            : ''}
                        </p>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                        <div className="text-left sm:text-right space-y-0.5">
                          <p className="text-base font-semibold text-[#0B5D3B] tabular-nums-bn">
                            - {formatBDT(w.waiverPaisa)}
                          </p>
                          <StatusText
                            tone={WAIVER_STATUS_TONE[w.approvalStatus]}
                            label={WAIVER_STATUS_LABELS[w.approvalStatus]}
                          />
                        </div>

                        {w.approvalStatus === 'pending' && isAdmin && (
                          <AppButton
                            variant="primary"
                            size="md"
                            leftIcon={<ShieldCheck className="h-4 w-4" />}
                            onClick={() => {
                              setActionError(null);
                              setDecidingWaiver(w);
                            }}
                          >
                            পর্যালোচনা
                          </AppButton>
                        )}
                      </div>
                    </div>
                  ))}
                </AppCard>
              )}
            </>
          )}
        </div>
      )}

      {/* ================= VIEW 3: WAIVER REPORT ================= */}
      {activeView === 'waiver-report' && (
        <div className="space-y-4">
          {waiverReportQuery.isPending ? (
            <LoadingState label="ফি ছাড় প্রতিবেদন তৈরি হচ্ছে..." rows={4} />
          ) : waiverReportQuery.isError || !waiverReport ? (
            <ErrorState
              title="ছাড় প্রতিবেদন লোড করা যায়নি"
              onRetry={() => void waiverReportQuery.refetch()}
            />
          ) : (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                <StatCard
                  label="মোট অনুমোদিত মাসিক ছাড়"
                  value={formatBDT(waiverReport.totalMonthlyWaivedPaisa)}
                  meta={`${toBengaliDigits(waiverReport.totalApprovedCount)} টি অনুমোদিত ছাড়`}
                  tone="success"
                  icon={<FileSpreadsheet className="h-4 w-4" />}
                />
                <StatCard
                  label="সম্পূর্ণ মওকুফ (১০০%)"
                  value={`${toBengaliDigits(waiverReport.fullWaiverApprovedCount)} জন`}
                  meta="মাসিক প্রাপ্য ৳ ০"
                />
                <StatCard
                  label="আংশিক ছাড়প্রাপ্ত"
                  value={`${toBengaliDigits(waiverReport.partialWaiverApprovedCount)} জন`}
                  meta="নির্দিষ্ট টাকা ছাড়"
                />
                <StatCard
                  label="অনুমোদনের অপেক্ষায়"
                  value={`${toBengaliDigits(waiverReport.totalPendingCount)} টি`}
                  meta={`প্রত্যাখ্যাত ${toBengaliDigits(waiverReport.totalRejectedCount)} টি`}
                  tone={waiverReport.totalPendingCount > 0 ? 'warning' : 'default'}
                />
              </div>

              <SectionHeader
                title="শ্রেণিভিত্তিক অনুমোদিত ছাড় প্রতিবেদন"
                subtitle="প্রতিটি বিভাগে মাসিক অনুমোদিত পূর্ণ ও আংশিক ছাড়ের সারসংক্ষেপ"
              />

              {waiverReport.byClass.length === 0 ? (
                <EmptyState
                  title="কোনো অনুমোদিত ছাড় নেই"
                  description="অ্যাডমিন কর্তৃক ছাড় অনুমোদিত হলে এখানে শ্রেণিভিত্তিক প্রতিবেদন দেখা যাবে।"
                />
              ) : (
                <AppCard padded={false} className="divide-y divide-[#EDF2EF] overflow-hidden">
                  {waiverReport.byClass.map((cls) => (
                    <ListRow
                      key={cls.classNameBn}
                      title={cls.classNameBn}
                      subtitle={`অনুমোদিত ${toBengaliDigits(cls.approvedCount)} টি · সম্পূর্ণ মওকুফ ${toBengaliDigits(
                        cls.fullWaiverCount
                      )} · আংশিক ছাড় ${toBengaliDigits(cls.partialWaiverCount)}`}
                      trailing={
                        <div className="text-right">
                          <p className="text-sm font-semibold text-[#0B5D3B] tabular-nums-bn">
                            {formatBDT(cls.totalWaivedPaisa)}
                          </p>
                          <p className="text-xs text-[#666E69]">মাসিক মোট ছাড়</p>
                        </div>
                      }
                    />
                  ))}
                </AppCard>
              )}
            </>
          )}
        </div>
      )}

      {/* Modals */}
      <WaiverRequestSheet
        open={requestOpen}
        students={studentsQuery.data ?? []}
        isAdmin={isAdmin}
        isSubmitting={requestMutation.isPending}
        submitError={actionError}
        onClose={() => setRequestOpen(false)}
        onSubmitWaiver={(payload) => requestMutation.mutate(payload)}
      />

      <WaiverDecisionSheet
        waiver={decidingWaiver}
        isSubmitting={decideMutation.isPending}
        submitError={actionError}
        onClose={() => setDecidingWaiver(null)}
        onDecide={(payload) => decideMutation.mutate(payload)}
      />

      <UnpaidStudentsSheet open={unpaidOpen} onClose={() => setUnpaidOpen(false)} />
    </div>
  );
}
