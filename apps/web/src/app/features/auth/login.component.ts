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

      <header class="border-b border-border bg-surface px-4 py-3 sm:px-6">
        <div class="mx-auto flex max-w-6xl items-center justify-between">
          <div class="flex items-center gap-3">
            <div
              class="flex h-10 w-10 items-center justify-center rounded-md bg-brand font-bold text-brand-contrast"
            >
              RL
            </div>
            <div>
              <p class="text-base font-bold tracking-tight text-primary">RevLog 2.0</p>
              <p class="text-xs text-muted">Enterprise Reverse Logistics Suite</p>
            </div>
          </div>

          <app-theme-toggle />
        </div>
      </header>

      <main class="flex flex-1 items-center justify-center px-4 py-12">
        <section
          class="w-full max-w-md rounded-lg border border-border bg-surface p-6 shadow-sm sm:p-8"
        >
          <div class="mb-6">
            <span
              class="inline-flex items-center rounded-md bg-status-info-bg px-2.5 py-1 text-xs font-semibold text-status-info"
            >
              Google Workspace & Gmail SSO
            </span>
            <h1 class="mt-3 text-2xl font-bold text-primary">Sign in to RevLog</h1>
            <p class="mt-2 text-sm text-secondary">
              Unified access for Super Admins, Brand Admins, Business Users, and
              Transporters. Password and OTP sign-in are disabled by security policy.
            </p>
          </div>

          @if (localError() || authService.error()) {
            <div
              role="alert"
              class="mb-5 rounded-md border border-status-danger bg-status-danger-bg p-3 text-sm text-status-danger"
            >
              {{ localError() ?? authService.error() }}
            </div>
          }

          <button
            type="button"
            [disabled]="submitting()"
            (click)="onGoogleSignIn()"
            class="flex min-h-touch w-full items-center justify-center gap-3 rounded-md bg-brand px-4 py-3 text-sm font-semibold text-brand-contrast transition hover:bg-brand-hover disabled:opacity-60"
          >
            <span class="text-base font-bold" aria-hidden="true">G</span>
            <span>
              {{ submitting() ? 'Redirecting to Google...' : 'Continue with Google' }}
            </span>
          </button>

          <div class="mt-6 border-t border-border pt-4 text-xs text-muted">
            <p>
              Desktop Admin Console routes to <code>/admin</code> and iPad-first field
              operations launch directly into <code>/tracker</code>.
            </p>
          </div>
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
