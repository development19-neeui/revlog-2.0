# **Business Requirements Document (BRD): RevLog 2.0 (Reverse Logistics Suite)**

**Document Status:** Draft — Pending Client Review & Sign-Off  
**Source of Truth:** Client-Consultant Discovery Transcript (RevLog 2.0 Requirement discussion, comprising Call 1: Admin Console Discovery and Call 2: Tracker Discovery)  
Prepared By: Principal Business Analyst & Solutions Architect

# **1\. Executive Summary**

## **Project & Product Overview**

The client is a multinational (MNC) power tools manufacturing company operating on a B2B model—manufacturing and assembling power tools (drillers, hand tools, heavy vehicle power lifters) and spares, and selling them exclusively through **Dealers** (hardware companies) who in turn sell to end consumers. The organization operates across multiple business units/brands (e.g., regional teams and distinct brands such as "Bansa") under a single corporate umbrella.

The client seeks to automate its end-to-end **Reverse Logistics** lifecycle—tracking defective product returns from dealers back to the manufacturing plant/warehouse through approval, transport, receipt, inspection, and financial closure.

## **Target Applications & Platforms**

The proposed solution consists of two web applications operating as a cohesive suite (with a third reporting module referenced as separate):

* **RevLog Admin Console:** Web application for multi-brand onboarding, user/role management, master data management (products, dealers, transporters), custom metadata configuration, and live Delegation of Authority (DOA) approval matrix management.  
* **RevLog Tracker:** Lightweight, operational Progressive Web App (PWA) designed **iPad-first** (with mobile compatibility) for field agents, internal approvers, warehouse/inspection/finance teams, and external transporters to create and execute return lifecycles.  
* **RevLog Insights (Referenced Separate Module):** Mentioned by the client as a separate module handling Excel exports, detailed reports, and analytics.

## **Primary Business Problem & Expected Value**

* **Current Pain Points:** The existing reverse logistics process is entirely manual (phone calls, emails, manual dockets, SMS/WhatsApp). This causes severe tracking gaps, process loopholes, inability to pinpoint stage-level delays, and physical transit errors (e.g., boxes swapped in transit where one product is logged for return and a different product arrives at the warehouse).  
* **Expected Value:** Eliminate manual errors and transit discrepancies, enforce structured multi-level DOA approvals, establish full auditability, and capture stage-by-stage Turnaround Time (TAT) metrics to meet management's 24-to-48-hour resolution targets.

## **High-Level Stakeholder Map**

| Stakeholder / Group | Name (if stated) | Role / Affiliation | Decision-Making Authority | Source Anchor |
| :---- | :---- | :---- | :---- | :---- |
| Client Sponsor / Product Owner | Dilip (also spelled Dileep) | Head of Reverse Logistics (Client MNC) | Primary requirements owner; reviews and signs off on BRD | "I am speaking to you as the Head of Reverse Logistics", "As soon as the BRD arrives, I will review it right away" |
| Client Senior Management | Not named | Client Management / Superiors | Demands TAT visibility; potential holders of Super Admin access | "our management is asking for this", "Once my superiors log in via super admin" |
| Consultant / Solution Lead | Senthil ("Me") | Consultant / Lead Analyst | Gathers requirements, coordinates tech stack selection, authors BRD & Technical Architecture Document | "Senthil, we are kind of an MNC company", "I will share the complete Technical Architecture Document and BRD" |
| Technical Delivery Team | Not named | Consultant's Engineering Team | Evaluates holistic requirements to finalize frontend, backend, database, PWA, and notification tech stack | "I will sit with my technical team today and discuss this holistic architecture" |

# **2\. Scope Definition**

## **In-Scope (MVP / Phase 1 & Holistic Core Delivery)**

*Note: Call 1 initially framed RevLog Admin Console as Phase 1 and RevLog Tracker as Phase 2; Call 2 consolidated both into a holistic technical design prior to locking development milestones.*

* **RevLog Admin Console:**  
  * Google Sign-In authentication (passwordless).  
  * Multi-brand/business unit self-onboarding with Super Admin approval.  
  * Business User self-onboarding with Brand Admin approval and multi-role assignment.  
  * Master Data Management: Products (line-by-line \+ bulk upload/update), Dealers (manual entry \+ auto-code \+ region), Transporters (manual entry \+ region).  
  * Custom Metadata Management (pre-defined keys, Brand Admin-managed values for regions/belts, return types, reasons, sub-reasons, in-charge roles).  
  * Live DOA (Delegation of Authority) Matrix Management supporting n sequential approvers.  
* **RevLog Tracker (PWA):**  
  * Google Sign-In with brand-level data isolation.  
  * Minimal Operational Dashboard (stage counts, drill-down, search, filters, TAT indicators).  
  * Guided Return Creation (step-by-step wizard / chatbot-like UX) supporting multi-invoice, multi-product entry, OK/Scrap/Damaged quantity breakdown, bulk sheet upload, attachments, and "Directly received at warehouse" shortcut.  
  * End-to-End Lifecycle Execution: Sequential DOA Approval (Approve/Reject/Re-assign), Transportation (Auto/Manual assignment, Pickup Person entry, Docket entry), In-Transit tracking, Warehouse Receipt (box-level), Inspection (item-level \+ excess item addition), and Two-Step Closure (CNAF, FOC, Warranty, Reject).  
  * Admin Override capabilities (stage jumping, force closure with "Incomplete Return" flagging).  
  * Ticket-level Activity Log & Comments (audit trail).  
  * Automated Email \+ In-App Notifications, 12-hour inactivity TAT escalations, and 3-stage Dealer email notifications.

## **Future / Phase 2+ (Parking Lot)**

* **External Billing System API Integration:** Automated integration to generate and sync CNAF (Credit Notes) directly with the client's billing system (currently manual PDF upload).  
* **RevLog Insights (Separate Module):** Detailed analytics, reporting dashboards, and Excel exports.

## **Out-of-Scope / Exclusions**

* **Username/Password Authentication:** Explicitly rejected in favor of Google Sign-In only.  
* **Dealer Portal / App Access:** Explicitly excluded; dealers receive automated emails only.  
* **Pickup Person App Login:** Explicitly excluded; transporters enter pickup person details and update pickup status themselves.  
* **SMS & WhatsApp Notifications:** Explicitly excluded in favor of Email \+ In-App notifications.  
* **Offline Sync / Offline Mode:** Explicitly excluded due to complexity and data conflict risks (online-only PWA).  
* **Full In-App Chat System:** Explicitly excluded to prevent scope bloat; replaced by Activity Log & Comments.  
* **Excel Exports & Heavy Reporting in Tracker:** Explicitly excluded to keep RevLog Tracker lightweight and fast on iPads.  
* **Self-Onboarding for Dealers and Transporters:** Explicitly excluded; Brand Admin manages them directly.  
* **Automated SAP Integration:** Not requested; product master data will be manually exported from SAP and bulk-uploaded. \[ASSUMPTION \- NEEDS CLIENT SIGN-OFF\]

