import crypto from 'node:crypto';
import type { InvoiceStatus } from '../src/types/finance.ts';
import type {
  GeneratedMonthlyInvoice,
  GenerateInvoicesInput,
  GenerateInvoicesResponse,
  InvoiceGenerationBatch,
  InvoicePreviewItem,
  InvoicePreviewResponse,
} from '../src/types/invoices.ts';
import type { InvoiceRefundReversalRecord } from '../src/types/waiversArrears.ts';
import { feeBackendStore } from './feeBackendEngine.ts';
import { readJsonStore, registerStoreReloader, writeJsonStore } from './jsonPersistence.ts';

const INVOICE_STORE_FILE = 'invoice-store.json';

const FIRST_DAY_MONTH_REGEX = /^\d{4}-(0[1-9]|1[0-2])-01$/;

export interface UnifiedInvoiceBalance {
  isFullyWaived: boolean;
  successfulAllocationsPaisa: number;
  refundReversalsPaisa: number;
  netAppliedPaidPaisa: number;
  outstandingBalancePaisa: number;
  status: InvoiceStatus;
}

function assertFirstDayBillingMonth(billingMonth: string): string {
  const normalized = billingMonth.trim();
  if (!FIRST_DAY_MONTH_REGEX.test(normalized)) {
    throw new Error('বিলিং মাস অবশ্যই মাসের প্রথম দিন (YYYY-MM-01) হতে হবে।');
  }
  return normalized;
}

function toYearMonth(billingMonth: string): string {
  return billingMonth.slice(0, 7);
}

/**
 * Authoritative backend Monthly Fee Invoice Generation engine.
 * Guarantees:
 *  - billing_month is strictly the first day of the month (YYYY-MM-01)
 *  - Strictly ONE invoice per (studentId, billingMonth) — duplicates are impossible
 *  - Never alters already-generated historical invoices automatically
 *  - Applies class defaults, individual custom overrides, and approved waivers via feeBackendStore
 *  - Atomic all-or-nothing batch generation semantics
 *  - Single source of truth for invoice balance formula:
 *      outstandingBalance = invoiceNetAmount - successfulAllocations + applicableRefundReversals
 */
class InvoiceBackendStore {
  private readonly invoicesByCompositeKey = new Map<string, GeneratedMonthlyInvoice>();
  private batches: InvoiceGenerationBatch[] = [];

  // Empty baseline — all allocations come from live recorded payments
  private readonly seededAllocationsByInvoice: Readonly<Record<string, number>> = {};

  // Append-only audited refund / reversal adjustments linked to invoices
  private readonly refundReversals: InvoiceRefundReversalRecord[] = [];

  constructor() {
    this.reloadFromPersistence();
    registerStoreReloader(INVOICE_STORE_FILE, () => this.reloadFromPersistence());
  }

  reloadFromPersistence(): void {
    this.invoicesByCompositeKey.clear();
    this.batches = [];
    const saved = readJsonStore<{
      invoices?: GeneratedMonthlyInvoice[];
      batches?: InvoiceGenerationBatch[];
    }>(INVOICE_STORE_FILE);
    if (saved && Array.isArray(saved.invoices)) {
      for (const inv of saved.invoices) {
        if (inv && inv.studentId && inv.billingMonth) {
          this.invoicesByCompositeKey.set(this.compositeKey(inv.studentId, inv.billingMonth), inv);
        }
      }
    }
    if (saved && Array.isArray(saved.batches)) {
      this.batches = saved.batches;
    }
  }

  private persist(): void {
    writeJsonStore(INVOICE_STORE_FILE, {
      invoices: Array.from(this.invoicesByCompositeKey.values()),
      batches: this.batches,
    });
  }

  hydrateFromCloud(invoices: readonly GeneratedMonthlyInvoice[]): void {
    if (!invoices || invoices.length === 0) return;
    for (const inv of invoices) {
      if (inv && inv.studentId && inv.billingMonth) {
        this.invoicesByCompositeKey.set(this.compositeKey(inv.studentId, inv.billingMonth), inv);
      }
    }
    this.persist();
  }

