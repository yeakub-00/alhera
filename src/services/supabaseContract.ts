import type {
  PaisaAmount,
  PaymentLedgerEntry,
  PaymentMethod,
  StudentFeeConfig,
} from '../types';

/**
 * Typed PostgreSQL / Supabase repository contract for Phase 2 implementation.
 * Every mutating financial operation executes inside an atomic PostgreSQL RPC transaction.
 */
export interface RecordPaymentTransactionParams {
  readonly studentId: string;
  readonly invoiceMonth: string;
  readonly amountPaisa: PaisaAmount;
  readonly paymentMethod: PaymentMethod;
  readonly transactionRef: string | null;
  readonly noteBn: string | null;
  readonly idempotencyKey: string;
}

export interface ReversePaymentTransactionParams {
  readonly originalPaymentId: string;
  readonly reasonBn: string;
}

export interface MadrasaFinanceRepository {
  listActiveStudents(): Promise<StudentFeeConfig[]>;
  listMonthlyLedger(invoiceMonth: string): Promise<PaymentLedgerEntry[]>;
  recordPaymentTx(params: RecordPaymentTransactionParams): Promise<PaymentLedgerEntry>;
  reversePaymentTx(params: ReversePaymentTransactionParams): Promise<PaymentLedgerEntry>;
}
