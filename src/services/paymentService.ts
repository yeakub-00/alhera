import { assertPermission } from '../auth/permissions';
import { AL_HERA_MADRASA_INFO, deriveRollNumberFromCode } from '../constants/feeParticulars';
import { supabase } from '../lib/supabase';
import type {
  AllocationPreviewInput,
  AllocationPreviewResponse,
  ClassCollectionOverviewResponse,
  ClassFeeCollectionSummary,
  CollectedPaymentReceipt,
  CollectStudentPaymentInput,
  StudentFeeAccountResponse,
  StudentFeeAccountSummary,
  UserProfile,
} from '../types';
import { MADRASA_CLASSES } from '../validation/studentSchema';
import { buildApiAuthHeaders } from './apiHeaders';

function buildAuthHeaders(profile: UserProfile | null): HeadersInit {
  return buildApiAuthHeaders(profile);
}

async function parseJsonResponse<T>(response: Response): Promise<T> {
  const payload = (await response.json().catch(() => ({}))) as { error?: string } & T;
  if (!response.ok) {
    throw new Error(payload.error ?? 'সার্ভার থেকে পেমেন্ট প্রক্রিয়াকরণে সমস্যা হয়েছে।');
  }
  return payload;
}

export async function fetchClassCollectionSummary(
  profile: UserProfile | null
): Promise<ClassCollectionOverviewResponse> {
  assertPermission(profile?.role, 'students:view');

  if (supabase) {
    const [studentsRes, invoicesRes] = await Promise.all([
      supabase
        .from('students')
        .select('id, class_name_bn, is_active')
        .eq('is_archived', false),
      supabase
        .from('monthly_invoices')
        .select('student_id, net_payable_paisa, total_paid_paisa')
        .in('status', ['unpaid', 'partial']),
    ]);

    if (studentsRes.error) throw new Error(studentsRes.error.message);

    const dueMap = new Map<string, { count: number; duePaisa: number }>();
    for (const inv of (invoicesRes.data ?? []) as Array<{
      student_id: string;
      net_payable_paisa: number;
      total_paid_paisa: number;
    }>) {
      const due = Math.max(0, Number(inv.net_payable_paisa) - Number(inv.total_paid_paisa));
      if (due <= 0) continue;
      const prev = dueMap.get(inv.student_id) ?? { count: 0, duePaisa: 0 };
      dueMap.set(inv.student_id, { count: prev.count + 1, duePaisa: prev.duePaisa + due });
    }

    const students = (studentsRes.data ?? []) as Array<{
      id: string;
      class_name_bn: string;
      is_active: boolean;
    }>;

    const orderedClasses: string[] = [...MADRASA_CLASSES];
    const seen = new Set<string>(orderedClasses);
    for (const st of students) {
      if (st.class_name_bn && !seen.has(st.class_name_bn)) {
        seen.add(st.class_name_bn);
        orderedClasses.push(st.class_name_bn);
      }
    }

    const bucketMap = new Map<
      string,
      {
        totalStudentCount: number;
        activeStudentCount: number;
        dueStudentCount: number;
        unpaidInvoiceCount: number;
        totalOutstandingPaisa: number;
      }
    >();
    for (const cls of orderedClasses) {
      bucketMap.set(cls, {
        totalStudentCount: 0,
        activeStudentCount: 0,
        dueStudentCount: 0,
        unpaidInvoiceCount: 0,
        totalOutstandingPaisa: 0,
      });
    }

    let totalDueStudentsCount = 0;
    let totalOutstandingPaisa = 0;

    for (const st of students) {
      const due = dueMap.get(st.id) ?? { count: 0, duePaisa: 0 };
      const bucket = bucketMap.get(st.class_name_bn) ?? {
        totalStudentCount: 0,
        activeStudentCount: 0,
        dueStudentCount: 0,
        unpaidInvoiceCount: 0,
        totalOutstandingPaisa: 0,
      };
      bucket.totalStudentCount += 1;
      if (st.is_active) bucket.activeStudentCount += 1;
      if (due.duePaisa > 0) {
        bucket.dueStudentCount += 1;
        bucket.unpaidInvoiceCount += due.count;
        bucket.totalOutstandingPaisa += due.duePaisa;
        totalDueStudentsCount += 1;
        totalOutstandingPaisa += due.duePaisa;
      }
      bucketMap.set(st.class_name_bn, bucket);
    }

    const classes: ClassFeeCollectionSummary[] = orderedClasses.map((classNameBn) => ({
      classNameBn,
      ...bucketMap.get(classNameBn)!,
    }));

    return {
      classes,
      totals: {
        totalClassesCount: classes.length,
        classesWithDuesCount: classes.filter((c) => c.totalOutstandingPaisa > 0).length,
        totalStudentsCount: students.length,
        totalDueStudentsCount,
        totalOutstandingPaisa,
      },
    };
  }

  const response = await fetch('/api/payments/class-summary', {
    headers: buildAuthHeaders(profile),
  });
  return parseJsonResponse<ClassCollectionOverviewResponse>(response);
}

