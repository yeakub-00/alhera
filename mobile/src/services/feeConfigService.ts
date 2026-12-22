import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type {
  ClassFeeDefaultRow,
  FeeAssignmentMode,
  ImmutableInvoiceRow,
  ResolvedStudentFeeMobile,
  StudentFeeScheduleRow,
  WaiverType,
} from '@/types/fees';

export async function fetchClassFeeDefaults(): Promise<ClassFeeDefaultRow[]> {
  if (!isSupabaseConfigured) return [];
  const { data, error } = await supabase
    .from('class_fee_defaults')
    .select('id, class_name_bn, default_monthly_fee_paisa, effective_from_month, notes_bn, created_at')
    .order('effective_from_month', { ascending: false })
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(error.message);
  }
  return (data ?? []) as ClassFeeDefaultRow[];
}

export async function fetchResolvedStudentFees(
  referenceMonth: string
): Promise<ResolvedStudentFeeMobile[]> {
  if (!isSupabaseConfigured) return [];

  const { data: students, error } = await supabase
    .from('students')
    .select('id, student_code, full_name_bn, class_name_bn')
    .eq('is_archived', false)
    .order('student_code', { ascending: true });

  if (error) {
    throw new Error(error.message);
  }

  const studentRows = (students ?? []) as Array<{
    id: string;
    student_code: string;
    full_name_bn: string;
    class_name_bn: string;
  }>;

  // All fee calculations execute on PostgreSQL backend via resolve_student_monthly_fee RPC
  const resolved = await Promise.all(
    studentRows.map(async (student) => {
      const { data: rpcRows, error: rpcError } = await supabase.rpc(
        'resolve_student_monthly_fee',
        {
          p_student_id: student.id,
          p_billing_month: referenceMonth,
        }
      );
      if (rpcError) {
        throw new Error(rpcError.message);
      }
      const row = Array.isArray(rpcRows) ? rpcRows[0] : rpcRows;
      return {
        studentId: student.id,
        studentCode: student.student_code,
        fullNameBn: student.full_name_bn,
        classNameBn: student.class_name_bn,
        feeMode: (row?.fee_mode ?? 'class_default') as FeeAssignmentMode,
        classDefaultFeePaisa: Number(row?.class_default_fee_paisa ?? 0),
        baseFeePaisa: Number(row?.base_fee_paisa ?? 0),
        waiverType: (row?.waiver_type ?? 'none') as WaiverType,
        waiverPaisa: Number(row?.waiver_paisa ?? 0),
        netPayablePaisa: Number(row?.net_payable_paisa ?? 0),
        effectiveFromMonth: String(row?.effective_from_month ?? referenceMonth),
        reasonBn: String(row?.reason_bn ?? ''),
      };
    })
  );

  return resolved;
}

export async function fetchStudentFeeHistoryMobile(studentId: string, referenceMonth: string) {
  if (!isSupabaseConfigured) {
    throw new Error('সুপাবেজ সংযোগ কনফিগার করা নেই (.env ফাইল যাচাই করুন)।');
  }

  const [studentRes, resolvedRes, schedulesRes, invoicesRes] = await Promise.all([
    supabase
      .from('students')
      .select('id, student_code, full_name_bn, father_name_bn, class_name_bn')
      .eq('id', studentId)
      .single(),
    supabase.rpc('resolve_student_monthly_fee', {
      p_student_id: studentId,
      p_billing_month: referenceMonth,
    }),
    supabase
      .from('student_fee_schedules')
      .select(
        'id, student_id, fee_mode, base_fee_paisa, waiver_type, waiver_paisa, effective_net_fee_paisa, effective_from_month, reason_bn, created_at'
      )
      .eq('student_id', studentId)
      .order('effective_from_month', { ascending: false })
      .order('created_at', { ascending: false }),
    supabase
      .from('monthly_invoices')
      .select(
        'id, billing_month, gross_fee_paisa, waiver_paisa, net_payable_paisa, paid_paisa, status, fee_schedule_id'
      )
      .eq('student_id', studentId)
      .order('billing_month', { ascending: false }),
  ]);

  if (studentRes.error || !studentRes.data) {
    throw new Error(studentRes.error?.message ?? 'শিক্ষার্থী পাওয়া যায়নি।');
  }
  if (resolvedRes.error) throw new Error(resolvedRes.error.message);
  if (schedulesRes.error) throw new Error(schedulesRes.error.message);
  if (invoicesRes.error) throw new Error(invoicesRes.error.message);

  const currentRow = Array.isArray(resolvedRes.data) ? resolvedRes.data[0] : resolvedRes.data;

  return {
    student: studentRes.data as {
      id: string;
      student_code: string;
      full_name_bn: string;
      father_name_bn: string;
      class_name_bn: string;
    },
    currentFee: {
      feeMode: (currentRow?.fee_mode ?? 'class_default') as FeeAssignmentMode,
      classDefaultFeePaisa: Number(currentRow?.class_default_fee_paisa ?? 0),
      baseFeePaisa: Number(currentRow?.base_fee_paisa ?? 0),
      waiverType: (currentRow?.waiver_type ?? 'none') as WaiverType,
      waiverPaisa: Number(currentRow?.waiver_paisa ?? 0),
      netPayablePaisa: Number(currentRow?.net_payable_paisa ?? 0),
      effectiveFromMonth: String(currentRow?.effective_from_month ?? referenceMonth),
    },
    schedules: (schedulesRes.data ?? []) as StudentFeeScheduleRow[],
    invoices: (invoicesRes.data ?? []) as ImmutableInvoiceRow[],
  };
}

export async function setClassDefaultFeeMobile(input: {
  classNameBn: string;
  defaultMonthlyFeePaisa: number;
  effectiveFromMonth: string;
  notesBn: string;
}): Promise<void> {
  const { error } = await supabase.rpc('set_class_default_fee_tx', {
    p_class_name_bn: input.classNameBn,
    p_default_monthly_fee_paisa: input.defaultMonthlyFeePaisa,
    p_effective_from_month: input.effectiveFromMonth,
    p_notes_bn: input.notesBn,
  });
  if (error) {
    throw new Error(error.message);
  }
}

export async function setStudentFeeScheduleMobile(input: {
  studentId: string;
  feeMode: FeeAssignmentMode;
  customFeePaisa: number;
  waiverType: WaiverType;
  waiverPaisa: number;
  effectiveFromMonth: string;
  reasonBn: string;
}): Promise<void> {
  const { error } = await supabase.rpc('set_student_fee_schedule_tx', {
    p_student_id: input.studentId,
    p_fee_mode: input.feeMode,
    p_custom_fee_paisa: input.customFeePaisa,
    p_waiver_type: input.waiverType,
    p_waiver_paisa: input.waiverPaisa,
    p_effective_from_month: input.effectiveFromMonth,
    p_reason_bn: input.reasonBn,
  });
  if (error) {
    throw new Error(error.message);
  }
}
