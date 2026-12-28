import { Routes } from '@angular/router';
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
    ],
  },
];
