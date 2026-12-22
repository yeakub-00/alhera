import crypto from 'node:crypto';
import {
  BENGALI_MONTH_OPTIONS,
  deriveRollNumberFromCode,
  FEE_PARTICULAR_MAP,
  type FeeParticularKey,
} from '../src/constants/feeParticulars.ts';
import type { InvoiceStatus } from '../src/types/finance.ts';
import type {
  AllocationPreviewInput,
  AllocationPreviewResponse,
  ClassCollectionOverviewResponse,
  ClassFeeCollectionSummary,
  CollectedPaymentReceipt,
  CollectStudentPaymentInput,
  FeeLineItemInput,
  PaymentAllocationDetail,
  StudentAccountInvoiceItem,
  StudentCreditRecord,
  StudentFeeAccountResponse,
  StudentFeeAccountSummary,
} from '../src/types/payments.ts';
import type { IssuedFeeLineItem } from '../src/types/receipts.ts';
import { DAKHIL_STANDARD_CLASSES, feeBackendStore } from './feeBackendEngine.ts';
import { invoiceBackendStore } from './invoiceBackendEngine.ts';
import { readJsonStore, registerStoreReloader, writeJsonStore } from './jsonPersistence.ts';
import { receiptBackendStore } from './receiptBackendEngine.ts';

const PAYMENT_STORE_FILE = 'payment-store.json';

const DIGITAL_METHODS_REQUIRING_TRX = new Set(['bkash', 'nagad', 'bank']);
const BENGALI_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'] as const;

function toBnDigits(value: string | number): string {
  return String(value).replace(/\d/g, (d) => BENGALI_DIGITS[Number(d)] ?? d);
}

function formatBillingMonthBnLabel(billingMonth: string): string {
  const [year, month] = billingMonth.split('-');
  const found = BENGALI_MONTH_OPTIONS.find((m) => m.value === month);
  if (!found || !year) return billingMonth;
  return `${found.labelBn} ${toBnDigits(year)}`;
}

function computeStatus(netPayablePaisa: number, totalPaidPaisa: number): InvoiceStatus {
  if (totalPaidPaisa >= netPayablePaisa) return 'paid';
  if (totalPaidPaisa > 0) return 'partial';
  return 'unpaid';
}

function normalizeFeeItems(
  feeItems?: readonly FeeLineItemInput[],
  fallbackMonthLabelBn?: string | null
): IssuedFeeLineItem[] {
  if (!feeItems || feeItems.length === 0) return [];
  const merged = new Map<FeeParticularKey, { amountPaisa: number; monthLabelBn: string | null }>();

  for (const item of feeItems) {
    const def = FEE_PARTICULAR_MAP.get(item.key);
    if (!def) continue;
    const cleanAmount = Math.round(Number(item.amountPaisa) || 0);
    if (cleanAmount <= 0) continue;

    const prev = merged.get(item.key);
    const monthLabel = def.supportsMonth
      ? item.monthLabelBn?.trim() || prev?.monthLabelBn || fallbackMonthLabelBn?.trim() || null
      : null;

    merged.set(item.key, {
      amountPaisa: (prev?.amountPaisa ?? 0) + cleanAmount,
      monthLabelBn: monthLabel,
    });
  }

  const normalized: IssuedFeeLineItem[] = [];
  for (const [key, data] of merged.entries()) {
    const def = FEE_PARTICULAR_MAP.get(key)!;
    normalized.push({
      slNo: def.slNo,
      key: def.key,
      labelBn: def.labelBn,
      labelEn: def.labelEn,
      amountPaisa: data.amountPaisa,
      monthLabelBn: data.monthLabelBn,
    });
  }

  return normalized.sort((a, b) => a.slNo - b.slNo);
}

/**
 * Authoritative backend Student Fee Collection & Allocation engine.
 * Enforces:
 *  - Supports both monthly invoices and direct 13-head itemized particulars
 *  - Never allocates more than an invoice's outstanding balance
 *  - Never allocates more than the payment amount
 *  - Unallocated remainder stored as student credit ONLY when explicitly opted in
 *  - Atomic commit of payment, allocations, invoice balances, and optional credit
 *  - Idempotency key prevents duplicate payment submissions
 *  - Append-only immutable payment ledger (zero deletion allowed)
 */
class PaymentBackendStore {
  private readonly receiptsByIdempotencyKey = new Map<string, CollectedPaymentReceipt>();
  private receipts: CollectedPaymentReceipt[] = [];
  private credits: StudentCreditRecord[] = [];

