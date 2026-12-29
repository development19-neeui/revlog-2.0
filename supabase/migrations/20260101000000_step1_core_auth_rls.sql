-- ============================================================================
-- RevLog 2.0 — Step 1: Core Multi-Tenancy, Migration-Safe Auth & Strict RLS
-- Loopholes Addressed:
--   LP-01: Request-scoped JWT RLS enforcement (no service_role in user routes)
--   LP-03: Multi-brand membership join table for Transporters; 1:1 for internal
--   LP-04: Strict Google Sign-In identity linking
--   LP-13: Migration-safe app_users(id) FKs + auth.users email auto-link trigger
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. Core Tables
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.brands (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  location TEXT,
  warehouse_address TEXT,
  logo_url TEXT,
  company_details JSONB NOT NULL DEFAULT '{}'::jsonb,
  owner_email TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'ON_HOLD')) DEFAULT 'PENDING',
  status_remarks TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Migration-safe user table (LP-13):
-- All operational tables reference public.app_users(id), NEVER auth.users(id).
-- auth_user_id stays nullable for pre-seeded/migrated users until first Google Sign-In.
CREATE TABLE IF NOT EXISTS public.app_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  legacy_mongo_id TEXT UNIQUE,
  email TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  phone TEXT,
  user_type TEXT NOT NULL CHECK (user_type IN ('SUPER_ADMIN', 'BRAND_ADMIN', 'BUSINESS_USER', 'TRANSPORTER')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_app_users_email_lower
  ON public.app_users (lower(email));

-- Dynamic DB-backed Super Admin Allowlist
CREATE TABLE IF NOT EXISTS public.super_admin_allowlist (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  added_by UUID REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_super_admin_allowlist_email_lower
  ON public.super_admin_allowlist (lower(email));

-- Brand Membership Join Table (LP-03):
-- Supports multi-brand memberships for TRANSPORTER users while enforcing 1:1
-- single-brand binding for BRAND_ADMIN and BUSINESS_USER via trigger below.
CREATE TABLE IF NOT EXISTS public.user_brand_memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.app_users(id) ON DELETE CASCADE,
  brand_id UUID NOT NULL REFERENCES public.brands(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')) DEFAULT 'PENDING',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, brand_id)
);

CREATE INDEX IF NOT EXISTS idx_user_brand_memberships_brand_status
  ON public.user_brand_memberships (brand_id, status);

CREATE INDEX IF NOT EXISTS idx_user_brand_memberships_user_status
  ON public.user_brand_memberships (user_id, status);

-- Multi-role assignment per brand (e.g., INITIATOR + WAREHOUSE_INCHARGE)
CREATE TABLE IF NOT EXISTS public.user_roles (
  user_id UUID NOT NULL REFERENCES public.app_users(id) ON DELETE CASCADE,
  brand_id UUID NOT NULL REFERENCES public.brands(id) ON DELETE CASCADE,
  role_key TEXT NOT NULL CHECK (role_key IN (
    'INITIATOR',
    'APPROVER',
    'WAREHOUSE_INCHARGE',
    'INSPECTION_INCHARGE',
    'CLOSURE_CNAF',
    'CLOSURE_FOC',
    'CLOSURE_WARRANTY'
  )),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, brand_id, role_key)
);

CREATE INDEX IF NOT EXISTS idx_user_roles_brand_role
  ON public.user_roles (brand_id, role_key);

-- ----------------------------------------------------------------------------
-- 2. Single-Brand Uniqueness Enforcement for Internal Users (LP-03)
-- ----------------------------------------------------------------------------
-- BRAND_ADMIN and BUSINESS_USER belong strictly to 1 brand only.
-- TRANSPORTER can belong to multiple brands.
-- SUPER_ADMIN governs globally and does not hold brand memberships.

CREATE OR REPLACE FUNCTION public.enforce_single_brand_for_internal_users()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_type TEXT;
BEGIN
  SELECT user_type INTO v_user_type
  FROM public.app_users
  WHERE id = NEW.user_id;

  IF v_user_type IS NULL THEN
    RAISE EXCEPTION 'Cannot assign brand membership: app_users record % does not exist', NEW.user_id
      USING ERRCODE = '23503';
  END IF;

  IF v_user_type = 'SUPER_ADMIN' THEN
    RAISE EXCEPTION 'SUPER_ADMIN users use global Read-Only Brand Switcher and cannot hold brand memberships'
      USING ERRCODE = '23514';
  END IF;

  IF v_user_type IN ('BRAND_ADMIN', 'BUSINESS_USER') THEN
    IF EXISTS (
      SELECT 1
      FROM public.user_brand_memberships m
      WHERE m.user_id = NEW.user_id
        AND m.brand_id <> NEW.brand_id
    ) THEN
      RAISE EXCEPTION 'User type % can belong to only one brand', v_user_type
        USING ERRCODE = '23505';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_single_brand_internal_users ON public.user_brand_memberships;
CREATE TRIGGER trg_enforce_single_brand_internal_users
  BEFORE INSERT OR UPDATE ON public.user_brand_memberships
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_single_brand_for_internal_users();

CREATE OR REPLACE FUNCTION public.enforce_user_type_brand_cardinality()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_brand_count INT;
BEGIN
  IF NEW.user_type IN ('BRAND_ADMIN', 'BUSINESS_USER') AND NEW.user_type IS DISTINCT FROM OLD.user_type THEN
    SELECT count(*) INTO v_brand_count
    FROM public.user_brand_memberships
    WHERE user_id = NEW.id;

    IF v_brand_count > 1 THEN
      RAISE EXCEPTION 'Cannot change user_type to % while user belongs to % brands', NEW.user_type, v_brand_count
        USING ERRCODE = '23505';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_user_type_brand_cardinality ON public.app_users;
CREATE TRIGGER trg_enforce_user_type_brand_cardinality
  BEFORE UPDATE OF user_type ON public.app_users
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_user_type_brand_cardinality();

-- ----------------------------------------------------------------------------
-- 3. Auto-Link Trigger on auth.users Insert (LP-13)
-- ----------------------------------------------------------------------------
-- Automatically links pre-created or migrated public.app_users rows to
-- auth.users(id) by matching case-insensitive email on first Google Sign-In.
-- Also auto-provisions SUPER_ADMIN app_users row if email is in super_admin_allowlist.

CREATE OR REPLACE FUNCTION public.handle_auth_user_created()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_display_name TEXT;
BEGIN
  IF NEW.email IS NULL THEN
    RETURN NEW;
  END IF;

  -- Link pre-existing app_users row (e.g., Transporter, Business User, or migrated Mongo user)
  UPDATE public.app_users
  SET auth_user_id = NEW.id,
      updated_at = now()
  WHERE lower(email) = lower(NEW.email)
    AND (auth_user_id IS NULL OR auth_user_id = NEW.id);

  -- If no app_users row exists yet and caller is an allowlisted Super Admin, create their profile
  IF NOT FOUND AND EXISTS (
    SELECT 1
    FROM public.super_admin_allowlist sa
    WHERE lower(sa.email) = lower(NEW.email)
  ) THEN
    v_display_name := COALESCE(
      NULLIF(TRIM(NEW.raw_user_meta_data ->> 'full_name'), ''),
      NULLIF(TRIM(NEW.raw_user_meta_data ->> 'name'), ''),
      split_part(NEW.email, '@', 1)
    );

    INSERT INTO public.app_users (auth_user_id, email, full_name, user_type)
    VALUES (NEW.id, lower(NEW.email), v_display_name, 'SUPER_ADMIN')
    ON CONFLICT (email) DO UPDATE
      SET auth_user_id = EXCLUDED.auth_user_id,
          updated_at = now();
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_auth_user_created();

-- ----------------------------------------------------------------------------
-- 4. RLS Helper Functions (SECURITY DEFINER to avoid recursive RLS evaluation)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.current_app_user_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u.id
  FROM public.app_users u
  WHERE auth.uid() IS NOT NULL
    AND (
      u.auth_user_id = auth.uid()
      OR (
        u.auth_user_id IS NULL
        AND auth.jwt() ->> 'email' IS NOT NULL
        AND lower(u.email) = lower(auth.jwt() ->> 'email')
      )
    )
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.super_admin_allowlist sa
    WHERE auth.uid() IS NOT NULL
      AND auth.jwt() ->> 'email' IS NOT NULL
      AND lower(sa.email) = lower(auth.jwt() ->> 'email')
  );
