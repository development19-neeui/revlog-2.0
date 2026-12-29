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
          class="border-b border-status-danger bg-status-danger-bg px-4 py-3 text-center text-body-md font-semibold text-status-danger-fg"
        >
          <span class="inline-flex items-center gap-2">
            <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
              pause_circle
            </span>
            <span>
              Account On Hold — Operational access for
              {{ authService.primaryMembership()?.brandName }} has been suspended by Super
              Admin.
            </span>
          </span>
        </div>
      }

      <header class="border-b border-border bg-surface/95 px-4 py-3 backdrop-blur sm:px-6">
        <div class="mx-auto flex max-w-3xl items-center justify-between gap-3">
          <div class="flex items-center gap-3">
            <div
              class="flex h-10 w-10 items-center justify-center rounded-full bg-accent text-accent-contrast"
            >
              <span class="material-symbols-outlined text-[20px]" aria-hidden="true">
                package_2
              </span>
            </div>
            <div>
              <p class="font-display text-title-md font-bold text-primary">RevLog 2.0</p>
              <p class="font-mono text-mono-sm text-muted">{{ authService.me()?.email }}</p>
            </div>
          </div>

          <div class="flex items-center gap-2">
            <app-theme-toggle />
            <button
              type="button"
              (click)="onSignOut()"
              class="rl-btn-secondary px-4 text-label-sm font-semibold"
            >
              <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                logout
              </span>
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      <main class="flex flex-1 items-center justify-center px-4 py-12">
        <section class="rl-card w-full max-w-xl sm:p-8">
          @switch (authService.blockingAccountState()) {
            @case ('BRAND_PENDING') {
              <div class="flex items-center gap-3">
                <span
                  class="flex h-11 w-11 items-center justify-center rounded-full bg-status-warn-bg text-status-warn"
                >
                  <span class="material-symbols-outlined text-[22px]" aria-hidden="true">
                    hourglass_top
                  </span>
                </span>
                <span class="rl-badge-warn">
                  <span class="h-1.5 w-1.5 rounded-full bg-status-warn"></span>
                  <span>Pending Super Admin Review</span>
                </span>
              </div>
              <h1 class="mt-4 font-display text-headline-lg text-primary">
                Awaiting Super Admin Approval
              </h1>
              <p class="mt-2 text-body-md text-secondary">
                Your Brand registration for
                <strong class="text-primary">{{
                  authService.primaryMembership()?.brandName
                }}</strong>
                has been submitted. Full Brand Admin access to the Admin Console and
                Tracker unlocks as soon as a Super Admin approves your workspace.
              </p>
            }

            @case ('BRAND_ON_HOLD') {
              <div class="flex items-center gap-3">
                <span
                  class="flex h-11 w-11 items-center justify-center rounded-full bg-status-danger-bg text-status-danger"
                >
                  <span class="material-symbols-outlined text-[22px]" aria-hidden="true">
                    pause_circle
                  </span>
                </span>
                <span class="rl-badge-danger">
                  <span class="h-1.5 w-1.5 rounded-full bg-status-danger"></span>
                  <span>Account On Hold</span>
                </span>
              </div>
              <h1 class="mt-4 font-display text-headline-lg text-primary">
                Brand Workspace Placed On Hold
              </h1>
              <p class="mt-2 text-body-md text-secondary">
                Access to
                <strong class="text-primary">{{
                  authService.primaryMembership()?.brandName
                }}</strong>
                is currently paused. All Admin Console and Tracker routes remain locked
                until Super Admin restores approval.
              </p>
              @if (authService.primaryMembership()?.brandStatusRemarks; as remarks) {
                <div class="rl-subpanel mt-5">
                  <span class="text-label-sm font-semibold uppercase tracking-wider text-muted">
                    Super Admin Remarks
                  </span>
                  <p class="mt-1.5 text-body-md text-primary">{{ remarks }}</p>
                </div>
              }
            }

            @case ('BRAND_REJECTED') {
              <div class="flex items-center gap-3">
                <span
                  class="flex h-11 w-11 items-center justify-center rounded-full bg-status-danger-bg text-status-danger"
                >
                  <span class="material-symbols-outlined text-[22px]" aria-hidden="true">
                    cancel
                  </span>
                </span>
                <span class="rl-badge-danger">
                  <span class="h-1.5 w-1.5 rounded-full bg-status-danger"></span>
                  <span>Brand Rejected</span>
                </span>
              </div>
              <h1 class="mt-4 font-display text-headline-lg text-primary">
                Brand Registration Declined
              </h1>
              <p class="mt-2 text-body-md text-secondary">
                The Brand onboarding request for
                <strong class="text-primary">{{
                  authService.primaryMembership()?.brandName
                }}</strong>
                was declined by Super Admin. Please contact platform governance for
                assistance.
              </p>
              @if (authService.primaryMembership()?.brandStatusRemarks; as remarks) {
                <div class="rl-subpanel mt-5">
                  <span class="text-label-sm font-semibold uppercase tracking-wider text-muted">
                    Remarks
                  </span>
                  <p class="mt-1.5 text-body-md text-primary">{{ remarks }}</p>
                </div>
              }
            }

            @case ('MEMBERSHIP_PENDING') {
              <div class="flex items-center gap-3">
                <span
                  class="flex h-11 w-11 items-center justify-center rounded-full bg-status-info-bg text-status-info"
                >
                  <span class="material-symbols-outlined text-[22px]" aria-hidden="true">
                    manage_accounts
                  </span>
                </span>
                <span class="rl-badge-info">
                  <span class="h-1.5 w-1.5 rounded-full bg-status-info"></span>
                  <span>Pending Brand Admin Approval</span>
                </span>
              </div>
              <h1 class="mt-4 font-display text-headline-lg text-primary">
                Awaiting Brand Admin Approval
              </h1>
              <p class="mt-2 text-body-md text-secondary">
                Your Business User request for
                <strong class="text-primary">{{
                  authService.primaryMembership()?.brandName
                }}</strong>
                has been received. Once your Brand Admin approves your account and assigns
                your operational roles, you can launch RevLog Tracker.
              </p>
            }

            @case ('MEMBERSHIP_REJECTED') {
              <div class="flex items-center gap-3">
                <span
                  class="flex h-11 w-11 items-center justify-center rounded-full bg-status-danger-bg text-status-danger"
                >
                  <span class="material-symbols-outlined text-[22px]" aria-hidden="true">
                    block
                  </span>
                </span>
                <span class="rl-badge-danger">
                  <span class="h-1.5 w-1.5 rounded-full bg-status-danger"></span>
                  <span>Access Declined</span>
                </span>
              </div>
              <h1 class="mt-4 font-display text-headline-lg text-primary">
                Business User Request Declined
              </h1>
              <p class="mt-2 text-body-md text-secondary">
                Your membership request for
                <strong class="text-primary">{{
                  authService.primaryMembership()?.brandName
                }}</strong>
                was not approved by the Brand Admin.
              </p>
            }
          }

          <div class="mt-6 flex flex-wrap items-center gap-3 border-t border-border pt-5">
            <button
              type="button"
              [disabled]="refreshing()"
              (click)="onRefreshStatus()"
              class="rl-btn-primary"
            >
              <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                refresh
              </span>
              <span>
                {{ refreshing() ? 'Checking Status...' : 'Refresh Approval Status' }}
              </span>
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
