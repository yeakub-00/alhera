import crypto from 'node:crypto';
import type {
  CashbookEntry,
  CashbookReportResponse,
  CreateExpenseInput,
  ExpenseCategoryBreakdown,
  ExpenseCategoryKey,
  ExpenseListResponse,
  ExpenseRecord,
} from '../src/types/expenses.ts';
import { EXPENSE_CATEGORY_LABELS } from '../src/types/expenses.ts';
import { readJsonStore, registerStoreReloader, writeJsonStore } from './jsonPersistence.ts';
import { receiptBackendStore } from './receiptBackendEngine.ts';
import { getSyncDeviceCode, isSyncFolderStoreEnabled } from './syncFolderStore.ts';

const EXPENSES_STORE_FILE = 'expenses-store.json';

const PAYMENT_METHOD_BN: Record<string, string> = {
  cash: 'নগদ',
  bkash: 'বিকাশ',
  nagad: 'নগদ অ্যাপ',
  bank: 'ব্যাংক',
  other: 'অন্যান্য',
  rocket: 'রকেট',
};

class ExpenseBackendStore {
  private expenses: ExpenseRecord[] = [];

  constructor() {
    this.reloadFromPersistence();
    registerStoreReloader(EXPENSES_STORE_FILE, () => this.reloadFromPersistence());
  }

  reloadFromPersistence(): void {
    const saved = readJsonStore<{ expenses?: ExpenseRecord[] }>(EXPENSES_STORE_FILE);
    if (saved && Array.isArray(saved.expenses)) {
      this.expenses = saved.expenses;
    } else {
      this.expenses = [];
    }
  }

  private persist(): void {
    writeJsonStore(EXPENSES_STORE_FILE, { expenses: this.expenses });
  }

  getAllExpenses(): readonly ExpenseRecord[] {
    return this.expenses;
  }

  replaceAllExpenses(records: readonly ExpenseRecord[]): void {
    const byId = new Map<string, ExpenseRecord>();
    for (const r of records) {
      if (r && r.id) byId.set(r.id, r);
    }
    this.expenses = Array.from(byId.values()).sort((a, b) =>
      b.expenseDate.localeCompare(a.expenseDate) || b.createdAtIso.localeCompare(a.createdAtIso)
    );
    this.persist();
  }

  private getNextVoucherNumber(): string {
    const prefix = isSyncFolderStoreEnabled() ? `EXP-${getSyncDeviceCode()}-` : 'EXP-';
    let maxNo = 1000;
    for (const exp of this.expenses) {
      if (isSyncFolderStoreEnabled() && !exp.voucherNumber.startsWith(prefix)) continue;
      const m = exp.voucherNumber.match(/(\d+)$/);
      if (m) {
        const n = Number(m[1]);
        if (Number.isFinite(n) && n > maxNo) maxNo = n;
      }
    }
    return `${prefix}${maxNo + 1}`;
  }

  createExpense(input: CreateExpenseInput, actorNameBn: string): ExpenseRecord {
    const titleBn = input.titleBn.trim();
    if (titleBn.length < 2) {
      throw new Error('খরচের বিবরণ কমপক্ষে ২ অক্ষরে লিখুন।');
    }
    if (!Number.isInteger(input.amountPaisa) || input.amountPaisa <= 0) {
      throw new Error('খরচের পরিমাণ শূন্যের চেয়ে বেশি হতে হবে।');
    }

    const record: ExpenseRecord = {
      id: `exp-${crypto.randomUUID().slice(0, 8)}`,
      voucherNumber: this.getNextVoucherNumber(),
      expenseDate: input.expenseDate.trim(),
      category: input.category,
      titleBn,
      amountPaisa: input.amountPaisa,
      paymentMethod: input.paymentMethod,
      paidToBn: input.paidToBn?.trim() || null,
      noteBn: input.noteBn?.trim() || null,
      recordedByNameBn: actorNameBn,
      createdAtIso: new Date().toISOString(),
    };

    this.expenses = [record, ...this.expenses].sort((a, b) =>
      b.expenseDate.localeCompare(a.expenseDate) || b.createdAtIso.localeCompare(a.createdAtIso)
    );
    this.persist();
    return record;
  }

  deleteExpense(expenseId: string): void {
    const exists = this.expenses.some((e) => e.id === expenseId);
    if (!exists) {
      throw new Error('খরচের ভাউচার পাওয়া যায়নি।');
    }
    this.expenses = this.expenses.filter((e) => e.id !== expenseId);
    this.persist();
  }

