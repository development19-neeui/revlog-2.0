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
import type {
  CustomMetadataRecord,
  DoaRuleDto,
  DoaSpecificityTier,
  EligibleApproverDto,
  MetadataGroupSettingDto,
  MetadataKey,
  SimulateDoaResultDto,
} from '@revlog/shared-types';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { DoaApiService } from '../../../core/services/doa-api.service';
import { MasterDataApiService } from '../../../core/services/master-data-api.service';
import { FilterDrawerComponent } from '../../../shared/components/filter-drawer/filter-drawer.component';
import { SkeletonComponent } from '../../../shared/components/skeleton/skeleton.component';
import {
  filterReasonsByReturnType,
  resolveGroupAlias,
} from '../metadata/admin-metadata.component';

export interface DoaRuleFormModel {
  regionId: FormControl<string>;
  returnTypeId: FormControl<string>;
  returnReasonId: FormControl<string>;
  returnSubReasonId: FormControl<string>;
  purchaseDurationId: FormControl<string>;
  returnValueSlabId: FormControl<string>;
}

export interface SimulateDoaFormModel {
  regionId: FormControl<string>;
  returnTypeId: FormControl<string>;
  returnReasonId: FormControl<string>;
  returnSubReasonId: FormControl<string>;
  purchaseDurationId: FormControl<string>;
  initialValue: FormControl<number>;
}

export interface DoaFilterCriteria {
  regionId: string;
  returnTypeId: string;
  returnReasonId: string;
  returnSubReasonId: string;
  purchaseDurationId: string;
  returnValueSlabId: string;
  approverQuery: string;
}

export function createEmptyDoaFilters(): DoaFilterCriteria {
  return {
    regionId: '',
    returnTypeId: '',
    returnReasonId: '',
    returnSubReasonId: '',
    purchaseDurationId: '',
    returnValueSlabId: '',
    approverQuery: '',
  };
}

export function countActiveDoaFilters(filters: DoaFilterCriteria): number {
  let count = 0;
  if (filters.regionId) count += 1;
  if (filters.returnTypeId) count += 1;
  if (filters.returnReasonId) count += 1;
  if (filters.returnSubReasonId) count += 1;
  if (filters.purchaseDurationId) count += 1;
  if (filters.returnValueSlabId) count += 1;
  if (filters.approverQuery.trim()) count += 1;
  return count;
}

export function createDoaRuleForm(): FormGroup<DoaRuleFormModel> {
  return new FormGroup<DoaRuleFormModel>({
    regionId: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    returnTypeId: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    returnReasonId: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    returnSubReasonId: new FormControl('', { nonNullable: true }),
    purchaseDurationId: new FormControl('', { nonNullable: true }),
    returnValueSlabId: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required],
    }),
  });
}

export function createSimulateDoaForm(): FormGroup<SimulateDoaFormModel> {
  return new FormGroup<SimulateDoaFormModel>({
    regionId: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    returnTypeId: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    returnReasonId: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    returnSubReasonId: new FormControl('', { nonNullable: true }),
    purchaseDurationId: new FormControl('', { nonNullable: true }),
    initialValue: new FormControl(0, {
      nonNullable: true,
      validators: [Validators.required, Validators.min(0)],
    }),
  });
}

export function filterSubReasonsByReason(
  items: readonly CustomMetadataRecord[],
  returnReasonId: string,
): CustomMetadataRecord[] {
  if (!returnReasonId) {
    return [];
  }
  return items.filter(
    (item) =>
      item.metaKey === 'RETURN_SUB_REASON' &&
      item.isActive &&
      item.parentId === returnReasonId,
  );
}

export function addApproverToSequence(
  currentSequence: readonly string[],
  userId: string,
): string[] {
  const trimmed = userId.trim();
  if (!trimmed || currentSequence.includes(trimmed)) {
    return [...currentSequence];
  }
  return [...currentSequence, trimmed];
}

export function removeApproverFromSequence(
  currentSequence: readonly string[],
  userId: string,
): string[] {
  return currentSequence.filter((id) => id !== userId);
}

