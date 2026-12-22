-- Madrasa Fee Manager — Authentication, RBAC & Row Level Security (RLS)
-- Database-backed authorization for 3 roles: admin, accountant, viewer
-- Never relies on client UI button hiding; all permissions are enforced in PostgreSQL.

-- 1. Role & Workflow Enums
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'app_role_enum') THEN
    CREATE TYPE public.app_role_enum AS ENUM ('admin', 'accountant', 'viewer');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'approval_status_enum') THEN
    CREATE TYPE public.approval_status_enum AS ENUM ('pending', 'approved', 'rejected');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'adjustment_type_enum') THEN
    CREATE TYPE public.adjustment_type_enum AS ENUM ('waiver', 'refund');
  END IF;
END $$;

-- 2. User Profiles Table (1:1 with auth.users)
CREATE TABLE IF NOT EXISTS public.user_profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  full_name_bn TEXT NOT NULL DEFAULT 'নতুন ব্যবহারকারী',
  phone TEXT,
  role public.app_role_enum NOT NULL DEFAULT 'viewer',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Single Madrasa Settings Table (Admin-managed)
CREATE TABLE IF NOT EXISTS public.madrasa_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  madrasa_name_bn TEXT NOT NULL DEFAULT 'জামিয়া দারুল উলুম মাদ্রাসা',
  address_bn TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  receipt_footer_bn TEXT NOT NULL DEFAULT 'জাযাকাল্লাহু খাইরান। এই রসিদটি সংরক্ষণ করুন।',
  updated_by UUID REFERENCES public.user_profiles(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.madrasa_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- 4. Waiver & Refund Approval Requests (Admin-only approval)
CREATE TABLE IF NOT EXISTS public.waiver_and_refund_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  invoice_id UUID REFERENCES public.monthly_invoices(id) ON DELETE RESTRICT,
  payment_id UUID REFERENCES public.payments(id) ON DELETE RESTRICT,
  request_type public.adjustment_type_enum NOT NULL,
  amount_paisa BIGINT NOT NULL CHECK (amount_paisa > 0),
  reason_bn TEXT NOT NULL,
  status public.approval_status_enum NOT NULL DEFAULT 'pending',
  requested_by UUID NOT NULL REFERENCES public.user_profiles(id),
  reviewed_by UUID REFERENCES public.user_profiles(id),
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_profiles_role ON public.user_profiles (role, is_active);
CREATE INDEX IF NOT EXISTS idx_waiver_requests_status ON public.waiver_and_refund_requests (status, created_at DESC);

-- 5. Hardened Authorization Helper Functions (SECURITY DEFINER + fixed search_path)
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS public.app_role_enum
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role
  FROM public.user_profiles
  WHERE id = auth.uid()
    AND is_active = TRUE
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_active_user()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_profiles
    WHERE id = auth.uid()
      AND is_active = TRUE
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_user_role() = 'admin', FALSE);
$$;

CREATE OR REPLACE FUNCTION public.can_collect_payments()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_user_role() IN ('admin', 'accountant'), FALSE);
$$;

-- 6. Auto-create Profile on Signup (Strict Least Privilege: defaults to 'viewer')
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.user_profiles (id, email, full_name_bn, role, is_active)
  VALUES (
    NEW.id,
    LOWER(NEW.email),
    COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data->>'full_name_bn'), ''), 'নতুন ব্যবহারকারী'),
    'viewer',
    TRUE
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- 7. Anti-Privilege-Escalation Trigger (Users cannot change their own role or active flag)
CREATE OR REPLACE FUNCTION public.prevent_self_role_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF (NEW.role IS DISTINCT FROM OLD.role OR NEW.is_active IS DISTINCT FROM OLD.is_active)
     AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'শুধুমাত্র অ্যাডমিন ব্যবহারকারীর ভূমিকা বা সক্রিয়তা পরিবর্তন করতে পারবেন।';
  END IF;
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_role_escalation ON public.user_profiles;
CREATE TRIGGER trg_prevent_role_escalation
BEFORE UPDATE ON public.user_profiles
FOR EACH ROW EXECUTE FUNCTION public.prevent_self_role_escalation();

-- 8. Enable & Force Row Level Security on All Tables
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_profiles FORCE ROW LEVEL SECURITY;

ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.students FORCE ROW LEVEL SECURITY;

ALTER TABLE public.monthly_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.monthly_invoices FORCE ROW LEVEL SECURITY;

ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments FORCE ROW LEVEL SECURITY;

ALTER TABLE public.waiver_and_refund_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.waiver_and_refund_requests FORCE ROW LEVEL SECURITY;

