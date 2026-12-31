-- RevLog 2.0 — Supplemental Locked SQL DDL Reference
-- Extracted from Section 5 of docs/playbook/RevLog_2.0_10_Step_Playbook.md

-- 1. Super Admin Dynamic Allowlist (Step 1/2)
CREATE TABLE super_admin_allowlist (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  added_by UUID REFERENCES app_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Stage TAT & Escalation Settings per Brand (Step 4)
CREATE TABLE stage_tat_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  stage TEXT NOT NULL CHECK (stage IN (
    'APPROVAL', 'TRANSPORT_ASSIGN', 'PICKUP_PENDING', 'IN_TRANSIT',
    'WAREHOUSE_RECEIPT', 'INSPECTION', 'CLOSURE_TYPE_PENDING', 'CLOSURE_SETTLEMENT'
  )),
  threshold_hours INT NOT NULL CHECK (threshold_hours > 0),
  escalation_interval_hours INT NOT NULL CHECK (escalation_interval_hours > 0),
  escalate_after_eta_only BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (brand_id, stage)
);

-- 3. Daily IST Return Code Counter & Stage Attachments (Step 5)
CREATE TABLE return_code_counters (
  brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  counter_date DATE NOT NULL,
  last_seq INT NOT NULL DEFAULT 0,
  PRIMARY KEY (brand_id, counter_date)
);

CREATE TABLE ticket_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES return_tickets(id) ON DELETE CASCADE,
  brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  stage TEXT NOT NULL,
  file_name TEXT NOT NULL,
  file_type TEXT NOT NULL,
  file_size_bytes INT NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 5242880),
  storage_path TEXT NOT NULL,
  uploaded_by UUID NOT NULL REFERENCES app_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Transport & Docket Records (Step 7)
CREATE TABLE transport_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID UNIQUE NOT NULL REFERENCES return_tickets(id) ON DELETE CASCADE,
  brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  transporter_id UUID NOT NULL REFERENCES transporters(id),
  pickup_person_name TEXT,
  pickup_person_mobile TEXT,
  pickup_vehicle_no TEXT,
  expected_pickup_date DATE,
  picked_up_at TIMESTAMPTZ,
  docket_number TEXT,
  total_boxes INT CHECK (total_boxes IS NULL OR total_boxes > 0),
  total_weight_kg NUMERIC(10,2) CHECK (total_weight_kg IS NULL OR total_weight_kg > 0),
  estimated_delivery_date TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. Warehouse Box-Level Receipt (Step 8)
CREATE TABLE warehouse_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID UNIQUE NOT NULL REFERENCES return_tickets(id) ON DELETE CASCADE,
  brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  received_by UUID NOT NULL REFERENCES app_users(id),
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  total_boxes_received INT NOT NULL CHECK (total_boxes_received >= 0),
  total_weight_kg NUMERIC(10,2) NOT NULL CHECK (total_weight_kg >= 0),
  ok_boxes INT NOT NULL CHECK (ok_boxes >= 0),
  damaged_boxes INT NOT NULL CHECK (damaged_boxes >= 0),
  remarks TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_box_counts CHECK (ok_boxes + damaged_boxes = total_boxes_received)
);

-- 6. Two-Step Closure Record (Step 8)
CREATE TABLE closure_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID UNIQUE NOT NULL REFERENCES return_tickets(id) ON DELETE CASCADE,
  brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  closure_type TEXT NOT NULL CHECK (closure_type IN ('CNAF', 'FOC', 'WARRANTY', 'REJECT')),
  decided_by UUID NOT NULL REFERENCES app_users(id),
  decided_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  closure_incharge_id UUID REFERENCES app_users(id),
  credit_note_number TEXT,
  final_closed_value NUMERIC(12,2),
  remarks TEXT,
  closed_at TIMESTAMPTZ
);

-- 7. In-App Realtime Notifications (Step 9)
CREATE TABLE notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  recipient_user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  ticket_id UUID REFERENCES return_tickets(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_read BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
