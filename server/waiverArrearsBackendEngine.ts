import crypto from 'node:crypto';
import type {
  ArrearInvoiceItem,
  ArrearsResponse,
  CreateWaiverRequestInput,
  DecideWaiverInput,
  FeeWaiverRecord,
  WaiverClassReportItem,
  WaiverReportResponse,
} from '../src/types/waiversArrears.ts';
import { DAKHIL_STANDARD_CLASSES, feeBackendStore } from './feeBackendEngine.ts';
import { invoiceBackendStore } from './invoiceBackendEngine.ts';
import { readJsonStore, registerStoreReloader, writeJsonStore } from './jsonPersistence.ts';
import { paymentBackendStore } from './paymentBackendEngine.ts';

const WAIVER_STORE_FILE = 'waiver-store.json';

const FIRST_DAY_MONTH_REGEX = /^\d{4}-(0[1-9]|1[0-2])-01$/;

function assertFirstDayMonth(value: string): string {
  const clean = value.trim();
  if (!FIRST_DAY_MONTH_REGEX.test(clean)) {
    throw new Error('কার্যকর বিলিং মাস অবশ্যই মাসের প্রথম দিন (YYYY-MM-01) হতে হবে।');
  }
  return clean;
}

/**
 * Authoritative backend engine for Fee Waivers & Arrears Management.
 * Guarantees:
 *  - Admin-only approval workflow for full and partial fee waivers
 *  - Preserves immutable waiver history; approved waivers append effective-dated fee schedules
 *    and NEVER silently modify historical invoices
 *  - Exact Arrears formula:
 *      outstandingBalance = invoiceNetAmount - successfulAllocations + applicableRefundReversals
 *  - Fully waived invoices (netPayablePaisa === 0 or waiverType === 'full') are NEVER treated as unpaid
 */
class WaiverArrearsBackendStore {
  private waivers: FeeWaiverRecord[] = [];

  constructor() {
    this.reloadFromPersistence();
    registerStoreReloader(WAIVER_STORE_FILE, () => this.reloadFromPersistence());
  }

  reloadFromPersistence(): void {
    const saved = readJsonStore<{ waivers?: FeeWaiverRecord[] }>(WAIVER_STORE_FILE);
    if (saved && Array.isArray(saved.waivers)) {
      this.waivers = saved.waivers;
    } else {
      this.waivers = [];
    }
  }

  private persist(): void {
    writeJsonStore(WAIVER_STORE_FILE, { waivers: this.waivers });
  }

  getAllWaivers(): readonly FeeWaiverRecord[] {
    return this.waivers;
  }

  hydrateFromCloud(waivers: readonly FeeWaiverRecord[]): void {
    if (!waivers || waivers.length === 0) return;
    const byId = new Map<string, FeeWaiverRecord>();
    for (const w of this.waivers) byId.set(w.id, w);
    for (const w of waivers) if (w?.id) byId.set(w.id, w);
    this.waivers = Array.from(byId.values()).sort((a, b) =>
      b.requestedAtIso.localeCompare(a.requestedAtIso)
    );
    this.persist();
  }

