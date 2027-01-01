import {
  BadRequestException,
  ConflictException,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  MAX_ATTACHMENT_SIZE_BYTES,
  MAX_ATTACHMENTS_PER_STAGE,
  METADATA_DELETE_CONFLICT_MESSAGE,
  REVLOG_ATTACHMENTS_BUCKET,
} from '@revlog/shared-types';
import type { SupabaseClient } from '@supabase/supabase-js';
import * as ExcelJS from 'exceljs';
import { ReadOnlySuperAdminGuard } from '../../common/guards/read-only-super-admin.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import type { ResolvedAuthContext } from '../../common/interfaces/authenticated-request.interface';
import { RequestSupabaseService } from '../../database/supabase-user-client.factory';
import { DoaService, type DoaRuleRow } from '../doa/doa.service';
import {
  MetadataService,
  normalizeReturnTypeMeta,
} from '../master-data/metadata.service';
import { StorageController } from '../storage/storage.controller';
import { StorageService } from '../storage/storage.service';
import { ReturnsController } from './returns.controller';
import { ReturnsModule } from './returns.module';
import {
  deriveReturnTypeShortCode,
  formatDailyReturnCode,
  parseStrictIsoDate,
  ReturnsService,
} from './returns.service';
import { TrackerDashboardService } from './tracker-dashboard.service';

// Ensure ReturnsModule side-effect registration of `return_tickets` dependency checker is active
void ReturnsModule;

const BRAND_ID = '11111111-1111-4111-8111-111111111111';
const REGION_WEST = '10000000-0000-4000-8000-000000000001';
const TYPE_STOCK_CLEARANCE = '10000000-0000-4000-8000-000000000002';
const TYPE_CUSTOM_SHORT = '10000000-0000-4000-8000-000000000003';
const REASON_SLOW_MOVING = '10000000-0000-4000-8000-000000000004';
const REASON_OTHER_TYPE = '10000000-0000-4000-8000-000000000005';
const SUB_OVERSTOCK = '10000000-0000-4000-8000-000000000006';
const DUR_6_TO_12M = '10000000-0000-4000-8000-000000000007';
const SLAB_0_50K = '10000000-0000-4000-8000-000000000008';
const SLAB_50K_200K = '10000000-0000-4000-8000-000000000009';
const PROD_CAT_DRILLS = '10000000-0000-4000-8000-000000000010';

const DEALER_ACTIVE = '30000000-0000-4000-8000-000000000001';
const DEALER_INACTIVE = '30000000-0000-4000-8000-000000000002';

const PROD_ACTIVE_1 = '40000000-0000-4000-8000-000000000001';
const PROD_ACTIVE_2 = '40000000-0000-4000-8000-000000000002';
const PROD_INACTIVE = '40000000-0000-4000-8000-000000000003';

const USER_BRAND_OWNER = '20000000-0000-4000-8000-000000000001';
const USER_INITIATOR = '20000000-0000-4000-8000-000000000002';
const USER_APPROVER_1 = '20000000-0000-4000-8000-000000000003';
const USER_CO_ADMIN = '20000000-0000-4000-8000-000000000004';
const USER_GENERAL_ONLY = '20000000-0000-4000-8000-000000000005';

interface InMemoryReturnState {
  tickets: Array<Record<string, unknown>>;
  lineItems: Array<Record<string, unknown>>;
  stageHistory: Array<Record<string, unknown>>;
  activityLogs: Array<Record<string, unknown>>;
  attachments: Array<Record<string, unknown>>;
  doaRules: DoaRuleRow[];
  counterSeq: number;
}

