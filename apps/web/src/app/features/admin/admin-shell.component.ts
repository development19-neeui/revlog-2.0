import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { BrandSwitcherComponent } from '../../shared/components/brand-switcher/brand-switcher.component';
import { ThemeToggleComponent } from '../../shared/components/theme-toggle/theme-toggle.component';

@Component({
  selector: 'app-admin-shell',
  standalone: true,
  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    ThemeToggleComponent,
    BrandSwitcherComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="flex min-h-screen flex-col bg-app text-primary">
      @if (authService.isReadOnlyBrandView()) {
        <div
          role="status"
          class="border-b border-border bg-status-warn-bg px-4 py-2 text-xs font-semibold text-status-warn"
        >
          <div class="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
            <span>
              Viewing {{ authService.inspectedBrandName() }} — Read-Only Mode (All
              create, edit, and delete actions are disabled)
            </span>
            <button
              type="button"
              (click)="exitReadOnlyMode()"
              class="inline-flex min-h-touch items-center rounded-md border border-border bg-surface px-3 py-1 text-xs font-semibold text-primary hover:bg-elevated"
            >
              Exit Read-Only View
            </button>
          </div>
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
                } @else if (authService.primaryMembership(); as mem) {
                  <span
                    class="rounded-md bg-elevated px-2 py-0.5 text-xs font-semibold text-secondary"
                  >
                    {{ mem.brandName }}
                  </span>
                }
              </div>
              <p class="text-xs text-muted">{{ authService.displayName() }}</p>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2.5">
            <app-brand-switcher />

            @if (!authService.isSuperAdmin() || authService.isReadOnlyBrandView()) {
              <a
                routerLink="/tracker"
                role="button"
                class="inline-flex min-h-touch items-center rounded-md border border-border bg-elevated px-3.5 py-2 text-sm font-medium text-primary transition hover:border-brand"
              >
                Open Tracker PWA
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
          </div>
        </div>

        <nav class="mx-auto mt-3 flex max-w-7xl flex-wrap gap-2 border-t border-border pt-3">
          @if (authService.isSuperAdmin()) {
            <a
              routerLink="/admin/super"
              [routerLinkActiveOptions]="{ exact: true }"
              routerLinkActive="bg-brand text-brand-contrast"
              class="inline-flex min-h-touch items-center rounded-md px-3.5 py-2 text-sm font-medium text-secondary transition hover:bg-elevated hover:text-primary"
            >
              Brands Governance
            </a>
            <a
              routerLink="/admin/super/allowlist"
              routerLinkActive="bg-brand text-brand-contrast"
              class="inline-flex min-h-touch items-center rounded-md px-3.5 py-2 text-sm font-medium text-secondary transition hover:bg-elevated hover:text-primary"
            >
              Super Admin Allowlist
            </a>
          }

          @if (!authService.isSuperAdmin() || authService.isReadOnlyBrandView()) {
            <a
              routerLink="/admin/users"
              routerLinkActive="bg-brand text-brand-contrast"
              class="inline-flex min-h-touch items-center rounded-md px-3.5 py-2 text-sm font-medium text-secondary transition hover:bg-elevated hover:text-primary"
            >
              Business Users & Roles
            </a>
            <a
              routerLink="/admin/overview"
              routerLinkActive="bg-brand text-brand-contrast"
              class="inline-flex min-h-touch items-center rounded-md px-3.5 py-2 text-sm font-medium text-secondary transition hover:bg-elevated hover:text-primary"
            >
              Workspace Summary
            </a>
          }
        </nav>
      </header>

      <main class="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
        <router-outlet />
      </main>
    </div>
  `,
})
export class AdminShellComponent {
  readonly authService = inject(AuthService);
  private readonly router = inject(Router);

  async exitReadOnlyMode(): Promise<void> {
    await this.authService.setSuperAdminBrandView(null);
    await this.router.navigateByUrl('/admin/super');
  }

  onSignOut(): void {
    void this.authService.signOut();
  }
}
