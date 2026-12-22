import type { FeeParticularKey } from '../constants/feeParticulars';
import type { InvoiceStatus, PaisaAmount, PaymentMethod } from './finance';

export type ReceiptLayoutMode = 'a4' | 'compact';

export interface IssuedFeeLineItem {
  readonly slNo: number;
  readonly key: FeeParticularKey;
  readonly labelBn: string;
  readonly labelEn: string;
  readonly amountPaisa: PaisaAmount;
  readonly monthLabelBn?: string | null;
}

export interface MadrasaProfile {
  readonly madrasaNameBn: string;
  readonly madrasaTaglineBn: string;
  readonly addressBn: string;
  readonly phoneBn: string;
  readonly email: string | null;
  readonly logoVariant: 'crest-emerald';
  readonly footerNoteBn: string;
  readonly updatedAtIso: string;
}

export interface UpdateMadrasaProfileInput {
  readonly madrasaNameBn: string;
  readonly madrasaTaglineBn: string;
  readonly addressBn: string;
  readonly phoneBn: string;
  readonly email: string | null;
  readonly footerNoteBn: string;
}

export interface ReceiptAllocationSnapshot {
  readonly invoiceId: string;
  readonly billingMonth: string; // YYYY-MM-01
  readonly invoiceMonth: string; // YYYY-MM
  readonly allocatedPaisa: PaisaAmount;
  readonly remainingDueAfterPaisa: PaisaAmount;
  readonly newStatus: InvoiceStatus;
}

/**
 * Immutable receipt snapshot generated strictly AFTER a payment is atomically saved.
 * Contains every required field so the receipt remains 100% reproducible later.
 */
export interface IssuedReceiptRecord {
  readonly id: string;
  readonly paymentId: string;
  readonly receiptNumber: string;

  // Institutional branding snapshot
  readonly madrasaNameBn: string;
  readonly madrasaTaglineBn: string;
  readonly madrasaAddressBn: string;
  readonly madrasaPhoneBn: string;
  readonly logoVariant: 'crest-emerald';
  readonly footerNoteBn: string;

  // Student snapshot
  readonly studentId: string;
  readonly studentCode: string;
  readonly rollNo?: string | null;
  readonly studentNameBn: string;
  readonly fatherNameBn: string;
  readonly guardianPhone?: string | null;
  readonly classNameBn: string;

  // Financial & payment snapshot
  readonly paymentDateIso: string;
  readonly billingMonths: readonly string[]; // YYYY-MM-01[]
  readonly tuitionMonthLabelBn?: string | null;
  readonly feeItems?: readonly IssuedFeeLineItem[];
  readonly allocations: readonly ReceiptAllocationSnapshot[];
  readonly previousDuePaisa?: PaisaAmount;
  readonly inTotalPaisa?: PaisaAmount;
  readonly amountReceivedPaisa: PaisaAmount;
  readonly allocatedTotalPaisa: PaisaAmount;
  readonly creditAddedPaisa: PaisaAmount;
  readonly paymentMethod: PaymentMethod;
  readonly transactionRef: string | null;
  readonly noteBn: string | null;

  // Exact remaining balance of the student immediately after this payment
  readonly remainingBalancePaisa: PaisaAmount;

  // Receiver snapshot
  readonly receiverNameBn: string;
  readonly issuedAtIso: string;
  readonly duplicateReplayed?: boolean;
}

export interface ReceiptHistorySummary {
  readonly totalReceiptsCount: number;
  readonly totalAmountReceivedPaisa: PaisaAmount;
  readonly cashCount: number;
  readonly digitalCount: number;
}

export interface ReceiptHistoryResponse {
  readonly institution: MadrasaProfile;
  readonly summary: ReceiptHistorySummary;
  readonly receipts: readonly IssuedReceiptRecord[];
}
