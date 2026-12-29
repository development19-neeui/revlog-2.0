-- ============================================================================
-- RevLog 2.0 — Step 3A: Metadata Governance Upgrade, UUID Referential Integrity,
--                       Group Aliases, Canonical Uniqueness & Default GENERAL Role
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Metadata Group Settings (Custom Brand-Level Display Aliases)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.metadata_group_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id UUID NOT NULL REFERENCES public.brands(id) ON DELETE CASCADE,
  meta_key TEXT NOT NULL CHECK (
    meta_key IN (
      'REGION',
      'RETURN_TYPE',
      'RETURN_REASON',
      'RETURN_SUB_REASON',
      'PRODUCT_TYPE',
      'PRODUCT_GROUP',
      'PRODUCT_CATEGORY',
      'PURCHASE_DURATION',
      'RETURN_VALUE'
    )
  ),
  alias_label TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (brand_id, meta_key)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.metadata_group_settings TO authenticated, service_role;
ALTER TABLE public.metadata_group_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS metadata_group_settings_select_policy ON public.metadata_group_settings;
CREATE POLICY metadata_group_settings_select_policy ON public.metadata_group_settings
  FOR SELECT TO authenticated
  USING (public.is_super_admin() OR public.is_internal_brand_member(brand_id));

DROP POLICY IF EXISTS metadata_group_settings_insert_policy ON public.metadata_group_settings;
CREATE POLICY metadata_group_settings_insert_policy ON public.metadata_group_settings
  FOR INSERT TO authenticated
  WITH CHECK (NOT public.is_super_admin() AND public.is_brand_admin_for(brand_id));

DROP POLICY IF EXISTS metadata_group_settings_update_policy ON public.metadata_group_settings;
CREATE POLICY metadata_group_settings_update_policy ON public.metadata_group_settings
  FOR UPDATE TO authenticated
  USING (NOT public.is_super_admin() AND public.is_brand_admin_for(brand_id))
  WITH CHECK (NOT public.is_super_admin() AND public.is_brand_admin_for(brand_id));

DROP POLICY IF EXISTS metadata_group_settings_delete_policy ON public.metadata_group_settings;
CREATE POLICY metadata_group_settings_delete_policy ON public.metadata_group_settings
  FOR DELETE TO authenticated
  USING (NOT public.is_super_admin() AND public.is_brand_admin_for(brand_id));

-- ----------------------------------------------------------------------------
-- 2. Upgrade custom_metadata (9 Keys, description, normalized_value, ON DELETE RESTRICT)
-- ----------------------------------------------------------------------------

-- Retire legacy INCHARGE_ROLE rows (roles are strictly hardcoded in user_roles)
DELETE FROM public.custom_metadata WHERE meta_key = 'INCHARGE_ROLE';

-- Replace meta_key CHECK constraint with the 9 locked Step 3A keys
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
      AND t.relname = 'custom_metadata'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%meta_key%'
  LOOP
    EXECUTE format('ALTER TABLE public.custom_metadata DROP CONSTRAINT %I', r.conname);
  END LOOP;
END;
$$;

ALTER TABLE public.custom_metadata
  ADD CONSTRAINT chk_custom_metadata_meta_key CHECK (
    meta_key IN (
      'REGION',
      'RETURN_TYPE',
      'RETURN_REASON',
      'RETURN_SUB_REASON',
      'PRODUCT_TYPE',
      'PRODUCT_GROUP',
      'PRODUCT_CATEGORY',
      'PURCHASE_DURATION',
      'RETURN_VALUE'
    )
  );

-- Switch parent_id FK from ON DELETE CASCADE to ON DELETE RESTRICT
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
      AND t.relname = 'custom_metadata'
      AND c.contype = 'f'
      AND pg_get_constraintdef(c.oid) ILIKE '%parent_id%'
  LOOP
    EXECUTE format('ALTER TABLE public.custom_metadata DROP CONSTRAINT %I', r.conname);
  END LOOP;
END;
$$;

ALTER TABLE public.custom_metadata
  ADD CONSTRAINT fk_custom_metadata_parent_restrict
  FOREIGN KEY (parent_id) REFERENCES public.custom_metadata(id) ON DELETE RESTRICT;

ALTER TABLE public.custom_metadata
  ADD COLUMN IF NOT EXISTS description TEXT;

-- Remove old case-only unique index before adding canonical normalized_value index
DROP INDEX IF EXISTS public.idx_custom_metadata_unique_value;

-- Clean any accidental punctuation-only Dev rows before adding generated column
DELETE FROM public.custom_metadata
WHERE regexp_replace(lower(btrim(meta_value)), '[^a-z0-9]+', '', 'g') = '';

