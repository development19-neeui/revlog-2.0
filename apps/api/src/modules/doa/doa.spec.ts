import {
  BadRequestException,
  ConflictException,
  ExecutionContext,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  METADATA_DELETE_CONFLICT_MESSAGE,
  TAT_STAGES,
} from '@revlog/shared-types';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ReadOnlySuperAdminGuard } from '../../common/guards/read-only-super-admin.guard';
import type { ResolvedAuthContext } from '../../common/interfaces/authenticated-request.interface';
import { RequestSupabaseService } from '../../database/supabase-user-client.factory';
import { MetadataService } from '../master-data/metadata.service';
import { DoaController } from './doa.controller';
import { DoaModule } from './doa.module';
import {
  DOA_METADATA_DEPENDENCY_CHECKER,
  DoaService,
  matchReturnValueSlab,
  resolveNextUnapprovedUser,
  selectBestMatchingDoaRule,
  validateReassignmentSequence,
  type DoaRuleRow,
} from './doa.service';
import { TatSettingsController } from './tat-settings.controller';
import { TatSettingsService } from './tat-settings.service';

// Ensure DoaModule side-effect registration is active
void DoaModule;

const BRAND_ID = '11111111-1111-4111-8111-111111111111';
const REGION_NORTH = '10000000-0000-4000-8000-000000000001';
const TYPE_WARRANTY = '10000000-0000-4000-8000-000000000002';
const REASON_MOTOR = '10000000-0000-4000-8000-000000000003';
const SUB_BURNT_COIL = '10000000-0000-4000-8000-000000000004';
const SUB_BEARING = '10000000-0000-4000-8000-000000000005';
const DUR_UNDER_6M = '10000000-0000-4000-8000-000000000006';
const SLAB_0_50K = '10000000-0000-4000-8000-000000000007';
const SLAB_50K_100K = '10000000-0000-4000-8000-000000000008';
const SLAB_100K_PLUS = '10000000-0000-4000-8000-000000000009';

const USER_OWNER = '20000000-0000-4000-8000-000000000001';
const USER_APR_1 = '20000000-0000-4000-8000-000000000002';
const USER_APR_2 = '20000000-0000-4000-8000-000000000003';
const USER_CO_ADMIN = '20000000-0000-4000-8000-000000000004';
const USER_GENERAL_ONLY = '20000000-0000-4000-8000-000000000005';
const USER_TRANSPORTER = '20000000-0000-4000-8000-000000000006';

interface MockMetadataSeed {
  id: string;
  brand_id: string;
  meta_key: string;
  meta_value: string;
  parent_id: string | null;
  meta: Record<string, unknown> | null;
  is_active: boolean;
}

const DEFAULT_METADATA: MockMetadataSeed[] = [
  {
    id: REGION_NORTH,
    brand_id: BRAND_ID,
    meta_key: 'REGION',
    meta_value: 'North Belt',
    parent_id: null,
    meta: {},
    is_active: true,
  },
  {
    id: TYPE_WARRANTY,
    brand_id: BRAND_ID,
    meta_key: 'RETURN_TYPE',
    meta_value: 'Warranty Return',
    parent_id: null,
    meta: {},
    is_active: true,
  },
  {
    id: REASON_MOTOR,
    brand_id: BRAND_ID,
    meta_key: 'RETURN_REASON',
    meta_value: 'Motor Failure',
    parent_id: TYPE_WARRANTY,
    meta: {},
    is_active: true,
  },
  {
    id: SUB_BURNT_COIL,
    brand_id: BRAND_ID,
    meta_key: 'RETURN_SUB_REASON',
    meta_value: 'Burnt Armature Coil',
    parent_id: REASON_MOTOR,
    meta: {},
    is_active: true,
  },
  {
    id: SUB_BEARING,
    brand_id: BRAND_ID,
    meta_key: 'RETURN_SUB_REASON',
    meta_value: 'Seized Bearing',
    parent_id: REASON_MOTOR,
    meta: {},
    is_active: true,
  },
  {
    id: DUR_UNDER_6M,
    brand_id: BRAND_ID,
    meta_key: 'PURCHASE_DURATION',
    meta_value: '< 6 Months',
    parent_id: null,
    meta: {},
    is_active: true,
  },
  {
    id: SLAB_0_50K,
    brand_id: BRAND_ID,
    meta_key: 'RETURN_VALUE',
    meta_value: 'Up to 50K',
    parent_id: null,
    meta: { min_value: 0, max_value: 50000 },
    is_active: true,
  },
  {
    id: SLAB_50K_100K,
    brand_id: BRAND_ID,
    meta_key: 'RETURN_VALUE',
    meta_value: '50K to 1L',
    parent_id: null,
    meta: { min_value: 50000, max_value: 100000 },
    is_active: true,
  },
  {
    id: SLAB_100K_PLUS,
    brand_id: BRAND_ID,
    meta_key: 'RETURN_VALUE',
    meta_value: 'Above 1L',
    parent_id: null,
    meta: { min_value: 100000, max_value: null },
    is_active: true,
  },
];

