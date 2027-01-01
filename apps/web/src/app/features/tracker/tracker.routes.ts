import { Routes } from '@angular/router';
import { trackerInternalGuard } from '../../core/guards/auth.guard';
import { TrackerHomeComponent } from './tracker-home.component';
import { TrackerShellComponent } from './tracker-shell.component';

export const TRACKER_ROUTES: Routes = [
  {
    path: '',
    component: TrackerShellComponent,
    children: [
      {
        path: '',
        component: TrackerHomeComponent,
      },
      {
        path: 'create',
        canActivate: [trackerInternalGuard],
        loadComponent: () =>
          import('./create-return/create-return-wizard.component').then(
            (m) => m.CreateReturnWizardComponent,
          ),
      },
    ],
  },
];
