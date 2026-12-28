import { Routes } from '@angular/router';
import { AdminOverviewComponent } from './admin-overview.component';
import { AdminShellComponent } from './admin-shell.component';

export const ADMIN_ROUTES: Routes = [
  {
    path: '',
    component: AdminShellComponent,
    children: [
      {
        path: '',
        component: AdminOverviewComponent,
      },
    ],
  },
];
