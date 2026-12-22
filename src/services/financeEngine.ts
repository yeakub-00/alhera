import type {
  InvoiceStatus,
  MonthlyCollectionSummary,
  PaisaAmount,
  PaymentLedgerEntry,
  StudentFeeConfig,
  StudentMonthlyStatement,
} from '../types';

/**
 * Pure financial business logic engine.
 * Rule #3: Business logic stays strictly separate from UI components.
 * Rule #5: Never hardcode financial totals, balances, or percentages.
 * Rule #7: Payment history is append-only; reversals subtract from net collected without deleting rows.
 */
export function calculateNetMonthlyFeePaisa(student: StudentFeeConfig): PaisaAmount {
  const gross = student.customMonthlyFeePaisa + student.customBoardingFeePaisa;
  return Math.max(0, gross - student.waiverPaisa);
}

export function calculateNetPaidForStudentMonth(
  entries: readonly PaymentLedgerEntry[],
  studentId: string,
  invoiceMonth: string
): PaisaAmount {
  return entries
    .filter((entry) => entry.studentId === studentId && entry.invoiceMonth === invoiceMonth)
    .reduce<PaisaAmount>((sum, entry) => {
      if (entry.entryType === 'reversal') {
        return sum - entry.amountPaisa;
      }
      return sum + entry.amountPaisa;
    }, 0);
}

export function deriveInvoiceStatus(
  netPayablePaisa: PaisaAmount,
  totalPaidPaisa: PaisaAmount
): InvoiceStatus {
  if (netPayablePaisa === 0 || totalPaidPaisa >= netPayablePaisa) {
    return 'paid';
  }
  if (totalPaidPaisa > 0) {
    return 'partial';
  }
  return 'unpaid';
}

export function buildStudentMonthlyStatement(
  student: StudentFeeConfig,
  entries: readonly PaymentLedgerEntry[],
  invoiceMonth: string
): StudentMonthlyStatement {
  const grossMonthlyFeePaisa = student.customMonthlyFeePaisa + student.customBoardingFeePaisa;
  const netPayablePaisa = calculateNetMonthlyFeePaisa(student);
  const totalPaidPaisa = Math.max(
    0,
    calculateNetPaidForStudentMonth(entries, student.id, invoiceMonth)
  );
  const remainingDuePaisa = Math.max(0, netPayablePaisa - totalPaidPaisa);
  const status = deriveInvoiceStatus(netPayablePaisa, totalPaidPaisa);

  return {
    student,
    invoiceMonth,
    grossMonthlyFeePaisa,
    waiverPaisa: student.waiverPaisa,
    netPayablePaisa,
    totalPaidPaisa,
    remainingDuePaisa,
    status,
  };
}

export function summarizeMonthlyCollection(
  students: readonly StudentFeeConfig[],
  entries: readonly PaymentLedgerEntry[],
  invoiceMonth: string
): MonthlyCollectionSummary {
  const activeStudents = students.filter((student) => student.isActive);
  const statements = activeStudents.map((student) =>
    buildStudentMonthlyStatement(student, entries, invoiceMonth)
  );

  let paidCount = 0;
  let partialCount = 0;
  let unpaidCount = 0;
  let totalPayablePaisa = 0;
  let totalCollectedPaisa = 0;
  let totalDuePaisa = 0;

  for (const stmt of statements) {
    totalPayablePaisa += stmt.netPayablePaisa;
    totalCollectedPaisa += stmt.totalPaidPaisa;
    totalDuePaisa += stmt.remainingDuePaisa;

    if (stmt.status === 'paid') paidCount += 1;
    else if (stmt.status === 'partial') partialCount += 1;
    else unpaidCount += 1;
  }

  let cashCollectedPaisa = 0;
  let digitalCollectedPaisa = 0;

  for (const entry of entries) {
    if (entry.invoiceMonth !== invoiceMonth) continue;
    const signedAmount = entry.entryType === 'reversal' ? -entry.amountPaisa : entry.amountPaisa;
    if (entry.paymentMethod === 'cash') {
      cashCollectedPaisa += signedAmount;
    } else {
      digitalCollectedPaisa += signedAmount;
    }
  }

  const collectionPercent =
    totalPayablePaisa > 0 ? (totalCollectedPaisa / totalPayablePaisa) * 100 : 0;

  return {
    totalStudents: activeStudents.length,
    paidCount,
    partialCount,
    unpaidCount,
    totalPayablePaisa,
    totalCollectedPaisa,
    totalDuePaisa,
    cashCollectedPaisa: Math.max(0, cashCollectedPaisa),
    digitalCollectedPaisa: Math.max(0, digitalCollectedPaisa),
    collectionPercent,
  };
}
