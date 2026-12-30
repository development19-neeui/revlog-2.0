import {
  ArgumentMetadata,
  BadRequestException,
  ConflictException,
  ExecutionContext,
  ForbiddenException,
  ValidationPipe,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ReadOnlySuperAdminGuard } from '../../common/guards/read-only-super-admin.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { SuperAdminGuard } from '../../common/guards/super-admin.guard';
import { TenantGuard } from '../../common/guards/tenant.guard';
import type { ResolvedAuthContext } from '../../common/interfaces/authenticated-request.interface';
import { RequestSupabaseService } from '../../database/supabase-user-client.factory';
import { BrandUsersController } from '../brand-users/brand-users.controller';
import { BrandUsersService } from '../brand-users/brand-users.service';
import { UpdateUserDto } from '../brand-users/dto/brand-users.dto';
import { OnboardingService } from '../onboarding/onboarding.service';
import { SuperAdminController } from './super-admin.controller';
import { SuperAdminService } from './super-admin.service';

const BRAND_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '33333333-3333-4333-8333-333333333333';
const OWNER_USER_ID = '44444444-4444-4444-8444-444444444444';

function createHttpContext(
  method: string,
  authContext: ResolvedAuthContext,
  headers: Record<string, string | undefined> = {},
  handler: (...args: unknown[]) => unknown = () => undefined,
  controllerClass: unknown = class Dummy {},
): ExecutionContext {
  const req = {
    method,
    headers,
    query: {},
    authContext,
    tenantContext: undefined,
  };
  return {
    getHandler: () => handler,
    getClass: () => controllerClass,
    switchToHttp: () => ({
      getRequest: () => req,
      getResponse: () => ({}),
      getNext: () => undefined,
    }),
  } as unknown as ExecutionContext;
}

