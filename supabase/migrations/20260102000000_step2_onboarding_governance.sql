-- ============================================================================
-- RevLog 2.0 — Step 2: Brand & Business User Onboarding, Super Admin Governance,
--                      Brand Logo Storage Bucket & Multi-Role Assignment
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Supabase Storage Bucket for Brand Logos (<= 2 MB, image/* only)
-- ----------------------------------------------------------------------------

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'brand-logos',
  'brand-logos',
  true,
  2097152,
  ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']
)
ON CONFLICT (id) DO UPDATE
SET public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS brand_logos_public_read ON storage.objects;
CREATE POLICY brand_logos_public_read ON storage.objects
  FOR SELECT
  TO public
  USING (bucket_id = 'brand-logos');

DROP POLICY IF EXISTS brand_logos_authenticated_upload ON storage.objects;
CREATE POLICY brand_logos_authenticated_upload ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'brand-logos'
    AND (storage.foldername(name))[1] = (SELECT auth.uid()::text)
  );

DROP POLICY IF EXISTS brand_logos_owner_update ON storage.objects;
CREATE POLICY brand_logos_owner_update ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'brand-logos'
    AND (storage.foldername(name))[1] = (SELECT auth.uid()::text)
  )
  WITH CHECK (
    bucket_id = 'brand-logos'
    AND (storage.foldername(name))[1] = (SELECT auth.uid()::text)
  );

-- ----------------------------------------------------------------------------
-- 2. Prevent Deleting the Last Remaining Super Admin Email
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.prevent_last_super_admin_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_remaining INT;
BEGIN
  SELECT count(*) INTO v_remaining
  FROM public.super_admin_allowlist
  WHERE id <> OLD.id;

  IF v_remaining < 1 THEN
    RAISE EXCEPTION 'Cannot remove the last remaining Super Admin email from allowlist'
      USING ERRCODE = '23514';
  END IF;

  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_last_super_admin_delete ON public.super_admin_allowlist;
CREATE TRIGGER trg_prevent_last_super_admin_delete
  BEFORE DELETE ON public.super_admin_allowlist
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_last_super_admin_delete();

-- ----------------------------------------------------------------------------
-- 3. Bootstrap Helper for Initial Super Admin Profile & Allowlist Claim
-- ----------------------------------------------------------------------------
-- Allows NestJS to seed the initial SUPER_ADMIN_EMAILS user when the allowlist
-- table is completely empty, and ensures allowlisted Super Admins have an
-- app_users record for audit foreign keys (e.g., super_admin_allowlist.added_by).

CREATE OR REPLACE FUNCTION public.ensure_super_admin_profile(p_allow_initial_seed BOOLEAN DEFAULT false)
RETURNS public.app_users
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_email TEXT := lower(TRIM(COALESCE(auth.jwt() ->> 'email', '')));
  v_name TEXT;
  v_is_allowed BOOLEAN;
  v_user public.app_users;
BEGIN
  IF v_uid IS NULL OR v_email = '' THEN
    RAISE EXCEPTION 'Authenticated Google user context is required'
      USING ERRCODE = '28000';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.super_admin_allowlist WHERE lower(email) = v_email
  ) INTO v_is_allowed;

  IF NOT v_is_allowed THEN
    IF p_allow_initial_seed AND NOT EXISTS (SELECT 1 FROM public.super_admin_allowlist) THEN
      INSERT INTO public.super_admin_allowlist (email)
      VALUES (v_email)
      ON CONFLICT (email) DO NOTHING;
      v_is_allowed := true;
    ELSE
      RAISE EXCEPTION 'Caller is not present in super_admin_allowlist'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  v_name := COALESCE(
    NULLIF(TRIM(auth.jwt() -> 'user_metadata' ->> 'full_name'), ''),
    NULLIF(TRIM(auth.jwt() -> 'user_metadata' ->> 'name'), ''),
    split_part(v_email, '@', 1)
  );

  INSERT INTO public.app_users (auth_user_id, email, full_name, user_type)
  VALUES (v_uid, v_email, v_name, 'SUPER_ADMIN')
  ON CONFLICT (email) DO UPDATE
    SET auth_user_id = EXCLUDED.auth_user_id,
        user_type = 'SUPER_ADMIN',
        updated_at = now()
  RETURNING * INTO v_user;

  RETURN v_user;
END;
$$;

GRANT EXECUTE ON FUNCTION public.ensure_super_admin_profile(BOOLEAN) TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. Atomic Brand Self-Onboarding RPC
-- ----------------------------------------------------------------------------
-- Creates app_users (BRAND_ADMIN) + brands (PENDING) + user_brand_memberships (APPROVED)
-- in a single atomic transaction while enforcing 1-brand-per-user and blocking Super Admins.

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

  INSERT INTO public.user_brand_memberships (
    user_id,
    brand_id,
    status
  )
  VALUES (
    v_user.id,
    v_brand.id,
    'APPROVED'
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

-- ----------------------------------------------------------------------------
-- 5. Atomic Business User Self-Onboarding RPC
-- ----------------------------------------------------------------------------
-- Creates app_users (BUSINESS_USER) + user_brand_memberships (PENDING) for an APPROVED brand.

CREATE OR REPLACE FUNCTION public.register_business_user_onboarding(
  p_brand_id UUID,
  p_full_name TEXT,
  p_phone TEXT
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
    TRIM(p_phone),
    'BUSINESS_USER'
  )
  RETURNING * INTO v_user;

  INSERT INTO public.user_brand_memberships (
    user_id,
    brand_id,
    status
  )
  VALUES (
    v_user.id,
    v_brand.id,
    'PENDING'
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

GRANT EXECUTE ON FUNCTION public.register_business_user_onboarding(UUID, TEXT, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. Atomic Brand Admin User Approval & Multi-Role Assignment (SECURITY INVOKER)
-- ----------------------------------------------------------------------------
-- Runs under caller's RLS permissions (Super Admin blocked; Brand Admin scoped to own brand).

CREATE OR REPLACE FUNCTION public.update_brand_user_access(
  p_brand_id UUID,
  p_target_user_id UUID,
  p_membership_status TEXT,
  p_roles TEXT[]
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_target_user public.app_users;
  v_membership public.user_brand_memberships;
  v_role TEXT;
BEGIN
  IF public.is_super_admin() OR NOT public.is_brand_admin_for(p_brand_id) THEN
    RAISE EXCEPTION 'Only an active Brand Admin of this brand can modify Business User access'
      USING ERRCODE = '42501';
  END IF;

  IF p_membership_status NOT IN ('APPROVED', 'REJECTED', 'PENDING') THEN
    RAISE EXCEPTION 'Invalid membership status: %', p_membership_status
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_target_user
  FROM public.app_users
  WHERE id = p_target_user_id;

  IF v_target_user.id IS NULL OR v_target_user.user_type <> 'BUSINESS_USER' THEN
    RAISE EXCEPTION 'Target user must be an existing BUSINESS_USER'
      USING ERRCODE = '23503';
  END IF;

  UPDATE public.user_brand_memberships
  SET status = p_membership_status
  WHERE user_id = p_target_user_id
    AND brand_id = p_brand_id
  RETURNING * INTO v_membership;

  IF v_membership.id IS NULL THEN
    RAISE EXCEPTION 'Target user does not belong to this brand'
      USING ERRCODE = '23503';
  END IF;

  DELETE FROM public.user_roles
  WHERE user_id = p_target_user_id
    AND brand_id = p_brand_id;

  IF p_membership_status = 'APPROVED' AND p_roles IS NOT NULL THEN
    FOREACH v_role IN ARRAY p_roles LOOP
      INSERT INTO public.user_roles (user_id, brand_id, role_key)
      VALUES (p_target_user_id, p_brand_id, v_role)
      ON CONFLICT (user_id, brand_id, role_key) DO NOTHING;
    END LOOP;
  END IF;

  RETURN jsonb_build_object(
    'user_id', p_target_user_id,
    'brand_id', p_brand_id,
    'membership_status', v_membership.status,
    'roles', COALESCE(
      (
        SELECT jsonb_agg(r.role_key ORDER BY r.role_key)
        FROM public.user_roles r
        WHERE r.user_id = p_target_user_id
          AND r.brand_id = p_brand_id
      ),
      '[]'::jsonb
    )
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.update_brand_user_access(UUID, UUID, TEXT, TEXT[]) TO authenticated;
