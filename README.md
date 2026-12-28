# RevLog 2.0 — Enterprise Reverse Logistics Suite

**RevLog 2.0** is a multi-tenant Reverse Logistics platform built as a single TypeScript monorepo powering two user surfaces over one unified API and PostgreSQL Row-Level Security (RLS) backend:

* **Desktop Admin Console (`/admin`):** Super Admin governance (Approve / Reject / Hold brands, allowlist management, Read-Only Brand Switcher) and Brand Admin configuration (Business User role approvals, Custom Metadata, Products, Dealers, Multi-Region Transporters, Live DOA Matrix, and Stage TAT thresholds).
* **iPad-First Tracker PWA (`/tracker`):** Standalone Progressive Web App (`start_url: "/tracker"`) for Initiators, Approvers, Warehouse In-charges, Inspection In-charges, Closure teams, and isolated Multi-Brand Transporters.

---

## 1. Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend (`apps/web`)** | Angular 22 (Standalone Components, Signals, `OnPush`), TypeScript 6.0, Tailwind CSS + CSS Custom Properties (`theme.css` Light/Dark), `@angular/pwa` Service Worker, **Vitest** |
| **Backend (`apps/api`)** | NestJS 10 (TypeScript, Serverless-compatible Express adapter), `class-validator` + Global `ValidationPipe`, **Zod** startup config validation, **Jest** |
| **Shared Contracts (`packages/shared-types`)** | Shared TypeScript types, role/status constants, and API response envelopes (`@revlog/shared-types`) |
| **Database & Auth (`supabase/`)** | Supabase Cloud (PostgreSQL, JSONB, strict Row-Level Security, Google OAuth, Storage, Realtime, `pg_cron`) |
| **Transactional Email & Hosting** | Resend (Dealer & internal alerts), GitHub Actions CI/CD, Vercel (`revlog-web` + `revlog-api`) |

---

## 2. Monorepo Directory Structure

```text
revlog-2.0/
├── GEMINI.md                                   # Project context & 10-Step Delivery Roadmap
├── README.md                                   # Developer onboarding & execution guide (this file)
├── .nvmrc                                      # Node.js version pin (Node 22 LTS)
├── .eslintrc.json                              # Strict TypeScript lint rules (no explicit `any`)
├── .prettierrc                                 # Code formatting rules
├── .agents/
│   ├── rules/revlog-standards.md               # Always-on engineering & security guardrails
│   └── skills/build-vertical-slice/SKILL.md    # Vertical slice implementation workflow
├── docs/
│   ├── brd/                                    # Read-only Client Business Requirements Document
│   ├── architecture/                           # Technical Architecture, DB schema & Loophole Register
│   ├── playbook/                               # 10-Step Playbook & Locked SQL DDL Addendum
│   └── standards/                              # Industrial Code & Engineering Standards
├── packages/
│   └── shared-types/                           # @revlog/shared-types workspace
├── supabase/
│   └── migrations/                             # Timestamped PostgreSQL + RLS SQL migrations
└── apps/
    ├── api/                                    # @revlog/api — NestJS REST API (Port 3000)
    └── web/                                    # @revlog/web — Angular 22 Standalone PWA (Port 4200)
```

---

## 3. Prerequisites (New Developer Checklist)

Before running the project locally, ensure the following tools are installed:

1. **Node.js `>= 22.22.3` (or `^24.15.0` / `>= 26.0.0` via `nvm`)** & **npm `>= 10`** *(Required by Angular 22 CLI)*
   ```bash
   nvm install 22.22.3
   nvm use 22.22.3
   nvm alias default 22.22.3
   node -v   # Must be >= v22.22.3 (or >= v24.15.0)
   ```
2. **Git** (`git --version`)
3. **Supabase CLI** *(optional locally if applying migrations via CLI)*:
   ```bash
   brew install supabase/tap/supabase
   ```
4. **Google Cloud Console & Dev Supabase OAuth Configuration:**
   * **Google Cloud Console** (*APIs & Services → Credentials → OAuth 2.0 Client IDs → Web application*):
     * **Authorized JavaScript origins:** `http://localhost:4200` and `https://<your-dev-project-ref>.supabase.co`
     * **Authorized redirect URIs:** `https://<your-dev-project-ref>.supabase.co/auth/v1/callback`
     * *(If OAuth Consent Screen is in **Testing** mode under Google Auth Platform → Audience, add your Gmail address under **Test users**.)*
   * **Supabase Dashboard** (*Authentication → Providers → Google*):
     * Enable **Google** and paste the Google Client ID and Client Secret from above.
   * **Supabase Dashboard** (*Authentication → URL Configuration*):
     * **Site URL:** `http://localhost:4200`
     * **Redirect URLs:** `http://localhost:4200/auth/callback`

---

## 4. First-Time Local Setup (Step-by-Step)

