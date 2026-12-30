import { CallHandler, ExecutionContext } from '@nestjs/common';
import { lastValueFrom, of } from 'rxjs';
import { TransformResponseInterceptor } from '../../common/interceptors/transform-response.interceptor';
import { validateEnv } from '../../config/env.schema';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';

describe('AuthService & TransformResponseInterceptor', () => {
  const authService = new AuthService();
  const authController = new AuthController(authService);

  it('should mark needsOnboarding=true when non-Super-Admin has no app_users profile', () => {
    const response = authController.getMe({
      authUserId: 'auth-new-1',
      email: 'newuser@gmail.com',
      accessToken: 'jwt',
      isSuperAdmin: false,
      appUser: null,
      memberships: [],
      activeBrandId: null,
      activeBrandName: null,
      activeRoles: [],
      isReadOnlyBrandView: false,
    });

    expect(response.needsOnboarding).toBe(true);
    expect(response.isSuperAdmin).toBe(false);
    expect(response.email).toBe('newuser@gmail.com');
  });

  it('should mark needsOnboarding=false for Super Admin even before app_users creation', () => {
    const response = authController.getMe({
      authUserId: 'auth-sa-1',
      email: 'admin@revlog.io',
      accessToken: 'jwt',
      isSuperAdmin: true,
      isBrandAdmin: false,
      appUser: null,
      memberships: [],
      activeBrandId: null,
      activeBrandName: null,
      activeRoles: [],
      isReadOnlyBrandView: false,
    });

    expect(response.needsOnboarding).toBe(false);
    expect(response.isSuperAdmin).toBe(true);
    expect(response.isBrandAdmin).toBe(false);
  });

  it('should resolve isBrandAdmin=true for an approved Co-Brand Admin BUSINESS_USER', () => {
    const brandId = '11111111-1111-4111-8111-111111111111';
    const response = authController.getMe({
      authUserId: 'auth-co-admin-1',
      email: 'coadmin@bansa.com',
      accessToken: 'jwt',
      isSuperAdmin: false,
      isBrandAdmin: true,
      appUser: {
        id: 'u-co-1',
        authUserId: 'auth-co-admin-1',
        legacyMongoId: null,
        email: 'coadmin@bansa.com',
        fullName: 'Priya Menon',
        phone: '+919876543210',
        userType: 'BUSINESS_USER',
        createdAt: '2026-01-03T00:00:00.000Z',
      },
      memberships: [
        {
          id: 'm-co-1',
          brandId,
          brandName: 'Bansa Tools',
          brandStatus: 'APPROVED',
          membershipStatus: 'APPROVED',
          roles: ['GENERAL', 'APPROVER'],
          isBrandAdmin: true,
          isBrandOwner: false,
          code: 'USR-0002',
        },
      ],
      activeBrandId: brandId,
      activeBrandName: 'Bansa Tools',
      activeRoles: ['GENERAL', 'APPROVER'],
      isReadOnlyBrandView: false,
    });

    expect(response.isBrandAdmin).toBe(true);
    expect(response.needsOnboarding).toBe(false);
    expect(response.roles).toEqual(['GENERAL', 'APPROVER']);
  });

  it('should wrap controller payload in standard { success: true, data, meta? } envelope', async () => {
    const interceptor = new TransformResponseInterceptor();
    const dummyCtx = {} as ExecutionContext;

    const singleHandler: CallHandler = {
      handle: () => of({ id: '123' }),
    };
    const wrappedSingle = await lastValueFrom(
      interceptor.intercept(dummyCtx, singleHandler),
    );
    expect(wrappedSingle).toEqual({
      success: true,
      data: { id: '123' },
    });

    const pagedHandler: CallHandler = {
      handle: () => of({ data: [{ id: '1' }], meta: { page: 1, total: 1 } }),
    };
    const wrappedPaged = await lastValueFrom(
      interceptor.intercept(dummyCtx, pagedHandler),
    );
    expect(wrappedPaged).toEqual({
      success: true,
      data: [{ id: '1' }],
      meta: { page: 1, total: 1 },
    });
  });

  it('should validate required Supabase env variables via Zod', () => {
    expect(() =>
      validateEnv({
        SUPABASE_URL: 'not-a-url',
        SUPABASE_ANON_KEY: '',
      }),
    ).toThrow(/Invalid API environment configuration/);

    const valid = validateEnv({
      SUPABASE_URL: 'https://demo.supabase.co',
      SUPABASE_ANON_KEY: 'public-anon-key',
      PORT: '4000',
    });
    expect(valid.PORT).toBe(4000);
  });
});
