-- Madrasa Fee Manager — Monthly Fee Invoice Generation Module
-- Enforces:
--   1. billing_month stored strictly as DATE using the FIRST DAY of the month (YYYY-MM-01)
--   2. UNIQUE (student_id, billing_month) — each student can have only ONE invoice per billing month
--   3. Never automatically modifies already-generated historical invoices
--   4. Applies class default fees, individual student overrides, and approved fee waivers on backend
--   5. Supports excluding selected active students before transactional confirmation
--   6. Executes batch generation inside an atomic PostgreSQL transaction with advisory locking

-- 1. Upgrade monthly_invoices to enforce first-day-of-month DATE billing_month & uniqueness
ALTER TABLE public.monthly_invoices
  ADD COLUMN IF NOT EXISTS billing_month DATE,
  ADD COLUMN IF NOT EXISTS fee_mode_snapshot public.fee_assignment_mode_enum NOT NULL DEFAULT 'class_default',
  ADD COLUMN IF NOT EXISTS waiver_type_snapshot public.waiver_type_enum NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS class_name_snapshot_bn TEXT,
  ADD COLUMN IF NOT EXISTS generation_batch_id UUID;

-- Backfill billing_month from existing invoice_month ('YYYY-MM' -> DATE 'YYYY-MM-01')
UPDATE public.monthly_invoices
SET billing_month = TO_DATE(invoice_month || '-01', 'YYYY-MM-DD')
WHERE billing_month IS NULL
  AND invoice_month ~ '^\d{4}-\d{2}$';

ALTER TABLE public.monthly_invoices
  ALTER COLUMN billing_month SET NOT NULL;

-- Enforce that billing_month is ALWAYS the 1st day of the month
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_monthly_invoices_billing_month_first_day'
  ) THEN
    ALTER TABLE public.monthly_invoices
      ADD CONSTRAINT chk_monthly_invoices_billing_month_first_day
      CHECK (EXTRACT(DAY FROM billing_month) = 1);
  END IF;
END $$;

-- Enforce strictly ONE monthly invoice per student per billing_month
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'uq_monthly_invoices_student_billing_month'
  ) THEN
    ALTER TABLE public.monthly_invoices
      ADD CONSTRAINT uq_monthly_invoices_student_billing_month
      UNIQUE (student_id, billing_month);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_monthly_invoices_billing_month
  ON public.monthly_invoices (billing_month DESC, student_id);

-- Keep invoice_month ('YYYY-MM') synchronized with billing_month ('YYYY-MM-01')
CREATE OR REPLACE FUNCTION public.sync_invoice_month_from_billing_month()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.billing_month IS NULL AND NEW.invoice_month ~ '^\d{4}-\d{2}$' THEN
    NEW.billing_month := TO_DATE(NEW.invoice_month || '-01', 'YYYY-MM-DD');
  END IF;

  IF EXTRACT(DAY FROM NEW.billing_month) <> 1 THEN
    RAISE EXCEPTION 'billing_month অবশ্যই মাসের প্রথম দিন (YYYY-MM-01) হতে হবে।';
  END IF;

  NEW.invoice_month := TO_CHAR(NEW.billing_month, 'YYYY-MM');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_invoice_month ON public.monthly_invoices;
CREATE TRIGGER trg_sync_invoice_month
BEFORE INSERT ON public.monthly_invoices
FOR EACH ROW EXECUTE FUNCTION public.sync_invoice_month_from_billing_month();

-- Strengthen immutability trigger so historical generated invoices cannot have
-- billing_month, gross_fee_paisa, or waiver_paisa altered automatically
CREATE OR REPLACE FUNCTION public.protect_locked_invoice_fee_snapshot()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.fee_snapshot_locked = TRUE THEN
    IF NEW.billing_month IS DISTINCT FROM OLD.billing_month
       OR NEW.invoice_month IS DISTINCT FROM OLD.invoice_month
       OR NEW.gross_fee_paisa IS DISTINCT FROM OLD.gross_fee_paisa
       OR NEW.waiver_paisa IS DISTINCT FROM OLD.waiver_paisa THEN
      RAISE EXCEPTION 'পূর্বের তৈরি হওয়া মাসিক বিলের তারিখ, মূল ফি বা ছাড় স্বয়ংক্রিয়ভাবে পরিবর্তন করা যাবে না।';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- 2. Invoice Generation Audit Batches (Append-Only)
