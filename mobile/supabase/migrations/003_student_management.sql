-- Madrasa Fee Manager — Student Management Module Schema, Triggers & RPCs
-- Features:
--   1. Auto-generated unique Student ID (MFM-YYYY-NNNN) via PostgreSQL sequence
--   2. Active, inactive, transferred statuses + archive workflow
--   3. Father's name, guardian phone, class, admission date
--   4. Database trigger blocking DELETE for any student with financial history (invoices/payments)
--   5. Atomic Admin-only RPCs for archiving and bulk CSV import

-- 1. Student Status Enum
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'student_status_enum') THEN
    CREATE TYPE public.student_status_enum AS ENUM ('active', 'inactive', 'transferred');
  END IF;
END $$;

-- 2. Extend public.students table cleanly
ALTER TABLE public.students
  ADD COLUMN IF NOT EXISTS father_name_bn TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS admission_date DATE NOT NULL DEFAULT CURRENT_DATE,
  ADD COLUMN IF NOT EXISTS status public.student_status_enum NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;

-- Keep legacy is_active synchronized for existing queries
UPDATE public.students
SET status = CASE WHEN is_active THEN 'active'::public.student_status_enum ELSE 'inactive'::public.student_status_enum END
WHERE status IS NULL;

-- 3. Automatic Unique Student ID Generation Sequence & Trigger
CREATE SEQUENCE IF NOT EXISTS public.student_code_seq START WITH 1001 INCREMENT BY 1;

CREATE OR REPLACE FUNCTION public.assign_student_code_and_sync()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_seq BIGINT;
  v_year TEXT;
BEGIN
  IF NEW.student_code IS NULL OR LENGTH(TRIM(NEW.student_code)) = 0 THEN
    v_seq := nextval('public.student_code_seq');
    v_year := TO_CHAR(COALESCE(NEW.admission_date, CURRENT_DATE), 'YYYY');
    NEW.student_code := 'MFM-' || v_year || '-' || LPAD(v_seq::TEXT, 4, '0');
  ELSE
    NEW.student_code := UPPER(TRIM(NEW.student_code));
  END IF;

  NEW.is_active := (NEW.status = 'active' AND NOT NEW.is_archived);

  IF NEW.is_archived AND NEW.archived_at IS NULL THEN
    NEW.archived_at := NOW();
  ELSIF NOT NEW.is_archived THEN
    NEW.archived_at := NULL;
  END IF;

  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_students_assign_code_sync ON public.students;
CREATE TRIGGER trg_students_assign_code_sync
BEFORE INSERT OR UPDATE ON public.students
FOR EACH ROW EXECUTE FUNCTION public.assign_student_code_and_sync();

-- 4. Database Safeguard: NEVER Delete Students Who Have Financial History
CREATE OR REPLACE FUNCTION public.prevent_delete_student_with_financial_history()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_has_payments BOOLEAN;
  v_has_invoices BOOLEAN;
BEGIN
  SELECT EXISTS (SELECT 1 FROM public.payments WHERE student_id = OLD.id) INTO v_has_payments;
  SELECT EXISTS (SELECT 1 FROM public.monthly_invoices WHERE student_id = OLD.id) INTO v_has_invoices;

  IF v_has_payments OR v_has_invoices THEN
    RAISE EXCEPTION 'আর্থিক লেনদেন বা মাসিক বিল থাকা শিক্ষার্থীকে মুছে ফেলা যাবে না। অনুগ্রহ করে আর্কাইভ করুন।';
  END IF;

  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_student_delete_with_history ON public.students;
CREATE TRIGGER trg_prevent_student_delete_with_history
BEFORE DELETE ON public.students
FOR EACH ROW EXECUTE FUNCTION public.prevent_delete_student_with_financial_history();

-- 5. Indexes for Fast Search & Filtering (200-500+ students)
CREATE INDEX IF NOT EXISTS idx_students_class_status
  ON public.students (class_name_bn, status, is_archived);
CREATE INDEX IF NOT EXISTS idx_students_admission_date
  ON public.students (admission_date DESC);
CREATE INDEX IF NOT EXISTS idx_students_code_upper
  ON public.students (UPPER(student_code));

