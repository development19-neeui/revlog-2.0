# RevLog 2.0 — Project Context & Orchestration (`GEMINI.md`)

You are building **RevLog 2.0**, an enterprise Reverse Logistics Suite (Desktop Admin Console + iPad-first Tracker PWA) using **Angular 22 (standalone + PWA + Vitest)**, **NestJS (TypeScript + Jest)**, and **Supabase Cloud (PostgreSQL + JSONB + RLS + Auth + Storage + Realtime + `pg_cron`)**, with **Resend** for email and **Vercel + GitHub Actions** for CI/CD.

## Source-of-Truth Documents
Always consult these files before designing or modifying code:
* **Client BRD (Read-Only):** `@docs/brd/RevLog 2.0 - Business Requirements Document (BRD).md`
* **Technical Architecture & DB Design:** `@docs/architecture/technical_architecture_and_db.md`
* **Code & Engineering Standards:** `@docs/standards/engineering_and_code_standards.md`
* **Loopholes & Fix Register:** `@docs/architecture/loopholes_and_fixes_register.md`
* **10-Step Execution Playbook:** `@docs/playbook/RevLog_2.0_10_Step_Playbook.md`
* **Locked DDL Addendum:** `@docs/playbook/RevLog_2.0_Locked_DDL_Addendum.sql`
* **Visual Design System (Stitch Reference):** `@docs/design/DESIGN_SYSTEM.md`

> **Note:** Legacy MongoDB migration is deferred out of this 10-step build. Do not reference or build MongoDB migration scripts now; retain nullable `legacy_mongo_id` columns and `app_users.auth_user_id` strictly for future compatibility.

## Core Architecture & Locked Business Decisions
1. **Single Monorepo:** `apps/web` (Angular 22 Standalone PWA + Tailwind CSS + Vitest -> Vercel `revlog-web`, path-routed `/admin` & `/tracker`), `apps/api` (NestJS Serverless API + Jest + Zod -> Vercel `revlog-api`), `packages/shared-types`, and `supabase/migrations`.
2. **Strict Multi-Tenancy & RLS:** Never use `SUPABASE_SERVICE_ROLE_KEY` in user-facing NestJS routes (LP-01). Always forward the caller's Supabase JWT (`Authorization: Bearer <JWT>`) so PostgreSQL RLS enforces `brand_id` isolation. Reserve `service_role` strictly for `pg_cron` internal escalation endpoints.
3. **Strict Google Sign-In Only:** All user types (`SUPER_ADMIN`, `BRAND_ADMIN`, `BUSINESS_USER`, `TRANSPORTER`) authenticate exclusively via Google OAuth—no username/password or email OTP fallback (LP-04).
4. **Super Admin Governance & Read-Only Brand Inspection:** Super Admin emails are maintained in a dynamic DB-backed `super_admin_allowlist` (seeded from `SUPER_ADMIN_EMAILS`). Super Admins can Approve, Reject, or place Brands `ON_HOLD` at any time, manage the Super Admin allowlist, and switch into any Brand in strict **Read-Only** mode (all operational writes `POST`/`PUT`/`PATCH`/`DELETE` blocked with `403 Forbidden`).
5. **User & Transporter Brand/Region Binding, Co-Brand Admins & Default `GENERAL` Role:**
   * `BRAND_ADMIN` and `BUSINESS_USER` remain strictly **1-brand-1-user** (`app_users.email` and non-null `phone` globally unique; no Brand Switcher).
   * `user_roles` is consolidated into `user_brand_memberships` (`roles TEXT[]`, `is_brand_admin BOOLEAN`, `code`, `region_id`, `department`, `function`, `designation`). Brand Admins can grant/revoke `is_brand_admin` to approved Business Users (giving full Co-Brand Admin powers for their single brand), while the original Brand Owner (`brands.owner_email`) is protected from demotion.
   * Hardcoded Business User roles include `GENERAL` (Read-Only access to RevLog Tracker), which is assigned and locked by default on every approved internal user; additional stage roles (`INITIATOR`, `APPROVER`, `WAREHOUSE_INCHARGE`, `INSPECTION_INCHARGE`, `CLOSURE_CNAF`, `CLOSURE_FOC`, `CLOSURE_WARRANTY`) grant stage write permissions.
   * External `TRANSPORTER` users can belong to **multiple brands**, serve **multiple regions** (`region_ids UUID[]` referencing `custom_metadata.id`), and view a unified pickup queue across their brands exclusively via `v_transporter_tickets` (`/api/v1/tracker/transporter/*`) with zero internal fields exposed (LP-02, LP-03).
   * If a Dealer's region has zero mapped Transporters, block assignment and prompt the admin to add that region to a Transporter in Admin Console first (LP-10).
