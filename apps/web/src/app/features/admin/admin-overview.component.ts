import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { AuthService } from '../../core/services/auth.service';

@Component({
  selector: 'app-admin-overview',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="space-y-6">
      <div class="rounded-lg border border-border bg-surface p-6">
        <h1 class="text-xl font-bold text-primary">Admin Console Foundation</h1>
        <p class="mt-1.5 text-sm text-secondary">
          Step 1 core authentication, PostgreSQL RLS, and theme system are active. Brand
          onboarding, Super Admin governance, master data, and Live DOA rules unlock in
          Steps 2–4.
        </p>

        @if (authService.me(); as me) {
          <dl class="mt-6 grid gap-4 sm:grid-cols-3">
            <div class="rounded-md border border-border bg-elevated p-4">
              <dt class="text-xs font-medium uppercase tracking-wide text-muted">
                Signed-In Account
              </dt>
              <dd class="mt-1 text-sm font-semibold text-primary">{{ me.email }}</dd>
            </div>
            <div class="rounded-md border border-border bg-elevated p-4">
              <dt class="text-xs font-medium uppercase tracking-wide text-muted">
                Account Role Type
              </dt>
              <dd class="mt-1 text-sm font-semibold text-primary">
                {{
                  me.isSuperAdmin
                    ? 'SUPER_ADMIN'
                    : (me.appUser?.userType ?? 'AWAITING_ONBOARDING')
                }}
              </dd>
            </div>
            <div class="rounded-md border border-border bg-elevated p-4">
              <dt class="text-xs font-medium uppercase tracking-wide text-muted">
                Active Brand Context
              </dt>
              <dd class="mt-1 text-sm font-semibold text-primary">
                {{ me.activeBrandId ?? 'Global / Unassigned' }}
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