  createWaiverRequest(
    input: CreateWaiverRequestInput,
    actorNameBn: string,
    isAdmin: boolean
  ): FeeWaiverRecord {
    const effectiveBillingMonth = assertFirstDayMonth(input.effectiveBillingMonth);
    const reasonBn = input.reasonBn.trim();
    if (reasonBn.length < 3) {
      throw new Error('ফি ছাড়ের সুস্পষ্ট কারণ উল্লেখ করুন।');
    }

    if (input.approveImmediately && !isAdmin) {
      throw new Error('অনুমতি নেই: শুধুমাত্র অ্যাডমিন সরাসরি ফি ছাড় অনুমোদন করতে পারবেন।');
    }

    const student = feeBackendStore.getStudentById(input.studentId);
    if (!student) {
      throw new Error('শিক্ষার্থী পাওয়া যায়নি।');
    }

    const targetYm = effectiveBillingMonth.slice(0, 7);
    const resolved = feeBackendStore.resolveStudentFee(student, targetYm);
    const baseFeePaisa = Math.max(resolved.baseFeePaisa, resolved.classDefaultFeePaisa);
    if (baseFeePaisa <= 0) {
      throw new Error('এই শিক্ষার্থীর কার্যকর ভিত্তি মাসিক ফি শূন্য হওয়ায় নতুন ছাড় প্রযোজ্য নয়।');
    }

    let finalWaiverPaisa = 0;
    if (input.waiverType === 'full') {
      finalWaiverPaisa = baseFeePaisa;
    } else {
      if (!Number.isInteger(input.waiverPaisa) || input.waiverPaisa <= 0) {
        throw new Error('আংশিক ছাড়ের পরিমাণ শূন্যের চেয়ে বেশি হতে হবে।');
      }
      if (input.waiverPaisa >= baseFeePaisa) {
        throw new Error(
          'আংশিক ছাড় মূল ফি-এর কম হতে হবে; সম্পূর্ণ ছাড়ের জন্য "সম্পূর্ণ মওকুফ" নির্বাচন করুন।'
        );
      }
      finalWaiverPaisa = input.waiverPaisa;
    }

    const nowIso = new Date().toISOString();
    let appliedScheduleId: string | null = null;
    let approvalStatus: 'pending' | 'approved' = 'pending';
    let decidedByNameBn: string | null = null;
    let decidedAtIso: string | null = null;
    let decisionNoteBn: string | null = null;

    if (input.approveImmediately && isAdmin) {
      const schedule = feeBackendStore.setStudentFeeSchedule(
        {
          studentId: student.id,
          feeMode: input.waiverType === 'full' ? 'full_waiver' : resolved.feeMode,
          customFeePaisa: baseFeePaisa,
          waiverType: input.waiverType,
          waiverPaisa: finalWaiverPaisa,
          effectiveFromMonth: targetYm,
          reasonBn: `অ্যাডমিন অনুমোদিত ছাড়: ${reasonBn}`,
        },
        actorNameBn
      );
      appliedScheduleId = schedule.id;
      approvalStatus = 'approved';
      decidedByNameBn = actorNameBn;
      decidedAtIso = nowIso;
      decisionNoteBn = 'অ্যাডমিন কর্তৃক সরাসরি অনুমোদিত';
    }

    const record: FeeWaiverRecord = {
      id: `wav-${crypto.randomUUID().slice(0, 8)}`,
      studentId: student.id,
      studentCode: student.studentCode,
      fullNameBn: student.fullNameBn,
      classNameBn: student.classNameBn,
      waiverType: input.waiverType,
      baseFeePaisa,
      waiverPaisa: finalWaiverPaisa,
      netAfterWaiverPaisa: Math.max(0, baseFeePaisa - finalWaiverPaisa),
      effectiveBillingMonth,
      reasonBn,
      approvalStatus,
      requestedByNameBn: actorNameBn,
      requestedAtIso: nowIso,
      decidedByNameBn,
      decidedAtIso,
      decisionNoteBn,
      appliedScheduleId,
    };

    // Append-only waiver history
    this.waivers = [record, ...this.waivers];
    this.persist();
    return record;
  }

  /**
   * Admin-only approval or rejection of a pending fee waiver request.
   * Approved waivers append a new effective-dated schedule for future billing without modifying past invoices.
   */
  decideWaiver(input: DecideWaiverInput, adminNameBn: string): FeeWaiverRecord {
    const existing = this.waivers.find((w) => w.id === input.waiverId);
    if (!existing) {
      throw new Error('ফি ছাড়ের আবেদন পাওয়া যায়নি।');
    }
    if (existing.approvalStatus !== 'pending') {
      throw new Error('এই আবেদনটি ইতোমধ্যে চূড়ান্ত করা হয়েছে এবং আর পরিবর্তন করা যাবে না।');
    }

    const nowIso = new Date().toISOString();
    let appliedScheduleId: string | null = null;

    if (input.decision === 'approved') {
      const student = feeBackendStore.getStudentById(existing.studentId);
      if (!student) {
        throw new Error('শিক্ষার্থী পাওয়া যায়নি।');
      }
      const targetYm = existing.effectiveBillingMonth.slice(0, 7);
      const resolved = feeBackendStore.resolveStudentFee(student, targetYm);

      const schedule = feeBackendStore.setStudentFeeSchedule(
        {
          studentId: student.id,
          feeMode: existing.waiverType === 'full' ? 'full_waiver' : resolved.feeMode,
          customFeePaisa: existing.baseFeePaisa,
          waiverType: existing.waiverType,
          waiverPaisa: existing.waiverPaisa,
          effectiveFromMonth: targetYm,
          reasonBn: `অ্যাডমিন অনুমোদিত ছাড়: ${existing.reasonBn}`,
        },
        adminNameBn
      );
      appliedScheduleId = schedule.id;
    }

    const updated: FeeWaiverRecord = {
      ...existing,
      approvalStatus: input.decision,
      decidedByNameBn: adminNameBn,
      decidedAtIso: nowIso,
      decisionNoteBn: input.decisionNoteBn?.trim() || null,
      appliedScheduleId,
    };

    this.waivers = this.waivers.map((w) => (w.id === updated.id ? updated : w));
    this.persist();
    return updated;
  }