# **3\. Business Objectives & Success Metrics (KPIs)**

| Objective | Metric / KPI | Baseline | Target | Source Anchor |
| :---- | :---- | :---- | :---- | :---- |
| Accelerate Return Resolution | Overall Turnaround Time (TAT) from ticket creation to closure | \[TBD\] (Currently untracked) | Best case: \<= 24 hours; Worst case: \<= 48 hours | "provide a resolution within 48 hours in the worst case, and within 24 hours in the best case" |
| Eliminate Process Bottlenecks | Stage-level TAT (Creation, Approval, Transport/Pickup, In-Transit, Warehouse, Inspection, Closure) | \[TBD\] (No visibility today) | 100% of tickets tracked per stage; proactive escalation every 12 hours of inactivity | "capture time metrics at every stage", "every 12 hours, if someone is inactive... highlight it" |
| Improve Physical & Data Accuracy | Initial vs. Inspected Quantity Accuracy & Value Variance | \[TBD\] (Frequent box swaps & manual errors) | Track 100% of variances between Initiator and Inspector counts & Initial vs. Final Closed value | "cross-validate how accurately or inaccurately things are being captured initially", "Boxes get swapped in transit" |
| Delivery Milestones | BRD & Technical Architecture Delivery | Discovery Complete | Within 2–3 days of Call 2 | "Within 2 to 3 days, I will share the complete Technical Architecture Document and BRD" |
| Development Timeline | Phase 1 / Phase 2 Go-Live | \[TBD\] | To be locked after BRD sign-off | "Once you review and sign off on that, we can lock in the development timeline and milestones" |

# **4\. Personas, User Roles & Permissions**

*Note: Internal business users can hold multiple roles simultaneously (e.g., both Warehouse In-charge and Inspection In-charge), granting combined stage edit permissions.*