-- Deduplicate any pre-existing Dev rows that normalize to the same canonical token
WITH ranked AS (
  SELECT
    id,
    row_number() OVER (
      PARTITION BY
        brand_id,
        meta_key,
        COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid),
        regexp_replace(lower(btrim(meta_value)), '[^a-z0-9]+', '', 'g')
      ORDER BY created_at ASC, id ASC
    ) AS rn
  FROM public.custom_metadata
)
DELETE FROM public.custom_metadata cm
USING ranked r
WHERE cm.id = r.id
  AND r.rn > 1;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'custom_metadata'
      AND column_name = 'normalized_value'
  ) THEN
    ALTER TABLE public.custom_metadata
      ADD COLUMN normalized_value TEXT GENERATED ALWAYS AS (
        regexp_replace(lower(btrim(meta_value)), '[^a-z0-9]+', '', 'g')
      ) STORED;
  END IF;
END;
$$;

ALTER TABLE public.custom_metadata
  DROP CONSTRAINT IF EXISTS chk_custom_metadata_normalized_nonempty;

ALTER TABLE public.custom_metadata
  ADD CONSTRAINT chk_custom_metadata_normalized_nonempty
  CHECK (length(normalized_value) > 0);

CREATE UNIQUE INDEX IF NOT EXISTS uq_custom_metadata_canonical
  ON public.custom_metadata (
    brand_id,
    meta_key,
    COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid),
    normalized_value
  );

-- ----------------------------------------------------------------------------
-- 3. Refactor products, dealers, and transporters to Metadata UUIDs
-- ----------------------------------------------------------------------------

-- 3.1 products -> product_type_id, product_group_id, product_category_id (zero pricing)
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS product_type_id UUID REFERENCES public.custom_metadata(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS product_group_id UUID REFERENCES public.custom_metadata(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS product_category_id UUID REFERENCES public.custom_metadata(id) ON DELETE RESTRICT;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'products' AND column_name = 'product_type'
  ) THEN
    -- Seed missing PRODUCT_TYPE metadata from existing Dev rows
    INSERT INTO public.custom_metadata (brand_id, meta_key, meta_value, is_active)
    SELECT DISTINCT p.brand_id, 'PRODUCT_TYPE', btrim(p.product_type), true
    FROM public.products p
    WHERE p.product_type IS NOT NULL
      AND regexp_replace(lower(btrim(p.product_type)), '[^a-z0-9]+', '', 'g') <> ''
    ON CONFLICT DO NOTHING;

    UPDATE public.products p
    SET product_type_id = cm.id
    FROM public.custom_metadata cm
    WHERE p.product_type_id IS NULL
      AND p.product_type IS NOT NULL
      AND cm.brand_id = p.brand_id
      AND cm.meta_key = 'PRODUCT_TYPE'
      AND cm.normalized_value = regexp_replace(lower(btrim(p.product_type)), '[^a-z0-9]+', '', 'g');

    ALTER TABLE public.products DROP COLUMN product_type;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'products' AND column_name = 'category'
  ) THEN
    -- Seed missing PRODUCT_CATEGORY metadata from existing Dev rows
    INSERT INTO public.custom_metadata (brand_id, meta_key, meta_value, is_active)
    SELECT DISTINCT p.brand_id, 'PRODUCT_CATEGORY', btrim(p.category), true
    FROM public.products p
    WHERE p.category IS NOT NULL
      AND regexp_replace(lower(btrim(p.category)), '[^a-z0-9]+', '', 'g') <> ''
    ON CONFLICT DO NOTHING;

    UPDATE public.products p
    SET product_category_id = cm.id
    FROM public.custom_metadata cm
    WHERE p.product_category_id IS NULL
      AND p.category IS NOT NULL
      AND cm.brand_id = p.brand_id
      AND cm.meta_key = 'PRODUCT_CATEGORY'
      AND cm.normalized_value = regexp_replace(lower(btrim(p.category)), '[^a-z0-9]+', '', 'g');

    ALTER TABLE public.products DROP COLUMN category;
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_products_brand_type_id
  ON public.products (brand_id, product_type_id);
CREATE INDEX IF NOT EXISTS idx_products_brand_group_id
  ON public.products (brand_id, product_group_id);
CREATE INDEX IF NOT EXISTS idx_products_brand_category_id
  ON public.products (brand_id, product_category_id);

-- 3.2 dealers -> region_id UUID NOT NULL REFERENCES custom_metadata(id) ON DELETE RESTRICT
ALTER TABLE public.dealers
  ADD COLUMN IF NOT EXISTS region_id UUID REFERENCES public.custom_metadata(id) ON DELETE RESTRICT;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'dealers' AND column_name = 'region'
  ) THEN
    INSERT INTO public.custom_metadata (brand_id, meta_key, meta_value, is_active)
    SELECT DISTINCT d.brand_id, 'REGION', COALESCE(NULLIF(btrim(d.region), ''), 'Default Region'), true
    FROM public.dealers d
    ON CONFLICT DO NOTHING;

    UPDATE public.dealers d
    SET region_id = cm.id
    FROM public.custom_metadata cm
    WHERE d.region_id IS NULL
      AND cm.brand_id = d.brand_id
      AND cm.meta_key = 'REGION'
      AND cm.normalized_value = regexp_replace(
        lower(COALESCE(NULLIF(btrim(d.region), ''), 'Default Region')),
        '[^a-z0-9]+',
        '',
        'g'
      );

    DROP INDEX IF EXISTS public.idx_dealers_brand_region;
    ALTER TABLE public.dealers DROP COLUMN region;
  END IF;