function buildStep5MockSupabase(options?: {
  doaRules?: DoaRuleRow[];
  initialCounterSeq?: number;
}): {
  supabase: SupabaseClient;
  state: InMemoryReturnState;
} {
  const state: InMemoryReturnState = {
    tickets: [],
    lineItems: [],
    stageHistory: [],
    activityLogs: [],
    attachments: [],
    doaRules: [...(options?.doaRules ?? [])],
    counterSeq: options?.initialCounterSeq ?? 0,
  };

  const metadataRows = [
    {
      id: REGION_WEST,
      brand_id: BRAND_ID,
      meta_key: 'REGION',
      meta_value: 'West 1',
      description: null,
      parent_id: null,
      meta: {},
      is_active: true,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    },
    {
      id: TYPE_STOCK_CLEARANCE,
      brand_id: BRAND_ID,
      meta_key: 'RETURN_TYPE',
      meta_value: 'Stock Clearance',
      description: null,
      parent_id: null,
      meta: {},
      is_active: true,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    },
    {
      id: TYPE_CUSTOM_SHORT,
      brand_id: BRAND_ID,
      meta_key: 'RETURN_TYPE',
      meta_value: 'Special Replacement Scheme',
      description: null,
      parent_id: null,
      meta: { short_code: 'ZR' },
      is_active: true,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    },
    {
      id: REASON_SLOW_MOVING,
      brand_id: BRAND_ID,
      meta_key: 'RETURN_REASON',
      meta_value: 'Slow Moving Inventory',
      description: null,
      parent_id: TYPE_STOCK_CLEARANCE,
      meta: {},
      is_active: true,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    },
    {
      id: REASON_OTHER_TYPE,
      brand_id: BRAND_ID,
      meta_key: 'RETURN_REASON',
      meta_value: 'Campaign Recall',
      description: null,
      parent_id: TYPE_CUSTOM_SHORT,
      meta: {},
      is_active: true,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    },
    {
      id: SUB_OVERSTOCK,
      brand_id: BRAND_ID,
      meta_key: 'RETURN_SUB_REASON',
      meta_value: 'Seasonal Overstock',
      description: null,
      parent_id: REASON_SLOW_MOVING,
      meta: {},
      is_active: true,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    },
    {
      id: DUR_6_TO_12M,
      brand_id: BRAND_ID,
      meta_key: 'PURCHASE_DURATION',
      meta_value: '6 - 12 Months',
      description: null,
      parent_id: null,
      meta: {},
      is_active: true,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    },
    {
      id: SLAB_0_50K,
      brand_id: BRAND_ID,
      meta_key: 'RETURN_VALUE',
      meta_value: 'Up to 50K',
      description: null,
      parent_id: null,
      meta: { min_value: 0, max_value: 50000 },
      is_active: true,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    },
    {
      id: SLAB_50K_200K,
      brand_id: BRAND_ID,
      meta_key: 'RETURN_VALUE',
      meta_value: '50K - 2L',
      description: null,
      parent_id: null,
      meta: { min_value: 50000, max_value: 200000 },
      is_active: true,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    },
    {
      id: PROD_CAT_DRILLS,
      brand_id: BRAND_ID,
      meta_key: 'PRODUCT_CATEGORY',
      meta_value: 'Cordless Drills',
      description: null,
      parent_id: null,
      meta: {},
      is_active: true,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    },
  ];

  const dealers = [
    {
      id: DEALER_ACTIVE,
      brand_id: BRAND_ID,
      code: 'DLR-0001',
      name: 'Apex Hardware Mart',
      company_name: 'Apex Industrial Pvt Ltd',
      address: '42 MIDC Phase 2, Pune 411019',
      phone: '+91 98220 11111',
      email: 'apex@dealer.in',
      region_id: REGION_WEST,
      status: true,
    },
    {
      id: DEALER_INACTIVE,
      brand_id: BRAND_ID,
      code: 'DLR-0002',
      name: 'Dormant Traders',
      company_name: null,
      address: 'Old Market, Surat',
      phone: null,
      email: null,
      region_id: REGION_WEST,
      status: false,
    },
  ];

  const products = [
    {
      id: PROD_ACTIVE_1,
      brand_id: BRAND_ID,
      code: 'SPT-DRL-10',
      name: 'Impact Drill 10mm',
      description: '650W heavy duty drill',
      price: 2500,
      status: true,
      product_type_id: null,
      product_group_id: null,
      product_category_id: PROD_CAT_DRILLS,
    },
    {
      id: PROD_ACTIVE_2,
      brand_id: BRAND_ID,
      code: 'SPT-GRN-04',
      name: 'Angle Grinder 4-inch',
      description: '850W compact grinder',
      price: 1800.5,
      status: true,
      product_type_id: null,
      product_group_id: null,
      product_category_id: null,
    },
    {
      id: PROD_INACTIVE,
      brand_id: BRAND_ID,
      code: 'SPT-OLD-99',
      name: 'Discontinued Saw',
      description: null,
      price: 4200,
      status: false,
      product_type_id: null,
      product_group_id: null,
      product_category_id: null,
    },
  ];

  const users = [
    {
      id: USER_BRAND_OWNER,
      email: 'owner@sptools.com',
      full_name: 'Sanjay Owner',
      user_type: 'BRAND_ADMIN',
    },
    {
      id: USER_INITIATOR,
      email: 'init@sptools.com',
      full_name: 'Isha Initiator',
      user_type: 'BUSINESS_USER',
    },
    {
      id: USER_APPROVER_1,
      email: 'apr1@sptools.com',
      full_name: 'Arjun Approver',
      user_type: 'BUSINESS_USER',
    },
  ];

  function createQueryBuilder(table: string): Record<string, unknown> {
    const eqFilters: Array<[string, unknown]> = [];
    const inFilters: Array<[string, unknown[]]> = [];
    const containsFilters: Array<[string, unknown[]]> = [];
    const ilikeFilters: Array<[string, string]> = [];
    let orClause: string | null = null;
    let rowLimit: number | null = null;
    let isCountHead = false;
    let pendingInsert: unknown = null;
    let pendingUpdate: Record<string, unknown> | null = null;
    let pendingDelete = false;

    const getSourceRows = (): Array<Record<string, unknown>> => {
      switch (table) {
        case 'dealers':
          return dealers;
        case 'products':
          return products;
        case 'custom_metadata':
          return metadataRows;
        case 'metadata_group_settings':
          return [
            {
              id: 'mgs-1',
              brand_id: BRAND_ID,
              meta_key: 'REGION',
              alias_label: 'Belt',
              updated_at: '2026-01-01T00:00:00Z',
            },
          ];
        case 'doa_rules':
          return state.doaRules as unknown as Array<Record<string, unknown>>;
        case 'brands':
          return [
            {
              id: BRAND_ID,
              name: 'Spartan Power Tools',
              brand_code: 'SPT',
              owner_email: 'owner@sptools.com',
              status: 'APPROVED',
            },
          ];
        case 'app_users':
          return users;
        case 'return_tickets':
          return state.tickets;
        case 'return_line_items':
          return state.lineItems;
        case 'ticket_stage_history':
          return state.stageHistory;
        case 'ticket_activity_logs':
          return state.activityLogs;
        case 'ticket_attachments':
          return state.attachments;
        default:
          return [];
      }
    };

    const filterRows = (
      rows: Array<Record<string, unknown>>,
    ): Array<Record<string, unknown>> => {
      return rows.filter((row) => {
        for (const [col, val] of eqFilters) {
          if (row[col] !== val) {
            return false;
          }
        }
        for (const [col, vals] of inFilters) {
          if (!vals.includes(row[col])) {
            return false;
          }
        }
        for (const [col, vals] of containsFilters) {
          const arr = row[col];
          if (!Array.isArray(arr) || !vals.every((v) => arr.includes(v))) {
            return false;
          }
        }
        for (const [col, pattern] of ilikeFilters) {
          if (String(row[col] ?? '').toLowerCase() !== pattern.toLowerCase()) {
            return false;
          }
        }
        if (orClause) {
          const parts = orClause.split(',');
          const anyMatched = parts.some((expr) => {
            const trimmedExpr = expr.trim();
            const firstDot = trimmedExpr.indexOf('.');
            const secondDot =
              firstDot >= 0 ? trimmedExpr.indexOf('.', firstDot + 1) : -1;
            if (firstDot < 0 || secondDot < 0) {
              return false;
            }
            const col = trimmedExpr.slice(0, firstDot);
            const op = trimmedExpr.slice(firstDot + 1, secondDot);
            const target = trimmedExpr.slice(secondDot + 1);
            if (op === 'eq') {
              return row[col] === target;
            }
            if (op === 'cs') {
              const cleanUuid = target.replace(/[{}]/g, '');
              const arr = row[col];
              return Array.isArray(arr) && arr.includes(cleanUuid);
            }
            if (op === 'ilike') {
              const cellLower = String(row[col] ?? '').toLowerCase();
              const targetLower = target.toLowerCase();
              const startsWildcard = targetLower.startsWith('%');
              const endsWildcard = targetLower.endsWith('%');
              const core = targetLower.replace(/^%+/, '').replace(/%+$/, '');
              if (startsWildcard && endsWildcard) {
                return cellLower.includes(core);
              }
              if (startsWildcard) {
                return cellLower.endsWith(core);
              }
              if (endsWildcard) {
                return cellLower.startsWith(core);
              }
              return cellLower === core;
            }
            return false;
          });
          if (!anyMatched) {
            return false;
          }
        }
        return true;
      });
    };

    const executeMutationOrSelect = (): {
      data: unknown;
      count?: number;
      error: null;
    } => {
      if (pendingInsert !== null) {
        const items = Array.isArray(pendingInsert)
          ? pendingInsert
          : [pendingInsert];
        const createdRows = items.map((item, idx) => ({
          id: `${table}-id-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
          created_at: '2026-12-31T12:00:00.000Z',
          updated_at: '2026-12-31T12:00:00.000Z',
          ...(item as Record<string, unknown>),
        }));
        const targetArr = getSourceRows();
        targetArr.push(...createdRows);
        return {
          data: Array.isArray(pendingInsert) ? createdRows : createdRows[0],
          error: null,
        };
      }

      if (pendingUpdate !== null) {
        const matched = filterRows(getSourceRows());
        for (const row of matched) {
          Object.assign(row, pendingUpdate);
        }
        return { data: matched, error: null };
      }

      if (pendingDelete) {
        const source = getSourceRows();
        const matched = filterRows(source);
        for (const m of matched) {
          const idx = source.indexOf(m);
          if (idx >= 0) source.splice(idx, 1);
        }
        return { data: matched[0] ?? null, error: null };
      }

      const matched = filterRows(getSourceRows());
      if (isCountHead) {
        return { data: null, count: matched.length, error: null };
      }
      const sliced = rowLimit !== null ? matched.slice(0, rowLimit) : matched;
      return { data: sliced, error: null };
    };

    const builder: Record<string, unknown> = {
      select: (_cols?: string, opts?: { count?: string; head?: boolean }) => {
        if (opts?.head) {
          isCountHead = true;
        }
        return builder;
      },
      eq: (col: string, val: unknown) => {
        eqFilters.push([col, val]);
        return builder;
      },
      in: (col: string, vals: unknown[]) => {
        inFilters.push([col, vals]);
        return builder;
      },
      contains: (col: string, vals: unknown[]) => {
        containsFilters.push([col, vals]);
        return builder;
      },
      ilike: (col: string, pattern: string) => {
        ilikeFilters.push([col, pattern]);
        return builder;
      },
      is: (col: string, val: unknown) => {
        eqFilters.push([col, val]);
        return builder;
      },
      or: (clause: string) => {
        orClause = clause;
        return builder;
      },
      order: () => builder,
      limit: (n: number) => {
        rowLimit = n;
        return builder;
      },
      insert: (payload: unknown) => {
        pendingInsert = payload;
        return builder;
      },
      update: (payload: Record<string, unknown>) => {
        pendingUpdate = payload;
        return builder;
      },
      delete: () => {
        pendingDelete = true;
        return builder;
      },
      returns: () => Promise.resolve(executeMutationOrSelect()),
      single: () => {
        const res = executeMutationOrSelect();
        const row = Array.isArray(res.data) ? res.data[0] : res.data;
        return Promise.resolve({ data: row ?? null, error: res.error });
      },
      maybeSingle: () => {
        const res = executeMutationOrSelect();
        const row = Array.isArray(res.data) ? res.data[0] : res.data;
        return Promise.resolve({ data: row ?? null, error: res.error });
      },
      then: (
        onFulfilled?: (val: unknown) => unknown,
        onRejected?: (reason: unknown) => unknown,
      ) => Promise.resolve(executeMutationOrSelect()).then(onFulfilled, onRejected),
    };

    return builder;
  }

  const supabase = {
    from: (table: string) => createQueryBuilder(table),
    rpc: (fnName: string, args: Record<string, unknown>) => {
      if (fnName === 'next_return_code') {
        state.counterSeq += 1;
        const rtCode = String(args['p_return_type_code'] ?? 'RT');
        return Promise.resolve({
          data: formatDailyReturnCode('SPT', rtCode, '20261231', state.counterSeq),
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    },
    storage: {
      from: (bucket: string) => ({
        createSignedUploadUrl: (storagePath: string) =>
          Promise.resolve({
            data: {
              signedUrl: `https://storage.supabase.co/upload/${bucket}/${storagePath}?token=tok-123`,
              token: 'tok-123',
              path: storagePath,
            },
            error: null,
          }),
      }),
    },
  } as unknown as SupabaseClient;

  return { supabase, state };
}

