import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Banknote,
  Building2,
  Download,
  ExternalLink,
  Eye,
  FileCheck2,
  MessageCircle,
  Printer,
  Receipt,
  Search,
  Share2,
  Smartphone,
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { hasPermission } from '../auth/permissions';
import {
  MadrasaLogoMark,
  MadrasaProfileSheet,
  ReceiptViewerModal,
} from '../components/receipts';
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
import {
  fetchReceiptHistory,
  updateMadrasaProfile,
} from '../services/receiptService';
import { listStudents } from '../services/studentsService';
import type {
  IssuedReceiptRecord,
  ReceiptLayoutMode,
  UpdateMadrasaProfileInput,
} from '../types';
import { formatBDT, toBengaliDigits } from '../utils/currency';
import { formatShortDateBn } from '../utils/dates';
import {
  downloadReceiptPdf,
  formatReceiptBillingMonthsBn,
  printReceiptDocument,
  shareReceiptDocument,
} from '../utils/receiptPdfGenerator';
import {
  buildReceiptWhatsAppMessage,
  buildWhatsAppChatUrl,
} from '../utils/whatsappHelper';
import { PAYMENT_METHOD_LABELS } from '../validation/paymentSchema';

const METHOD_FILTERS = [
  { value: 'all', label: 'সকল' },
  { value: 'cash', label: 'নগদ' },
  { value: 'bkash', label: 'বিকাশ' },
  { value: 'nagad', label: 'নগদ (অ্যাপ)' },
  { value: 'bank', label: 'ব্যাংক' },
] as const;

export interface ReceiptHistoryScreenProps {
  onNavigateToCollect?: () => void;
}

