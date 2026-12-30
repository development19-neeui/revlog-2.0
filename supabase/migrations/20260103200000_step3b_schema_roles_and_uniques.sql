-- ============================================================================
-- RevLog 2.0 — Step 3B: Master Data Schema Upgrade, Co-Brand Admin,
--                       `user_roles` Consolidation & Atomic Bulk Upload/Dump
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Products Table Upgrade (`sku` -> `code`, `description`, `price`, `status`)
-- ----------------------------------------------------------------------------

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'products' AND column_name = 'sku'
  ) THEN
    ALTER TABLE public.products RENAME COLUMN sku TO code;
  END IF;
END;
$$;

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS status BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS price NUMERIC(12,2) NOT NULL DEFAULT 0;

ALTER TABLE public.products
  DROP CONSTRAINT IF EXISTS chk_products_price_nonnegative;

ALTER TABLE public.products
  ADD CONSTRAINT chk_products_price_nonnegative CHECK (price >= 0);

-- Drop legacy SKU unique constraint & index, replace with case-insensitive uq_products_brand_code
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'products'
      AND c.contype = 'u'
      AND (pg_get_constraintdef(c.oid) ILIKE '%sku%' OR pg_get_constraintdef(c.oid) ILIKE '%code%')
  LOOP
    EXECUTE format('ALTER TABLE public.products DROP CONSTRAINT %I', r.conname);
  END LOOP;
END;
$$;

DROP INDEX IF EXISTS public.idx_products_brand_sku_lower;

CREATE UNIQUE INDEX IF NOT EXISTS uq_products_brand_code
  ON public.products (brand_id, lower(code));

CREATE INDEX IF NOT EXISTS idx_products_brand_status
  ON public.products (brand_id, status);

-- ----------------------------------------------------------------------------
-- 2. Dealers Table Upgrade (`dealer_code` -> `code`, Brand Unique Code/Email/Phone)
-- ----------------------------------------------------------------------------

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'dealers' AND column_name = 'dealer_code'
  ) THEN
    ALTER TABLE public.dealers RENAME COLUMN dealer_code TO code;
  END IF;
END;
$$;

-- Normalize blank email/phone strings before creating unique indexes
UPDATE public.dealers
SET email = NULLIF(lower(btrim(email)), ''),
    phone = NULLIF(btrim(phone), '');

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'dealers'
      AND c.contype = 'u'
      AND (pg_get_constraintdef(c.oid) ILIKE '%dealer_code%' OR pg_get_constraintdef(c.oid) ILIKE '%code%')
  LOOP
    EXECUTE format('ALTER TABLE public.dealers DROP CONSTRAINT %I', r.conname);
  END LOOP;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_dealers_brand_code
  ON public.dealers (brand_id, lower(code));

CREATE UNIQUE INDEX IF NOT EXISTS uq_dealers_brand_email
  ON public.dealers (brand_id, lower(email));

CREATE UNIQUE INDEX IF NOT EXISTS uq_dealers_brand_phone
  ON public.dealers (brand_id, btrim(phone))
  WHERE phone IS NOT NULL AND btrim(phone) <> '';

