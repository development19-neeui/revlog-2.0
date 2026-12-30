-- ============================================================================
-- RevLog 2.0 — Step 3B Corrective Fix: Co-Brand Admin (`is_brand_admin`)
--              RLS Policy, Identity Resolution & Trigger Hardening
-- ============================================================================

-- 1. Defensive Column & Backfill Check on `user_brand_memberships`
ALTER TABLE public.user_brand_memberships
  ADD COLUMN IF NOT EXISTS roles TEXT[] NOT NULL DEFAULT ARRAY['GENERAL']::TEXT[],
  ADD COLUMN IF NOT EXISTS is_brand_admin BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS code TEXT,
  ADD COLUMN IF NOT EXISTS region_id UUID REFERENCES public.custom_metadata(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS department TEXT,
  ADD COLUMN IF NOT EXISTS function TEXT,
  ADD COLUMN IF NOT EXISTS designation TEXT;

-- Ensure all original Brand Owners and BRAND_ADMIN accounts have is_brand_admin = true
UPDATE public.user_brand_memberships m
SET is_brand_admin = true
FROM public.app_users u,
     public.brands b
WHERE u.id = m.user_id
  AND b.id = m.brand_id
  AND (
    u.user_type = 'BRAND_ADMIN'
    OR lower(u.email) = lower(b.owner_email)
  )
  AND m.is_brand_admin IS DISTINCT FROM true;

-- 2. Align `current_app_user_id()` with NestJS `SupabaseAuthGuard`
--    Resolves caller by `auth_user_id = auth.uid()` first, with case-insensitive
--    JWT email fallback even if a prior OAuth `auth_user_id` had not re-linked yet.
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
        auth.jwt() ->> 'email' IS NOT NULL
        AND lower(u.email) = lower(auth.jwt() ->> 'email')
      )
    )
  ORDER BY (u.auth_user_id = auth.uid()) DESC NULLS LAST
  LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION public.current_app_user_id() TO authenticated;

-- 3. Harden `is_brand_admin_for(target_brand_id)` so Brand Owners (`brands.owner_email`),
--    `BRAND_ADMIN` users, and approved Co-Brand Admins (`is_brand_admin = true`) all
--    pass `user_brand_memberships` UPDATE RLS cleanly (while Super Admin stays blocked).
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
      AND NOT public.is_super_admin()
      AND u.user_type IN ('BRAND_ADMIN', 'BUSINESS_USER')
      AND m.brand_id = target_brand_id
      AND m.status = 'APPROVED'
      AND b.status = 'APPROVED'
      AND (
        m.is_brand_admin = true
        OR u.user_type = 'BRAND_ADMIN'
        OR lower(u.email) = lower(b.owner_email)
      )
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_brand_admin_for(UUID) TO authenticated;

-- 4. Recreate `user_brand_memberships` UPDATE RLS Policy
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_brand_memberships TO authenticated;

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

-- 5. Recreate `BEFORE UPDATE` Trigger `trg_protect_ubm_roles_and_owner`
--    Allows approved Brand Admins / Co-Brand Admins to grant & revoke `is_brand_admin`
--    on non-owner Business Users while blocking self-escalation and Brand Owner demotion.
CREATE OR REPLACE FUNCTION public.protect_ubm_roles_and_owner()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_target_email TEXT;
  v_target_type TEXT;
  v_owner_email TEXT;
BEGIN
  IF NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.brand_id IS DISTINCT FROM OLD.brand_id THEN
    RAISE EXCEPTION 'Cannot reassign user_id or brand_id on an existing brand membership'
      USING ERRCODE = '42501';
  END IF;

  SELECT u.email, u.user_type
  INTO v_target_email, v_target_type
  FROM public.app_users u
  WHERE u.id = NEW.user_id;

  SELECT b.owner_email
  INTO v_owner_email
  FROM public.brands b
  WHERE b.id = NEW.brand_id;

  IF v_target_type = 'TRANSPORTER' AND (
    NEW.is_brand_admin = true OR COALESCE(array_length(NEW.roles, 1), 0) > 0
  ) THEN
    RAISE EXCEPTION 'External TRANSPORTER accounts cannot hold internal roles or Brand Admin privileges'
      USING ERRCODE = '23514';
  END IF;

  -- Protect original Brand Owner from demotion or membership suspension
  IF v_target_email IS NOT NULL
     AND v_owner_email IS NOT NULL
     AND lower(v_target_email) = lower(v_owner_email) THEN
    IF NEW.is_brand_admin IS DISTINCT FROM true OR NEW.status IS DISTINCT FROM 'APPROVED' THEN
      RAISE EXCEPTION 'Original Brand Owner (%) cannot be demoted from Brand Admin or removed from APPROVED status', v_owner_email
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Enforce Brand Admin authorization on role / admin / status mutations in JWT sessions
  IF auth.uid() IS NOT NULL THEN
    IF NEW.roles IS DISTINCT FROM OLD.roles
       OR NEW.is_brand_admin IS DISTINCT FROM OLD.is_brand_admin
       OR NEW.status IS DISTINCT FROM OLD.status THEN
      IF public.is_super_admin() OR NOT public.is_brand_admin_for(OLD.brand_id) THEN
        RAISE EXCEPTION 'Only an approved Brand Admin of this brand can modify roles, status, or Brand Admin privileges'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  -- Lock GENERAL read-only Tracker role on all APPROVED internal users
  IF v_target_type IN ('BRAND_ADMIN', 'BUSINESS_USER') AND NEW.status = 'APPROVED' THEN
    IF NOT ('GENERAL' = ANY(COALESCE(NEW.roles, '{}'::TEXT[]))) THEN
      NEW.roles := array_prepend('GENERAL', COALESCE(NEW.roles, '{}'::TEXT[]));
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

-- 6. Allow Brand Admins to Update `full_name` / `phone` of Internal Brand Members
--    via `PATCH /api/v1/admin/users/:id` while locking immutable identity columns.
CREATE OR REPLACE FUNCTION public.protect_app_users_identity_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND OLD.id IS DISTINCT FROM public.current_app_user_id() THEN
    IF NEW.email IS DISTINCT FROM OLD.email
       OR NEW.auth_user_id IS DISTINCT FROM OLD.auth_user_id
       OR NEW.user_type IS DISTINCT FROM OLD.user_type THEN
      RAISE EXCEPTION 'Brand Admins can only update full_name and phone on another user profile'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_app_users_identity_columns ON public.app_users;
CREATE TRIGGER trg_protect_app_users_identity_columns
  BEFORE UPDATE ON public.app_users
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_app_users_identity_columns();

DROP POLICY IF EXISTS app_users_update_policy ON public.app_users;
CREATE POLICY app_users_update_policy ON public.app_users
  FOR UPDATE
  TO authenticated
  USING (
    NOT public.is_super_admin()
    AND (
      id = public.current_app_user_id()
      OR lower(email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
      OR (
        user_type IN ('BRAND_ADMIN', 'BUSINESS_USER')
        AND EXISTS (
          SELECT 1
          FROM public.user_brand_memberships m
          WHERE m.user_id = app_users.id
            AND public.is_brand_admin_for(m.brand_id)
        )
      )
    )
  )
  WITH CHECK (
    NOT public.is_super_admin()
    AND (
      id = public.current_app_user_id()
      OR auth_user_id = auth.uid()
      OR (
        user_type IN ('BRAND_ADMIN', 'BUSINESS_USER')
        AND EXISTS (
          SELECT 1
          FROM public.user_brand_memberships m
          WHERE m.user_id = app_users.id
            AND public.is_brand_admin_for(m.brand_id)
        )
      )
    )
  );
