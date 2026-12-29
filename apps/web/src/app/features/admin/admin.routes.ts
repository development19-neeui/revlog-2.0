import { inject } from '@angular/core';
import { Router, Routes } from '@angular/router';
import { superAdminGuard } from '../../core/guards/auth.guard';
import { AuthService } from '../../core/services/auth.service';
import { AdminOverviewComponent } from './admin-overview.component';
import { AdminShellComponent } from './admin-shell.component';
import { SuperAdminAllowlistComponent } from './super/super-admin-allowlist.component';
import { SuperAdminBrandsComponent } from './super/super-admin-brands.component';
import { BrandUsersQueueComponent } from './users/brand-users-queue.component';

export const ADMIN_ROUTES: Routes = [
  {
    path: '',
    component: AdminShellComponent,
    children: [
      {
        path: 'super',
        canActivate: [superAdminGuard],
        component: SuperAdminBrandsComponent,
      },
      {
        path: 'super/allowlist',
        canActivate: [superAdminGuard],
        component: SuperAdminAllowlistComponent,
      },
      {
        path: 'users',
        component: BrandUsersQueueComponent,
      },
      {
        path: 'overview',
        component: AdminOverviewComponent,
      },
      {
        path: '',
        pathMatch: 'full',
        canActivate: [
          () => {
            const auth = inject(AuthService);
            const router = inject(Router);
            if (auth.isSuperAdmin() && !auth.isReadOnlyBrandView()) {
              return router.createUrlTree(['/admin/super']);
            }
            return router.createUrlTree(['/admin/users']);
          },
        ],
        component: AdminOverviewComponent,
      },
    ],
  },
];
