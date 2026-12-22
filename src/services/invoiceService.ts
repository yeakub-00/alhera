import { assertPermission } from '../auth/permissions';
import { supabase } from '../lib/supabase';
import type {
  GeneratedMonthlyInvoice,
  GenerateInvoicesInput,
  GenerateInvoicesResponse,
  InvoiceGenerationBatch,
  InvoicePreviewItem,
  InvoicePreviewResponse,
  UserProfile,
} from '../types';
import { buildApiAuthHeaders } from './apiHeaders';

function buildAuthHeaders(profile: UserProfile | null): HeadersInit {
  return buildApiAuthHeaders(profile);
}

async function parseJsonResponse<T>(response: Response): Promise<T> {
  const payload = (await response.json().catch(() => ({}))) as { error?: string } & T;
  if (!response.ok) {
    throw new Error(payload.error ?? 'সার্ভার থেকে ইনভয়েস তথ্য প্রক্রিয়াকরণে সমস্যা হয়েছে।');
  }
  return payload;
}

export async function fetchInvoicePreview(
  profile: UserProfile | null,
  billingMonth: string,
  excludedStudentIds: readonly string[] = []
): Promise<InvoicePreviewResponse> {
  assertPermission(profile?.role, 'students:view');

  if (supabase) {
    const { data, error } = await supabase.rpc('preview_monthly_invoices', {
      p_billing_month: billingMonth,
      p_excluded_student_ids: excludedStudentIds,
    });
    if (error) {
      throw new Error(error.message);
    }

    const rows = (data ?? []) as Array<{
      student_id: string;
      student_code: string;
      full_name_bn: string;
      class_name_bn: string;
      billing_month: string;
      fee_mode: InvoicePreviewItem['feeMode'];
      waiver_type: InvoicePreviewItem['waiverType'];
      class_default_fee_paisa: number;
      gross_fee_paisa: number;
      waiver_paisa: number;
      net_payable_paisa: number;
      already_generated: boolean;
      existing_invoice_id: string | null;
      is_excluded: boolean;
    }>;

    const items: InvoicePreviewItem[] = rows.map((row) => ({
      studentId: row.student_id,
      studentCode: row.student_code,
      fullNameBn: row.full_name_bn,
      fatherNameBn: '',
      classNameBn: row.class_name_bn,
      billingMonth: row.billing_month,
      feeMode: row.fee_mode,
      waiverType: row.waiver_type,
      classDefaultFeePaisa: Number(row.class_default_fee_paisa),
      grossFeePaisa: Number(row.gross_fee_paisa),
      waiverPaisa: Number(row.waiver_paisa),
      netPayablePaisa: Number(row.net_payable_paisa),
      alreadyGenerated: Boolean(row.already_generated),
      existingInvoiceId: row.existing_invoice_id,
      isExcluded: Boolean(row.is_excluded),
    }));

    let readyToGenerateCount = 0;
    let excludedCount = 0;
    let alreadyGeneratedCount = 0;
    let classDefaultCount = 0;
    let customOverrideCount = 0;
    let waiverAppliedCount = 0;
    let totalGrossPaisa = 0;
    let totalWaiverPaisa = 0;
    let totalNetPayablePaisa = 0;

    for (const item of items) {
      if (item.alreadyGenerated) {
        alreadyGeneratedCount += 1;
      } else if (item.isExcluded) {
        excludedCount += 1;
      } else {
        readyToGenerateCount += 1;
        totalGrossPaisa += item.grossFeePaisa;
        totalWaiverPaisa += item.waiverPaisa;
        totalNetPayablePaisa += item.netPayablePaisa;
        if (item.feeMode === 'class_default') classDefaultCount += 1;
        if (item.feeMode === 'custom_override') customOverrideCount += 1;
        if (
          item.waiverType === 'partial' ||
          item.waiverType === 'full' ||
          item.feeMode === 'full_waiver'
        ) {
          waiverAppliedCount += 1;
        }
      }
    }

    return {
      billingMonth,
      items,
      summary: {
        billingMonth,
        totalActiveStudents: items.length,
        readyToGenerateCount,
        excludedCount,
        alreadyGeneratedCount,
        classDefaultCount,
        customOverrideCount,
        waiverAppliedCount,
        totalGrossPaisa,
        totalWaiverPaisa,
        totalNetPayablePaisa,
      },
    };
  }

  const response = await fetch('/api/invoices/preview', {
    method: 'POST',
    headers: buildAuthHeaders(profile),
    body: JSON.stringify({
      billingMonth,
      excludedStudentIds,
    }),
  });
  return parseJsonResponse<InvoicePreviewResponse>(response);
}

