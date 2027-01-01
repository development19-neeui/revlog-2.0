# RevLog 2.0 — Industrial Technical Architecture & Database Design

**Status:** Finalized for Implementation  
**Stack:** Angular 22 (Standalone + PWA + Vitest) • NestJS (TypeScript + Jest) • Supabase (PostgreSQL, JSONB, Auth, Storage, Realtime, `pg_cron`)  
**CI/CD & Hosting:** GitHub Actions • Vercel (Frontend & API) • Supabase Cloud  
**IDE & Workflow:** Google Antigravity IDE (AI Pro)  
**Source of Truth:** `@docs/brd/RevLog 2.0 - Business Requirements Document (BRD).md` (Read-Only)

---

## 1. High-Level System Architecture

RevLog 2.0 uses a **single-repository modular monolith** with two lazy-loaded frontend surfaces (`/admin/*` for Desktop Admin Console and `/tracker/*` for iPad-first PWA), one NestJS REST API, and one Supabase PostgreSQL backend.

```text
[ iPad / Mobile PWA: /tracker/* ]      [ Desktop Web: /admin/* ]
               \                                /
      [ Vercel Project 1: Angular 22 Standalone + PWA (apps/web) ]
                               |
                               | HTTPS (Authorization: Bearer <Supabase JWT>)
                               v
      [ Vercel Project 2: NestJS REST API (apps/api) ]
        ├── SupabaseAuthGuard (Validates JWT & attaches user context)
        ├── TenantGuard (Resolves server-verified brand_id; forwards JWT for RLS)
        ├── RolesGuard (Multi-role RBAC & Transporter isolation)
        └── Feature Modules (Onboarding, Master Data, DOA, Returns, Transporter, TAT, Notify)
                               |
               +---------------+---------------+
               |                               |
               v                               v
     [ Supabase Cloud ]                [ External Services ]
      ├── PostgreSQL (Relational+JSONB) └── Resend (Transactional Email API)
      ├── Row Level Security (RLS)
      ├── Supabase Auth (Google OAuth)
      ├── Supabase Storage (<=5MB/file)
      ├── Supabase Realtime (In-app Bell)
      └── pg_cron (12h TAT Escalation)
```

---

## 2. Database Design Strategy: Relational vs. JSONB

| Storage Type | When to Use in RevLog 2.0 | Target Tables / Columns |
| :--- | :--- | :--- |
| **Relational Tables & Columns** | Foreign keys, multi-tenant `brand_id` isolation, indexed search/filtering, TAT aggregations, strict `CHECK` constraints, and downstream **RevLog Insights** reporting. | `brands`, `app_users`, `user_brand_memberships`, `user_roles`, `products`, `dealers`, `transporters`, `doa_rules`, `return_tickets`, `return_line_items`, `transport_records`, `warehouse_receipts`, `closure_records`, `ticket_stage_history`. |
| **`JSONB` Columns** | Brand-specific dynamic attributes, point-in-time audit diffs, flexible vendor requirements, and notification deep-link payloads read as a single unit. | `brands.company_details`, `products.extra_attrs`, `transporters.requirements`, `custom_metadata.meta`, `ticket_activity_logs.payload`, `notifications.metadata`. |

---

## 3. Industrial PostgreSQL Schema (Supabase Migrations)

All schema changes **must** be versioned in `supabase/migrations/*.sql` via the Supabase CLI—never edited manually in the production SQL Editor.

