# RevLog 2.0 — Visual Design System & Stitch Mapping (`DESIGN_SYSTEM.md`)

**Design System Identity:** `"RevLog 2.0 Precision Operations"`  
**Connected Stitch Reference Project:** `RevLog 2.0` (`projects/8258994967153389184`)  
**Canonical Token Implementation:** `apps/web/src/styles/theme.css`, `apps/web/tailwind.config.js`, `apps/web/src/styles.css`

---

## 1. Governance Principle — "Stitch as Visual Reference Only"

> **CRITICAL RULE:** The connected Google Stitch project (`RevLog 2.0`) is strictly our **visual and UX reference** (color palette, typography, spacing, border radii, elevation, navigation pills, KPI cards, data tables, status chips, and Desktop / Tablet / Phone responsive layouts).
>
> **Locked functional requirements in `GEMINI.md`, `.agents/rules/revlog-standards.md`, the Client BRD, and `RevLog_2.0_10_Step_Playbook.md` ALWAYS override Stitch mockups.** Never copy Stitch screen copy, columns, or controls blindly when they conflict with RevLog 2.0's locked architecture (e.g., zero product pricing in schema, strict Google Sign-In only, Super Admin Read-Only Brand Switcher + `ON_HOLD` lockout, multi-brand/multi-region Transporters via `v_transporter_tickets`, Two-Step ticket-level Closure, `44px` minimum iPad touch targets, and zero hardcoded hex colors in Angular components).

---

## 2. Aesthetic Direction

**RevLog 2.0 Precision Operations** uses a calm, number-driven, operational fintech aesthetic tailored for rapid scannability across Desktop Admin consoles (`/admin/*`) and iPad/Mobile field & warehouse surfaces (`/tracker/*`):

* **High-Contrast Operational Anchors:** Deep obsidian (`#1A1A1A` in Light / `#E5E2E1` in Dark) anchors primary pill CTAs and active navigation states, paired with vibrant vermilion orange (`#F25C2A`) for the RevLog brand mark, focus accents, and hero queue cards (`#AE3200` Light / `#BB3600` Dark).
* **Tonal Surface Layering (Minimal Shadow):** Depth is created through crisp white (`#FFFFFF`) or charcoal (`#1A1C1C`) `rounded-xl` (`20px`) cards resting over a soft neutral canvas (`#F4F4F4` Light / `#121414` Dark), separated by `1px` hairline borders (`var(--color-border)`) rather than heavy drop shadows.
* **Tabular Monospace Precision:** Ticket codes (`RL-2026-0001`), SKUs, dealer codes, emails, SLA timers, counts, and currency figures use `'Spline Sans Mono'` with `font-variant-numeric: tabular-nums` so columns align cleanly without jitter.
* **Dual-Theme Parity & Accessibility:** Every surface, text hierarchy, border, and status badge adapts automatically between `[data-theme="light"]` and `[data-theme="dark"]` while preserving WCAG AA contrast (`>= 4.5:1` body text, `>= 3:1` UI boundaries) and `--touch-target-min: 44px`.

---

## 3. Visual Tokens (`apps/web/src/styles/theme.css`)

Angular templates and component stylesheets **must never contain hardcoded hex values** (`#...`). Always consume semantic CSS custom properties via Tailwind classes (`bg-surface`, `text-primary`, `border-border`, `bg-accent`, etc.) or `var(--color-*)`.

### 3.1 Color Palette (Light & Dark Modes)

