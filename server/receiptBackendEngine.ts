import crypto from 'node:crypto';
import {
  AL_HERA_MADRASA_INFO,
  deriveRollNumberFromCode,
} from '../src/constants/feeParticulars.ts';
import type { CollectedPaymentReceipt } from '../src/types/payments.ts';
import type {
  IssuedReceiptRecord,
  MadrasaProfile,
  ReceiptHistoryResponse,
  UpdateMadrasaProfileInput,
} from '../src/types/receipts.ts';
import { readJsonStore, registerStoreReloader, writeJsonStore } from './jsonPersistence.ts';
import { getSyncDeviceCode, isSyncFolderStoreEnabled } from './syncFolderStore.ts';

const RECEIPT_STORE_FILE = 'receipt-store.json';

const DEFAULT_MADRASA_PROFILE: MadrasaProfile = {
  madrasaNameBn: AL_HERA_MADRASA_INFO.nameEn,
  madrasaTaglineBn: AL_HERA_MADRASA_INFO.taglineBn,
  addressBn: AL_HERA_MADRASA_INFO.addressBn,
  phoneBn: AL_HERA_MADRASA_INFO.phoneBn,
  email: AL_HERA_MADRASA_INFO.email,
  logoVariant: 'crest-emerald',
  footerNoteBn: AL_HERA_MADRASA_INFO.footerNoteBn,
  updatedAtIso: '2026-10-01T08:00:00+06:00',
};

/**
 * Authoritative backend store for Immutable Receipts & Madrasa Institutional Branding.
 * Rules enforced:
 *  - Receipts can ONLY be created via `issueReceiptForCommittedPayment` after payment DB commit.
 *  - Every issued receipt stores a frozen snapshot (Madrasa branding, student, billing months,
 *    itemized particulars, amount received, payment method, transaction ID, exact remaining balance, receiver name).
 *  - Updating Madrasa profile affects only FUTURE receipts; historical receipts stay reproducible.
 *  - Issued receipts are strictly immutable (no update or delete operations exist).
 */
class ReceiptBackendStore {
  private institution: MadrasaProfile = { ...DEFAULT_MADRASA_PROFILE };
  private receipts: IssuedReceiptRecord[] = [];
  private readonly byPaymentId = new Map<string, IssuedReceiptRecord>();

  constructor() {
    this.reloadFromPersistence();
    registerStoreReloader(RECEIPT_STORE_FILE, () => this.reloadFromPersistence());
  }

  reloadFromPersistence(): void {
    this.byPaymentId.clear();
    const saved = readJsonStore<{
      institution?: MadrasaProfile;
      receipts?: IssuedReceiptRecord[];
    }>(RECEIPT_STORE_FILE);
    this.institution = saved?.institution
      ? { ...saved.institution }
      : { ...DEFAULT_MADRASA_PROFILE };
    this.receipts = saved && Array.isArray(saved.receipts) ? saved.receipts : [];
    for (const rcpt of this.receipts) {
      if (rcpt?.paymentId) {
        this.byPaymentId.set(rcpt.paymentId, rcpt);
      }
    }
  }

  private persist(): void {
    writeJsonStore(RECEIPT_STORE_FILE, {
      institution: this.institution,
      receipts: this.receipts,
    });
  }

  getAllReceipts(): readonly IssuedReceiptRecord[] {
    return this.receipts;
  }

  hydrateFromCloud(data: {
    institution?: MadrasaProfile | null;
    receipts?: readonly IssuedReceiptRecord[];
  }): void {
    if (data.institution) {
      this.institution = data.institution;
    }
    if (data.receipts && data.receipts.length > 0) {
      const merged = new Map<string, IssuedReceiptRecord>();
      for (const r of this.receipts) merged.set(r.id, r);
      for (const r of data.receipts) {
        if (r && r.id) merged.set(r.id, r);
      }
      this.receipts = Array.from(merged.values()).sort((a, b) =>
        b.paymentDateIso.localeCompare(a.paymentDateIso)
      );
      this.byPaymentId.clear();
      for (const rcpt of this.receipts) {
        this.byPaymentId.set(rcpt.paymentId, rcpt);
      }
    }
    this.persist();
  }

  getInstitutionProfile(): MadrasaProfile {
    return { ...this.institution };
  }

  updateInstitutionProfile(input: UpdateMadrasaProfileInput): MadrasaProfile {
    this.institution = {
      madrasaNameBn: input.madrasaNameBn.trim(),
      madrasaTaglineBn: input.madrasaTaglineBn.trim(),
      addressBn: input.addressBn.trim(),
      phoneBn: input.phoneBn.trim(),
      email: input.email?.trim() || null,
      logoVariant: 'crest-emerald',
      footerNoteBn: input.footerNoteBn.trim(),
      updatedAtIso: new Date().toISOString(),
    };
    this.persist();
    return this.getInstitutionProfile();
  }

