import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import {
  FormArray,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import {
  DEFAULT_STAGE_TAT_SETTINGS,
  TAT_STAGE_LABELS,
  TAT_STAGES,
  type StageTatSettingDto,
  type TatStage,
} from '@revlog/shared-types';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { DoaApiService } from '../../../core/services/doa-api.service';
import { SkeletonComponent } from '../../../shared/components/skeleton/skeleton.component';

const FALLBACK_TAT_STAGES: readonly TatStage[] = [
  'APPROVAL',
  'TRANSPORT_ASSIGN',
  'PICKUP_PENDING',
  'IN_TRANSIT',
  'WAREHOUSE_RECEIPT',
  'INSPECTION',
  'CLOSURE_TYPE_PENDING',
  'CLOSURE_SETTLEMENT',
];

const FALLBACK_TAT_LABELS: Record<TatStage, string> = {
  APPROVAL: 'Approval',
  TRANSPORT_ASSIGN: 'Transporter Assignment',
  PICKUP_PENDING: 'Pickup Pending',
  IN_TRANSIT: 'In Transit',
  WAREHOUSE_RECEIPT: 'Warehouse Receipt',
  INSPECTION: 'Inspection',
  CLOSURE_TYPE_PENDING: 'Closure Type Selection',
  CLOSURE_SETTLEMENT: 'Closure Settlement',
};

const FALLBACK_TAT_DEFAULTS: Record<
  TatStage,
  {
    thresholdHours: number;
    escalationIntervalHours: number;
    escalateAfterEtaOnly: boolean;
  }
> = {
  APPROVAL: {
    thresholdHours: 12,
    escalationIntervalHours: 12,
    escalateAfterEtaOnly: false,
  },
  TRANSPORT_ASSIGN: {
    thresholdHours: 6,
    escalationIntervalHours: 6,
    escalateAfterEtaOnly: false,
  },
  PICKUP_PENDING: {
    thresholdHours: 12,
    escalationIntervalHours: 12,
    escalateAfterEtaOnly: false,
  },
  IN_TRANSIT: {
    thresholdHours: 24,
    escalationIntervalHours: 12,
    escalateAfterEtaOnly: true,
  },
  WAREHOUSE_RECEIPT: {
    thresholdHours: 12,
    escalationIntervalHours: 12,
    escalateAfterEtaOnly: false,
  },
  INSPECTION: {
    thresholdHours: 12,
    escalationIntervalHours: 12,
    escalateAfterEtaOnly: false,
  },
  CLOSURE_TYPE_PENDING: {
    thresholdHours: 8,
    escalationIntervalHours: 8,
    escalateAfterEtaOnly: false,
  },
  CLOSURE_SETTLEMENT: {
    thresholdHours: 12,
    escalationIntervalHours: 12,
    escalateAfterEtaOnly: false,
  },
};

const SAFE_TAT_STAGES: readonly TatStage[] = TAT_STAGES ?? FALLBACK_TAT_STAGES;
const SAFE_TAT_LABELS: Record<TatStage, string> =
  TAT_STAGE_LABELS ?? FALLBACK_TAT_LABELS;
const SAFE_TAT_DEFAULTS = DEFAULT_STAGE_TAT_SETTINGS ?? FALLBACK_TAT_DEFAULTS;

export interface StageTatRowFormModel {
  stage: FormControl<TatStage>;
  stageLabel: FormControl<string>;
  thresholdHours: FormControl<number>;
  escalationIntervalHours: FormControl<number>;
  escalateAfterEtaOnly: FormControl<boolean>;
}

export function createStageTatRowForm(
  setting: Pick<
    StageTatSettingDto,
    | 'stage'
    | 'stageLabel'
    | 'thresholdHours'
    | 'escalationIntervalHours'
    | 'escalateAfterEtaOnly'
  >,
  readOnly = false,
): FormGroup<StageTatRowFormModel> {
  return new FormGroup<StageTatRowFormModel>({
    stage: new FormControl(setting.stage, { nonNullable: true }),
    stageLabel: new FormControl(setting.stageLabel, { nonNullable: true }),
    thresholdHours: new FormControl(setting.thresholdHours, {
      nonNullable: true,
      validators: [
        Validators.required,
        Validators.min(1),
        Validators.max(8760),
        Validators.pattern(/^[1-9]\d*$/),
      ],
    }),
    escalationIntervalHours: new FormControl(setting.escalationIntervalHours, {
      nonNullable: true,
      validators: [
        Validators.required,
        Validators.min(1),
        Validators.max(8760),
        Validators.pattern(/^[1-9]\d*$/),
      ],
    }),
    escalateAfterEtaOnly: new FormControl(
      { value: setting.escalateAfterEtaOnly, disabled: readOnly },
      { nonNullable: true },
    ),
  });
}

export function isStageTatRowDirty(
  current: {
    thresholdHours: number;
    escalationIntervalHours: number;
    escalateAfterEtaOnly: boolean;
  },
  saved:
    | Pick<
        StageTatSettingDto,
        'thresholdHours' | 'escalationIntervalHours' | 'escalateAfterEtaOnly'
      >
    | undefined,
): boolean {
  if (!saved) {
    return false;
  }
  return (
    Number(current.thresholdHours) !== Number(saved.thresholdHours) ||
    Number(current.escalationIntervalHours) !==
      Number(saved.escalationIntervalHours) ||
    Boolean(current.escalateAfterEtaOnly) !== Boolean(saved.escalateAfterEtaOnly)
  );
}

@Component({
  selector: 'app-admin-tat-settings',
  standalone: true,
  imports: [DatePipe, ReactiveFormsModule, SkeletonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="space-y-6">
      <div>
        <h1 class="font-display text-headline-lg text-primary">
          Stage TAT & Escalation Settings
        </h1>
        <p class="mt-1 max-w-3xl text-body-md text-secondary">
          Configure per-stage Turnaround Time (TAT) inactivity thresholds and
          automated repeat escalation intervals for this brand (LP-11). Save each
          stage inline once modified.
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

      <form [formGroup]="tatForm" class="rl-card p-0">
        <div class="rl-table-wrap border-0 shadow-none">
          @if (loading()) {
            <app-skeleton
              variant="table"
              [rows]="8"
              [columns]="authService.isReadOnlyBrandView() ? 5 : 6"
            />
          } @else {
            <table class="min-w-full divide-y divide-border text-left">
            <thead class="bg-elevated">
              <tr>
                <th class="rl-th">Workflow Stage</th>
                <th class="rl-th">Threshold (Hours)</th>
                <th class="rl-th">Escalation Repeat Interval (Hours)</th>
                <th class="rl-th">ETA Gate Rule</th>
                <th class="rl-th">Status</th>
                @if (!authService.isReadOnlyBrandView()) {
                  <th class="rl-th text-right">Action</th>
                }
              </tr>
            </thead>
            <tbody formArrayName="rows" class="divide-y divide-border">
              @for (
                rowGroup of rowsArray.controls;
                track rowGroup.controls.stage.value;
                let idx = $index
              ) {
                <tr
                  [formGroupName]="idx"
                  class="transition-colors hover:bg-elevated/60"
                >
                  <td class="rl-td">
                    <p class="font-semibold text-primary">
                      {{ rowGroup.controls.stageLabel.value }}
                    </p>
                    <p class="mt-0.5 font-mono text-mono-sm text-muted">
                      {{ rowGroup.controls.stage.value }}
                    </p>
                    @if (rowGroup.controls.stage.value === 'IN_TRANSIT') {
                      <p
                        data-testid="in-transit-eta-helper"
                        class="mt-1.5 inline-flex items-center gap-1.5 rounded-lg bg-status-info-bg px-2.5 py-1 text-body-sm font-medium text-status-info-fg"
                      >
                        <span
                          class="material-symbols-outlined text-[16px]"
                          aria-hidden="true"
                        >
                          schedule
                        </span>
                        <span>
                          Escalates only after Transporter's Estimated Delivery Date passes.
                        </span>
                      </p>
                    }
                  </td>

                  <td class="rl-td">
                    <input
                      type="number"
                      min="1"
                      step="1"
                      formControlName="thresholdHours"
                      (input)="onRowInput()"
                      (change)="onRowInput()"
                      [readonly]="authService.isReadOnlyBrandView()"
                      [attr.aria-label]="
                        rowGroup.controls.stageLabel.value + ' threshold hours'
                      "
                      class="rl-input w-28 font-mono tabular-nums"
                    />
                  </td>

                  <td class="rl-td">
                    <input
                      type="number"
                      min="1"
                      step="1"
                      formControlName="escalationIntervalHours"
                      (input)="onRowInput()"
                      (change)="onRowInput()"
                      [readonly]="authService.isReadOnlyBrandView()"
                      [attr.aria-label]="
                        rowGroup.controls.stageLabel.value + ' escalation interval hours'
                      "
                      class="rl-input w-28 font-mono tabular-nums"
                    />
                  </td>

                  <td class="rl-td">
                    @if (rowGroup.controls.stage.value === 'IN_TRANSIT') {
                      <label class="inline-flex min-h-touch cursor-pointer items-center gap-2.5">
                        <input
                          type="checkbox"
                          formControlName="escalateAfterEtaOnly"
                          (change)="onRowInput()"
                          class="h-5 w-5 rounded border-border accent-accent"
                        />
                        <span class="text-body-sm font-semibold text-primary">
                          Wait until ETA passes
                        </span>
                      </label>
                    } @else {
                      <span class="text-body-sm text-muted">
                        Standard stage timer
                      </span>
                    }
                  </td>

                  <td class="rl-td">
                    @if (recentlySavedStage() === rowGroup.controls.stage.value) {
                      <span class="rl-badge-ok">Saved</span>
                    } @else if (loadedSettings()[idx]?.isDefault) {
                      <span class="rl-badge-neutral">Default</span>
                    } @else {
                      <span class="rl-badge-ok">Custom Saved</span>
                      @if (loadedSettings()[idx]?.updatedAt; as ts) {
                        <p class="mt-0.5 font-mono text-mono-sm text-muted">
                          {{ ts | date: 'short' }}
                        </p>
                      }
                    }
                  </td>

                  @if (!authService.isReadOnlyBrandView()) {
                    <td class="rl-td text-right">
                      <button
                        type="button"
                        [attr.data-testid]="'save-tat-row-' + rowGroup.controls.stage.value"
                        [disabled]="!canSaveRow(idx)"
                        (click)="onSaveSingleRow(idx)"
                        class="rl-btn-primary px-4 py-2 text-label-sm"
                      >
                        {{
                          savingStage() === rowGroup.controls.stage.value
                            ? 'Saving...'
                            : 'Save'
                        }}
                      </button>
                    </td>
                  }
                </tr>
              }
            </tbody>
          </table>
          }
        </div>
      </form>
    </section>
  `,
})
export class AdminTatSettingsComponent implements OnInit {
  readonly authService = inject(AuthService);
  private readonly doaApi = inject(DoaApiService);

  readonly loading = signal<boolean>(false);
  readonly savingStage = signal<TatStage | null>(null);
  readonly recentlySavedStage = signal<TatStage | null>(null);
  readonly errorMessage = signal<string | null>(null);
  readonly successMessage = signal<string | null>(null);
  readonly loadedSettings = signal<StageTatSettingDto[]>([]);
  readonly formTick = signal<number>(0);
  private initialLoadStarted = false;

  readonly rowsArray = new FormArray<FormGroup<StageTatRowFormModel>>(
    SAFE_TAT_STAGES.map((stage) => {
      const defaults = SAFE_TAT_DEFAULTS[stage] ?? FALLBACK_TAT_DEFAULTS[stage];
      return createStageTatRowForm({
        stage,
        stageLabel: SAFE_TAT_LABELS[stage] ?? stage,
        thresholdHours: defaults.thresholdHours,
        escalationIntervalHours: defaults.escalationIntervalHours,
        escalateAfterEtaOnly: defaults.escalateAfterEtaOnly,
      });
    }),
  );

  readonly tatForm = new FormGroup({
    rows: this.rowsArray,
  });

  constructor() {
    effect(() => {
      const overrideId = this.authService.selectedBrandOverrideId();
      if (this.authService.isSuperAdmin() && overrideId) {
        void this.loadSettings();
      }
    });
  }

  ngOnInit(): void {
    if (!this.initialLoadStarted) {
      void this.loadSettings();
    }
  }

  onRowInput(): void {
    this.recentlySavedStage.set(null);
    this.formTick.update((n) => n + 1);
  }

  canSaveRow(index: number): boolean {
    this.formTick();
    if (this.authService.isReadOnlyBrandView() || this.loading()) {
      return false;
    }
    const group = this.rowsArray.at(index);
    const saved = this.loadedSettings()[index];
    if (!group || !saved) {
      return false;
    }
    if (this.savingStage() === group.controls.stage.value) {
      return false;
    }
    if (group.invalid) {
      return false;
    }
    return isStageTatRowDirty(group.getRawValue(), saved);
  }

  async loadSettings(): Promise<void> {
    if (
      this.authService.isSuperAdmin() &&
      !this.authService.selectedBrandOverrideId()
    ) {
      return;
    }

    this.initialLoadStarted = true;
    this.loading.set(true);
    this.errorMessage.set(null);

    try {
      const settings = await firstValueFrom(this.doaApi.listTatSettings());
      this.applySettingsToForm(settings);
    } catch (err) {
      this.errorMessage.set(
        this.extractApiMessage(err, 'Failed to load Stage TAT settings'),
      );
    } finally {
      this.loading.set(false);
    }
  }

  async onSaveSingleRow(index: number): Promise<void> {
    if (this.authService.isReadOnlyBrandView()) {
      return;
    }

    const group = this.rowsArray.at(index);
    if (!group) {
      return;
    }

    group.markAllAsTouched();
    if (group.invalid) {
      this.errorMessage.set(
        'Threshold and Escalation Repeat Interval must be whole hours greater than 0.',
      );
      return;
    }

    const raw = group.getRawValue();
    this.savingStage.set(raw.stage);
    this.recentlySavedStage.set(null);
    this.errorMessage.set(null);
    this.successMessage.set(null);

    try {
      const updated = await firstValueFrom(
        this.doaApi.updateSingleTatSetting(raw.stage, {
          threshold_hours: Number(raw.thresholdHours),
          escalation_interval_hours: Number(raw.escalationIntervalHours),
          escalate_after_eta_only: Boolean(raw.escalateAfterEtaOnly),
        }),
      );

      this.loadedSettings.update((list) =>
        list.map((item, i) => (i === index ? updated : item)),
      );
      group.patchValue({
        thresholdHours: updated.thresholdHours,
        escalationIntervalHours: updated.escalationIntervalHours,
        escalateAfterEtaOnly: updated.escalateAfterEtaOnly,
      });
      this.recentlySavedStage.set(updated.stage);
      this.successMessage.set(`Saved TAT settings for ${updated.stageLabel}.`);
      this.formTick.update((n) => n + 1);
    } catch (err) {
      this.errorMessage.set(
        this.extractApiMessage(err, 'Failed to save Stage TAT setting'),
      );
    } finally {
      this.savingStage.set(null);
    }
  }

  private applySettingsToForm(settings: StageTatSettingDto[]): void {
    const cleanSettings = settings.map((s) => ({
      ...s,
      stageLabel: SAFE_TAT_LABELS[s.stage] ?? s.stageLabel,
    }));
    this.loadedSettings.set(cleanSettings);
    const isReadOnly = this.authService.isReadOnlyBrandView();
    this.rowsArray.clear();
    for (const s of cleanSettings) {
      this.rowsArray.push(createStageTatRowForm(s, isReadOnly));
    }
    this.formTick.update((n) => n + 1);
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