ALTER TABLE public.madrasa_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.madrasa_settings FORCE ROW LEVEL SECURITY;

-- 9. RLS Policies: user_profiles
DROP POLICY IF EXISTS "profiles_select_self_or_admin" ON public.user_profiles;
CREATE POLICY "profiles_select_self_or_admin"
ON public.user_profiles
FOR SELECT
TO authenticated
USING (id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "profiles_update_self_limited" ON public.user_profiles;
CREATE POLICY "profiles_update_self_limited"
ON public.user_profiles
FOR UPDATE
TO authenticated
USING (id = auth.uid() AND public.is_active_user())
WITH CHECK (id = auth.uid());

DROP POLICY IF EXISTS "profiles_admin_all" ON public.user_profiles;
CREATE POLICY "profiles_admin_all"
ON public.user_profiles
FOR ALL
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

-- 10. RLS Policies: students
-- Admin, Accountant, Viewer: READ
-- Admin only: INSERT, UPDATE, DELETE
DROP POLICY IF EXISTS "students_read_all_active_roles" ON public.students;
CREATE POLICY "students_read_all_active_roles"
ON public.students
FOR SELECT
TO authenticated
USING (public.is_active_user());

DROP POLICY IF EXISTS "students_write_admin_only" ON public.students;
CREATE POLICY "students_write_admin_only"
ON public.students
FOR ALL
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

-- 11. RLS Policies: monthly_invoices
-- Admin, Accountant, Viewer: READ
-- Admin only: direct INSERT, UPDATE, DELETE (Accountant updates invoice paid totals strictly via record_student_payment_tx RPC)
DROP POLICY IF EXISTS "invoices_read_all_active_roles" ON public.monthly_invoices;
CREATE POLICY "invoices_read_all_active_roles"
ON public.monthly_invoices
FOR SELECT
TO authenticated
USING (public.is_active_user());

DROP POLICY IF EXISTS "invoices_write_admin_only" ON public.monthly_invoices;
CREATE POLICY "invoices_write_admin_only"
ON public.monthly_invoices
FOR ALL
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

-- 12. RLS Policies: payments (Append-only immutable ledger)
-- Admin, Accountant, Viewer: READ
-- Direct client INSERT/UPDATE/DELETE blocked; payments MUST be recorded via record_student_payment_tx or reverse_payment_tx
DROP POLICY IF EXISTS "payments_read_all_active_roles" ON public.payments;
CREATE POLICY "payments_read_all_active_roles"
ON public.payments
FOR SELECT
TO authenticated
USING (public.is_active_user());

-- 13. RLS Policies: waiver_and_refund_requests
DROP POLICY IF EXISTS "waiver_requests_read_active" ON public.waiver_and_refund_requests;
CREATE POLICY "waiver_requests_read_active"
ON public.waiver_and_refund_requests
FOR SELECT
TO authenticated
USING (public.is_active_user());

DROP POLICY IF EXISTS "waiver_requests_insert_collector" ON public.waiver_and_refund_requests;
CREATE POLICY "waiver_requests_insert_collector"
ON public.waiver_and_refund_requests
FOR INSERT
TO authenticated
WITH CHECK (
  public.can_collect_payments()
  AND requested_by = auth.uid()
  AND status = 'pending'
  AND reviewed_by IS NULL
);

DROP POLICY IF EXISTS "waiver_requests_update_admin_only" ON public.waiver_and_refund_requests;
CREATE POLICY "waiver_requests_update_admin_only"
ON public.waiver_and_refund_requests
FOR UPDATE
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

-- 14. RLS Policies: madrasa_settings
DROP POLICY IF EXISTS "settings_read_active" ON public.madrasa_settings;
CREATE POLICY "settings_read_active"
ON public.madrasa_settings
FOR SELECT
TO authenticated
USING (public.is_active_user());

DROP POLICY IF EXISTS "settings_write_admin_only" ON public.madrasa_settings;
CREATE POLICY "settings_write_admin_only"
ON public.madrasa_settings
FOR UPDATE
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

-- 15. Hardened Transactional RPC: Record Payment (Admin & Accountant ONLY)
CREATE OR REPLACE FUNCTION public.record_student_payment_tx(
  p_invoice_id UUID,
  p_amount_paisa BIGINT,
  p_payment_method public.payment_method_enum,
  p_transaction_ref TEXT,
  p_note_bn TEXT,
  p_idempotency_key TEXT
)
RETURNS public.payments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_invoice public.monthly_invoices%ROWTYPE;
  v_existing public.payments%ROWTYPE;
  v_inserted public.payments%ROWTYPE;
  v_new_total_paid BIGINT;
  v_new_status public.invoice_status_enum;
  v_receipt_no TEXT;
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_collect_payments() THEN
    RAISE EXCEPTION 'অনুমতি নেই: শুধুমাত্র সক্রিয় অ্যাডমিন বা হিসাবরক্ষক ফি গ্রহণ করতে পারবেন।';
  END IF;

  IF p_amount_paisa <= 0 THEN
    RAISE EXCEPTION 'টাকার পরিমাণ শূন্যের চেয়ে বেশি হতে হবে।';
  END IF;

  IF p_payment_method <> 'cash' AND LENGTH(TRIM(COALESCE(p_transaction_ref, ''))) < 4 THEN
    RAISE EXCEPTION 'ডিজিটাল পেমেন্টের জন্য ট্রানজেকশন রেফারেন্স নম্বর আবশ্যক।';
  END IF;

  SELECT * INTO v_existing FROM public.payments WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    RETURN v_existing;
  END IF;

  SELECT * INTO v_invoice
  FROM public.monthly_invoices
  WHERE id = p_invoice_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'মাসিক বিল পাওয়া যায়নি।';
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
    auth.uid()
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

-- 16. Hardened Transactional RPC: Admin-Only Refund / Payment Reversal (Never Deletes History)
CREATE OR REPLACE FUNCTION public.reverse_payment_tx(
  p_original_payment_id UUID,
  p_reason_bn TEXT,
  p_idempotency_key TEXT
)
RETURNS public.payments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_original public.payments%ROWTYPE;
  v_invoice public.monthly_invoices%ROWTYPE;
  v_existing public.payments%ROWTYPE;
  v_reversal public.payments%ROWTYPE;
  v_new_total_paid BIGINT;
  v_new_status public.invoice_status_enum;
  v_receipt_no TEXT;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'অনুমতি নেই: শুধুমাত্র অ্যাডমিন রিফান্ড বা রিভার্সাল অনুমোদন করতে পারবেন।';
  END IF;

  IF LENGTH(TRIM(COALESCE(p_reason_bn, ''))) < 3 THEN
    RAISE EXCEPTION 'রিফান্ড বা রিভার্সালের কারণ উল্লেখ করা আবশ্যক।';
  END IF;

  SELECT * INTO v_existing FROM public.payments WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    RETURN v_existing;
  END IF;

  SELECT * INTO v_original
  FROM public.payments
  WHERE id = p_original_payment_id
    AND entry_type = 'payment';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'মূল পেমেন্ট রসিদ পাওয়া যায়নি।';
  END IF;

  IF EXISTS (SELECT 1 FROM public.payments WHERE reverses_payment_id = p_original_payment_id) THEN
    RAISE EXCEPTION 'এই পেমেন্টটি ইতিমধ্যে রিভার্স করা হয়েছে।';
  END IF;

  SELECT * INTO v_invoice
  FROM public.monthly_invoices
  WHERE id = v_original.invoice_id
  FOR UPDATE;

  v_new_total_paid := GREATEST(0, v_invoice.total_paid_paisa - v_original.amount_paisa);
  IF v_new_total_paid >= v_invoice.net_payable_paisa THEN
    v_new_status := 'paid';
  ELSIF v_new_total_paid > 0 THEN
    v_new_status := 'partial';
  ELSE
    v_new_status := 'unpaid';
  END IF;

  v_receipt_no := 'REV-' || TO_CHAR(NOW(), 'YYYYMM') || '-' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 6));

  INSERT INTO public.payments (
    receipt_number,
    invoice_id,
    student_id,
    entry_type,
    amount_paisa,
    payment_method,
    transaction_ref,
    note_bn,
    reverses_payment_id,
    idempotency_key,
    recorded_by
  ) VALUES (
    v_receipt_no,
    v_original.invoice_id,
    v_original.student_id,
    'reversal',
    v_original.amount_paisa,
    v_original.payment_method,
    v_original.transaction_ref,
    TRIM(p_reason_bn),
    v_original.id,
    p_idempotency_key,
    auth.uid()
  )
  RETURNING * INTO v_reversal;

  UPDATE public.monthly_invoices
  SET total_paid_paisa = v_new_total_paid,
      status = v_new_status,
      updated_at = NOW()
  WHERE id = v_invoice.id;

  RETURN v_reversal;
