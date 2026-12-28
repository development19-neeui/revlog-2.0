# RevLog 2.0 — Industrial Code Standards & Engineering Guide

**Stack:** Angular (Latest Stable, Standalone + PWA) • NestJS • Supabase • Vercel • GitHub Actions  
**IDE:** Google Antigravity IDE (AI Pro)

---

## 1. Monorepo Folder Structure & Document Placement

Place all reference documents in `docs/` and Antigravity IDE config in the root and `.agents/` so the agent auto-discovers them cleanly:

```text
revlog-2.0/
├── GEMINI.md                                      # Antigravity IDE root context (auto-loaded)
├── .agents/
│   ├── rules/
│   │   └── revlog-standards.md                    # Always-on Antigravity IDE guardrails
│   └── skills/
│       └── build-vertical-slice/
│           └── SKILL.md                           # Reusable skill prompt for building slices
├── .github/
│   └── workflows/
│       └── ci-cd.yml                              # Lint, Typecheck, Unit Tests, Supabase push, Vercel deploy
├── docs/
│   ├── brd/
│   │   └── RevLog 2.0 - Business Requirements Document (BRD).md   # Read-Only Client BRD
│   ├── architecture/
│   │   ├── technical_architecture_and_db.md       # System Architecture, DB, CI/CD, Vercel
│   │   └── loopholes_and_fixes_register.md        # Loophole Tracker & Engineering Fixes
│   ├── standards/
│   │   └── engineering_and_code_standards.md      # This document
│   └── migration/
│       ├── mongo_to_supabase_migration_guide.md   # MongoDB -> Supabase runbook
│       └── migrate_mongo_to_supabase.mjs          # Batch staging script
├── supabase/
│   └── migrations/                                # Versioned SQL migrations (source of truth)
├── apps/
│   ├── web/                                       # Angular Standalone + PWA (Vercel Project 1)
│   │   ├── vercel.json                            # SPA fallback rewrite -> /index.html
│   │   ├── public/manifest.webmanifest            # start_url: "/tracker", display: "standalone"
│   │   └── src/
│   │       ├── app/
│   │       │   ├── core/                          # Auth, ThemeService, Typed ApiServices, Guards
│   │       │   ├── shared/                        # Wizard stepper, File uploader, Tables, Badges
│   │       │   └── features/
│   │       │       ├── auth/
│   │       │       ├── admin/                     # Lazy-loaded /admin/*
│   │       │       └── tracker/                   # Lazy-loaded /tracker/*
│   │       └── styles/theme.css                   # Light & Dark CSS variables
│   └── api/                                       # NestJS REST API (Vercel Project 2)
│       ├── vercel.json                            # Serverless NestJS adapter routing
│       ├── api/index.ts                           # Vercel serverless entry point
│       └── src/
│           ├── common/                            # AuthGuard, TenantGuard, RolesGuard, Filters
│           ├── config/                            # Zod env validation
│           ├── database/                          # Request-scoped JWT Supabase client
│           └── modules/                           # auth-onboarding, master-data, doa, returns, transporter, storage, notifications, tat
├── packages/
│   └── shared-types/                              # Shared enums, DTO interfaces, validation constants
├── .eslintrc.json
├── .prettierrc
└── package.json
```

---

## 2. Theme Variables Standard (Light & Dark Mode)

Never hardcode hex colors in components. Map these CSS custom properties in `apps/web/src/styles/theme.css` to Tailwind utilities and toggle via `data-theme="dark"` on `<html>`:

```css
:root,
[data-theme="light"] {
  --color-bg-app: #f8fafc;
  --color-bg-surface: #ffffff;
  --color-bg-elevated: #f1f5f9;
  --color-border: #e2e8f0;
  --color-text-primary: #0f172a;
  --color-text-secondary: #475569;
  --color-text-muted: #64748b;
  --color-brand-primary: #2563eb;
  --color-brand-hover: #1d4ed8;
  --color-brand-contrast: #ffffff;
  --color-status-ok: #16a34a;
  --color-status-ok-bg: #dcfce7;
  --color-status-warn: #d97706;
  --color-status-warn-bg: #fef3c7;
  --color-status-danger: #dc2626;
  --color-status-danger-bg: #fee2e2;
  --color-status-info: #0284c7;
  --color-status-info-bg: #e0f2fe;
  --touch-target-min: 44px;
  --radius-md: 0.5rem;
  --radius-lg: 0.75rem;
}

[data-theme="dark"] {
  --color-bg-app: #0b1120;
  --color-bg-surface: #111827;
  --color-bg-elevated: #1e293b;
  --color-border: #334155;
  --color-text-primary: #f8fafc;
  --color-text-secondary: #cbd5e1;
  --color-text-muted: #94a3b8;
  --color-brand-primary: #3b82f6;
  --color-brand-hover: #60a5fa;
  --color-brand-contrast: #0b1120;
  --color-status-ok: #4ade80;
  --color-status-ok-bg: rgba(74, 222, 128, 0.14);
  --color-status-warn: #fbbf24;
  --color-status-warn-bg: rgba(251, 191, 36, 0.14);
  --color-status-danger: #f87171;
  --color-status-danger-bg: rgba(248, 113, 113, 0.14);
  --color-status-info: #38bdf8;
  --color-status-info-bg: rgba(56, 189, 248, 0.14);
}
```

