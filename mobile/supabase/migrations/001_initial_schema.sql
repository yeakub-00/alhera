-- Madrasa Fee Manager — Initial PostgreSQL Schema (Supabase)
-- Enforces:
--   1. Custom student-wise monthly fees (integer paisa precision)
--   2. Append-only immutable payment ledger (DELETE & UPDATE blocked by trigger)
--   3. Atomic PostgreSQL transaction RPC with row-level locking

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TYPE payment_method_enum AS ENUM ('cash', 'bkash', 'nagad', 'rocket', 'bank');
CREATE TYPE ledger_entry_type_enum AS ENUM ('payment', 'reversal');
CREATE TYPE invoice_status_enum AS ENUM ('unpaid', 'partial', 'paid');

-- 1. Students & Custom Student-Wise Monthly Fee Configuration
CREATE TABLE IF NOT EXISTS public.students (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_code TEXT NOT NULL UNIQUE,
  full_name_bn TEXT NOT NULL,
  guardian_name_bn TEXT NOT NULL,
  guardian_phone TEXT NOT NULL,
  class_name_bn TEXT NOT NULL,
  section_name_bn TEXT NOT NULL DEFAULT '',
  is_residential BOOLEAN NOT NULL DEFAULT FALSE,
  custom_monthly_fee_paisa BIGINT NOT NULL CHECK (custom_monthly_fee_paisa >= 0),
  custom_boarding_fee_paisa BIGINT NOT NULL DEFAULT 0 CHECK (custom_boarding_fee_paisa >= 0),
  waiver_paisa BIGINT NOT NULL DEFAULT 0 CHECK (waiver_paisa >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Monthly Student Invoices (Snapshot of custom fee for each YYYY-MM billing cycle)
CREATE TABLE IF NOT EXISTS public.monthly_invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  invoice_month TEXT NOT NULL CHECK (invoice_month ~ '^\d{4}-\d{2}$'),
  gross_fee_paisa BIGINT NOT NULL CHECK (gross_fee_paisa >= 0),
  waiver_paisa BIGINT NOT NULL DEFAULT 0 CHECK (waiver_paisa >= 0),
  net_payable_paisa BIGINT GENERATED ALWAYS AS (GREATEST(0, gross_fee_paisa - waiver_paisa)) STORED,
  total_paid_paisa BIGINT NOT NULL DEFAULT 0 CHECK (total_paid_paisa >= 0),
  status invoice_status_enum NOT NULL DEFAULT 'unpaid',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (student_id, invoice_month)
);

-- 3. Immutable Append-Only Payment Ledger (NEVER DELETE OR UPDATE ROWS)
CREATE TABLE IF NOT EXISTS public.payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_number TEXT NOT NULL UNIQUE,
  invoice_id UUID NOT NULL REFERENCES public.monthly_invoices(id) ON DELETE RESTRICT,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  entry_type ledger_entry_type_enum NOT NULL DEFAULT 'payment',
  amount_paisa BIGINT NOT NULL CHECK (amount_paisa > 0),
  payment_method payment_method_enum NOT NULL,
  transaction_ref TEXT,
  note_bn TEXT,
  reverses_payment_id UUID REFERENCES public.payments(id) ON DELETE RESTRICT,
  idempotency_key TEXT NOT NULL UNIQUE,
  recorded_by UUID NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_invoices_month ON public.monthly_invoices (invoice_month);
CREATE INDEX IF NOT EXISTS idx_payments_student ON public.payments (student_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_invoice ON public.payments (invoice_id);

-- Rule #7: Database-enforced immutability trigger — payment history can never be deleted or modified
CREATE OR REPLACE FUNCTION public.prevent_payment_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Payment ledger is immutable. Record a reversal entry instead of modifying or deleting payment history.';
END;
$$;

DROP TRIGGER IF EXISTS trg_payments_no_delete ON public.payments;
CREATE TRIGGER trg_payments_no_delete
BEFORE DELETE ON public.payments
FOR EACH ROW EXECUTE FUNCTION public.prevent_payment_mutation();

DROP TRIGGER IF EXISTS trg_payments_no_update ON public.payments;
CREATE TRIGGER trg_payments_no_update
BEFORE UPDATE ON public.payments
FOR EACH ROW EXECUTE FUNCTION public.prevent_payment_mutation();

-- Rule #6: Atomic transactional RPC for recording a student payment with row-level locking
CREATE OR REPLACE FUNCTION public.record_student_payment_tx(
  p_invoice_id UUID,
  p_amount_paisa BIGINT,
  p_payment_method payment_method_enum,
  p_transaction_ref TEXT,
  p_note_bn TEXT,
  p_idempotency_key TEXT
)
RETURNS public.payments
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_invoice public.monthly_invoices%ROWTYPE;
  v_existing public.payments%ROWTYPE;
  v_inserted public.payments%ROWTYPE;
  v_new_total_paid BIGINT;
  v_new_status invoice_status_enum;
  v_receipt_no TEXT;
BEGIN
  IF p_amount_paisa <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero.';
  END IF;

  -- Idempotency check to prevent duplicate submissions on unstable Android networks
  SELECT * INTO v_existing FROM public.payments WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    RETURN v_existing;
  END IF;

  -- Lock invoice row for the duration of this transaction
  SELECT * INTO v_invoice
  FROM public.monthly_invoices
  WHERE id = p_invoice_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Monthly invoice not found.';
  END IF;

  v_new_total_paid := v_invoice.total_paid_paisa + p_amount_paisa;
  IF v_new_total_paid >= v_invoice.net_payable_paisa THEN
    v_new_status := 'paid';
  ELSIF v_new_total_paid > 0 THEN
    v_new_status := 'partial';
  ELSE
    v_new_status := 'unpaid';
  END IF;

  v_receipt_no := 'RCPT-' || TO_CHAR(NOW(), 'YYYYMM') || '-' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 6));

  INSERT INTO public.payments (
    receipt_number,
    invoice_id,
    student_id,
    entry_type,
    amount_paisa,
    payment_method,
    transaction_ref,
    note_bn,
    idempotency_key,
    recorded_by
  ) VALUES (
    v_receipt_no,
    v_invoice.id,
    v_invoice.student_id,
    'payment',
    p_amount_paisa,
    p_payment_method,
    NULLIF(TRIM(COALESCE(p_transaction_ref, '')), ''),
    NULLIF(TRIM(COALESCE(p_note_bn, '')), ''),
    p_idempotency_key,
    COALESCE(auth.uid(), '00000000-0000-0000-0000-000000000000'::UUID)
  )
  RETURNING * INTO v_inserted;

  UPDATE public.monthly_invoices
  SET total_paid_paisa = v_new_total_paid,
      status = v_new_status,
      updated_at = NOW()
  WHERE id = v_invoice.id;

  RETURN v_inserted;
END;
$$;
