import { assertPermission } from '../auth/permissions';
import { supabase } from '../lib/supabase';
import type {
  ArrearInvoiceItem,
  ArrearsResponse,
  CreateWaiverRequestInput,
  DecideWaiverInput,
  FeeWaiverRecord,
  UserProfile,
  WaiverClassReportItem,
  WaiverReportResponse,
} from '../types';
import { buildApiAuthHeaders } from './apiHeaders';

function buildAuthHeaders(profile: UserProfile | null): HeadersInit {
  return buildApiAuthHeaders(profile);
}

async function parseJsonResponse<T>(response: Response): Promise<T> {
  const payload = (await response.json().catch(() => ({}))) as { error?: string } & T;
  if (!response.ok) {
    throw new Error(payload.error ?? 'সার্ভার থেকে তথ্য লোড করতে সমস্যা হয়েছে।');
  }
  return payload;
}

export async function fetchArrearsReport(
  profile: UserProfile | null,
  filters: {
    classNameBn?: string;
    billingMonth?: string;
    q?: string;
  }
): Promise<ArrearsResponse> {
  assertPermission(profile?.role, 'students:view');

  if (supabase) {
    const classParam =
      filters.classNameBn && filters.classNameBn !== 'all' ? filters.classNameBn : null;
    const monthParam =
      filters.billingMonth && filters.billingMonth !== 'all' ? filters.billingMonth : null;
    const searchParam = filters.q?.trim() ? filters.q.trim() : null;

    const { data, error } = await supabase.rpc('get_arrears_ledger', {
      p_class_name_bn: classParam,
      p_billing_month: monthParam,
      p_search: searchParam,
    });
    if (error) throw new Error(error.message);

    const rows = (data ?? []) as Array<Record<string, unknown>>;
    const studentCountMap = new Map<string, number>();
    for (const r of rows) {
      const sid = String(r.student_id);
      studentCountMap.set(sid, (studentCountMap.get(sid) ?? 0) + 1);
    }

    const items: ArrearInvoiceItem[] = rows.map((r) => ({
      invoiceId: String(r.invoice_id),
      studentId: String(r.student_id),
      studentCode: String(r.student_code),
      fullNameBn: String(r.full_name_bn),
      fatherNameBn: '',
      classNameBn: String(r.class_name_bn),
      billingMonth: String(r.billing_month),
      invoiceMonth: String(r.invoice_month),
      grossFeePaisa: Number(r.gross_fee_paisa ?? 0),
      waiverPaisa: Number(r.waiver_paisa ?? 0),
      netPayablePaisa: Number(r.net_payable_paisa ?? 0),
      successfulAllocationsPaisa: Number(r.successful_allocations_paisa ?? 0),
      refundReversalsPaisa: Number(r.refund_reversals_paisa ?? 0),
      outstandingBalancePaisa: Number(r.outstanding_balance_paisa ?? 0),
      arrearStatus: String(r.arrear_status) === 'partial' ? 'partial' : 'unpaid',
      studentUnpaidMonthsCount: studentCountMap.get(String(r.student_id)) ?? 1,
    }));

    const classes = Array.from(new Set(items.map((i) => i.classNameBn))).sort();
    const months = Array.from(new Set(items.map((i) => i.billingMonth))).sort((a, b) =>
      b.localeCompare(a)
    );

    return {
      items,
      summary: {
        totalOutstandingPaisa: items.reduce((s, i) => s + i.outstandingBalancePaisa, 0),
        totalUnpaidMonthsCount: items.length,
        affectedStudentCount: studentCountMap.size,
        unpaidInvoiceCount: items.filter((i) => i.arrearStatus === 'unpaid').length,
        partialInvoiceCount: items.filter((i) => i.arrearStatus === 'partial').length,
        fullyWaivedExcludedCount: 0,
        totalRefundReversalsPaisa: items.reduce((s, i) => s + i.refundReversalsPaisa, 0),
      },
      availableClasses: classes,
      availableBillingMonths: months,
    };
  }

  const params = new URLSearchParams();
  if (filters.classNameBn && filters.classNameBn !== 'all') {
    params.set('className', filters.classNameBn);
  }
  if (filters.billingMonth && filters.billingMonth !== 'all') {
    params.set('billingMonth', filters.billingMonth);
  }
  if (filters.q?.trim()) {
    params.set('q', filters.q.trim());
  }

  const response = await fetch(`/api/arrears?${params.toString()}`, {
    headers: buildAuthHeaders(profile),
  });
  return parseJsonResponse<ArrearsResponse>(response);
}

