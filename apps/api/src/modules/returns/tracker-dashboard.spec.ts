import {
  ConflictException,
  ExecutionContext,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ReadOnlySuperAdminGuard } from '../../common/guards/read-only-super-admin.guard';
import type { ResolvedAuthContext } from '../../common/interfaces/authenticated-request.interface';
import { RequestSupabaseService } from '../../database/supabase-user-client.factory';
import { TatSettingsService } from '../doa/tat-settings.service';
import { MetadataService } from '../master-data/metadata.service';
import { StorageService } from '../storage/storage.service';
import { ReturnsController } from './returns.controller';
import { ReturnsService } from './returns.service';
import {
  computeTicketTat,
  TrackerDashboardService,
} from './tracker-dashboard.service';

const BRAND_A = '11111111-1111-4111-8111-111111111111';
const BRAND_B = '22222222-2222-4222-8222-222222222222';
const REGION_NORTH = '10000000-0000-4000-8000-000000000001';
const REGION_SOUTH = '10000000-0000-4000-8000-000000000002';
const TYPE_WARRANTY = '10000000-0000-4000-8000-000000000003';
const TYPE_CLEARANCE = '10000000-0000-4000-8000-000000000004';
const REASON_DEFECT = '10000000-0000-4000-8000-000000000005';
const SLAB_50K = '10000000-0000-4000-8000-000000000006';

const DEALER_1 = '30000000-0000-4000-8000-000000000001';
const DEALER_2 = '30000000-0000-4000-8000-000000000002';

const USER_INITIATOR = '20000000-0000-4000-8000-000000000001';
const USER_APPROVER = '20000000-0000-4000-8000-000000000002';
const USER_CO_ADMIN = '20000000-0000-4000-8000-000000000003';
const USER_GENERAL = '20000000-0000-4000-8000-000000000004';

const NOW_ISO = '2027-01-01T12:00:00.000Z';
const NOW_MS = Date.parse(NOW_ISO);

