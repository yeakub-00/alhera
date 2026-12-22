import type { FeeAssignmentMode, WaiverType } from './fees';
import type { InvoiceStatus, PaisaAmount } from './finance';

/**
 * First day of the billing month in ISO date format: YYYY-MM-01
 */
export type BillingMonthDate = `${number}-${string}-01`;

export interface InvoicePreviewItem {
  readonly studentId: string;
  readonly studentCode: string;
  readonly fullNameBn: string;
  readonly fatherNameBn: string;
  readonly classNameBn: string;
  readonly billingMonth: string; // YYYY-MM-01
  readonly feeMode: FeeAssignmentMode;
  readonly waiverType: WaiverType;
  readonly classDefaultFeePaisa: PaisaAmount;
  readonly grossFeePaisa: PaisaAmount;
  readonly waiverPaisa: PaisaAmount;
  readonly netPayablePaisa: PaisaAmount;
  readonly alreadyGenerated: boolean;
  readonly existingInvoiceId: string | null;
  readonly isExcluded: boolean;
}

export interface InvoicePreviewSummary {
  readonly billingMonth: string; // YYYY-MM-01
  readonly totalActiveStudents: number;
  readonly readyToGenerateCount: number;
  readonly excludedCount: number;
  readonly alreadyGeneratedCount: number;
  readonly classDefaultCount: number;
  readonly customOverrideCount: number;
  readonly waiverAppliedCount: number;
  readonly totalGrossPaisa: PaisaAmount;
  readonly totalWaiverPaisa: PaisaAmount;
  readonly totalNetPayablePaisa: PaisaAmount;
}

export interface InvoicePreviewResponse {
  readonly billingMonth: string; // YYYY-MM-01
  readonly items: readonly InvoicePreviewItem[];
  readonly summary: InvoicePreviewSummary;
}

export interface GeneratedMonthlyInvoice {
  readonly id: string;
  readonly studentId: string;
  readonly studentCode: string;
  readonly fullNameBn: string;
  readonly classNameBn: string;
  readonly billingMonth: string; // YYYY-MM-01
  readonly invoiceMonth: string; // YYYY-MM
  readonly feeMode: FeeAssignmentMode;
  readonly waiverType: WaiverType;
  readonly grossFeePaisa: PaisaAmount;
  readonly waiverPaisa: PaisaAmount;
  readonly netPayablePaisa: PaisaAmount;
  readonly totalPaidPaisa: PaisaAmount;
  readonly status: InvoiceStatus;
  readonly batchId: string | null;
  readonly lockedAtIso: string;
}

export interface InvoiceGenerationBatch {
  readonly id: string;
  readonly billingMonth: string; // YYYY-MM-01
  readonly generatedCount: number;
  readonly excludedCount: number;
  readonly skippedDuplicateCount: number;
  readonly totalGrossPaisa: PaisaAmount;
  readonly totalWaiverPaisa: PaisaAmount;
  readonly totalNetPaisa: PaisaAmount;
  readonly noteBn: string | null;
  readonly generatedByNameBn: string;
  readonly createdAtIso: string;
}

export interface GenerateInvoicesInput {
  readonly billingMonth: string; // YYYY-MM-01
  readonly excludedStudentIds: readonly string[];
  readonly noteBn: string | null;
}

export interface GenerateInvoicesResponse {
  readonly batch: InvoiceGenerationBatch;
  readonly createdInvoices: readonly GeneratedMonthlyInvoice[];
}
