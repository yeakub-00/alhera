import { assertPermission } from '../auth/permissions';
import { AL_HERA_MADRASA_INFO, deriveRollNumberFromCode } from '../constants/feeParticulars';
import { supabase } from '../lib/supabase';
import type {
  CollectedPaymentReceipt,
  IssuedFeeLineItem,
  IssuedReceiptRecord,
  MadrasaProfile,
  ReceiptHistoryResponse,
  UpdateMadrasaProfileInput,
  UserProfile,
} from '../types';
import { buildApiAuthHeaders } from './apiHeaders';

function buildAuthHeaders(profile: UserProfile | null): HeadersInit {
  return buildApiAuthHeaders(profile);
}

async function parseJsonResponse<T>(response: Response): Promise<T> {
  const payload = (await response.json().catch(() => ({}))) as { error?: string } & T;
  if (!response.ok) {
    throw new Error(payload.error ?? 'রসিদ তথ্য লোড করতে সমস্যা হয়েছে।');
  }
  return payload;
}

function mapSupabaseReceiptRow(row: Record<string, unknown>): IssuedReceiptRecord {
  const rawMonths = Array.isArray(row.billing_months) ? row.billing_months : [];
  const rawAllocs = Array.isArray(row.allocations_snapshot) ? row.allocations_snapshot : [];
  const rawFeeItems = Array.isArray(row.fee_items_snapshot) ? row.fee_items_snapshot : [];
  const studentCode = String(row.student_code);

  return {
    id: String(row.id),
    paymentId: String(row.payment_id),
    receiptNumber: String(row.receipt_number),
    madrasaNameBn: String(row.madrasa_name_bn ?? AL_HERA_MADRASA_INFO.nameEn),
    madrasaTaglineBn: String(row.madrasa_tagline_bn ?? AL_HERA_MADRASA_INFO.taglineBn),
    madrasaAddressBn: String(row.madrasa_address_bn ?? AL_HERA_MADRASA_INFO.addressBn),
    madrasaPhoneBn: String(row.madrasa_phone_bn ?? AL_HERA_MADRASA_INFO.phoneBn),
    logoVariant: 'crest-emerald',
    footerNoteBn: String(row.footer_note_bn ?? AL_HERA_MADRASA_INFO.footerNoteBn),
    studentId: String(row.student_id),
    studentCode,
    rollNo: row.roll_no ? String(row.roll_no) : deriveRollNumberFromCode(studentCode),
    studentNameBn: String(row.student_name_bn),
    fatherNameBn: String(row.father_name_bn ?? ''),
    classNameBn: String(row.class_name_bn),
    paymentDateIso: String(row.payment_date ?? row.issued_at ?? new Date().toISOString()),
    billingMonths: rawMonths.map((m) => String(m)),
    tuitionMonthLabelBn: row.tuition_month_label_bn ? String(row.tuition_month_label_bn) : null,
    feeItems: rawFeeItems.map((item: Record<string, unknown>) => ({
      slNo: Number(item.slNo ?? 0),
      key: String(item.key ?? 'monthly_tuition_fee') as IssuedFeeLineItem['key'],
      labelBn: String(item.labelBn ?? ''),
      labelEn: String(item.labelEn ?? ''),
      amountPaisa: Number(item.amountPaisa ?? 0),
      monthLabelBn: item.monthLabelBn ? String(item.monthLabelBn) : null,
    })),
    allocations: rawAllocs.map((a: Record<string, unknown>) => ({
      invoiceId: String(a.invoiceId ?? ''),
      billingMonth: String(a.billingMonth ?? ''),
      invoiceMonth: String(a.invoiceMonth ?? String(a.billingMonth ?? '').slice(0, 7)),
      allocatedPaisa: Number(a.allocatedPaisa ?? 0),
      remainingDueAfterPaisa: Number(a.remainingDueAfterPaisa ?? 0),
      newStatus: (String(a.newStatus ?? 'paid') as 'paid' | 'partial' | 'unpaid'),
    })),
    previousDuePaisa:
      row.previous_due_paisa !== undefined && row.previous_due_paisa !== null
        ? Number(row.previous_due_paisa)
        : undefined,
    inTotalPaisa:
      row.in_total_paisa !== undefined && row.in_total_paisa !== null
        ? Number(row.in_total_paisa)
        : undefined,
    amountReceivedPaisa: Number(row.amount_received_paisa ?? 0),
    allocatedTotalPaisa: Number(row.allocated_total_paisa ?? row.amount_received_paisa ?? 0),
    creditAddedPaisa: Number(row.credit_added_paisa ?? 0),
    paymentMethod: String(row.payment_method ?? 'cash') as IssuedReceiptRecord['paymentMethod'],
    transactionRef: row.transaction_ref ? String(row.transaction_ref) : null,
    noteBn: row.note_bn ? String(row.note_bn) : null,
    remainingBalancePaisa: Number(row.remaining_balance_paisa ?? 0),
    receiverNameBn: String(row.receiver_name_bn ?? 'হিসাবরক্ষক'),
    issuedAtIso: String(row.issued_at ?? row.payment_date ?? new Date().toISOString()),
  };
}