  constructor() {
    this.reloadFromPersistence();
    registerStoreReloader(PAYMENT_STORE_FILE, () => this.reloadFromPersistence());
  }

  reloadFromPersistence(): void {
    this.receiptsByIdempotencyKey.clear();
    this.receipts = [];
    this.credits = [];
    const saved = readJsonStore<{
      receipts?: CollectedPaymentReceipt[];
      credits?: StudentCreditRecord[];
    }>(PAYMENT_STORE_FILE);
    if (saved && Array.isArray(saved.receipts)) {
      this.receipts = saved.receipts;
      for (const r of this.receipts) {
        if (r?.idempotencyKey) {
          this.receiptsByIdempotencyKey.set(r.idempotencyKey, r);
        }
      }
    }
    if (saved && Array.isArray(saved.credits)) {
      this.credits = saved.credits;
    }
  }

  private persist(): void {
    writeJsonStore(PAYMENT_STORE_FILE, {
      receipts: this.receipts,
      credits: this.credits,
    });
  }

  private getCreditBalancePaisa(studentId: string): number {
    return this.credits
      .filter((c) => c.studentId === studentId)
      .reduce((sum, c) => sum + c.creditPaisa, 0);
  }

  private buildAccountSummary(studentId: string): StudentFeeAccountSummary {
    const student = feeBackendStore.getStudentById(studentId);
    if (!student) {
      throw new Error('শিক্ষার্থী পাওয়া যায়নি।');
    }

    const invoices = invoiceBackendStore.getInvoicesForStudent(studentId);
    let outstandingInvoiceCount = 0;
    let totalOutstandingPaisa = 0;

    for (const inv of invoices) {
      const bal = invoiceBackendStore.computeInvoiceBalance(
        inv,
        this.getAllocatedTotalForInvoice(inv.id)
      );
      if (bal.outstandingBalancePaisa > 0) {
        outstandingInvoiceCount += 1;
        totalOutstandingPaisa += bal.outstandingBalancePaisa;
      }
    }

    return {
      studentId: student.id,
      studentCode: student.studentCode,
      rollNo: deriveRollNumberFromCode(student.studentCode),
      fullNameBn: student.fullNameBn,
      fatherNameBn: student.fatherNameBn,
      guardianPhone: student.guardianPhone ?? null,
      classNameBn: student.classNameBn,
      isActive: student.isActive,
      outstandingInvoiceCount,
      totalOutstandingPaisa,
      creditBalancePaisa: this.getCreditBalancePaisa(student.id),
    };
  }

  searchStudentAccounts(query = '', classNameBn = ''): readonly StudentFeeAccountSummary[] {
    const q = query.trim().toLowerCase();
    const cls = classNameBn.trim();
    const students = feeBackendStore
      .getAllStudents()
      .filter((s) => !s.isArchived && (!cls || s.classNameBn === cls));

    const summaries = students.map((s) => this.buildAccountSummary(s.id));

    const filtered = q
      ? summaries.filter(
          (st) =>
            st.fullNameBn.toLowerCase().includes(q) ||
            st.studentCode.toLowerCase().includes(q) ||
            (st.rollNo ?? '').toLowerCase().includes(q) ||
            st.classNameBn.toLowerCase().includes(q) ||
            st.fatherNameBn.toLowerCase().includes(q)
        )
      : summaries;

    // Prioritize students with outstanding balances first, then active students, then student code
    return filtered.sort((a, b) => {
      if (a.totalOutstandingPaisa > 0 && b.totalOutstandingPaisa === 0) return -1;
      if (a.totalOutstandingPaisa === 0 && b.totalOutstandingPaisa > 0) return 1;
      if (a.isActive !== false && b.isActive === false) return -1;
      if (a.isActive === false && b.isActive !== false) return 1;
      return a.studentCode.localeCompare(b.studentCode);
    });
  }

