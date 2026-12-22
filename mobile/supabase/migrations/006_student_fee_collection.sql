-- Madrasa Fee Manager — Student Fee Collection Module (Multi-Month & Partial Payments)
-- Enforces:
--   1. Payment methods: cash, bkash, nagad, bank, other (+ legacy rocket)
--   2. Every payment is linked to explicit per-invoice payment_allocations
--   3. Never allocates more than an invoice's outstanding balance
--   4. Never allocates more than the payment amount
--   5. Unallocated remainder recorded in student_credits ONLY when explicitly enabled
--   6. Atomic PostgreSQL transaction RPC with deterministic FOR UPDATE row locking
--   7. Idempotency key prevents duplicate payment submissions
--   8. Immutable ledger: accountants and all users are strictly blocked from deleting/updating payments

-- 1. Extend payment_method_enum with 'other' if not present
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'payment_method_enum'
      AND e.enumlabel = 'other'
  ) THEN
    ALTER TYPE public.payment_method_enum ADD VALUE 'other';
  END IF;
END $$;

-- Allow multi-invoice payments where invoice_id references the primary (earliest) allocated invoice
ALTER TABLE public.payments
  ALTER COLUMN invoice_id DROP NOT NULL;

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS unallocated_credit_paisa BIGINT NOT NULL DEFAULT 0 CHECK (unallocated_credit_paisa >= 0),
  ADD COLUMN IF NOT EXISTS allocated_total_paisa BIGINT NOT NULL DEFAULT 0 CHECK (allocated_total_paisa >= 0);

-- 2. Immutable Payment Allocations Table (Links Every Payment to One or More Monthly Invoices)
CREATE TABLE IF NOT EXISTS public.payment_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id UUID NOT NULL REFERENCES public.payments(id) ON DELETE RESTRICT,
  invoice_id UUID NOT NULL REFERENCES public.monthly_invoices(id) ON DELETE RESTRICT,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  allocated_paisa BIGINT NOT NULL CHECK (allocated_paisa > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (payment_id, invoice_id)
);

CREATE INDEX IF NOT EXISTS idx_payment_allocations_payment
  ON public.payment_allocations (payment_id);
CREATE INDEX IF NOT EXISTS idx_payment_allocations_invoice
  ON public.payment_allocations (invoice_id);
CREATE INDEX IF NOT EXISTS idx_payment_allocations_student
  ON public.payment_allocations (student_id, created_at DESC);

-- 3. Explicit Student Credit Ledger (Append-Only; Created Only When Explicitly Approved)
CREATE TABLE IF NOT EXISTS public.student_credits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  payment_id UUID NOT NULL REFERENCES public.payments(id) ON DELETE RESTRICT,
  credit_paisa BIGINT NOT NULL CHECK (credit_paisa > 0),
  note_bn TEXT,
  created_by UUID REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_student_credits_student
  ON public.student_credits (student_id, created_at DESC);

-- 4. Immutability Triggers: Block UPDATE / DELETE on payment_allocations & student_credits
DROP TRIGGER IF EXISTS trg_payment_allocations_no_delete ON public.payment_allocations;
CREATE TRIGGER trg_payment_allocations_no_delete
BEFORE DELETE ON public.payment_allocations
FOR EACH ROW EXECUTE FUNCTION public.prevent_payment_mutation();

DROP TRIGGER IF EXISTS trg_payment_allocations_no_update ON public.payment_allocations;
CREATE TRIGGER trg_payment_allocations_no_update
BEFORE UPDATE ON public.payment_allocations
FOR EACH ROW EXECUTE FUNCTION public.prevent_payment_mutation();

DROP TRIGGER IF EXISTS trg_student_credits_no_delete ON public.student_credits;
CREATE TRIGGER trg_student_credits_no_delete
BEFORE DELETE ON public.student_credits
FOR EACH ROW EXECUTE FUNCTION public.prevent_payment_mutation();

DROP TRIGGER IF EXISTS trg_student_credits_no_update ON public.student_credits;
CREATE TRIGGER trg_student_credits_no_update
BEFORE UPDATE ON public.student_credits
FOR EACH ROW EXECUTE FUNCTION public.prevent_payment_mutation();

-- 5. Enable & Force Row Level Security (Accountants Can Collect & Read, NEVER Delete/Update)
ALTER TABLE public.payment_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_allocations FORCE ROW LEVEL SECURITY;

ALTER TABLE public.student_credits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_credits FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "payment_allocations_read_active" ON public.payment_allocations;
CREATE POLICY "payment_allocations_read_active"
ON public.payment_allocations
FOR SELECT
TO authenticated
USING (public.is_active_user());

DROP POLICY IF EXISTS "payment_allocations_insert_collector" ON public.payment_allocations;
CREATE POLICY "payment_allocations_insert_collector"
ON public.payment_allocations
FOR INSERT
TO authenticated
WITH CHECK (public.is_admin_or_accountant());

DROP POLICY IF EXISTS "student_credits_read_active" ON public.student_credits;
CREATE POLICY "student_credits_read_active"
ON public.student_credits
FOR SELECT
TO authenticated
USING (public.is_active_user());

