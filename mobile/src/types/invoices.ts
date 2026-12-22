import type { FeeAssignmentMode, WaiverType } from './fees';

export interface MobileInvoicePreviewRow {
  studentId: string;
  studentCode: string;
  fullNameBn: string;
  classNameBn: string;
  billingMonth: string; // YYYY-MM-01
  feeMode: FeeAssignmentMode;
  waiverType: WaiverType;
  classDefaultFeePaisa: number;
  grossFeePaisa: number;
  waiverPaisa: number;
  netPayablePaisa: number;
  alreadyGenerated: boolean;
  existingInvoiceId: string | null;
  isExcluded: boolean;
}

export interface MobileGenerateInvoicesResult {
  batchId: string;
  billingMonth: string;
  generatedCount: number;
  excludedCount: number;
  skippedDuplicateCount: number;
  totalGrossPaisa: number;
  totalWaiverPaisa: number;
  totalNetPaisa: number;
}
