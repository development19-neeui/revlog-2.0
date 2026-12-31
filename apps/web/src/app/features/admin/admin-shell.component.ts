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
          class="border-b border-border bg-status-warn-bg px-4 py-2 text-label-sm font-semibold text-status-warn-fg"
        >
          <div class="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2">
            <span class="inline-flex items-center gap-2">
              <span class="material-symbols-outlined text-[18px] text-status-warn" aria-hidden="true">
                visibility
              </span>
              <span>
                Viewing {{ authService.inspectedBrandName() }} — Read-Only Mode (All
                create, edit, and delete actions are disabled)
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
        <div class="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-3.5">
            <div
              class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent text-accent-contrast"
            >
              <span class="material-symbols-outlined text-[20px]" aria-hidden="true">
                package_2
              </span>
            </div>
            <div>
              <div class="flex flex-wrap items-center gap-2">
                <span class="font-display text-title-md font-bold tracking-tight text-primary">
                  RevLog 2.0
                </span>
                @if (authService.isSuperAdmin()) {
                  <span class="rl-badge-info">
                    <span class="h-1.5 w-1.5 rounded-full bg-status-info"></span>
                    <span>SUPER ADMIN</span>
                  </span>
                } @else if (authService.primaryMembership(); as mem) {
                  <span class="rl-badge-neutral">
                    {{ mem.brandName }}
                  </span>
                }
              </div>
              <p class="font-mono text-mono-sm text-muted">
                Admin Console • {{ authService.displayName() }}
              </p>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <app-brand-switcher />

            @if (!authService.isSuperAdmin() || authService.isReadOnlyBrandView()) {
              <a
                routerLink="/tracker"
                role="button"
                class="rl-btn-secondary px-4 text-label-sm font-semibold"
              >
                <span class="material-symbols-outlined text-[18px] text-accent" aria-hidden="true">
                  tablet_mac
                </span>
                <span>Tracker PWA</span>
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
          </div>
        </div>

        <nav
          aria-label="Admin Console Navigation"
          class="mx-auto mt-3 flex max-w-[1440px] items-center gap-1.5 overflow-x-auto border-t border-border pt-3"
        >
          @if (authService.isSuperAdmin()) {
            <a
              routerLink="/admin/super"
              [routerLinkActiveOptions]="{ exact: true }"
              routerLinkActive="rl-nav-pill-active"
              class="rl-nav-pill"
            >
              <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                corporate_fare
              </span>
              <span>Brands Governance</span>
            </a>
            <a
              routerLink="/admin/super/allowlist"
              routerLinkActive="rl-nav-pill-active"
              class="rl-nav-pill"
            >
              <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                admin_panel_settings
              </span>
              <span>Super Admin Allowlist</span>
            </a>
          }

          @if (!authService.isSuperAdmin() || authService.isReadOnlyBrandView()) {
            <a
              routerLink="/admin/users"
              routerLinkActive="rl-nav-pill-active"
              class="rl-nav-pill"
            >
              <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                group
              </span>
              <span>Users & Roles</span>
            </a>
            <a
              routerLink="/admin/metadata"
              routerLinkActive="rl-nav-pill-active"
              class="rl-nav-pill"
            >
              <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                account_tree
              </span>
              <span>Metadata</span>
            </a>
            <a
              routerLink="/admin/products"
              routerLinkActive="rl-nav-pill-active"
              class="rl-nav-pill"
            >
              <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                inventory_2
              </span>
              <span>Products</span>
            </a>
            <a
              routerLink="/admin/dealers"
              routerLinkActive="rl-nav-pill-active"
              class="rl-nav-pill"
            >
              <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                storefront
              </span>
              <span>Dealers</span>
            </a>
            <a
              routerLink="/admin/transporters"
              routerLinkActive="rl-nav-pill-active"
              class="rl-nav-pill"
            >
              <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                local_shipping
              </span>
              <span>Transporters</span>
            </a>
            <a
              routerLink="/admin/doa"
              routerLinkActive="rl-nav-pill-active"
              class="rl-nav-pill"
            >
              <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                rule
              </span>
              <span>DOA Matrix</span>
            </a>
            <a
              routerLink="/admin/settings/tat"
              routerLinkActive="rl-nav-pill-active"
              class="rl-nav-pill"
            >
              <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                timer
              </span>
              <span>Stage TAT</span>
            </a>
            <a
              routerLink="/admin/overview"
              routerLinkActive="rl-nav-pill-active"
              class="rl-nav-pill"
            >
              <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                space_dashboard
              </span>
              <span>Overview</span>
            </a>
          }
        </nav>
      </header>

      <main class="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 sm:py-8">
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