export function ReceiptHistoryScreen({
  onNavigateToCollect,
}: ReceiptHistoryScreenProps = {}) {
  const { profile } = useAuth();
  const qc = useQueryClient();

  const isAdmin = hasPermission(profile?.role, 'settings:manage');

  // Filter controls
  const [searchQuery, setSearchQuery] = useState('');
  const [methodFilter, setMethodFilter] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Viewer & branding modal state
  const [activeReceipt, setActiveReceipt] = useState<IssuedReceiptRecord | null>(null);
  const [activeReceiptLayout, setActiveReceiptLayout] = useState<ReceiptLayoutMode>('a4');
  const [brandingOpen, setBrandingOpen] = useState(false);
  const [brandingError, setBrandingError] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    tone: 'success' | 'error';
    message: string;
  } | null>(null);
  const [manualShareText, setManualShareText] = useState<string | null>(null);
  const [printPageUrl, setPrintPageUrl] = useState<string | null>(null);
  const [busyReceiptId, setBusyReceiptId] = useState<string | null>(null);

  const studentsQuery = useQuery({
    queryKey: ['students', profile?.role],
    queryFn: () => listStudents(profile?.role),
    enabled: Boolean(profile),
    staleTime: 60_000,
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

  const historyQuery = useQuery({
    queryKey: ['receipt-history', searchQuery, methodFilter, dateFrom, dateTo, profile?.role],
    queryFn: () =>
      fetchReceiptHistory(profile, {
        q: searchQuery,
        method: methodFilter,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
      }),
    enabled: Boolean(profile),
  });

  const updateBrandingMutation = useMutation({
    mutationFn: (input: UpdateMadrasaProfileInput) => updateMadrasaProfile(profile, input),
    onSuccess: () => {
      setBrandingError(null);
      setBrandingOpen(false);
      setActionFeedback({
        tone: 'success',
        message:
          'মাদ্রাসার রসিদ শিরোনাম ও ঠিকানা সফলভাবে হালনাগাদ হয়েছে (ভবিষ্যতের সকল নতুন রসিদে প্রযোজ্য)।',
      });
      void qc.invalidateQueries({ queryKey: ['receipt-history'] });
    },
    onError: (err) => {
      setBrandingError(
        err instanceof Error ? err.message : 'মাদ্রাসার তথ্য সংরক্ষণ করা যায়নি।'
      );
    },
  });

  const handleQuickPdf = async (receipt: IssuedReceiptRecord, layout: ReceiptLayoutMode) => {
    setBusyReceiptId(`${receipt.id}-${layout}`);
    setActionFeedback(null);
    setManualShareText(null);
    setPrintPageUrl(null);
    try {
      const filename = await downloadReceiptPdf(receipt, layout);
      setActionFeedback({
        tone: 'success',
        message: `বাংলা পিডিএফ ডাউনলোড সম্পন্ন হয়েছে: ${filename}`,
      });
    } catch (err) {
      setActionFeedback({
        tone: 'error',
        message: err instanceof Error ? err.message : 'পিডিএফ তৈরি করতে সমস্যা হয়েছে।',
      });
    } finally {
      setBusyReceiptId(null);
    }
  };

  const handleQuickPrint = async (receipt: IssuedReceiptRecord) => {
    setBusyReceiptId(`${receipt.id}-print`);
    setActionFeedback(null);
    setManualShareText(null);
    setPrintPageUrl(null);
    try {
      const result = await printReceiptDocument(receipt, 'a4');
      if (result.status === 'blocked_in_preview') {
        setPrintPageUrl(result.printPageUrl ?? null);
      } else {
        setActionFeedback({
          tone: 'success',
          message: result.messageBn,
        });
      }
    } catch (err) {
      setActionFeedback({
        tone: 'error',
        message: err instanceof Error ? err.message : 'প্রিন্ট প্রস্তুত করতে সমস্যা হয়েছে।',
      });
    } finally {
      setBusyReceiptId(null);
    }
  };

  const handleQuickShare = async (receipt: IssuedReceiptRecord) => {
    setBusyReceiptId(`${receipt.id}-share`);
    setActionFeedback(null);
    setManualShareText(null);
    setPrintPageUrl(null);
    try {
      const result = await shareReceiptDocument(receipt, 'compact');
      setActionFeedback({
        tone: 'success',
        message: result.messageBn,
      });
      if (result.method === 'manual-copy' && result.summaryText) {
        setManualShareText(result.summaryText);
      }
    } catch (err) {
      setActionFeedback({
        tone: 'error',
        message: err instanceof Error ? err.message : 'রসিদ শেয়ার করা যায়নি।',
      });
    } finally {
      setBusyReceiptId(null);
    }
  };

  const data = historyQuery.data;

  return (
    <div className="space-y-6">
      {/* Header + Madrasa Branding Bar */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <SectionHeader
          title="রসিদ ও পিডিএফ"
          subtitle="সংরক্ষিত রসিদ দেখুন, প্রিন্ট করুন বা হোয়াটসঅ্যাপে পাঠান"
        />
        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <AppButton
              variant="outline"
              leftIcon={<Building2 className="h-4 w-4" />}
              onClick={() => {
                setBrandingError(null);
                setBrandingOpen(true);
              }}
            >
              মাদ্রাসার তথ্য
            </AppButton>
          )}
          {onNavigateToCollect && (
            <AppButton
              variant="primary"
              leftIcon={<Receipt className="h-4 w-4" />}
              onClick={onNavigateToCollect}
            >
              নতুন ফি আদায়
            </AppButton>
          )}
        </div>
      </div>

      {/* Active Institution Branding Preview */}
      {data?.institution && (
        <AppCard className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <MadrasaLogoMark size="md" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#161D19] truncate">
                {data.institution.madrasaNameBn}
              </p>
              <p className="text-xs text-[#666E69] truncate">
                {data.institution.addressBn} · ফোন: {data.institution.phoneBn}
              </p>
            </div>
          </div>
        </AppCard>
      )}

      {actionFeedback && (
        <AppCard
          variant="subtle"
          className={`p-3.5 text-xs font-medium leading-relaxed ${
            actionFeedback.tone === 'error'
              ? 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
              : 'text-[#0B5D3B]'
          }`}
        >
          {actionFeedback.message}
        </AppCard>
      )}

      {printPageUrl && (
        <div
          role="status"
          className="fixed bottom-20 lg:bottom-6 inset-x-4 lg:left-auto lg:right-6 lg:max-w-md z-50 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] p-3.5 space-y-2.5"
        >
          <div className="flex items-start justify-between gap-2">
            <p className="text-xs font-medium text-[#92400E] leading-relaxed">
              সরাসরি প্রিন্ট ব্লক হয়েছে — প্রিন্ট করতে নতুন ট্যাবে প্রিন্ট পেজ খুলুন:
            </p>
            <button
              type="button"
              onClick={() => setPrintPageUrl(null)}
              className="text-xs font-semibold text-[#92400E] hover:underline shrink-0 cursor-pointer"
            >
              বন্ধ
            </button>
          </div>
          <a
            href={printPageUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setPrintPageUrl(null)}
            className="inline-flex items-center justify-center gap-2 min-h-[40px] w-full px-4 rounded-xl bg-[#0B5D3B] text-white text-xs font-semibold hover:bg-[#08472D] transition-colors"
          >
            <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>নতুন ট্যাবে প্রিন্ট করুন</span>
          </a>
        </div>
      )}

      {manualShareText && (
        <AppCard className="p-3.5 space-y-2 border-[#CBD7D1]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#0F1F18]">
              রসিদের শেয়ারযোগ্য বিবরণ (ক্লিক করে কপি করুন)
            </span>
            <button
              type="button"
              onClick={() => setManualShareText(null)}
              className="text-xs font-semibold text-[#687C72] hover:text-[#0F1F18] cursor-pointer"
            >
              বন্ধ করুন
            </button>
          </div>
          <textarea
            readOnly
            rows={5}
            value={manualShareText}
            onClick={(e) => {
              e.currentTarget.focus();
              e.currentTarget.select();
            }}
            aria-label="রসিদের শেয়ারযোগ্য বাংলা বিবরণ"
            className="w-full rounded-lg border border-[#CBD7D1] bg-[#F8FAF9] p-2.5 text-xs text-[#0F1F18] font-mono leading-relaxed focus:outline-none focus:border-[#0B5D3B]"
          />
        </AppCard>
      )}

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <StatCard
          label="মোট সংরক্ষিত রসিদ"
          value={`${toBengaliDigits(data?.summary.totalReceiptsCount ?? 0)} টি`}
          tone="default"
          icon={<FileCheck2 className="h-4 w-4" strokeWidth={1.75} />}
        />
        <StatCard
          label="রসিদভুক্ত মোট আদায়"
          value={formatBDT(data?.summary.totalAmountReceivedPaisa ?? 0)}
          meta="ফিল্টারকৃত রসিদের যোগফল"
          tone="success"
          icon={<Receipt className="h-4 w-4" />}
        />
        <StatCard
          label="নগদ রসিদ"
          value={`${toBengaliDigits(data?.summary.cashCount ?? 0)} টি`}
          meta="অফিস কাউন্টারে গৃহীত"
          tone="default"
          icon={<Banknote className="h-4 w-4" />}
        />
        <StatCard
          label="ডিজিটাল রসিদ"
          value={`${toBengaliDigits(data?.summary.digitalCount ?? 0)} টি`}
          meta="বিকাশ · নগদ · ব্যাংক"
          tone="default"
          icon={<Smartphone className="h-4 w-4" />}
        />
      </div>

      {/* Search & Filter Toolbar */}
      <div className="space-y-3.5 pb-4 border-b border-[#E3E6E4]">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-6">
            <AppInput
              label="রসিদ বা শিক্ষার্থী খুঁজুন"
              placeholder="রসিদ নং, শিক্ষার্থীর নাম, আইডি, ট্রানজেকশন আইডি বা আদায়কারী..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              leftAdornment={<Search className="h-4 w-4 text-[#687C72]" />}
            />
          </div>
          <div className="md:col-span-3">
            <AppInput
              label="শুরুর তারিখ"
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
            />
          </div>
          <div className="md:col-span-3">
            <AppInput
              label="শেষ তারিখ"
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <SegmentedControl
            ariaLabel="পেমেন্ট মাধ্যম ফিল্টার"
            options={METHOD_FILTERS}
            value={methodFilter}
            onChange={setMethodFilter}
          />
          {(searchQuery || methodFilter !== 'all' || dateFrom || dateTo) && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setMethodFilter('all');
                setDateFrom('');
                setDateTo('');
              }}
              className="text-xs font-semibold text-[#0B5D3B] hover:underline cursor-pointer min-h-[36px] px-2"
            >
              ফিল্টার রিসেট করুন
            </button>
          )}
        </div>
      </div>

      {/* Receipt History List */}
      {historyQuery.isPending ? (
        <LoadingState label="রসিদের ইতিহাস লোড হচ্ছে..." rows={4} />
      ) : historyQuery.isError ? (
        <ErrorState
          title="রসিদ তালিকা লোড করা যায়নি"
          description={
            historyQuery.error instanceof Error
              ? historyQuery.error.message
              : 'সার্ভার থেকে রসিদ তথ্য পাওয়া যায়নি।'
          }
          onRetry={() => void historyQuery.refetch()}
        />
      ) : !data?.receipts.length ? (
        <EmptyState
          title="কোনো সংরক্ষিত রসিদ পাওয়া যায়নি"
          description="ফি আদায় হলে রসিদ এখানে দেখা যাবে"
          icon={<Receipt className="h-5 w-5" strokeWidth={1.75} />}
          actionLabel={onNavigateToCollect ? 'ফি আদায় পাতায় যান' : undefined}
          onAction={onNavigateToCollect}
        />
      ) : (
        <AppCard padded={false} className="divide-y divide-[#EDF2EF] overflow-hidden">
          {data.receipts.map((rcpt) => {
            const monthsLabel = formatReceiptBillingMonthsBn(rcpt);
            const methodLabel =
              PAYMENT_METHOD_LABELS[rcpt.paymentMethod] ?? rcpt.paymentMethod;
            const phone = rcpt.guardianPhone ?? studentPhoneMap.get(rcpt.studentId) ?? null;
            const waUrl = buildWhatsAppChatUrl(phone, buildReceiptWhatsAppMessage(rcpt));
            return (
              <div
                key={rcpt.id}
                className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-[#F8FAF9] transition-colors"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="text-sm font-bold text-[#0B5D3B] tabular-nums-bn">
                      {rcpt.receiptNumber}
                    </span>
                    <span className="text-[#CBD7D1]" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-sm font-bold text-[#0F1F18]">
                      {rcpt.studentNameBn}
                    </span>
                    <span className="text-[#CBD7D1]" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-xs text-[#687C72]">
                      {rcpt.studentCode} · {rcpt.classNameBn}
                    </span>
                  </div>

                  <p className="text-xs text-[#44594F]">
                    বিলিং মাস: <span className="font-semibold">{monthsLabel}</span> · মাধ্যম:{' '}
                    <span className="font-semibold">{methodLabel}</span>
                    {rcpt.transactionRef ? ` · ট্রানজেকশন: ${rcpt.transactionRef}` : ''}
                  </p>

                  <p className="text-xs text-[#687C72] tabular-nums-bn">
                    তারিখ: {formatShortDateBn(rcpt.paymentDateIso.slice(0, 10))} · আদায়কারী:{' '}
                    {rcpt.receiverNameBn} · পরবর্তী বকেয়া:{' '}
                    <span
                      className={
                        rcpt.remainingBalancePaisa > 0
                          ? 'font-semibold text-[#B45309]'
                          : 'font-semibold text-[#0B5D3B]'
                      }
                    >
                      {formatBDT(rcpt.remainingBalancePaisa)}
                    </span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between lg:justify-end gap-3 shrink-0">
                  <div className="text-left lg:text-right mr-1">
                    <p className="text-base font-bold text-[#0B5D3B] tabular-nums-bn">
                      {formatBDT(rcpt.amountReceivedPaisa)}
                    </p>
                    <StatusText tone="success" label="সংরক্ষিত রসিদ" />
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <AppButton
                      size="md"
                      variant="primary"
                      leftIcon={<Eye className="h-3.5 w-3.5" />}
                      onClick={() => {
                        setActiveReceiptLayout('a4');
                        setActiveReceipt(rcpt);
                      }}
                    >
                      দেখুন
                    </AppButton>
                    <AppButton
                      size="md"
                      variant="outline"
                      isLoading={busyReceiptId === `${rcpt.id}-a4`}
                      leftIcon={<Download className="h-3.5 w-3.5" />}
                      onClick={() => void handleQuickPdf(rcpt, 'a4')}
                    >
                      A4 পিডিএফ
                    </AppButton>
                    <AppButton
                      size="md"
                      variant="outline"
                      isLoading={busyReceiptId === `${rcpt.id}-compact`}
                      leftIcon={<Download className="h-3.5 w-3.5" />}
                      onClick={() => void handleQuickPdf(rcpt, 'compact')}
                    >
                      কম্প্যাক্ট
                    </AppButton>
                    {waUrl && (
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`${rcpt.receiptNumber} হোয়াটসঅ্যাপে পাঠান`}
                        title="হোয়াটসঅ্যাপে রসিদ পাঠান"
                        className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-[#ECFDF5] border border-[#B7E2CF] text-[#15803D] hover:bg-[#D1FAE5] inline-flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16A34A]/40"
                      >
                        <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span className="hidden sm:inline">হোয়াটসঅ্যাপ</span>
                      </a>
                    )}
                    <AppButton
                      size="md"
                      variant="ghost"
                      isLoading={busyReceiptId === `${rcpt.id}-print`}
                      aria-label={`${rcpt.receiptNumber} প্রিন্ট করুন`}
                      onClick={() => void handleQuickPrint(rcpt)}
                    >
                      <Printer className="h-4 w-4" />
                    </AppButton>
                    <AppButton
                      size="md"
                      variant="ghost"
                      isLoading={busyReceiptId === `${rcpt.id}-share`}
                      aria-label={`${rcpt.receiptNumber} শেয়ার করুন`}
                      onClick={() => void handleQuickShare(rcpt)}
                    >
                      <Share2 className="h-4 w-4" />
                    </AppButton>
                  </div>
                </div>
              </div>
            );
          })}
        </AppCard>
      )}

      {/* Immutable Receipt Viewer Modal */}
      <ReceiptViewerModal
        receipt={activeReceipt}
        defaultLayout={activeReceiptLayout}
        onClose={() => setActiveReceipt(null)}
      />

      {/* Admin Madrasa Branding Editor */}
      <MadrasaProfileSheet
        open={brandingOpen}
        onClose={() => setBrandingOpen(false)}
        institution={data?.institution ?? null}
        isSubmitting={updateBrandingMutation.isPending}
        errorMessage={brandingError}
        onSubmit={(input) => updateBrandingMutation.mutate(input)}
      />
    </div>
  );
}