### 3.1 Multi-Tenancy, Migration-Safe Users & Multi-Brand Support
```sql
CREATE TABLE brands (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  brand_code VARCHAR(3) NOT NULL CHECK (brand_code ~ '^[A-Z0-9]{3}$'),
  location TEXT,
  warehouse_address TEXT,
  logo_url TEXT,
  company_details JSONB NOT NULL DEFAULT '{}'::jsonb,
  owner_email TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'ON_HOLD')) DEFAULT 'PENDING',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Migration-safe user table: auth_user_id is nullable until first Google Sign-In
-- email and non-empty phone are globally UNIQUE
CREATE TABLE app_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id UUID UNIQUE, -- Linked via trigger to auth.users(id) on first Google OAuth login
  legacy_mongo_id TEXT UNIQUE,
  email TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  phone TEXT, -- Partial unique index on btrim(phone) WHERE phone IS NOT NULL AND btrim(phone) <> ''
  user_type TEXT NOT NULL CHECK (user_type IN ('SUPER_ADMIN', 'BRAND_ADMIN', 'BUSINESS_USER', 'TRANSPORTER')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Consolidates brand membership, multi-role RBAC (`roles TEXT[]` + GIN), Co-Brand Admin (`is_brand_admin`),
-- and employee profile metadata (`code`, `region_id`, `department`, `function`, `designation`).
-- `user_roles` table is retired in Step 3B.
CREATE TABLE user_brand_memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')) DEFAULT 'PENDING',
  roles TEXT[] NOT NULL DEFAULT ARRAY['GENERAL']::TEXT[] CHECK (
    roles <@ ARRAY[
      'GENERAL', 'INITIATOR', 'APPROVER', 'WAREHOUSE_INCHARGE',
      'INSPECTION_INCHARGE', 'CLOSURE_CNAF', 'CLOSURE_FOC', 'CLOSURE_WARRANTY'
    ]::TEXT[]
  ),
  is_brand_admin BOOLEAN NOT NULL DEFAULT false,
  code TEXT, -- Brand-scoped unique index (USR-XXXX)
  region_id UUID REFERENCES custom_metadata(id) ON DELETE RESTRICT,
  department TEXT,
  function TEXT,
  designation TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, brand_id)
);
```

### 3.2 Master Data, Custom Metadata (UUID Integrity) & Live DOA
```sql
CREATE TABLE metadata_group_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  meta_key TEXT NOT NULL CHECK (meta_key IN (
    'REGION', 'RETURN_TYPE', 'RETURN_REASON', 'RETURN_SUB_REASON',
    'PRODUCT_TYPE', 'PRODUCT_GROUP', 'PRODUCT_CATEGORY',
    'PURCHASE_DURATION', 'RETURN_VALUE'
  )),
  alias_label TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (brand_id, meta_key)
);

CREATE TABLE custom_metadata (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  meta_key TEXT NOT NULL CHECK (meta_key IN (
    'REGION', 'RETURN_TYPE', 'RETURN_REASON', 'RETURN_SUB_REASON',
    'PRODUCT_TYPE', 'PRODUCT_GROUP', 'PRODUCT_CATEGORY',
    'PURCHASE_DURATION', 'RETURN_VALUE'
  )),
  meta_value TEXT NOT NULL,
  description TEXT,
  normalized_value TEXT GENERATED ALWAYS AS (
    regexp_replace(lower(btrim(meta_value)), '[^a-z0-9]+', '', 'g')
  ) STORED,
  parent_id UUID REFERENCES custom_metadata(id) ON DELETE RESTRICT,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb, -- Stores { min_value, max_value } for RETURN_VALUE & optional { short_code } (2-char uppercase alphanumeric) for RETURN_TYPE
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Canonical unique index: (brand_id, meta_key, COALESCE(parent_id, nil_uuid), normalized_value)

-- Step 3B (LP-08): Includes `code` (renamed from sku), `description`, `price >= 0`, and `status`
CREATE TABLE products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_mongo_id TEXT UNIQUE,
  brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  code TEXT NOT NULL, -- Case-insensitive unique per brand (brand_id, lower(code))
  name TEXT NOT NULL,
  description TEXT,
  price NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (price >= 0),
  status BOOLEAN NOT NULL DEFAULT true,
  product_type_id UUID REFERENCES custom_metadata(id) ON DELETE RESTRICT,
  product_group_id UUID REFERENCES custom_metadata(id) ON DELETE RESTRICT,
  product_category_id UUID REFERENCES custom_metadata(id) ON DELETE RESTRICT,
  extra_attrs JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE dealers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_mongo_id TEXT UNIQUE,
  brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  code TEXT NOT NULL, -- Brand-scoped unique (brand_id, lower(code))
  name TEXT NOT NULL,
  company_name TEXT,
  business_type TEXT,
  customer_type TEXT,
  email TEXT, -- Brand-scoped unique (brand_id, lower(email))
  phone TEXT, -- Brand-scoped unique (brand_id, btrim(phone))
  address TEXT NOT NULL,
  region_id UUID NOT NULL REFERENCES custom_metadata(id) ON DELETE RESTRICT,
  status BOOLEAN NOT NULL DEFAULT true -- Step 4B: false hides dealer from new Step 5 returns while preserving historical tickets
);

CREATE TABLE transporters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_mongo_id TEXT UNIQUE,
  brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  code TEXT NOT NULL, -- Brand-scoped unique (brand_id, lower(code))
  name TEXT NOT NULL,
  region_ids UUID[] NOT NULL DEFAULT '{}', -- GIN indexed UUIDs referencing custom_metadata(id)
  email TEXT NOT NULL, -- Brand-scoped unique (brand_id, lower(email)); shared across brands allowed
  phone TEXT, -- Brand-scoped unique (brand_id, btrim(phone))
  requirements JSONB NOT NULL DEFAULT '{}'::jsonb,
  status BOOLEAN NOT NULL DEFAULT true -- Step 4B: false excludes transporter from new Step 7 assignments while allowing in-flight pickup completion
);

CREATE TABLE doa_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  region_id UUID NOT NULL REFERENCES custom_metadata(id) ON DELETE RESTRICT,
  return_type_id UUID NOT NULL REFERENCES custom_metadata(id) ON DELETE RESTRICT,
  return_reason_id UUID NOT NULL REFERENCES custom_metadata(id) ON DELETE RESTRICT,
  return_sub_reason_id UUID REFERENCES custom_metadata(id) ON DELETE RESTRICT, -- NULL = Any / No Sub-Reason
  purchase_duration_id UUID REFERENCES custom_metadata(id) ON DELETE RESTRICT, -- NULL = Any
  return_value_slab_id UUID NOT NULL REFERENCES custom_metadata(id) ON DELETE RESTRICT, -- Active RETURN_VALUE slab
  approver_sequence UUID[] NOT NULL CHECK (cardinality(approver_sequence) >= 1), -- Ordered app_users.id array (1..n)
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Unique index uq_doa_rules_tuple on (brand_id, region_id, return_type_id, return_reason_id, COALESCE(return_sub_reason_id, nil_uuid), COALESCE(purchase_duration_id, nil_uuid), return_value_slab_id)

CREATE TABLE stage_tat_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  stage TEXT NOT NULL CHECK (stage IN (
    'APPROVAL', 'TRANSPORT_ASSIGN', 'PICKUP_PENDING', 'IN_TRANSIT',
    'WAREHOUSE_RECEIPT', 'INSPECTION', 'CLOSURE_TYPE_PENDING', 'CLOSURE_SETTLEMENT'
  )),
  threshold_hours INT NOT NULL CHECK (threshold_hours > 0),
  escalation_interval_hours INT NOT NULL CHECK (escalation_interval_hours > 0),
  escalate_after_eta_only BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (brand_id, stage)
);
-- Step 4A APIs:
--   * `PATCH /api/v1/admin/tat-settings/:stage`: single-stage upsert returning `{ success: true, data: StageTatSettingDto }`
--   * DOA Clone Rule UI: pre-fills Create modal from source rule with duplicate-tuple save lock until >= 1 matching parameter changes
```

