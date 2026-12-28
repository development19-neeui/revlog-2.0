---
name: build-vertical-slice
description: Builds a complete vertical slice for RevLog 2.0 (SQL migration + NestJS API + Angular UI + Unit Tests + Loophole fixes) following all project standards.
---

# Skill: Build RevLog 2.0 Vertical Slice

When the user asks to build a slice (e.g., "Build Slice 1" or "Build Slice 3"), execute these steps in order:

## Step 1: Context & Loophole Check
1. Read `@docs/architecture/technical_architecture_and_db.md` and `@docs/architecture/loopholes_and_fixes_register.md`.
2. Identify every `LP-*` loophole assigned to the target slice and list them in your implementation plan before writing code.

## Step 2: Database Layer (`supabase/migrations/`)
1. Create a new timestamped SQL migration file for the slice's tables, indexes, `CHECK` constraints, views, and RLS policies.
2. Verify all foreign keys reference `public.app_users(id)` and enforce `brand_id` isolation.

## Step 3: Shared Types (`packages/shared-types/`)
1. Define or update shared TypeScript enums, DTO interfaces, and validation constants used by both `apps/api` and `apps/web`.

## Step 4: Backend (`apps/api/`)
1. Implement NestJS module, controller, service, and DTOs.
2. Apply `SupabaseAuthGuard`, `TenantGuard`, and `RolesGuard`.
3. Write Jest unit tests covering happy paths, edge cases, and mapped loophole fixes.

## Step 5: Frontend (`apps/web/`)
1. Implement lazy-loaded Angular standalone components using Signals, `OnPush`, and `theme.css` variables (Light & Dark mode verified).
2. Ensure iPad-first responsive layout (`44px` minimum touch targets) for `/tracker/*` screens.
3. Write frontend unit tests for forms, validators, and state logic.

## Step 6: Verification & Tracker Update
1. Run `npm run lint`, `tsc --noEmit`, and `npm run test`.
2. Fix any errors before finishing.
3. Update `@docs/architecture/loopholes_and_fixes_register.md` to mark completed loopholes as `[FIXED]` and summarize what was built.