  /**
   * Computes authoritative per-class fee collection summaries across all 12 Dakhil classes
   * (Play through Class 10) plus any custom CSV-imported classes in canonical order.
   */
  getClassCollectionOverview(): ClassCollectionOverviewResponse {
    const visibleStudents = feeBackendStore.getAllStudents().filter((s) => !s.isArchived);

    const orderedClasses: string[] = [...DAKHIL_STANDARD_CLASSES];
    const seen = new Set<string>(orderedClasses);
    for (const st of visibleStudents) {
      if (st.classNameBn && !seen.has(st.classNameBn)) {
        seen.add(st.classNameBn);
        orderedClasses.push(st.classNameBn);
      }
    }

    const bucketMap = new Map<
      string,
      {
        totalStudentCount: number;
        activeStudentCount: number;
        dueStudentCount: number;
        unpaidInvoiceCount: number;
        totalOutstandingPaisa: number;
      }
    >();

    for (const classNameBn of orderedClasses) {
      bucketMap.set(classNameBn, {
        totalStudentCount: 0,
        activeStudentCount: 0,
        dueStudentCount: 0,
        unpaidInvoiceCount: 0,
        totalOutstandingPaisa: 0,
      });
    }

    let totalDueStudentsCount = 0;
    let totalOutstandingPaisa = 0;

    for (const st of visibleStudents) {
      const summary = this.buildAccountSummary(st.id);
      const bucket = bucketMap.get(st.classNameBn) ?? {
        totalStudentCount: 0,
        activeStudentCount: 0,
        dueStudentCount: 0,
        unpaidInvoiceCount: 0,
        totalOutstandingPaisa: 0,
      };

      bucket.totalStudentCount += 1;
      if (st.isActive) {
        bucket.activeStudentCount += 1;
      }
      if (summary.totalOutstandingPaisa > 0) {
        bucket.dueStudentCount += 1;
        bucket.unpaidInvoiceCount += summary.outstandingInvoiceCount;
        bucket.totalOutstandingPaisa += summary.totalOutstandingPaisa;
        totalDueStudentsCount += 1;
        totalOutstandingPaisa += summary.totalOutstandingPaisa;
      }

      bucketMap.set(st.classNameBn, bucket);
    }

    const classes: ClassFeeCollectionSummary[] = orderedClasses.map((classNameBn) => {
      const b = bucketMap.get(classNameBn)!;
      return {
        classNameBn,
        totalStudentCount: b.totalStudentCount,
        activeStudentCount: b.activeStudentCount,
        dueStudentCount: b.dueStudentCount,
        unpaidInvoiceCount: b.unpaidInvoiceCount,
        totalOutstandingPaisa: b.totalOutstandingPaisa,
      };
    });

    const classesWithDuesCount = classes.filter((c) => c.totalOutstandingPaisa > 0).length;

    return {
      classes,
      totals: {
        totalClassesCount: classes.length,
        classesWithDuesCount,
        totalStudentsCount: visibleStudents.length,
        totalDueStudentsCount,
        totalOutstandingPaisa,
      },
    };
  }

