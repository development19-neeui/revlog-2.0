import {
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import type { ResolvedAuthContext } from '../interfaces/authenticated-request.interface';
import { ReadOnlySuperAdminGuard } from './read-only-super-admin.guard';
import { RolesGuard } from './roles.guard';
import { SupabaseAuthGuard } from './supabase-auth.guard';
import { TenantGuard } from './tenant.guard';
import { SupabaseUserClientFactory } from '../../database/supabase-user-client.factory';

const BRAND_A = '11111111-1111-4111-8111-111111111111';
const BRAND_B = '22222222-2222-4222-8222-222222222222';

interface MockHttpRequest {
  method: string;
  url?: string;
  headers: Record<string, string | undefined>;
  query?: Record<string, string | undefined>;
  authContext?: ResolvedAuthContext;
  tenantContext?: { brandId: string; isReadOnly: boolean };
}

function createMockExecutionContext(req: MockHttpRequest): ExecutionContext {
  const handler = (): void => undefined;
  class DummyController {}

  return {
    getHandler: () => handler,
    getClass: () => DummyController,
    switchToHttp: () => ({
      getRequest: () => req,
      getResponse: () => ({}),
      getNext: () => undefined,
    }),
  } as unknown as ExecutionContext;
}

function buildBaseAuthContext(
  overrides: Partial<ResolvedAuthContext> = {},
): ResolvedAuthContext {
  return {
    authUserId: 'auth-uuid-1',
    email: 'user@brand.com',
    accessToken: 'jwt-token',
    isSuperAdmin: false,
    isBrandAdmin: false,
    appUser: {
      id: 'app-user-1',
      authUserId: 'auth-uuid-1',
      legacyMongoId: null,
      email: 'user@brand.com',
      fullName: 'Brand User',
      phone: null,
      userType: 'BUSINESS_USER',
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    memberships: [
      {
        id: 'mem-1',
        brandId: BRAND_A,
        brandName: 'Bansa Tools',
        brandStatus: 'APPROVED',
        membershipStatus: 'APPROVED',
        roles: ['GENERAL', 'INITIATOR'],
        isBrandAdmin: false,
        isBrandOwner: false,
      },
    ],
    activeBrandId: BRAND_A,
    activeBrandName: 'Bansa Tools',
    activeRoles: ['GENERAL', 'INITIATOR'],
    isReadOnlyBrandView: false,
    ...overrides,
  };
}

describe('SupabaseAuthGuard', () => {
  const mockGetConfig = jest.fn((key: string): string => {
    if (key === 'SUPER_ADMIN_EMAILS') {
      return 'root@revlog.io';
    }
    return '';
  });

  const configService = {
    get: mockGetConfig,
  } as unknown as ConfigService<Record<string, unknown>, true>;

  function buildSupabaseMock(options: {
    user: Partial<User> | null;
    authError?: Error | null;
    allowlistEmails?: string[];
    appUserByAuthId?: Record<string, unknown> | null;
    appUserByEmail?: Record<string, unknown> | null;
    memberships?: Record<string, unknown>[];
  }): SupabaseClient {
    return {
      auth: {
        getUser: jest.fn().mockResolvedValue({
          data: { user: options.user },
          error: options.authError ?? null,
        }),
      },
      from: jest.fn((table: string) => {
        if (table === 'super_admin_allowlist') {
          return {
            select: () => ({
              ilike: () => ({
                limit: jest.fn().mockResolvedValue({
                  data: (options.allowlistEmails ?? []).map((email) => ({ email })),
                }),
              }),
            }),
          };
        }
        if (table === 'app_users') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: jest.fn().mockResolvedValue({
                  data: options.appUserByAuthId ?? null,
                }),
              }),
              ilike: () => ({
                maybeSingle: jest.fn().mockResolvedValue({
                  data: options.appUserByEmail ?? null,
                }),
              }),
            }),
          };
        }
        if (table === 'user_brand_memberships') {
          return {
            select: () => ({
              eq: () => ({
                returns: jest.fn().mockResolvedValue({
                  data: options.memberships ?? [],
                }),
              }),
            }),
          };
        }
        if (table === 'brands') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: jest.fn().mockResolvedValue({
                  data: { id: BRAND_A, name: 'Bansa Tools' },
                }),
              }),
            }),
          };
        }
        throw new Error(`Unexpected table query: ${table}`);
      }),
    } as unknown as SupabaseClient;
  }

  it('should throw UnauthorizedException when Authorization header is missing', async () => {
    const createForToken = jest.fn();
    const factory = { createForToken } as unknown as SupabaseUserClientFactory;
    const guard = new SupabaseAuthGuard(factory, configService);
    const req: MockHttpRequest = { method: 'GET', headers: {} };

    await expect(guard.canActivate(createMockExecutionContext(req))).rejects.toThrow(
      UnauthorizedException,
    );
    expect(createForToken).not.toHaveBeenCalled();
  });

  it('should reject non-Google OAuth providers with ForbiddenException (LP-04)', async () => {
    const supabaseMock = buildSupabaseMock({
      user: {
        id: 'auth-email-1',
        email: 'vendor@example.com',
        app_metadata: { provider: 'email', providers: ['email'] },
        identities: [],
      },
    });
    const factory = {
      createForToken: jest.fn().mockReturnValue(supabaseMock),
    } as unknown as SupabaseUserClientFactory;

    const guard = new SupabaseAuthGuard(factory, configService);
    const req: MockHttpRequest = {
      method: 'GET',
      headers: { authorization: 'Bearer valid-jwt' },
    };

    await expect(guard.canActivate(createMockExecutionContext(req))).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('should forward caller JWT (LP-01), resolve roles/is_brand_admin from user_brand_memberships, and resolve pre-seeded email user (LP-13)', async () => {
    const supabaseMock = buildSupabaseMock({
      user: {
        id: 'google-uid-99',
        email: 'migrated@brand.com',
        app_metadata: { provider: 'google', providers: ['google'] },
      },
      appUserByAuthId: null,
      appUserByEmail: {
        id: 'app-user-legacy-1',
        auth_user_id: null,
        legacy_mongo_id: '507f1f77bcf86cd799439011',
        email: 'migrated@brand.com',
        full_name: 'Migrated Initiator',
        phone: '+919999999999',
        user_type: 'BUSINESS_USER',
        created_at: '2026-01-01T00:00:00.000Z',
      },
      memberships: [
        {
          id: 'mem-legacy',
          brand_id: BRAND_A,
          status: 'APPROVED',
          roles: ['GENERAL', 'INITIATOR'],
          is_brand_admin: true,
          code: 'USR-0009',
          brands: {
            id: BRAND_A,
            name: 'Bansa Tools',
            status: 'APPROVED',
            owner_email: 'owner@brand.com',
          },
        },
      ],
    });

    const createForToken = jest.fn().mockReturnValue(supabaseMock);
    const factory = { createForToken } as unknown as SupabaseUserClientFactory;
    const guard = new SupabaseAuthGuard(factory, configService);

    const req: MockHttpRequest = {
      method: 'GET',
      headers: { authorization: 'Bearer caller-supabase-jwt' },
    };

    const allowed = await guard.canActivate(createMockExecutionContext(req));

    expect(allowed).toBe(true);
    expect(createForToken).toHaveBeenCalledWith('caller-supabase-jwt');
    expect(req.authContext?.appUser?.legacyMongoId).toBe('507f1f77bcf86cd799439011');
    expect(req.authContext?.activeBrandId).toBe(BRAND_A);
    expect(req.authContext?.activeRoles).toEqual(['GENERAL', 'INITIATOR']);
    expect(req.authContext?.isBrandAdmin).toBe(true);
    expect(req.authContext?.memberships[0]?.isBrandOwner).toBe(false);
  });

  it('should mark Super Admin brand inspection as Read-Only when X-Brand-Id is passed', async () => {
    const supabaseMock = buildSupabaseMock({
      user: {
        id: 'sa-uid-1',
        email: 'root@revlog.io',
        app_metadata: { provider: 'google', providers: ['google'] },
      },
      allowlistEmails: ['root@revlog.io'],
    });
    const factory = {
      createForToken: jest.fn().mockReturnValue(supabaseMock),
    } as unknown as SupabaseUserClientFactory;
    const guard = new SupabaseAuthGuard(factory, configService);

    const req: MockHttpRequest = {
      method: 'GET',
      headers: {
        authorization: 'Bearer sa-jwt',
        'x-brand-id': BRAND_A,
      },
    };

    await guard.canActivate(createMockExecutionContext(req));

    expect(req.authContext?.isSuperAdmin).toBe(true);
    expect(req.authContext?.activeBrandId).toBe(BRAND_A);
    expect(req.authContext?.isReadOnlyBrandView).toBe(true);
  });
});

