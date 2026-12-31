-- ============================================================================
-- RevLog 2.0 — Step 5A: High-Scale On-Demand Dealer & Product Search Indexes
--                       + Batched Case-Insensitive Product Code Lookup RPC
-- Purpose: Ensures sub-10ms live `ILIKE` search and O(k log N) bulk Excel
--          validation when `dealers` and `products` grow to 100,000+ rows.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ----------------------------------------------------------------------------
-- 1. Partial B-Tree & GIN Trigram Indexes on Active Dealers (`status = true`)
-- ----------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_dealers_brand_active_name
  ON public.dealers (brand_id, name)
  WHERE status = true;

CREATE INDEX IF NOT EXISTS idx_dealers_active_code_trgm
  ON public.dealers USING GIN (code gin_trgm_ops)
  WHERE status = true;

CREATE INDEX IF NOT EXISTS idx_dealers_active_name_trgm
  ON public.dealers USING GIN (name gin_trgm_ops)
  WHERE status = true;

CREATE INDEX IF NOT EXISTS idx_dealers_active_company_trgm
  ON public.dealers USING GIN (company_name gin_trgm_ops)
  WHERE status = true AND company_name IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_dealers_active_address_trgm
  ON public.dealers USING GIN (address gin_trgm_ops)
  WHERE status = true;

-- ----------------------------------------------------------------------------
-- 2. Partial B-Tree & GIN Trigram Indexes on Active Products (`status = true`)
-- ----------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_products_brand_active_code
  ON public.products (brand_id, code)
  WHERE status = true;

CREATE INDEX IF NOT EXISTS idx_products_active_code_trgm
  ON public.products USING GIN (code gin_trgm_ops)
  WHERE status = true;

CREATE INDEX IF NOT EXISTS idx_products_active_name_trgm
  ON public.products USING GIN (name gin_trgm_ops)
  WHERE status = true;

-- ----------------------------------------------------------------------------
-- 3. Batched Case-Insensitive Product Code Lookup RPC (`SECURITY INVOKER`)
--    Uses `uq_products_brand_code` (`brand_id, lower(code)`) while preserving
--    caller JWT RLS (`products_select_policy`).
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.lookup_brand_products_by_codes(
  p_brand_id UUID,
  p_lower_codes TEXT[]
)
RETURNS TABLE (
  id UUID,
  code TEXT,
  name TEXT,
  price NUMERIC(12,2),
  status BOOLEAN
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT p.id, p.code, p.name, p.price, p.status
  FROM public.products p
  WHERE p.brand_id = p_brand_id
    AND lower(p.code) = ANY(p_lower_codes);
$$;

GRANT EXECUTE ON FUNCTION public.lookup_brand_products_by_codes(UUID, TEXT[]) TO authenticated;
