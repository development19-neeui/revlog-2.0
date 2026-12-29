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
import {
  METADATA_DELETE_CONFLICT_MESSAGE,
  METADATA_KEY_LABELS,
  METADATA_KEYS,
  type CustomMetadataRecord,
  type MetadataGroupSettingDto,
  type MetadataKey,
} from '@revlog/shared-types';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { MasterDataApiService } from '../../../core/services/master-data-api.service';

export function resolveGroupAlias(
  groups: readonly MetadataGroupSettingDto[],
  key: MetadataKey,
): string {
  const found = groups.find((g) => g.metaKey === key);
  return found?.aliasLabel?.trim() || METADATA_KEY_LABELS[key];
}

export function filterReasonsByReturnType(
  items: readonly CustomMetadataRecord[],
  returnTypeId: string,
): CustomMetadataRecord[] {
  if (!returnTypeId) {
    return [];
  }
  return items.filter(
    (item) =>
      item.metaKey === 'RETURN_REASON' &&
      item.isActive &&
      item.parentId === returnTypeId,
  );
}

@Component({
  selector: 'app-admin-metadata',
  standalone: true,
  imports: [ReactiveFormsModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="space-y-6">
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 class="font-display text-headline-lg text-primary">
            Custom Metadata & Group Aliases
          </h1>
          <p class="mt-1 text-body-md text-secondary">
            Manage all 9 brand-scoped metadata groups, custom terminology aliases, usage
            descriptions, Return Type → Reason → Sub-Reason cascades, and non-overlapping
            Return Value slabs.
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          @if (!authService.isReadOnlyBrandView()) {
            <button
              type="button"
              (click)="openAliasModal()"
              class="rl-btn-secondary"
            >
              <span class="material-symbols-outlined text-[18px] text-accent" aria-hidden="true">
                edit_note
              </span>
              <span>Edit Group Alias</span>
            </button>
          }

          <button
            type="button"
            [disabled]="loading()"
            (click)="loadAll()"
            class="rl-btn-secondary"
          >
            <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
              refresh
            </span>
            <span>{{ loading() ? 'Refreshing...' : 'Refresh' }}</span>
          </button>
        </div>
      </div>

      <!-- 9 Metadata Group Pill Tabs (Displaying Custom Group Aliases) -->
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
            <span>{{ groupLabel(key) }}</span>
            <span class="font-mono text-mono-sm opacity-80">
              {{ countForKey(key) }}
            </span>
          </button>
        }
      </div>

      <!-- Delete Conflict Banner with 1-Click Deactivate Action -->
      @if (blockedDeleteTarget(); as blocked) {
        <div
          role="alert"
          class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-status-warn bg-status-warn-bg p-4 text-body-md text-status-warn-fg"
        >
          <div class="flex items-start gap-2.5">
            <span class="material-symbols-outlined mt-0.5 text-[20px]" aria-hidden="true">
              warning
            </span>
            <div>
              <p class="font-semibold">{{ deleteConflictMessage() }}</p>
              <p class="mt-0.5 text-body-sm">
                "{{ blocked.metaValue }}" is referenced by existing records. Deactivate it
                instead to hide it from new selections while preserving historical links.
              </p>
            </div>
          </div>

          <div class="flex items-center gap-2">
            @if (blocked.isActive && !authService.isReadOnlyBrandView()) {
              <button
                type="button"
                (click)="deactivateBlockedRow(blocked)"
                class="rl-btn-primary px-4 py-2 text-label-sm"
              >
                Deactivate Instead
              </button>
            }
            <button
              type="button"
              (click)="blockedDeleteTarget.set(null)"
              class="rl-btn-secondary px-3.5 py-1.5 text-label-sm"
            >
              Dismiss
            </button>
          </div>
        </div>
      }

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
            <div>
              <h2 class="font-display text-headline-sm text-primary">
                {{ editingId() ? 'Edit' : 'Add' }} {{ groupLabel(activeKey()) }}
              </h2>
              <p class="text-body-sm text-muted">
                Canonical key: <span class="font-mono">{{ activeKey() }}</span>
              </p>
            </div>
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

          <!-- Cascading Parent Selectors -->
          @if (activeKey() === 'RETURN_REASON') {
            <div class="grid gap-4 sm:grid-cols-2">
              <div>
                <label for="parentReturnType" class="rl-label">
                  1. Select {{ groupLabel('RETURN_TYPE') }} *
                </label>
                <select
                  id="parentReturnType"
                  formControlName="parentId"
                  class="rl-input mt-1.5"
                >
                  <option value="">-- Select {{ groupLabel('RETURN_TYPE') }} --</option>
                  @for (rt of activeReturnTypes(); track rt.id) {
                    <option [value]="rt.id">{{ rt.metaValue }}</option>
                  }
                </select>
                @if (activeReturnTypes().length === 0) {
                  <p class="mt-1 text-body-sm text-status-warn">
                    Create at least one active {{ groupLabel('RETURN_TYPE') }} first.
                  </p>
                }
              </div>
            </div>
          } @else if (activeKey() === 'RETURN_SUB_REASON') {
            <div class="grid gap-4 sm:grid-cols-2">
              <div>
                <label for="cascadeReturnType" class="rl-label">
                  1. Select {{ groupLabel('RETURN_TYPE') }} *
                </label>
                <select
                  id="cascadeReturnType"
                  [ngModel]="selectedCascadeReturnTypeId()"
                  [ngModelOptions]="{ standalone: true }"
                  (ngModelChange)="onCascadeReturnTypeChange($event)"
                  class="rl-input mt-1.5"
                >
                  <option value="">-- Select {{ groupLabel('RETURN_TYPE') }} --</option>
                  @for (rt of activeReturnTypes(); track rt.id) {
                    <option [value]="rt.id">{{ rt.metaValue }}</option>
                  }
                </select>
              </div>

              <div>
                <label for="cascadeReturnReason" class="rl-label">
                  2. Select {{ groupLabel('RETURN_REASON') }} *
                </label>
                <select
                  id="cascadeReturnReason"
                  formControlName="parentId"
                  class="rl-input mt-1.5"
                >
                  <option value="">
                    -- Select {{ groupLabel('RETURN_REASON') }} --
                  </option>
                  @for (reason of cascadedReturnReasons(); track reason.id) {
                    <option [value]="reason.id">{{ reason.metaValue }}</option>
                  }
                </select>
                @if (selectedCascadeReturnTypeId() && cascadedReturnReasons().length === 0) {
                  <p class="mt-1 text-body-sm text-status-warn">
                    No active {{ groupLabel('RETURN_REASON') }} entries under the selected
                    {{ groupLabel('RETURN_TYPE') }}.
                  </p>
                }
              </div>
            </div>
          }

          <!-- Value, Slab Range (for RETURN_VALUE), and Description -->
          <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div class="sm:col-span-1">
              <label for="metaValue" class="rl-label">
                {{ activeKey() === 'RETURN_SUB_REASON' ? '3. Sub-Reason Label *' : 'Label / Value *' }}
              </label>
              <input
                id="metaValue"
                type="text"
                formControlName="metaValue"
                [placeholder]="placeholderForKey()"
                class="rl-input mt-1.5"
              />
            </div>

            @if (activeKey() === 'RETURN_VALUE') {
              <div>
                <label for="minValue" class="rl-label">Min Value (≥ 0) *</label>
                <input
                  id="minValue"
                  type="number"
                  min="0"
                  step="0.01"
                  formControlName="minValue"
                  placeholder="0"
                  class="rl-input mt-1.5 font-mono"
                />
              </div>

              <div>
                <label for="maxValue" class="rl-label">
                  Max Value (Blank = Unbounded)
                </label>
                <input
                  id="maxValue"
                  type="number"
                  min="0"
                  step="0.01"
                  formControlName="maxValue"
                  placeholder="e.g., 50000"
                  class="rl-input mt-1.5 font-mono"
                />
              </div>
            }

            <div
              [class]="
                activeKey() === 'RETURN_VALUE'
                  ? 'sm:col-span-2 lg:col-span-1'
                  : 'sm:col-span-1 lg:col-span-2'
              "
            >
              <label for="metaDescription" class="rl-label">
                Description (Usage Guidance)
              </label>
              <input
                id="metaDescription"
                type="text"
                formControlName="description"
                placeholder="Explain where/when operators choose this option"
                class="rl-input mt-1.5"
              />
            </div>

            @if (activeKey() !== 'RETURN_VALUE') {
              <div class="flex items-end">
                <button
                  type="submit"
                  [disabled]="saving()"
                  class="rl-btn-primary w-full sm:w-auto"
                >
                  <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                    {{ editingId() ? 'save' : 'add' }}
                  </span>
                  <span>
                    {{ saving() ? 'Saving...' : editingId() ? 'Update' : 'Add Entry' }}
                  </span>
                </button>
              </div>
            }
          </div>

          @if (activeKey() === 'RETURN_VALUE') {
            <div class="flex justify-end">
              <button
                type="submit"
                [disabled]="saving()"
                class="rl-btn-primary"
              >
                <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                  {{ editingId() ? 'save' : 'add' }}
                </span>
                <span>
                  {{ saving() ? 'Saving...' : editingId() ? 'Update Slab' : 'Add Return Value Slab' }}
                </span>
              </button>
            </div>
          }
        </form>
      }

      <!-- Metadata Table -->
      <div class="rl-table-wrap">
        <table class="min-w-full divide-y divide-border">
          <thead class="bg-elevated">
            <tr>
              <th class="rl-th">{{ groupLabel(activeKey()) }}</th>
              @if (activeKey() === 'RETURN_REASON') {
                <th class="rl-th">{{ groupLabel('RETURN_TYPE') }}</th>
              }
              @if (activeKey() === 'RETURN_SUB_REASON') {
                <th class="rl-th">{{ groupLabel('RETURN_TYPE') }}</th>
                <th class="rl-th">{{ groupLabel('RETURN_REASON') }}</th>
              }
              @if (activeKey() === 'RETURN_VALUE') {
                <th class="rl-th">Slab Range</th>
              }
              <th class="rl-th">Description</th>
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
                @if (activeKey() === 'RETURN_REASON') {
                  <td class="rl-td text-body-md text-secondary">
                    {{ row.returnTypeValue ?? row.parentValue ?? '—' }}
                  </td>
                }
                @if (activeKey() === 'RETURN_SUB_REASON') {
                  <td class="rl-td text-body-md text-secondary">
                    {{ row.returnTypeValue ?? '—' }}
                  </td>
                  <td class="rl-td text-body-md text-primary">
                    {{ row.parentReasonValue ?? row.parentValue ?? '—' }}
                  </td>
                }
                @if (activeKey() === 'RETURN_VALUE') {
                  <td class="rl-td font-mono text-mono-sm text-primary">
                    {{ formatSlabRange(row) }}
                  </td>
                }
                <td class="rl-td max-w-xs text-body-sm text-secondary">
                  {{ row.description ?? '—' }}
                </td>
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
                  colspan="7"
                  class="px-4 py-10 text-center text-body-md text-muted"
                >
                  {{
                    loading()
                      ? 'Loading metadata...'
                      : 'No entries configured for ' + groupLabel(activeKey()) + ' yet.'
                  }}
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>

      <!-- Group Alias Customization Modal -->
      @if (aliasModalOpen()) {
        <div
          role="dialog"
          aria-modal="true"
          class="fixed inset-0 z-50 flex items-center justify-center bg-app/80 p-4 backdrop-blur-sm"
        >
          <div class="rl-card w-full max-w-md space-y-4 shadow-modal sm:p-7">
            <div>
              <h2 class="font-display text-headline-md text-primary">
                Customize Group Alias
              </h2>
              <p class="mt-1 text-body-sm text-secondary">
                Rename <span class="font-mono">{{ activeKey() }}</span> across Admin
                forms, tables, and Tracker screens for your brand (e.g., rename
                "Regions" to "Belts" or "Zones").
              </p>
            </div>

            <div>
              <label for="aliasInput" class="rl-label">Display Alias *</label>
              <input
                id="aliasInput"
                type="text"
                [(ngModel)]="aliasDraft"
                maxlength="80"
                placeholder="Enter custom group label"
                class="rl-input mt-1.5"
              />
            </div>

            <div class="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                (click)="aliasModalOpen.set(false)"
                class="rl-btn-secondary"
              >
                Cancel
              </button>
              <button
                type="button"
                [disabled]="savingAlias() || !aliasDraft.trim()"
                (click)="onSaveAlias()"
                class="rl-btn-primary"
              >
                {{ savingAlias() ? 'Saving...' : 'Save Alias' }}
              </button>
            </div>
          </div>
        </div>
      }
    </section>
  `,
})
export class AdminMetadataComponent implements OnInit {
  readonly authService = inject(AuthService);
  private readonly masterDataApi = inject(MasterDataApiService);

  readonly metaKeys: readonly MetadataKey[] = METADATA_KEYS;

  readonly activeKey = signal<MetadataKey>('REGION');
  readonly groupSettings = signal<MetadataGroupSettingDto[]>([]);
  readonly allItems = signal<CustomMetadataRecord[]>([]);
  readonly selectedCascadeReturnTypeId = signal<string>('');

  readonly loading = signal<boolean>(false);
  readonly saving = signal<boolean>(false);
  readonly editingId = signal<string | null>(null);
  readonly errorMessage = signal<string | null>(null);
  readonly successMessage = signal<string | null>(null);

  readonly blockedDeleteTarget = signal<CustomMetadataRecord | null>(null);
  readonly deleteConflictMessage = signal<string>(METADATA_DELETE_CONFLICT_MESSAGE);

  readonly aliasModalOpen = signal<boolean>(false);
  readonly savingAlias = signal<boolean>(false);
  aliasDraft = '';

  readonly metaForm = new FormGroup({
    metaValue: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(120)],
    }),
    description: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(500)],
    }),
    parentId: new FormControl('', { nonNullable: true }),
    minValue: new FormControl<string>('0', { nonNullable: true }),
    maxValue: new FormControl<string>('', { nonNullable: true }),
  });

  readonly activeReturnTypes = computed<CustomMetadataRecord[]>(() =>
    this.allItems().filter(
      (item) => item.metaKey === 'RETURN_TYPE' && item.isActive,
    ),
  );

  readonly cascadedReturnReasons = computed<CustomMetadataRecord[]>(() =>
    filterReasonsByReturnType(
      this.allItems(),
      this.selectedCascadeReturnTypeId(),
    ),
  );

  readonly currentRows = computed<CustomMetadataRecord[]>(() =>
    this.allItems().filter((item) => item.metaKey === this.activeKey()),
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

  groupLabel(key: MetadataKey): string {
    return resolveGroupAlias(this.groupSettings(), key);
  }

  selectKey(key: MetadataKey): void {
    this.activeKey.set(key);
    this.resetForm();
    this.errorMessage.set(null);
    this.successMessage.set(null);
    this.blockedDeleteTarget.set(null);
  }

  countForKey(key: MetadataKey): number {
    return this.allItems().filter((item) => item.metaKey === key).length;
  }

  onCascadeReturnTypeChange(returnTypeId: string): void {
    this.selectedCascadeReturnTypeId.set(returnTypeId);
    this.metaForm.controls.parentId.setValue('');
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
      case 'PRODUCT_TYPE':
        return 'e.g., Power Tool, Hand Tool';
      case 'PRODUCT_GROUP':
        return 'e.g., Cordless 18V, Industrial';
      case 'PRODUCT_CATEGORY':
        return 'e.g., Drills & Drivers, Grinders';
      case 'PURCHASE_DURATION':
        return 'e.g., < 6 Months, 6 - 12 Months';
      case 'RETURN_VALUE':
        return 'e.g., Up to 50K, 50K - 1L';
    }
  }

  formatSlabRange(row: CustomMetadataRecord): string {
    const min = row.meta['min_value'];
    const max = row.meta['max_value'];
    if (typeof min !== 'number') {
      return '—';
    }
    return max === null || max === undefined
      ? `${min.toLocaleString()} + (Unbounded)`
      : `${min.toLocaleString()} – ${Number(max).toLocaleString()}`;
  }

  async loadAll(): Promise<void> {
    if (this.authService.isSuperAdmin() && !this.authService.selectedBrandOverrideId()) {
      this.allItems.set([]);
      this.groupSettings.set([]);
      return;
    }

    this.loading.set(true);
    this.errorMessage.set(null);
    try {
      const [groups, rows] = await Promise.all([
        firstValueFrom(this.masterDataApi.listGroupSettings()),
        firstValueFrom(this.masterDataApi.listMetadata(undefined, true)),
      ]);
      this.groupSettings.set(groups);
      this.allItems.set(rows);
    } catch (err) {
      this.errorMessage.set(this.extractMessage(err, 'Failed to load custom metadata'));
    } finally {
      this.loading.set(false);
    }
  }

  openAliasModal(): void {
    this.aliasDraft = this.groupLabel(this.activeKey());
    this.aliasModalOpen.set(true);
  }

  async onSaveAlias(): Promise<void> {
    const trimmed = this.aliasDraft.trim();
    if (!trimmed) {
      return;
    }
    this.savingAlias.set(true);
    this.errorMessage.set(null);
    try {
      const updated = await firstValueFrom(
        this.masterDataApi.updateGroupAlias(this.activeKey(), trimmed),
      );
      this.groupSettings.update((list) =>
        list.map((g) => (g.metaKey === updated.metaKey ? updated : g)),
      );
      this.aliasModalOpen.set(false);
      this.successMessage.set(`Updated group alias to "${updated.aliasLabel}".`);
    } catch (err) {
      this.errorMessage.set(this.extractMessage(err, 'Unable to update group alias'));
    } finally {
      this.savingAlias.set(false);
    }
  }

  startEdit(row: CustomMetadataRecord): void {
    this.editingId.set(row.id);
    if (row.metaKey === 'RETURN_SUB_REASON' && row.returnTypeId) {
      this.selectedCascadeReturnTypeId.set(row.returnTypeId);
    }
    const minVal =
      typeof row.meta['min_value'] === 'number' ? String(row.meta['min_value']) : '0';
    const maxVal =
      typeof row.meta['max_value'] === 'number' ? String(row.meta['max_value']) : '';

    this.metaForm.patchValue({
      metaValue: row.metaValue,
      description: row.description ?? '',
      parentId: row.parentId ?? '',
      minValue: minVal,
      maxValue: maxVal,
    });
    this.errorMessage.set(null);
    this.successMessage.set(null);
  }

  resetForm(): void {
    this.editingId.set(null);
    this.selectedCascadeReturnTypeId.set('');
    this.metaForm.reset({
      metaValue: '',
      description: '',
      parentId: '',
      minValue: '0',
      maxValue: '',
    });
  }

  async onSubmit(): Promise<void> {
    this.metaForm.markAllAsTouched();
    const raw = this.metaForm.getRawValue();
    const key = this.activeKey();
    const needsParent = key === 'RETURN_REASON' || key === 'RETURN_SUB_REASON';

    if (this.metaForm.invalid || (needsParent && !raw.parentId)) {
      this.errorMessage.set(
        needsParent && !raw.parentId
          ? 'Select the parent classification before saving.'
          : 'Enter a valid metadata label.',
      );
      return;
    }

    let metaPayload: Record<string, unknown> | undefined;
    if (key === 'RETURN_VALUE') {
      const minNum = Number(raw.minValue);
      const maxStr = String(raw.maxValue ?? '').trim();
      const maxNum = maxStr === '' ? null : Number(maxStr);

      if (!Number.isFinite(minNum) || minNum < 0) {
        this.errorMessage.set('Min Value must be a valid number >= 0.');
        return;
      }
      if (maxNum !== null && (!Number.isFinite(maxNum) || maxNum <= minNum)) {
        this.errorMessage.set(
          'Max Value must be left blank (unbounded) or strictly greater than Min Value.',
        );
        return;
      }
      metaPayload = { min_value: minNum, max_value: maxNum };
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
            description: raw.description.trim() || null,
            parentId: needsParent ? raw.parentId : null,
            ...(metaPayload ? { meta: metaPayload } : {}),
          }),
        );
        this.successMessage.set('Metadata entry updated.');
      } else {
        await firstValueFrom(
          this.masterDataApi.createMetadata({
            metaKey: key,
            metaValue: raw.metaValue.trim(),
            description: raw.description.trim() || undefined,
            parentId: needsParent ? raw.parentId : undefined,
            meta: metaPayload,
          }),
        );
        this.successMessage.set('Metadata entry created.');
      }
      this.resetForm();
      await this.loadAll();
    } catch (err) {
      this.errorMessage.set(this.extractMessage(err, 'Unable to save metadata entry'));
    } finally {
      this.saving.set(false);
    }
  }

  async toggleActive(row: CustomMetadataRecord): Promise<void> {
    this.errorMessage.set(null);
    try {
      await firstValueFrom(this.masterDataApi.toggleMetadataActive(row.id));
      await this.loadAll();
    } catch (err) {
      this.errorMessage.set(this.extractMessage(err, 'Unable to toggle status'));
    }
  }

  async deactivateBlockedRow(row: CustomMetadataRecord): Promise<void> {
    await this.toggleActive(row);
    this.blockedDeleteTarget.set(null);
    this.successMessage.set(`Deactivated "${row.metaValue}".`);
  }

  async deleteRow(row: CustomMetadataRecord): Promise<void> {
    this.errorMessage.set(null);
    this.blockedDeleteTarget.set(null);
    try {
      await firstValueFrom(this.masterDataApi.deleteMetadata(row.id));
      this.successMessage.set(`Deleted "${row.metaValue}".`);
      await this.loadAll();
    } catch (err) {
      if (this.isConflictError(err)) {
        this.deleteConflictMessage.set(
          this.extractMessage(err, METADATA_DELETE_CONFLICT_MESSAGE),
        );
        this.blockedDeleteTarget.set(row);
        return;
      }
      this.errorMessage.set(this.extractMessage(err, 'Unable to delete metadata'));
    }
  }

  private isConflictError(err: unknown): boolean {
    if (typeof err === 'object' && err !== null && 'status' in err) {
      return (err as { status?: number }).status === 409;
    }
    return false;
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