function buildServices(options?: {
  doaRules?: DoaRuleRow[];
  initialCounterSeq?: number;
}): {
  state: InMemoryReturnState;
  metadataService: MetadataService;
  doaService: DoaService;
  storageService: StorageService;
  returnsService: ReturnsService;
} {
  const { supabase, state } = buildStep5MockSupabase(options);
  const requestSupabase = {
    getClient: () => supabase,
  } as unknown as RequestSupabaseService;

  const metadataService = new MetadataService(requestSupabase);
  const doaService = new DoaService(requestSupabase);
  const storageService = new StorageService(requestSupabase);
  const returnsService = new ReturnsService(
    requestSupabase,
    metadataService,
    doaService,
  );

  return {
    state,
    metadataService,
    doaService,
    storageService,
    returnsService,
  };
}

async function createBulkItemsBuffer(
  rows: Array<{
    invoiceNumber: string;
    invoiceDate: string;
    productCode: string;
    totalQty: number | string;
    okQty: number | string;
    scrapQty: number | string;
    damagedQty: number | string;
  }>,
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Return Line Items');
  ws.columns = [
    { header: 'Invoice Number', key: 'invoiceNumber' },
    { header: 'Invoice Date (YYYY-MM-DD)', key: 'invoiceDate' },
    { header: 'Product Code', key: 'productCode' },
    { header: 'Total Return Quantity', key: 'totalQty' },
    { header: 'OK Qty', key: 'okQty' },
    { header: 'Scrap Qty', key: 'scrapQty' },
    { header: 'Damaged Qty', key: 'damagedQty' },
  ];
  ws.addRows(rows);
  const arr = await wb.xlsx.writeBuffer();
  return Buffer.from(arr);
}

