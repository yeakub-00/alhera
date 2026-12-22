import type { PaisaAmount } from './finance';

export type WaiverApprovalStatus = 'pending' | 'approved' | 'rejected';

export interface FeeWaiverRecord {
  readonly id: string;
  readonly studentId: string;
  readonly studentCode: string;
  readonly fullNameBn: string;
  readonly classNameBn: string;
  readonly waiverType: 'full' | 'partial';
  readonly baseFeePaisa: PaisaAmount;
  readonly waiverPaisa: PaisaAmount;
  readonly netAfterWaiverPaisa: PaisaAmount;
  readonly effectiveBillingMonth: string; // YYYY-MM-01
  readonly reasonBn: string;
  readonly approvalStatus: WaiverApprovalStatus;
  readonly requestedByNameBn: string;
  readonly requestedAtIso: string;
  readonly decidedByNameBn: string | null;
  readonly decidedAtIso: string | null;
  readonly decisionNoteBn: string | null;
  readonly appliedScheduleId: string | null;
}

export interface WaiverClassReportItem {
  readonly classNameBn: string;
  readonly approvedCount: number;
  readonly fullWaiverCount: number;
  readonly partialWaiverCount: number;
  readonly totalWaivedPaisa: PaisaAmount;
}

export interface WaiverReportResponse {
  readonly totalApprovedCount: number;
  readonly totalPendingCount: number;
  readonly totalRejectedCount: number;
  readonly fullWaiverApprovedCount: number;
  readonly partialWaiverApprovedCount: number;
  readonly totalMonthlyWaivedPaisa: PaisaAmount;
  readonly byClass: readonly WaiverClassReportItem[];
  readonly waivers: readonly FeeWaiverRecord[];
}

export interface CreateWaiverRequestInput {
  readonly studentId: string;
  readonly waiverType: 'full' | 'partial';
  readonly waiverPaisa: PaisaAmount;
  readonly effectiveBillingMonth: string; // YYYY-MM-01
  readonly reasonBn: string;
  readonly approveImmediately?: boolean;
}

export interface DecideWaiverInput {
  readonly waiverId: string;
  readonly decision: 'approved' | 'rejected';
  readonly decisionNoteBn: string | null;
}

export interface InvoiceRefundReversalRecord {
  readonly id: string;
  readonly invoiceId: string;
  readonly studentId: string;
  readonly adjustmentType: 'refund' | 'reversal';
  readonly amountPaisa: PaisaAmount;
  readonly reasonBn: string;
  readonly approvedByNameBn: string;
  readonly createdAtIso: string;
}

export interface ArrearInvoiceItem {
  readonly invoiceId: string;
  readonly studentId: string;
  readonly studentCode: string;
  readonly fullNameBn: string;
  readonly fatherNameBn: string;
  readonly guardianPhone?: string | null;
  readonly classNameBn: string;
  readonly billingMonth: string; // YYYY-MM-01
  readonly invoiceMonth: string; // YYYY-MM
  readonly grossFeePaisa: PaisaAmount;
  readonly waiverPaisa: PaisaAmount;
  readonly netPayablePaisa: PaisaAmount;
  readonly successfulAllocationsPaisa: PaisaAmount;
  readonly refundReversalsPaisa: PaisaAmount;
  readonly outstandingBalancePaisa: PaisaAmount;
  readonly arrearStatus: 'unpaid' | 'partial';
  readonly studentUnpaidMonthsCount: number;
}

export interface ArrearsSummary {
  readonly totalOutstandingPaisa: PaisaAmount;
  readonly totalUnpaidMonthsCount: number;
  readonly affectedStudentCount: number;
  readonly unpaidInvoiceCount: number;
  readonly partialInvoiceCount: number;
  readonly fullyWaivedExcludedCount: number;
  readonly totalRefundReversalsPaisa: PaisaAmount;
}

export interface ArrearsResponse {
  readonly items: readonly ArrearInvoiceItem[];
  readonly summary: ArrearsSummary;
  readonly availableClasses: readonly string[];
  readonly availableBillingMonths: readonly string[];
}