export async function fetchWaiverReport(
  profile: UserProfile | null,
  filters: {
    classNameBn?: string;
    status?: 'all' | 'pending' | 'approved' | 'rejected';
  }
): Promise<WaiverReportResponse> {
  assertPermission(profile?.role, 'students:view');

  if (supabase) {
    const { data, error } = await supabase
      .from('fee_waivers')
      .select(
        'id, student_id, class_name_snapshot_bn, waiver_type, base_fee_paisa, waiver_paisa, net_after_waiver_paisa, effective_billing_month, reason_bn, approval_status, requested_at, decided_at, decision_note_bn, applied_schedule_id, students(student_code, full_name_bn)'
      )
      .order('requested_at', { ascending: false });

    if (error) throw new Error(error.message);

    const allWaivers: FeeWaiverRecord[] = (data ?? []).map((row: Record<string, unknown>) => {
      const st = (row.students ?? {}) as { student_code?: string; full_name_bn?: string };
      return {
        id: String(row.id),
        studentId: String(row.student_id),
        studentCode: st.student_code ?? '',
        fullNameBn: st.full_name_bn ?? '',
        classNameBn: String(row.class_name_snapshot_bn ?? ''),
        waiverType: row.waiver_type === 'full' ? 'full' : 'partial',
        baseFeePaisa: Number(row.base_fee_paisa ?? 0),
        waiverPaisa: Number(row.waiver_paisa ?? 0),
        netAfterWaiverPaisa: Number(row.net_after_waiver_paisa ?? 0),
        effectiveBillingMonth: String(row.effective_billing_month),
        reasonBn: String(row.reason_bn ?? ''),
        approvalStatus: row.approval_status as FeeWaiverRecord['approvalStatus'],
        requestedByNameBn: 'স্টাফ',
        requestedAtIso: String(row.requested_at),
        decidedByNameBn: row.decided_at ? 'অ্যাডমিন' : null,
        decidedAtIso: row.decided_at ? String(row.decided_at) : null,
        decisionNoteBn: row.decision_note_bn ? String(row.decision_note_bn) : null,
        appliedScheduleId: row.applied_schedule_id ? String(row.applied_schedule_id) : null,
      };
    });

    const filtered = allWaivers.filter((w) => {
      if (filters.classNameBn && filters.classNameBn !== 'all' && w.classNameBn !== filters.classNameBn) {
        return false;
      }
      if (filters.status && filters.status !== 'all' && w.approvalStatus !== filters.status) {
        return false;
      }
      return true;
    });

    const classMap = new Map<string, WaiverClassReportItem>();
    let totalApprovedCount = 0;
    let totalPendingCount = 0;
    let totalRejectedCount = 0;
    let fullWaiverApprovedCount = 0;
    let partialWaiverApprovedCount = 0;
    let totalMonthlyWaivedPaisa = 0;

    for (const w of allWaivers) {
      if (w.approvalStatus === 'pending') totalPendingCount += 1;
      else if (w.approvalStatus === 'rejected') totalRejectedCount += 1;
      else {
        totalApprovedCount += 1;
        totalMonthlyWaivedPaisa += w.waiverPaisa;
        if (w.waiverType === 'full') fullWaiverApprovedCount += 1;
        else partialWaiverApprovedCount += 1;

        const prev = classMap.get(w.classNameBn) ?? {
          classNameBn: w.classNameBn,
          approvedCount: 0,
          fullWaiverCount: 0,
          partialWaiverCount: 0,
          totalWaivedPaisa: 0,
        };
        classMap.set(w.classNameBn, {
          classNameBn: w.classNameBn,
          approvedCount: prev.approvedCount + 1,
          fullWaiverCount: prev.fullWaiverCount + (w.waiverType === 'full' ? 1 : 0),
          partialWaiverCount: prev.partialWaiverCount + (w.waiverType === 'partial' ? 1 : 0),
          totalWaivedPaisa: prev.totalWaivedPaisa + w.waiverPaisa,
        });
      }
    }

    return {
      totalApprovedCount,
      totalPendingCount,
      totalRejectedCount,
      fullWaiverApprovedCount,
      partialWaiverApprovedCount,
      totalMonthlyWaivedPaisa,
      byClass: Array.from(classMap.values()),
      waivers: filtered,
    };
  }

  const params = new URLSearchParams();
  if (filters.classNameBn && filters.classNameBn !== 'all') {
    params.set('className', filters.classNameBn);
  }
  if (filters.status && filters.status !== 'all') {
    params.set('status', filters.status);
  }

  const response = await fetch(`/api/waivers/report?${params.toString()}`, {
    headers: buildAuthHeaders(profile),
  });
  return parseJsonResponse<WaiverReportResponse>(response);
}

