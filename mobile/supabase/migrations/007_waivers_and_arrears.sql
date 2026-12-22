-- Madrasa Fee Manager — Fee Waiver & Arrears Management Module
-- Enforces:
--   1. Full & partial fee waivers with mandatory reason, effective billing month (YYYY-MM-01),
--      admin-only approval workflow, and immutable waiver history
--   2. Append-only invoice_refund_reversals ledger (never silently modifies historical payments/invoices)
--   3. Exact Arrears Calculation on Backend:
--        outstanding_balance = net_payable_paisa - successful_allocations_paisa + applicable_refund_reversals_paisa
--   4. Fully waived invoices (net_payable_paisa = 0 OR waiver_type_snapshot = 'full') are NEVER treated as unpaid
--   5. Strict RLS + SECURITY DEFINER RPCs with locked-down execute privileges

-- 1. Waiver Approval Status Enum
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'waiver_approval_status_enum') THEN
    CREATE TYPE public.waiver_approval_status_enum AS ENUM ('pending', 'approved', 'rejected');
  END IF;
END $$;

-- 2. Fee Waivers Table (Full & Partial Waivers with Admin Approval & Audit History)
CREATE TABLE IF NOT EXISTS public.fee_waivers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  class_name_snapshot_bn TEXT NOT NULL,
  waiver_type public.waiver_type_enum NOT NULL CHECK (waiver_type IN ('full', 'partial')),
  base_fee_paisa BIGINT NOT NULL CHECK (base_fee_paisa >= 0),
  waiver_paisa BIGINT NOT NULL CHECK (waiver_paisa > 0),
  net_after_waiver_paisa BIGINT GENERATED ALWAYS AS (GREATEST(0, base_fee_paisa - waiver_paisa)) STORED,
  effective_billing_month DATE NOT NULL CHECK (EXTRACT(DAY FROM effective_billing_month) = 1),
  reason_bn TEXT NOT NULL CHECK (LENGTH(TRIM(reason_bn)) >= 3),
  approval_status public.waiver_approval_status_enum NOT NULL DEFAULT 'pending',
  requested_by UUID REFERENCES public.user_profiles(id),
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decided_by UUID REFERENCES public.user_profiles(id),
  decided_at TIMESTAMPTZ,
  decision_note_bn TEXT,
  applied_schedule_id UUID REFERENCES public.student_fee_schedules(id) ON DELETE RESTRICT,
  CONSTRAINT chk_fee_waiver_bounds CHECK (waiver_paisa <= base_fee_paisa)
);

CREATE INDEX IF NOT EXISTS idx_fee_waivers_student_month
  ON public.fee_waivers (student_id, effective_billing_month DESC, requested_at DESC);
CREATE INDEX IF NOT EXISTS idx_fee_waivers_status
  ON public.fee_waivers (approval_status, effective_billing_month DESC);

-- Prevent deleting waivers or silently altering finalized (approved/rejected) waivers
CREATE OR REPLACE FUNCTION public.protect_fee_waiver_history()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ফি ছাড়ের ইতিহাস মুছে ফেলা যাবে না।';
  END IF;

  IF OLD.approval_status IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'চূড়ান্তকৃত (অনুমোদিত বা প্রত্যাখ্যাত) ফি ছাড়ের রেকর্ড পরিবর্তন করা যাবে না।';
  END IF;

  IF NEW.student_id IS DISTINCT FROM OLD.student_id
     OR NEW.waiver_type IS DISTINCT FROM OLD.waiver_type
     OR NEW.base_fee_paisa IS DISTINCT FROM OLD.base_fee_paisa
     OR NEW.waiver_paisa IS DISTINCT FROM OLD.waiver_paisa
     OR NEW.effective_billing_month IS DISTINCT FROM OLD.effective_billing_month
     OR NEW.reason_bn IS DISTINCT FROM OLD.reason_bn THEN
    RAISE EXCEPTION 'আবেদনকৃত ফি ছাড়ের মূল তথ্য নীরবে পরিবর্তন করা যাবে না।';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_fee_waiver_history ON public.fee_waivers;