| CSS Custom Property | Tailwind Utility | Light Mode (`[data-theme="light"]`) | Dark Mode (`[data-theme="dark"]`) | Stitch Token Origin & Usage |
| :--- | :--- | :--- | :--- | :--- |
| `--color-bg-app` | `bg-app` | `#f4f4f4` | `#121414` | `surface` / `background` — Root canvas behind cards |
| `--color-bg-surface` | `bg-surface` | `#ffffff` | `#1a1c1c` | `surface-container-lowest` (Light) / `surface-container-low` (Dark) — Primary cards, header bar, modals |
| `--color-bg-elevated` | `bg-elevated` | `#f8f8f8` | `#282a2b` | `surface-container-low` / `surface-container-high` — Table headers, nested panels, pill tracks, inputs |
| `--color-bg-container` | `bg-container` | `#eeeeee` | `#1e2020` | `surface-container` — Secondary well / skeleton / subtle hover fill |
| `--color-border` | `border-border` | `#e5e7eb` | `#444748` | `outline-variant` — `1px` card, divider, and table row hairlines |
| `--color-border-strong` | `border-border-strong` | `#747878` | `#8e9192` | `outline` — Emphasized input focus/hover borders and subtle icons |
| `--color-text-primary` | `text-primary` | `#1a1c1c` | `#e2e2e2` | `on-surface` — Headings, primary table values, active labels |
| `--color-text-secondary` | `text-secondary` | `#5b5f60` | `#c4c7c7` | `on-surface-variant` — Supporting copy, table metadata, inactive nav items |
| `--color-text-muted` | `text-muted` | `#6b7071` | `#9ca3af` | Muted captions, column headers, helper hints (WCAG AA compliant) |
| `--color-brand-primary` | `bg-brand` / `text-brand` | `#1a1a1a` | `#e5e2e1` | `primary` — Obsidian pill CTA & active navigation pill fill |
| `--color-brand-hover` | `hover:bg-brand-hover` | `#2f3131` | `#ffffff` | `primary-container` — Primary CTA hover state |
| `--color-brand-contrast` | `text-brand-contrast` | `#ffffff` | `#1c1b1b` | `on-primary` — Text/icon foreground inside primary CTA & active pills |
| `--color-accent` | `bg-accent` / `text-accent` | `#f25c2a` | `#ff784e` | `brand-orange` — Circular brand icon badge, focus ring, active accent |
| `--color-accent-contrast` | `text-accent-contrast` | `#ffffff` | `#1c1b1b` | Foreground icon/text over `--color-accent` |
| `--color-accent-hero` | `bg-accent-hero` | `#ae3200` | `#bb3600` | `secondary` / `secondary-container` — Hero Queue / Action-Required KPI card fill |
| `--color-accent-hero-contrast` | `text-accent-hero-contrast` | `#ffffff` | `#ffddd3` | `on-secondary` — Foreground text/numerals on Hero KPI cards |
| `--color-status-ok` | `text-status-ok` | `#15803d` | `#4ade80` | `APPROVED`, `CLOSED`, `IN SLA`, `VERIFIED` indicator dot & accent |
| `--color-status-ok-bg` | `bg-status-ok-bg` | `#dcfce7` | `rgba(21, 128, 61, 0.24)` | Positive status pill background |
| `--color-status-ok-fg` | `text-status-ok-fg` | `#14532d` | `#bbf7d0` | High-contrast positive badge label |
| `--color-status-warn` | `text-status-warn` | `#b45309` | `#fbbf24` | `PENDING`, `ON_HOLD`, `>24H TAT`, Read-Only warning indicator |
| `--color-status-warn-bg` | `bg-status-warn-bg` | `#fef3c7` | `rgba(180, 83, 9, 0.26)` | Warning / Pending / On-Hold pill & banner background |
| `--color-status-warn-fg` | `text-status-warn-fg` | `#78350f` | `#fde68a` | High-contrast warning badge & banner text |
| `--color-status-danger` | `text-status-danger` | `#ba1a1a` | `#ffb4ab` | `REJECTED`, `>48H OVERDUE`, validation error indicator |
| `--color-status-danger-bg` | `bg-status-danger-bg` | `#ffdad6` | `#93000a` | Error / Rejected / Overdue pill & alert background |
| `--color-status-danger-fg` | `text-status-danger-fg` | `#93000a` | `#ffdad6` | High-contrast danger badge & alert text |
| `--color-status-info` | `text-status-info` | `#0369a1` | `#38bdf8` | Informational state (`IN_TRANSIT`, Super Admin governance badge, iOS A2HS banner) |
| `--color-status-info-bg` | `bg-status-info-bg` | `#e0f2fe` | `rgba(3, 105, 161, 0.26)` | Informational pill & banner background |
| `--color-status-info-fg` | `text-status-info-fg` | `#0c4a6e` | `#bae6fd` | High-contrast informational text |

### 3.2 Typography Scale & Font Families

