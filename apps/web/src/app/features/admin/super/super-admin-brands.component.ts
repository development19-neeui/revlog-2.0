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
import { SkeletonComponent } from '../../../shared/components/skeleton/skeleton.component';
import {
  resolveBrandStatusBadgeClass,
  resolveBrandStatusDotClass,
} from '../../../shared/ui/stitch-ui';

type FilterTab = 'ALL' | BrandStatus;

@Component({
  selector: 'app-super-admin-brands',
  standalone: true,
  imports: [DatePipe, FormsModule, SkeletonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="space-y-6">
      <div class="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 class="font-display text-headline-lg text-primary">Brands Governance</h1>
          <p class="mt-1 text-body-md text-secondary">
            Approve, place On Hold, or reject Brand workspaces at any time, or inspect any
            Brand in strict Read-Only mode.
          </p>
        </div>

        <button
          type="button"
          [disabled]="loading()"
          (click)="loadBrands()"
          class="rl-btn-secondary"
        >
          <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
            refresh
          </span>
          <span>Refresh List</span>
        </button>
      </div>

      <!-- Stitch 4-Card Bento Summary Strip -->
      <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          (click)="activeFilter.set('PENDING')"
          class="rl-card-hero flex flex-col items-start justify-between text-left transition duration-state hover:opacity-95"
        >
          <div class="flex w-full items-center justify-between">
            <span class="text-label-sm font-semibold uppercase tracking-wider opacity-90">
              Pending Review
            </span>
            <span class="material-symbols-outlined text-[20px] opacity-90" aria-hidden="true">
              hourglass_top
            </span>
          </div>
          <p class="mt-3 font-display text-display-lg tabular-nums">
            {{ pendingCount() }}
          </p>
          <span class="mt-1 text-body-sm opacity-85">Awaiting governance decision</span>
        </button>

        <button
          type="button"
          (click)="activeFilter.set('APPROVED')"
          class="rl-card flex flex-col items-start justify-between text-left transition duration-state hover:border-border-strong"
        >
          <div class="flex w-full items-center justify-between">
            <span class="text-label-sm font-semibold uppercase tracking-wider text-muted">
              Approved Brands
            </span>
            <span class="material-symbols-outlined text-[20px] text-status-ok" aria-hidden="true">
              verified
            </span>
          </div>
          <p class="mt-3 font-display text-headline-lg tabular-nums text-primary">
            {{ approvedCount() }}
          </p>
          <span class="mt-1 text-body-sm text-secondary">Active operational tenants</span>
        </button>

        <button
          type="button"
          (click)="activeFilter.set('ON_HOLD')"
          class="rl-card flex flex-col items-start justify-between text-left transition duration-state hover:border-border-strong"
        >
          <div class="flex w-full items-center justify-between">
            <span class="text-label-sm font-semibold uppercase tracking-wider text-muted">
              On Hold
            </span>
            <span class="material-symbols-outlined text-[20px] text-status-warn" aria-hidden="true">
              pause_circle
            </span>
          </div>
          <p class="mt-3 font-display text-headline-lg tabular-nums text-primary">
            {{ onHoldCount() }}
          </p>
          <span class="mt-1 text-body-sm text-secondary">Suspended operational access</span>
        </button>

        <button
          type="button"
          (click)="activeFilter.set('REJECTED')"
          class="rl-card flex flex-col items-start justify-between text-left transition duration-state hover:border-border-strong"
        >
          <div class="flex w-full items-center justify-between">
            <span class="text-label-sm font-semibold uppercase tracking-wider text-muted">
              Rejected
            </span>
            <span class="material-symbols-outlined text-[20px] text-status-danger" aria-hidden="true">
              cancel
            </span>
          </div>
          <p class="mt-3 font-display text-headline-lg tabular-nums text-primary">
            {{ rejectedCount() }}
          </p>
          <span class="mt-1 text-body-sm text-secondary">Declined onboarding requests</span>
        </button>
      </div>

      <!-- Filter Pills & Search Bar -->
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap gap-2">
          @for (tab of filterTabs; track tab) {
            <button
              type="button"
              (click)="activeFilter.set(tab)"
              [class]="
                activeFilter() === tab
                  ? 'rl-filter-pill rl-filter-pill-active'
                  : 'rl-filter-pill'
              "
            >
              <span>{{ tab }}</span>
              <span class="font-mono text-mono-sm opacity-80">
                {{ countForTab(tab) }}
              </span>
            </button>
          }
        </div>

        <div class="relative w-full sm:w-72">
          <span
            class="material-symbols-outlined pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[18px] text-muted"
            aria-hidden="true"
          >
            search
          </span>
          <input
            type="search"
            aria-label="Search registered brands"
            [ngModel]="searchQuery()"
            (ngModelChange)="searchQuery.set($event)"
            placeholder="Search brand, owner, or city..."
            class="min-h-touch w-full rounded-full border border-border bg-surface pl-10 pr-4 text-body-md text-primary placeholder:text-muted focus:border-accent focus:outline-none"
          />
        </div>
      </div>

      @if (errorMessage()) {
        <div
          role="alert"
          class="flex items-start gap-2.5 rounded-lg border border-status-danger bg-status-danger-bg p-3.5 text-body-md text-status-danger-fg"
        >
          <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
            error
          </span>
          <span>{{ errorMessage() }}</span>
        </div>
      }

      <div class="rl-table-wrap">
        @if (loading()) {
          <app-skeleton variant="table" [rows]="5" [columns]="5" />
        } @else {
          <table class="min-w-full divide-y divide-border">
          <thead class="bg-elevated">
            <tr>
              <th class="rl-th">Brand Workspace</th>
              <th class="rl-th">Owner & Company</th>
              <th class="rl-th">Return Warehouse Address</th>
              <th class="rl-th">Status</th>
              <th class="rl-th text-right">Governance Actions</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-border">
            @for (brand of filteredBrands(); track brand.id) {
              <tr class="transition-colors duration-state hover:bg-elevated/60">
                <td class="rl-td">
                  <div class="flex items-center gap-3">
                    @if (brand.logoUrl) {
                      <img
                        [src]="brand.logoUrl"
                        [alt]="brand.name"
                        class="h-10 w-10 shrink-0 rounded-full border border-border bg-elevated object-contain p-0.5"
                      />
                    } @else {
                      <div
                        class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-border bg-elevated font-display text-label-sm font-bold text-primary"
                      >
                        {{ brand.name.slice(0, 2).toUpperCase() }}
                      </div>
                    }
                    <div>
                      <p class="font-display text-title-md text-primary">{{ brand.name }}</p>
                      <p class="mt-0.5 text-body-sm text-muted">
                        {{ brand.location ?? 'No location' }} •
                        <span class="font-mono text-mono-sm">
                          {{ brand.createdAt | date: 'mediumDate' }}
                        </span>
                      </p>
                    </div>
                  </div>
                </td>

                <td class="rl-td">
                  <p class="font-mono text-mono-md text-primary">{{ brand.ownerEmail }}</p>
                  @if (brand.companyDetails.gstTaxId) {
                    <p class="mt-1 font-mono text-mono-sm text-muted">
                      GST: {{ brand.companyDetails.gstTaxId }}
                    </p>
                  }
                  @if (brand.companyDetails.supportPhone) {
                    <p class="font-mono text-mono-sm text-muted">
                      Tel: {{ brand.companyDetails.supportPhone }}
                    </p>
                  }
                </td>

                <td class="rl-td max-w-xs text-body-sm text-secondary">
                  {{ brand.warehouseAddress ?? '—' }}
                </td>

                <td class="rl-td">
                  <span [class]="statusBadgeClass(brand.status)">
                    <span [class]="statusDotClass(brand.status)"></span>
                    <span>{{ brand.status }}</span>
                  </span>
                  @if (brand.statusRemarks) {
                    <p class="mt-1.5 max-w-xs text-body-sm text-muted">
                      Note: {{ brand.statusRemarks }}
                    </p>
                  }
                </td>

                <td class="rl-td">
                  <div class="flex flex-wrap justify-end gap-2">
                    @if (brand.status !== 'APPROVED') {
                      <button
                        type="button"
                        (click)="openTransitionModal(brand, 'APPROVED')"
                        class="rl-btn-tonal-ok"
                      >
                        <span class="material-symbols-outlined text-[16px]" aria-hidden="true">
                          check_circle
                        </span>
                        <span>Approve</span>
                      </button>
                    }
                    @if (brand.status !== 'ON_HOLD') {
                      <button
                        type="button"
                        (click)="openTransitionModal(brand, 'ON_HOLD')"
                        class="rl-btn-tonal-warn"
                      >
                        <span class="material-symbols-outlined text-[16px]" aria-hidden="true">
                          pause_circle
                        </span>
                        <span>Put On Hold</span>
                      </button>
                    }
                    @if (brand.status !== 'REJECTED') {
                      <button
                        type="button"
                        (click)="openTransitionModal(brand, 'REJECTED')"
                        class="rl-btn-tonal-danger"
                      >
                        <span class="material-symbols-outlined text-[16px]" aria-hidden="true">
                          cancel
                        </span>
                        <span>Reject</span>
                      </button>
                    }
                    <button
                      type="button"
                      (click)="inspectBrandReadOnly(brand)"
                      class="rl-btn-secondary px-3.5 py-1.5 text-label-sm font-semibold"
                    >
                      <span class="material-symbols-outlined text-[16px]" aria-hidden="true">
                        visibility
                      </span>
                      <span>Inspect (Read-Only)</span>
                    </button>
                  </div>
                </td>
              </tr>
            } @empty {
              <tr>
                <td colspan="5" class="px-4 py-12 text-center text-body-md text-muted">
                  No brands match the selected status or search filter.
                </td>
              </tr>
            }
          </tbody>
        </table>
        }
      </div>

      @if (pendingAction(); as action) {
        <div
          role="dialog"
          aria-modal="true"
          class="fixed inset-0 z-50 flex items-center justify-center bg-app/80 p-4 backdrop-blur-sm"
        >
          <div class="rl-card w-full max-w-md shadow-modal sm:p-7">
            <h2 class="font-display text-headline-md text-primary">
              Set {{ action.brand.name }} to {{ action.targetStatus }}
            </h2>
            <p class="mt-2 text-body-md text-secondary">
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
              <label for="statusRemarks" class="rl-label">
                Governance Remarks (Optional)
              </label>
              <textarea
                id="statusRemarks"
                rows="3"
                [(ngModel)]="remarksDraft"
                placeholder="Reason or audit note..."
                class="rl-input mt-1.5"
              ></textarea>
            </div>

            <div class="mt-6 flex justify-end gap-2.5">
              <button
                type="button"
                (click)="cancelTransition()"
                class="rl-btn-secondary"
              >
                Cancel
              </button>
              <button
                type="button"
                [disabled]="saving()"
                (click)="confirmTransition()"
                class="rl-btn-primary"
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
  readonly searchQuery = signal<string>('');
  readonly brands = signal<BrandGovernanceRecord[]>([]);
  readonly loading = signal<boolean>(false);
  readonly saving = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly pendingAction = signal<{
    brand: BrandGovernanceRecord;
    targetStatus: 'APPROVED' | 'ON_HOLD' | 'REJECTED';
  } | null>(null);

  remarksDraft = '';

  readonly pendingCount = computed<number>(
    () => this.brands().filter((b) => b.status === 'PENDING').length,
  );
  readonly approvedCount = computed<number>(
    () => this.brands().filter((b) => b.status === 'APPROVED').length,
  );
  readonly onHoldCount = computed<number>(
    () => this.brands().filter((b) => b.status === 'ON_HOLD').length,
  );
  readonly rejectedCount = computed<number>(
    () => this.brands().filter((b) => b.status === 'REJECTED').length,
  );

  readonly filteredBrands = computed<BrandGovernanceRecord[]>(() => {
    const filter = this.activeFilter();
    const query = this.searchQuery().trim().toLowerCase();
    return this.brands().filter((b) => {
      if (filter !== 'ALL' && b.status !== filter) {
        return false;
      }
      if (!query) {
        return true;
      }
      return (
        b.name.toLowerCase().includes(query) ||
        b.ownerEmail.toLowerCase().includes(query) ||
        (b.location ?? '').toLowerCase().includes(query)
      );
    });
  });

  ngOnInit(): void {
    void this.loadBrands();
  }

  countForTab(tab: FilterTab): number {
    if (tab === 'ALL') {
      return this.brands().length;
    }
    return this.brands().filter((b) => b.status === tab).length;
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
    return resolveBrandStatusBadgeClass(status);
  }

  statusDotClass(status: BrandStatus): string {
    return resolveBrandStatusDotClass(status);
  }
}
