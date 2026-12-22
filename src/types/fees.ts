import type { PaisaAmount } from './finance';

export type FeeAssignmentMode = 'class_default' | 'custom_override' | 'full_waiver';

export type WaiverType = 'none' | 'partial' | 'full';

export interface ClassFeeDefaultRecord {
  readonly id: string;
  readonly classNameBn: string;
  readonly defaultMonthlyFeePaisa: PaisaAmount;
  readonly effectiveFromMonth: string; // YYYY-MM
  readonly noteBn: string | null;
  readonly createdByNameBn: string;
  readonly createdAtIso: string;
}

export interface ClassFeeOverviewItem {
  readonly classNameBn: string;
  readonly currentDefaultFeePaisa: PaisaAmount;
  readonly effectiveFromMonth: string;
  readonly activeStudentCount: number;
  readonly customOverrideCount: number;
  readonly fullWaiverCount: number;
  readonly historyCount: number;
  readonly history: readonly ClassFeeDefaultRecord[];
}

export interface StudentFeeScheduleRecord {
  readonly id: string;
  readonly studentId: string;
  readonly feeMode: FeeAssignmentMode;
  readonly baseFeePaisa: PaisaAmount;
  readonly waiverType: WaiverType;
  readonly waiverPaisa: PaisaAmount;
  readonly effectiveNetFeePaisa: PaisaAmount;
  readonly effectiveFromMonth: string; // YYYY-MM
  readonly reasonBn: string | null;
  readonly createdByNameBn: string;
  readonly createdAtIso: string;
}

export interface ResolvedStudentFee {
  readonly studentId: string;
  readonly studentCode: string;
  readonly fullNameBn: string;
  readonly classNameBn: string;
  readonly targetMonth: string;
  readonly feeMode: FeeAssignmentMode;
  readonly waiverType: WaiverType;
  readonly classDefaultFeePaisa: PaisaAmount;
  readonly baseFeePaisa: PaisaAmount;
  readonly waiverPaisa: PaisaAmount;
  readonly netPayablePaisa: PaisaAmount;
  readonly effectiveFromMonth: string;
  readonly upcomingSchedule: StudentFeeScheduleRecord | null;
}

export interface ImmutableInvoiceSnapshot {
  readonly id: string;
  readonly invoiceMonth: string;
  readonly grossFeePaisa: PaisaAmount;
  readonly waiverPaisa: PaisaAmount;
  readonly netPayablePaisa: PaisaAmount;
  readonly totalPaidPaisa: PaisaAmount;
  readonly status: 'paid' | 'partial' | 'unpaid';
  readonly lockedAtIso: string;
}

export interface StudentFeeHistoryResponse {
  readonly studentId: string;
  readonly studentCode: string;
  readonly fullNameBn: string;
  readonly fatherNameBn: string;
  readonly classNameBn: string;
  readonly currentResolved: ResolvedStudentFee;
  readonly schedules: readonly StudentFeeScheduleRecord[];
  readonly classDefaultsForStudentClass: readonly ClassFeeDefaultRecord[];
  readonly immutablePastInvoices: readonly ImmutableInvoiceSnapshot[];
}

export interface FeeConfigDashboardResponse {
  readonly referenceMonth: string;
  readonly classDefaults: readonly ClassFeeOverviewItem[];
  readonly studentFees: readonly ResolvedStudentFee[];
  readonly summary: {
    readonly totalConfiguredStudents: number;
    readonly totalMonthlyNetExpectedPaisa: PaisaAmount;
    readonly totalMonthlyWaiverPaisa: PaisaAmount;
    readonly customOverrideCount: number;
    readonly partialWaiverCount: number;
    readonly fullWaiverCount: number;
  };
}

export interface SetClassDefaultFeeInput {
  readonly classNameBn: string;
  readonly defaultMonthlyFeePaisa: PaisaAmount;
  readonly effectiveFromMonth: string;
  readonly noteBn: string | null;
}

export interface SetStudentFeeScheduleInput {
  readonly studentId: string;
  readonly feeMode: FeeAssignmentMode;
  readonly customFeePaisa: PaisaAmount;
  readonly waiverType: WaiverType;
  readonly waiverPaisa: PaisaAmount;
  readonly effectiveFromMonth: string;
  readonly reasonBn: string | null;
}
