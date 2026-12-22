-- ============================================================================
-- Madrasa Fee Manager (মাদ্রাসা ফি ম্যানেজার)
-- Migration 008: Immutable Receipt Management & Madrasa Profile Branding
-- Guarantees:
--  1. Receipts are ONLY created for already-saved rows in public.payments
--     (FOREIGN KEY payment_id REFERENCES public.payments(id) ON DELETE RESTRICT).
--  2. Issued receipts store complete point-in-time institutional & financial
--     snapshots (including student remaining balance after payment) so every
--     receipt remains 100% reproducible years later even if fees or addresses change.
--  3. payment_receipts is strictly append-only (UPDATE & DELETE blocked by trigger).
-- ============================================================================

-- 1. Single-Madrasa Institutional Profile (Name, Logo Key, Address, Phone)
CREATE TABLE IF NOT EXISTS public.madrasa_profile (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  madrasa_name_bn TEXT NOT NULL,
  madrasa_tagline_bn TEXT NOT NULL DEFAULT 'দ্বীনি ও আধুনিক শিক্ষার সমন্বিত প্রতিষ্ঠান',
  address_bn TEXT NOT NULL,
  phone_bn TEXT NOT NULL,
  email TEXT,
  logo_variant TEXT NOT NULL DEFAULT 'crest-emerald',
  footer_note_bn TEXT NOT NULL DEFAULT 'এই রসিদটি কম্পিউটার সিস্টেমে সংরক্ষিত এবং স্থায়ীভাবে পুনরুৎপাদনযোগ্য।',
  updated_by UUID REFERENCES auth.users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.madrasa_profile (
  id,
  madrasa_name_bn,
  madrasa_tagline_bn,
  address_bn,
  phone_bn,
  email
)
VALUES (
  1,
  'জামিয়া দারুল উলুম আল-ইসলামিয়া মাদ্রাসা',
  'হিফজ, নূরানী ও কিতাব বিভাগ · প্রতিষ্ঠিত ২০০৮ খ্রি.',
  'বাড়ি ১৪, রোড ০৩, মসজিদ মার্কেট রোড, যাত্রাবাড়ী, ঢাকা-১২০৪',
  '০১৭১১-০০০০০১, ০১৮১২-০০০০০২',
  'office@madrasa.bd'
)
ON CONFLICT (id) DO NOTHING;

-- 2. Immutable Issued Receipts Snapshot Table
CREATE TABLE IF NOT EXISTS public.payment_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id UUID NOT NULL UNIQUE REFERENCES public.payments(id) ON DELETE RESTRICT,
  receipt_number TEXT NOT NULL UNIQUE,

  -- Madrasa snapshot at time of issue
  madrasa_name_bn TEXT NOT NULL,
  madrasa_tagline_bn TEXT NOT NULL,
  madrasa_address_bn TEXT NOT NULL,
  madrasa_phone_bn TEXT NOT NULL,
  logo_variant TEXT NOT NULL DEFAULT 'crest-emerald',
  footer_note_bn TEXT NOT NULL,

  -- Student snapshot at time of issue
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  student_code TEXT NOT NULL,
  student_name_bn TEXT NOT NULL,
  father_name_bn TEXT NOT NULL DEFAULT '',
  class_name_bn TEXT NOT NULL,

  -- Payment & billing months snapshot
  payment_date TIMESTAMPTZ NOT NULL,
  billing_months JSONB NOT NULL DEFAULT '[]'::jsonb,
  allocations_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
  amount_received_paisa INTEGER NOT NULL CHECK (amount_received_paisa > 0),
  allocated_total_paisa INTEGER NOT NULL CHECK (allocated_total_paisa >= 0),
  credit_added_paisa INTEGER NOT NULL DEFAULT 0 CHECK (credit_added_paisa >= 0),
  payment_method TEXT NOT NULL,
  transaction_ref TEXT,
  note_bn TEXT,

  -- Exact student remaining balance immediately after this payment was committed
  remaining_balance_paisa INTEGER NOT NULL DEFAULT 0 CHECK (remaining_balance_paisa >= 0),

  -- Receiver snapshot
  receiver_user_id UUID REFERENCES auth.users(id),
  receiver_name_bn TEXT NOT NULL,

  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_receipts_student_issued
  ON public.payment_receipts (student_id, issued_at DESC);

CREATE INDEX IF NOT EXISTS idx_payment_receipts_date
  ON public.payment_receipts (payment_date DESC);

-- 3. Strict Immutability Trigger (Receipts can NEVER be modified or deleted)
CREATE OR REPLACE FUNCTION public.prevent_payment_receipt_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'সংরক্ষিত রসিদ পরিবর্তন বা মুছে ফেলা নিষিদ্ধ (অপরিবর্তনীয় আর্থিক প্রমাণপত্র)।';
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_payment_receipts ON public.payment_receipts;
CREATE TRIGGER trg_protect_payment_receipts
  BEFORE UPDATE OR DELETE ON public.payment_receipts
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_payment_receipt_mutation();

-- 4. Enable & Force Row-Level Security
ALTER TABLE public.madrasa_profile ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.madrasa_profile FORCE ROW LEVEL SECURITY;

ALTER TABLE public.payment_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_receipts FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS madrasa_profile_select_auth ON public.madrasa_profile;
CREATE POLICY madrasa_profile_select_auth
  ON public.madrasa_profile
  FOR SELECT
  TO authenticated
  USING (public.get_my_role() IN ('admin', 'accountant', 'viewer'));

DROP POLICY IF EXISTS madrasa_profile_update_admin ON public.madrasa_profile;
CREATE POLICY madrasa_profile_update_admin
  ON public.madrasa_profile
  FOR UPDATE
  TO authenticated
  USING (public.get_my_role() = 'admin')
  WITH CHECK (public.get_my_role() = 'admin');

DROP POLICY IF EXISTS payment_receipts_select_auth ON public.payment_receipts;
CREATE POLICY payment_receipts_select_auth
  ON public.payment_receipts
  FOR SELECT
  TO authenticated
  USING (public.get_my_role() IN ('admin', 'accountant', 'viewer'));

DROP POLICY IF EXISTS payment_receipts_insert_collector ON public.payment_receipts;
CREATE POLICY payment_receipts_insert_collector
  ON public.payment_receipts
  FOR INSERT
  TO authenticated
  WITH CHECK (public.get_my_role() IN ('admin', 'accountant'));

-- 5. Transactional RPC: Issue or Reproduce Immutable Receipt ONLY for a Saved Payment
CREATE OR REPLACE FUNCTION public.get_or_issue_payment_receipt_tx(
  p_payment_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role TEXT;
  v_existing public.payment_receipts%ROWTYPE;
  v_payment public.payments%ROWTYPE;
  v_student public.students%ROWTYPE;
  v_profile public.madrasa_profile%ROWTYPE;
  v_receiver_name TEXT;
  v_billing_months JSONB;
  v_alloc_snapshot JSONB;
  v_remaining_balance INTEGER;
  v_inserted public.payment_receipts%ROWTYPE;
BEGIN
  v_role := public.get_my_role();
  IF v_role IS NULL OR v_role NOT IN ('admin', 'accountant', 'viewer') THEN
    RAISE EXCEPTION 'অনুমতি নেই: রসিদ দেখার জন্য সক্রিয় লগইন প্রয়োজন।';
  END IF;

  -- Return existing immutable receipt snapshot if already issued (100% reproducible)
  SELECT * INTO v_existing
  FROM public.payment_receipts
  WHERE payment_id = p_payment_id;

  IF FOUND THEN
    RETURN to_jsonb(v_existing);
  END IF;

  -- Verify the payment ACTUALLY EXISTS in public.payments before issuing a receipt
  SELECT * INTO v_payment
  FROM public.payments
  WHERE id = p_payment_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'পেমেন্ট ডাটাবেসে সংরক্ষিত না হওয়া পর্যন্ত রসিদ তৈরি করা যাবে না।';
  END IF;

  IF v_role NOT IN ('admin', 'accountant') THEN
    RAISE EXCEPTION 'অনুমতি নেই: নতুন রসিদ ইস্যু করার অধিকার নেই।';
  END IF;

  SELECT * INTO v_student FROM public.students WHERE id = v_payment.student_id;
  SELECT * INTO v_profile FROM public.madrasa_profile WHERE id = 1;

  SELECT COALESCE(full_name_bn, 'হিসাবরক্ষক')
  INTO v_receiver_name
  FROM public.user_profiles
  WHERE id = v_payment.recorded_by;

  -- Collect itemized billing months & allocations linked to this saved payment
  SELECT
    COALESCE(jsonb_agg(mi.billing_month::text ORDER BY mi.billing_month ASC), '[]'::jsonb),
    COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'invoiceId', pa.invoice_id,
          'billingMonth', mi.billing_month::text,
          'invoiceMonth', mi.invoice_month,
          'allocatedPaisa', pa.allocated_paisa,
          'remainingDueAfterPaisa', GREATEST(0, mi.net_payable_paisa - mi.total_paid_paisa),
          'newStatus', mi.status
        )
        ORDER BY mi.billing_month ASC
      ),
      '[]'::jsonb
    )
  INTO v_billing_months, v_alloc_snapshot
  FROM public.payment_allocations pa
  JOIN public.monthly_invoices mi ON mi.id = pa.invoice_id
  WHERE pa.payment_id = v_payment.id;

  -- Compute student's exact remaining balance across all non-fully-waived invoices
  SELECT COALESCE(
    SUM(
      GREATEST(
        0,
        mi.net_payable_paisa
        - COALESCE((SELECT SUM(pa2.allocated_paisa) FROM public.payment_allocations pa2 WHERE pa2.invoice_id = mi.id), 0)
        + COALESCE((SELECT SUM(rev.reversal_paisa) FROM public.invoice_refund_reversals rev WHERE rev.invoice_id = mi.id), 0)
      )
    ),
    0
  )::INTEGER
  INTO v_remaining_balance
  FROM public.monthly_invoices mi
  WHERE mi.student_id = v_payment.student_id
    AND mi.net_payable_paisa > 0;

  INSERT INTO public.payment_receipts (
    payment_id,
    receipt_number,
    madrasa_name_bn,
    madrasa_tagline_bn,
    madrasa_address_bn,
    madrasa_phone_bn,
    logo_variant,
    footer_note_bn,
    student_id,
    student_code,
    student_name_bn,
    father_name_bn,
    class_name_bn,
    payment_date,
    billing_months,
    allocations_snapshot,
    amount_received_paisa,
    allocated_total_paisa,
    credit_added_paisa,
    payment_method,
    transaction_ref,
    note_bn,
    remaining_balance_paisa,
    receiver_user_id,
    receiver_name_bn
  )
  VALUES (
    v_payment.id,
    v_payment.receipt_number,
    v_profile.madrasa_name_bn,
    v_profile.madrasa_tagline_bn,
    v_profile.address_bn,
    v_profile.phone_bn,
    v_profile.logo_variant,
    v_profile.footer_note_bn,
    v_student.id,
    v_student.student_code,
    v_student.full_name_bn,
    COALESCE(v_student.father_name_bn, ''),
    v_student.class_name_bn,
    v_payment.recorded_at,
    v_billing_months,
    v_alloc_snapshot,
    v_payment.amount_paisa,
    COALESCE(v_payment.allocated_total_paisa, v_payment.amount_paisa),
    COALESCE(v_payment.unallocated_credit_paisa, 0),
    v_payment.payment_method::text,
    v_payment.transaction_ref,
    v_payment.note_bn,
    v_remaining_balance,
    v_payment.recorded_by,
    COALESCE(v_receiver_name, 'হিসাবরক্ষক')
  )
  ON CONFLICT (payment_id) DO NOTHING
  RETURNING * INTO v_inserted;

  IF v_inserted.id IS NULL THEN
    SELECT * INTO v_inserted FROM public.payment_receipts WHERE payment_id = p_payment_id;
  END IF;

  RETURN to_jsonb(v_inserted);
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_or_issue_payment_receipt_tx(UUID) TO authenticated;