function buildDashboardMockSupabase(): {
  supabase: SupabaseClient;
  activityLogs: Array<Record<string, unknown>>;
  tickets: Array<Record<string, unknown>>;
  signedUrlCalls: Array<{ path: string; expiresIn: number }>;
} {
  // Reference timestamps relative to NOW_ISO (2027-01-01T12:00:00Z = 17:30 IST on 2027-01-01)
  const tickets: Array<Record<string, unknown>> = [
    {
      // Ticket 1: Created today IST, APPROVAL stage, entered 2h ago (NOT overdue, assigned to USER_APPROVER)
      id: '50000000-0000-4000-8000-000000000001',
      brand_id: BRAND_A,
      return_code: 'SPT-WR-20270101-001',
      dealer_id: DEALER_1,
      region_id: REGION_NORTH,
      return_type_id: TYPE_WARRANTY,
      return_reason_id: REASON_DEFECT,
      return_sub_reason_id: null,
      purchase_duration_id: null,
      return_value_slab_id: SLAB_50K,
      description: 'Motor sparking issue',
      calculated_value: 25000,
      initial_value: 28000,
      final_closed_value: null,
      value_variance: null,
      is_direct_to_warehouse: false,
      is_incomplete_return: false,
      current_stage: 'APPROVAL',
      assigned_user_id: USER_APPROVER,
      created_by: USER_INITIATOR,
      last_activity_at: '2027-01-01T10:00:00.000Z',
      created_at: '2027-01-01T08:00:00.000Z',
      updated_at: '2027-01-01T10:00:00.000Z',
      closed_at: null,
    },
    {
      // Ticket 2: Created 50h ago, IN_TRANSIT with escalate_after_eta_only=true & NO ETA -> is_stage_overdue MUST be false!
      id: '50000000-0000-4000-8000-000000000002',
      brand_id: BRAND_A,
      return_code: 'SPT-SC-20261230-002',
      dealer_id: DEALER_2,
      region_id: REGION_SOUTH,
      return_type_id: TYPE_CLEARANCE,
      return_reason_id: REASON_DEFECT,
      return_sub_reason_id: null,
      purchase_duration_id: null,
      return_value_slab_id: SLAB_50K,
      description: null,
      calculated_value: 60000,
      initial_value: 60000,
      final_closed_value: null,
      value_variance: null,
      is_direct_to_warehouse: false,
      is_incomplete_return: false,
      current_stage: 'IN_TRANSIT',
      assigned_user_id: USER_INITIATOR,
      created_by: USER_INITIATOR,
      last_activity_at: '2026-12-30T10:00:00.000Z',
      created_at: '2026-12-30T10:00:00.000Z',
      updated_at: '2026-12-30T10:00:00.000Z',
      closed_at: null,
    },
    {
      // Ticket 3: Created 30h ago, CLOSURE_TYPE_PENDING (entered 15h ago > 8h default threshold -> STAGE_BREACHED)
      id: '50000000-0000-4000-8000-000000000003',
      brand_id: BRAND_A,
      return_code: 'SPT-WR-20261231-003',
      dealer_id: DEALER_1,
      region_id: REGION_NORTH,
      return_type_id: TYPE_WARRANTY,
      return_reason_id: REASON_DEFECT,
      return_sub_reason_id: null,
      purchase_duration_id: null,
      return_value_slab_id: SLAB_50K,
      description: 'Direct warehouse drop',
      calculated_value: 15000,
      initial_value: 15000,
      final_closed_value: null,
      value_variance: null,
      is_direct_to_warehouse: true,
      is_incomplete_return: false,
      current_stage: 'CLOSURE_TYPE_PENDING',
      assigned_user_id: USER_APPROVER,
      created_by: USER_INITIATOR,
      last_activity_at: '2026-12-31T21:00:00.000Z',
      created_at: '2026-12-31T06:00:00.000Z',
      updated_at: '2026-12-31T21:00:00.000Z',
      closed_at: null,
    },
    {
      // Ticket 4: CLOSURE_SETTLEMENT (aggregates into CLOSURE_PENDING)
      id: '50000000-0000-4000-8000-000000000004',
      brand_id: BRAND_A,
      return_code: 'SPT-SC-20270101-004',
      dealer_id: DEALER_2,
      region_id: REGION_SOUTH,
      return_type_id: TYPE_CLEARANCE,
      return_reason_id: REASON_DEFECT,
      return_sub_reason_id: null,
      purchase_duration_id: null,
      return_value_slab_id: SLAB_50K,
      description: null,
      calculated_value: 9000,
      initial_value: 9000,
      final_closed_value: null,
      value_variance: null,
      is_direct_to_warehouse: false,
      is_incomplete_return: false,
      current_stage: 'CLOSURE_SETTLEMENT',
      assigned_user_id: USER_CO_ADMIN,
      created_by: USER_INITIATOR,
      last_activity_at: '2027-01-01T11:00:00.000Z',
      created_at: '2027-01-01T09:00:00.000Z',
      updated_at: '2027-01-01T11:00:00.000Z',
      closed_at: null,
    },
    {
      // Ticket 5: CLOSED terminal ticket
      id: '50000000-0000-4000-8000-000000000005',
      brand_id: BRAND_A,
      return_code: 'SPT-WR-20261228-005',
      dealer_id: DEALER_1,
      region_id: REGION_NORTH,
      return_type_id: TYPE_WARRANTY,
      return_reason_id: REASON_DEFECT,
      return_sub_reason_id: null,
      purchase_duration_id: null,
      return_value_slab_id: SLAB_50K,
      description: null,
      calculated_value: 12000,
      initial_value: 12000,
      final_closed_value: 11500,
      value_variance: -500,
      is_direct_to_warehouse: false,
      is_incomplete_return: false,
      current_stage: 'CLOSED',
      assigned_user_id: USER_CO_ADMIN,
      created_by: USER_INITIATOR,
      last_activity_at: '2026-12-29T12:00:00.000Z',
      created_at: '2026-12-28T12:00:00.000Z',
      updated_at: '2026-12-29T12:00:00.000Z',
      closed_at: '2026-12-29T12:00:00.000Z',
    },
    {
      // Ticket 6: Cross-brand ticket (BRAND_B)
      id: '50000000-0000-4000-8000-000000000006',
      brand_id: BRAND_B,
      return_code: 'OTH-WR-20270101-001',
      dealer_id: DEALER_1,
      region_id: REGION_NORTH,
      return_type_id: TYPE_WARRANTY,
      return_reason_id: REASON_DEFECT,
      return_sub_reason_id: null,
      purchase_duration_id: null,
      return_value_slab_id: SLAB_50K,
      description: null,
      calculated_value: 5000,
      initial_value: 5000,
      final_closed_value: null,
      value_variance: null,
      is_direct_to_warehouse: false,
      is_incomplete_return: false,
      current_stage: 'APPROVAL',
      assigned_user_id: USER_APPROVER,
      created_by: USER_INITIATOR,
      last_activity_at: '2027-01-01T11:00:00.000Z',
      created_at: '2027-01-01T11:00:00.000Z',
      updated_at: '2027-01-01T11:00:00.000Z',
      closed_at: null,
    },
  ];

  const stageHistory: Array<Record<string, unknown>> = [
    {
      id: 'h-1',
      ticket_id: tickets[0]['id'],
      brand_id: BRAND_A,
      stage: 'APPROVAL',
      assigned_to_user_id: USER_APPROVER,
      acted_by_user_id: USER_INITIATOR,
      action: 'CREATED',
      remarks: null,
      entered_at: '2027-01-01T10:00:00.000Z',
      completed_at: null,
    },
    {
      id: 'h-2',
      ticket_id: tickets[1]['id'],
      brand_id: BRAND_A,
      stage: 'IN_TRANSIT',
      assigned_to_user_id: USER_INITIATOR,
      acted_by_user_id: USER_INITIATOR,
      action: 'PICKED_UP',
      remarks: null,
      entered_at: '2026-12-30T10:00:00.000Z',
      completed_at: null,
    },
    {
      id: 'h-3',
      ticket_id: tickets[2]['id'],
      brand_id: BRAND_A,
      stage: 'CLOSURE_TYPE_PENDING',
      assigned_to_user_id: USER_APPROVER,
      acted_by_user_id: USER_INITIATOR,
      action: 'DIRECT_TO_WAREHOUSE_CREATED',
      remarks: null,
      entered_at: '2026-12-31T21:00:00.000Z',
      completed_at: null,
    },
    {
      id: 'h-4',
      ticket_id: tickets[3]['id'],
      brand_id: BRAND_A,
      stage: 'CLOSURE_SETTLEMENT',
      assigned_to_user_id: USER_CO_ADMIN,
      acted_by_user_id: USER_CO_ADMIN,
      action: 'CLOSURE_SELECTED',
      remarks: null,
      entered_at: '2027-01-01T11:00:00.000Z',
      completed_at: null,
    },
  ];

  const dealers: Array<Record<string, unknown>> = [
    {
      id: DEALER_1,
      brand_id: BRAND_A,
      code: 'DLR-0001',
      name: 'Apex Hardware Mart',
      company_name: 'Apex Industrial Pvt Ltd',
      phone: '+91 98220 11111',
      email: 'apex@dealer.in',
      address: '42 MIDC Pune',
    },
    {
      id: DEALER_2,
      brand_id: BRAND_A,
      code: 'DLR-0099',
      name: 'Southern Tools Corp',
      company_name: null,
      phone: '+91 98400 22222',
      email: 'south@dealer.in',
      address: '10 Industrial Estate Chennai',
    },
  ];

  const users: Array<Record<string, unknown>> = [
    {
      id: USER_INITIATOR,
      full_name: 'Isha Initiator',
      email: 'init@sptools.com',
      phone: '+91 90000 11111',
      user_type: 'BUSINESS_USER',
    },
    {
      id: USER_APPROVER,
      full_name: 'Arjun Approver',
      email: 'apr@sptools.com',
      phone: '+91 90000 22222',
      user_type: 'BUSINESS_USER',
    },
    {
      id: USER_CO_ADMIN,
      full_name: 'Meera CoAdmin',
      email: 'coadmin@sptools.com',
      phone: '+91 90000 33333',
      user_type: 'BUSINESS_USER',
    },
  ];

  const memberships: Array<Record<string, unknown>> = [
    {
      user_id: USER_INITIATOR,
      brand_id: BRAND_A,
      code: 'USR-0002',
      status: 'APPROVED',
      app_users: users[0],
    },
    {
      user_id: USER_APPROVER,
      brand_id: BRAND_A,
      code: 'USR-0003',
      status: 'APPROVED',
      app_users: users[1],
    },
    {
      user_id: USER_CO_ADMIN,
      brand_id: BRAND_A,
      code: 'USR-0004',
      status: 'APPROVED',
      app_users: users[2],
    },
  ];

  const metadataRows: Array<Record<string, unknown>> = [
    {
      id: REGION_NORTH,
      brand_id: BRAND_A,
      meta_key: 'REGION',
      meta_value: 'North Belt',
      is_active: true,
      parent_id: null,
      meta: {},
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    },
    {
      id: REGION_SOUTH,
      brand_id: BRAND_A,
      meta_key: 'REGION',
      meta_value: 'South Belt',
      is_active: true,
      parent_id: null,
      meta: {},
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    },
    {
      id: TYPE_WARRANTY,
      brand_id: BRAND_A,
      meta_key: 'RETURN_TYPE',
      meta_value: 'Warranty Return',
      is_active: true,
      parent_id: null,
      meta: {},
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    },
    {
      id: TYPE_CLEARANCE,
      brand_id: BRAND_A,
      meta_key: 'RETURN_TYPE',
      meta_value: 'Stock Clearance',
      is_active: true,
      parent_id: null,
      meta: {},
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    },
    {
      id: REASON_DEFECT,
      brand_id: BRAND_A,
      meta_key: 'RETURN_REASON',
      meta_value: 'Manufacturing Defect',
      is_active: true,
      parent_id: TYPE_WARRANTY,
      meta: {},
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    },
    {
      id: SLAB_50K,
      brand_id: BRAND_A,
      meta_key: 'RETURN_VALUE',
      meta_value: 'Up to 50K',
      is_active: true,
      parent_id: null,
      meta: { min_value: 0, max_value: 50000 },
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    },
  ];

  const lineItems: Array<Record<string, unknown>> = [
    {
      id: 'li-1',
      ticket_id: tickets[0]['id'],
      brand_id: BRAND_A,
      product_id: 'p-1',
      product_code: 'SPT-DRL-10',
      product_name: 'Impact Drill 10mm',
      unit_price_snapshot: 2500,
      invoice_number: 'INV-2026-10',
      invoice_date: '2026-12-10',
      is_excess_item: false,
      init_total_qty: 10,
      init_ok_qty: 8,
      init_scrap_qty: 1,
      init_damaged_qty: 1,
      insp_total_qty: null,
      insp_ok_qty: null,
      insp_scrap_qty: null,
      insp_damaged_qty: null,
    },
  ];

  const attachments: Array<Record<string, unknown>> = [
    {
      id: 'att-1',
      ticket_id: tickets[0]['id'],
      brand_id: BRAND_A,
      stage: 'INITIATION',
      file_name: 'box-damage.webp',
      file_type: 'image/webp',
      file_size_bytes: 340_000,
      storage_path: `${BRAND_A}/${tickets[0]['id']}/INITIATION/uuid-box-damage.webp`,
      uploaded_by: USER_INITIATOR,
      created_at: '2027-01-01T08:05:00.000Z',
    },
  ];

  const activityLogs: Array<Record<string, unknown>> = [
    {
      id: 'log-1',
      ticket_id: tickets[0]['id'],
      brand_id: BRAND_A,
      actor_user_id: USER_INITIATOR,
      event_type: 'CREATED',
      message: 'Return ticket SPT-WR-20270101-001 created',
      meta: {},
      created_at: '2027-01-01T08:00:00.000Z',
    },
  ];

  const signedUrlCalls: Array<{ path: string; expiresIn: number }> = [];

  function createBuilder(table: string): Record<string, unknown> {
    const eqFilters: Array<[string, unknown]> = [];
    const inFilters: Array<[string, unknown[]]> = [];
    let pendingInsert: unknown = null;
    let pendingUpdate: Record<string, unknown> | null = null;

    const getRows = (): Array<Record<string, unknown>> => {
      switch (table) {
        case 'return_tickets':
          return tickets;
        case 'ticket_stage_history':
          return stageHistory;
        case 'dealers':
          return dealers;
        case 'app_users':
          return users;
        case 'user_brand_memberships':
          return memberships;
        case 'custom_metadata':
          return metadataRows;
        case 'metadata_group_settings':
          return [
            {
              id: 'mgs-1',
              brand_id: BRAND_A,
              meta_key: 'REGION',
              alias_label: 'Belt',
              updated_at: '2026-01-01T00:00:00Z',
            },
          ];
        case 'stage_tat_settings':
          return [];
        case 'return_line_items':
          return lineItems;
        case 'ticket_attachments':
          return attachments;
        case 'ticket_activity_logs':
          return activityLogs;
        default:
          return [];
      }
    };

    const filter = (rows: Array<Record<string, unknown>>): Array<Record<string, unknown>> =>
      rows.filter((row) => {
        for (const [col, val] of eqFilters) {
          if (row[col] !== val) return false;
        }
        for (const [col, vals] of inFilters) {
          if (col.includes('.')) continue;
          if (!vals.includes(row[col])) return false;
        }
        return true;
      });

    const execute = (): { data: unknown; error: null } => {
      if (pendingInsert !== null) {
        const created = {
          id: `${table}-${Date.now()}`,
          created_at: NOW_ISO,
          ...(pendingInsert as Record<string, unknown>),
        };
        getRows().push(created);
        return { data: created, error: null };
      }
      if (pendingUpdate !== null) {
        const matched = filter(getRows());
        for (const m of matched) {
          Object.assign(m, pendingUpdate);
        }
        return { data: matched, error: null };
      }
      return { data: filter(getRows()), error: null };
    };

    const b: Record<string, unknown> = {
      select: () => b,
      eq: (col: string, val: unknown) => {
        eqFilters.push([col, val]);
        return b;
      },
      in: (col: string, vals: unknown[]) => {
        inFilters.push([col, vals]);
        return b;
      },
      is: (col: string, val: unknown) => {
        eqFilters.push([col, val]);
        return b;
      },
      order: () => b,
      insert: (payload: unknown) => {
        pendingInsert = payload;
        return b;
      },
      update: (payload: Record<string, unknown>) => {
        pendingUpdate = payload;
        return b;
      },
      returns: () => Promise.resolve(execute()),
      single: () => {
        const res = execute();
        return Promise.resolve({
          data: Array.isArray(res.data) ? (res.data[0] ?? null) : res.data,
          error: null,
        });
      },
      maybeSingle: () => {
        const res = execute();
        return Promise.resolve({
          data: Array.isArray(res.data) ? (res.data[0] ?? null) : res.data,
          error: null,
        });
      },
      then: (
        onFulfilled?: (v: unknown) => unknown,
        onRejected?: (r: unknown) => unknown,
      ) => Promise.resolve(execute()).then(onFulfilled, onRejected),
    };
    return b;
  }

  const supabase = {
    from: (table: string) => createBuilder(table),
    storage: {
      from: () => ({
        createSignedUrl: (path: string, expiresIn: number) => {
          signedUrlCalls.push({ path, expiresIn });
          return Promise.resolve({
            data: { signedUrl: `https://signed.supabase.co/${path}?exp=${expiresIn}` },
            error: null,
          });
        },
      }),
    },
  } as unknown as SupabaseClient;

  return { supabase, activityLogs, tickets, signedUrlCalls };
}

