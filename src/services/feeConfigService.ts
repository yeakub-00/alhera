import { assertPermission } from '../auth/permissions';
import { supabase } from '../lib/supabase';
import type {
  ClassFeeDefaultRecord,
  FeeConfigDashboardResponse,
  SetClassDefaultFeeInput,
  SetStudentFeeScheduleInput,
  StudentFeeConfig,
  StudentFeeHistoryResponse,
  StudentFeeScheduleRecord,
  UserProfile,
} from '../types';
import { buildApiAuthHeaders } from './apiHeaders';

function buildAuthHeaders(profile: UserProfile | null): HeadersInit {
  return buildApiAuthHeaders(profile);
}

async function parseJsonResponse<T>(response: Response): Promise<T> {
  const payload = (await response.json().catch(() => ({}))) as { error?: string } & T;
  if (!response.ok) {
    throw new Error(payload.error ?? 'সার্ভার থেকে তথ্য প্রক্রিয়াকরণে সমস্যা হয়েছে।');
  }
  return payload;
}

export async function syncStudentsToFeeBackend(
  profile: UserProfile | null,
  students: readonly StudentFeeConfig[]
): Promise<void> {
  if (!profile || supabase) return;

  await fetch('/api/fees/sync-students', {
    method: 'POST',
    headers: buildAuthHeaders(profile),
    body: JSON.stringify({
      students: students.map((s) => ({
        id: s.id,
        studentCode: s.studentCode,
        fullNameBn: s.fullNameBn,
        fatherNameBn: s.fatherNameBn,
        guardianPhone: s.guardianPhone,
        classNameBn: s.classNameBn,
        isActive: s.isActive,
        isArchived: s.isArchived,
        customMonthlyFeePaisa: s.customMonthlyFeePaisa,
      })),
    }),
  });
}

export async function fetchFeeConfigOverview(
  profile: UserProfile | null,
  referenceMonth: string
): Promise<FeeConfigDashboardResponse> {
  assertPermission(profile?.role, 'students:view');

  const response = await fetch(
    `/api/fees/overview?month=${encodeURIComponent(referenceMonth)}`,
    { headers: buildAuthHeaders(profile) }
  );
  return parseJsonResponse<FeeConfigDashboardResponse>(response);
}

export async function fetchStudentFeeHistory(
  profile: UserProfile | null,
  studentId: string,
  referenceMonth: string
): Promise<StudentFeeHistoryResponse> {
  assertPermission(profile?.role, 'students:view');

  const response = await fetch(
    `/api/fees/students/${encodeURIComponent(studentId)}/history?month=${encodeURIComponent(
      referenceMonth
    )}`,
    { headers: buildAuthHeaders(profile) }
  );
  return parseJsonResponse<StudentFeeHistoryResponse>(response);
}

export async function previewStudentFeeCalculation(
  profile: UserProfile | null,
  input: SetStudentFeeScheduleInput
): Promise<{
  classDefaultFeePaisa: number;
  baseFeePaisa: number;
  waiverType: 'none' | 'partial' | 'full';
  waiverPaisa: number;
  netPayablePaisa: number;
}> {
  assertPermission(profile?.role, 'fees:manage');

  const response = await fetch('/api/fees/preview-calculation', {
    method: 'POST',
    headers: buildAuthHeaders(profile),
    body: JSON.stringify(input),
  });
  return parseJsonResponse(response);
}

export async function saveClassDefaultFee(
  profile: UserProfile | null,
  input: SetClassDefaultFeeInput
): Promise<ClassFeeDefaultRecord> {
  assertPermission(profile?.role, 'fees:manage');

  if (supabase) {
    const { data, error } = await supabase.rpc('set_class_default_fee_tx', {
      p_class_name_bn: input.classNameBn,
      p_default_monthly_fee_paisa: input.defaultMonthlyFeePaisa,
      p_effective_from_month: input.effectiveFromMonth,
      p_note_bn: input.noteBn,
    });
    if (error || !data) {
      throw new Error(error?.message ?? 'শ্রেণির ডিফল্ট ফি সংরক্ষণ করা যায়নি।');
    }
    return {
      id: data.id,
      classNameBn: data.class_name_bn,
      defaultMonthlyFeePaisa: Number(data.default_monthly_fee_paisa),
      effectiveFromMonth: data.effective_from_month,
      noteBn: data.note_bn,
      createdByNameBn: profile?.fullNameBn ?? 'অ্যাডমিন',
      createdAtIso: data.created_at,
    };
  }

  const response = await fetch('/api/fees/class-defaults', {
    method: 'POST',
    headers: buildAuthHeaders(profile),
    body: JSON.stringify(input),
  });
  return parseJsonResponse<ClassFeeDefaultRecord>(response);
}

export async function saveStudentFeeSchedule(
  profile: UserProfile | null,
  input: SetStudentFeeScheduleInput
): Promise<StudentFeeScheduleRecord> {
  assertPermission(profile?.role, 'fees:manage');

  if (supabase) {
    const { data, error } = await supabase.rpc('set_student_fee_schedule_tx', {
      p_student_id: input.studentId,
      p_fee_mode: input.feeMode,
      p_custom_fee_paisa: input.customFeePaisa,
      p_waiver_type: input.waiverType,
      p_waiver_paisa: input.waiverPaisa,
      p_effective_from_month: input.effectiveFromMonth,
      p_reason_bn: input.reasonBn,
    });
    if (error || !data) {
      throw new Error(error?.message ?? 'শিক্ষার্থীর ফি সংরক্ষণ করা যায়নি।');
    }
    return {
      id: data.id,
      studentId: data.student_id,
      feeMode: data.fee_mode,
      baseFeePaisa: Number(data.base_fee_paisa),
      waiverType: data.waiver_type,
      waiverPaisa: Number(data.waiver_paisa),
      effectiveNetFeePaisa: Number(data.effective_net_fee_paisa),
      effectiveFromMonth: data.effective_from_month,
      reasonBn: data.reason_bn,
      createdByNameBn: profile?.fullNameBn ?? 'অ্যাডমিন',
      createdAtIso: data.created_at,
    };
  }

  const response = await fetch('/api/fees/student-schedules', {
    method: 'POST',
    headers: buildAuthHeaders(profile),
    body: JSON.stringify(input),
  });
  return parseJsonResponse<StudentFeeScheduleRecord>(response);
}
