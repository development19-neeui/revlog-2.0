---
trigger: always_on
description: Mandatory engineering, security, UI, governance, and testing standards for RevLog 2.0 (10-Step Roadmap — Angular 22 + Vitest + NestJS + Jest + Supabase + Vercel).
---

# RevLog 2.0 — Always-On Engineering Guardrails

1. **Roadmap & Migration Compatibility:**
   - Follow the **10-Step Vertical Delivery Roadmap** in `GEMINI.md` (replaces the earlier 6-slice draft).
   - Legacy MongoDB migration is deferred out of the 10-step build; do not reference or create MongoDB migration scripts. Keep nullable `legacy_mongo_id` columns and `app_users.auth_user_id` for future compatibility, and reference `public.app_users(id)` (never `auth.users(id)`) for all foreign keys (LP-13).

2. **Authentication & Governance Invariants:**
   - **Strict Google Sign-In Only:** All user types (`SUPER_ADMIN`, `BRAND_ADMIN`, `BUSINESS_USER`, `TRANSPORTER`) authenticate exclusively via Google OAuth—never add password or email OTP fallbacks (LP-04).
   - **Super Admin Governance & Read-Only Brand Mode:** Super Admins are managed in DB-backed `super_admin_allowlist` (seeded from `SUPER_ADMIN_EMAILS`). They can transition Brands between `APPROVED`, `REJECTED`, and `ON_HOLD` anytime, and inspect any Brand in strict **Read-Only** mode (`ReadOnlySuperAdminGuard` + RLS must block all `POST`/`PUT`/`PATCH`/`DELETE` brand operational writes with `403 Forbidden`).
   - **Brand, Co-Brand Admin, Transporter & `GENERAL` Role Binding:** `BRAND_ADMIN` and `BUSINESS_USER` belong strictly to **1 brand only** (`app_users.email` and non-null `phone` globally unique). `user_roles` is dropped; `roles TEXT[]` and `is_brand_admin BOOLEAN` live on `user_brand_memberships` (protected against self-escalation and original `brands.owner_email` demotion by a `BEFORE UPDATE` Postgres trigger). Every approved internal user holds locked `GENERAL` (granting read-only `GET` access on `/api/v1/tracker/*`), while stage write endpoints require the corresponding stage role or `is_brand_admin = true`. `TRANSPORTER` users can belong to **multiple brands** and serve **multiple regions** (`region_ids UUID[]` referencing `custom_metadata.id`), accessing tickets solely via `v_transporter_tickets` (LP-02, LP-03).

3. **Angular 22 PWA (`apps/web` — Tested with Vitest):**
   - Standalone components only (`NgModule` is forbidden).
   - Use Angular Signals (`signal`, `computed`) and `@if` / `@for` / `@switch`.
   - Use `ChangeDetectionStrategy.OnPush` on all presentational and list components.
   - **Stitch Visual Alignment (`docs/design/DESIGN_SYSTEM.md`):** Match the visual tokens, typography (`Wix Madefor Display`, `Radio Canada Big`, `Spline Sans Mono`), spacing, radii, and responsive patterns documented in `docs/design/DESIGN_SYSTEM.md` (derived from Stitch MCP `RevLog 2.0`) across Desktop (`/admin/*`) and Tablet/Phone (`/tracker/*`), using exclusively `var(--color-*)` tokens from `apps/web/src/styles/theme.css` (`data-theme="dark"` toggle — zero hardcoded hex colors) while keeping all functional behavior strictly governed by `GEMINI.md`.
   - **WebKit / Safari Custom Select, List-Header CTAs & Filter Drawer Standards:** Native `<select>` elements must use `-webkit-appearance: none; appearance: none;` with custom theme-colored SVG chevrons, `min-height: var(--touch-target-min)` (`44px`), and `color-scheme: light/dark` on root theme selectors. Place primary `+ Add ...` / `+ Create ...` CTAs inside the list/table section header toolbar (not floating in the page hero). Any list view with 2+ filter criteria must use a `Filter` button (with active filter count badge) opening `<app-filter-drawer>` with `Apply Filters` and `Clear` buttons rather than stacking inline dropdowns.
   - **Mandatory Gradient Shimmer Skeleton Standard (`<app-skeleton>`):** Never display raw `"Loading..."` text or generic spinners for API-backed data. Every table, dropdown/select, searchable combobox, modal form, and page shell MUST use the shared `<app-skeleton>` component with theme-aware CSS gradient shimmer animation (`var(--color-bg-elevated)` -> `var(--color-border)`, Light & Dark safe, respecting `prefers-reduced-motion`).
   - **Uniform Directory Table & Grouped Settings Sidebar Standards:** All Admin list views (`/admin/users`, `/admin/products`, `/admin/dealers`, `/admin/transporters`, `/admin/doa`, `/admin/metadata`) must share the exact same compact toolbar (`Search`, `Filter` button with active count badge opening `<app-filter-drawer>`, record count badge, and primary CTA button inside the list header) with clean tabular rows—no redundant top KPI cards or inline role-toggle cards. Multi-group configuration screens like `/admin/metadata` must use a left vertical grouped rail (~250px on desktop, collapsible selector/drawer on tablet & mobile) rather than horizontal tabs nested inside top navigation tabs.
   - Minimum interactive touch target height is `44px` (`var(--touch-target-min)`) for iPad usability; `manifest.webmanifest` must set `start_url: "/tracker"` and `display: "standalone"` with an iOS Safari "Add to Home Screen" dismissible banner (LP-12).
   - Compress images with `browser-image-compression` before uploading to Supabase Storage.

