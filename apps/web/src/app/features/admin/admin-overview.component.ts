import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { AuthService } from '../../core/services/auth.service';

@Component({
  selector: 'app-admin-overview',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="space-y-6">
      <div class="rl-card">
        <div class="flex flex-wrap items-start justify-between gap-4">
          <div>
            <span class="rl-badge-ok">
              <span class="h-1.5 w-1.5 rounded-full bg-status-ok"></span>
              <span>RLS & Governance Active</span>
            </span>
            <h1 class="mt-3 font-display text-headline-lg text-primary">
              Workspace Summary
            </h1>
            <p class="mt-1.5 max-w-2xl text-body-md text-secondary">
              Core Google OAuth, tenant-isolated PostgreSQL RLS, onboarding governance,
              and the Precision Operations design system are active. Master data and Live
              DOA configuration unlock in Steps 3–4.
            </p>
          </div>
        </div>

        @if (authService.me(); as me) {
          <dl class="mt-6 grid gap-4 sm:grid-cols-3">
            <div class="rl-subpanel">
              <dt class="flex items-center gap-1.5 text-label-sm font-semibold uppercase tracking-wider text-muted">
                <span class="material-symbols-outlined text-[16px] text-accent" aria-hidden="true">
                  alternate_email
                </span>
                <span>Signed-In Account</span>
              </dt>
              <dd class="mt-2 truncate font-mono text-mono-md text-primary">
                {{ me.email }}
              </dd>
            </div>

            <div class="rl-subpanel">
              <dt class="flex items-center gap-1.5 text-label-sm font-semibold uppercase tracking-wider text-muted">
                <span class="material-symbols-outlined text-[16px] text-accent" aria-hidden="true">
                  shield_person
                </span>
                <span>Account Role Type</span>
              </dt>
              <dd class="mt-2 font-mono text-mono-md text-primary">
                {{
                  me.isSuperAdmin
                    ? 'SUPER_ADMIN'
                    : (me.appUser?.userType ?? 'AWAITING_ONBOARDING')
                }}
              </dd>
            </div>

            <div class="rl-subpanel">
              <dt class="flex items-center gap-1.5 text-label-sm font-semibold uppercase tracking-wider text-muted">
                <span class="material-symbols-outlined text-[16px] text-accent" aria-hidden="true">
                  domain
                </span>
                <span>Active Brand Context</span>
              </dt>
              <dd class="mt-2 truncate font-mono text-mono-md text-primary">
                {{
                  authService.isReadOnlyBrandView()
                    ? authService.inspectedBrandName() + ' (Read-Only)'
                    : (authService.primaryMembership()?.brandName ??
                      me.activeBrandId ??
                      'Global / Unassigned')
                }}
              </dd>
            </div>
          </dl>
        }
      </div>
    </section>
  `,
})
export class AdminOverviewComponent {
  readonly authService = inject(AuthService);
}
