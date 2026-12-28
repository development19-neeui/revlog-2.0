import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { IosInstallBannerComponent } from '../../shared/components/ios-install-banner/ios-install-banner.component';
import { ThemeToggleComponent } from '../../shared/components/theme-toggle/theme-toggle.component';

@Component({
  selector: 'app-tracker-shell',
  standalone: true,
  imports: [RouterOutlet, RouterLink, ThemeToggleComponent, IosInstallBannerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="flex min-h-screen flex-col bg-app text-primary">
      <app-ios-install-banner />

      @if (authService.isReadOnlyBrandView()) {
        <div
          role="status"
          class="border-b border-border bg-status-warn-bg px-4 py-2 text-center text-xs font-semibold text-status-warn"
        >
          Viewing Tracker in Super Admin Read-Only Mode — Mutations are blocked.
        </div>
      }

      <header class="border-b border-border bg-surface px-4 py-3 sm:px-6">
        <div class="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-3">
            <div
              class="flex h-11 w-11 items-center justify-center rounded-md bg-brand font-bold text-brand-contrast"
            >
              RT
            </div>
            <div>
              <p class="text-base font-bold text-primary">RevLog Tracker</p>
              <p class="text-xs text-muted">
                iPad-First Operations • {{ authService.displayName() }}
              </p>
            </div>
          </div>

          <nav class="flex flex-wrap items-center gap-2.5">
            @if (
              authService.isSuperAdmin() ||
              authService.me()?.appUser?.userType === 'BRAND_ADMIN'
            ) {
              <a
                routerLink="/admin"
                role="button"
                class="inline-flex min-h-touch items-center rounded-md border border-border bg-elevated px-3.5 py-2 text-sm font-medium text-primary transition hover:border-brand"
              >
                Admin Console
              </a>
            }
            <app-theme-toggle />
            <button
              type="button"
              (click)="onSignOut()"
              class="inline-flex min-h-touch items-center rounded-md border border-border bg-surface px-3.5 py-2 text-sm font-medium text-secondary transition hover:bg-elevated hover:text-primary"
            >
              Sign Out
            </button>
          </nav>
        </div>
      </header>

      <main class="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6">
        <router-outlet />
      </main>
    </div>
  `,
})
export class TrackerShellComponent {
  readonly authService = inject(AuthService);

  onSignOut(): void {
    void this.authService.signOut();
  }
}