6. **Product Pricing (LP-08), Custom Return Codes, Invoice Governance & UUID Metadata Referential Integrity:**
   * `brands.brand_code VARCHAR(3)` (`^[A-Z0-9]{3}$`) and optional `custom_metadata.meta.short_code` (`2` uppercase alphanumeric chars on `RETURN_TYPE`) power atomic daily IST return codes via `next_return_code(brand_id, return_type_code)` in the format `{BRAND_3}-{RETURN_TYPE_2}-{YYYYMMDD}-{COUNTER}` (e.g., `SPT-SC-20261231-001`, resetting daily in IST per brand, 3-digit zero-padded auto-expanding to 4+ digits).
   * `products` includes `code` (formerly `sku`), `description`, `price` (`NUMERIC(12,2) >= 0`), and `status` (`BOOLEAN`). In Step 5 Return Creation, compute `return_tickets.calculated_value = SUM(product.price * qty)` and pre-fill `initial_value` as an editable reference before submission, while freezing `return_line_items.unit_price_snapshot`, `product_code`, and `product_name` (LP-08).
   * `invoice_number` and `invoice_date` are strictly **mandatory** for all initiated line items (`is_excess_item = false`, enforced at DTO, service, and DB `CHECK` levels) and nullable at the DB level solely for future Step 8 warehouse excess items (`is_excess_item = true`, LP-07).
   * `dealers` and `transporters` both include `status BOOLEAN NOT NULL DEFAULT true`: inactive Dealers (`status = false`) are hidden from new Return Creation dropdowns in Step 5 while preserving all historical return tickets; inactive Transporters (`status = false`) are excluded from new regional assignments in Step 7 while still able to complete any already-assigned in-flight pickups.
   * Products, Dealers, and Transporters all support downloadable blank Templates and populated Bulk Dumps (`ID` + `Code` fallback + `Status` dropdown) using strict **all-or-nothing** atomic validation (reject entire file if any row has an error).
   * `custom_metadata` supports **9 brand-scoped keys** (with customizable group display aliases in `metadata_group_settings`): `REGION`, `RETURN_TYPE`, `RETURN_REASON`, `RETURN_SUB_REASON`, `PRODUCT_TYPE`, `PRODUCT_GROUP`, `PRODUCT_CATEGORY`, `PURCHASE_DURATION`, and `RETURN_VALUE` (storing non-overlapping `min_value` / `max_value` in `meta` JSONB).
   * All metadata links across `user_brand_memberships`, `products`, `dealers`, `transporters`, `doa_rules`, and `return_tickets` **MUST** reference `custom_metadata.id` UUIDs (`ON DELETE RESTRICT`) with strict `409 Conflict` delete protection whenever linked records exist.
7. **Workflow, DOA & Configurable TAT:**
   * Approver Rejection (Stage 2) and Closure Rejection (Stage 6) are terminal (`REJECTED`); any mutation on `CLOSED` or `REJECTED` tickets must return `409 Conflict`.
   * Return Sub-reason is optional (`NULL` matches reasons without sub-reasons in live DOA rules).
   * Brand Admins configure per-stage TAT thresholds and escalation repeat intervals in `stage_tat_settings`. For `IN_TRANSIT`, escalate **only** after `transport_records.estimated_delivery_date` passes (LP-11).
8. **UI, Theme, Stitch Visual Reference & iPad PWA Guardrails:** All Angular UI work must visually reference `@docs/design/DESIGN_SYSTEM.md` and the connected Stitch MCP project (`RevLog 2.0`) for palette, typography, spacing, border radii, and responsive layouts while **strictly obeying RevLog 2.0's locked functional spec** whenever a Stitch mockup differs. No hardcoded hex colors—use CSS variables from `apps/web/src/styles/theme.css` supporting Light and Dark modes (`data-theme="dark"`). Minimum `44px` (`var(--touch-target-min)`) touch targets on `/tracker/*` for iPad usability, `manifest.webmanifest` `start_url: "/tracker"`, and iOS Safari "Add to Home Screen" banner (LP-12).
9. **Migration-Safe Users:** All foreign keys reference `public.app_users(id)`, never `auth.users(id)` directly, with Postgres trigger auto-linking `app_users.auth_user_id` by email on first Google Sign-In (LP-13).

