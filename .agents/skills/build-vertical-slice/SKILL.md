---
name: build-vertical-slice
description: Builds a complete vertical step on the RevLog 2.0 10-Step Roadmap (SQL migration + shared types + NestJS API + Stitch-aligned Angular 22 UI + Vitest/Jest tests + Loophole fixes) following all project standards.
---

# Skill: Build RevLog 2.0 Vertical Roadmap Step

When the user asks to execute a step from the **10-Step Vertical Delivery Roadmap** in `GEMINI.md` (e.g., "Execute Step 3" or "Implement Step 5"), execute these phases in order:

## Step 1: Context, Design Mapping & Loophole Check
1. Read `@docs/architecture/technical_architecture_and_db.md`, `@docs/architecture/loopholes_and_fixes_register.md`, and `@docs/design/DESIGN_SYSTEM.md`.
2. Identify every `LP-*` loophole and functional override assigned to the target roadmap step before writing code.

## Step 2: Database Layer (`supabase/migrations/`)
1. When the roadmap step introduces schema changes, create a new timestamped SQL migration file for the step's tables, indexes, `CHECK` constraints, views, `GRANT`s, and RLS policies.
2. Verify all foreign keys reference `public.app_users(id)` (never `auth.users(id)` directly — LP-13) and enforce strict `brand_id` isolation (with Super Admin SELECT-only operational visibility).

## Step 3: Shared Types (`packages/shared-types/`)
1. Define or update shared TypeScript types, constants, and API contracts used by both `apps/api` and `apps/web`.

## Step 4: Backend (`apps/api/`)
1. Implement NestJS module, controller, service, and `class-validator` DTOs.
2. Apply `SupabaseAuthGuard`, `ReadOnlySuperAdminGuard`, `TenantGuard`, and `RolesGuard` as required, forwarding the caller's JWT (zero `service_role` in user routes — LP-01).
3. Write Jest unit tests covering happy paths, edge cases, RBAC/Read-Only enforcement, and mapped loophole fixes.

## Step 5: Frontend (`apps/web/`)
1. Consult `@docs/design/DESIGN_SYSTEM.md` (and fetch the mapped reference screen from the connected `RevLog 2.0` Stitch MCP project if layout cues are needed) before building new screens. **Adapt the visual layout strictly to the step's locked functional spec in `GEMINI.md` and the Playbook rather than copying Stitch mockups verbatim.**
2. Implement lazy-loaded Angular 22 standalone components using Signals (`signal`, `computed`), `@if` / `@for` / `@switch`, `ChangeDetectionStrategy.OnPush`, and `theme.css` variables / `.rl-*` shared primitives (Light & Dark modes verified; zero hardcoded hex colors).
3. Use the shared `<app-skeleton>` gradient shimmer component (`table`, `select`, `form`, `text`, `card`, `sidebar` variants) for every API-loading component (tables, dropdowns, comboboxes, modals, and shells—never raw `"Loading..."` strings or plain spinners), and follow the uniform Directory Table + `<app-filter-drawer>` + Grouped Settings Sidebar standards.
4. Ensure Desktop-first clarity for `/admin/*` and iPad-first responsive ergonomics (`>= 44px` minimum touch targets) for `/tracker/*` screens.
5. Write Vitest unit tests for forms, validators, and component signal state.

## Step 6: Verification & Tracker Update
1. Run `npm run lint`, `npm run typecheck`, and `npm run test` (Jest + Vitest), fixing all errors before finishing.
2. Update `@docs/architecture/loopholes_and_fixes_register.md` to mark newly completed `LP-*` items as `[FIXED]` and summarize what was delivered.
