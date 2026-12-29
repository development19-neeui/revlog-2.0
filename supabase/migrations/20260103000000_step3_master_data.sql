-- ============================================================================
-- RevLog 2.0 — Step 3: Custom Metadata & Master Data Management
-- Tables: custom_metadata, products (NO pricing — LP-08), dealers,
--         brand_dealer_sequences, transporters (multi-region TEXT[] + GIN)
-- RPCs:   generate_next_dealer_code(UUID), provision_transporter_account(...)
-- RLS:    Brand Admin full CRUD; internal Business Users SELECT;
--         Super Admin SELECT-only; external Transporters zero direct access.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Helper Function: Internal Brand Member Check (BRAND_ADMIN / BUSINESS_USER)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.is_internal_brand_member(target_brand_id UUID)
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
      AND u.user_type IN ('BRAND_ADMIN', 'BUSINESS_USER')
      AND m.brand_id = target_brand_id
      AND m.status = 'APPROVED'
      AND b.status = 'APPROVED'
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_internal_brand_member(UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. Custom Metadata (Hierarchical Brand-Scoped Metadata)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.custom_metadata (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id UUID NOT NULL REFERENCES public.brands(id) ON DELETE CASCADE,
  meta_key TEXT NOT NULL CHECK (
    meta_key IN (
      'REGION',
      'RETURN_TYPE',
      'RETURN_REASON',
      'RETURN_SUB_REASON',
      'INCHARGE_ROLE'
    )
  ),
  meta_value TEXT NOT NULL,
  parent_id UUID REFERENCES public.custom_metadata(id) ON DELETE CASCADE,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_custom_metadata_unique_value
  ON public.custom_metadata (
    brand_id,
    meta_key,
    COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid),
    lower(meta_value)
  );

CREATE INDEX IF NOT EXISTS idx_custom_metadata_brand_key_active
  ON public.custom_metadata (brand_id, meta_key, is_active);

CREATE INDEX IF NOT EXISTS idx_custom_metadata_parent
  ON public.custom_metadata (parent_id);

-- ----------------------------------------------------------------------------
-- 3. Products (LP-08: Intentionally NO unit_price column in schema)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_mongo_id TEXT UNIQUE,
  brand_id UUID NOT NULL REFERENCES public.brands(id) ON DELETE CASCADE,
  sku TEXT NOT NULL,
  name TEXT NOT NULL,
  product_type TEXT,
  category TEXT,
  extra_attrs JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (brand_id, sku)
);

CREATE INDEX IF NOT EXISTS idx_products_brand_sku_lower
  ON public.products (brand_id, lower(sku));

CREATE INDEX IF NOT EXISTS idx_products_brand_name_lower
  ON public.products (brand_id, lower(name));

-- ----------------------------------------------------------------------------
-- 4. Dealers & Atomic Per-Brand Dealer Code Sequence (DLR-0001, DLR-0002, ...)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.dealers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_mongo_id TEXT UNIQUE,
  brand_id UUID NOT NULL REFERENCES public.brands(id) ON DELETE CASCADE,
  dealer_code TEXT NOT NULL,
  name TEXT NOT NULL,
  company_name TEXT,
  business_type TEXT,
  customer_type TEXT,
  email TEXT,
  phone TEXT,
  address TEXT NOT NULL,
  region TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (brand_id, dealer_code)
);

CREATE INDEX IF NOT EXISTS idx_dealers_brand_region
  ON public.dealers (brand_id, region);

CREATE INDEX IF NOT EXISTS idx_dealers_brand_name_lower
  ON public.dealers (brand_id, lower(name));

CREATE TABLE IF NOT EXISTS public.brand_dealer_sequences (
  brand_id UUID PRIMARY KEY REFERENCES public.brands(id) ON DELETE CASCADE,
  last_seq INT NOT NULL DEFAULT 0
);

