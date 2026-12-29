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
  CustomMetadataRecord,
  MetadataGroupSettingDto,
  TransporterRecord,
} from '@revlog/shared-types';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { MasterDataApiService } from '../../../core/services/master-data-api.service';
import { resolveGroupAlias } from '../metadata/admin-metadata.component';

export interface TransporterFormModel {
  name: FormControl<string>;
  email: FormControl<string>;
  phone: FormControl<string>;
  vehicleNotes: FormControl<string>;
}

export function createTransporterForm(): FormGroup<TransporterFormModel> {
  return new FormGroup<TransporterFormModel>({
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
  imports: [ReactiveFormsModule, FormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="space-y-6">
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 class="font-display text-headline-lg text-primary">
            Multi-Region Transporters
          </h1>
          <p class="mt-1 text-body-md text-secondary">
            Onboard logistics carriers mapped to multiple UUID-backed
            {{ regionAlias() }}. Saving a transporter automatically provisions Google
            Sign-In access across one or multiple brands.
          </p>
        </div>

        @if (!authService.isReadOnlyBrandView()) {
          <button
            type="button"
            (click)="openFormModal(null)"
            class="rl-btn-primary"
          >
            <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
              add
            </span>
            <span>Add Transporter</span>
          </button>
        }
      </div>

      <!-- Search & Region UUID Filter -->
      <div class="flex flex-wrap items-center justify-between gap-3">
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
              placeholder="Search carrier name or email..."
              class="min-h-touch w-full rounded-full border border-border bg-surface pl-10 pr-4 text-body-md text-primary placeholder:text-muted focus:border-accent focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter transporters by region"
            [ngModel]="regionFilterId()"
            (ngModelChange)="onRegionFilterChange($event)"
            class="min-h-touch rounded-full border border-border bg-surface px-4 py-2 text-label-sm font-semibold text-primary focus:border-accent focus:outline-none"
          >
            <option value="">All {{ regionAlias() }}</option>
            @for (r of activeRegions(); track r.id) {
              <option [value]="r.id">{{ r.metaValue }}</option>
            }
          </select>
        </div>

        <span class="rl-badge-neutral font-mono text-mono-sm">
          {{ transporters().length }} Carrier(s)
        </span>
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

      <!-- Transporters Table -->
      <div class="rl-table-wrap">
        <table class="min-w-full divide-y divide-border">
          <thead class="bg-elevated">
            <tr>
              <th class="rl-th">Transporter Name</th>
              <th class="rl-th">Google Sign-In Email & Phone</th>
              <th class="rl-th">Served {{ regionAlias() }}</th>
              <th class="rl-th">Requirements</th>
              @if (!authService.isReadOnlyBrandView()) {
                <th class="rl-th text-right">Actions</th>
              }
            </tr>
          </thead>
          <tbody class="divide-y divide-border">
            @for (carrier of transporters(); track carrier.id) {
              <tr class="transition-colors duration-state hover:bg-elevated/60">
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
                      <span class="rl-badge-info">{{ reg.label }}</span>
                    } @empty {
                      <span class="text-body-sm text-muted">No {{ regionAlias() }}</span>
                    }
                  </div>
                </td>
                <td class="rl-td max-w-xs text-body-sm text-secondary">
                  {{ readRequirementNote(carrier.requirements) }}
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
                  [attr.colspan]="authService.isReadOnlyBrandView() ? 4 : 5"
                  class="px-4 py-12 text-center text-body-md text-muted"
                >
                  {{ loading() ? 'Loading transporters...' : 'No transporters found.' }}
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>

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
                <label for="trName" class="rl-label">Carrier Name *</label>
                <input
                  id="trName"
                  type="text"
                  formControlName="name"
                  placeholder="e.g., Blue Dart Express"
                  class="rl-input mt-1.5"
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
              <label for="trEmail" class="rl-label">Google Sign-In Email *</label>
              <input
                id="trEmail"
                type="email"
                formControlName="email"
                placeholder="dispatch@carrier.com"
                class="rl-input mt-1.5 font-mono"
              />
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

              @if (activeRegions().length === 0) {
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
  readonly loading = signal<boolean>(false);
  readonly saving = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly successMessage = signal<string | null>(null);

  readonly formModalOpen = signal<boolean>(false);
  readonly editingTransporter = signal<TransporterRecord | null>(null);
  readonly transporterForm = createTransporterForm();

  readonly regionAlias = computed<string>(() =>
    resolveGroupAlias(this.groupSettings(), 'REGION'),
  );

  constructor() {
    effect(() => {
      const overrideId = this.authService.selectedBrandOverrideId();
      if (this.authService.isSuperAdmin() && overrideId) {
        void this.loadAll();
      }
    });
  }

  ngOnInit(): void {
    void this.loadAll();
  }

  onSearchChange(value: string): void {
    this.searchQuery.set(value);
    void this.loadTransporters();
  }

  onRegionFilterChange(value: string): void {
    this.regionFilterId.set(value);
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
    if (this.authService.isSuperAdmin() && !this.authService.selectedBrandOverrideId()) {
      this.transporters.set([]);
      this.activeRegions.set([]);
      return;
    }
    await Promise.all([this.loadRegionsAndAliases(), this.loadTransporters()]);
  }

  async loadRegionsAndAliases(): Promise<void> {
    try {
      const [groups, rows] = await Promise.all([
        firstValueFrom(this.masterDataApi.listGroupSettings()),
        firstValueFrom(this.masterDataApi.listMetadata('REGION', false)),
      ]);
      this.groupSettings.set(groups);
      this.activeRegions.set(rows);
    } catch {
      this.activeRegions.set([]);
    }
  }

  async loadTransporters(): Promise<void> {
    this.loading.set(true);
    this.errorMessage.set(null);
    try {
      const rows = await firstValueFrom(
        this.masterDataApi.listTransporters(this.searchQuery(), this.regionFilterId()),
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
      name: carrier?.name ?? '',
      email: carrier?.email ?? '',
      phone: carrier?.phone ?? '',
      vehicleNotes:
        typeof carrier?.requirements?.['notes'] === 'string'
          ? (carrier.requirements['notes'] as string)
          : '',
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
      name: raw.name.trim(),
      email: raw.email.trim().toLowerCase(),
      phone: raw.phone.trim() || undefined,
      regionIds: this.selectedRegionIds(),
      requirements: raw.vehicleNotes.trim()
        ? { notes: raw.vehicleNotes.trim() }
        : {},
    };

    try {
      if (editing) {
        await firstValueFrom(
          this.masterDataApi.updateTransporter(editing.id, payload),
        );
        this.successMessage.set(`Updated transporter "${payload.name}".`);
      } else {
        await firstValueFrom(this.masterDataApi.createTransporter(payload));
        this.successMessage.set(
          `Created transporter "${payload.name}" and provisioned Google Sign-In access.`,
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

  async onDeleteTransporter(carrier: TransporterRecord): Promise<void> {
    this.errorMessage.set(null);
    try {
      await firstValueFrom(this.masterDataApi.deleteTransporter(carrier.id));
      this.successMessage.set(`Deleted transporter "${carrier.name}".`);
      await this.loadTransporters();
    } catch (err) {
      this.errorMessage.set(this.extractMessage(err, 'Failed to delete transporter'));
    }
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