END;
$$;

-- 17. Hardened Admin-Only Role Management RPC (Prevents Locking Out Last Active Admin)
CREATE OR REPLACE FUNCTION public.admin_set_user_role(
  p_target_user_id UUID,
  p_new_role public.app_role_enum,
  p_is_active BOOLEAN
)
RETURNS public.user_profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_target public.user_profiles%ROWTYPE;
  v_remaining_admins INTEGER;
  v_updated public.user_profiles%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'অনুমতি নেই: শুধুমাত্র অ্যাডমিন ব্যবহারকারীর ভূমিকা পরিবর্তন করতে পারবেন।';
  END IF;

  SELECT * INTO v_target FROM public.user_profiles WHERE id = p_target_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ব্যবহারকারী পাওয়া যায়নি।';
  END IF;

  IF v_target.role = 'admin' AND (p_new_role <> 'admin' OR p_is_active = FALSE) THEN
    SELECT COUNT(*) INTO v_remaining_admins
    FROM public.user_profiles
    WHERE role = 'admin' AND is_active = TRUE AND id <> p_target_user_id;

    IF v_remaining_admins < 1 THEN
      RAISE EXCEPTION 'সর্বশেষ সক্রিয় অ্যাডমিনকে অপসারণ বা নিষ্ক্রিয় করা যাবে না।';
    END IF;
  END IF;

  UPDATE public.user_profiles
  SET role = p_new_role,
      is_active = p_is_active,
      updated_at = NOW()
  WHERE id = p_target_user_id
  RETURNING * INTO v_updated;

  RETURN v_updated;