  private compositeKey(studentId: string, billingMonth: string): string {
    return `${studentId}::${billingMonth}`;
  }

  getSeededAllocationPaisa(invoiceId: string): number {
    return this.seededAllocationsByInvoice[invoiceId] ?? 0;
  }

  getRefundReversalsPaisa(invoiceId: string): number {
    return this.refundReversals
      .filter((r) => r.invoiceId === invoiceId)
      .reduce((sum, r) => sum + r.amountPaisa, 0);
  }

  getRefundReversals(): readonly InvoiceRefundReversalRecord[] {
    return this.refundReversals;
  }

  /**
   * Unified authoritative balance formula used across Fee Collection, Arrears, Dashboard & Reports:
   *   outstandingBalance = max(0, netPayable - (seededAlloc + liveAlloc) + refundReversals)
   */
  computeInvoiceBalance(
    inv: GeneratedMonthlyInvoice,
    liveAllocatedPaisa: number
  ): UnifiedInvoiceBalance {
    const isFullyWaived =
      inv.netPayablePaisa <= 0 || inv.waiverType === 'full' || inv.feeMode === 'full_waiver';

    const seededAlloc = this.getSeededAllocationPaisa(inv.id);
    const successfulAllocationsPaisa = seededAlloc + Math.max(0, liveAllocatedPaisa);
    const refundReversalsPaisa = this.getRefundReversalsPaisa(inv.id);

    if (isFullyWaived) {
      return {
        isFullyWaived: true,
        successfulAllocationsPaisa,
        refundReversalsPaisa: 0,
        netAppliedPaidPaisa: 0,
        outstandingBalancePaisa: 0,
        status: 'paid',
      };
    }

    const netAppliedPaidPaisa = Math.max(0, successfulAllocationsPaisa - refundReversalsPaisa);
    const outstandingBalancePaisa = Math.max(
      0,
      inv.netPayablePaisa - successfulAllocationsPaisa + refundReversalsPaisa
    );

    const status: InvoiceStatus =
      outstandingBalancePaisa <= 0
        ? 'paid'
        : netAppliedPaidPaisa > 0
          ? 'partial'
          : 'unpaid';

    return {
      isFullyWaived: false,
      successfulAllocationsPaisa,
      refundReversalsPaisa,
      netAppliedPaidPaisa,
      outstandingBalancePaisa,
      status,
    };
  }

  previewMonthlyInvoices(
    rawBillingMonth: string,
    excludedStudentIds: readonly string[] = []
  ): InvoicePreviewResponse {
    const billingMonth = assertFirstDayBillingMonth(rawBillingMonth);
    const targetYearMonth = toYearMonth(billingMonth);
    const excludedSet = new Set(excludedStudentIds);

    const activeStudents = feeBackendStore.getActiveStudents();
    const items: InvoicePreviewItem[] = [];

    let readyToGenerateCount = 0;
    let excludedCount = 0;
    let alreadyGeneratedCount = 0;
    let classDefaultCount = 0;
    let customOverrideCount = 0;
    let waiverAppliedCount = 0;
    let totalGrossPaisa = 0;
    let totalWaiverPaisa = 0;
    let totalNetPayablePaisa = 0;

    for (const student of activeStudents) {
      const existing = this.invoicesByCompositeKey.get(
        this.compositeKey(student.id, billingMonth)
      );
      const alreadyGenerated = Boolean(existing);
      const isExcluded = !alreadyGenerated && excludedSet.has(student.id);

      // For already-generated invoices, return the locked historical snapshot (never recalculated!)
      const resolved = feeBackendStore.resolveStudentFee(student, targetYearMonth);
      const grossFeePaisa = existing ? existing.grossFeePaisa : resolved.baseFeePaisa;
      const waiverPaisa = existing ? existing.waiverPaisa : resolved.waiverPaisa;
      const netPayablePaisa = existing ? existing.netPayablePaisa : resolved.netPayablePaisa;
      const feeMode = existing ? existing.feeMode : resolved.feeMode;
      const waiverType = existing ? existing.waiverType : resolved.waiverType;

      items.push({
        studentId: student.id,
        studentCode: student.studentCode,
        fullNameBn: student.fullNameBn,
        fatherNameBn: student.fatherNameBn,
        classNameBn: student.classNameBn,
        billingMonth,
        feeMode,
        waiverType,
        classDefaultFeePaisa: resolved.classDefaultFeePaisa,
        grossFeePaisa,
        waiverPaisa,
        netPayablePaisa,
        alreadyGenerated,
        existingInvoiceId: existing?.id ?? null,
        isExcluded,
      });

      if (alreadyGenerated) {
        alreadyGeneratedCount += 1;
      } else if (isExcluded) {
        excludedCount += 1;
      } else {
        readyToGenerateCount += 1;
        totalGrossPaisa += grossFeePaisa;
        totalWaiverPaisa += waiverPaisa;
        totalNetPayablePaisa += netPayablePaisa;
        if (feeMode === 'class_default') classDefaultCount += 1;
        if (feeMode === 'custom_override') customOverrideCount += 1;
        if (waiverType === 'partial' || waiverType === 'full' || feeMode === 'full_waiver') {
          waiverAppliedCount += 1;
        }
      }
    }

    return {
      billingMonth,
      items,
      summary: {
        billingMonth,
        totalActiveStudents: activeStudents.length,
        readyToGenerateCount,
        excludedCount,
        alreadyGeneratedCount,
        classDefaultCount,
        customOverrideCount,
        waiverAppliedCount,
        totalGrossPaisa,
        totalWaiverPaisa,
        totalNetPayablePaisa,
      },
    };
  }