## 10-Step Vertical Delivery Roadmap
Build strictly one step at a time, closing the mapped loopholes in `@docs/architecture/loopholes_and_fixes_register.md` and passing all lint, typecheck, and test gates before moving on:
* **Step 1:** Monorepo scaffold, `theme.css` (Light/Dark), PWA shell, Google Sign-In, `app_users` + `super_admin_allowlist` + RLS, guards. *(Fixes: LP-01, LP-03, LP-04, LP-12, LP-13)*
* **Step 2:** Brand self-onboarding, Super Admin Approve/Reject/Hold + Allowlist + Read-Only Brand Switcher, Business User onboarding & multi-role approval.
* **Step 2A:** Stitch MCP Design System extraction (`@docs/design/DESIGN_SYSTEM.md`), orchestration sync, `theme.css` + shared UI primitives alignment, and Step 1–2 visual polish (zero functional changes).
* **Step 3:** Hierarchical Metadata CRUD, Products CRUD + Excel bulk upsert (no pricing), Dealers CRUD (auto-code + address), Multi-Region Transporters CRUD. *(Fixes: LP-08 schema)*
* **Step 3A:** Metadata architecture upgrade (9 groups, group aliases, descriptions, canonical duplicate blocking, `RETURN_VALUE` slabs, `409` delete protection), UUID referential integrity across Master Data, `exceljs` dropdown templates, and locked default `GENERAL` read-only Business User role.
* **Step 3B:** Master Data schema upgrade (`products.code`/`price`/`description`/`status`, unique brand `code`/`email`/`phone` on Dealers & Transporters), `user_roles` consolidation into `user_brand_memberships` (`roles TEXT[]`, Co-Brand Admin `is_brand_admin` with Brand Owner lock, `code`/`region_id`/`department`/`function`/`designation`), and atomic all-or-nothing Bulk Upload & Bulk Dump across Products, Dealers, and Transporters.
* **Step 4:** Live DOA Matrix CRUD (slab-overlap prevention, optional sub-reason) + `DoaService` sequential evaluator & unit tests + Stage TAT & Escalation Settings. *(Fixes: LP-05, LP-06)*
* **Step 4A:** DOA Matrix & Stage TAT UX refinements: global macOS/iPadOS Safari custom `<select>` styling (`color-scheme`, `appearance: none`, SVG chevron), reusable right-side `<app-filter-drawer>` + list-header CTA retrofit across Admin lists, DOA full-parameter filter drawer, searchable approver combobox, DOA Clone Rule (duplicate-parameter save lock), and `PATCH /api/v1/admin/tat-settings/:stage` single-stage inline row Save.
* **Step 4B:** Admin UI uniformity, `dealers.status` & `transporters.status` Active/Inactive toggles + Excel dropdowns, Products multi-criteria `<app-filter-drawer>`, Users tabular directory + unified Manage User modal, Metadata left vertical grouped sidebar + Add/Edit modal, and standardized `<app-skeleton>` gradient shimmer loading across all screens.
* **Step 5:** iPad-first Return Creation Wizard (`/tracker/create`), atomic `{BRAND_3}-{RETURN_TYPE_2}-{YYYYMMDD}-{COUNTER}` daily IST `return_code`, mandatory initiated `invoice_number`/`invoice_date`, `calculated_value` + editable `initial_value` + `unit_price_snapshot`, atomic Excel bulk item validation, `browser-image-compression` + signed Storage uploads (`revlog-attachments`, <=5MB, max 5/stage), and Direct-to-Warehouse bypass (`CLOSURE_TYPE_PENDING`). *(Fixes: LP-07, LP-08, LP-09)*
* **Step 6:** Minimal Operational Dashboard (KPI counts, search, Date/Value/Stage/In-charge/TAT filters), Ticket Detail & Activity Log timeline.
* **Step 7:** Sequential Live DOA Approval (Approve/Reject/Re-assign), zero-region Transporter guard, isolated multi-brand Transporter pickup & docket portal (`v_transporter_tickets`). *(Fixes: LP-02, LP-10)*
* **Step 8:** Box-level Warehouse Receipt, item-level Inspection + Excess Products, Two-Step Closure (CNAF/FOC/Warranty/Reject) with non-blocking variance, Admin Overrides (Stage Jump / Force Close).
* **Step 9:** Resend 3-stage branded Dealer emails, Supabase Realtime notification bell, `pg_cron` stage-threshold & ETA-gated `IN_TRANSIT` TAT escalation endpoint, RevLog Insights SQL views. *(Fixes: LP-11, LP-14, LP-15)*
* **Step 10:** GitHub Actions CI/CD, Vercel dual-project configs (`revlog-web` & `revlog-api`) for Dev & Prod, Supabase migration push, final security & loophole audit.

## Model Routing & Mandatory Quality Gates
* **Gemini 4 Carbon:** Architecture, SQL migrations, RLS, NestJS services (DOA, Returns, TAT, Transporter), CI/CD, security audits.
* **Gemini 4 Neon:** Angular 22 standalone UI components, Tailwind styling, Reactive Forms, Vitest unit tests.
* **Mandatory Verification:** Frontend uses **Vitest** (`apps/web`); Backend uses **Jest** (`apps/api`). Run `npm run lint`, `npm run typecheck`, and `npm run test` before marking any step complete.