  getStudentFeeAccount(studentId: string): StudentFeeAccountResponse {
    const studentSummary = this.buildAccountSummary(studentId);
    const allInvoices = invoiceBackendStore.getInvoicesForStudent(studentId);

    const outstandingInvoices: StudentAccountInvoiceItem[] = [];
    const settledInvoices: StudentAccountInvoiceItem[] = [];

    for (const inv of allInvoices) {
      const bal = invoiceBackendStore.computeInvoiceBalance(
        inv,
        this.getAllocatedTotalForInvoice(inv.id)
      );
      const item: StudentAccountInvoiceItem = {
        id: inv.id,
        billingMonth: inv.billingMonth,
        invoiceMonth: inv.invoiceMonth,
        grossFeePaisa: inv.grossFeePaisa,
        waiverPaisa: inv.waiverPaisa,
        netPayablePaisa: inv.netPayablePaisa,
        totalPaidPaisa: bal.netAppliedPaidPaisa,
        remainingDuePaisa: bal.outstandingBalancePaisa,
        status: bal.status,
      };
      if (bal.outstandingBalancePaisa > 0) {
        outstandingInvoices.push(item);
      } else {
        settledInvoices.push(item);
      }
    }

    const liveReceipts = this.receipts.filter((r) => r.studentId === studentId);
    const seenPaymentIds = new Set(liveReceipts.map((r) => r.id));

    // Include persisted/seeded receipts from receiptBackendStore so student account shows complete history
    const historicalReceipts: CollectedPaymentReceipt[] = receiptBackendStore
      .listReceiptHistory({ studentId })
      .receipts.filter((issued) => !seenPaymentIds.has(issued.paymentId))
      .map((issued) => ({
        id: issued.paymentId,
        receiptNumber: issued.receiptNumber,
        studentId: issued.studentId,
        studentCode: issued.studentCode,
        rollNo: issued.rollNo ?? deriveRollNumberFromCode(issued.studentCode),
        fullNameBn: issued.studentNameBn,
        fatherNameBn: issued.fatherNameBn,
        classNameBn: issued.classNameBn,
        amountPaisa: issued.amountReceivedPaisa,
        allocatedTotalPaisa: issued.allocatedTotalPaisa,
        creditAddedPaisa: issued.creditAddedPaisa,
        paymentMethod: issued.paymentMethod,
        transactionRef: issued.transactionRef,
        noteBn: issued.noteBn,
        recordedByNameBn: issued.receiverNameBn,
        recordedAtIso: issued.paymentDateIso,
        idempotencyKey: issued.paymentId,
        duplicateReplayed: false,
        allocations: issued.allocations.map((a, idx) => ({
          id: `${issued.id}-alloc-${idx}`,
          paymentId: issued.paymentId,
          invoiceId: a.invoiceId,
          billingMonth: a.billingMonth,
          invoiceMonth: a.invoiceMonth,
          allocatedPaisa: a.allocatedPaisa,
          previousPaidPaisa: 0,
          newPaidPaisa: a.allocatedPaisa,
          remainingDueAfterPaisa: a.remainingDueAfterPaisa,
          newStatus: a.newStatus,
        })),
        feeItems: issued.feeItems,
        tuitionMonthLabelBn: issued.tuitionMonthLabelBn ?? null,
        previousDuePaisa: issued.previousDuePaisa ?? 0,
        inTotalPaisa: issued.inTotalPaisa ?? issued.amountReceivedPaisa,
        remainingBalanceAfterPaisa: issued.remainingBalancePaisa,
        issuedReceipt: issued,
      }));

    const recentReceipts = [...liveReceipts, ...historicalReceipts].sort((a, b) =>
      b.recordedAtIso.localeCompare(a.recordedAtIso)
    );
    const creditHistory = this.credits.filter((c) => c.studentId === studentId);

    return {
      student: studentSummary,
      outstandingInvoices,
      settledInvoices: settledInvoices.reverse(),
      recentReceipts,
      creditHistory,
    };
  }