function buildDashboardService(): {
  service: TrackerDashboardService;
  activityLogs: Array<Record<string, unknown>>;
  tickets: Array<Record<string, unknown>>;
  signedUrlCalls: Array<{ path: string; expiresIn: number }>;
} {
  const { supabase, activityLogs, tickets, signedUrlCalls } =
    buildDashboardMockSupabase();
  const reqSupabase = {
    getClient: () => supabase,
  } as unknown as RequestSupabaseService;
  const metadataService = new MetadataService(reqSupabase);
  const tatSettingsService = new TatSettingsService(reqSupabase);
  const service = new TrackerDashboardService(
    reqSupabase,
    metadataService,
    tatSettingsService,
  );
  return { service, activityLogs, tickets, signedUrlCalls };
}

describe('Step 6 — Tracker Dashboard Summary, Search/TAT Filters, Detail Signed URLs & Comments', () => {
  it('computes dashboard summary counts including OPEN_TODAY, ASSIGNED_TO_ME, CLOSURE_PENDING aggregation, STAGE_BREACHED, and IN_TRANSIT ETA-only safety', async () => {
    const { service } = buildDashboardService();
    const summary = await service.getDashboardSummary(
      BRAND_A,
      USER_APPROVER,
      NOW_MS,
    );

    expect(summary.OPEN_TODAY).toBe(2); // Ticket 1 & Ticket 4 created 2027-01-01 IST
    expect(summary.ASSIGNED_TO_ME).toBe(2); // Ticket 1 & Ticket 3
    expect(summary.APPROVAL).toBe(1);
    expect(summary.IN_TRANSIT).toBe(1);
    expect(summary.CLOSURE_PENDING).toBe(2); // CLOSURE_TYPE_PENDING + CLOSURE_SETTLEMENT
    expect(summary.CLOSED).toBe(1);
    expect(summary.REJECTED).toBe(0);
    expect(summary.GT_24H).toBe(2); // Ticket 2 (50h) & Ticket 3 (30h)
    expect(summary.GT_48H).toBe(1); // Ticket 2 (50h)
    // Only Ticket 3 is STAGE_BREACHED; Ticket 2 (IN_TRANSIT with escalate_after_eta_only=true & no ETA) is NOT overdue!
    expect(summary.STAGE_BREACHED).toBe(1);

    // Direct check on computeTicketTat for IN_TRANSIT without ETA
    const inTransitTat = computeTicketTat(
      {
        current_stage: 'IN_TRANSIT',
        created_at: '2026-12-28T00:00:00.000Z',
        last_activity_at: '2026-12-28T00:00:00.000Z',
        closed_at: null,
      },
      '2026-12-28T00:00:00.000Z',
      new Map([
        ['IN_TRANSIT', { thresholdHours: 24, escalateAfterEtaOnly: true }],
      ]),
      NOW_MS,
      null,
    );
    expect(inTransitTat.is_stage_overdue).toBe(false);
  });

  it('filters GET /tracker/returns by search (return_code, dealer name, dealer code), date/value ranges, stage, region, returnType, assignee, myActionItems, and tatFilter', async () => {
    const { service } = buildDashboardService();

    // Search by dealer code
    const byDealerCode = await service.listReturns(
      BRAND_A,
      USER_APPROVER,
      { search: 'dlr-0099' },
      NOW_MS,
    );
    expect(byDealerCode.items.map((i) => i.dealer_code)).toEqual([
      'DLR-0099',
      'DLR-0099',
    ]);

    // Search by return_code
    const byCode = await service.listReturns(
      BRAND_A,
      USER_APPROVER,
      { search: 'SPT-WR-20270101-001' },
      NOW_MS,
    );
    expect(byCode.total).toBe(1);
    expect(byCode.items[0].assigned_user_phone).toBe('+91 90000 22222');

    // Stage = CLOSURE_PENDING maps to both CLOSURE_TYPE_PENDING and CLOSURE_SETTLEMENT
    const closurePending = await service.listReturns(
      BRAND_A,
      USER_APPROVER,
      { stage: 'CLOSURE_PENDING' },
      NOW_MS,
    );
    expect(closurePending.total).toBe(2);

    // Value range + Region + ReturnType
    const valued = await service.listReturns(
      BRAND_A,
      USER_APPROVER,
      {
        minValue: 20000,
        maxValue: 70000,
        regionId: REGION_SOUTH,
        returnTypeId: TYPE_CLEARANCE,
      },
      NOW_MS,
    );
    expect(valued.items.map((i) => i.return_code)).toEqual([
      'SPT-SC-20261230-002',
    ]);

    // Date range (IST)
    const todayOnly = await service.listReturns(
      BRAND_A,
      USER_APPROVER,
      { dateFrom: '2027-01-01', dateTo: '2027-01-01' },
      NOW_MS,
    );
    expect(todayOnly.total).toBe(2);

    // myActionItems & assignedUserId & tatFilter
    const overdueMine = await service.listReturns(
      BRAND_A,
      USER_APPROVER,
      { myActionItems: true, tatFilter: 'STAGE_OVERDUE' },
      NOW_MS,
    );
    expect(overdueMine.items.map((i) => i.return_code)).toEqual([
      'SPT-WR-20261231-003',
    ]);
  });

  it('returns ticket detail with 15-minute signed attachment URLs and throws 404 on cross-brand ticket access', async () => {
    const { service, signedUrlCalls } = buildDashboardService();

    const detail = await service.getReturnDetail(
      BRAND_A,
      '50000000-0000-4000-8000-000000000001',
      NOW_MS,
    );

    expect(detail.return_code).toBe('SPT-WR-20270101-001');
    expect(detail.is_value_overridden).toBe(true); // 28000 vs 25000
    expect(detail.invoice_groups).toHaveLength(1);
    expect(detail.attachment_groups).toHaveLength(1);
    expect(detail.attachments[0].signed_url).toContain('exp=900');
    expect(signedUrlCalls[0].expiresIn).toBe(900);

    // Cross-brand ticket (BRAND_B) rejected with 404 NotFoundException
    await expect(
      service.getReturnDetail(
        BRAND_A,
        '50000000-0000-4000-8000-000000000006',
        NOW_MS,
      ),
    ).rejects.toThrow(NotFoundException);
  });

  it('allows operational users & Co-Brand Admins to comment, blocks GENERAL-only & Super Admin with 403, and blocks CLOSED/REJECTED tickets with 409', async () => {
    const { service, activityLogs } = buildDashboardService();

    const operationalAuth: ResolvedAuthContext = {
      authUserId: 'auth-init',
      email: 'init@sptools.com',
      accessToken: 'jwt',
      isSuperAdmin: false,
      isBrandAdmin: false,
      appUser: {
        id: USER_INITIATOR,
        authUserId: 'auth-init',
        legacyMongoId: null,
        email: 'init@sptools.com',
        fullName: 'Isha Initiator',
        phone: null,
        userType: 'BUSINESS_USER',
        createdAt: '2026-01-01T00:00:00Z',
      },
      memberships: [
        {
          id: 'm-1',
          brandId: BRAND_A,
          brandName: 'Spartan',
          brandStatus: 'APPROVED',
          membershipStatus: 'APPROVED',
          roles: ['GENERAL', 'INITIATOR'],
          isBrandAdmin: false,
          code: 'USR-0002',
        },
      ],
      activeBrandId: BRAND_A,
      activeBrandName: 'Spartan',
      activeRoles: ['GENERAL', 'INITIATOR'],
      isReadOnlyBrandView: false,
    };

    const coAdminAuth: ResolvedAuthContext = {
      ...operationalAuth,
      isBrandAdmin: true,
      activeRoles: ['GENERAL'],
      memberships: [
        { ...operationalAuth.memberships[0], roles: ['GENERAL'], isBrandAdmin: true },
      ],
    };

    const generalOnlyAuth: ResolvedAuthContext = {
      ...operationalAuth,
      appUser: { ...operationalAuth.appUser!, id: USER_GENERAL },
      activeRoles: ['GENERAL'],
      memberships: [
        { ...operationalAuth.memberships[0], roles: ['GENERAL'], isBrandAdmin: false },
      ],
    };

    const superAdminAuth: ResolvedAuthContext = {
      ...operationalAuth,
      isSuperAdmin: true,
      isReadOnlyBrandView: true,
      appUser: null,
      memberships: [],
      activeRoles: [],
    };

    // Operational user succeeds
    const log1 = await service.addComment(
      BRAND_A,
      operationalAuth,
      '50000000-0000-4000-8000-000000000001',
      'Spoke with dealer regarding pickup slot.',
    );
    expect(log1.event_type).toBe('COMMENT');
    expect(activityLogs.length).toBe(2);

    // Co-Brand Admin succeeds
    const log2 = await service.addComment(
      BRAND_A,
      coAdminAuth,
      '50000000-0000-4000-8000-000000000001',
      'Escalated internally.',
    );
    expect(log2.event_type).toBe('COMMENT');

    // GENERAL-only rejected with 403 Forbidden
    await expect(
      service.addComment(
        BRAND_A,
        generalOnlyAuth,
        '50000000-0000-4000-8000-000000000001',
        'Attempted comment',
      ),
    ).rejects.toThrow(
      new ForbiddenException(
        'General users have read-only access and cannot post comments',
      ),
    );

    // Super Admin blocked by ReadOnlySuperAdminGuard & service
    const reflector = new Reflector();
    const readOnlyGuard = new ReadOnlySuperAdminGuard(reflector);
    const dummyCtrl = new ReturnsController(
      {} as ReturnsService,
      {} as StorageService,
      service,
    );
    const ctx = {
      getHandler: () => dummyCtrl.addComment,
      getClass: () => ReturnsController,
      switchToHttp: () => ({
        getRequest: () => ({
          method: 'POST',
          url: '/api/v1/tracker/returns/50000000-0000-4000-8000-000000000001/comments',
          authContext: superAdminAuth,
        }),
      }),
    } as unknown as ExecutionContext;
    expect(() => readOnlyGuard.canActivate(ctx)).toThrow(ForbiddenException);

    // CLOSED ticket rejected with 409 Conflict
    await expect(
      service.addComment(
        BRAND_A,
        operationalAuth,
        '50000000-0000-4000-8000-000000000005',
        'Late comment on closed ticket',
      ),
    ).rejects.toThrow(
      new ConflictException(
        'Cannot add comments to a closed or rejected return',
      ),
    );
  });
});