---

## 3. Code Writing Standards

### 3.1 Angular Frontend (`apps/web`)
* **Standalone Only:** Zero `NgModule` files. Use lazy `loadComponent` / `loadChildren` for `/admin` and `/tracker`.
* **Signals & Modern Control Flow:** Use `signal()`, `computed()`, and `@if` / `@for` / `@switch`.
* **Performance:** Default to `ChangeDetectionStrategy.OnPush`.
* **Typed Reactive Forms:** Use `FormGroup<T>` for the Return Creation Wizard and Admin Master Data forms.
* **API Abstraction:** Components never call Supabase directly for business mutations—all data access goes through typed `ApiService` classes talking to NestJS.
* **iPad-First UX:** Minimum touch target `44px` (`var(--touch-target-min)`). Compress all images with `browser-image-compression` before requesting signed upload URLs.

### 3.2 NestJS Backend (`apps/api`)
* **Global Validation:** `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })`.
* **Thin Controllers, Rich Services:** Controllers handle routing, guards, and HTTP status codes only. All business rules (Live DOA, quantity validation, variance math, stage transitions) live in `@Injectable()` services.
* **Standard API Envelope:**
  ```json
  { "success": true, "data": {}, "meta": { "page": 1, "total": 42 } }
  ```
* **Immutability Guard:** Any mutation attempt on a `CLOSED` or `REJECTED` ticket must throw `409 Conflict`.
* **Vercel Serverless Compatibility:** Keep NestJS stateless (no in-memory cron jobs or local disk writes). Cache the NestJS app instance across warm serverless invocations in `api/index.ts`.

---

## 4. ESLint, Prettier & Unit Testing Standards

### 4.1 ESLint Rules (Root `.eslintrc.json`)
* `@typescript-eslint/no-explicit-any`: `"error"`
* `@typescript-eslint/no-unused-vars`: `["error", { "argsIgnorePattern": "^_" }]`
* `@typescript-eslint/explicit-function-return-type`: `["warn", { "allowExpressions": true }]`
* `eqeqeq`: `["error", "always"]`, `prefer-const`: `"error"`, `no-console`: `["warn", { "allow": ["warn", "error"] }]`

### 4.2 Unit Testing Requirements (CI Gate)
* **Backend (Jest — 90%+ coverage on core engines):**
  * `DoaService`: Live rule matching, non-overlapping slabs, mid-flight rule edits, re-assignment insertion + cycle prevention.
  * `ReturnsService`: `ok + scrap + damaged == total`, excess items (`invoice_id = null`), direct-to-warehouse bypass, Admin Override logging, `409 Conflict` immutability.
  * `TatService`: 12-hour inactivity detection, duplicate escalation prevention.
  * `TransporterController`: Strict projection test verifying internal fields are stripped.
* **Frontend (Jest/Karma):**
  * Return Wizard step validation, bulk Excel row validation (`xlsx`), and `ThemeService` Light/Dark toggle.
* **Test Naming:** `describe('<ClassName>', () => { it('should <behavior> when <condition>', () => { ... }); });`

---

## 5. Git, Branching & Antigravity IDE Workflow
* **Branching:** `main` (production -> Vercel Prod), `develop` (staging), `feat/slice-<n>-<name>` (PRs -> Vercel Preview).
* **Commit Before Every Agent Task:** Always commit working code before starting a new Antigravity agent run so diffs are clean and reversible.
* **AI Pro Model Split:**
  * **Gemini 4 Carbon:** NestJS architecture, Live DOA engine, RLS policies, SQL migrations, and MongoDB migration scripts.
  * **Gemini 4 Neon:** Daily Angular components, Tailwind styling, forms, and unit tests.