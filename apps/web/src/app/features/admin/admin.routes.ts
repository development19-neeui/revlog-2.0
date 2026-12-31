import { inject } from '@angular/core';
import { Router, Routes } from '@angular/router';
import { superAdminGuard } from '../../core/guards/auth.guard';
import { AuthService } from '../../core/services/auth.service';
import { AdminOverviewComponent } from './admin-overview.component';
import { AdminShellComponent } from './admin-shell.component';
import { AdminDealersComponent } from './dealers/admin-dealers.component';
import { AdminDoaComponent } from './doa/admin-doa.component';
import { AdminMetadataComponent } from './metadata/admin-metadata.component';
import { AdminProductsComponent } from './products/admin-products.component';
import { SuperAdminAllowlistComponent } from './super/super-admin-allowlist.component';
import { SuperAdminBrandsComponent } from './super/super-admin-brands.component';
import { AdminTatSettingsComponent } from './tat-settings/admin-tat-settings.component';
import { AdminTransportersComponent } from './transporters/admin-transporters.component';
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
        path: 'metadata',
        component: AdminMetadataComponent,
      },
      {
        path: 'products',
        component: AdminProductsComponent,
      },
      {
        path: 'dealers',
        component: AdminDealersComponent,
      },
      {
        path: 'transporters',
        component: AdminTransportersComponent,
      },
      {
        path: 'doa',
        component: AdminDoaComponent,
      },
      {
        path: 'settings/tat',
        component: AdminTatSettingsComponent,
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