  previewAllocation(input: AllocationPreviewInput): AllocationPreviewResponse {
    const student = feeBackendStore.getStudentById(input.studentId);
    if (!student) {
      throw new Error('শিক্ষার্থী পাওয়া যায়নি।');
    }

    const uniqueIds = new Set(input.invoiceIds);
    const allStudentInvoices = invoiceBackendStore.getInvoicesForStudent(input.studentId);

    let allStudentUnpaidBeforePaisa = 0;
    const eligibleInvoices: Array<{
      inv: (typeof allStudentInvoices)[number];
      bal: ReturnType<typeof invoiceBackendStore.computeInvoiceBalance>;
      remainingDuePaisa: number;
    }> = [];

    for (const inv of allStudentInvoices) {
      const bal = invoiceBackendStore.computeInvoiceBalance(
        inv,
        this.getAllocatedTotalForInvoice(inv.id)
      );
      if (bal.outstandingBalancePaisa > 0) {
        allStudentUnpaidBeforePaisa += bal.outstandingBalancePaisa;
        if (uniqueIds.has(inv.id)) {
          eligibleInvoices.push({
            inv,
            bal,
            remainingDuePaisa: bal.outstandingBalancePaisa,
          });
        }
      }
    }

    // Deterministic chronological allocation (oldest billing month first)
    eligibleInvoices.sort((a, b) => a.inv.billingMonth.localeCompare(b.inv.billingMonth));

    const selectedInvoicesDuePaisa = eligibleInvoices.reduce(
      (sum, entry) => sum + entry.remainingDuePaisa,
      0
    );
    const unselectedInvoicesDuePaisa = Math.max(
      0,
      allStudentUnpaidBeforePaisa - selectedInvoicesDuePaisa
    );

    const inferredMonthLabel =
      input.tuitionMonthLabelBn?.trim() ||
      (eligibleInvoices.length > 0
        ? eligibleInvoices.map((e) => formatBillingMonthBnLabel(e.inv.billingMonth)).join(', ')
        : null);

    let effectiveFeeItems = normalizeFeeItems(input.feeItems, inferredMonthLabel);

    // If invoices were selected without an explicit #6 Tuition Fee item, synthesize #6 so the receipt stays itemized
    const hasExplicitTuitionItem = effectiveFeeItems.some(
      (item) => item.key === 'monthly_tuition_fee'
    );
    if (eligibleInvoices.length > 0 && !hasExplicitTuitionItem && selectedInvoicesDuePaisa > 0) {
      const def = FEE_PARTICULAR_MAP.get('monthly_tuition_fee')!;
      effectiveFeeItems = [
        ...effectiveFeeItems,
        {
          slNo: def.slNo,
          key: def.key,
          labelBn: def.labelBn,
          labelEn: def.labelEn,
          amountPaisa: selectedInvoicesDuePaisa,
          monthLabelBn: inferredMonthLabel,
        },
      ].sort((a, b) => a.slNo - b.slNo);
    }

    const tuitionItem = effectiveFeeItems.find((i) => i.key === 'monthly_tuition_fee');
    const tuitionItemPaisa = tuitionItem?.amountPaisa ?? 0;
    const nonTuitionItemsPaisa = effectiveFeeItems
      .filter((i) => i.key !== 'monthly_tuition_fee')
      .reduce((sum, item) => sum + item.amountPaisa, 0);

    const extraDirectTuitionPaisa =
      eligibleInvoices.length > 0
        ? Math.max(0, tuitionItemPaisa - selectedInvoicesDuePaisa)
        : tuitionItemPaisa;
    const directItemsOnlyPaisa = nonTuitionItemsPaisa + extraDirectTuitionPaisa;
    const currentBillTotalPaisa = selectedInvoicesDuePaisa + directItemsOnlyPaisa;
    const feeItemsTotalPaisa = effectiveFeeItems.reduce((sum, i) => sum + i.amountPaisa, 0);
    const previousDuePaisa = unselectedInvoicesDuePaisa;
    const inTotalPaisa = previousDuePaisa + currentBillTotalPaisa;

    if (eligibleInvoices.length === 0 && effectiveFeeItems.length === 0) {
      return {
        studentId: input.studentId,
        amountPaisa: input.amountPaisa,
        totalSelectedOutstandingPaisa: 0,
        allocatedTotalPaisa: 0,
        unallocatedPaisa: input.amountPaisa,
        creditAddedPaisa: 0,
        feeItemsTotalPaisa: 0,
        previousDuePaisa,
        inTotalPaisa: previousDuePaisa,
        remainingBalanceAfterPaisa: previousDuePaisa,
        tuitionMonthLabelBn: inferredMonthLabel,
        feeItems: [],
        isValid: false,
        validationErrorBn: 'অন্তত একটি বকেয়া বিল অথবা ফি খাত (যেমন: ভর্তি ফি, টিউশন ফি) নির্বাচন করুন।',
        allocations: [],
      };
    }

    if (!Number.isInteger(input.amountPaisa) || input.amountPaisa <= 0) {
      return {
        studentId: input.studentId,
        amountPaisa: input.amountPaisa,
        totalSelectedOutstandingPaisa: currentBillTotalPaisa,
        allocatedTotalPaisa: 0,
        unallocatedPaisa: 0,
        creditAddedPaisa: 0,
        feeItemsTotalPaisa,
        previousDuePaisa,
        inTotalPaisa,
        remainingBalanceAfterPaisa: inTotalPaisa,
        tuitionMonthLabelBn: tuitionItem?.monthLabelBn ?? inferredMonthLabel,
        feeItems: effectiveFeeItems,
        isValid: false,
        validationErrorBn: 'আদায়কৃত টাকার পরিমাণ শূন্যের চেয়ে বেশি হতে হবে।',
        allocations: [],
      };
    }

    let remainingPayment = input.amountPaisa;
    let allocatedToInvoicesPaisa = 0;
    const allocations: Omit<PaymentAllocationDetail, 'id' | 'paymentId'>[] = [];

    for (const { inv, bal, remainingDuePaisa } of eligibleInvoices) {
      if (remainingPayment <= 0) break;

      const allocatedPaisa = Math.min(remainingDuePaisa, remainingPayment);
      remainingPayment -= allocatedPaisa;
      allocatedToInvoicesPaisa += allocatedPaisa;

      const newPaidPaisa = bal.netAppliedPaidPaisa + allocatedPaisa;
      const remainingDueAfterPaisa = Math.max(0, remainingDuePaisa - allocatedPaisa);
      const newStatus = computeStatus(inv.netPayablePaisa, newPaidPaisa);

      allocations.push({
        invoiceId: inv.id,
        billingMonth: inv.billingMonth,
        invoiceMonth: inv.invoiceMonth,
        allocatedPaisa,
        previousPaidPaisa: bal.netAppliedPaidPaisa,
        newPaidPaisa,
        remainingDueAfterPaisa,
        newStatus,
      });
    }

    const directPaidPaisa = Math.min(directItemsOnlyPaisa, remainingPayment);
    remainingPayment -= directPaidPaisa;

    const allocatedTotalPaisa = allocatedToInvoicesPaisa + directPaidPaisa;
    const unallocatedPaisa = Math.max(0, input.amountPaisa - allocatedTotalPaisa);
    let creditAddedPaisa = 0;
    let isValid = allocatedTotalPaisa > 0;
    let validationErrorBn: string | null = null;

    if (unallocatedPaisa > 0) {
      if (input.allowExcessAsCredit) {
        creditAddedPaisa = unallocatedPaisa;
      } else {
        isValid = false;
        validationErrorBn =
          'প্রদেয় টাকা নির্বাচিত খাত ও বকেয়া বিলের মোট পরিমাণের চেয়ে বেশি হতে পারবে না। অতিরিক্ত টাকা অগ্রিম ক্রেডিট হিসেবে রাখতে চাইলে সংশ্লিষ্ট বিকল্পটি চালু করুন।';
      }
    }

    const remainingBalanceAfterPaisa = Math.max(0, inTotalPaisa - allocatedTotalPaisa);
    const resolvedMonthLabel =
      tuitionItem?.monthLabelBn ??
      effectiveFeeItems.find((i) => i.monthLabelBn)?.monthLabelBn ??
      inferredMonthLabel;

    return {
      studentId: input.studentId,
      amountPaisa: input.amountPaisa,
      totalSelectedOutstandingPaisa: currentBillTotalPaisa,
      allocatedTotalPaisa,
      unallocatedPaisa,
      creditAddedPaisa,
      feeItemsTotalPaisa,
      previousDuePaisa,
      inTotalPaisa,
      remainingBalanceAfterPaisa,
      tuitionMonthLabelBn: resolvedMonthLabel,
      feeItems: effectiveFeeItems,
      isValid,
      validationErrorBn,
      allocations,
    };
  }

