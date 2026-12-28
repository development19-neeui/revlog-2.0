---
trigger: always_on
description: Mandatory engineering, security, UI, and testing standards for RevLog 2.0 (Angular + NestJS + Supabase + Vercel).
---

# RevLog 2.0 — Always-On Engineering Guardrails

1. **Angular (`apps/web`):**
   - Standalone components only (`NgModule` is forbidden).
   - Use Angular Signals (`signal`, `computed`) and `@if` / `@for` / `@switch`.
   - Use `ChangeDetectionStrategy.OnPush` on all presentational and list components.
   - Never hardcode hex colors; use `var(--color-*)` tokens from `apps/web/src/styles/theme.css`.
   - Minimum interactive touch target height is `44px` (`var(--touch-target-min)`) for iPad usability.
   - Compress images with `browser-image-compression` before uploading to Supabase Storage.

2. **NestJS (`apps/api`):**
   - Every endpoint must use a strongly typed DTO validated by the global `ValidationPipe`.
   - Forward the user's Supabase JWT to enforce RLS; never use `service_role` in user-facing routes.
   - Keep NestJS Vercel-serverless compatible (no local disk writes, no in-memory cron jobs).
   - Return `409 Conflict` on any attempt to mutate a `CLOSED` or `REJECTED` return ticket.
   - Wrap all responses in `{ success: true, data, meta? }`.

3. **Database (`supabase/migrations`):**
   - All schema changes must be written as timestamped SQL migration files.
   - Never run destructive `DROP TABLE` or `TRUNCATE` without explicit user approval.
   - Enforce `ok_qty + scrap_qty + damaged_qty = total_qty` at both DTO and PostgreSQL `CHECK` constraint levels.

4. **Quality Gates:**
   - Zero `any` types (`@typescript-eslint/no-explicit-any: error`).
   - Every new service method in `DoaService`, `ReturnsService`, `TatService`, and `TransporterController` must ship with Jest unit tests.
   - Run `npm run lint` and `npm run test` before marking any task complete.