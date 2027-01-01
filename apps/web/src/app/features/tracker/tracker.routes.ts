import { Routes } from '@angular/router';
import { trackerInternalGuard } from '../../core/guards/auth.guard';
import { TrackerShellComponent } from './tracker-shell.component';

export const TRACKER_ROUTES: Routes = [
  {
    path: '',
    component: TrackerShellComponent,
    children: [
      {
        path: '',
        loadComponent: () =>
          import('./dashboard/tracker-dashboard.component').then(
            (m) => m.TrackerDashboardComponent,
          ),
      },
      {
        path: 'create',
        canActivate: [trackerInternalGuard],
        loadComponent: () =>
          import('./create-return/create-return-wizard.component').then(
            (m) => m.CreateReturnWizardComponent,
          ),
      },
      {
        path: 'returns/:id',
        canActivate: [trackerInternalGuard],
        loadComponent: () =>
          import('./return-detail/return-detail.component').then(
            (m) => m.ReturnDetailComponent,
          ),
      },
    ],
  },
];