describe('ReadOnlySuperAdminGuard', () => {
  it('should block POST/PUT/PATCH/DELETE by Super Admin on brand operational routes with 403', () => {
    const reflector = {
      getAllAndOverride: jest.fn().mockReturnValue(false),
    } as unknown as Reflector;
    const guard = new ReadOnlySuperAdminGuard(reflector);

    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const req: MockHttpRequest = {
        method,
        headers: {},
        authContext: buildBaseAuthContext({ isSuperAdmin: true }),
      };

      expect(() => guard.canActivate(createMockExecutionContext(req))).toThrow(
        ForbiddenException,
      );
    }
  });

  it('should allow GET requests by Super Admin and allow @AllowSuperAdminWrite governance routes', () => {
    const reflectorGet = {
      getAllAndOverride: jest.fn().mockReturnValue(false),
    } as unknown as Reflector;
    const guardGet = new ReadOnlySuperAdminGuard(reflectorGet);

    const getReq: MockHttpRequest = {
      method: 'GET',
      headers: {},
      authContext: buildBaseAuthContext({ isSuperAdmin: true }),
    };
    expect(guardGet.canActivate(createMockExecutionContext(getReq))).toBe(true);

    const reflectorGov = {
      getAllAndOverride: jest.fn().mockReturnValue(true),
    } as unknown as Reflector;
    const guardGov = new ReadOnlySuperAdminGuard(reflectorGov);

    const govPostReq: MockHttpRequest = {
      method: 'POST',
      headers: {},
      authContext: buildBaseAuthContext({ isSuperAdmin: true }),
    };
    expect(guardGov.canActivate(createMockExecutionContext(govPostReq))).toBe(true);
  });
});

