# **RevLog 2.0 — 10-Step Enterprise Vibe Coding Playbook (Antigravity IDE / AI Pro)**

**Prepared By:** Enterprise Senior Project Manager  
**Target Stack:** Angular (Latest Stable, Standalone \+ PWA \+ Vitest) • NestJS (TypeScript \+ Jest) • Supabase Cloud (PostgreSQL, JSONB, RLS, Auth, Storage, Realtime, pg\_cron) • Resend • Vercel • GitHub Actions  
**Development IDE:** Google Antigravity IDE (AI Pro — Gemini 4 Carbon & Gemini 4 Neon)  
**Document Purpose:** End-to-end, step-by-step execution playbook where each of the 10 steps delivers a runnable, testable increment with exact inputs, skills, prompts, verification tests, and change-control gates.

## **1\. Executive Overview & Locked Clarification Decisions**

Before writing any code, all ambiguities across the BRD, Technical Architecture, and Loophole Register were formally resolved. These locked decisions override earlier draft assumptions and must be enforced across all 10 steps:

| Domain / Topic | Locked Requirement / Decision | Architecture & Schema Impact   |
| :---- | :---- | :---- |
| **Legacy MongoDB Migration** | Deferred out of the 10-step build; will be executed later as a separate initiative. | Retain nullable legacy\_mongo\_id columns and app\_users.auth\_user\_id abstraction (LP-13); remove missing migration doc paths from GEMINI.md. |
| **Product Pricing & Return Value** | No product pricing in schema. Return Value is entered manually by the Initiator during return creation. | Omit unit\_price from products and unit\_price\_snapshot from return\_line\_items. Require manual initial\_value input (LP-08 resolved). |
| **Authentication** | Strict Google Sign-In only for all user types (Super Admin, Brand Admin, Business Users, Transporters). | Supabase Google OAuth only. No username/password or email OTP fallback (LP-04 closed). |
| **Super Admin Governance & Brand Switcher** | Super Admins can Approve, Reject, or place Brands **On Hold** at any time, manage the Super Admin email list dynamically, and switch into any Brand in strict **Read-Only** mode. | Add ON\_HOLD to brands.status; create super\_admin\_allowlist table (seeded from .env); enforce Read-Only guard & RLS for Super Admin brand inspection. |
| **User & Transporter Brand Binding** | Brand Admins & Business Users belong to **one brand only** (no Brand Switcher). Transporters can be onboarded by **multiple brands** and see a unified queue of assigned returns across all their brands. | Enforce single-brand uniqueness for internal users; allow multi-brand rows in transporters linked by email; expose brand\_name in v\_transporter\_tickets. |
| **Multi-Region Transporters & Zero-Region Rule** | A single Transporter can serve multiple regions. If a Dealer's region has zero mapped Transporters, the user must first add that region to a Transporter in Admin Console, then return to assign it. | Change transporters.region TEXT to regions TEXT\[\] NOT NULL (GIN indexed). Block transport assignment when count \= 0 with a direct navigation link to Admin Console. |
| **Stage 2 Rejection & Optional Sub-Reason** | Approver Rejection is terminal (REJECTED, immutable, notifies Dealer). Return Sub-reason is optional for reasons without sub-reasons. | Return 409 Conflict on mutating REJECTED tickets; treat NULL in doa\_rules.return\_sub\_reason as wildcard/no-sub-reason match. |
| **Configurable Stage TAT & In-Transit Escalation** | Brand Admin sets threshold hours per stage (e.g., Approval \= 12h, Inspection \= 6h) and repeat escalation interval. For IN\_TRANSIT, escalate **only** after the Transporter's estimated\_delivery\_date passes. | Add stage\_tat\_settings table \+ Admin UI. TatService compares elapsed stage time against stage threshold, or now() \> estimated\_delivery\_date for IN\_TRANSIT. |
| **Test Runners, Routing & Environments** | Vitest for Angular (apps/web) and Jest for NestJS (apps/api). Single domain path routing (/admin, /tracker). Live Supabase Cloud DBs for Dev and Prod (separate Google OAuth Client IDs/Secrets). | Configure .env.development and .env.production cleanly (never committed to Git). Local Supabase CLI setup guide provided in Section 6 as optional fallback. |

## **2\. Pre-Flight Setup & Working Protocol in Antigravity IDE**

Before running Step 1, organize your repository folders and follow this disciplined operating rhythm so you maintain full PM control and can tweak requirements after any step:

### **2.1 Repository Document Placement**

Place your existing documents into these exact paths in the root of your Git repository before opening Antigravity IDE:

> * GEMINI.md ← Your root context file (will be updated in Step 1 to the 10-step plan).  
> * .agents/rules/revlog-standards.md ← Your antigravity\_ide\_always\_on\_rules.md file.  
> * .agents/skills/build-vertical-slice/SKILL.md ← Your antigravity\_ide\_vertical\_slice\_skill.md file.  
> * docs/brd/RevLog 2.0 \- Business Requirements Document (BRD).md ← Read-only client BRD.  
> * docs/architecture/technical\_architecture\_and\_db.md ← Your technical architecture & DB design doc.  
> * docs/architecture/loopholes\_and\_fixes\_register.md ← Your loophole tracker.  
> * docs/standards/engineering\_and\_code\_standards.md ← Your industrial code standards guide.  
> * docs/playbook/RevLog\_2.0\_10\_Step\_Playbook.md ← Export or save Section 5 (Locked SQL DDL) of this document here so Antigravity can reference it directly.

### **2.2 Environment Credentials & Security Hygiene (Dev vs. Prod)**

It is completely safe to use live Supabase Cloud Dev credentials locally, provided you follow strict secret hygiene:

