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
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import {
  METADATA_KEY_LABELS,
  METADATA_KEYS,
  type CustomMetadataRecord,
  type MetadataKey,
} from '@revlog/shared-types';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { MasterDataApiService } from '../../../core/services/master-data-api.service';

@Component({
  selector: 'app-admin-metadata',
  standalone: true,
  imports: [ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="space-y-6">
      <div class="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 class="font-display text-headline-lg text-primary">
            Custom Metadata & Hierarchies
          </h1>
          <p class="mt-1 text-body-md text-secondary">
            Configure brand Regions, Return Types, Return Reasons (linked to Return Types),
            and optional Sub-Reasons (linked to Return Reasons).
          </p>
        </div>

        <button
          type="button"
          [disabled]="loading()"
          (click)="loadMetadata()"
          class="rl-btn-secondary"
        >
          <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
            refresh
          </span>
          <span>{{ loading() ? 'Refreshing...' : 'Refresh' }}</span>
        </button>
      </div>

      <!-- Category Pill Tabs -->
      <div class="flex flex-wrap gap-2">
        @for (key of metaKeys; track key) {
          <button
            type="button"
            (click)="selectKey(key)"
            [class]="
              activeKey() === key
                ? 'rl-filter-pill rl-filter-pill-active'
                : 'rl-filter-pill'
            "
          >
            <span>{{ keyLabels[key] }}</span>
            <span class="font-mono text-mono-sm opacity-80">
              {{ countForKey(key) }}
            </span>
          </button>
        }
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

      <!-- Add / Edit Form (hidden in Read-Only mode) -->
      @if (!authService.isReadOnlyBrandView()) {
        <form
          [formGroup]="metaForm"
          (ngSubmit)="onSubmit()"
          class="rl-card space-y-4"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="font-display text-headline-sm text-primary">
              {{ editingId() ? 'Edit' : 'Add' }} {{ keyLabels[activeKey()] }}
            </h2>
            @if (editingId()) {
              <button
                type="button"
                (click)="resetForm()"
                class="rl-btn-secondary px-3.5 py-1 text-label-sm"
              >
                Cancel Edit
              </button>
            }
          </div>

          <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            @if (requiresParent()) {
              <div>
                <label for="metaParentId" class="rl-label">
                  Parent {{ parentKeyLabel() }} *
                </label>
                <select
                  id="metaParentId"
                  formControlName="parentId"
                  class="rl-input mt-1.5"
                >
                  <option value="">-- Select {{ parentKeyLabel() }} --</option>
                  @for (p of parentOptions(); track p.id) {
                    <option [value]="p.id">{{ p.metaValue }}</option>
                  }
                </select>
                @if (parentOptions().length === 0) {
                  <p class="mt-1 text-body-sm text-status-warn">
                    Create at least one {{ parentKeyLabel() }} first.
                  </p>
                }
              </div>
            }

            <div class="sm:col-span-1">
              <label for="metaValue" class="rl-label">Value *</label>
              <input
                id="metaValue"
                type="text"
                formControlName="metaValue"
                [placeholder]="placeholderForKey()"
                class="rl-input mt-1.5"
              />
            </div>

            <div class="flex items-end">
              <button
                type="submit"
                [disabled]="saving() || (requiresParent() && parentOptions().length === 0)"
                class="rl-btn-primary w-full sm:w-auto"
              >
                <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                  {{ editingId() ? 'save' : 'add' }}
                </span>
                <span>
                  {{
                    saving()
                      ? 'Saving...'
                      : editingId()
                        ? 'Update Value'
                        : 'Add Value'
                  }}
                </span>
              </button>
            </div>
          </div>
        </form>
      }

      <!-- Metadata Table -->
      <div class="rl-table-wrap">
        <table class="min-w-full divide-y divide-border">
          <thead class="bg-elevated">
            <tr>
              <th class="rl-th">Value</th>
              @if (requiresParent()) {
                <th class="rl-th">Parent {{ parentKeyLabel() }}</th>
              }
              <th class="rl-th">Status</th>
              @if (!authService.isReadOnlyBrandView()) {
                <th class="rl-th text-right">Actions</th>
              }
            </tr>
          </thead>
          <tbody class="divide-y divide-border">
            @for (row of currentRows(); track row.id) {
              <tr class="transition-colors duration-state hover:bg-elevated/60">
                <td class="rl-td font-display text-title-md text-primary">
                  {{ row.metaValue }}
                </td>
                @if (requiresParent()) {
                  <td class="rl-td text-body-md text-secondary">
                    {{ row.parentValue ?? '—' }}
                  </td>
                }
                <td class="rl-td">
                  <span [class]="row.isActive ? 'rl-badge-ok' : 'rl-badge-neutral'">
                    <span
                      [class]="
                        row.isActive
                          ? 'h-1.5 w-1.5 rounded-full bg-status-ok'
                          : 'h-1.5 w-1.5 rounded-full bg-muted'
                      "
                    ></span>
                    <span>{{ row.isActive ? 'ACTIVE' : 'INACTIVE' }}</span>
                  </span>
                </td>
                @if (!authService.isReadOnlyBrandView()) {
                  <td class="rl-td">
                    <div class="flex flex-wrap justify-end gap-2">
                      <button
                        type="button"
                        (click)="startEdit(row)"
                        class="rl-btn-secondary px-3.5 py-1.5 text-label-sm"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        (click)="toggleActive(row)"
                        class="rl-btn-tonal-warn"
                      >
                        {{ row.isActive ? 'Deactivate' : 'Activate' }}
                      </button>
                      <button
                        type="button"
                        (click)="deleteRow(row)"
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
                  [attr.colspan]="requiresParent() ? 4 : 3"
                  class="px-4 py-10 text-center text-body-md text-muted"
                >
                  {{
                    loading()
                      ? 'Loading metadata...'
                      : 'No entries configured for ' + keyLabels[activeKey()] + ' yet.'
                  }}
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    </section>
  `,
})
export class AdminMetadataComponent implements OnInit {
  readonly authService = inject(AuthService);
  private readonly masterDataApi = inject(MasterDataApiService);

  readonly metaKeys: readonly MetadataKey[] = METADATA_KEYS;
  readonly keyLabels = METADATA_KEY_LABELS;

  readonly activeKey = signal<MetadataKey>('REGION');
  readonly allItems = signal<CustomMetadataRecord[]>([]);
  readonly loading = signal<boolean>(false);
  readonly saving = signal<boolean>(false);
  readonly editingId = signal<string | null>(null);
  readonly errorMessage = signal<string | null>(null);
  readonly successMessage = signal<string | null>(null);

  readonly metaForm = new FormGroup({
    metaValue: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(120)],
    }),
    parentId: new FormControl('', { nonNullable: true }),
  });

  readonly requiresParent = computed<boolean>(
    () =>
      this.activeKey() === 'RETURN_REASON' ||
      this.activeKey() === 'RETURN_SUB_REASON',
  );

  readonly parentKeyLabel = computed<string>(() => {
    if (this.activeKey() === 'RETURN_REASON') {
      return 'Return Type';
    }
    if (this.activeKey() === 'RETURN_SUB_REASON') {
      return 'Return Reason';
    }
    return '';
  });

  readonly parentOptions = computed<CustomMetadataRecord[]>(() => {
    const key = this.activeKey();
    const targetParentKey: MetadataKey | null =
      key === 'RETURN_REASON'
        ? 'RETURN_TYPE'
        : key === 'RETURN_SUB_REASON'
          ? 'RETURN_REASON'
          : null;
    if (!targetParentKey) {
      return [];
    }
    return this.allItems().filter(
      (item) => item.metaKey === targetParentKey && item.isActive,
    );
  });

  readonly currentRows = computed<CustomMetadataRecord[]>(() =>
    this.allItems().filter((item) => item.metaKey === this.activeKey()),
  );

  constructor() {
    effect(() => {
      const overrideId = this.authService.selectedBrandOverrideId();
      if (this.authService.isSuperAdmin() && overrideId) {
        void this.loadMetadata();
      }
    });
  }

  ngOnInit(): void {
    void this.loadMetadata();
  }

  selectKey(key: MetadataKey): void {
    this.activeKey.set(key);
    this.resetForm();
    this.errorMessage.set(null);
    this.successMessage.set(null);
  }

  countForKey(key: MetadataKey): number {
    return this.allItems().filter((item) => item.metaKey === key).length;
  }

  placeholderForKey(): string {
    switch (this.activeKey()) {
      case 'REGION':
        return 'e.g., North, South, West 1';
      case 'RETURN_TYPE':
        return 'e.g., Commercial Return, Warranty Return';
      case 'RETURN_REASON':
        return 'e.g., Transit Damage, Defective Motor';
      case 'RETURN_SUB_REASON':
        return 'e.g., Cracked Casing, Burnt Armature';
      case 'INCHARGE_ROLE':
        return 'e.g., Regional Sales Manager';
    }
  }

  async loadMetadata(): Promise<void> {
    if (this.authService.isSuperAdmin() && !this.authService.selectedBrandOverrideId()) {
      this.allItems.set([]);
      return;
    }

    this.loading.set(true);
    this.errorMessage.set(null);
    try {
      const rows = await firstValueFrom(this.masterDataApi.listMetadata(undefined, true));
      this.allItems.set(rows);
    } catch (err) {
      this.errorMessage.set(this.extractMessage(err, 'Failed to load custom metadata'));
    } finally {
      this.loading.set(false);
    }
  }

  startEdit(row: CustomMetadataRecord): void {
    this.editingId.set(row.id);
    this.metaForm.patchValue({
      metaValue: row.metaValue,
      parentId: row.parentId ?? '',
    });
    this.errorMessage.set(null);
    this.successMessage.set(null);
  }

  resetForm(): void {
    this.editingId.set(null);
    this.metaForm.reset({ metaValue: '', parentId: '' });
  }

  async onSubmit(): Promise<void> {
    this.metaForm.markAllAsTouched();
    const raw = this.metaForm.getRawValue();
    if (this.metaForm.invalid || (this.requiresParent() && !raw.parentId)) {
      this.errorMessage.set(
        this.requiresParent() && !raw.parentId
          ? `Select a parent ${this.parentKeyLabel()} before saving.`
          : 'Enter a valid metadata value.',
      );
      return;
    }

    this.saving.set(true);
    this.errorMessage.set(null);
    this.successMessage.set(null);

    try {
      const editId = this.editingId();
      if (editId) {
        await firstValueFrom(
          this.masterDataApi.updateMetadata(editId, {
            metaValue: raw.metaValue.trim(),
            parentId: this.requiresParent() ? raw.parentId : null,
          }),
        );
        this.successMessage.set('Metadata entry updated.');
      } else {
        await firstValueFrom(
          this.masterDataApi.createMetadata({
            metaKey: this.activeKey(),
            metaValue: raw.metaValue.trim(),
            parentId: this.requiresParent() ? raw.parentId : undefined,
          }),
        );
        this.successMessage.set('Metadata entry created.');
      }
      this.resetForm();
      await this.loadMetadata();
    } catch (err) {
      this.errorMessage.set(this.extractMessage(err, 'Unable to save metadata entry'));
    } finally {
      this.saving.set(false);
    }
  }

  async toggleActive(row: CustomMetadataRecord): Promise<void> {
    this.errorMessage.set(null);
    try {
      await firstValueFrom(
        this.masterDataApi.updateMetadata(row.id, { isActive: !row.isActive }),
      );
      await this.loadMetadata();
    } catch (err) {
      this.errorMessage.set(this.extractMessage(err, 'Unable to toggle status'));
    }
  }

  async deleteRow(row: CustomMetadataRecord): Promise<void> {
    this.errorMessage.set(null);
    try {
      await firstValueFrom(this.masterDataApi.deleteMetadata(row.id));
      this.successMessage.set(`Deleted "${row.metaValue}".`);
      await this.loadMetadata();
    } catch (err) {
      this.errorMessage.set(this.extractMessage(err, 'Unable to delete metadata'));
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