DROP POLICY IF EXISTS "student_credits_insert_collector" ON public.student_credits;
CREATE POLICY "student_credits_insert_collector"
ON public.student_credits
FOR INSERT
TO authenticated
WITH CHECK (public.is_admin_or_accountant());

-- 6. Atomic Transactional RPC: Collect Student Fee Across One or Multiple Monthly Invoices
CREATE OR REPLACE FUNCTION public.collect_student_fee_tx(
  p_student_id UUID,
  p_invoice_ids UUID[],
  p_amount_paisa BIGINT,
  p_payment_method public.payment_method_enum,
  p_transaction_ref TEXT DEFAULT NULL,
  p_note_bn TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL,
  p_allow_excess_as_credit BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing public.payments%ROWTYPE;
  v_student public.students%ROWTYPE;
  v_inv RECORD;
  v_payment_id UUID := gen_random_uuid();
  v_receipt_no TEXT;
  v_remaining_payment BIGINT := p_amount_paisa;
  v_invoice_due BIGINT;
  v_alloc BIGINT;
  v_total_allocated BIGINT := 0;
  v_credit_added BIGINT := 0;
  v_primary_invoice_id UUID := NULL;
  v_new_paid BIGINT;
  v_new_status public.invoice_status_enum;
  v_alloc_items JSONB := '[]'::JSONB;
  v_selected_count INTEGER := 0;
BEGIN
  -- RBAC: Only active Admin or Accountant can collect fees
  IF auth.uid() IS NULL OR NOT public.is_admin_or_accountant() THEN
    RAISE EXCEPTION 'অনুমতি নেই: শুধুমাত্র অ্যাডমিন বা হিসাবরক্ষক ফি গ্রহণ করতে পারবেন।';
  END IF;

  IF p_idempotency_key IS NULL OR LENGTH(TRIM(p_idempotency_key)) < 8 THEN
    RAISE EXCEPTION 'ডুপ্লিকেট পেমেন্ট প্রতিরোধে বৈধ আইডেমপোটেন্সি কী আবশ্যক।';
  END IF;

  -- Idempotency check: return existing receipt & allocations if already submitted
  SELECT * INTO v_existing
  FROM public.payments
  WHERE idempotency_key = TRIM(p_idempotency_key);

  IF FOUND THEN
    RETURN jsonb_build_object(
      'duplicateReplayed', TRUE,
      'paymentId', v_existing.id,
      'receiptNumber', v_existing.receipt_number,
      'studentId', v_existing.student_id,
      'amountPaisa', v_existing.amount_paisa,
      'allocatedTotalPaisa', v_existing.allocated_total_paisa,
      'creditAddedPaisa', v_existing.unallocated_credit_paisa,
      'paymentMethod', v_existing.payment_method,
      'transactionRef', v_existing.transaction_ref,
      'recordedAtIso', v_existing.recorded_at
    );
  END IF;

  IF p_amount_paisa IS NULL OR p_amount_paisa <= 0 THEN
    RAISE EXCEPTION 'আদায়কৃত টাকার পরিমাণ শূন্যের চেয়ে বেশি হতে হবে।';
  END IF;

  IF p_invoice_ids IS NULL OR COALESCE(array_length(p_invoice_ids, 1), 0) = 0 THEN
    RAISE EXCEPTION 'অন্তত একটি বকেয়া মাসিক বিল নির্বাচন করুন।';
  END IF;

  IF p_payment_method IN ('bkash', 'nagad', 'bank', 'rocket')
     AND LENGTH(TRIM(COALESCE(p_transaction_ref, ''))) < 4 THEN
    RAISE EXCEPTION 'ডিজিটাল বা ব্যাংক পেমেন্টের জন্য বৈধ ট্রানজেকশন আইডি আবশ্যক।';
  END IF;

  SELECT * INTO v_student FROM public.students WHERE id = p_student_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'শিক্ষার্থী পাওয়া যায়নি।';
  END IF;

  -- Unique receipt number
  v_receipt_no := 'RCPT-' || TO_CHAR(NOW(), 'YYYYMM') || '-' ||
    UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 6));

  -- Lock all selected invoices in deterministic chronological order (prevents deadlocks & race conditions)
  FOR v_inv IN
    SELECT *
    FROM public.monthly_invoices
    WHERE id = ANY(p_invoice_ids)
      AND student_id = p_student_id
    ORDER BY billing_month ASC, id ASC
    FOR UPDATE
  LOOP
    v_selected_count := v_selected_count + 1;
    v_invoice_due := GREATEST(0, v_inv.net_payable_paisa - v_inv.total_paid_paisa);

    IF v_invoice_due <= 0 THEN
      CONTINUE;
    END IF;

    IF v_remaining_payment <= 0 THEN
      EXIT;
    END IF;

    -- Financial Rule: Never allocate more than invoice outstanding balance OR remaining payment
    v_alloc := LEAST(v_invoice_due, v_remaining_payment);

    IF v_primary_invoice_id IS NULL THEN
      v_primary_invoice_id := v_inv.id;
    END IF;

    v_remaining_payment := v_remaining_payment - v_alloc;
    v_total_allocated := v_total_allocated + v_alloc;
    v_new_paid := v_inv.total_paid_paisa + v_alloc;

    IF v_new_paid >= v_inv.net_payable_paisa THEN
      v_new_status := 'paid';
    ELSIF v_new_paid > 0 THEN
      v_new_status := 'partial';
    ELSE
      v_new_status := 'unpaid';
    END IF;

    v_alloc_items := v_alloc_items || jsonb_build_array(
      jsonb_build_object(
        'invoiceId', v_inv.id,
        'billingMonth', v_inv.billing_month,
        'allocatedPaisa', v_alloc,
        'previousPaidPaisa', v_inv.total_paid_paisa,
        'newPaidPaisa', v_new_paid,
        'remainingDuePaisa', GREATEST(0, v_inv.net_payable_paisa - v_new_paid),
        'newStatus', v_new_status
      )
    );
  END LOOP;

  IF v_selected_count = 0 OR v_total_allocated <= 0 THEN
    RAISE EXCEPTION 'নির্বাচিত বিলগুলোতে কোনো বকেয়া অবশিষ্ট নেই।';
  END IF;

  -- Unallocated money rule: reject unless explicitly allowed as student credit
  IF v_remaining_payment > 0 THEN
    IF NOT COALESCE(p_allow_excess_as_credit, FALSE) THEN
      RAISE EXCEPTION 'প্রদেয় টাকা নির্বাচিত বিলগুলোর মোট বকেয়ার চেয়ে বেশি হতে পারবে না। অতিরিক্ত টাকা অগ্রিম ক্রেডিট হিসেবে রাখতে চাইলে সংশ্লিষ্ট বিকল্পটি চালু করুন।';
    END IF;
    v_credit_added := v_remaining_payment;
  END IF;

  -- 1) Insert immutable payment record
  INSERT INTO public.payments (
    id,
    receipt_number,
    invoice_id,
    student_id,
    entry_type,
    amount_paisa,
    allocated_total_paisa,
    unallocated_credit_paisa,
    payment_method,
    transaction_ref,
    note_bn,
    idempotency_key,
    recorded_by
  ) VALUES (
    v_payment_id,
    v_receipt_no,
    v_primary_invoice_id,
    p_student_id,
    'payment',
    p_amount_paisa,
    v_total_allocated,
    v_credit_added,
    p_payment_method,
    NULLIF(TRIM(COALESCE(p_transaction_ref, '')), ''),
    NULLIF(TRIM(COALESCE(p_note_bn, '')), ''),
    TRIM(p_idempotency_key),
    auth.uid()
  );

  -- 2) Insert per-invoice allocations & update invoice balances atomically
  FOR v_inv IN
    SELECT
      (elem->>'invoiceId')::UUID AS invoice_id,
      (elem->>'allocatedPaisa')::BIGINT AS allocated_paisa,
      (elem->>'newPaidPaisa')::BIGINT AS new_paid_paisa,
      (elem->>'newStatus')::public.invoice_status_enum AS new_status
    FROM jsonb_array_elements(v_alloc_items) AS elem
  LOOP
    INSERT INTO public.payment_allocations (
      payment_id,
      invoice_id,
      student_id,
      allocated_paisa
    ) VALUES (
      v_payment_id,
      v_inv.invoice_id,
      p_student_id,
      v_inv.allocated_paisa
    );

    UPDATE public.monthly_invoices
    SET total_paid_paisa = v_inv.new_paid_paisa,
        status = v_inv.new_status,
        updated_at = NOW()
    WHERE id = v_inv.invoice_id;
  END LOOP;

  -- 3) Record explicit student credit if approved
  IF v_credit_added > 0 THEN
    INSERT INTO public.student_credits (
      student_id,
      payment_id,
      credit_paisa,
      note_bn,
      created_by
    ) VALUES (
      p_student_id,
      v_payment_id,
      v_credit_added,
      COALESCE(NULLIF(TRIM(COALESCE(p_note_bn, '')), ''), 'অতিরিক্ত প্রদত্ত ফি অগ্রিম ক্রেডিট হিসেবে সংরক্ষিত'),
      auth.uid()
    );
  END IF;

  RETURN jsonb_build_object(
    'duplicateReplayed', FALSE,
    'paymentId', v_payment_id,
    'receiptNumber', v_receipt_no,
    'studentId', p_student_id,
    'amountPaisa', p_amount_paisa,
    'allocatedTotalPaisa', v_total_allocated,
    'creditAddedPaisa', v_credit_added,
    'paymentMethod', p_payment_method,
    'transactionRef', NULLIF(TRIM(COALESCE(p_transaction_ref, '')), ''),
    'allocations', v_alloc_items,
    'recordedAtIso', NOW()
  );
END;
$$;

-- Lock down execute privileges
REVOKE ALL ON FUNCTION public.collect_student_fee_tx(UUID, UUID[], BIGINT, public.payment_method_enum, TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.collect_student_fee_tx(UUID, UUID[], BIGINT, public.payment_method_enum, TEXT, TEXT, TEXT, BOOLEAN) TO authenticated;
