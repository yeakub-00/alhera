-- Madrasa Fee Manager — Fee Configuration Module (Backend Calculations & Immutable History)
-- Enforces:
--   1. Default monthly fee per class (effective-dated, preserves historical rates)
--   2. Custom student-wise monthly fee overriding class default
--   3. Full fee waiver (0 BDT) and partial fee waiver
--   4. Effective starting month (YYYY-MM)
--   5. Append-only historical fee schedules (never overwrites past rates)
--   6. Previous invoices are NEVER modified when class or student fees are updated
--   7. All monetary calculations executed strictly on the PostgreSQL backend

-- 1. Fee Configuration Enums
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'fee_assignment_mode_enum') THEN
    CREATE TYPE public.fee_assignment_mode_enum AS ENUM (
      'class_default',
      'custom_override',
      'full_waiver'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'waiver_type_enum') THEN
    CREATE TYPE public.waiver_type_enum AS ENUM ('none', 'partial', 'full');
  END IF;
END $$;

-- 2. Append-Only Class Default Fee History Table
CREATE TABLE IF NOT EXISTS public.class_fee_defaults (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  class_name_bn TEXT NOT NULL,
  default_monthly_fee_paisa BIGINT NOT NULL CHECK (default_monthly_fee_paisa >= 0),
  effective_from_month TEXT NOT NULL CHECK (effective_from_month ~ '^\d{4}-\d{2}$'),
  note_bn TEXT,
  created_by UUID REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_class_fee_defaults_lookup
  ON public.class_fee_defaults (class_name_bn, effective_from_month DESC, created_at DESC);

-- 3. Append-Only Student Fee Rate History Table
CREATE TABLE IF NOT EXISTS public.student_fee_schedules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  fee_mode public.fee_assignment_mode_enum NOT NULL DEFAULT 'class_default',
  base_fee_paisa BIGINT NOT NULL CHECK (base_fee_paisa >= 0),
  waiver_type public.waiver_type_enum NOT NULL DEFAULT 'none',
  waiver_paisa BIGINT NOT NULL DEFAULT 0 CHECK (waiver_paisa >= 0),
  effective_net_fee_paisa BIGINT GENERATED ALWAYS AS (
    CASE
      WHEN waiver_type = 'full' OR fee_mode = 'full_waiver' THEN 0
      ELSE GREATEST(0, base_fee_paisa - waiver_paisa)
    END
  ) STORED,
  effective_from_month TEXT NOT NULL CHECK (effective_from_month ~ '^\d{4}-\d{2}$'),
  reason_bn TEXT,
  created_by UUID REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_waiver_not_exceed_base CHECK (waiver_paisa <= base_fee_paisa OR waiver_type = 'full')
);

CREATE INDEX IF NOT EXISTS idx_student_fee_schedules_lookup
  ON public.student_fee_schedules (student_id, effective_from_month DESC, created_at DESC);

