-- ============================================================================
-- RevLog 2.0 — Step 4B: Dealers & Transporters Active/Inactive Status
--                       + Atomic Bulk Upsert Status Persistence
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Add `status BOOLEAN NOT NULL DEFAULT true` & Composite Brand+Status Indexes
-- ----------------------------------------------------------------------------

ALTER TABLE public.dealers
  ADD COLUMN IF NOT EXISTS status BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE public.transporters
  ADD COLUMN IF NOT EXISTS status BOOLEAN NOT NULL DEFAULT true;

CREATE INDEX IF NOT EXISTS idx_dealers_brand_status
  ON public.dealers (brand_id, status);

CREATE INDEX IF NOT EXISTS idx_transporters_brand_status
  ON public.transporters (brand_id, status);

-- Note: Existing row-level RLS policies on `public.dealers` and `public.transporters`
-- (`dealers_select_policy` / `dealers_admin_write_*` and `transporters_select_policy` /
-- `transporters_admin_write_*`) govern entire rows via `public.is_brand_admin_for(brand_id)`,
-- `public.has_approved_brand_access(brand_id)`, and `public.is_super_admin()`, so Brand Admins
-- and Co-Brand Admins automatically get full CRUD on `status`, internal Business Users get
-- SELECT, and Super Admins remain strictly SELECT-only.

-- ----------------------------------------------------------------------------
-- 2. Upgrade Atomic All-or-Nothing Bulk Upsert RPCs to Persist `status`
-- ----------------------------------------------------------------------------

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
          status = COALESCE((v_item ->> 'status')::BOOLEAN, status, true),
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
        region_id,
        status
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
        (v_item ->> 'region_id')::UUID,
        COALESCE((v_item ->> 'status')::BOOLEAN, true)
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
          status = COALESCE((v_item ->> 'status')::BOOLEAN, status, true),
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
        requirements,
        status
      )
      VALUES (
        p_brand_id,
        v_code,
        v_name,
        v_email,
        v_phone,
        v_region_ids,
        COALESCE(v_item -> 'requirements', '{}'::JSONB),
        COALESCE((v_item ->> 'status')::BOOLEAN, true)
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
