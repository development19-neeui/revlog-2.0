import { TestBed } from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  provideRouter,
  RouterStateSnapshot,
  UrlTree,
} from '@angular/router';
import type { AuthMeResponse } from '@revlog/shared-types';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../services/auth.service';
import { adminSurfaceGuard, authGuard } from './auth.guard';

describe('authGuard & adminSurfaceGuard', () => {
  const mockRoute = {} as ActivatedRouteSnapshot;
  const mockState = { url: '/tracker' } as RouterStateSnapshot;

  beforeEach(() => {
    TestBed.resetTestingModule();
  });

  it('should redirect unauthenticated users to /login with redirect query param', async () => {
    const authServiceMock = {
      initialize: vi.fn().mockResolvedValue(undefined),
      isAuthenticated: vi.fn().mockReturnValue(false),
      blockingAccountState: vi.fn().mockReturnValue(null),
      isSuperAdmin: vi.fn().mockReturnValue(false),
      me: vi.fn().mockReturnValue(null),
    };

    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: authServiceMock },
      ],
    });

    const result = await TestBed.runInInjectionContext(() =>
      authGuard(mockRoute, mockState),
    );

    expect(result instanceof UrlTree).toBe(true);
    expect((result as UrlTree).toString()).toBe('/login?redirect=%2Ftracker');
  });

  it('should route first-time Google Sign-In users without app_users profile to /onboarding', async () => {
    const authServiceMock = {
      initialize: vi.fn().mockResolvedValue(undefined),
      isAuthenticated: vi.fn().mockReturnValue(true),
      blockingAccountState: vi.fn().mockReturnValue('NEEDS_ONBOARDING'),
      isSuperAdmin: vi.fn().mockReturnValue(false),
      me: vi.fn().mockReturnValue(null),
    };

    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: authServiceMock },
      ],
    });

    const result = await TestBed.runInInjectionContext(() =>
      authGuard(mockRoute, mockState),
    );

    expect(result instanceof UrlTree).toBe(true);
    expect((result as UrlTree).toString()).toBe('/onboarding');
  });

  it('should lock out users and redirect to /account-status when Brand is placed ON_HOLD', async () => {
    const authServiceMock = {
      initialize: vi.fn().mockResolvedValue(undefined),
      isAuthenticated: vi.fn().mockReturnValue(true),
      blockingAccountState: vi.fn().mockReturnValue('BRAND_ON_HOLD'),
      isSuperAdmin: vi.fn().mockReturnValue(false),
      me: vi.fn().mockReturnValue(null),
    };

    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: authServiceMock },
      ],
    });

    const adminResult = await TestBed.runInInjectionContext(() =>
      adminSurfaceGuard(mockRoute, { url: '/admin/users' } as RouterStateSnapshot),
    );
    const trackerResult = await TestBed.runInInjectionContext(() =>
      authGuard(mockRoute, mockState),
    );

    expect((adminResult as UrlTree).toString()).toBe('/account-status');
    expect((trackerResult as UrlTree).toString()).toBe('/account-status');
  });

  it('should redirect TRANSPORTER users away from /admin to /tracker', async () => {
    const transporterMe: AuthMeResponse = {
      authUserId: 'auth-t-1',
      email: 'carrier@logistics.com',
      isSuperAdmin: false,
      isBrandAdmin: false,
      isReadOnlyBrandView: false,
      activeBrandId: '11111111-1111-4111-8111-111111111111',
      activeBrandName: 'Bansa Tools',
      appUser: {
        id: 'u-1',
        authUserId: 'auth-t-1',
        legacyMongoId: null,
        email: 'carrier@logistics.com',
        fullName: 'Carrier User',
        phone: null,
        userType: 'TRANSPORTER',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      memberships: [],
      roles: [],
      needsOnboarding: false,
    };

    const authServiceMock = {
      initialize: vi.fn().mockResolvedValue(undefined),
      isAuthenticated: vi.fn().mockReturnValue(true),
      blockingAccountState: vi.fn().mockReturnValue(null),
      isSuperAdmin: vi.fn().mockReturnValue(false),
      me: vi.fn().mockReturnValue(transporterMe),
    };

    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: authServiceMock },
      ],
    });

    const result = await TestBed.runInInjectionContext(() =>
      adminSurfaceGuard(mockRoute, { url: '/admin' } as RouterStateSnapshot),
    );

    expect(result instanceof UrlTree).toBe(true);
    expect((result as UrlTree).toString()).toBe('/tracker');
  });

  it('should allow a Co-Brand Admin (BUSINESS_USER with isBrandAdmin=true) through adminSurfaceGuard', async () => {
    const coAdminMe: AuthMeResponse = {
      authUserId: 'auth-co-1',
      email: 'coadmin@bansa.com',
      isSuperAdmin: false,
      isBrandAdmin: true,
      isReadOnlyBrandView: false,
      activeBrandId: '11111111-1111-4111-8111-111111111111',
      activeBrandName: 'Bansa Tools',
      appUser: {
        id: 'u-co-1',
        authUserId: 'auth-co-1',
        legacyMongoId: null,
        email: 'coadmin@bansa.com',
        fullName: 'Priya Menon',
        phone: '+919876543210',
        userType: 'BUSINESS_USER',
        createdAt: '2026-01-03T00:00:00.000Z',
      },
      memberships: [],
      roles: ['GENERAL', 'APPROVER'],
      needsOnboarding: false,
    };

    const authServiceMock = {
      initialize: vi.fn().mockResolvedValue(undefined),
      isAuthenticated: vi.fn().mockReturnValue(true),
      blockingAccountState: vi.fn().mockReturnValue(null),
      isSuperAdmin: vi.fn().mockReturnValue(false),
      me: vi.fn().mockReturnValue(coAdminMe),
    };

    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: authServiceMock },
      ],
    });

    const result = await TestBed.runInInjectionContext(() =>
      adminSurfaceGuard(
        mockRoute,
        { url: '/admin/products' } as RouterStateSnapshot,
      ),
    );

    expect(result).toBe(true);
  });
});