### Step 1: Clone & Enter the Monorepo Root
All npm workspace commands run from inside `revlog-2.0/`:
```bash
cd revlog-2.0
nvm use
npm install
```

### Step 2: Configure Backend Environment (`apps/api/.env`)
Copy the example file and populate your **Dev** Supabase credentials:
```bash
cp apps/api/.env.example apps/api/.env
```
Edit `apps/api/.env`:
```env
NODE_ENV=development
PORT=3000

SUPABASE_URL=https://<your-dev-project-ref>.supabase.co
SUPABASE_ANON_KEY=<your-dev-supabase-anon-key>
SUPABASE_SERVICE_ROLE_KEY=<your-dev-supabase-service-role-key>

# Comma-separated Google emails granted Super Admin access
SUPER_ADMIN_EMAILS=your.email@gmail.com

# Angular local dev origin
ALLOWED_ORIGINS=http://localhost:4200

# Step 9 placeholders (safe to leave as-is during local dev until Step 9)
RESEND_API_KEY=re_placeholder
RESEND_FROM_EMAIL=noreply@your-verified-dev-domain.com
CRON_SECRET=generate-a-long-random-32-char-hex-string
```

### Step 3: Configure Frontend Environment (`apps/web/src/environments/environment.ts`)
Copy the Angular environment template and fill in your **public** Dev Supabase URL and anon key:
```bash
cp apps/web/src/environments/environment.example.ts apps/web/src/environments/environment.ts
```
Edit `apps/web/src/environments/environment.ts`:
```ts
export const environment = {
  production: false,
  apiBaseUrl: 'http://localhost:3000/api/v1',
  supabaseUrl: 'https://<your-dev-project-ref>.supabase.co',
  supabaseAnonKey: '<your-dev-supabase-anon-key>',
};
```
> **Security Rule:** Never place `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, or `CRON_SECRET` inside `apps/web`. Both `apps/api/.env` and `apps/web/src/environments/environment.ts` are git-ignored—never commit secrets to Git.

### Step 4: Apply Database Migrations to Dev Supabase
Push the SQL migrations in `supabase/migrations/` to your Dev Supabase database:
```bash
supabase login
supabase link --project-ref <your-dev-project-ref>
supabase db push
```
*(Alternatively, during initial setup you can paste and run `supabase/migrations/20260101000000_step1_core_auth_rls.sql` in the Dev Supabase SQL Editor, though `supabase db push` is the standard workflow.)*

---

## 5. Running the Project Locally

Open **two terminal tabs** inside `revlog-2.0/` (make sure `node -v` shows `v20+` / `v22+`):

### Terminal 1 — Start NestJS Backend (`@revlog/api`)
```bash
npm run dev:api
```
* Automatically builds `@revlog/shared-types` and starts NestJS in watch mode on `http://localhost:3000`.
* Health check endpoint: `GET http://localhost:3000/api/v1/health`
* Authenticated profile endpoint: `GET http://localhost:3000/api/v1/auth/me` (requires `Authorization: Bearer <Supabase JWT>`)

### Terminal 2 — Start Angular PWA (`@revlog/web`)
```bash
npm run dev:web
```
* Automatically builds `@revlog/shared-types` and starts the Angular dev server on `http://localhost:4200`.
* **Key Local Routes:**
  * `http://localhost:4200/login` — Google Sign-In screen
  * `http://localhost:4200/admin` — Desktop Admin Console shell
  * `http://localhost:4200/tracker` — iPad-first Tracker PWA shell (default PWA `start_url`)

> **Note on Service Worker in Local Dev:** Angular's PWA Service Worker is disabled during `ng serve` (`!isDevMode()`) so hot reload never caches stale bundles. To test full offline/PWA install behavior locally, build production (`npm run build`) and serve `apps/web/dist/web/browser` using `npx http-server apps/web/dist/web/browser -p 8080 --proxy http://localhost:8080?`.

---

## 6. Available Workspace Commands

Run all commands from the monorepo root (`revlog-2.0/`):

| Command | Description |
| :--- | :--- |
| `npm run dev:api` | Build shared types and run NestJS API in watch mode (`localhost:3000`) |
| `npm run dev:web` | Build shared types and run Angular dev server (`localhost:4200`) |
| `npm run lint` | Run ESLint across `packages/shared-types`, `apps/api`, and `apps/web` |
| `npm run typecheck` | Build shared types and run `tsc --noEmit` across all workspaces |
| `npm run test` | Run backend **Jest** unit tests (`apps/api`) and frontend **Vitest** unit tests (`apps/web`) |
| `npm run test:ci` | Run CI unit test suite with coverage |
| `npm run build` | Production build for `shared-types`, `apps/api`, and `apps/web` (including PWA Service Worker) |
| `npm run format` | Format codebase with Prettier |

