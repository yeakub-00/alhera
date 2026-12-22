import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type { FeeAssignmentMode, WaiverType } from '@/types/fees';
import type {
  MobileGenerateInvoicesResult,
  MobileInvoicePreviewRow,
} from '@/types/invoices';

export async function previewMonthlyInvoicesMobile(
  billingMonth: string,
  excludedStudentIds: readonly string[]
): Promise<MobileInvoicePreviewRow[]> {
  if (!isSupabaseConfigured) return [];

  const { data, error } = await supabase.rpc('preview_monthly_invoices', {
    p_billing_month: billingMonth,
    p_excluded_student_ids: excludedStudentIds,
  });

  if (error) {
    throw new Error(error.message);
  }

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    studentId: String(row.student_id),
    studentCode: String(row.student_code),
    fullNameBn: String(row.full_name_bn),
    classNameBn: String(row.class_name_bn),
    billingMonth: String(row.billing_month),
    feeMode: String(row.fee_mode) as FeeAssignmentMode,
    waiverType: String(row.waiver_type) as WaiverType,
    classDefaultFeePaisa: Number(row.class_default_fee_paisa ?? 0),
    grossFeePaisa: Number(row.gross_fee_paisa ?? 0),
    waiverPaisa: Number(row.waiver_paisa ?? 0),
    netPayablePaisa: Number(row.net_payable_paisa ?? 0),
    alreadyGenerated: Boolean(row.already_generated),
    existingInvoiceId: row.existing_invoice_id ? String(row.existing_invoice_id) : null,
    isExcluded: Boolean(row.is_excluded),
  }));
}

export async function generateMonthlyInvoicesMobile(input: {
  billingMonth: string;
  excludedStudentIds: readonly string[];
  noteBn: string | null;
}): Promise<MobileGenerateInvoicesResult> {
  if (!isSupabaseConfigured) {
    throw new Error('সুপাবেজ সংযোগ কনফিগার করা নেই (.env ফাইল যাচাই করুন)।');
  }

  const { data, error } = await supabase.rpc('generate_monthly_invoices_tx', {
    p_billing_month: input.billingMonth,
    p_excluded_student_ids: input.excludedStudentIds,
    p_note_bn: input.noteBn,
  });

  if (error || !data) {
    throw new Error(error?.message ?? 'মাসিক ইনভয়েস তৈরি করা যায়নি।');
  }

  const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown>;
  return {
    batchId: String(row.batch_id),
    billingMonth: String(row.billing_month),
    generatedCount: Number(row.generated_count ?? 0),
    excludedCount: Number(row.excluded_count ?? 0),
    skippedDuplicateCount: Number(row.skipped_duplicate_count ?? 0),
    totalGrossPaisa: Number(row.total_gross_paisa ?? 0),
    totalWaiverPaisa: Number(row.total_waiver_paisa ?? 0),
    totalNetPaisa: Number(row.total_net_paisa ?? 0),
  };
}