END;
$$;

ALTER TABLE public.dealers
  ALTER COLUMN region_id SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_dealers_brand_region_id
  ON public.dealers (brand_id, region_id);

-- 3.3 transporters -> region_ids UUID[] NOT NULL DEFAULT '{}' (GIN indexed + DB delete guard)
ALTER TABLE public.transporters
  ADD COLUMN IF NOT EXISTS region_ids UUID[] NOT NULL DEFAULT '{}';

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'transporters' AND column_name = 'regions'
  ) THEN
    INSERT INTO public.custom_metadata (brand_id, meta_key, meta_value, is_active)
    SELECT DISTINCT t.brand_id, 'REGION', btrim(reg_txt), true
    FROM public.transporters t,
         LATERAL unnest(t.regions) AS reg_txt
    WHERE regexp_replace(lower(btrim(reg_txt)), '[^a-z0-9]+', '', 'g') <> ''
    ON CONFLICT DO NOTHING;

    UPDATE public.transporters t
    SET region_ids = COALESCE(
      (
        SELECT array_agg(DISTINCT cm.id)
        FROM unnest(t.regions) AS reg_txt
        JOIN public.custom_metadata cm
          ON cm.brand_id = t.brand_id
         AND cm.meta_key = 'REGION'
         AND cm.normalized_value = regexp_replace(lower(btrim(reg_txt)), '[^a-z0-9]+', '', 'g')
      ),
      '{}'::uuid[]
    );

    DROP INDEX IF EXISTS public.idx_transporters_regions_gin;
    ALTER TABLE public.transporters DROP COLUMN regions;
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_transporters_region_ids_gin
  ON public.transporters USING GIN (region_ids);

-- Prevent deleting any custom_metadata row referenced inside transporters.region_ids[]
CREATE OR REPLACE FUNCTION public.prevent_metadata_delete_if_transporter_linked()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.transporters t
    WHERE t.brand_id = OLD.brand_id
      AND OLD.id = ANY(t.region_ids)
  ) THEN
    RAISE EXCEPTION 'There are records found or linked to this metadata so it cannot be deleted'
      USING ERRCODE = '23503';
  END IF;

  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_metadata_delete_transporters ON public.custom_metadata;
CREATE TRIGGER trg_prevent_metadata_delete_transporters
  BEFORE DELETE ON public.custom_metadata
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_metadata_delete_if_transporter_linked();

-- ----------------------------------------------------------------------------
-- 4. Default GENERAL Role for Approved Business Users
-- ----------------------------------------------------------------------------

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
      AND t.relname = 'user_roles'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%role_key%'
  LOOP
    EXECUTE format('ALTER TABLE public.user_roles DROP CONSTRAINT %I', r.conname);
  END LOOP;
END;
$$;

ALTER TABLE public.user_roles
  ADD CONSTRAINT chk_user_roles_role_key CHECK (
    role_key IN (
      'GENERAL',
      'INITIATOR',
      'APPROVER',
      'WAREHOUSE_INCHARGE',
      'INSPECTION_INCHARGE',
      'CLOSURE_CNAF',
      'CLOSURE_FOC',
      'CLOSURE_WARRANTY'
    )
  );

-- Backfill GENERAL for all existing approved BUSINESS_USER memberships
INSERT INTO public.user_roles (user_id, brand_id, role_key)
SELECT m.user_id, m.brand_id, 'GENERAL'
FROM public.user_brand_memberships m
JOIN public.app_users u ON u.id = m.user_id
WHERE m.status = 'APPROVED'
  AND u.user_type = 'BUSINESS_USER'
ON CONFLICT (user_id, brand_id, role_key) DO NOTHING;

-- Update RPC so GENERAL is ALWAYS assigned and locked whenever a BUSINESS_USER is APPROVED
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

  IF p_membership_status = 'APPROVED' THEN
    -- Always assign and lock GENERAL read-only Tracker access
    INSERT INTO public.user_roles (user_id, brand_id, role_key)
    VALUES (p_target_user_id, p_brand_id, 'GENERAL')
    ON CONFLICT (user_id, brand_id, role_key) DO NOTHING;

    IF p_roles IS NOT NULL THEN
      FOREACH v_role IN ARRAY p_roles LOOP
        IF v_role <> 'GENERAL' THEN
          INSERT INTO public.user_roles (user_id, brand_id, role_key)
          VALUES (p_target_user_id, p_brand_id, v_role)
          ON CONFLICT (user_id, brand_id, role_key) DO NOTHING;
        END IF;
      END LOOP;
    END IF;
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
