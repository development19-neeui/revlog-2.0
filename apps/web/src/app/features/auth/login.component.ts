import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { IosInstallBannerComponent } from '../../shared/components/ios-install-banner/ios-install-banner.component';
import { ThemeToggleComponent } from '../../shared/components/theme-toggle/theme-toggle.component';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [ThemeToggleComponent, IosInstallBannerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="flex min-h-screen flex-col bg-app text-primary">
      <app-ios-install-banner />

      <header class="border-b border-border bg-surface/95 px-4 py-3 backdrop-blur sm:px-6">
        <div class="mx-auto flex max-w-6xl items-center justify-between">
          <div class="flex items-center gap-3">
            <div
              class="flex h-10 w-10 items-center justify-center rounded-full bg-accent text-accent-contrast"
            >
              <span class="material-symbols-outlined text-[20px]" aria-hidden="true">
                package_2
              </span>
            </div>
            <div>
              <p class="font-display text-title-md font-bold tracking-tight text-primary">
                RevLog 2.0
              </p>
              <p class="text-body-sm text-muted">Precision Reverse Logistics</p>
            </div>
          </div>

          <app-theme-toggle />
        </div>
      </header>

      <main class="flex flex-1 items-center justify-center px-4 py-10 sm:py-16">
        <section class="rl-card w-full max-w-md sm:p-8">
          <div class="mb-6">
            <span class="rl-badge-info">
              <span class="material-symbols-outlined text-[16px]" aria-hidden="true">
                verified_user
              </span>
              <span>Google SSO Only</span>
            </span>

            <h1 class="mt-4 font-display text-headline-lg text-primary">
              Sign in to RevLog
            </h1>
            <p class="mt-2 text-body-md text-secondary">
              Unified workspace authentication for Super Admins, Brand Admins, Business
              Users, and Multi-Brand Transporters.
            </p>
          </div>

          @if (localError() || authService.error()) {
            <div
              role="alert"
              class="mb-5 flex items-start gap-2.5 rounded-lg border border-status-danger bg-status-danger-bg p-3.5 text-body-md text-status-danger-fg"
            >
              <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                error
              </span>
              <span>{{ localError() ?? authService.error() }}</span>
            </div>
          }

          <button
            type="button"
            [disabled]="submitting()"
            (click)="onGoogleSignIn()"
            class="rl-btn-primary w-full py-3"
          >
            <span
              class="inline-flex h-6 w-6 items-center justify-center rounded-full bg-surface font-display text-label-sm font-bold text-primary"
              aria-hidden="true"
            >
              G
            </span>
            <span>
              {{ submitting() ? 'Redirecting to Google...' : 'Continue with Google' }}
            </span>
          </button>

          <div class="mt-6 grid grid-cols-2 gap-3 border-t border-border pt-5">
            <div class="rl-subpanel p-3">
              <div class="flex items-center gap-1.5 text-label-sm font-semibold text-primary">
                <span class="material-symbols-outlined text-[16px] text-accent" aria-hidden="true">
                  desktop_windows
                </span>
                <span>Admin Console</span>
              </div>
              <p class="mt-1 font-mono text-mono-sm text-muted">/admin</p>
            </div>
            <div class="rl-subpanel p-3">
              <div class="flex items-center gap-1.5 text-label-sm font-semibold text-primary">
                <span class="material-symbols-outlined text-[16px] text-accent" aria-hidden="true">
                  tablet_mac
                </span>
                <span>iPad Tracker PWA</span>
              </div>
              <p class="mt-1 font-mono text-mono-sm text-muted">/tracker</p>
            </div>
          </div>

          <p class="mt-4 text-center text-body-sm text-muted">
            Password and OTP sign-in are disabled by enterprise security policy.
          </p>
        </section>
      </main>
    </div>
  `,
})
export class LoginComponent {
  readonly authService = inject(AuthService);
  private readonly router = inject(Router);

  readonly submitting = signal<boolean>(false);
  readonly localError = signal<string | null>(null);

  constructor() {
    void this.redirectIfAlreadySignedIn();
  }

  async onGoogleSignIn(): Promise<void> {
    this.submitting.set(true);
    this.localError.set(null);

    try {
      await this.authService.signInWithGoogle();
    } catch (err) {
      this.localError.set(
        err instanceof Error ? err.message : 'Google Sign-In could not be started',
      );
      this.submitting.set(false);
    }
  }

  private async redirectIfAlreadySignedIn(): Promise<void> {
    await this.authService.initialize();
    if (this.authService.isAuthenticated()) {
      await this.router.navigateByUrl(this.authService.resolveDefaultLandingRoute());
    }
  }
}