END;
$$;

-- 18. Hardened Admin-Only Waiver & Refund Approval RPC
CREATE OR REPLACE FUNCTION public.approve_waiver_or_refund_tx(
  p_request_id UUID,
  p_decision public.approval_status_enum
)
RETURNS public.waiver_and_refund_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req public.waiver_and_refund_requests%ROWTYPE;
  v_invoice public.monthly_invoices%ROWTYPE;
  v_new_waiver BIGINT;
  v_new_net BIGINT;
  v_new_status public.invoice_status_enum;
  v_updated public.waiver_and_refund_requests%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'অনুমতি নেই: শুধুমাত্র অ্যাডমিন ছাড় বা রিফান্ড অনুমোদন করতে পারবেন।';
  END IF;

  IF p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'অবৈধ সিদ্ধান্ত: শুধুমাত্র অনুমোদিত বা প্রত্যাখ্যাত গ্রহণযোগ্য।';
  END IF;

  SELECT * INTO v_req
  FROM public.waiver_and_refund_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'আবেদনটি পাওয়া যায়নি।';
  END IF;

  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'এই আবেদনটি ইতিমধ্যে নিষ্পত্তি হয়েছে।';
  END IF;

  IF p_decision = 'approved' AND v_req.request_type = 'waiver' AND v_req.invoice_id IS NOT NULL THEN
    SELECT * INTO v_invoice
    FROM public.monthly_invoices
    WHERE id = v_req.invoice_id
    FOR UPDATE;

    IF FOUND THEN
      v_new_waiver := LEAST(v_invoice.gross_fee_paisa, v_invoice.waiver_paisa + v_req.amount_paisa);
      v_new_net := GREATEST(0, v_invoice.gross_fee_paisa - v_new_waiver);
      IF v_invoice.total_paid_paisa >= v_new_net THEN
        v_new_status := 'paid';
      ELSIF v_invoice.total_paid_paisa > 0 THEN
        v_new_status := 'partial';
      ELSE
        v_new_status := 'unpaid';
      END IF;

      UPDATE public.monthly_invoices
      SET waiver_paisa = v_new_waiver,
          status = v_new_status,
          updated_at = NOW()
      WHERE id = v_invoice.id;
    END IF;
  END IF;

  UPDATE public.waiver_and_refund_requests
  SET status = p_decision,
      reviewed_by = auth.uid(),
      reviewed_at = NOW()
  WHERE id = v_req.id
  RETURNING * INTO v_updated;

  RETURN v_updated;
END;
$$;

-- 19. Lock Down Function Execution Privileges (Revoke PUBLIC/anon, Grant authenticated only)
REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_active_user() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_collect_payments() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_student_payment_tx(UUID, BIGINT, public.payment_method_enum, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reverse_payment_tx(UUID, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_set_user_role(UUID, public.app_role_enum, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.approve_waiver_or_refund_tx(UUID, public.approval_status_enum) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_active_user() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_collect_payments() TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_student_payment_tx(UUID, BIGINT, public.payment_method_enum, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reverse_payment_tx(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_user_role(UUID, public.app_role_enum, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.approve_waiver_or_refund_tx(UUID, public.approval_status_enum) TO authenticated;
