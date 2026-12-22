export type FeeAssignmentMode =
  | 'class_default'
  | 'custom_override'
  | 'full_waiver';

export type WaiverType = 'none' | 'partial' | 'full';

export interface ClassFeeDefaultRow {
  id: string;
  class_name_bn: string;
  default_monthly_fee_paisa: number;
  effective_from_month: string;
  notes_bn: string | null;
  created_at: string;
}

export interface StudentFeeScheduleRow {
  id: string;
  student_id: string;
  fee_mode: FeeAssignmentMode;
  base_fee_paisa: number;
  waiver_type: WaiverType;
  waiver_paisa: number;
  effective_net_fee_paisa: number;
  effective_from_month: string;
  reason_bn: string | null;
  created_at: string;
}

export interface ResolvedStudentFeeMobile {
  studentId: string;
  studentCode: string;
  fullNameBn: string;
  classNameBn: string;
  feeMode: FeeAssignmentMode;
  classDefaultFeePaisa: number;
  baseFeePaisa: number;
  waiverType: WaiverType;
  waiverPaisa: number;
  netPayablePaisa: number;
  effectiveFromMonth: string;
  reasonBn: string;
}

export interface ImmutableInvoiceRow {
  id: string;
  billing_month: string;
  gross_fee_paisa: number;
  waiver_paisa: number;
  net_payable_paisa: number;
  paid_paisa: number;
  status: 'unpaid' | 'partial' | 'paid' | 'waived';
  fee_schedule_id: string | null;
}