CREATE TRIGGER trg_protect_fee_waiver_history
BEFORE UPDATE OR DELETE ON public.fee_waivers
FOR EACH ROW EXECUTE FUNCTION public.protect_fee_waiver_history();

-- 3. Append-Only Refund / Reversal Adjustments Linked to Invoices
CREATE TABLE IF NOT EXISTS public.invoice_refund_reversals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id UUID NOT NULL REFERENCES public.monthly_invoices(id) ON DELETE RESTRICT,
  payment_id UUID REFERENCES public.payments(id) ON DELETE RESTRICT,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  adjustment_type TEXT NOT NULL CHECK (adjustment_type IN ('refund', 'reversal')),
  amount_paisa BIGINT NOT NULL CHECK (amount_paisa > 0),
  reason_bn TEXT NOT NULL CHECK (LENGTH(TRIM(reason_bn)) >= 3),
  approved_by UUID REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_invoice_refund_reversals_invoice
  ON public.invoice_refund_reversals (invoice_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_invoice_refund_reversals_immutable ON public.invoice_refund_reversals;
CREATE TRIGGER trg_invoice_refund_reversals_immutable
BEFORE UPDATE OR DELETE ON public.invoice_refund_reversals
FOR EACH ROW EXECUTE FUNCTION public.prevent_payment_mutation();

-- 4. Enable & Force Row Level Security
ALTER TABLE public.fee_waivers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fee_waivers FORCE ROW LEVEL SECURITY;

ALTER TABLE public.invoice_refund_reversals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_refund_reversals FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "fee_waivers_read_active" ON public.fee_waivers;
CREATE POLICY "fee_waivers_read_active"
ON public.fee_waivers
FOR SELECT
TO authenticated
USING (public.is_active_user());

DROP POLICY IF EXISTS "fee_waivers_insert_collector" ON public.fee_waivers;
CREATE POLICY "fee_waivers_insert_collector"
ON public.fee_waivers
FOR INSERT
TO authenticated
WITH CHECK (public.is_admin_or_accountant());

DROP POLICY IF EXISTS "fee_waivers_update_admin_only" ON public.fee_waivers;
CREATE POLICY "fee_waivers_update_admin_only"
ON public.fee_waivers
FOR UPDATE
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "invoice_refund_reversals_read_active" ON public.invoice_refund_reversals;
CREATE POLICY "invoice_refund_reversals_read_active"
ON public.invoice_refund_reversals
FOR SELECT
TO authenticated
USING (public.is_active_user());

DROP POLICY IF EXISTS "invoice_refund_reversals_insert_admin_only" ON public.invoice_refund_reversals;
CREATE POLICY "invoice_refund_reversals_insert_admin_only"
ON public.invoice_refund_reversals
FOR INSERT
TO authenticated
WITH CHECK (public.is_admin());

-- 5. RPC: Submit Fee Waiver Request (Admin or Accountant; Admin May Auto-Approve Explicitly)
CREATE OR REPLACE FUNCTION public.request_fee_waiver_tx(
  p_student_id UUID,
  p_waiver_type public.waiver_type_enum,
  p_waiver_paisa BIGINT,
  p_effective_billing_month DATE,
  p_reason_bn TEXT,
  p_approve_immediately BOOLEAN DEFAULT FALSE
)
RETURNS public.fee_waivers
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_student public.students%ROWTYPE;
  v_target_ym TEXT;
  v_resolved RECORD;
  v_base_fee BIGINT;
  v_final_waiver BIGINT;
  v_inserted public.fee_waivers%ROWTYPE;
  v_schedule public.student_fee_schedules%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin_or_accountant() THEN
    RAISE EXCEPTION 'অনুমতি নেই: শুধুমাত্র অ্যাডমিন বা হিসাবরক্ষক ফি ছাড়ের আবেদন করতে পারবেন।';
  END IF;

  IF p_effective_billing_month IS NULL OR EXTRACT(DAY FROM p_effective_billing_month) <> 1 THEN
    RAISE EXCEPTION 'কার্যকর বিলিং মাস অবশ্যই মাসের প্রথম দিন (YYYY-MM-01) হতে হবে।';
  END IF;

  IF LENGTH(TRIM(COALESCE(p_reason_bn, ''))) < 3 THEN
    RAISE EXCEPTION 'ফি ছাড়ের সুস্পষ্ট কারণ উল্লেখ করুন।';
  END IF;

  IF p_waiver_type NOT IN ('full', 'partial') THEN
    RAISE EXCEPTION 'বৈধ ছাড়ের ধরন (পূর্ণ বা আংশিক) নির্বাচন করুন।';
  END IF;

  IF COALESCE(p_approve_immediately, FALSE) AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'অনুমতি নেই: শুধুমাত্র অ্যাডমিন সরাসরি ফি ছাড় অনুমোদন করতে পারবেন।';
  END IF;

  SELECT * INTO v_student FROM public.students WHERE id = p_student_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'শিক্ষার্থী পাওয়া যায়নি।';
  END IF;

  v_target_ym := TO_CHAR(p_effective_billing_month, 'YYYY-MM');

  SELECT * INTO v_resolved
  FROM public.resolve_student_monthly_fee(p_student_id, v_target_ym)
  LIMIT 1;

  v_base_fee := GREATEST(COALESCE(v_resolved.base_fee_paisa, 0), COALESCE(v_resolved.class_default_fee_paisa, 0));
  IF v_base_fee <= 0 THEN
    RAISE EXCEPTION 'এই শিক্ষার্থীর কার্যকর ভিত্তি মাসিক ফি শূন্য হওয়ায় নতুন ছাড় প্রযোজ্য নয়।';
  END IF;

  IF p_waiver_type = 'full' THEN
    v_final_waiver := v_base_fee;
  ELSE
    IF p_waiver_paisa IS NULL OR p_waiver_paisa <= 0 THEN
      RAISE EXCEPTION 'আংশিক ছাড়ের পরিমাণ শূন্যের চেয়ে বেশি হতে হবে।';
    END IF;
    IF p_waiver_paisa >= v_base_fee THEN
      RAISE EXCEPTION 'আংশিক ছাড় মূল ফি-এর কম হতে হবে; সম্পূর্ণ ছাড়ের জন্য "সম্পূর্ণ মওকুফ" নির্বাচন করুন।';
    END IF;
    v_final_waiver := p_waiver_paisa;
  END IF;

  INSERT INTO public.fee_waivers (
    student_id,
    class_name_snapshot_bn,
    waiver_type,
    base_fee_paisa,
    waiver_paisa,
    effective_billing_month,
    reason_bn,
    approval_status,
    requested_by
  ) VALUES (
    p_student_id,
    v_student.class_name_bn,
    p_waiver_type,
    v_base_fee,
    v_final_waiver,
    p_effective_billing_month,
    TRIM(p_reason_bn),
    'pending',
    auth.uid()
  )
  RETURNING * INTO v_inserted;

  IF COALESCE(p_approve_immediately, FALSE) AND public.is_admin() THEN
    SELECT * INTO v_schedule
    FROM public.set_student_fee_schedule_tx(
      p_student_id,
      CASE WHEN p_waiver_type = 'full' THEN 'full_waiver'::public.fee_assignment_mode_enum
           ELSE COALESCE(v_resolved.fee_mode, 'class_default'::public.fee_assignment_mode_enum) END,
      v_base_fee,
      p_waiver_type,
      v_final_waiver,
      v_target_ym,
      'অ্যাডমিন অনুমোদিত ছাড়: ' || TRIM(p_reason_bn)
    );

    UPDATE public.fee_waivers
    SET approval_status = 'approved',
        decided_by = auth.uid(),
        decided_at = NOW(),
        decision_note_bn = 'অ্যাডমিন কর্তৃক সরাসরি অনুমোদিত',
        applied_schedule_id = v_schedule.id
    WHERE id = v_inserted.id
    RETURNING * INTO v_inserted;
  END IF;

  RETURN v_inserted;
END;
$$;

-- 6. Admin-Only Transactional RPC: Approve or Reject Pending Fee Waiver
CREATE OR REPLACE FUNCTION public.decide_fee_waiver_tx(
  p_waiver_id UUID,
  p_decision public.waiver_approval_status_enum,
  p_decision_note_bn TEXT DEFAULT NULL
)
RETURNS public.fee_waivers
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_waiver public.fee_waivers%ROWTYPE;
  v_target_ym TEXT;
  v_resolved RECORD;
  v_schedule public.student_fee_schedules%ROWTYPE;
  v_updated public.fee_waivers%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'অনুমতি নেই: শুধুমাত্র অ্যাডমিন ফি ছাড় অনুমোদন বা প্রত্যাখ্যান করতে পারবেন।';
  END IF;

  IF p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'সঠিক সিদ্ধান্ত (approved বা rejected) নির্বাচন করুন।';
  END IF;

  SELECT * INTO v_waiver
  FROM public.fee_waivers
  WHERE id = p_waiver_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ফি ছাড়ের আবেদন পাওয়া যায়নি।';
  END IF;

  IF v_waiver.approval_status <> 'pending' THEN
    RAISE EXCEPTION 'এই আবেদনটি ইতোমধ্যে চূড়ান্ত করা হয়েছে এবং পুনরায় পরিবর্তন করা যাবে না।';
  END IF;

  IF p_decision = 'approved' THEN
    v_target_ym := TO_CHAR(v_waiver.effective_billing_month, 'YYYY-MM');

    SELECT * INTO v_resolved
    FROM public.resolve_student_monthly_fee(v_waiver.student_id, v_target_ym)
    LIMIT 1;

    -- Appends effective-dated schedule for future billing without altering historical invoices
    SELECT * INTO v_schedule
    FROM public.set_student_fee_schedule_tx(
      v_waiver.student_id,
      CASE WHEN v_waiver.waiver_type = 'full' THEN 'full_waiver'::public.fee_assignment_mode_enum
           ELSE COALESCE(v_resolved.fee_mode, 'class_default'::public.fee_assignment_mode_enum) END,
      v_waiver.base_fee_paisa,
      v_waiver.waiver_type,
      v_waiver.waiver_paisa,
      v_target_ym,
      'অ্যাডমিন অনুমোদিত ছাড়: ' || v_waiver.reason_bn
    );

    UPDATE public.fee_waivers
    SET approval_status = 'approved',
        decided_by = auth.uid(),
        decided_at = NOW(),
        decision_note_bn = NULLIF(TRIM(COALESCE(p_decision_note_bn, '')), ''),
        applied_schedule_id = v_schedule.id
    WHERE id = v_waiver.id
    RETURNING * INTO v_updated;
  ELSE
    UPDATE public.fee_waivers
    SET approval_status = 'rejected',
        decided_by = auth.uid(),
        decided_at = NOW(),
        decision_note_bn = NULLIF(TRIM(COALESCE(p_decision_note_bn, '')), '')
    WHERE id = v_waiver.id
    RETURNING * INTO v_updated;
  END IF;

  RETURN v_updated;
END;
$$;

-- 7. Authoritative Backend Arrears RPC:
--    Exact Formula = Invoice Net Amount - Successful Allocations + Applicable Refunds/Reversals
--    Never treats a fully waived invoice (net_payable_paisa = 0 OR waiver_type_snapshot = 'full') as unpaid.
CREATE OR REPLACE FUNCTION public.get_arrears_ledger(
  p_class_name_bn TEXT DEFAULT NULL,
  p_billing_month DATE DEFAULT NULL,
  p_search TEXT DEFAULT NULL
)
RETURNS TABLE (
  invoice_id UUID,
  student_id UUID,
  student_code TEXT,
  full_name_bn TEXT,
  class_name_bn TEXT,
  billing_month DATE,
  invoice_month TEXT,
  gross_fee_paisa BIGINT,
  waiver_paisa BIGINT,
  net_payable_paisa BIGINT,
  successful_allocations_paisa BIGINT,
  refund_reversals_paisa BIGINT,
  outstanding_balance_paisa BIGINT,
  arrear_status TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_search TEXT := LOWER(TRIM(COALESCE(p_search, '')));
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_active_user() THEN
    RAISE EXCEPTION 'অনুমতি নেই।';
  END IF;

  RETURN QUERY
  WITH alloc_totals AS (
    SELECT
      pa.invoice_id,
      COALESCE(SUM(pa.allocated_paisa), 0)::BIGINT AS total_allocated
    FROM public.payment_allocations pa
    JOIN public.payments p ON p.id = pa.payment_id
    WHERE p.entry_type = 'payment'
    GROUP BY pa.invoice_id
  ),
  reversal_totals AS (
    SELECT
      irr.invoice_id,
      COALESCE(SUM(irr.amount_paisa), 0)::BIGINT AS total_reversed
    FROM public.invoice_refund_reversals irr
    GROUP BY irr.invoice_id
  ),
  computed AS (
    SELECT
      mi.id AS invoice_id,
      mi.student_id,
      s.student_code,
      s.full_name_bn,
      COALESCE(mi.class_name_snapshot_bn, s.class_name_bn) AS class_name_bn,
      mi.billing_month,
      mi.invoice_month,
      mi.gross_fee_paisa,
      mi.waiver_paisa,
      mi.net_payable_paisa,
      COALESCE(a.total_allocated, mi.total_paid_paisa, 0)::BIGINT AS successful_allocations_paisa,
      COALESCE(r.total_reversed, 0)::BIGINT AS refund_reversals_paisa,
      CASE
        WHEN mi.net_payable_paisa <= 0
          OR mi.waiver_type_snapshot = 'full'
          OR mi.fee_mode_snapshot = 'full_waiver'
        THEN 0::BIGINT
        ELSE GREATEST(
          0::BIGINT,
          mi.net_payable_paisa
            - COALESCE(a.total_allocated, mi.total_paid_paisa, 0)::BIGINT
            + COALESCE(r.total_reversed, 0)::BIGINT
        )
      END AS outstanding_balance_paisa
    FROM public.monthly_invoices mi
    JOIN public.students s ON s.id = mi.student_id
    LEFT JOIN alloc_totals a ON a.invoice_id = mi.id
    LEFT JOIN reversal_totals r ON r.invoice_id = mi.id
    WHERE s.is_archived = FALSE
      AND (p_class_name_bn IS NULL OR TRIM(p_class_name_bn) = '' OR COALESCE(mi.class_name_snapshot_bn, s.class_name_bn) = p_class_name_bn)
      AND (p_billing_month IS NULL OR mi.billing_month = p_billing_month)
      AND (
        v_search = ''
        OR LOWER(s.full_name_bn) LIKE '%' || v_search || '%'
        OR LOWER(s.student_code) LIKE '%' || v_search || '%'
      )
  )
  SELECT
    c.invoice_id,
    c.student_id,
    c.student_code,
    c.full_name_bn,
    c.class_name_bn,
    c.billing_month,
    c.invoice_month,
    c.gross_fee_paisa,
    c.waiver_paisa,
    c.net_payable_paisa,
    c.successful_allocations_paisa,
    c.refund_reversals_paisa,
    c.outstanding_balance_paisa,
    CASE
      WHEN (c.successful_allocations_paisa - c.refund_reversals_paisa) > 0 THEN 'partial'
      ELSE 'unpaid'
    END AS arrear_status
  FROM computed c
  WHERE c.outstanding_balance_paisa > 0
  ORDER BY c.billing_month ASC, c.student_code ASC;
END;
$$;

-- 8. Lock Down Function Execute Privileges
REVOKE ALL ON FUNCTION public.request_fee_waiver_tx(UUID, public.waiver_type_enum, BIGINT, DATE, TEXT, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.decide_fee_waiver_tx(UUID, public.waiver_approval_status_enum, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_arrears_ledger(TEXT, DATE, TEXT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.request_fee_waiver_tx(UUID, public.waiver_type_enum, BIGINT, DATE, TEXT, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decide_fee_waiver_tx(UUID, public.waiver_approval_status_enum, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_arrears_ledger(TEXT, DATE, TEXT) TO authenticated;
