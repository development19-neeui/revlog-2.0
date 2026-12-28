import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { ThemeToggleComponent } from '../../shared/components/theme-toggle/theme-toggle.component';

@Component({
  selector: 'app-admin-shell',
  standalone: true,
  imports: [RouterOutlet, RouterLink, ThemeToggleComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="flex min-h-screen flex-col bg-app text-primary">
      @if (authService.isReadOnlyBrandView()) {
        <div
          role="status"
          class="border-b border-border bg-status-warn-bg px-4 py-2 text-center text-xs font-semibold text-status-warn"
        >
          Super Admin Read-Only Brand Inspection Mode — All write actions are disabled.
        </div>
      }

      <header class="border-b border-border bg-surface px-4 py-3 sm:px-6">
        <div class="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-4">
            <div
              class="flex h-10 w-10 items-center justify-center rounded-md bg-brand font-bold text-brand-contrast"
            >
              RL
            </div>
            <div>
              <div class="flex items-center gap-2">
                <span class="text-base font-bold text-primary">RevLog Admin Console</span>
                @if (authService.isSuperAdmin()) {
                  <span
                    class="rounded-md bg-status-info-bg px-2 py-0.5 text-xs font-semibold text-status-info"
                  >
                    SUPER ADMIN
                  </span>
                }
              </div>
              <p class="text-xs text-muted">{{ authService.displayName() }}</p>
            </div>
          </div>

          <nav class="flex flex-wrap items-center gap-2.5">
            <a
              routerLink="/tracker"
              role="button"
              class="inline-flex min-h-touch items-center rounded-md border border-border bg-elevated px-3.5 py-2 text-sm font-medium text-primary transition hover:border-brand"
            >
              Open Tracker PWA
            </a>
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

      <main class="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
        <router-outlet />
      </main>
    </div>
  `,
})
export class AdminShellComponent {
  readonly authService = inject(AuthService);

  onSignOut(): void {
    void this.authService.signOut();
  }
}
