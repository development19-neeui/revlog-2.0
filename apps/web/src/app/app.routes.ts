import { Routes } from '@angular/router';
import {
  accountStatusGuard,
  adminSurfaceGuard,
  authGuard,
  onboardingGuard,
} from './core/guards/auth.guard';

export const appRoutes: Routes = [
  {
    path: 'login',
    loadComponent: () =>
      import('./features/auth/login.component').then((m) => m.LoginComponent),
  },
  {
    path: 'auth/callback',
    loadComponent: () =>
      import('./features/auth/auth-callback.component').then(
        (m) => m.AuthCallbackComponent,
      ),
  },
  {
    path: 'onboarding',
    canActivate: [onboardingGuard],
    loadComponent: () =>
      import('./features/onboarding/onboarding.component').then(
        (m) => m.OnboardingComponent,
      ),
  },
  {
    path: 'account-status',
    canActivate: [accountStatusGuard],
    loadComponent: () =>
      import('./features/onboarding/account-status.component').then(
        (m) => m.AccountStatusComponent,
      ),
  },
  {
    path: 'admin',
    canActivate: [adminSurfaceGuard],
    loadChildren: () =>
      import('./features/admin/admin.routes').then((m) => m.ADMIN_ROUTES),
  },
  {
    path: 'tracker',
    canActivate: [authGuard],
    loadChildren: () =>
      import('./features/tracker/tracker.routes').then((m) => m.TRACKER_ROUTES),
  },
  {
    path: '',
    pathMatch: 'full',
    redirectTo: 'tracker',
  },
  {
    path: '**',
    redirectTo: 'tracker',
  },
];
