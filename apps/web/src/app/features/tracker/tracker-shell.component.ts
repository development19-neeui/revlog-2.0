import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import {
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { BrandSwitcherComponent } from '../../shared/components/brand-switcher/brand-switcher.component';
import { IosInstallBannerComponent } from '../../shared/components/ios-install-banner/ios-install-banner.component';
import { ThemeToggleComponent } from '../../shared/components/theme-toggle/theme-toggle.component';

@Component({
  selector: 'app-tracker-shell',
  standalone: true,
  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    ThemeToggleComponent,
    IosInstallBannerComponent,
    BrandSwitcherComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="flex min-h-screen flex-col bg-app text-primary">
      <app-ios-install-banner />

      @if (authService.isReadOnlyBrandView()) {
        <div
          role="status"
          class="border-b border-border bg-status-warn-bg px-4 py-2 text-label-sm font-semibold text-status-warn-fg"
        >
          <div class="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
            <span class="inline-flex items-center gap-2">
              <span class="material-symbols-outlined text-[18px] text-status-warn" aria-hidden="true">
                visibility
              </span>
              <span>
                Viewing {{ authService.inspectedBrandName() }} — Read-Only Mode (All
                mutations are blocked)
              </span>
            </span>
            <button
              type="button"
              (click)="exitReadOnlyMode()"
              class="rl-btn-secondary px-3.5 py-1 text-label-sm font-semibold"
            >
              Exit Read-Only View
            </button>
          </div>
        </div>
      }

      <header class="sticky top-0 z-30 border-b border-border bg-surface/95 px-4 py-3 backdrop-blur sm:px-6">
        <div class="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-3.5">
            <div
              class="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent text-accent-contrast"
            >
              <span class="material-symbols-outlined text-[22px]" aria-hidden="true">
                package_2
              </span>
            </div>
            <div>
              <div class="flex flex-wrap items-center gap-2">
                <p class="font-display text-title-md font-bold tracking-tight text-primary">
                  RevLog Tracker
                </p>
                @if (authService.primaryMembership(); as mem) {
                  <span class="rl-badge-neutral">{{ mem.brandName }}</span>
                }
              </div>
              <p class="font-mono text-mono-sm text-muted">
                iPad-First Operations • {{ authService.displayName() }}
              </p>
            </div>
          </div>

          <nav aria-label="Tracker Actions" class="flex flex-wrap items-center gap-2">
            @if (authService.me()?.appUser?.userType !== 'TRANSPORTER') {
              <a
                routerLink="/tracker"
                routerLinkActive="rl-nav-pill-active"
                [routerLinkActiveOptions]="{ exact: true }"
                class="rl-nav-pill text-label-sm font-semibold"
              >
                <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                  space_dashboard
                </span>
                <span>Workspace</span>
              </a>
              <a
                routerLink="/tracker/create"
                routerLinkActive="rl-nav-pill-active"
                class="rl-nav-pill text-label-sm font-semibold"
              >
                <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                  add_box
                </span>
                <span>Create Return</span>
              </a>
            }

            <app-brand-switcher />

            @if (
              authService.isSuperAdmin() ||
              authService.isBrandAdmin()
            ) {
              <a
                routerLink="/admin"
                role="button"
                class="rl-btn-secondary px-4 text-label-sm font-semibold"
              >
                <span class="material-symbols-outlined text-[18px] text-accent" aria-hidden="true">
                  desktop_windows
                </span>
                <span>Admin Console</span>
              </a>
            }
            <app-theme-toggle />
            <button
              type="button"
              (click)="onSignOut()"
              class="rl-btn-secondary px-3.5 text-label-sm font-semibold"
            >
              <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                logout
              </span>
              <span class="hidden sm:inline">Sign Out</span>
            </button>
          </nav>
        </div>
      </header>

      <main class="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <router-outlet />
      </main>
    </div>
  `,
})
export class TrackerShellComponent {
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
