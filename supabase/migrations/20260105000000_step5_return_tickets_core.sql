-- ============================================================================
-- RevLog 2.0 — Step 5: Return Tickets Core, Line Items, Stage History,
--                      Activity Logs & Private Attachments Storage Bucket
-- Tables: return_code_counters, return_tickets, return_line_items,
--         ticket_attachments, ticket_stage_history, ticket_activity_logs
-- RPCs:   next_return_code(p_brand_id UUID, p_return_type_code TEXT)
-- Loopholes Addressed:
--   LP-07: Nullable invoice_number / invoice_date strictly gated by is_excess_item
--          + init_ok_qty + init_scrap_qty + init_damaged_qty = init_total_qty
--   LP-08: calculated_value alongside editable initial_value + unit_price_snapshot
--   LP-09: Direct-to-Warehouse bypass support (insp_*_qty pre-fill + CLOSURE_TYPE_PENDING)
--   LP-13: All user foreign keys reference public.app_users(id)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Brand 3-Char Short Code (`brands.brand_code`) & Daily Return Counter
-- ----------------------------------------------------------------------------

ALTER TABLE public.brands
  ADD COLUMN IF NOT EXISTS brand_code VARCHAR(3);

CREATE OR REPLACE FUNCTION public.derive_brand_short_code(p_name TEXT)
RETURNS VARCHAR(3)
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT rpad(
    left(regexp_replace(upper(COALESCE(p_name, '')), '[^A-Z0-9]+', '', 'g'), 3),
    3,
    'X'
  )::VARCHAR(3);
$$;

-- Backfill existing brands cleanly using first 3 uppercase alphanumeric chars (padded with 'X')
UPDATE public.brands
SET brand_code = public.derive_brand_short_code(name)
WHERE brand_code IS NULL OR brand_code !~ '^[A-Z0-9]{3}$';

-- Auto-populate / normalize brand_code on future brand onboarding inserts or updates
CREATE OR REPLACE FUNCTION public.ensure_brand_code_before_write()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.brand_code IS NULL OR btrim(NEW.brand_code) = '' THEN
    NEW.brand_code := public.derive_brand_short_code(NEW.name);
  ELSE
    NEW.brand_code := upper(btrim(NEW.brand_code));
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ensure_brand_code_before_write ON public.brands;
CREATE TRIGGER trg_ensure_brand_code_before_write
  BEFORE INSERT OR UPDATE ON public.brands
  FOR EACH ROW
  EXECUTE FUNCTION public.ensure_brand_code_before_write();

ALTER TABLE public.brands
  ALTER COLUMN brand_code SET NOT NULL;

ALTER TABLE public.brands
  DROP CONSTRAINT IF EXISTS chk_brands_brand_code;

ALTER TABLE public.brands
  ADD CONSTRAINT chk_brands_brand_code CHECK (brand_code ~ '^[A-Z0-9]{3}$');

