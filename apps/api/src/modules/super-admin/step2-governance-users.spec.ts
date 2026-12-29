import {
  BadRequestException,
  ConflictException,
  ExecutionContext,
  ForbiddenException,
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
import { OnboardingService } from '../onboarding/onboarding.service';
import { SuperAdminController } from './super-admin.controller';
import { SuperAdminService } from './super-admin.service';

const BRAND_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '33333333-3333-4333-8333-333333333333';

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

function makeSuperAdminAuth(inspectedBrandId: string | null = BRAND_ID): ResolvedAuthContext {
  return {
    authUserId: 'sa-auth-1',
    email: 'super@revlog.io',
    accessToken: 'sa-jwt',
    isSuperAdmin: true,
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
      BrandUsersController.prototype.listUsers as unknown as (...args: unknown[]) => unknown,
      BrandUsersController,
    );
    expect(readOnlyGuard.canActivate(getCtx)).toBe(true);
    expect(tenantGuard.canActivate(getCtx)).toBe(true);
    expect(rolesGuard.canActivate(getCtx)).toBe(true);

    // 2. Operational PATCH /admin/users/:id/decision is rejected with 403 Forbidden
    const patchCtx = createHttpContext(
      'PATCH',
      saAuth,
      { 'x-brand-id': BRAND_ID },
      BrandUsersController.prototype.decideUser as unknown as (...args: unknown[]) => unknown,
      BrandUsersController,
    );
    expect(() => readOnlyGuard.canActivate(patchCtx)).toThrow(ForbiddenException);

    // 3. Operational PUT /admin/users/:id/roles is rejected with 403 Forbidden
    const putCtx = createHttpContext(
      'PUT',
      saAuth,
      { 'x-brand-id': BRAND_ID },
      BrandUsersController.prototype.updateRoles as unknown as (...args: unknown[]) => unknown,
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
    expect(() => superAdminGuard.canActivate(nonSaCtx)).toThrow(ForbiddenException);
  });

  it('should immediately lock out both BRAND_ADMIN and BUSINESS_USER when Brand is placed ON_HOLD', () => {
    for (const userType of ['BRAND_ADMIN', 'BUSINESS_USER'] as const) {
      const heldAuth: ResolvedAuthContext = {
        authUserId: 'u-auth-1',
        email: 'member@bansa.com',
        accessToken: 'jwt',
        isSuperAdmin: false,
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
            roles: ['INITIATOR'],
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

describe('Step 2 & Step 3A — Brand Admin Multi-Role Assignment, Locked GENERAL Role & Onboarding', () => {
  it('should automatically include and lock GENERAL role on approval and role updates', async () => {
    const rpcSpy = jest.fn().mockResolvedValue({ data: {}, error: null });

    const supabaseMock = {
      rpc: rpcSpy,
      from: jest.fn((table: string) => {
        if (table === 'user_brand_memberships') {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  order: () => ({
                    returns: jest.fn().mockResolvedValue({
                      data: [
                        {
                          id: 'mem-1',
                          user_id: USER_ID,
                          brand_id: BRAND_ID,
                          status: 'APPROVED',
                          created_at: '2026-01-02T00:00:00.000Z',
                          app_users: {
                            id: USER_ID,
                            email: 'ops@bansa.com',
                            full_name: 'Ravi Kumar',
                            phone: '+919876543210',
                            user_type: 'BUSINESS_USER',
                          },
                        },
                      ],
                      error: null,
                    }),
                  }),
                }),
              }),
            }),
          };
        }
        return {
          select: () => ({
            eq: () => ({
              returns: jest.fn().mockResolvedValue({
                data: [
                  { user_id: USER_ID, role_key: 'GENERAL' },
                  { user_id: USER_ID, role_key: 'INITIATOR' },
                  { user_id: USER_ID, role_key: 'WAREHOUSE_INCHARGE' },
                ],
                error: null,
              }),
            }),
          }),
        };
      }),
    } as unknown as SupabaseClient;

    const service = new BrandUsersService({
      getClient: () => supabaseMock,
    } as unknown as RequestSupabaseService);

    // 1. Approving with empty stage roles automatically assigns locked ['GENERAL']
    await service.decideBusinessUser(BRAND_ID, USER_ID, {
      status: 'APPROVED',
      roles: [],
    });
    expect(rpcSpy).toHaveBeenNthCalledWith(1, 'update_brand_user_access', {
      p_brand_id: BRAND_ID,
      p_target_user_id: USER_ID,
      p_membership_status: 'APPROVED',
      p_roles: ['GENERAL'],
    });

    // 2. Approving or updating with multiple stage roles deduplicates and locks GENERAL first
    const approvedUser = await service.decideBusinessUser(BRAND_ID, USER_ID, {
      status: 'APPROVED',
      roles: ['INITIATOR', 'WAREHOUSE_INCHARGE', 'INITIATOR'],
    });

    expect(rpcSpy).toHaveBeenNthCalledWith(2, 'update_brand_user_access', {
      p_brand_id: BRAND_ID,
      p_target_user_id: USER_ID,
      p_membership_status: 'APPROVED',
      p_roles: ['GENERAL', 'INITIATOR', 'WAREHOUSE_INCHARGE'],
    });
    expect(approvedUser.roles).toEqual([
      'GENERAL',
      'INITIATOR',
      'WAREHOUSE_INCHARGE',
    ]);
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