-- 4. Link Monthly Invoices to Snapshot Metadata (Immutable Historical Billing)
ALTER TABLE public.monthly_invoices
  ADD COLUMN IF NOT EXISTS applied_schedule_id UUID REFERENCES public.student_fee_schedules(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS applied_class_default_id UUID REFERENCES public.class_fee_defaults(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS fee_snapshot_locked BOOLEAN NOT NULL DEFAULT TRUE;

-- 5. Preserve Historical Fee Rates: Block UPDATE/DELETE on class_fee_defaults & student_fee_schedules
CREATE OR REPLACE FUNCTION public.prevent_fee_history_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'ঐতিহাসিক ফি হার পরিবর্তন বা মুছে ফেলা যাবে না। নতুন কার্যকর মাসসহ নতুন হার সংরক্ষণ করুন।';
END;
$$;

DROP TRIGGER IF EXISTS trg_class_fee_defaults_immutable ON public.class_fee_defaults;
CREATE TRIGGER trg_class_fee_defaults_immutable
BEFORE UPDATE OR DELETE ON public.class_fee_defaults
FOR EACH ROW EXECUTE FUNCTION public.prevent_fee_history_mutation();

DROP TRIGGER IF EXISTS trg_student_fee_schedules_immutable ON public.student_fee_schedules;
CREATE TRIGGER trg_student_fee_schedules_immutable
BEFORE UPDATE OR DELETE ON public.student_fee_schedules
FOR EACH ROW EXECUTE FUNCTION public.prevent_fee_history_mutation();

-- 6. Protect Past Invoices From Retroactive Fee Updates
CREATE OR REPLACE FUNCTION public.protect_locked_invoice_fee_snapshot()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.fee_snapshot_locked = TRUE
     AND NEW.gross_fee_paisa IS DISTINCT FROM OLD.gross_fee_paisa THEN
    RAISE EXCEPTION 'পূর্বের তৈরি হওয়া বিলের মূল ফি পরিবর্তন করা যাবে না।';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_invoice_fee_snapshot ON public.monthly_invoices;
CREATE TRIGGER trg_protect_invoice_fee_snapshot
BEFORE UPDATE ON public.monthly_invoices
FOR EACH ROW EXECUTE FUNCTION public.protect_locked_invoice_fee_snapshot();

-- 7. Enable & Force Row Level Security
ALTER TABLE public.class_fee_defaults ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.class_fee_defaults FORCE ROW LEVEL SECURITY;

ALTER TABLE public.student_fee_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_fee_schedules FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "class_fee_defaults_read_active" ON public.class_fee_defaults;
CREATE POLICY "class_fee_defaults_read_active"
ON public.class_fee_defaults
FOR SELECT
TO authenticated
USING (public.is_active_user());

DROP POLICY IF EXISTS "class_fee_defaults_insert_admin_only" ON public.class_fee_defaults;
CREATE POLICY "class_fee_defaults_insert_admin_only"
ON public.class_fee_defaults
FOR INSERT
TO authenticated
WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "student_fee_schedules_read_active" ON public.student_fee_schedules;
CREATE POLICY "student_fee_schedules_read_active"
ON public.student_fee_schedules
FOR SELECT
TO authenticated
USING (public.is_active_user());

DROP POLICY IF EXISTS "student_fee_schedules_insert_admin_only" ON public.student_fee_schedules;
CREATE POLICY "student_fee_schedules_insert_admin_only"
ON public.student_fee_schedules
FOR INSERT
TO authenticated
WITH CHECK (public.is_admin());

-- 8. Backend Calculation RPC: Resolve Effective Student Monthly Fee for Any YYYY-MM Month
CREATE OR REPLACE FUNCTION public.resolve_student_monthly_fee(
  p_student_id UUID,
  p_target_month TEXT
)
RETURNS TABLE (
  student_id UUID,
  target_month TEXT,
  fee_mode public.fee_assignment_mode_enum,
  waiver_type public.waiver_type_enum,
  class_default_fee_paisa BIGINT,
  base_fee_paisa BIGINT,
  waiver_paisa BIGINT,
  net_payable_paisa BIGINT,
  effective_from_month TEXT,
  schedule_id UUID,
  class_default_id UUID
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_student public.students%ROWTYPE;
  v_class_fee public.class_fee_defaults%ROWTYPE;
  v_schedule public.student_fee_schedules%ROWTYPE;
  v_class_default_amount BIGINT := 0;
  v_base BIGINT := 0;
  v_waiver BIGINT := 0;
  v_net BIGINT := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_active_user() THEN
    RAISE EXCEPTION 'অনুমতি নেই।';
  END IF;

  IF p_target_month !~ '^\d{4}-\d{2}$' THEN
    RAISE EXCEPTION 'সঠিক মাস ফরম্যাট (YYYY-MM) প্রদান করুন।';
  END IF;

  SELECT * INTO v_student FROM public.students WHERE id = p_student_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'শিক্ষার্থী পাওয়া যায়নি।';
  END IF;

  -- Effective class default for p_target_month
  SELECT * INTO v_class_fee
  FROM public.class_fee_defaults
  WHERE class_name_bn = v_student.class_name_bn
    AND effective_from_month <= p_target_month
  ORDER BY effective_from_month DESC, created_at DESC
  LIMIT 1;

  v_class_default_amount := COALESCE(v_class_fee.default_monthly_fee_paisa, v_student.custom_monthly_fee_paisa, 0);

  -- Effective student schedule for p_target_month
  SELECT * INTO v_schedule
  FROM public.student_fee_schedules
  WHERE student_fee_schedules.student_id = p_student_id
    AND student_fee_schedules.effective_from_month <= p_target_month
  ORDER BY student_fee_schedules.effective_from_month DESC, student_fee_schedules.created_at DESC
  LIMIT 1;

  IF NOT FOUND THEN
    v_base := v_class_default_amount;
    v_waiver := LEAST(v_base, COALESCE(v_student.waiver_paisa, 0));
    v_net := GREATEST(0, v_base - v_waiver);

    RETURN QUERY SELECT
      v_student.id,
      p_target_month,
      'class_default'::public.fee_assignment_mode_enum,
      CASE
        WHEN v_base > 0 AND v_waiver >= v_base THEN 'full'::public.waiver_type_enum
        WHEN v_waiver > 0 THEN 'partial'::public.waiver_type_enum
        ELSE 'none'::public.waiver_type_enum
      END,
      v_class_default_amount,
      v_base,
      v_waiver,
      v_net,
      COALESCE(v_class_fee.effective_from_month, TO_CHAR(v_student.admission_date, 'YYYY-MM')),
      NULL::UUID,
      v_class_fee.id;
    RETURN;
  END IF;

  IF v_schedule.fee_mode = 'class_default' THEN
    v_base := v_class_default_amount;
  ELSE
    v_base := v_schedule.base_fee_paisa;
  END IF;

  IF v_schedule.fee_mode = 'full_waiver' OR v_schedule.waiver_type = 'full' THEN
    v_waiver := v_base;
    v_net := 0;
  ELSIF v_schedule.waiver_type = 'partial' THEN
    v_waiver := LEAST(v_base, v_schedule.waiver_paisa);
    v_net := GREATEST(0, v_base - v_waiver);
  ELSE
    v_waiver := 0;
    v_net := v_base;
  END IF;

  RETURN QUERY SELECT
    v_student.id,
    p_target_month,
    v_schedule.fee_mode,
    v_schedule.waiver_type,
    v_class_default_amount,
    v_base,
    v_waiver,
    v_net,
    v_schedule.effective_from_month,
    v_schedule.id,
    v_class_fee.id;
END;
$$;

-- 9. Admin-Only Transactional RPC: Set Class Default Monthly Fee (Preserves History, Never Touches Past Invoices)
CREATE OR REPLACE FUNCTION public.set_class_default_fee_tx(
  p_class_name_bn TEXT,
  p_default_monthly_fee_paisa BIGINT,
  p_effective_from_month TEXT,
  p_note_bn TEXT DEFAULT NULL
)
RETURNS public.class_fee_defaults
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inserted public.class_fee_defaults%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'অনুমতি নেই: শুধুমাত্র অ্যাডমিন শ্রেণির ডিফল্ট ফি নির্ধারণ করতে পারবেন।';
  END IF;

  IF LENGTH(TRIM(COALESCE(p_class_name_bn, ''))) < 1 THEN
    RAISE EXCEPTION 'শ্রেণির নাম আবশ্যক।';
  END IF;

  IF p_default_monthly_fee_paisa < 0 THEN
    RAISE EXCEPTION 'মাসিক ফি ঋণাত্মক হতে পারবে না।';
  END IF;

  IF p_effective_from_month !~ '^\d{4}-\d{2}$' THEN
    RAISE EXCEPTION 'সঠিক কার্যকর শুরুর মাস (YYYY-MM) নির্বাচন করুন।';
  END IF;

  INSERT INTO public.class_fee_defaults (
    class_name_bn,
    default_monthly_fee_paisa,
    effective_from_month,
    note_bn,
    created_by
  ) VALUES (
    TRIM(p_class_name_bn),
    p_default_monthly_fee_paisa,
    p_effective_from_month,
    NULLIF(TRIM(COALESCE(p_note_bn, '')), ''),
    auth.uid()
  )
  RETURNING * INTO v_inserted;

  -- Deliberately does NOT update any existing rows in public.monthly_invoices
  RETURN v_inserted;
END;
$$;

-- 10. Admin-Only Transactional RPC: Set Individual Student Fee / Override / Waiver (Backend Calculated)
CREATE OR REPLACE FUNCTION public.set_student_fee_schedule_tx(
  p_student_id UUID,
  p_fee_mode public.fee_assignment_mode_enum,
  p_custom_fee_paisa BIGINT,
  p_waiver_type public.waiver_type_enum,
  p_waiver_paisa BIGINT,
  p_effective_from_month TEXT,
  p_reason_bn TEXT DEFAULT NULL
)
RETURNS public.student_fee_schedules
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_student public.students%ROWTYPE;
  v_class_fee BIGINT := 0;
  v_base_fee BIGINT := 0;
  v_final_waiver_type public.waiver_type_enum;
  v_final_waiver BIGINT := 0;
  v_inserted public.student_fee_schedules%ROWTYPE;
  v_current_month TEXT := TO_CHAR(NOW(), 'YYYY-MM');
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'অনুমতি নেই: শুধুমাত্র অ্যাডমিন শিক্ষার্থীর ফি পরিবর্তন করতে পারবেন।';
  END IF;

  IF p_effective_from_month !~ '^\d{4}-\d{2}$' THEN
    RAISE EXCEPTION 'সঠিক কার্যকর শুরুর মাস (YYYY-MM) নির্বাচন করুন।';
  END IF;

  SELECT * INTO v_student FROM public.students WHERE id = p_student_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'শিক্ষার্থী পাওয়া যায়নি।';
  END IF;

  SELECT COALESCE(default_monthly_fee_paisa, 0) INTO v_class_fee
  FROM public.class_fee_defaults
  WHERE class_name_bn = v_student.class_name_bn
    AND effective_from_month <= p_effective_from_month
  ORDER BY effective_from_month DESC, created_at DESC
  LIMIT 1;

  IF p_fee_mode = 'class_default' THEN
    v_base_fee := COALESCE(v_class_fee, v_student.custom_monthly_fee_paisa, 0);
  ELSIF p_fee_mode = 'custom_override' THEN
    IF p_custom_fee_paisa < 0 THEN
      RAISE EXCEPTION 'কাস্টম মাসিক ফি ঋণাত্মক হতে পারবে না।';
    END IF;
    v_base_fee := p_custom_fee_paisa;
  ELSE
    -- full_waiver mode
    v_base_fee := GREATEST(COALESCE(v_class_fee, 0), COALESCE(p_custom_fee_paisa, 0));
  END IF;

  IF p_fee_mode = 'full_waiver' OR p_waiver_type = 'full' THEN
    v_final_waiver_type := 'full';
    v_final_waiver := v_base_fee;
  ELSIF p_waiver_type = 'partial' THEN
    IF p_waiver_paisa <= 0 THEN
      RAISE EXCEPTION 'আংশিক ছাড়ের পরিমাণ শূন্যের চেয়ে বেশি হতে হবে।';
    END IF;
    IF p_waiver_paisa > v_base_fee THEN
      RAISE EXCEPTION 'ছাড়ের পরিমাণ মূল মাসিক ফি-এর চেয়ে বেশি হতে পারবে না।';
    END IF;
    v_final_waiver_type := 'partial';
    v_final_waiver := p_waiver_paisa;
  ELSE
    v_final_waiver_type := 'none';
    v_final_waiver := 0;
  END IF;

  INSERT INTO public.student_fee_schedules (
    student_id,
    fee_mode,
    base_fee_paisa,
    waiver_type,
    waiver_paisa,
    effective_from_month,
    reason_bn,
    created_by
  ) VALUES (
    p_student_id,
    p_fee_mode,
    v_base_fee,
    v_final_waiver_type,
    v_final_waiver,
    p_effective_from_month,
    NULLIF(TRIM(COALESCE(p_reason_bn, '')), ''),
    auth.uid()
  )
  RETURNING * INTO v_inserted;

  -- Update current snapshot on student row ONLY when already effective (never modifies previous monthly_invoices)
  IF p_effective_from_month <= v_current_month THEN
    UPDATE public.students
    SET custom_monthly_fee_paisa = v_base_fee,
        waiver_paisa = v_final_waiver,
        updated_at = NOW()
    WHERE id = p_student_id;
  END IF;

  RETURN v_inserted;
END;
$$;

-- 11. Lock Down Function Privileges
REVOKE ALL ON FUNCTION public.resolve_student_monthly_fee(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_class_default_fee_tx(TEXT, BIGINT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_student_fee_schedule_tx(UUID, public.fee_assignment_mode_enum, BIGINT, public.waiver_type_enum, BIGINT, TEXT, TEXT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.resolve_student_monthly_fee(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_class_default_fee_tx(TEXT, BIGINT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_student_fee_schedule_tx(UUID, public.fee_assignment_mode_enum, BIGINT, public.waiver_type_enum, BIGINT, TEXT, TEXT) TO authenticated;