  /**
   * Executes atomic payment + per-invoice allocations + direct itemized particulars + optional credit.
   * Enforces idempotency key to prevent duplicate payment submissions.
   */
  collectStudentPaymentTx(
    input: CollectStudentPaymentInput,
    actorNameBn: string
  ): CollectedPaymentReceipt {
    const cleanKey = input.idempotencyKey.trim();
    if (cleanKey.length < 8) {
      throw new Error('ডুপ্লিকেট পেমেন্ট প্রতিরোধে বৈধ আইডেমপোটেন্সি কী আবশ্যক।');
    }

    // Duplicate submission protection: replay exact existing receipt without double-charging
    const existingReceipt = this.receiptsByIdempotencyKey.get(cleanKey);
    if (existingReceipt) {
      return {
        ...existingReceipt,
        duplicateReplayed: true,
      };
    }

    if (
      DIGITAL_METHODS_REQUIRING_TRX.has(input.paymentMethod) &&
      (!input.transactionRef || input.transactionRef.trim().length < 4)
    ) {
      throw new Error('বিকাশ, নগদ বা ব্যাংক পেমেন্টের জন্য বৈধ ট্রানজেকশন আইডি আবশ্যক।');
    }

    const student = feeBackendStore.getStudentById(input.studentId);
    if (!student) {
      throw new Error('শিক্ষার্থী পাওয়া যায়নি।');
    }

    const plan = this.previewAllocation({
      studentId: input.studentId,
      invoiceIds: input.invoiceIds,
      amountPaisa: input.amountPaisa,
      allowExcessAsCredit: input.allowExcessAsCredit,
      feeItems: input.feeItems,
      tuitionMonthLabelBn: input.tuitionMonthLabelBn,
    });

    if (!plan.isValid || plan.allocatedTotalPaisa <= 0) {
      throw new Error(plan.validationErrorBn ?? 'পেমেন্ট বণ্টন যাচাইকরণ ব্যর্থ হয়েছে।');
    }

    // Double-check strict financial invariants before atomic commit
    if (plan.allocatedTotalPaisa > input.amountPaisa) {
      throw new Error('বণ্টনকৃত পরিমাণ প্রদত্ত টাকার চেয়ে বেশি হতে পারবে না।');
    }
    if (plan.allocatedTotalPaisa + plan.creditAddedPaisa !== input.amountPaisa) {
      throw new Error('অর্থ বণ্টন এবং ক্রেডিট সমীকরণে গরমিল পাওয়া গেছে।');
    }

    const paymentId = `pay-${crypto.randomUUID().slice(0, 8)}`;
    const nowIso = new Date().toISOString();
    const receiptNumber = receiptBackendStore.getNextSerialNumber();
    const resolvedRollNo = input.rollNo?.trim() || deriveRollNumberFromCode(student.studentCode);

    const stagedAllocations: PaymentAllocationDetail[] = plan.allocations.map((alloc) => ({
      id: `alloc-${crypto.randomUUID().slice(0, 8)}`,
      paymentId,
      ...alloc,
    }));

    const receipt: CollectedPaymentReceipt = {
      id: paymentId,
      receiptNumber,
      studentId: student.id,
      studentCode: student.studentCode,
      rollNo: resolvedRollNo,
      fullNameBn: student.fullNameBn,
      fatherNameBn: student.fatherNameBn,
      guardianPhone: student.guardianPhone ?? null,
      classNameBn: student.classNameBn,
      amountPaisa: input.amountPaisa,
      allocatedTotalPaisa: plan.allocatedTotalPaisa,
      creditAddedPaisa: plan.creditAddedPaisa,
      paymentMethod: input.paymentMethod,
      transactionRef: input.transactionRef?.trim() || null,
      noteBn: input.noteBn?.trim() || null,
      recordedByNameBn: actorNameBn,
      recordedAtIso: nowIso,
      idempotencyKey: cleanKey,
      duplicateReplayed: false,
      allocations: stagedAllocations,
      feeItems: plan.feeItems,
      tuitionMonthLabelBn: plan.tuitionMonthLabelBn ?? null,
      previousDuePaisa: plan.previousDuePaisa ?? 0,
      inTotalPaisa: plan.inTotalPaisa ?? input.amountPaisa,
    };

    // Atomic commit phase: update all allocated invoices + store immutable payment & credit FIRST
    for (const alloc of stagedAllocations) {
      invoiceBackendStore.updateInvoicePaymentProgress(
        alloc.invoiceId,
        alloc.newPaidPaisa,
        alloc.newStatus
      );
    }

    if (plan.creditAddedPaisa > 0) {
      const creditRecord: StudentCreditRecord = {
        id: `crd-${crypto.randomUUID().slice(0, 8)}`,
        studentId: student.id,
        paymentId,
        creditPaisa: plan.creditAddedPaisa,
        noteBn:
          input.noteBn?.trim() || 'অতিরিক্ত প্রদত্ত ফি শিক্ষার্থীর অগ্রিম ক্রেডিট হিসেবে সংরক্ষিত',
        createdAtIso: nowIso,
      };
      this.credits = [creditRecord, ...this.credits];
    }

    const remainingBalanceAfterPaisa = plan.remainingBalanceAfterPaisa ?? 0;

    // Issue immutable reproducible receipt snapshot strictly AFTER payment & invoices are saved
    const issuedReceipt = receiptBackendStore.issueReceiptForCommittedPayment(
      receipt,
      remainingBalanceAfterPaisa
    );

    const finalizedReceipt: CollectedPaymentReceipt = {
      ...receipt,
      remainingBalanceAfterPaisa,
      issuedReceipt,
    };

    this.receipts = [finalizedReceipt, ...this.receipts];
    this.receiptsByIdempotencyKey.set(cleanKey, finalizedReceipt);
    this.persist();

    return finalizedReceipt;
  }

  listRecentReceipts(): readonly CollectedPaymentReceipt[] {
    return this.receipts;
  }

  /**
   * Returns total successful allocations recorded via payment_allocations for a given invoice.
   */
  getAllocatedTotalForInvoice(invoiceId: string): number {
    let sum = 0;
    for (const receipt of this.receipts) {
      for (const alloc of receipt.allocations) {
        if (alloc.invoiceId === invoiceId) {
          sum += alloc.allocatedPaisa;
        }
      }
    }
    return sum;
  }
}

export const paymentBackendStore = new PaymentBackendStore();
