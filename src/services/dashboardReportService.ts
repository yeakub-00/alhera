import type { UserProfile } from '../types/auth';
import type { IssuedReceiptRecord } from '../types/receipts';
import { buildApiAuthHeaders } from './apiHeaders';
import { syncStudentsToFeeBackend } from './feeConfigService';
import { queryClient } from './queryClient';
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

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 15000): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('সার্ভার থেকে উত্তর আসতে দেরি হচ্ছে। ইন্টারনেট সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।');
    }
    throw new Error('সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি। কিছুক্ষণ পর আবার চেষ্টা করুন।');
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Fetches unified live institutional financial summary from the backend.
 * Reuses cached student directory to avoid duplicate /api/students requests.
 */
export async function fetchLiveFinancialSummary(
  profile: UserProfile | null
): Promise<LiveFinancialSummaryResponse> {
  if (profile) {
    const students = await queryClient.fetchQuery({
      queryKey: ['students', profile.role],
      queryFn: () => listStudents(profile.role),
      staleTime: 1000 * 30,
    });
    await syncStudentsToFeeBackend(profile, students);
  }

  const res = await fetchWithTimeout('/api/reports/live-summary', {
    method: 'GET',
    headers: buildHeaders(profile),
  });

  if (!res.ok) {
    const payload = (await res.json().catch(() => null)) as { error?: string } | null;
    if (res.status >= 502 && res.status <= 504) {
      throw new Error('সার্ভার সাময়িকভাবে ব্যস্ত (502)। অনুগ্রহ করে পুনরায় চেষ্টা করুন।');
    }
    throw new Error(payload?.error ?? 'আর্থিক সারসংক্ষেপ লোড করা যায়নি।');
  }

  return (await res.json()) as LiveFinancialSummaryResponse;
}