export async function searchStudentFeeAccounts(
  profile: UserProfile | null,
  query: string,
  classNameBn?: string
): Promise<readonly StudentFeeAccountSummary[]> {
  assertPermission(profile?.role, 'students:view');

  const cls = (classNameBn ?? '').trim();

  if (supabase) {
    let studentQuery = supabase
      .from('students')
      .select('id, student_code, full_name_bn, father_name_bn, class_name_bn, is_active')
      .eq('is_archived', false)
      .order('student_code', { ascending: true });

    if (cls) {
      studentQuery = studentQuery.eq('class_name_bn', cls);
    }

    const [studentsRes, invoicesRes, creditsRes] = await Promise.all([
      studentQuery,
      supabase
        .from('monthly_invoices')
        .select('student_id, net_payable_paisa, total_paid_paisa')
        .in('status', ['unpaid', 'partial']),
      supabase.from('student_credits').select('student_id, credit_paisa'),
    ]);

    if (studentsRes.error) throw new Error(studentsRes.error.message);

    const dueMap = new Map<string, { count: number; duePaisa: number }>();
    for (const inv of (invoicesRes.data ?? []) as Array<{
      student_id: string;
      net_payable_paisa: number;
      total_paid_paisa: number;
    }>) {
      const due = Math.max(0, Number(inv.net_payable_paisa) - Number(inv.total_paid_paisa));
      if (due <= 0) continue;
      const prev = dueMap.get(inv.student_id) ?? { count: 0, duePaisa: 0 };
      dueMap.set(inv.student_id, { count: prev.count + 1, duePaisa: prev.duePaisa + due });
    }

    const creditMap = new Map<string, number>();
    for (const cr of (creditsRes.data ?? []) as Array<{
      student_id: string;
      credit_paisa: number;
    }>) {
      creditMap.set(cr.student_id, (creditMap.get(cr.student_id) ?? 0) + Number(cr.credit_paisa));
    }

    const q = query.trim().toLowerCase();
    const list: StudentFeeAccountSummary[] = (
      (studentsRes.data ?? []) as Array<{
        id: string;
        student_code: string;
        full_name_bn: string;
        father_name_bn: string | null;
        class_name_bn: string;
        is_active: boolean;
      }>
    )
      .map((s) => {
        const due = dueMap.get(s.id) ?? { count: 0, duePaisa: 0 };
        return {
          studentId: s.id,
          studentCode: s.student_code,
          rollNo: deriveRollNumberFromCode(s.student_code),
          fullNameBn: s.full_name_bn,
          fatherNameBn: s.father_name_bn ?? '',
          classNameBn: s.class_name_bn,
          isActive: Boolean(s.is_active),
          outstandingInvoiceCount: due.count,
          totalOutstandingPaisa: due.duePaisa,
          creditBalancePaisa: creditMap.get(s.id) ?? 0,
        };
      })
      .filter(
        (item) =>
          !q ||
          item.fullNameBn.toLowerCase().includes(q) ||
          item.studentCode.toLowerCase().includes(q) ||
          item.classNameBn.toLowerCase().includes(q) ||
          item.fatherNameBn.toLowerCase().includes(q)
      );

    return list.sort((a, b) => {
      if (a.totalOutstandingPaisa > 0 && b.totalOutstandingPaisa === 0) return -1;
      if (a.totalOutstandingPaisa === 0 && b.totalOutstandingPaisa > 0) return 1;
      if (a.isActive !== false && b.isActive === false) return -1;
      if (a.isActive === false && b.isActive !== false) return 1;
      return a.studentCode.localeCompare(b.studentCode);
    });
  }

  const params = new URLSearchParams();
  if (query.trim()) params.set('q', query.trim());
  if (cls) params.set('className', cls);

  const response = await fetch(`/api/payments/accounts?${params.toString()}`, {
    headers: buildAuthHeaders(profile),
  });
  const data = await parseJsonResponse<{ accounts: StudentFeeAccountSummary[] }>(response);
  return data.accounts;
}