### 3.3 Return Lifecycle, Excess-Safe Line Items, TAT & Audit Logs
```sql
-- Atomic daily IST per-brand return_code counter: {BRAND_3}-{RETURN_TYPE_2}-{YYYYMMDD}-{COUNTER}
CREATE TABLE return_code_counters (
  brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  counter_date DATE NOT NULL,
  last_seq INT NOT NULL DEFAULT 0,
  PRIMARY KEY (brand_id, counter_date)
);
-- Function next_return_code(p_brand_id UUID, p_return_type_code TEXT) increments last_seq
-- for (now() AT TIME ZONE 'Asia/Kolkata')::date and zero-pads to GREATEST(3, length(seq::text)).

CREATE TABLE return_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_mongo_id TEXT UNIQUE,
  brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  return_code TEXT NOT NULL,
  dealer_id UUID NOT NULL REFERENCES dealers(id) ON DELETE RESTRICT,
  region_id UUID NOT NULL REFERENCES custom_metadata(id) ON DELETE RESTRICT,
  return_type_id UUID NOT NULL REFERENCES custom_metadata(id) ON DELETE RESTRICT,
  return_reason_id UUID NOT NULL REFERENCES custom_metadata(id) ON DELETE RESTRICT,
  return_sub_reason_id UUID REFERENCES custom_metadata(id) ON DELETE RESTRICT,
  purchase_duration_id UUID REFERENCES custom_metadata(id) ON DELETE RESTRICT,
  return_value_slab_id UUID REFERENCES custom_metadata(id) ON DELETE RESTRICT,
  description TEXT,
  calculated_value NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (calculated_value >= 0),
  initial_value NUMERIC(12,2) NOT NULL CHECK (initial_value >= 0),
  final_closed_value NUMERIC(12,2) CHECK (final_closed_value IS NULL OR final_closed_value >= 0),
  value_variance NUMERIC(12,2) GENERATED ALWAYS AS (
    CASE WHEN final_closed_value IS NULL THEN NULL ELSE final_closed_value - initial_value END
  ) STORED,
  is_direct_to_warehouse BOOLEAN NOT NULL DEFAULT false,
  is_incomplete_return BOOLEAN NOT NULL DEFAULT false,
  current_stage TEXT NOT NULL CHECK (current_stage IN (
    'APPROVAL', 'TRANSPORT_ASSIGN', 'PICKUP_PENDING', 'IN_TRANSIT',
    'WAREHOUSE_RECEIPT', 'INSPECTION', 'CLOSURE_TYPE_PENDING', 'CLOSURE_SETTLEMENT',
    'CLOSED', 'REJECTED', 'CANCELLED'
  )),
  assigned_user_id UUID REFERENCES app_users(id) ON DELETE RESTRICT,
  assigned_transporter_id UUID REFERENCES transporters(id) ON DELETE RESTRICT,
  created_by UUID NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_at TIMESTAMPTZ,
  UNIQUE (brand_id, return_code)
);
-- Composite indexes:
--   (brand_id, current_stage, last_activity_at DESC)
--   (brand_id, assigned_user_id, current_stage)
--   (brand_id, dealer_id)
-- High-scale Tracker lookup APIs & indexes (100K+ rows safe):
--   * `GET /api/v1/tracker/create-options`: metadata-only (`groupAliases`, `returnTypes`, `returnReasons`, `returnSubReasons`, `purchaseDurations`, `returnValueSlabs`).
--   * `GET /api/v1/tracker/dealers/search?q=&limit=10`: initial 10 active dealers + 800ms debounced `pg_trgm` search.
--   * `GET /api/v1/tracker/products/search?q=&limit=5`: on-demand 800ms debounced `pg_trgm` search returning top 5 active products.
--   * `POST /api/v1/tracker/returns/bulk-items/validate`: batched `lookup_brand_products_by_codes` against `uq_products_brand_code` (zero full-catalog memory loads).

CREATE TABLE return_line_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES return_tickets(id) ON DELETE CASCADE,
  brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  product_code TEXT NOT NULL, -- Snapshot of products.code
  product_name TEXT NOT NULL, -- Snapshot of products.name
  unit_price_snapshot NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (unit_price_snapshot >= 0),
  invoice_number TEXT, -- Mandatory when is_excess_item = false; nullable only for Step 8 excess items
  invoice_date DATE,   -- Mandatory when is_excess_item = false; nullable only for Step 8 excess items
  is_excess_item BOOLEAN NOT NULL DEFAULT false,
  init_total_qty INT NOT NULL DEFAULT 0 CHECK (init_total_qty >= 0),
  init_ok_qty INT NOT NULL DEFAULT 0 CHECK (init_ok_qty >= 0),
  init_scrap_qty INT NOT NULL DEFAULT 0 CHECK (init_scrap_qty >= 0),
  init_damaged_qty INT NOT NULL DEFAULT 0 CHECK (init_damaged_qty >= 0),
  insp_total_qty INT CHECK (insp_total_qty IS NULL OR insp_total_qty >= 0),
  insp_ok_qty INT CHECK (insp_ok_qty IS NULL OR insp_ok_qty >= 0),
  insp_scrap_qty INT CHECK (insp_scrap_qty IS NULL OR insp_scrap_qty >= 0),
  insp_damaged_qty INT CHECK (insp_damaged_qty IS NULL OR insp_damaged_qty >= 0),
  CONSTRAINT chk_init_qty CHECK (init_ok_qty + init_scrap_qty + init_damaged_qty = init_total_qty),
  CONSTRAINT chk_init_invoice_required CHECK (
    is_excess_item = true
    OR (
      init_total_qty > 0
      AND invoice_number IS NOT NULL
      AND btrim(invoice_number) <> ''
      AND invoice_date IS NOT NULL
    )
  ),
  CONSTRAINT chk_insp_qty CHECK (
    insp_total_qty IS NULL OR (insp_ok_qty + insp_scrap_qty + insp_damaged_qty = insp_total_qty)
  )
);

CREATE TABLE ticket_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES return_tickets(id) ON DELETE CASCADE,
  brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  stage TEXT NOT NULL,
  file_name TEXT NOT NULL,
  file_type TEXT NOT NULL,
  file_size_bytes INT NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 5242880),
  storage_path TEXT NOT NULL,
  uploaded_by UUID NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE ticket_stage_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES return_tickets(id) ON DELETE CASCADE,
  brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  stage TEXT NOT NULL,
  assigned_to_user_id UUID REFERENCES app_users(id) ON DELETE RESTRICT,
  acted_by_user_id UUID REFERENCES app_users(id) ON DELETE RESTRICT,
  action TEXT NOT NULL,
  remarks TEXT,
  entered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);

CREATE TABLE ticket_activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES return_tickets(id) ON DELETE CASCADE,
  brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  actor_user_id UUID REFERENCES app_users(id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL, -- CREATED, VALUE_OVERRIDDEN, DIRECT_TO_WAREHOUSE_BYPASS, ATTACHMENT_ADDED, COMMENT, APPROVE, REJECT, REASSIGN, STAGE_CHANGE, OVERRIDE
  message TEXT NOT NULL,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### 3.4 Mandatory Indexes & Isolated Views
* **Indexes:** Create composite indexes on `(brand_id, current_stage)`, `(brand_id, last_activity_at)`, `(ticket_id, created_at)` for `ticket_activity_logs`, and `(brand_id, region, return_type, return_reason)` for `doa_rules`.
* **Transporter Isolation View (`v_transporter_tickets`):** Expose only `id`, `return_code`, `dealer_name`, `dealer_address`, `warehouse_address`, `current_stage`, pickup/docket fields, and product SKU + quantities. **Never** include `initial_value`, `return_reason`, or internal comments.
* **RevLog Insights Read-Only Views:** Create `v_insights_ticket_summary` and `v_insights_stage_tat` so the separate Insights module queries clean, indexed views without locking operational tables.

---

## 4. Security, RLS & Isolation Architecture

1. **JWT Forwarding (No `service_role` in User Routes):** NestJS must create a request-scoped Supabase client using the caller's `Authorization: Bearer <JWT>` so PostgreSQL **Row Level Security (RLS)** is enforced at the database layer. Reserve `SUPABASE_SERVICE_ROLE_KEY` strictly for `pg_cron` escalation endpoints and migration scripts.
2. **Strict Brand Isolation:** Every RLS policy checks `brand_id IN (SELECT brand_id FROM user_brand_memberships WHERE user_id = current_app_user_id() AND status = 'APPROVED')`.
3. **Super Admin Boundary:** Frozen emails stored in `SUPER_ADMIN_EMAILS`. Super Admin routes only read/update `brands` onboarding status.
4. **Storage Enforcement:** Signed URLs generated by NestJS only after validating `fileSize <= 5 MB` and `stageAttachmentCount < 5`. Path: `{brand_id}/{ticket_id}/{stage}/{uuid}-{filename}`.

---

## 5. CI/CD (GitHub Actions) & Vercel Deployment

### 5.1 Vercel Monorepo Setup (Two Vercel Projects, One GitHub Repo)
| Vercel Project | Root Directory | Build Command | Output / Entry |
| :--- | :--- | :--- | :--- |
| **`revlog-web`** (Angular PWA) | `apps/web` | `npm run build -- --configuration=production` | `dist/web/browser` (with `vercel.json` SPA rewrite to `index.html`) |
| **`revlog-api`** (NestJS API) | `apps/api` | `npm run build` | `api/index.ts` Serverless Express adapter (`vercel.json` routes `/(.*)` -> `api/index.ts`) |

* **Subdomain Routing (Optional):** Map `admin.revlog.<domain>` and `tracker.revlog.<domain>` to `revlog-web`, or use path-based `/admin` and `/tracker` on one domain. Set PWA `manifest.webmanifest` `"start_url": "/tracker"` so iPads always launch directly into Tracker.

### 5.2 GitHub Actions CI/CD Pipeline (`.github/workflows/ci-cd.yml`)
* **On Pull Request (`main`, `develop`):**
  1. `npm ci` (cached)
  2. Lint (`npm run lint` across `apps/web`, `apps/api`, `packages/shared-types`)
  3. Typecheck (`tsc --noEmit`)
  4. Unit Tests (`npm run test:ci` — Jest for NestJS + Vitest for Angular 22)
  5. Production Build check (`apps/web` & `apps/api`)
  6. Vercel automatically creates Preview Deployments for PR review.
* **On Merge to `main` (Production):**
  1. Run full CI checks.
  2. Push versioned database migrations via Supabase CLI (`supabase db push`).
  3. Deploy `revlog-api` and `revlog-web` to Vercel Production (via Vercel GitHub integration or `vercel deploy --prod`).