CREATE OR REPLACE FUNCTION public.generate_next_dealer_code(p_brand_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_next_seq INT;
BEGIN
  IF public.is_super_admin() OR NOT public.is_brand_admin_for(p_brand_id) THEN
    RAISE EXCEPTION 'Only an active Brand Admin can generate dealer codes for this brand'
      USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.brand_dealer_sequences (brand_id, last_seq)
  VALUES (p_brand_id, 1)
  ON CONFLICT (brand_id) DO UPDATE
    SET last_seq = public.brand_dealer_sequences.last_seq + 1
  RETURNING last_seq INTO v_next_seq;

  RETURN 'DLR-' || lpad(v_next_seq::text, 4, '0');
END;
$$;

GRANT EXECUTE ON FUNCTION public.generate_next_dealer_code(UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. Multi-Region Transporters (GIN on regions[], Multi-Brand by Email)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.transporters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_mongo_id TEXT UNIQUE,
  brand_id UUID NOT NULL REFERENCES public.brands(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  regions TEXT[] NOT NULL DEFAULT '{}',
  email TEXT NOT NULL,
  phone TEXT,
  requirements JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_transporters_regions_gin
  ON public.transporters USING GIN (regions);

CREATE INDEX IF NOT EXISTS idx_transporters_email_lower
  ON public.transporters (lower(email));

CREATE UNIQUE INDEX IF NOT EXISTS idx_transporters_brand_email_lower
  ON public.transporters (brand_id, lower(email));

-- ----------------------------------------------------------------------------
-- 6. Atomic Multi-Brand Transporter Account Provisioning RPC (LP-01, LP-03, LP-13)
-- ----------------------------------------------------------------------------
-- Ensures an app_users row (user_type = 'TRANSPORTER', auto-linked to auth.users
-- if already signed in) and an APPROVED user_brand_memberships row exist for
-- (user_id, brand_id) without requiring SUPABASE_SERVICE_ROLE_KEY in NestJS.

CREATE OR REPLACE FUNCTION public.provision_transporter_account(
  p_brand_id UUID,
  p_email TEXT,
  p_full_name TEXT,
  p_phone TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email TEXT := lower(TRIM(COALESCE(p_email, '')));
  v_name TEXT := TRIM(COALESCE(p_full_name, ''));
  v_phone TEXT := NULLIF(TRIM(COALESCE(p_phone, '')), '');
  v_auth_uid UUID;
  v_user public.app_users;
  v_membership public.user_brand_memberships;
BEGIN
  IF public.is_super_admin() OR NOT public.is_brand_admin_for(p_brand_id) THEN
    RAISE EXCEPTION 'Only an active Brand Admin can provision Transporter accounts for this brand'
      USING ERRCODE = '42501';
  END IF;

  IF v_email = '' OR v_name = '' THEN
    RAISE EXCEPTION 'Transporter email and name are required'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_user
  FROM public.app_users
  WHERE lower(email) = v_email;

  IF v_user.id IS NOT NULL THEN
    IF v_user.user_type <> 'TRANSPORTER' THEN
      RAISE EXCEPTION 'Email % is already registered as an internal % account and cannot be used for a Transporter', v_email, v_user.user_type
        USING ERRCODE = '23505';
    END IF;

    UPDATE public.app_users
    SET full_name = COALESCE(NULLIF(v_name, ''), full_name),
        phone = COALESCE(v_phone, phone),
        updated_at = now()
    WHERE id = v_user.id
    RETURNING * INTO v_user;
  ELSE
    SELECT au.id INTO v_auth_uid
    FROM auth.users au
    WHERE lower(au.email) = v_email
    LIMIT 1;

    INSERT INTO public.app_users (
      auth_user_id,
      email,
      full_name,
      phone,
      user_type
    )
    VALUES (
      v_auth_uid,
      v_email,
      v_name,
      v_phone,
      'TRANSPORTER'
    )
    RETURNING * INTO v_user;
  END IF;

  INSERT INTO public.user_brand_memberships (
    user_id,
    brand_id,
    status
  )
  VALUES (
    v_user.id,
    p_brand_id,
    'APPROVED'
  )
  ON CONFLICT (user_id, brand_id) DO UPDATE
    SET status = 'APPROVED'
  RETURNING * INTO v_membership;

  RETURN jsonb_build_object(
    'user_id', v_user.id,
    'email', v_user.email,
    'user_type', v_user.user_type,
    'membership_id', v_membership.id,
    'membership_status', v_membership.status
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.provision_transporter_account(UUID, TEXT, TEXT, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 7. Table Privileges & Strict Brand-Isolated RLS Policies
-- ----------------------------------------------------------------------------

GRANT SELECT, INSERT, UPDATE, DELETE ON public.custom_metadata TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.products TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.dealers TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.transporters TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.brand_dealer_sequences TO service_role;

ALTER TABLE public.custom_metadata ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dealers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transporters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.brand_dealer_sequences ENABLE ROW LEVEL SECURITY;

-- 7.1 custom_metadata
DROP POLICY IF EXISTS custom_metadata_select_policy ON public.custom_metadata;
CREATE POLICY custom_metadata_select_policy ON public.custom_metadata
  FOR SELECT TO authenticated
  USING (public.is_super_admin() OR public.is_internal_brand_member(brand_id));

DROP POLICY IF EXISTS custom_metadata_insert_policy ON public.custom_metadata;
CREATE POLICY custom_metadata_insert_policy ON public.custom_metadata
  FOR INSERT TO authenticated
  WITH CHECK (NOT public.is_super_admin() AND public.is_brand_admin_for(brand_id));

DROP POLICY IF EXISTS custom_metadata_update_policy ON public.custom_metadata;
CREATE POLICY custom_metadata_update_policy ON public.custom_metadata
  FOR UPDATE TO authenticated
  USING (NOT public.is_super_admin() AND public.is_brand_admin_for(brand_id))
  WITH CHECK (NOT public.is_super_admin() AND public.is_brand_admin_for(brand_id));

DROP POLICY IF EXISTS custom_metadata_delete_policy ON public.custom_metadata;
CREATE POLICY custom_metadata_delete_policy ON public.custom_metadata
  FOR DELETE TO authenticated
  USING (NOT public.is_super_admin() AND public.is_brand_admin_for(brand_id));

-- 7.2 products
DROP POLICY IF EXISTS products_select_policy ON public.products;
CREATE POLICY products_select_policy ON public.products
  FOR SELECT TO authenticated
  USING (public.is_super_admin() OR public.is_internal_brand_member(brand_id));

DROP POLICY IF EXISTS products_insert_policy ON public.products;
CREATE POLICY products_insert_policy ON public.products
  FOR INSERT TO authenticated
  WITH CHECK (NOT public.is_super_admin() AND public.is_brand_admin_for(brand_id));

DROP POLICY IF EXISTS products_update_policy ON public.products;
CREATE POLICY products_update_policy ON public.products
  FOR UPDATE TO authenticated
  USING (NOT public.is_super_admin() AND public.is_brand_admin_for(brand_id))
  WITH CHECK (NOT public.is_super_admin() AND public.is_brand_admin_for(brand_id));

DROP POLICY IF EXISTS products_delete_policy ON public.products;
CREATE POLICY products_delete_policy ON public.products
  FOR DELETE TO authenticated
  USING (NOT public.is_super_admin() AND public.is_brand_admin_for(brand_id));

-- 7.3 dealers
DROP POLICY IF EXISTS dealers_select_policy ON public.dealers;
CREATE POLICY dealers_select_policy ON public.dealers
  FOR SELECT TO authenticated
  USING (public.is_super_admin() OR public.is_internal_brand_member(brand_id));

DROP POLICY IF EXISTS dealers_insert_policy ON public.dealers;
CREATE POLICY dealers_insert_policy ON public.dealers
  FOR INSERT TO authenticated
  WITH CHECK (NOT public.is_super_admin() AND public.is_brand_admin_for(brand_id));

DROP POLICY IF EXISTS dealers_update_policy ON public.dealers;
CREATE POLICY dealers_update_policy ON public.dealers
  FOR UPDATE TO authenticated
  USING (NOT public.is_super_admin() AND public.is_brand_admin_for(brand_id))
  WITH CHECK (NOT public.is_super_admin() AND public.is_brand_admin_for(brand_id));

DROP POLICY IF EXISTS dealers_delete_policy ON public.dealers;
CREATE POLICY dealers_delete_policy ON public.dealers
  FOR DELETE TO authenticated
  USING (NOT public.is_super_admin() AND public.is_brand_admin_for(brand_id));

-- 7.4 transporters
DROP POLICY IF EXISTS transporters_select_policy ON public.transporters;
CREATE POLICY transporters_select_policy ON public.transporters
  FOR SELECT TO authenticated
  USING (public.is_super_admin() OR public.is_internal_brand_member(brand_id));

DROP POLICY IF EXISTS transporters_insert_policy ON public.transporters;
CREATE POLICY transporters_insert_policy ON public.transporters
  FOR INSERT TO authenticated
  WITH CHECK (NOT public.is_super_admin() AND public.is_brand_admin_for(brand_id));

DROP POLICY IF EXISTS transporters_update_policy ON public.transporters;
CREATE POLICY transporters_update_policy ON public.transporters
  FOR UPDATE TO authenticated
  USING (NOT public.is_super_admin() AND public.is_brand_admin_for(brand_id))
  WITH CHECK (NOT public.is_super_admin() AND public.is_brand_admin_for(brand_id));

DROP POLICY IF EXISTS transporters_delete_policy ON public.transporters;
CREATE POLICY transporters_delete_policy ON public.transporters
  FOR DELETE TO authenticated
  USING (NOT public.is_super_admin() AND public.is_brand_admin_for(brand_id));