  getWaiverReport(filters?: {
    classNameBn?: string;
    status?: 'all' | 'pending' | 'approved' | 'rejected';
  }): WaiverReportResponse {
    const classFilter = filters?.classNameBn?.trim() || '';
    const statusFilter = filters?.status ?? 'all';

    const scoped = this.waivers.filter((w) => {
      if (classFilter && classFilter !== 'all' && w.classNameBn !== classFilter) return false;
      if (statusFilter !== 'all' && w.approvalStatus !== statusFilter) return false;
      return true;
    });

    let totalApprovedCount = 0;
    let totalPendingCount = 0;
    let totalRejectedCount = 0;
    let fullWaiverApprovedCount = 0;
    let partialWaiverApprovedCount = 0;
    let totalMonthlyWaivedPaisa = 0;

    const classMap = new Map<string, WaiverClassReportItem>();

    for (const w of this.waivers) {
      if (classFilter && classFilter !== 'all' && w.classNameBn !== classFilter) continue;

      if (w.approvalStatus === 'pending') {
        totalPendingCount += 1;
      } else if (w.approvalStatus === 'rejected') {
        totalRejectedCount += 1;
      } else {
        totalApprovedCount += 1;
        totalMonthlyWaivedPaisa += w.waiverPaisa;
        if (w.waiverType === 'full') fullWaiverApprovedCount += 1;
        else partialWaiverApprovedCount += 1;

        const prev = classMap.get(w.classNameBn) ?? {
          classNameBn: w.classNameBn,
          approvedCount: 0,
          fullWaiverCount: 0,
          partialWaiverCount: 0,
          totalWaivedPaisa: 0,
        };
        classMap.set(w.classNameBn, {
          classNameBn: w.classNameBn,
          approvedCount: prev.approvedCount + 1,
          fullWaiverCount: prev.fullWaiverCount + (w.waiverType === 'full' ? 1 : 0),
          partialWaiverCount: prev.partialWaiverCount + (w.waiverType === 'partial' ? 1 : 0),
          totalWaivedPaisa: prev.totalWaivedPaisa + w.waiverPaisa,
        });
      }
    }

    return {
      totalApprovedCount,
      totalPendingCount,
      totalRejectedCount,
      fullWaiverApprovedCount,
      partialWaiverApprovedCount,
      totalMonthlyWaivedPaisa,
      byClass: Array.from(classMap.values()).sort(
        (a, b) => b.totalWaivedPaisa - a.totalWaivedPaisa
      ),
      waivers: scoped,
    };
  }

