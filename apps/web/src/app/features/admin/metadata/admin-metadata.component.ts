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
  type MasterStatusFilter,
  type MetadataGroupSettingDto,
  type MetadataKey,
} from '@revlog/shared-types';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { MasterDataApiService } from '../../../core/services/master-data-api.service';
import { FilterDrawerComponent } from '../../../shared/components/filter-drawer/filter-drawer.component';
import { SkeletonComponent } from '../../../shared/components/skeleton/skeleton.component';

export interface MetadataSidebarSection {
  title: string;
  keys: readonly MetadataKey[];
}

export const METADATA_SIDEBAR_SECTIONS: readonly MetadataSidebarSection[] = [
  {
    title: 'Organization',
    keys: ['REGION'],
  },
  {
    title: 'Return Classification',
    keys: [
      'RETURN_TYPE',
      'RETURN_REASON',
      'RETURN_SUB_REASON',
      'PURCHASE_DURATION',
      'RETURN_VALUE',
    ],
  },
  {
    title: 'Product Catalog',
    keys: ['PRODUCT_TYPE', 'PRODUCT_GROUP', 'PRODUCT_CATEGORY'],
  },
] as const;

export interface MetadataFilterCriteria {
  status: MasterStatusFilter;
  returnTypeId: string;
  returnReasonId: string;
}

export function createEmptyMetadataFilters(): MetadataFilterCriteria {
  return {
    status: 'ALL',
    returnTypeId: '',
    returnReasonId: '',
  };
}