export async function fetchStudentFeeAccount(
  profile: UserProfile | null,
  studentId: string
): Promise<StudentFeeAccountResponse> {
  assertPermission(profile?.role, 'students:view');

  if (supabase) {
    const [studentRes, invRes, payRes, crRes] = await Promise.all([
      supabase
        .from('students')
        .select('id, student_code, full_name_bn, father_name_bn, class_name_bn')
        .eq('id', studentId)
        .single(),
      supabase
        .from('monthly_invoices')
        .select(
          'id, billing_month, invoice_month, gross_fee_paisa, waiver_paisa, net_payable_paisa, total_paid_paisa, status'
        )
        .eq('student_id', studentId)
        .order('billing_month', { ascending: true }),
      supabase
        .from('payments')
        .select(
          'id, receipt_number, student_id, amount_paisa, allocated_total_paisa, unallocated_credit_paisa, payment_method, transaction_ref, note_bn, recorded_at, idempotency_key'
        )
        .eq('student_id', studentId)
        .order('recorded_at', { ascending: false })
        .limit(15),
      supabase
        .from('student_credits')
        .select('id, student_id, payment_id, credit_paisa, note_bn, created_at')
        .eq('student_id', studentId)
        .order('created_at', { ascending: false }),
    ]);

    if (studentRes.error || !studentRes.data) {
      throw new Error(studentRes.error?.message ?? 'শিক্ষার্থী পাওয়া যায়নি।');
    }

    const invoices = (invRes.data ?? []).map((row: Record<string, unknown>) => {
      const net = Number(row.net_payable_paisa ?? 0);
      const paid = Number(row.total_paid_paisa ?? 0);
      return {
        id: String(row.id),
        billingMonth: String(row.billing_month),
        invoiceMonth: String(row.invoice_month),
        grossFeePaisa: Number(row.gross_fee_paisa ?? 0),
        waiverPaisa: Number(row.waiver_paisa ?? 0),
        netPayablePaisa: net,
        totalPaidPaisa: paid,
        remainingDuePaisa: Math.max(0, net - paid),
        status: row.status as 'paid' | 'partial' | 'unpaid',
      };
    });

    const outstandingInvoices = invoices.filter((i) => i.remainingDuePaisa > 0);
    const settledInvoices = invoices.filter((i) => i.remainingDuePaisa === 0).reverse();
    const creditHistory = (crRes.data ?? []).map((c: Record<string, unknown>) => ({
      id: String(c.id),
      studentId: String(c.student_id),
      paymentId: String(c.payment_id),
      creditPaisa: Number(c.credit_paisa ?? 0),
      noteBn: c.note_bn ? String(c.note_bn) : null,
      createdAtIso: String(c.created_at),
    }));

    const student = studentRes.data as {
      id: string;
      student_code: string;
      full_name_bn: string;
      father_name_bn: string | null;
      class_name_bn: string;
    };

    const recentReceipts: CollectedPaymentReceipt[] = (payRes.data ?? []).map(
      (p: Record<string, unknown>) => ({
        id: String(p.id),
        receiptNumber: String(p.receipt_number),
        studentId: student.id,
        studentCode: student.student_code,
        fullNameBn: student.full_name_bn,
        fatherNameBn: student.father_name_bn ?? '',
        classNameBn: student.class_name_bn,
        amountPaisa: Number(p.amount_paisa ?? 0),
        allocatedTotalPaisa: Number(p.allocated_total_paisa ?? p.amount_paisa ?? 0),
        creditAddedPaisa: Number(p.unallocated_credit_paisa ?? 0),
        paymentMethod: p.payment_method as CollectedPaymentReceipt['paymentMethod'],
        transactionRef: p.transaction_ref ? String(p.transaction_ref) : null,
        noteBn: p.note_bn ? String(p.note_bn) : null,
        recordedByNameBn: profile?.fullNameBn ?? 'হিসাবরক্ষক',
        recordedAtIso: String(p.recorded_at),
        idempotencyKey: String(p.idempotency_key),
        allocations: [],
      })
    );

    return {
      student: {
        studentId: student.id,
        studentCode: student.student_code,
        fullNameBn: student.full_name_bn,
        fatherNameBn: student.father_name_bn ?? '',
        classNameBn: student.class_name_bn,
        outstandingInvoiceCount: outstandingInvoices.length,
        totalOutstandingPaisa: outstandingInvoices.reduce(
          (sum, i) => sum + i.remainingDuePaisa,
          0
        ),
        creditBalancePaisa: creditHistory.reduce((sum, c) => sum + c.creditPaisa, 0),
      },
      outstandingInvoices,
      settledInvoices,
      recentReceipts,
      creditHistory,
    };
  }

  const response = await fetch(`/api/payments/accounts/${encodeURIComponent(studentId)}`, {
    headers: buildAuthHeaders(profile),
  });
  return parseJsonResponse<StudentFeeAccountResponse>(response);
}

