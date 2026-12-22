export type PaymentMethod = 'cash' | 'bkash' | 'nagad' | 'bank' | 'other' | 'rocket';

export type InvoiceStatus = 'paid' | 'partial' | 'unpaid';

export type LedgerEntryType = 'payment' | 'reversal';

export type StudentStatus = 'active' | 'inactive' | 'transferred';

/**
 * Monetary amounts are represented in integer paisa (1 BDT = 100 paisa)
 * internally to guarantee precision and avoid floating-point rounding drift.
 */
export type PaisaAmount = number;

export interface StudentFeeConfig {
  readonly id: string;
  readonly studentCode: string;
  readonly fullNameBn: string;
  readonly fatherNameBn: string;
  readonly guardianNameBn: string;
  readonly guardianPhone: string;
  readonly classNameBn: string;
  readonly sectionNameBn: string;
  readonly admissionDate: string; // YYYY-MM-DD
  readonly status: StudentStatus;
  readonly isArchived: boolean;
  readonly archivedAtIso: string | null;
  readonly isResidential: boolean;
  readonly customMonthlyFeePaisa: PaisaAmount;
  readonly customBoardingFeePaisa: PaisaAmount;
  readonly waiverPaisa: PaisaAmount;
  readonly isActive: boolean;
  readonly hasFinancialHistory?: boolean;
  readonly financialRecordCount?: number;
}

export interface StudentCreatePayload {
  readonly fullNameBn: string;
  readonly fatherNameBn: string;
  readonly guardianPhone: string;
  readonly classNameBn: string;
  readonly sectionNameBn: string;
  readonly admissionDate: string;
  readonly status: StudentStatus;
  readonly isResidential: boolean;
  readonly customMonthlyFeePaisa: PaisaAmount;
  readonly customBoardingFeePaisa: PaisaAmount;
  readonly waiverPaisa: PaisaAmount;
}

export interface StudentUpdatePayload extends StudentCreatePayload {
  readonly id: string;
}

export interface PaymentLedgerEntry {
  readonly id: string;
  readonly receiptNumber: string;
  readonly studentId: string;
  readonly invoiceMonth: string; // YYYY-MM
  readonly entryType: LedgerEntryType;
  readonly amountPaisa: PaisaAmount;
  readonly paymentMethod: PaymentMethod;
  readonly transactionRef: string | null;
  readonly recordedBy: string;
  readonly recordedAtIso: string;
  readonly noteBn: string | null;
  readonly reversesPaymentId?: string | null;
}

export interface StudentMonthlyStatement {
  readonly student: StudentFeeConfig;
  readonly invoiceMonth: string;
  readonly grossMonthlyFeePaisa: PaisaAmount;
  readonly waiverPaisa: PaisaAmount;
  readonly netPayablePaisa: PaisaAmount;
  readonly totalPaidPaisa: PaisaAmount;
  readonly remainingDuePaisa: PaisaAmount;
  readonly status: InvoiceStatus;
}

export interface MonthlyCollectionSummary {
  readonly totalStudents: number;
  readonly paidCount: number;
  readonly partialCount: number;
  readonly unpaidCount: number;
  readonly totalPayablePaisa: PaisaAmount;
  readonly totalCollectedPaisa: PaisaAmount;
  readonly totalDuePaisa: PaisaAmount;
  readonly cashCollectedPaisa: PaisaAmount;
  readonly digitalCollectedPaisa: PaisaAmount;
  readonly collectionPercent: number;
}