describe('TenantGuard', () => {
  const guard = new TenantGuard();

  it('should resolve single brand for internal user and block cross-brand X-Brand-Id spoofing', () => {
    const validReq: MockHttpRequest = {
      method: 'GET',
      headers: {},
      authContext: buildBaseAuthContext(),
    };

    expect(guard.canActivate(createMockExecutionContext(validReq))).toBe(true);
    expect(validReq.tenantContext).toEqual({ brandId: BRAND_A, isReadOnly: false });

    const spoofReq: MockHttpRequest = {
      method: 'GET',
      headers: { 'x-brand-id': BRAND_B },
      authContext: buildBaseAuthContext(),
    };

    expect(() => guard.canActivate(createMockExecutionContext(spoofReq))).toThrow(
      ForbiddenException,
    );
  });

  it('should block operational access when brand status is ON_HOLD', () => {
    const onHoldReq: MockHttpRequest = {
      method: 'GET',
      headers: {},
      authContext: buildBaseAuthContext({
        memberships: [
          {
            id: 'mem-1',
            brandId: BRAND_A,
            brandName: 'Held Brand',
            brandStatus: 'ON_HOLD',
            membershipStatus: 'APPROVED',
            roles: ['GENERAL', 'INITIATOR'],
            isBrandAdmin: false,
          },
        ],
      }),
    };

    expect(() => guard.canActivate(createMockExecutionContext(onHoldReq))).toThrow(
      ForbiddenException,
    );
  });

  it('should allow multi-brand TRANSPORTER across approved brands (LP-03)', () => {
    const transporterReq: MockHttpRequest = {
      method: 'GET',
      headers: { 'x-brand-id': BRAND_B },
      authContext: buildBaseAuthContext({
        appUser: {
          id: 'transporter-1',
          authUserId: 'auth-t-1',
          legacyMongoId: null,
          email: 'ops@bluedart.example',
          fullName: 'Blue Dart Ops',
          phone: null,
          userType: 'TRANSPORTER',
          createdAt: '2026-01-01T00:00:00.000Z',
        },
        memberships: [
          {
            id: 'mem-a',
            brandId: BRAND_A,
            brandName: 'Brand A',
            brandStatus: 'APPROVED',
            membershipStatus: 'APPROVED',
            roles: [],
            isBrandAdmin: false,
          },
          {
            id: 'mem-b',
            brandId: BRAND_B,
            brandName: 'Brand B',
            brandStatus: 'APPROVED',
            membershipStatus: 'APPROVED',
            roles: [],
            isBrandAdmin: false,
          },
        ],
      }),
    };

    expect(guard.canActivate(createMockExecutionContext(transporterReq))).toBe(true);
    expect(transporterReq.tenantContext).toEqual({
      brandId: BRAND_B,
      isReadOnly: false,
    });
  });
});

