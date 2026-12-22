import { getAccessToken } from '../auth/tokenMemory';
import type {
  CashbookReportResponse,
  CreateExpenseInput,
  ExpenseListResponse,
  ExpenseRecord,
} from '../types/expenses';

function buildHeaders(includeJson = true): Record<string, string> {
  const headers: Record<string, string> = {};
  if (includeJson) {
    headers['Content-Type'] = 'application/json';
  }
  const token = getAccessToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 15000
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('সার্ভার থেকে উত্তর আসতে দেরি হচ্ছে। আবার চেষ্টা করুন।');
    }
    throw new Error('সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি। কিছুক্ষণ পর আবার চেষ্টা করুন।');
  } finally {
    window.clearTimeout(timer);
  }
}

async function parseJson<T>(res: Response, fallbackMsg: string): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    if (res.status >= 502 && res.status <= 504) {
      throw new Error('সার্ভার সাময়িকভাবে ব্যস্ত (502)। অনুগ্রহ করে পুনরায় চেষ্টা করুন।');
    }
    throw new Error(data.error ?? fallbackMsg);
  }
  return data;
}

export async function fetchExpenses(filters?: {
  dateFrom?: string;
  dateTo?: string;
  category?: string;
  q?: string;
}): Promise<ExpenseListResponse> {
  const params = new URLSearchParams();
  if (filters?.dateFrom) params.set('dateFrom', filters.dateFrom);
  if (filters?.dateTo) params.set('dateTo', filters.dateTo);
  if (filters?.category && filters.category !== 'all') params.set('category', filters.category);
  if (filters?.q) params.set('q', filters.q);

  const query = params.toString();
  const res = await fetchWithTimeout(`/api/expenses${query ? `?${query}` : ''}`, {
    method: 'GET',
    headers: buildHeaders(false),
  });
  return parseJson<ExpenseListResponse>(res, 'খরচের তালিকা লোড করা যায়নি।');
}

export async function createExpenseVoucher(input: CreateExpenseInput): Promise<ExpenseRecord> {
  const res = await fetchWithTimeout('/api/expenses', {
    method: 'POST',
    headers: buildHeaders(true),
    body: JSON.stringify(input),
  });
  const data = await parseJson<{ expense: ExpenseRecord }>(res, 'খরচ সংরক্ষণ করা যায়নি।');
  return data.expense;
}

export async function deleteExpenseVoucher(expenseId: string): Promise<void> {
  const res = await fetchWithTimeout(`/api/expenses/${encodeURIComponent(expenseId)}`, {
    method: 'DELETE',
    headers: buildHeaders(false),
  });
  await parseJson<{ ok: boolean }>(res, 'খরচের ভাউচার মুছে ফেলা যায়নি।');
}

export async function fetchCashbookReport(filters?: {
  dateFrom?: string;
  dateTo?: string;
}): Promise<CashbookReportResponse> {
  const params = new URLSearchParams();
  if (filters?.dateFrom) params.set('dateFrom', filters.dateFrom);
  if (filters?.dateTo) params.set('dateTo', filters.dateTo);

  const query = params.toString();
  const res = await fetchWithTimeout(`/api/cashbook${query ? `?${query}` : ''}`, {
    method: 'GET',
    headers: buildHeaders(false),
  });
  return parseJson<CashbookReportResponse>(res, 'ক্যাশবুক হিসাব লোড করা যায়নি।');
}