export function countActiveMetadataFilters(
  filters: MetadataFilterCriteria,
  activeKey: MetadataKey,
): number {
  let count = 0;
  if (filters.status !== 'ALL') count += 1;
  if (
    (activeKey === 'RETURN_REASON' || activeKey === 'RETURN_SUB_REASON') &&
    filters.returnTypeId
  ) {
    count += 1;
  }
  if (activeKey === 'RETURN_SUB_REASON' && filters.returnReasonId) {
    count += 1;
  }
  return count;
}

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
  imports: [
    ReactiveFormsModule,
    FormsModule,
    FilterDrawerComponent,
    SkeletonComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="space-y-6">
      <div>
        <h1 class="font-display text-headline-lg text-primary">
          Custom Metadata & Group Aliases
        </h1>
        <p class="mt-1 text-body-md text-secondary">
          Manage all 9 brand-scoped metadata groups, custom terminology aliases, usage
          descriptions, Return Type &rarr; Reason &rarr; Sub-Reason cascades, and
          non-overlapping Return Value slabs.
        </p>
      </div>

      <!-- Mobile / Tablet Collapsible Group Switcher (< lg) -->
      <div class="lg:hidden">
        <label for="mobileMetaGroupSelect" class="rl-label">
          Metadata Group
        </label>
        @if (loading() && allItems().length === 0) {
          <div class="mt-1.5"><app-skeleton variant="select" /></div>
        } @else {
          <select
            id="mobileMetaGroupSelect"
            aria-label="Select Metadata Group"
            [ngModel]="activeKey()"
            (ngModelChange)="selectKey($event)"
            class="rl-input mt-1.5"
          >
            @for (section of sidebarSections; track section.title) {
              <optgroup [label]="section.title">
                @for (key of section.keys; track key) {
                  <option [value]="key">
                    {{ groupLabel(key) }} ({{ activeCountForKey(key) }} active)
                  </option>
                }
              </optgroup>
            }
          </select>
        }
      </div>

      <!-- Desktop 2-Column Layout: Left Grouped Rail (~250px) + Right Uniform Directory Panel -->
      <div class="flex flex-col gap-6 lg:flex-row lg:items-start">
        <!-- Left Vertical Grouped Rail (Desktop >= lg) -->
        <aside
          aria-label="Metadata Groups Sidebar"
          data-testid="metadata-grouped-sidebar"
          class="hidden w-[250px] shrink-0 rounded-xl border border-border bg-surface p-3 shadow-card lg:block"
        >
          @if (loading() && allItems().length === 0) {
            <app-skeleton variant="sidebar" />
          } @else {
            <div class="space-y-5">
              @for (section of sidebarSections; track section.title) {
                <div>
                  <p class="px-3 pb-1.5 text-label-sm font-semibold uppercase tracking-wider text-muted">
                    {{ section.title }}
                  </p>
                  <div class="space-y-1">
                    @for (key of section.keys; track key) {
                      <button
                        type="button"
                        [attr.data-testid]="'metadata-nav-' + key"
                        (click)="selectKey(key)"
                        [class]="
                          activeKey() === key
                            ? 'flex min-h-touch w-full items-center justify-between gap-2 rounded-lg bg-brand px-3 py-2 text-left text-label-sm font-semibold text-brand-contrast transition duration-state'
                            : 'flex min-h-touch w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-label-sm font-medium text-secondary transition duration-state hover:bg-elevated hover:text-primary'
                        "
                      >
                        <span class="truncate">{{ groupLabel(key) }}</span>
                        <span
                          [class]="
                            activeKey() === key
                              ? 'rounded-full bg-surface/20 px-2 py-0.5 font-mono text-mono-sm text-brand-contrast'
                              : 'rounded-full bg-elevated px-2 py-0.5 font-mono text-mono-sm text-muted'
                          "
                        >
                          {{ activeCountForKey(key) }}
                        </span>
                      </button>
                    }
                  </div>
                </div>
              }
            </div>
          }
        </aside>

        <!-- Right Uniform Directory Panel -->
        <div class="min-w-0 flex-1 space-y-4">
          <!-- Selected Group Header + Edit Group Alias -->
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2
                data-testid="selected-metadata-group-title"
                class="font-display text-headline-md text-primary"
              >
                {{ groupLabel(activeKey()) }}
              </h2>
              <p class="mt-0.5 text-body-sm text-muted">
                Canonical key: <span class="font-mono">{{ activeKey() }}</span>
              </p>
            </div>

            @if (!authService.isReadOnlyBrandView()) {
              <button
                type="button"
                data-testid="edit-group-alias-btn"
                (click)="openAliasModal()"
                class="rl-btn-secondary px-4 text-label-sm"
              >
                <span class="material-symbols-outlined text-[18px] text-accent" aria-hidden="true">
                  edit_note
                </span>
                <span>Edit Group Alias</span>
              </button>
            }
          </div>

          <!-- Delete Conflict Banner with 1-Click Deactivate Action -->
          @if (blockedDeleteTarget(); as blocked) {
            <div
              role="alert"
              data-testid="metadata-delete-conflict-banner"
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
              <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                error
              </span>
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

          <!-- Uniform Directory Card -->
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
                    aria-label="Search metadata entries"
                    [ngModel]="searchQuery()"
                    (ngModelChange)="searchQuery.set($event)"
                    [placeholder]="'Search ' + groupLabel(activeKey()) + '...'"
                    class="min-h-touch w-full rounded-full border border-border bg-elevated pl-10 pr-4 text-body-md text-primary placeholder:text-muted focus:border-accent focus:bg-surface focus:outline-none"
                  />
                </div>

                <button
                  type="button"
                  data-testid="open-metadata-filter-btn"
                  (click)="openFilterDrawer()"
                  class="rl-btn-secondary px-3.5 text-label-sm"
                >
                  <span class="material-symbols-outlined text-[18px] text-accent" aria-hidden="true">
                    tune
                  </span>
                  <span>Filter</span>
                  @if (activeFilterCount() > 0) {
                    <span
                      data-testid="metadata-filter-badge"
                      class="rl-badge-info font-mono text-mono-sm"
                    >
                      {{ activeFilterCount() }}
                    </span>
                  }
                </button>

                <span class="rl-badge-neutral font-mono text-mono-sm">
                  {{ filteredRows().length }} Item(s)
                </span>
              </div>

              @if (!authService.isReadOnlyBrandView()) {
                <button
                  type="button"
                  data-testid="open-add-metadata-btn"
                  (click)="openCreateModal()"
                  class="rl-btn-primary text-label-sm"
                >
                  <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                    add
                  </span>
                  <span>Add {{ groupLabel(activeKey()) }}</span>
                </button>
              }
            </div>

            <div class="rl-table-wrap rounded-t-none border-0 shadow-none">
              @if (loading()) {
                <app-skeleton
                  variant="table"
                  [rows]="5"
                  [columns]="tableColumnCount()"
                />
              } @else {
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
                    @for (row of filteredRows(); track row.id) {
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
                            <span>{{ row.isActive ? 'Active' : 'Inactive' }}</span>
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
                          [attr.colspan]="tableColumnCount()"
                          class="px-4 py-10 text-center text-body-md text-muted"
                        >
                          No entries configured for {{ groupLabel(activeKey()) }} matching current filters.
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              }
            </div>
          </div>
        </div>
      </div>

      <!-- Metadata Right-Side Filter Drawer -->
      <app-filter-drawer
        [open]="filterDrawerOpen()"
        [title]="'Filter ' + groupLabel(activeKey())"
        subtitle="Filter entries by status and parent classification."
        [activeCount]="activeFilterCount()"
        (closed)="filterDrawerOpen.set(false)"
        (applied)="applyFilters()"
        (cleared)="clearFilters()"
      >
        <div>
          <label for="metaFltStatus" class="rl-label">Status</label>
          <select
            id="metaFltStatus"
            [ngModel]="draftFilters().status"
            (ngModelChange)="patchDraftFilter('status', $event)"
            class="rl-input mt-1.5"
          >
            <option value="ALL">All Statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
          </select>
        </div>

        @if (activeKey() === 'RETURN_REASON' || activeKey() === 'RETURN_SUB_REASON') {
          <div>
            <label for="metaFltReturnType" class="rl-label">
              {{ groupLabel('RETURN_TYPE') }}
            </label>
            <select
              id="metaFltReturnType"
              [ngModel]="draftFilters().returnTypeId"
              (ngModelChange)="onDraftReturnTypeFilterChange($event)"
              class="rl-input mt-1.5"
            >
              <option value="">All {{ groupLabel('RETURN_TYPE') }}</option>
              @for (rt of activeReturnTypes(); track rt.id) {
                <option [value]="rt.id">{{ rt.metaValue }}</option>
              }
            </select>
          </div>
        }

        @if (activeKey() === 'RETURN_SUB_REASON') {
          <div>
            <label for="metaFltReturnReason" class="rl-label">
              {{ groupLabel('RETURN_REASON') }}
            </label>
            <select
              id="metaFltReturnReason"
              [ngModel]="draftFilters().returnReasonId"
              (ngModelChange)="patchDraftFilter('returnReasonId', $event)"
              class="rl-input mt-1.5"
            >
              <option value="">All {{ groupLabel('RETURN_REASON') }}</option>
              @for (rr of drawerFilterReasons(); track rr.id) {
                <option [value]="rr.id">{{ rr.metaValue }}</option>
              }
            </select>
          </div>
        }
      </app-filter-drawer>

      <!-- Add / Edit Metadata Modal -->
      @if (formModalOpen()) {
        <div
          role="dialog"
          aria-modal="true"
          data-testid="metadata-form-modal"
          class="fixed inset-0 z-50 flex items-center justify-center bg-app/80 p-4 backdrop-blur-sm"
        >
          <form
            [formGroup]="metaForm"
            (ngSubmit)="onSubmit()"
            class="rl-card max-h-[90vh] w-full max-w-xl space-y-4 overflow-y-auto shadow-modal sm:p-7"
          >
            <div class="flex items-start justify-between gap-3">
              <div>
                <h2 class="font-display text-headline-md text-primary">
                  {{ editingId() ? 'Edit' : 'Add' }} {{ groupLabel(activeKey()) }}
                </h2>
                <p class="mt-0.5 text-body-sm text-muted">
                  Canonical key: <span class="font-mono">{{ activeKey() }}</span>
                </p>
              </div>
              <button
                type="button"
                (click)="closeFormModal()"
                class="rl-btn-secondary px-3.5 py-1 text-label-sm"
              >
                Close
              </button>
            </div>

            @if (modalError()) {
              <div
                role="alert"
                class="rounded-lg border border-status-danger bg-status-danger-bg p-3 text-body-sm font-semibold text-status-danger-fg"
              >
                {{ modalError() }}
              </div>
            }

            @if (activeKey() === 'RETURN_REASON') {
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

            <div>
              <label for="metaValue" class="rl-label">
                {{
                  activeKey() === 'RETURN_SUB_REASON'
                    ? '3. Sub-Reason Label *'
                    : 'Label / Value *'
                }}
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
              <div class="grid gap-4 sm:grid-cols-2">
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
              </div>
            }

            <div>
              <label for="metaDescription" class="rl-label">
                Description (Usage Guidance)
              </label>
              <textarea
                id="metaDescription"
                rows="2"
                formControlName="description"
                placeholder="Explain where/when operators choose this option"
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
                data-testid="save-metadata-btn"
                [disabled]="saving()"
                class="rl-btn-primary"
              >
                {{
                  saving()
                    ? 'Saving...'
                    : editingId()
                      ? 'Save Changes'
                      : 'Create Entry'
                }}
              </button>
            </div>
          </form>
        </div>
      }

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
  readonly sidebarSections = METADATA_SIDEBAR_SECTIONS;

  readonly activeKey = signal<MetadataKey>('REGION');
  readonly groupSettings = signal<MetadataGroupSettingDto[]>([]);
  readonly allItems = signal<CustomMetadataRecord[]>([]);
  readonly selectedCascadeReturnTypeId = signal<string>('');

  readonly searchQuery = signal<string>('');
  readonly filterDrawerOpen = signal<boolean>(false);
  readonly appliedFilters = signal<MetadataFilterCriteria>(
    createEmptyMetadataFilters(),
  );
  readonly draftFilters = signal<MetadataFilterCriteria>(
    createEmptyMetadataFilters(),
  );

  readonly loading = signal<boolean>(false);
  readonly saving = signal<boolean>(false);
  readonly formModalOpen = signal<boolean>(false);
  readonly editingId = signal<string | null>(null);
  readonly modalError = signal<string | null>(null);
  readonly errorMessage = signal<string | null>(null);
  readonly successMessage = signal<string | null>(null);
  private initialLoadStarted = false;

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

  readonly activeReturnReasons = computed<CustomMetadataRecord[]>(() =>
    this.allItems().filter(
      (item) => item.metaKey === 'RETURN_REASON' && item.isActive,
    ),
  );

  readonly cascadedReturnReasons = computed<CustomMetadataRecord[]>(() =>
    filterReasonsByReturnType(
      this.allItems(),
      this.selectedCascadeReturnTypeId(),
    ),
  );

  readonly drawerFilterReasons = computed<CustomMetadataRecord[]>(() => {
    const rt = this.draftFilters().returnTypeId;
    return rt
      ? filterReasonsByReturnType(this.allItems(), rt)
      : this.activeReturnReasons();
  });

  readonly activeFilterCount = computed<number>(() =>
    countActiveMetadataFilters(this.appliedFilters(), this.activeKey()),
  );

  readonly tableColumnCount = computed<number>(() => {
    const key = this.activeKey();
    let cols = 3; // Value, Description, Status
    if (key === 'RETURN_REASON' || key === 'RETURN_VALUE') cols += 1;
    if (key === 'RETURN_SUB_REASON') cols += 2;
    if (!this.authService.isReadOnlyBrandView()) cols += 1;
    return cols;
  });

  readonly currentRows = computed<CustomMetadataRecord[]>(() =>
    this.allItems().filter((item) => item.metaKey === this.activeKey()),
  );

  readonly filteredRows = computed<CustomMetadataRecord[]>(() => {
    const flt = this.appliedFilters();
    const key = this.activeKey();
    const q = this.searchQuery().trim().toLowerCase();

    return this.currentRows().filter((row) => {
      if (flt.status === 'ACTIVE' && !row.isActive) return false;
      if (flt.status === 'INACTIVE' && row.isActive) return false;

      if (key === 'RETURN_REASON' && flt.returnTypeId) {
        if (row.parentId !== flt.returnTypeId) return false;
      }

      if (key === 'RETURN_SUB_REASON') {
        if (flt.returnTypeId && row.returnTypeId !== flt.returnTypeId) {
          return false;
        }
        if (flt.returnReasonId && row.parentId !== flt.returnReasonId) {
          return false;
        }
      }

      if (!q) return true;
      return (
        row.metaValue.toLowerCase().includes(q) ||
        (row.description ?? '').toLowerCase().includes(q) ||
        (row.parentValue ?? '').toLowerCase().includes(q) ||
        (row.returnTypeValue ?? '').toLowerCase().includes(q)
      );
    });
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

  groupLabel(key: MetadataKey): string {
    return resolveGroupAlias(this.groupSettings(), key);
  }

  selectKey(key: MetadataKey): void {
    this.activeKey.set(key);
    this.resetForm();
    this.searchQuery.set('');
    const empty = createEmptyMetadataFilters();
    this.appliedFilters.set(empty);
    this.draftFilters.set(empty);
    this.errorMessage.set(null);
    this.successMessage.set(null);
    this.blockedDeleteTarget.set(null);
  }

  countForKey(key: MetadataKey): number {
    return this.allItems().filter((item) => item.metaKey === key).length;
  }

  activeCountForKey(key: MetadataKey): number {
    return this.allItems().filter(
      (item) => item.metaKey === key && item.isActive,
    ).length;
  }

  openFilterDrawer(): void {
    this.draftFilters.set({ ...this.appliedFilters() });
    this.filterDrawerOpen.set(true);
  }

  patchDraftFilter<K extends keyof MetadataFilterCriteria>(
    key: K,
    value: MetadataFilterCriteria[K],
  ): void {
    this.draftFilters.update((prev) => ({ ...prev, [key]: value }));
  }

  onDraftReturnTypeFilterChange(returnTypeId: string): void {
    this.draftFilters.update((prev) => ({
      ...prev,
      returnTypeId,
      returnReasonId: '',
    }));
  }

  applyFilters(): void {
    this.appliedFilters.set({ ...this.draftFilters() });
    this.filterDrawerOpen.set(false);
  }

  clearFilters(): void {
    const empty = createEmptyMetadataFilters();
    this.draftFilters.set(empty);
    this.appliedFilters.set(empty);
    this.filterDrawerOpen.set(false);
  }

  openCreateModal(): void {
    this.resetForm();
    this.modalError.set(null);
    this.formModalOpen.set(true);
  }

  closeFormModal(): void {
    this.formModalOpen.set(false);
    this.modalError.set(null);
    this.resetForm();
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
    this.initialLoadStarted = true;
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
    this.modalError.set(null);
    this.errorMessage.set(null);
    this.successMessage.set(null);
    this.formModalOpen.set(true);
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
      this.modalError.set(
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
        this.modalError.set('Min Value must be a valid number >= 0.');
        return;
      }
      if (maxNum !== null && (!Number.isFinite(maxNum) || maxNum <= minNum)) {
        this.modalError.set(
          'Max Value must be left blank (unbounded) or strictly greater than Min Value.',
        );
        return;
      }
      metaPayload = { min_value: minNum, max_value: maxNum };
    }

    this.saving.set(true);
    this.modalError.set(null);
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
      this.closeFormModal();
      await this.loadAll();
    } catch (err) {
      this.modalError.set(this.extractMessage(err, 'Unable to save metadata entry'));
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
