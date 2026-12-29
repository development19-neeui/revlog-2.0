import {
  ChangeDetectionStrategy,
  Component,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { Router } from '@angular/router';
import type { BrandGovernanceRecord } from '@revlog/shared-types';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { SuperAdminApiService } from '../../../core/services/super-admin-api.service';

@Component({
  selector: 'app-brand-switcher',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (authService.isSuperAdmin()) {
      <div class="flex items-center gap-2">
        <label
          for="super-admin-brand-switcher"
          class="hidden text-xs font-semibold uppercase tracking-wide text-muted lg:inline"
        >
          Inspect Brand:
        </label>
        <select
          id="super-admin-brand-switcher"
          aria-label="Super Admin Read-Only Brand Switcher"
          [value]="authService.selectedBrandOverrideId() ?? ''"
          (change)="onSelectBrand($event)"
          class="min-h-touch rounded-md border border-border bg-elevated px-3 py-2 text-sm font-medium text-primary focus:border-brand focus:outline-none"
        >
          <option value="">Global Governance (All Brands)</option>
          @for (brand of brands(); track brand.id) {
            <option [value]="brand.id">
              {{ brand.name }} ({{ brand.status }}) — Read-Only
            </option>
          }
        </select>
      </div>
    }
  `,
})
export class BrandSwitcherComponent implements OnInit {
  readonly authService = inject(AuthService);
  private readonly superAdminApi = inject(SuperAdminApiService);
  private readonly router = inject(Router);

  readonly brands = signal<BrandGovernanceRecord[]>([]);

  ngOnInit(): void {
    if (this.authService.isSuperAdmin()) {
      void this.loadBrands();
    }
  }

  async onSelectBrand(event: Event): Promise<void> {
    const selectEl = event.target as HTMLSelectElement;
    const brandId = selectEl.value.trim();

    if (!brandId) {
      await this.authService.setSuperAdminBrandView(null);
      await this.router.navigateByUrl('/admin/super');
      return;
    }

    const chosen = this.brands().find((b) => b.id === brandId);
    await this.authService.setSuperAdminBrandView({
      id: brandId,
      name: chosen?.name ?? 'Selected Brand',
      status: chosen?.status,
    });

    const currentUrl = this.router.url;
    if (currentUrl.startsWith('/admin/super')) {
      await this.router.navigateByUrl('/admin/users');
    }
  }

  private async loadBrands(): Promise<void> {
    try {
      const list = await firstValueFrom(this.superAdminApi.listBrands());
      this.brands.set(list);
    } catch {
      // Non-blocking header dropdown fetch
    }
  }
}
