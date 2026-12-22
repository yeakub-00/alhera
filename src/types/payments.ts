import type { FeeParticularKey } from '../constants/feeParticulars';
import type { InvoiceStatus, PaisaAmount, PaymentMethod } from './finance';
import type { IssuedFeeLineItem, IssuedReceiptRecord } from './receipts';

export type CollectionPaymentMethod = 'cash' | 'bkash' | 'nagad' | 'bank' | 'other';

export interface FeeLineItemInput {
  readonly key: FeeParticularKey;
  readonly amountPaisa: PaisaAmount;
  readonly monthLabelBn?: string | null;
}

export interface StudentFeeAccountSummary {
  readonly studentId: string;
  readonly studentCode: string;
  readonly rollNo?: string | null;
  readonly fullNameBn: string;
  readonly fatherNameBn: string;
  readonly guardianPhone?: string | null;
  readonly classNameBn: string;
  readonly isActive?: boolean;
  readonly outstandingInvoiceCount: number;
  readonly totalOutstandingPaisa: PaisaAmount;
  readonly creditBalancePaisa: PaisaAmount;
}

export interface ClassFeeCollectionSummary {
  readonly classNameBn: string;
  readonly totalStudentCount: number;
  readonly activeStudentCount: number;
  readonly dueStudentCount: number;
  readonly unpaidInvoiceCount: number;
  readonly totalOutstandingPaisa: PaisaAmount;
}

export interface ClassCollectionOverviewResponse {
  readonly classes: readonly ClassFeeCollectionSummary[];
  readonly totals: {
    readonly totalClassesCount: number;
    readonly classesWithDuesCount: number;
    readonly totalStudentsCount: number;
    readonly totalDueStudentsCount: number;
    readonly totalOutstandingPaisa: PaisaAmount;
  };
}

export interface StudentAccountInvoiceItem {
  readonly id: string;
  readonly billingMonth: string; // YYYY-MM-01
  readonly invoiceMonth: string; // YYYY-MM
  readonly grossFeePaisa: PaisaAmount;
  readonly waiverPaisa: PaisaAmount;
  readonly netPayablePaisa: PaisaAmount;
  readonly totalPaidPaisa: PaisaAmount;
  readonly remainingDuePaisa: PaisaAmount;
  readonly status: InvoiceStatus;
}

export interface PaymentAllocationDetail {
  readonly id: string;
  readonly paymentId: string;
  readonly invoiceId: string;
  readonly billingMonth: string; // YYYY-MM-01
  readonly invoiceMonth: string; // YYYY-MM
  readonly allocatedPaisa: PaisaAmount;
  readonly previousPaidPaisa: PaisaAmount;
  readonly newPaidPaisa: PaisaAmount;
  readonly remainingDueAfterPaisa: PaisaAmount;
  readonly newStatus: InvoiceStatus;
}

export interface StudentCreditRecord {
  readonly id: string;
  readonly studentId: string;
  readonly paymentId: string;
  readonly creditPaisa: PaisaAmount;
  readonly noteBn: string | null;
  readonly createdAtIso: string;
}

export interface CollectedPaymentReceipt {
  readonly id: string;
  readonly receiptNumber: string;
  readonly studentId: string;
  readonly studentCode: string;
  readonly rollNo?: string | null;
  readonly fullNameBn: string;
  readonly fatherNameBn: string;
  readonly guardianPhone?: string | null;
  readonly classNameBn: string;
  readonly amountPaisa: PaisaAmount;
  readonly allocatedTotalPaisa: PaisaAmount;
  readonly creditAddedPaisa: PaisaAmount;
  readonly paymentMethod: PaymentMethod;
  readonly transactionRef: string | null;
  readonly noteBn: string | null;
  readonly recordedByNameBn: string;
  readonly recordedAtIso: string;
  readonly idempotencyKey: string;
  readonly duplicateReplayed?: boolean;
  readonly allocations: readonly PaymentAllocationDetail[];
  readonly feeItems?: readonly IssuedFeeLineItem[];
  readonly tuitionMonthLabelBn?: string | null;
  readonly previousDuePaisa?: PaisaAmount;
  readonly inTotalPaisa?: PaisaAmount;
  readonly remainingBalanceAfterPaisa?: PaisaAmount;
  readonly issuedReceipt?: IssuedReceiptRecord;
}

export interface StudentFeeAccountResponse {
  readonly student: StudentFeeAccountSummary;
  readonly outstandingInvoices: readonly StudentAccountInvoiceItem[];
  readonly settledInvoices: readonly StudentAccountInvoiceItem[];
  readonly recentReceipts: readonly CollectedPaymentReceipt[];
  readonly creditHistory: readonly StudentCreditRecord[];
}

export interface AllocationPreviewInput {
  readonly studentId: string;
  readonly invoiceIds: readonly string[];
  readonly amountPaisa: PaisaAmount;
  readonly allowExcessAsCredit: boolean;
  readonly feeItems?: readonly FeeLineItemInput[];
  readonly tuitionMonthLabelBn?: string | null;
}

export interface AllocationPreviewResponse {
  readonly studentId: string;
  readonly amountPaisa: PaisaAmount;
  readonly totalSelectedOutstandingPaisa: PaisaAmount;
  readonly allocatedTotalPaisa: PaisaAmount;
  readonly unallocatedPaisa: PaisaAmount;
  readonly creditAddedPaisa: PaisaAmount;
  readonly feeItemsTotalPaisa?: PaisaAmount;
  readonly previousDuePaisa?: PaisaAmount;
  readonly inTotalPaisa?: PaisaAmount;
  readonly remainingBalanceAfterPaisa?: PaisaAmount;
  readonly tuitionMonthLabelBn?: string | null;
  readonly feeItems?: readonly IssuedFeeLineItem[];
  readonly isValid: boolean;
  readonly validationErrorBn: string | null;
  readonly allocations: readonly Omit<PaymentAllocationDetail, 'id' | 'paymentId'>[];
}

export interface CollectStudentPaymentInput {
  readonly studentId: string;
  readonly invoiceIds: readonly string[];
  readonly amountPaisa: PaisaAmount;
  readonly paymentMethod: CollectionPaymentMethod;
  readonly transactionRef: string | null;
  readonly noteBn: string | null;
  readonly idempotencyKey: string;
  readonly allowExcessAsCredit: boolean;
  readonly feeItems?: readonly FeeLineItemInput[];
  readonly tuitionMonthLabelBn?: string | null;
  readonly rollNo?: string | null;
}