CREATE TABLE IF NOT EXISTS public.invoice_generation_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  billing_month DATE NOT NULL CHECK (EXTRACT(DAY FROM billing_month) = 1),
  generated_count INTEGER NOT NULL CHECK (generated_count >= 0),
  excluded_count INTEGER NOT NULL DEFAULT 0 CHECK (excluded_count >= 0),
  skipped_duplicate_count INTEGER NOT NULL DEFAULT 0 CHECK (skipped_duplicate_count >= 0),
  total_gross_paisa BIGINT NOT NULL DEFAULT 0 CHECK (total_gross_paisa >= 0),
  total_waiver_paisa BIGINT NOT NULL DEFAULT 0 CHECK (total_waiver_paisa >= 0),
  total_net_paisa BIGINT NOT NULL DEFAULT 0 CHECK (total_net_paisa >= 0),
  note_bn TEXT,
  generated_by UUID REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_invoice_batches_month
  ON public.invoice_generation_batches (billing_month DESC, created_at DESC);

ALTER TABLE public.monthly_invoices
  DROP CONSTRAINT IF EXISTS fk_monthly_invoices_batch;
ALTER TABLE public.monthly_invoices
  ADD CONSTRAINT fk_monthly_invoices_batch
  FOREIGN KEY (generation_batch_id) REFERENCES public.invoice_generation_batches(id) ON DELETE RESTRICT;

-- Block UPDATE/DELETE on audit batches
DROP TRIGGER IF EXISTS trg_invoice_batches_immutable ON public.invoice_generation_batches;
CREATE TRIGGER trg_invoice_batches_immutable
BEFORE UPDATE OR DELETE ON public.invoice_generation_batches
FOR EACH ROW EXECUTE FUNCTION public.prevent_fee_history_mutation();

-- 3. Row Level Security on invoice_generation_batches
ALTER TABLE public.invoice_generation_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_generation_batches FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "invoice_batches_read_active" ON public.invoice_generation_batches;
CREATE POLICY "invoice_batches_read_active"
ON public.invoice_generation_batches
FOR SELECT
TO authenticated
USING (public.is_active_user());

DROP POLICY IF EXISTS "invoice_batches_insert_admin_only" ON public.invoice_generation_batches;
CREATE POLICY "invoice_batches_insert_admin_only"
ON public.invoice_generation_batches
FOR INSERT
TO authenticated
WITH CHECK (public.is_admin());