To run a single workspace's tests during active development:
```bash
# Backend Jest tests only
npm run test --workspace=@revlog/api

# Frontend Vitest tests in watch mode
npm run test:watch --workspace=@revlog/web
```

---

## 7. Core Engineering & Security Rules (Must Read Before Coding)

Every contributor must follow these architectural invariants (enforced by code review and CI):

1. **Zero `service_role` in User Routes (LP-01):** User-facing NestJS services must **always** use `RequestSupabaseService` / `SupabaseUserClientFactory`, which forwards the caller's `Authorization: Bearer <JWT>` to Supabase so PostgreSQL RLS enforces tenant boundaries. `SUPABASE_SERVICE_ROLE_KEY` is reserved strictly for internal `pg_cron` escalation endpoints.
2. **Strict Google Sign-In Only (LP-04):** All actors (`SUPER_ADMIN`, `BRAND_ADMIN`, `BUSINESS_USER`, `TRANSPORTER`) sign in exclusively with Google OAuth. Do not add password or email OTP login flows.
3. **Multi-Tenancy & Super Admin Read-Only Mode (LP-03):**
   * `BRAND_ADMIN` and `BUSINESS_USER` belong to **1 brand only** (enforced by database trigger + `TenantGuard`).
   * `TRANSPORTER` users can belong to **multiple brands** and serve **multiple regions** (`regions TEXT[]`), accessing tickets solely via `v_transporter_tickets` (`LP-02`).
   * `SUPER_ADMIN` users can inspect any brand in strict **Read-Only** mode (`ReadOnlySuperAdminGuard` + RLS block all `POST`/`PUT`/`PATCH`/`DELETE` operational mutations with `403 Forbidden`).
4. **Migration-Safe User Foreign Keys (LP-13):** Every database foreign key must reference `public.app_users(id)`—never `auth.users(id)` directly.
5. **No Product Pricing in Schema (LP-08):** Do not add `unit_price` to `products` or `unit_price_snapshot` to `return_line_items`. Return value (`initial_value`) is entered manually by Initiators.
6. **UI, Theme & iPad Ergonomics (LP-12):**
   * Standalone Angular components only (`NgModule` is forbidden), using Signals (`signal`, `computed`), `@if` / `@for` / `@switch`, and `ChangeDetectionStrategy.OnPush`.
   * **Zero hardcoded hex colors** in Angular components—always use CSS variables from `apps/web/src/styles/theme.css` (mapped in `tailwind.config.js`).
   * Maintain `>= 44px` (`min-h-touch` / `var(--touch-target-min)`) minimum touch target height for iPad usability.
7. **Quality Gate Before Every PR / Step Completion:**
   * Zero `any` types (`@typescript-eslint/no-explicit-any: error`).
   * `npm run lint`, `npm run typecheck`, `npm run test`, and `npm run build` must all pass cleanly.

---

## 8. Key Reference Documents

New developers should read these documents in order:
1. [GEMINI.md](./GEMINI.md) — Executive project context & 10-Step Roadmap
2. [Business Requirements Document (BRD)](./docs/brd/RevLog%202.0%20-%20Business%20Requirements%20Document%20(BRD).md.md) — Functional business flows & stages
3. [Technical Architecture & DB Design](./docs/architecture/technical_architecture_and_db.md) — System architecture, PostgreSQL/JSONB design, RLS & deployment
4. [Loopholes & Fixes Register](./docs/architecture/loopholes_and_fixes_register.md) — Security/workflow edge cases and verification status (`LP-01` to `LP-15`)
5. [Engineering & Code Standards](./docs/standards/engineering_and_code_standards.md) — Theme variables, Angular/NestJS patterns, and testing standards
6. [10-Step Execution Playbook](./docs/playbook/RevLog_2.0_10_Step_Playbook.md) & [Locked SQL DDL Addendum](./docs/playbook/RevLog_2.0_Locked_DDL_Addendum.sql)

---

## 9. Troubleshooting Common Onboarding Issues

* **`Node.js version v22.21.x / v16.x detected` or `npm warn cli npm does not support Node.js`:**
  Angular 22 strictly requires **Node.js `>= 22.22.3`** (or `^24.15.0`). Upgrade via `nvm install 22 && nvm alias default 22 && nvm use 22`.
* **`Invalid API environment configuration` when starting NestJS:**
  Check `apps/api/.env`—`SUPABASE_URL` must be a valid `https://...` URL and `SUPABASE_ANON_KEY` must be non-empty.
* **Google Sign-In redirects to an error or wrong URL:**
  In your Dev Supabase Dashboard (*Authentication -> URL Configuration*), verify **Site URL** is `http://localhost:4200` and **Redirect URLs** includes `http://localhost:4200/auth/callback`.
* **`403 Forbidden: Only Google Sign-In is permitted`:**
  Ensure you signed in via the **Continue with Google** button rather than a manual Supabase email/password test user.