-- 6. Admin-Only Transactional RPC: Archive / Restore Student
CREATE OR REPLACE FUNCTION public.archive_student_tx(
  p_student_id UUID,
  p_archive BOOLEAN
)
RETURNS public.students
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_updated public.students%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'অনুমতি নেই: শুধুমাত্র অ্যাডমিন শিক্ষার্থী আর্কাইভ বা পুনরুদ্ধার করতে পারবেন।';
  END IF;

  UPDATE public.students
  SET is_archived = p_archive,
      archived_at = CASE WHEN p_archive THEN NOW() ELSE NULL END,
      status = CASE WHEN p_archive AND status = 'active' THEN 'inactive'::public.student_status_enum ELSE status END,
      updated_at = NOW()
  WHERE id = p_student_id
  RETURNING * INTO v_updated;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'শিক্ষার্থী পাওয়া যায়নি।';
  END IF;

  RETURN v_updated;
END;
$$;

-- 7. Admin-Only Atomic Transactional RPC: Bulk CSV Import (Auto-generates unique Student IDs)
CREATE OR REPLACE FUNCTION public.bulk_import_students_tx(
  p_rows JSONB
)
RETURNS SETOF public.students
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row JSONB;
  v_inserted public.students%ROWTYPE;
  v_count INTEGER;
  v_status public.student_status_enum;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'অনুমতি নেই: শুধুমাত্র অ্যাডমিন CSV থেকে শিক্ষার্থী আমদানি করতে পারবেন।';
  END IF;

  IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array' THEN
    RAISE EXCEPTION 'অবৈধ CSV তথ্য ফরম্যাট।';
  END IF;

  v_count := jsonb_array_length(p_rows);
  IF v_count = 0 THEN
    RAISE EXCEPTION 'আমদানির জন্য কোনো শিক্ষার্থী পাওয়া যায়নি।';
  END IF;
  IF v_count > 600 THEN
    RAISE EXCEPTION 'একবারে সর্বোচ্চ ৬০০ জন শিক্ষার্থী আমদানি করা যাবে।';
  END IF;

  FOR v_row IN SELECT * FROM jsonb_array_elements(p_rows)
  LOOP
    v_status := COALESCE(NULLIF(TRIM(v_row->>'status'), ''), 'active')::public.student_status_enum;

    INSERT INTO public.students (
      student_code,
      full_name_bn,
      father_name_bn,
      guardian_name_bn,
      guardian_phone,
      class_name_bn,
      section_name_bn,
      admission_date,
      status,
      is_residential,
      custom_monthly_fee_paisa,
      custom_boarding_fee_paisa,
      waiver_paisa,
      is_archived
    ) VALUES (
      '', -- Trigger generates unique MFM-YYYY-NNNN automatically
      TRIM(COALESCE(v_row->>'full_name_bn', '')),
      TRIM(COALESCE(v_row->>'father_name_bn', '')),
      TRIM(COALESCE(NULLIF(v_row->>'guardian_name_bn', ''), v_row->>'father_name_bn', '')),
      TRIM(COALESCE(v_row->>'guardian_phone', '')),
      TRIM(COALESCE(v_row->>'class_name_bn', '')),
      TRIM(COALESCE(v_row->>'section_name_bn', '')),
      COALESCE(NULLIF(TRIM(v_row->>'admission_date'), '')::DATE, CURRENT_DATE),
      v_status,
      COALESCE((v_row->>'is_residential')::BOOLEAN, FALSE),
      GREATEST(0, COALESCE((v_row->>'custom_monthly_fee_paisa')::BIGINT, 0)),
      GREATEST(0, COALESCE((v_row->>'custom_boarding_fee_paisa')::BIGINT, 0)),
      GREATEST(0, COALESCE((v_row->>'waiver_paisa')::BIGINT, 0)),
      FALSE
    )
    RETURNING * INTO v_inserted;

    RETURN NEXT v_inserted;
  END LOOP;

  RETURN;
END;
$$;

-- 8. Lock Down RPC Execution Privileges
REVOKE ALL ON FUNCTION public.archive_student_tx(UUID, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.bulk_import_students_tx(JSONB) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.archive_student_tx(UUID, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.bulk_import_students_tx(JSONB) TO authenticated;