export async function generateMonthlyInvoices(
  profile: UserProfile | null,
  input: GenerateInvoicesInput
): Promise<GenerateInvoicesResponse> {
  assertPermission(profile?.role, 'fees:manage');

  if (supabase) {
    const { data, error } = await supabase.rpc('generate_monthly_invoices_tx', {
      p_billing_month: input.billingMonth,
      p_excluded_student_ids: input.excludedStudentIds,
      p_note_bn: input.noteBn,
    });
    if (error || !data) {
      throw new Error(error?.message ?? 'মাসিক ইনভয়েস তৈরি করা যায়নি।');
    }
    const row = Array.isArray(data) ? data[0] : data;
    return {
      batch: {
        id: String(row.batch_id),
        billingMonth: String(row.billing_month),
        generatedCount: Number(row.generated_count),
        excludedCount: Number(row.excluded_count),
        skippedDuplicateCount: Number(row.skipped_duplicate_count),
        totalGrossPaisa: Number(row.total_gross_paisa),
        totalWaiverPaisa: Number(row.total_waiver_paisa),
        totalNetPaisa: Number(row.total_net_paisa),
        noteBn: input.noteBn,
        generatedByNameBn: profile?.fullNameBn ?? 'অ্যাডমিন',
        createdAtIso: new Date().toISOString(),
      },
      createdInvoices: [],
    };
  }

  const response = await fetch('/api/invoices/generate', {
    method: 'POST',
    headers: buildAuthHeaders(profile),
    body: JSON.stringify(input),
  });
  return parseJsonResponse<GenerateInvoicesResponse>(response);
}

export async function fetchGeneratedInvoicesAndBatches(
  profile: UserProfile | null,
  billingMonth?: string
): Promise<{
  invoices: readonly GeneratedMonthlyInvoice[];
  batches: readonly InvoiceGenerationBatch[];
}> {
  assertPermission(profile?.role, 'students:view');

  if (supabase) {
    let invQuery = supabase
      .from('monthly_invoices')
      .select(
        'id, student_id, billing_month, invoice_month, fee_mode_snapshot, waiver_type_snapshot, class_name_snapshot_bn, gross_fee_paisa, waiver_paisa, net_payable_paisa, total_paid_paisa, status, generation_batch_id, created_at, students(student_code, full_name_bn, class_name_bn)'
      )
      .order('billing_month', { ascending: false });

    if (billingMonth) {
      invQuery = invQuery.eq('billing_month', billingMonth);
    }

    const [invRes, batchRes] = await Promise.all([
      invQuery,
      supabase
        .from('invoice_generation_batches')
        .select(
          'id, billing_month, generated_count, excluded_count, skipped_duplicate_count, total_gross_paisa, total_waiver_paisa, total_net_paisa, note_bn, created_at'
        )
        .order('created_at', { ascending: false })
        .limit(20),
    ]);

    if (invRes.error) throw new Error(invRes.error.message);
    if (batchRes.error) throw new Error(batchRes.error.message);

    const invoices: GeneratedMonthlyInvoice[] = (invRes.data ?? []).map((row: Record<string, unknown>) => {
      const studentRef = (row.students ?? {}) as {
        student_code?: string;
        full_name_bn?: string;
        class_name_bn?: string;
      };
      return {
        id: String(row.id),
        studentId: String(row.student_id),
        studentCode: studentRef.student_code ?? '',
        fullNameBn: studentRef.full_name_bn ?? '',
        classNameBn: String(row.class_name_snapshot_bn ?? studentRef.class_name_bn ?? ''),
        billingMonth: String(row.billing_month),
        invoiceMonth: String(row.invoice_month),
        feeMode: (row.fee_mode_snapshot ?? 'class_default') as GeneratedMonthlyInvoice['feeMode'],
        waiverType: (row.waiver_type_snapshot ?? 'none') as GeneratedMonthlyInvoice['waiverType'],
        grossFeePaisa: Number(row.gross_fee_paisa),
        waiverPaisa: Number(row.waiver_paisa),
        netPayablePaisa: Number(row.net_payable_paisa),
        totalPaidPaisa: Number(row.total_paid_paisa),
        status: row.status as GeneratedMonthlyInvoice['status'],
        batchId: row.generation_batch_id ? String(row.generation_batch_id) : null,
        lockedAtIso: String(row.created_at),
      };
    });

    const batches: InvoiceGenerationBatch[] = (batchRes.data ?? []).map((b: Record<string, unknown>) => ({
      id: String(b.id),
      billingMonth: String(b.billing_month),
      generatedCount: Number(b.generated_count),
      excludedCount: Number(b.excluded_count),
      skippedDuplicateCount: Number(b.skipped_duplicate_count),
      totalGrossPaisa: Number(b.total_gross_paisa),
      totalWaiverPaisa: Number(b.total_waiver_paisa),
      totalNetPaisa: Number(b.total_net_paisa),
      noteBn: b.note_bn ? String(b.note_bn) : null,
      generatedByNameBn: 'অ্যাডমিন',
      createdAtIso: String(b.created_at),
    }));

    return { invoices, batches };
  }

  const queryStr = billingMonth
    ? `?billingMonth=${encodeURIComponent(billingMonth)}`
    : '';
  const response = await fetch(`/api/invoices${queryStr}`, {
    headers: buildAuthHeaders(profile),
  });
  return parseJsonResponse(response);
}
