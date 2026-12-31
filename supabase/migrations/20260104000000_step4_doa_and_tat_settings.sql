-- ============================================================================
-- RevLog 2.0 — Step 4: Live DOA Matrix Engine & Configurable Stage TAT Settings
-- Tables: doa_rules (UUID metadata FKs + ordered approver_sequence),
--         stage_tat_settings (8 stages, threshold & escalation intervals, ETA gate)
-- Loopholes Addressed:
--   LP-05: Exact duplicate tuple prevention + zero-match Brand Owner fallback
--   LP-06: Live DOA sequence storage supporting mid-flight edits
-- RLS:    Brand Admins & Co-Brand Admins full CRUD; internal Business Users SELECT;
--         Super Admins strict SELECT-only; external Transporters zero access.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Live DOA Rules (`doa_rules`)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.doa_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id UUID NOT NULL REFERENCES public.brands(id) ON DELETE CASCADE,
  region_id UUID NOT NULL REFERENCES public.custom_metadata(id) ON DELETE RESTRICT,
  return_type_id UUID NOT NULL REFERENCES public.custom_metadata(id) ON DELETE RESTRICT,
  return_reason_id UUID NOT NULL REFERENCES public.custom_metadata(id) ON DELETE RESTRICT,
  return_sub_reason_id UUID REFERENCES public.custom_metadata(id) ON DELETE RESTRICT,
  purchase_duration_id UUID REFERENCES public.custom_metadata(id) ON DELETE RESTRICT,
  return_value_slab_id UUID NOT NULL REFERENCES public.custom_metadata(id) ON DELETE RESTRICT,
  approver_sequence UUID[] NOT NULL CHECK (cardinality(approver_sequence) >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Fast live DOA lookup index for ticket transitions
CREATE INDEX IF NOT EXISTS idx_doa_rules_lookup
  ON public.doa_rules (
    brand_id,
    region_id,
    return_type_id,
    return_reason_id,
    return_value_slab_id
  );

-- Individual metadata FK indexes for fast 409 delete-protection checks
CREATE INDEX IF NOT EXISTS idx_doa_rules_sub_reason
  ON public.doa_rules (brand_id, return_sub_reason_id)
  WHERE return_sub_reason_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_doa_rules_purchase_duration
  ON public.doa_rules (brand_id, purchase_duration_id)
  WHERE purchase_duration_id IS NOT NULL;

-- Exact duplicate rule prevention across nullable optional dimensions (LP-05)
CREATE UNIQUE INDEX IF NOT EXISTS uq_doa_rules_tuple
  ON public.doa_rules (
    brand_id,
    region_id,
    return_type_id,
    return_reason_id,
    COALESCE(return_sub_reason_id, '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE(purchase_duration_id, '00000000-0000-0000-0000-000000000000'::uuid),
    return_value_slab_id
  );

-- Database integrity trigger validating approver_sequence (no NULLs, no duplicates, valid app_users FKs)
CREATE OR REPLACE FUNCTION public.validate_doa_rule_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_total INT;
  v_distinct INT;
  v_eligible_count INT;
BEGIN
  v_total := COALESCE(cardinality(NEW.approver_sequence), 0);
  IF v_total < 1 THEN
    RAISE EXCEPTION 'approver_sequence must contain at least 1 approver'
      USING ERRCODE = '23514';
  END IF;

  IF array_position(NEW.approver_sequence, NULL) IS NOT NULL THEN
    RAISE EXCEPTION 'approver_sequence cannot contain NULL user IDs'
      USING ERRCODE = '23514';
  END IF;

  SELECT count(DISTINCT u_id)
  INTO v_distinct
  FROM unnest(NEW.approver_sequence) AS u_id;

  IF v_distinct <> v_total THEN
    RAISE EXCEPTION 'approver_sequence cannot contain duplicate user IDs'
      USING ERRCODE = '23514';
  END IF;

  SELECT count(*)
  INTO v_eligible_count
  FROM public.user_brand_memberships m
  JOIN public.app_users u ON u.id = m.user_id
  JOIN public.brands b ON b.id = m.brand_id
  WHERE m.brand_id = NEW.brand_id
    AND m.user_id = ANY(NEW.approver_sequence)
    AND m.status = 'APPROVED'
    AND u.user_type IN ('BRAND_ADMIN', 'BUSINESS_USER')
    AND (
      'APPROVER' = ANY(m.roles)
      OR m.is_brand_admin = true
      OR u.user_type = 'BRAND_ADMIN'
      OR lower(u.email) = lower(b.owner_email)
    );

  IF v_eligible_count <> v_total THEN
    RAISE EXCEPTION 'Every user in approver_sequence must be an approved APPROVER or Brand Admin in this brand'
      USING ERRCODE = '23503';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_doa_rule_integrity ON public.doa_rules;
CREATE TRIGGER trg_validate_doa_rule_integrity
  BEFORE INSERT OR UPDATE ON public.doa_rules
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_doa_rule_integrity();

-- ----------------------------------------------------------------------------
-- 2. Stage TAT & Escalation Settings (`stage_tat_settings`)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.stage_tat_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id UUID NOT NULL REFERENCES public.brands(id) ON DELETE CASCADE,
  stage TEXT NOT NULL CHECK (
    stage IN (
      'APPROVAL',
      'TRANSPORT_ASSIGN',
      'PICKUP_PENDING',
      'IN_TRANSIT',
      'WAREHOUSE_RECEIPT',
      'INSPECTION',
      'CLOSURE_TYPE_PENDING',
      'CLOSURE_SETTLEMENT'
    )
  ),
  threshold_hours INT NOT NULL CHECK (threshold_hours > 0),
  escalation_interval_hours INT NOT NULL CHECK (escalation_interval_hours > 0),
  escalate_after_eta_only BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (brand_id, stage)
);

CREATE INDEX IF NOT EXISTS idx_stage_tat_settings_brand
  ON public.stage_tat_settings (brand_id);

-- ----------------------------------------------------------------------------
-- 3. Grants & Strict Brand-Isolated RLS Policies
-- ----------------------------------------------------------------------------

GRANT SELECT, INSERT, UPDATE, DELETE ON public.doa_rules TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.stage_tat_settings TO authenticated, service_role;

ALTER TABLE public.doa_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stage_tat_settings ENABLE ROW LEVEL SECURITY;

-- 3.1 `doa_rules`:
--     Super Admin & approved internal brand members: SELECT
--     Approved Brand Admins & Co-Brand Admins (`is_brand_admin_for`): INSERT / UPDATE / DELETE
DROP POLICY IF EXISTS doa_rules_select_policy ON public.doa_rules;
CREATE POLICY doa_rules_select_policy ON public.doa_rules
  FOR SELECT
  TO authenticated
  USING (
    public.is_super_admin()
    OR public.is_internal_brand_member(brand_id)
  );

DROP POLICY IF EXISTS doa_rules_insert_policy ON public.doa_rules;
CREATE POLICY doa_rules_insert_policy ON public.doa_rules
  FOR INSERT
  TO authenticated
  WITH CHECK (
    NOT public.is_super_admin()
    AND public.is_brand_admin_for(brand_id)
  );

DROP POLICY IF EXISTS doa_rules_update_policy ON public.doa_rules;
CREATE POLICY doa_rules_update_policy ON public.doa_rules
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

DROP POLICY IF EXISTS doa_rules_delete_policy ON public.doa_rules;
CREATE POLICY doa_rules_delete_policy ON public.doa_rules
  FOR DELETE
  TO authenticated
  USING (
    NOT public.is_super_admin()
    AND public.is_brand_admin_for(brand_id)
  );

-- 3.2 `stage_tat_settings`:
--     Super Admin & approved internal brand members: SELECT
--     Approved Brand Admins & Co-Brand Admins (`is_brand_admin_for`): INSERT / UPDATE / DELETE
DROP POLICY IF EXISTS stage_tat_settings_select_policy ON public.stage_tat_settings;
CREATE POLICY stage_tat_settings_select_policy ON public.stage_tat_settings
  FOR SELECT
  TO authenticated
  USING (
    public.is_super_admin()
    OR public.is_internal_brand_member(brand_id)
  );

DROP POLICY IF EXISTS stage_tat_settings_insert_policy ON public.stage_tat_settings;
CREATE POLICY stage_tat_settings_insert_policy ON public.stage_tat_settings
  FOR INSERT
  TO authenticated
  WITH CHECK (
    NOT public.is_super_admin()
    AND public.is_brand_admin_for(brand_id)
  );

DROP POLICY IF EXISTS stage_tat_settings_update_policy ON public.stage_tat_settings;
CREATE POLICY stage_tat_settings_update_policy ON public.stage_tat_settings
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

DROP POLICY IF EXISTS stage_tat_settings_delete_policy ON public.stage_tat_settings;
CREATE POLICY stage_tat_settings_delete_policy ON public.stage_tat_settings
  FOR DELETE
  TO authenticated
  USING (
    NOT public.is_super_admin()
    AND public.is_brand_admin_for(brand_id)
  );