  /**
   * Computes authoritative Arrears using the strict financial formula:
   *   Outstanding Balance = Invoice Net Amount - Successful Allocations + Applicable Refunds/Reversals
   * Never treats a fully waived invoice (netPayablePaisa === 0 or waiverType === 'full') as unpaid.
   */
  getArrearsReport(filters?: {
    classNameBn?: string;
    billingMonth?: string;
    q?: string;
  }): ArrearsResponse {
    const classFilter = filters?.classNameBn?.trim() || '';
    const monthFilter = filters?.billingMonth?.trim() || '';
    const searchQ = (filters?.q ?? '').trim().toLowerCase();

    const allInvoices = invoiceBackendStore.listInvoices();
    const classSet = new Set<string>();
    const monthSet = new Set<string>();

    // First pass: evaluate exact formula for every invoice & count per-student unpaid months
    const rawArrears: Array<Omit<ArrearInvoiceItem, 'studentUnpaidMonthsCount'>> = [];
    const studentUnpaidMonthsMap = new Map<string, number>();
    let fullyWaivedExcludedCount = 0;

    for (const inv of allInvoices) {
      const student = feeBackendStore.getStudentById(inv.studentId);
      if (!student || student.isArchived) continue;

      classSet.add(inv.classNameBn);
      monthSet.add(inv.billingMonth);

      const bal = invoiceBackendStore.computeInvoiceBalance(
        inv,
        paymentBackendStore.getAllocatedTotalForInvoice(inv.id)
      );

      // CRITICAL RULE: Never treat a fully waived invoice as unpaid
      if (bal.isFullyWaived) {
        fullyWaivedExcludedCount += 1;
        continue;
      }

      if (bal.outstandingBalancePaisa <= 0) {
        continue;
      }

      const arrearStatus: 'unpaid' | 'partial' =
        bal.netAppliedPaidPaisa > 0 ? 'partial' : 'unpaid';

      studentUnpaidMonthsMap.set(
        inv.studentId,
        (studentUnpaidMonthsMap.get(inv.studentId) ?? 0) + 1
      );

      rawArrears.push({
        invoiceId: inv.id,
        studentId: inv.studentId,
        studentCode: inv.studentCode,
        fullNameBn: inv.fullNameBn,
        fatherNameBn: student.fatherNameBn,
        guardianPhone: student.guardianPhone ?? null,
        classNameBn: inv.classNameBn,
        billingMonth: inv.billingMonth,
        invoiceMonth: inv.invoiceMonth,
        grossFeePaisa: inv.grossFeePaisa,
        waiverPaisa: inv.waiverPaisa,
        netPayablePaisa: inv.netPayablePaisa,
        successfulAllocationsPaisa: bal.successfulAllocationsPaisa,
        refundReversalsPaisa: bal.refundReversalsPaisa,
        outstandingBalancePaisa: bal.outstandingBalancePaisa,
        arrearStatus,
      });
    }

    // Apply requested filters (class, billing month, student search)
    const filteredItems: ArrearInvoiceItem[] = rawArrears
      .filter((item) => {
        if (classFilter && classFilter !== 'all' && item.classNameBn !== classFilter) {
          return false;
        }
        if (monthFilter && monthFilter !== 'all' && item.billingMonth !== monthFilter) {
          return false;
        }
        if (searchQ) {
          const matches =
            item.fullNameBn.toLowerCase().includes(searchQ) ||
            item.studentCode.toLowerCase().includes(searchQ) ||
            item.fatherNameBn.toLowerCase().includes(searchQ);
          if (!matches) return false;
        }
        return true;
      })
      .map((item) => ({
        ...item,
        studentUnpaidMonthsCount: studentUnpaidMonthsMap.get(item.studentId) ?? 1,
      }))
      .sort((a, b) => {
        if (a.billingMonth !== b.billingMonth) {
          return a.billingMonth.localeCompare(b.billingMonth);
        }
        return a.studentCode.localeCompare(b.studentCode);
      });

    let totalOutstandingPaisa = 0;
    let unpaidInvoiceCount = 0;
    let partialInvoiceCount = 0;
    let totalRefundReversalsPaisa = 0;
    const affectedStudents = new Set<string>();

    for (const item of filteredItems) {
      totalOutstandingPaisa += item.outstandingBalancePaisa;
      totalRefundReversalsPaisa += item.refundReversalsPaisa;
      affectedStudents.add(item.studentId);
      if (item.arrearStatus === 'partial') partialInvoiceCount += 1;
      else unpaidInvoiceCount += 1;
    }

    return {
      items: filteredItems,
      summary: {
        totalOutstandingPaisa,
        totalUnpaidMonthsCount: filteredItems.length,
        affectedStudentCount: affectedStudents.size,
        unpaidInvoiceCount,
        partialInvoiceCount,
        fullyWaivedExcludedCount,
        totalRefundReversalsPaisa,
      },
      availableClasses: Array.from(classSet).sort((a, b) => {
        const idxA = DAKHIL_STANDARD_CLASSES.indexOf(
          a as (typeof DAKHIL_STANDARD_CLASSES)[number]
        );
        const idxB = DAKHIL_STANDARD_CLASSES.indexOf(
          b as (typeof DAKHIL_STANDARD_CLASSES)[number]
        );
        if (idxA !== -1 && idxB !== -1) return idxA - idxB;
        if (idxA !== -1) return -1;
        if (idxB !== -1) return 1;
        return a.localeCompare(b);
      }),
      availableBillingMonths: Array.from(monthSet).sort((a, b) => b.localeCompare(a)),
    };
  }
}

export const waiverArrearsBackendStore = new WaiverArrearsBackendStore();