export function moveApproverInSequence(
  currentSequence: readonly string[],
  fromIndex: number,
  toIndex: number,
): string[] {
  if (
    fromIndex < 0 ||
    fromIndex >= currentSequence.length ||
    toIndex < 0 ||
    toIndex >= currentSequence.length ||
    fromIndex === toIndex
  ) {
    return [...currentSequence];
  }

  const next = [...currentSequence];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function formatApproverCount(count: number): string {
  return count === 1 ? '1 approver' : `${count} approvers`;
}

export function filterEligibleApprovers(
  approvers: readonly EligibleApproverDto[],
  selectedIds: readonly string[],
  query: string,
): EligibleApproverDto[] {
  const selectedSet = new Set(selectedIds);
  const q = query.trim().toLowerCase();

  return approvers.filter((cand) => {
    if (selectedSet.has(cand.userId)) {
      return false;
    }
    if (!q) {
      return true;
    }
    return (
      (cand.code ?? '').toLowerCase().includes(q) ||
      cand.fullName.toLowerCase().includes(q) ||
      cand.email.toLowerCase().includes(q)
    );
  });
}

export function hasClonedTupleChanged(
  source: Pick<
    DoaRuleDto,
    | 'regionId'
    | 'returnTypeId'
    | 'returnReasonId'
    | 'returnSubReasonId'
    | 'purchaseDurationId'
    | 'returnValueSlabId'
  >,
  current: {
    regionId: string;
    returnTypeId: string;
    returnReasonId: string;
    returnSubReasonId: string;
    purchaseDurationId: string;
    returnValueSlabId: string;
  },
): boolean {
  const normSub = current.returnSubReasonId.trim() || null;
  const normDur = current.purchaseDurationId.trim() || null;

  return (
    source.regionId !== current.regionId ||
    source.returnTypeId !== current.returnTypeId ||
    source.returnReasonId !== current.returnReasonId ||
    (source.returnSubReasonId ?? null) !== normSub ||
    (source.purchaseDurationId ?? null) !== normDur ||
    source.returnValueSlabId !== current.returnValueSlabId
  );
}

export function formatSlabRangeLabel(
  minValue: number | null | undefined,
  maxValue: number | null | undefined,
): string {
  if (minValue === null || minValue === undefined) {
    return '';
  }
  const minText = minValue.toLocaleString('en-IN');
  if (maxValue === null || maxValue === undefined) {
    return `${minText}+`;
  }
  return `${minText} – ${maxValue.toLocaleString('en-IN')}`;
}

export function describeSpecificityTier(tier: DoaSpecificityTier): string {
  switch (tier) {
    case 'EXACT_SUB_REASON_AND_DURATION':
      return 'Tier 1 (Score 3) — Exact Sub-Reason + Exact Purchase Duration';
    case 'EXACT_SUB_REASON_ANY_DURATION':
      return 'Tier 2 (Score 2) — Exact Sub-Reason + Any Purchase Duration';
    case 'ANY_SUB_REASON_EXACT_DURATION':
      return 'Tier 3 (Score 1) — Any Sub-Reason + Exact Purchase Duration';
    case 'ANY_SUB_REASON_ANY_DURATION':
      return 'Tier 4 (Score 0) — Wildcard Sub-Reason + Wildcard Purchase Duration';
    case 'FALLBACK_BRAND_OWNER':
      return 'Zero-Match Safety Net — Original Brand Owner Fallback';
  }
}

@Component({
  selector: 'app-admin-doa',
  standalone: true,
  imports: [FormsModule, ReactiveFormsModule, FilterDrawerComponent, SkeletonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="space-y-6">
      <div>
        <h1 class="font-display text-headline-lg text-primary">
          Live DOA Matrix Builder
        </h1>
        <p class="mt-1 max-w-3xl text-body-md text-secondary">
          Configure live sequential approval chains mapped to brand metadata UUIDs
          and non-overlapping Return Value Slabs. Changes take immediate effect on
          in-flight tickets; unmatched tickets fall back safely to the Brand Owner.
        </p>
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

      <!-- DOA Rules List Card with List-Header Toolbar & Primary CTA -->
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
                aria-label="Search DOA rules"
                [ngModel]="searchQuery()"
                (ngModelChange)="searchQuery.set($event)"
                placeholder="Search reason, slab, or approver..."
                class="min-h-touch w-full rounded-full border border-border bg-elevated pl-10 pr-4 text-body-md text-primary placeholder:text-muted focus:border-accent focus:bg-surface focus:outline-none"
              />
            </div>

            <button
              type="button"
              data-testid="open-doa-filter-btn"
              (click)="openFilterDrawer()"
              class="rl-btn-secondary px-4 text-label-sm"
            >
              <span class="material-symbols-outlined text-[18px] text-accent" aria-hidden="true">
                tune
              </span>
              <span>Filter</span>
              @if (activeFilterCount() > 0) {
                <span
                  data-testid="doa-filter-badge"
                  class="rl-badge-info font-mono text-mono-sm"
                >
                  {{ activeFilterCount() }}
                </span>
              }
            </button>

            <span class="rl-badge-neutral font-mono text-mono-sm">
              {{ filteredRules().length }} / {{ rules().length }} Rule(s)
            </span>
          </div>

          @if (!authService.isReadOnlyBrandView()) {
            <div class="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="open-doa-simulator-btn"
                (click)="openSimulatorDrawer()"
                class="rl-btn-secondary px-4 text-label-sm"
              >
                <span class="material-symbols-outlined text-[18px] text-accent" aria-hidden="true">
                  science
                </span>
                <span>Simulate DOA</span>
              </button>

              <button
                type="button"
                data-testid="open-create-doa-btn"
                (click)="openCreateModal()"
                class="rl-btn-primary text-label-sm"
              >
                <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                  add
                </span>
                <span>Add DOA Rule</span>
              </button>
            </div>
          }
        </div>

        <div class="rl-table-wrap rounded-t-none border-0 shadow-none">
          @if (loading()) {
            <app-skeleton
              variant="table"
              [rows]="5"
              [columns]="authService.isReadOnlyBrandView() ? 6 : 7"
            />
          } @else {
            <table class="min-w-full divide-y divide-border text-left">
            <thead class="bg-elevated">
              <tr>
                <th class="rl-th">{{ aliasFor('REGION') }}</th>
                <th class="rl-th">
                  {{ aliasFor('RETURN_TYPE') }} &rarr; {{ aliasFor('RETURN_REASON') }}
                </th>
                <th class="rl-th">{{ aliasFor('RETURN_SUB_REASON') }}</th>
                <th class="rl-th">{{ aliasFor('PURCHASE_DURATION') }}</th>
                <th class="rl-th">{{ aliasFor('RETURN_VALUE') }}</th>
                <th class="rl-th">Sequential Approver Chain (1 &rarr; n)</th>
                @if (!authService.isReadOnlyBrandView()) {
                  <th class="rl-th text-right">Actions</th>
                }
              </tr>
            </thead>
            <tbody class="divide-y divide-border">
              @for (rule of filteredRules(); track rule.id) {
                <tr class="transition-colors hover:bg-elevated/60">
                  <td class="rl-td font-semibold text-primary">
                    {{ rule.regionLabel ?? 'Unknown' }}
                  </td>
                  <td class="rl-td">
                    <p class="font-medium text-primary">
                      {{ rule.returnTypeLabel ?? 'Unknown' }}
                    </p>
                    <p class="mt-0.5 text-body-sm text-secondary">
                      &rarr; {{ rule.returnReasonLabel ?? 'Unknown' }}
                    </p>
                  </td>
                  <td class="rl-td">
                    @if (rule.returnSubReasonLabel) {
                      <span class="rl-badge-info">{{ rule.returnSubReasonLabel }}</span>
                    } @else {
                      <span class="rl-badge-neutral">Any / None</span>
                    }
                  </td>
                  <td class="rl-td">
                    @if (rule.purchaseDurationLabel) {
                      <span class="rl-badge-info">{{ rule.purchaseDurationLabel }}</span>
                    } @else {
                      <span class="rl-badge-neutral">Any</span>
                    }
                  </td>
                  <td class="rl-td">
                    <p class="font-semibold text-primary">
                      {{ rule.returnValueSlabLabel ?? 'Unknown Slab' }}
                    </p>
                    @if (rule.slabMinValue !== null) {
                      <p class="mt-0.5 font-mono text-mono-sm text-muted">
                        {{ formatRange(rule.slabMinValue, rule.slabMaxValue) }}
                      </p>
                    }
                  </td>
                  <td class="rl-td">
                    <div class="flex flex-wrap items-center gap-1.5">
                      @for (step of rule.approvers; track step.userId; let last = $last) {
                        <span
                          class="inline-flex items-center gap-1.5 rounded-full border border-border bg-elevated px-2.5 py-1 text-label-sm font-medium text-primary"
                          [title]="step.email"
                        >
                          <span
                            class="inline-flex h-5 w-5 items-center justify-center rounded-full bg-brand font-mono text-mono-sm text-brand-contrast"
                          >
                            {{ step.stepOrder }}
                          </span>
                          <span>{{ step.fullName }}</span>
                        </span>
                        @if (!last) {
                          <span class="text-muted" aria-hidden="true">&rarr;</span>
                        }
                      }
                    </div>
                  </td>
                  @if (!authService.isReadOnlyBrandView()) {
                    <td class="rl-td text-right">
                      <div class="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          data-testid="clone-doa-rule-btn"
                          (click)="openCloneModal(rule)"
                          class="rl-btn-secondary px-3 py-1.5 text-label-sm"
                        >
                          Clone
                        </button>
                        <button
                          type="button"
                          (click)="openEditModal(rule)"
                          class="rl-btn-secondary px-3 py-1.5 text-label-sm"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          [disabled]="deletingRuleId() === rule.id"
                          (click)="onDeleteRule(rule)"
                          class="rl-btn-tonal-danger px-3 py-1.5 text-label-sm"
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
                    class="px-6 py-12 text-center text-body-md text-muted"
                  >
                    No DOA rules match the current criteria. Unmatched tickets automatically route to the Brand Owner.
                  </td>
                </tr>
              }
            </tbody>
          </table>
          }
        </div>
      </div>

      <!-- Full-Parameter Right-Side Filter Drawer -->
      <app-filter-drawer
        [open]="filterDrawerOpen()"
        title="Filter DOA Rules"
        subtitle="Filter rules across all metadata dimensions and approvers."
        [activeCount]="activeFilterCount()"
        (closed)="filterDrawerOpen.set(false)"
        (applied)="applyFilters()"
        (cleared)="clearFilters()"
      >
        <div>
          <label for="fltRegion" class="rl-label">{{ aliasFor('REGION') }}</label>
          <select
            id="fltRegion"
            [ngModel]="draftFilters().regionId"
            (ngModelChange)="patchDraftFilter('regionId', $event)"
            class="rl-input mt-1.5"
          >
            <option value="">All {{ aliasFor('REGION') }}</option>
            @for (reg of activeRegions(); track reg.id) {
              <option [value]="reg.id">{{ reg.metaValue }}</option>
            }
          </select>
        </div>

        <div>
          <label for="fltType" class="rl-label">{{ aliasFor('RETURN_TYPE') }}</label>
          <select
            id="fltType"
            [ngModel]="draftFilters().returnTypeId"
            (ngModelChange)="onDraftFilterReturnTypeChange($event)"
            class="rl-input mt-1.5"
          >
            <option value="">All {{ aliasFor('RETURN_TYPE') }}</option>
            @for (rt of activeReturnTypes(); track rt.id) {
              <option [value]="rt.id">{{ rt.metaValue }}</option>
            }
          </select>
        </div>

        <div>
          <label for="fltReason" class="rl-label">{{ aliasFor('RETURN_REASON') }}</label>
          <select
            id="fltReason"
            [ngModel]="draftFilters().returnReasonId"
            (ngModelChange)="onDraftFilterReturnReasonChange($event)"
            class="rl-input mt-1.5"
          >
            <option value="">All {{ aliasFor('RETURN_REASON') }}</option>
            @for (rr of drawerFilterReasons(); track rr.id) {
              <option [value]="rr.id">{{ rr.metaValue }}</option>
            }
          </select>
        </div>

        <div>
          <label for="fltSubReason" class="rl-label">
            {{ aliasFor('RETURN_SUB_REASON') }}
          </label>
          <select
            id="fltSubReason"
            [ngModel]="draftFilters().returnSubReasonId"
            (ngModelChange)="patchDraftFilter('returnSubReasonId', $event)"
            class="rl-input mt-1.5"
          >
            <option value="">All {{ aliasFor('RETURN_SUB_REASON') }}</option>
            @for (sub of drawerFilterSubReasons(); track sub.id) {
              <option [value]="sub.id">{{ sub.metaValue }}</option>
            }
          </select>
        </div>

        <div>
          <label for="fltDuration" class="rl-label">
            {{ aliasFor('PURCHASE_DURATION') }}
          </label>
          <select
            id="fltDuration"
            [ngModel]="draftFilters().purchaseDurationId"
            (ngModelChange)="patchDraftFilter('purchaseDurationId', $event)"
            class="rl-input mt-1.5"
          >
            <option value="">All {{ aliasFor('PURCHASE_DURATION') }}</option>
            @for (dur of activePurchaseDurations(); track dur.id) {
              <option [value]="dur.id">{{ dur.metaValue }}</option>
            }
          </select>
        </div>

        <div>
          <label for="fltSlab" class="rl-label">{{ aliasFor('RETURN_VALUE') }}</label>
          <select
            id="fltSlab"
            [ngModel]="draftFilters().returnValueSlabId"
            (ngModelChange)="patchDraftFilter('returnValueSlabId', $event)"
            class="rl-input mt-1.5"
          >
            <option value="">All {{ aliasFor('RETURN_VALUE') }}</option>
            @for (s of activeValueSlabs(); track s.id) {
              <option [value]="s.id">
                {{ s.metaValue }} ({{ formatSlabMeta(s) }})
              </option>
            }
          </select>
        </div>

        <div>
          <label for="fltApprover" class="rl-label">Approver</label>
          <input
            id="fltApprover"
            type="text"
            [ngModel]="draftFilters().approverQuery"
            (ngModelChange)="patchDraftFilter('approverQuery', $event)"
            placeholder="Search by code, name, or email..."
            class="rl-input mt-1.5"
          />
        </div>
      </app-filter-drawer>

      <!-- Create / Edit / Clone DOA Rule Modal -->
      @if (ruleModalOpen()) {
        <div
          role="dialog"
          aria-modal="true"
          class="fixed inset-0 z-50 flex items-center justify-center bg-app/80 p-4 backdrop-blur-sm"
        >
          <form
            [formGroup]="ruleForm"
            (ngSubmit)="onSaveRule()"
            class="rl-card max-h-[92vh] w-full max-w-2xl space-y-5 overflow-y-auto shadow-modal sm:p-7"
          >
            <div class="flex items-start justify-between gap-3">
              <div>
                <h2
                  data-testid="doa-modal-title"
                  class="font-display text-headline-md text-primary"
                >
                  {{
                    editingRuleId()
                      ? 'Edit DOA Rule'
                      : cloningSourceRule()
                        ? 'Clone DOA Rule'
                        : 'Create Live DOA Rule'
                  }}
                </h2>
                <p class="mt-1 text-body-sm text-secondary">
                  Map metadata conditions and a Return Value Slab to 1 or more ordered approvers.
                </p>
              </div>
              <button
                type="button"
                (click)="closeRuleModal()"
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

            <div class="grid gap-4 sm:grid-cols-2">
              <div>
                <label for="doaRegion" class="rl-label">
                  {{ aliasFor('REGION') }} *
                </label>
                <select
                  id="doaRegion"
                  formControlName="regionId"
                  (change)="syncRuleFormSnapshot()"
                  class="rl-input mt-1.5"
                >
                  <option value="">Select {{ aliasFor('REGION') }}...</option>
                  @for (r of activeRegions(); track r.id) {
                    <option [value]="r.id">{{ r.metaValue }}</option>
                  }
                </select>
              </div>

              <div>
                <label for="doaSlab" class="rl-label">
                  {{ aliasFor('RETURN_VALUE') }} *
                </label>
                <select
                  id="doaSlab"
                  formControlName="returnValueSlabId"
                  (change)="syncRuleFormSnapshot()"
                  class="rl-input mt-1.5"
                >
                  <option value="">Select {{ aliasFor('RETURN_VALUE') }}...</option>
                  @for (s of activeValueSlabs(); track s.id) {
                    <option [value]="s.id">
                      {{ s.metaValue }} ({{ formatSlabMeta(s) }})
                    </option>
                  }
                </select>
              </div>
            </div>

            <div class="grid gap-4 sm:grid-cols-2">
              <div>
                <label for="doaReturnType" class="rl-label">
                  {{ aliasFor('RETURN_TYPE') }} *
                </label>
                <select
                  id="doaReturnType"
                  formControlName="returnTypeId"
                  (change)="onRuleReturnTypeChanged()"
                  class="rl-input mt-1.5"
                >
                  <option value="">Select {{ aliasFor('RETURN_TYPE') }}...</option>
                  @for (rt of activeReturnTypes(); track rt.id) {
                    <option [value]="rt.id">{{ rt.metaValue }}</option>
                  }
                </select>
              </div>

              <div>
                <label for="doaReturnReason" class="rl-label">
                  {{ aliasFor('RETURN_REASON') }} *
                </label>
                <select
                  id="doaReturnReason"
                  formControlName="returnReasonId"
                  (change)="onRuleReturnReasonChanged()"
                  class="rl-input mt-1.5"
                >
                  <option value="">Select {{ aliasFor('RETURN_REASON') }}...</option>
                  @for (rr of ruleFormReasons(); track rr.id) {
                    <option [value]="rr.id">{{ rr.metaValue }}</option>
                  }
                </select>
              </div>
            </div>

            <div class="grid gap-4 sm:grid-cols-2">
              <div>
                <label for="doaSubReason" class="rl-label">
                  {{ aliasFor('RETURN_SUB_REASON') }} (Optional)
                </label>
                <select
                  id="doaSubReason"
                  formControlName="returnSubReasonId"
                  (change)="syncRuleFormSnapshot()"
                  class="rl-input mt-1.5"
                >
                  <option value="">Any / No Sub-Reason</option>
                  @for (sub of ruleFormSubReasons(); track sub.id) {
                    <option [value]="sub.id">{{ sub.metaValue }}</option>
                  }
                </select>
              </div>

              <div>
                <label for="doaDuration" class="rl-label">
                  {{ aliasFor('PURCHASE_DURATION') }} (Optional)
                </label>
                <select
                  id="doaDuration"
                  formControlName="purchaseDurationId"
                  (change)="syncRuleFormSnapshot()"
                  class="rl-input mt-1.5"
                >
                  <option value="">Any</option>
                  @for (dur of activePurchaseDurations(); track dur.id) {
                    <option [value]="dur.id">{{ dur.metaValue }}</option>
                  }
                </select>
              </div>
            </div>

            <!-- Ordered Approver Sequence Builder with Search-and-Select Combobox -->
            <div class="rl-subpanel space-y-3">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p class="text-label-lg font-semibold text-primary">
                    Sequential Approvers (1 &rarr; n) *
                  </p>
                  <p class="text-body-sm text-secondary">
                    Search eligible approvers by code, name, or email. Drag or use arrows to reorder.
                  </p>
                </div>
                <span
                  data-testid="approver-count-badge"
                  class="rl-badge-neutral font-mono"
                >
                  {{ formatApproverLabel(selectedApproverIds().length) }}
                </span>
              </div>

              @if (loading()) {
                <app-skeleton variant="select" />
              } @else {
              <div class="relative">
                <span
                  class="material-symbols-outlined pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[18px] text-muted"
                  aria-hidden="true"
                >
                  person_search
                </span>
                <input
                  type="text"
                  role="combobox"
                  aria-label="Add Approver by code, name, or email"
                  [attr.aria-expanded]="approverDropdownOpen()"
                  data-testid="approver-combobox-input"
                  [ngModel]="approverSearchQuery()"
                  [ngModelOptions]="{ standalone: true }"
                  (ngModelChange)="onApproverSearchInput($event)"
                  (focus)="approverDropdownOpen.set(true)"
                  (blur)="onApproverInputBlur()"
                  placeholder="Add Approver — type code, full name, or email..."
                  class="rl-input pl-10"
                />

                @if (approverDropdownOpen()) {
                  <div
                    role="listbox"
                    data-testid="approver-combobox-list"
                    class="absolute z-20 mt-1.5 max-h-56 w-full overflow-y-auto rounded-lg border border-border bg-surface shadow-modal"
                  >
                    @for (cand of filteredApproverOptions(); track cand.userId) {
                      <button
                        type="button"
                        role="option"
                        [attr.data-testid]="'approver-option-' + cand.userId"
                        (mousedown)="$event.preventDefault(); onSelectApproverFromCombobox(cand.userId)"
                        class="flex min-h-touch w-full items-center justify-between gap-2 border-b border-border/60 px-3.5 py-2.5 text-left text-body-sm transition hover:bg-elevated last:border-b-0"
                      >
                        <div class="min-w-0">
                          <p class="truncate font-medium text-primary">
                            @if (cand.code) {
                              <span class="font-mono text-mono-sm text-accent">
                                {{ cand.code }}
                              </span>
                              <span class="mx-1 text-muted">&bull;</span>
                            }
                            <span>{{ cand.fullName }}</span>
                            <span class="ml-1 font-mono text-mono-sm text-muted">
                              ({{ cand.email }})
                            </span>
                          </p>
                        </div>
                        @if (cand.isBrandAdmin) {
                          <span class="rl-badge-info shrink-0">Brand Admin</span>
                        }
                      </button>
                    } @empty {
                      <p class="px-4 py-3 text-body-sm text-muted">
                        No matching eligible approvers available.
                      </p>
                    }
                  </div>
                }
              </div>
              }

              <div class="space-y-2">
                @for (
                  uid of selectedApproverIds();
                  track uid;
                  let idx = $index;
                  let first = $first;
                  let last = $last
                ) {
                  <div
                    draggable="true"
                    (dragstart)="onDragStart(idx)"
                    (dragover)="$event.preventDefault()"
                    (drop)="onDropApprover(idx)"
                    class="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface px-3.5 py-2"
                  >
                    <div class="flex items-center gap-3">
                      <span
                        class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand font-mono text-mono-sm font-semibold text-brand-contrast"
                      >
                        {{ idx + 1 }}
                      </span>
                      <div>
                        <p class="font-medium text-primary">
                          {{ approverLabel(uid) }}
                        </p>
                        <p class="font-mono text-mono-sm text-muted">
                          {{ approverEmail(uid) }}
                        </p>
                      </div>
                    </div>

                    <div class="flex items-center gap-1">
                      <button
                        type="button"
                        [disabled]="first"
                        (click)="onMoveApprover(idx, idx - 1)"
                        aria-label="Move approver up"
                        class="inline-flex min-h-touch min-w-touch items-center justify-center rounded-full border border-border bg-elevated text-secondary transition hover:text-primary disabled:opacity-40"
                      >
                        <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                          arrow_upward
                        </span>
                      </button>
                      <button
                        type="button"
                        [disabled]="last"
                        (click)="onMoveApprover(idx, idx + 1)"
                        aria-label="Move approver down"
                        class="inline-flex min-h-touch min-w-touch items-center justify-center rounded-full border border-border bg-elevated text-secondary transition hover:text-primary disabled:opacity-40"
                      >
                        <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                          arrow_downward
                        </span>
                      </button>
                      <button
                        type="button"
                        (click)="onRemoveApprover(uid)"
                        aria-label="Remove approver"
                        class="inline-flex min-h-touch min-w-touch items-center justify-center rounded-full border border-border bg-status-danger-bg text-status-danger-fg transition hover:opacity-90"
                      >
                        <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                          close
                        </span>
                      </button>
                    </div>
                  </div>
                } @empty {
                  <p class="py-3 text-center text-body-sm text-muted">
                    Add at least 1 approver to activate this rule.
                  </p>
                }
              </div>
            </div>

            @if (isCloneUnchanged()) {
              <p
                data-testid="clone-change-hint"
                class="flex items-center gap-2 rounded-lg border border-status-warn bg-status-warn-bg px-3.5 py-2.5 text-body-sm font-medium text-status-warn-fg"
              >
                <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                  info
                </span>
                <span>Modify at least one matching parameter to save cloned rule</span>
              </p>
            }

            <div class="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                (click)="closeRuleModal()"
                class="rl-btn-secondary"
              >
                Cancel
              </button>
              <button
                type="submit"
                data-testid="save-doa-rule-btn"
                [disabled]="savingRule() || isCloneUnchanged()"
                class="rl-btn-primary"
              >
                {{ savingRule() ? 'Saving Rule...' : 'Save DOA Rule' }}
              </button>
            </div>
          </form>
        </div>
      }

      <!-- Test / Simulate DOA Match Drawer -->
      @if (simulatorOpen()) {
        <div
          role="dialog"
          aria-modal="true"
          data-testid="doa-simulator-drawer"
          class="fixed inset-0 z-50 flex justify-end bg-app/80 backdrop-blur-sm"
        >
          <div
            class="flex h-full w-full max-w-xl flex-col gap-5 overflow-y-auto border-l border-border bg-surface p-6 shadow-modal sm:p-7"
          >
            <div class="flex items-start justify-between gap-3">
              <div>
                <span class="rl-badge-info">
                  <span class="material-symbols-outlined text-[14px]" aria-hidden="true">
                    science
                  </span>
                  <span>Live Evaluator</span>
                </span>
                <h2 class="mt-2 font-display text-headline-md text-primary">
                  Simulate DOA Match
                </h2>
                <p class="mt-1 text-body-sm text-secondary">
                  Preview slab resolution, 4-tier specificity matching, mid-flight skips,
                  and zero-match Brand Owner fallback.
                </p>
              </div>
              <button
                type="button"
                (click)="simulatorOpen.set(false)"
                class="rl-btn-secondary px-3.5 py-1 text-label-sm"
              >
                Close
              </button>
            </div>

            <form
              [formGroup]="simulateForm"
              (ngSubmit)="onRunSimulation()"
              class="space-y-4"
            >
              <div class="grid gap-4 sm:grid-cols-2">
                <div>
                  <label for="simRegion" class="rl-label">
                    {{ aliasFor('REGION') }} *
                  </label>
                  <select
                    id="simRegion"
                    formControlName="regionId"
                    class="rl-input mt-1.5"
                  >
                    <option value="">Select {{ aliasFor('REGION') }}...</option>
                    @for (r of activeRegions(); track r.id) {
                      <option [value]="r.id">{{ r.metaValue }}</option>
                    }
                  </select>
                </div>

                <div>
                  <label for="simValue" class="rl-label">
                    Sample Return Value *
                  </label>
                  <input
                    id="simValue"
                    type="number"
                    min="0"
                    step="0.01"
                    formControlName="initialValue"
                    class="rl-input mt-1.5 font-mono"
                  />
                </div>
              </div>

              <div class="grid gap-4 sm:grid-cols-2">
                <div>
                  <label for="simType" class="rl-label">
                    {{ aliasFor('RETURN_TYPE') }} *
                  </label>
                  <select
                    id="simType"
                    formControlName="returnTypeId"
                    (change)="onSimReturnTypeChanged()"
                    class="rl-input mt-1.5"
                  >
                    <option value="">Select {{ aliasFor('RETURN_TYPE') }}...</option>
                    @for (rt of activeReturnTypes(); track rt.id) {
                      <option [value]="rt.id">{{ rt.metaValue }}</option>
                    }
                  </select>
                </div>

                <div>
                  <label for="simReason" class="rl-label">
                    {{ aliasFor('RETURN_REASON') }} *
                  </label>
                  <select
                    id="simReason"
                    formControlName="returnReasonId"
                    (change)="onSimReturnReasonChanged()"
                    class="rl-input mt-1.5"
                  >
                    <option value="">Select {{ aliasFor('RETURN_REASON') }}...</option>
                    @for (rr of simFormReasons(); track rr.id) {
                      <option [value]="rr.id">{{ rr.metaValue }}</option>
                    }
                  </select>
                </div>
              </div>

              <div class="grid gap-4 sm:grid-cols-2">
                <div>
                  <label for="simSubReason" class="rl-label">
                    {{ aliasFor('RETURN_SUB_REASON') }} (Optional)
                  </label>
                  <select
                    id="simSubReason"
                    formControlName="returnSubReasonId"
                    class="rl-input mt-1.5"
                  >
                    <option value="">None / Omitted</option>
                    @for (sub of simFormSubReasons(); track sub.id) {
                      <option [value]="sub.id">{{ sub.metaValue }}</option>
                    }
                  </select>
                </div>

                <div>
                  <label for="simDuration" class="rl-label">
                    {{ aliasFor('PURCHASE_DURATION') }} (Optional)
                  </label>
                  <select
                    id="simDuration"
                    formControlName="purchaseDurationId"
                    class="rl-input mt-1.5"
                  >
                    <option value="">None / Omitted</option>
                    @for (dur of activePurchaseDurations(); track dur.id) {
                      <option [value]="dur.id">{{ dur.metaValue }}</option>
                    }
                  </select>
                </div>
              </div>

              @if (eligibleApprovers().length > 0) {
                <div class="rl-subpanel space-y-2">
                  <p class="text-label-sm font-semibold uppercase tracking-wider text-muted">
                    Mid-Flight Test: Mark Already-Approved Users (LP-06)
                  </p>
                  <div class="flex flex-wrap gap-2">
                    @for (u of eligibleApprovers(); track u.userId) {
                      <button
                        type="button"
                        (click)="toggleSimCompletedUser(u.userId)"
                        [attr.aria-pressed]="simCompletedIds().includes(u.userId)"
                        [class]="
                          simCompletedIds().includes(u.userId)
                            ? 'rl-filter-pill rl-filter-pill-active text-label-sm'
                            : 'rl-filter-pill text-label-sm'
                        "
                      >
                        <span>{{ u.fullName }}</span>
                      </button>
                    }
                  </div>
                </div>
              }

              @if (simulatorError()) {
                <div
                  role="alert"
                  class="rounded-lg border border-status-danger bg-status-danger-bg p-3 text-body-sm font-semibold text-status-danger-fg"
                >
                  {{ simulatorError() }}
                </div>
              }

              <button
                type="submit"
                [disabled]="simulating() || authService.isReadOnlyBrandView()"
                class="rl-btn-primary w-full"
              >
                <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                  play_arrow
                </span>
                <span>
                  {{ simulating() ? 'Evaluating Live DOA...' : 'Run DOA Simulation' }}
                </span>
              </button>
            </form>

            @if (simulationResult(); as sim) {
              <div
                data-testid="doa-simulation-result"
                class="rl-subpanel space-y-4 border border-border"
              >
                <div class="flex flex-wrap items-center justify-between gap-2">
                  @if (sim.fallbackToBrandAdmin) {
                    <span
                      data-testid="sim-fallback-badge"
                      class="rl-badge-warn"
                    >
                      <span class="material-symbols-outlined text-[14px]" aria-hidden="true">
                        shield_person
                      </span>
                      <span>Brand Owner Fallback</span>
                    </span>
                  } @else {
                    <span data-testid="sim-matched-badge" class="rl-badge-ok">
                      <span class="material-symbols-outlined text-[14px]" aria-hidden="true">
                        check_circle
                      </span>
                      <span>Live DOA Rule Matched</span>
                    </span>
                  }

                  @if (sim.matchedSlab; as slab) {
                    <span class="rl-badge-neutral font-mono text-mono-sm">
                      {{ slab.label }} ({{ formatRange(slab.minValue, slab.maxValue) }})
                    </span>
                  } @else {
                    <span class="rl-badge-danger">No Matching Value Slab</span>
                  }
                </div>

                <div class="text-body-sm text-secondary">
                  <p class="font-semibold text-primary">
                    {{ formatTier(sim.specificityTier) }}
                  </p>
                  @if (sim.fallbackReason) {
                    <p class="mt-1 text-status-warn-fg">
                      {{ sim.fallbackReason }}
                    </p>
                  } @else if (sim.matchedRuleId) {
                    <p class="mt-0.5 font-mono text-mono-sm text-muted">
                      Rule ID: {{ sim.matchedRuleId }}
                    </p>
                  }
                </div>

                <div class="space-y-2 border-t border-border pt-3">
                  <p class="text-label-sm font-semibold uppercase tracking-wider text-muted">
                    Resolved Sequential Chain
                  </p>

                  @for (step of sim.approvers; track step.userId) {
                    <div
                      class="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface px-3.5 py-2.5"
                    >
                      <div class="flex items-center gap-2.5">
                        <span
                          class="inline-flex h-6 w-6 items-center justify-center rounded-full bg-brand font-mono text-mono-sm text-brand-contrast"
                        >
                          {{ step.stepOrder }}
                        </span>
                        <div>
                          <p class="font-medium text-primary">
                            {{ step.fullName }}
                          </p>
                          <p class="font-mono text-mono-sm text-muted">
                            {{ step.email }}
                          </p>
                        </div>
                      </div>

                      @if (step.alreadyApproved) {
                        <span class="rl-badge-ok">Skipped (Approved)</span>
                      } @else if (step.isNext) {
                        <span
                          data-testid="sim-next-approver-badge"
                          class="rl-badge-info"
                        >
                          Next Approver
                        </span>
                      } @else {
                        <span class="rl-badge-neutral">Queued</span>
                      }
                    </div>
                  }

                  @if (sim.completed) {
                    <div class="rounded-lg border border-status-ok bg-status-ok-bg p-3 text-body-sm font-semibold text-status-ok-fg">
                      All approvers in this chain have already signed off — ticket advances to Transportation.
                    </div>
                  }
                </div>
              </div>
            }
          </div>
        </div>
      }
    </section>
  `,
})
export class AdminDoaComponent implements OnInit {
  readonly authService = inject(AuthService);
  private readonly doaApi = inject(DoaApiService);
  private readonly masterDataApi = inject(MasterDataApiService);

  readonly loading = signal<boolean>(false);
  private initialLoadStarted = false;
  readonly errorMessage = signal<string | null>(null);
  readonly successMessage = signal<string | null>(null);

  readonly groupSettings = signal<MetadataGroupSettingDto[]>([]);
  readonly allMetadata = signal<CustomMetadataRecord[]>([]);
  readonly eligibleApprovers = signal<EligibleApproverDto[]>([]);
  readonly rules = signal<DoaRuleDto[]>([]);

  readonly searchQuery = signal<string>('');
  readonly filterDrawerOpen = signal<boolean>(false);
  readonly appliedFilters = signal<DoaFilterCriteria>(createEmptyDoaFilters());
  readonly draftFilters = signal<DoaFilterCriteria>(createEmptyDoaFilters());

  readonly ruleModalOpen = signal<boolean>(false);
  readonly editingRuleId = signal<string | null>(null);
  readonly cloningSourceRule = signal<DoaRuleDto | null>(null);
  readonly savingRule = signal<boolean>(false);
  readonly modalError = signal<string | null>(null);
  readonly deletingRuleId = signal<string | null>(null);

  readonly ruleForm = createDoaRuleForm();
  readonly ruleFormSnapshot = signal(this.ruleForm.getRawValue());
  readonly ruleReturnTypeSignal = signal<string>('');
  readonly ruleReturnReasonSignal = signal<string>('');
  readonly selectedApproverIds = signal<string[]>([]);
  readonly approverSearchQuery = signal<string>('');
  readonly approverDropdownOpen = signal<boolean>(false);
  private draggedIndex: number | null = null;

  readonly simulatorOpen = signal<boolean>(false);
  readonly simulating = signal<boolean>(false);
  readonly simulatorError = signal<string | null>(null);
  readonly simulationResult = signal<SimulateDoaResultDto | null>(null);
  readonly simulateForm = createSimulateDoaForm();
  readonly simReturnTypeSignal = signal<string>('');
  readonly simReturnReasonSignal = signal<string>('');
  readonly simCompletedIds = signal<string[]>([]);

  readonly activeRegions = computed<CustomMetadataRecord[]>(() =>
    this.allMetadata().filter((m) => m.metaKey === 'REGION' && m.isActive),
  );
  readonly activeReturnTypes = computed<CustomMetadataRecord[]>(() =>
    this.allMetadata().filter((m) => m.metaKey === 'RETURN_TYPE' && m.isActive),
  );
  readonly activeReturnReasons = computed<CustomMetadataRecord[]>(() =>
    this.allMetadata().filter(
      (m) => m.metaKey === 'RETURN_REASON' && m.isActive,
    ),
  );
  readonly activeReturnSubReasons = computed<CustomMetadataRecord[]>(() =>
    this.allMetadata().filter(
      (m) => m.metaKey === 'RETURN_SUB_REASON' && m.isActive,
    ),
  );
  readonly activePurchaseDurations = computed<CustomMetadataRecord[]>(() =>
    this.allMetadata().filter(
      (m) => m.metaKey === 'PURCHASE_DURATION' && m.isActive,
    ),
  );
  readonly activeValueSlabs = computed<CustomMetadataRecord[]>(() =>
    this.allMetadata().filter((m) => m.metaKey === 'RETURN_VALUE' && m.isActive),
  );

  readonly activeFilterCount = computed<number>(() =>
    countActiveDoaFilters(this.appliedFilters()),
  );

  readonly drawerFilterReasons = computed<CustomMetadataRecord[]>(() => {
    const rt = this.draftFilters().returnTypeId;
    return rt
      ? filterReasonsByReturnType(this.allMetadata(), rt)
      : this.activeReturnReasons();
  });

  readonly drawerFilterSubReasons = computed<CustomMetadataRecord[]>(() => {
    const rr = this.draftFilters().returnReasonId;
    return rr
      ? filterSubReasonsByReason(this.allMetadata(), rr)
      : this.activeReturnSubReasons();
  });

  readonly ruleFormReasons = computed<CustomMetadataRecord[]>(() =>
    filterReasonsByReturnType(this.allMetadata(), this.ruleReturnTypeSignal()),
  );
  readonly ruleFormSubReasons = computed<CustomMetadataRecord[]>(() =>
    filterSubReasonsByReason(this.allMetadata(), this.ruleReturnReasonSignal()),
  );

  readonly simFormReasons = computed<CustomMetadataRecord[]>(() =>
    filterReasonsByReturnType(this.allMetadata(), this.simReturnTypeSignal()),
  );
  readonly simFormSubReasons = computed<CustomMetadataRecord[]>(() =>
    filterSubReasonsByReason(this.allMetadata(), this.simReturnReasonSignal()),
  );

  readonly filteredApproverOptions = computed<EligibleApproverDto[]>(() =>
    filterEligibleApprovers(
      this.eligibleApprovers(),
      this.selectedApproverIds(),
      this.approverSearchQuery(),
    ),
  );

  readonly isCloneUnchanged = computed<boolean>(() => {
    const source = this.cloningSourceRule();
    if (!source) {
      return false;
    }
    return !hasClonedTupleChanged(source, this.ruleFormSnapshot());
  });

  readonly filteredRules = computed<DoaRuleDto[]>(() => {
    const flt = this.appliedFilters();
    const q = this.searchQuery().trim().toLowerCase();
    const approverQ = flt.approverQuery.trim().toLowerCase();

    return this.rules().filter((r) => {
      if (flt.regionId && r.regionId !== flt.regionId) return false;
      if (flt.returnTypeId && r.returnTypeId !== flt.returnTypeId) return false;
      if (flt.returnReasonId && r.returnReasonId !== flt.returnReasonId) {
        return false;
      }
      if (
        flt.returnSubReasonId &&
        r.returnSubReasonId !== flt.returnSubReasonId
      ) {
        return false;
      }
      if (
        flt.purchaseDurationId &&
        r.purchaseDurationId !== flt.purchaseDurationId
      ) {
        return false;
      }
      if (
        flt.returnValueSlabId &&
        r.returnValueSlabId !== flt.returnValueSlabId
      ) {
        return false;
      }
      if (approverQ) {
        const matchesApprover = r.approvers.some(
          (a) =>
            (a.code ?? '').toLowerCase().includes(approverQ) ||
            a.fullName.toLowerCase().includes(approverQ) ||
            a.email.toLowerCase().includes(approverQ),
        );
        if (!matchesApprover) return false;
      }
      if (!q) {
        return true;
      }
      const approverNames = r.approvers
        .map((a) => `${a.code ?? ''} ${a.fullName} ${a.email}`)
        .join(' ')
        .toLowerCase();
      return (
        (r.regionLabel ?? '').toLowerCase().includes(q) ||
        (r.returnTypeLabel ?? '').toLowerCase().includes(q) ||
        (r.returnReasonLabel ?? '').toLowerCase().includes(q) ||
        (r.returnSubReasonLabel ?? '').toLowerCase().includes(q) ||
        (r.purchaseDurationLabel ?? '').toLowerCase().includes(q) ||
        (r.returnValueSlabLabel ?? '').toLowerCase().includes(q) ||
        approverNames.includes(q)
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

  aliasFor(key: MetadataKey): string {
    return resolveGroupAlias(this.groupSettings(), key);
  }

  formatApproverLabel(count: number): string {
    return formatApproverCount(count);
  }

  formatRange(
    minVal: number | null | undefined,
    maxVal: number | null | undefined,
  ): string {
    return formatSlabRangeLabel(minVal, maxVal);
  }

  formatSlabMeta(item: CustomMetadataRecord): string {
    const rawMin = item.meta['min_value'];
    const rawMax = item.meta['max_value'];
    const min = typeof rawMin === 'number' ? rawMin : Number(rawMin ?? 0);
    const max =
      rawMax === null || rawMax === undefined ? null : Number(rawMax);
    return formatSlabRangeLabel(min, max);
  }

  formatTier(tier: DoaSpecificityTier): string {
    return describeSpecificityTier(tier);
  }

  approverLabel(userId: string): string {
    const found = this.eligibleApprovers().find((u) => u.userId === userId);
    if (!found) return userId;
    return found.code ? `${found.code} • ${found.fullName}` : found.fullName;
  }

  approverEmail(userId: string): string {
    return (
      this.eligibleApprovers().find((u) => u.userId === userId)?.email ?? ''
    );
  }

  async loadAll(): Promise<void> {
    if (
      this.authService.isSuperAdmin() &&
      !this.authService.selectedBrandOverrideId()
    ) {
      this.rules.set([]);
      return;
    }

    this.initialLoadStarted = true;
    this.loading.set(true);
    this.errorMessage.set(null);

    try {
      const [groups, metadata, approvers, rules] = await Promise.all([
        firstValueFrom(this.masterDataApi.listGroupSettings()),
        firstValueFrom(this.masterDataApi.listMetadata(undefined, true)),
        firstValueFrom(this.doaApi.listEligibleApprovers()),
        firstValueFrom(this.doaApi.listRules()),
      ]);

      this.groupSettings.set(groups);
      this.allMetadata.set(metadata);
      this.eligibleApprovers.set(approvers);
      this.rules.set(rules);
    } catch (err) {
      this.errorMessage.set(
        this.extractApiMessage(err, 'Failed to load Live DOA configuration'),
      );
    } finally {
      this.loading.set(false);
    }
  }

  // --- Right-Side Filter Drawer ---
  openFilterDrawer(): void {
    this.draftFilters.set({ ...this.appliedFilters() });
    this.filterDrawerOpen.set(true);
  }

  patchDraftFilter<K extends keyof DoaFilterCriteria>(
    key: K,
    value: DoaFilterCriteria[K],
  ): void {
    this.draftFilters.update((prev) => ({ ...prev, [key]: value }));
  }

  onDraftFilterReturnTypeChange(returnTypeId: string): void {
    this.draftFilters.update((prev) => ({
      ...prev,
      returnTypeId,
      returnReasonId: '',
      returnSubReasonId: '',
    }));
  }

  onDraftFilterReturnReasonChange(returnReasonId: string): void {
    this.draftFilters.update((prev) => ({
      ...prev,
      returnReasonId,
      returnSubReasonId: '',
    }));
  }

  applyFilters(): void {
    this.appliedFilters.set({ ...this.draftFilters() });
    this.filterDrawerOpen.set(false);
  }

  clearFilters(): void {
    const empty = createEmptyDoaFilters();
    this.draftFilters.set(empty);
    this.appliedFilters.set(empty);
    this.filterDrawerOpen.set(false);
  }

  // --- Create / Edit / Clone DOA Rule Modal ---
  openCreateModal(): void {
    this.editingRuleId.set(null);
    this.cloningSourceRule.set(null);
    this.modalError.set(null);
    this.ruleForm.reset({
      regionId: '',
      returnTypeId: '',
      returnReasonId: '',
      returnSubReasonId: '',
      purchaseDurationId: '',
      returnValueSlabId: '',
    });
    this.ruleReturnTypeSignal.set('');
    this.ruleReturnReasonSignal.set('');
    this.selectedApproverIds.set([]);
    this.approverSearchQuery.set('');
    this.approverDropdownOpen.set(false);
    this.syncRuleFormSnapshot();
    this.ruleModalOpen.set(true);
  }

  openEditModal(rule: DoaRuleDto): void {
    this.editingRuleId.set(rule.id);
    this.cloningSourceRule.set(null);
    this.populateModalFromRule(rule);
  }

  openCloneModal(rule: DoaRuleDto): void {
    this.editingRuleId.set(null);
    this.cloningSourceRule.set(rule);
    this.populateModalFromRule(rule);
  }

  private populateModalFromRule(rule: DoaRuleDto): void {
    this.modalError.set(null);
    this.ruleReturnTypeSignal.set(rule.returnTypeId);
    this.ruleReturnReasonSignal.set(rule.returnReasonId);
    this.ruleForm.reset({
      regionId: rule.regionId,
      returnTypeId: rule.returnTypeId,
      returnReasonId: rule.returnReasonId,
      returnSubReasonId: rule.returnSubReasonId ?? '',
      purchaseDurationId: rule.purchaseDurationId ?? '',
      returnValueSlabId: rule.returnValueSlabId,
    });
    this.selectedApproverIds.set([...rule.approverSequence]);
    this.approverSearchQuery.set('');
    this.approverDropdownOpen.set(false);
    this.syncRuleFormSnapshot();
    this.ruleModalOpen.set(true);
  }

  closeRuleModal(): void {
    this.ruleModalOpen.set(false);
    this.editingRuleId.set(null);
    this.cloningSourceRule.set(null);
    this.modalError.set(null);
    this.approverDropdownOpen.set(false);
  }

  syncRuleFormSnapshot(): void {
    this.ruleFormSnapshot.set(this.ruleForm.getRawValue());
  }

  onRuleReturnTypeChanged(): void {
    const rtId = this.ruleForm.controls.returnTypeId.value;
    this.ruleReturnTypeSignal.set(rtId);
    this.ruleForm.controls.returnReasonId.setValue('');
    this.ruleForm.controls.returnSubReasonId.setValue('');
    this.ruleReturnReasonSignal.set('');
    this.syncRuleFormSnapshot();
  }

  onRuleReturnReasonChanged(): void {
    const reasonId = this.ruleForm.controls.returnReasonId.value;
    this.ruleReturnReasonSignal.set(reasonId);
    this.ruleForm.controls.returnSubReasonId.setValue('');
    this.syncRuleFormSnapshot();
  }

  onApproverSearchInput(value: string): void {
    this.approverSearchQuery.set(value);
    this.approverDropdownOpen.set(true);
  }

  onApproverInputBlur(): void {
    setTimeout(() => this.approverDropdownOpen.set(false), 120);
  }

  onSelectApproverFromCombobox(userId: string): void {
    this.selectedApproverIds.update((seq) =>
      addApproverToSequence(seq, userId),
    );
    this.approverSearchQuery.set('');
    this.approverDropdownOpen.set(false);
  }

  onRemoveApprover(userId: string): void {
    this.selectedApproverIds.update((seq) =>
      removeApproverFromSequence(seq, userId),
    );
  }

  onMoveApprover(fromIdx: number, toIdx: number): void {
    this.selectedApproverIds.update((seq) =>
      moveApproverInSequence(seq, fromIdx, toIdx),
    );
  }

  onDragStart(index: number): void {
    this.draggedIndex = index;
  }

  onDropApprover(targetIndex: number): void {
    if (this.draggedIndex === null) {
      return;
    }
    this.onMoveApprover(this.draggedIndex, targetIndex);
    this.draggedIndex = null;
  }

  async onSaveRule(): Promise<void> {
    this.syncRuleFormSnapshot();
    if (this.isCloneUnchanged()) {
      this.modalError.set(
        'Modify at least one matching parameter to save cloned rule.',
      );
      return;
    }

    this.ruleForm.markAllAsTouched();
    if (this.ruleForm.invalid) {
      this.modalError.set('Please select all required metadata fields.');
      return;
    }

    const sequence = this.selectedApproverIds();
    if (sequence.length === 0) {
      this.modalError.set('Add at least 1 eligible approver to the sequence.');
      return;
    }

    const raw = this.ruleForm.getRawValue();
    const payload = {
      regionId: raw.regionId,
      returnTypeId: raw.returnTypeId,
      returnReasonId: raw.returnReasonId,
      returnSubReasonId: raw.returnSubReasonId || null,
      purchaseDurationId: raw.purchaseDurationId || null,
      returnValueSlabId: raw.returnValueSlabId,
      approverSequence: sequence,
    };

    this.savingRule.set(true);
    this.modalError.set(null);
    this.successMessage.set(null);

    try {
      const targetId = this.editingRuleId();
      if (targetId) {
        const updated = await firstValueFrom(
          this.doaApi.updateRule(targetId, payload),
        );
        this.rules.update((list) =>
          list.map((r) => (r.id === updated.id ? updated : r)),
        );
        this.successMessage.set('Updated Live DOA rule.');
      } else {
        const wasClone = Boolean(this.cloningSourceRule());
        const created = await firstValueFrom(this.doaApi.createRule(payload));
        this.rules.update((list) => [created, ...list]);
        this.successMessage.set(
          wasClone
            ? 'Cloned DOA rule saved successfully.'
            : 'Created new Live DOA rule.',
        );
      }
      this.closeRuleModal();
    } catch (err) {
      this.modalError.set(
        this.extractApiMessage(err, 'Failed to save DOA rule'),
      );
    } finally {
      this.savingRule.set(false);
    }
  }

  async onDeleteRule(rule: DoaRuleDto): Promise<void> {
    if (this.authService.isReadOnlyBrandView()) {
      return;
    }

    this.deletingRuleId.set(rule.id);
    this.errorMessage.set(null);
    this.successMessage.set(null);

    try {
      await firstValueFrom(this.doaApi.deleteRule(rule.id));
      this.rules.update((list) => list.filter((r) => r.id !== rule.id));
      this.successMessage.set('Deleted DOA rule.');
    } catch (err) {
      this.errorMessage.set(
        this.extractApiMessage(err, 'Failed to delete DOA rule'),
      );
    } finally {
      this.deletingRuleId.set(null);
    }
  }

  openSimulatorDrawer(): void {
    this.simulatorError.set(null);
    this.simulationResult.set(null);
    this.simCompletedIds.set([]);
    this.simulatorOpen.set(true);
  }

  onSimReturnTypeChanged(): void {
    const rtId = this.simulateForm.controls.returnTypeId.value;
    this.simReturnTypeSignal.set(rtId);
    this.simulateForm.controls.returnReasonId.setValue('');
    this.simulateForm.controls.returnSubReasonId.setValue('');
    this.simReturnReasonSignal.set('');
  }

  onSimReturnReasonChanged(): void {
    const reasonId = this.simulateForm.controls.returnReasonId.value;
    this.simReturnReasonSignal.set(reasonId);
    this.simulateForm.controls.returnSubReasonId.setValue('');
  }

  toggleSimCompletedUser(userId: string): void {
    this.simCompletedIds.update((prev) =>
      prev.includes(userId)
        ? prev.filter((id) => id !== userId)
        : [...prev, userId],
    );
  }

  async onRunSimulation(): Promise<void> {
    this.simulateForm.markAllAsTouched();
    if (this.simulateForm.invalid) {
      this.simulatorError.set(
        'Select Region, Return Type, Return Reason, and a valid Return Value >= 0.',
      );
      return;
    }

    const raw = this.simulateForm.getRawValue();
    this.simulating.set(true);
    this.simulatorError.set(null);

    try {
      const res = await firstValueFrom(
        this.doaApi.simulate({
          regionId: raw.regionId,
          returnTypeId: raw.returnTypeId,
          returnReasonId: raw.returnReasonId,
          returnSubReasonId: raw.returnSubReasonId || null,
          purchaseDurationId: raw.purchaseDurationId || null,
          initialValue: Number(raw.initialValue),
          completedApproverIds: this.simCompletedIds(),
        }),
      );
      this.simulationResult.set(res);
    } catch (err) {
      this.simulatorError.set(
        this.extractApiMessage(err, 'Failed to run DOA simulation'),
      );
    } finally {
      this.simulating.set(false);
    }
  }

  private extractApiMessage(err: unknown, fallback: string): string {
    if (typeof err === 'object' && err !== null && 'error' in err) {
      const body = (err as { error?: unknown }).error;
      if (typeof body === 'object' && body !== null) {
        const nested = (body as { error?: { message?: string | string[] } })
          .error?.message;
        if (Array.isArray(nested)) {
          return nested.join(', ');
        }
        if (typeof nested === 'string') {
          return nested;
        }
        const direct = (body as { message?: string | string[] }).message;
        if (Array.isArray(direct)) {
          return direct.join(', ');
        }
        if (typeof direct === 'string') {
          return direct;
        }
      }
    }
    return err instanceof Error ? err.message : fallback;
  }
}