-- ----------------------------------------------------------------------------
-- 3. Transporters Table Upgrade (`code` + Sequence + Brand Unique Code/Email/Phone)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.brand_transporter_sequences (
  brand_id UUID PRIMARY KEY REFERENCES public.brands(id) ON DELETE CASCADE,
  last_seq INT NOT NULL DEFAULT 0
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.brand_transporter_sequences TO service_role;
ALTER TABLE public.brand_transporter_sequences ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.transporters
  ADD COLUMN IF NOT EXISTS code TEXT;

UPDATE public.transporters
SET email = lower(btrim(email)),
    phone = NULLIF(btrim(phone), '');

WITH numbered AS (
  SELECT
    id,
    brand_id,
    row_number() OVER (PARTITION BY brand_id ORDER BY created_at ASC, id ASC) AS rn
  FROM public.transporters
  WHERE code IS NULL OR btrim(code) = ''
)
UPDATE public.transporters t
SET code = 'TRN-' || lpad(n.rn::text, 4, '0')
FROM numbered n
WHERE t.id = n.id;

INSERT INTO public.brand_transporter_sequences (brand_id, last_seq)
SELECT brand_id, count(*)::int
FROM public.transporters
GROUP BY brand_id
ON CONFLICT (brand_id) DO UPDATE
  SET last_seq = GREATEST(public.brand_transporter_sequences.last_seq, EXCLUDED.last_seq);

ALTER TABLE public.transporters
  ALTER COLUMN code SET NOT NULL;

DROP INDEX IF EXISTS public.idx_transporters_brand_email_lower;

CREATE UNIQUE INDEX IF NOT EXISTS uq_transporters_brand_code
  ON public.transporters (brand_id, lower(code));

CREATE UNIQUE INDEX IF NOT EXISTS uq_transporters_brand_email
  ON public.transporters (brand_id, lower(email));

CREATE UNIQUE INDEX IF NOT EXISTS uq_transporters_brand_phone
  ON public.transporters (brand_id, btrim(phone))
  WHERE phone IS NOT NULL AND btrim(phone) <> '';

-- ----------------------------------------------------------------------------
-- 4. `app_users` Phone Uniqueness & `user_brand_memberships` Consolidation
-- ----------------------------------------------------------------------------

UPDATE public.app_users
SET phone = NULLIF(btrim(phone), '');

-- Clear duplicate Dev phone numbers on newer rows if any existed before constraint
WITH dup_phones AS (
  SELECT
    id,
    row_number() OVER (PARTITION BY btrim(phone) ORDER BY created_at ASC, id ASC) AS rn
  FROM public.app_users
  WHERE phone IS NOT NULL AND btrim(phone) <> ''
)
UPDATE public.app_users u
SET phone = NULL
FROM dup_phones d
WHERE u.id = d.id AND d.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS uq_app_users_phone
  ON public.app_users (btrim(phone))
  WHERE phone IS NOT NULL AND btrim(phone) <> '';

CREATE TABLE IF NOT EXISTS public.brand_user_sequences (
  brand_id UUID PRIMARY KEY REFERENCES public.brands(id) ON DELETE CASCADE,
  last_seq INT NOT NULL DEFAULT 0
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.brand_user_sequences TO service_role;
ALTER TABLE public.brand_user_sequences ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.user_brand_memberships
  ADD COLUMN IF NOT EXISTS roles TEXT[] NOT NULL DEFAULT ARRAY['GENERAL']::TEXT[],
  ADD COLUMN IF NOT EXISTS is_brand_admin BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS code TEXT,
  ADD COLUMN IF NOT EXISTS region_id UUID REFERENCES public.custom_metadata(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS department TEXT,
  ADD COLUMN IF NOT EXISTS function TEXT,
  ADD COLUMN IF NOT EXISTS designation TEXT;

-- Backfill roles from legacy user_roles before dropping it
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'user_roles'
  ) THEN
    UPDATE public.user_brand_memberships m
    SET roles = COALESCE(
      (
        SELECT array_agg(DISTINCT r.role_key ORDER BY r.role_key)
        FROM public.user_roles r
        WHERE r.user_id = m.user_id AND r.brand_id = m.brand_id
      ),
      m.roles
    );
  END IF;
END;
$$;

-- Ensure TRANSPORTER memberships hold empty roles[], while approved internal users always include GENERAL
UPDATE public.user_brand_memberships m
SET roles = '{}'::text[],
    is_brand_admin = false
FROM public.app_users u
WHERE u.id = m.user_id
  AND u.user_type = 'TRANSPORTER';

UPDATE public.user_brand_memberships m
SET roles = (
  SELECT array_agg(DISTINCT x)
  FROM unnest(array_prepend('GENERAL', COALESCE(m.roles, '{}'::text[]))) AS x
)
FROM public.app_users u
WHERE u.id = m.user_id
  AND u.user_type IN ('BRAND_ADMIN', 'BUSINESS_USER')
  AND m.status = 'APPROVED';

-- Set is_brand_admin = true for BRAND_ADMIN users and original Brand Owners
UPDATE public.user_brand_memberships m
SET is_brand_admin = true
FROM public.app_users u,
     public.brands b
WHERE u.id = m.user_id
  AND b.id = m.brand_id
  AND (
    u.user_type = 'BRAND_ADMIN'
    OR lower(u.email) = lower(b.owner_email)
  );

-- Backfill USR-XXXX codes for internal memberships missing a code
WITH internal_numbered AS (
  SELECT
    m.id,
    m.brand_id,
    row_number() OVER (PARTITION BY m.brand_id ORDER BY m.created_at ASC, m.id ASC) AS rn
  FROM public.user_brand_memberships m
  JOIN public.app_users u ON u.id = m.user_id
  WHERE u.user_type IN ('BRAND_ADMIN', 'BUSINESS_USER')
    AND (m.code IS NULL OR btrim(m.code) = '')
)
UPDATE public.user_brand_memberships m
SET code = 'USR-' || lpad(n.rn::text, 4, '0')
FROM internal_numbered n
WHERE m.id = n.id;

INSERT INTO public.brand_user_sequences (brand_id, last_seq)
SELECT m.brand_id, count(*)::int
FROM public.user_brand_memberships m
JOIN public.app_users u ON u.id = m.user_id
WHERE u.user_type IN ('BRAND_ADMIN', 'BUSINESS_USER')
GROUP BY m.brand_id
ON CONFLICT (brand_id) DO UPDATE
  SET last_seq = GREATEST(public.brand_user_sequences.last_seq, EXCLUDED.last_seq);

ALTER TABLE public.user_brand_memberships
  DROP CONSTRAINT IF EXISTS chk_ubm_roles_valid;

ALTER TABLE public.user_brand_memberships
  ADD CONSTRAINT chk_ubm_roles_valid CHECK (
    roles <@ ARRAY[
      'GENERAL',
      'INITIATOR',
      'APPROVER',
      'WAREHOUSE_INCHARGE',
      'INSPECTION_INCHARGE',
      'CLOSURE_CNAF',
      'CLOSURE_FOC',
      'CLOSURE_WARRANTY'
    ]::TEXT[]
  );

CREATE UNIQUE INDEX IF NOT EXISTS uq_ubm_brand_code
  ON public.user_brand_memberships (brand_id, lower(code))
  WHERE code IS NOT NULL AND btrim(code) <> '';

CREATE INDEX IF NOT EXISTS idx_ubm_roles
  ON public.user_brand_memberships USING GIN (roles);

CREATE INDEX IF NOT EXISTS idx_ubm_region_id
  ON public.user_brand_memberships (brand_id, region_id);

-- ----------------------------------------------------------------------------
-- 5. Update RLS Helper `is_brand_admin_for` for Co-Brand Admins & Drop `user_roles`
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.is_brand_admin_for(target_brand_id UUID)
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
      AND (m.is_brand_admin = true OR u.user_type = 'BRAND_ADMIN')
      AND b.status = 'APPROVED'
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_brand_admin_for(UUID) TO authenticated;

-- Sequence Helpers (accessible to active Brand Admins & Co-Brand Admins)
CREATE OR REPLACE FUNCTION public.generate_next_dealer_code(p_brand_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_next_seq INT;
  v_candidate TEXT;
BEGIN
  IF public.is_super_admin() OR NOT public.is_brand_admin_for(p_brand_id) THEN
    RAISE EXCEPTION 'Only an active Brand Admin can generate dealer codes for this brand'
      USING ERRCODE = '42501';
  END IF;

  LOOP
    INSERT INTO public.brand_dealer_sequences (brand_id, last_seq)
    VALUES (p_brand_id, 1)
    ON CONFLICT (brand_id) DO UPDATE
      SET last_seq = public.brand_dealer_sequences.last_seq + 1
    RETURNING last_seq INTO v_next_seq;

    v_candidate := 'DLR-' || lpad(v_next_seq::text, 4, '0');
    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.dealers d
      WHERE d.brand_id = p_brand_id AND lower(d.code) = lower(v_candidate)
    );
  END LOOP;

  RETURN v_candidate;
END;
$$;

CREATE OR REPLACE FUNCTION public.generate_next_transporter_code(p_brand_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_next_seq INT;
  v_candidate TEXT;
BEGIN
  IF public.is_super_admin() OR NOT public.is_brand_admin_for(p_brand_id) THEN
    RAISE EXCEPTION 'Only an active Brand Admin can generate transporter codes for this brand'
      USING ERRCODE = '42501';
  END IF;

  LOOP
    INSERT INTO public.brand_transporter_sequences (brand_id, last_seq)
    VALUES (p_brand_id, 1)
    ON CONFLICT (brand_id) DO UPDATE
      SET last_seq = public.brand_transporter_sequences.last_seq + 1
    RETURNING last_seq INTO v_next_seq;

    v_candidate := 'TRN-' || lpad(v_next_seq::text, 4, '0');
    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.transporters t
      WHERE t.brand_id = p_brand_id AND lower(t.code) = lower(v_candidate)
    );
  END LOOP;

  RETURN v_candidate;
END;
$$;

CREATE OR REPLACE FUNCTION public.generate_next_user_code(p_brand_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_next_seq INT;
  v_candidate TEXT;
BEGIN
  IF public.is_super_admin() OR NOT public.is_brand_admin_for(p_brand_id) THEN
    RAISE EXCEPTION 'Only an active Brand Admin can generate user codes for this brand'
      USING ERRCODE = '42501';
  END IF;

  LOOP
    INSERT INTO public.brand_user_sequences (brand_id, last_seq)
    VALUES (p_brand_id, 1)
    ON CONFLICT (brand_id) DO UPDATE
      SET last_seq = public.brand_user_sequences.last_seq + 1
    RETURNING last_seq INTO v_next_seq;

    v_candidate := 'USR-' || lpad(v_next_seq::text, 4, '0');
    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.user_brand_memberships m
      WHERE m.brand_id = p_brand_id AND m.code IS NOT NULL AND lower(m.code) = lower(v_candidate)
    );
  END LOOP;

  RETURN v_candidate;
END;
$$;

GRANT EXECUTE ON FUNCTION public.generate_next_dealer_code(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.generate_next_transporter_code(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.generate_next_user_code(UUID) TO authenticated;

-- Trigger protecting roles/is_brand_admin self-escalation & original Brand Owner demotion
CREATE OR REPLACE FUNCTION public.protect_ubm_roles_and_owner()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_target_email TEXT;
  v_owner_email TEXT;
BEGIN
  SELECT u.email INTO v_target_email
  FROM public.app_users u
  WHERE u.id = NEW.user_id;

  SELECT b.owner_email INTO v_owner_email
  FROM public.brands b
  WHERE b.id = NEW.brand_id;

  -- Protect original Brand Owner from demotion or membership suspension
  IF v_target_email IS NOT NULL
     AND v_owner_email IS NOT NULL
     AND lower(v_target_email) = lower(v_owner_email) THEN
    IF NEW.is_brand_admin IS DISTINCT FROM true OR NEW.status IS DISTINCT FROM 'APPROVED' THEN
      RAISE EXCEPTION 'Original Brand Owner (%) cannot be demoted from Brand Admin or removed from APPROVED status', v_owner_email
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Block unauthorized edits to roles or is_brand_admin when invoked in user JWT session
  IF auth.uid() IS NOT NULL THEN
    IF NEW.roles IS DISTINCT FROM OLD.roles OR NEW.is_brand_admin IS DISTINCT FROM OLD.is_brand_admin THEN
      IF public.is_super_admin() OR NOT public.is_brand_admin_for(NEW.brand_id) THEN
        RAISE EXCEPTION 'Only an approved Brand Admin of this brand can modify roles or Brand Admin privileges'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_ubm_roles_and_owner ON public.user_brand_memberships;
CREATE TRIGGER trg_protect_ubm_roles_and_owner
  BEFORE UPDATE ON public.user_brand_memberships
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_ubm_roles_and_owner();

-- Drop retired user_roles table
DROP TABLE IF EXISTS public.user_roles CASCADE;

-- ----------------------------------------------------------------------------
-- 6. Updated Onboarding, User Management & Transporter Provisioning RPCs
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.register_brand_onboarding(
  p_brand_name TEXT,
  p_owner_full_name TEXT,
  p_owner_phone TEXT,
  p_location TEXT,
  p_warehouse_address TEXT,
  p_company_details JSONB DEFAULT '{}'::jsonb,
  p_logo_url TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_email TEXT := lower(TRIM(COALESCE(auth.jwt() ->> 'email', '')));
  v_user public.app_users;
  v_brand public.brands;
  v_membership public.user_brand_memberships;
BEGIN
  IF v_uid IS NULL OR v_email = '' THEN
    RAISE EXCEPTION 'Authenticated Google Sign-In session is required'
      USING ERRCODE = '28000';
  END IF;

  IF public.is_super_admin() THEN
    RAISE EXCEPTION 'Super Admin accounts cannot register as a Brand'
      USING ERRCODE = '42501';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.app_users
    WHERE auth_user_id = v_uid OR lower(email) = v_email
  ) THEN
    RAISE EXCEPTION 'User account is already onboarded'
      USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.app_users (
    auth_user_id,
    email,
    full_name,
    phone,
    user_type
  )
  VALUES (
    v_uid,
    v_email,
    TRIM(p_owner_full_name),
    NULLIF(TRIM(COALESCE(p_owner_phone, '')), ''),
    'BRAND_ADMIN'
  )
  RETURNING * INTO v_user;

  INSERT INTO public.brands (
    name,
    location,
    warehouse_address,
    logo_url,
    company_details,
    owner_email,
    status
  )
  VALUES (
    TRIM(p_brand_name),
    TRIM(p_location),
    TRIM(p_warehouse_address),
    NULLIF(TRIM(COALESCE(p_logo_url, '')), ''),
    COALESCE(p_company_details, '{}'::jsonb),
    v_email,
    'PENDING'
  )
  RETURNING * INTO v_brand;

  INSERT INTO public.brand_user_sequences (brand_id, last_seq)
  VALUES (v_brand.id, 1)
  ON CONFLICT (brand_id) DO NOTHING;

  INSERT INTO public.user_brand_memberships (
    user_id,
    brand_id,
    status,
    roles,
    is_brand_admin,
    code
  )
  VALUES (
    v_user.id,
    v_brand.id,
    'APPROVED',
    ARRAY['GENERAL']::TEXT[],
    true,
    'USR-0001'
  )
  RETURNING * INTO v_membership;

  RETURN jsonb_build_object(
    'user_id', v_user.id,
    'brand_id', v_brand.id,
    'brand_name', v_brand.name,
    'brand_status', v_brand.status,
    'membership_id', v_membership.id,
    'membership_status', v_membership.status
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.register_brand_onboarding(TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT) TO authenticated;

DROP FUNCTION IF EXISTS public.register_business_user_onboarding(UUID, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.register_business_user_onboarding(
  p_brand_id UUID,
  p_full_name TEXT,
  p_phone TEXT,
  p_code TEXT DEFAULT NULL,
  p_region_id UUID DEFAULT NULL,
  p_department TEXT DEFAULT NULL,
  p_function TEXT DEFAULT NULL,
  p_designation TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_email TEXT := lower(TRIM(COALESCE(auth.jwt() ->> 'email', '')));
  v_brand public.brands;
  v_user public.app_users;
  v_membership public.user_brand_memberships;
BEGIN
  IF v_uid IS NULL OR v_email = '' THEN
    RAISE EXCEPTION 'Authenticated Google Sign-In session is required'
      USING ERRCODE = '28000';
  END IF;

  IF public.is_super_admin() THEN
    RAISE EXCEPTION 'Super Admin accounts cannot register as a Business User'
      USING ERRCODE = '42501';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.app_users
    WHERE auth_user_id = v_uid OR lower(email) = v_email
  ) THEN
    RAISE EXCEPTION 'User account is already onboarded'
      USING ERRCODE = '23505';
  END IF;

  SELECT * INTO v_brand
  FROM public.brands
  WHERE id = p_brand_id
    AND status = 'APPROVED';

  IF v_brand.id IS NULL THEN
    RAISE EXCEPTION 'Selected brand is not available or not approved'
      USING ERRCODE = '23503';
  END IF;

  IF p_region_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.custom_metadata cm
    WHERE cm.id = p_region_id
      AND cm.brand_id = p_brand_id
      AND cm.meta_key = 'REGION'
      AND cm.is_active = true
  ) THEN
    RAISE EXCEPTION 'Selected region does not belong to this brand'
      USING ERRCODE = '23503';
  END IF;

  INSERT INTO public.app_users (
    auth_user_id,
    email,
    full_name,
    phone,
    user_type
  )
  VALUES (
    v_uid,
    v_email,
    TRIM(p_full_name),
    NULLIF(TRIM(COALESCE(p_phone, '')), ''),
    'BUSINESS_USER'
  )
  RETURNING * INTO v_user;

  INSERT INTO public.user_brand_memberships (
    user_id,
    brand_id,
    status,
    roles,
    is_brand_admin,
    code,
    region_id,
    department,
    function,
    designation
  )
  VALUES (
    v_user.id,
    v_brand.id,
    'PENDING',
    ARRAY['GENERAL']::TEXT[],
    false,
    NULLIF(TRIM(COALESCE(p_code, '')), ''),
    p_region_id,
    NULLIF(TRIM(COALESCE(p_department, '')), ''),
    NULLIF(TRIM(COALESCE(p_function, '')), ''),
    NULLIF(TRIM(COALESCE(p_designation, '')), '')
  )
  RETURNING * INTO v_membership;

  RETURN jsonb_build_object(
    'user_id', v_user.id,
    'brand_id', v_brand.id,
    'brand_name', v_brand.name,
    'brand_status', v_brand.status,
    'membership_id', v_membership.id,
    'membership_status', v_membership.status
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.register_business_user_onboarding(UUID, TEXT, TEXT, TEXT, UUID, TEXT, TEXT, TEXT) TO authenticated;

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
    status,
    roles,
    is_brand_admin
  )
  VALUES (
    v_user.id,
    p_brand_id,
    'APPROVED',
    '{}'::TEXT[],
    false
  )
  ON CONFLICT (user_id, brand_id) DO UPDATE
    SET status = 'APPROVED',
        roles = '{}'::TEXT[],
        is_brand_admin = false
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

-- Unified Brand User Governance RPC (handles roles[], Co-Brand Admin toggle, Brand Owner lock, USR-XXXX code, and profile fields)
DROP FUNCTION IF EXISTS public.update_brand_user_access(UUID, UUID, TEXT, TEXT[]);

CREATE OR REPLACE FUNCTION public.update_brand_user_access(
  p_brand_id UUID,
  p_target_user_id UUID,
  p_membership_status TEXT DEFAULT NULL,
  p_roles TEXT[] DEFAULT NULL,
  p_is_brand_admin BOOLEAN DEFAULT NULL,
  p_code TEXT DEFAULT NULL,
  p_region_id UUID DEFAULT NULL,
  p_clear_region BOOLEAN DEFAULT false,
  p_department TEXT DEFAULT NULL,
  p_function TEXT DEFAULT NULL,
  p_designation TEXT DEFAULT NULL,
  p_full_name TEXT DEFAULT NULL,
  p_phone TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_target_user public.app_users;
  v_brand public.brands;
  v_existing_ubm public.user_brand_memberships;
  v_next_status TEXT;
  v_next_roles TEXT[];
  v_next_is_admin BOOLEAN;
  v_next_code TEXT;
  v_next_region UUID;
  v_is_owner BOOLEAN;
BEGIN
  IF public.is_super_admin() OR NOT public.is_brand_admin_for(p_brand_id) THEN
    RAISE EXCEPTION 'Only an active Brand Admin of this brand can modify user access'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_brand FROM public.brands WHERE id = p_brand_id;
  SELECT * INTO v_target_user FROM public.app_users WHERE id = p_target_user_id;
  SELECT * INTO v_existing_ubm
  FROM public.user_brand_memberships
  WHERE user_id = p_target_user_id AND brand_id = p_brand_id;

  IF v_target_user.id IS NULL OR v_existing_ubm.id IS NULL OR v_target_user.user_type NOT IN ('BRAND_ADMIN', 'BUSINESS_USER') THEN
    RAISE EXCEPTION 'Target internal user does not belong to this brand'
      USING ERRCODE = '23503';
  END IF;

  v_is_owner := lower(v_target_user.email) = lower(v_brand.owner_email);

  v_next_status := COALESCE(p_membership_status, v_existing_ubm.status);
  IF v_next_status NOT IN ('APPROVED', 'REJECTED', 'PENDING') THEN
    RAISE EXCEPTION 'Invalid membership status: %', v_next_status
      USING ERRCODE = '22023';
  END IF;

  v_next_is_admin := COALESCE(p_is_brand_admin, v_existing_ubm.is_brand_admin);

  IF v_is_owner AND (v_next_is_admin IS DISTINCT FROM true OR v_next_status <> 'APPROVED') THEN
    RAISE EXCEPTION 'Original Brand Owner cannot be demoted from Brand Admin or removed from APPROVED status'
      USING ERRCODE = '42501';
  END IF;

  IF v_next_status = 'APPROVED' THEN
    v_next_roles := (
      SELECT array_agg(DISTINCT r ORDER BY r)
      FROM unnest(
        array_prepend('GENERAL', COALESCE(p_roles, v_existing_ubm.roles, '{}'::text[]))
      ) AS r
    );
  ELSE
    v_next_roles := '{}'::text[];
    v_next_is_admin := false;
  END IF;

  IF p_code IS NOT NULL THEN
    v_next_code := NULLIF(TRIM(p_code), '');
  ELSE
    v_next_code := v_existing_ubm.code;
  END IF;

  IF v_next_status = 'APPROVED' AND (v_next_code IS NULL OR v_next_code = '') THEN
    v_next_code := public.generate_next_user_code(p_brand_id);
  END IF;

  IF p_clear_region THEN
    v_next_region := NULL;
  ELSIF p_region_id IS NOT NULL THEN
    v_next_region := p_region_id;
  ELSE
    v_next_region := v_existing_ubm.region_id;
  END IF;

  IF p_full_name IS NOT NULL OR p_phone IS NOT NULL THEN
    UPDATE public.app_users
    SET full_name = COALESCE(NULLIF(TRIM(p_full_name), ''), full_name),
        phone = CASE
          WHEN p_phone IS NOT NULL THEN NULLIF(TRIM(p_phone), '')
          ELSE phone
        END,
        updated_at = now()
    WHERE id = p_target_user_id;
  END IF;

  UPDATE public.user_brand_memberships
  SET status = v_next_status,
      roles = v_next_roles,
      is_brand_admin = v_next_is_admin,
      code = v_next_code,
      region_id = v_next_region,
      department = CASE
        WHEN p_department IS NOT NULL THEN NULLIF(TRIM(p_department), '')
        ELSE department
      END,
      function = CASE
        WHEN p_function IS NOT NULL THEN NULLIF(TRIM(p_function), '')
        ELSE function
      END,
      designation = CASE
        WHEN p_designation IS NOT NULL THEN NULLIF(TRIM(p_designation), '')
        ELSE designation
      END
  WHERE id = v_existing_ubm.id
  RETURNING * INTO v_existing_ubm;

  RETURN jsonb_build_object(
    'user_id', p_target_user_id,
    'brand_id', p_brand_id,
    'membership_status', v_existing_ubm.status,
    'is_brand_admin', v_existing_ubm.is_brand_admin,
    'code', v_existing_ubm.code,
    'roles', to_jsonb(v_existing_ubm.roles)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.update_brand_user_access(
  UUID, UUID, TEXT, TEXT[], BOOLEAN, TEXT, UUID, BOOLEAN, TEXT, TEXT, TEXT, TEXT, TEXT
) TO authenticated;

-- ----------------------------------------------------------------------------
-- 7. Atomic All-or-Nothing Bulk Upsert RPCs (Products, Dealers, Transporters)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.bulk_atomic_upsert_products(
  p_brand_id UUID,
  p_rows JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_item JSONB;
  v_id UUID;
  v_inserted INT := 0;
  v_updated INT := 0;
BEGIN
  IF public.is_super_admin() OR NOT public.is_brand_admin_for(p_brand_id) THEN
    RAISE EXCEPTION 'Only an active Brand Admin can bulk import products'
      USING ERRCODE = '42501';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_rows) LOOP
    v_id := NULLIF(v_item ->> 'id', '')::UUID;

    IF v_id IS NOT NULL THEN
      UPDATE public.products
      SET code = v_item ->> 'code',
          name = v_item ->> 'name',
          description = NULLIF(v_item ->> 'description', ''),
          price = COALESCE((v_item ->> 'price')::NUMERIC(12,2), 0),
          status = COALESCE((v_item ->> 'status')::BOOLEAN, true),
          product_type_id = NULLIF(v_item ->> 'product_type_id', '')::UUID,
          product_group_id = NULLIF(v_item ->> 'product_group_id', '')::UUID,
          product_category_id = NULLIF(v_item ->> 'product_category_id', '')::UUID,
          updated_at = now()
      WHERE id = v_id AND brand_id = p_brand_id;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Product ID % was not found in this brand', v_id
          USING ERRCODE = '23503';
      END IF;
      v_updated := v_updated + 1;
    ELSE
      INSERT INTO public.products (
        brand_id,
        code,
        name,
        description,
        price,
        status,
        product_type_id,
        product_group_id,
        product_category_id
      )
      VALUES (
        p_brand_id,
        v_item ->> 'code',
        v_item ->> 'name',
        NULLIF(v_item ->> 'description', ''),
        COALESCE((v_item ->> 'price')::NUMERIC(12,2), 0),
        COALESCE((v_item ->> 'status')::BOOLEAN, true),
        NULLIF(v_item ->> 'product_type_id', '')::UUID,
        NULLIF(v_item ->> 'product_group_id', '')::UUID,
        NULLIF(v_item ->> 'product_category_id', '')::UUID
      );
      v_inserted := v_inserted + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'insertedCount', v_inserted,
    'updatedCount', v_updated,
    'totalProcessed', v_inserted + v_updated
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.bulk_atomic_upsert_products(UUID, JSONB) TO authenticated;

CREATE OR REPLACE FUNCTION public.bulk_atomic_upsert_dealers(
  p_brand_id UUID,
  p_rows JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_item JSONB;
  v_id UUID;
  v_code TEXT;
  v_inserted INT := 0;
  v_updated INT := 0;
BEGIN
  IF public.is_super_admin() OR NOT public.is_brand_admin_for(p_brand_id) THEN
    RAISE EXCEPTION 'Only an active Brand Admin can bulk import dealers'
      USING ERRCODE = '42501';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_rows) LOOP
    v_id := NULLIF(v_item ->> 'id', '')::UUID;
    v_code := NULLIF(TRIM(COALESCE(v_item ->> 'code', '')), '');

    IF v_id IS NOT NULL THEN
      UPDATE public.dealers
      SET code = COALESCE(v_code, code),
          name = v_item ->> 'name',
          company_name = NULLIF(v_item ->> 'company_name', ''),
          business_type = NULLIF(v_item ->> 'business_type', ''),
          customer_type = NULLIF(v_item ->> 'customer_type', ''),
          email = NULLIF(lower(TRIM(COALESCE(v_item ->> 'email', ''))), ''),
          phone = NULLIF(TRIM(COALESCE(v_item ->> 'phone', '')), ''),
          address = v_item ->> 'address',
          region_id = (v_item ->> 'region_id')::UUID,
          updated_at = now()
      WHERE id = v_id AND brand_id = p_brand_id;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Dealer ID % was not found in this brand', v_id
          USING ERRCODE = '23503';
      END IF;
      v_updated := v_updated + 1;
    ELSE
      IF v_code IS NULL THEN
        v_code := public.generate_next_dealer_code(p_brand_id);
      END IF;

      INSERT INTO public.dealers (
        brand_id,
        code,
        name,
        company_name,
        business_type,
        customer_type,
        email,
        phone,
        address,
        region_id
      )
      VALUES (
        p_brand_id,
        v_code,
        v_item ->> 'name',
        NULLIF(v_item ->> 'company_name', ''),
        NULLIF(v_item ->> 'business_type', ''),
        NULLIF(v_item ->> 'customer_type', ''),
        NULLIF(lower(TRIM(COALESCE(v_item ->> 'email', ''))), ''),
        NULLIF(TRIM(COALESCE(v_item ->> 'phone', '')), ''),
        v_item ->> 'address',
        (v_item ->> 'region_id')::UUID
      );
      v_inserted := v_inserted + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'insertedCount', v_inserted,
    'updatedCount', v_updated,
    'totalProcessed', v_inserted + v_updated
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.bulk_atomic_upsert_dealers(UUID, JSONB) TO authenticated;

CREATE OR REPLACE FUNCTION public.bulk_atomic_upsert_transporters(
  p_brand_id UUID,
  p_rows JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_item JSONB;
  v_id UUID;
  v_code TEXT;
  v_email TEXT;
  v_name TEXT;
  v_phone TEXT;
  v_region_ids UUID[];
  v_inserted INT := 0;
  v_updated INT := 0;
BEGIN
  IF public.is_super_admin() OR NOT public.is_brand_admin_for(p_brand_id) THEN
    RAISE EXCEPTION 'Only an active Brand Admin can bulk import transporters'
      USING ERRCODE = '42501';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_rows) LOOP
    v_id := NULLIF(v_item ->> 'id', '')::UUID;
    v_code := NULLIF(TRIM(COALESCE(v_item ->> 'code', '')), '');
    v_name := TRIM(v_item ->> 'name');
    v_email := lower(TRIM(v_item ->> 'email'));
    v_phone := NULLIF(TRIM(COALESCE(v_item ->> 'phone', '')), '');

    SELECT COALESCE(array_agg(x::UUID), '{}'::UUID[])
    INTO v_region_ids
    FROM jsonb_array_elements_text(COALESCE(v_item -> 'region_ids', '[]'::JSONB)) AS x;

    PERFORM public.provision_transporter_account(p_brand_id, v_email, v_name, v_phone);

    IF v_id IS NOT NULL THEN
      UPDATE public.transporters
      SET code = COALESCE(v_code, code),
          name = v_name,
          email = v_email,
          phone = v_phone,
          region_ids = v_region_ids,
          requirements = COALESCE(v_item -> 'requirements', '{}'::JSONB),
          updated_at = now()
      WHERE id = v_id AND brand_id = p_brand_id;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Transporter ID % was not found in this brand', v_id
          USING ERRCODE = '23503';
      END IF;
      v_updated := v_updated + 1;
    ELSE
      IF v_code IS NULL THEN
        v_code := public.generate_next_transporter_code(p_brand_id);
      END IF;

      INSERT INTO public.transporters (
        brand_id,
        code,
        name,
        email,
        phone,
        region_ids,
        requirements
      )
      VALUES (
        p_brand_id,
        v_code,
        v_name,
        v_email,
        v_phone,
        v_region_ids,
        COALESCE(v_item -> 'requirements', '{}'::JSONB)
      );
      v_inserted := v_inserted + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'insertedCount', v_inserted,
    'updatedCount', v_updated,
    'totalProcessed', v_inserted + v_updated
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.bulk_atomic_upsert_transporters(UUID, JSONB) TO authenticated;

-- ----------------------------------------------------------------------------
-- 8. Onboarding Region Lookup RPC (Safe Read of Active Regions for Approved Brand)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.get_onboarding_brand_regions(p_brand_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_alias TEXT;
  v_regions JSONB;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = '28000';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.brands b WHERE b.id = p_brand_id AND b.status = 'APPROVED'
  ) THEN
    RAISE EXCEPTION 'Selected brand is not available or not approved'
      USING ERRCODE = '23503';
  END IF;

  SELECT COALESCE(
    (
      SELECT mgs.alias_label
      FROM public.metadata_group_settings mgs
      WHERE mgs.brand_id = p_brand_id AND mgs.meta_key = 'REGION'
      LIMIT 1
    ),
    'Regions'
  ) INTO v_alias;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object('id', cm.id, 'label', cm.meta_value)
      ORDER BY cm.meta_value ASC
    ),
    '[]'::JSONB
  )
  INTO v_regions
  FROM public.custom_metadata cm
  WHERE cm.brand_id = p_brand_id
    AND cm.meta_key = 'REGION'
    AND cm.is_active = true;

  RETURN jsonb_build_object(
    'regionAlias', v_alias,
    'regions', v_regions
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_onboarding_brand_regions(UUID) TO authenticated;
