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
   - **Brand, Transporter & `GENERAL` Role Binding:** `BRAND_ADMIN` and `BUSINESS_USER` belong to **1 brand only**. Every approved `BUSINESS_USER` is automatically assigned and locked with the `GENERAL` role (granting read-only `GET` access on `/api/v1/tracker/*`), while stage write endpoints (`POST`/`PUT`/`PATCH`/`DELETE`) require the corresponding stage role or `BRAND_ADMIN`. `TRANSPORTER` users can belong to **multiple brands** and serve **multiple regions** (`region_ids UUID[]` referencing `custom_metadata.id`), accessing tickets solely via `v_transporter_tickets` (LP-02, LP-03).

3. **Angular 22 PWA (`apps/web` — Tested with Vitest):**
   - Standalone components only (`NgModule` is forbidden).
   - Use Angular Signals (`signal`, `computed`) and `@if` / `@for` / `@switch`.
   - Use `ChangeDetectionStrategy.OnPush` on all presentational and list components.
   - **Stitch Visual Alignment (`docs/design/DESIGN_SYSTEM.md`):** Match the visual tokens, typography (`Wix Madefor Display`, `Radio Canada Big`, `Spline Sans Mono`), spacing, radii, and responsive patterns documented in `docs/design/DESIGN_SYSTEM.md` (derived from Stitch MCP `RevLog 2.0`) across Desktop (`/admin/*`) and Tablet/Phone (`/tracker/*`), using exclusively `var(--color-*)` tokens from `apps/web/src/styles/theme.css` (`data-theme="dark"` toggle — zero hardcoded hex colors) while keeping all functional behavior strictly governed by `GEMINI.md`.
   - Minimum interactive touch target height is `44px` (`var(--touch-target-min)`) for iPad usability; `manifest.webmanifest` must set `start_url: "/tracker"` and `display: "standalone"` with an iOS Safari "Add to Home Screen" dismissible banner (LP-12).
   - Compress images with `browser-image-compression` before uploading to Supabase Storage.

4. **NestJS API (`apps/api` — Tested with Jest):**
   - Every endpoint must use a strongly typed DTO validated by the global `ValidationPipe` (`whitelist: true`, `forbidNonWhitelisted: true`, `transform: true`), with Zod startup env validation.
   - Forward the caller's Supabase JWT (`Authorization: Bearer <JWT>`) to enforce PostgreSQL RLS; never use `SUPABASE_SERVICE_ROLE_KEY` in user-facing routes (LP-01).
   - Keep NestJS Vercel-serverless compatible (no local disk writes, no in-memory cron jobs).
   - Return `409 Conflict` on any attempt to mutate a `CLOSED` or `REJECTED` return ticket.
   - Wrap all responses in `{ success: true, data, meta? }`.

5. **Database (`supabase/migrations`) & Metadata Referential Integrity:**
   - All schema changes must be written as timestamped SQL migration files.
   - **UUID-Only Metadata Foreign Keys:** Relational tables (`products`, `dealers`, `transporters`, `doa_rules`, `return_tickets`) must NEVER store raw metadata strings—always reference `custom_metadata.id` UUIDs (`ON DELETE RESTRICT` / `region_ids UUID[]`).
   - **Canonical Duplicate Blocking & Delete Protection:** `custom_metadata` enforces canonical uniqueness via generated `normalized_value` (`regexp_replace(lower(btrim(meta_value)), '[^a-z0-9]+', '', 'g')`) per `(brand_id, meta_key, parent_id)`. Deleting any metadata row referenced by child metadata or operational/master records must fail with `409 Conflict` (`"There are records found or linked to this metadata so it cannot be deleted"`).
   - **No Product Pricing in Schema:** Never add `unit_price` to `products` or `unit_price_snapshot` to `return_line_items`; return value (`initial_value`) is entered manually by users (LP-08).
   - Never run destructive `DROP TABLE` or `TRUNCATE` without explicit user approval.
   - Enforce `ok_qty + scrap_qty + damaged_qty = total_qty` at both DTO and PostgreSQL `CHECK` constraint levels.

6. **Quality Gates:**
   - Zero `any` types (`@typescript-eslint/no-explicit-any: error`).
   - Frontend unit tests use **Vitest** (`apps/web`); Backend unit tests use **Jest** (`apps/api`), including unit tests for guards and every service method in `DoaService`, `ReturnsService`, `TatService`, and `TransporterController`.
   - Run `npm run lint`, `npm run typecheck`, and `npm run test` before marking any step complete.
