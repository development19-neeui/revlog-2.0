import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import type { BrandGovernanceRecord, BrandStatus } from '@revlog/shared-types';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { SuperAdminApiService } from '../../../core/services/super-admin-api.service';

type FilterTab = 'ALL' | BrandStatus;

@Component({
  selector: 'app-super-admin-brands',
  standalone: true,
  imports: [DatePipe, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="space-y-6">
      <div class="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 class="text-2xl font-bold text-primary">Brands Governance</h1>
          <p class="mt-1 text-sm text-secondary">
            Approve, reject, or place Brands On Hold at any time, or inspect any Brand in
            strict Read-Only mode.
          </p>
        </div>

        <button
          type="button"
          [disabled]="loading()"
          (click)="loadBrands()"
          class="inline-flex min-h-touch items-center rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-primary transition hover:bg-elevated"
        >
          {{ loading() ? 'Refreshing...' : 'Refresh List' }}
        </button>
      </div>

      <div class="flex flex-wrap gap-2">
        @for (tab of filterTabs; track tab) {
          <button
            type="button"
            (click)="activeFilter.set(tab)"
            [class]="
              activeFilter() === tab
                ? 'inline-flex min-h-touch items-center rounded-md bg-brand px-4 py-2 text-xs font-semibold text-brand-contrast'
                : 'inline-flex min-h-touch items-center rounded-md border border-border bg-surface px-4 py-2 text-xs font-semibold text-secondary hover:bg-elevated hover:text-primary'
            "
          >
            {{ tab }}
          </button>
        }
      </div>

      @if (errorMessage()) {
        <div
          role="alert"
          class="rounded-md border border-status-danger bg-status-danger-bg p-3.5 text-sm text-status-danger"
        >
          {{ errorMessage() }}
        </div>
      }

      <div class="overflow-x-auto rounded-lg border border-border bg-surface">
        <table class="min-w-full divide-y divide-border text-left text-sm">
          <thead class="bg-elevated text-xs font-semibold uppercase tracking-wide text-muted">
            <tr>
              <th class="px-4 py-3.5">Brand</th>
              <th class="px-4 py-3.5">Owner & Company</th>
              <th class="px-4 py-3.5">Warehouse Address</th>
              <th class="px-4 py-3.5">Status</th>
              <th class="px-4 py-3.5 text-right">Governance Actions</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-border">
            @for (brand of filteredBrands(); track brand.id) {
              <tr class="align-top">
                <td class="px-4 py-4">
                  <div class="flex items-center gap-3">
                    @if (brand.logoUrl) {
                      <img
                        [src]="brand.logoUrl"
                        [alt]="brand.name"
                        class="h-10 w-10 rounded-md border border-border object-contain"
                      />
                    } @else {
                      <div
                        class="flex h-10 w-10 items-center justify-center rounded-md bg-elevated font-bold text-primary"
                      >
                        {{ brand.name.slice(0, 2).toUpperCase() }}
                      </div>
                    }
                    <div>
                      <p class="font-semibold text-primary">{{ brand.name }}</p>
                      <p class="text-xs text-muted">
                        {{ brand.location ?? 'No location' }} •
                        {{ brand.createdAt | date: 'mediumDate' }}
                      </p>
                    </div>
                  </div>
                </td>

                <td class="px-4 py-4">
                  <p class="font-medium text-primary">{{ brand.ownerEmail }}</p>
                  @if (brand.companyDetails.gstTaxId) {
                    <p class="mt-0.5 text-xs text-muted">
                      GST/Tax: {{ brand.companyDetails.gstTaxId }}
                    </p>
                  }
                  @if (brand.companyDetails.supportPhone) {
                    <p class="text-xs text-muted">
                      Tel: {{ brand.companyDetails.supportPhone }}
                    </p>
                  }
                </td>

                <td class="max-w-xs px-4 py-4 text-xs text-secondary">
                  {{ brand.warehouseAddress ?? '—' }}
                </td>

                <td class="px-4 py-4">
                  <span [class]="statusBadgeClass(brand.status)">
                    {{ brand.status }}
                  </span>
                  @if (brand.statusRemarks) {
                    <p class="mt-1.5 max-w-xs text-xs text-muted">
                      Note: {{ brand.statusRemarks }}
                    </p>
                  }
                </td>

                <td class="px-4 py-4">
                  <div class="flex flex-wrap justify-end gap-2">
                    @if (brand.status !== 'APPROVED') {
                      <button
                        type="button"
                        (click)="openTransitionModal(brand, 'APPROVED')"
                        class="inline-flex min-h-touch items-center rounded-md bg-status-ok-bg px-3 py-1.5 text-xs font-semibold text-status-ok transition hover:opacity-90"
                      >
                        Approve
                      </button>
                    }
                    @if (brand.status !== 'ON_HOLD') {
                      <button
                        type="button"
                        (click)="openTransitionModal(brand, 'ON_HOLD')"
                        class="inline-flex min-h-touch items-center rounded-md bg-status-warn-bg px-3 py-1.5 text-xs font-semibold text-status-warn transition hover:opacity-90"
                      >
                        Put On Hold
                      </button>
                    }
                    @if (brand.status !== 'REJECTED') {
                      <button
                        type="button"
                        (click)="openTransitionModal(brand, 'REJECTED')"
                        class="inline-flex min-h-touch items-center rounded-md bg-status-danger-bg px-3 py-1.5 text-xs font-semibold text-status-danger transition hover:opacity-90"
                      >
                        Reject
                      </button>
                    }
                    <button
                      type="button"
                      (click)="inspectBrandReadOnly(brand)"
                      class="inline-flex min-h-touch items-center rounded-md border border-border bg-elevated px-3 py-1.5 text-xs font-semibold text-primary transition hover:border-brand"
                    >
                      Inspect (Read-Only)
                    </button>
                  </div>
                </td>
              </tr>
            } @empty {
              <tr>
                <td colspan="5" class="px-4 py-10 text-center text-sm text-muted">
                  {{
                    loading()
                      ? 'Loading brands...'
                      : 'No brands match the selected status filter.'
                  }}
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>

      @if (pendingAction(); as action) {
        <div
          role="dialog"
          aria-modal="true"
          class="fixed inset-0 z-50 flex items-center justify-center bg-app/80 p-4"
        >
          <div
            class="w-full max-w-md rounded-lg border border-border bg-surface p-6 shadow-lg"
          >
            <h2 class="text-lg font-bold text-primary">
              Set {{ action.brand.name }} to {{ action.targetStatus }}
            </h2>
            <p class="mt-1.5 text-sm text-secondary">
              @if (action.targetStatus === 'ON_HOLD') {
                Placing this brand On Hold immediately blocks its Brand Admin and Business
                Users from operational routes.
              } @else if (action.targetStatus === 'REJECTED') {
                Rejecting blocks brand operational access and displays your remarks to the
                registrant.
              } @else {
                Approving grants the Brand Admin access to configure master data, users,
                and DOA rules.
              }
            </p>

            <div class="mt-4">
              <label for="statusRemarks" class="block text-xs font-medium text-secondary">
                Governance Remarks (Optional)
              </label>
              <textarea
                id="statusRemarks"
                rows="3"
                [(ngModel)]="remarksDraft"
                placeholder="Reason or audit note..."
                class="mt-1 w-full rounded-md border border-border bg-app px-3 py-2 text-sm text-primary focus:border-brand focus:outline-none"
              ></textarea>
            </div>

            <div class="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                (click)="cancelTransition()"
                class="inline-flex min-h-touch items-center rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-secondary hover:bg-elevated"
              >
                Cancel
              </button>
              <button
                type="button"
                [disabled]="saving()"
                (click)="confirmTransition()"
                class="inline-flex min-h-touch items-center rounded-md bg-brand px-4 py-2 text-sm font-semibold text-brand-contrast hover:bg-brand-hover disabled:opacity-60"
              >
                {{ saving() ? 'Saving...' : 'Confirm ' + action.targetStatus }}
              </button>
            </div>
          </div>
        </div>
      }
    </section>
  `,
})
export class SuperAdminBrandsComponent implements OnInit {
  private readonly superAdminApi = inject(SuperAdminApiService);
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);

  readonly filterTabs: readonly FilterTab[] = [
    'ALL',
    'PENDING',
    'APPROVED',
    'ON_HOLD',
    'REJECTED',
  ];

  readonly activeFilter = signal<FilterTab>('ALL');
  readonly brands = signal<BrandGovernanceRecord[]>([]);
  readonly loading = signal<boolean>(false);
  readonly saving = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly pendingAction = signal<{
    brand: BrandGovernanceRecord;
    targetStatus: 'APPROVED' | 'ON_HOLD' | 'REJECTED';
  } | null>(null);

  remarksDraft = '';

  readonly filteredBrands = computed<BrandGovernanceRecord[]>(() => {
    const filter = this.activeFilter();
    const all = this.brands();
    if (filter === 'ALL') {
      return all;
    }
    return all.filter((b) => b.status === filter);
  });

  ngOnInit(): void {
    void this.loadBrands();
  }

  async loadBrands(): Promise<void> {
    this.loading.set(true);
    this.errorMessage.set(null);
    try {
      const list = await firstValueFrom(this.superAdminApi.listBrands());
      this.brands.set(list);
    } catch (err) {
      this.errorMessage.set(
        err instanceof Error ? err.message : 'Failed to load registered brands',
      );
    } finally {
      this.loading.set(false);
    }
  }

  openTransitionModal(
    brand: BrandGovernanceRecord,
    targetStatus: 'APPROVED' | 'ON_HOLD' | 'REJECTED',
  ): void {
    this.remarksDraft = brand.statusRemarks ?? '';
    this.pendingAction.set({ brand, targetStatus });
  }

  cancelTransition(): void {
    this.pendingAction.set(null);
    this.remarksDraft = '';
  }

  async confirmTransition(): Promise<void> {
    const current = this.pendingAction();
    if (!current) {
      return;
    }

    this.saving.set(true);
    this.errorMessage.set(null);
    try {
      const updated = await firstValueFrom(
        this.superAdminApi.updateBrandStatus(current.brand.id, {
          status: current.targetStatus,
          remarks: this.remarksDraft || undefined,
        }),
      );
      this.brands.update((items) =>
        items.map((b) => (b.id === updated.id ? updated : b)),
      );
      this.pendingAction.set(null);
      this.remarksDraft = '';
    } catch (err) {
      this.errorMessage.set(
        err instanceof Error ? err.message : 'Failed to update brand status',
      );
    } finally {
      this.saving.set(false);
    }
  }

  async inspectBrandReadOnly(brand: BrandGovernanceRecord): Promise<void> {
    await this.authService.setSuperAdminBrandView({
      id: brand.id,
      name: brand.name,
      status: brand.status,
    });
    await this.router.navigateByUrl('/admin/users');
  }

  statusBadgeClass(status: BrandStatus): string {
    switch (status) {
      case 'APPROVED':
        return 'inline-flex rounded-md bg-status-ok-bg px-2.5 py-1 text-xs font-semibold text-status-ok';
      case 'ON_HOLD':
        return 'inline-flex rounded-md bg-status-warn-bg px-2.5 py-1 text-xs font-semibold text-status-warn';
      case 'REJECTED':
        return 'inline-flex rounded-md bg-status-danger-bg px-2.5 py-1 text-xs font-semibold text-status-danger';
      case 'PENDING':
        return 'inline-flex rounded-md bg-status-info-bg px-2.5 py-1 text-xs font-semibold text-status-info';
    }
  }
}