  /**
   * Executes atomic batch invoice generation.
   * Staging array + duplicate check ensures all-or-nothing commit and zero duplicate invoices.
   */
  generateMonthlyInvoicesTx(
    input: GenerateInvoicesInput,
    actorNameBn: string
  ): GenerateInvoicesResponse {
    const billingMonth = assertFirstDayBillingMonth(input.billingMonth);
    const invoiceMonth = toYearMonth(billingMonth);
    const preview = this.previewMonthlyInvoices(billingMonth, input.excludedStudentIds);

    const eligibleItems = preview.items.filter(
      (item) => !item.alreadyGenerated && !item.isExcluded
    );

    if (eligibleItems.length === 0) {
      throw new Error(
        'নির্বাচিত মাসের জন্য নতুন কোনো ইনভয়েস তৈরি করার মতো শিক্ষার্থী নেই (সকল সক্রিয় শিক্ষার্থীর বিল ইতোমধ্যে তৈরি অথবা বাদ দেওয়া হয়েছে)।'
      );
    }

    const batchId = `batch-${crypto.randomUUID().slice(0, 8)}`;
    const nowIso = new Date().toISOString();
    const stagedInvoices: GeneratedMonthlyInvoice[] = [];

    let totalGrossPaisa = 0;
    let totalWaiverPaisa = 0;
    let totalNetPaisa = 0;

    // Stage entire transaction before committing
    for (const item of eligibleItems) {
      const key = this.compositeKey(item.studentId, billingMonth);
      if (this.invoicesByCompositeKey.has(key)) {
        // Double safety guard against duplicates
        continue;
      }

      const invoiceRecord: GeneratedMonthlyInvoice = {
        id: `inv-${crypto.randomUUID().slice(0, 8)}`,
        studentId: item.studentId,
        studentCode: item.studentCode,
        fullNameBn: item.fullNameBn,
        classNameBn: item.classNameBn,
        billingMonth,
        invoiceMonth,
        feeMode: item.feeMode,
        waiverType: item.waiverType,
        grossFeePaisa: item.grossFeePaisa,
        waiverPaisa: item.waiverPaisa,
        netPayablePaisa: item.netPayablePaisa,
        totalPaidPaisa: 0,
        status: item.netPayablePaisa === 0 ? 'paid' : 'unpaid',
        batchId,
        lockedAtIso: nowIso,
      };

      stagedInvoices.push(invoiceRecord);
      totalGrossPaisa += invoiceRecord.grossFeePaisa;
      totalWaiverPaisa += invoiceRecord.waiverPaisa;
      totalNetPaisa += invoiceRecord.netPayablePaisa;
    }

    if (stagedInvoices.length === 0) {
      throw new Error('এই মাসের ইনভয়েস ইতোমধ্যে তৈরি রয়েছে। ডুপ্লিকেট বিল তৈরি সম্ভব নয়।');
    }

    const batch: InvoiceGenerationBatch = {
      id: batchId,
      billingMonth,
      generatedCount: stagedInvoices.length,
      excludedCount: preview.summary.excludedCount,
      skippedDuplicateCount: preview.summary.alreadyGeneratedCount,
      totalGrossPaisa,
      totalWaiverPaisa,
      totalNetPaisa,
      noteBn: input.noteBn?.trim() || null,
      generatedByNameBn: actorNameBn,
      createdAtIso: nowIso,
    };

    // Atomic commit phase: persist invoices, batch audit record, and student immutable history snapshots
    for (const inv of stagedInvoices) {
      this.invoicesByCompositeKey.set(this.compositeKey(inv.studentId, inv.billingMonth), inv);
      feeBackendStore.appendGeneratedInvoiceSnapshot(inv.studentId, {
        id: inv.id,
        invoiceMonth: inv.invoiceMonth,
        grossFeePaisa: inv.grossFeePaisa,
        waiverPaisa: inv.waiverPaisa,
        netPayablePaisa: inv.netPayablePaisa,
        totalPaidPaisa: inv.totalPaidPaisa,
        status: inv.status,
        lockedAtIso: inv.lockedAtIso,
      });
    }

    this.batches = [batch, ...this.batches];
    this.persist();

    return {
      batch,
      createdInvoices: stagedInvoices,
    };
  }