$$;

CREATE OR REPLACE FUNCTION public.has_approved_brand_membership(target_brand_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_brand_memberships m
    JOIN public.brands b ON b.id = m.brand_id
    WHERE m.user_id = public.current_app_user_id()
      AND m.brand_id = target_brand_id
      AND m.status = 'APPROVED'
      AND b.status = 'APPROVED'
  );
$$;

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
      AND u.user_type = 'BRAND_ADMIN'
      AND m.brand_id = target_brand_id
      AND m.status = 'APPROVED'
      AND b.status = 'APPROVED'
  );
$$;

GRANT EXECUTE ON FUNCTION public.current_app_user_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_super_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_approved_brand_membership(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_brand_admin_for(UUID) TO authenticated;

-- Table-level privileges for PostgREST roles (strict row/action enforcement handled by RLS below)
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON public.brands TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.super_admin_allowlist TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.app_users TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_brand_memberships TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_roles TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL ON SEQUENCES TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 5. Strict Row Level Security (RLS) Policies
-- ----------------------------------------------------------------------------

ALTER TABLE public.brands ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.super_admin_allowlist ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_brand_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

-- 5.1 brands:
--   Super Admin: SELECT and UPDATE (Approve / Reject / On Hold)
--   Brand members / owner: SELECT own brand; APPROVED brands visible to authenticated for onboarding lookup
--   Authenticated non-Super-Admin: INSERT new PENDING brand owned by caller email; Brand Admin UPDATE own brand
DROP POLICY IF EXISTS brands_select_policy ON public.brands;
CREATE POLICY brands_select_policy ON public.brands
  FOR SELECT
  TO authenticated
  USING (
    public.is_super_admin()
    OR status = 'APPROVED'
    OR lower(owner_email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
    OR EXISTS (
      SELECT 1
      FROM public.user_brand_memberships m
      WHERE m.brand_id = brands.id
        AND m.user_id = public.current_app_user_id()
    )
  );

DROP POLICY IF EXISTS brands_insert_policy ON public.brands;
CREATE POLICY brands_insert_policy ON public.brands
  FOR INSERT
  TO authenticated
  WITH CHECK (
    NOT public.is_super_admin()
    AND status = 'PENDING'
    AND lower(owner_email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
  );

DROP POLICY IF EXISTS brands_update_policy ON public.brands;
CREATE POLICY brands_update_policy ON public.brands
  FOR UPDATE
  TO authenticated
  USING (
    public.is_super_admin()
    OR public.is_brand_admin_for(id)
  )
  WITH CHECK (
    public.is_super_admin()
    OR (
      NOT public.is_super_admin()
      AND public.is_brand_admin_for(id)
    )
  );

-- 5.2 super_admin_allowlist:
--   Super Admins get full SELECT/INSERT/UPDATE/DELETE;
--   Any authenticated user can SELECT their own email row to resolve Super Admin status.
DROP POLICY IF EXISTS super_admin_allowlist_select_policy ON public.super_admin_allowlist;
CREATE POLICY super_admin_allowlist_select_policy ON public.super_admin_allowlist
  FOR SELECT
  TO authenticated
  USING (
    public.is_super_admin()
    OR lower(email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
  );

DROP POLICY IF EXISTS super_admin_allowlist_insert_policy ON public.super_admin_allowlist;
CREATE POLICY super_admin_allowlist_insert_policy ON public.super_admin_allowlist
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS super_admin_allowlist_update_policy ON public.super_admin_allowlist;
CREATE POLICY super_admin_allowlist_update_policy ON public.super_admin_allowlist
  FOR UPDATE
  TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS super_admin_allowlist_delete_policy ON public.super_admin_allowlist;
CREATE POLICY super_admin_allowlist_delete_policy ON public.super_admin_allowlist
  FOR DELETE
  TO authenticated
  USING (public.is_super_admin());

-- 5.3 app_users (Operational user directory — Super Admin is SELECT-only on brand users):
DROP POLICY IF EXISTS app_users_select_policy ON public.app_users;
CREATE POLICY app_users_select_policy ON public.app_users
  FOR SELECT
  TO authenticated
  USING (
    public.is_super_admin()
    OR id = public.current_app_user_id()
    OR auth_user_id = auth.uid()
    OR lower(email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
    OR EXISTS (
      SELECT 1
      FROM public.user_brand_memberships caller_m
      JOIN public.user_brand_memberships target_m
        ON caller_m.brand_id = target_m.brand_id
      WHERE caller_m.user_id = public.current_app_user_id()
        AND caller_m.status = 'APPROVED'
        AND target_m.user_id = app_users.id
    )
  );

DROP POLICY IF EXISTS app_users_insert_self_policy ON public.app_users;
CREATE POLICY app_users_insert_self_policy ON public.app_users
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (
      auth_user_id = auth.uid()
      AND lower(email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
      AND (
        (user_type = 'SUPER_ADMIN' AND public.is_super_admin())
        OR (user_type IN ('BRAND_ADMIN', 'BUSINESS_USER') AND NOT public.is_super_admin())
      )
    )
    OR (
      NOT public.is_super_admin()
      AND user_type = 'TRANSPORTER'
      AND EXISTS (
        SELECT 1
        FROM public.user_brand_memberships m
        WHERE m.user_id = public.current_app_user_id()
          AND public.is_brand_admin_for(m.brand_id)
      )
    )
  );

DROP POLICY IF EXISTS app_users_update_policy ON public.app_users;
CREATE POLICY app_users_update_policy ON public.app_users
  FOR UPDATE
  TO authenticated
  USING (
    NOT public.is_super_admin()
    AND (
      id = public.current_app_user_id()
      OR lower(email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
    )
  )
  WITH CHECK (
    NOT public.is_super_admin()
    AND (
      id = public.current_app_user_id()
      OR auth_user_id = auth.uid()
    )
  );

-- 5.4 user_brand_memberships (Super Admin is strictly SELECT-only):
DROP POLICY IF EXISTS user_brand_memberships_select_policy ON public.user_brand_memberships;
CREATE POLICY user_brand_memberships_select_policy ON public.user_brand_memberships
  FOR SELECT
  TO authenticated
  USING (
    public.is_super_admin()
    OR user_id = public.current_app_user_id()
    OR public.has_approved_brand_membership(brand_id)
  );

DROP POLICY IF EXISTS user_brand_memberships_insert_policy ON public.user_brand_memberships;
CREATE POLICY user_brand_memberships_insert_policy ON public.user_brand_memberships
  FOR INSERT
  TO authenticated
  WITH CHECK (
    NOT public.is_super_admin()
    AND (
      (user_id = public.current_app_user_id() AND status = 'PENDING')
      OR public.is_brand_admin_for(brand_id)
    )
  );

DROP POLICY IF EXISTS user_brand_memberships_update_policy ON public.user_brand_memberships;
CREATE POLICY user_brand_memberships_update_policy ON public.user_brand_memberships
  FOR UPDATE
  TO authenticated
  USING (
    NOT public.is_super_admin()
    AND public.is_brand_admin_for(brand_id)
  )
  WITH CHECK (
    NOT public.is_super_admin()
    AND public.is_brand_admin_for(brand_id)
  );

DROP POLICY IF EXISTS user_brand_memberships_delete_policy ON public.user_brand_memberships;
CREATE POLICY user_brand_memberships_delete_policy ON public.user_brand_memberships
  FOR DELETE
  TO authenticated
  USING (
    NOT public.is_super_admin()
    AND public.is_brand_admin_for(brand_id)
  );

-- 5.5 user_roles (Super Admin is strictly SELECT-only):
DROP POLICY IF EXISTS user_roles_select_policy ON public.user_roles;
CREATE POLICY user_roles_select_policy ON public.user_roles
  FOR SELECT
  TO authenticated
  USING (
    public.is_super_admin()
    OR user_id = public.current_app_user_id()
    OR public.has_approved_brand_membership(brand_id)
  );

DROP POLICY IF EXISTS user_roles_insert_policy ON public.user_roles;
CREATE POLICY user_roles_insert_policy ON public.user_roles
  FOR INSERT
  TO authenticated
  WITH CHECK (
    NOT public.is_super_admin()
    AND public.is_brand_admin_for(brand_id)
  );

DROP POLICY IF EXISTS user_roles_update_policy ON public.user_roles;
CREATE POLICY user_roles_update_policy ON public.user_roles
  FOR UPDATE
  TO authenticated
  USING (
    NOT public.is_super_admin()
    AND public.is_brand_admin_for(brand_id)
  )
  WITH CHECK (
    NOT public.is_super_admin()
    AND public.is_brand_admin_for(brand_id)
  );

DROP POLICY IF EXISTS user_roles_delete_policy ON public.user_roles;
CREATE POLICY user_roles_delete_policy ON public.user_roles
  FOR DELETE
  TO authenticated
  USING (
    NOT public.is_super_admin()
    AND public.is_brand_admin_for(brand_id)
  );
