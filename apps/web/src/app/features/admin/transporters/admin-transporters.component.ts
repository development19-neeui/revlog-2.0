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
  MasterStatusFilter,
  MetadataGroupSettingDto,
  TransporterRecord,
} from '@revlog/shared-types';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { MasterDataApiService } from '../../../core/services/master-data-api.service';
import { BulkImportModalComponent } from '../../../shared/components/bulk-import-modal/bulk-import-modal.component';
import { FilterDrawerComponent } from '../../../shared/components/filter-drawer/filter-drawer.component';
import { SkeletonComponent } from '../../../shared/components/skeleton/skeleton.component';
import { resolveGroupAlias } from '../metadata/admin-metadata.component';

export interface TransporterFormModel {
  code: FormControl<string>;
  name: FormControl<string>;
  email: FormControl<string>;
  phone: FormControl<string>;
  vehicleNotes: FormControl<string>;
  status: FormControl<boolean>;
}

export function createTransporterForm(): FormGroup<TransporterFormModel> {
  return new FormGroup<TransporterFormModel>({
    code: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(64)],
    }),
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(2), Validators.maxLength(140)],
    }),
    email: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.email, Validators.maxLength(160)],
    }),
    phone: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(32)],
    }),
    vehicleNotes: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(240)],
    }),
    status: new FormControl(true, { nonNullable: true }),
  });
}

export function toggleRegionSelection(
  current: readonly string[],
  regionId: string,
): string[] {
  const exists = current.includes(regionId);
  return exists
    ? current.filter((item) => item !== regionId)
    : [...current, regionId];
}

