import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../services/auth.service';

export const authGuard: CanActivateFn = async (_route, state) => {
  const authService = inject(AuthService);
  const router = inject(Router);

  await authService.initialize();

  if (!authService.isAuthenticated()) {
    return router.createUrlTree(['/login'], {
      queryParams: { redirect: state.url },
    });
  }

  const blockState = authService.blockingAccountState();
  if (blockState === 'NEEDS_ONBOARDING') {
    return router.createUrlTree(['/onboarding']);
  }
  if (blockState !== null) {
    return router.createUrlTree(['/account-status']);
  }

  return true;
};

export const adminSurfaceGuard: CanActivateFn = async () => {
  const authService = inject(AuthService);
  const router = inject(Router);

  await authService.initialize();

  if (!authService.isAuthenticated()) {
    return router.createUrlTree(['/login']);
  }

  const blockState = authService.blockingAccountState();
  if (blockState === 'NEEDS_ONBOARDING') {
    return router.createUrlTree(['/onboarding']);
  }
  if (blockState !== null) {
    return router.createUrlTree(['/account-status']);
  }

  if (authService.isSuperAdmin()) {
    return true;
  }

  const userType = authService.me()?.appUser?.userType;
  if (userType !== 'BRAND_ADMIN') {
    return router.createUrlTree(['/tracker']);
  }

  return true;
};

export const superAdminGuard: CanActivateFn = async () => {
  const authService = inject(AuthService);
  const router = inject(Router);

  await authService.initialize();

  if (!authService.isAuthenticated()) {
    return router.createUrlTree(['/login']);
  }

  if (!authService.isSuperAdmin()) {
    return router.createUrlTree([authService.resolveDefaultLandingRoute()]);
  }

  return true;
};

export const onboardingGuard: CanActivateFn = async () => {
  const authService = inject(AuthService);
  const router = inject(Router);

  await authService.initialize();

  if (!authService.isAuthenticated()) {
    return router.createUrlTree(['/login']);
  }

  if (authService.blockingAccountState() !== 'NEEDS_ONBOARDING') {
    return router.createUrlTree([authService.resolveDefaultLandingRoute()]);
  }

  return true;
};

export const accountStatusGuard: CanActivateFn = async () => {
  const authService = inject(AuthService);
  const router = inject(Router);

  await authService.initialize();

  if (!authService.isAuthenticated()) {
    return router.createUrlTree(['/login']);
  }

  const blockState = authService.blockingAccountState();
  if (blockState === 'NEEDS_ONBOARDING') {
    return router.createUrlTree(['/onboarding']);
  }
  if (blockState === null) {
    return router.createUrlTree([authService.resolveDefaultLandingRoute()]);
  }

  return true;
};