export async function submitWaiverRequest(
  profile: UserProfile | null,
  input: CreateWaiverRequestInput
): Promise<FeeWaiverRecord> {
  assertPermission(profile?.role, 'payments:collect');

  if (supabase) {
    const { data, error } = await supabase.rpc('request_fee_waiver_tx', {
      p_student_id: input.studentId,
      p_waiver_type: input.waiverType,
      p_waiver_paisa: input.waiverPaisa,
      p_effective_billing_month: input.effectiveBillingMonth,
      p_reason_bn: input.reasonBn,
      p_approve_immediately: Boolean(input.approveImmediately),
    });
    if (error || !data) {
      throw new Error(error?.message ?? 'ফি ছাড়ের আবেদন সংরক্ষণ করা যায়নি।');
    }
    return {
      id: String(data.id),
      studentId: String(data.student_id),
      studentCode: '',
      fullNameBn: '',
      classNameBn: String(data.class_name_snapshot_bn ?? ''),
      waiverType: data.waiver_type === 'full' ? 'full' : 'partial',
      baseFeePaisa: Number(data.base_fee_paisa ?? 0),
      waiverPaisa: Number(data.waiver_paisa ?? 0),
      netAfterWaiverPaisa: Number(data.net_after_waiver_paisa ?? 0),
      effectiveBillingMonth: String(data.effective_billing_month),
      reasonBn: String(data.reason_bn ?? ''),
      approvalStatus: data.approval_status,
      requestedByNameBn: profile?.fullNameBn ?? 'স্টাফ',
      requestedAtIso: String(data.requested_at),
      decidedByNameBn: data.decided_at ? profile?.fullNameBn ?? 'অ্যাডমিন' : null,
      decidedAtIso: data.decided_at ? String(data.decided_at) : null,
      decisionNoteBn: data.decision_note_bn ? String(data.decision_note_bn) : null,
      appliedScheduleId: data.applied_schedule_id ? String(data.applied_schedule_id) : null,
    };
  }

  const response = await fetch('/api/waivers/request', {
    method: 'POST',
    headers: buildAuthHeaders(profile),
    body: JSON.stringify(input),
  });
  return parseJsonResponse<FeeWaiverRecord>(response);
}

export async function decideFeeWaiver(
  profile: UserProfile | null,
  input: DecideWaiverInput
): Promise<FeeWaiverRecord> {
  assertPermission(profile?.role, 'waivers_refunds:approve');

  if (supabase) {
    const { data, error } = await supabase.rpc('decide_fee_waiver_tx', {
      p_waiver_id: input.waiverId,
      p_decision: input.decision,
      p_decision_note_bn: input.decisionNoteBn,
    });
    if (error || !data) {
      throw new Error(error?.message ?? 'ফি ছাড় সিদ্ধান্ত সংরক্ষণ করা যায়নি।');
    }
    return {
      id: String(data.id),
      studentId: String(data.student_id),
      studentCode: '',
      fullNameBn: '',
      classNameBn: String(data.class_name_snapshot_bn ?? ''),
      waiverType: data.waiver_type === 'full' ? 'full' : 'partial',
      baseFeePaisa: Number(data.base_fee_paisa ?? 0),
      waiverPaisa: Number(data.waiver_paisa ?? 0),
      netAfterWaiverPaisa: Number(data.net_after_waiver_paisa ?? 0),
      effectiveBillingMonth: String(data.effective_billing_month),
      reasonBn: String(data.reason_bn ?? ''),
      approvalStatus: data.approval_status,
      requestedByNameBn: 'স্টাফ',
      requestedAtIso: String(data.requested_at),
      decidedByNameBn: profile?.fullNameBn ?? 'অ্যাডমিন',
      decidedAtIso: String(data.decided_at ?? new Date().toISOString()),
      decisionNoteBn: data.decision_note_bn ? String(data.decision_note_bn) : null,
      appliedScheduleId: data.applied_schedule_id ? String(data.applied_schedule_id) : null,
    };
  }

  const response = await fetch(`/api/waivers/${encodeURIComponent(input.waiverId)}/decision`, {
    method: 'POST',
    headers: buildAuthHeaders(profile),
    body: JSON.stringify({
      decision: input.decision,
      decisionNoteBn: input.decisionNoteBn,
    }),
  });
  return parseJsonResponse<FeeWaiverRecord>(response);
}
