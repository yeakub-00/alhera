import type { PaisaAmount } from './finance';
import type { CollectionPaymentMethod } from './payments';

export type ExpenseCategoryKey =
  | 'salary'
  | 'boarding_bazar'
  | 'utilities'
  | 'maintenance_rent'
  | 'books_stationery'
  | 'other';

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategoryKey, string> = {
  salary: 'শিক্ষক ও কর্মচারী বেতন',
  boarding_bazar: 'বোর্ডিং ও বাজার খরচ',
  utilities: 'বিদ্যুৎ, গ্যাস ও ইন্টারনেট',
  maintenance_rent: 'ভবন ভাড়া ও মেরামত',
  books_stationery: 'বই, ছাপা ও স্টেশনারি',
  other: 'অন্যান্য খরচ',
};

export const EXPENSE_CATEGORY_OPTIONS: readonly {
  value: ExpenseCategoryKey;
  label: string;
}[] = [
  { value: 'salary', label: EXPENSE_CATEGORY_LABELS.salary },
  { value: 'boarding_bazar', label: EXPENSE_CATEGORY_LABELS.boarding_bazar },
  { value: 'utilities', label: EXPENSE_CATEGORY_LABELS.utilities },
  { value: 'maintenance_rent', label: EXPENSE_CATEGORY_LABELS.maintenance_rent },
  { value: 'books_stationery', label: EXPENSE_CATEGORY_LABELS.books_stationery },
  { value: 'other', label: EXPENSE_CATEGORY_LABELS.other },
];

export interface ExpenseRecord {
  readonly id: string;
  readonly voucherNumber: string;
  readonly expenseDate: string; // YYYY-MM-DD
  readonly category: ExpenseCategoryKey;
  readonly titleBn: string;
  readonly amountPaisa: PaisaAmount;
  readonly paymentMethod: CollectionPaymentMethod;
  readonly paidToBn: string | null;
  readonly noteBn: string | null;
  readonly recordedByNameBn: string;
  readonly createdAtIso: string;
}

export interface CreateExpenseInput {
  readonly expenseDate: string;
  readonly category: ExpenseCategoryKey;
  readonly titleBn: string;
  readonly amountPaisa: PaisaAmount;
  readonly paymentMethod: CollectionPaymentMethod;
  readonly paidToBn?: string | null;
  readonly noteBn?: string | null;
}

export interface ExpenseCategoryBreakdown {
  readonly category: ExpenseCategoryKey;
  readonly labelBn: string;
  readonly count: number;
  readonly totalPaisa: PaisaAmount;
}

export interface ExpenseListResponse {
  readonly summary: {
    readonly totalCount: number;
    readonly totalExpensePaisa: PaisaAmount;
    readonly cashExpensePaisa: PaisaAmount;
    readonly digitalExpensePaisa: PaisaAmount;
    readonly byCategory: readonly ExpenseCategoryBreakdown[];
  };
  readonly expenses: readonly ExpenseRecord[];
}

export interface CashbookEntry {
  readonly id: string;
  readonly entryType: 'income' | 'expense';
  readonly dateIso: string;
  readonly referenceNo: string;
  readonly titleBn: string;
  readonly partyBn: string;
  readonly categoryOrMethodBn: string;
  readonly amountPaisa: PaisaAmount;
  readonly recordedByNameBn: string;
}

export interface CashbookReportResponse {
  readonly dateFrom: string | null;
  readonly dateTo: string | null;
  readonly totalIncomePaisa: PaisaAmount;
  readonly cashIncomePaisa: PaisaAmount;
  readonly digitalIncomePaisa: PaisaAmount;
  readonly totalExpensePaisa: PaisaAmount;
  readonly cashExpensePaisa: PaisaAmount;
  readonly digitalExpensePaisa: PaisaAmount;
  readonly netBalancePaisa: PaisaAmount;
  readonly netCashInHandPaisa: PaisaAmount;
  readonly incomeCount: number;
  readonly expenseCount: number;
  readonly expenseByCategory: readonly ExpenseCategoryBreakdown[];
  readonly entries: readonly CashbookEntry[];
}