4. **NestJS API (`apps/api` — Tested with Jest):**
   - Every endpoint must use a strongly typed DTO validated by the global `ValidationPipe` (`whitelist: true`, `forbidNonWhitelisted: true`, `transform: true`), with Zod startup env validation.
   - Forward the caller's Supabase JWT (`Authorization: Bearer <JWT>`) to enforce PostgreSQL RLS; never use `SUPABASE_SERVICE_ROLE_KEY` in user-facing routes (LP-01).
   - Keep NestJS Vercel-serverless compatible (no local disk writes, no in-memory cron jobs).
   - **High-Scale Master Data Lookups (100K+ Rows Safe):** Never return unbounded `products` or `dealers` arrays in bootstrap/options endpoints (such as `/api/v1/tracker/create-options`) or load entire master tables into memory during bulk validation. Always query `dealers` and `products` on-demand via indexed/paginated search endpoints (`800ms` debounced frontend search with query deduplication/caching and stale-while-revalidate rendering so results never unmount or cause layout shifts) or batched code/ID lookups (`lower(code) = ANY(...)`).
   - Return `409 Conflict` on any attempt to mutate a `CLOSED` or `REJECTED` return ticket.
   - Wrap all responses in `{ success: true, data, meta? }`.

5. **Database (`supabase/migrations`) & Metadata Referential Integrity:**
   - All schema changes must be written as timestamped SQL migration files.
   - **UUID-Only Metadata Foreign Keys:** Relational tables (`products`, `dealers`, `transporters`, `doa_rules`, `return_tickets`) must NEVER store raw metadata strings—always reference `custom_metadata.id` UUIDs (`ON DELETE RESTRICT` / `region_ids UUID[]`).
   - **Canonical Duplicate Blocking & Delete Protection:** `custom_metadata` enforces canonical uniqueness via generated `normalized_value` (`regexp_replace(lower(btrim(meta_value)), '[^a-z0-9]+', '', 'g')`) per `(brand_id, meta_key, parent_id)`. Deleting any metadata row referenced by child metadata or operational/master records must fail with `409 Conflict` (`"There are records found or linked to this metadata so it cannot be deleted"`).
   - **Product Pricing, Snapshot & Pre-Filled Return Value (LP-08):** `products` stores `code` (formerly `sku`), `description`, `price NUMERIC(12,2) >= 0`, and `status BOOLEAN`. Return creation pre-fills `initial_value = SUM(product.price * qty)` as a reference while allowing the Initiator to manually override `initial_value` before submission, and freezes `unit_price_snapshot` on `return_line_items`. All Master Data bulk imports (Products, Dealers, Transporters) enforce atomic all-or-nothing validation.
   - Never run destructive `DROP TABLE` or `TRUNCATE` without explicit user approval.
   - Enforce `ok_qty + scrap_qty + damaged_qty = total_qty` at both DTO and PostgreSQL `CHECK` constraint levels.

6. **Quality Gates:**
   - Zero `any` types (`@typescript-eslint/no-explicit-any: error`).
   - Frontend unit tests use **Vitest** (`apps/web`); Backend unit tests use **Jest** (`apps/api`), including unit tests for guards and every service method in `DoaService`, `ReturnsService`, `TatService`, and `TransporterController`.
   - Run `npm run lint`, `npm run typecheck`, and `npm run test` before marking any step complete.