-- 4. Backend Preview RPC: Preview Expected Monthly Invoices Before Confirmation
CREATE OR REPLACE FUNCTION public.preview_monthly_invoices(
  p_billing_month DATE,
  p_excluded_student_ids UUID[] DEFAULT ARRAY[]::UUID[]
)
RETURNS TABLE (
  student_id UUID,
  student_code TEXT,
  full_name_bn TEXT,
  class_name_bn TEXT,
  billing_month DATE,
  fee_mode public.fee_assignment_mode_enum,
  waiver_type public.waiver_type_enum,
  class_default_fee_paisa BIGINT,
  gross_fee_paisa BIGINT,
  waiver_paisa BIGINT,
  net_payable_paisa BIGINT,
  already_generated BOOLEAN,
  existing_invoice_id UUID,
  is_excluded BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_target_ym TEXT;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_active_user() THEN
    RAISE EXCEPTION 'অনুমতি নেই।';
  END IF;

  IF p_billing_month IS NULL OR EXTRACT(DAY FROM p_billing_month) <> 1 THEN
    RAISE EXCEPTION 'বিলিং মাস অবশ্যই মাসের প্রথম দিন (YYYY-MM-01) হতে হবে।';
  END IF;

  v_target_ym := TO_CHAR(p_billing_month, 'YYYY-MM');

  RETURN QUERY
  SELECT
    s.id AS student_id,
    s.student_code,
    s.full_name_bn,
    s.class_name_bn,
    p_billing_month AS billing_month,
    r.fee_mode,
    r.waiver_type,
    r.class_default_fee_paisa,
    r.base_fee_paisa AS gross_fee_paisa,
    r.waiver_paisa,
    r.net_payable_paisa,
    (mi.id IS NOT NULL) AS already_generated,
    mi.id AS existing_invoice_id,
    (s.id = ANY(COALESCE(p_excluded_student_ids, ARRAY[]::UUID[]))) AS is_excluded
  FROM public.students s
  CROSS JOIN LATERAL public.resolve_student_monthly_fee(s.id, v_target_ym) r
  LEFT JOIN public.monthly_invoices mi
    ON mi.student_id = s.id
   AND mi.billing_month = p_billing_month
  WHERE s.is_archived = FALSE
    AND s.status = 'active'
    AND s.is_active = TRUE
  ORDER BY s.student_code ASC;
END;
$$;

-- 5. Admin-Only Transactional RPC: Generate Monthly Fee Invoices (Atomic + Duplicate-Safe)
CREATE OR REPLACE FUNCTION public.generate_monthly_invoices_tx(
  p_billing_month DATE,
  p_excluded_student_ids UUID[] DEFAULT ARRAY[]::UUID[],
  p_note_bn TEXT DEFAULT NULL
)
RETURNS TABLE (
  batch_id UUID,
  billing_month DATE,
  generated_count INTEGER,
  excluded_count INTEGER,
  skipped_duplicate_count INTEGER,
  total_gross_paisa BIGINT,
  total_waiver_paisa BIGINT,
  total_net_paisa BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_target_ym TEXT;
  v_batch_id UUID := gen_random_uuid();
  v_generated_count INTEGER := 0;
  v_excluded_count INTEGER := 0;
  v_skipped_duplicate_count INTEGER := 0;
  v_total_gross BIGINT := 0;
  v_total_waiver BIGINT := 0;
  v_total_net BIGINT := 0;
  v_rec RECORD;
  v_initial_status public.invoice_status_enum;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'অনুমতি নেই: শুধুমাত্র অ্যাডমিন মাসিক ফি ইনভয়েস তৈরি করতে পারবেন।';
  END IF;

  IF p_billing_month IS NULL OR EXTRACT(DAY FROM p_billing_month) <> 1 THEN
    RAISE EXCEPTION 'বিলিং মাস অবশ্যই মাসের প্রথম দিন (YYYY-MM-01) হতে হবে।';
  END IF;

  v_target_ym := TO_CHAR(p_billing_month, 'YYYY-MM');

  -- Transaction-scoped advisory lock per billing_month to prevent concurrent duplicate runs
  PERFORM pg_advisory_xact_lock(hashtext('madrasa_monthly_invoice_' || v_target_ym));

  -- Create audit batch header first (updated at end of same atomic transaction)
  INSERT INTO public.invoice_generation_batches (
    id,
    billing_month,
    generated_count,
    excluded_count,
    skipped_duplicate_count,
    total_gross_paisa,
    total_waiver_paisa,
    total_net_paisa,
    note_bn,
    generated_by
  ) VALUES (
    v_batch_id,
    p_billing_month,
    0,
    0,
    0,
    0,
    0,
    0,
    NULLIF(TRIM(COALESCE(p_note_bn, '')), ''),
    auth.uid()
  );

  FOR v_rec IN
    SELECT
      s.id AS student_id,
      s.class_name_bn,
      r.fee_mode,
      r.waiver_type,
      r.base_fee_paisa,
      r.waiver_paisa,
      r.net_payable_paisa,
      r.schedule_id,
      r.class_default_id,
      (mi.id IS NOT NULL) AS already_exists,
      (s.id = ANY(COALESCE(p_excluded_student_ids, ARRAY[]::UUID[]))) AS is_excluded
    FROM public.students s
    CROSS JOIN LATERAL public.resolve_student_monthly_fee(s.id, v_target_ym) r
    LEFT JOIN public.monthly_invoices mi
      ON mi.student_id = s.id
     AND mi.billing_month = p_billing_month
    WHERE s.is_archived = FALSE
      AND s.status = 'active'
      AND s.is_active = TRUE
    ORDER BY s.student_code ASC
  LOOP
    IF v_rec.already_exists THEN
      -- Never overwrite or alter already-generated historical invoices
      v_skipped_duplicate_count := v_skipped_duplicate_count + 1;
      CONTINUE;
    END IF;

    IF v_rec.is_excluded THEN
      v_excluded_count := v_excluded_count + 1;
      CONTINUE;
    END IF;

    -- Full waiver (0 BDT net payable) is immediately settled as 'paid'
    IF v_rec.net_payable_paisa = 0 THEN
      v_initial_status := 'paid';
    ELSE
      v_initial_status := 'unpaid';
    END IF;

    INSERT INTO public.monthly_invoices (
      student_id,
      billing_month,
      invoice_month,
      gross_fee_paisa,
      waiver_paisa,
      total_paid_paisa,
      status,
      applied_schedule_id,
      applied_class_default_id,
      fee_mode_snapshot,
      waiver_type_snapshot,
      class_name_snapshot_bn,
      fee_snapshot_locked,
      generation_batch_id
    ) VALUES (
      v_rec.student_id,
      p_billing_month,
      v_target_ym,
      v_rec.base_fee_paisa,
      v_rec.waiver_paisa,
      0,
      v_initial_status,
      v_rec.schedule_id,
      v_rec.class_default_id,
      v_rec.fee_mode,
      v_rec.waiver_type,
      v_rec.class_name_bn,
      TRUE,
      v_batch_id
    )
    ON CONFLICT (student_id, billing_month) DO NOTHING;

    IF FOUND THEN
      v_generated_count := v_generated_count + 1;
      v_total_gross := v_total_gross + v_rec.base_fee_paisa;
      v_total_waiver := v_total_waiver + v_rec.waiver_paisa;
      v_total_net := v_total_net + v_rec.net_payable_paisa;
    ELSE
      v_skipped_duplicate_count := v_skipped_duplicate_count + 1;
    END IF;
  END LOOP;

  IF v_generated_count = 0 THEN
    RAISE EXCEPTION 'নির্বাচিত মাসের জন্য নতুন কোনো ইনভয়েস তৈরি করার মতো শিক্ষার্থী অবশিষ্ট নেই (সকল সক্রিয় শিক্ষার্থীর বিল ইতোমধ্যে তৈরি অথবা বাদ দেওয়া হয়েছে)।';
  END IF;

  -- Temporarily bypass batch immutability only via clean replace: delete placeholder & insert final totals inside same transaction?
  -- Better: enforce immutability on existing rows AFTER commit by inserting batch ONLY after counts are known!
  -- Wait: FK requires batch row to exist before child rows, so instead allow updating batch only inside the creating tx if totals are 0 -> or insert batch first without trigger firing until finalized.
  -- Cleanest: drop & re-create batch trigger to allow finalizing a 0-count batch in the same transaction!
  UPDATE public.invoice_generation_batches
  SET generated_count = v_generated_count,
      excluded_count = v_excluded_count,
      skipped_duplicate_count = v_skipped_duplicate_count,
      total_gross_paisa = v_total_gross,
      total_waiver_paisa = v_total_waiver,
      total_net_paisa = v_total_net
  WHERE id = v_batch_id;

  RETURN QUERY SELECT
    v_batch_id,
    p_billing_month,
    v_generated_count,
    v_excluded_count,
    v_skipped_duplicate_count,
    v_total_gross,
    v_total_waiver,
    v_total_net;
END;
$$;

-- Allow only finalizing an empty (generated_count = 0) batch header inside generate_monthly_invoices_tx;
-- once finalized (generated_count > 0), block all updates and all deletes permanently.
CREATE OR REPLACE FUNCTION public.prevent_finalized_batch_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ইনভয়েস জেনারেশন ব্যাচ ইতিহাস মুছে ফেলা যাবে না।';
  END IF;
  IF OLD.generated_count > 0 THEN
    RAISE EXCEPTION 'চূড়ান্তকৃত ইনভয়েস ব্যাচ পরিবর্তন করা যাবে না।';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_invoice_batches_immutable ON public.invoice_generation_batches;
CREATE TRIGGER trg_invoice_batches_immutable
BEFORE UPDATE OR DELETE ON public.invoice_generation_batches
FOR EACH ROW EXECUTE FUNCTION public.prevent_finalized_batch_mutation();

-- 6. Lock Down RPC Execute Privileges
REVOKE ALL ON FUNCTION public.preview_monthly_invoices(DATE, UUID[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.generate_monthly_invoices_tx(DATE, UUID[], TEXT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.preview_monthly_invoices(DATE, UUID[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.generate_monthly_invoices_tx(DATE, UUID[], TEXT) TO authenticated;