  /**
   * Issues an immutable receipt snapshot strictly AFTER a payment has been committed.
   * If a receipt already exists for `payment.id`, returns the exact immutable snapshot.
   */
  issueReceiptForCommittedPayment(
    payment: CollectedPaymentReceipt,
    remainingBalancePaisa: number
  ): IssuedReceiptRecord {
    const existing = this.byPaymentId.get(payment.id);
    if (existing) {
      return existing;
    }

    const billingMonths = payment.allocations.map((a) => a.billingMonth);
    const snapshot: IssuedReceiptRecord = Object.freeze({
      id: `rcpt-${crypto.randomUUID().slice(0, 8)}`,
      paymentId: payment.id,
      receiptNumber: payment.receiptNumber,
      madrasaNameBn: this.institution.madrasaNameBn,
      madrasaTaglineBn: this.institution.madrasaTaglineBn,
      madrasaAddressBn: this.institution.addressBn,
      madrasaPhoneBn: this.institution.phoneBn,
      logoVariant: this.institution.logoVariant,
      footerNoteBn: this.institution.footerNoteBn,
      studentId: payment.studentId,
      studentCode: payment.studentCode,
      rollNo: payment.rollNo ?? deriveRollNumberFromCode(payment.studentCode),
      studentNameBn: payment.fullNameBn,
      fatherNameBn: payment.fatherNameBn,
      guardianPhone: payment.guardianPhone ?? null,
      classNameBn: payment.classNameBn,
      paymentDateIso: payment.recordedAtIso,
      billingMonths: Object.freeze([...billingMonths]),
      tuitionMonthLabelBn: payment.tuitionMonthLabelBn ?? null,
      feeItems: payment.feeItems
        ? Object.freeze(payment.feeItems.map((item) => Object.freeze({ ...item })))
        : undefined,
      allocations: Object.freeze(
        payment.allocations.map((a) =>
          Object.freeze({
            invoiceId: a.invoiceId,
            billingMonth: a.billingMonth,
            invoiceMonth: a.invoiceMonth,
            allocatedPaisa: a.allocatedPaisa,
            remainingDueAfterPaisa: a.remainingDueAfterPaisa,
            newStatus: a.newStatus,
          })
        )
      ),
      previousDuePaisa: payment.previousDuePaisa ?? 0,
      inTotalPaisa: payment.inTotalPaisa ?? payment.amountPaisa,
      amountReceivedPaisa: payment.amountPaisa,
      allocatedTotalPaisa: payment.allocatedTotalPaisa,
      creditAddedPaisa: payment.creditAddedPaisa,
      paymentMethod: payment.paymentMethod,
      transactionRef: payment.transactionRef,
      noteBn: payment.noteBn,
      remainingBalancePaisa: Math.max(0, Math.round(remainingBalancePaisa)),
      receiverNameBn: payment.recordedByNameBn,
      issuedAtIso: payment.recordedAtIso,
      duplicateReplayed: payment.duplicateReplayed ?? false,
    });

    this.receipts = [snapshot, ...this.receipts];
    this.byPaymentId.set(payment.id, snapshot);
    this.persist();
    return snapshot;
  }

  getNextSerialNumber(): string {
    if (isSyncFolderStoreEnabled()) {
      const prefix = `${getSyncDeviceCode()}-`;
      let maxSerial = 1000;
      for (const r of this.receipts) {
        if (r.receiptNumber.startsWith(prefix)) {
          const match = r.receiptNumber.match(/(\d+)$/);
          if (match) {
            const numeric = Number(match[1]);
            if (Number.isInteger(numeric) && numeric > maxSerial) {
              maxSerial = numeric;
            }
          }
        }
      }
      return `${prefix}${maxSerial + 1}`;
    }
    let maxSerial = 1000;
    for (const r of this.receipts) {
      const numeric = Number(r.receiptNumber);
      if (Number.isInteger(numeric) && numeric > maxSerial) {
        maxSerial = numeric;
      }
    }
    return String(maxSerial + 1);
  }

  getReceiptByIdOrNumber(idOrNumber: string): IssuedReceiptRecord | null {
    const clean = idOrNumber.trim();
    if (!clean) return null;
    return (
      this.receipts.find(
        (r) =>
          r.id === clean ||
          r.paymentId === clean ||
          r.receiptNumber.toLowerCase() === clean.toLowerCase()
      ) ?? null
    );
  }

  listReceiptHistory(filters: {
    q?: string;
    method?: string;
    studentId?: string;
    dateFrom?: string;
    dateTo?: string;
  }): ReceiptHistoryResponse {
    const q = (filters.q ?? '').trim().toLowerCase();
    const method = (filters.method ?? 'all').trim().toLowerCase();
    const studentId = (filters.studentId ?? '').trim();
    const dateFrom = (filters.dateFrom ?? '').trim();
    const dateTo = (filters.dateTo ?? '').trim();

    const filtered = this.receipts.filter((r) => {
      if (studentId && r.studentId !== studentId) return false;
      if (method && method !== 'all' && r.paymentMethod !== method) return false;

      const day = r.paymentDateIso.slice(0, 10);
      if (dateFrom && day < dateFrom) return false;
      if (dateTo && day > dateTo) return false;

      if (q) {
        const feeItemsText = (r.feeItems ?? [])
          .map((item) => `${item.labelBn} ${item.labelEn} ${item.monthLabelBn ?? ''}`)
          .join(' ');
        const hay = `${r.receiptNumber} ${r.studentNameBn} ${r.studentCode} ${r.rollNo ?? ''} ${
          r.classNameBn
        } ${r.tuitionMonthLabelBn ?? ''} ${feeItemsText} ${r.transactionRef ?? ''} ${
          r.receiverNameBn
        }`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    let totalAmountReceivedPaisa = 0;
    let cashCount = 0;
    let digitalCount = 0;

    for (const r of filtered) {
      totalAmountReceivedPaisa += r.amountReceivedPaisa;
      if (r.paymentMethod === 'cash') {
        cashCount += 1;
      } else {
        digitalCount += 1;
      }
    }

    return {
      institution: this.getInstitutionProfile(),
      summary: {
        totalReceiptsCount: filtered.length,
        totalAmountReceivedPaisa,
        cashCount,
        digitalCount,
      },
      receipts: filtered,
    };
  }
}

export const receiptBackendStore = new ReceiptBackendStore();