| Role / Persona | Primary Goals | Key Workflows | Access / Permission Constraints | Source Anchor |
| :---- | :---- | :---- | :---- | :---- |
| Super Admin | Govern platform onboarding of brands/business units | Review and approve/reject new Brand registration requests | Pre-configured ("frozen") email ID(s). Can ONLY view onboarded brands and onboarding requests; cannot view brand operational data. | "what they should see is only which organizations have onboarded and raised requests. They shouldn't see anything else." |
| Brand Admin (Owner) | Configure brand master data, DOA, and oversee return lifecycle | Onboard brand; approve Business Users & assign roles; manage Products, Dealers, Transporters, Metadata, DOA; assign transporters (if \>1 in region); select Closure Type; execute Admin Overrides | Full access to Admin Console and Tracker for their specific brand only. Same email used to register brand. Only role permitted to jump stages or force-close tickets. | "the brand owner—is the admin for this RevLog Tracker", "Only the admin should have this option" |
| Initiator (Field Agent) | Log verified defective returns from dealers | Visit dealer; create return (guided wizard or bulk upload); attach photos/docs; mark "Directly received at warehouse" if applicable | Brand-isolated. Can create returns; read-only access to all brand returns and stages. | "A field agent goes there. Now, he is the one who is going to create the return here. So, he is the initiator." |
| Approver (DOA-Based) | Scrutinize and authorize return requests | Review assigned return details & prior comments; Approve, Reject, or Re-assign to another business user | Brand-isolated. Read-only access to all brand returns; action access only on tickets currently assigned to them via live DOA. | "He can approve it, reject it, or re-assign it." |
| Warehouse In-charge | Confirm physical receipt of returned boxes | Receive in-transit alerts; match docket; log box-level receipt (box count, weight, OK/damaged boxes, photos, remarks) | Brand-isolated. Read-only access to all brand returns; edit access limited to Warehouse stage. | "mark them as 'Warehouse In-charge'", "entering boxes is enough" |
| Inspection In-charge | Verify item-level condition of returned goods | Inspect received items; update final OK/Scrap/Damaged counts; add excess unlogged products; attach inspection photos/report | Brand-isolated. Read-only access to all brand returns; edit access limited to Inspection stage. | "inspect & update final item quantities (OK/Scrap/Damaged) and add excess items" |
| Closure In-charge (CNAF / FOC / Warranty) | Execute financial/warranty settlement | Upload Credit Note PDF / FOC / Warranty docs; enter Credit Note number, final closed value, remarks; close ticket | Brand-isolated. Read-only access to all brand returns; edit access limited to their assigned closure type (CNAF, FOC, or Warranty). | "dedicated in-charges for each closure type—one in-charge for FOC, another for warranty... CNAF" |
| Transporter (External Vendor) | Pick up returns from dealers and deliver to warehouse | View assigned pickup tickets; enter Pickup Person details; mark "Picked Up"; enter Docket details (tracking \#, boxes, weight, ETA) | Strictly isolated external view. Google Sign-In via Admin-registered email. Can ONLY view assigned pickup tickets (product list, From/To addresses). Zero access to internal details or other stages. | "no internal details should be accessible to him", "Isolated view—only assigned pickup tickets" |
| Dealer (Customer) (Non-User) | Return defective stock and receive settlement | Report defect via phone; pack goods for pickup; receive 3 automated status emails | No application access. Cannot self-onboard. Communicated with strictly via automated email. | "Dealers will not have access to the application." |
| Pickup Person (Delivery Boy) (Non-User) | Physically collect boxes from dealer | Pick up boxes using instructions from Transporter | No application access. Details logged by Transporter. | "no login for the pickup person" |

# **5\. End-to-End Business Processes & User Journeys**

## **Process 1: Tenant & User Onboarding (RevLog Admin Console)**

1. **Brand Registration:** Brand representative visits Admin Console \-\> clicks "Sign in with Google" \-\> selects Brand \-\> submits brand details (name, location, etc.).  
2. **Super Admin Approval:** Super Admin logs in \-\> views pending brand request \-\> approves brand \-\> Brand Admin gains access to Admin Console and Tracker.  
3. **Master Data Setup:** Brand Admin configures Metadata (Regions, Return Types/Reasons/Sub-reasons, In-charge roles), uploads Products (manual or bulk), adds Dealers (with Region), adds Transporters (with Region), and configures the DOA Matrix.  
4. **Business User Onboarding:** Employee clicks "Sign in with Google" \-\> selects Business User \-\> submits profile details \-\> sees pending approval screen.  
5. **User Approval & Role Mapping:** Brand Admin receives notification \-\> reviews employee details \-\> assigns one or more role labels (e.g., Initiator, Warehouse In-charge) \-\> approves \-\> employee gains access to RevLog Tracker.

## **Process 2: Return Lifecycle — Happy Path (RevLog Tracker)**

1. **Stage 1 — Creation (Initiator):**  
   * Initiator visits dealer, confirms defect cannot be fixed on-site, opens RevLog Tracker (iPad PWA), clicks "Create Return".  
   * Guided wizard prompts: Select Dealer (auto-pulls Region) \-\> Enter Invoice \#(s) & Date(s) \-\> Add Products \+ Total Qty \+ OK/Scrap/Damaged breakdown (or Bulk Upload sheet) \-\> Enter Return Value \-\> Select Return Type, Reason, Sub-reason \-\> Enter Description \-\> Upload up to 5 attachments (\<= 5 MB each) \-\> Submit.  
   * System Action: Generates Return ID, starts TAT clock, sends Email \#1 to Dealer.  
2. **Stage 2 — Sequential Approval (DOA Approvers):**  
   * System Action: Queries live DOA matrix (Brand \+ Region \+ Return Type \+ Reason \+ Sub-reason \+ Value), identifies Approver 1, sends in-app \+ email notification.  
   * Approver 1 reviews ticket and approves \-\> System queries live DOA for Approver 2 \-\> repeats sequentially through all n approvers.  
   * Upon final approver sign-off, Approval stage closes and logs stage TAT.  
3. **Stage 3 — Transportation (Transporter):**  
   * System Action: Checks transporters mapped to Dealer's Region. If 1 transporter, auto-assigns; if \>1 transporter, prompts Brand Admin to select one.  
   * Assigned Transporter receives notification \-\> opens ticket \-\> enters Pickup Person details (Name, Mobile \#, Vehicle \#).  
   * System Action: Sends Email \#2 to Dealer with pickup person details and expected pickup date.  
   * Once physically collected, Transporter updates status to "Picked Up", enters Docket Details (tracking \#, total boxes, total weight, estimated delivery date), and closes Transportation stage.  
   * System Action: Ticket enters In-Transit state (TAT clock continues); notifies all Warehouse In-charges of incoming shipment and ETA.  
4. **Stage 4 — Warehouse Receipt (Warehouse In-charge):**  
   * Upon physical arrival, Warehouse In-charge selects matching ticket by docket details \-\> marks "Received" \-\> logs box-level details (total boxes received, total weight, damaged vs. OK counts, receipt timestamp, remarks, up to 5 photos/docs) \-\> submits.  
5. **Stage 5 — Inspection (Inspection In-charge):**  
   * Inspection In-charge opens ticket \-\> views consolidated list of all products across invoices with Initiator's initial OK/Scrap/Damaged counts \-\> enters final verified OK/Scrap/Damaged counts \-\> adds any excess products found in the box \-\> adds remarks & up to 5 attachments \-\> submits inspection report.  
6. **Stage 6 — Closure (Brand Admin & Closure In-charge):**  
   * Step 6a: Brand Admin reviews inspection report and selects Closure Type: CNAF, FOC, Warranty, or Reject.  
   * Step 6b: If not rejected, assigned Closure In-charge (for CNAF/FOC/Warranty) uploads supporting document (e.g., Credit Note PDF from external billing system), enters Credit Note number (if CNAF) and Final Closed Value, adds remarks & attachments, and closes ticket.  
   * System Action: Calculates and flags any value variance (non-blocking), locks ticket as immutable, stops TAT clock, sends Email \#3 to Dealer.

## **Key Exception & Fallback Paths**

* **Exception A — Direct Warehouse Receipt:** Initiator checks "This return is directly received at warehouse" during creation \-\> skips Approval, Transportation, Warehouse, and Inspection \-\> routes straight to Stage 6 (Closure).  
* **Exception B — Approver Re-assignment:** An Approver re-assigns a pending ticket to another business user with a reason \-\> original approver is logged as "Re-assigned", new user is inserted into the sequence (increasing total approver count by 1), notified, and upon their approval, flow resumes querying live DOA for the next scheduled approver.  
* **Exception C — Mid-Flight DOA Change:** If an approver goes on leave or resigns, Brand Admin updates the DOA matrix in Admin Console \-\> Tracker queries live DOA at the next transition and notifies the replacement approver.  
* **Exception D — Admin Override (Stage Jump / Force Close):** Brand Admin overrides normal workflow to skip any stage (e.g., skip approval or transport) or force-close a ticket without closure details by entering mandatory comments; ticket is logged in Activity Log and flagged as "Incomplete Return" if applicable.  
* **Exception E — Approval / Closure Rejection:** Approver or Brand Admin selects "Reject" \-\> ticket moves to "Rejected" state (terminal at Closure; post-rejection behavior at Approval stage requires clarification—see Section 13).

# **6\. Functional Requirements**

## **Module A: RevLog Admin Console — Auth, Onboarding & Governance**

| ID | Requirement Title | Description | Priority | Acceptance Criteria | Source Anchor |
| :---- | :---- | :---- | :---- | :---- | :---- |
| FR-001 | Google Sign-In Authentication | Provide passwordless authentication via Google Sign-In for all user types (Super Admin, Brand Admin, Business Users, Transporters). | Must | Users authenticate solely via Google OAuth; no username/password registration or login forms exist. | "Everything needs to be Google Sign-In for us—we don't want user management with usernames and passwords." |
| FR-002 | Brand Self-Onboarding & Super Admin Approval | First-time users can register as a "Brand" by submitting brand details (name, location, etc.). Requests route to pre-configured Super Admin email(s) for approval. | Must | Unapproved brands cannot access Admin Console; Super Admin dashboard displays ONLY brand onboarding requests; upon approval, registering user becomes Brand Admin. | "ask whether I am a brand or a user", "They shouldn't see anything else. They will approve it." |
| FR-003 | Business User Self-Onboarding & Multi-Role Assignment | Employees register via Google Sign-In as "Business Users" under a brand. Brand Admin reviews, approves, and assigns one or more role/in-charge labels. | Must | Pending users see an awaiting-approval notice; Brand Admin receives notification, can assign multiple roles (e.g., Warehouse \+ Inspection), and approved users gain Tracker access. | "Self-onboard and submit", "A single user can even hold multiple roles" |

## **Module B: RevLog Admin Console — Master Data, Metadata & DOA**

| ID | Requirement Title | Description | Priority | Acceptance Criteria | Source Anchor |
| :---- | :---- | :---- | :---- | :---- | :---- |
| FR-004 | Product Master Management | Brand Admin can create, search, view, update (line-by-line), and bulk upload/update products (code/SKU, name/description, type, category, price). | Must | Supports single-item CRUD and downloadable template (or Google Sheet) bulk upload/update for SAP-exported product dumps. | "add line-by-line, search and view, update product details... bulk uploads and bulk updates" |
| FR-005 | Dealer Master Management | Brand Admin manually adds and manages Dealers (auto-generated dealer code, name, company name, business type, customer type, email ID, phone number, Region). | Must | Dealers cannot self-onboard; Dealer Code is auto-generated; Region is mandatory and selectable from Metadata. | "a code for them, which can be auto-generated", "Dealers cannot self-onboard" |
| FR-006 | Transporter (Vendor) Master Management | Brand Admin manually adds and manages Transporters strictly separate from Dealers (name, Region, email ID, phone number, additional requirements). | Must | Transporters cannot self-onboard; multiple transporters can be mapped to the same Region; email ID enables restricted Google Sign-In to Tracker. | "let's keep them separate. Dealers separate, transporters separate", "multiple transporters in the same region" |
| FR-007 | Custom Metadata Management | Manage configurable key-value pairs per brand (pre-defined keys, Brand Admin-editable values), including hierarchical dependencies: Return Type \-\> Return Reason \-\> Return Sub-reason, Regions/Belts, and In-charge Roles. | Must | Values added/modified by Brand Admin immediately reflect in RevLog Tracker dropdowns and Admin Console mappings without code changes. | "key-value pairs. We can define the keys upfront... add or modify the values anytime", "varies from brand to brand" |
| FR-008 | Live DOA Matrix Management | Brand Admin configures sequential approval matrices mapping combinations of Brand, Region, Return Type, Return Reason, Return Sub-reason, and Return Value thresholds to an ordered list of n Business User approvers. | Must | Supports unlimited (n) ordered approvers per rule; adding/removing/replacing an approver takes effect immediately for in-flight tickets in RevLog Tracker. | "There will be n number of approvers", "DOA will always be live" |

## **Module C: RevLog Tracker — Platform, Dashboard & Creation**

| ID | Requirement Title | Description | Priority | Acceptance Criteria | Source Anchor |
| :---- | :---- | :---- | :---- | :---- | :---- |
| FR-009 | Brand-Isolated iPad-First PWA | Deliver RevLog Tracker as an online-only Progressive Web App optimized for iPad screen real estate and compatible with mobile phones, enforcing strict brand-level data isolation. | Must | Installable as home-screen shortcut in full-screen mode; responsive on iPad & mobile; users only see tickets for their brand. | "preferably it will be iPads... compatible with mobiles", "install it as a PWA", "No offline sync needed" |
| FR-010 | Minimal Operational Dashboard, Search & Filters | Display operational ticket counts by stage/status with drill-down showing current stage, elapsed time, and Assigned In-charge name & phone number. Provide search and multi-criteria filtering. | Must | Search by Return ID, Dealer Name, Dealer Code; Filter by Date Range, Return Value Range, Stage/Status, Assigned In-charge, and TAT (\>24h, \>48h). No Excel export/analytics. | "minimal dashboard... in numbers", "Search should primarily work by Return ID, and also by Dealer Name or Dealer Code", "filter by Assigned In-charge. Also by TAT" |
| FR-011 | Guided Return Creation (Single / Multi-Invoice) | Initiator creates returns via a step-by-step guided wizard (or conversational UI) selecting brand Dealer (auto-pulling Region), multiple Invoices (Number & Date), multiple brand Products, Return Value, Return Type/Reason/Sub-reason, Description, and Attachments. | Must | Wizard displays one section per screen; validates OK Qty \+ Scrap Qty \+ Damaged Qty \== Total Return Qty per product; restricts Dealer/Product lookups to user's brand. | "clean step-by-step guided flow—without dumping all fields onto one screen", "Multiple invoices, and multiple products against those multiple invoices" |
| FR-012 | Bulk Product Upload during Return Creation | Initiator can upload a populated Excel/Google Sheet template (Invoice Number, Invoice Date, Product SKU/Code, Total Return Quantity, OK Qty, Scrap Qty, Damaged Qty) to populate return line items. | Must | System validates all SKUs against brand catalog and quantity sum equality; highlights invalid rows inline; loads valid rows into return automatically. | "provide a standard template format with these columns... highlight the error right there" |
| FR-013 | Direct Warehouse Receipt Bypass | Provide a checkbox "This return is directly received at warehouse" at the end of return creation. | Must | When checked, ticket bypasses Approval, Transportation, Warehouse, and Inspection stages and enters Closure stage directly. | "mark a checkbox saying, 'This return is directly received at warehouse.' Once marked, it should go directly to closure" |
| FR-014 | Stage Attachment Management & Compression | Allow file uploads (images, PDFs, docs) with in-app preview at Initiation, Warehouse, Inspection, and Closure stages. | Must | Enforces max 5 MB per file and max 5 attachments per stage; warns user upon limit violation; compresses images on frontend prior to upload. | "maximum of 5 MB per file... compress images on the frontend", "maximum of 5 attachments per stage" |

## **Module D: RevLog Tracker — Lifecycle Execution & Controls**

| ID | Requirement Title | Description | Priority | Acceptance Criteria | Source Anchor |
| :---- | :---- | :---- | :---- | :---- | :---- |
| FR-015 | Sequential Live DOA Approval & Re-assignment | Route created tickets sequentially through live DOA approvers. Approvers can Approve, Reject, or Re-assign (to another business user with reason). | Must | Next approver sees prior approvers' comments; re-assignment logs original approver as Re-assigned, inserts delegate as next step, then resumes live DOA sequence. | "Approve it, reject it, or re-assign it", "checks the live DOA" |
| FR-016 | Transporter Assignment & Isolated Execution | Auto-assign if 1 transporter exists for Dealer's Region; otherwise prompt Brand Admin to select. Transporter views assigned tickets only, enters Pickup Person (Name, Mobile \#, Vehicle \#), marks Picked Up, and submits Docket Details (tracking \#, boxes, weight, ETA). | Must | Transporter sees zero internal data/other stages; submitting docket moves ticket to In-Transit and notifies Warehouse In-charges. | "If there is only one, auto-assign it", "enters the pickup person's name, mobile number, and vehicle number... docket details" |
| FR-017 | Warehouse Box-Level Receipt | Warehouse In-charge matches incoming In-Transit ticket by docket details, marks Received, and logs box count, total weight, OK vs. damaged counts, receipt timestamp, remarks, and attachments. | Must | Displays transporter's box count & weight for cross-verification; submission advances ticket to Inspection stage. | "cross-verify what has arrived... at the box level" |
| FR-018 | Item-Level Inspection & Excess Product Capture | Inspection In-charge reviews all products across invoices alongside Initiator's initial OK/Scrap/Damaged counts, records final verified counts, and can add unlogged excess products from brand catalog. | Must | Final counts are stored separately from initial counts for accuracy cross-validation; excess items require Total, OK, Scrap, and Damaged quantities; submission advances to Closure. | "show all products irrespective of the invoice", "add that product here... excess product" |
| FR-019 | Two-Step Closure & Variance Flagging | Step 1: Brand Admin selects Closure Type (CNAF, FOC, Warranty, Reject). Step 2: Dedicated Closure In-charge uploads supporting doc (e.g., Credit Note PDF), enters Credit Note \#, Final Closed Value, and remarks, then closes ticket. | Must | System calculates and displays variance between Initial Return Value and Final Closed Value without blocking closure; closed/rejected tickets become read-only. | "split this closure stage into two parts", "calculate and display that variance... no blocking validation" |
| FR-020 | Admin Override (Stage Jump & Force Close) | Brand Admin can bypass intermediate stages or force-close any ticket without closure details by entering mandatory comments. | Must | Restricted strictly to Brand Admin; all overrides logged in Activity Log; force-closed incomplete tickets can be flagged as Incomplete Return. | "provisions to jump stages, and that must be recorded/logged", "flagged as an 'Incomplete Return'" |
| FR-021 | Activity Log & Comments (Audit Trail) | Provide a chronological timeline on every ticket recording user comments, approval actions, re-assignments, stage transitions, and admin overrides. | Must | Every action logs actor, timestamp, action type, and comments; visible to all internal brand users (hidden from Transporters). | "Activity Log & Comments section on each ticket... recorded there like a timeline" |
| FR-022 | Stage-Wise TAT Tracking & 12-Hour Escalation Alerts | Capture elapsed time per stage and overall. Trigger automated in-app \+ email alerts every 12 hours of inactivity to both the Assigned In-charge and Brand Admin. | Must | Stage and total TAT stored per ticket; inactivity \>12h triggers dual-channel alert showing remaining hours against 48h SLA. | "capture time metrics at every stage", "every 12 hours, if someone is inactive... sending continuous notifications" |
| FR-023 | Automated Dealer Email Notifications | Automatically send standard-template emails (with brand logo and company details) to Dealer's registered email at 3 milestones: Return Created, Pickup Person Assigned, and Return Closed. | Must | Email 1 includes Return ID & products; Email 2 includes pickup person details & expected date; Email 3 includes CNAF/FOC/Reject details & final value. | "Emails should go to the dealer at three main stages", "standard clean template... with the brand logo" |

# **7\. Data Requirements, Entities & Reporting**

## **Core Data Entities & Key Attributes**

| Entity | Key Attributes | Source / Governance |
| :---- | :---- | :---- |
| Brand (Tenant) | Brand ID, Brand Name, Location, Logo, Company Details, Owner Email (Brand Admin), Onboarding Status | Admin Console (Approved by Super Admin) |
| Business User | User ID, Brand ID, Google Email, Name, Phone Number, Assigned Role(s) / In-charge Labels, Approval Status | Admin Console (Self-onboarded, Brand Admin approved) |
| Product | Product Code (SKU), Brand ID, Name/Description, Type, Category, Price | Admin Console (Manual / Bulk upload from SAP) |
| Dealer | Dealer Code (auto-generated), Brand ID, Dealer Name, Company Name, Business Type, Customer Type, Email ID, Phone Number, Region | Admin Console (Brand Admin managed) |
| Transporter | Transporter ID, Brand ID, Name, Region, Email ID (Google login), Phone Number, Additional Requirements | Admin Console (Brand Admin managed) |
| Metadata | Brand ID, Key (Region, Return Type, Return Reason, Return Sub-reason, In-charge Role), Value, Parent Key/Value (for cascading Reason/Sub-reason) | Admin Console (Brand Admin managed) |
| DOA Rule | Rule ID, Brand ID, Region, Return Type, Return Reason, Return Sub-reason, Return Value Condition/Slab, Ordered List of Approver User IDs (1..n) | Admin Console (Live evaluated by Tracker) |
| Return Ticket | Return ID, Brand ID, Dealer ID, Region (auto-pulled), Initiator ID, Return Type/Reason/Sub-reason, Description, Initial Return Value, Direct-to-Warehouse Flag, Current Stage/Status, Assigned In-charge ID, Incomplete Flag, Created Timestamp, Stage Timestamps/TATs | RevLog Tracker |
| Return Invoice & Line Item | Invoice Number, Invoice Date, Product SKU, Total Return Qty, Initial (OK, Scrap, Damaged) Qty, Inspected Final (OK, Scrap, Damaged) Qty, Excess Item Flag | RevLog Tracker |
| Transport & Docket | Transporter ID, Pickup Person (Name, Mobile \#, Vehicle \#), Pickup Status, Docket/Tracking \#, Total Boxes, Total Weight, Estimated Delivery Date | RevLog Tracker |
| Warehouse Receipt | Received Timestamp, Total Boxes Received, Total Weight Received, OK Box/Item Count, Damaged Box/Item Count, Remarks | RevLog Tracker |
| Closure Record | Closure Type (CNAF/FOC/Warranty/Reject), Closure In-charge ID, Credit Note \#, Final Closed Value, Value Variance (calculated), Remarks, Closed Timestamp | RevLog Tracker |
| Attachment | File ID, Return ID, Stage, File Type (Image/PDF/Doc), File Size (\<= 5 MB), Storage URL | RevLog Tracker (max 5 per stage) |
| Activity Log | Log ID, Return ID, Actor ID, Timestamp, Action Type (Comment/Approve/Reject/Re-assign/Override/Stage Change), Details/Comments | RevLog Tracker |

## **Data Validation Rules**

* OK Qty \+ Scrap Qty \+ Damaged Qty \== Total Return Qty (enforced on manual entry, bulk upload, and inspection/excess item entry).  
* Product SKUs in manual entry and bulk upload must exist in the brand's Product Master.  
* Attachments restricted to \<= 5 MB per file and \<= 5 files per stage.  
* Closed/Rejected tickets are immutable.

## **Retention, Archival & Reporting**

* **Data Retention / Archival Rules:** Not discussed in transcript.  
* **Reporting & Exports:** Explicitly excluded from RevLog Tracker (delegated to separate RevLog Insights module). Operational dashboard in Tracker provides real-time counts, status drill-downs, and TAT filtering only.

# **8\. Integrations, APIs & External Systems**

| External System / Service | Purpose | Direction & Method | Frequency / Phase | Source Anchor |
| :---- | :---- | :---- | :---- | :---- |
| Google Identity (OAuth / Sign-In) | Passwordless authentication for all user roles (including external Transporters) | Inbound Auth (OAuth 2.0) | Real-time (Phase 1 / MVP) | "Everything needs to be Google Sign-In for us" |
| Email Service Provider | Automated notifications to internal users, 12h TAT escalations, and 3-stage Dealer emails | Outbound (SMTP/API) \[ASSUMPTION \- NEEDS CLIENT SIGN-OFF\] | Event-driven \+ 12h scheduled checks (Phase 1 / MVP) | "both email and in-app notifications", "automatically via email" |
| SAP (ERP) | Source of Product Master data | Manual Export from SAP \-\> Bulk Upload (Excel/Google Sheet) into Admin Console | On-demand (Phase 1 / MVP) | "all these products are in SAP... mostly, I will download from there and upload here" |
| External Billing System | Raising Credit Notes (CNAF) | Manual PDF upload & Credit Note \# entry in Tracker (MVP); API integration deferred | Manual in MVP; API in Phase 2 | "for now it's manual upload. We can look at billing system integration in Phase 2." |
| RevLog Insights (Internal Module) | Downstream reporting, analytics, and Excel exports | Shared database or data export \[ASSUMPTION \- NEEDS CLIENT SIGN-OFF\] | \[TBD\] | "Excel exports, detailed reports, and analytics are all handled in our other module, RevLog Insights." |

# **9\. Non-Functional Requirements (NFRs)**

| Category | Requirement | Grounding / Status | Source Anchor |
| :---- | :---- | :---- | :---- |
| Device & Browser Support | Responsive web app; RevLog Tracker must be iPad-first (utilizing iPad screen real estate), mobile-compatible, and installable as a full-screen PWA. | Confirmed | "preferably it will be iPads... compatible with mobiles", "install it as a PWA and use it in full-screen" |
| Performance & Lightweight UX | RevLog Tracker must remain fast and lightweight for field use; frontend image compression prior to upload; file size/count caps to prevent DB bloat. | Confirmed (No numeric latency SLA stated \[TBD\]) | "very lightweight, fast, and easy to use on an iPad in the field", "compress images on the frontend" |
| Offline Capability | Online-only. No offline caching or background sync required. | Confirmed | "No offline sync needed; that gets too complex" |
| Security & Multi-Tenancy | Strict brand-level tenant isolation; strict RBAC with multi-role support; complete external vendor (Transporter) data isolation; Google Sign-In only. | Confirmed | "only have access to the returns belonging to that particular brand", "no internal details should be accessible to him" |
| Auditability | Immutable timeline (Activity Log) capturing all comments, approvals, re-assignments, and Admin Overrides (stage jumps / force closures). | Confirmed | "very useful for the audit trail too", "must be recorded/logged" |
| Availability / Uptime | Not discussed in transcript. \[ASSUMPTION \- NEEDS CLIENT SIGN-OFF\] | Missing | — |
| Scalability & Concurrency | Must handle end-of-month bulk return spikes; specific user/ticket volumes Not discussed in transcript. | Partially discussed | "at the end of a month, they might suddenly try to process returns for everything in bulk" |
| Localization / Languages | Not discussed in transcript. (Assumed English UI \[ASSUMPTION \- NEEDS CLIENT SIGN-OFF\]) | Missing | — |
| Regulatory / Compliance | Not discussed in transcript. | Missing | — |

# **10\. Business Rules, Edge Cases & Exception Handling**

1. **Live DOA Evaluation Rule:** RevLog Tracker must query the live DOA matrix at every approval transition rather than snapshotting the approver list at creation, ensuring mid-flight personnel changes (leave/resignation) take immediate effect.  
2. **Dynamic Approver Re-assignment Rule:** Re-assigning a ticket inserts the delegate as an additional step without deleting the original approver's audit entry (e.g., an 8-approver chain becomes 9 steps), after which the system resumes live DOA lookup for the next scheduled approver.  
3. **Quantity Integrity Rule:** For every product line item (manual, bulk, or inspected/excess), OK Qty \+ Scrap Qty \+ Damaged Qty MUST strictly equal Total Return Qty.  
4. **Transporter Auto- vs. Manual-Assignment Rule:** Upon final DOA approval, if count(Transporters in Dealer.Region) \== 1, auto-assign; if \> 1, hold for Brand Admin selection. (Edge case: behavior if count \== 0 is undefined—see Section 13.)  
5. **Direct-to-Warehouse Bypass Rule:** Checking "This return is directly received at warehouse" skips Stages 2–5 and routes directly to Stage 6 (Closure), assuming stock was physically pre-checked and pre-approved.  
6. **Non-Blocking Value Variance Rule:** Discrepancies between Initial Return Value and Final Closed Value are calculated and flagged visually, without triggering re-approval or blocking closure.  
7. **SLA & Escalation Rule:** Resolution target is 24h (best) / 48h (worst); every 12 hours of ticket inactivity triggers dual-channel (in-app \+ email) escalation to both Assigned In-charge and Brand Admin.  
8. **Attachment Cap Rule:** Max 5 files per stage, max 5 MB per file; system must warn users before exceeding limits and compress images on the frontend.  
9. **Immutability Rule:** Once a return reaches Closed or Rejected status at Closure, no further edits or actions are permitted.

# **11\. Assumptions, Constraints & Dependencies**

## **Confirmed Constraints**

* **Authentication:** Strictly Google Sign-In only (no username/password).  
* **Platform:** Web apps (Admin Console \+ iPad-first PWA Tracker), online-only.  
* **Dealer Access:** Zero app access for dealers; email-only communication.  
* **Timeline for Design Docs:** BRD and Technical Architecture Document due within 2–3 days of Call 2\.

## **Assumptions (Pending Sign-Off)**

* \[ASSUMPTION \- NEEDS CLIENT SIGN-OFF\] **Transporter Google Accounts:** All third-party transporter users (e.g., Blue Dart, Delhivery) possess Google-enabled email accounts compatible with Google Sign-In.  
* \[ASSUMPTION \- NEEDS CLIENT SIGN-OFF\] **Direct-to-Warehouse Quantities:** When "Directly received at warehouse" skips Inspection, the Initiator's entered quantities serve as the final quantities for Closure.  
* \[ASSUMPTION \- NEEDS CLIENT SIGN-OFF\] **UI Language:** Application UI and standard email templates will be in English only.  
* \[ASSUMPTION \- NEEDS CLIENT SIGN-OFF\] **Currency:** All Return Value and DOA threshold slabs operate in a single currency per brand (implied INR given Indian regions/transporters like Blue Dart/Delhivery).  
* \[ASSUMPTION \- NEEDS CLIENT SIGN-OFF\] **No Automated SAP Sync:** Product master sync from SAP will remain manual export/bulk-upload in MVP.

## **External Dependencies**

* **Google Identity Platform:** Dependency on Google OAuth availability for all logins.  
* **Client SAP Export Format:** Availability of standardized product dumps from SAP to align bulk upload templates.  
* **Client Brand Assets:** Brand logos and company details required for standard Dealer email templates.  
* **RevLog Insights Architecture:** Shared database schema alignment if RevLog Insights reads directly from RevLog's operational data.

# **12\. Decisions, Contradictions & Scope Changes Log**

| Topic | Initial Mention | Final / Resolved Position | Status | Source Anchor |
| :---- | :---- | :---- | :---- | :---- |
| Delivery Phasing | Call 1: Phase 1 \= Admin Console, Phase 2 \= Tracker. | Call 2: Holistic requirements gathered for both apps upfront to select tech stack; "Phase 2" later referenced for Billing System API integration. | Open (Needs milestone lock post-BRD) | "Phase 1 is Revlog Admin, and Phase 2 is Revlog Tracker" vs. "billing system integration in Phase 2" |
| Domain / URL Structure | Call 2: Client mentioned separate subdomains (revlog.adminconsole.\<co\>, revlog.tracker.\<co\>). | Consultant suggested single domain with paths (revlog.com/revlog-tracker); Client reiterated subdomains. | Contradicted / Open | "separate domains" vs. "single domain... revlog.com/revlog-tracker" |
| Dealer App Access | Call 1: Client unsure ("maybe you can think about it and tell us"). | Call 2: Confirmed NO app access for dealers; 3 automated emails only. | Agreed | "Dealers will not have access", "Emails should go to the dealer at three main stages" |
| Dealer Communication Channel | Call 1: Currently SMS or WhatsApp. | Replaced with Email only (no SMS/WhatsApp). | Agreed | "we are thinking we don't need WhatsApp or SMS" |
| Internal/Vendor Notifications | Call 1: Primarily in-app notifications ("maybe email as well"). | Call 2: Both in-app AND email notifications required (field/warehouse/transporters don't keep app open). | Agreed | "having both email and in-app notifications is better" |
| Approval Clarifications UI | Call 2: Client suggested an in-app chat feature for clarifications. | Cut to avoid scope bloat; replaced with ticket-level Activity Log & Comments. | Agreed | "We don't need a full chat system; that will bloat the scope. Having an 'Activity Log & Comments' section... is enough." |
| Return Creation UX | Call 2: Client requested "like a chatbot" (conversational UI). | Agreed to a clean step-by-step guided wizard (one section per screen) if conversational UI is too complex/time-consuming. | Agreed | "If a conversational UI is too complex... at least build it like a clean step-by-step guided flow" |
| Small Products Courier Flow | Call 1: "For small products, we ask the dealer to courier it. For large products, we have assigned transporters." | Never addressed in Call 2's Tracker workflow (only Transporter pickup flow was designed). | Open / Unresolved Gap | "For small products, we ask the dealer to courier it." |
| DOA Matching Parameters | Call 1: Brand, Region, Return Type, Return Reason, Return Value. | Call 2: Added Return Sub-reason to DOA matching parameters. | Agreed (Confirm if optional) | "check the flow inside the DOA... return value, return region, return reason, return type, return sub-reason" |
| Super Admin Ownership | Call 1: "That super admin access can be with us or with you." | Left undecided; requires client confirmation of exact Super Admin email ID(s). | Open | "super admin access can be with us or with you" |

# **13\. Open Questions & Risks Register (Action Items for Client)**

## **Prioritized Open Questions for Client Sign-Off**

1. **\[P0 \- Critical\] Return Value Calculation & Bulk Upload:** Should Return Value be auto-calculated from Product Price (Admin Console) x Return Qty, or manually entered by the Initiator? Note that Return Value is missing from the agreed Bulk Upload template columns.  
2. **\[P0 \- Critical\] Small Products Dealer Self-Courier Flow:** How should returns be handled in RevLog Tracker when a dealer couriers a small product directly (no Transporter assigned)? Should Initiator/Admin enter courier docket details, or use Admin Override to skip Transportation?  
3. **\[P0 \- Critical\] Approver Rejection Workflow:** When an Approver clicks Reject in Stage 2, does the ticket terminate permanently, or loop back to the Initiator for correction and resubmission? Should the Dealer receive an email on Approval rejection?  
4. **\[P0 \- Critical\] TAT Clock & Transit Time:** Is the 24h/48h SLA (and 12h inactivity escalation) measured in 24/7 calendar hours or business hours (excluding weekends/holidays)? Does physical In-Transit duration count toward the 48h SLA and trigger 12h inactivity alerts?  
5. **\[P1 \- High\] Transporter Google Sign-In Feasibility:** Do all third-party regional transporters (e.g., Blue Dart, Delhivery) have Google-enabled email accounts, or do we need an alternative auth fallback (e.g., magic link / OTP) for non-Google vendors?  
6. **\[P1 \- High\] DOA Fallback & Zero-Transporter Edge Cases:** What happens if a created return matches no rule in the DOA matrix, or if a Dealer's Region has zero mapped transporters? (Fallback to Brand Admin?)  
7. **\[P1 \- High\] Sub-Reason & Multi-Brand User Scope:** Is Return Sub-reason mandatory or optional in DOA rules? Can a single Business User or Transporter email belong to multiple Brands?  
8. **\[P2 \- Medium\] Infrastructure & Ownership:** Confirm final URL structure (subdomains vs. path-based) and exact Super Admin email ID(s).  
9. **\[P2 \- Medium\] Data & Volume Sizing:** Expected number of Brands, concurrent users, monthly return tickets, and retention/archival policies (needed for infrastructure sizing).

## **Technical & Delivery Risks Register**

| Risk | Severity | Impact | Mitigation |
| :---- | :---- | :---- | :---- |
| External Vendors Lacking Google Accounts | High | Transporters unable to log into RevLog Tracker via Google Sign-In, breaking Stage 3\. | Validate vendor email domains immediately; evaluate passwordless email magic-link fallback for Transporters if needed. |
| Unbounded DOA Complexity & Rule Conflicts | High | Overlapping value slabs or missing parameter combinations could stall tickets in limbo. | Enforce non-overlapping validation rules in Admin Console DOA builder \+ default fallback routing to Brand Admin. |
| False-Positive 12h Escalations During Transit | Medium | Physical shipping of heavy power tools takes \>12–48h, flooding Admins with noise alerts. | Clarify whether 12h inactivity alerts pause during In-Transit until Estimated Delivery Date passes. |
| Scope Creep from Conversational Chatbot UX | Medium | Building an NLP/conversational UI delays MVP delivery. | Lock in the agreed clean step-by-step guided wizard for MVP; defer conversational AI to future phase. |
| Data Schema Mismatch with RevLog Insights | Medium | Rework if the separate Insights module expects different event/TAT schemas. | Define clean, normalized stage-timestamp and variance tables upfront and align with Insights team. |

# **14\. Glossary**

| Term / Acronym | Definition (Client Domain Context) | Source Anchor |
| :---- | :---- | :---- |
| RevLog | Short form for Reverse Logistics; umbrella name for the product suite (RevLog Admin Console, RevLog Tracker, RevLog Insights). | "R-E-V-L-O-G, the short form of reverse logistics" |
| DOA | Delegation of Authority — configurable sequential approval matrix driven by Brand, Region, Return Type, Reason, Sub-reason, and Return Value. | "DOA Management—Delegation of Authority management" |
| TAT | Turn Around Time — elapsed duration measured per lifecycle stage and end-to-end (24h best / 48h worst target). | "TAT—Turn Around Time" |
| CNAF | Credit Note — financial closure type raised in the client's external billing system and uploaded to RevLog Tracker. | "closed under CNAF (Credit Note)" |
| FOC | Free of Cost — closure type where the defective product is replaced at no charge. | "replace it free of cost (FOC)" |
| Dealer | Client's B2B customers (typically hardware companies) who stock and sell power tools to end consumers. | "dealers are mostly hardware companies that stock power tools" |
| Transporter (Vendor) | Third-party logistics partner (e.g., Blue Dart, Delhivery) assigned by region to pick up returns from dealers and deliver to the warehouse. | "Transporters are our vendors" |
| Region / Belt | Geographical zone metadata (e.g., North, South, East, West, West 1, West 2\) used to map Dealers to Transporters and route DOA approvals. | "a region is like a 'belt,' a parameter or metadata" |
| Initiator | Field agent who inspects defective products at the dealer's site and creates the return ticket in RevLog Tracker. | "Who creates the return? We call them the 'initiator.'" |
| In-charge | Role label assigned to Business Users in Admin Console granting edit access to a specific lifecycle stage (e.g., Warehouse In-charge, Inspection In-charge). | "mark them as 'Warehouse In-charge.' This is also metadata." |
| Bansa | Example brand name used by the client during discovery. | "If my brand is Bansa, Bansa has certain dealers." |
| PWA | Progressive Web App — web application installable as a home-screen shortcut on iPads/mobiles for a full-screen app-like experience. | "install it as a PWA and use it in full-screen" |

# **Coverage Audit**

## **(a) Estimated Completeness: \~78%**

* **Strong Coverage (85–95%):** Core happy-path workflows for both Admin Console and Tracker, RBAC/multi-role model, stage-level data capture, bulk upload columns, attachment limits, notification triggers, and explicit exclusions.  
* **Weak / Missing Coverage (0–40%):** Non-functional SLAs (uptime, concurrency, retention/archival, compliance), exception edge cases (rejection loops, zero-match DOA, dealer self-courier), financial calculation mechanics, and deployment/domain architecture.

## **(b) Top 5 Highest-Risk Ambiguities Blocking Accurate Estimation**

1. **Return Value Calculation & Bulk Upload Mismatch:** Unclear whether Return Value is manually entered or auto-calculated from Product Price x Quantity, and how bulk-uploaded items populate Return Value (missing from template columns).  
2. **Transporter Google Sign-In Constraint:** Forcing external logistics vendors (Blue Dart, Delhivery, etc.) to authenticate via Google Sign-In risks blocking Stage 3 adoption if vendors use non-Google corporate email systems.  
3. **TAT Clock & 12-Hour Escalation Semantics:** Unclear if 24h/48h TAT and 12h inactivity alerts run 24/7 or on business hours, and whether In-Transit shipping time triggers false-positive inactivity escalations.  
4. **Unresolved Exception Paths (Approver Reject, Small-Product Courier, DOA Misses):** No defined state transitions for Approver rejection (terminal vs. rework loop), dealer self-couriered small items, or tickets matching zero DOA rules / zero regional transporters.  
5. **Phasing & Domain/Architecture Alignment:** Conflicting statements on whether RevLog Admin Console and RevLog Tracker ship in separate phases or together, subdomain vs. path-based routing, and how data is shared with the separate RevLog Insights module.

## **(c) Recommended Next Workshop Agenda (60–90 Minutes — BRD Sign-Off & Edge-Case Resolution)**

1. **Exception & State-Machine Walkthrough (20 min):** Lock down Approver Reject behavior, Small-Product Dealer Courier flow, Direct-to-Warehouse quantity handling, and DOA/Transporter zero-match fallbacks.  
2. **Data & Financial Rules Verification (15 min):** Confirm Return Value calculation (manual vs. auto-price), Bulk Upload template finalization, currency rules, and SAP export sample review.  
3. **SLA, TAT & Notification Rules (15 min):** Define calendar vs. business hours for 24h/48h TAT, confirm In-Transit alert behavior, and review the 3 standard Dealer email templates.  
4. **Auth, Tenancy & Architecture Alignment (15 min):** Validate Transporter Google Sign-In feasibility, confirm Super Admin ownership/emails, resolve subdomain vs. path URLs, and align data boundaries with RevLog Insights.  
5. **NFRs, Sizing & Release Milestones (15 min):** Capture expected user/ticket volumes, retention policies, and lock Phase 1 vs. Phase 2 delivery dates.