describe('RolesGuard', () => {
  it('should block TRANSPORTER from internal routes that do not allow TRANSPORTER', () => {
    const reflector = {
      getAllAndOverride: jest
        .fn()
        .mockReturnValueOnce(['BRAND_ADMIN', 'BUSINESS_USER'])
        .mockReturnValueOnce(['INITIATOR']),
    } as unknown as Reflector;

    const guard = new RolesGuard(reflector);
    const req: MockHttpRequest = {
      method: 'GET',
      headers: {},
      authContext: buildBaseAuthContext({
        appUser: {
          id: 't-1',
          authUserId: 'auth-t-1',
          legacyMongoId: null,
          email: 'driver@carrier.com',
          fullName: 'Carrier',
          phone: null,
          userType: 'TRANSPORTER',
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      }),
    };

    expect(() => guard.canActivate(createMockExecutionContext(req))).toThrow(
      ForbiddenException,
    );
  });

  it('should grant Co-Brand Admin (BUSINESS_USER with isBrandAdmin=true) full access to BRAND_ADMIN-only routes', () => {
    const reflectorCoAdmin = {
      getAllAndOverride: jest
        .fn()
        .mockReturnValueOnce(['BRAND_ADMIN'])
        .mockReturnValueOnce(undefined),
    } as unknown as Reflector;
    const guardCoAdmin = new RolesGuard(reflectorCoAdmin);

    const coAdminReq: MockHttpRequest = {
      method: 'POST',
      url: '/api/v1/admin/products',
      headers: {},
      authContext: buildBaseAuthContext({
        isBrandAdmin: true,
        memberships: [
          {
            id: 'mem-co-1',
            brandId: BRAND_A,
            brandName: 'Bansa Tools',
            brandStatus: 'APPROVED',
            membershipStatus: 'APPROVED',
            roles: ['GENERAL'],
            isBrandAdmin: true,
            isBrandOwner: false,
          },
        ],
      }),
    };
    expect(guardCoAdmin.canActivate(createMockExecutionContext(coAdminReq))).toBe(
      true,
    );

    const reflectorRegular = {
      getAllAndOverride: jest
        .fn()
        .mockReturnValueOnce(['BRAND_ADMIN'])
        .mockReturnValueOnce(undefined),
    } as unknown as Reflector;
    const guardRegular = new RolesGuard(reflectorRegular);

    const regularUserReq: MockHttpRequest = {
      method: 'POST',
      url: '/api/v1/admin/products',
      headers: {},
      authContext: buildBaseAuthContext({ isBrandAdmin: false }),
    };
    expect(() =>
      guardRegular.canActivate(createMockExecutionContext(regularUserReq)),
    ).toThrow(ForbiddenException);
  });

  it('should allow BUSINESS_USER holding required role and reject missing role', () => {
    const reflectorAllowed = {
      getAllAndOverride: jest
        .fn()
        .mockReturnValueOnce(['BUSINESS_USER'])
        .mockReturnValueOnce(['INITIATOR']),
    } as unknown as Reflector;
    const guardAllowed = new RolesGuard(reflectorAllowed);

    const okReq: MockHttpRequest = {
      method: 'POST',
      headers: {},
      authContext: buildBaseAuthContext({ activeRoles: ['GENERAL', 'INITIATOR'] }),
    };
    expect(guardAllowed.canActivate(createMockExecutionContext(okReq))).toBe(true);

    const reflectorDenied = {
      getAllAndOverride: jest
        .fn()
        .mockReturnValueOnce(['BUSINESS_USER'])
        .mockReturnValueOnce(['APPROVER']),
    } as unknown as Reflector;
    const guardDenied = new RolesGuard(reflectorDenied);

    expect(() => guardDenied.canActivate(createMockExecutionContext(okReq))).toThrow(
      ForbiddenException,
    );
  });

  it('should grant GENERAL role Read-Only GET access on /api/v1/tracker/* while blocking stage mutations', () => {
    const reflectorGet = {
      getAllAndOverride: jest
        .fn()
        .mockReturnValueOnce(['BRAND_ADMIN', 'BUSINESS_USER'])
        .mockReturnValueOnce(['INITIATOR']),
    } as unknown as Reflector;
    const guardGet = new RolesGuard(reflectorGet);

    const generalOnlyGetReq: MockHttpRequest = {
      method: 'GET',
      url: '/api/v1/tracker/returns',
      headers: {},
      authContext: buildBaseAuthContext({ activeRoles: ['GENERAL'] }),
    };
    expect(
      guardGet.canActivate(createMockExecutionContext(generalOnlyGetReq)),
    ).toBe(true);

    const reflectorPost = {
      getAllAndOverride: jest
        .fn()
        .mockReturnValueOnce(['BRAND_ADMIN', 'BUSINESS_USER'])
        .mockReturnValueOnce(['INITIATOR']),
    } as unknown as Reflector;
    const guardPost = new RolesGuard(reflectorPost);

    const generalOnlyPostReq: MockHttpRequest = {
      method: 'POST',
      url: '/api/v1/tracker/returns',
      headers: {},
      authContext: buildBaseAuthContext({ activeRoles: ['GENERAL'] }),
    };
    expect(() =>
      guardPost.canActivate(createMockExecutionContext(generalOnlyPostReq)),
    ).toThrow(ForbiddenException);

    const reflectorStageOk = {
      getAllAndOverride: jest
        .fn()
        .mockReturnValueOnce(['BRAND_ADMIN', 'BUSINESS_USER'])
        .mockReturnValueOnce(['INITIATOR']),
    } as unknown as Reflector;
    const guardStageOk = new RolesGuard(reflectorStageOk);

    const initiatorPostReq: MockHttpRequest = {
      method: 'POST',
      url: '/api/v1/tracker/returns',
      headers: {},
      authContext: buildBaseAuthContext({ activeRoles: ['GENERAL', 'INITIATOR'] }),
    };
    expect(
      guardStageOk.canActivate(createMockExecutionContext(initiatorPostReq)),
    ).toBe(true);
  });
});
