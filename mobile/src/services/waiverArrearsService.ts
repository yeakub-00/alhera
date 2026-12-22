import { isSupabaseConfigured, supabase } from '@/lib/supabase';

export type MobileWaiverType = 'full' | 'partial';
export type MobileWaiverStatus = 'pending' | 'approved' | 'rejected';

export interface MobileArrearItem {
  invoiceId: string;
  studentId: string;
  studentCode: string;
  studentNameBn: string;
  classNameBn: string;
  billingMonth: string;
  netPayablePaisa: number;
  successfulAllocationsPaisa: number;
  refundReversalsPaisa: number;
  outstandingBalancePaisa: number;
  arrearStatus: 'unpaid' | 'partial';
}

export interface MobileArrearsSummary {
  totalOutstandingPaisa: number;
  totalUnpaidMonthsCount: number;
  unpaidInvoicesCount: number;
  partialInvoicesCount: number;
  fullyWaivedExcludedCount: number;
  items: MobileArrearItem[];
}

export interface MobileFeeWaiver {
  id: string;
  studentId: string;
  studentCode: string;
  studentNameBn: string;
  classNameBn: string;
  waiverType: MobileWaiverType;
  waiverAmountPaisa: number;
  effectiveBillingMonth: string;
  reasonBn: string;
  approvalStatus: MobileWaiverStatus;
  rejectionReasonBn: string | null;
  requestedAtIso: string;
}

export async function fetchArrearsMobile(filters: {
  className?: string;
  billingMonth?: string;
  search?: string;
}): Promise<MobileArrearsSummary> {
  if (!isSupabaseConfigured) {
    return {
      totalOutstandingPaisa: 0,
      totalUnpaidMonthsCount: 0,
      unpaidInvoicesCount: 0,
      partialInvoicesCount: 0,
      fullyWaivedExcludedCount: 0,
      items: [],
    };
  }

  const { data, error } = await supabase.rpc('get_arrears_ledger', {
    p_class_name: filters.className && filters.className !== 'all' ? filters.className : null,
    p_billing_month:
      filters.billingMonth && filters.billingMonth !== 'all' ? filters.billingMonth : null,
    p_search: filters.search?.trim() ? filters.search.trim() : null,
  });

  if (error) {
    throw new Error(error.message);
  }

  const payload = (data ?? {}) as Record<string, unknown>;
  const summary = (payload.summary ?? {}) as Record<string, unknown>;
  const rawItems = Array.isArray(payload.items) ? (payload.items as Record<string, unknown>[]) : [];

  return {
    totalOutstandingPaisa: Number(summary.totalOutstandingPaisa ?? 0),
    totalUnpaidMonthsCount: Number(summary.totalUnpaidMonthsCount ?? 0),
    unpaidInvoicesCount: Number(summary.unpaidInvoicesCount ?? 0),
    partialInvoicesCount: Number(summary.partialInvoicesCount ?? 0),
    fullyWaivedExcludedCount: Number(summary.fullyWaivedExcludedCount ?? 0),
    items: rawItems.map((row) => ({
      invoiceId: String(row.invoiceId),
      studentId: String(row.studentId),
      studentCode: String(row.studentCode),
      studentNameBn: String(row.studentNameBn),
      classNameBn: String(row.classNameBn),
      billingMonth: String(row.billingMonth),
      netPayablePaisa: Number(row.netPayablePaisa ?? 0),
      successfulAllocationsPaisa: Number(row.successfulAllocationsPaisa ?? 0),
      refundReversalsPaisa: Number(row.refundReversalsPaisa ?? 0),
      outstandingBalancePaisa: Number(row.outstandingBalancePaisa ?? 0),
      arrearStatus: String(row.arrearStatus) === 'partial' ? 'partial' : 'unpaid',
    })),
  };
}

export async function fetchWaiversMobile(): Promise<MobileFeeWaiver[]> {
  if (!isSupabaseConfigured) return [];

  const { data, error } = await supabase
    .from('fee_waivers')
    .select(
      `
      id,
      student_id,
      waiver_type,
      waiver_amount_paisa,
      effective_billing_month,
      reason_bn,
      approval_status,
      rejection_reason_bn,
      requested_at,
      students ( student_code, full_name_bn, class_name_bn )
    `
    )
    .order('requested_at', { ascending: false });

  if (error) {
    throw new Error(error.message);
  }

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => {
    const stu = (row.students ?? {}) as Record<string, unknown>;
    return {
      id: String(row.id),
      studentId: String(row.student_id),
      studentCode: String(stu.student_code ?? ''),
      studentNameBn: String(stu.full_name_bn ?? 'অজানা শিক্ষার্থী'),
      classNameBn: String(stu.class_name_bn ?? ''),
      waiverType: String(row.waiver_type) === 'full' ? 'full' : 'partial',
      waiverAmountPaisa: Number(row.waiver_amount_paisa ?? 0),
      effectiveBillingMonth: String(row.effective_billing_month),
      reasonBn: String(row.reason_bn ?? ''),
      approvalStatus: String(row.approval_status) as MobileWaiverStatus,
      rejectionReasonBn: row.rejection_reason_bn ? String(row.rejection_reason_bn) : null,
      requestedAtIso: String(row.requested_at ?? new Date().toISOString()),
    };
  });
}

export async function requestWaiverMobile(input: {
  studentId: string;
  waiverType: MobileWaiverType;
  waiverAmountPaisa: number;
  effectiveBillingMonth: string;
  reasonBn: string;
  approveImmediately: boolean;
}): Promise<void> {
  if (!isSupabaseConfigured) {
    throw new Error('সুপাবেজ সংযোগ কনফিগার করা নেই (.env ফাইল যাচাই করুন)।');
  }

  const { error } = await supabase.rpc('request_fee_waiver_tx', {
    p_student_id: input.studentId,
    p_waiver_type: input.waiverType,
    p_waiver_amount_paisa: input.waiverAmountPaisa,
    p_effective_billing_month: input.effectiveBillingMonth,
    p_reason_bn: input.reasonBn,
    p_approve_immediately: input.approveImmediately,
  });

  if (error) {
    throw new Error(error.message);
  }
}

export async function decideWaiverMobile(input: {
  waiverId: string;
  decision: 'approved' | 'rejected';
  rejectionReasonBn?: string;
}): Promise<void> {
  if (!isSupabaseConfigured) {
    throw new Error('সুপাবেজ সংযোগ কনফিগার করা নেই (.env ফাইল যাচাই করুন)।');
  }

  const { error } = await supabase.rpc('decide_fee_waiver_tx', {
    p_waiver_id: input.waiverId,
    p_decision: input.decision,
    p_rejection_reason_bn: input.rejectionReasonBn?.trim() || null,
  });

  if (error) {
    throw new Error(error.message);
  }
}