export async function previewPaymentAllocation(
  profile: UserProfile | null,
  input: AllocationPreviewInput
): Promise<AllocationPreviewResponse> {
  assertPermission(profile?.role, 'payments:collect');

  const response = await fetch('/api/payments/preview-allocation', {
    method: 'POST',
    headers: buildAuthHeaders(profile),
    body: JSON.stringify(input),
  });
  return parseJsonResponse<AllocationPreviewResponse>(response);
}

export async function collectStudentPayment(
  profile: UserProfile | null,
  input: CollectStudentPaymentInput
): Promise<CollectedPaymentReceipt> {
  assertPermission(profile?.role, 'payments:collect');

  if (supabase) {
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
      throw new Error(error?.message ?? 'পেমেন্ট সংরক্ষণ করা যায়নি।');
    }

    const res = data as Record<string, unknown>;
    const allocs = Array.isArray(res.allocations)
      ? (res.allocations as Array<Record<string, unknown>>).map((a, idx) => ({
          id: `alloc-${idx}`,
          paymentId: String(res.paymentId),
          invoiceId: String(a.invoiceId),
          billingMonth: String(a.billingMonth),
          invoiceMonth: String(a.billingMonth).slice(0, 7),
          allocatedPaisa: Number(a.allocatedPaisa ?? 0),
          previousPaidPaisa: Number(a.previousPaidPaisa ?? 0),
          newPaidPaisa: Number(a.newPaidPaisa ?? 0),
          remainingDueAfterPaisa: Number(a.remainingDuePaisa ?? 0),
          newStatus: String(a.newStatus) as 'paid' | 'partial' | 'unpaid',
        }))
      : [];

    const paymentId = String(res.paymentId);

    // Fetch/issue immutable receipt snapshot strictly AFTER payment commit succeeds
    let issuedReceipt: CollectedPaymentReceipt['issuedReceipt'] | undefined;
    let remainingBalanceAfterPaisa: number | undefined;
    const rcptRes = await supabase.rpc('get_or_issue_payment_receipt_tx', {
      p_payment_id: paymentId,
    });
    if (!rcptRes.error && rcptRes.data) {
      const r = rcptRes.data as Record<string, unknown>;
      remainingBalanceAfterPaisa = Number(r.remaining_balance_paisa ?? 0);
      issuedReceipt = {
        id: String(r.id),
        paymentId,
        receiptNumber: String(r.receipt_number ?? res.receiptNumber),
        madrasaNameBn: String(r.madrasa_name_bn ?? AL_HERA_MADRASA_INFO.nameEn),
        madrasaTaglineBn: String(r.madrasa_tagline_bn ?? AL_HERA_MADRASA_INFO.taglineBn),
        madrasaAddressBn: String(r.madrasa_address_bn ?? AL_HERA_MADRASA_INFO.addressBn),
        madrasaPhoneBn: String(r.madrasa_phone_bn ?? AL_HERA_MADRASA_INFO.phoneBn),
        logoVariant: 'crest-emerald',
        footerNoteBn: String(r.footer_note_bn ?? AL_HERA_MADRASA_INFO.footerNoteBn),
        studentId: String(r.student_id ?? res.studentId),
        studentCode: String(r.student_code ?? ''),
        studentNameBn: String(r.student_name_bn ?? ''),
        fatherNameBn: String(r.father_name_bn ?? ''),
        classNameBn: String(r.class_name_bn ?? ''),
        paymentDateIso: String(r.payment_date ?? res.recordedAtIso ?? new Date().toISOString()),
        billingMonths: Array.isArray(r.billing_months)
          ? (r.billing_months as unknown[]).map(String)
          : allocs.map((a) => a.billingMonth),
        allocations: allocs.map((a) => ({
          invoiceId: a.invoiceId,
          billingMonth: a.billingMonth,
          invoiceMonth: a.invoiceMonth,
          allocatedPaisa: a.allocatedPaisa,
          remainingDueAfterPaisa: a.remainingDueAfterPaisa,
          newStatus: a.newStatus,
        })),
        amountReceivedPaisa: Number(r.amount_received_paisa ?? res.amountPaisa ?? input.amountPaisa),
        allocatedTotalPaisa: Number(
          r.allocated_total_paisa ?? res.allocatedTotalPaisa ?? input.amountPaisa
        ),
        creditAddedPaisa: Number(r.credit_added_paisa ?? res.creditAddedPaisa ?? 0),
        paymentMethod: input.paymentMethod,
        transactionRef: input.transactionRef,
        noteBn: input.noteBn,
        remainingBalancePaisa: remainingBalanceAfterPaisa,
        receiverNameBn: String(r.receiver_name_bn ?? profile?.fullNameBn ?? 'হিসাবরক্ষক'),
        issuedAtIso: String(r.issued_at ?? new Date().toISOString()),
        duplicateReplayed: Boolean(res.duplicateReplayed),
      };
    }

    return {
      id: paymentId,
      receiptNumber: String(res.receiptNumber),
      studentId: String(res.studentId),
      studentCode: issuedReceipt?.studentCode ?? '',
      fullNameBn: issuedReceipt?.studentNameBn ?? '',
      fatherNameBn: issuedReceipt?.fatherNameBn ?? '',
      classNameBn: issuedReceipt?.classNameBn ?? '',
      amountPaisa: Number(res.amountPaisa ?? input.amountPaisa),
      allocatedTotalPaisa: Number(res.allocatedTotalPaisa ?? input.amountPaisa),
      creditAddedPaisa: Number(res.creditAddedPaisa ?? 0),
      paymentMethod: input.paymentMethod,
      transactionRef: input.transactionRef,
      noteBn: input.noteBn,
      recordedByNameBn: issuedReceipt?.receiverNameBn ?? profile?.fullNameBn ?? 'হিসাবরক্ষক',
      recordedAtIso: String(res.recordedAtIso ?? new Date().toISOString()),
      idempotencyKey: input.idempotencyKey,
      duplicateReplayed: Boolean(res.duplicateReplayed),
      allocations: allocs,
      remainingBalanceAfterPaisa,
      issuedReceipt,
    };
  }

  const response = await fetch('/api/payments/collect', {
    method: 'POST',
    headers: buildAuthHeaders(profile),
    body: JSON.stringify(input),
  });
  return parseJsonResponse<CollectedPaymentReceipt>(response);
}

export function createPaymentIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `pay-${crypto.randomUUID()}`;
  }
  return `pay-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