Loaded via Google Fonts in `apps/web/src/index.html`:
* **Display & Headline (`--font-display` / `font-display`, `font-headline`):** `'Wix Madefor Display', sans-serif` (`600`, `700`) — geometric clarity for KPI figures and page titles.
* **Title, Body & Label (`--font-sans` / `font-body`, `font-title`, `font-label`):** `'Radio Canada Big', sans-serif` (`400`, `500`, `600`) — crisp operational legibility at compact table sizes.
* **Monospace (`--font-mono` / `font-mono`):** `'Spline Sans Mono', monospace` (`500`) with `tabular-nums` — return codes, SKUs, dealer codes, GSTINs, emails, timestamps, and currency.
* **Iconography:** Google `Material Symbols Outlined` (`20px` standard, `18px` inline pill/button, `16px` table metadata).

| Token | Size / Line-Height | Weight / Tracking | Typical Usage |
| :--- | :--- | :--- | :--- |
| `text-display-lg` | `38px / 44px` (`28px / 34px` mobile) | `700` / `-0.75px` | Hero KPI numerals |
| `text-headline-lg` | `28px / 34px` | `600` / `-0.5px` | Primary page headings & secondary KPI card numerals |
| `text-headline-md` | `22px / 28px` | `600` / `-0.25px` | Section headings, modal titles |
| `text-headline-sm` | `18px / 24px` | `600` / `0px` | Card headers |
| `text-title-md` | `16px / 22px` | `600` / `0px` | Sub-card titles, prominent row titles |
| `text-body-md` | `14px / 20px` | `400` / `0px` | Default body text, form inputs, table cells |
| `text-body-sm` | `12px / 16px` | `400` / `0px` | Secondary captions, timestamps, helper text |
| `text-label-lg` | `14px / 20px` | `500` / `0.1px` | Pill buttons, navigation links, form field labels |
| `text-label-sm` | `12px / 16px` | `500` / `0.2px` | Uppercase column headers (`tracking-wider`), status chips |
| `text-mono-md` | `13px / 18px` | `500` / `0px` | Return IDs (`RL-2026-0001`), SKUs, currency amounts |
| `text-mono-sm` | `12px / 16px` | `500` / `0px` | Dealer codes, emails, SLA timers, role keys |

### 3.3 Shape, Spacing, Elevation & Ergonomics

* **Border Radii:**
  * `--radius-sm`: `6px` (`0.375rem`) — inline code/role tags
  * `--radius-md`: `12px` (`0.75rem`) — compact form inputs & dropdowns
  * `--radius-lg`: `14px` (`0.875rem`) — nested sub-cards, table wrappers, banners
  * `--radius-xl`: `20px` (`1.25rem`) — outer bento KPI cards, main content containers, auth/onboarding cards
  * `--radius-full`: `9999px` — **all** primary/secondary action buttons, top navigation pills, status badges, search bars, and avatar circles
* **Spacing Rhythm:** `4px` (`gutter-xs`), `8px` (`gutter-sm`), `16px` (`gutter-md`), `20px` (`gutter-lg`), `24px` (`gutter-xl` / page padding), `32px` (`section`). Max container width: `1440px` (`max-w-[1440px]`) on `/admin/*`, `max-w-6xl` on `/tracker/*`.
* **Elevation & Motion:** Hairline `1px solid var(--color-border)` with subtle `--shadow-card` (`0 1px 2px rgba(0, 0, 0, 0.04)`). State transitions use `120ms ease-out`; modal/drawer entrances use `220ms cubic-bezier(0.2, 0, 0, 1)`.
* **Touch Targets (LP-12 Override):** `--touch-target-min: 44px` (`min-h-touch min-w-touch`). Even where Stitch mockups depict `24px`–`40px` compact buttons, RevLog 2.0 enforces `>= 44px` interactive hit areas across `/tracker/*` and shared shell controls for iPad usability.

---

## 4. Reusable UI Primitives (`apps/web/src/styles.css`)

Shared CSS component classes built strictly on theme tokens for consistent reuse across Steps 1–10:

1. **Top App Shell Header:** Sticky `bg-surface` bar with `1px` bottom border, circular `bg-accent` (`36px`) brand icon (`package_2`), `Wix Madefor Display` title, horizontal pill navigation (`rounded-full`, active item filled with `bg-brand text-brand-contrast`), surface switcher pill (`/admin` <-> `/tracker`), Super Admin Read-Only Brand Switcher, Light/Dark `app-theme-toggle`, and user profile chip. Below `md`, navigation collapses cleanly into a horizontal scrollable pill strip with `44px` touch height.
2. **Cards (`.rl-card`, `.rl-card-hero`):**
   * `.rl-card`: `bg-surface border border-border rounded-xl p-5 sm:p-6 shadow-card`.
   * `.rl-card-hero`: `bg-accent-hero text-accent-hero-contrast rounded-xl p-5 sm:p-6` — reserved for the single primary "Action Required / Pending Queue" metric per screen.