function makeSuperAdminAuth(
  inspectedBrandId: string | null = BRAND_ID,
): ResolvedAuthContext {
  return {
    authUserId: 'sa-auth-1',
    email: 'super@revlog.io',
    accessToken: 'sa-jwt',
    isSuperAdmin: true,
    isBrandAdmin: false,
    appUser: {
      id: 'sa-app-1',
      authUserId: 'sa-auth-1',
      legacyMongoId: null,
      email: 'super@revlog.io',
      fullName: 'Super Admin',
      phone: null,
      userType: 'SUPER_ADMIN',
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    memberships: [],
    activeBrandId: inspectedBrandId,
    activeBrandName: inspectedBrandId ? 'Bansa Tools' : null,
    activeRoles: [],
    isReadOnlyBrandView: Boolean(inspectedBrandId),
  };
}

describe('Step 2 — Super Admin Read-Only Mode, ON_HOLD Lockout & Allowlist', () => {
  const reflector = new Reflector();
  const readOnlyGuard = new ReadOnlySuperAdminGuard(reflector);
  const tenantGuard = new TenantGuard();
  const rolesGuard = new RolesGuard(reflector);
  const superAdminGuard = new SuperAdminGuard();

  it('should allow Super Admin GET on /admin/users with X-Brand-Id but reject PATCH/PUT writes with 403 Forbidden', () => {
    const saAuth = makeSuperAdminAuth(BRAND_ID);

    // 1. Read-Only GET succeeds through ReadOnlySuperAdminGuard -> TenantGuard -> RolesGuard
    const getCtx = createHttpContext(
      'GET',
      saAuth,
      { 'x-brand-id': BRAND_ID },
      BrandUsersController.prototype.listUsers as unknown as (
        ...args: unknown[]
      ) => unknown,
      BrandUsersController,
    );
    expect(readOnlyGuard.canActivate(getCtx)).toBe(true);
    expect(tenantGuard.canActivate(getCtx)).toBe(true);
    expect(rolesGuard.canActivate(getCtx)).toBe(true);

    // 2. Operational PATCH /admin/users/:id/decision is rejected with 403 Forbidden
    const patchDecisionCtx = createHttpContext(
      'PATCH',
      saAuth,
      { 'x-brand-id': BRAND_ID },
      BrandUsersController.prototype.decideUser as unknown as (
        ...args: unknown[]
      ) => unknown,
      BrandUsersController,
    );
    expect(() => readOnlyGuard.canActivate(patchDecisionCtx)).toThrow(
      ForbiddenException,
    );

    // 3. Operational PATCH /admin/users/:id (Co-Brand Admin / profile) is rejected with 403 Forbidden
    const patchUserCtx = createHttpContext(
      'PATCH',
      saAuth,
      { 'x-brand-id': BRAND_ID },
      BrandUsersController.prototype.updateUser as unknown as (
        ...args: unknown[]
      ) => unknown,
      BrandUsersController,
    );
    expect(() => readOnlyGuard.canActivate(patchUserCtx)).toThrow(
      ForbiddenException,
    );

    // 4. Operational PUT /admin/users/:id/roles is rejected with 403 Forbidden
    const putCtx = createHttpContext(
      'PUT',
      saAuth,
      { 'x-brand-id': BRAND_ID },
      BrandUsersController.prototype.updateRoles as unknown as (
        ...args: unknown[]
      ) => unknown,
      BrandUsersController,
    );
    expect(() => readOnlyGuard.canActivate(putCtx)).toThrow(ForbiddenException);
  });

  it('should allow Super Admin writes on @AllowSuperAdminWrite SuperAdminController routes and block non-Super-Admins', () => {
    const saAuth = makeSuperAdminAuth(null);
    const govPatchCtx = createHttpContext(
      'PATCH',
      saAuth,
      {},
      SuperAdminController.prototype.updateBrandStatus as unknown as (
        ...args: unknown[]
      ) => unknown,
      SuperAdminController,
    );

    expect(superAdminGuard.canActivate(govPatchCtx)).toBe(true);
    expect(readOnlyGuard.canActivate(govPatchCtx)).toBe(true);

    const nonSaAuth: ResolvedAuthContext = {
      ...saAuth,
      isSuperAdmin: false,
    };
    const nonSaCtx = createHttpContext('GET', nonSaAuth);
    expect(() => superAdminGuard.canActivate(nonSaCtx)).toThrow(
      ForbiddenException,
    );
  });

  it('should immediately lock out both BRAND_ADMIN and BUSINESS_USER when Brand is placed ON_HOLD', () => {
    for (const userType of ['BRAND_ADMIN', 'BUSINESS_USER'] as const) {
      const heldAuth: ResolvedAuthContext = {
        authUserId: 'u-auth-1',
        email: 'member@bansa.com',
        accessToken: 'jwt',
        isSuperAdmin: false,
        isBrandAdmin: userType === 'BRAND_ADMIN',
        appUser: {
          id: 'u-1',
          authUserId: 'u-auth-1',
          legacyMongoId: null,
          email: 'member@bansa.com',
          fullName: 'Brand Member',
          phone: null,
          userType,
          createdAt: '2026-01-01T00:00:00.000Z',
        },
        memberships: [
          {
            id: 'm-1',
            brandId: BRAND_ID,
            brandName: 'Bansa Tools',
            brandStatus: 'ON_HOLD',
            brandStatusRemarks: 'Compliance audit hold',
            membershipStatus: 'APPROVED',
            roles: ['GENERAL', 'INITIATOR'],
            isBrandAdmin: userType === 'BRAND_ADMIN',
          },
        ],
        activeBrandId: null,
        activeBrandName: null,
        activeRoles: [],
        isReadOnlyBrandView: false,
      };

      const ctx = createHttpContext('GET', heldAuth);
      expect(() => tenantGuard.canActivate(ctx)).toThrow(
        /Brand operational access blocked: brand status is ON_HOLD/,
      );
    }
  });

  it('should prevent deleting the last remaining Super Admin email from allowlist', async () => {
    const supabaseMock = {
      from: jest.fn(() => ({
        select: () => ({
          returns: jest.fn().mockResolvedValue({
            data: [{ id: 'allow-1', email: 'only-admin@revlog.io' }],
            error: null,
          }),
        }),
      })),
    } as unknown as SupabaseClient;

    const requestSupabase = {
      getClient: () => supabaseMock,
    } as unknown as RequestSupabaseService;

    const service = new SuperAdminService(requestSupabase);

    await expect(service.removeAllowlistEmail('allow-1')).rejects.toThrow(
      BadRequestException,
    );
  });

  it('should reject duplicate Super Admin allowlist email with 409 Conflict', async () => {
    const supabaseMock = {
      from: jest.fn(() => ({
        select: () => ({
          ilike: () => ({
            maybeSingle: jest.fn().mockResolvedValue({
              data: { id: 'existing-id' },
            }),
          }),
        }),
      })),
    } as unknown as SupabaseClient;

    const service = new SuperAdminService({
      getClient: () => supabaseMock,
    } as unknown as RequestSupabaseService);

    await expect(
      service.addAllowlistEmail(makeSuperAdminAuth(null), {
        email: 'SUPER@revlog.io',
      }),
    ).rejects.toThrow(ConflictException);
  });
});

describe('Step 2, Step 3A & Step 3B — Consolidated user_brand_memberships Roles, Co-Brand Admin Persistence & Brand Owner Lock', () => {
  interface MutableMembershipState {
    id: string;
    user_id: string;
    brand_id: string;
    status: 'PENDING' | 'APPROVED' | 'REJECTED';
    roles: string[];
    is_brand_admin: boolean;
    code: string | null;
    region_id: string | null;
    department: string | null;
    function: string | null;
    designation: string | null;
    created_at: string;
    app_users: {
      id: string;
      email: string;
      full_name: string;
      phone: string | null;
      user_type: 'BRAND_ADMIN' | 'BUSINESS_USER';
    };
    brands: {
      owner_email: string;
    };
  }

  function buildInMemoryBrandUsersSupabase(options?: {
    simulateZeroRowRlsNoOp?: boolean;
  }): {
    supabase: SupabaseClient;
    updatePayloads: Array<Record<string, unknown>>;
    rows: MutableMembershipState[];
  } {
    const rows: MutableMembershipState[] = [
      {
        id: 'mem-owner',
        user_id: OWNER_USER_ID,
        brand_id: BRAND_ID,
        status: 'APPROVED',
        roles: ['GENERAL'],
        is_brand_admin: true,
        code: 'USR-0001',
        region_id: null,
        department: 'Leadership',
        function: 'Management',
        designation: 'Founder',
        created_at: '2026-01-01T00:00:00.000Z',
        app_users: {
          id: OWNER_USER_ID,
          email: 'owner@bansa.com',
          full_name: 'Dileep Bansa',
          phone: '+919876500000',
          user_type: 'BRAND_ADMIN',
        },
        brands: {
          owner_email: 'owner@bansa.com',
        },
      },
      {
        id: 'mem-1',
        user_id: USER_ID,
        brand_id: BRAND_ID,
        status: 'APPROVED',
        roles: ['GENERAL', 'INITIATOR'],
        is_brand_admin: false,
        code: 'USR-0002',
        region_id: null,
        department: 'Operations',
        function: 'Supply Chain',
        designation: 'Manager',
        created_at: '2026-01-02T00:00:00.000Z',
        app_users: {
          id: USER_ID,
          email: 'ops@bansa.com',
          full_name: 'Ravi Kumar',
          phone: '+919876543210',
          user_type: 'BUSINESS_USER',
        },
        brands: {
          owner_email: 'owner@bansa.com',
        },
      },
    ];

    const updatePayloads: Array<Record<string, unknown>> = [];

    const supabase = {
      rpc: jest.fn().mockResolvedValue({ data: 'USR-0003', error: null }),
      from: jest.fn((table: string) => {
        if (table === 'user_brand_memberships') {
          return {
            select: () => ({
              eq: () => ({
                in: () => ({
                  order: () => ({
                    returns: jest.fn().mockImplementation(async () => ({
                      data: rows.map((r) => ({
                        ...r,
                        roles: [...r.roles],
                      })),
                      error: null,
                    })),
                  }),
                }),
              }),
            }),
            update: (payload: Record<string, unknown>) => {
              updatePayloads.push(payload);
              return {
                eq: (_col1: string, brandVal: string) => ({
                  eq: (_col2: string, userVal: string) => ({
                    select: () => ({
                      single: jest.fn().mockImplementation(async () => {
                        if (options?.simulateZeroRowRlsNoOp) {
                          return {
                            data: null,
                            error: {
                              code: 'PGRST116',
                              message:
                                'JSON object requested, multiple (or no) rows returned',
                            },
                          };
                        }

                        const target = rows.find(
                          (r) => r.brand_id === brandVal && r.user_id === userVal,
                        );
                        if (!target) {
                          return {
                            data: null,
                            error: {
                              code: 'PGRST116',
                              message:
                                'JSON object requested, multiple (or no) rows returned',
                            },
                          };
                        }

                        if (payload['status'] !== undefined) {
                          target.status = payload['status'] as
                            | 'PENDING'
                            | 'APPROVED'
                            | 'REJECTED';
                        }
                        if (payload['roles'] !== undefined) {
                          target.roles = [...(payload['roles'] as string[])];
                        }
                        if (payload['is_brand_admin'] !== undefined) {
                          target.is_brand_admin = Boolean(
                            payload['is_brand_admin'],
                          );
                        }
                        if (payload['code'] !== undefined) {
                          target.code = (payload['code'] as string | null) ?? null;
                        }
                        if (payload['department'] !== undefined) {
                          target.department =
                            (payload['department'] as string | null) ?? null;
                        }

                        return {
                          data: { ...target, roles: [...target.roles] },
                          error: null,
                        };
                      }),
                    }),
                  }),
                }),
              };
            },
          };
        }
        throw new Error(`Unexpected table query: ${table}`);
      }),
    } as unknown as SupabaseClient;

    return { supabase, updatePayloads, rows };
  }

  it('whitelists and validates is_brand_admin (true & false) in UpdateUserDto under global ValidationPipe', async () => {
    const pipe = new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    });
    const metadata: ArgumentMetadata = {
      type: 'body',
      metatype: UpdateUserDto,
      data: '',
    };

    const validatedTrue = (await pipe.transform(
      { is_brand_admin: true },
      metadata,
    )) as UpdateUserDto;
    expect(validatedTrue.is_brand_admin).toBe(true);

    const validatedFalse = (await pipe.transform(
      { is_brand_admin: false },
      metadata,
    )) as UpdateUserDto;
    expect(validatedFalse.is_brand_admin).toBe(false);

    await expect(
      pipe.transform({ is_brand_admin: 'not-a-boolean' }, metadata),
    ).rejects.toThrow(BadRequestException);
  });

  it('persists is_brand_admin: true and false via PATCH /api/v1/admin/users/:id while locking GENERAL role', async () => {
    const { supabase, updatePayloads } = buildInMemoryBrandUsersSupabase();
    const service = new BrandUsersService({
      getClient: () => supabase,
    } as unknown as RequestSupabaseService);
    const controller = new BrandUsersController(service);
    const tenant = { brandId: BRAND_ID, isReadOnly: false };

    // 1. Grant Brand Admin access (`is_brand_admin: true`) on non-owner Business User
    const promoted = await controller.updateUser(tenant, USER_ID, {
      is_brand_admin: true,
    });
    expect(updatePayloads[0]).toEqual({ is_brand_admin: true });
    expect(promoted.isBrandAdmin).toBe(true);
    expect(promoted.roles).toEqual(['GENERAL', 'INITIATOR']);

    // 2. Revoke Brand Admin access (`is_brand_admin: false`) on non-owner Business User
    const demoted = await controller.updateUser(tenant, USER_ID, {
      is_brand_admin: false,
    });
    expect(updatePayloads[1]).toEqual({ is_brand_admin: false });
    expect(demoted.isBrandAdmin).toBe(false);

    // 3. Approving or updating with multiple stage roles deduplicates and locks GENERAL first
    const updatedRoles = await service.decideBusinessUser(BRAND_ID, USER_ID, {
      status: 'APPROVED',
      roles: ['INITIATOR', 'WAREHOUSE_INCHARGE', 'INITIATOR'],
      is_brand_admin: true,
    });
    expect(updatedRoles.isBrandAdmin).toBe(true);
    expect(updatedRoles.roles).toEqual([
      'GENERAL',
      'INITIATOR',
      'WAREHOUSE_INCHARGE',
    ]);
  });

  it('throws 403 Forbidden when demoting Brand Owner OR when RLS blocks user_brand_memberships update (0 rows updated)', async () => {
    const { supabase, updatePayloads } = buildInMemoryBrandUsersSupabase();
    const service = new BrandUsersService({
      getClient: () => supabase,
    } as unknown as RequestSupabaseService);
    const controller = new BrandUsersController(service);
    const tenant = { brandId: BRAND_ID, isReadOnly: false };

    // 1. Attempting to set is_brand_admin: false on Brand Owner -> 403 Forbidden (0 DB writes)
    await expect(
      controller.updateUser(tenant, OWNER_USER_ID, {
        is_brand_admin: false,
      }),
    ).rejects.toThrow(ForbiddenException);

    // 2. Attempting to set status = REJECTED on Brand Owner -> 403 Forbidden (0 DB writes)
    await expect(
      service.decideBusinessUser(BRAND_ID, OWNER_USER_ID, {
        status: 'REJECTED',
      }),
    ).rejects.toThrow(ForbiddenException);
    expect(updatePayloads.length).toBe(0);

    // 3. If Supabase RLS blocks the UPDATE (0 rows returned / PGRST116), throw explicit ForbiddenException (never silent 200)
    const rlsBlocked = buildInMemoryBrandUsersSupabase({
      simulateZeroRowRlsNoOp: true,
    });
    const rlsBlockedService = new BrandUsersService({
      getClient: () => rlsBlocked.supabase,
    } as unknown as RequestSupabaseService);

    await expect(
      rlsBlockedService.updateBrandUser(BRAND_ID, USER_ID, {
        is_brand_admin: true,
      }),
    ).rejects.toThrow(
      /Update to user_brand_memberships affected 0 rows/,
    );
  });

  it('should block onboarding calls if user already has an app_users record', async () => {
    const service = new OnboardingService({
      getClient: jest.fn(),
    } as unknown as RequestSupabaseService);

    const existingUserAuth: ResolvedAuthContext = {
      ...makeSuperAdminAuth(null),
      isSuperAdmin: false,
      appUser: {
        id: USER_ID,
        authUserId: 'auth-u-1',
        legacyMongoId: null,
        email: 'existing@bansa.com',
        fullName: 'Existing User',
        phone: null,
        userType: 'BUSINESS_USER',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    };

    await expect(
      service.registerBusinessUser(existingUserAuth, {
        brandId: BRAND_ID,
        fullName: 'Existing User',
        phone: '9999999999',
      }),
    ).rejects.toThrow(ConflictException);
  });
});
