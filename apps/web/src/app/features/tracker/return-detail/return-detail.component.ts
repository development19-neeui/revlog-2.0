import {
  ChangeDetectionStrategy,
  Component,
  computed,
  HostListener,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import {
  METADATA_KEY_LABELS,
  RETURN_TICKET_STAGE_LABELS,
  type MetadataGroupSettingDto,
  type MetadataKey,
  type ReturnTicketStage,
  type TrackerReturnDetailAttachmentDto,
  type TrackerReturnDetailDto,
} from '@revlog/shared-types';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import {
  formatBytesCompact,
  ReturnsApiService,
} from '../../../core/services/returns-api.service';
import { SkeletonComponent } from '../../../shared/components/skeleton/skeleton.component';
import {
  formatTrackerCurrency,
  resolveStageBadgeClass,
  resolveTatBadge,
  type TatBadgePresentation,
} from '../dashboard/tracker-dashboard.component';

export const LIFECYCLE_PROGRESS_STAGES: readonly ReturnTicketStage[] = [
  'APPROVAL',
  'TRANSPORT_ASSIGN',
  'PICKUP_PENDING',
  'IN_TRANSIT',
  'WAREHOUSE_RECEIPT',
  'INSPECTION',
  'CLOSURE_TYPE_PENDING',
  'CLOSURE_SETTLEMENT',
  'CLOSED',
] as const;

const TERMINAL_STAGE_SET = new Set<ReturnTicketStage>([
  'CLOSED',
  'REJECTED',
  'CANCELLED',
]);

export function isTerminalTicketStage(stage: ReturnTicketStage): boolean {
  return TERMINAL_STAGE_SET.has(stage);
}

export function resolveWorkflowStepState(
  stepStage: ReturnTicketStage,
  currentStage: ReturnTicketStage,
): 'done' | 'active' | 'upcoming' {
  if (currentStage === 'CLOSED') {
    return 'done';
  }
  if (currentStage === 'REJECTED' || currentStage === 'CANCELLED') {
    return 'upcoming';
  }
  const stepIdx = LIFECYCLE_PROGRESS_STAGES.indexOf(stepStage);
  const currIdx = LIFECYCLE_PROGRESS_STAGES.indexOf(currentStage);
  if (stepIdx < 0 || currIdx < 0) return 'upcoming';
  if (stepIdx < currIdx) return 'done';
  if (stepIdx === currIdx) return 'active';
  return 'upcoming';
}

export function formatActivityEventBadge(eventType: string): {
  label: string;
  badgeClass: string;
  icon: string;
} {
  switch (eventType) {
    case 'COMMENT':
      return { label: 'Comment', badgeClass: 'rl-badge-info', icon: 'chat' };
    case 'CREATED':
      return {
        label: 'Created',
        badgeClass: 'rl-badge-ok',
        icon: 'add_circle',
      };
    case 'VALUE_OVERRIDDEN':
      return {
        label: 'Value Adjusted',
        badgeClass: 'rl-badge-warn',
        icon: 'tune',
      };
    case 'DIRECT_TO_WAREHOUSE_BYPASS':
      return {
        label: 'Direct to Warehouse',
        badgeClass: 'rl-badge-info',
        icon: 'warehouse',
      };
    case 'ATTACHMENT_ADDED':
      return {
        label: 'Attachment Added',
        badgeClass: 'rl-badge-neutral',
        icon: 'attach_file',
      };
    default:
      return {
        label: eventType.replace(/_/g, ' '),
        badgeClass: 'rl-badge-neutral',
        icon: 'history',
      };
  }
}

@Component({
  selector: 'app-return-detail',
  standalone: true,
  imports: [FormsModule, RouterLink, SkeletonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="space-y-6 pb-12">
      <!-- Top Back Bar -->
      <div class="flex flex-wrap items-center justify-between gap-3">
        <a
          routerLink="/tracker"
          role="button"
          class="rl-btn-secondary px-4 text-label-sm"
        >
          <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
            arrow_back
          </span>
          <span>Back to Return Queue</span>
        </a>

        @if (ticket(); as t) {
          <span class="font-mono text-mono-sm text-muted">
            Last activity: {{ formatTimestamp(t.last_activity_at) }}
          </span>
        }
      </div>

      @if (loading()) {
        <div class="space-y-5" data-testid="return-detail-skeleton">
          <app-skeleton variant="card" ariaLabel="Loading return ticket header" />
          <app-skeleton variant="card" ariaLabel="Loading valuation and dealer details" />
          <app-skeleton
            variant="table"
            [rows]="4"
            [columns]="5"
            ariaLabel="Loading invoice line items"
          />
        </div>
      } @else if (errorMessage()) {
        <div
          role="alert"
          class="rl-card flex items-start gap-3 border-status-danger bg-status-danger-bg text-status-danger-fg"
        >
          <span class="material-symbols-outlined mt-0.5 text-[22px]" aria-hidden="true">
            error
          </span>
          <div>
            <h1 class="font-display text-headline-sm">
              Unable to load return ticket
            </h1>
            <p class="mt-1 text-body-md">{{ errorMessage() }}</p>
          </div>
        </div>
      } @else if (ticket(); as t) {
        <!-- Header & Stage Progress Stepper -->
        <div class="rl-card space-y-6">
          <div class="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
            <div class="space-y-2">
              <div class="flex flex-wrap items-center gap-2">
                <span [class]="stageBadgeClass(t.current_stage)">
                  {{ stageLabel(t.current_stage) }}
                </span>
                @let tat = tatBadge(t);
                <span data-testid="detail-tat-badge" [class]="tat.badgeClass">
                  <span [class]="tat.dotClass"></span>
                  <span class="font-mono text-mono-sm">{{ tat.label }}</span>
                </span>
                @if (t.is_direct_to_warehouse) {
                  <span class="rl-badge-info">Direct to Warehouse</span>
                }
                @if (t.is_incomplete_return) {
                  <span class="rl-badge-warn">Incomplete Return</span>
                }
              </div>

              <h1
                data-testid="detail-return-code"
                class="font-mono text-headline-lg font-bold text-primary"
              >
                {{ t.return_code }}
              </h1>

              <p class="text-body-sm text-secondary">
                Initiated {{ formatTimestamp(t.created_at) }}
                @if (t.created_by_user) {
                  by <strong class="text-primary">{{ t.created_by_user.full_name }}</strong>
                }
                @if (t.assigned_user) {
                  • Assigned to
                  <strong class="text-primary">{{ t.assigned_user.full_name }}</strong>
                  @if (t.assigned_user.phone) {
                    (<a
                      [href]="'tel:' + t.assigned_user.phone"
                      class="font-mono text-accent hover:underline"
                    >{{ t.assigned_user.phone }}</a>)
                  }
                }
              </p>
            </div>

            <!-- Dealer Summary Card -->
            <div class="rl-subpanel min-w-[260px] max-w-md space-y-1.5">
              <div class="flex items-center justify-between gap-2">
                <span class="text-label-sm font-semibold uppercase tracking-wider text-muted">
                  Dealer
                </span>
                <span class="rl-badge-neutral font-mono text-mono-sm">
                  {{ t.dealer.code }}
                </span>
              </div>
              <p class="font-display text-title-md text-primary">
                {{ t.dealer.name }}
              </p>
              @if (t.dealer.company_name) {
                <p class="text-body-sm text-secondary">{{ t.dealer.company_name }}</p>
              }
              <p class="text-body-sm text-muted">{{ t.dealer.address }}</p>
              @if (t.dealer.phone) {
                <a
                  [href]="'tel:' + t.dealer.phone"
                  class="inline-flex min-h-touch items-center gap-1.5 font-mono text-mono-sm font-semibold text-accent hover:underline"
                >
                  <span class="material-symbols-outlined text-[16px]" aria-hidden="true">
                    call
                  </span>
                  <span>{{ t.dealer.phone }}</span>
                </a>
              }
            </div>
          </div>

          <!-- Horizontal Scrollable Workflow Progress Stepper -->
          <div aria-label="Return Lifecycle Progress" class="overflow-x-auto pb-1">
            @if (t.current_stage === 'REJECTED' || t.current_stage === 'CANCELLED') {
              <div
                class="flex items-center gap-2 rounded-lg border border-status-danger bg-status-danger-bg px-4 py-3 text-body-sm font-semibold text-status-danger-fg"
              >
                <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                  block
                </span>
                <span>
                  This return terminated at stage: {{ stageLabel(t.current_stage) }}
                </span>
              </div>
            } @else {
              <ol role="list" class="flex min-w-max items-center gap-2">
                @for (step of progressStages; track step) {
                  @let state = workflowStepState(step, t.current_stage);
                  <li class="flex items-center gap-2">
                    <span
                      [attr.aria-current]="state === 'active' ? 'step' : null"
                      [class]="
                        state === 'active'
                          ? 'inline-flex items-center gap-1.5 rounded-full bg-brand px-3.5 py-1.5 text-label-sm font-semibold text-brand-contrast'
                          : state === 'done'
                            ? 'inline-flex items-center gap-1.5 rounded-full bg-status-ok-bg px-3 py-1.5 text-label-sm font-semibold text-status-ok-fg'
                            : 'inline-flex items-center gap-1.5 rounded-full border border-border bg-elevated px-3 py-1.5 text-label-sm text-muted'
                      "
                    >
                      @if (state === 'done') {
                        <span
                          class="material-symbols-outlined text-[15px]"
                          aria-hidden="true"
                        >
                          check
                        </span>
                      }
                      <span>{{ stageLabel(step) }}</span>
                    </span>
                    @if (step !== 'CLOSED') {
                      <span class="text-muted" aria-hidden="true">&rarr;</span>
                    }
                  </li>
                }
              </ol>
            }
          </div>
        </div>

        <!-- Value & Classification Summary -->
        <div class="grid gap-6 lg:grid-cols-2">
          <div class="rl-card space-y-4">
            <h2 class="font-display text-headline-sm text-primary">
              Return Valuation
            </h2>

            <div class="grid gap-3 sm:grid-cols-2">
              <div class="rl-subpanel">
                <p class="text-label-sm font-semibold uppercase tracking-wider text-muted">
                  Initial Return Value
                </p>
                <p
                  data-testid="detail-initial-value"
                  class="mt-1 font-mono text-headline-md font-bold text-primary"
                >
                  {{ formatCurrency(t.initial_value) }}
                </p>
                @if (t.is_value_overridden) {
                  <span
                    data-testid="detail-value-overridden-badge"
                    class="rl-badge-warn mt-2"
                  >
                    Manually Adjusted
                  </span>
                }
              </div>

              <div class="rl-subpanel">
                <p class="text-label-sm font-semibold uppercase tracking-wider text-muted">
                  Calculated Reference Value
                </p>
                <p class="mt-1 font-mono text-headline-md font-semibold text-secondary">
                  {{ formatCurrency(t.calculated_value) }}
                </p>
                @if (t.return_value_slab_name) {
                  <span class="rl-badge-ok mt-2">
                    {{ groupAlias('RETURN_VALUE') }}: {{ t.return_value_slab_name }}
                  </span>
                }
              </div>
            </div>

            @if (t.final_closed_value !== null) {
              <div class="rl-subpanel flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p class="text-label-sm font-semibold uppercase tracking-wider text-muted">
                    Final Closed Value
                  </p>
                  <p class="font-mono text-title-md font-bold text-primary">
                    {{ formatCurrency(t.final_closed_value) }}
                  </p>
                </div>
                @if (t.value_variance !== null) {
                  <span class="rl-badge-neutral font-mono text-mono-sm">
                    Variance: {{ formatCurrency(t.value_variance) }}
                  </span>
                }
              </div>
            }
          </div>

          <div class="rl-card space-y-4">
            <h2 class="font-display text-headline-sm text-primary">
              Classification & Metadata
            </h2>

            <dl class="grid gap-3 sm:grid-cols-2">
              <div class="rl-subpanel">
                <dt class="text-label-sm font-semibold uppercase tracking-wider text-muted">
                  {{ groupAlias('REGION') }}
                </dt>
                <dd class="mt-1 text-body-md font-semibold text-primary">
                  {{ t.region_name ?? '—' }}
                </dd>
              </div>
              <div class="rl-subpanel">
                <dt class="text-label-sm font-semibold uppercase tracking-wider text-muted">
                  {{ groupAlias('RETURN_TYPE') }}
                </dt>
                <dd class="mt-1 text-body-md font-semibold text-primary">
                  {{ t.return_type_name ?? '—' }}
                </dd>
              </div>
              <div class="rl-subpanel">
                <dt class="text-label-sm font-semibold uppercase tracking-wider text-muted">
                  {{ groupAlias('RETURN_REASON') }}
                </dt>
                <dd class="mt-1 text-body-md font-semibold text-primary">
                  {{ t.return_reason_name ?? '—' }}
                </dd>
              </div>
              @if (t.return_sub_reason_name) {
                <div class="rl-subpanel">
                  <dt class="text-label-sm font-semibold uppercase tracking-wider text-muted">
                    {{ groupAlias('RETURN_SUB_REASON') }}
                  </dt>
                  <dd class="mt-1 text-body-md font-semibold text-primary">
                    {{ t.return_sub_reason_name }}
                  </dd>
                </div>
              }
              @if (t.purchase_duration_name) {
                <div class="rl-subpanel">
                  <dt class="text-label-sm font-semibold uppercase tracking-wider text-muted">
                    {{ groupAlias('PURCHASE_DURATION') }}
                  </dt>
                  <dd class="mt-1 text-body-md font-semibold text-primary">
                    {{ t.purchase_duration_name }}
                  </dd>
                </div>
              }
            </dl>

            @if (t.description) {
              <div class="rl-subpanel">
                <p class="text-label-sm font-semibold uppercase tracking-wider text-muted">
                  Initiator Description
                </p>
                <p class="mt-1 whitespace-pre-wrap text-body-md text-primary">
                  {{ t.description }}
                </p>
              </div>
            }
          </div>
        </div>

        <!-- Invoices & Line Items Grouped by Invoice # + Invoice Date -->
        <div class="rl-card space-y-5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="font-display text-headline-sm text-primary">
                Invoices & Return Line Items
              </h2>
              <p class="text-body-sm text-secondary">
                {{ t.invoice_groups.length }} invoice group(s) •
                {{ t.line_items.length }} line item(s)
              </p>
            </div>
          </div>

          <div class="space-y-4">
            @for (
              group of t.invoice_groups;
              track group.invoice_number + '-' + (group.invoice_date ?? '')
            ) {
              <div
                data-testid="detail-invoice-group"
                class="overflow-hidden rounded-xl border border-border"
              >
                <div class="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-elevated px-4 py-3">
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="font-mono text-mono-md font-semibold text-primary">
                      Invoice: {{ group.invoice_number }}
                    </span>
                    @if (group.invoice_date) {
                      <span class="rl-badge-neutral font-mono text-mono-sm">
                        {{ group.invoice_date }}
                      </span>
                    }
                    <span class="rl-badge-neutral font-mono text-mono-sm">
                      {{ group.items_count }} item(s) • {{ group.total_init_qty }} qty
                    </span>
                  </div>
                  <span class="font-mono text-mono-md font-semibold text-primary">
                    Subtotal: {{ formatCurrency(group.subtotal_value) }}
                  </span>
                </div>

                <div class="overflow-x-auto bg-surface">
                  <table class="min-w-full divide-y divide-border text-left">
                    <thead class="bg-elevated/60">
                      <tr>
                        <th scope="col" class="rl-th">Product</th>
                        <th scope="col" class="rl-th">Unit Price</th>
                        <th scope="col" class="rl-th">Initiated Qty</th>
                        @if (hasAnyInspectedQty(group.items)) {
                          <th scope="col" class="rl-th">Inspected Qty</th>
                        }
                      </tr>
                    </thead>
                    <tbody class="divide-y divide-border">
                      @for (item of group.items; track item.id) {
                        <tr>
                          <td class="rl-td">
                            <p class="font-mono text-mono-sm font-semibold text-accent">
                              {{ item.productCode }}
                            </p>
                            <p class="text-body-sm text-primary">
                              {{ item.productName }}
                            </p>
                          </td>
                          <td class="rl-td font-mono text-mono-sm">
                            {{ formatCurrency(item.unitPriceSnapshot) }}
                          </td>
                          <td class="rl-td">
                            <div class="flex flex-wrap items-center gap-1.5 font-mono text-mono-sm">
                              <span class="rl-badge-neutral">
                                Total: {{ item.initTotalQty }}
                              </span>
                              <span class="rl-badge-ok">OK: {{ item.initOkQty }}</span>
                              <span class="rl-badge-warn">
                                Scrap: {{ item.initScrapQty }}
                              </span>
                              <span class="rl-badge-danger">
                                Dmg: {{ item.initDamagedQty }}
                              </span>
                            </div>
                          </td>
                          @if (hasAnyInspectedQty(group.items)) {
                            <td class="rl-td">
                              @if (item.inspTotalQty !== null) {
                                <div class="flex flex-wrap items-center gap-1.5 font-mono text-mono-sm">
                                  <span class="rl-badge-neutral">
                                    Total: {{ item.inspTotalQty }}
                                  </span>
                                  <span class="rl-badge-ok">
                                    OK: {{ item.inspOkQty }}
                                  </span>
                                  <span class="rl-badge-warn">
                                    Scrap: {{ item.inspScrapQty }}
                                  </span>
                                  <span class="rl-badge-danger">
                                    Dmg: {{ item.inspDamagedQty }}
                                  </span>
                                </div>
                              } @else {
                                <span class="text-body-sm text-muted">Pending</span>
                              }
                            </td>
                          }
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              </div>
            }
          </div>
        </div>

        <!-- Stage-Grouped Attachments Gallery & Lightbox -->
        <div class="rl-card space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="font-display text-headline-sm text-primary">
              Attachments ({{ t.attachments.length }})
            </h2>
            <span class="text-body-sm text-muted">
              Private signed URLs valid for 15 minutes
            </span>
          </div>

          @if (t.attachment_groups.length === 0) {
            <p class="text-body-md text-muted">
              No attachments uploaded for this return yet.
            </p>
          } @else {
            <div class="space-y-5">
              @for (grp of t.attachment_groups; track grp.stage) {
                <div class="space-y-2.5">
                  <h3 class="text-label-sm font-semibold uppercase tracking-wider text-muted">
                    {{ grp.stage_label }} ({{ grp.attachments.length }})
                  </h3>
                  <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    @for (att of grp.attachments; track att.id) {
                      <div class="flex flex-col justify-between rounded-xl border border-border bg-elevated p-3">
                        @if (isImageAttachment(att) && att.signed_url) {
                          <button
                            type="button"
                            [attr.data-testid]="'open-lightbox-' + att.id"
                            (click)="openLightbox(att)"
                            class="group relative block overflow-hidden rounded-lg border border-border bg-surface text-left"
                          >
                            <img
                              [src]="att.signed_url"
                              [alt]="'Attachment ' + att.file_name"
                              class="h-32 w-full object-cover transition duration-150 group-hover:scale-[1.02]"
                            />
                          </button>
                        } @else {
                          <div
                            class="flex h-32 flex-col items-center justify-center gap-1.5 rounded-lg border border-border bg-surface text-secondary"
                          >
                            <span
                              class="material-symbols-outlined text-[32px] text-accent"
                              aria-hidden="true"
                            >
                              picture_as_pdf
                            </span>
                            <span class="font-mono text-mono-sm">PDF Document</span>
                          </div>
                        }

                        <div class="mt-2.5 flex items-center justify-between gap-2">
                          <div class="min-w-0">
                            <p class="truncate text-body-sm font-semibold text-primary">
                              {{ att.file_name }}
                            </p>
                            <p class="font-mono text-mono-sm text-muted">
                              {{ formatBytes(att.file_size_bytes) }}
                            </p>
                          </div>

                          @if (att.signed_url) {
                            @if (isImageAttachment(att)) {
                              <button
                                type="button"
                                (click)="openLightbox(att)"
                                class="rl-btn-secondary px-3 py-1 text-label-sm"
                              >
                                View
                              </button>
                            } @else {
                              <a
                                [href]="att.signed_url"
                                target="_blank"
                                rel="noopener noreferrer"
                                role="button"
                                class="rl-btn-secondary px-3 py-1 text-label-sm"
                              >
                                Open
                              </a>
                            }
                          }
                        </div>
                      </div>
                    }
                  </div>
                </div>
              }
            </div>
          }
        </div>

        <!-- Stage History & Chronological Activity Log / Comments -->
        <div class="grid gap-6 lg:grid-cols-5">
          <!-- Stage History (2 cols) -->
          <div class="rl-card space-y-4 lg:col-span-2">
            <h2 class="font-display text-headline-sm text-primary">
              Stage History & TAT
            </h2>

            <ol role="list" class="space-y-3">
              @for (hist of t.stage_history; track hist.id) {
                <li class="rl-subpanel space-y-1">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <span class="font-semibold text-primary">
                      {{ hist.stage_label }}
                    </span>
                    <span class="rl-badge-neutral font-mono text-mono-sm">
                      {{ hist.elapsed_hours }}h
                    </span>
                  </div>
                  <p class="text-body-sm text-secondary">
                    Action: <span class="font-mono">{{ hist.action }}</span>
                    @if (hist.assigned_to_user_name) {
                      • Assigned: {{ hist.assigned_to_user_name }}
                    }
                  </p>
                  <p class="font-mono text-mono-sm text-muted">
                    Entered {{ formatTimestamp(hist.entered_at) }}
                  </p>
                  @if (hist.remarks) {
                    <p class="pt-1 text-body-sm text-primary">{{ hist.remarks }}</p>
                  }
                </li>
              }
            </ol>
          </div>

          <!-- Activity Log & Comments Timeline (3 cols) -->
          <div class="rl-card space-y-5 lg:col-span-3">
            <h2 class="font-display text-headline-sm text-primary">
              Activity Log & Comments
            </h2>

            <ol role="list" class="space-y-3" data-testid="activity-log-timeline">
              @for (log of t.activity_logs; track log.id) {
                @let ev = eventBadge(log.event_type);
                <li
                  [class]="
                    log.event_type === 'COMMENT'
                      ? 'rounded-xl border border-border-strong bg-surface p-4'
                      : 'rl-subpanel'
                  "
                >
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="flex flex-wrap items-center gap-2">
                      <span [class]="ev.badgeClass">
                        <span
                          class="material-symbols-outlined text-[14px]"
                          aria-hidden="true"
                        >
                          {{ ev.icon }}
                        </span>
                        <span>{{ ev.label }}</span>
                      </span>
                      @if (log.actor_name) {
                        <span class="text-body-sm font-semibold text-primary">
                          {{ log.actor_name }}
                        </span>
                        @if (log.actor_code) {
                          <span class="font-mono text-mono-sm text-muted">
                            ({{ log.actor_code }})
                          </span>
                        }
                      }
                    </div>
                    <span class="font-mono text-mono-sm text-muted">
                      {{ formatTimestamp(log.created_at) }}
                    </span>
                  </div>
                  <p class="mt-2 whitespace-pre-wrap text-body-md text-primary">
                    {{ log.message }}
                  </p>
                </li>
              }
            </ol>

            <!-- Comment Composer / Guardrail Banners -->
            <div class="border-t border-border pt-4">
              @if (isTicketClosed()) {
                <div
                  role="status"
                  data-testid="ticket-closed-comments-banner"
                  class="flex items-center gap-2.5 rounded-xl border border-border bg-elevated p-4 text-body-sm font-semibold text-secondary"
                >
                  <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                    lock
                  </span>
                  <span>Ticket is closed — comments are disabled.</span>
                </div>
              } @else if (!authService.canPostTicketComments()) {
                <div
                  role="status"
                  data-testid="ticket-readonly-comments-banner"
                  class="flex items-center gap-2.5 rounded-xl border border-status-warn bg-status-warn-bg p-4 text-body-sm font-semibold text-status-warn-fg"
                >
                  <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                    visibility
                  </span>
                  <span>
                    @if (authService.isReadOnlyBrandView()) {
                      Super Admin Read-Only Mode — posting comments is disabled.
                    } @else {
                      Read-Only Access — General users cannot post comments on return
                      tickets.
                    }
                  </span>
                </div>
              } @else {
                <form
                  (ngSubmit)="onSubmitComment()"
                  data-testid="ticket-comment-form"
                  class="space-y-3"
                >
                  <label for="ticketCommentInput" class="rl-label">
                    Add Operational Comment
                  </label>
                  <textarea
                    id="ticketCommentInput"
                    name="comment"
                    rows="3"
                    maxlength="1000"
                    [ngModel]="commentDraft()"
                    (ngModelChange)="commentDraft.set($event)"
                    placeholder="Record follow-up notes, dealer coordination updates, or warehouse observations..."
                    class="rl-input"
                  ></textarea>

                  @if (commentError()) {
                    <p role="alert" class="text-body-sm font-semibold text-status-danger">
                      {{ commentError() }}
                    </p>
                  }

                  <div class="flex items-center justify-between gap-3">
                    <span class="font-mono text-mono-sm text-muted">
                      {{ commentDraft().trim().length }} / 1000
                    </span>
                    <button
                      type="submit"
                      data-testid="submit-comment-btn"
                      [disabled]="postingComment() || !commentDraft().trim()"
                      class="rl-btn-primary px-5 text-label-sm"
                    >
                      <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                        send
                      </span>
                      <span>
                        {{ postingComment() ? 'Posting...' : 'Post Comment' }}
                      </span>
                    </button>
                  </div>
                </form>
              }
            </div>
          </div>
        </div>
      }

      <!-- In-App Image Attachment Lightbox Modal -->
      @if (lightboxAttachment(); as imgAtt) {
        <div
          role="dialog"
          aria-modal="true"
          [attr.aria-label]="'Image preview: ' + imgAtt.file_name"
          data-testid="attachment-lightbox"
          (click)="closeLightbox()"
          class="fixed inset-0 z-50 flex items-center justify-center bg-app/85 p-4 backdrop-blur-sm"
        >
          <div
            (click)="$event.stopPropagation()"
            class="rl-card flex max-h-[92vh] w-full max-w-4xl flex-col gap-4 shadow-modal"
          >
            <div class="flex items-center justify-between gap-3 border-b border-border pb-3">
              <div class="min-w-0">
                <h2 class="truncate font-display text-title-md text-primary">
                  {{ imgAtt.file_name }}
                </h2>
                <p class="font-mono text-mono-sm text-muted">
                  {{ formatBytes(imgAtt.file_size_bytes) }}
                </p>
              </div>
              <button
                type="button"
                data-testid="close-lightbox-btn"
                aria-label="Close image preview"
                (click)="closeLightbox()"
                class="rl-btn-secondary px-4 text-label-sm"
              >
                Close
              </button>
            </div>

            <div class="flex flex-1 items-center justify-center overflow-auto rounded-lg bg-elevated p-2">
              @if (imgAtt.signed_url) {
                <img
                  [src]="imgAtt.signed_url"
                  [alt]="imgAtt.file_name"
                  class="max-h-[72vh] max-w-full rounded-lg object-contain"
                />
              }
            </div>
          </div>
        </div>
      }
    </section>
  `,
})
export class ReturnDetailComponent implements OnInit {
  readonly authService = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly returnsApi = inject(ReturnsApiService);

  readonly progressStages = LIFECYCLE_PROGRESS_STAGES;

  readonly loading = signal<boolean>(true);
  readonly errorMessage = signal<string | null>(null);
  readonly ticket = signal<TrackerReturnDetailDto | null>(null);

  readonly lightboxAttachment = signal<TrackerReturnDetailAttachmentDto | null>(
    null,
  );
  readonly commentDraft = signal<string>('');
  readonly postingComment = signal<boolean>(false);
  readonly commentError = signal<string | null>(null);

  readonly isTicketClosed = computed<boolean>(() => {
    const t = this.ticket();
    return t ? isTerminalTicketStage(t.current_stage) : false;
  });

  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    if (this.lightboxAttachment()) {
      this.closeLightbox();
    }
  }

  ngOnInit(): void {
    const ticketId = this.route.snapshot.paramMap.get('id');
    if (!ticketId) {
      this.errorMessage.set('Missing return ticket identifier in URL.');
      this.loading.set(false);
      return;
    }
    void this.loadTicket(ticketId);
  }

  groupAlias(key: MetadataKey): string {
    const aliases: readonly MetadataGroupSettingDto[] =
      this.ticket()?.group_aliases ?? [];
    const found = aliases.find((a) => a.metaKey === key);
    return found?.aliasLabel?.trim() || METADATA_KEY_LABELS[key];
  }

  stageLabel(stage: ReturnTicketStage): string {
    return RETURN_TICKET_STAGE_LABELS[stage] ?? stage;
  }

  stageBadgeClass(stage: ReturnTicketStage): string {
    return resolveStageBadgeClass(stage);
  }

  workflowStepState(
    step: ReturnTicketStage,
    current: ReturnTicketStage,
  ): 'done' | 'active' | 'upcoming' {
    return resolveWorkflowStepState(step, current);
  }

  tatBadge(t: TrackerReturnDetailDto): TatBadgePresentation {
    return resolveTatBadge(t);
  }

  eventBadge(eventType: string): {
    label: string;
    badgeClass: string;
    icon: string;
  } {
    return formatActivityEventBadge(eventType);
  }

  formatCurrency(value: number): string {
    return formatTrackerCurrency(value);
  }

  formatBytes(bytes: number): string {
    return formatBytesCompact(bytes);
  }

  formatTimestamp(iso: string): string {
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return iso;
    return new Intl.DateTimeFormat('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(ms));
  }

  isImageAttachment(att: TrackerReturnDetailAttachmentDto): boolean {
    return att.file_type.startsWith('image/');
  }

  hasAnyInspectedQty(
    items: ReadonlyArray<{ inspTotalQty: number | null }>,
  ): boolean {
    return items.some((item) => item.inspTotalQty !== null);
  }

  openLightbox(att: TrackerReturnDetailAttachmentDto): void {
    this.lightboxAttachment.set(att);
  }

  closeLightbox(): void {
    this.lightboxAttachment.set(null);
  }

  async onSubmitComment(): Promise<void> {
    const t = this.ticket();
    const trimmed = this.commentDraft().trim();
    if (!t || !trimmed || this.isTicketClosed() || !this.authService.canPostTicketComments()) {
      return;
    }

    this.postingComment.set(true);
    this.commentError.set(null);
    try {
      const createdLog = await firstValueFrom(
        this.returnsApi.addTicketComment(t.id, trimmed),
      );
      this.ticket.update((curr) =>
        curr
          ? {
              ...curr,
              last_activity_at: createdLog.created_at,
              activity_logs: [...curr.activity_logs, createdLog],
            }
          : curr,
      );
      this.commentDraft.set('');
    } catch (err) {
      this.commentError.set(
        this.extractErrorMessage(err, 'Unable to post comment.'),
      );
    } finally {
      this.postingComment.set(false);
    }
  }

  private async loadTicket(ticketId: string): Promise<void> {
    this.loading.set(true);
    this.errorMessage.set(null);
    try {
      const data = await firstValueFrom(
        this.returnsApi.getReturnDetail(ticketId),
      );
      this.ticket.set(data);
    } catch (err) {
      this.errorMessage.set(
        this.extractErrorMessage(err, 'Return ticket could not be loaded.'),
      );
    } finally {
      this.loading.set(false);
    }
  }

  private extractErrorMessage(err: unknown, fallback: string): string {
    if (typeof err === 'object' && err !== null && 'error' in err) {
      const body = (err as { error?: unknown }).error;
      if (typeof body === 'object' && body !== null) {
        const directMsg = (body as { message?: string | string[] }).message;
        if (Array.isArray(directMsg)) return directMsg.join(', ');
        if (typeof directMsg === 'string' && directMsg.trim()) return directMsg;
        const nestedMsg = (
          body as { error?: { message?: string | string[] } }
        ).error?.message;
        if (Array.isArray(nestedMsg)) return nestedMsg.join(', ');
        if (typeof nestedMsg === 'string' && nestedMsg.trim()) return nestedMsg;
      }
    }
    return err instanceof Error ? err.message : fallback;
  }
}
