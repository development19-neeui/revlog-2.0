import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { AuthService } from '../../core/services/auth.service';

@Component({
  selector: 'app-tracker-home',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="space-y-6">
      <div class="rounded-lg border border-border bg-surface p-6">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 class="text-xl font-bold text-primary">RevLog Tracker Workspace</h1>
            <p class="mt-1 text-sm text-secondary">
              Optimized for iPad touch workflows (minimum 44px controls, Light/Dark modes,
              and standalone Home Screen launch).
            </p>
          </div>
          <span
            class="inline-flex items-center rounded-md bg-status-ok-bg px-3 py-1.5 text-xs font-semibold text-status-ok"
          >
            PWA Shell Ready
          </span>
        </div>

        @if (authService.me(); as me) {
          <div class="mt-6 border-t border-border pt-5">
            <h2 class="text-xs font-semibold uppercase tracking-wide text-muted">
              Assigned Operational Roles
            </h2>
            <div class="mt-2.5 flex flex-wrap gap-2">
              @for (role of me.roles; track role) {
                <span
                  class="rounded-md border border-border bg-elevated px-3 py-1.5 text-xs font-medium text-primary"
                >
                  {{ role }}
                </span>
              } @empty {
                <span class="text-sm text-muted">
                  No operational roles assigned yet (configured in Step 2).
                </span>
              }
            </div>
          </div>
        }
      </div>
    </section>
  `,
})
export class TrackerHomeComponent {
  readonly authService = inject(AuthService);
}
