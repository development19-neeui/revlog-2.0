import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ROLE_DISPLAY_LABELS, type RoleKey } from '@revlog/shared-types';
import { AuthService } from '../../core/services/auth.service';

@Component({
  selector: 'app-tracker-home',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="space-y-6">
      <div class="rl-card">
        <div class="flex flex-wrap items-start justify-between gap-4">
          <div>
            <span class="rl-badge-ok">
              <span class="h-1.5 w-1.5 rounded-full bg-status-ok"></span>
              <span>iPad Tracker Active</span>
            </span>
            <h1 class="mt-3 font-display text-headline-lg text-primary">
              RevLog Tracker Workspace
            </h1>
            <p class="mt-1.5 max-w-2xl text-body-md text-secondary">
              Engineered for iPad and mobile warehouse operations (minimum 44px touch
              targets, Light/Dark modes, and standalone Home Screen launch). Initiate new
              returns with live DOA routing, atomic Excel item validation, and compressed
              attachments.
            </p>
          </div>

          @if (authService.me()?.appUser?.userType !== 'TRANSPORTER') {
            <a
              routerLink="/tracker/create"
              role="button"
              data-testid="tracker-home-create-cta"
              class="rl-btn-primary px-5"
            >
              <span class="material-symbols-outlined text-[20px]" aria-hidden="true">
                add_circle
              </span>
              <span>
                {{
                  authService.canInitiateReturns()
                    ? '+ Create Return'
                    : 'Preview Return Wizard'
                }}
              </span>
            </a>
          }
        </div>

        @if (authService.me(); as me) {
          <div class="mt-6 border-t border-border pt-5">
            <h2 class="text-label-sm font-semibold uppercase tracking-wider text-muted">
              Assigned Operational Roles
            </h2>
            <div class="mt-3 flex flex-wrap gap-2">
              @for (role of me.roles; track role) {
                <span class="rl-badge-neutral px-3.5 py-1.5 font-mono text-mono-sm text-primary">
                  <span class="material-symbols-outlined text-[16px] text-accent" aria-hidden="true">
                    verified
                  </span>
                  <span>{{ formatRole(role) }}</span>
                </span>
              } @empty {
                <span class="text-body-md text-muted">
                  @if (me.appUser?.userType === 'BRAND_ADMIN') {
                    Brand Admin — Full brand operational & override privileges.
                  } @else if (me.isSuperAdmin) {
                    Super Admin — Strict Read-Only inspection mode.
                  } @else {
                    No operational roles assigned yet.
                  }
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

  formatRole(role: RoleKey): string {
    return ROLE_DISPLAY_LABELS[role] ?? role;
  }
}
