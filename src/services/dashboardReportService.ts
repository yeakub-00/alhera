import type { UserProfile } from '../types/auth';
import type { IssuedReceiptRecord } from '../types/receipts';
import { buildApiAuthHeaders } from './apiHeaders';
import { syncStudentsToFeeBackend } from './feeConfigService';
import { listStudents } from './studentsService';

export interface LiveFinancialSummaryResponse {
  generatedAtIso: string;
  totalStudentsCount: number;
  activeStudentsCount: number;
  totalInvoicesCount: number;
  totalGrossPaisa: number;
  totalWaiverPaisa: number;
  totalPayablePaisa: number;
  totalCollectedPaisa: number;
  totalDuePaisa: number;
  totalRefundReversalsPaisa: number;
  collectionPercent: number;
  cashCollectedPaisa: number;
  digitalCollectedPaisa: number;
  paidInvoiceCount: number;
  partialInvoiceCount: number;
  unpaidInvoiceCount: number;
  fullyWaivedCount: number;
  dueStudentCount: number;
  pendingWaiversCount: number;
  totalReceiptsCount: number;
  recentReceipts: IssuedReceiptRecord[];
}

function buildHeaders(profile: UserProfile | null): HeadersInit {
  return buildApiAuthHeaders(profile);
}

/**
 * Fetches unified live institutional financial summary from the backend.
 * Syncs student directory first so newly added/edited/imported students are immediately reflected.
 */
export async function fetchLiveFinancialSummary(
  profile: UserProfile | null
): Promise<LiveFinancialSummaryResponse> {
  if (profile) {
    const students = await listStudents(profile.role);
    await syncStudentsToFeeBackend(profile, students);
  }

  const res = await fetch('/api/reports/live-summary', {
    method: 'GET',
    headers: buildHeaders(profile),
  });

  if (!res.ok) {
    const payload = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(payload?.error ?? 'আর্থিক সারসংক্ষেপ লোড করা যায়নি।');
  }

  return (await res.json()) as LiveFinancialSummaryResponse;
}