function buildInMemoryDoaSupabase(options?: {
  initialRules?: DoaRuleRow[];
  metadata?: MockMetadataSeed[];
}): {
  supabase: SupabaseClient;
  rules: DoaRuleRow[];
} {
  const rules: DoaRuleRow[] = [...(options?.initialRules ?? [])];
  const metadataRows = options?.metadata ?? DEFAULT_METADATA;

  const memberships = [
    {
      user_id: USER_OWNER,
      brand_id: BRAND_ID,
      status: 'APPROVED',
      roles: ['GENERAL'],
      is_brand_admin: true,
      code: 'USR-0001',
      department: 'Executive',
      designation: 'Brand Owner',
      app_users: {
        id: USER_OWNER,
        email: 'owner@bansa.com',
        full_name: 'Dileep Bansa',
        user_type: 'BRAND_ADMIN',
      },
      brands: { owner_email: 'owner@bansa.com' },
    },
    {
      user_id: USER_APR_1,
      brand_id: BRAND_ID,
      status: 'APPROVED',
      roles: ['GENERAL', 'APPROVER'],
      is_brand_admin: false,
      code: 'USR-0002',
      department: 'Quality',
      designation: 'Regional QA Lead',
      app_users: {
        id: USER_APR_1,
        email: 'apr1@bansa.com',
        full_name: 'Anita Approver',
        user_type: 'BUSINESS_USER',
      },
      brands: { owner_email: 'owner@bansa.com' },
    },
    {
      user_id: USER_APR_2,
      brand_id: BRAND_ID,
      status: 'APPROVED',
      roles: ['GENERAL', 'APPROVER'],
      is_brand_admin: false,
      code: 'USR-0003',
      department: 'Finance',
      designation: 'Finance Controller',
      app_users: {
        id: USER_APR_2,
        email: 'apr2@bansa.com',
        full_name: 'Vikram Finance',
        user_type: 'BUSINESS_USER',
      },
      brands: { owner_email: 'owner@bansa.com' },
    },
    {
      user_id: USER_CO_ADMIN,
      brand_id: BRAND_ID,
      status: 'APPROVED',
      roles: ['GENERAL'],
      is_brand_admin: true,
      code: 'USR-0004',
      department: 'Operations',
      designation: 'Ops Director',
      app_users: {
        id: USER_CO_ADMIN,
        email: 'coadmin@bansa.com',
        full_name: 'Priya CoAdmin',
        user_type: 'BUSINESS_USER',
      },
      brands: { owner_email: 'owner@bansa.com' },
    },
    {
      user_id: USER_GENERAL_ONLY,
      brand_id: BRAND_ID,
      status: 'APPROVED',
      roles: ['GENERAL', 'INITIATOR'],
      is_brand_admin: false,
      code: 'USR-0005',
      department: 'Sales',
      designation: 'Field Executive',
      app_users: {
        id: USER_GENERAL_ONLY,
        email: 'field@bansa.com',
        full_name: 'Rohan Initiator',
        user_type: 'BUSINESS_USER',
      },
      brands: { owner_email: 'owner@bansa.com' },
    },
    {
      user_id: USER_TRANSPORTER,
      brand_id: BRAND_ID,
      status: 'APPROVED',
      roles: [],
      is_brand_admin: false,
      code: null,
      department: null,
      designation: null,
      app_users: {
        id: USER_TRANSPORTER,
        email: 'ops@bluedart.example.com',
        full_name: 'Blue Dart Carrier',
        user_type: 'TRANSPORTER',
      },
      brands: { owner_email: 'owner@bansa.com' },
    },
  ];

  const supabase = {
    from: jest.fn((table: string) => {
      if (table === 'custom_metadata') {
        const filters: Array<(r: MockMetadataSeed) => boolean> = [];
        const builder = {
          select: () => builder,
          eq: (col: keyof MockMetadataSeed, val: unknown) => {
            filters.push((r) => r[col] === val);
            return builder;
          },
          in: (col: keyof MockMetadataSeed, vals: unknown[]) => {
            filters.push((r) => vals.includes(r[col]));
            return builder;
          },
          returns: jest.fn(async () => ({
            data: metadataRows.filter((r) => filters.every((fn) => fn(r))),
            error: null,
          })),
        };
        return builder;
      }

      if (table === 'user_brand_memberships') {
        const filters: Array<(r: (typeof memberships)[number]) => boolean> = [];
        const builder = {
          select: () => builder,
          eq: (col: string, val: unknown) => {
            filters.push(
              (r) => (r as unknown as Record<string, unknown>)[col] === val,
            );
            return builder;
          },
          in: (col: string, vals: unknown[]) => {
            if (col === 'app_users.user_type') {
              filters.push((r) => vals.includes(r.app_users.user_type));
            } else {
              filters.push((r) =>
                vals.includes((r as unknown as Record<string, unknown>)[col]),
              );
            }
            return builder;
          },
          returns: jest.fn(async () => ({
            data: memberships.filter((r) => filters.every((fn) => fn(r))),
            error: null,
          })),
          maybeSingle: jest.fn(async () => {
            const matched =
              memberships.find((r) => filters.every((fn) => fn(r))) ?? null;
            return { data: matched, error: null };
          }),
        };
        return builder;
      }

      if (table === 'brands') {
        return {
          select: () => ({
            eq: (_col: string, val: string) => ({
              maybeSingle: jest.fn(async () => ({
                data:
                  val === BRAND_ID
                    ? { id: BRAND_ID, owner_email: 'owner@bansa.com' }
                    : null,
                error: null,
              })),
            }),
          }),
        };
      }

      if (table === 'app_users') {
        return {
          select: () => ({
            ilike: (_col: string, email: string) => ({
              maybeSingle: jest.fn(async () => ({
                data:
                  email.toLowerCase() === 'owner@bansa.com'
                    ? { id: USER_OWNER, email: 'owner@bansa.com' }
                    : null,
                error: null,
              })),
            }),
          }),
        };
      }

      if (table === 'doa_rules') {
        return {
          select: (_cols?: string, opts?: { count?: string; head?: boolean }) => {
            const filters: Array<(r: DoaRuleRow) => boolean> = [];
            const q = {
              eq: (col: keyof DoaRuleRow, val: unknown) => {
                filters.push((r) => r[col] === val);
                return q;
              },
              is: (col: keyof DoaRuleRow, val: unknown) => {
                filters.push((r) => r[col] === val);
                return q;
              },
              or: (expr: string) => {
                const targetId = expr.split('.eq.')[1]?.split(',')[0] ?? '';
                filters.push(
                  (r) =>
                    r.region_id === targetId ||
                    r.return_type_id === targetId ||
                    r.return_reason_id === targetId ||
                    r.return_sub_reason_id === targetId ||
                    r.purchase_duration_id === targetId ||
                    r.return_value_slab_id === targetId,
                );
                if (opts?.head) {
                  const count = rules.filter((r) =>
                    filters.every((fn) => fn(r)),
                  ).length;
                  return Promise.resolve({ count, error: null });
                }
                return q;
              },
              order: () => q,
              returns: jest.fn(async () => ({
                data: rules.filter((r) => filters.every((fn) => fn(r))),
                error: null,
              })),
              maybeSingle: jest.fn(async () => ({
                data: rules.find((r) => filters.every((fn) => fn(r))) ?? null,
                error: null,
              })),
            };
            return q;
          },
          insert: (payload: Omit<DoaRuleRow, 'id' | 'created_at' | 'updated_at'>) => ({
            select: () => ({
              single: jest.fn(async () => {
                const row: DoaRuleRow = {
                  id: `rule-${rules.length + 1}`,
                  ...payload,
                  created_at: '2026-01-04T00:00:00.000Z',
                  updated_at: '2026-01-04T00:00:00.000Z',
                };
                rules.push(row);
                return { data: row, error: null };
              }),
            }),
          }),
          update: (payload: Partial<DoaRuleRow>) => {
            const filters: Array<(r: DoaRuleRow) => boolean> = [];
            const upd = {
              eq: (col: keyof DoaRuleRow, val: unknown) => {
                filters.push((r) => r[col] === val);
                return upd;
              },
              select: () => ({
                single: jest.fn(async () => {
                  const idx = rules.findIndex((r) =>
                    filters.every((fn) => fn(r)),
                  );
                  if (idx < 0) {
                    return {
                      data: null,
                      error: { code: 'PGRST116', message: '0 rows' },
                    };
                  }
                  rules[idx] = { ...rules[idx], ...payload };
                  return { data: rules[idx], error: null };
                }),
              }),
            };
            return upd;
          },
          delete: () => {
            const filters: Array<(r: DoaRuleRow) => boolean> = [];
            const del = {
              eq: (col: keyof DoaRuleRow, val: unknown) => {
                filters.push((r) => r[col] === val);
                return del;
              },
              select: () => ({
                maybeSingle: jest.fn(async () => {
                  const idx = rules.findIndex((r) =>
                    filters.every((fn) => fn(r)),
                  );
                  if (idx < 0) {
                    return { data: null, error: null };
                  }
                  const [removed] = rules.splice(idx, 1);
                  return { data: { id: removed.id }, error: null };
                }),
              }),
            };
            return del;
          },
        };
      }

      throw new Error(`Unexpected table ${table}`);
    }),
  } as unknown as SupabaseClient;

  return { supabase, rules };
}

