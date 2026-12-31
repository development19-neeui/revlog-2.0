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
import { RouterLink } from '@angular/router';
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
  APPROVAL: 'Stage 2 — Sequential DOA Approval',
  TRANSPORT_ASSIGN: 'Stage 3a — Transporter Assignment',
  PICKUP_PENDING: 'Stage 3b — Pickup & Docket Pending',
  IN_TRANSIT: 'Stage 3c — In-Transit to Warehouse',
  WAREHOUSE_RECEIPT: 'Stage 4 — Warehouse Box Receipt',
  INSPECTION: 'Stage 5 — Item-Level Inspection',
  CLOSURE_TYPE_PENDING: 'Stage 6a — Closure Type Selection',
  CLOSURE_SETTLEMENT: 'Stage 6b — Financial / Warranty Settlement',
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

@Component({
  selector: 'app-admin-tat-settings',
  standalone: true,
  imports: [DatePipe, ReactiveFormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="space-y-6">
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 class="font-display text-headline-lg text-primary">
            Stage TAT & Escalation Settings
          </h1>
          <p class="mt-1 max-w-3xl text-body-md text-secondary">
            Configure per-stage Turnaround Time (TAT) inactivity thresholds and
            automated repeat escalation intervals for this brand (LP-11).
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-2.5">
          <a routerLink="/admin/doa" class="rl-btn-secondary px-4 text-label-sm">
            <span class="material-symbols-outlined text-[18px] text-accent" aria-hidden="true">
              rule
            </span>
            <span>Back to DOA Matrix</span>
          </a>

          @if (!authService.isReadOnlyBrandView()) {
            <button
              type="button"
              [disabled]="saving() || loading()"
              (click)="onResetDefaults()"
              class="rl-btn-secondary px-4 text-label-sm"
            >
              Reset Defaults
            </button>

            <button
              type="button"
              data-testid="save-tat-settings-btn"
              [disabled]="saving() || loading()"
              (click)="onSave()"
              class="rl-btn-primary"
            >
              <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                save
              </span>
              <span>{{ saving() ? 'Saving...' : 'Save TAT Settings' }}</span>
            </button>
          }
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

      <form [formGroup]="tatForm" (ngSubmit)="onSave()" class="rl-card p-0">
        <div class="rl-table-wrap border-0">
          <table class="min-w-full divide-y divide-border text-left">
            <thead class="bg-elevated">
              <tr>
                <th class="rl-th">Workflow Stage</th>
                <th class="rl-th">Threshold (Hours)</th>
                <th class="rl-th">Escalation Repeat Interval (Hours)</th>
                <th class="rl-th">ETA Gate Rule</th>
                <th class="rl-th">Status</th>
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
                    @if (loadedSettings()[idx]?.isDefault) {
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
                </tr>
              }
            </tbody>
          </table>
        </div>
      </form>
    </section>
  `,
})
export class AdminTatSettingsComponent implements OnInit {
  readonly authService = inject(AuthService);
  private readonly doaApi = inject(DoaApiService);

  readonly loading = signal<boolean>(false);
  readonly saving = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly successMessage = signal<string | null>(null);
  readonly loadedSettings = signal<StageTatSettingDto[]>([]);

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
    void this.loadSettings();
  }

  async loadSettings(): Promise<void> {
    if (
      this.authService.isSuperAdmin() &&
      !this.authService.selectedBrandOverrideId()
    ) {
      return;
    }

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

  onResetDefaults(): void {
    if (this.authService.isReadOnlyBrandView()) {
      return;
    }
    this.successMessage.set(null);
    this.errorMessage.set(null);
    for (const group of this.rowsArray.controls) {
      const stage = group.controls.stage.value;
      const defaults = SAFE_TAT_DEFAULTS[stage] ?? FALLBACK_TAT_DEFAULTS[stage];
      group.patchValue({
        thresholdHours: defaults.thresholdHours,
        escalationIntervalHours: defaults.escalationIntervalHours,
        escalateAfterEtaOnly: defaults.escalateAfterEtaOnly,
      });
    }
  }

  async onSave(): Promise<void> {
    if (this.authService.isReadOnlyBrandView()) {
      return;
    }

    this.tatForm.markAllAsTouched();
    if (this.tatForm.invalid) {
      this.errorMessage.set(
        'All Threshold and Escalation Repeat Interval values must be whole hours greater than 0.',
      );
      return;
    }

    const payload = {
      settings: this.rowsArray.controls.map((group) => {
        const raw = group.getRawValue();
        return {
          stage: raw.stage,
          thresholdHours: Number(raw.thresholdHours),
          escalationIntervalHours: Number(raw.escalationIntervalHours),
          escalateAfterEtaOnly: Boolean(raw.escalateAfterEtaOnly),
        };
      }),
    };

    this.saving.set(true);
    this.errorMessage.set(null);
    this.successMessage.set(null);

    try {
      const saved = await firstValueFrom(this.doaApi.saveTatSettings(payload));
      this.applySettingsToForm(saved);
      this.successMessage.set(
        'Saved Stage TAT & Escalation settings across all 8 workflow stages.',
      );
    } catch (err) {
      this.errorMessage.set(
        this.extractApiMessage(err, 'Failed to save Stage TAT settings'),
      );
    } finally {
      this.saving.set(false);
    }
  }

  private applySettingsToForm(settings: StageTatSettingDto[]): void {
    this.loadedSettings.set(settings);
    const isReadOnly = this.authService.isReadOnlyBrandView();
    this.rowsArray.clear();
    for (const s of settings) {
      this.rowsArray.push(createStageTatRowForm(s, isReadOnly));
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