> 1. Create **two separate Supabase Cloud projects**: revlog-dev and revlog-prod.  
> 2. Create **two separate Google Cloud OAuth 2.0 Client IDs** (one for Dev with http\://localhost:4200 \+ Dev Vercel URL \+ Dev Supabase callback URL; one for Prod with Prod Vercel URL \+ Prod Supabase callback URL).  
> 3. Store Dev credentials locally in apps/api/.env and apps/web/src/environments/environment.ts (only public SUPABASE\_URL and SUPABASE\_ANON\_KEY go in Angular; **never** place SUPABASE\_SERVICE\_ROLE\_KEY or RESEND\_API\_KEY in Angular).  
> 4. Ensure .env\* (except .env.example) is listed in .gitignore before your first commit. Store Prod secrets exclusively in Vercel Environment Variables and GitHub Actions Secrets.

### **2.3 Your Step-Level Change & Verification Loop**

After Antigravity completes every step, execute this 4-point gate before moving to the next step:

> 1. **Run & Test:** Execute the Step Verification Checklist in your browser (and iPad/DevTools responsive mode for Tracker steps).  
> 2. **Log Tweaks / Edge Cases:** If you spot any UI, validation, or business-rule change, give Antigravity a short corrective prompt in the *same* branch (e.g., *"Before we commit Step X, adjust Y and update unit tests"*).  
> 3. **Quality Gate:** Confirm npm run lint, npm run typecheck, and npm run test all pass with zero errors.  
> 4. **Git Checkpoint:** Commit and push to a step branch (e.g., feat/step-01-foundation) and merge into develop so every step has a clean rollback point.

## **3\. Master 10-Step Roadmap Overview**

Each step delivers a vertical, runnable increment of RevLog 2.0 while closing mapped loopholes and matching the optimal Antigravity AI Pro model:

| Step | Milestone / Scope | Workable Product You Can Run & Test | Loopholes Fixed | AI Pro Model   |
| :---- | :---- | :---- | :---- | :---- |
| **Step 1** | Monorepo, Theme, PWA Shell, Core Auth & RLS | Running Angular \+ NestJS monorepo, Light/Dark theme toggle, Google Sign-In, JWT-forwarded RLS, /admin & /tracker shells. | LP-01, LP-03, LP-04, LP-12, LP-13 | Gemini 4 Carbon |
| **Step 2** | Super Admin Governance, Brand Onboarding & User Roles | Brand registration, Super Admin Approve/Reject/Hold \+ Allowlist \+ Read-Only Brand Switcher, Business User self-onboarding & multi-role approval. | Governance & RBAC | Gemini 4 Carbon |
| **Step 3** | Master Data & Custom Metadata Management | Hierarchical Metadata CRUD, Products CRUD \+ Excel bulk upload/update (no pricing), Dealers CRUD, Multi-Region Transporters CRUD. | LP-08 (Pricing removed) | Gemini 4 Neon |
| **Step 4** | Live DOA Matrix & Stage TAT Settings | DOA Matrix builder with slab-overlap validation, optional sub-reason, live sequential evaluator \+ unit tests, per-stage TAT & escalation interval settings. | LP-05, LP-06 | Gemini 4 Carbon |
| **Step 5** | Tracker Return Creation Wizard, Bulk Items & Uploads | iPad-first step-by-step Return Wizard, multi-invoice/product entry, Excel bulk item validation, image compression, signed Storage uploads, Direct-to-Warehouse bypass. | LP-07, LP-08, LP-09 | Gemini 4 Neon |
| **Step 6** | Operational Dashboard, Search, Right-Side TAT Filters & Audit Timeline | Minimal iPad operational dashboard (`/tracker`) with tappable KPI tiles, `<app-filter-drawer>` (Date/Value/Stage/Region/Return Type/Searchable In-charge/TAT), `<app-skeleton>` loaders, `IN_TRANSIT` ETA-aware overdue logic, `/tracker/returns/:id` detail view + signed attachment lightbox, and RBAC-guarded comments (`GENERAL`-only read-only). | Read-Only Super Admin & `GENERAL` Guardrails Verified | Gemini 4 Neon |
| **Step 7** | Live DOA Approvals & Isolated Multi-Brand Transporter Portal | Approve/Reject/Re-assign workflow, region-based transporter auto/manual assignment (with zero-region guard), isolated multi-brand Transporter pickup & docket flow. | LP-02, LP-10 | Gemini 4 Carbon |
| **Step 8** | Warehouse Receipt, Inspection (Excess Items), Closure & Overrides | Box-level Warehouse Receipt, item-level Inspection \+ Excess Product capture, Two-Step Closure (CNAF/FOC/Warranty/Reject) with variance display, Admin Stage Jump & Force Close. | 409 Immutability & Audit Trail | Gemini 4 Carbon |
| **Step 9** | Notifications (Resend \+ Realtime), TAT Escalations & Insights Views | Branded 3-stage Dealer emails, internal emails, Supabase Realtime notification bell, pg\_cron stage-threshold & ETA-based IN\_TRANSIT escalations, Insights SQL views. | LP-11, LP-14, LP-15 | Gemini 4 Carbon |
| **Step 10** | CI/CD Pipeline, Vercel Dev/Prod Deployments & Security Hardening | GitHub Actions CI/CD, Vercel dual-project configs (revlog-web \+ revlog-api), automated Supabase migrations, full security & iPad PWA acceptance audit. | All LP-01..LP-15 Verified \[FIXED\] | Gemini 4 Carbon |

## **4\. Detailed 10-Step Antigravity Execution Playbook**

Execute these steps strictly in order. For every step, attach the listed documents in Antigravity IDE, select the recommended AI Pro model, paste the prompt, verify the running application, and apply any tweaks before proceeding.

### **Step 1: Monorepo Scaffold, Antigravity Config Sync, Theme System, PWA Shell & Google Auth \+ RLS**

> * **Recommended AI Pro Model:** Gemini 4 Carbon  
> * **Skill to Invoke:** build-vertical-slice (adapted for 10-step foundation)  
> * **Inputs / Documents to Attach:**  
  * GEMINI.md  
  * .agents/rules/revlog-standards.md  
  * .agents/skills/build-vertical-slice/SKILL.md  
  * docs/architecture/technical\_architecture\_and\_db.md  
  * docs/standards/engineering\_and\_code\_standards.md  
  * docs/architecture/loopholes\_and\_fixes\_register.md  
> * **Loopholes Addressed:** LP-01, LP-03, LP-04 (Strict Google Sign-In), LP-12, LP-13

**Antigravity Prompt (Copy & Paste):**

``Using the `build-vertical-slice` skill and following `.agents/rules/revlog-standards.md`, execute **Step 1 (Foundation, Auth, Theme & RLS)** of RevLog 2.0.``

``First, update `GEMINI.md` and `.agents/rules/revlog-standards.md` to reflect these locked decisions:``  
``1. Replace the 6-slice roadmap with our 10-step roadmap and remove references to missing MongoDB migration docs (keep `legacy_mongo_id` columns for future compatibility).``  
`2. No product pricing in schema (return value is entered manually by users).`  
`3. Strict Google Sign-In only (no password or OTP fallback).`  
`4. Super Admins have Read-Only visibility when switching into a Brand, can Approve/Reject/Hold brands anytime, and manage a DB-backed Super Admin email allowlist.`  
``5. Brand Admins & Business Users belong to 1 brand only; Transporters can belong to multiple brands and serve multiple regions (`regions TEXT[]`).``  
`6. Frontend uses Vitest; Backend uses Jest.`

`Then scaffold and build:`  
``1. **Monorepo Structure:** Root `package.json` workspaces for `apps/web` (Angular latest stable, standalone only, Tailwind CSS, PWA `@angular/pwa`, Vitest), `apps/api` (NestJS, TypeScript, Jest, Zod env validation), `packages/shared-types`, and `supabase/migrations`. Configure root `.eslintrc.json` (no `any` error) and `.prettierrc`.``  
``2. **Database Migration (`supabase/migrations/20260101000000_step1_core_auth_rls.sql`):**``  
   ``- Create `brands` (status CHECK: `'PENDING'`, `'APPROVED'`, `'REJECTED'`, `'ON_HOLD'`; include `warehouse_address TEXT`), `super_admin_allowlist` (email UNIQUE, added_by, created_at), `app_users` (migration-safe `auth_user_id UUID UNIQUE`, `legacy_mongo_id TEXT UNIQUE`, `email`, `full_name`, `phone`, `user_type`), `user_brand_memberships`, and `user_roles`.``  
   ``- Enforce 1:1 brand uniqueness for `BRAND_ADMIN` and `BUSINESS_USER` via a partial unique index or trigger, while allowing multi-brand memberships for `TRANSPORTER`.``  
   ``- Create Postgres trigger on `auth.users` insert to auto-link `app_users.auth_user_id` by matching email (LP-13).``  
   ``- Create helper SQL functions `current_app_user_id()` and `is_super_admin()` and enable strict RLS on all tables. Super Admins get SELECT-only access to operational brand tables and SELECT/UPDATE on `brands` & `super_admin_allowlist`.``  
``3. **NestJS API (`apps/api`):**``  
   ``- Request-scoped Supabase client forwarding `Authorization: Bearer <JWT>` (LP-01 — zero `service_role` in user routes).``  
   ``- `SupabaseAuthGuard`, `TenantGuard`, `RolesGuard`, and `ReadOnlySuperAdminGuard` (blocks POST/PUT/PATCH/DELETE on brand operational routes when actor is `SUPER_ADMIN`).``  
   ``- Standard `{ success: true, data, meta? }` response interceptor and global `ValidationPipe`.``  
   ``- `GET /api/v1/auth/me` returning resolved `app_users` profile, brand membership, roles, and Super Admin status.``  
``4. **Angular PWA (`apps/web`):**``  
   ``- Implement `apps/web/src/styles/theme.css` with all Light/Dark CSS custom properties and `ThemeService` toggling `data-theme="dark"`.``  
   ``- Configure `manifest.webmanifest` (`start_url: "/tracker"`, `display: "standalone"`) and an iOS Safari "Add to Home Screen" dismissible banner (LP-12).``  
   ``- Implement Google Sign-In page (`/login`), auth guard, lazy-loaded `/admin` and `/tracker` shell layouts with top navigation bar and Light/Dark switch.``  
``5. **Verification:** Provide `.env.example` files for both apps. Write Jest tests for guards and Vitest tests for `ThemeService`. Run lint, typecheck, and tests, and mark LP-01, LP-03, LP-04, LP-12, LP-13 as `[FIXED]` in `loopholes_and_fixes_register.md`.``

**Step 1 Verification Checklist (Before Proceeding):**

> * Run supabase db push against your **Dev** Supabase Cloud project; verify tables and RLS policies appear in Supabase Dashboard.  
> * Add your Dev credentials to apps/api/.env and apps/web/src/environments/environment.ts (include your email in SUPER\_ADMIN\_EMAILS).  
> * Start API and Web locally, click **Sign in with Google**, verify GET /api/v1/auth/me returns your profile, toggle Light/Dark mode, and test responsive iPad layout in Chrome DevTools.

### **Step 2: Super Admin Governance, Brand Onboarding, Read-Only Brand Switcher & Business User Approval**

> * **Recommended AI Pro Model:** Gemini 4 Carbon  
> * **Skill to Invoke:** build-vertical-slice  
> * **Inputs / Documents to Attach:**  
  * docs/brd/RevLog 2.0 \- Business Requirements Document (BRD).md (Focus: Process 1, FR-001 to FR-003)  
  * docs/architecture/technical\_architecture\_and\_db.md  
> * **Workable Deliverable:** Complete Brand & Business User onboarding lifecycle with Super Admin Hold/Approve/Reject, dynamic Super Admin allowlist, and Read-Only Brand Switcher.

**Antigravity Prompt (Copy & Paste):**

``Using the `build-vertical-slice` skill, implement **Step 2 (Onboarding, Super Admin Governance & Multi-Role Business Users)**.``

`1. **Onboarding Flow (First-Time Google Sign-In):**`  
   ``- If an authenticated Google user has no `app_users` record (and is not in `super_admin_allowlist`), route them to `/onboarding` asking: "Register as a Brand" or "Join as a Business User".``  
   ``- **Brand Registration:** Capture Brand Name, Location, Warehouse Address (`warehouse_address`), Company Details JSONB (GST/Tax ID, support email, phone), and optional Brand Logo upload to Supabase Storage. Creates brand with `status = 'PENDING'` and links user as `BRAND_ADMIN`. Show "Awaiting Super Admin Approval" screen while `PENDING`, `ON_HOLD`, or `REJECTED`.``  
   ``- **Business User Registration:** Select an `APPROVED` Brand from dropdown, enter Full Name & Phone. Creates `user_brand_memberships` with `status = 'PENDING'` (strictly 1 brand per internal user). Show "Awaiting Brand Admin Approval" screen until approved.``

``2. **Super Admin Console (`/admin/super`):**``  
   ``- Accessible only to emails present in `super_admin_allowlist` (auto-seed from `SUPER_ADMIN_EMAILS` env on bootstrap so initial admin is never locked out).``  
   ``- **Brands Governance Table:** List all registered brands with status badge (`PENDING`, `APPROVED`, `ON_HOLD`, `REJECTED`). Super Admin can transition any brand between Approved, On Hold, or Rejected at any time (with optional remarks). If a brand is placed `ON_HOLD`, its Brand Admin and Business Users are immediately blocked from operational routes with an "Account On Hold" banner.``  
   `- **Super Admin Allowlist Page:** Add or remove Super Admin email IDs dynamically (prevent deleting the last remaining Super Admin email).`  
   ``- **Read-Only Brand Switcher:** Dropdown in the Super Admin header to select any Brand and inspect `/admin/*` and `/tracker/*` in strict **Read-Only Mode**. Display a persistent "Viewing [Brand Name] — Read-Only Mode" banner and disable all create/edit/delete buttons. Backend `ReadOnlySuperAdminGuard` must reject any write request (`POST/PUT/PATCH/DELETE`) on brand operational endpoints with `403 Forbidden`.``

``3. **Brand Admin — Business User Approval Queue (`/admin/users`):**``  
   `- List Pending and Approved Business Users under the Brand Admin's brand.`  
   ``- Approve/Reject users and assign/edit multiple roles simultaneously (`INITIATOR`, `APPROVER`, `WAREHOUSE_INCHARGE`, `INSPECTION_INCHARGE`, `CLOSURE_CNAF`, `CLOSURE_FOC`, `CLOSURE_WARRANTY`).``

``4. **Tests:** Add Jest unit tests verifying Super Admin Read-Only enforcement, `ON_HOLD` brand access lockout, and multi-role assignment. Add Vitest tests for onboarding form validation.``

**Step 2 Verification Checklist (Before Proceeding):**

> * Sign in with a second Gmail account, register a test Brand (e.g., "Bansa Tools"), and confirm it lands on the Pending screen.  
> * Sign in as Super Admin, Approve the brand, test putting it **On Hold** (confirm Brand Admin is blocked), then re-Approve it.  
> * Test the Super Admin **Brand Switcher** and confirm the Read-Only banner appears and write actions are blocked.  
> * Sign in with a third Gmail account as a Business User, approve them as Brand Admin, and assign multiple roles (e.g., Initiator \+ Warehouse In-charge).

### **Step 2A: Stitch MCP Design System Integration, Governance Sync & Step 1–2 UI Retrofit**

* **Recommended AI Pro Model:** Gemini 4 Neon (or Gemini 4 Carbon if you prefer stricter config refactoring)  
* **Skill to Invoke:** `build-vertical-slice` (UI & Design Governance pass — zero DB/API breaking changes)  
* **Inputs / Documents to Attach:**  
  * `GEMINI.md`  
  * `.agents/rules/revlog-standards.md`  
  * `.agents/skills/build-vertical-slice/SKILL.md`  
  * `docs/playbook/RevLog_2.0_10_Step_Playbook.md`  
  * `apps/web/src/styles/theme.css`  
* **External MCP Source:** Connected **Google Stitch MCP** (`RevLog 2.0`)  
* **Workable Deliverable:** Unified visual design system extracted from Stitch, existing Step 1–2 screens restyled to match Stitch across Desktop/Tablet/Mobile with zero functional regressions, and all Antigravity orchestration files updated so Steps 3–10 follow the same visual language automatically.

**Antigravity Prompt (Copy & Paste):**  
Execute **\*\*Step 2A (Stitch MCP Design System Integration, Orchestration Sync & Step 1–2 UI Alignment)\*\*** for RevLog 2.0 before we begin Step 3\.  
CRITICAL GOVERNANCE PRINCIPLE — "STITCH AS VISUAL REFERENCE ONLY":  
\- Use the connected **\*\*Stitch MCP server\*\*** (\`RevLog 2.0\`) strictly as our **\*\*visual & UX reference\*\*** (color palette, typography, spacing, border radii, elevation, navigation patterns, card/table styling, and Desktop / Tablet / Phone responsive layouts).  
\- **\*\*NEVER copy Stitch screens blindly or alter our locked business logic.\*\*** Whenever a Stitch screen conflicts with our BRD, \`GEMINI.md\`, or locked decisions (for example: no product pricing in schema, strict Google Sign-In only, Super Admin Read-Only Brand Switcher banner, \`ON\_HOLD\` lockout, multi-region transporters, or \`44px\` minimum iPad touch targets), **\*\*our locked functionality in** \`GEMINI.md\` **and the Playbook ALWAYS wins.\*\***  
Execute these 5 tasks in order:  
1\. **\*\*Extract Design DNA via Stitch MCP (**\`docs/design/DESIGN\_SYSTEM.md\`**):\*\***  
   \- Use Stitch MCP (\`get\_project\`, \`list\_screens\`, \`get\_screen\`) to inspect \`RevLog 2.0\` (including Desktop, Tablet, and Phone screens plus the Stitch style guide).  
   \- Generate \`docs/design/DESIGN\_SYSTEM.md\` documenting:  
     \- Extracted visual tokens (brand primary/secondary, surfaces, borders, status colors, typography scale, font family, spacing, radii, shadows) mapped to our CSS custom properties for both **\*\*Light\*\*** and **\*\*Dark\*\*** modes.  
     \- Reusable UI patterns (top nav/sidebar shell, KPI cards, data tables, modals/drawers, form inputs, status badges, mobile/iPad bottom or collapsible nav).  
     \- A **\*\*Screen-to-Route Mapping Table\*\*** mapping each Stitch screen name/ID to its corresponding RevLog 2.0 route (\`/login\`, \`/onboarding\`, \`/admin/\*\`, \`/tracker/\*\`) and target Step (Steps 1–9), noting any functional differences where RevLog 2.0 rules override the Stitch mockup.  
2\. **\*\*Update Antigravity Orchestration Files (So Steps 3–10 Inherit Stitch Automatically):\*\***  
   \- **\*\***\`GEMINI.md\`**:\*\*** Add \`docs/design/DESIGN\_SYSTEM.md\` under *\*Source-of-Truth Documents\**, add **\*\*Step 2A\*\*** between Step 2 and Step 3 in the *\*Vertical Delivery Roadmap\**, and add a core invariant stating that all UI work must reference \`docs/design/DESIGN\_SYSTEM.md\` and the Stitch MCP project visually while strictly following RevLog 2.0's locked functional spec.  
   \- **\*\***\`.agents/rules/revlog-standards.md\`**:\*\*** Under Section 3 (*\*Angular 22 PWA\**), add a mandatory rule: match the visual tokens, typography, spacing, and responsive patterns in \`docs/design/DESIGN\_SYSTEM.md\` (derived from Stitch MCP) across Desktop (\`/admin/\*\`) and Tablet/Phone (\`/tracker/\*\`), using only \`var(--color-\*)\` tokens (zero hardcoded hex colors) while keeping all functional requirements governed by \`GEMINI.md\`.  
   \- **\*\***\`.agents/skills/build-vertical-slice/SKILL.md\`**:\*\***  
     \- Update the skill to reference the **\*\*10-Step Roadmap\*\*** (instead of the old "Slice" wording).  
     \- Add a step inside **\*\*Step 5: Frontend (**\`apps/web/\`**)\*\*** instructing the agent to consult \`docs/design/DESIGN\_SYSTEM.md\` (and fetch the matching reference screen from Stitch MCP if needed for layout cues) before building new screens, adapting the layout to the step's exact functional spec rather than copying Stitch verbatim.  
   \- **\*\***\`docs/playbook/RevLog\_2.0\_10\_Step\_Playbook.md\`**:\*\*** Add **\*\*Step 2A\*\*** to Section 3 (Roadmap Table) and Section 4 (Detailed Execution Playbook) between Step 2 and Step 3\.  
3\. **\*\*Sync Theme Tokens & Shared UI Primitives (**\`apps/web\`**):\*\***  
   \- Update \`apps/web/src/styles/theme.css\` so \`--color-bg-\*\`, \`--color-brand-\*\`, \`--color-text-\*\`, \`--color-border\`, \`--color-status-\*\`, typography, and radius tokens reflect the Stitch style guide across both \`\[data-theme="light"\]\` and \`\[data-theme="dark"\]\` (maintain WCAG AA contrast in both modes and preserve \`--touch-target-min: 44px\`).  
   \- Update shared shell/button/card/badge/table utility classes in \`apps/web/src/app/shared/\` so future steps reuse the exact Stitch visual language cleanly.  
4\. **\*\*Retrofit Existing Step 1 & Step 2 Angular Screens (Visual Polish Only):\*\***  
   \- Restyle the existing screens built in Steps 1 & 2 to match the Stitch aesthetic across Desktop, Tablet (iPad), and Phone viewports:  
     \- \`/login\` (Google Sign-In page)  
     \- \`/onboarding\` (Brand Registration, Business User Registration, Pending / On-Hold / Rejected status screens)  
     \- \`/admin\` & \`/tracker\` app shells (navigation bar, Light/Dark toggle, iOS Add-to-Home-Screen banner, Read-Only Brand Switcher banner)  
     \- \`/admin/super\` (Brands Governance Table & Super Admin Allowlist)  
     \- \`/admin/users\` (Business User Approval Queue & Multi-Role assignment)  
   \- **\*\*Zero Functional Regressions:\*\*** Do NOT modify NestJS API endpoints, database migrations, RLS policies, route paths, or guard logic. Keep standalone components, Signals, \`@if\`/\`@for\`, \`ChangeDetectionStrategy.OnPush\`, and zero hardcoded hex colors.  
5\. **\*\*Verification:\*\***  
   \- Run \`npm run lint\`, \`npm run typecheck\`, and \`npm run test\` (Vitest \+ Jest). Fix any broken snapshots/selectors in Vitest tests caused by markup updates.  
   \- Summarize what tokens were updated, which screens were restyled, and any Stitch-vs-BRD discrepancies intentionally overridden.

### **Step 3: Master Data Management (Metadata, Products \+ Bulk Excel, Dealers, Multi-Region Transporters)**

> * **Recommended AI Pro Model:** Gemini 4 Neon  
> * **Skill to Invoke:** build-vertical-slice  
> * **Inputs / Documents to Attach:**  
  * docs/brd/RevLog 2.0 \- Business Requirements Document (BRD).md (Focus: FR-004 to FR-007)  
  * docs/architecture/technical\_architecture\_and\_db.md (Section 3.2)  
  * docs/standards/engineering\_and\_code\_standards.md  
> * **Workable Deliverable:** Complete Admin Console Master Data suite ready to feed RevLog Tracker.

**Antigravity Prompt (Copy & Paste):**

``Using the `build-vertical-slice` skill, implement **Step 3 (Custom Metadata & Master Data Management)** inside `/admin/*`.``

``1. **Database Migration (`supabase/migrations/*_step3_master_data.sql`):**``  
   ``- Create `custom_metadata` (`brand_id`, `meta_key` CHECK IN `'REGION'`, `'RETURN_TYPE'`, `'RETURN_REASON'`, `'RETURN_SUB_REASON'`, `'INCHARGE_ROLE'`, `meta_value`, `parent_id`, `meta JSONB`, `is_active`).``  
   ``- Create `products` (`brand_id`, `sku`, `name`, `product_type`, `category`, `extra_attrs JSONB`, `legacy_mongo_id`). **IMPORTANT: Do NOT include a `unit_price` column — product pricing is intentionally excluded from the schema.** Unique constraint on `(brand_id, sku)`.``  
   ``- Create `dealers` (`brand_id`, `dealer_code`, `name`, `company_name`, `business_type`, `customer_type`, `email`, `phone`, `address TEXT NOT NULL`, `region TEXT NOT NULL`, `legacy_mongo_id`). Unique on `(brand_id, dealer_code)`.``  
   ``- Create `transporters` (`brand_id`, `name`, `regions TEXT[] NOT NULL DEFAULT '{}'`, `email TEXT NOT NULL`, `phone`, `requirements JSONB`, `legacy_mongo_id`). Add GIN index on `regions` and index on `lower(email)`.``  
   `- Apply strict brand-isolated RLS policies (Brand Admin full CRUD; internal Business Users SELECT; Super Admin SELECT-only).`

``2. **NestJS API (`apps/api/src/modules/master-data/`):**``  
   ``- **Metadata API:** CRUD with parent-child validation (`RETURN_REASON` links to `RETURN_TYPE`; `RETURN_SUB_REASON` links to `RETURN_REASON`, optional).``  
   ``- **Products API:** Single-item CRUD, search/pagination, downloadable `.xlsx` template endpoint, and bulk upsert endpoint (`POST /api/v1/admin/products/bulk`) using `xlsx` that validates SKU/Name, returns row-level errors if invalid, and upserts valid rows by `(brand_id, sku)`.``  
   ``- **Dealers API:** CRUD with server-side auto-generated `dealer_code` (e.g., `DLR-0001` sequence per brand) and validation that `region` exists in brand's active `REGION` metadata.``  
   ``- **Transporters API:** CRUD allowing multi-select `regions[]`. When a transporter is created/updated, ensure an `app_users` record with `user_type = 'TRANSPORTER'` and corresponding `user_brand_memberships` (`APPROVED`) row exists for that email so the transporter can immediately log in via Google Sign-In across one or multiple brands.``

``3. **Angular Admin UI (`apps/web/src/app/features/admin/`):**``  
   ``- Dedicated pages with clean tables, search, and typed Reactive Forms: `/admin/metadata`, `/admin/products` (with "Download Template" + "Bulk Upload/Update Excel" modal showing inline row error preview), `/admin/dealers`, and `/admin/transporters` (multi-select region chips).``  
   `- Ensure all write controls hide/disable automatically when Super Admin is in Read-Only mode.`

`4. **Tests:** Jest unit tests for bulk product upsert validation, auto-dealer-code generation, and multi-brand transporter provisioning. Vitest tests for bulk Excel preview & region multi-select.`

**Step 3 Verification Checklist (Before Proceeding):**

> * Create Regions (e.g., North, South, West 1), Return Types, Return Reasons (some with Sub-reasons, some without).  
> * Download the Product Excel template, add 10 sample power tools (verify no Price column exists), upload, and verify upsert by editing 2 rows and re-uploading.  
> * Add 2 Dealers (verify auto-generated Dealer Codes and physical address) and 2 Transporters (assign multiple regions to one Transporter, and leave one region with zero Transporters to test Step 7 later).

### **Step 3A: Metadata Governance Upgrade, UUID Referential Integrity, `GENERAL` Role & Excel Dropdown Templates**

* **Recommended AI Pro Model:** Gemini 4 Carbon  
* **Skill to Invoke:** `build-vertical-slice`  
* **Inputs / Documents to Attach:**  
  * `GEMINI.md`  
  * `.agents/rules/revlog-standards.md`  
  * `docs/architecture/technical_architecture_and_db.md`  
  * `docs/playbook/RevLog_2.0_10_Step_Playbook.md`  
  * `docs/design/DESIGN_SYSTEM.md`  
* **Workable Deliverable:** Upgraded Metadata engine (aliases, descriptions, canonical validation, delete protection, 9 metadata groups), UUID-linked Products/Dealers/Transporters, `.xlsx` product bulk template with live Excel dropdowns, default `GENERAL` read-only business user role, and all architecture/playbook docs synced before Step 4\.

**Antigravity Prompt (Copy & Paste):**  
Using the \`build-vertical-slice\` skill and following \`.agents/rules/revlog-standards.md\` and \`docs/design/DESIGN\_SYSTEM.md\`, execute \*\*Step 3A (Metadata Architecture Upgrade, UUID Referential Integrity, Default \`GENERAL\` Role & Excel Dropdown Templates)\*\* before we begin Step 4\.

\#\#\# Task 1: Sync All Project Documentation First  
Update these files to reflect all locked Step 3A decisions so Steps 4–10 inherit them automatically:  
1\. \*\*\`GEMINI.md\`\*\*:  
   \- Add \*\*Step 3A\*\* between Step 3 and Step 4 in the Roadmap.  
   \- Update Business Invariants:  
     \- Hardcoded Business User roles include \`GENERAL\` (Read-Only access to RevLog Tracker), which is assigned by default to every approved Business User; additional stage roles (\`INITIATOR\`, \`APPROVER\`, \`WAREHOUSE\_INCHARGE\`, \`INSPECTION\_INCHARGE\`, \`CLOSURE\_CNAF\`, \`CLOSURE\_FOC\`, \`CLOSURE\_WARRANTY\`) grant stage write permissions.  
     \- Metadata supports 9 brand-scoped keys: \`REGION\`, \`RETURN\_TYPE\`, \`RETURN\_REASON\`, \`RETURN\_SUB\_REASON\`, \`PRODUCT\_TYPE\`, \`PRODUCT\_GROUP\`, \`PRODUCT\_CATEGORY\`, \`PURCHASE\_DURATION\`, and \`RETURN\_VALUE\` (storing non-overlapping \`min\_value\`/\`max\_value\` in \`meta\` JSONB).  
     \- All metadata links across \`products\`, \`dealers\`, \`transporters\`, \`doa\_rules\`, and \`return\_tickets\` MUST use \`custom\_metadata.id\` UUIDs with strict delete protection (block delete if referenced anywhere).  
2\. \*\*\`.agents/rules/revlog-standards.md\`\*\*:  
   \- Add mandatory rules for: UUID-based metadata foreign keys (never raw metadata strings in relational tables), canonical metadata duplicate blocking, delete-protection \`409 Conflict\` checks, and \`GENERAL\` default read-only role enforcement.  
3\. \*\*\`docs/architecture/technical\_architecture\_and\_db.md\`\*\*:  
   \- Update Section 3.2 & 3.3 schemas to include \`metadata\_group\_settings\`, updated \`custom\_metadata\` (\`description\`, \`normalized\_value\`, updated \`meta\_key\` CHECK), UUID columns on \`products\` (\`product\_type\_id\`, \`product\_group\_id\`, \`product\_category\_id\`), \`dealers\` (\`region\_id\`), \`transporters\` (\`region\_ids UUID\[\]\`), \`doa\_rules\` (\`region\_id\`, \`return\_type\_id\`, \`return\_reason\_id\`, \`return\_sub\_reason\_id\`, \`purchase\_duration\_id\`, \`return\_value\_slab\_id\`), and \`return\_tickets\` (same UUID columns \+ \`purchase\_duration\_id\`).  
4\. \*\*\`docs/playbook/RevLog\_2.0\_10\_Step\_Playbook.md\`\*\*:  
   \- Insert \*\*Step 3A\*\* into Sections 3 & 4, and update Step 4 (DOA Matrix) and Step 5 (Return Wizard) prompts to reference \`custom\_metadata.id\` UUIDs, \`RETURN\_VALUE\` metadata slabs, and optional \`PURCHASE\_DURATION\`.

\---

\#\#\# Task 2: Database Migration (\`supabase/migrations/\*\_step3a\_metadata\_uuids\_and\_roles.sql\`)  
Write a clean, migration-safe SQL file that handles existing Dev rows cleanly:  
1\. \*\*Group-Level Aliases (\`metadata\_group\_settings\`):\*\*  
   \- Create \`metadata\_group\_settings\` (\`id UUID PK\`, \`brand\_id UUID FK\`, \`meta\_key TEXT NOT NULL\`, \`alias\_label TEXT NOT NULL\`, \`updated\_at TIMESTAMPTZ\`, \`UNIQUE (brand\_id, meta\_key)\`). Enable brand-isolated RLS (Super Admin Read-Only).  
2\. \*\*Upgrade \`custom\_metadata\`:\*\*  
   \- Update \`meta\_key\` CHECK constraint to: \`'REGION'\`, \`'RETURN\_TYPE'\`, \`'RETURN\_REASON'\`, \`'RETURN\_SUB\_REASON'\`, \`'PRODUCT\_TYPE'\`, \`'PRODUCT\_GROUP'\`, \`'PRODUCT\_CATEGORY'\`, \`'PURCHASE\_DURATION'\`, \`'RETURN\_VALUE'\`. (Remove/retire \`INCHARGE\_ROLE\` since roles are hardcoded.)  
   \- Add \`description TEXT\` (optional user explanation of exact usage).  
   \- Add \`normalized\_value TEXT GENERATED ALWAYS AS (regexp\_replace(lower(btrim(meta\_value)), '\[^a-z0-9\]+', '', 'g')) STORED\`.  
   \- Add unique index \`uq\_custom\_metadata\_canonical\` on \`(brand\_id, meta\_key, COALESCE(parent\_id, '00000000-0000-0000-0000-000000000000'::uuid), normalized\_value)\` to prevent near-duplicates like \`"North"\`, \`"NORTH"\`, \`"North."\`, \`"North-"\` under the same group & parent while allowing acronyms (\`FOC\`, \`CNAF\`) and numbers (\`West 1\`).  
3\. \*\*Refactor Master Data Tables to Metadata UUIDs (with \`ON DELETE RESTRICT\`):\*\*  
   \- \*\*\`products\`:\*\* Replace text \`product\_type\`/\`category\` with \`product\_type\_id UUID REFERENCES custom\_metadata(id) ON DELETE RESTRICT\`, \`product\_group\_id UUID REFERENCES custom\_metadata(id) ON DELETE RESTRICT\`, and \`product\_category\_id UUID REFERENCES custom\_metadata(id) ON DELETE RESTRICT\` (backfill any existing Dev rows by matching \`custom\_metadata\` or set nullable during backfill before applying constraints as needed; keep zero pricing columns).  
   \- \*\*\`dealers\`:\*\* Replace text \`region\` with \`region\_id UUID NOT NULL REFERENCES custom\_metadata(id) ON DELETE RESTRICT\`.  
   \- \*\*\`transporters\`:\*\* Replace \`regions TEXT\[\]\` with \`region\_ids UUID\[\] NOT NULL DEFAULT '{}'\` with GIN index on \`region\_ids\`.  
4\. \*\*Default \`GENERAL\` Role:\*\*  
   \- Backfill \`'GENERAL'\` into \`user\_roles\` for all existing approved \`BUSINESS\_USER\` memberships so every business user has read-only Tracker access by default.

\---

\#\#\# Task 3: Shared Types (\`packages/shared-types/\`)  
\- Add \`GENERAL\` to \`UserRole\` enum.  
\- Update \`MetadataKey\` enum to the 9 keys, add \`MetadataGroupSettingDto\`, \`ReturnValueSlabMeta\` (\`min\_value: number\`, \`max\_value: number \| null\`), and update Product/Dealer/Transporter DTOs to use metadata UUIDs \+ resolved display labels.

\---

\#\#\# Task 4: NestJS API Updates (\`apps/api/\`)  
1\. \*\*Business Users & Roles (\`auth-onboarding\` / \`users\`):\*\*  
   \- When approving a Business User (or updating their roles), automatically include and lock \`'GENERAL'\` in \`user\_roles\` (cannot be removed for approved business users).  
   \- Ensure \`RolesGuard\` grants read-only \`GET\` access on \`/api/v1/tracker/\*\` to \`GENERAL\`, while blocking all stage-mutation endpoints (\`POST\`/\`PUT\`/\`PATCH\`/\`DELETE\`) unless the user also holds the required stage role or \`BRAND\_ADMIN\`.  
2\. \*\*Metadata API (\`apps/api/src/modules/master-data/\`):\*\*  
   \- \*\*Group Aliases:\*\* \`GET /api/v1/admin/metadata/groups\` and \`PUT /api/v1/admin/metadata/groups/:metaKey\` to read/update group-level display aliases per brand.  
   \- \*\*Hierarchy Enrichment:\*\* For \`RETURN\_SUB\_REASON\`, join \`parent\` (\`RETURN\_REASON\`) and grandparent (\`RETURN\_TYPE\`) and return \`parent\_reason\_id\`, \`parent\_reason\_value\`, \`return\_type\_id\`, and \`return\_type\_value\` so duplicate reason names under different return types are always unambiguous.  
   \- \*\*Canonical Validation:\*\* Trim leading/trailing whitespace and collapse internal double spaces before saving. Catch unique constraint violations on \`normalized\_value\` and return a clear \`400 Bad Request\` explaining which existing value conflicts (e.g., \*"A similar value 'North' already exists in this group"\*).  
   \- \*\*\`RETURN\_VALUE\` Slab Validation:\*\* Require \`meta.min\_value \>= 0\` and \`(meta.max\_value \=== null \|\| meta.max\_value \> meta.min\_value)\`. Validate non-overlapping slabs within the brand's active \`RETURN\_VALUE\` metadata items; reject overlaps with \`400 Bad Request\`.  
   \- \*\*Strict Delete Protection (\`DELETE /api/v1/admin/metadata/:id\`):\*\* Before deleting, check ALL referencing tables:  
     \- Child rows in \`custom\_metadata\` (\`parent\_id \= id\`)  
     \- \`products\` (\`product\_type\_id\`, \`product\_group\_id\`, \`product\_category\_id\`)  
     \- \`dealers\` (\`region\_id\`)  
     \- \`transporters\` (\`id \= ANY(region\_ids)\`)  
     \- (And design a clean extensible dependency-check registry so Steps 4 & 5 automatically register \`doa\_rules\` and \`return\_tickets\`.)  
     \- If ANY link exists, throw \`409 Conflict\` with the exact message: \`"There are records found or linked to this metadata so it cannot be deleted"\` (plus affected entity counts in \`meta\`). Keep \`PATCH .../toggle-active\` working so admins can deactivate linked metadata safely.  
3\. \*\*Products API \+ Excel Dropdown Template (\`exceljs\`):\*\*  
   \- Install \`exceljs\` in \`apps/api\`.  
   \- Update \`GET /api/v1/admin/products/template\` to generate an \`.xlsx\` workbook with:  
     \- Sheet 1 (\`Products\`): Columns \`SKU\`, \`Name\`, \`Product Type\`, \`Product Group\`, \`Product Category\`.  
     \- Sheet 2 (\`\_Lookups\`, hidden): Populated dynamically with the brand's active \`PRODUCT\_TYPE\`, \`PRODUCT\_GROUP\`, and \`PRODUCT\_CATEGORY\` values.  
     \- Apply Excel Data Validation list dropdowns on columns C, D, and E (rows 2 to 1000\) referencing Sheet 2 so users pick valid metadata values directly inside Excel.  
   \- Update \`POST /api/v1/admin/products/bulk\` to resolve \`Product Type\`, \`Product Group\`, and \`Product Category\` names against active brand metadata (case-trimmed), map them to their UUIDs, and return clear row-level validation errors if any value does not match brand metadata.  
4\. \*\*Dealers & Transporters APIs:\*\*  
   \- Update CRUD endpoints to accept and validate \`region\_id\` (Dealers) and \`region\_ids: string\[\]\` (Transporters) against active brand \`REGION\` metadata UUIDs, returning resolved region labels alongside UUIDs.

\---

\#\#\# Task 5: Angular Admin UI Updates (\`apps/web/src/app/features/admin/\`)  
Follow \`docs/design/DESIGN\_SYSTEM.md\` (Stitch tokens, zero hardcoded hex colors, \`OnPush\`, Signals):  
1\. \*\*\`/admin/metadata\`:\*\*  
   \- Show all 9 metadata groups using each group's configured \*\*Group Alias\*\* (with a small "Edit Group Alias" button/modal per group).  
   \- Add \*\*Description\*\* input field on create/edit for every metadata item and show it in the table.  
   \- For \*\*\`RETURN\_SUB\_REASON\`\*\*: Add a cascading selector (\*\*1. Select Return Type → 2\. Select Return Reason under that Return Type → 3\. Enter Sub-Reason & Description\*\*) and display both \*\*Return Type\*\* and \*\*Return Reason\*\* columns in the Sub-Reason table.  
   \- For \*\*\`RETURN\_VALUE\`\*\*: Show \`Min Value\` and \`Max Value\` (optional/unbounded) numeric inputs alongside the label (e.g., \`"50K \- 1L"\`) and Description.  
   \- On Delete: If backend returns \`409 Conflict\`, display a clear warning toast/dialog with \`"There are records found or linked to this metadata so it cannot be deleted"\` and offer a quick "Deactivate instead" action.  
2\. \*\*\`/admin/products\`:\*\*  
   \- Replace free-text Type/Category inputs with searchable dropdowns populated from active \`PRODUCT\_TYPE\`, \`PRODUCT\_GROUP\`, and \`PRODUCT\_CATEGORY\` metadata (displaying each group's custom alias as the field label).  
   \- Update table columns and Bulk Upload error preview to include \`Product Group\`.  
3\. \*\*\`/admin/dealers\` & \`/admin/transporters\`:\*\*  
   \- Bind Region single-select (Dealers) and multi-select chips (Transporters) to \`REGION\` metadata UUIDs, displaying the brand's custom \`REGION\` alias (e.g., "Belt") as the label.  
4\. \*\*\`/admin/users\`:\*\*  
   \- Show \`GENERAL (Default — Read-Only Tracker)\` as a locked/always-checked badge on every approved Business User alongside checkboxes for the other 7 stage roles.

\---

\#\#\# Task 6: Tests & Quality Gates  
\- Write Jest unit tests for: canonical duplicate rejection (\`"North"\` vs \`"NORTH."\`), \`RETURN\_VALUE\` slab overlap rejection, strict delete protection (\`409 Conflict\` when linked to Product/Dealer/Transporter/child metadata), \`exceljs\` template generation \+ bulk upload invalid-metadata row errors, and \`GENERAL\` default role assignment.  
\- Write Vitest unit tests for: Sub-reason cascading Return Type → Reason selector, Group Alias display, and locked \`GENERAL\` role chip in \`/admin/users\`.  
\- Run \`npm run lint\`, \`npm run typecheck\`, and \`npm run test\` — fix all errors before finishing.

**Step 3B: Master Data Schema Upgrade, Co-Brand Admin, `user_roles` Consolidation & Atomic Bulk Upload/Dump**

* **Recommended AI Pro Model: Gemini 4 Carbon**  
* **Skill to Invoke: `build-vertical-slice`**  
* **Inputs / Documents to Attach:**  
  * **`GEMINI.md`**  
  * **`.agents/rules/revlog-standards.md`**  
  * **`docs/architecture/technical_architecture_and_db.md`**  
  * **`docs/architecture/loopholes_and_fixes_register.md`**  
  * **`docs/playbook/RevLog_2.0_10_Step_Playbook.md`**  
  * **`docs/design/DESIGN_SYSTEM.md`**  
* **Workable Deliverable: Upgraded Products/Dealers/Transporters/Users schemas, `user_roles` replaced by `user_brand_memberships.roles TEXT[]`, Co-Brand Admin delegation (with original owner protection), and atomic all-or-nothing Excel Bulk Upload \+ Bulk Dump Update across Products, Dealers, and Transporters.**

**Antigravity Prompt (Copy & Paste):**  
Using the \`build-vertical-slice\` skill and following \`.agents/rules/revlog-standards.md\` and \`docs/design/DESIGN\_SYSTEM.md\`, execute \*\*Step 3B (Master Data Schema Upgrade, Co-Brand Admin, \`user\_roles\` Consolidation & Atomic Bulk Upload/Dump)\*\* before we begin Step 4\.

\#\#\# Task 1: Sync All Project Documentation First  
Update these 5 files so Steps 4–10 inherit every locked Step 3B change automatically:  
1\. \*\*\`GEMINI.md\`\*\*:  
   \- Add \*\*Step 3B\*\* between Step 3A and Step 4 in the Roadmap.  
   \- Update Business Invariants:  
     \- \*\*Product Pricing Reintroduced (LP-08):\*\* \`products\` includes \`price\` (\`NUMERIC(12,2) \>= 0\`), \`description\`, \`status\` (\`BOOLEAN\`), and \`code\` (renamed from \`sku\`). In Step 5 Return Creation, auto-calculate and pre-fill \`initial\_value \= SUM(product.price \* qty)\` as a reference while allowing the Initiator to manually alter \`initial\_value\` before submission; snapshot \`unit\_price\_snapshot\` on \`return\_line\_items\`.  
     \- \*\*1-Brand-1-User Policy Preserved \+ Co-Brand Admins:\*\* Internal Business Users and Brand Admins remain strictly 1-brand-1-user (\`app\_users.email\` & non-null \`phone\` globally unique). \`user\_roles\` table is dropped; \`roles TEXT\[\]\`, \`is\_brand\_admin\`, \`code\`, \`region\_id\`, \`department\`, \`function\`, and \`designation\` live on \`user\_brand\_memberships\`. Brand Admins can grant/revoke \`is\_brand\_admin\` to approved Business Users (giving full Brand Admin powers for their single brand), while the original Brand Owner (\`brands.owner\_email\`) is protected from demotion.  
     \- \*\*Atomic Bulk Upload & Dump Update:\*\* Products, Dealers, and Transporters all support downloadable blank Templates and populated Dumps (with read-only \`ID\` column \+ \`Code\` fallback), using strict all-or-nothing validation (reject entire file if any row has an error).  
2\. \*\*\`.agents/rules/revlog-standards.md\`\*\*:  
   \- Replace the "No Product Pricing" rule with the \`products.price\` \+ pre-filled/overridable \`initial\_value\` \+ \`unit\_price\_snapshot\` rule.  
   \- Update RBAC/DB rules to reference \`user\_brand\_memberships.roles TEXT\[\]\` and \`is\_brand\_admin\` (instead of dropped \`user\_roles\`), and document the Postgres trigger protecting \`roles\`/\`is\_brand\_admin\` from self-escalation.  
3\. \*\*\`docs/architecture/technical\_architecture\_and\_db.md\`\*\*:  
   \- Update Sections 3.1, 3.2, and 3.3: drop \`user\_roles\`, add \`roles\`, \`is\_brand\_admin\`, \`code\`, \`region\_id\`, \`department\`, \`function\`, \`designation\` to \`user\_brand\_memberships\`; update \`products\` (\`code\`, \`description\`, \`price\`, \`status\`), \`dealers\` (\`code\`, unique \`email\`/\`phone\` per brand), \`transporters\` (\`code\`, unique \`email\`/\`phone\` per brand), and \`return\_line\_items\` (\`product\_code\`, \`unit\_price\_snapshot\`).  
4\. \*\*\`docs/architecture/loopholes\_and\_fixes\_register.md\`\*\*:  
   \- Update \*\*LP-08\*\* to reflect \`products.price\` \+ \`unit\_price\_snapshot\` \+ pre-filled manual-override \`initial\_value\` (status \`\[OPEN\]\` for Step 5 return creation, schema ready in Step 3B).  
5\. \*\*\`docs/playbook/RevLog\_2.0\_10\_Step\_Playbook.md\`\*\*:  
   \- Insert \*\*Step 3B\*\* into Sections 3 & 4, and update Step 5's prompt to reference \`products.code\` (instead of \`sku\`), filter only \`status \= true\` products for new returns, pre-fill \`initial\_value\` from \`price \* qty\` (editable by user), and store \`unit\_price\_snapshot\` on \`return\_line\_items\`.

\---

\#\#\# Task 2: Database Migration (\`supabase/migrations/\*\_step3b\_schema\_roles\_and\_uniques.sql\`)  
Write a safe, in-place migration preserving existing Dev data cleanly:  
1\. \*\*\`products\` Table Updates:\*\*  
   \- \`ALTER TABLE products RENAME COLUMN sku TO code;\`  
   \- Add \`description TEXT\`, \`status BOOLEAN NOT NULL DEFAULT true\`, \`price NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (price \>= 0)\`.  
   \- Replace old SKU unique index with case-insensitive \`CREATE UNIQUE INDEX uq\_products\_brand\_code ON products (brand\_id, lower(code));\`.  
2\. \*\*\`dealers\` Table Updates:\*\*  
   \- \`ALTER TABLE dealers RENAME COLUMN dealer\_code TO code;\`  
   \- Add brand-scoped unique indexes: \`uq\_dealers\_brand\_code ON dealers (brand\_id, lower(code))\`, \`uq\_dealers\_brand\_email ON dealers (brand\_id, lower(email))\`, and \`uq\_dealers\_brand\_phone ON dealers (brand\_id, btrim(phone)) WHERE phone IS NOT NULL AND btrim(phone) \<\> ''\`.  
3\. \*\*\`transporters\` Table Updates:\*\*  
   \- Add \`code TEXT\` (backfill any existing Dev rows with \`'TRN-' \|\| lpad(row\_number::text, 4, '0')\` before setting \`NOT NULL\`).  
   \- Add brand-scoped unique indexes: \`uq\_transporters\_brand\_code ON transporters (brand\_id, lower(code))\`, \`uq\_transporters\_brand\_email ON transporters (brand\_id, lower(email))\`, and \`uq\_transporters\_brand\_phone ON transporters (brand\_id, btrim(phone)) WHERE phone IS NOT NULL AND btrim(phone) \<\> ''\`. (Brand-scoped so external Transporters can still be onboarded by multiple brands.)  
4\. \*\*\`app\_users\` & \`user\_brand\_memberships\` Consolidation (Drop \`user\_roles\`):\*\*  
   \- Keep \`app\_users.email\` globally \`UNIQUE\`; add partial unique index \`uq\_app\_users\_phone ON app\_users (btrim(phone)) WHERE phone IS NOT NULL AND btrim(phone) \<\> ''\`.  
   \- On \`user\_brand\_memberships\`, add:  
     \- \`roles TEXT\[\] NOT NULL DEFAULT ARRAY\['GENERAL'\]::TEXT\[\]\`  
     \- \`is\_brand\_admin BOOLEAN NOT NULL DEFAULT false\`  
     \- \`code TEXT\` (backfill existing internal rows with \`'USR-' \|\| lpad(...)\`, add unique index \`uq\_ubm\_brand\_code ON user\_brand\_memberships (brand\_id, lower(code)) WHERE code IS NOT NULL\`)  
     \- \`region\_id UUID REFERENCES custom\_metadata(id) ON DELETE RESTRICT\`  
     \- \`department TEXT\`, \`function TEXT\`, \`designation TEXT\`  
   \- \*\*Data Backfill before dropping \`user\_roles\`:\*\*  
     \- Migrate all existing rows from \`user\_roles\` into \`user\_brand\_memberships.roles\` (ensuring \`'GENERAL'\` is always included for approved internal users; keep \`{}\` for \`TRANSPORTER\` rows).  
     \- Set \`is\_brand\_admin \= true\` on \`user\_brand\_memberships\` for every user whose \`app\_users.user\_type \= 'BRAND\_ADMIN'\` or whose email matches \`brands.owner\_email\`.  
   \- \*\*Security & Integrity Safeguards on \`user\_brand\_memberships\`:\*\*  
     \- Add \`CHECK\` constraint validating \`roles \<@ ARRAY\['GENERAL','INITIATOR','APPROVER','WAREHOUSE\_INCHARGE','INSPECTION\_INCHARGE','CLOSURE\_CNAF','CLOSURE\_FOC','CLOSURE\_WARRANTY'\]::TEXT\[\]\`.  
     \- Add GIN index \`idx\_ubm\_roles ON user\_brand\_memberships USING GIN (roles)\`.  
     \- Add a \`BEFORE UPDATE\` trigger on \`user\_brand\_memberships\` that blocks any modification to \`roles\` or \`is\_brand\_admin\` unless the caller is an approved Brand Admin of that same brand, AND blocks setting \`is\_brand\_admin \= false\` or \`status \!= 'APPROVED'\` on the brand's original owner (\`brands.owner\_email\`).  
   \- Update all RLS helper functions / policies that referenced \`user\_roles\` or \`app\_users.user\_type \= 'BRAND\_ADMIN'\` so Co-Brand Admins (\`user\_brand\_memberships.is\_brand\_admin \= true AND status \= 'APPROVED'\`) receive identical Brand Admin RLS access.  
   \- Finally, \`DROP TABLE IF EXISTS user\_roles;\`.

\---

\#\#\# Task 3: Shared Types (\`packages/shared-types/\`)  
\- Update Product DTOs (\`code\`, \`description\`, \`price\`, \`status\`, \`product\_type\_id\`, \`product\_group\_id\`, \`product\_category\_id\`), Dealer DTOs (\`code\`, unique \`email\`/\`phone\`), Transporter DTOs (\`code\`, unique \`email\`/\`phone\`), and Business User / Membership DTOs (\`roles\`, \`is\_brand\_admin\`, \`is\_brand\_owner\`, \`code\`, \`region\_id\`, \`department\`, \`function\`, \`designation\`).  
\- Add standardized \`BulkImportErrorDto\` (\`rowNumber\`, \`column\`, \`value\`, \`message\`) and \`BulkImportResultDto\`.

\---

\#\#\# Task 4: NestJS API Updates (\`apps/api/\`)  
1\. \*\*Auth, Guards & Users Module (\`auth-onboarding\` / \`users\`):\*\*  
   \- Update \`GET /api/v1/auth/me\`, \`TenantGuard\`, and \`RolesGuard\` to read \`roles\` and \`is\_brand\_admin\` from \`user\_brand\_memberships\` (zero references to \`user\_roles\`).  
   \- Update Business User onboarding & \`/api/v1/admin/users\`:  
     \- Support optional \`code\`, \`region\_id\`, \`department\`, \`function\`, \`designation\` on onboarding and full editing by Brand Admin. Auto-generate \`USR-XXXX\` if \`code\` is left blank on approval/creation.  
     \- Add Co-Brand Admin toggle (\`is\_brand\_admin\`) in \`PATCH /api/v1/admin/users/:id\`. Reject attempts to demote the original Brand Owner (\`brands.owner\_email\`) with \`403 Forbidden\`.  
     \- Always lock \`'GENERAL'\` inside \`roles\` for approved internal users.  
     \- Register \`user\_brand\_memberships.region\_id\` in the Step 3A \*\*Metadata Delete-Protection\*\* registry so a Region linked to any user cannot be deleted (\`409 Conflict\`).  
2\. \*\*Products, Dealers & Transporters CRUD:\*\*  
   \- Update all single-record CRUD services/DTOs for the renamed \`code\` fields, new \`description\`/\`price\`/\`status\` on Products, auto-generated \`code\` (\`DLR-XXXX\`, \`TRN-XXXX\`) when omitted, and clean \`409 Conflict\` / \`400 Bad Request\` messages on unique \`code\`/\`email\`/\`phone\` violations.  
3\. \*\*Atomic All-or-Nothing Bulk Upload & Bulk Dump Update (\`exceljs\`) for ALL THREE Modules (Products, Dealers, Transporters):\*\*  
   \- Expose 3 endpoints per module (\`/admin/{products\|dealers\|transporters}/template\`, \`/admin/{products\|dealers\|transporters}/export-dump\`, \`/admin/{products\|dealers\|transporters}/bulk\`):  
     \- \*\*Products Workbook:\*\* Columns \`ID\` (present & read-only/styled in Dump, omitted or blank in Template), \`Code\` (required), \`Name\` (required), \`Description\`, \`Product Type\`, \`Product Group\`, \`Product Category\`, \`Price\`, \`Status\` (\`Active\` / \`Inactive\`). Hidden \`\_Lookups\` sheet powering Excel dropdowns for Type, Group, Category, and Status.  
     \- \*\*Dealers Workbook:\*\* Columns \`ID\` (Dump), \`Code\` (optional — auto-generated if new & blank), \`Name\` (required), \`Company Name\`, \`Business Type\`, \`Customer Type\`, \`Email\` (required), \`Phone\`, \`Address\` (required), \`Region\` (required — Excel dropdown from hidden \`\_Lookups\` sheet).  
     \- \*\*Transporters Workbook:\*\* Columns \`ID\` (Dump), \`Code\` (optional — auto-generated if new & blank), \`Name\` (required), \`Email\` (required), \`Phone\`, \`Regions\` (required — comma-separated valid region names, e.g., \`North, South\`), \`Requirements\`. Include a visible \`Valid Regions\` reference sheet listing all active brand regions so users copy exact names cleanly.  
   \- \*\*Strict All-or-Nothing Atomic Processing:\*\*  
     1\. Parse all rows and validate \*\*every single row\*\* before touching the DB: required fields, valid metadata names \-\> UUIDs, \`price \>= 0\`, valid \`Active\`/\`Inactive\` status, valid email format, and uniqueness of \`code\`, \`email\`, and \`phone\` both \*\*within the uploaded file\*\* (detect duplicate rows inside Excel) and \*\*against existing brand records\*\* (excluding the matched record itself when updating by \`ID\` or \`Code\`).  
     2\. \*\*Matching rule:\*\* If \`ID\` is provided, verify it belongs to \`brand\_id\` and update that exact row (allows safely renaming \`Code\`). If \`ID\` is blank, match by \`lower(code)\` within \`brand\_id\`: update if found, insert if new.  
     3\. \*\*Reject Whole File on Any Error:\*\* If \`errors.length \> 0\`, return \`400 Bad Request\` with \`{ success: false, message: 'Bulk upload failed. Fix all errors and re-upload.', errors: BulkImportErrorDto\[\] }\` and commit \*\*0 rows\*\*.  
     4\. If \`errors.length \=== 0\`, execute all inserts/updates (and Transporter \`app\_users\` provisioning) inside a single atomic DB transaction / RPC so partial writes never occur.

\---

\#\#\# Task 5: Angular Admin UI Updates (\`apps/web/src/app/features/admin/\`)  
Follow \`docs/design/DESIGN\_SYSTEM.md\` (Stitch tokens, zero hardcoded hex colors, \`OnPush\`, Signals):  
1\. \*\*\`/admin/products\`:\*\* Update table & form for \`Code\` (formerly SKU), \`Name\`, \`Description\`, \`Price\`, \`Status\` (Active/Inactive toggle badge), \`Product Type\`, \`Product Group\`, \`Product Category\`. Add \*\*"Download Template"\*\*, \*\*"Download Bulk Dump"\*\*, and \*\*"Bulk Upload / Update"\*\* buttons with a detailed scrollable row-by-row error table whenever the whole file is rejected.  
2\. \*\*\`/admin/dealers\`:\*\* Update table & form for \`Code\` (optional manual or auto-generated), unique \`Email\` & \`Phone\`. Add \*\*"Download Template"\*\*, \*\*"Download Bulk Dump"\*\*, and \*\*"Bulk Upload / Update"\*\* modal with atomic error reporting.  
3\. \*\*\`/admin/transporters\`:\*\* Add \`Code\` (optional manual or auto-generated), unique \`Email\` & \`Phone\`. Add \*\*"Download Template"\*\*, \*\*"Download Bulk Dump"\*\*, and \*\*"Bulk Upload / Update"\*\* modal (displaying a clear hint: \*"Enter comma-separated region names matching the Valid Regions tab"\*).  
4\. \*\*\`/admin/users\` & \`/onboarding\`:\*\*  
   \- Add \`Code\`, \`Region\` (dropdown from \`REGION\` metadata using brand's custom alias), \`Department\`, \`Function\`, \`Designation\` fields (optional on \`/onboarding\`, editable in \`/admin/users\`).  
   \- Add a \*\*"Brand Admin Access"\*\* toggle/checkbox in \`/admin/users\` to grant/revoke Co-Brand Admin power, with a locked \*\*"Brand Owner"\*\* badge on the original owner row so it cannot be toggled off.  
   \- Ensure all write controls remain disabled when Super Admin is in Read-Only mode.

\---

\#\#\# Task 6: Tests & Quality Gates  
\- \*\*Jest (\`apps/api\`):\*\* Unit tests for:  
  \- \`user\_brand\_memberships.roles\` & Co-Brand Admin guard \+ Brand Owner demotion rejection (\`403\`).  
  \- Metadata delete protection blocking deletion of a \`REGION\` linked to \`user\_brand\_memberships.region\_id\`.  
  \- Atomic all-or-nothing bulk upload for Products, Dealers, and Transporters: (a) 1 invalid row rejects entire batch with 0 writes, (b) duplicate email/phone/code inside the Excel file is caught, (c) uploading a Template with an existing \`Code\` updates the record, (d) uploading a Dump with \`ID\` updates the record even if \`Code\` was renamed, (e) comma-separated invalid region in Transporters rejects the whole file.  
\- \*\*Vitest (\`apps/web\`):\*\* Unit tests for Co-Brand Admin owner-lock UI, Products \`price\`/\`status\` form controls, and bulk error table display.  
\- Run \`npm run lint\`, \`npm run typecheck\`, and \`npm run test\` — fix all errors before finishing.

### **Step 4: Live DOA Matrix Builder, Stage TAT Settings & Sequential Evaluation Engine**

**Inputs / Documents to Attach:**

* `GEMINI.md`  
* `.agents/rules/revlog-standards.md`  
* `docs/brd/RevLog 2.0 - Business Requirements Document (BRD).md` *(Focus: FR-008, FR-022, Section 10 Rules 1 & 2\)*  
* `docs/architecture/technical_architecture_and_db.md`  
* `docs/architecture/loopholes_and_fixes_register.md` *(Focus: LP-05, LP-06)*  
* `docs/design/DESIGN_SYSTEM.md`  
* `docs/playbook/RevLog_2.0_10_Step_Playbook.md`  
> * **Loopholes Addressed:** LP-05, LP-06

**Antigravity Prompt (Copy & Paste):**

``Using the `build-vertical-slice` skill and following `.agents/rules/revlog-standards.md`, `GEMINI.md`, and `docs/design/DESIGN_SYSTEM.md`, implement **Step 4 (Live DOA Matrix Engine & Configurable Stage TAT Settings)** aligned with our Step 3A/3B UUID metadata architecture and Co-Brand Admin RBAC.``

``### 1. Database Migration (`supabase/migrations/*_step4_doa_and_tat_settings.sql`)``

``- **Create `doa_rules` (Metadata UUID Foreign Keys — Ticket-Level Parameters Only):**``

  `` - `id UUID PRIMARY KEY DEFAULT gen_random_uuid()` ``

  `` - `brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE` ``

  `` - `region_id UUID NOT NULL REFERENCES custom_metadata(id) ON DELETE RESTRICT` ``

  `` - `return_type_id UUID NOT NULL REFERENCES custom_metadata(id) ON DELETE RESTRICT` ``

  `` - `return_reason_id UUID NOT NULL REFERENCES custom_metadata(id) ON DELETE RESTRICT` ``

  ``- `return_sub_reason_id UUID REFERENCES custom_metadata(id) ON DELETE RESTRICT` *(nullable — NULL means "Any / No Sub-Reason")*``

  ``- `purchase_duration_id UUID REFERENCES custom_metadata(id) ON DELETE RESTRICT` *(nullable — NULL means "Any")*``

  ``- `return_value_slab_id UUID NOT NULL REFERENCES custom_metadata(id) ON DELETE RESTRICT` *(references active `RETURN_VALUE` metadata item)*``

  ``- `approver_sequence UUID[] NOT NULL CHECK (cardinality(approver_sequence) >= 1)` *(ordered `app_users.id` array, 1..n)*``

  `` - `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()` ``

  ``- Add composite lookup index on `(brand_id, region_id, return_type_id, return_reason_id, return_value_slab_id)`.``

  ``- Add unique index `uq_doa_rules_tuple` on `(brand_id, region_id, return_type_id, return_reason_id, COALESCE(return_sub_reason_id, '00000000-0000-0000-0000-000000000000'::uuid), COALESCE(purchase_duration_id, '00000000-0000-0000-0000-000000000000'::uuid), return_value_slab_id)` to prevent exact duplicate rules (LP-05).``

``- **Create `stage_tat_settings`:**``

  `` - `id UUID PRIMARY KEY DEFAULT gen_random_uuid()` ``

  `` - `brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE` ``

  `` - `stage TEXT NOT NULL CHECK (stage IN ('APPROVAL', 'TRANSPORT_ASSIGN', 'PICKUP_PENDING', 'IN_TRANSIT', 'WAREHOUSE_RECEIPT', 'INSPECTION', 'CLOSURE_TYPE_PENDING', 'CLOSURE_SETTLEMENT'))` ``

  `` - `threshold_hours INT NOT NULL CHECK (threshold_hours > 0)` ``

  `` - `escalation_interval_hours INT NOT NULL CHECK (escalation_interval_hours > 0)` ``

  `` - `escalate_after_eta_only BOOLEAN NOT NULL DEFAULT false` ``

  `` - `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()` ``

  `` - `UNIQUE (brand_id, stage)` ``

``- **RLS Policies:** Enable strict brand-isolated RLS on both tables: Brand Admins (including Step 3B Co-Brand Admins where `user_brand_memberships.is_brand_admin = true AND status = 'APPROVED'`) get full CRUD; approved internal Business Users get `SELECT`; Super Admins get strict `SELECT`-only access.``

`---`

``### 2. Shared Types (`packages/shared-types/`)``

``- Add DTOs and interfaces for `DoaRuleDto`, `CreateDoaRuleDto`, `UpdateDoaRuleDto`, `SimulateDoaDto`, `SimulateDoaResultDto`, `EligibleApproverDto`, `StageTatSettingDto`, and `BulkUpdateStageTatDto`.``

`---`

``### 3. NestJS Live DOA Engine & Stage TAT Settings (`apps/api/src/modules/doa/`)``

``- **Metadata Delete-Protection Registration:** Register `doa_rules` (`region_id`, `return_type_id`, `return_reason_id`, `return_sub_reason_id`, `purchase_duration_id`, `return_value_slab_id`) in the Step 3A metadata delete-protection service so deleting any metadata item referenced by a DOA rule throws `409 Conflict` with `"There are records found or linked to this metadata so it cannot be deleted"`.``

``- **Eligible Approvers Endpoint (`GET /api/v1/admin/doa/approvers`):**``

  ``- Return only approved users in the active brand where `'APPROVER' = ANY(user_brand_memberships.roles)` OR `user_brand_memberships.is_brand_admin = true` (never include `GENERAL`-only users or external `TRANSPORTER`s).``

``- **DOA Rules CRUD (`/api/v1/admin/doa`):**``

  ``- Validate every metadata UUID belongs to the brand and matches its expected `meta_key` (including parent-child validity for `return_type_id -> return_reason_id -> return_sub_reason_id`).``

  ``- Validate every `user_id` in `approver_sequence` is an eligible approver in the brand and block duplicate `user_id`s within the same sequence.``

  ``- Catch duplicate rule tuples (`uq_doa_rules_tuple`) and return `400 Bad Request` identifying the conflicting rule (LP-05).``

``- **Live Sequential Evaluator — `DoaService.resolveNextApprover(ticketContext, completedApproverIds)` (LP-05, LP-06):**``

  ``- Inputs: `brandId`, `regionId`, `returnTypeId`, `returnReasonId`, optional `returnSubReasonId`, optional `purchaseDurationId`, and numeric `initialValue`.``

  ``- **Step A (Slab Resolution):** Look up the brand's active `RETURN_VALUE` metadata item where `meta.min_value <= initialValue` AND `(meta.max_value IS NULL OR initialValue < meta.max_value)`.``

  ``- **Step B (Specificity Precedence):** Query live `doa_rules` matching `brand_id`, `region_id`, `return_type_id`, `return_reason_id`, `return_value_slab_id`, and where `(return_sub_reason_id = ticket.returnSubReasonId OR return_sub_reason_id IS NULL)` and `(purchase_duration_id = ticket.purchaseDurationId OR purchase_duration_id IS NULL)`. Pick the **most specific match** using deterministic priority:``

    ``1. Exact `return_sub_reason_id` + Exact `purchase_duration_id` (score 3)``

    ``2. Exact `return_sub_reason_id` + `purchase_duration_id IS NULL` (score 2)``

    ``3. `return_sub_reason_id IS NULL` + Exact `purchase_duration_id` (score 1)``

    ``4. Both `NULL` (score 0)``

  ``- **Step C (Mid-Flight Edit Safety — LP-06):** Iterate the matched rule's live `approver_sequence`, skip any `user_id` already in `completedApproverIds`, and return the next unapproved `user_id` (or `completed: true` if all are done).``

  ``- **Step D (Zero-Match Fallback — LP-05):** If no `RETURN_VALUE` slab matches OR no `doa_rules` match, resolve deterministically to the **original Brand Owner** (`brands.owner_email` -> `app_users.id`) with `fallbackToBrandAdmin: true` so tickets never stall in limbo.``

``- **Re-assignment Guard — `DoaService.validateReassignment(currentHistory, targetUserId)` (LP-05):**``

  ``- Block self-reassignment and cyclic re-assignments (`A -> B -> A`), and verify `targetUserId` is an approved internal user in the same brand.``

``- **Simulation Endpoint (`POST /api/v1/admin/doa/simulate`):**``

  ``- Accepts sample ticket parameters + numeric `initialValue` (and optional `completedApproverIds`) and returns: matched `RETURN_VALUE` slab label/range, matched rule ID (or `fallbackToBrandAdmin: true`), specificity tier, and full ordered approver list (names/emails).``

``- **Stage TAT Settings API (`/api/v1/admin/tat-settings`):**``

  ``- `GET`: Returns all 8 stages for the brand (with sensible defaults if not yet saved, ensuring `IN_TRANSIT` defaults `escalate_after_eta_only = true`).``

  ``- `PUT`: Bulk upserts all 8 stages with DTO validation (`threshold_hours > 0`, `escalation_interval_hours > 0`).``

``- Apply `SupabaseAuthGuard`, `TenantGuard`, `RolesGuard`, and `ReadOnlySuperAdminGuard` on all routes.``

`---`

``### 4. Angular Admin UI (`/admin/doa` & `/admin/settings/tat`)``

``Follow `docs/design/DESIGN_SYSTEM.md` (Stitch tokens, zero hardcoded hex colors, standalone components, Signals, `@if`/`@for`, `ChangeDetectionStrategy.OnPush`):``

``- **DOA Matrix Builder (`/admin/doa`):**``

  ``- Display each brand's custom **Group Aliases** (from Step 3A `metadata_group_settings`) as field and column labels (e.g., `"Belt"` if `REGION` is aliased).``

  ``- Table of configured DOA rules showing resolved metadata labels, `RETURN_VALUE` slab range, and ordered approver chips (`1 → 2 → ... → n`).``

  ``- Create/Edit modal with cascading dropdowns (`Return Type` -> `Return Reason` -> optional `Sub-Reason` with "Any"), `Region`, optional `Purchase Duration` (with "Any"), `Return Value` slab dropdown (showing label + min–max range), and an ordered reorderable (move up/down or drag) list of `1..n` eligible approvers.``

  ``- **"Test / Simulate DOA Match" Drawer:** Form to input sample parameters + numeric Return Value and preview the matched `RETURN_VALUE` slab, matched rule (or Brand Owner fallback badge), and resolved approver chain.``

``- **Stage TAT Settings (`/admin/settings/tat`):**``

  ``- Clean table for all 8 stages with `Threshold (Hours)` and `Escalation Repeat Interval (Hours)` numeric inputs.``

  ``- For `IN_TRANSIT`, display an explicit helper note: *"Escalates only after Transporter's Estimated Delivery Date passes."* with the `escalate_after_eta_only` toggle defaulting ON.``

`- Ensure all Add/Edit/Delete/Save controls are automatically disabled/hidden when Super Admin is in Read-Only mode.`

`---`

`### 5. Tests, Documentation Sync & Quality Gates`

``- **Jest (`apps/api`):** Achieve **90%+ coverage on `DoaService`** covering: `RETURN_VALUE` slab boundary matching, specificity precedence (4 tiers), exact duplicate rule rejection (`400`), mid-flight sequence edit skipping (`LP-06`), zero-match fallback to original Brand Owner (`LP-05`), cyclic/self re-assignment blocking, metadata delete protection blocking deletion of a metadata item linked to `doa_rules` (`409`), and Stage TAT Settings CRUD.``

``- **Vitest (`apps/web`):** Unit tests for DOA cascading form validators, approver sequence reordering, simulator result rendering, and TAT settings validation.``

``- Update `docs/architecture/loopholes_and_fixes_register.md` to mark **LP-05** and **LP-06** as `[FIXED]`, and update Step 4 in `docs/playbook/RevLog_2.0_10_Step_Playbook.md` to match this UUID-based spec.``

``- Run `npm run lint`, `npm run typecheck`, and `npm run test` — fix all errors before finishing.``

**Step 4 Verification Checklist (Before Proceeding):**

> * Create 2 DOA rules (e.g., 0–15,000 with 1 approver; 15,000–unbounded with 2 approvers). Try creating an overlapping rule (10,000–20,000) and verify it is rejected.  
> * Use the built-in **Simulate DOA Match** tool to test values with and without sub-reasons, plus a zero-match fallback to Brand Admin.  
> * Configure per-stage TAT thresholds (e.g., Approval \= 12h, Inspection \= 6h, Escalation Interval \= 4h) and verify they persist across page refresh.

### **Step 4A: DOA clone, searchable approvers, filter drawer, single-row TAT save, and Safari select fix**

###  	**Inputs / Documents to Attach in Antigravity IDE:**

* `GEMINI.md`  
  * `.agents/rules/revlog-standards.md`  
  * `docs/design/DESIGN_SYSTEM.md`  
  * `docs/architecture/technical_architecture_and_db.md`  
  * `docs/playbook/RevLog_2.0_10_Step_Playbook.md`

**Workable Deliverable:**Clean DOA list (no KPI cards, list-header CTAs, right-side Filter Drawer, Clone rule, searchable approver combobox, `"n approvers"`), single-row inline Stage TAT `PATCH` without `"Stage X"` prefixes, macOS/iPadOS Safari custom `<select>` styling.  
**Antigravity Prompt (Copy & Paste):**

Using the \`build-vertical-slice\` skill and following \`.agents/rules/revlog-standards.md\`, \`GEMINI.md\`, and \`docs/design/DESIGN\_SYSTEM.md\`, execute \*\*Step 4A (DOA Matrix & Stage TAT UX Refinements, Clone Rule, Right-Side Filter Drawer & macOS/iPadOS Safari Dropdown Fix)\*\* before we begin Step 5\.

\> \*\*Important Scope Note:\*\* Keep DOA matching parameters single-select, and keep mandatory parameters (\`region\_id\`, \`return\_type\_id\`, \`return\_reason\_id\`, \`return\_value\_slab\_id\`) required—only \`return\_sub\_reason\_id\` and \`purchase\_duration\_id\` remain optional ("Any"). Do NOT alter the \`doa\_rules\` or \`stage\_tat\_settings\` database table schemas.

\---

\#\#\# Task 1: Sync Project Documentation & Global UI Standards First  
Update these files so Steps 5–10 inherit these UI/UX conventions:  
1\. \*\*\`docs/design/DESIGN\_SYSTEM.md\` & \`.agents/rules/revlog-standards.md\`:\*\*  
   \- \*\*WebKit / Safari Custom Select Rule:\*\* Native \`\<select\>\` elements must use \`-webkit-appearance: none; appearance: none;\` with a custom theme-colored SVG chevron, \`min-height: var(--touch-target-min)\` (\`44px\`), Stitch surface/border tokens, and \`color-scheme: light\` / \`color-scheme: dark\` on the root theme selectors so macOS Safari and iPadOS Safari do not render glossy OS bevel dropdowns.  
   \- \*\*List-Header Primary CTA Standard:\*\* Primary creation CTAs (e.g., \`+ Add DOA Rule\`, \`+ Add Product\`, \`+ Create Return\`) must be placed inside the list/table section header bar—not floating in the top page hero where they can be mistaken for navigation tabs.  
   \- \*\*Right-Side Slide-Over Filter Drawer Standard:\*\* Any list view with 2+ filter criteria must use a dedicated \`Filter\` button (displaying an active filter count badge) in the list toolbar that opens a right-side slide-over drawer containing all filter fields plus \`Apply Filters\` and \`Clear\` buttons, rather than stacking inline dropdowns across the page.  
2\. \*\*\`GEMINI.md\`, \`docs/architecture/technical\_architecture\_and\_db.md\`, and \`docs/playbook/RevLog\_2.0\_10\_Step\_Playbook.md\`:\*\*  
   \- Insert \*\*Step 4A\*\* between Step 4 and Step 5 in the Roadmap and document the \`PATCH /api/v1/admin/tat-settings/:stage\` single-stage update endpoint and DOA Clone capability.

\---

\#\#\# Task 2: Fix macOS & iPadOS Safari Dropdown Styling Globally (\`apps/web/src/styles/theme.css\`)  
\- Set \`color-scheme: light;\` on \`:root, \[data-theme="light"\]\` and \`color-scheme: dark;\` on \`\[data-theme="dark"\]\` so native popup option menus match the active theme.  
\- Create/apply a global or shared \`.form-select\` / \`select\` base style across all Angular forms and modals:  
  \- \`-webkit-appearance: none; \-moz-appearance: none; appearance: none;\`  
  \- Background: \`var(--color-bg-elevated)\` (or \`var(--color-bg-surface)\`), border: \`1px solid var(--color-border)\`, text: \`var(--color-text-primary)\`, border-radius: \`var(--radius-md)\`, \`min-height: var(--touch-target-min)\` (\`44px\`), right padding \`2.5rem\` with a clean custom inline SVG chevron aligned vertically on the right, and brand focus ring on \`:focus-visible\`.  
  \- Verify every \`\<select\>\` in \`/admin/\*\` and \`/onboarding\` uses this clean styling with zero hardcoded hex colors.

\---

\#\#\# Task 3: Shared Right-Side Filter Drawer & Admin List-Header Retrofit (\`apps/web/src/app/shared/\`)  
1\. Build a reusable standalone \`\<app-filter-drawer\>\` component (\`OnPush\`, Signals, \`@if\`, accessible backdrop click & \`Escape\` close, smooth right-side slide-over panel, header title, projected filter form body, and sticky footer with \`Reset / Clear\` and \`Apply Filters\` buttons).  
2\. Retrofit existing Admin list screens (\`/admin/products\`, \`/admin/dealers\`, \`/admin/transporters\`, \`/admin/users\`, \`/admin/metadata\` where applicable) so:  
   \- Primary \`+ Add ...\` action buttons sit cleanly inside the list card/table header toolbar.  
   \- Multi-criteria filters open via the \`Filter\` button in \`\<app-filter-drawer\>\` instead of side-by-side inline dropdown bars (keep the text Search input inline in the list toolbar for instant lookup).

\---

\#\#\# Task 4: DOA Matrix UI & Functional Enhancements (\`/admin/doa\`)  
1\. \*\*Page Layout Cleanup:\*\*  
   \- Remove the top KPI/summary cards (Live DOA Rules count, Return Value Slabs, Zero-Match Guard cards).  
   \- Remove the redundant \`"Stage TAT Settings"\` navigation button from \`/admin/doa\`.  
   \- Move the \`"+ Add DOA Rule"\` CTA button inside the DOA Rules list section header toolbar (next to Search, \`Simulate DOA\`, and \`Filter\`).  
2\. \*\*Full-Parameter Right-Side Filter Drawer:\*\*  
   \- Replace the 2 inline filter dropdowns with a \`"Filter"\` button (showing active filter count badge) opening \`\<app-filter-drawer\>\`.  
   \- Support filtering the DOA rules list by \*\*all parameters\*\*: \`Region\`, \`Return Type\`, \`Return Reason\` (cascading when Return Type is selected), \`Return Sub-Reason\`, \`Purchase Duration\`, \`Return Value Slab\`, and \`Approver\` (searchable by user code/name/email).  
   \- Apply changes only when the user clicks \`"Apply Filters"\` (with a \`"Clear Filters"\` reset option).  
3\. \*\*Create / Edit DOA Rule Modal Updates:\*\*  
   \- Change the sequence counter badge from \`"n step(s)"\` to \`"n approver"\` (for 1\) / \`"n approvers"\` (for 0 or 2+), and update any \`"Add Step"\` label to \`"Add Approver"\`.  
   \- \*\*Search-and-Select Approver Combobox:\*\* Replace the native \`\<select\>\` (\`"Choose eligible approver..."\`) with a searchable input \+ dropdown list. Typing matches eligible approvers by \*\*User Code, Full Name, or Email\*\* (case-insensitive), hides users already added to \`approver\_sequence\`, displays \`Code • Full Name (Email)\` in each result row, and clicking a result appends that approver directly to the ordered list.  
4\. \*\*Clone DOA Rule Feature:\*\*  
   \- Add a \`"Clone"\` button on each row in the DOA rules table (hidden/disabled for Super Admin Read-Only mode).  
   \- Clicking \`"Clone"\` opens the Create DOA Rule modal pre-filled with the source rule's parameters and \`approver\_sequence\` (as a new rule with no \`id\`, modal title \`"Clone DOA Rule"\`).  
   \- Enforce validation comparing the form's current parameter tuple (\`region\_id\`, \`return\_type\_id\`, \`return\_reason\_id\`, \`return\_sub\_reason\_id\`, \`purchase\_duration\_id\`, \`return\_value\_slab\_id\`) against the cloned source rule: keep \`"Save DOA Rule"\` disabled (with a subtle helper hint: \*"Modify at least one matching parameter to save cloned rule"\*) until at least one parameter differs from the source rule.

\---

\#\#\# Task 5: Stage TAT Backend & UI Refinements (\`apps/api\` & \`/admin/settings/tat\`)  
1\. \*\*Backend Single-Row Update (\`apps/api/src/modules/doa/\`):\*\*  
   \- Add \`PATCH /api/v1/admin/tat-settings/:stage\` (with \`UpdateSingleStageTatDto\`: \`threshold\_hours\`, \`escalation\_interval\_hours\`, optional \`escalate\_after\_eta\_only\`, guarded by \`SupabaseAuthGuard\`, \`TenantGuard\`, \`RolesGuard\`, and \`ReadOnlySuperAdminGuard\`).  
   \- Upsert \*\*only that single \`(brand\_id, stage)\` row\*\* in \`stage\_tat\_settings\` and return \`{ success: true, data: updatedRow }\`.  
   \- Update \`packages/shared-types\` with \`UpdateSingleStageTatDto\`.  
2\. \*\*Frontend Stage TAT Table (\`/admin/settings/tat\`):\*\*  
   \- Remove the redundant \`"Back to DOA Matrix"\` button.  
   \- Remove the \`"Restore Defaults"\` button.  
   \- Remove the global \`"Save TAT Settings"\` button.  
   \- Remove all \`"Stage 2"\`, \`"Stage 3"\`, \`"Stage 3a"\`, etc. prefixes—display clean workflow stage names only:  
     \- \`Approval\`  
     \- \`Transporter Assignment\`  
     \- \`Pickup Pending\`  
     \- \`In Transit\`  
     \- \`Warehouse Receipt\`  
     \- \`Inspection\`  
     \- \`Closure Type Selection\`  
     \- \`Closure Settlement\`  
   \- Add a compact inline \`"Save"\` button on each stage row. The button stays disabled until that row's values differ from its last-saved state and pass validation (\`\> 0\`), calls \`PATCH /api/v1/admin/tat-settings/:stage\` for \*\*only that row\*\*, shows loading/saved feedback, and disables again once saved (disabled in Super Admin Read-Only mode).

\---

\#\#\# Task 6: Unit Tests & Quality Gates  
\- \*\*Jest (\`apps/api\`):\*\* Add unit tests for \`PATCH /api/v1/admin/tat-settings/:stage\` verifying single-row upsert, validation of \`threshold\_hours \> 0\`, and \`ReadOnlySuperAdminGuard\` \`403\` enforcement.  
\- \*\*Vitest (\`apps/web\`):\*\* Add/update unit tests for:  
  \- DOA Clone modal validation (Save disabled until at least 1 parameter changes from source rule).  
  \- Searchable approver combobox filtering by code/name/email and excluding already-selected approvers.  
  \- \`"n approvers"\` label rendering.  
  \- Right-side \`\<app-filter-drawer\>\` open/apply/reset behavior.  
  \- Stage TAT single-row dirty state enabling only that row's inline Save button and calling \`PATCH\` for that single stage.  
\- Run \`npm run lint\`, \`npm run typecheck\`, and \`npm run test\` — resolve all errors before finishing.

### **Step 4b: Admin UI Uniformity, Dealers/Transporters `Status`, Metadata Sidebar & Shimmer Skeletons**

### **Inputs / Documents to Attach in Antigravity IDE:**

* `GEMINI.md`  
* `.agents/rules/revlog-standards.md`  
* `.agents/skills/build-vertical-slice/SKILL.md`  
* `docs/design/DESIGN_SYSTEM.md`  
* `docs/architecture/technical_architecture_and_db.md`  
* `docs/playbook/RevLog_2.0_10_Step_Playbook.md`

**Antigravity Prompt (Copy & Paste):**  
Using the \`build-vertical-slice\` skill and following \`.agents/rules/revlog-standards.md\`, \`GEMINI.md\`, and \`docs/design/DESIGN\_SYSTEM.md\`, execute \*\*Step 4B (Admin UI Uniformity, Dealers/Transporters Active-Inactive Status, Metadata Left-Sidebar Redesign & Standardized Gradient Shimmer Skeletons)\*\* before we begin Step 5\.

\#\#\# Task 1: Sync All Project Documentation First  
Update these 6 files so Steps 5–10 inherit every Step 4B standard automatically:  
1\. \*\*\`docs/design/DESIGN\_SYSTEM.md\` & \`.agents/rules/revlog-standards.md\`:\*\*  
   \- \*\*Mandatory Gradient Shimmer Skeleton Standard:\*\* Never display raw \`"Loading..."\` text or generic spinners for API-backed data. Every table, dropdown/select, searchable combobox, modal form, and page shell MUST use the shared \`\<app-skeleton\>\` component with theme-aware CSS gradient shimmer animation (\`var(--color-bg-elevated)\` \-\> \`var(--color-border)\`, Light & Dark safe, respecting \`prefers-reduced-motion\`).  
   \- \*\*Uniform Directory Table Standard:\*\* All Admin list views (\`/admin/users\`, \`/admin/products\`, \`/admin/dealers\`, \`/admin/transporters\`, \`/admin/doa\`, \`/admin/metadata\`) must share the exact same compact toolbar (\`Search\`, \`Filter\` button with active count badge opening \`\<app-filter-drawer\>\`, record count badge, and primary CTA button inside the list header) with clean tabular rows—no redundant top KPI cards or inline role-toggle cards.  
   \- \*\*Grouped Settings Sidebar Standard:\*\* Multi-group configuration screens like \`/admin/metadata\` must use a left vertical grouped rail (\~250px on desktop, collapsible selector/drawer on tablet & mobile) rather than horizontal tabs nested inside top navigation tabs.  
2\. \*\*\`.agents/skills/build-vertical-slice/SKILL.md\`:\*\*  
   \- Under \*\*Step 5: Frontend (\`apps/web/\`)\*\*, add a mandatory requirement to use \`\<app-skeleton\>\` for every API-loading component (tables, dropdowns, comboboxes, modals) and follow the uniform Directory Table \+ \`\<app-filter-drawer\>\` pattern.  
3\. \*\*\`GEMINI.md\`, \`docs/architecture/technical\_architecture\_and\_db.md\`, and \`docs/playbook/RevLog\_2.0\_10\_Step\_Playbook.md\`:\*\*  
   \- Insert \*\*Step 4B\*\* between Step 4A and Step 5 in the Roadmap.  
   \- Document \`dealers.status BOOLEAN NOT NULL DEFAULT true\` and \`transporters.status BOOLEAN NOT NULL DEFAULT true\`, and lock their downstream behavior for Steps 5 & 7:  
     \- Inactive Dealers (\`status \= false\`) are hidden from new Return Creation dropdowns in Step 5 while preserving all historical return tickets.  
     \- Inactive Transporters (\`status \= false\`) are excluded from new regional assignments in Step 7 while still able to complete any already-assigned in-flight pickups.

\---

\#\#\# Task 2: Database Migration (\`supabase/migrations/\*\_step4b\_dealers\_transporters\_status.sql\`)  
\- \`ALTER TABLE dealers ADD COLUMN IF NOT EXISTS status BOOLEAN NOT NULL DEFAULT true;\`  
\- \`ALTER TABLE transporters ADD COLUMN IF NOT EXISTS status BOOLEAN NOT NULL DEFAULT true;\`  
\- Add composite indexes \`idx\_dealers\_brand\_status ON dealers (brand\_id, status)\` and \`idx\_transporters\_brand\_status ON transporters (brand\_id, status)\`.  
\- Verify existing RLS policies cover the new \`status\` columns cleanly (Brand Admins / Co-Brand Admins full CRUD; internal Business Users SELECT; Super Admin SELECT-only).

\---

\#\#\# Task 3: Shared Types & NestJS API Updates (\`packages/shared-types/\` & \`apps/api/\`)  
1\. \*\*Shared Types:\*\* Add \`status: boolean\` to Dealer and Transporter DTOs (create, update, response) and add \`status?: 'ALL' \| 'ACTIVE' \| 'INACTIVE'\` to Dealer, Transporter, and Product filter DTOs, plus \`minPrice\` / \`maxPrice\` to Product filter DTOs.  
2\. \*\*Products Filter Support (\`apps/api/src/modules/master-data/\`):\*\*  
   \- Ensure \`GET /api/v1/admin/products\` supports filtering by \`productTypeId\`, \`productGroupId\`, \`productCategoryId\`, \`minPrice\`, \`maxPrice\`, and \`status\` (\`ACTIVE\` / \`INACTIVE\`) alongside \`search\`.  
3\. \*\*Dealers & Transporters Status \+ Atomic Excel Bulk Template & Dump:\*\*  
   \- Support \`status\` in single-record CRUD (\`POST\`, \`PATCH\`) and add a lightweight status toggle support (\`PATCH /api/v1/admin/dealers/:id\` and \`/transporters/:id\`).  
   \- Support \`status\` query filtering in \`GET /api/v1/admin/dealers\` and \`GET /api/v1/admin/transporters\`.  
   \- Update \`exceljs\` \*\*Template\*\* and \*\*Bulk Dump\*\* exports for BOTH Dealers and Transporters to include a \`Status\` column (\`Active\` / \`Inactive\` Excel dropdown powered by \`\_Lookups\`), defaulting blank \`Status\` on new Template rows to \`Active\` and rejecting invalid values atomically in \`POST .../bulk\` (matching Products behavior 1-to-1).

\---

\#\#\# Task 4: Reusable Gradient Shimmer Skeleton System (\`apps/web/src/app/shared/components/skeleton/\`)  
1\. Add theme-aware shimmer keyframes and tokens in \`apps/web/src/styles/theme.css\` (using \`var(--color-bg-elevated)\` and \`var(--color-border)\`—zero hardcoded hex colors—and \`@media (prefers-reduced-motion: reduce)\` fallback).  
2\. Build a standalone \`\<app-skeleton\>\` component (\`OnPush\`, Signals) supporting reusable variants:  
   \- \`variant="table"\` (\`rows\`, \`columns\`) — renders shimmer rows matching exact directory table geometry.  
   \- \`variant="select"\` — renders a 44px shimmer bar replacing \`\<select\>\` or searchable comboboxes while options load from API.  
   \- \`variant="form"\` (\`fields\`) — renders label \+ input shimmer blocks inside modals/drawers.  
   \- \`variant="text"\` / \`variant="card"\` / \`variant="sidebar"\` — for badges, sidebar rails, and page shells.  
3\. \*\*Retrofit All Existing Screens (Steps 1–4A):\*\* Replace all raw \`"Loading..."\` strings and plain spinners across \`/admin/super\`, \`/admin/users\`, \`/admin/metadata\`, \`/admin/products\`, \`/admin/dealers\`, \`/admin/transporters\`, \`/admin/doa\`, \`/admin/settings/tat\`, \`/onboarding\`, and modal dropdowns/approver comboboxes with \`\<app-skeleton\>\`.

\---

\#\#\# Task 5: Admin Console UI Uniformity & Module Redesigns (\`apps/web/src/app/features/admin/\`)  
Follow \`docs/design/DESIGN\_SYSTEM.md\` (Stitch tokens, zero hardcoded hex colors, standalone components, Signals, \`@if\`/\`@for\`, \`OnPush\`, \`44px\` touch targets, Safari custom \`\<select\>\`):

1\. \*\*Products Right-Side Filter Drawer (\`/admin/products\`):\*\*  
   \- Add the \`Filter\` button (with active filter count badge) inside the Products list toolbar matching Dealers and Transporters.  
   \- Open \`\<app-filter-drawer\>\` containing: \`Product Type\` (using brand alias), \`Product Group\` (using brand alias), \`Product Category\` (using brand alias), \`Price Range\` (\`Min Price\` and \`Max Price\` numeric inputs), and \`Status\` (\`All\` / \`Active\` / \`Inactive\`), with \`Clear\` and \`Apply Filters\` buttons.

2\. \*\*Dealers & Transporters Active/Inactive Status (\`/admin/dealers\` & \`/admin/transporters\`):\*\*  
   \- Display a \`STATUS\` column with crisp \`Active\` / \`Inactive\` badges (matching \`/admin/products\`), allow toggling Active/Inactive (in the row action or Edit modal, disabled in Super Admin Read-Only mode), and add \`Status\` (\`All\` / \`Active\` / \`Inactive\`) into both right-side \`\<app-filter-drawer\>\` panels.

3\. \*\*Users & Roles Tabular Redesign (\`/admin/users\`):\*\*  
   \- \*\*Remove\*\* the 4 top KPI cards, the redundant status pill bar (\`ALL\`, \`PENDING\`, \`APPROVED\`, \`REJECTED\`), the \`Refresh Queue\` button, and the expanded inline role-toggle cards.  
   \- \*\*Adopt the exact \`/admin/dealers\` Directory Table layout:\*\*  
     \- If \`pendingCount \> 0\`, show a single compact subtle alert strip above the table (e.g., \*"X pending business user request(s) awaiting approval"\* with a quick \`"View Pending"\` button). Hide this strip completely when \`pendingCount \=== 0\`.  
     \- Single toolbar inside the list card: \`Search\` (code, name, email, dept), \`Filter\` button (with active count badge opening \`\<app-filter-drawer\>\` containing \`Status\`, \`Role\`, \`Region\`, and \`Brand Admin\` filters), and total \`User(s)\` count badge.  
     \- Clean compact table columns: \`CODE\`, \`USER & CONTACT\` (name, email, phone), \`REGION & DEPT\` (region badge, department/designation), \`STATUS\` (\`Pending\` / \`Approved\` / \`Rejected\` badge), \`ROLES & ACCESS\` (compact \`Brand Owner\` / \`Co-Brand Admin\` badge \+ role count/chips), and \`ACTIONS\` (\`Edit\` for approved/rejected, \`Review\` for pending).  
   \- \*\*Unified "Manage User" Modal:\*\* Clicking \`Edit\` or \`Review\` opens one clean modal containing:  
     \- Employee Profile fields (\`Code\`, \`Region\`, \`Department\`, \`Function\`, \`Designation\`).  
     \- If \`PENDING\`: prominent \`Approve\` / \`Reject\` actions.  
     \- \`Brand Admin Access\` toggle (locked with \`"Brand Owner"\` badge for the original brand owner).  
     \- Stage Write Roles checkboxes with \`GENERAL (Default — Read-Only Tracker)\` locked and always checked for approved users.  
     \- Disable all write controls automatically in Super Admin Read-Only mode.

4\. \*\*Metadata Left Vertical Sidebar \+ Uniform Table Redesign (\`/admin/metadata\`):\*\*  
   \- \*\*Remove\*\* the 9 wrapped horizontal pill tabs and \*\*remove\*\* the permanent inline \`"Add Entry"\` form card above the table.  
   \- \*\*Left Vertical Grouped Rail (\~250px on desktop; clean dropdown/drawer switcher on tablet & mobile):\*\*  
     \- \*\*Organization:\*\* \`Region\`  
     \- \*\*Return Classification:\*\* \`Return Types\`, \`Return Reasons\`, \`Return Sub-Reasons\`, \`Purchase Durations\`, \`Return Value Slabs\`  
     \- \*\*Product Catalog:\*\* \`Product Types\`, \`Product Groups\`, \`Product Categories\`  
     \- Each item displays the brand's configured \*\*Group Alias\*\* and active item count badge.  
   \- \*\*Right Uniform Directory Panel (matching \`/admin/dealers\`):\*\*  
     \- Header showing selected group's Alias, canonical key subtitle, and compact \`Edit Group Alias\` button.  
     \- Toolbar inside the list card: \`Search\`, \`Filter\` button (opening \`\<app-filter-drawer\>\` with \`Status\` \+ cascading \`Return Type\`/\`Return Reason\` filters when applicable), count badge, and primary \*\*\`+ Add \[Group Alias\]\`\*\* CTA button.  
     \- Clicking \`+ Add\` or \`Edit\` opens a clean \*\*Add / Edit Metadata Modal\*\* (preserving cascading Return Type \-\> Return Reason selector for Sub-Reasons, Min/Max Value slab inputs for Return Value Slabs, Description field, canonical validation, and \`409 Conflict\` delete-protection warning).

\---

\#\#\# Task 6: Unit Tests & Quality Gates  
\- \*\*Jest (\`apps/api\`):\*\* Add unit tests for \`dealers.status\` & \`transporters.status\` CRUD, filtering, and atomic Excel Bulk Upload/Dump \`Status\` validation, plus \`products\` price-range & status filtering.  
\- \*\*Vitest (\`apps/web\`):\*\* Add/update unit tests for:  
  \- \`\<app-skeleton\>\` rendering across \`table\`, \`select\`, and \`form\` variants.  
  \- \`/admin/products\` Filter Drawer (type/group/category/price range/status).  
  \- \`/admin/users\` tabular view \+ opening the Manage User modal (owner lock \+ \`GENERAL\` role lock).  
  \- \`/admin/metadata\` grouped left sidebar switching \+ opening the Add/Edit modal.  
\- Run \`npm run lint\`, \`npm run typecheck\`, and \`npm run test\` — resolve all errors before finishing.

### **Step 5: RevLog Tracker — iPad-First Return Creation Wizard, Atomic Bulk Items & Compressed Attachments**

> * **Recommended AI Pro Model:** Gemini 4 Carbon  
> * **Skill to Invoke:** build-vertical-slice  
> * **Inputs / Documents to Attach:**  
* GEMINI.md  
* .agents/rules/revlog-standards.md  
* .agents/skills/build-vertical-slice/SKILL.md  
* docs/brd/RevLog 2.0 \- Business Requirements Document (BRD).md *(Focus: FR-011 to FR-014)*  
* docs/architecture/technical\_architecture\_and\_db.md *(Section 3.3 & Section 4.4)*  
* docs/architecture/loopholes\_and\_fixes\_register.md *(Focus: LP-07, LP-08, LP-09)*  
* docs/design/DESIGN\_SYSTEM.md  
* docs/playbook/RevLog\_2.0\_10\_Step\_Playbook.md  
> * **Loopholes Addressed:** LP-07, LP-08, LP-09  
> * Workable output: 5-step iPad wizard (/tracker/create), custom BRD-RT-YYYYMMDD-001 atomic return codes, active-only Dealer/Product comboboxes, mandatory invoice fields, price \* qty pre-filled/overridable Return Value with unit\_price\_snapshot, atomic Bulk Item .xlsx validation, client-side compressed Supabase Storage uploads (5 files / 5 MB), live DOA routing, and Direct-to-Warehouse bypass (CLOSURE\_TYPE\_PENDING).

**Antigravity Prompt (Copy & Paste):**

``Using the `build-vertical-slice` skill and following `.agents/rules/revlog-standards.md`, `GEMINI.md`, and `docs/design/DESIGN_SYSTEM.md`, implement **Step 5 (iPad-First Return Creation Wizard, Atomic Bulk Item Upload & Compressed Storage Attachments)** in `/tracker/create`, fully aligned with our Step 2A–4B architecture.``

`### Task 1: Sync Project Documentation`

``Update `GEMINI.md`, `docs/architecture/technical_architecture_and_db.md`, `docs/architecture/loopholes_and_fixes_register.md`, and `docs/playbook/RevLog_2.0_10_Step_Playbook.md` to lock:``

``- Custom sequential `return_code` format: `{BRAND_3}-{RETURN_TYPE_2}-{YYYYMMDD}-{COUNTER}` (e.g., `SPT-SC-20261231-001`, daily IST reset per brand, 3-digit zero-padded auto-expanding to 4+ digits).``

``- `brands.brand_code VARCHAR(3)` and optional `custom_metadata.meta.short_code` (`2` uppercase alphanumeric chars) for `RETURN_TYPE`.``

``- Mandatory `invoice_number` and `invoice_date` for all initiated line items (`is_excess_item = false`), nullable at DB level only for future Step 8 warehouse excess items (`is_excess_item = true`).``

``- `return_tickets.calculated_value` alongside editable `initial_value`, plus `return_line_items.unit_price_snapshot`.``

``- Mark **LP-07**, **LP-08**, and **LP-09** as `[FIXED]` in `loopholes_and_fixes_register.md`.``

``### Task 2: Database Migration (`supabase/migrations/*_step5_return_tickets_core.sql`)``

`1. **Brand Short Code & Daily Return Counter:**`

   `` - `ALTER TABLE brands ADD COLUMN IF NOT EXISTS brand_code VARCHAR(3);` ``

   ``- Backfill existing brands cleanly using the first 3 uppercase alphanumeric characters of `brands.name` (padded with `'X'` if < 3 chars), then set `NOT NULL` and `CHECK (brand_code ~ '^[A-Z0-9]{3}$')`.``

   ``- Create `return_code_counters` (`brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE`, `counter_date DATE NOT NULL`, `last_seq INT NOT NULL DEFAULT 0`, `PRIMARY KEY (brand_id, counter_date)`).``

   ``- Create an atomic PostgreSQL function `next_return_code(p_brand_id UUID, p_return_type_code TEXT)` using `INSERT ... ON CONFLICT (brand_id, counter_date) DO UPDATE SET last_seq = return_code_counters.last_seq + 1 RETURNING last_seq` with `counter_date = (now() AT TIME ZONE 'Asia/Kolkata')::date`, returning `{brand_code}-{UPPER(p_return_type_code)}-{YYYYMMDD}-{lpad(seq, GREATEST(3, length(seq::text)), '0')}`.``

``2. **Create `return_tickets` (UUID Metadata FKs — `ON DELETE RESTRICT`):**``

   `` - `id UUID PRIMARY KEY DEFAULT gen_random_uuid()` ``

   `` - `brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE` ``

   ``- `return_code TEXT NOT NULL` (`UNIQUE (brand_id, return_code)`)``

   `` - `dealer_id UUID NOT NULL REFERENCES dealers(id) ON DELETE RESTRICT` ``

   `` - `region_id UUID NOT NULL REFERENCES custom_metadata(id) ON DELETE RESTRICT` ``

   `` - `return_type_id UUID NOT NULL REFERENCES custom_metadata(id) ON DELETE RESTRICT` ``

   `` - `return_reason_id UUID NOT NULL REFERENCES custom_metadata(id) ON DELETE RESTRICT` ``

   `` - `return_sub_reason_id UUID REFERENCES custom_metadata(id) ON DELETE RESTRICT` ``

   `` - `purchase_duration_id UUID REFERENCES custom_metadata(id) ON DELETE RESTRICT` ``

   `` - `return_value_slab_id UUID REFERENCES custom_metadata(id) ON DELETE RESTRICT` ``

   `` - `description TEXT` ``

   `` - `calculated_value NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (calculated_value >= 0)` ``

   `` - `initial_value NUMERIC(12,2) NOT NULL CHECK (initial_value >= 0)` ``

   `` - `final_closed_value NUMERIC(12,2) CHECK (final_closed_value IS NULL OR final_closed_value >= 0)` ``

   `` - `value_variance NUMERIC(12,2) GENERATED ALWAYS AS (CASE WHEN final_closed_value IS NULL THEN NULL ELSE final_closed_value - initial_value END) STORED` ``

   `` - `is_direct_to_warehouse BOOLEAN NOT NULL DEFAULT false` ``

   `` - `is_incomplete_return BOOLEAN NOT NULL DEFAULT false` ``

   `` - `current_stage TEXT NOT NULL CHECK (current_stage IN ('APPROVAL', 'TRANSPORT_ASSIGN', 'PICKUP_PENDING', 'IN_TRANSIT', 'WAREHOUSE_RECEIPT', 'INSPECTION', 'CLOSURE_TYPE_PENDING', 'CLOSURE_SETTLEMENT', 'CLOSED', 'REJECTED', 'CANCELLED'))` ``

   `` - `assigned_user_id UUID REFERENCES app_users(id) ON DELETE RESTRICT` ``

   `` - `assigned_transporter_id UUID REFERENCES transporters(id) ON DELETE RESTRICT` ``

   `` - `created_by UUID NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT` ``

   `` - `last_activity_at TIMESTAMPTZ NOT NULL DEFAULT now()` ``

   `` - `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`, `closed_at TIMESTAMPTZ` ``

   ``- Add composite indexes on `(brand_id, current_stage, last_activity_at DESC)`, `(brand_id, assigned_user_id, current_stage)`, and `(brand_id, dealer_id)`.``

``3. **Create `return_line_items` (LP-07 & LP-08):**``

   `` - `id UUID PRIMARY KEY DEFAULT gen_random_uuid()` ``

   `` - `ticket_id UUID NOT NULL REFERENCES return_tickets(id) ON DELETE CASCADE` ``

   `` - `brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE` ``

   `` - `product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT` ``

   ``- `product_code TEXT NOT NULL` *(snapshot of `products.code`)*``

   ``- `product_name TEXT NOT NULL` *(snapshot of `products.name`)*``

   `` - `unit_price_snapshot NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (unit_price_snapshot >= 0)` ``

   `` - `invoice_number TEXT` ``

   `` - `invoice_date DATE` ``

   `` - `is_excess_item BOOLEAN NOT NULL DEFAULT false` ``

   `` - `init_total_qty INT NOT NULL DEFAULT 0 CHECK (init_total_qty >= 0)` ``

   `` - `init_ok_qty INT NOT NULL DEFAULT 0 CHECK (init_ok_qty >= 0)` ``

   `` - `init_scrap_qty INT NOT NULL DEFAULT 0 CHECK (init_scrap_qty >= 0)` ``

   `` - `init_damaged_qty INT NOT NULL DEFAULT 0 CHECK (init_damaged_qty >= 0)` ``

   `` - `insp_total_qty INT CHECK (insp_total_qty IS NULL OR insp_total_qty >= 0)` ``

   `` - `insp_ok_qty INT CHECK (insp_ok_qty IS NULL OR insp_ok_qty >= 0)` ``

   `` - `insp_scrap_qty INT CHECK (insp_scrap_qty IS NULL OR insp_scrap_qty >= 0)` ``

   `` - `insp_damaged_qty INT CHECK (insp_damaged_qty IS NULL OR insp_damaged_qty >= 0)` ``

   `- **Strict Integrity Constraints:**`

     `` - `CHECK (init_ok_qty + init_scrap_qty + init_damaged_qty = init_total_qty)` ``

     `` - `CHECK (is_excess_item = true OR (init_total_qty > 0 AND invoice_number IS NOT NULL AND btrim(invoice_number) <> '' AND invoice_date IS NOT NULL))` ``

     `` - `CHECK (insp_total_qty IS NULL OR (insp_ok_qty + insp_scrap_qty + insp_damaged_qty = insp_total_qty))` ``

``4. **Create `ticket_attachments`, `ticket_stage_history`, and `ticket_activity_logs`:**``

   ``- `ticket_attachments`: `id UUID PK`, `ticket_id UUID FK CASCADE`, `brand_id UUID FK CASCADE`, `stage TEXT NOT NULL`, `file_name TEXT NOT NULL`, `file_type TEXT NOT NULL`, `file_size_bytes INT NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 5242880)`, `storage_path TEXT NOT NULL`, `uploaded_by UUID NOT NULL REFERENCES app_users(id)`, `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`.``

   ``- `ticket_stage_history`: `id UUID PK`, `ticket_id UUID FK CASCADE`, `brand_id UUID FK CASCADE`, `stage TEXT NOT NULL`, `assigned_to_user_id UUID REFERENCES app_users(id)`, `acted_by_user_id UUID REFERENCES app_users(id)`, `action TEXT NOT NULL`, `remarks TEXT`, `entered_at TIMESTAMPTZ NOT NULL DEFAULT now()`, `completed_at TIMESTAMPTZ`. Composite index on `(brand_id, ticket_id, entered_at DESC)`.``

   ``- `ticket_activity_logs`: `id UUID PK`, `ticket_id UUID FK CASCADE`, `brand_id UUID FK CASCADE`, `actor_user_id UUID REFERENCES app_users(id)`, `event_type TEXT NOT NULL`, `message TEXT NOT NULL`, `meta JSONB NOT NULL DEFAULT '{}'::jsonb`, `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`. Composite index on `(brand_id, ticket_id, created_at DESC)`.``

`5. **RLS & Private Storage Bucket:**`

   ``- Enable strict brand-isolated RLS on all new tables (internal approved users + Co-Brand Admins via `user_brand_memberships`; Super Admins `SELECT`-only; Transporters restricted to assigned tickets).``

   ``- Create private Supabase Storage bucket `revlog-attachments` (5 MB file size limit, allowed MIME types: `image/jpeg`, `image/png`, `image/webp`, `application/pdf`) with brand-scoped folder RLS enforcing `{brand_id}/...` isolation.``

``### Task 3: Shared Types (`packages/shared-types/`)``

``- Add DTOs/interfaces for `CreateReturnTicketDto`, `CreateReturnLineItemDto`, `ReturnTicketCreatedDto`, `BulkItemValidationResultDto`, `BulkItemErrorDto`, `SignedUploadUrlRequestDto`, `SignedUploadUrlResponseDto`, and `ConfirmAttachmentDto`.``

``### Task 4: NestJS API (`apps/api/src/modules/returns/` & `storage/`)``

``- **Metadata Delete-Protection Registration:** Register `return_tickets` (`region_id`, `return_type_id`, `return_reason_id`, `return_sub_reason_id`, `purchase_duration_id`, `return_value_slab_id`) in the Step 3A delete-protection registry so deleting any metadata used by a return throws `409 Conflict` (*"There are records found or linked to this metadata so it cannot be deleted"*).``

``- **RBAC:** Require `'INITIATOR' = ANY(user_brand_memberships.roles)` OR `user_brand_memberships.is_brand_admin = true` on all write endpoints (`POST`), block `GENERAL`-only users with `403`, and apply `ReadOnlySuperAdminGuard` (`403` for Super Admins).``

``- **Tracker Lookup Endpoints (`GET /api/v1/tracker/create-options` or scoped active endpoints):**``

  ``- `GET /api/v1/tracker/create-options`: Return **only** lightweight active Metadata groups + **Group Aliases** (including `RETURN_VALUE` slabs with `min_value`/`max_value` for live UI slab preview) — never dump `dealers` or `products` (which grow to lakhs of rows).``

  ``- `GET /api/v1/tracker/dealers/search?q=<query>&limit=10`: On-demand active Dealer search (`status = true`, returning initial 10 active dealers when `q` is empty, or top 10 ranked matches with resolved `regionLabel` as the user types with `800ms` debounce).``

  ``- `GET /api/v1/tracker/products/search?q=<query>&limit=5`: On-demand active Product search (`status = true`, returning top 5 ranked matches by Code/Name with `800ms` debounce once `>= 2` chars are typed, or immediately on `Enter`).``

`- **Bulk Items Excel Template & Atomic Validation:**`

  ``- `GET /api/v1/tracker/returns/bulk-items/template`: Generate `.xlsx` via `exceljs` with columns: `Invoice Number`, `Invoice Date (YYYY-MM-DD)`, `Product Code`, `Total Return Quantity`, `OK Qty`, `Scrap Qty`, `Damaged Qty` (plain-text `Product Code` without hidden `_Lookups` dropdowns so catalog size is unbounded, plus an `Instructions` sheet).``

  ``- `POST /api/v1/tracker/returns/bulk-items/validate`: Parse `.xlsx` and validate **every row atomically** using batched DB lookups of only the unique uploaded `Product Code`s (mandatory `Invoice Number`, valid mandatory `Invoice Date`, `Product Code` exists in brand's **active** products, positive integer `Total Return Quantity`, `OK + Scrap + Damaged === Total`). Return `{ valid: false, errors: BulkItemErrorDto[], items: [] }` if **any** row has an error, or `{ valid: true, errors: [], items: [...with product_id, product_name, unit_price, line_total] }` if 100% pass.``

``- **Create Return Endpoint (`POST /api/v1/tracker/returns`):**``

  ``- Validate `dealer_id` is an **active** brand dealer; pull `region_id` directly from the dealer record.``

  ``- Validate all metadata UUIDs belong to the brand (and `return_type_id -> return_reason_id -> return_sub_reason_id` parent-child consistency).``

  ``- Validate every line item: `product_id` belongs to brand and `status = true`, mandatory `invoice_number` & `invoice_date`, `init_total_qty > 0`, and `init_ok_qty + init_scrap_qty + init_damaged_qty === init_total_qty`.``

  ``- Compute `calculated_value = SUM(product.price * init_total_qty)` server-side and snapshot each product's `code`, `name`, and `price` into `return_line_items.unit_price_snapshot`.``

  ``- Resolve `return_value_slab_id` from active `RETURN_VALUE` slabs using `initial_value`.``

  ``- Derive 2-char `RETURN_TYPE` code (`meta.short_code` if set, else first letter of first two words if multi-word, else first two letters, uppercased) and call `next_return_code(brand_id, returnTypeCode)` for `return_code`.``

  ``- **Normal Flow (`is_direct_to_warehouse = false`):** Call `DoaService.resolveNextApprover(...)` to set `current_stage = 'APPROVAL'` and `assigned_user_id = firstApprover` (or original Brand Owner fallback if zero DOA rules match). Insert initial `ticket_stage_history` (`APPROVAL`) and `ticket_activity_logs` (`CREATED`, plus `VALUE_OVERRIDDEN` if `initial_value !== calculated_value`).``

  ``- **Direct-to-Warehouse Bypass (`is_direct_to_warehouse = true` — LP-09):** Auto-copy `init_total_qty`, `init_ok_qty`, `init_scrap_qty`, `init_damaged_qty` into `insp_*_qty` on every line item; set `current_stage = 'CLOSURE_TYPE_PENDING'`; set `assigned_user_id` to the brand's original Brand Owner (`brands.owner_email` -> `app_users.id`) so Brand Admin / Co-Brand Admins can assign CNAF/FOC/Warranty in Step 8; insert `ticket_stage_history` (`CLOSURE_TYPE_PENDING`) and automated `ticket_activity_logs` entries (`CREATED`, `DIRECT_TO_WAREHOUSE_BYPASS`, plus `VALUE_OVERRIDDEN` if applicable).``

``- **Storage Signed Upload URLs & Attachment Registration (`apps/api/src/modules/storage/`):**``

  ``- `POST /api/v1/tracker/storage/signed-upload-url`: Validate ticket belongs to brand, `fileSizeBytes <= 5242880`, allowed MIME type (`image/jpeg`, `image/png`, `image/webp`, `application/pdf`), and existing `ticket_attachments` count for `(ticket_id, stage)` is `< 5`. Generate signed Supabase Storage upload URL for `{brand_id}/{ticket_id}/{stage}/{uuid}-{sanitizedFilename}`.``

  ``- `POST /api/v1/tracker/returns/:ticketId/attachments`: Confirm uploaded file metadata into `ticket_attachments` (re-verifying the 5-file and 5 MB caps) and log `ATTACHMENT_ADDED` in `ticket_activity_logs`.``

``### Task 5: Angular iPad-First Return Creation Wizard (`apps/web/src/app/features/tracker/create-return/`)``

``Follow `docs/design/DESIGN_SYSTEM.md`, Stitch tokens (zero hardcoded hex colors), Safari custom `<select>`, `<app-skeleton>` shimmer loaders (zero plain `"Loading..."` text), `>= 44px` iPad touch targets, `ChangeDetectionStrategy.OnPush`, Signals, and `@if`/`@for`:``

``- Guard `/tracker/create` so only `INITIATOR` or Brand Admin / Co-Brand Admin can submit (if a `GENERAL`-only user or Super Admin in Read-Only mode opens it, display a clear read-only notice and disable submission).``

`- **5-Step Guided iPad Wizard** with a clean top progress stepper (desktop & iPad landscape/portrait friendly, sticky bottom Back/Next bar):`

  ``1. **Step 1 — Select Dealer:** Shows the initial 10 **active** dealers on open and filters via `800ms` debounced live API search (`>= 2` chars, or immediate on `Enter`, returning top 10 matches with stale-while-revalidate rendering so the list never flickers); selecting a dealer displays a crisp info card with its auto-pulled Region (labeled using the brand's custom `REGION` Group Alias), pickup address, and a `"Remove selected dealer"` button.``

  `2. **Step 2 — Invoices & Products:** Clean toggle between:`

     ``- **Manual Entry:** Add multiple line items using a single `800ms` debounced floating combobox **active** Product search bar (`>= 2` chars, or immediate on `Enter`, returning the top 5 matching products to select from without shifting layout), **mandatory** `Invoice Number` & `Invoice Date` inputs (with quick invoice-reuse helpers), `Total Qty`, `OK Qty`, `Scrap Qty`, `Damaged Qty`, and instant inline validation blocking `OK + Scrap + Damaged !== Total` (`LP-07`). Render the **Return Line Items** list **grouped by Invoice** showing total invoices added and product count + subtotal under each invoice, alongside running live `Calculated Value` (`SUM(price * total_qty)`).``

     ``- **Bulk Excel Upload:** Download `.xlsx` Template button + file upload dropzone calling `/bulk-items/validate`; if any row fails, render a scrollable row-and-column red error table (0 items imported); if all pass, populate the line items list with full preview so user can inspect before clicking Next.``

  `3. **Step 3 — Return Value & Classification:**`

     ``- **Return Value (`initial_value`):** Pre-filled automatically from `SUM(price * qty)` with a clear caption *"Auto-calculated reference: ₹X (editable before submission)"* and a live badge showing the matched `RETURN_VALUE` metadata slab (e.g., `Matched Slab: 50K - 1L`).``

     ``- Cascading dropdowns using brand **Group Aliases** (`Return Type` -> `Return Reason` -> optional `Return Sub-Reason`), optional `Purchase Duration`, and free-text `Description` (using `<app-skeleton>` while metadata loads).``

  `4. **Step 4 — Attachments (Local Compression & Preview — Zero Orphaned Files):**`

     ``- Install `browser-image-compression` in `apps/web`.``

     ``- Allow up to **5 files** (`<= 5 MB` each; JPEG/PNG/WebP/PDF). Automatically compress images client-side (showing before → after compressed size, e.g., `3.4 MB → 420 KB`), hold files in memory with in-app image thumbnail / PDF preview and remove button, and show clear limit warnings if exceeding 5 files or 5 MB.``

  `5. **Step 5 — Review & Submit:**`

     `- Clean summary card of Dealer, Region, Line Items count & total qty, Calculated vs. Final Return Value + matched slab, Classification, and queued Attachments count.`

     `- Prominent checkbox: **"This return is directly received at warehouse"** (with helper note explaining it bypasses Approval/Transport/Inspection and routes directly to Brand Admin for Closure Type assignment).`

     ``- **Atomic Submit Flow:** Clicking **Submit Return** calls `POST /api/v1/tracker/returns` -> if queued attachments exist, requests signed upload URLs, uploads each compressed file to Supabase Storage, and registers `ticket_attachments` (showing clean progress state) -> displays a confirmation screen with the generated **`return_code`** (e.g., `SPT-SC-20261231-001`), assigned stage, and `"Create Another Return"` / `"Back to Tracker"` actions.``

`### Task 6: Tests & Quality Gates`

``- **Jest (`apps/api`):** Unit tests covering:``

  ``- `next_return_code` format (`BRD-RT-YYYYMMDD-001`) and `RETURN_TYPE` 2-char derivation (multi-word, single-word, custom `short_code`).``

  ``- `ReturnsService.create`: active dealer/product enforcement, mandatory invoice number/date enforcement, `OK + Scrap + Damaged !== Total` rejection (`LP-07`), `calculated_value` + `unit_price_snapshot` + `VALUE_OVERRIDDEN` audit log (`LP-08`), normal DOA routing vs. Direct-to-Warehouse auto-copy (`insp_*_qty`) & `CLOSURE_TYPE_PENDING` routing to Brand Owner (`LP-09`).``

  `- Atomic Bulk Item Excel validation (0 items returned if 1 row has inactive/unknown Product Code, missing invoice date, or bad qty sum).`

  `- Storage signed URL 5-file and 5 MB cap enforcement.`

  ``- Metadata delete protection blocking deletion of metadata referenced by `return_tickets` (`409 Conflict`).``

  ``- RBAC blocking `GENERAL`-only users and Super Admin Read-Only mode (`403`).``

``- **Vitest (`apps/web`):** Unit tests for Wizard step validators (mandatory invoice fields, `OK + Scrap + Damaged == Total`), auto-calculated `initial_value` pre-fill + manual edit, bulk error table display, and 5-file attachment cap warning.``

``- Run `npm run lint`, `npm run typecheck`, and `npm run test` — resolve all errors before finishing.``

**Step 5 Verification Checklist (Before Proceeding):**

> * Open /tracker/create in iPad viewport (768x1024 / 1024x768) and create a return with 2 invoices and 3 products; verify OK+Scrap+Damaged validation blocks invalid sums.  
> * Test Bulk Excel item upload with 1 intentionally invalid SKU and 1 bad quantity sum; verify inline row errors highlight clearly, then fix and import.  
> * Upload a high-res photo (\>2 MB) and confirm frontend compression shrinks it before uploading to Supabase Storage; test the 5-file cap warning.  
> * Create a second return with **"Directly received at warehouse"** checked and confirm it lands directly in CLOSURE\_TYPE\_PENDING with insp\_\*\_qty pre-populated.

### **Step 6: Minimal Operational Dashboard, Search, Right-Side TAT Filters & Ticket Detail Audit Timeline**

> * **Recommended AI Pro Model:** Gemini 4 Neon  
> * **Skill to Invoke:** build-vertical-slice  
> * **Inputs / Documents to Attach:**  
  * GEMINI.md  
  * .agents/rules/revlog-standards.md  
  * .agents/skills/build-vertical-slice/SKILL.md  
  * docs/brd/RevLog 2.0 \- Business Requirements Document (BRD).md *(Focus: FR-009, FR-010, FR-021)*  
  * docs/architecture/technical\_architecture\_and\_db.md  
  * docs/design/DESIGN\_SYSTEM.md  
  * docs/playbook/RevLog\_2.0\_10\_Step\_Playbook.md  
> * **Workable Deliverable:** iPad-first /tracker dashboard with tappable stage KPI tiles, "My Action Items" toggle, \<app-filter-drawer\> (Date, Value, Stage, Region, Return Type, Searchable Assigned In-charge, TAT), \<app-skeleton\> loaders, /tracker/returns/:id detail view with invoice-grouped line items, signed attachment lightbox, and RBAC-guarded Activity Log & Comments timeline.

**Antigravity Prompt (Copy & Paste):**

``Using the `build-vertical-slice` skill and following `.agents/rules/revlog-standards.md`, `GEMINI.md`, and `docs/design/DESIGN_SYSTEM.md`, implement **Step 6 (Minimal Operational Dashboard, Search, TAT Filters & Ticket Detail Audit Timeline)** in `/tracker` and `/tracker/returns/:id`, fully aligned with our Step 2A–5 architecture.``

``> **Schema Note:** All 5 core ticket tables (`return_tickets`, `return_line_items`, `ticket_attachments`, `ticket_stage_history`, `ticket_activity_logs`) already exist from Step 5. Do NOT create unnecessary schema migrations. Use the exact Step 3A–5 column names (`dealers.code`, `return_line_items.product_code`, `unit_price_snapshot`, `return_tickets.calculated_value`, `initial_value`, `return_code`, and `user_brand_memberships.roles TEXT[]` / `is_brand_admin`).``

`---`

`### Task 1: Sync Project Documentation`

``- Update Step 6 in `docs/playbook/RevLog_2.0_10_Step_Playbook.md` to reflect the `<app-filter-drawer>` right-side filter standard, `<app-skeleton>` loaders, `GENERAL`-only read-only comment restriction, and `IN_TRANSIT` ETA-aware overdue calculation.``

`---`

``### Task 2: Shared Types (`packages/shared-types/`)``

`Add DTOs and interfaces for:`

``- `TrackerDashboardSummaryDto` (counts for `OPEN_TODAY`, `ASSIGNED_TO_ME`, `APPROVAL`, `TRANSPORT_ASSIGN`, `PICKUP_PENDING`, `IN_TRANSIT`, `WAREHOUSE_RECEIPT`, `INSPECTION`, `CLOSURE_PENDING` [sum of `CLOSURE_TYPE_PENDING` + `CLOSURE_SETTLEMENT`], `CLOSED`, `REJECTED`, plus overdue counts `GT_24H`, `GT_48H`, `STAGE_BREACHED`).``

``- `TrackerReturnListQueryDto` (`page`, `limit`, `search`, `dateFrom`, `dateTo`, `minValue`, `maxValue`, `stage`, `regionId`, `returnTypeId`, `assignedUserId`, `myActionItems`, `tatFilter`: `'GT_24H' | 'GT_48H' | 'STAGE_OVERDUE'`).``

``- `TrackerReturnListItemDto` (`id`, `return_code`, `dealer_name`, `dealer_code`, `region_name`, `return_type_name`, `current_stage`, `initial_value`, `calculated_value`, `assigned_user_id`, `assigned_user_name`, `assigned_user_phone`, `is_direct_to_warehouse`, `elapsed_total_hours`, `elapsed_stage_hours`, `stage_threshold_hours`, `is_stage_overdue`, `created_at`).``

``- `TrackerReturnDetailDto` (full ticket header with resolved metadata labels + brand Group Aliases, matched `RETURN_VALUE` slab, `Purchase Duration`, Dealer & Region details, line items grouped by `invoice_number` + `invoice_date` including `product_code`, `product_name`, `unit_price_snapshot`, `init_*_qty`, and `insp_*_qty`, stage-grouped `ticket_attachments` with 15-minute signed preview/download URLs, `ticket_stage_history` with per-stage elapsed hours, and chronological `ticket_activity_logs`).``

``- `CreateTicketCommentDto` (`comment: string`, trimmed non-empty, max 1000 chars).``

`---`

``### Task 3: NestJS Tracker Operational & Detail API (`apps/api/src/modules/returns/`)``

``Apply `SupabaseAuthGuard`, `TenantGuard`, `RolesGuard`, and `ReadOnlySuperAdminGuard` consistently. All read endpoints (`GET`) are accessible to approved internal brand users (including `GENERAL`, Co-Brand Admins, and Super Admins in Read-Only mode) strictly scoped to `brand_id`.``

``1. **TAT & Overdue Helper (`computeTicketTat`):**``

   ``- Load the brand's `stage_tat_settings` (falling back to the Step 4 defaults for any unconfigured stage).``

   ``- `elapsed_total_hours`: hours from `return_tickets.created_at` to `closed_at ?? now()`.``

   ``- `elapsed_stage_hours`: hours from the latest open `ticket_stage_history.entered_at` (fallback `return_tickets.last_activity_at` / `created_at`) to `now()` (0 or frozen for `CLOSED`/`REJECTED`/`CANCELLED`).``

   ``- `is_stage_overdue`: `false` for terminal stages (`CLOSED`, `REJECTED`, `CANCELLED`). For `IN_TRANSIT`, if `escalate_after_eta_only === true` and no ETA is recorded yet (Step 7 will populate ETA), evaluate safely to `false`. For all other active stages, evaluate `elapsed_stage_hours > threshold_hours`.``

``2. **`GET /api/v1/tracker/dashboard/summary`:**``

   ``- Return lightweight stage and overdue counts for the active `brand_id` (`OPEN_TODAY` using IST date boundary, `ASSIGNED_TO_ME` where `assigned_user_id === currentUser.id` and stage is non-terminal, each stage count with `CLOSURE_PENDING` aggregating `CLOSURE_TYPE_PENDING` + `CLOSURE_SETTLEMENT`, plus `GT_24H`, `GT_48H`, and `STAGE_BREACHED`). Zero heavy analytics or Excel exports.``

``3. **`GET /api/v1/tracker/returns`:**``

   ``- Paginated operational list (`page`, `limit`, default `limit = 20`, ordered by `last_activity_at DESC`).``

   ``- Search (`search`): case-insensitive match against `return_tickets.return_code`, `dealers.name`, or `dealers.code`.``

   ``- Filters: `dateFrom`, `dateTo`, `minValue`, `maxValue`, `stage` (support `'CLOSURE_PENDING'` mapping to `IN ('CLOSURE_TYPE_PENDING', 'CLOSURE_SETTLEMENT')` as well as individual stages), `regionId`, `returnTypeId`, `assignedUserId`, `myActionItems=true` (filters `assigned_user_id === currentUser.id` and active stages), and `tatFilter` (`GT_24H`, `GT_48H`, `STAGE_OVERDUE`).``

   ``- Include `assigned_user_phone` so the iPad UI renders clickable `tel:` call links.``

``4. **`GET /api/v1/tracker/returns/:id`:**``

   ``- Verify ticket belongs to active `brand_id` (`404` otherwise).``

   ``- Return full ticket detail: header with resolved metadata names (Region, Return Type, Return Reason, Sub-Reason, Purchase Duration, Return Value Slab) + brand `metadata_group_settings` aliases, Dealer details (`code`, `name`, `phone`, `address`), `calculated_value` & `initial_value` (with `is_value_overridden: initial_value !== calculated_value`), `return_line_items` (ordered by `invoice_date`, `invoice_number`, `product_code`), `ticket_stage_history` (with per-stage duration hours), chronological `ticket_activity_logs` (with actor names/codes), and `ticket_attachments` enriched with **15-minute signed URLs** (`createSignedUrl(storage_path, 900)`) from the private `revlog-attachments` bucket.``

``5. **`POST /api/v1/tracker/returns/:id/comments`:**``

   ``- **RBAC:** Blocked by `ReadOnlySuperAdminGuard` (`403` for Super Admins). Also verify the user has `is_brand_admin === true` OR at least one operational stage role (`INITIATOR`, `APPROVER`, `WAREHOUSE_INCHARGE`, `INSPECTION_INCHARGE`, `CLOSURE_CNAF`, `CLOSURE_FOC`, `CLOSURE_WARRANTY`) in `user_brand_memberships.roles`. Reject **`GENERAL`-only** users with `403 Forbidden` (*"General users have read-only access and cannot post comments"*).``

   ``- **Immutability Guard:** If `ticket.current_stage` is `'CLOSED'`, `'REJECTED'`, or `'CANCELLED'`, reject with `409 Conflict` (*"Cannot add comments to a closed or rejected return"*).``

   ``- Insert into `ticket_activity_logs` (`event_type: 'COMMENT'`, `actor_user_id`, `message: comment`) and update `return_tickets.last_activity_at = now()`.``

`---`

``### Task 4: Angular iPad-First UI (`apps/web/src/app/features/tracker/`)``

``Follow `docs/design/DESIGN_SYSTEM.md`, Stitch tokens (zero hardcoded hex colors), Safari custom `<select>`, reusable `<app-skeleton>` gradient shimmer loaders (zero `"Loading..."` text), reusable `<app-filter-drawer>`, `>= 44px` iPad touch targets, `ChangeDetectionStrategy.OnPush`, Signals, and `@if`/`@for`. Use Step 4A's clean stage labels (no `"Stage 2 / 3a"` prefixes): `Approval`, `Transporter Assignment`, `Pickup Pending`, `In Transit`, `Warehouse Receipt`, `Inspection`, `Closure Type Selection`, `Closure Settlement`, `Closed`, `Rejected`.``

``1. **Operational Dashboard (`/tracker`):**``

   ``- **Tappable KPI Count Tiles:** Responsive compact grid of KPI tiles (`Open Today`, `Assigned to Me`, `Stage Overdue`, `Approval`, `Transporter Assignment`, `Pickup Pending`, `In Transit`, `Warehouse Receipt`, `Inspection`, `Closure Pending`, `Closed`, `Rejected`) with `<app-skeleton variant="card">` while loading. Tapping any tile highlights it as active and filters the ticket list below (tapping again clears that tile filter).``

   `- **Uniform List Toolbar (Inside List Card Header):**`

     ``- Inline search input (`Search Return Code, Dealer Name, or Code...`).``

     ``- Quick `"My Action Items"` toggle pill.``

     ``- `Filter` button (with active filter count badge) opening `<app-filter-drawer>`.``

     `- Record count badge.`

     ``- Primary **`+ Create Return`** CTA button inside the list header toolbar (visible only to `INITIATOR` or Brand Admin / Co-Brand Admin; hidden/disabled for `GENERAL`-only users and Super Admin Read-Only mode).``

   ``- **Right-Side `<app-filter-drawer>`:**``

     ``- `Date Range` (`From` / `To`), `Value Range` (`Min` / `Max`), `Stage`, `Region` (labeled with brand's custom `REGION` alias), `Return Type` (labeled with brand's custom alias), `Assigned In-charge` (reusing the Step 4A searchable user combobox matching by User Code, Name, or Email), and `TAT Status` (`All`, `> 24 Hours`, `> 48 Hours`, `Stage Overdue`).``

     ``- Apply only on clicking **`Apply Filters`** (plus `Clear` button).``

   `- **Responsive Ticket List (Table on Desktop / Landscape iPad, High-Readability Cards on Portrait iPad / Phone):**`

     ``- Show `<app-skeleton variant="table">` while loading.``

     ``- Display: `Return Code`, `Dealer (Name & Code)`, `Region` & `Return Type`, `Stage` badge, `Initial Value`, `Assigned In-charge` with clickable `tel:` phone link, and color-coded **TAT Badge** (`var(--color-status-success)` / `var(--color-status-warning)` / `var(--color-status-danger)` when `is_stage_overdue` or `>48h`), plus a subtle `"Direct to Warehouse"` pill when applicable.``

     ``- Clicking any row/card navigates to `/tracker/returns/:id`.``

     ``- Clean pagination controls (`Previous` / `Next`, page indicator).``

``2. **Ticket Detail & Audit Timeline (`/tracker/returns/:id`):**``

   ``- Full `<app-skeleton>` loading state while fetching ticket details.``

   ``- **Header & Stage Progress Stepper:** Displays `return_code`, current stage badge, TAT overdue badge, Direct-to-Warehouse badge (if true), Dealer summary card (`code`, `name`, clickable `tel:` phone, address), and a clean horizontal/scrollable workflow progress stepper using clean stage labels.``

   `- **Value & Classification Summary:**`

     ``- Displays **Initial Return Value** alongside **Calculated Reference Value** (showing a subtle `"Manually Adjusted"` indicator when they differ), matched `RETURN_VALUE` slab badge, `Region`, `Return Type`, `Return Reason`, `Sub-Reason` (if set), `Purchase Duration` (if set), and `Description`—all labeled using the brand's custom **Group Aliases**.``

   `- **Invoices & Line Items Section:**`

     ``- Group line items cleanly by `Invoice #` & `Invoice Date`.``

     ``- Show `Product Code`, `Product Name`, `Unit Price` snapshot, `Initiated Qty` (`Total`, `OK`, `Scrap`, `Damaged`), and conditionally show `Inspected Qty` (`Total`, `OK`, `Scrap`, `Damaged`) whenever `insp_total_qty !== null` (such as on Direct-to-Warehouse tickets).``

   `- **Attachments Gallery & Lightbox Preview:**`

     ``- Grouped by stage (`Initiation`, etc.) with file thumbnails/icons and file sizes.``

     `- Tapping an image opens an in-app **Lightbox Modal** using the 15-minute signed URL (with Escape/backdrop close); tapping a PDF opens it cleanly in a new tab / preview viewer compatible with iPad Safari.`

   `- **Stage History & Chronological Activity Log / Comments Timeline:**`

     `- Stage History panel showing each stage entered, assigned user, action taken, and time spent in stage.`

     ``- Chronological **Activity Log & Comments** timeline showing system events (`CREATED`, `VALUE_OVERRIDDEN`, `DIRECT_TO_WAREHOUSE_BYPASS`, `ATTACHMENT_ADDED`) and user comments distinctly.``

     `- **Add Comment Box:** Shown only to users with operational stage roles or Brand Admin / Co-Brand Admin access when the ticket is open.`

       ``- For `GENERAL`-only users or Super Admin Read-Only mode: display a clean read-only notice (no active submit input).``

       ``- For `CLOSED` / `REJECTED` / `CANCELLED` tickets: show a locked `"Ticket is closed — comments are disabled"` banner.``

`---`

`### Task 5: Tests & Quality Gates`

``- **Jest (`apps/api`):** Unit tests covering:``

  ``- `GET /api/v1/tracker/dashboard/summary` counts (`OPEN_TODAY`, `ASSIGNED_TO_ME`, `CLOSURE_PENDING` aggregation, `STAGE_BREACHED`, and `IN_TRANSIT` returning `is_stage_overdue = false` when `escalate_after_eta_only = true` and no ETA exists).``

  ``- `GET /api/v1/tracker/returns` search (`return_code`, `dealer_name`, `dealers.code`) and filters (`dateFrom`/`dateTo`, `minValue`/`maxValue`, `stage`, `regionId`, `returnTypeId`, `assignedUserId`, `myActionItems`, `tatFilter`).``

  ``- `GET /api/v1/tracker/returns/:id` returning signed attachment URLs and rejecting cross-brand access (`404`).``

  ``- `POST /api/v1/tracker/returns/:id/comments`: succeeds for operational user / Co-Brand Admin, returns `403 Forbidden` for `GENERAL`-only user and Super Admin Read-Only mode, and returns `409 Conflict` when ticket is `CLOSED` or `REJECTED`.``

``- **Vitest (`apps/web`):** Unit tests covering:``

  ``- Dashboard KPI tile tap toggling active stage filter and `<app-filter-drawer>` apply/clear state signals.``

  `- TAT badge color/overdue rendering.`

  ``- Ticket detail value-override indicator, invoice grouping, and comment box hidden/disabled for `GENERAL`-only users and closed tickets.``

``- Run `npm run lint`, `npm run typecheck`, and `npm run test` — resolve all errors before finishing.``

### **Step 7: Sequential Live DOA Approval & Isolated Multi-Brand Transporter Portal**

> * **Recommended AI Pro Model:** Gemini 4 Carbon  
> * **Skill to Invoke:** build-vertical-slice  
> * **Inputs / Documents to Attach:**  
  * docs/brd/RevLog 2.0 \- Business Requirements Document (BRD).md (Focus: FR-015, FR-016)  
  * docs/architecture/technical\_architecture\_and\_db.md (Section 3.4)  
  * docs/architecture/loopholes\_and\_fixes\_register.md (Focus: LP-02, LP-10)  
  * Section 5 of this Playbook (Locked DDL for transport\_records & v\_transporter\_tickets)  
> * **Loopholes Addressed:** LP-02, LP-10

**Antigravity Prompt (Copy & Paste):**

``Using the `build-vertical-slice` skill, implement **Step 7 (Stage 2 Live DOA Approval & Stage 3 Isolated Multi-Brand Transporter Portal)**.``

``1. **Database Migration (`supabase/migrations/*_step7_approvals_and_transport.sql`):**``  
   ``- Create `ticket_approvals` (`id`, `ticket_id`, `brand_id`, `approver_id`, `sequence_order`, `action` CHECK IN `'APPROVED'`, `'REJECTED'`, `'REASSIGNED'`, `reassigned_to_user_id`, `remarks`, `acted_at`).``  
   ``- Create `transport_records` (`id`, `ticket_id UNIQUE`, `brand_id`, `transporter_id`, `pickup_person_name`, `pickup_person_mobile`, `pickup_vehicle_no`, `expected_pickup_date DATE`, `picked_up_at TIMESTAMPTZ`, `docket_number`, `total_boxes INT`, `total_weight_kg NUMERIC(10,2)`, `estimated_delivery_date TIMESTAMPTZ`, `updated_at`).``  
   ``- Create strictly isolated SQL view `v_transporter_tickets` joining `return_tickets`, `brands`, `dealers`, `transporters`, and `transport_records` exposing ONLY: `ticket_id`, `return_code`, `brand_id`, `brand_name`, `warehouse_address`, `dealer_name`, `dealer_address`, `dealer_phone`, `current_stage`, `transporter_id`, `transporter_email`, pickup/docket fields, and a JSON aggregation of product SKU + `init_total_qty` (ZERO `initial_value`, `return_reason`, `description`, or internal comments — LP-02).``

``2. **NestJS Stage 2 Approval Endpoints (`apps/api/src/modules/returns/`):**``  
   ``- `POST /api/v1/tracker/returns/:id/approve`: Verifies caller is current `assigned_user_id`. Logs approval, queries live `DoaService.resolveNextApprover()`. If another approver remains, updates `assigned_user_id`. If all approvers complete, closes `APPROVAL` stage TAT and evaluates Transporters where `ticket.region = ANY(transporters.regions)`:``  
     ``- If `count == 1`: Auto-assigns transporter, moves to `PICKUP_PENDING`.``  
     ``- If `count > 1` OR `count == 0`: Moves to `TRANSPORT_ASSIGN` assigned to Brand Admin.``  
   ``- `POST /api/v1/tracker/returns/:id/reject`: Mandatory remarks. Transitions ticket to terminal `REJECTED`, sets `closed_at = now()`, locks ticket (`409 Conflict` on any future mutation).``  
   ``- `POST /api/v1/tracker/returns/:id/reassign`: Mandatory `targetUserId` and `reason`. Uses `DoaService.validateReassignment()` (blocks A->B->A cycles), logs current approver as `REASSIGNED`, assigns delegate as next step; once delegate approves, live DOA resumes for remaining approvers.``

`3. **NestJS Stage 3 Transport & Isolated Transporter Endpoints:**`  
   ``- `POST /api/v1/tracker/returns/:id/assign-transporter` (Brand Admin only): Assigns a transporter covering the dealer's region and moves to `PICKUP_PENDING`.``  
   ``- `TransporterController` (`/api/v1/tracker/transporter/*`, strictly `TRANSPORTER` role):``  
     ``- `GET /tickets`: Queries `v_transporter_tickets` filtered by caller's authenticated email across ALL brands they are onboarded to (unified multi-brand pickup queue). Uses strict response DTO projection stripping any unlisted fields (LP-02).``  
     ``- `POST /tickets/:id/pickup-person`: Saves pickup person name, mobile, vehicle #, expected pickup date.``  
     ``- `POST /tickets/:id/docket`: Marks "Picked Up", saves docket #, total boxes, total weight, and `estimated_delivery_date`; closes `PICKUP_PENDING` TAT and transitions ticket to `IN_TRANSIT`.``

`4. **Angular UI:**`  
   `- **Approval Action Panel** on Ticket Detail (visible only to current assigned Approver): Approve, Reject (modal with mandatory remarks), Re-assign (business user picker + reason). Shows prior approvers' comments clearly.`  
   ``- **Transporter Assignment Panel** (Brand Admin): Lists eligible regional transporters. If **zero** transporters cover that region, displays an explicit warning banner: *"No transporter is mapped to region [X]. Please add this region to a Transporter in Admin Console, then return here to assign."* with a direct button to `/admin/transporters`.``  
   ``- **Isolated Transporter Dashboard (`/tracker/transporter`):** Auto-redirect `TRANSPORTER` users here on login (zero access to internal routes). Shows Brand badge, Dealer From-address, Warehouse To-address, product SKU/qty list, Pickup Person form, and Docket submission form.``

``5. **Tests:** Jest tests for sequential live DOA approval, mid-flight DOA edit, re-assignment cycle blocking, terminal rejection `409 Conflict`, zero-transporter handling, and strict `TransporterController` projection test verifying internal fields are never leaked. Mark LP-02 and LP-10 as `[FIXED]`.``

**Step 7 Verification Checklist (Before Proceeding):**

> * Test Approver 1 Re-assigning to another user, then completing approval through the live DOA chain.  
> * Test Approver Rejecting a ticket and confirm it becomes permanently read-only (409 Conflict).  
> * Test a ticket in the region with **zero** transporters: confirm the prompt directs you to Admin Console; add the region to a Transporter, come back, and assign it.  
> * Sign in with the Transporter's Google account: confirm they ONLY see their isolated pickup queue (with Brand name badge), enter Pickup Person details, submit Docket \+ Estimated Delivery Date, and verify the ticket moves to IN\_TRANSIT.

### **Step 8: Warehouse Receipt, Item-Level Inspection (Excess Items), Two-Step Closure & Admin Overrides**

> * **Recommended AI Pro Model:** Gemini 4 Carbon  
> * **Skill to Invoke:** build-vertical-slice  
> * **Inputs / Documents to Attach:**  
  * docs/brd/RevLog 2.0 \- Business Requirements Document (BRD).md (Focus: FR-017 to FR-020)  
  * Section 5 of this Playbook (Locked DDL for warehouse\_receipts & closure\_records)  
> * **Workable Deliverable:** Complete end-to-end return lifecycle from Creation to Closure, including Excess Products, Value Variance flagging, and Brand Admin Overrides.

**Antigravity Prompt (Copy & Paste):**

``Using the `build-vertical-slice` skill, implement **Step 8 (Stages 4, 5, 6 & Brand Admin Overrides)**.``

``1. **Database Migration (`supabase/migrations/*_step8_warehouse_inspection_closure.sql`):**``  
   ``- Create `warehouse_receipts` (`id`, `ticket_id UNIQUE`, `brand_id`, `received_by`, `received_at TIMESTAMPTZ`, `total_boxes_received INT`, `total_weight_kg NUMERIC(10,2)`, `ok_boxes INT`, `damaged_boxes INT`, `remarks TEXT`, `created_at`).``  
   ``- Create `closure_records` (`id`, `ticket_id UNIQUE`, `brand_id`, `closure_type` CHECK IN `'CNAF'`, `'FOC'`, `'WARRANTY'`, `'REJECT'`, `decided_by`, `decided_at`, `closure_incharge_id`, `credit_note_number TEXT`, `final_closed_value NUMERIC(12,2)`, `remarks TEXT`, `closed_at TIMESTAMPTZ`).``  
   `- Apply brand-isolated RLS policies (Super Admin Read-Only).`

``2. **NestJS Lifecycle & Override Endpoints (`apps/api/src/modules/returns/`):**``  
   ``- **Stage 4 — Warehouse Receipt (`POST /returns/:id/warehouse-receipt`):** Requires `WAREHOUSE_INCHARGE` or `BRAND_ADMIN`. Saves box-level receipt, closes `IN_TRANSIT`/`WAREHOUSE_RECEIPT` stage TAT, transitions ticket to `INSPECTION`.``  
   ``- **Stage 5 — Inspection (`POST /returns/:id/inspection`):** Requires `INSPECTION_INCHARGE` or `BRAND_ADMIN`. Updates `insp_total_qty`, `insp_ok_qty`, `insp_scrap_qty`, `insp_damaged_qty` for all existing line items (strict sum equality validation). Supports inserting **Excess Products** (`is_excess_item = true`, `invoice_number = NULL`, `init_*_qty = 0`, valid brand SKU, strict `insp_*_qty` sum check). Transitions ticket to `CLOSURE_TYPE_PENDING` assigned to Brand Admin.``  
   ``- **Stage 6a — Select Closure Type (`POST /returns/:id/closure-type`):** `BRAND_ADMIN` only. Selects `CNAF`, `FOC`, `WARRANTY`, or `REJECT`.``  
     ``- If `REJECT`: Sets ticket to terminal `REJECTED`, `closed_at = now()`, immutable.``  
     ``- Otherwise: Moves to `CLOSURE_SETTLEMENT` and notifies/assigns users holding the matching role (`CLOSURE_CNAF`, `CLOSURE_FOC`, or `CLOSURE_WARRANTY`).``  
   ``- **Stage 6b — Final Settlement (`POST /returns/:id/close`):** Requires matching Closure In-charge role or `BRAND_ADMIN`. Accepts `credit_note_number` (required for `CNAF`), `final_closed_value`, `remarks`, and up to 5 compressed attachments (e.g., Credit Note PDF). Updates `return_tickets.final_closed_value`, sets `current_stage = 'CLOSED'`, `closed_at = now()`. Variance (`final_closed_value - initial_value`) is calculated and returned (non-blocking).``  
   ``- **Admin Override (`POST /returns/:id/admin-override`):** `BRAND_ADMIN` only. Supports `action: 'STAGE_JUMP' | 'FORCE_CLOSE'`, `targetStage`, `markIncompleteReturn: boolean`, and mandatory `comment`. Logs full before/after diff in `ticket_activity_logs`.``  
   ``- Enforce `409 Conflict` across ALL mutation endpoints if `current_stage IN ('CLOSED', 'REJECTED')`.``

`3. **Angular iPad-First Stage Panels:**`  
   `- **Warehouse Panel:** Displays Transporter's docket #, box count, and weight side-by-side for cross-verification + box receipt form + 5-attachment compressed uploader.`  
   `- **Inspection Panel:** Consolidated list of all products across invoices showing Initiator's Initial OK/Scrap/Damaged next to Inspector's editable Final OK/Scrap/Damaged inputs + "Add Excess Product" modal + compressed uploader.`  
   `- **Two-Step Closure Panel:** Step 6a Type selector (Brand Admin); Step 6b Settlement form (Closure In-charge) showing live calculated Value Variance badge (non-blocking) + Credit Note PDF upload.`  
   `- **Admin Override Drawer:** Accessible only to Brand Admin on non-terminal tickets, requiring mandatory override comments.`

``4. **Tests:** Jest unit tests covering excess item creation, `insp_*` sum validation, two-step closure variance calculation, `409 Conflict` immutability, and Admin Override audit logging.``

**Step 8 Verification Checklist (Before Proceeding):**

> * Complete the full happy path on an active ticket: Warehouse Receipt → Inspection (modify quantities \+ add 1 Excess Product) → Brand Admin chooses CNAF → CNAF In-charge uploads Credit Note PDF & enters different Final Value (verify variance badge appears without blocking) → Close ticket.  
> * Verify the closed ticket is completely read-only and any API mutation returns 409 Conflict.  
> * Create a test ticket and use **Admin Override** to Force Close with Incomplete Return flagged; verify the Activity Log records the override and comment.

### **Step 9: Automated Notifications (Resend \+ Realtime Bell), Configurable TAT Escalations & Insights Views**

> * **Recommended AI Pro Model:** Gemini 4 Carbon  
> * **Skill to Invoke:** build-vertical-slice  
> * **Inputs / Documents to Attach:**  
  * docs/brd/RevLog 2.0 \- Business Requirements Document (BRD).md (Focus: FR-022, FR-023)  
  * docs/architecture/technical\_architecture\_and\_db.md (Section 3.4)  
  * docs/architecture/loopholes\_and\_fixes\_register.md (Focus: LP-11, LP-14, LP-15)  
  * Section 5 of this Playbook (Locked DDL for notifications & escalation tracking)  
> * **Loopholes Addressed:** LP-11, LP-14, LP-15

**Antigravity Prompt (Copy & Paste):**

``Using the `build-vertical-slice` skill, implement **Step 9 (Notifications, Configurable Stage TAT Escalations & RevLog Insights SQL Views)**.``

``1. **Database Migration (`supabase/migrations/*_step9_notifications_tat_insights.sql`):**``  
   ``- Create `notifications` (`id`, `brand_id`, `recipient_user_id`, `ticket_id`, `type`, `title`, `message`, `metadata JSONB`, `is_read BOOLEAN DEFAULT false`, `created_at`). Enable Supabase Realtime on `notifications` with RLS restricting users to their own `recipient_user_id`.``  
   ``- Add `last_escalated_at TIMESTAMPTZ` column to `return_tickets` to prevent duplicate escalation spam.``  
   `- Create dedicated read-only SQL views for the separate **RevLog Insights** module (LP-14):`  
     ``- `v_insights_ticket_summary`: Ticket metadata, dealer/region, initial vs. final closed value, value variance, total qty vs. inspected qty variance, excess item count, direct-to-warehouse & incomplete flags, total TAT hours.``  
     ``- `v_insights_stage_tat`: Stage-by-stage entered/exited timestamps, elapsed hours, configured threshold hours, and boolean `is_breached`.``

``2. **Resend Email Service (`apps/api/src/modules/notifications/`):**``  
   ``- Integrate Resend SDK using `RESEND_API_KEY` and `RESEND_FROM_EMAIL` (document SPF/DKIM DNS setup checklist in `docs/architecture/email_deliverability_checklist.md` — LP-15).``  
   ``- Build clean, responsive HTML email templates branded dynamically with the Brand's logo and `company_details`:``  
     `1. **Dealer Email #1 (Return Created):** Return ID + submitted product list.`  
     `2. **Dealer Email #2 (Pickup Person Assigned):** Pickup person name, mobile, vehicle #, expected pickup date.`  
     `3. **Dealer Email #3 (Return Closed / Rejected):** Closure type (CNAF/FOC/Warranty/Reject), Credit Note # (if CNAF), final closed value.`  
     `4. **Internal Action & Escalation Emails:** Stage assignment alerts (Approver, Transporter, Warehouse, Inspection, Closure) and Overdue TAT escalation alerts.`  
   ``- Wire event triggers into `ReturnsService` and `TransporterService` (non-blocking async dispatch with error logging so email outages never break ticket writes).``

``3. **Configurable TAT Escalation Engine (`apps/api/src/modules/tat/`):**``  
   ``- Endpoint `POST /api/v1/internal/tat/escalate` secured by `X-CRON-SECRET` header (one of the ONLY places permitted to use `SUPABASE_SERVICE_ROLE_KEY`).``  
   `- Logic (LP-11):`  
     ``- Fetch all non-terminal tickets (`current_stage NOT IN ('CLOSED', 'REJECTED')`) alongside each brand's `stage_tat_settings` and `transport_records.estimated_delivery_date`.``  
     ``- **If `current_stage = 'IN_TRANSIT'`:** Trigger escalation ONLY when `now() > estimated_delivery_date` AND (`last_escalated_at IS NULL` OR `now() - last_escalated_at >= escalation_interval_hours`).``  
     ``- **For all other active stages:** Trigger escalation when `elapsed_stage_hours >= stage.threshold_hours` AND (`last_escalated_at IS NULL` OR `now() - last_escalated_at >= stage.escalation_interval_hours`).``  
     ``- Send dual-channel alert (In-App `notifications` row + Resend email) to BOTH the Assigned In-charge and Brand Admin, then update `last_escalated_at = now()`.``  
   ``- Provide SQL snippet in migration comments to schedule `pg_cron` calling this endpoint every 30 minutes via `pg_net`.``

``4. **Angular Realtime Notification Bell (`apps/web/src/app/shared/components/notification-bell/`):**``  
   ``- Subscribe to Supabase Realtime inserts on `notifications` for the logged-in user. Display unread badge count, dropdown list with deep-link navigation to `/tracker/returns/:id`, and "Mark as read / Mark all read".``

``5. **Tests:** Jest unit tests for `TatService` (stage threshold breach, `IN_TRANSIT` before vs. after `estimated_delivery_date`, repeat interval deduplication). Mark LP-11, LP-14, LP-15 as `[FIXED]`.``

**Step 9 Verification Checklist (Before Proceeding):**

> * Add your Resend API key to apps/api/.env and test creating a return, assigning a pickup person, and closing a return—verify all 3 branded Dealer emails arrive.  
> * Keep two browser tabs open (Initiator & Approver); submit a return and confirm the Approver's in-app Notification Bell increments in real time without refreshing.  
> * Manually invoke POST /api/v1/internal/tat/escalate with your cron secret against a test ticket whose stage threshold or estimated\_delivery\_date is backdated in Dev DB; verify both Assigned In-charge and Brand Admin receive escalation alerts and a second immediate call does not send duplicates.

### **Step 10: GitHub Actions CI/CD, Vercel Dual-Project Deployment (Dev & Prod) & Go-Live Hardening**

> * **Recommended AI Pro Model:** Gemini 4 Carbon  
> * **Skill to Invoke:** build-vertical-slice  
> * **Inputs / Documents to Attach:**  
  * docs/architecture/technical\_architecture\_and\_db.md (Section 5\)  
  * docs/standards/engineering\_and\_code\_standards.md (Sections 4 & 5\)  
  * docs/architecture/loopholes\_and\_fixes\_register.md  
> * **Workable Deliverable:** Automated CI/CD pipeline deploying revlog-web and revlog-api to Vercel Dev (develop) and Prod (main) with Supabase migrations and full security sign-off.

**Antigravity Prompt (Copy & Paste):**

`Execute **Step 10 (CI/CD, Vercel Serverless Packaging, Dual Environment Setup & Final Security Audit)** for RevLog 2.0.`

`1. **Vercel Monorepo Deployment Configs:**`  
   ``- `apps/web/vercel.json`: SPA fallback rewrite (`/(.*) -> /index.html`), security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`), and proper cache headers for `manifest.webmanifest` and service worker assets.``  
   ``- `apps/api/vercel.json` & `apps/api/api/index.ts`: Serverless Express adapter for NestJS that caches the bootstrapped NestJS app instance across warm invocations, with CORS strictly restricted to configured `ALLOWED_ORIGINS` (Dev & Prod Vercel URLs).``

``2. **GitHub Actions CI/CD Pipeline (`.github/workflows/ci-cd.yml`):**``  
   ``- **On Pull Request (`develop`, `main`):** `npm ci` (cached) -> `npm run lint` -> `npm run typecheck` -> `npm run test:ci` (Vitest + Jest) -> Production build verification for both `apps/web` and `apps/api`.``  
   ``- **On Push to `develop` (Dev Environment):** Run full CI checks -> `supabase db push` to Dev Supabase project (using `DEV_SUPABASE_ACCESS_TOKEN` & `DEV_SUPABASE_PROJECT_REF`) -> deploy `revlog-api` & `revlog-web` to Vercel Preview/Dev.``  
   ``- **On Push to `main` (Prod Environment):** Run full CI checks -> `supabase db push` to Prod Supabase project (using `PROD_SUPABASE_ACCESS_TOKEN` & `PROD_SUPABASE_PROJECT_REF`) -> deploy `revlog-api` & `revlog-web` to Vercel Production.``

`3. **Security & Loophole Final Audit:**`  
   ``- Audit every controller in `apps/api` to verify:``  
     ``1. Zero `SUPABASE_SERVICE_ROLE_KEY` usage in user-facing routes (LP-01).``  
     ``2. `ReadOnlySuperAdminGuard` applied on all brand operational write routes.``  
     ``3. `TransporterController` strictly uses `v_transporter_tickets` and DTO projection (LP-02).``  
     ``4. All terminal `CLOSED`/`REJECTED` mutations throw `409 Conflict`.``  
   ``- Verify all `LP-01` through `LP-15` items in `docs/architecture/loopholes_and_fixes_register.md` are marked `[FIXED]`.``  
   ``- Generate `docs/deployment/vercel_github_setup_runbook.md` listing the exact GitHub Secrets and Vercel Environment Variables required for Dev and Prod.``

**Step 10 Verification Checklist (Go-Live Acceptance):**

> * Configure GitHub Secrets and Vercel Project Environment Variables for Dev and Prod using the generated runbook.  
> * Open a PR into develop and verify GitHub Actions runs green (Lint, Typecheck, Vitest, Jest, Build) and Vercel generates Preview URLs.  
> * Merge to develop, install the Dev URL as a Home Screen PWA on a physical iPad, and execute one full end-to-end return lifecycle test across Brand Admin, Initiator, Approver, Transporter, Warehouse, Inspection, and Closure roles.  
> * Merge to main for Production Go-Live and configure \`pg\_cron\` on Prod Supabase pointing to the Prod Vercel API escalation endpoint.

## **5\. Supplemental Locked SQL DDL Reference (Omitted & Updated Tables)**

Save this section into docs/playbook/RevLog\_2.0\_Locked\_DDL\_Addendum.sql so Antigravity uses exact, consistent column names across Steps 1, 2, 4, 5, 7, 8, and 9:

`-- 1. Super Admin Dynamic Allowlist (Step 1/2)`  
`CREATE TABLE super_admin_allowlist (`  
  `id UUID PRIMARY KEY DEFAULT gen_random_uuid(),`  
  `email TEXT UNIQUE NOT NULL,`  
  `added_by UUID REFERENCES app_users(id),`  
  `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`  
`);`

`-- 2. Stage TAT & Escalation Settings per Brand (Step 4)`  
`CREATE TABLE stage_tat_settings (`  
  `id UUID PRIMARY KEY DEFAULT gen_random_uuid(),`  
  `brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,`  
  `stage TEXT NOT NULL CHECK (stage IN (`  
    `'APPROVAL', 'TRANSPORT_ASSIGN', 'PICKUP_PENDING', 'IN_TRANSIT',`  
    `'WAREHOUSE_RECEIPT', 'INSPECTION', 'CLOSURE_TYPE_PENDING', 'CLOSURE_SETTLEMENT'`  
  `)),`  
  `threshold_hours INT NOT NULL CHECK (threshold_hours > 0),`  
  `escalation_interval_hours INT NOT NULL CHECK (escalation_interval_hours > 0),`  
  `escalate_after_eta_only BOOLEAN NOT NULL DEFAULT false,`  
  `updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),`  
  `UNIQUE (brand_id, stage)`  
`);`

`-- 3. Stage Attachments (Step 5)`  
`CREATE TABLE ticket_attachments (`  
  `id UUID PRIMARY KEY DEFAULT gen_random_uuid(),`  
  `ticket_id UUID NOT NULL REFERENCES return_tickets(id) ON DELETE CASCADE,`  
  `brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,`  
  `stage TEXT NOT NULL CHECK (stage IN ('INITIATION', 'WAREHOUSE', 'INSPECTION', 'CLOSURE')),`  
  `file_name TEXT NOT NULL,`  
  `file_type TEXT NOT NULL,`  
  `file_size_bytes INT NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 5242880),`  
  `storage_path TEXT NOT NULL,`  
  `uploaded_by UUID NOT NULL REFERENCES app_users(id),`  
  `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`  
`);`

`-- 4. Transport & Docket Records (Step 7)`  
`CREATE TABLE transport_records (`  
  `id UUID PRIMARY KEY DEFAULT gen_random_uuid(),`  
  `ticket_id UUID UNIQUE NOT NULL REFERENCES return_tickets(id) ON DELETE CASCADE,`  
  `brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,`  
  `transporter_id UUID NOT NULL REFERENCES transporters(id),`  
  `pickup_person_name TEXT,`  
  `pickup_person_mobile TEXT,`  
  `pickup_vehicle_no TEXT,`  
  `expected_pickup_date DATE,`  
  `picked_up_at TIMESTAMPTZ,`  
  `docket_number TEXT,`  
  `total_boxes INT CHECK (total_boxes IS NULL OR total_boxes > 0),`  
  `total_weight_kg NUMERIC(10,2) CHECK (total_weight_kg IS NULL OR total_weight_kg > 0),`  
  `estimated_delivery_date TIMESTAMPTZ,`  
  `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`  
`);`

`-- 5. Warehouse Box-Level Receipt (Step 8)`  
`CREATE TABLE warehouse_receipts (`  
  `id UUID PRIMARY KEY DEFAULT gen_random_uuid(),`  
  `ticket_id UUID UNIQUE NOT NULL REFERENCES return_tickets(id) ON DELETE CASCADE,`  
  `brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,`  
  `received_by UUID NOT NULL REFERENCES app_users(id),`  
  `received_at TIMESTAMPTZ NOT NULL DEFAULT now(),`  
  `total_boxes_received INT NOT NULL CHECK (total_boxes_received >= 0),`  
  `total_weight_kg NUMERIC(10,2) NOT NULL CHECK (total_weight_kg >= 0),`  
  `ok_boxes INT NOT NULL CHECK (ok_boxes >= 0),`  
  `damaged_boxes INT NOT NULL CHECK (damaged_boxes >= 0),`  
  `remarks TEXT,`  
  `created_at TIMESTAMPTZ NOT NULL DEFAULT now(),`  
  `CONSTRAINT chk_box_counts CHECK (ok_boxes + damaged_boxes = total_boxes_received)`  
`);`

`-- 6. Two-Step Closure Record (Step 8)`  
`CREATE TABLE closure_records (`  
  `id UUID PRIMARY KEY DEFAULT gen_random_uuid(),`  
  `ticket_id UUID UNIQUE NOT NULL REFERENCES return_tickets(id) ON DELETE CASCADE,`  
  `brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,`  
  `closure_type TEXT NOT NULL CHECK (closure_type IN ('CNAF', 'FOC', 'WARRANTY', 'REJECT')),`  
  `decided_by UUID NOT NULL REFERENCES app_users(id),`  
  `decided_at TIMESTAMPTZ NOT NULL DEFAULT now(),`  
  `closure_incharge_id UUID REFERENCES app_users(id),`  
  `credit_note_number TEXT,`  
  `final_closed_value NUMERIC(12,2),`  
  `remarks TEXT,`  
  `closed_at TIMESTAMPTZ`  
`);`

`-- 7. In-App Realtime Notifications (Step 9)`  
`CREATE TABLE notifications (`  
  `id UUID PRIMARY KEY DEFAULT gen_random_uuid(),`  
  `brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,`  
  `recipient_user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,`  
  `ticket_id UUID REFERENCES return_tickets(id) ON DELETE CASCADE,`  
  `type TEXT NOT NULL,`  
  `title TEXT NOT NULL,`  
  `message TEXT NOT NULL,`  
  `metadata JSONB NOT NULL DEFAULT '{}'::jsonb,`  
  `is_read BOOLEAN NOT NULL DEFAULT false,`  
  `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`  
`);`

## **6\. Optional Local Supabase DB Setup Guide**

While your primary workflow uses live **Dev** and **Prod** Supabase Cloud databases, you can spin up a local Dockerized Supabase stack at any time for offline schema experimentation without touching Cloud Dev:

> 1. **Prerequisites:** Install Docker Desktop and Supabase CLI (npm install \-g supabase).  
> 2. **Initialize & Start Local Stack:** From the monorepo root, run supabase init (if not already present) followed by supabase start. This boots local Postgres, Auth, Storage, Realtime, and Studio (default http\://localhost:54323).  
> 3. **Configure Local Google OAuth:** In supabase/config.toml, enable \[auth.external.google\], set enabled \= true, and point client\_id and secret to your Dev Google OAuth env variables (add http\://localhost:54321/auth/v1/callback to your Dev Google OAuth Authorized Redirect URIs).  
> 4. **Apply Migrations & Reset Cleanly:** Run supabase db reset to apply every file in supabase/migrations/ from scratch.  
> 5. **Switch App Env:** Point SUPABASE\_URL, SUPABASE\_ANON\_KEY, and SUPABASE\_SERVICE\_ROLE\_KEY in apps/api/.env and apps/web/src/environments/environment.ts to the local keys printed by supabase status. Switch back to your Dev Cloud URL/keys whenever ready to push via supabase db push.