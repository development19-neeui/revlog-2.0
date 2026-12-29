import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { ThemeToggleComponent } from '../../shared/components/theme-toggle/theme-toggle.component';

@Component({
  selector: 'app-account-status',
  standalone: true,
  imports: [ThemeToggleComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="flex min-h-screen flex-col bg-app text-primary">
      @if (authService.blockingAccountState() === 'BRAND_ON_HOLD') {
        <div
          role="alert"
          class="border-b border-status-danger bg-status-danger-bg px-4 py-3 text-center text-sm font-semibold text-status-danger"
        >
          Account On Hold — Operational access for
          {{ authService.primaryMembership()?.brandName }} has been suspended by Super
          Admin.
        </div>
      }

      <header class="border-b border-border bg-surface px-4 py-3 sm:px-6">
        <div class="mx-auto flex max-w-3xl items-center justify-between gap-3">
          <div class="flex items-center gap-3">
            <div
              class="flex h-10 w-10 items-center justify-center rounded-md bg-brand font-bold text-brand-contrast"
            >
              RL
            </div>
            <div>
              <p class="text-base font-bold text-primary">RevLog 2.0</p>
              <p class="text-xs text-muted">{{ authService.me()?.email }}</p>
            </div>
          </div>

          <div class="flex items-center gap-2.5">
            <app-theme-toggle />
            <button
              type="button"
              (click)="onSignOut()"
              class="inline-flex min-h-touch items-center rounded-md border border-border bg-surface px-3.5 py-2 text-sm font-medium text-secondary transition hover:bg-elevated hover:text-primary"
            >
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main class="flex flex-1 items-center justify-center px-4 py-12">
        <section
          class="w-full max-w-xl rounded-lg border border-border bg-surface p-6 sm:p-8"
        >
          @switch (authService.blockingAccountState()) {
            @case ('BRAND_PENDING') {
              <span
                class="inline-flex rounded-md bg-status-warn-bg px-3 py-1 text-xs font-semibold text-status-warn"
              >
                PENDING SUPER ADMIN REVIEW
              </span>
              <h1 class="mt-4 text-2xl font-bold text-primary">
                Awaiting Super Admin Approval
              </h1>
              <p class="mt-2 text-sm text-secondary">
                Your Brand registration for
                <strong>{{ authService.primaryMembership()?.brandName }}</strong> has been
                submitted. You will gain full Brand Admin access to the Admin Console and
                Tracker as soon as a Super Admin approves your workspace.
              </p>
            }

            @case ('BRAND_ON_HOLD') {
              <span
                class="inline-flex rounded-md bg-status-danger-bg px-3 py-1 text-xs font-semibold text-status-danger"
              >
                ACCOUNT ON HOLD
              </span>
              <h1 class="mt-4 text-2xl font-bold text-primary">
                Brand Workspace Placed On Hold
              </h1>
              <p class="mt-2 text-sm text-secondary">
                Access to
                <strong>{{ authService.primaryMembership()?.brandName }}</strong> is
                currently paused. All Admin Console and Tracker routes are locked until
                Super Admin restores approval.
              </p>
              @if (authService.primaryMembership()?.brandStatusRemarks; as remarks) {
                <div
                  class="mt-4 rounded-md border border-border bg-elevated p-3.5 text-sm text-primary"
                >
                  <span class="font-semibold text-muted">Super Admin Remarks:</span>
                  <p class="mt-1">{{ remarks }}</p>
                </div>
              }
            }

            @case ('BRAND_REJECTED') {
              <span
                class="inline-flex rounded-md bg-status-danger-bg px-3 py-1 text-xs font-semibold text-status-danger"
              >
                BRAND REJECTED
              </span>
              <h1 class="mt-4 text-2xl font-bold text-primary">
                Brand Registration Declined
              </h1>
              <p class="mt-2 text-sm text-secondary">
                The Brand onboarding request for
                <strong>{{ authService.primaryMembership()?.brandName }}</strong> was
                declined by Super Admin. Please contact platform governance for
                assistance.
              </p>
              @if (authService.primaryMembership()?.brandStatusRemarks; as remarks) {
                <div
                  class="mt-4 rounded-md border border-border bg-elevated p-3.5 text-sm text-primary"
                >
                  <span class="font-semibold text-muted">Remarks:</span>
                  <p class="mt-1">{{ remarks }}</p>
                </div>
              }
            }

            @case ('MEMBERSHIP_PENDING') {
              <span
                class="inline-flex rounded-md bg-status-info-bg px-3 py-1 text-xs font-semibold text-status-info"
              >
                PENDING BRAND ADMIN APPROVAL
              </span>
              <h1 class="mt-4 text-2xl font-bold text-primary">
                Awaiting Brand Admin Approval
              </h1>
              <p class="mt-2 text-sm text-secondary">
                Your Business User request for
                <strong>{{ authService.primaryMembership()?.brandName }}</strong> has been
                received. Once your Brand Admin approves your account and assigns your
                operational roles, you can launch RevLog Tracker.
              </p>
            }

            @case ('MEMBERSHIP_REJECTED') {
              <span
                class="inline-flex rounded-md bg-status-danger-bg px-3 py-1 text-xs font-semibold text-status-danger"
              >
                ACCESS DECLINED
              </span>
              <h1 class="mt-4 text-2xl font-bold text-primary">
                Business User Request Declined
              </h1>
              <p class="mt-2 text-sm text-secondary">
                Your membership request for
                <strong>{{ authService.primaryMembership()?.brandName }}</strong> was not
                approved by the Brand Admin.
              </p>
            }
          }

          <div class="mt-6 flex flex-wrap items-center gap-3 border-t border-border pt-5">
            <button
              type="button"
              [disabled]="refreshing()"
              (click)="onRefreshStatus()"
              class="inline-flex min-h-touch items-center rounded-md bg-brand px-5 py-2.5 text-sm font-semibold text-brand-contrast transition hover:bg-brand-hover disabled:opacity-60"
            >
              {{ refreshing() ? 'Checking Status...' : 'Refresh Approval Status' }}
            </button>
          </div>
        </section>
      </main>
    </div>
  `,
})
export class AccountStatusComponent {
  readonly authService = inject(AuthService);
  private readonly router = inject(Router);
  readonly refreshing = signal<boolean>(false);

  async onRefreshStatus(): Promise<void> {
    this.refreshing.set(true);
    try {
      await this.authService.refreshProfile();
      if (this.authService.blockingAccountState() === null) {
        await this.router.navigateByUrl(this.authService.resolveDefaultLandingRoute());
      }
    } finally {
      this.refreshing.set(false);
    }
  }

  onSignOut(): void {
    void this.authService.signOut();
  }
}