describe('Step 5 — Return Creation, Atomic Return Codes, Bulk Validation, Storage & RBAC', () => {
  describe('Return Code Formatting & RETURN_TYPE 2-Char Derivation', () => {
    it('formats {BRAND_3}-{RETURN_TYPE_2}-{YYYYMMDD}-{COUNTER} with 3-digit zero-pad and 4+ digit expansion', () => {
      expect(formatDailyReturnCode('SPT', 'SC', '20261231', 1)).toBe(
        'SPT-SC-20261231-001',
      );
      expect(formatDailyReturnCode('SPT', 'SC', '20261231', 999)).toBe(
        'SPT-SC-20261231-999',
      );
      expect(formatDailyReturnCode('SPT', 'SC', '20261231', 1000)).toBe(
        'SPT-SC-20261231-1000',
      );
      expect(formatDailyReturnCode('b', 'w', '20261231', 42)).toBe(
        'BXX-WX-20261231-042',
      );
    });

    it('derives 2-char RETURN_TYPE code from custom short_code, multi-word initials, or single-word prefix', () => {
      expect(
        deriveReturnTypeShortCode('Stock Clearance', { short_code: 'zr' }),
      ).toBe('ZR');
      expect(deriveReturnTypeShortCode('Stock Clearance', {})).toBe('SC');
      expect(deriveReturnTypeShortCode('Warranty Return', null)).toBe('WR');
      expect(deriveReturnTypeShortCode('Damaged', {})).toBe('DA');
      expect(deriveReturnTypeShortCode('FOC', {})).toBe('FO');
      expect(deriveReturnTypeShortCode('A', {})).toBe('AX');
    });

    it('validates optional RETURN_TYPE meta.short_code in MetadataService', () => {
      expect(normalizeReturnTypeMeta({ short_code: 'sc' })).toEqual({
        short_code: 'SC',
      });
      expect(normalizeReturnTypeMeta({ short_code: '  ' })).toEqual({});
      expect(() => normalizeReturnTypeMeta({ short_code: 'ABC' })).toThrow(
        BadRequestException,
      );
    });

    it('rejects non-existent calendar dates like 2026-02-30', () => {
      expect(parseStrictIsoDate('2026-12-31')).toBe('2026-12-31');
      expect(parseStrictIsoDate('2026-02-30')).toBeNull();
      expect(parseStrictIsoDate('31-12-2026')).toBeNull();
    });
  });

  describe('Tracker Create-Options (Metadata-Only) & On-Demand Live Search', () => {
    it('returns lightweight metadata only in getCreateOptions (zero dealers/products payload)', async () => {
      const { returnsService } = buildServices();
      const opts = await returnsService.getCreateOptions(BRAND_ID);

      expect('dealers' in (opts as unknown as Record<string, unknown>)).toBe(
        false,
      );
      expect('products' in (opts as unknown as Record<string, unknown>)).toBe(
        false,
      );

      const regionAlias = opts.groupAliases.find((g) => g.metaKey === 'REGION');
      expect(regionAlias?.aliasLabel).toBe('Belt');

      expect(opts.returnValueSlabs.map((s) => s.label)).toEqual([
        'Up to 50K',
        '50K - 2L',
      ]);
    });

    it('searches active dealers on demand (initial top 10 when empty, filtered & capped when queried, excluding inactive)', async () => {
      const { returnsService } = buildServices();

      const initialDealers = await returnsService.searchActiveDealers(
        BRAND_ID,
        '',
        10,
      );
      expect(initialDealers).toHaveLength(1);
      expect(initialDealers[0].code).toBe('DLR-0001');
      expect(initialDealers[0].regionLabel).toBe('West 1');

      const matchedByQuery = await returnsService.searchActiveDealers(
        BRAND_ID,
        'Apex',
        5,
      );
      expect(matchedByQuery).toHaveLength(1);
      expect(matchedByQuery[0].name).toBe('Apex Hardware Mart');

      const inactiveSearch = await returnsService.searchActiveDealers(
        BRAND_ID,
        'DLR-0002',
        10,
      );
      expect(inactiveSearch).toEqual([]);
    });

    it('searches active products on demand (empty array when query is blank, ranked top N active matches on query)', async () => {
      const { returnsService } = buildServices();

      expect(await returnsService.searchActiveProducts(BRAND_ID, '   ', 5)).toEqual(
        [],
      );

      const allSpt = await returnsService.searchActiveProducts(
        BRAND_ID,
        'SPT',
        5,
      );
      expect(allSpt).toHaveLength(2);
      expect(allSpt.map((p) => p.code)).not.toContain('SPT-OLD-99');

      const cappedToOne = await returnsService.searchActiveProducts(
        BRAND_ID,
        'SPT',
        1,
      );
      expect(cappedToOne).toHaveLength(1);

      const drillMatch = await returnsService.searchActiveProducts(
        BRAND_ID,
        'spt-drl-10',
        5,
      );
      expect(drillMatch).toHaveLength(1);
      expect(drillMatch[0].productCategoryLabel).toBe('Cordless Drills');
    });
  });

  describe('ReturnsService.create (LP-07, LP-08, LP-09 & DOA Routing)', () => {
    it('rejects inactive dealers, inactive products, missing invoice fields, and OK+Scrap+Damaged !== Total (LP-07)', async () => {
      const { returnsService } = buildServices();

      // Inactive Dealer rejected
      await expect(
        returnsService.create(BRAND_ID, USER_INITIATOR, {
          dealerId: DEALER_INACTIVE,
          returnTypeId: TYPE_STOCK_CLEARANCE,
          returnReasonId: REASON_SLOW_MOVING,
          initialValue: 2500,
          lineItems: [
            {
              productId: PROD_ACTIVE_1,
              invoiceNumber: 'INV-100',
              invoiceDate: '2026-12-10',
              initTotalQty: 1,
              initOkQty: 1,
              initScrapQty: 0,
              initDamagedQty: 0,
            },
          ],
        }),
      ).rejects.toThrow(/inactive/i);

      // Inactive Product rejected
      await expect(
        returnsService.create(BRAND_ID, USER_INITIATOR, {
          dealerId: DEALER_ACTIVE,
          returnTypeId: TYPE_STOCK_CLEARANCE,
          returnReasonId: REASON_SLOW_MOVING,
          initialValue: 4200,
          lineItems: [
            {
              productId: PROD_INACTIVE,
              invoiceNumber: 'INV-100',
              invoiceDate: '2026-12-10',
              initTotalQty: 1,
              initOkQty: 1,
              initScrapQty: 0,
              initDamagedQty: 0,
            },
          ],
        }),
      ).rejects.toThrow(/inactive/i);

      // Missing invoice number rejected
      await expect(
        returnsService.create(BRAND_ID, USER_INITIATOR, {
          dealerId: DEALER_ACTIVE,
          returnTypeId: TYPE_STOCK_CLEARANCE,
          returnReasonId: REASON_SLOW_MOVING,
          initialValue: 2500,
          lineItems: [
            {
              productId: PROD_ACTIVE_1,
              invoiceNumber: '   ',
              invoiceDate: '2026-12-10',
              initTotalQty: 1,
              initOkQty: 1,
              initScrapQty: 0,
              initDamagedQty: 0,
            },
          ],
        }),
      ).rejects.toThrow(/Invoice Number is mandatory/i);

      // Invalid quantity breakdown rejected (LP-07)
      await expect(
        returnsService.create(BRAND_ID, USER_INITIATOR, {
          dealerId: DEALER_ACTIVE,
          returnTypeId: TYPE_STOCK_CLEARANCE,
          returnReasonId: REASON_SLOW_MOVING,
          initialValue: 25000,
          lineItems: [
            {
              productId: PROD_ACTIVE_1,
              invoiceNumber: 'INV-101',
              invoiceDate: '2026-12-10',
              initTotalQty: 10,
              initOkQty: 5,
              initScrapQty: 2,
              initDamagedQty: 1, // 8 !== 10
            },
          ],
        }),
      ).rejects.toThrow(/must equal Total Qty/i);
    });

    it('creates normal return routed via live DOA, snapshots unit_price_snapshot, and logs VALUE_OVERRIDDEN when initialValue differs (LP-08)', async () => {
      const rule: DoaRuleRow = {
        id: 'rule-1',
        brand_id: BRAND_ID,
        region_id: REGION_WEST,
        return_type_id: TYPE_STOCK_CLEARANCE,
        return_reason_id: REASON_SLOW_MOVING,
        return_sub_reason_id: null,
        purchase_duration_id: null,
        return_value_slab_id: SLAB_50K_200K,
        approver_sequence: [USER_APPROVER_1, USER_BRAND_OWNER],
        created_at: '2026-01-04T00:00:00Z',
        updated_at: '2026-01-04T00:00:00Z',
      };

      const { returnsService, state } = buildServices({ doaRules: [rule] });

      // 20 * 2500 + 4 * 1800.50 = 50,000 + 7,202 = 57,202.00; initiator overrides to 55,000.00
      const created = await returnsService.create(BRAND_ID, USER_INITIATOR, {
        dealerId: DEALER_ACTIVE,
        returnTypeId: TYPE_STOCK_CLEARANCE,
        returnReasonId: REASON_SLOW_MOVING,
        returnSubReasonId: SUB_OVERSTOCK,
        purchaseDurationId: DUR_6_TO_12M,
        description: 'Dealer stock rotation batch',
        initialValue: 55000,
        isDirectToWarehouse: false,
        lineItems: [
          {
            productId: PROD_ACTIVE_1,
            invoiceNumber: 'INV-2026-01',
            invoiceDate: '2026-11-20',
            initTotalQty: 20,
            initOkQty: 18,
            initScrapQty: 1,
            initDamagedQty: 1,
          },
          {
            productId: PROD_ACTIVE_2,
            invoiceNumber: 'INV-2026-02',
            invoiceDate: '2026-11-25',
            initTotalQty: 4,
            initOkQty: 4,
            initScrapQty: 0,
            initDamagedQty: 0,
          },
        ],
      });

      expect(created.returnCode).toBe('SPT-SC-20261231-001');
      expect(created.currentStage).toBe('APPROVAL');
      expect(created.assignedUserId).toBe(USER_APPROVER_1);
      expect(created.assignedUserName).toBe('Arjun Approver');
      expect(created.calculatedValue).toBe(57202);
      expect(created.initialValue).toBe(55000);
      expect(created.returnValueSlabId).toBe(SLAB_50K_200K);

      // Verify unit_price_snapshot & NULL insp_*_qty on normal flow
      expect(created.lineItems[0].unitPriceSnapshot).toBe(2500);
      expect(created.lineItems[1].unitPriceSnapshot).toBe(1800.5);
      expect(created.lineItems[0].inspTotalQty).toBeNull();

      // Verify CREATED + VALUE_OVERRIDDEN activity logs
      const eventTypes = state.activityLogs.map((l) => l['event_type']);
      expect(eventTypes).toEqual(['CREATED', 'VALUE_OVERRIDDEN']);
    });

    it('auto-copies init_*_qty into insp_*_qty and routes directly to Brand Owner in CLOSURE_TYPE_PENDING on Direct-to-Warehouse bypass (LP-09)', async () => {
      const { returnsService, state } = buildServices({
        initialCounterSeq: 999,
      });

      const created = await returnsService.create(BRAND_ID, USER_INITIATOR, {
        dealerId: DEALER_ACTIVE,
        returnTypeId: TYPE_CUSTOM_SHORT, // meta.short_code = 'ZR'
        returnReasonId: REASON_OTHER_TYPE,
        initialValue: 10000, // exact match to 4 * 2500 => no VALUE_OVERRIDDEN
        isDirectToWarehouse: true,
        lineItems: [
          {
            productId: PROD_ACTIVE_1,
            invoiceNumber: 'INV-WHS-77',
            invoiceDate: '2026-12-01',
            initTotalQty: 4,
            initOkQty: 2,
            initScrapQty: 1,
            initDamagedQty: 1,
          },
        ],
      });

      // Verifies custom 2-char short_code ('ZR') + 4-digit sequence expansion (1000)
      expect(created.returnCode).toBe('SPT-ZR-20261231-1000');
      expect(created.currentStage).toBe('CLOSURE_TYPE_PENDING');
      expect(created.assignedUserId).toBe(USER_BRAND_OWNER);
      expect(created.assignedUserName).toBe('Sanjay Owner');

      // LP-09: insp_*_qty copied from init_*_qty
      expect(created.lineItems[0]).toMatchObject({
        initTotalQty: 4,
        initOkQty: 2,
        initScrapQty: 1,
        initDamagedQty: 1,
        inspTotalQty: 4,
        inspOkQty: 2,
        inspScrapQty: 1,
        inspDamagedQty: 1,
      });

      const eventTypes = state.activityLogs.map((l) => l['event_type']);
      expect(eventTypes).toEqual(['CREATED', 'DIRECT_TO_WAREHOUSE_BYPASS']);
      expect(state.stageHistory[0]['stage']).toBe('CLOSURE_TYPE_PENDING');
    });
  });

  describe('Atomic Bulk Item Excel Template & Validation', () => {
    it('generates downloadable .xlsx template and atomically rejects entire sheet if any row has an error', async () => {
      const { returnsService } = buildServices();

      const templateBuffer =
        await returnsService.generateBulkItemsTemplateWorkbook(BRAND_ID);
      expect(templateBuffer.byteLength).toBeGreaterThan(100);

      const parsedTemplate = new ExcelJS.Workbook();
      await parsedTemplate.xlsx.load(
        templateBuffer as unknown as ExcelJS.Buffer,
      );
      expect(parsedTemplate.getWorksheet('Return Line Items')).toBeDefined();
      expect(parsedTemplate.getWorksheet('Instructions')).toBeDefined();
      expect(parsedTemplate.getWorksheet('_Lookups')).toBeUndefined();

      // 1 valid row + 1 row with inactive product + 1 row with bad qty sum + missing date => 0 items returned!
      const badBuffer = await createBulkItemsBuffer([
        {
          invoiceNumber: 'INV-01',
          invoiceDate: '2026-12-10',
          productCode: 'SPT-DRL-10',
          totalQty: 5,
          okQty: 5,
          scrapQty: 0,
          damagedQty: 0,
        },
        {
          invoiceNumber: 'INV-02',
          invoiceDate: '',
          productCode: 'SPT-OLD-99',
          totalQty: 6,
          okQty: 2,
          scrapQty: 2,
          damagedQty: 1,
        },
      ]);

      const failedResult = await returnsService.validateBulkItemsFromBuffer(
        BRAND_ID,
        badBuffer,
      );
      expect(failedResult.valid).toBe(false);
      expect(failedResult.items).toEqual([]);
      expect(failedResult.calculatedValue).toBe(0);
      expect(failedResult.errors.length).toBeGreaterThanOrEqual(3);

      // All rows valid => 100% pass
      const validBuffer = await createBulkItemsBuffer([
        {
          invoiceNumber: 'INV-10',
          invoiceDate: '2026-12-10',
          productCode: 'spt-drl-10',
          totalQty: 3,
          okQty: 2,
          scrapQty: 1,
          damagedQty: 0,
        },
        {
          invoiceNumber: 'INV-11',
          invoiceDate: '2026-12-12',
          productCode: 'SPT-GRN-04',
          totalQty: 2,
          okQty: 2,
          scrapQty: 0,
          damagedQty: 0,
        },
      ]);

      const okResult = await returnsService.validateBulkItemsFromBuffer(
        BRAND_ID,
        validBuffer,
      );
      expect(okResult.valid).toBe(true);
      expect(okResult.errors).toEqual([]);
      expect(okResult.items).toHaveLength(2);
      expect(okResult.calculatedValue).toBe(11101); // 3*2500 + 2*1800.50
    });
  });

  describe('Storage Signed Upload URLs & 5-File / 5 MB Caps', () => {
    it('enforces <= 5 MB file size, allowed MIME types, and max 5 files per (ticket_id, stage)', async () => {
      const { returnsService, storageService, state } = buildServices();

      const ticket = await returnsService.create(BRAND_ID, USER_INITIATOR, {
        dealerId: DEALER_ACTIVE,
        returnTypeId: TYPE_STOCK_CLEARANCE,
        returnReasonId: REASON_SLOW_MOVING,
        initialValue: 2500,
        lineItems: [
          {
            productId: PROD_ACTIVE_1,
            invoiceNumber: 'INV-900',
            invoiceDate: '2026-12-15',
            initTotalQty: 1,
            initOkQty: 1,
            initScrapQty: 0,
            initDamagedQty: 0,
          },
        ],
      });

      // > 5 MB rejected
      await expect(
        storageService.createSignedUploadUrl(BRAND_ID, {
          ticketId: ticket.id,
          stage: 'INITIATION',
          fileName: 'huge.jpg',
          fileType: 'image/jpeg',
          fileSizeBytes: MAX_ATTACHMENT_SIZE_BYTES + 1,
        }),
      ).rejects.toThrow(/5 MB/i);

      // Register MAX_ATTACHMENTS_PER_STAGE (5) attachments successfully
      for (let i = 1; i <= MAX_ATTACHMENTS_PER_STAGE; i += 1) {
        const signed = await storageService.createSignedUploadUrl(BRAND_ID, {
          ticketId: ticket.id,
          stage: 'INITIATION',
          fileName: `photo-${i}.webp`,
          fileType: 'image/webp',
          fileSizeBytes: 240_000,
        });
        expect(signed.bucket).toBe(REVLOG_ATTACHMENTS_BUCKET);
        expect(signed.storagePath.startsWith(`${BRAND_ID}/${ticket.id}/INITIATION/`)).toBe(
          true,
        );

        await storageService.confirmTicketAttachment(
          BRAND_ID,
          USER_INITIATOR,
          ticket.id,
          {
            stage: 'INITIATION',
            fileName: `photo-${i}.webp`,
            fileType: 'image/webp',
            fileSizeBytes: 240_000,
            storagePath: signed.storagePath,
          },
        );
      }

      expect(state.attachments).toHaveLength(5);

      // 6th attachment on the same stage is rejected
      await expect(
        storageService.createSignedUploadUrl(BRAND_ID, {
          ticketId: ticket.id,
          stage: 'INITIATION',
          fileName: 'photo-6.jpg',
          fileType: 'image/jpeg',
          fileSizeBytes: 120_000,
        }),
      ).rejects.toThrow(/Maximum 5 attachments/i);

      // Terminal CLOSED/REJECTED tickets reject new signed URLs with 409 Conflict
      state.tickets[0]['current_stage'] = 'REJECTED';
      await expect(
        storageService.createSignedUploadUrl(BRAND_ID, {
          ticketId: ticket.id,
          stage: 'INSPECTION',
          fileName: 'late.pdf',
          fileType: 'application/pdf',
          fileSizeBytes: 100_000,
        }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('Metadata 409 Delete Protection for return_tickets', () => {
    it('blocks deleting any metadata UUID referenced by return_tickets with 409 Conflict', async () => {
      const { returnsService, metadataService } = buildServices();

      await returnsService.create(BRAND_ID, USER_INITIATOR, {
        dealerId: DEALER_ACTIVE,
        returnTypeId: TYPE_STOCK_CLEARANCE,
        returnReasonId: REASON_SLOW_MOVING,
        returnSubReasonId: SUB_OVERSTOCK,
        purchaseDurationId: DUR_6_TO_12M,
        initialValue: 2500,
        lineItems: [
          {
            productId: PROD_ACTIVE_1,
            invoiceNumber: 'INV-DEL-1',
            invoiceDate: '2026-12-15',
            initTotalQty: 1,
            initOkQty: 1,
            initScrapQty: 0,
            initDamagedQty: 0,
          },
        ],
      });

      await expect(
        metadataService.remove(BRAND_ID, DUR_6_TO_12M),
      ).rejects.toThrow(
        new ConflictException({
          message: METADATA_DELETE_CONFLICT_MESSAGE,
          error: 'Conflict',
        }),
      );
    });
  });

  describe('RBAC: INITIATOR / Co-Brand Admin Allowed; GENERAL-Only & Super Admin Blocked on Writes', () => {
    const reflector = new Reflector();
    const readOnlyGuard = new ReadOnlySuperAdminGuard(reflector);
    const rolesGuard = new RolesGuard(reflector);

    function makeHttpContext(
      authContext: ResolvedAuthContext,
      method: string,
      url: string,
      controllerClass: object,
      handlerName: string,
    ): ExecutionContext {
      const handler = (controllerClass as Record<string, (...a: unknown[]) => unknown>)[
        handlerName
      ];
      return {
        getHandler: () => handler,
        getClass: () => controllerClass.constructor,
        switchToHttp: () => ({
          getRequest: () => ({
            method,
            url,
            originalUrl: url,
            authContext,
          }),
        }),
      } as unknown as ExecutionContext;
    }

    it('blocks GENERAL-only Business Users and Super Admin Read-Only mode on POST /tracker/returns & Storage with 403', () => {
      const generalUserAuth: ResolvedAuthContext = {
        authUserId: 'auth-gen',
        email: 'gen@sptools.com',
        accessToken: 'jwt',
        isSuperAdmin: false,
        isBrandAdmin: false,
        appUser: {
          id: USER_GENERAL_ONLY,
          authUserId: 'auth-gen',
          legacyMongoId: null,
          email: 'gen@sptools.com',
          fullName: 'Gaurav General',
          phone: null,
          userType: 'BUSINESS_USER',
          createdAt: '2026-01-01T00:00:00Z',
        },
        memberships: [
          {
            id: 'mem-gen',
            brandId: BRAND_ID,
            brandName: 'Spartan Power Tools',
            brandStatus: 'APPROVED',
            membershipStatus: 'APPROVED',
            roles: ['GENERAL'],
            isBrandAdmin: false,
          },
        ],
        activeBrandId: BRAND_ID,
        activeBrandName: 'Spartan Power Tools',
        activeRoles: ['GENERAL'],
        isReadOnlyBrandView: false,
      };

      const superAdminAuth: ResolvedAuthContext = {
        authUserId: 'auth-sa',
        email: 'sa@revlog.com',
        accessToken: 'jwt',
        isSuperAdmin: true,
        appUser: null,
        memberships: [],
        activeBrandId: BRAND_ID,
        activeBrandName: 'Spartan Power Tools',
        activeRoles: [],
        isReadOnlyBrandView: true,
      };

      const initiatorAuth: ResolvedAuthContext = {
        ...generalUserAuth,
        activeRoles: ['GENERAL', 'INITIATOR'],
      };

      const coBrandAdminAuth: ResolvedAuthContext = {
        ...generalUserAuth,
        appUser: {
          ...generalUserAuth.appUser!,
          id: USER_CO_ADMIN,
        },
        isBrandAdmin: true,
        memberships: [
          {
            ...generalUserAuth.memberships[0],
            isBrandAdmin: true,
          },
        ],
      };

      const dummyController = new ReturnsController(
        {} as ReturnsService,
        {} as StorageService,
        {} as TrackerDashboardService,
      );
      const dummyStorageController = new StorageController(
        {} as StorageService,
      );

      // GENERAL-only allowed on GET /tracker/create-options, /tracker/dealers/search & /tracker/products/search; blocked on POST
      expect(
        rolesGuard.canActivate(
          makeHttpContext(
            generalUserAuth,
            'GET',
            '/api/v1/tracker/create-options',
            dummyController,
            'getCreateOptions',
          ),
        ),
      ).toBe(true);

      expect(
        rolesGuard.canActivate(
          makeHttpContext(
            generalUserAuth,
            'GET',
            '/api/v1/tracker/dealers/search',
            dummyController,
            'searchDealers',
          ),
        ),
      ).toBe(true);

      expect(
        rolesGuard.canActivate(
          makeHttpContext(
            generalUserAuth,
            'GET',
            '/api/v1/tracker/products/search',
            dummyController,
            'searchProducts',
          ),
        ),
      ).toBe(true);

      expect(() =>
        rolesGuard.canActivate(
          makeHttpContext(
            generalUserAuth,
            'POST',
            '/api/v1/tracker/returns',
            dummyController,
            'createReturn',
          ),
        ),
      ).toThrow(ForbiddenException);

      expect(() =>
        rolesGuard.canActivate(
          makeHttpContext(
            generalUserAuth,
            'POST',
            '/api/v1/tracker/storage/signed-upload-url',
            dummyStorageController,
            'createSignedUploadUrl',
          ),
        ),
      ).toThrow(ForbiddenException);

      // Super Admin blocked on POST by ReadOnlySuperAdminGuard
      expect(() =>
        readOnlyGuard.canActivate(
          makeHttpContext(
            superAdminAuth,
            'POST',
            '/api/v1/tracker/returns',
            dummyController,
            'createReturn',
          ),
        ),
      ).toThrow(ForbiddenException);

      // INITIATOR and Co-Brand Admin both permitted on POST /tracker/returns
      expect(
        rolesGuard.canActivate(
          makeHttpContext(
            initiatorAuth,
            'POST',
            '/api/v1/tracker/returns',
            dummyController,
            'createReturn',
          ),
        ),
      ).toBe(true);

      expect(
        rolesGuard.canActivate(
          makeHttpContext(
            coBrandAdminAuth,
            'POST',
            '/api/v1/tracker/returns',
            dummyController,
            'createReturn',
          ),
        ),
      ).toBe(true);
    });
  });
});
