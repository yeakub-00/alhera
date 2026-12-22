import { isSupabaseConfigured, supabase } from '@/lib/supabase';

export type MobileReceiptLayout = 'a4' | 'compact';

export interface MobileIssuedReceipt {
  id: string;
  paymentId: string;
  receiptNumber: string;
  madrasaNameBn: string;
  madrasaTaglineBn: string;
  madrasaAddressBn: string;
  madrasaPhoneBn: string;
  footerNoteBn: string;
  studentId: string;
  studentCode: string;
  studentNameBn: string;
  classNameBn: string;
  paymentDateIso: string;
  billingMonths: string[];
  allocations: Array<{
    invoiceId: string;
    billingMonth: string;
    invoiceMonth: string;
    allocatedPaisa: number;
    remainingDueAfterPaisa: number;
  }>;
  amountReceivedPaisa: number;
  creditAddedPaisa: number;
  paymentMethod: string;
  transactionRef: string | null;
  noteBn: string | null;
  remainingBalancePaisa: number;
  receiverNameBn: string;
}

function mapReceiptRow(row: Record<string, unknown>): MobileIssuedReceipt {
  const rawMonths = Array.isArray(row.billing_months) ? row.billing_months : [];
  const rawAllocs = Array.isArray(row.allocations_snapshot) ? row.allocations_snapshot : [];

  return {
    id: String(row.id),
    paymentId: String(row.payment_id),
    receiptNumber: String(row.receipt_number),
    madrasaNameBn: String(row.madrasa_name_bn ?? 'জামিয়া দারুল উলুম আল-ইসলামিয়া মাদ্রাসা'),
    madrasaTaglineBn: String(row.madrasa_tagline_bn ?? ''),
    madrasaAddressBn: String(row.madrasa_address_bn ?? ''),
    madrasaPhoneBn: String(row.madrasa_phone_bn ?? ''),
    footerNoteBn: String(row.footer_note_bn ?? ''),
    studentId: String(row.student_id),
    studentCode: String(row.student_code),
    studentNameBn: String(row.student_name_bn),
    classNameBn: String(row.class_name_bn),
    paymentDateIso: String(row.payment_date ?? row.issued_at ?? new Date().toISOString()),
    billingMonths: rawMonths.map((m) => String(m)),
    allocations: rawAllocs.map((a: Record<string, unknown>) => ({
      invoiceId: String(a.invoiceId ?? ''),
      billingMonth: String(a.billingMonth ?? ''),
      invoiceMonth: String(a.invoiceMonth ?? String(a.billingMonth ?? '').slice(0, 7)),
      allocatedPaisa: Number(a.allocatedPaisa ?? 0),
      remainingDueAfterPaisa: Number(a.remainingDueAfterPaisa ?? 0),
    })),
    amountReceivedPaisa: Number(row.amount_received_paisa ?? 0),
    creditAddedPaisa: Number(row.credit_added_paisa ?? 0),
    paymentMethod: String(row.payment_method ?? 'cash'),
    transactionRef: row.transaction_ref ? String(row.transaction_ref) : null,
    noteBn: row.note_bn ? String(row.note_bn) : null,
    remainingBalancePaisa: Number(row.remaining_balance_paisa ?? 0),
    receiverNameBn: String(row.receiver_name_bn ?? 'হিসাবরক্ষক'),
  };
}

export async function fetchReceiptHistoryMobile(search = ''): Promise<MobileIssuedReceipt[]> {
  if (!isSupabaseConfigured) return [];

  const { data, error } = await supabase
    .from('payment_receipts')
    .select('*')
    .order('payment_date', { ascending: false })
    .limit(100);

  if (error) throw new Error(error.message);

  const q = search.trim().toLowerCase();
  return ((data ?? []) as Array<Record<string, unknown>>)
    .map(mapReceiptRow)
    .filter((r) => {
      if (!q) return true;
      return `${r.receiptNumber} ${r.studentNameBn} ${r.studentCode} ${r.classNameBn} ${
        r.transactionRef ?? ''
      }`
        .toLowerCase()
        .includes(q);
    });
}

export async function issueOrReproduceReceiptMobile(
  paymentId: string
): Promise<MobileIssuedReceipt> {
  if (!isSupabaseConfigured) {
    throw new Error('সুপাবেজ সংযোগ কনফিগার করা নেই (.env ফাইল যাচাই করুন)।');
  }

  const { data, error } = await supabase.rpc('get_or_issue_payment_receipt_tx', {
    p_payment_id: paymentId,
  });

  if (error || !data) {
    throw new Error(error?.message ?? 'সংরক্ষিত রসিদ পাওয়া যায়নি।');
  }

  return mapReceiptRow(data as Record<string, unknown>);
}
