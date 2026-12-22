import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type {
  MobileCollectedReceipt,
  MobileOutstandingInvoice,
  MobilePaymentMethod,
  MobileStudentDueAccount,
} from '@/types/payments';

export async function searchStudentAccountsMobile(
  query: string
): Promise<MobileStudentDueAccount[]> {
  if (!isSupabaseConfigured) return [];

  const [studentsRes, invoicesRes] = await Promise.all([
    supabase
      .from('students')
      .select('id, student_code, full_name_bn, class_name_bn')
      .eq('is_archived', false)
      .order('student_code', { ascending: true }),
    supabase
      .from('monthly_invoices')
      .select('student_id, net_payable_paisa, total_paid_paisa')
      .in('status', ['unpaid', 'partial']),
  ]);

  if (studentsRes.error) throw new Error(studentsRes.error.message);

  const dueMap = new Map<string, { count: number; total: number }>();
  for (const row of (invoicesRes.data ?? []) as Array<{
    student_id: string;
    net_payable_paisa: number;
    total_paid_paisa: number;
  }>) {
    const due = Math.max(0, Number(row.net_payable_paisa) - Number(row.total_paid_paisa));
    if (due <= 0) continue;
    const prev = dueMap.get(row.student_id) ?? { count: 0, total: 0 };
    dueMap.set(row.student_id, { count: prev.count + 1, total: prev.total + due });
  }

  const q = query.trim().toLowerCase();
  return ((studentsRes.data ?? []) as Array<{
    id: string;
    student_code: string;
    full_name_bn: string;
    class_name_bn: string;
  }>)
    .map((s) => {
      const due = dueMap.get(s.id) ?? { count: 0, total: 0 };
      return {
        studentId: s.id,
        studentCode: s.student_code,
        fullNameBn: s.full_name_bn,
        classNameBn: s.class_name_bn,
        outstandingCount: due.count,
        totalOutstandingPaisa: due.total,
      };
    })
    .filter(
      (st) =>
        !q ||
        st.fullNameBn.toLowerCase().includes(q) ||
        st.studentCode.toLowerCase().includes(q) ||
        st.classNameBn.toLowerCase().includes(q)
    );
}

export async function fetchOutstandingInvoicesMobile(
  studentId: string
): Promise<MobileOutstandingInvoice[]> {
  if (!isSupabaseConfigured) return [];

  const { data, error } = await supabase
    .from('monthly_invoices')
    .select('id, billing_month, invoice_month, net_payable_paisa, total_paid_paisa, status')
    .eq('student_id', studentId)
    .in('status', ['unpaid', 'partial'])
    .order('billing_month', { ascending: true });

  if (error) throw new Error(error.message);

  return ((data ?? []) as Array<Record<string, unknown>>)
    .map((row) => {
      const net = Number(row.net_payable_paisa ?? 0);
      const paid = Number(row.total_paid_paisa ?? 0);
      return {
        id: String(row.id),
        billingMonth: String(row.billing_month),
        invoiceMonth: String(row.invoice_month),
        netPayablePaisa: net,
        totalPaidPaisa: paid,
        remainingDuePaisa: Math.max(0, net - paid),
        status: String(row.status) as 'unpaid' | 'partial' | 'paid',
      };
    })
    .filter((inv) => inv.remainingDuePaisa > 0);
}

export async function collectStudentFeeMobile(input: {
  studentId: string;
  invoiceIds: readonly string[];
  amountPaisa: number;
  paymentMethod: MobilePaymentMethod;
  transactionRef: string | null;
  noteBn: string | null;
  idempotencyKey: string;
  allowExcessAsCredit: boolean;
}): Promise<MobileCollectedReceipt> {
  if (!isSupabaseConfigured) {
    throw new Error('সুপাবেজ সংযোগ কনফিগার করা নেই (.env ফাইল যাচাই করুন)।');
  }

  const { data, error } = await supabase.rpc('collect_student_fee_tx', {
    p_student_id: input.studentId,
    p_invoice_ids: input.invoiceIds,
    p_amount_paisa: input.amountPaisa,
    p_payment_method: input.paymentMethod,
    p_transaction_ref: input.transactionRef,
    p_note_bn: input.noteBn,
    p_idempotency_key: input.idempotencyKey,
    p_allow_excess_as_credit: input.allowExcessAsCredit,
  });

  if (error || !data) {
    throw new Error(error?.message ?? 'ফি গ্রহণ সম্পন্ন করা যায়নি।');
  }

  const res = data as Record<string, unknown>;
  return {
    paymentId: String(res.paymentId),
    receiptNumber: String(res.receiptNumber),
    amountPaisa: Number(res.amountPaisa ?? input.amountPaisa),
    allocatedTotalPaisa: Number(res.allocatedTotalPaisa ?? input.amountPaisa),
    creditAddedPaisa: Number(res.creditAddedPaisa ?? 0),
    paymentMethod: input.paymentMethod,
    transactionRef: input.transactionRef,
    duplicateReplayed: Boolean(res.duplicateReplayed),
    recordedAtIso: String(res.recordedAtIso ?? new Date().toISOString()),
  };
}