describe('Step 4 — Live DOA Matrix Engine, Specificity Precedence, Mid-Flight Skip, Reassignment & Stage TAT', () => {
  describe('Pure DOA Resolution Primitives (Slab Boundaries, 4-Tier Specificity & LP-06 Skip)', () => {
    it('evaluates RETURN_VALUE slab half-open boundaries [min_value, max_value) accurately', () => {
      const slabs = [
        { id: SLAB_0_50K, label: '0 - 50K', minValue: 0, maxValue: 50000 },
        {
          id: SLAB_50K_100K,
          label: '50K - 1L',
          minValue: 50000,
          maxValue: 100000,
        },
        {
          id: SLAB_100K_PLUS,
          label: '1L+',
          minValue: 100000,
          maxValue: null,
        },
      ];

      expect(matchReturnValueSlab(slabs, 0)?.id).toBe(SLAB_0_50K);
      expect(matchReturnValueSlab(slabs, 49999.99)?.id).toBe(SLAB_0_50K);
      expect(matchReturnValueSlab(slabs, 50000)?.id).toBe(SLAB_50K_100K);
      expect(matchReturnValueSlab(slabs, 99999.99)?.id).toBe(SLAB_50K_100K);
      expect(matchReturnValueSlab(slabs, 100000)?.id).toBe(SLAB_100K_PLUS);
      expect(matchReturnValueSlab(slabs, 9500000)?.id).toBe(SLAB_100K_PLUS);
      expect(() => matchReturnValueSlab(slabs, -1)).toThrow(
        BadRequestException,
      );
    });

    it('ranks all 4 specificity tiers deterministically (Score 3 > 2 > 1 > 0)', () => {
      const base = {
        brand_id: BRAND_ID,
        region_id: REGION_NORTH,
        return_type_id: TYPE_WARRANTY,
        return_reason_id: REASON_MOTOR,
        return_value_slab_id: SLAB_0_50K,
        created_at: '2026-01-04T00:00:00Z',
        updated_at: '2026-01-04T00:00:00Z',
      };

      const ruleTier0: DoaRuleRow = {
        ...base,
        id: 'rule-tier-0',
        return_sub_reason_id: null,
        purchase_duration_id: null,
        approver_sequence: [USER_OWNER],
      };
      const ruleTier1: DoaRuleRow = {
        ...base,
        id: 'rule-tier-1',
        return_sub_reason_id: null,
        purchase_duration_id: DUR_UNDER_6M,
        approver_sequence: [USER_APR_1],
      };
      const ruleTier2: DoaRuleRow = {
        ...base,
        id: 'rule-tier-2',
        return_sub_reason_id: SUB_BURNT_COIL,
        purchase_duration_id: null,
        approver_sequence: [USER_APR_2],
      };
      const ruleTier3: DoaRuleRow = {
        ...base,
        id: 'rule-tier-3',
        return_sub_reason_id: SUB_BURNT_COIL,
        purchase_duration_id: DUR_UNDER_6M,
        approver_sequence: [USER_APR_1, USER_APR_2],
      };

      const allFour = [ruleTier0, ruleTier1, ruleTier2, ruleTier3];

      // 1. Exact Sub-Reason + Exact Duration -> Score 3
      const m3 = selectBestMatchingDoaRule(
        allFour,
        SUB_BURNT_COIL,
        DUR_UNDER_6M,
      );
      expect(m3?.rule.id).toBe('rule-tier-3');
      expect(m3?.score).toBe(3);
      expect(m3?.tier).toBe('EXACT_SUB_REASON_AND_DURATION');

      // 2. Exact Sub-Reason + Omitted/Different Duration -> Score 2
      const m2 = selectBestMatchingDoaRule(allFour, SUB_BURNT_COIL, null);
      expect(m2?.rule.id).toBe('rule-tier-2');
      expect(m2?.score).toBe(2);
      expect(m2?.tier).toBe('EXACT_SUB_REASON_ANY_DURATION');

      // 3. Different/Omitted Sub-Reason + Exact Duration -> Score 1
      const m1 = selectBestMatchingDoaRule(allFour, SUB_BEARING, DUR_UNDER_6M);
      expect(m1?.rule.id).toBe('rule-tier-1');
      expect(m1?.score).toBe(1);
      expect(m1?.tier).toBe('ANY_SUB_REASON_EXACT_DURATION');

      // 4. Omitted Sub-Reason + Omitted Duration -> Score 0
      const m0 = selectBestMatchingDoaRule(allFour, null, null);
      expect(m0?.rule.id).toBe('rule-tier-0');
      expect(m0?.score).toBe(0);
      expect(m0?.tier).toBe('ANY_SUB_REASON_ANY_DURATION');

      // 5. Ticket with NO sub-reason does NOT match a rule requiring SUB_BURNT_COIL
      expect(selectBestMatchingDoaRule([ruleTier2], null, null)).toBeNull();
    });

    it('skips already-approved user_ids when DOA sequence is edited mid-flight (LP-06)', () => {
      // Original chain was [USER_APR_1, USER_APR_2]; after USER_APR_1 approved,
      // admin edited live rule to [USER_CO_ADMIN, USER_APR_1, USER_OWNER]
      const editedSequence = [USER_CO_ADMIN, USER_APR_1, USER_OWNER];

      const step1 = resolveNextUnapprovedUser(editedSequence, [USER_APR_1]);
      expect(step1).toEqual({
        nextApproverId: USER_CO_ADMIN,
        completed: false,
      });

      // Once USER_CO_ADMIN signs off, USER_APR_1 is skipped automatically -> routes to USER_OWNER
      const step2 = resolveNextUnapprovedUser(editedSequence, [
        USER_APR_1,
        USER_CO_ADMIN,
      ]);
      expect(step2).toEqual({
        nextApproverId: USER_OWNER,
        completed: false,
      });

      // Once USER_OWNER signs off, approval sequence is complete
      const step3 = resolveNextUnapprovedUser(editedSequence, [
        USER_APR_1,
        USER_CO_ADMIN,
        USER_OWNER,
      ]);
      expect(step3).toEqual({
        nextApproverId: null,
        completed: true,
      });
    });
  });

  describe('DoaService — Eligible Approvers, CRUD Validation, Duplicate Tuple Guard, Live Evaluator & Simulator', () => {
    it('returns only APPROVER role holders and Brand Admins / Co-Brand Admins (excluding GENERAL-only & Transporters)', async () => {
      const { supabase } = buildInMemoryDoaSupabase();
      const service = new DoaService({
        getClient: () => supabase,
      } as unknown as RequestSupabaseService);

      const eligible = await service.listEligibleApprovers(BRAND_ID);
      const ids = eligible.map((e) => e.userId);

      expect(ids).toContain(USER_OWNER);
      expect(ids).toContain(USER_CO_ADMIN);
      expect(ids).toContain(USER_APR_1);
      expect(ids).toContain(USER_APR_2);
      expect(ids).not.toContain(USER_GENERAL_ONLY);
      expect(ids).not.toContain(USER_TRANSPORTER);
    });

    it('creates, updates, lists, and deletes DOA rules while rejecting exact duplicate tuples, duplicate sequence users, and invalid hierarchies', async () => {
      const { supabase } = buildInMemoryDoaSupabase();
      const service = new DoaService({
        getClient: () => supabase,
      } as unknown as RequestSupabaseService);
      const controller = new DoaController(service);
      const tenant = { brandId: BRAND_ID, isReadOnly: false };

      // 1. Reject duplicate user_id inside approverSequence
      await expect(
        controller.createRule(tenant, {
          regionId: REGION_NORTH,
          returnTypeId: TYPE_WARRANTY,
          returnReasonId: REASON_MOTOR,
          returnValueSlabId: SLAB_0_50K,
          approverSequence: [USER_APR_1, USER_APR_1],
        }),
      ).rejects.toThrow(/Duplicate approver user ID/);

      // 2. Reject GENERAL-only non-approver user in approverSequence
      await expect(
        controller.createRule(tenant, {
          regionId: REGION_NORTH,
          returnTypeId: TYPE_WARRANTY,
          returnReasonId: REASON_MOTOR,
          returnValueSlabId: SLAB_0_50K,
          approverSequence: [USER_GENERAL_ONLY],
        }),
      ).rejects.toThrow(/not eligible approvers/);

      // 3. Create valid wildcard rule
      const created = await controller.createRule(tenant, {
        regionId: REGION_NORTH,
        returnTypeId: TYPE_WARRANTY,
        returnReasonId: REASON_MOTOR,
        returnSubReasonId: null,
        purchaseDurationId: null,
        returnValueSlabId: SLAB_0_50K,
        approverSequence: [USER_APR_1, USER_APR_2],
      });

      expect(created.regionLabel).toBe('North Belt');
      expect(created.returnValueSlabLabel).toBe('Up to 50K');
      expect(created.slabMinValue).toBe(0);
      expect(created.slabMaxValue).toBe(50000);
      expect(created.approvers.map((a) => a.stepOrder)).toEqual([1, 2]);

      // 4. Reject exact duplicate tuple (LP-05) with 400 Bad Request identifying conflicting rule
      await expect(
        controller.createRule(tenant, {
          regionId: REGION_NORTH,
          returnTypeId: TYPE_WARRANTY,
          returnReasonId: REASON_MOTOR,
          returnSubReasonId: null,
          purchaseDurationId: null,
          returnValueSlabId: SLAB_0_50K,
          approverSequence: [USER_OWNER],
        }),
      ).rejects.toThrow(/Duplicate DOA rule conflict: rule "rule-1"/);

      // 5. Update rule sequence & sub-reason cleanly
      const updated = await controller.updateRule(tenant, created.id, {
        returnSubReasonId: SUB_BURNT_COIL,
        approverSequence: [USER_APR_2, USER_CO_ADMIN],
      });
      expect(updated.returnSubReasonLabel).toBe('Burnt Armature Coil');
      expect(updated.approverSequence).toEqual([USER_APR_2, USER_CO_ADMIN]);

      // 6. List & Delete rule
      const listed = await controller.listRules(tenant);
      expect(listed.length).toBe(1);

      const deleted = await controller.removeRule(tenant, created.id);
      expect(deleted).toEqual({ deleted: true, id: created.id });

      await expect(controller.removeRule(tenant, created.id)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('enforces parent-child hierarchy, active metadata status, purchase duration, and RLS/404 error guards', async () => {
      const inactiveDurationId = '10000000-0000-4000-8000-000000000099';
      const wrongParentReasonId = '10000000-0000-4000-8000-000000000098';
      const wrongParentSubId = '10000000-0000-4000-8000-000000000097';

      const { supabase } = buildInMemoryDoaSupabase({
        metadata: [
          ...DEFAULT_METADATA,
          {
            id: inactiveDurationId,
            brand_id: BRAND_ID,
            meta_key: 'PURCHASE_DURATION',
            meta_value: 'Retired > 5Y',
            parent_id: null,
            meta: {},
            is_active: false,
          },
          {
            id: wrongParentReasonId,
            brand_id: BRAND_ID,
            meta_key: 'RETURN_REASON',
            meta_value: 'Commercial Overstock',
            parent_id: 'other-return-type-uuid',
            meta: {},
            is_active: true,
          },
          {
            id: wrongParentSubId,
            brand_id: BRAND_ID,
            meta_key: 'RETURN_SUB_REASON',
            meta_value: 'Unlinked Sub',
            parent_id: wrongParentReasonId,
            meta: {},
            is_active: true,
          },
        ],
      });

      const service = new DoaService({
        getClient: () => supabase,
      } as unknown as RequestSupabaseService);

      // 1. Reason parent_id mismatch
      await expect(
        service.createRule(BRAND_ID, {
          regionId: REGION_NORTH,
          returnTypeId: TYPE_WARRANTY,
          returnReasonId: wrongParentReasonId,
          returnValueSlabId: SLAB_0_50K,
          approverSequence: [USER_APR_1],
        }),
      ).rejects.toThrow(/Return Reason must belong to the selected parent Return Type/);

      // 2. Sub-Reason parent_id mismatch
      await expect(
        service.createRule(BRAND_ID, {
          regionId: REGION_NORTH,
          returnTypeId: TYPE_WARRANTY,
          returnReasonId: REASON_MOTOR,
          returnSubReasonId: wrongParentSubId,
          returnValueSlabId: SLAB_0_50K,
          approverSequence: [USER_APR_1],
        }),
      ).rejects.toThrow(/Return Sub-Reason must belong to the selected parent Return Reason/);

      // 3. Inactive PURCHASE_DURATION metadata rejected on create
      await expect(
        service.createRule(BRAND_ID, {
          regionId: REGION_NORTH,
          returnTypeId: TYPE_WARRANTY,
          returnReasonId: REASON_MOTOR,
          purchaseDurationId: inactiveDurationId,
          returnValueSlabId: SLAB_0_50K,
          approverSequence: [USER_APR_1],
        }),
      ).rejects.toThrow(/inactive/);

      // 4. Valid rule with explicit active PURCHASE_DURATION + SUB_REASON + simulation with duration
      const ruleWithDuration = await service.createRule(BRAND_ID, {
        regionId: REGION_NORTH,
        returnTypeId: TYPE_WARRANTY,
        returnReasonId: REASON_MOTOR,
        returnSubReasonId: SUB_BURNT_COIL,
        purchaseDurationId: DUR_UNDER_6M,
        returnValueSlabId: SLAB_0_50K,
        approverSequence: [USER_APR_1],
      });
      expect(ruleWithDuration.purchaseDurationLabel).toBe('< 6 Months');

      const simWithDur = await service.simulate(BRAND_ID, {
        regionId: REGION_NORTH,
        returnTypeId: TYPE_WARRANTY,
        returnReasonId: REASON_MOTOR,
        returnSubReasonId: SUB_BURNT_COIL,
        purchaseDurationId: DUR_UNDER_6M,
        initialValue: 12000,
        completedApproverIds: [USER_APR_1],
      });
      expect(simWithDur.completed).toBe(true);
      expect(simWithDur.nextApprover).toBeNull();
      expect(simWithDur.specificityTier).toBe('EXACT_SUB_REASON_AND_DURATION');

      // 5. Simulation hierarchy validation guards
      await expect(
        service.simulate(BRAND_ID, {
          regionId: REGION_NORTH,
          returnTypeId: TYPE_WARRANTY,
          returnReasonId: wrongParentReasonId,
          initialValue: 5000,
        }),
      ).rejects.toThrow(/Return Reason does not belong/);

      await expect(
        service.simulate(BRAND_ID, {
          regionId: REGION_NORTH,
          returnTypeId: TYPE_WARRANTY,
          returnReasonId: REASON_MOTOR,
          returnSubReasonId: wrongParentSubId,
          initialValue: 5000,
        }),
      ).rejects.toThrow(/Return Sub-Reason does not belong/);

      // 6. Updating non-existent rule throws NotFoundException & empty listRules returns []
      await expect(
        service.updateRule(BRAND_ID, 'non-existent-id', {
          approverSequence: [USER_OWNER],
        }),
      ).rejects.toThrow(NotFoundException);

      await service.removeRule(BRAND_ID, ruleWithDuration.id);
      expect(await service.listRules(BRAND_ID)).toEqual([]);

      // 7. DB-level RLS (42501 / PGRST116) & 23505 error translation guards
      const makeErrorSupabase = (errCode: string): SupabaseClient => {
        const base = buildInMemoryDoaSupabase();
        const origFrom = base.supabase.from.bind(base.supabase);
        return {
          from: jest.fn((table: string) => {
            if (table === 'doa_rules') {
              return {
                ...origFrom(table),
                insert: () => ({
                  select: () => ({
                    single: jest.fn(async () => ({
                      data: null,
                      error: { code: errCode, message: 'db error' },
                    })),
                  }),
                }),
                delete: () => ({
                  eq: () => ({
                    eq: () => ({
                      select: () => ({
                        maybeSingle: jest.fn(async () => ({
                          data: null,
                          error: { code: errCode, message: 'rls blocked' },
                        })),
                      }),
                    }),
                  }),
                }),
              };
            }
            return origFrom(table);
          }),
        } as unknown as SupabaseClient;
      };

      const rlsService = new DoaService({
        getClient: () => makeErrorSupabase('42501'),
      } as unknown as RequestSupabaseService);
      await expect(
        rlsService.createRule(BRAND_ID, {
          regionId: REGION_NORTH,
          returnTypeId: TYPE_WARRANTY,
          returnReasonId: REASON_MOTOR,
          returnValueSlabId: SLAB_0_50K,
          approverSequence: [USER_APR_1],
        }),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        rlsService.removeRule(BRAND_ID, 'rule-1'),
      ).rejects.toThrow(ForbiddenException);

      const dupDbService = new DoaService({
        getClient: () => makeErrorSupabase('23505'),
      } as unknown as RequestSupabaseService);
      await expect(
        dupDbService.createRule(BRAND_ID, {
          regionId: REGION_NORTH,
          returnTypeId: TYPE_WARRANTY,
          returnReasonId: REASON_MOTOR,
          returnValueSlabId: SLAB_0_50K,
          approverSequence: [USER_APR_1],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('simulates live DOA match AND falls back deterministically to Brand Owner on zero-match (LP-05)', async () => {
      const { supabase } = buildInMemoryDoaSupabase({
        initialRules: [
          {
            id: 'rule-50k',
            brand_id: BRAND_ID,
            region_id: REGION_NORTH,
            return_type_id: TYPE_WARRANTY,
            return_reason_id: REASON_MOTOR,
            return_sub_reason_id: SUB_BURNT_COIL,
            purchase_duration_id: null,
            return_value_slab_id: SLAB_50K_100K,
            approver_sequence: [USER_APR_1, USER_APR_2],
            created_at: '2026-01-04T00:00:00Z',
            updated_at: '2026-01-04T00:00:00Z',
          },
        ],
      });

      const service = new DoaService({
        getClient: () => supabase,
      } as unknown as RequestSupabaseService);

      // 1. Live match with USER_APR_1 already approved -> nextApprover is USER_APR_2
      const matchedSim = await service.simulate(BRAND_ID, {
        regionId: REGION_NORTH,
        returnTypeId: TYPE_WARRANTY,
        returnReasonId: REASON_MOTOR,
        returnSubReasonId: SUB_BURNT_COIL,
        initialValue: 65000,
        completedApproverIds: [USER_APR_1],
      });

      expect(matchedSim.fallbackToBrandAdmin).toBe(false);
      expect(matchedSim.matchedRuleId).toBe('rule-50k');
      expect(matchedSim.matchedSlab?.id).toBe(SLAB_50K_100K);
      expect(matchedSim.specificityTier).toBe('EXACT_SUB_REASON_ANY_DURATION');
      expect(matchedSim.nextApprover?.userId).toBe(USER_APR_2);
      expect(matchedSim.approvers[0]?.alreadyApproved).toBe(true);
      expect(matchedSim.approvers[1]?.isNext).toBe(true);

      // 2. Zero-match (Sub-Reason SUB_BEARING has no rule in SLAB_50K_100K) -> Brand Owner fallback
      const fallbackSim = await service.simulate(BRAND_ID, {
        regionId: REGION_NORTH,
        returnTypeId: TYPE_WARRANTY,
        returnReasonId: REASON_MOTOR,
        returnSubReasonId: SUB_BEARING,
        initialValue: 65000,
      });

      expect(fallbackSim.fallbackToBrandAdmin).toBe(true);
      expect(fallbackSim.matchedRuleId).toBeNull();
      expect(fallbackSim.specificityTier).toBe('FALLBACK_BRAND_OWNER');
      expect(fallbackSim.nextApprover?.userId).toBe(USER_OWNER);
      expect(fallbackSim.approvers[0]?.email).toBe('owner@bansa.com');

      // 3. Zero-match when no active RETURN_VALUE slab covers the value -> Brand Owner fallback
      const noSlabDb = buildInMemoryDoaSupabase({
        metadata: DEFAULT_METADATA.filter((m) => m.id !== SLAB_100K_PLUS),
      });
      const noSlabService = new DoaService({
        getClient: () => noSlabDb.supabase,
      } as unknown as RequestSupabaseService);

      const unmappedValueSim = await noSlabService.simulate(BRAND_ID, {
        regionId: REGION_NORTH,
        returnTypeId: TYPE_WARRANTY,
        returnReasonId: REASON_MOTOR,
        initialValue: 250000,
      });
      expect(unmappedValueSim.matchedSlab).toBeNull();
      expect(unmappedValueSim.fallbackToBrandAdmin).toBe(true);
      expect(unmappedValueSim.nextApprover?.userId).toBe(USER_OWNER);
    });

    it('blocks self-reassignment, cyclic A -> B -> A re-assignment, and external/unapproved targets (LP-05)', async () => {
      expect(() =>
        validateReassignmentSequence([USER_APR_1], USER_APR_1),
      ).toThrow(/Cannot re-assign ticket to yourself/);

      expect(() =>
        validateReassignmentSequence([USER_APR_1, USER_APR_2], USER_APR_1),
      ).toThrow(/Cyclic re-assignment blocked/);

      const { supabase } = buildInMemoryDoaSupabase();
      const service = new DoaService({
        getClient: () => supabase,
      } as unknown as RequestSupabaseService);

      // External TRANSPORTER user cannot receive DOA re-assignment
      await expect(
        service.validateReassignment(
          BRAND_ID,
          [USER_APR_1],
          USER_TRANSPORTER,
        ),
      ).rejects.toThrow(/approved internal user/);

      // Approved internal Business User (even without default APPROVER role, per BRD Exception B) succeeds
      const ok = await service.validateReassignment(
        BRAND_ID,
        [USER_APR_1, USER_APR_2],
        USER_GENERAL_ONLY,
      );
      expect(ok).toEqual({ valid: true, targetUserId: USER_GENERAL_ONLY });
    });

    it('blocks deleting any metadata item referenced by doa_rules with 409 Conflict', async () => {
      const { supabase } = buildInMemoryDoaSupabase({
        initialRules: [
          {
            id: 'rule-linked',
            brand_id: BRAND_ID,
            region_id: REGION_NORTH,
            return_type_id: TYPE_WARRANTY,
            return_reason_id: REASON_MOTOR,
            return_sub_reason_id: null,
            purchase_duration_id: null,
            return_value_slab_id: SLAB_0_50K,
            approver_sequence: [USER_APR_1],
            created_at: '2026-01-04T00:00:00Z',
            updated_at: '2026-01-04T00:00:00Z',
          },
        ],
      });

      const doaCount = await DOA_METADATA_DEPENDENCY_CHECKER.countReferences(
        supabase,
        BRAND_ID,
        SLAB_0_50K,
      );
      expect(doaCount).toBe(1);

      // Verify full MetadataService.remove throws 409 Conflict via global DOA checker
      const metaDeleteSupabase = {
        from: jest.fn((table: string) => {
          if (table === 'custom_metadata') {
            return {
              select: (_cols: string, opts?: { head?: boolean }) => {
                if (opts?.head) {
                  return {
                    eq: () => ({
                      eq: jest.fn().mockResolvedValue({ count: 0, error: null }),
                    }),
                  };
                }
                return {
                  eq: () => ({
                    eq: () => ({
                      maybeSingle: jest.fn().mockResolvedValue({
                        data: { id: SLAB_0_50K },
                        error: null,
                      }),
                    }),
                  }),
                };
              },
            };
          }
          if (table === 'doa_rules') {
            return {
              select: () => ({
                eq: () => ({
                  or: jest.fn().mockResolvedValue({ count: 1, error: null }),
                }),
              }),
            };
          }
          return {
            select: () => ({
              eq: () => ({
                eq: jest.fn().mockResolvedValue({ count: 0, error: null }),
                or: jest.fn().mockResolvedValue({ count: 0, error: null }),
                contains: jest.fn().mockResolvedValue({ count: 0, error: null }),
              }),
            }),
          };
        }),
      } as unknown as SupabaseClient;

      const metadataService = new MetadataService({
        getClient: () => metaDeleteSupabase,
      } as unknown as RequestSupabaseService);

      try {
        await metadataService.remove(BRAND_ID, SLAB_0_50K);
        fail('Expected ConflictException when linked to doa_rules');
      } catch (err) {
        expect(err).toBeInstanceOf(ConflictException);
        const res = (err as ConflictException).getResponse() as {
          message: string;
          meta: { linkedCounts: Record<string, number> };
        };
        expect(res.message).toBe(METADATA_DELETE_CONFLICT_MESSAGE);
        expect(res.meta.linkedCounts['doaRules']).toBe(1);
      }
    });
  });

  describe('TatSettingsService & Super Admin Read-Only Enforcement', () => {
    it('returns 8 ordered stages with IN_TRANSIT ETA-only default and persists bulk upserts', async () => {
      const savedRows: Array<{
        id: string;
        brand_id: string;
        stage: string;
        threshold_hours: number;
        escalation_interval_hours: number;
        escalate_after_eta_only: boolean;
        updated_at: string;
      }> = [];

      const supabase = {
        from: jest.fn(() => ({
          select: () => ({
            eq: () => ({
              returns: jest.fn(async () => ({ data: savedRows, error: null })),
            }),
          }),
          upsert: (
            rows:
              | Array<{
                  brand_id: string;
                  stage: string;
                  threshold_hours: number;
                  escalation_interval_hours: number;
                  escalate_after_eta_only: boolean;
                  updated_at: string;
                }>
              | {
                  brand_id: string;
                  stage: string;
                  threshold_hours: number;
                  escalation_interval_hours: number;
                  escalate_after_eta_only: boolean;
                  updated_at: string;
                },
          ) => ({
            select: () => ({
              returns: jest.fn(async () => {
                const arr = Array.isArray(rows) ? rows : [rows];
                savedRows.splice(
                  0,
                  savedRows.length,
                  ...arr.map((r, i) => ({ id: `tat-${i + 1}`, ...r })),
                );
                return { data: savedRows, error: null };
              }),
              single: jest.fn(async () => {
                const item = Array.isArray(rows) ? rows[0] : rows;
                const existingIdx = savedRows.findIndex(
                  (r) => r.stage === item.stage,
                );
                const persisted = {
                  id:
                    existingIdx >= 0
                      ? savedRows[existingIdx].id
                      : `tat-single-${savedRows.length + 1}`,
                  ...item,
                };
                if (existingIdx >= 0) {
                  savedRows[existingIdx] = persisted;
                } else {
                  savedRows.push(persisted);
                }
                return { data: persisted, error: null };
              }),
            }),
          }),
        })),
      } as unknown as SupabaseClient;

      const service = new TatSettingsService({
        getClient: () => supabase,
      } as unknown as RequestSupabaseService);
      const controller = new TatSettingsController(service);
      const tenant = { brandId: BRAND_ID, isReadOnly: false };

      // 1. Unsaved brand receives all 8 stages with defaults (IN_TRANSIT escalateAfterEtaOnly = true)
      const defaults = await controller.listSettings(tenant);
      expect(defaults.length).toBe(TAT_STAGES.length);
      const inTransitDefault = defaults.find((s) => s.stage === 'IN_TRANSIT')!;
      expect(inTransitDefault.isDefault).toBe(true);
      expect(inTransitDefault.escalateAfterEtaOnly).toBe(true);

      // 2. Reject invalid thresholdHours <= 0
      await expect(
        service.bulkUpsertSettings(BRAND_ID, {
          settings: [
            {
              stage: 'APPROVAL',
              thresholdHours: 0,
              escalationIntervalHours: 4,
              escalateAfterEtaOnly: false,
            },
          ],
        }),
      ).rejects.toThrow(/positive integer/);

      // 3. Bulk upsert persists custom values cleanly
      const updated = await controller.bulkUpsertSettings(tenant, {
        settings: defaults.map((d) => ({
          stage: d.stage,
          thresholdHours: d.stage === 'APPROVAL' ? 8 : d.thresholdHours,
          escalationIntervalHours:
            d.stage === 'APPROVAL' ? 4 : d.escalationIntervalHours,
          escalateAfterEtaOnly: d.escalateAfterEtaOnly,
        })),
      });

      const savedApproval = updated.find((s) => s.stage === 'APPROVAL')!;
      expect(savedApproval.isDefault).toBe(false);
      expect(savedApproval.thresholdHours).toBe(8);
      expect(savedApproval.escalationIntervalHours).toBe(4);
      expect(savedApproval.stageLabel).toBe('Approval');

      // 4. Step 4A single-row PATCH /admin/tat-settings/:stage upserts ONLY that stage
      const singleUpdated = await controller.updateSingleStage(
        tenant,
        'INSPECTION',
        {
          threshold_hours: 6,
          escalation_interval_hours: 3,
          escalate_after_eta_only: false,
        },
      );
      expect(singleUpdated.stage).toBe('INSPECTION');
      expect(singleUpdated.stageLabel).toBe('Inspection');
      expect(singleUpdated.thresholdHours).toBe(6);
      expect(singleUpdated.escalationIntervalHours).toBe(3);
      expect(singleUpdated.isDefault).toBe(false);

      // 5. Single-row PATCH rejects invalid stage & threshold_hours <= 0
      await expect(
        service.upsertSingleStage(BRAND_ID, 'INVALID_STAGE', {
          threshold_hours: 6,
          escalation_interval_hours: 3,
        }),
      ).rejects.toThrow(/Invalid stage/);

      await expect(
        service.upsertSingleStage(BRAND_ID, 'INSPECTION', {
          threshold_hours: 0,
          escalation_interval_hours: 3,
        }),
      ).rejects.toThrow(/positive integer/);
    });

    it('blocks Super Admin write requests on DoaController and TatSettingsController with 403 Forbidden', () => {
      const readOnlyGuard = new ReadOnlySuperAdminGuard(new Reflector());
      const saAuth: ResolvedAuthContext = {
        authUserId: 'sa-1',
        email: 'super@revlog.io',
        accessToken: 'jwt',
        isSuperAdmin: true,
        isBrandAdmin: false,
        appUser: null,
        memberships: [],
        activeBrandId: BRAND_ID,
        activeBrandName: 'Bansa Tools',
        activeRoles: [],
        isReadOnlyBrandView: true,
      };

      const makeCtx = (
        method: string,
        handler: (...args: unknown[]) => unknown,
        cls: unknown,
      ): ExecutionContext =>
        ({
          getHandler: () => handler,
          getClass: () => cls,
          switchToHttp: () => ({
            getRequest: () => ({ method, headers: {}, authContext: saAuth }),
          }),
        }) as unknown as ExecutionContext;

      expect(
        readOnlyGuard.canActivate(
          makeCtx(
            'GET',
            DoaController.prototype.listRules as unknown as (
              ...args: unknown[]
            ) => unknown,
            DoaController,
          ),
        ),
      ).toBe(true);

      expect(() =>
        readOnlyGuard.canActivate(
          makeCtx(
            'POST',
            DoaController.prototype.createRule as unknown as (
              ...args: unknown[]
            ) => unknown,
            DoaController,
          ),
        ),
      ).toThrow(ForbiddenException);

      expect(() =>
        readOnlyGuard.canActivate(
          makeCtx(
            'PUT',
            TatSettingsController.prototype.bulkUpsertSettings as unknown as (
              ...args: unknown[]
            ) => unknown,
            TatSettingsController,
          ),
        ),
      ).toThrow(ForbiddenException);

      expect(() =>
        readOnlyGuard.canActivate(
          makeCtx(
            'PATCH',
            TatSettingsController.prototype.updateSingleStage as unknown as (
              ...args: unknown[]
            ) => unknown,
            TatSettingsController,
          ),
        ),
      ).toThrow(ForbiddenException);
    });
  });
});