3. **Buttons (`.rl-btn-primary`, `.rl-btn-secondary`, `.rl-btn-danger`, `.rl-btn-ghost`):** Pill-shaped (`rounded-full`), `min-h-touch` (`44px`), `px-5`, `text-label-lg`, `inline-flex items-center justify-center gap-2`, `120ms` hover/active transition, `disabled:opacity-50`.
4. **Status Badges (`.rl-badge`, `.rl-badge-ok`, `.rl-badge-warn`, `.rl-badge-danger`, `.rl-badge-info`, `.rl-badge-neutral`):** Pill chip (`rounded-full px-2.5 py-1 text-label-sm inline-flex items-center gap-1.5`) with leading `6px` status dot.
5. **Form Controls (`.rl-input`, `.rl-label`, `.form-select`):** `min-h-touch`, `rounded-lg`, `bg-elevated` or `bg-surface`, `border border-border`, focus ring `focus:border-accent focus:ring-2 focus:ring-accent/20`.
   * **WebKit / Safari Custom Select Rule:** Native `<select>` elements must use `-webkit-appearance: none; -moz-appearance: none; appearance: none;` with a theme-colored inline SVG chevron (`var(--select-chevron)`), `min-height: var(--touch-target-min)` (`44px`), `padding-right: 2.5rem`, Stitch surface/border tokens, and `color-scheme: light` / `color-scheme: dark` on the root theme selectors so macOS Safari and iPadOS Safari never render glossy OS bevel dropdowns.
6. **Data Tables & List Toolbars (`.rl-table-wrap`, `.rl-th`, `.rl-td`, `<app-filter-drawer>`):** Outer `rounded-lg border border-border overflow-x-auto`; header row `bg-elevated text-muted text-label-sm uppercase tracking-wider`; body rows `divide-y divide-border hover:bg-elevated/60 transition-colors`.
   * **Uniform Directory Table Standard:** All Admin list views (`/admin/users`, `/admin/products`, `/admin/dealers`, `/admin/transporters`, `/admin/doa`, `/admin/metadata`) must share the exact same compact toolbar (`Search`, `Filter` button with active count badge opening `<app-filter-drawer>`, record count badge, and primary CTA button inside the list header) with clean tabular rows—no redundant top KPI cards or inline role-toggle cards.
   * **List-Header Primary CTA Standard:** Primary creation CTAs (e.g., `+ Add DOA Rule`, `+ Add Product`, `+ Create Return`) must be placed inside the list/table section header toolbar—not floating in the top page hero where they can be mistaken for navigation tabs.
   * **Right-Side Slide-Over Filter Drawer Standard:** Any list view with 2+ filter criteria must use a dedicated `Filter` button (displaying an active filter count badge) in the list toolbar that opens a right-side slide-over `<app-filter-drawer>` containing all filter fields plus `Apply Filters` and `Clear` buttons, rather than stacking inline dropdowns across the page (keep the text Search input inline in the list toolbar for instant lookup).
7. **Grouped Settings Sidebar Standard:** Multi-group configuration screens like `/admin/metadata` must use a left vertical grouped rail (~250px on desktop, collapsible selector/drawer on tablet & mobile) rather than horizontal tabs nested inside top navigation tabs.
8. **Mandatory Gradient Shimmer Skeleton Standard (`<app-skeleton>`):** Never display raw `"Loading..."` text or generic spinners for API-backed data. Every table, dropdown/select, searchable combobox, modal form, and page shell MUST use the shared `<app-skeleton>` component (`apps/web/src/app/shared/components/skeleton/skeleton.component.ts`) with theme-aware CSS gradient shimmer animation (`var(--color-bg-elevated)` -> `var(--color-border)`, Light & Dark safe, respecting `prefers-reduced-motion`).

---

## 5. Stitch Screen-to-Route Mapping & Functional Override Matrix

Every screen in Stitch project `projects/8258994967153389184` is mapped below to its RevLog 2.0 Angular route, target delivery step, and mandatory business-logic overrides where `GEMINI.md` / BRD rules supersede the Stitch mockup:

| Stitch Node ID | Stitch Screen / Asset | Viewport | RevLog 2.0 Route(s) | Target Step | Mandatory Functional Overrides (RevLog 2.0 Rules Win) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `node_10624448917067873000` | `DESIGN.md` & `tailwind.config.js` (`RevLog 2.0 Precision Operations`) | System | Global (`theme.css`, `styles.css`, `tailwind.config.js`) | **Step 2A** | Preserve `--touch-target-min: 44px` (overriding `40px`/`24px` Stitch buttons) and full Light + Dark (`data-theme="dark"`) token parity with zero hardcoded hex in `src/app/**`. |
| `node_1986057126042224081` | `screens/onboarding-auth/OnboardingAuth.html` | Mobile (`390x884`) | `/login`, `/onboarding`, `/account-status` | **Steps 1 & 2** *(Retrofitted in 2A)* | Keep strict Google OAuth only (LP-04). Separate guarded routes for `/login`, `/onboarding` ("Register as a Brand" with `warehouse_address`, GST/Tax ID, support email/phone, and signed Brand Logo upload vs "Join as a Business User" for `APPROVED` brands), and `/account-status` covering `PENDING`, `ON_HOLD` lockout banner, and `REJECTED`. |
| `node_3949979715224745918` | `screens/brand-management/BrandManagement.html` | Desktop (`1280x1024`) | `/admin/super`, `/admin/super/allowlist` | **Step 2** *(Retrofitted in 2A)* | Stitch header says *"Zero Operational Access"* with only Approve/Reject. RevLog 2.0 implements **Approve / On Hold (`ON_HOLD`) / Reject** anytime with remarks, a dynamic **Super Admin Allowlist** (`/admin/super/allowlist` blocking deletion of the last admin), and the **Read-Only Brand Switcher** (`Viewing [Brand] — Read-Only Mode`, `403` on writes). |
| `node_11040495153437822278` | `screens/user-management/UserManagement.html` | Desktop (`1280x1024`) | `/admin/users` | **Step 2** *(Retrofitted in 2A)* | Simultaneous multi-role chip assignment across all 7 locked `ROLE_KEYS` (`INITIATOR`, `APPROVER`, `WAREHOUSE_INCHARGE`, `INSPECTION_INCHARGE`, `CLOSURE_CNAF`, `CLOSURE_FOC`, `CLOSURE_WARRANTY`), Approve/Reject actions, 1-brand-per-user DB invariant, and automatic Read-Only disablement for Super Admin inspection. |
| `node_11787549214942873184` | `screens/admin-products/AdminProducts.html` | Desktop (`1280x1024`) | `/admin/products` | **Step 3** | **LP-08 Override:** Omit `Unit Value` (`₹2,900`) pricing column, `Warranty`/`Returnable` policy columns, and live `SAP Sync` button. Products schema has **no pricing**; provide single CRUD + downloadable `.xlsx` template + bulk Excel upsert with inline row-error preview. |
| `node_4040079951775452333` | `screens/admin-dealers/AdminDealers.html` | Desktop (`1280x1024`) | `/admin/dealers` | **Step 3** | Omit per-dealer `Direct WHS` flag (Direct-to-Warehouse is a per-ticket flag in Step 5) and omit `SAP Sync`. Enforce mandatory physical `address`, active `REGION` metadata validation, and server auto-generated `dealer_code` (`DLR-XXXX`). |
| `node_9661127802598665780` | `screens/admin-vendors/AdminVendors.html` | Desktop (`1280x1024`) | `/admin/transporters`, `/admin/metadata` | **Step 3** | Omit `Rate Card`. Capture Google Sign-In `email`, `phone`, multi-select `regions[]` (`TEXT[]` chips), and `requirements` JSONB, auto-provisioning multi-brand `TRANSPORTER` `app_users` (LP-03). Pair with `/admin/metadata` for hierarchical Custom Metadata (`REGION`, `RETURN_TYPE`, `RETURN_REASON`, `RETURN_SUB_REASON`). |
| `node_7503253634503877891` | `screens/admin-doa-console/AdminDoaConsole.html` | Desktop (`1280x1024`) | `/admin/doa`, `/admin/settings/tat` | **Step 4** | Omit `SAP Sync`. Enforce `[min_value, max_value]` slab-overlap prevention (LP-05), optional `return_sub_reason` wildcard matching, ordered `approver_sequence`, interactive **Simulate DOA Match** drawer, and configurable per-stage TAT & escalation settings (`/admin/settings/tat`). |
| `node_10657552453190628662` | `screens/create-return/CreateReturn.html` | Mobile/iPad (`390x884` -> iPad-first) | `/tracker/create` | **Step 5** | Upgrade compact `24px` quantity steppers to `>= 44px` touch targets. Build 5-step wizard: Dealer selection (initial 10 active dealers + `800ms` debounced live API search returning top 10 matches with stale-while-revalidate rendering, plus `"Remove selected dealer"` action), Manual (`800ms` debounced floating combobox product search bar returning top 5 matching products, also triggered immediately on `Enter`) or Bulk `.xlsx` items (`ok + scrap + damaged = total`, plain-text `Product Code` validated in DB batches) **grouped by Invoice** showing invoice count + product count per invoice, **pre-filled & overridable `initial_value` input** (LP-08), `browser-image-compression` signed uploads (`<= 5 MB`, max 5/stage), and Direct-to-Warehouse bypass checkbox (LP-09). |
| `node_11463160241744486372` | `screens/operational-dashboard/OperationalDashboard.html` | Desktop/iPad (`1280x1024`) | `/tracker` | **Step 6** | Keep lightweight operational stage KPI count tiles, search (`return_code` / Dealer), Date/Value/Stage/In-charge/TAT filters, and clickable `tel:` links. Exclude heavy BI charts or Excel exports (reserved for separate **RevLog Insights** SQL views in Step 9 — LP-14). |
| `node_4155409261635536567` | `screens/return-lifecycle/ReturnLifecycle.html` | Tablet/iPad (`768x1024`) | `/tracker/returns/:id` | **Steps 6 & 8** | Full stage progress stepper, stage-grouped attachments lightbox, chronological Activity Log & Comments (`409 Conflict` when `CLOSED`/`REJECTED`), item-level Inspection with Excess Product capture (`invoice_number = NULL`, `is_excess_item = true` — LP-07), and Brand Admin `STAGE_JUMP` / `FORCE_CLOSE` overrides. |
| `node_5714519016351580481` | `screens/doa-approval-queue/DoaApprovalQueue.html` | Mobile/iPad (`390x884`) | `/tracker` & `/tracker/returns/:id` (Approval Panel) | **Step 7** | Support sequential live DOA **Approve**, terminal **Reject** (mandatory remarks -> `REJECTED`), and **Re-assign** (mandatory reason + cycle-prevention `validateReassignment`). |
| `node_256535343397860382` | `screens/transit-pickup/TransitPickup.html` | Mobile/iPad (`390x884`) | `/tracker/transporter` & Ticket Transport Panel | **Step 7** | **LP-02 & LP-10 Override:** Never mix internal transporter selection with external vendor docket entry. Internal users assign regional transporter (blocking with link to `/admin/transporters` if region has 0 transporters — LP-10); external `TRANSPORTER` users access only `/tracker/transporter` backed by `v_transporter_tickets` across multiple brands with zero internal value/reason/comment leakage (LP-02). |
| `node_396244191161092832` | `screens/warehouse-receipt/WarehouseReceipt.html` | Tablet/iPad (`768x1024`) | `/tracker/returns/:id` (Warehouse Receipt Panel) | **Step 8** | Enforce `ok_boxes + damaged_boxes = total_boxes_received`, cross-display Transporter docket box/weight figures, allow up to 5 compressed receipt photos, and keep AWB search keyboard/touch-friendly without requiring dedicated barcode hardware. |
| `node_6477444227849262850` | `screens/closure-cnaf/ClosureCnaf.html` | Desktop/iPad (`1280x1024`) | `/tracker/returns/:id` (Two-Step Closure Panel) | **Step 8** | **Two-Step Ticket Closure Override:** Replace Stitch's per-SKU split disposition and `Export PDF` with locked **Stage 6a** (`BRAND_ADMIN` selects ticket-level `CNAF` \| `FOC` \| `WARRANTY` \| `REJECT`) and **Stage 6b** (matching `CLOSURE_*` role enters `credit_note_number`, `final_closed_value`, remarks, and Credit Note PDF, showing non-blocking `value_variance`). |