export async function fetchMadrasaProfile(profile: UserProfile | null): Promise<MadrasaProfile> {
  assertPermission(profile?.role, 'students:view');

  if (supabase) {
    const { data, error } = await supabase
      .from('madrasa_profile')
      .select('*')
      .eq('id', 1)
      .single();

    if (error || !data) {
      throw new Error(error?.message ?? 'মাদ্রাসার তথ্য পাওয়া যায়নি।');
    }
    const row = data as Record<string, unknown>;
    return {
      madrasaNameBn: String(row.madrasa_name_bn),
      madrasaTaglineBn: String(row.madrasa_tagline_bn ?? ''),
      addressBn: String(row.address_bn),
      phoneBn: String(row.phone_bn),
      email: row.email ? String(row.email) : null,
      logoVariant: 'crest-emerald',
      footerNoteBn: String(row.footer_note_bn ?? ''),
      updatedAtIso: String(row.updated_at ?? new Date().toISOString()),
    };
  }

  const response = await fetch('/api/receipts/institution', {
    headers: buildAuthHeaders(profile),
  });
  return parseJsonResponse<MadrasaProfile>(response);
}

export async function updateMadrasaProfile(
  profile: UserProfile | null,
  input: UpdateMadrasaProfileInput
): Promise<MadrasaProfile> {
  assertPermission(profile?.role, 'settings:manage');

  if (supabase) {
    const { data, error } = await supabase
      .from('madrasa_profile')
      .update({
        madrasa_name_bn: input.madrasaNameBn.trim(),
        madrasa_tagline_bn: input.madrasaTaglineBn.trim(),
        address_bn: input.addressBn.trim(),
        phone_bn: input.phoneBn.trim(),
        email: input.email?.trim() || null,
        footer_note_bn: input.footerNoteBn.trim(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', 1)
      .select('*')
      .single();

    if (error || !data) {
      throw new Error(error?.message ?? 'মাদ্রাসার তথ্য হালনাগাদ করা যায়নি।');
    }
    const row = data as Record<string, unknown>;
    return {
      madrasaNameBn: String(row.madrasa_name_bn),
      madrasaTaglineBn: String(row.madrasa_tagline_bn ?? ''),
      addressBn: String(row.address_bn),
      phoneBn: String(row.phone_bn),
      email: row.email ? String(row.email) : null,
      logoVariant: 'crest-emerald',
      footerNoteBn: String(row.footer_note_bn ?? ''),
      updatedAtIso: String(row.updated_at ?? new Date().toISOString()),
    };
  }

  const response = await fetch('/api/receipts/institution', {
    method: 'PUT',
    headers: buildAuthHeaders(profile),
    body: JSON.stringify(input),
  });
  return parseJsonResponse<MadrasaProfile>(response);
}

export async function fetchReceiptHistory(
  profile: UserProfile | null,
  filters: {
    q?: string;
    method?: string;
    studentId?: string;
    dateFrom?: string;
    dateTo?: string;
  } = {}
): Promise<ReceiptHistoryResponse> {
  assertPermission(profile?.role, 'students:view');

  if (supabase) {
    const [inst, res] = await Promise.all([
      fetchMadrasaProfile(profile),
      supabase.from('payment_receipts').select('*').order('payment_date', { ascending: false }),
    ]);

    if (res.error) throw new Error(res.error.message);

    const all = ((res.data ?? []) as Array<Record<string, unknown>>).map(mapSupabaseReceiptRow);
    const q = (filters.q ?? '').trim().toLowerCase();
    const method = (filters.method ?? 'all').trim().toLowerCase();
    const receipts = all.filter((r) => {
      if (filters.studentId && r.studentId !== filters.studentId) return false;
      if (method && method !== 'all' && r.paymentMethod !== method) return false;
      const day = r.paymentDateIso.slice(0, 10);
      if (filters.dateFrom && day < filters.dateFrom) return false;
      if (filters.dateTo && day > filters.dateTo) return false;
      if (q) {
        const hay = `${r.receiptNumber} ${r.studentNameBn} ${r.studentCode} ${r.classNameBn} ${
          r.transactionRef ?? ''
        } ${r.receiverNameBn}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return {
      institution: inst,
      summary: {
        totalReceiptsCount: receipts.length,
        totalAmountReceivedPaisa: receipts.reduce((s, r) => s + r.amountReceivedPaisa, 0),
        cashCount: receipts.filter((r) => r.paymentMethod === 'cash').length,
        digitalCount: receipts.filter((r) => r.paymentMethod !== 'cash').length,
      },
      receipts,
    };
  }

  const params = new URLSearchParams();
  if (filters.q?.trim()) params.set('q', filters.q.trim());
  if (filters.method && filters.method !== 'all') params.set('method', filters.method);
  if (filters.studentId) params.set('studentId', filters.studentId);
  if (filters.dateFrom) params.set('dateFrom', filters.dateFrom);
  if (filters.dateTo) params.set('dateTo', filters.dateTo);

  const queryStr = params.toString();
  const response = await fetch(`/api/receipts${queryStr ? `?${queryStr}` : ''}`, {
    headers: buildAuthHeaders(profile),
  });
  return parseJsonResponse<ReceiptHistoryResponse>(response);
}

/**
 * Retrieves or reproduces an immutable receipt ONLY for an already-committed payment.
 */
export async function fetchIssuedReceiptForPayment(
  profile: UserProfile | null,
  paymentIdOrReceiptNumber: string
): Promise<IssuedReceiptRecord> {
  assertPermission(profile?.role, 'students:view');

  if (supabase) {
    const { data, error } = await supabase.rpc('get_or_issue_payment_receipt_tx', {
      p_payment_id: paymentIdOrReceiptNumber,
    });
    if (error || !data) {
      throw new Error(error?.message ?? 'সংরক্ষিত রসিদ পাওয়া যায়নি।');
    }
    return mapSupabaseReceiptRow(data as Record<string, unknown>);
  }

  const response = await fetch(`/api/receipts/${encodeURIComponent(paymentIdOrReceiptNumber)}`, {
    headers: buildAuthHeaders(profile),
  });
  return parseJsonResponse<IssuedReceiptRecord>(response);
}

/**
 * Extracts the server-issued immutable receipt from a successfully committed payment.
 * Returns null if the payment has not been saved/committed with a receipt snapshot.
 */
export function resolveCommittedReceipt(
  payment: CollectedPaymentReceipt | null
): IssuedReceiptRecord | null {
  if (!payment || !payment.id || !payment.receiptNumber) return null;
  if (payment.issuedReceipt) {
    return {
      ...payment.issuedReceipt,
      duplicateReplayed: payment.duplicateReplayed,
    };
  }
  return null;
}