-- Daily IST per-brand sequence counter
CREATE TABLE IF NOT EXISTS public.return_code_counters (
  brand_id UUID NOT NULL REFERENCES public.brands(id) ON DELETE CASCADE,
  counter_date DATE NOT NULL,
  last_seq INT NOT NULL DEFAULT 0 CHECK (last_seq >= 0),
  PRIMARY KEY (brand_id, counter_date)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.return_code_counters TO service_role;
ALTER TABLE public.return_code_counters ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 2. RLS Role Helper Functions for Step 5 Return Lifecycle
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.can_initiate_return_for(target_brand_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.app_users u
    JOIN public.user_brand_memberships m ON m.user_id = u.id
    JOIN public.brands b ON b.id = m.brand_id
    WHERE u.id = public.current_app_user_id()
      AND NOT public.is_super_admin()
      AND u.user_type IN ('BRAND_ADMIN', 'BUSINESS_USER')
      AND m.brand_id = target_brand_id
      AND m.status = 'APPROVED'
      AND b.status = 'APPROVED'
      AND (
        public.is_brand_admin_for(target_brand_id)
        OR 'INITIATOR' = ANY(m.roles)
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.has_any_stage_write_role_for(target_brand_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.app_users u
    JOIN public.user_brand_memberships m ON m.user_id = u.id
    JOIN public.brands b ON b.id = m.brand_id
    WHERE u.id = public.current_app_user_id()
      AND NOT public.is_super_admin()
      AND u.user_type IN ('BRAND_ADMIN', 'BUSINESS_USER')
      AND m.brand_id = target_brand_id
      AND m.status = 'APPROVED'
      AND b.status = 'APPROVED'
      AND (
        public.is_brand_admin_for(target_brand_id)
        OR m.roles && ARRAY[
          'INITIATOR',
          'APPROVER',
          'WAREHOUSE_INCHARGE',
          'INSPECTION_INCHARGE',
          'CLOSURE_CNAF',
          'CLOSURE_FOC',
          'CLOSURE_WARRANTY'
        ]::TEXT[]
      )
  );
$$;

GRANT EXECUTE ON FUNCTION public.can_initiate_return_for(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_any_stage_write_role_for(UUID) TO authenticated;

-- Atomic daily IST Return Code generator: {BRAND_3}-{RETURN_TYPE_2}-{YYYYMMDD}-{COUNTER}
CREATE OR REPLACE FUNCTION public.next_return_code(
  p_brand_id UUID,
  p_return_type_code TEXT
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_brand_code TEXT;
  v_rt_code TEXT;
  v_counter_date DATE := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_seq INT;
  v_padded_seq TEXT;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    IF public.is_super_admin() OR NOT public.can_initiate_return_for(p_brand_id) THEN
      RAISE EXCEPTION 'Only an approved Initiator or Brand Admin of this brand can generate return codes'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT b.brand_code
  INTO v_brand_code
  FROM public.brands b
  WHERE b.id = p_brand_id;

  IF v_brand_code IS NULL THEN
    RAISE EXCEPTION 'Brand % was not found when generating return_code', p_brand_id
      USING ERRCODE = '23503';
  END IF;

  v_rt_code := rpad(
    left(regexp_replace(upper(COALESCE(p_return_type_code, '')), '[^A-Z0-9]+', '', 'g'), 2),
    2,
    'X'
  );

  INSERT INTO public.return_code_counters (brand_id, counter_date, last_seq)
  VALUES (p_brand_id, v_counter_date, 1)
  ON CONFLICT (brand_id, counter_date)
  DO UPDATE SET last_seq = public.return_code_counters.last_seq + 1
  RETURNING last_seq INTO v_seq;

  v_padded_seq := lpad(v_seq::text, GREATEST(3, length(v_seq::text)), '0');

  RETURN v_brand_code || '-' || v_rt_code || '-' || to_char(v_counter_date, 'YYYYMMDD') || '-' || v_padded_seq;
END;
$$;

GRANT EXECUTE ON FUNCTION public.next_return_code(UUID, TEXT) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 3. `return_tickets` (UUID Metadata FKs — ON DELETE RESTRICT)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.return_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_mongo_id TEXT UNIQUE,
  brand_id UUID NOT NULL REFERENCES public.brands(id) ON DELETE CASCADE,
  return_code TEXT NOT NULL,
  dealer_id UUID NOT NULL REFERENCES public.dealers(id) ON DELETE RESTRICT,
  region_id UUID NOT NULL REFERENCES public.custom_metadata(id) ON DELETE RESTRICT,
  return_type_id UUID NOT NULL REFERENCES public.custom_metadata(id) ON DELETE RESTRICT,
  return_reason_id UUID NOT NULL REFERENCES public.custom_metadata(id) ON DELETE RESTRICT,
  return_sub_reason_id UUID REFERENCES public.custom_metadata(id) ON DELETE RESTRICT,
  purchase_duration_id UUID REFERENCES public.custom_metadata(id) ON DELETE RESTRICT,
  return_value_slab_id UUID REFERENCES public.custom_metadata(id) ON DELETE RESTRICT,
  description TEXT,
  calculated_value NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (calculated_value >= 0),
  initial_value NUMERIC(12,2) NOT NULL CHECK (initial_value >= 0),
  final_closed_value NUMERIC(12,2) CHECK (final_closed_value IS NULL OR final_closed_value >= 0),
  value_variance NUMERIC(12,2) GENERATED ALWAYS AS (
    CASE
      WHEN final_closed_value IS NULL THEN NULL
      ELSE final_closed_value - initial_value
    END
  ) STORED,
  is_direct_to_warehouse BOOLEAN NOT NULL DEFAULT false,
  is_incomplete_return BOOLEAN NOT NULL DEFAULT false,
  current_stage TEXT NOT NULL CHECK (
    current_stage IN (
      'APPROVAL',
      'TRANSPORT_ASSIGN',
      'PICKUP_PENDING',
      'IN_TRANSIT',
      'WAREHOUSE_RECEIPT',
      'INSPECTION',
      'CLOSURE_TYPE_PENDING',
      'CLOSURE_SETTLEMENT',
      'CLOSED',
      'REJECTED',
      'CANCELLED'
    )
  ),
  assigned_user_id UUID REFERENCES public.app_users(id) ON DELETE RESTRICT,
  assigned_transporter_id UUID REFERENCES public.transporters(id) ON DELETE RESTRICT,
  created_by UUID NOT NULL REFERENCES public.app_users(id) ON DELETE RESTRICT,
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_at TIMESTAMPTZ,
  UNIQUE (brand_id, return_code)
);

CREATE INDEX IF NOT EXISTS idx_return_tickets_brand_stage_activity
  ON public.return_tickets (brand_id, current_stage, last_activity_at DESC);

CREATE INDEX IF NOT EXISTS idx_return_tickets_brand_assignee_stage
  ON public.return_tickets (brand_id, assigned_user_id, current_stage);

CREATE INDEX IF NOT EXISTS idx_return_tickets_brand_dealer
  ON public.return_tickets (brand_id, dealer_id);

-- Metadata FK indexes for fast 409 delete-protection lookups
CREATE INDEX IF NOT EXISTS idx_return_tickets_region
  ON public.return_tickets (brand_id, region_id);

CREATE INDEX IF NOT EXISTS idx_return_tickets_return_type
  ON public.return_tickets (brand_id, return_type_id);

CREATE INDEX IF NOT EXISTS idx_return_tickets_return_reason
  ON public.return_tickets (brand_id, return_reason_id);

CREATE INDEX IF NOT EXISTS idx_return_tickets_return_sub_reason
  ON public.return_tickets (brand_id, return_sub_reason_id)
  WHERE return_sub_reason_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_return_tickets_purchase_duration
  ON public.return_tickets (brand_id, purchase_duration_id)
  WHERE purchase_duration_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_return_tickets_value_slab
  ON public.return_tickets (brand_id, return_value_slab_id)
  WHERE return_value_slab_id IS NOT NULL;

-- Assigned Transporter helper now that `return_tickets` exists
CREATE OR REPLACE FUNCTION public.is_assigned_transporter_for_ticket(target_ticket_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.return_tickets rt
    JOIN public.transporters t
      ON t.id = rt.assigned_transporter_id
     AND t.brand_id = rt.brand_id
    JOIN public.app_users u
      ON lower(u.email) = lower(t.email)
    JOIN public.user_brand_memberships m
      ON m.user_id = u.id
     AND m.brand_id = rt.brand_id
    JOIN public.brands b
      ON b.id = rt.brand_id
    WHERE rt.id = target_ticket_id
      AND u.id = public.current_app_user_id()
      AND u.user_type = 'TRANSPORTER'
      AND m.status = 'APPROVED'
      AND b.status = 'APPROVED'
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_assigned_transporter_for_ticket(UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. `return_line_items` (LP-07 & LP-08)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.return_line_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES public.return_tickets(id) ON DELETE CASCADE,
  brand_id UUID NOT NULL REFERENCES public.brands(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  product_code TEXT NOT NULL,
  product_name TEXT NOT NULL,
  unit_price_snapshot NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (unit_price_snapshot >= 0),
  invoice_number TEXT,
  invoice_date DATE,
  is_excess_item BOOLEAN NOT NULL DEFAULT false,
  init_total_qty INT NOT NULL DEFAULT 0 CHECK (init_total_qty >= 0),
  init_ok_qty INT NOT NULL DEFAULT 0 CHECK (init_ok_qty >= 0),
  init_scrap_qty INT NOT NULL DEFAULT 0 CHECK (init_scrap_qty >= 0),
  init_damaged_qty INT NOT NULL DEFAULT 0 CHECK (init_damaged_qty >= 0),
  insp_total_qty INT CHECK (insp_total_qty IS NULL OR insp_total_qty >= 0),
  insp_ok_qty INT CHECK (insp_ok_qty IS NULL OR insp_ok_qty >= 0),
  insp_scrap_qty INT CHECK (insp_scrap_qty IS NULL OR insp_scrap_qty >= 0),
  insp_damaged_qty INT CHECK (insp_damaged_qty IS NULL OR insp_damaged_qty >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_return_line_items_init_qty_sum CHECK (
    init_ok_qty + init_scrap_qty + init_damaged_qty = init_total_qty
  ),
  CONSTRAINT chk_return_line_items_init_invoice CHECK (
    is_excess_item = true
    OR (
      init_total_qty > 0
      AND invoice_number IS NOT NULL
      AND btrim(invoice_number) <> ''
      AND invoice_date IS NOT NULL
    )
  ),
  CONSTRAINT chk_return_line_items_insp_qty_sum CHECK (
    insp_total_qty IS NULL
    OR (
      insp_ok_qty IS NOT NULL
      AND insp_scrap_qty IS NOT NULL
      AND insp_damaged_qty IS NOT NULL
      AND insp_ok_qty + insp_scrap_qty + insp_damaged_qty = insp_total_qty
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_return_line_items_ticket
  ON public.return_line_items (brand_id, ticket_id);

CREATE INDEX IF NOT EXISTS idx_return_line_items_product
  ON public.return_line_items (brand_id, product_id);

-- ----------------------------------------------------------------------------
-- 5. `ticket_attachments`, `ticket_stage_history`, and `ticket_activity_logs`
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.ticket_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES public.return_tickets(id) ON DELETE CASCADE,
  brand_id UUID NOT NULL REFERENCES public.brands(id) ON DELETE CASCADE,
  stage TEXT NOT NULL,
  file_name TEXT NOT NULL,
  file_type TEXT NOT NULL,
  file_size_bytes INT NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 5242880),
  storage_path TEXT NOT NULL,
  uploaded_by UUID NOT NULL REFERENCES public.app_users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ticket_attachments_ticket_stage
  ON public.ticket_attachments (brand_id, ticket_id, stage);

CREATE TABLE IF NOT EXISTS public.ticket_stage_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES public.return_tickets(id) ON DELETE CASCADE,
  brand_id UUID NOT NULL REFERENCES public.brands(id) ON DELETE CASCADE,
  stage TEXT NOT NULL,
  assigned_to_user_id UUID REFERENCES public.app_users(id) ON DELETE RESTRICT,
  acted_by_user_id UUID REFERENCES public.app_users(id) ON DELETE RESTRICT,
  action TEXT NOT NULL,
  remarks TEXT,
  entered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_ticket_stage_history_ticket_entered
  ON public.ticket_stage_history (brand_id, ticket_id, entered_at DESC);

CREATE TABLE IF NOT EXISTS public.ticket_activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES public.return_tickets(id) ON DELETE CASCADE,
  brand_id UUID NOT NULL REFERENCES public.brands(id) ON DELETE CASCADE,
  actor_user_id UUID REFERENCES public.app_users(id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL,
  message TEXT NOT NULL,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ticket_activity_logs_ticket_created
  ON public.ticket_activity_logs (brand_id, ticket_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 6. Grants & Strict Brand-Isolated RLS Policies
-- ----------------------------------------------------------------------------

GRANT SELECT, INSERT, UPDATE, DELETE ON public.return_tickets TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.return_line_items TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ticket_attachments TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ticket_stage_history TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ticket_activity_logs TO authenticated, service_role;

ALTER TABLE public.return_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.return_line_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_stage_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_activity_logs ENABLE ROW LEVEL SECURITY;

-- 6.1 `return_tickets`
DROP POLICY IF EXISTS return_tickets_select_policy ON public.return_tickets;
CREATE POLICY return_tickets_select_policy ON public.return_tickets
  FOR SELECT
  TO authenticated
  USING (
    public.is_super_admin()
    OR public.is_internal_brand_member(brand_id)
    OR public.is_assigned_transporter_for_ticket(id)
  );

DROP POLICY IF EXISTS return_tickets_insert_policy ON public.return_tickets;
CREATE POLICY return_tickets_insert_policy ON public.return_tickets
  FOR INSERT
  TO authenticated
  WITH CHECK (
    NOT public.is_super_admin()
    AND public.can_initiate_return_for(brand_id)
    AND created_by = public.current_app_user_id()
  );

DROP POLICY IF EXISTS return_tickets_update_policy ON public.return_tickets;
CREATE POLICY return_tickets_update_policy ON public.return_tickets
  FOR UPDATE
  TO authenticated
  USING (
    NOT public.is_super_admin()
    AND (
      public.has_any_stage_write_role_for(brand_id)
      OR public.is_assigned_transporter_for_ticket(id)
    )
  )
  WITH CHECK (
    NOT public.is_super_admin()
    AND (
      public.has_any_stage_write_role_for(brand_id)
      OR public.is_assigned_transporter_for_ticket(id)
    )
  );

DROP POLICY IF EXISTS return_tickets_delete_policy ON public.return_tickets;
CREATE POLICY return_tickets_delete_policy ON public.return_tickets
  FOR DELETE
  TO authenticated
  USING (
    NOT public.is_super_admin()
    AND public.is_brand_admin_for(brand_id)
  );

-- 6.2 `return_line_items`
DROP POLICY IF EXISTS return_line_items_select_policy ON public.return_line_items;
CREATE POLICY return_line_items_select_policy ON public.return_line_items
  FOR SELECT
  TO authenticated
  USING (
    public.is_super_admin()
    OR public.is_internal_brand_member(brand_id)
    OR public.is_assigned_transporter_for_ticket(ticket_id)
  );

DROP POLICY IF EXISTS return_line_items_insert_policy ON public.return_line_items;
CREATE POLICY return_line_items_insert_policy ON public.return_line_items
  FOR INSERT
  TO authenticated
  WITH CHECK (
    NOT public.is_super_admin()
    AND public.has_any_stage_write_role_for(brand_id)
  );

DROP POLICY IF EXISTS return_line_items_update_policy ON public.return_line_items;
CREATE POLICY return_line_items_update_policy ON public.return_line_items
  FOR UPDATE
  TO authenticated
  USING (
    NOT public.is_super_admin()
    AND public.has_any_stage_write_role_for(brand_id)
  )
  WITH CHECK (
    NOT public.is_super_admin()
    AND public.has_any_stage_write_role_for(brand_id)
  );

DROP POLICY IF EXISTS return_line_items_delete_policy ON public.return_line_items;
CREATE POLICY return_line_items_delete_policy ON public.return_line_items
  FOR DELETE
  TO authenticated
  USING (
    NOT public.is_super_admin()
    AND public.is_brand_admin_for(brand_id)
  );

-- 6.3 `ticket_attachments`
DROP POLICY IF EXISTS ticket_attachments_select_policy ON public.ticket_attachments;
CREATE POLICY ticket_attachments_select_policy ON public.ticket_attachments
  FOR SELECT
  TO authenticated
  USING (
    public.is_super_admin()
    OR public.is_internal_brand_member(brand_id)
    OR public.is_assigned_transporter_for_ticket(ticket_id)
  );

DROP POLICY IF EXISTS ticket_attachments_insert_policy ON public.ticket_attachments;
CREATE POLICY ticket_attachments_insert_policy ON public.ticket_attachments
  FOR INSERT
  TO authenticated
  WITH CHECK (
    NOT public.is_super_admin()
    AND uploaded_by = public.current_app_user_id()
    AND (
      public.has_any_stage_write_role_for(brand_id)
      OR public.is_assigned_transporter_for_ticket(ticket_id)
    )
  );

DROP POLICY IF EXISTS ticket_attachments_delete_policy ON public.ticket_attachments;
CREATE POLICY ticket_attachments_delete_policy ON public.ticket_attachments
  FOR DELETE
  TO authenticated
  USING (
    NOT public.is_super_admin()
    AND public.is_brand_admin_for(brand_id)
  );

-- 6.4 `ticket_stage_history`
DROP POLICY IF EXISTS ticket_stage_history_select_policy ON public.ticket_stage_history;
CREATE POLICY ticket_stage_history_select_policy ON public.ticket_stage_history
  FOR SELECT
  TO authenticated
  USING (
    public.is_super_admin()
    OR public.is_internal_brand_member(brand_id)
  );

DROP POLICY IF EXISTS ticket_stage_history_insert_policy ON public.ticket_stage_history;
CREATE POLICY ticket_stage_history_insert_policy ON public.ticket_stage_history
  FOR INSERT
  TO authenticated
  WITH CHECK (
    NOT public.is_super_admin()
    AND (
      public.has_any_stage_write_role_for(brand_id)
      OR public.is_assigned_transporter_for_ticket(ticket_id)
    )
  );

DROP POLICY IF EXISTS ticket_stage_history_update_policy ON public.ticket_stage_history;
CREATE POLICY ticket_stage_history_update_policy ON public.ticket_stage_history
  FOR UPDATE
  TO authenticated
  USING (
    NOT public.is_super_admin()
    AND (
      public.has_any_stage_write_role_for(brand_id)
      OR public.is_assigned_transporter_for_ticket(ticket_id)
    )
  )
  WITH CHECK (
    NOT public.is_super_admin()
    AND (
      public.has_any_stage_write_role_for(brand_id)
      OR public.is_assigned_transporter_for_ticket(ticket_id)
    )
  );

-- 6.5 `ticket_activity_logs` (Internal + Super Admin SELECT only; zero Transporter comment visibility)
DROP POLICY IF EXISTS ticket_activity_logs_select_policy ON public.ticket_activity_logs;
CREATE POLICY ticket_activity_logs_select_policy ON public.ticket_activity_logs
  FOR SELECT
  TO authenticated
  USING (
    public.is_super_admin()
    OR public.is_internal_brand_member(brand_id)
  );

DROP POLICY IF EXISTS ticket_activity_logs_insert_policy ON public.ticket_activity_logs;
CREATE POLICY ticket_activity_logs_insert_policy ON public.ticket_activity_logs
  FOR INSERT
  TO authenticated
  WITH CHECK (
    NOT public.is_super_admin()
    AND (
      public.is_internal_brand_member(brand_id)
      OR public.is_assigned_transporter_for_ticket(ticket_id)
    )
  );

-- ----------------------------------------------------------------------------
-- 7. Private Supabase Storage Bucket (`revlog-attachments`, <= 5 MB) & Folder RLS
-- ----------------------------------------------------------------------------

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'revlog-attachments',
  'revlog-attachments',
  false,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE
SET public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS revlog_attachments_select_policy ON storage.objects;
CREATE POLICY revlog_attachments_select_policy ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'revlog-attachments'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    AND (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    AND (
      public.is_super_admin()
      OR public.is_internal_brand_member(((storage.foldername(name))[1])::uuid)
      OR public.is_assigned_transporter_for_ticket(((storage.foldername(name))[2])::uuid)
    )
  );

DROP POLICY IF EXISTS revlog_attachments_insert_policy ON storage.objects;
CREATE POLICY revlog_attachments_insert_policy ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'revlog-attachments'
    AND NOT public.is_super_admin()
    AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    AND (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    AND (
      public.has_any_stage_write_role_for(((storage.foldername(name))[1])::uuid)
      OR public.is_assigned_transporter_for_ticket(((storage.foldername(name))[2])::uuid)
    )
  );

DROP POLICY IF EXISTS revlog_attachments_update_policy ON storage.objects;
CREATE POLICY revlog_attachments_update_policy ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'revlog-attachments'
    AND NOT public.is_super_admin()
    AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    AND public.has_any_stage_write_role_for(((storage.foldername(name))[1])::uuid)
  )
  WITH CHECK (
    bucket_id = 'revlog-attachments'
    AND NOT public.is_super_admin()
    AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    AND public.has_any_stage_write_role_for(((storage.foldername(name))[1])::uuid)
  );

DROP POLICY IF EXISTS revlog_attachments_delete_policy ON storage.objects;
CREATE POLICY revlog_attachments_delete_policy ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'revlog-attachments'
    AND NOT public.is_super_admin()
    AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    AND public.is_brand_admin_for(((storage.foldername(name))[1])::uuid)
  );