  listInvoices(billingMonth?: string): readonly GeneratedMonthlyInvoice[] {
    const all = Array.from(this.invoicesByCompositeKey.values());
    const filtered = billingMonth
      ? all.filter((inv) => inv.billingMonth === assertFirstDayBillingMonth(billingMonth))
      : all;

    return filtered.sort((a, b) => {
      if (a.billingMonth !== b.billingMonth) {
        return b.billingMonth.localeCompare(a.billingMonth);
      }
      return a.studentCode.localeCompare(b.studentCode);
    });
  }

  listBatches(): readonly InvoiceGenerationBatch[] {
    return this.batches;
  }

  getInvoicesForStudent(studentId: string): readonly GeneratedMonthlyInvoice[] {
    return Array.from(this.invoicesByCompositeKey.values())
      .filter((inv) => inv.studentId === studentId)
      .sort((a, b) => a.billingMonth.localeCompare(b.billingMonth));
  }

  getInvoiceById(invoiceId: string): GeneratedMonthlyInvoice | undefined {
    for (const inv of this.invoicesByCompositeKey.values()) {
      if (inv.id === invoiceId) return inv;
    }
    return undefined;
  }

  /**
   * Updates ONLY payment progress (totalPaidPaisa & status) on an existing monthly invoice.
   * Never modifies billingMonth, grossFeePaisa, waiverPaisa, or netPayablePaisa.
   */
  updateInvoicePaymentProgress(
    invoiceId: string,
    newPaidPaisa: number,
    newStatus: 'paid' | 'partial' | 'unpaid'
  ): GeneratedMonthlyInvoice {
    for (const [key, inv] of this.invoicesByCompositeKey.entries()) {
      if (inv.id === invoiceId) {
        const updated: GeneratedMonthlyInvoice = {
          ...inv,
          totalPaidPaisa: newPaidPaisa,
          status: newStatus,
        };
        this.invoicesByCompositeKey.set(key, updated);
        feeBackendStore.updateLockedInvoicePaymentProgress(
          inv.studentId,
          inv.id,
          newPaidPaisa,
          newStatus
        );
        this.persist();
        return updated;
      }
    }
    throw new Error('ইনভয়েস পাওয়া যায়নি।');
  }
}

export const invoiceBackendStore = new InvoiceBackendStore();
