import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import {
  FormControl,
  FormGroup,
  FormsModule,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { RouterLink } from '@angular/router';
import type {
  BulkImportResultDto,
  CustomMetadataRecord,
  DealerRecord,
  MasterStatusFilter,
  MetadataGroupSettingDto,
} from '@revlog/shared-types';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { MasterDataApiService } from '../../../core/services/master-data-api.service';
import { BulkImportModalComponent } from '../../../shared/components/bulk-import-modal/bulk-import-modal.component';
import { FilterDrawerComponent } from '../../../shared/components/filter-drawer/filter-drawer.component';
import { SkeletonComponent } from '../../../shared/components/skeleton/skeleton.component';
import { resolveGroupAlias } from '../metadata/admin-metadata.component';

@Component({
  selector: 'app-admin-dealers',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    FormsModule,
    RouterLink,
    BulkImportModalComponent,
    FilterDrawerComponent,
    SkeletonComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="space-y-6">
      <div>
        <h1 class="font-display text-headline-lg text-primary">Dealers Directory</h1>
        <p class="mt-1 text-body-md text-secondary">
          Manage authorized Dealers with optional manual or auto-generated Codes
          (<span class="font-mono">DLR-XXXX</span>), unique Email & Phone per brand,
          Active/Inactive status, and atomic Excel Bulk Upload / Dump updates.
        </p>
      </div>

      @if (errorMessage()) {
        <div
          role="alert"
          class="flex items-start gap-2.5 rounded-lg border border-status-danger bg-status-danger-bg p-3.5 text-body-md text-status-danger-fg"
        >
          <span class="material-symbols-outlined text-[18px]" aria-hidden="true">error</span>
          <span>{{ errorMessage() }}</span>
        </div>
      }

      @if (successMessage()) {
        <div
          role="status"
          class="flex items-start gap-2.5 rounded-lg border border-status-ok bg-status-ok-bg p-3.5 text-body-md text-status-ok-fg"
        >
          <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
            check_circle
          </span>
          <span>{{ successMessage() }}</span>
        </div>
      }

      <!-- Dealers Directory Card with Uniform List-Header Toolbar & Primary CTA -->
      <div class="rl-card p-0">
        <div class="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
          <div class="flex flex-wrap items-center gap-2.5">
            <div class="relative w-full sm:w-72">
              <span
                class="material-symbols-outlined pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[18px] text-muted"
                aria-hidden="true"
              >
                search
              </span>
              <input
                type="search"
                aria-label="Search dealers"
                [ngModel]="searchQuery()"
                (ngModelChange)="onSearchChange($event)"
                placeholder="Search code, name, email, or company..."
                class="min-h-touch w-full rounded-full border border-border bg-elevated pl-10 pr-4 text-body-md text-primary placeholder:text-muted focus:border-accent focus:bg-surface focus:outline-none"
              />
            </div>

            <button
              type="button"
              data-testid="open-dealers-filter-btn"
              (click)="openFilterDrawer()"
              class="rl-btn-secondary px-3.5 text-label-sm"
            >
              <span class="material-symbols-outlined text-[18px] text-accent" aria-hidden="true">
                tune
              </span>
              <span>Filter</span>
              @if (activeFilterCount() > 0) {
                <span
                  data-testid="dealers-filter-badge"
                  class="rl-badge-info font-mono text-mono-sm"
                >
                  {{ activeFilterCount() }}
                </span>
              }
            </button>

            <span class="rl-badge-neutral font-mono text-mono-sm">
              {{ dealers().length }} Dealer(s)
            </span>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              (click)="onDownloadFile('template')"
              class="rl-btn-secondary px-3.5 text-label-sm"
            >
              <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                download
              </span>
              <span>Template</span>
            </button>

            <button
              type="button"
              (click)="onDownloadFile('dump')"
              class="rl-btn-secondary px-3.5 text-label-sm"
            >
              <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                table_view
              </span>
              <span>Bulk Dump</span>
            </button>

            @if (!authService.isReadOnlyBrandView()) {
              <button
                type="button"
                (click)="bulkModalOpen.set(true)"
                class="rl-btn-secondary px-3.5 text-label-sm"
              >
                <span class="material-symbols-outlined text-[18px] text-accent" aria-hidden="true">
                  upload_file
                </span>
                <span>Bulk Upload</span>
              </button>

              <button
                type="button"
                (click)="openFormModal(null)"
                class="rl-btn-primary text-label-sm"
              >
                <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                  add
                </span>
                <span>Add Dealer</span>
              </button>
            }
          </div>
        </div>

        <div class="rl-table-wrap rounded-t-none border-0 shadow-none">
          @if (loading()) {
            <app-skeleton
              variant="table"
              [rows]="5"
              [columns]="authService.isReadOnlyBrandView() ? 6 : 7"
            />
          } @else {
            <table class="min-w-full divide-y divide-border">
              <thead class="bg-elevated">
                <tr>
                  <th class="rl-th">Code</th>
                  <th class="rl-th">Dealer & Company</th>
                  <th class="rl-th">{{ regionAlias() }}</th>
                  <th class="rl-th">Pickup Address</th>
                  <th class="rl-th">Unique Contact</th>
                  <th class="rl-th">Status</th>
                  @if (!authService.isReadOnlyBrandView()) {
                    <th class="rl-th text-right">Actions</th>
                  }
                </tr>
              </thead>
              <tbody class="divide-y divide-border">
                @for (dealer of dealers(); track dealer.id) {
                  <tr class="transition-colors duration-state hover:bg-elevated/60">
                    <td class="rl-td">
                      <span class="rl-badge-info font-mono text-mono-sm">
                        {{ dealer.code }}
                      </span>
                    </td>
                    <td class="rl-td">
                      <p class="font-display text-title-md text-primary">
                        {{ dealer.name }}
                      </p>
                      @if (dealer.companyName) {
                        <p class="mt-0.5 text-body-sm text-secondary">
                          {{ dealer.companyName }}
                        </p>
                      }
                      @if (dealer.businessType || dealer.customerType) {
                        <p class="mt-0.5 text-body-sm text-muted">
                          {{ dealer.businessType ?? '' }}
                          @if (dealer.businessType && dealer.customerType) {
                            <span> • </span>
                          }
                          {{ dealer.customerType ?? '' }}
                        </p>
                      }
                    </td>
                    <td class="rl-td">
                      <span class="rl-badge-neutral">
                        {{ dealer.regionLabel ?? '—' }}
                      </span>
                    </td>
                    <td class="rl-td max-w-xs text-body-sm text-secondary">
                      {{ dealer.address }}
                    </td>
                    <td class="rl-td font-mono text-mono-sm text-secondary">
                      <p>{{ dealer.email ?? '—' }}</p>
                      @if (dealer.phone) {
                        <p class="mt-0.5 text-muted">{{ dealer.phone }}</p>
                      }
                    </td>
                    <td class="rl-td">
                      <button
                        type="button"
                        [attr.data-testid]="'dealer-status-toggle-' + dealer.id"
                        [disabled]="authService.isReadOnlyBrandView()"
                        (click)="onToggleStatus(dealer)"
                        [class]="dealer.status ? 'rl-badge-ok' : 'rl-badge-neutral'"
                        title="Click to toggle Active / Inactive status"
                      >
                        <span
                          [class]="
                            dealer.status
                              ? 'h-1.5 w-1.5 rounded-full bg-status-ok'
                              : 'h-1.5 w-1.5 rounded-full bg-muted'
                          "
                        ></span>
                        <span>{{ dealer.status ? 'Active' : 'Inactive' }}</span>
                      </button>
                    </td>
                    @if (!authService.isReadOnlyBrandView()) {
                      <td class="rl-td">
                        <div class="flex justify-end gap-2">
                          <button
                            type="button"
                            (click)="openFormModal(dealer)"
                            class="rl-btn-secondary px-3.5 py-1.5 text-label-sm"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            (click)="onDeleteDealer(dealer)"
                            class="rl-btn-tonal-danger"
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    }
                  </tr>
                } @empty {
                  <tr>
                    <td
                      [attr.colspan]="authService.isReadOnlyBrandView() ? 6 : 7"
                      class="px-4 py-12 text-center text-body-md text-muted"
                    >
                      No dealers found.
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          }
        </div>
      </div>

      <app-filter-drawer
        [open]="filterDrawerOpen()"
        title="Filter Dealers"
        subtitle="Narrow down dealers by active region and status."
        [activeCount]="activeFilterCount()"
        (closed)="filterDrawerOpen.set(false)"
        (applied)="applyFilters()"
        (cleared)="clearFilters()"
      >
        <div>
          <label for="dlrFilterRegion" class="rl-label">{{ regionAlias() }}</label>
          @if (loadingRegions()) {
            <div class="mt-1.5"><app-skeleton variant="select" /></div>
          } @else {
            <select
              id="dlrFilterRegion"
              [ngModel]="draftRegionFilterId()"
              (ngModelChange)="draftRegionFilterId.set($event)"
              class="rl-input mt-1.5"
            >
              <option value="">All {{ regionAlias() }}</option>
              @for (r of activeRegions(); track r.id) {
                <option [value]="r.id">{{ r.metaValue }}</option>
              }
            </select>
          }
        </div>

        <div>
          <label for="dlrFilterStatus" class="rl-label">Status</label>
          <select
            id="dlrFilterStatus"
            [ngModel]="draftStatusFilter()"
            (ngModelChange)="draftStatusFilter.set($event)"
            class="rl-input mt-1.5"
          >
            <option value="ALL">All Statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
          </select>
        </div>
      </app-filter-drawer>

      <!-- Add / Edit Dealer Modal -->
      @if (formModalOpen()) {
        <div
          role="dialog"
          aria-modal="true"
          class="fixed inset-0 z-50 flex items-center justify-center bg-app/80 p-4 backdrop-blur-sm"
        >
          <form
            [formGroup]="dealerForm"
            (ngSubmit)="onSaveDealer()"
            class="rl-card max-h-[90vh] w-full max-w-2xl space-y-4 overflow-y-auto shadow-modal sm:p-7"
          >
            <h2 class="font-display text-headline-md text-primary">
              {{ editingDealer() ? 'Edit Dealer' : 'Add Dealer' }}
            </h2>

            @if (!loadingRegions() && activeRegions().length === 0) {
              <div class="rounded-lg border border-status-warn bg-status-warn-bg p-3.5 text-body-sm text-status-warn-fg">
                No active {{ regionAlias() }} configured yet.
                <a routerLink="/admin/metadata" class="ml-1 underline">
                  Add {{ regionAlias() }} in Custom Metadata first
                </a>
                before creating Dealers.
              </div>
            }

            <div class="grid gap-4 sm:grid-cols-3">
              <div>
                <label for="dlrCode" class="rl-label">
                  Code {{ editingDealer() ? '*' : '(Blank = Auto DLR-XXXX)' }}
                </label>
                <input
                  id="dlrCode"
                  type="text"
                  formControlName="code"
                  placeholder="Auto-generated if blank"
                  class="rl-input mt-1.5 font-mono"
                />
              </div>

              <div>
                <label for="dlrName" class="rl-label">Dealer Name *</label>
                <input
                  id="dlrName"
                  type="text"
                  formControlName="name"
                  placeholder="e.g., Apex Hardware"
                  class="rl-input mt-1.5"
                />
              </div>

              <div>
                <label for="dlrRegionId" class="rl-label">{{ regionAlias() }} *</label>
                @if (loadingRegions()) {
                  <div class="mt-1.5"><app-skeleton variant="select" /></div>
                } @else {
                  <select
                    id="dlrRegionId"
                    formControlName="regionId"
                    class="rl-input mt-1.5"
                  >
                    <option value="">-- Select Active {{ regionAlias() }} --</option>
                    @for (r of activeRegions(); track r.id) {
                      <option [value]="r.id">{{ r.metaValue }}</option>
                    }
                  </select>
                }
              </div>
            </div>

            <div class="grid gap-4 sm:grid-cols-3">
              <div>
                <label for="dlrCompany" class="rl-label">Company Name</label>
                <input
                  id="dlrCompany"
                  type="text"
                  formControlName="companyName"
                  placeholder="Legal entity name"
                  class="rl-input mt-1.5"
                />
              </div>
              <div>
                <label for="dlrBizType" class="rl-label">Business Type</label>
                <input
                  id="dlrBizType"
                  type="text"
                  formControlName="businessType"
                  placeholder="e.g., Distributor"
                  class="rl-input mt-1.5"
                />
              </div>
              <div>
                <label for="dlrCustType" class="rl-label">Customer Type</label>
                <input
                  id="dlrCustType"
                  type="text"
                  formControlName="customerType"
                  placeholder="e.g., Tier-1"
                  class="rl-input mt-1.5"
                />
              </div>
            </div>

            <div class="grid gap-4 sm:grid-cols-3">
              <div>
                <label for="dlrEmail" class="rl-label">Unique Email</label>
                <input
                  id="dlrEmail"
                  type="email"
                  formControlName="email"
                  placeholder="dealer@company.com"
                  class="rl-input mt-1.5 font-mono"
                />
              </div>
              <div>
                <label for="dlrPhone" class="rl-label">Unique Phone</label>
                <input
                  id="dlrPhone"
                  type="tel"
                  formControlName="phone"
                  placeholder="+91 98765 00001"
                  class="rl-input mt-1.5 font-mono"
                />
              </div>
              <div>
                <label for="dlrStatus" class="rl-label">Status</label>
                <select
                  id="dlrStatus"
                  formControlName="status"
                  class="rl-input mt-1.5"
                >
                  <option [ngValue]="true">Active (Selectable on New Returns)</option>
                  <option [ngValue]="false">Inactive</option>
                </select>
              </div>
            </div>

            <div>
              <label for="dlrAddress" class="rl-label">Physical Pickup Address *</label>
              <textarea
                id="dlrAddress"
                rows="3"
                formControlName="address"
                placeholder="Complete street address, city, and PIN code for transporter pickup"
                class="rl-input mt-1.5"
              ></textarea>
            </div>

            <div class="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                (click)="closeFormModal()"
                class="rl-btn-secondary"
              >
                Cancel
              </button>
              <button
                type="submit"
                [disabled]="saving() || activeRegions().length === 0"
                class="rl-btn-primary"
              >
                {{ saving() ? 'Saving...' : editingDealer() ? 'Save Dealer' : 'Create Dealer' }}
              </button>
            </div>
          </form>
        </div>
      }

      @if (bulkModalOpen()) {
        <app-bulk-import-modal
          module="dealers"
          title="Bulk Upload / Update Dealers (Atomic)"
          subtitle="Upload a Template or exported Bulk Dump (.xlsx). Rows with ID update that exact dealer; rows without ID match by Code or auto-generate DLR-XXXX if Code is blank. Duplicate Code, Email, or Phone rejects the entire file."
          (closed)="bulkModalOpen.set(false)"
          (imported)="onBulkImported($event)"
        />
      }
    </section>
  `,
})
export class AdminDealersComponent implements OnInit {
  readonly authService = inject(AuthService);
  private readonly masterDataApi = inject(MasterDataApiService);

  readonly dealers = signal<DealerRecord[]>([]);
  readonly groupSettings = signal<MetadataGroupSettingDto[]>([]);
  readonly activeRegions = signal<CustomMetadataRecord[]>([]);
  readonly searchQuery = signal<string>('');
  readonly regionFilterId = signal<string>('');
  readonly statusFilter = signal<MasterStatusFilter>('ALL');
  readonly filterDrawerOpen = signal<boolean>(false);
  readonly draftRegionFilterId = signal<string>('');
  readonly draftStatusFilter = signal<MasterStatusFilter>('ALL');
  readonly loading = signal<boolean>(false);
  readonly loadingRegions = signal<boolean>(false);
  readonly saving = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly successMessage = signal<string | null>(null);
  private initialLoadStarted = false;

  readonly formModalOpen = signal<boolean>(false);
  readonly editingDealer = signal<DealerRecord | null>(null);
  readonly bulkModalOpen = signal<boolean>(false);

  readonly regionAlias = computed<string>(() =>
    resolveGroupAlias(this.groupSettings(), 'REGION'),
  );

  readonly activeFilterCount = computed<number>(() => {
    let count = 0;
    if (this.regionFilterId()) count += 1;
    if (this.statusFilter() !== 'ALL') count += 1;
    return count;
  });

  readonly dealerForm = new FormGroup({
    code: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(64)] }),
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(2), Validators.maxLength(140)],
    }),
    companyName: new FormControl('', { nonNullable: true }),
    businessType: new FormControl('', { nonNullable: true }),
    customerType: new FormControl('', { nonNullable: true }),
    email: new FormControl('', { nonNullable: true, validators: [Validators.email] }),
    phone: new FormControl('', { nonNullable: true }),
    address: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(5), Validators.maxLength(500)],
    }),
    regionId: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    status: new FormControl(true, { nonNullable: true }),
  });

  constructor() {
    effect(() => {
      const overrideId = this.authService.selectedBrandOverrideId();
      if (this.authService.isSuperAdmin() && overrideId) {
        void this.loadAll();
      }
    });
  }

  ngOnInit(): void {
    if (!this.initialLoadStarted) {
      void this.loadAll();
    }
  }

  onSearchChange(value: string): void {
    this.searchQuery.set(value);
    void this.loadDealers();
  }

  openFilterDrawer(): void {
    this.draftRegionFilterId.set(this.regionFilterId());
    this.draftStatusFilter.set(this.statusFilter());
    this.filterDrawerOpen.set(true);
  }

  applyFilters(): void {
    this.regionFilterId.set(this.draftRegionFilterId());
    this.statusFilter.set(this.draftStatusFilter());
    this.filterDrawerOpen.set(false);
    void this.loadDealers();
  }

  clearFilters(): void {
    this.draftRegionFilterId.set('');
    this.draftStatusFilter.set('ALL');
    this.regionFilterId.set('');
    this.statusFilter.set('ALL');
    this.filterDrawerOpen.set(false);
    void this.loadDealers();
  }

  async loadAll(): Promise<void> {
    this.initialLoadStarted = true;
    if (this.authService.isSuperAdmin() && !this.authService.selectedBrandOverrideId()) {
      this.dealers.set([]);
      this.activeRegions.set([]);
      return;
    }

    await Promise.all([this.loadRegionsAndAliases(), this.loadDealers()]);
  }

  async loadRegionsAndAliases(): Promise<void> {
    this.loadingRegions.set(true);
    try {
      const [groups, rows] = await Promise.all([
        firstValueFrom(this.masterDataApi.listGroupSettings()),
        firstValueFrom(this.masterDataApi.listMetadata('REGION', false)),
      ]);
      this.groupSettings.set(groups);
      this.activeRegions.set(rows);
    } catch {
      this.activeRegions.set([]);
    } finally {
      this.loadingRegions.set(false);
    }
  }

  async loadDealers(): Promise<void> {
    this.initialLoadStarted = true;
    this.loading.set(true);
    this.errorMessage.set(null);
    try {
      const rows = await firstValueFrom(
        this.masterDataApi.listDealers(
          this.searchQuery(),
          this.regionFilterId(),
          this.statusFilter(),
        ),
      );
      this.dealers.set(rows);
    } catch (err) {
      this.errorMessage.set(this.extractMessage(err, 'Failed to load dealers'));
    } finally {
      this.loading.set(false);
    }
  }

  openFormModal(dealer: DealerRecord | null): void {
    this.editingDealer.set(dealer);
    this.dealerForm.reset({
      code: dealer?.code ?? '',
      name: dealer?.name ?? '',
      companyName: dealer?.companyName ?? '',
      businessType: dealer?.businessType ?? '',
      customerType: dealer?.customerType ?? '',
      email: dealer?.email ?? '',
      phone: dealer?.phone ?? '',
      address: dealer?.address ?? '',
      regionId: dealer?.regionId ?? '',
      status: dealer?.status ?? true,
    });
    this.formModalOpen.set(true);
  }

  closeFormModal(): void {
    this.formModalOpen.set(false);
    this.editingDealer.set(null);
  }

  async onSaveDealer(): Promise<void> {
    this.dealerForm.markAllAsTouched();
    if (this.dealerForm.invalid) {
      return;
    }

    this.saving.set(true);
    this.errorMessage.set(null);
    this.successMessage.set(null);
    const raw = this.dealerForm.getRawValue();
    const editing = this.editingDealer();

    const payload = {
      code: raw.code.trim() || undefined,
      name: raw.name.trim(),
      companyName: raw.companyName.trim() || undefined,
      businessType: raw.businessType.trim() || undefined,
      customerType: raw.customerType.trim() || undefined,
      email: raw.email.trim() || null,
      phone: raw.phone.trim() || null,
      address: raw.address.trim(),
      regionId: raw.regionId,
      status: Boolean(raw.status),
    };

    try {
      if (editing) {
        const updated = await firstValueFrom(
          this.masterDataApi.updateDealer(editing.id, payload),
        );
        this.successMessage.set(`Updated dealer ${updated.code}.`);
      } else {
        const created = await firstValueFrom(
          this.masterDataApi.createDealer(payload),
        );
        this.successMessage.set(`Created dealer ${created.name} (${created.code}).`);
      }
      this.closeFormModal();
      await this.loadDealers();
    } catch (err) {
      this.errorMessage.set(this.extractMessage(err, 'Failed to save dealer'));
    } finally {
      this.saving.set(false);
    }
  }

  async onToggleStatus(dealer: DealerRecord): Promise<void> {
    if (this.authService.isReadOnlyBrandView()) {
      return;
    }
    this.errorMessage.set(null);
    try {
      await firstValueFrom(
        this.masterDataApi.updateDealer(dealer.id, { status: !dealer.status }),
      );
      await this.loadDealers();
    } catch (err) {
      this.errorMessage.set(
        this.extractMessage(err, 'Failed to toggle dealer status'),
      );
    }
  }

  async onDeleteDealer(dealer: DealerRecord): Promise<void> {
    this.errorMessage.set(null);
    try {
      await firstValueFrom(this.masterDataApi.deleteDealer(dealer.id));
      this.successMessage.set(`Deleted dealer ${dealer.code}.`);
      await this.loadDealers();
    } catch (err) {
      this.errorMessage.set(this.extractMessage(err, 'Failed to delete dealer'));
    }
  }

  async onDownloadFile(kind: 'template' | 'dump'): Promise<void> {
    this.errorMessage.set(null);
    try {
      const blob = await firstValueFrom(
        kind === 'template'
          ? this.masterDataApi.downloadTemplate('dealers')
          : this.masterDataApi.downloadDump('dealers'),
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download =
        kind === 'template'
          ? 'revlog-dealers-template.xlsx'
          : 'revlog-dealers-dump.xlsx';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      this.errorMessage.set(this.extractMessage(err, 'Unable to download Excel file'));
    }
  }

  onBulkImported(res: BulkImportResultDto): void {
    this.successMessage.set(
      `Bulk dealers import complete: ${res.insertedCount} created, ${res.updatedCount} updated.`,
    );
    void this.loadDealers();
  }

  private extractMessage(err: unknown, fallback: string): string {
    if (typeof err === 'object' && err !== null && 'error' in err) {
      const httpErr = err as { error?: { error?: { message?: string | string[] } } };
      const msg = httpErr.error?.error?.message;
      if (Array.isArray(msg)) {
        return msg.join(', ');
      }
      if (typeof msg === 'string') {
        return msg;
      }
    }
    return err instanceof Error ? err.message : fallback;
  }
}
