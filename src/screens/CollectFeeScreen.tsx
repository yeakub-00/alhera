import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  CheckSquare,
  MessageCircle,
  Receipt,
  Search,
  Square,
  Users,
  Wallet,
  Zap,
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { useFirebaseSync } from '../auth/FirebaseSyncContext';
import {
  ClassDirectoryGrid,
  ClassStudentRoster,
  PaymentConfirmSheet,
  PaymentReceiptSheet,
  type ClassGridFilter,
} from '../components/payments';
import {
  AppButton,
  AppCard,
  AppInput,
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
import {
  BENGALI_MONTH_OPTIONS,
  deriveRollNumberFromCode,
  FEE_PARTICULARS,
  type FeeParticularKey,
} from '../constants/feeParticulars';
import {
  fetchStudentFeeHistory,
  syncStudentsToFeeBackend,
} from '../services/feeConfigService';
import {
  collectStudentPayment,
  createPaymentIdempotencyKey,
  fetchClassCollectionSummary,
  fetchStudentFeeAccount,
  previewPaymentAllocation,
  searchStudentFeeAccounts,
} from '../services/paymentService';
import { listStudents } from '../services/studentsService';
import type {
  AllocationPreviewResponse,
  CollectedPaymentReceipt,
  CollectionPaymentMethod,
  FeeLineItemInput,
} from '../types';
import {
  bdtToPaisa,
  formatBDT,
  normalizeNumericInput,
  toBengaliDigits,
} from '../utils/currency';
import { formatMonthYearBn, formatShortDateBn } from '../utils/dates';
import {
  buildDueReminderWhatsAppMessage,
  buildWhatsAppChatUrl,
  formatPhoneForWhatsApp,
} from '../utils/whatsappHelper';
import {
  COLLECTION_PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  REQUIRES_TRANSACTION_ID,
} from '../validation/paymentSchema';

type CollectViewMode = 'by_class' | 'search';
type BillingFormMode = 'quick' | 'detailed';

const YEAR_OPTIONS = ['2025', '2026', '2027'] as const;

const INVOICE_STATUS_BN = {
  paid: { label: 'পরিশোধিত', tone: 'success' as const },
  partial: { label: 'আংশিক পরিশোধ', tone: 'warning' as const },
  unpaid: { label: 'বকেয়া', tone: 'danger' as const },
};

function buildMonthLabelBn(monthValue: string, yearValue: string): string {
  const found = BENGALI_MONTH_OPTIONS.find((m) => m.value === monthValue);
  const monthBn = found?.labelBn ?? monthValue;
  return `${monthBn} ${toBengaliDigits(yearValue)}`;
}

function buildMultiMonthLabelBn(monthKeys: readonly string[], fallbackSingle: string): string {
  if (monthKeys.length === 0) return fallbackSingle;
  if (monthKeys.length === 1) {
    const [yr, mo] = monthKeys[0].split('-');
    return buildMonthLabelBn(mo ?? '12', yr ?? '2026');
  }
  const sorted = [...monthKeys].sort();
  const labels = sorted.map((ym) => {
    const [, mo] = ym.split('-');
    return BENGALI_MONTH_OPTIONS.find((m) => m.value === mo)?.labelBn ?? ym;
  });
  const firstYear = sorted[0]?.split('-')[0] ?? '2026';
  const lastYear = sorted[sorted.length - 1]?.split('-')[0] ?? firstYear;
  const yearLabel =
    firstYear === lastYear
      ? toBengaliDigits(firstYear)
      : `${toBengaliDigits(firstYear)}–${toBengaliDigits(lastYear)}`;
  return `${labels.join(', ')} ${yearLabel}`.slice(0, 118);
}

export function CollectFeeScreen() {
  const { profile } = useAuth();
  const { scheduleCloudPush } = useFirebaseSync();
  const qc = useQueryClient();

  // Step 1: Class-wise drill-down (default) OR direct global search
  const [viewMode, setViewMode] = useState<CollectViewMode>('by_class');
  const [billingMode, setBillingMode] = useState<BillingFormMode>('quick');
  const [classFilter, setClassFilter] = useState<ClassGridFilter>('all');
  const [selectedClassName, setSelectedClassName] = useState<string | null>(null);
  const [classSearchQuery, setClassSearchQuery] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);

  // Month selector for Monthly Tuition / Hostel Fee
  const [selectedMonthValue, setSelectedMonthValue] = useState<string>('12');
  const [selectedYearValue, setSelectedYearValue] = useState<string>('2026');
  const [quickSelectedMonths, setQuickSelectedMonths] = useState<string[]>(['2026-12']);

  // 13 Fee Particulars + Invoice multi-select & payment form state
  const [selectedInvoiceIds, setSelectedInvoiceIds] = useState<string[]>([]);
  const [itemAmounts, setItemAmounts] = useState<Partial<Record<FeeParticularKey, string>>>({});
  const [amountInput, setAmountInput] = useState('');
  const [amountManuallyEdited, setAmountManuallyEdited] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<CollectionPaymentMethod>('cash');
  const [transactionRef, setTransactionRef] = useState('');
  const [noteBn, setNoteBn] = useState('');
  const [allowExcessAsCredit, setAllowExcessAsCredit] = useState(false);

  // Idempotent checkout confirmation & unique receipt state
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() =>
    createPaymentIdempotencyKey()
  );
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isPreparingConfirm, setIsPreparingConfirm] = useState(false);
  const [confirmedPreview, setConfirmedPreview] = useState<AllocationPreviewResponse | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [activeReceipt, setActiveReceipt] = useState<CollectedPaymentReceipt | null>(null);
  const autoSelectedStudentRef = useRef<string | null>(null);

  const tuitionMonthLabelBn = useMemo(() => {
    const single = buildMonthLabelBn(selectedMonthValue, selectedYearValue);
    if (billingMode === 'quick') {
      return buildMultiMonthLabelBn(quickSelectedMonths, single);
    }
    return single;
  }, [billingMode, quickSelectedMonths, selectedMonthValue, selectedYearValue]);

  const allStudentsDirectoryQuery = useQuery({
    queryKey: ['students-directory-for-siblings', profile?.role],
    queryFn: () => listStudents(profile?.role),
    enabled: Boolean(profile),
    staleTime: 60_000,
  });

  // Authoritative per-class collection summary (Play -> Class 10 Dakhil + custom classes)
  const classSummaryQuery = useQuery({
    queryKey: ['payment-class-summary', profile?.role],
    queryFn: async () => {
      const students = await listStudents(profile?.role);
      await syncStudentsToFeeBackend(profile, students);
      return fetchClassCollectionSummary(profile);
    },
    enabled: Boolean(profile && viewMode === 'by_class'),
  });

  // Students inside the selected class (ordered with due students first)
  const classStudentsQuery = useQuery({
    queryKey: ['payment-class-students', selectedClassName, classSearchQuery, profile?.role],
    queryFn: async () => {
      const students = await listStudents(profile?.role);
      await syncStudentsToFeeBackend(profile, students);
      return searchStudentFeeAccounts(profile, classSearchQuery, selectedClassName!);
    },
    enabled: Boolean(profile && viewMode === 'by_class' && selectedClassName),
  });

  // Direct global student search across all classes
  const accountsQuery = useQuery({
    queryKey: ['payment-student-accounts', searchQuery, profile?.role],
    queryFn: async () => {
      const students = await listStudents(profile?.role);
      await syncStudentsToFeeBackend(profile, students);
      return searchStudentFeeAccounts(profile, searchQuery);
    },
    enabled: Boolean(profile && viewMode === 'search'),
  });

  const accountQuery = useQuery({
    queryKey: ['student-fee-account', selectedStudentId, profile?.role],
    queryFn: () => fetchStudentFeeAccount(profile, selectedStudentId!),
    enabled: Boolean(profile && selectedStudentId),
  });

  const studentFeeHistoryQuery = useQuery({
    queryKey: [
      'student-fee-rate-for-collect',
      selectedStudentId,
      `${selectedYearValue}-${selectedMonthValue}`,
      profile?.role,
    ],
    queryFn: () =>
      fetchStudentFeeHistory(
        profile,
        selectedStudentId!,
        `${selectedYearValue}-${selectedMonthValue}`
      ),
    enabled: Boolean(profile && selectedStudentId),
  });

  const monthlyTuitionRatePaisa = useMemo(() => {
    const resolved = studentFeeHistoryQuery.data?.currentResolved.netPayablePaisa ?? 0;
    if (resolved > 0) return resolved;
    const matchedStudent = allStudentsDirectoryQuery.data?.find((s) => s.id === selectedStudentId);
    return matchedStudent?.customMonthlyFeePaisa ?? 0;
  }, [allStudentsDirectoryQuery.data, selectedStudentId, studentFeeHistoryQuery.data]);

  // Auto-select earliest outstanding invoice once when opening a student's fee account
  useEffect(() => {
    if (!selectedStudentId) {
      autoSelectedStudentRef.current = null;
      return;
    }
    if (accountQuery.isPending || accountQuery.data?.student.studentId !== selectedStudentId) {
      return;
    }
    if (autoSelectedStudentRef.current === selectedStudentId) {
      return;
    }
    autoSelectedStudentRef.current = selectedStudentId;

    const outstanding = accountQuery.data?.outstandingInvoices ?? [];
    if (outstanding.length > 0) {
      const firstInv = outstanding[0];
      const [yr, mo] = firstInv.invoiceMonth.split('-');
      if (yr && mo) {
        setSelectedYearValue(yr);
        setSelectedMonthValue(mo);
      }
      setQuickSelectedMonths([firstInv.invoiceMonth]);
      const dueBdt = Math.round(firstInv.remainingDuePaisa / 100);
      if (dueBdt > 0) {
        setItemAmounts((curr) => ({
          ...curr,
          monthly_tuition_fee: String(dueBdt),
        }));
        setAmountInput(String(dueBdt));
      }
      setSelectedInvoiceIds([firstInv.id]);
    } else {
      setSelectedInvoiceIds([]);
      setQuickSelectedMonths([`${selectedYearValue}-${selectedMonthValue}`]);
    }
  }, [
    selectedStudentId,
    accountQuery.isPending,
    accountQuery.data,
    selectedYearValue,
    selectedMonthValue,
  ]);

  const feeItemsPayload = useMemo<FeeLineItemInput[]>(() => {
    const list: FeeLineItemInput[] = [];
    for (const def of FEE_PARTICULARS) {
      const raw = itemAmounts[def.key] ?? '';
      const clean = normalizeNumericInput(raw);
      const num = Number(clean);
      if (!clean || Number.isNaN(num) || num <= 0) continue;
      list.push({
        key: def.key,
        amountPaisa: bdtToPaisa(num),
        monthLabelBn: def.supportsMonth ? tuitionMonthLabelBn : null,
      });
    }
    return list;
  }, [itemAmounts, tuitionMonthLabelBn]);

  const feeItemsTotalPaisa = useMemo(
    () => feeItemsPayload.reduce((sum, item) => sum + item.amountPaisa, 0),
    [feeItemsPayload]
  );

  const parsedAmountPaisa = useMemo(() => {
    const clean = normalizeNumericInput(amountInput);
    const num = Number(clean);
    if (!clean || Number.isNaN(num) || num <= 0) return 0;
    return bdtToPaisa(num);
  }, [amountInput]);

  const hasAnyFeeSelected = selectedInvoiceIds.length > 0 || feeItemsPayload.length > 0;

  // Reset idempotency key whenever core payment parameters change
  useEffect(() => {
    setIdempotencyKey(createPaymentIdempotencyKey());
  }, [
    selectedStudentId,
    selectedInvoiceIds,
    feeItemsPayload,
    tuitionMonthLabelBn,
    parsedAmountPaisa,
    paymentMethod,
    allowExcessAsCredit,
  ]);

  // Live backend allocation preview (all math computed strictly on backend)
  const allocationPreviewQuery = useQuery({
    queryKey: [
      'payment-allocation-preview',
      selectedStudentId,
      selectedInvoiceIds,
      feeItemsPayload,
      tuitionMonthLabelBn,
      parsedAmountPaisa,
      allowExcessAsCredit,
    ],
    queryFn: () =>
      previewPaymentAllocation(profile, {
        studentId: selectedStudentId!,
        invoiceIds: selectedInvoiceIds,
        amountPaisa: parsedAmountPaisa,
        allowExcessAsCredit,
        feeItems: feeItemsPayload,
        tuitionMonthLabelBn,
      }),
    enabled: Boolean(
      profile && selectedStudentId && hasAnyFeeSelected && parsedAmountPaisa > 0
    ),
  });

  const outstandingInvoices = accountQuery.data?.outstandingInvoices ?? [];

  const totalSelectedOutstandingPaisa = useMemo(
    () =>
      outstandingInvoices
        .filter((inv) => selectedInvoiceIds.includes(inv.id))
        .reduce((sum, inv) => sum + inv.remainingDuePaisa, 0),
    [outstandingInvoices, selectedInvoiceIds]
  );

  const expectedCurrentBillPaisa = useMemo(() => {
    const tuitionFromItems =
      feeItemsPayload.find((i) => i.key === 'monthly_tuition_fee')?.amountPaisa ?? 0;
    const nonTuitionFromItems = feeItemsPayload
      .filter((i) => i.key !== 'monthly_tuition_fee')
      .reduce((sum, i) => sum + i.amountPaisa, 0);
    const extraTuition =
      selectedInvoiceIds.length > 0
        ? Math.max(0, tuitionFromItems - totalSelectedOutstandingPaisa)
        : tuitionFromItems;
    return totalSelectedOutstandingPaisa + nonTuitionFromItems + extraTuition;
  }, [feeItemsPayload, selectedInvoiceIds.length, totalSelectedOutstandingPaisa]);

  const account = accountQuery.data;

  // Siblings matching the same normalized guardian phone number
  const siblingStudents = useMemo(() => {
    if (!account || !allStudentsDirectoryQuery.data) return [];
    const currentPhone = formatPhoneForWhatsApp(account.student.guardianPhone);
    if (!currentPhone || currentPhone.length < 8) return [];
    return allStudentsDirectoryQuery.data.filter((st) => {
      if (st.id === account.student.studentId || st.isArchived || !st.isActive) return false;
      const stPhone = formatPhoneForWhatsApp(st.guardianPhone);
      return Boolean(stPhone && stPhone === currentPhone);
    });
  }, [account, allStudentsDirectoryQuery.data]);

  const dueReminderWhatsAppUrl = useMemo(() => {
    if (!account || account.student.totalOutstandingPaisa <= 0) return null;
    const phone = account.student.guardianPhone;
    const msg = buildDueReminderWhatsAppMessage({
      studentNameBn: account.student.fullNameBn,
      classNameBn: account.student.classNameBn,
      dueAmountPaisa: account.student.totalOutstandingPaisa,
      monthLabelBn: outstandingInvoices
        .slice(0, 3)
        .map((i) => formatMonthYearBn(i.invoiceMonth))
        .join(', '),
    });
    return buildWhatsAppChatUrl(phone, msg);
  }, [account, outstandingInvoices]);

  const collectMutation = useMutation({
    mutationFn: () =>
      collectStudentPayment(profile, {
        studentId: selectedStudentId!,
        invoiceIds: selectedInvoiceIds,
        amountPaisa: parsedAmountPaisa,
        paymentMethod,
        transactionRef: paymentMethod === 'cash' ? null : transactionRef.trim() || null,
        noteBn: noteBn.trim() || null,
        idempotencyKey,
        allowExcessAsCredit,
        feeItems: feeItemsPayload,
        tuitionMonthLabelBn,
        rollNo:
          accountQuery.data?.student.rollNo ??
          (accountQuery.data?.student.studentCode
            ? deriveRollNumberFromCode(accountQuery.data.student.studentCode)
            : null),
      }),
    onSuccess: async (receipt) => {
      setFormError(null);
      setConfirmOpen(false);
      setConfirmedPreview(null);
      setActiveReceipt(receipt);
      setSelectedInvoiceIds([]);
      setItemAmounts({});
      setAmountInput('');
      setAmountManuallyEdited(false);
      setTransactionRef('');
      setNoteBn('');
      setAllowExcessAsCredit(false);
      setIdempotencyKey(createPaymentIdempotencyKey());

      await Promise.all([
        qc.invalidateQueries({ queryKey: ['student-fee-account'] }),
        qc.invalidateQueries({ queryKey: ['payment-student-accounts'] }),
        qc.invalidateQueries({ queryKey: ['payment-class-summary'] }),
        qc.invalidateQueries({ queryKey: ['payment-class-students'] }),
        qc.invalidateQueries({ queryKey: ['generated-invoices'] }),
        qc.invalidateQueries({ queryKey: ['student-fee-history'] }),
        qc.invalidateQueries({ queryKey: ['receipt-history'] }),
        qc.invalidateQueries({ queryKey: ['arrears-report'] }),
        qc.invalidateQueries({ queryKey: ['live-financial-summary'] }),
        qc.invalidateQueries({ queryKey: ['cashbook-report'] }),
      ]);
      scheduleCloudPush();
    },
    onError: (err) => {
      setFormError(err instanceof Error ? err.message : 'পেমেন্ট সংরক্ষণ করা যায়নি।');
    },
  });

  const openStudentFeeAccount = (studentId: string) => {
    autoSelectedStudentRef.current = null;
    setFormError(null);
    setConfirmOpen(false);
    setConfirmedPreview(null);
    setSelectedInvoiceIds([]);
    setItemAmounts({});
    setAmountInput('');
    setAmountManuallyEdited(false);
    setSelectedMonthValue('12');
    setSelectedYearValue('2026');
    setQuickSelectedMonths(['2026-12']);
    setTransactionRef('');
    setNoteBn('');
    setAllowExcessAsCredit(false);
    setSelectedStudentId(studentId);
  };

  const syncAmountIfNotManual = (
    nextItems: Partial<Record<FeeParticularKey, string>>,
    nextInvoiceIds: string[]
  ) => {
    if (amountManuallyEdited) return;
    let sumPaisa = 0;
    let tuitionPaisa = 0;
    for (const def of FEE_PARTICULARS) {
      const clean = normalizeNumericInput(nextItems[def.key] ?? '');
      const num = Number(clean);
      if (!clean || Number.isNaN(num) || num <= 0) continue;
      const p = bdtToPaisa(num);
      if (def.key === 'monthly_tuition_fee') {
        tuitionPaisa = p;
      } else {
        sumPaisa += p;
      }
    }
    const invTotal = outstandingInvoices
      .filter((inv) => nextInvoiceIds.includes(inv.id))
      .reduce((sum, inv) => sum + inv.remainingDuePaisa, 0);
    const totalPaisa = invTotal + sumPaisa + (nextInvoiceIds.length > 0 ? Math.max(0, tuitionPaisa - invTotal) : tuitionPaisa);
    setAmountInput(totalPaisa > 0 ? String(Math.round(totalPaisa / 100)) : '');
  };

  const handleParticularAmountChange = (key: FeeParticularKey, rawValue: string) => {
    const clean = normalizeNumericInput(rawValue);
    const nextItems: Partial<Record<FeeParticularKey, string>> = {
      ...itemAmounts,
      [key]: clean,
    };
    setItemAmounts(nextItems);
    syncAmountIfNotManual(nextItems, selectedInvoiceIds);
  };

  const toggleInvoiceSelection = (invoiceId: string) => {
    const nextIds = selectedInvoiceIds.includes(invoiceId)
      ? selectedInvoiceIds.filter((id) => id !== invoiceId)
      : [...selectedInvoiceIds, invoiceId];

    setSelectedInvoiceIds(nextIds);

    const selectedInvs = outstandingInvoices.filter((inv) => nextIds.includes(inv.id));
    const totalDue = selectedInvs.reduce((sum, inv) => sum + inv.remainingDuePaisa, 0);

    if (selectedInvs.length > 0) {
      const latest = selectedInvs[selectedInvs.length - 1];
      const [yr, mo] = latest.invoiceMonth.split('-');
      if (yr && mo) {
        setSelectedYearValue(yr);
        setSelectedMonthValue(mo);
      }
    }

    const nextItems: Partial<Record<FeeParticularKey, string>> = {
      ...itemAmounts,
      monthly_tuition_fee: totalDue > 0 ? String(Math.round(totalDue / 100)) : '',
    };
    setItemAmounts(nextItems);
    syncAmountIfNotManual(nextItems, nextIds);
  };

  const selectAllOutstanding = () => {
    const allIds = outstandingInvoices.map((inv) => inv.id);
    setSelectedInvoiceIds(allIds);
    const totalDue = outstandingInvoices.reduce((sum, inv) => sum + inv.remainingDuePaisa, 0);
    const nextItems: Partial<Record<FeeParticularKey, string>> = {
      ...itemAmounts,
      monthly_tuition_fee: totalDue > 0 ? String(Math.round(totalDue / 100)) : '',
    };
    setItemAmounts(nextItems);
    setAmountManuallyEdited(false);
    const nonTuition = FEE_PARTICULARS.filter((d) => d.key !== 'monthly_tuition_fee').reduce(
      (sum, d) => {
        const val = Number(normalizeNumericInput(nextItems[d.key] ?? ''));
        return sum + (Number.isNaN(val) ? 0 : bdtToPaisa(val));
      },
      0
    );
    const grand = totalDue + nonTuition;
    if (grand > 0) {
      setAmountInput(String(Math.round(grand / 100)));
    }
  };

  const handleClearParticulars = () => {
    setFormError(null);
    setConfirmedPreview(null);
    setItemAmounts({});
    setSelectedInvoiceIds([]);
    setQuickSelectedMonths([]);
    setAmountManuallyEdited(false);
    setAmountInput('');
  };

  const applyQuickMonthsSelection = (nextMonths: string[]) => {
    const uniqueSorted = Array.from(new Set(nextMonths)).sort();
    setQuickSelectedMonths(uniqueSorted);
    setAmountManuallyEdited(false);

    if (uniqueSorted.length === 0) {
      setSelectedInvoiceIds([]);
      setItemAmounts((curr) => ({ ...curr, monthly_tuition_fee: '' }));
      setAmountInput('');
      return;
    }

    const matchedInvIds: string[] = [];
    let totalPaisa = 0;

    for (const ym of uniqueSorted) {
      const inv = outstandingInvoices.find((i) => i.invoiceMonth === ym);
      if (inv) {
        matchedInvIds.push(inv.id);
        totalPaisa += inv.remainingDuePaisa;
      } else {
        totalPaisa += monthlyTuitionRatePaisa;
      }
    }

    setSelectedInvoiceIds(matchedInvIds);
    const totalBdt = totalPaisa > 0 ? Math.round(totalPaisa / 100) : 0;
    const nextItems: Partial<Record<FeeParticularKey, string>> = {
      ...itemAmounts,
      monthly_tuition_fee: totalBdt > 0 ? String(totalBdt) : '',
    };
    setItemAmounts(nextItems);

    const nonTuitionPaisa = FEE_PARTICULARS.filter((d) => d.key !== 'monthly_tuition_fee').reduce(
      (sum, d) => {
        const val = Number(normalizeNumericInput(nextItems[d.key] ?? ''));
        return sum + (Number.isNaN(val) ? 0 : bdtToPaisa(val));
      },
      0
    );
    const grandTotalPaisa = totalPaisa + nonTuitionPaisa;
    setAmountInput(grandTotalPaisa > 0 ? String(Math.round(grandTotalPaisa / 100)) : '');
  };

  const toggleQuickMonthPill = (yearMonth: string) => {
    const exists = quickSelectedMonths.includes(yearMonth);
    const next = exists
      ? quickSelectedMonths.filter((m) => m !== yearMonth)
      : [...quickSelectedMonths, yearMonth];
    applyQuickMonthsSelection(next);
  };

  const handleOpenConfirm = async () => {
    setFormError(null);

    if (!selectedStudentId) return;
    if (!hasAnyFeeSelected) {
      setFormError('অন্তত একটি ফি খাত (যেমন: ভর্তি ফি, মাসিক টিউশন ফি) অথবা বকেয়া মাস নির্বাচন করুন।');
      return;
    }
    if (parsedAmountPaisa <= 0) {
      setFormError('আদায়কৃত টাকার পরিমাণ শূন্যের চেয়ে বেশি হতে হবে।');
      return;
    }
    if (
      REQUIRES_TRANSACTION_ID.has(paymentMethod) &&
      transactionRef.trim().length < 4
    ) {
      setFormError('বিকাশ, নগদ বা ব্যাংক পেমেন্টের জন্য বৈধ ট্রানজেকশন আইডি আবশ্যক (কমপক্ষে ৪ অক্ষর)।');
      return;
    }

    let latestPreview = allocationPreviewQuery.data;
    if (
      !latestPreview ||
      allocationPreviewQuery.isFetching ||
      latestPreview.amountPaisa !== parsedAmountPaisa
    ) {
      setIsPreparingConfirm(true);
      try {
        latestPreview = await previewPaymentAllocation(profile, {
          studentId: selectedStudentId,
          invoiceIds: selectedInvoiceIds,
          amountPaisa: parsedAmountPaisa,
          allowExcessAsCredit,
          feeItems: feeItemsPayload,
          tuitionMonthLabelBn,
        });
      } catch (err) {
        setFormError(
          err instanceof Error ? err.message : 'অর্থ বণ্টন যাচাই করতে সমস্যা হয়েছে।'
        );
        return;
      } finally {
        setIsPreparingConfirm(false);
      }
    }

    if (!latestPreview?.isValid) {
      setFormError(
        latestPreview?.validationErrorBn ?? 'অর্থ বণ্টন যাচাইকরণ অসম্পূর্ণ রয়েছে।'
      );
      return;
    }

    setConfirmedPreview(latestPreview);
    setConfirmOpen(true);
  };

  // --- VIEW 1 & 2: Class-Wise Drill-Down (Default) OR Direct Global Search ---
  if (!selectedStudentId) {
    const accounts = accountsQuery.data ?? [];
    const selectedClassSummary =
      classSummaryQuery.data?.classes.find((c) => c.classNameBn === selectedClassName) ?? null;

    return (
      <div className="space-y-5">
        <SectionHeader
          title="শিক্ষার্থী ফি আদায়"
          subtitle="শ্রেণি নির্বাচন করে অথবা নাম/আইডি দিয়ে খুঁজে শিক্ষার্থীর বেতন ও অন্যান্য ফি আদায় এবং মানি রসিদ তৈরি করুন"
          action={
            <SegmentedControl
              ariaLabel="ফি আদায়ের ধরন"
              value={viewMode}
              onChange={(nextMode) => {
                setViewMode(nextMode);
                if (nextMode === 'search') {
                  setSelectedClassName(null);
                  setClassSearchQuery('');
                }
              }}
              options={[
                { value: 'by_class', label: 'শ্রেণি অনুযায়ী' },
                { value: 'search', label: 'সরাসরি খুঁজুন' },
              ]}
            />
          }
        />

        {viewMode === 'by_class' ? (
          selectedClassName ? (
            <ClassStudentRoster
              classNameBn={selectedClassName}
              classSummary={selectedClassSummary}
              students={classStudentsQuery.data ?? []}
              searchQuery={classSearchQuery}
              isLoading={classStudentsQuery.isPending}
              isError={classStudentsQuery.isError}
              errorMessage={
                classStudentsQuery.error instanceof Error
                  ? classStudentsQuery.error.message
                  : undefined
              }
              onSearchChange={setClassSearchQuery}
              onBackToClasses={() => {
                setSelectedClassName(null);
                setClassSearchQuery('');
              }}
              onSelectStudent={openStudentFeeAccount}
              onRetry={() => void classStudentsQuery.refetch()}
            />
          ) : (
            <ClassDirectoryGrid
              overview={classSummaryQuery.data}
              isLoading={classSummaryQuery.isPending}
              isError={classSummaryQuery.isError}
              errorMessage={
                classSummaryQuery.error instanceof Error
                  ? classSummaryQuery.error.message
                  : undefined
              }
              filter={classFilter}
              onFilterChange={setClassFilter}
              onSelectClass={(cls) => {
                setSelectedClassName(cls);
                setClassSearchQuery('');
              }}
              onRetry={() => void classSummaryQuery.refetch()}
            />
          )
        ) : (
          <div className="space-y-4">
            <AppInput
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="শিক্ষার্থীর নাম, আইডি (যেমন: MFM-2026-1002) বা শ্রেণি দিয়ে খুঁজুন..."
              leftAdornment={<Search className="h-4 w-4" />}
            />

            {accountsQuery.isPending ? (
              <LoadingState label="শিক্ষার্থীদের বকেয়া অ্যাকাউন্ট লোড হচ্ছে..." rows={5} />
            ) : accountsQuery.isError ? (
              <ErrorState
                title="শিক্ষার্থী তালিকা লোড করা যায়নি"
                description={
                  accountsQuery.error instanceof Error
                    ? accountsQuery.error.message
                    : 'সার্ভারের সাথে সংযোগ বিচ্ছিন্ন হয়েছে।'
                }
                onRetry={() => void accountsQuery.refetch()}
              />
            ) : accounts.length === 0 ? (
              <EmptyState
                title="কোনো শিক্ষার্থী পাওয়া যায়নি"
                description="অন্য নাম, শ্রেণি বা শিক্ষার্থী আইডি দিয়ে অনুসন্ধান করুন।"
                icon={<Search className="h-6 w-6" />}
              />
            ) : (
              <AppCard padded={false} className="divide-y divide-[#EDF2EF] overflow-hidden">
                {accounts.map((acc) => (
                  <ListRow
                    key={acc.studentId}
                    onClick={() => openStudentFeeAccount(acc.studentId)}
                    showChevron
                    leading={
                      <div className="h-10 w-10 rounded-xl bg-[#ECFDF5] text-[#0B5D3B] flex items-center justify-center font-bold text-sm">
                        {acc.fullNameBn.slice(0, 1)}
                      </div>
                    }
                    title={acc.fullNameBn}
                    subtitle={`${acc.studentCode} · রোল: ${toBengaliDigits(
                      acc.rollNo ?? deriveRollNumberFromCode(acc.studentCode)
                    )} · ${acc.classNameBn} · পিতা: ${acc.fatherNameBn}${
                      acc.creditBalancePaisa > 0
                        ? ` · অগ্রিম ক্রেডিট ${formatBDT(acc.creditBalancePaisa)}`
                        : ''
                    }`}
                    trailing={
                      <div className="text-right space-y-0.5">
                        <p
                          className={`text-sm font-bold tabular-nums-bn ${
                            acc.totalOutstandingPaisa > 0 ? 'text-[#B91C1C]' : 'text-[#0B5D3B]'
                          }`}
                        >
                          {formatBDT(acc.totalOutstandingPaisa)}
                        </p>
                        {acc.outstandingInvoiceCount > 0 ? (
                          <StatusText
                            tone="warning"
                            label={`${toBengaliDigits(acc.outstandingInvoiceCount)} মাস বকেয়া`}
                          />
                        ) : (
                          <StatusText tone="success" label="বকেয়া নেই" />
                        )}
                      </div>
                    }
                  />
                ))}
              </AppCard>
            )}
          </div>
        )}
      </div>
    );
  }

  // --- VIEW 3: Open Student Fee Account & Multi-Particular + Monthly Fee Collection ---
  const preview = allocationPreviewQuery.data ?? null;
  const isAmountExceedingSelected =
    expectedCurrentBillPaisa > 0 && parsedAmountPaisa > expectedCurrentBillPaisa;
  const backButtonLabel =
    viewMode === 'by_class' && selectedClassName
      ? `${selectedClassName} তালিকা`
      : 'সকল শিক্ষার্থী';

  const matchingMonthInvoice = outstandingInvoices.find(
    (inv) => inv.invoiceMonth === `${selectedYearValue}-${selectedMonthValue}`
  );

  return (
    <div className="space-y-5">
      {/* Back to Selected Class Roster or Global Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <AppButton
          variant="outline"
          size="md"
          leftIcon={<ArrowLeft className="h-4 w-4" />}
          onClick={() => setSelectedStudentId(null)}
        >
          {backButtonLabel}
        </AppButton>
        <div className="flex flex-wrap items-center gap-2.5">
          {dueReminderWhatsAppUrl && (
            <a
              href={dueReminderWhatsAppUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl bg-[#ECFDF5] border border-[#0B5D3B]/30 text-xs font-bold text-[#0B5D3B] hover:bg-[#D1FAE5] transition-colors"
            >
              <MessageCircle className="h-4 w-4" aria-hidden="true" />
              <span>হোয়াটসঅ্যাপে বকেয়া রিমাইন্ডার</span>
            </a>
          )}
          {account && (
            <p className="text-xs font-semibold text-[#687C72] truncate">
              {account.student.studentCode} · রোল:{' '}
              {toBengaliDigits(
                account.student.rollNo ?? deriveRollNumberFromCode(account.student.studentCode)
              )}{' '}
              · {account.student.classNameBn}
            </p>
          )}
        </div>
      </div>

      {/* Sibling Quick Switcher Strip */}
      {account && siblingStudents.length > 0 && (
        <AppCard className="p-3.5 bg-[#F3F7F4] border-[#DCE6DF] space-y-2">
          <div className="flex items-center gap-2 text-xs font-bold text-[#0B5D3B]">
            <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              একই অভিভাবকের অন্যান্য শিক্ষার্থী ({toBengaliDigits(siblingStudents.length)} জন ভাই-বোন পাওয়া গেছে — ট্যাপ করে সরাসরি ফি নিন)
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {siblingStudents.map((sib) => (
              <button
                key={sib.id}
                type="button"
                onClick={() => openStudentFeeAccount(sib.id)}
                className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-white border border-[#B7E2CF] text-left hover:bg-[#ECFDF5] transition-colors cursor-pointer"
              >
                <span className="block text-xs font-medium text-[#161D19]">{sib.fullNameBn}</span>
                <span className="block text-xs text-[#666E69]">
                  {sib.classNameBn} · {sib.studentCode}
                </span>
              </button>
            ))}
          </div>
        </AppCard>
      )}

      {accountQuery.isPending ? (
        <LoadingState label="শিক্ষার্থীর ফি অ্যাকাউন্ট লোড হচ্ছে..." rows={5} />
      ) : accountQuery.isError || !account ? (
        <ErrorState
          title="ফি অ্যাকাউন্ট লোড করা যায়নি"
          description={
            accountQuery.error instanceof Error
              ? accountQuery.error.message
              : 'ডাটাবেস সংযোগে সমস্যা হয়েছে।'
          }
          onRetry={() => void accountQuery.refetch()}
        />
      ) : (
        <>
          {/* Student Fee Account Header & KPI Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <StatCard
              label={account.student.fullNameBn}
              value={formatBDT(account.student.totalOutstandingPaisa)}
              meta={`পূর্বের মোট বকেয়া · ${toBengaliDigits(account.student.outstandingInvoiceCount)} মাস`}
              tone={account.student.totalOutstandingPaisa > 0 ? 'warning' : 'success'}
              icon={<Wallet className="h-4 w-4" />}
            />
            <StatCard
              label="বর্তমান নির্বাচিত বিল"
              value={formatBDT(expectedCurrentBillPaisa)}
              meta={`${toBengaliDigits(feeItemsPayload.length)} টি খাত · মাস: ${tuitionMonthLabelBn}`}
              tone="default"
            />
            <StatCard
              label="অগ্রিম ক্রেডিট ব্যালেন্স"
              value={formatBDT(account.student.creditBalancePaisa)}
              meta="অনুমোদিত অতিরিক্ত জমা"
              tone="success"
              icon={<Receipt className="h-4 w-4" />}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left Column: Outstanding Invoices + Recent Receipts */}
            <div className="lg:col-span-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <SectionHeader
                  title="বকেয়া মাসিক বিলসমূহ"
                  subtitle="পুরোনো বকেয়া মাস সমন্বয় করতে টিক দিন"
                />
                {outstandingInvoices.length > 1 && (
                  <button
                    type="button"
                    onClick={selectAllOutstanding}
                    className="text-xs font-semibold text-[#0B5D3B] hover:underline shrink-0 cursor-pointer"
                  >
                    সব নির্বাচন করুন
                  </button>
                )}
              </div>

              {outstandingInvoices.length === 0 ? (
                <EmptyState
                  title="কোনো বকেয়া মাসিক বিল নেই"
                  description="ডান পাশ থেকে ভর্তি ফি, মাসিক টিউশন ফি বা অন্যান্য যেকোনো খাতে সরাসরি ফি আদায় করতে পারেন।"
                  icon={<CheckCircle2 className="h-6 w-6" />}
                />
              ) : (
                <AppCard padded={false} className="divide-y divide-[#EDF2EF] overflow-hidden">
                  {outstandingInvoices.map((inv) => {
                    const isSelected = selectedInvoiceIds.includes(inv.id);
                    const statusMeta = INVOICE_STATUS_BN[inv.status];
                    return (
                      <button
                        key={inv.id}
                        type="button"
                        onClick={() => toggleInvoiceSelection(inv.id)}
                        className={`w-full text-left px-4 py-3.5 flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                          isSelected ? 'bg-[#ECFDF5]/60' : 'hover:bg-[#F2F6F4]/60'
                        }`}
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <span className="mt-0.5 text-[#0B5D3B] shrink-0">
                            {isSelected ? (
                              <CheckSquare className="h-5 w-5" aria-hidden="true" />
                            ) : (
                              <Square className="h-5 w-5 text-[#687C72]" aria-hidden="true" />
                            )}
                          </span>
                          <div className="min-w-0">
                            <p className="text-[15px] font-semibold text-[#0F1F18]">
                              {formatMonthYearBn(inv.invoiceMonth)}
                            </p>
                            <p className="mt-0.5 text-xs text-[#687C72] tabular-nums-bn">
                              নিট প্রাপ্য {formatBDT(inv.netPayablePaisa)} · পরিশোধ{' '}
                              {formatBDT(inv.totalPaidPaisa)}
                            </p>
                          </div>
                        </div>

                        <div className="text-right space-y-0.5 shrink-0">
                          <p className="text-sm font-bold text-[#B91C1C] tabular-nums-bn">
                            বকেয়া {formatBDT(inv.remainingDuePaisa)}
                          </p>
                          <StatusText tone={statusMeta.tone} label={statusMeta.label} />
                        </div>
                      </button>
                    );
                  })}
                </AppCard>
              )}

              {/* Recent Receipts (Immutable, Read-Only) */}
              {account.recentReceipts.length > 0 && (
                <div className="pt-1 space-y-2.5">
                  <SectionHeader
                    title="সাম্প্রতিক মানি রসিদসমূহ"
                    subtitle="রসিদ দেখতে ক্লিক করুন"
                  />
                  <AppCard padded={false} className="divide-y divide-[#EDF2EF] overflow-hidden">
                    {account.recentReceipts.map((rcpt) => (
                      <ListRow
                        key={rcpt.id}
                        onClick={() => setActiveReceipt(rcpt)}
                        showChevron
                        leading={
                          <div className="h-10 w-10 rounded-xl bg-[#ECFDF5] text-[#0B5D3B] flex items-center justify-center">
                            <Receipt className="h-4 w-4" aria-hidden="true" />
                          </div>
                        }
                        title={`রসিদ #${toBengaliDigits(rcpt.receiptNumber)}`}
                        subtitle={`${PAYMENT_METHOD_LABELS[rcpt.paymentMethod]} · ${formatShortDateBn(
                          rcpt.recordedAtIso.slice(0, 10)
                        )}${rcpt.tuitionMonthLabelBn ? ` · ${rcpt.tuitionMonthLabelBn}` : ''}`}
                        trailing={
                          <p className="text-sm font-bold text-[#0B5D3B] tabular-nums-bn">
                            {formatBDT(rcpt.amountPaisa)}
                          </p>
                        }
                      />
                    ))}
                  </AppCard>
                </div>
              )}
            </div>

            {/* Right Column: Quick Monthly Mode OR AL-HERA 13-Particulars Fee Collection Form */}
            <div className="lg:col-span-7 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <SectionHeader
                  title="ফি আদায় ও খাতভিত্তিক বিল ফর্ম"
                  subtitle="দ্রুত মাসিক বেতন অথবা ১–১৩ খাতের পূর্ণ বিল নির্বাচন করুন"
                />
                <SegmentedControl
                  ariaLabel="বিল ফর্মের ধরন"
                  value={billingMode}
                  onChange={setBillingMode}
                  options={[
                    { value: 'quick', label: 'দ্রুত মাসিক বেতন' },
                    { value: 'detailed', label: 'বিস্তারিত ১৩ খাত' },
                  ]}
                />
              </div>

              <AppCard className="space-y-4">
                {formError && (
                  <div
                    role="alert"
                    className="p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#B91C1C]"
                  >
                    {formError}
                  </div>
                )}

                {billingMode === 'quick' ? (
                  /* --- QUICK 1-TAP MULTI-MONTH TUITION MODE --- */
                  <div className="space-y-4">
                    <div className="p-4 rounded-xl bg-[#F2F6F4] border border-[#DCE6DF] space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-sm font-bold text-[#0F1F18]">
                          <Zap className="h-4 w-4 text-[#0B5D3B]" aria-hidden="true" />
                          <span>এক ট্যাপে মাসিক বেতন নির্বাচন করুন</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-[#44594F] tabular-nums-bn">
                            নির্ধারিত মাসিক বেতন:{' '}
                            <strong className="text-[#0B5D3B]">
                              {monthlyTuitionRatePaisa > 0
                                ? formatBDT(monthlyTuitionRatePaisa)
                                : 'কনফিগার নেই'}
                            </strong>
                          </span>
                          <select
                            aria-label="দ্রুত বেতন বছর"
                            value={selectedYearValue}
                            onChange={(e) => setSelectedYearValue(e.target.value)}
                            className="min-h-[36px] px-2.5 rounded-lg bg-white border border-[#D4DFD9] text-xs font-bold text-[#0F1F18]"
                          >
                            {YEAR_OPTIONS.map((yr) => (
                              <option key={yr} value={yr}>
                                {toBengaliDigits(yr)}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                        {BENGALI_MONTH_OPTIONS.map((m) => {
                          const ym = `${selectedYearValue}-${m.value}`;
                          const isSelected = quickSelectedMonths.includes(ym);
                          const dueInv = outstandingInvoices.find((i) => i.invoiceMonth === ym);
                          return (
                            <button
                              key={ym}
                              type="button"
                              onClick={() => toggleQuickMonthPill(ym)}
                              className={`min-h-[46px] px-2.5 py-2 rounded-xl border text-center transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-[#0B5D3B] border-[#0B5D3B] text-white font-bold shadow-xs'
                                  : dueInv
                                    ? 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C] font-semibold hover:bg-[#FEE2E2]'
                                    : 'bg-white border-[#DCE6DF] text-[#0F1F18] hover:bg-[#ECFDF5]'
                              }`}
                            >
                              <span className="block text-xs">{m.labelBn}</span>
                              {dueInv && (
                                <span
                                  className={`block text-xs tabular-nums-bn mt-0.5 ${
                                    isSelected ? 'text-white/90' : 'text-[#B91C1C]'
                                  }`}
                                >
                                  বকেয়া {formatBDT(dueInv.remainingDuePaisa)}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                        <span className="text-[#44594F]">
                          নির্বাচিত মাস:{' '}
                          <strong className="text-[#0F1F18]">
                            {quickSelectedMonths.length > 0
                              ? tuitionMonthLabelBn
                              : 'কোনো মাস নির্বাচিত নয়'}
                          </strong>
                        </span>
                        <div className="flex items-center gap-3">
                          {outstandingInvoices.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                applyQuickMonthsSelection(
                                  outstandingInvoices.map((i) => i.invoiceMonth)
                                )
                              }
                              className="font-bold text-[#0B5D3B] hover:underline cursor-pointer"
                            >
                              সব বকেয়া মাস নির্বাচন
                            </button>
                          )}
                          {quickSelectedMonths.length > 0 && (
                            <button
                              type="button"
                              onClick={handleClearParticulars}
                              className="font-medium text-[#687C72] hover:text-[#B91C1C] cursor-pointer"
                            >
                              রিসেট
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    <CurrencyInput
                      label="৬. মাসিক টিউশন ফি (টাকায়)"
                      placeholder="যেমন: ৮০০"
                      value={itemAmounts.monthly_tuition_fee ?? ''}
                      onChange={(e) =>
                        handleParticularAmountChange('monthly_tuition_fee', e.target.value)
                      }
                      helperText="একাধিক মাসের ক্ষেত্রে মোট বেতন স্বয়ংক্রিয়ভাবে বসে যাবে, চাইলে পরিবর্তন করতে পারেন"
                    />
                  </div>
                ) : (
                  /* --- DETAILED 13-PARTICULARS MODE --- */
                  <>
                    {/* Month Name Selector for Monthly Tuition Fee / Monthly Hostel Fee */}
                    <div className="p-3.5 rounded-xl bg-[#F2F6F4] border border-[#E2E9E5] space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-sm font-semibold text-[#0F1F18]">
                          <Calendar className="h-4 w-4 text-[#0B5D3B]" aria-hidden="true" />
                          <span>মাসের নাম নির্বাচন করুন (টিউশন / হোস্টেল ফি)</span>
                        </div>
                        <span className="text-xs font-bold text-[#0B5D3B]">
                          নির্বাচিত: {tuitionMonthLabelBn}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label htmlFor="fee-month-select" className="sr-only">
                            মাসের নাম
                          </label>
                          <select
                            id="fee-month-select"
                            value={selectedMonthValue}
                            onChange={(e) => setSelectedMonthValue(e.target.value)}
                            className="w-full min-h-[44px] px-3 rounded-xl bg-white border border-[#D4DFD9] text-sm font-medium text-[#0F1F18] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]/20 focus:border-[#0B5D3B]"
                          >
                            {BENGALI_MONTH_OPTIONS.map((m) => (
                              <option key={m.value} value={m.value}>
                                {m.labelBn}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label htmlFor="fee-year-select" className="sr-only">
                            বছর
                          </label>
                          <select
                            id="fee-year-select"
                            value={selectedYearValue}
                            onChange={(e) => setSelectedYearValue(e.target.value)}
                            className="w-full min-h-[44px] px-3 rounded-xl bg-white border border-[#D4DFD9] text-sm font-medium text-[#0F1F18] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]/20 focus:border-[#0B5D3B]"
                          >
                            {YEAR_OPTIONS.map((yr) => (
                              <option key={yr} value={yr}>
                                {toBengaliDigits(yr)}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {matchingMonthInvoice && !selectedInvoiceIds.includes(matchingMonthInvoice.id) && (
                        <button
                          type="button"
                          onClick={() => toggleInvoiceSelection(matchingMonthInvoice.id)}
                          className="text-xs font-semibold text-[#0B5D3B] hover:underline cursor-pointer"
                        >
                          + {formatMonthYearBn(matchingMonthInvoice.invoiceMonth)} মাসের বকেয়া ইনভয়েস (
                          {formatBDT(matchingMonthInvoice.remainingDuePaisa)}) যুক্ত করুন
                        </button>
                      )}
                    </div>

                    {/* 1 to 13 Fee Particulars Table */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[#0F1F18]">
                          ১–১৩ বিলিং খাতসমূহ (Particulars)
                        </span>
                        <div className="flex items-center gap-3 text-xs">
                          <span className="font-bold text-[#0B5D3B] tabular-nums-bn">
                            খাত মোট: {formatBDT(feeItemsTotalPaisa)}
                          </span>
                          {(feeItemsPayload.length > 0 || selectedInvoiceIds.length > 0) && (
                            <button
                              type="button"
                              onClick={handleClearParticulars}
                              className="text-[#687C72] hover:text-[#B91C1C] font-medium cursor-pointer"
                            >
                              রিসেট
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="rounded-xl border border-[#E3E6E4] overflow-hidden divide-y divide-[#ECEFED]">
                        <div className="grid grid-cols-12 bg-[#F1F2F1] px-3 py-2 text-xs font-medium text-[#4A524D]">
                          <div className="col-span-1">নং</div>
                          <div className="col-span-7">খাতের বিবরণ</div>
                          <div className="col-span-4 text-right">টাকা</div>
                        </div>

                        {FEE_PARTICULARS.map((item) => {
                          const rawVal = itemAmounts[item.key] ?? '';
                          const numericVal = Number(normalizeNumericInput(rawVal));
                          const isRowActive = rawVal !== '' && !Number.isNaN(numericVal) && numericVal > 0;

                          return (
                            <div
                              key={item.key}
                              className={`grid grid-cols-12 items-center gap-2 px-3 py-2 transition-colors ${
                                isRowActive ? 'bg-[#ECFDF5]/45' : 'bg-white'
                              }`}
                            >
                              <div className="col-span-1 text-xs font-medium text-[#666E69] tabular-nums-bn">
                                {toBengaliDigits(item.slNo)}.
                              </div>
                              <div className="col-span-7 min-w-0">
                                <p className="text-[13px] font-medium text-[#161D19] leading-tight truncate">
                                  {item.labelBn}
                                  {item.supportsMonth && (
                                    <span className="ml-1.5 text-xs font-medium text-[#0B5D3B]">
                                      ({tuitionMonthLabelBn})
                                    </span>
                                  )}
                                </p>
                                <p className="text-xs text-[#666E69] truncate">{item.labelEn}</p>
                              </div>
                              <div className="col-span-4">
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  aria-label={`${item.labelBn} টাকা`}
                                  placeholder="০"
                                  value={rawVal}
                                  onChange={(e) => handleParticularAmountChange(item.key, e.target.value)}
                                  className={`w-full min-h-[38px] px-2.5 rounded-lg border text-right text-sm font-semibold tabular-nums-bn focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]/20 focus:border-[#0B5D3B] ${
                                    isRowActive
                                      ? 'bg-white border-[#0B5D3B]/60 text-[#0B5D3B]'
                                      : 'bg-[#F9FBFA] border-[#DCE5E0] text-[#0F1F18]'
                                  }`}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </>
                )}

                {/* Quick Fill Presets */}
                {expectedCurrentBillPaisa > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setAmountManuallyEdited(false);
                        setAmountInput(String(Math.round(expectedCurrentBillPaisa / 100)));
                      }}
                      className="min-h-[36px] px-3 rounded-xl bg-[#ECFDF5] text-[#0B5D3B] text-xs font-semibold hover:bg-[#D1FAE5] cursor-pointer tabular-nums-bn"
                    >
                      সম্পূর্ণ বিল ({formatBDT(expectedCurrentBillPaisa)})
                    </button>
                    {expectedCurrentBillPaisa >= 20000 && (
                      <button
                        type="button"
                        onClick={() => {
                          setAmountManuallyEdited(true);
                          setAmountInput(String(Math.round(expectedCurrentBillPaisa / 200)));
                        }}
                        className="min-h-[36px] px-3 rounded-xl bg-[#F2F6F4] text-[#44594F] text-xs font-semibold hover:bg-[#E2E9E5] cursor-pointer tabular-nums-bn"
                      >
                        আংশিক অর্ধেক ({formatBDT(Math.round(expectedCurrentBillPaisa / 2))})
                      </button>
                    )}
                  </div>
                )}

                <CurrencyInput
                  label="আদায়কৃত টাকার পরিমাণ (Paid)"
                  placeholder="যেমন: ১৫০০"
                  value={amountInput}
                  onChange={(e) => {
                    setAmountManuallyEdited(true);
                    setAmountInput(e.target.value);
                  }}
                  helperText={
                    expectedCurrentBillPaisa > 0
                      ? `মোট নির্বাচিত বিল: ${formatBDT(expectedCurrentBillPaisa)} (আংশিক পরিশোধ অনুমোদিত)`
                      : 'উপরের খাতগুলোতে টাকা লিখুন অথবা বকেয়া মাস নির্বাচন করুন'
                  }
                />

                {/* Explicit Excess-to-Credit Opt-in */}
                {isAmountExceedingSelected && (
                  <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] text-xs text-[#92400E] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowExcessAsCredit}
                      onChange={(e) => setAllowExcessAsCredit(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-[#0B5D3B]"
                    />
                    <span className="leading-relaxed">
                      নির্বাচিত বিলের চেয়ে{' '}
                      <strong className="tabular-nums-bn">
                        {formatBDT(parsedAmountPaisa - expectedCurrentBillPaisa)}
                      </strong>{' '}
                      বেশি দেওয়া হয়েছে। অতিরিক্ত এই অর্থ শিক্ষার্থীর অগ্রিম ক্রেডিট হিসেবে জমা রাখতে টিক দিন।
                    </span>
                  </label>
                )}

                {/* Live Server-Calculated Allocation & Receipt Preview */}
                {preview && parsedAmountPaisa > 0 && (
                  <div className="p-3.5 rounded-xl bg-[#F2F6F4] space-y-2 text-xs">
                    <p className="font-bold text-[#0F1F18]">রসিদ ও বণ্টন হিসাব</p>
                    {(preview.previousDuePaisa ?? 0) > 0 && (
                      <div className="flex justify-between text-[#44594F]">
                        <span>১৪. পূর্বের বকেয়া (Previous due)</span>
                        <span className="font-semibold text-[#B91C1C] tabular-nums-bn">
                          {formatBDT(preview.previousDuePaisa ?? 0)}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between text-[#44594F]">
                      <span>সর্বমোট বিল (In Total)</span>
                      <span className="font-semibold text-[#0F1F18] tabular-nums-bn">
                        {formatBDT(preview.inTotalPaisa ?? preview.totalSelectedOutstandingPaisa)}
                      </span>
                    </div>
                    <div className="flex justify-between text-[#44594F]">
                      <span>১৫. পরিশোধিত (Paid)</span>
                      <span className="font-semibold text-[#0B5D3B] tabular-nums-bn">
                        {formatBDT(preview.amountPaisa)}
                      </span>
                    </div>
                    <div className="flex justify-between text-[#44594F]">
                      <span>১৬. অবশিষ্ট বকেয়া (Due)</span>
                      <span
                        className={`font-semibold tabular-nums-bn ${
                          (preview.remainingBalanceAfterPaisa ?? 0) > 0
                            ? 'text-[#B91C1C]'
                            : 'text-[#0B5D3B]'
                        }`}
                      >
                        {formatBDT(preview.remainingBalanceAfterPaisa ?? 0)}
                      </span>
                    </div>
                    {preview.allocations.map((alloc) => (
                      <div key={alloc.invoiceId} className="flex justify-between text-[#44594F]">
                        <span>
                          মাস সমন্বয়: {formatMonthYearBn(alloc.invoiceMonth)} (
                          {INVOICE_STATUS_BN[alloc.newStatus].label})
                        </span>
                        <span className="font-semibold text-[#0B5D3B] tabular-nums-bn">
                          {formatBDT(alloc.allocatedPaisa)}
                        </span>
                      </div>
                    ))}
                    {preview.creditAddedPaisa > 0 && (
                      <div className="flex justify-between text-[#0B5D3B] font-semibold">
                        <span>শিক্ষার্থীর অগ্রিম ক্রেডিট</span>
                        <span className="tabular-nums-bn">
                          {formatBDT(preview.creditAddedPaisa)}
                        </span>
                      </div>
                    )}
                    {!preview.isValid && preview.validationErrorBn && (
                      <p className="text-[#B91C1C] font-medium pt-1">
                        {preview.validationErrorBn}
                      </p>
                    )}
                  </div>
                )}

                {/* Payment Method Selector: Cash, bKash, Nagad, Bank, Other */}
                <div className="space-y-1.5">
                  <span className="block text-sm font-medium text-[#0F1F18]">
                    পরিশোধের মাধ্যম
                  </span>
                  <SegmentedControl
                    ariaLabel="পরিশোধের মাধ্যম"
                    options={COLLECTION_PAYMENT_METHODS}
                    value={paymentMethod}
                    onChange={(method) => {
                      setPaymentMethod(method);
                      if (method === 'cash') setTransactionRef('');
                    }}
                    className="w-full justify-between"
                  />
                </div>

                {/* Transaction ID (Required for bKash/Nagad/Bank, Optional for Other) */}
                {paymentMethod !== 'cash' && (
                  <AppInput
                    label={
                      REQUIRES_TRANSACTION_ID.has(paymentMethod)
                        ? 'ট্রানজেকশন আইডি / রেফারেন্স নম্বর *'
                        : 'রেফারেন্স / রসিদ নম্বর (ঐচ্ছিক)'
                    }
                    placeholder="যেমন: BK9823410A"
                    value={transactionRef}
                    onChange={(e) => setTransactionRef(e.target.value)}
                    helperText={
                      REQUIRES_TRANSACTION_ID.has(paymentMethod)
                        ? `${PAYMENT_METHOD_LABELS[paymentMethod]} যাচাইয়ের জন্য বাধ্যতামূলক`
                        : 'প্রযোজ্য হলে রেফারেন্স নম্বর লিখুন'
                    }
                  />
                )}

                <AppInput
                  label="মন্তব্য (ঐচ্ছিক)"
                  placeholder="যেমন: অভিভাবক সরাসরি নগদ প্রদান করেছেন"
                  value={noteBn}
                  onChange={(e) => setNoteBn(e.target.value)}
                />

                <AppButton
                  fullWidth
                  size="lg"
                  isLoading={isPreparingConfirm}
                  disabled={!hasAnyFeeSelected || parsedAmountPaisa <= 0}
                  onClick={() => void handleOpenConfirm()}
                >
                  বিল যাচাই ও রসিদ নিশ্চিত করুন
                </AppButton>
              </AppCard>
            </div>
          </div>

          {/* Confirmation Sheet */}
          <PaymentConfirmSheet
            open={confirmOpen}
            student={account.student}
            preview={confirmedPreview ?? preview}
            paymentMethod={paymentMethod}
            transactionRef={transactionRef}
            noteBn={noteBn}
            isSubmitting={collectMutation.isPending}
            submitError={formError}
            onClose={() => {
              setConfirmOpen(false);
              setConfirmedPreview(null);
            }}
            onConfirm={() => collectMutation.mutate()}
          />

          {/* Unique Receipt Sheet */}
          <PaymentReceiptSheet
            receipt={activeReceipt}
            onClose={() => setActiveReceipt(null)}
          />
        </>
      )}
    </div>
  );
}
