export type MobilePaymentMethod = 'cash' | 'bkash' | 'nagad' | 'bank' | 'other';

export interface MobileStudentDueAccount {
  studentId: string;
  studentCode: string;
  fullNameBn: string;
  classNameBn: string;
  outstandingCount: number;
  totalOutstandingPaisa: number;
}

export interface MobileOutstandingInvoice {
  id: string;
  billingMonth: string;
  invoiceMonth: string;
  netPayablePaisa: number;
  totalPaidPaisa: number;
  remainingDuePaisa: number;
  status: 'unpaid' | 'partial' | 'paid';
}

export interface MobileCollectedReceipt {
  paymentId: string;
  receiptNumber: string;
  amountPaisa: number;
  allocatedTotalPaisa: number;
  creditAddedPaisa: number;
  paymentMethod: MobilePaymentMethod;
  transactionRef: string | null;
  duplicateReplayed: boolean;
  recordedAtIso: string;
}