@Component({
  selector: 'app-admin-transporters',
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
        <h1 class="font-display text-headline-lg text-primary">
          Multi-Region Transporters
        </h1>
        <p class="mt-1 text-body-md text-secondary">
          Onboard carriers with optional manual or auto-generated Codes
          (<span class="font-mono">TRN-XXXX</span>), unique Email & Phone per brand,
          Active/Inactive status, multi-{{ regionAlias() }} mapping, and atomic Excel
          Bulk Upload / Dump updates.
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

      <!-- Transporters Directory Card with Uniform List-Header Toolbar & Primary CTA -->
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
                aria-label="Search transporters"
                [ngModel]="searchQuery()"
                (ngModelChange)="onSearchChange($event)"
                placeholder="Search code, carrier name, or email..."
                class="min-h-touch w-full rounded-full border border-border bg-elevated pl-10 pr-4 text-body-md text-primary placeholder:text-muted focus:border-accent focus:bg-surface focus:outline-none"
              />
            </div>

            <button
              type="button"
              data-testid="open-transporters-filter-btn"
              (click)="openFilterDrawer()"
              class="rl-btn-secondary px-3.5 text-label-sm"
            >
              <span class="material-symbols-outlined text-[18px] text-accent" aria-hidden="true">
                tune
              </span>
              <span>Filter</span>
              @if (activeFilterCount() > 0) {
                <span
                  data-testid="transporters-filter-badge"
                  class="rl-badge-info font-mono text-mono-sm"
                >
                  {{ activeFilterCount() }}
                </span>
              }
            </button>

            <span class="rl-badge-neutral font-mono text-mono-sm">
              {{ transporters().length }} Carrier(s)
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
                <span>Add Transporter</span>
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
                  <th class="rl-th">Transporter Name</th>
                  <th class="rl-th">Google Sign-In Email & Phone</th>
                  <th class="rl-th">Served {{ regionAlias() }}</th>
                  <th class="rl-th">Requirements</th>
                  <th class="rl-th">Status</th>
                  @if (!authService.isReadOnlyBrandView()) {
                    <th class="rl-th text-right">Actions</th>
                  }
                </tr>
              </thead>
              <tbody class="divide-y divide-border">
                @for (carrier of transporters(); track carrier.id) {
                  <tr class="transition-colors duration-state hover:bg-elevated/60">
                    <td class="rl-td">
                      <span class="rl-badge-info font-mono text-mono-sm">
                        {{ carrier.code }}
                      </span>
                    </td>
                    <td class="rl-td font-display text-title-md text-primary">
                      {{ carrier.name }}
                    </td>
                    <td class="rl-td font-mono text-mono-sm text-primary">
                      <p>{{ carrier.email }}</p>
                      @if (carrier.phone) {
                        <p class="mt-0.5 text-muted">{{ carrier.phone }}</p>
                      }
                    </td>
                    <td class="rl-td">
                      <div class="flex flex-wrap gap-1.5">
                        @for (reg of carrier.regionLabels; track reg.id) {
                          <span class="rl-badge-neutral">{{ reg.label }}</span>
                        } @empty {
                          <span class="text-body-sm text-muted">
                            No {{ regionAlias() }}
                          </span>
                        }
                      </div>
                    </td>
                    <td class="rl-td max-w-xs text-body-sm text-secondary">
                      {{ readRequirementNote(carrier.requirements) }}
                    </td>
                    <td class="rl-td">
                      <button
                        type="button"
                        [attr.data-testid]="'transporter-status-toggle-' + carrier.id"
                        [disabled]="authService.isReadOnlyBrandView()"
                        (click)="onToggleStatus(carrier)"
                        [class]="carrier.status ? 'rl-badge-ok' : 'rl-badge-neutral'"
                        title="Click to toggle Active / Inactive status"
                      >
                        <span
                          [class]="
                            carrier.status
                              ? 'h-1.5 w-1.5 rounded-full bg-status-ok'
                              : 'h-1.5 w-1.5 rounded-full bg-muted'
                          "
                        ></span>
                        <span>{{ carrier.status ? 'Active' : 'Inactive' }}</span>
                      </button>
                    </td>
                    @if (!authService.isReadOnlyBrandView()) {
                      <td class="rl-td">
                        <div class="flex justify-end gap-2">
                          <button
                            type="button"
                            (click)="openFormModal(carrier)"
                            class="rl-btn-secondary px-3.5 py-1.5 text-label-sm"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            (click)="onDeleteTransporter(carrier)"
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
                      No transporters found.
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
        title="Filter Transporters"
        subtitle="Filter carriers serving a specific region and operational status."
        [activeCount]="activeFilterCount()"
        (closed)="filterDrawerOpen.set(false)"
        (applied)="applyFilters()"
        (cleared)="clearFilters()"
      >
        <div>
          <label for="trFilterRegion" class="rl-label">{{ regionAlias() }}</label>
          @if (loadingRegions()) {
            <div class="mt-1.5"><app-skeleton variant="select" /></div>
          } @else {
            <select
              id="trFilterRegion"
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
          <label for="trFilterStatus" class="rl-label">Status</label>
          <select
            id="trFilterStatus"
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

      <!-- Add / Edit Transporter Modal -->
      @if (formModalOpen()) {
        <div
          role="dialog"
          aria-modal="true"
          class="fixed inset-0 z-50 flex items-center justify-center bg-app/80 p-4 backdrop-blur-sm"
        >
          <form
            [formGroup]="transporterForm"
            (ngSubmit)="onSaveTransporter()"
            class="rl-card max-h-[90vh] w-full max-w-xl space-y-5 overflow-y-auto shadow-modal sm:p-7"
          >
            <div>
              <h2 class="font-display text-headline-md text-primary">
                {{ editingTransporter() ? 'Edit Transporter' : 'Add Transporter' }}
              </h2>
              <p class="mt-1 text-body-sm text-secondary">
                This email receives immediate Google Sign-In access to the isolated
                Transporter pickup queue.
              </p>
            </div>

            <div class="grid gap-4 sm:grid-cols-2">
              <div>
                <label for="trCode" class="rl-label">
                  Code {{ editingTransporter() ? '*' : '(Blank = Auto TRN-XXXX)' }}
                </label>
                <input
                  id="trCode"
                  type="text"
                  formControlName="code"
                  placeholder="Auto-generated if blank"
                  class="rl-input mt-1.5 font-mono"
                />
              </div>

              <div>
                <label for="trName" class="rl-label">Carrier Name *</label>
                <input
                  id="trName"
                  type="text"
                  formControlName="name"
                  placeholder="e.g., Blue Dart Express"
                  class="rl-input mt-1.5"
                />
              </div>
            </div>

            <div class="grid gap-4 sm:grid-cols-2">
              <div>
                <label for="trEmail" class="rl-label">Google Sign-In Email *</label>
                <input
                  id="trEmail"
                  type="email"
                  formControlName="email"
                  placeholder="dispatch@carrier.com"
                  class="rl-input mt-1.5 font-mono"
                />
              </div>

              <div>
                <label for="trPhone" class="rl-label">Dispatch Phone</label>
                <input
                  id="trPhone"
                  type="tel"
                  formControlName="phone"
                  placeholder="+91 80000 12345"
                  class="rl-input mt-1.5 font-mono"
                />
              </div>
            </div>

            <div>
              <label for="trStatus" class="rl-label">Status</label>
              <select
                id="trStatus"
                formControlName="status"
                class="rl-input mt-1.5"
              >
                <option [ngValue]="true">Active (Eligible for New Assignments)</option>
                <option [ngValue]="false">Inactive</option>
              </select>
            </div>

            <!-- Multi-Select Region UUID Chips -->
            <div>
              <div class="flex items-center justify-between gap-2">
                <span class="rl-label">
                  Served {{ regionAlias() }} (Select 1 or more) *
                </span>
                <span class="font-mono text-mono-sm text-muted">
                  {{ selectedRegionIds().length }} selected
                </span>
              </div>

              @if (loadingRegions()) {
                <div class="mt-2.5"><app-skeleton variant="select" /></div>
              } @else if (activeRegions().length === 0) {
                <div class="mt-2 rounded-lg border border-status-warn bg-status-warn-bg p-3 text-body-sm text-status-warn-fg">
                  No active {{ regionAlias() }} found.
                  <a routerLink="/admin/metadata" class="ml-1 underline">
                    Add {{ regionAlias() }} in Custom Metadata first.
                  </a>
                </div>
              } @else {
                <div class="mt-2.5 flex flex-wrap gap-2">
                  @for (region of activeRegions(); track region.id) {
                    <button
                      type="button"
                      (click)="onToggleRegion(region.id)"
                      [attr.aria-pressed]="selectedRegionIds().includes(region.id)"
                      [class]="
                        selectedRegionIds().includes(region.id)
                          ? 'inline-flex min-h-touch items-center gap-1.5 rounded-full border border-brand bg-brand px-4 py-1.5 text-label-sm font-semibold text-brand-contrast transition duration-state'
                          : 'inline-flex min-h-touch items-center gap-1.5 rounded-full border border-border bg-elevated px-4 py-1.5 text-label-sm font-medium text-secondary transition duration-state hover:border-border-strong hover:text-primary'
                      "
                    >
                      <span class="material-symbols-outlined text-[16px]" aria-hidden="true">
                        {{ selectedRegionIds().includes(region.id) ? 'check' : 'add' }}
                      </span>
                      <span>{{ region.metaValue }}</span>
                    </button>
                  }
                </div>
              }
            </div>

            <div>
              <label for="trReq" class="rl-label">
                Operational Requirements (Optional)
              </label>
              <input
                id="trReq"
                type="text"
                formControlName="vehicleNotes"
                placeholder="e.g., Covered Van, Liftgate required for >50kg"
                class="rl-input mt-1.5"
              />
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
                [disabled]="saving() || selectedRegionIds().length === 0"
                class="rl-btn-primary"
              >
                {{
                  saving()
                    ? 'Saving...'
                    : editingTransporter()
                      ? 'Save Transporter'
                      : 'Create & Provision'
                }}
              </button>
            </div>
          </form>
        </div>
      }

      @if (bulkModalOpen()) {
        <app-bulk-import-modal
          module="transporters"
          title="Bulk Upload / Update Transporters (Atomic)"
          subtitle="Upload a Template or exported Bulk Dump (.xlsx). All valid carriers are saved and provisioned for Google Sign-In in one atomic transaction."
          hint="Enter comma-separated region names matching the Valid Regions tab"
          (closed)="bulkModalOpen.set(false)"
          (imported)="onBulkImported($event)"
        />
      }
    </section>
  `,
})
export class AdminTransportersComponent implements OnInit {
  readonly authService = inject(AuthService);
  private readonly masterDataApi = inject(MasterDataApiService);

  readonly transporters = signal<TransporterRecord[]>([]);
  readonly groupSettings = signal<MetadataGroupSettingDto[]>([]);
  readonly activeRegions = signal<CustomMetadataRecord[]>([]);
  readonly selectedRegionIds = signal<string[]>([]);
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
  readonly editingTransporter = signal<TransporterRecord | null>(null);
  readonly transporterForm = createTransporterForm();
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
    void this.loadTransporters();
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
    void this.loadTransporters();
  }

  clearFilters(): void {
    this.draftRegionFilterId.set('');
    this.draftStatusFilter.set('ALL');
    this.regionFilterId.set('');
    this.statusFilter.set('ALL');
    this.filterDrawerOpen.set(false);
    void this.loadTransporters();
  }

  onToggleRegion(regionId: string): void {
    this.selectedRegionIds.update((prev) => toggleRegionSelection(prev, regionId));
  }

  readRequirementNote(req: Record<string, unknown>): string {
    const notes = req['notes'];
    return typeof notes === 'string' && notes.trim().length > 0 ? notes : '—';
  }

  async loadAll(): Promise<void> {
    this.initialLoadStarted = true;
    if (this.authService.isSuperAdmin() && !this.authService.selectedBrandOverrideId()) {
      this.transporters.set([]);
      this.activeRegions.set([]);
      return;
    }
    await Promise.all([this.loadRegionsAndAliases(), this.loadTransporters()]);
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

  async loadTransporters(): Promise<void> {
    this.initialLoadStarted = true;
    this.loading.set(true);
    this.errorMessage.set(null);
    try {
      const rows = await firstValueFrom(
        this.masterDataApi.listTransporters(
          this.searchQuery(),
          this.regionFilterId(),
          this.statusFilter(),
        ),
      );
      this.transporters.set(rows);
    } catch (err) {
      this.errorMessage.set(this.extractMessage(err, 'Failed to load transporters'));
    } finally {
      this.loading.set(false);
    }
  }

  openFormModal(carrier: TransporterRecord | null): void {
    this.editingTransporter.set(carrier);
    this.selectedRegionIds.set(carrier ? [...carrier.regionIds] : []);
    this.transporterForm.reset({
      code: carrier?.code ?? '',
      name: carrier?.name ?? '',
      email: carrier?.email ?? '',
      phone: carrier?.phone ?? '',
      vehicleNotes:
        typeof carrier?.requirements?.['notes'] === 'string'
          ? (carrier.requirements['notes'] as string)
          : '',
      status: carrier?.status ?? true,
    });
    this.formModalOpen.set(true);
  }

  closeFormModal(): void {
    this.formModalOpen.set(false);
    this.editingTransporter.set(null);
  }

  async onSaveTransporter(): Promise<void> {
    this.transporterForm.markAllAsTouched();
    if (this.transporterForm.invalid || this.selectedRegionIds().length === 0) {
      return;
    }

    this.saving.set(true);
    this.errorMessage.set(null);
    this.successMessage.set(null);

    const raw = this.transporterForm.getRawValue();
    const editing = this.editingTransporter();
    const payload = {
      code: raw.code.trim() || undefined,
      name: raw.name.trim(),
      email: raw.email.trim().toLowerCase(),
      phone: raw.phone.trim() || null,
      regionIds: this.selectedRegionIds(),
      requirements: raw.vehicleNotes.trim()
        ? { notes: raw.vehicleNotes.trim() }
        : {},
      status: Boolean(raw.status),
    };

    try {
      if (editing) {
        const updated = await firstValueFrom(
          this.masterDataApi.updateTransporter(editing.id, payload),
        );
        this.successMessage.set(`Updated transporter ${updated.code}.`);
      } else {
        const created = await firstValueFrom(
          this.masterDataApi.createTransporter(payload),
        );
        this.successMessage.set(
          `Created transporter "${created.name}" (${created.code}) and provisioned Google Sign-In access.`,
        );
      }
      this.closeFormModal();
      await this.loadTransporters();
    } catch (err) {
      this.errorMessage.set(this.extractMessage(err, 'Failed to save transporter'));
    } finally {
      this.saving.set(false);
    }
  }

  async onToggleStatus(carrier: TransporterRecord): Promise<void> {
    if (this.authService.isReadOnlyBrandView()) {
      return;
    }
    this.errorMessage.set(null);
    try {
      await firstValueFrom(
        this.masterDataApi.updateTransporter(carrier.id, {
          status: !carrier.status,
        }),
      );
      await this.loadTransporters();
    } catch (err) {
      this.errorMessage.set(
        this.extractMessage(err, 'Failed to toggle transporter status'),
      );
    }
  }

  async onDeleteTransporter(carrier: TransporterRecord): Promise<void> {
    this.errorMessage.set(null);
    try {
      await firstValueFrom(this.masterDataApi.deleteTransporter(carrier.id));
      this.successMessage.set(`Deleted transporter ${carrier.code}.`);
      await this.loadTransporters();
    } catch (err) {
      this.errorMessage.set(this.extractMessage(err, 'Failed to delete transporter'));
    }
  }

  async onDownloadFile(kind: 'template' | 'dump'): Promise<void> {
    this.errorMessage.set(null);
    try {
      const blob = await firstValueFrom(
        kind === 'template'
          ? this.masterDataApi.downloadTemplate('transporters')
          : this.masterDataApi.downloadDump('transporters'),
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download =
        kind === 'template'
          ? 'revlog-transporters-template.xlsx'
          : 'revlog-transporters-dump.xlsx';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      this.errorMessage.set(this.extractMessage(err, 'Unable to download Excel file'));
    }
  }

  onBulkImported(res: BulkImportResultDto): void {
    this.successMessage.set(
      `Bulk transporters import complete: ${res.insertedCount} created, ${res.updatedCount} updated.`,
    );
    void this.loadTransporters();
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