  listExpenses(filters?: {
    dateFrom?: string;
    dateTo?: string;
    category?: string;
    q?: string;
  }): ExpenseListResponse {
    const dateFrom = (filters?.dateFrom ?? '').trim();
    const dateTo = (filters?.dateTo ?? '').trim();
    const category = (filters?.category ?? 'all').trim();
    const q = (filters?.q ?? '').trim().toLowerCase();

    const filtered = this.expenses.filter((e) => {
      if (dateFrom && e.expenseDate < dateFrom) return false;
      if (dateTo && e.expenseDate > dateTo) return false;
      if (category && category !== 'all' && e.category !== category) return false;
      if (q) {
        const hay = `${e.voucherNumber} ${e.titleBn} ${e.paidToBn ?? ''} ${e.noteBn ?? ''} ${
          EXPENSE_CATEGORY_LABELS[e.category]
        }`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    let totalExpensePaisa = 0;
    let cashExpensePaisa = 0;
    let digitalExpensePaisa = 0;
    const catMap = new Map<ExpenseCategoryKey, { count: number; totalPaisa: number }>();

    for (const exp of filtered) {
      totalExpensePaisa += exp.amountPaisa;
      if (exp.paymentMethod === 'cash') cashExpensePaisa += exp.amountPaisa;
      else digitalExpensePaisa += exp.amountPaisa;

      const prev = catMap.get(exp.category) ?? { count: 0, totalPaisa: 0 };
      catMap.set(exp.category, {
        count: prev.count + 1,
        totalPaisa: prev.totalPaisa + exp.amountPaisa,
      });
    }

    const byCategory: ExpenseCategoryBreakdown[] = Array.from(catMap.entries())
      .map(([cat, stats]) => ({
        category: cat,
        labelBn: EXPENSE_CATEGORY_LABELS[cat],
        count: stats.count,
        totalPaisa: stats.totalPaisa,
      }))
      .sort((a, b) => b.totalPaisa - a.totalPaisa);

    return {
      summary: {
        totalCount: filtered.length,
        totalExpensePaisa,
        cashExpensePaisa,
        digitalExpensePaisa,
        byCategory,
      },
      expenses: filtered,
    };
  }

  getCashbookReport(filters?: { dateFrom?: string; dateTo?: string }): CashbookReportResponse {
    const dateFrom = filters?.dateFrom?.trim() || null;
    const dateTo = filters?.dateTo?.trim() || null;

    const receiptRes = receiptBackendStore.listReceiptHistory({
      dateFrom: dateFrom ?? undefined,
      dateTo: dateTo ?? undefined,
    });
    const expenseRes = this.listExpenses({
      dateFrom: dateFrom ?? undefined,
      dateTo: dateTo ?? undefined,
    });

    let totalIncomePaisa = 0;
    let cashIncomePaisa = 0;
    let digitalIncomePaisa = 0;

    const incomeEntries: CashbookEntry[] = receiptRes.receipts.map((rcpt) => {
      totalIncomePaisa += rcpt.amountReceivedPaisa;
      if (rcpt.paymentMethod === 'cash') cashIncomePaisa += rcpt.amountReceivedPaisa;
      else digitalIncomePaisa += rcpt.amountReceivedPaisa;

      const particularsSummary =
        rcpt.feeItems && rcpt.feeItems.length > 0
          ? rcpt.feeItems.map((i) => i.labelBn).join(', ')
          : rcpt.tuitionMonthLabelBn
            ? `মাসিক ফি (${rcpt.tuitionMonthLabelBn})`
            : 'শিক্ষার্থী ফি আদায়';

      return {
        id: `cb-inc-${rcpt.id}`,
        entryType: 'income',
        dateIso: rcpt.paymentDateIso,
        referenceNo: `#${rcpt.receiptNumber}`,
        titleBn: particularsSummary,
        partyBn: `${rcpt.studentNameBn} (${rcpt.classNameBn})`,
        categoryOrMethodBn: PAYMENT_METHOD_BN[rcpt.paymentMethod] ?? rcpt.paymentMethod,
        amountPaisa: rcpt.amountReceivedPaisa,
        recordedByNameBn: rcpt.receiverNameBn,
      };
    });

    const expenseEntries: CashbookEntry[] = expenseRes.expenses.map((exp) => ({
      id: `cb-exp-${exp.id}`,
      entryType: 'expense',
      dateIso: `${exp.expenseDate}T12:00:00+06:00`,
      referenceNo: exp.voucherNumber,
      titleBn: exp.titleBn,
      partyBn: exp.paidToBn || EXPENSE_CATEGORY_LABELS[exp.category],
      categoryOrMethodBn: `${EXPENSE_CATEGORY_LABELS[exp.category]} (${
        PAYMENT_METHOD_BN[exp.paymentMethod] ?? exp.paymentMethod
      })`,
      amountPaisa: exp.amountPaisa,
      recordedByNameBn: exp.recordedByNameBn,
    }));

    const entries = [...incomeEntries, ...expenseEntries].sort((a, b) =>
      b.dateIso.localeCompare(a.dateIso)
    );

    return {
      dateFrom,
      dateTo,
      totalIncomePaisa,
      cashIncomePaisa,
      digitalIncomePaisa,
      totalExpensePaisa: expenseRes.summary.totalExpensePaisa,
      cashExpensePaisa: expenseRes.summary.cashExpensePaisa,
      digitalExpensePaisa: expenseRes.summary.digitalExpensePaisa,
      netBalancePaisa: totalIncomePaisa - expenseRes.summary.totalExpensePaisa,
      netCashInHandPaisa: cashIncomePaisa - expenseRes.summary.cashExpensePaisa,
      incomeCount: incomeEntries.length,
      expenseCount: expenseEntries.length,
      expenseByCategory: expenseRes.summary.byCategory,
      entries,
    };
  }
}

export const expenseBackendStore = new ExpenseBackendStore();
