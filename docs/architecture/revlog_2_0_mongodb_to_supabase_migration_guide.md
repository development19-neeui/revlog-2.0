# RevLog 2.0 — MongoDB to Supabase Migration Guide

This guide outlines the safest, repeatable **3-step JSONB Staging Pattern** for migrating existing MongoDB collections into Supabase (PostgreSQL) without losing nested data or hitting strict schema errors mid-import.

---

## 1. Migration Overview

```text
[ MongoDB Collections ]
        |  (1) mongoexport --jsonArray
        v
[ Local .json Export Files ]
        |  (2) Node.js Batch Script (Service Role Key)
        v
[ Supabase JSONB Staging Tables (mongo_*_raw) ]
        |  (3) SQL Normalization & Validation
        v
[ Final RevLog 2.0 Relational Tables ]
```

**Why JSONB Staging?**
* Zero data loss during import (raw MongoDB documents are preserved untouched).
* Fast rollback and re-runnable SQL transformations if a field mapping changes.
* Lets you handle inconsistent MongoDB types (`"500"` vs `500`, missing fields, `ObjectId`) cleanly in SQL.

---

## 2. Step-by-Step Migration Runbook

### Step 1: Export Collections from MongoDB
Run `mongoexport` for each collection you want to migrate:

```bash
mongoexport --uri="mongodb+srv://<user>:<pass>@<cluster>/<db>" \
  --collection=products \
  --jsonArray \
  --out=./exports/products.json

mongoexport --uri="mongodb+srv://<user>:<pass>@<cluster>/<db>" \
  --collection=dealers \
  --jsonArray \
  --out=./exports/dealers.json
```

**Verification:** Confirm exported object counts match `db.<collection>.countDocuments()` in MongoDB.

---

### Step 2: Create Staging Tables in Supabase
Run this in the **Supabase SQL Editor** for each collection:

```sql
CREATE TABLE IF NOT EXISTS mongo_products_raw (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  data JSONB NOT NULL,
  migrated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS mongo_dealers_raw (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  data JSONB NOT NULL,
  migrated_at TIMESTAMPTZ DEFAULT now()
);
```

---

### Step 3: Run the Node.js Staging Script
1. Install dependencies in your migration folder:
   ```bash
   npm init -y
   npm install @supabase/supabase-js dotenv
   ```
2. Add your Supabase credentials to a `.env` file (use the **Service Role Key** so RLS does not block bulk inserts):
   ```env
   SUPABASE_URL=https://<your-project>.supabase.co
   SUPABASE_SERVICE_ROLE_KEY=<your-service-role-key>
   ```
3. Run the provided script (`migrate_mongo_to_supabase.mjs`):
   ```bash
   node migrate_mongo_to_supabase.mjs ./exports/products.json mongo_products_raw
   ```

---

### Step 4: Normalize from Staging into Final Tables (SQL Samples)

Once all raw documents are verified in staging, map them into your final RevLog 2.0 relational tables. Add a `legacy_mongo_id TEXT UNIQUE` column temporarily to preserve foreign key relationships.

#### Sample A: Master Data (`products`)
```sql
INSERT INTO products (legacy_mongo_id, brand_id, sku, name, category, unit_price, extra_attrs)
SELECT
  data->'_id'->>'$oid' AS legacy_mongo_id,
  (SELECT id FROM brands WHERE name = data->>'brandName' LIMIT 1) AS brand_id,
  COALESCE(data->>'sku', data->>'productCode') AS sku,
  COALESCE(data->>'name', 'Unnamed Product') AS name,
  data->>'category' AS category,
  COALESCE(NULLIF(data->>'price', '')::NUMERIC(12,2), 0) AS unit_price,
  data - ARRAY['_id','brandName','sku','productCode','name','category','price'] AS extra_attrs
FROM mongo_products_raw
ON CONFLICT (legacy_mongo_id) DO NOTHING;
```

#### Sample B: Flattening Nested Arrays (`return_line_items`)
```sql
INSERT INTO return_line_items (
  ticket_id, brand_id, invoice_number, invoice_date,
  product_sku, init_total_qty, init_ok_qty, init_scrap_qty, init_damaged_qty
)
SELECT
  t.id AS ticket_id,
  t.brand_id,
  item->>'invoiceNumber',
  (item->>'invoiceDate')::DATE,
  item->>'sku',
  COALESCE((item->>'totalQty')::INT, 0),
  COALESCE((item->>'okQty')::INT, 0),
  COALESCE((item->>'scrapQty')::INT, 0),
  COALESCE((item->>'damagedQty')::INT, 0)
FROM mongo_returns_raw r
JOIN return_tickets t ON t.legacy_mongo_id = r.data->'_id'->>'$oid',
LATERAL jsonb_array_elements(COALESCE(r.data->'items', '[]'::jsonb)) AS item;
```

---

## 3. Recommended Load Order (Foreign Keys)
1. `brands`
2. `users` & `user_roles`
3. `custom_metadata`
4. `products`, `dealers`, `transporters`
5. `doa_rules`
6. `return_tickets`
7. `return_line_items`, `ticket_stage_history`, `ticket_activity_logs`

---

## 4. Verification & Cleanup Checklist
- [ ] Row counts match between MongoDB, `mongo_*_raw`, and final Supabase tables.
- [ ] Numeric sums match (e.g., total `initial_value`, total `init_total_qty`).
- [ ] Sample tickets display correctly in RevLog Tracker with linked dealers, products, and logs.
- [ ] Drop temporary `mongo_*_raw` staging tables once sign-off is complete.