import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  OnDestroy,
  OnInit,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import {
  METADATA_KEY_LABELS,
  RETURN_TICKET_STAGE_LABELS,
  type MetadataGroupSettingDto,
  type MetadataKey,
  type ReturnTicketStage,
  type TrackerAssignableUserOptionDto,
  type TrackerDashboardFilterOptionsDto,
  type TrackerDashboardStageFilter,
  type TrackerDashboardSummaryDto,
  type TrackerReturnListItemDto,
  type TrackerTatFilter,
} from '@revlog/shared-types';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { ReturnsApiService } from '../../../core/services/returns-api.service';
import { FilterDrawerComponent } from '../../../shared/components/filter-drawer/filter-drawer.component';
import { SkeletonComponent } from '../../../shared/components/skeleton/skeleton.component';

export type DashboardKpiTileKey =
  | 'OPEN_TODAY'
  | 'ASSIGNED_TO_ME'
  | 'STAGE_BREACHED'
  | 'APPROVAL'
  | 'TRANSPORT_ASSIGN'
  | 'PICKUP_PENDING'
  | 'IN_TRANSIT'
  | 'WAREHOUSE_RECEIPT'
  | 'INSPECTION'
  | 'CLOSURE_PENDING'
  | 'CLOSED'
  | 'REJECTED';

export interface DashboardKpiTileMeta {
  key: DashboardKpiTileKey;
  label: string;
  icon: string;
  tone: 'neutral' | 'accent' | 'danger' | 'ok';
}

export const DASHBOARD_KPI_TILES: readonly DashboardKpiTileMeta[] = [
  { key: 'OPEN_TODAY', label: 'Open Today', icon: 'today', tone: 'accent' },
  {
    key: 'ASSIGNED_TO_ME',
    label: 'Assigned to Me',
    icon: 'assignment_ind',
    tone: 'accent',
  },
  {
    key: 'STAGE_BREACHED',
    label: 'Stage Overdue',
    icon: 'schedule',
    tone: 'danger',
  },
  { key: 'APPROVAL', label: 'Approval', icon: 'approval', tone: 'neutral' },
  {
    key: 'TRANSPORT_ASSIGN',
    label: 'Transporter Assignment',
    icon: 'local_shipping',
    tone: 'neutral',
  },
  {
    key: 'PICKUP_PENDING',
    label: 'Pickup Pending',
    icon: 'package_2',
    tone: 'neutral',
  },
  { key: 'IN_TRANSIT', label: 'In Transit', icon: 'route', tone: 'neutral' },
  {
    key: 'WAREHOUSE_RECEIPT',
    label: 'Warehouse Receipt',
    icon: 'warehouse',
    tone: 'neutral',
  },
  {
    key: 'INSPECTION',
    label: 'Inspection',
    icon: 'fact_check',
    tone: 'neutral',
  },
  {
    key: 'CLOSURE_PENDING',
    label: 'Closure Pending',
    icon: 'pending_actions',
    tone: 'neutral',
  },
  { key: 'CLOSED', label: 'Closed', icon: 'check_circle', tone: 'ok' },
  { key: 'REJECTED', label: 'Rejected', icon: 'cancel', tone: 'danger' },
] as const;

export const DASHBOARD_STAGE_OPTIONS: ReadonlyArray<{
  value: TrackerDashboardStageFilter;
  label: string;
}> = [
  { value: 'APPROVAL', label: 'Approval' },
  { value: 'TRANSPORT_ASSIGN', label: 'Transporter Assignment' },
  { value: 'PICKUP_PENDING', label: 'Pickup Pending' },
  { value: 'IN_TRANSIT', label: 'In Transit' },
  { value: 'WAREHOUSE_RECEIPT', label: 'Warehouse Receipt' },
  { value: 'INSPECTION', label: 'Inspection' },
  { value: 'CLOSURE_PENDING', label: 'Closure Pending (All)' },
  { value: 'CLOSURE_TYPE_PENDING', label: 'Closure Type Selection' },
  { value: 'CLOSURE_SETTLEMENT', label: 'Closure Settlement' },
  { value: 'CLOSED', label: 'Closed' },
  { value: 'REJECTED', label: 'Rejected' },
];

export interface TrackerDashboardFilterState {
  dateFrom: string;
  dateTo: string;
  minValue: string;
  maxValue: string;
  stage: TrackerDashboardStageFilter | '';
  regionId: string;
  returnTypeId: string;
  assignedUserId: string;
  tatFilter: TrackerTatFilter | '';
}

export function createEmptyTrackerFilters(): TrackerDashboardFilterState {
  return {
    dateFrom: '',
    dateTo: '',
    minValue: '',
    maxValue: '',
    stage: '',
    regionId: '',
    returnTypeId: '',
    assignedUserId: '',
    tatFilter: '',
  };
}

export function countActiveTrackerFilters(
  filters: TrackerDashboardFilterState,
): number {
  let count = 0;
  if (filters.dateFrom || filters.dateTo) count += 1;
  if (filters.minValue.trim() || filters.maxValue.trim()) count += 1;
  if (filters.stage) count += 1;
  if (filters.regionId) count += 1;
  if (filters.returnTypeId) count += 1;
  if (filters.assignedUserId) count += 1;
  if (filters.tatFilter) count += 1;
  return count;
}

export function filterAssignableUsers(
  users: readonly TrackerAssignableUserOptionDto[],
  query: string,
): TrackerAssignableUserOptionDto[] {
  const q = query.trim().toLowerCase();
  if (!q) {
    return [...users];
  }
  return users.filter(
    (u) =>
      (u.code ?? '').toLowerCase().includes(q) ||
      u.fullName.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q),
  );
}

export interface TatBadgePresentation {
  badgeClass: string;
  dotClass: string;
  label: string;
  severity: 'ok' | 'warn' | 'danger';
}

/**
 * Resolves semantic color-coded TAT badge classes using Stitch theme tokens.
 */
export function resolveTatBadge(
  item: Pick<
    TrackerReturnListItemDto,
    | 'current_stage'
    | 'elapsed_total_hours'
    | 'elapsed_stage_hours'
    | 'stage_threshold_hours'
    | 'is_stage_overdue'
  >,
): TatBadgePresentation {
  if (
    item.current_stage === 'CLOSED' ||
    item.current_stage === 'REJECTED' ||
    item.current_stage === 'CANCELLED'
  ) {
    return {
      badgeClass: 'rl-badge-neutral',
      dotClass: 'h-1.5 w-1.5 rounded-full bg-text-muted',
      label: `${item.elapsed_total_hours}h total`,
      severity: 'ok',
    };
  }

  if (item.is_stage_overdue || item.elapsed_total_hours > 48) {
    const suffix = item.is_stage_overdue ? 'Overdue' : '>48h';
    return {
      badgeClass: 'rl-badge-danger',
      dotClass: 'h-1.5 w-1.5 rounded-full bg-status-danger',
      label: `${item.elapsed_stage_hours}h • ${suffix}`,
      severity: 'danger',
    };
  }

  if (item.elapsed_total_hours > 24) {
    return {
      badgeClass: 'rl-badge-warn',
      dotClass: 'h-1.5 w-1.5 rounded-full bg-status-warn',
      label: `${item.elapsed_stage_hours}h • >24h`,
      severity: 'warn',
    };
  }

  return {
    badgeClass: 'rl-badge-ok',
    dotClass: 'h-1.5 w-1.5 rounded-full bg-status-ok',
    label: `${item.elapsed_stage_hours}h • In SLA`,
    severity: 'ok',
  };
}

export function resolveStageBadgeClass(stage: ReturnTicketStage): string {
  switch (stage) {
    case 'CLOSED':
      return 'rl-badge-ok';
    case 'REJECTED':
    case 'CANCELLED':
      return 'rl-badge-danger';
    case 'IN_TRANSIT':
    case 'TRANSPORT_ASSIGN':
    case 'PICKUP_PENDING':
      return 'rl-badge-info';
    case 'APPROVAL':
    case 'CLOSURE_TYPE_PENDING':
    case 'CLOSURE_SETTLEMENT':
      return 'rl-badge-warn';
    default:
      return 'rl-badge-neutral';
  }
}

export function formatTrackerCurrency(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `₹${safe.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function getTodayIstDateString(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

@Component({
  selector: 'app-tracker-dashboard',
  standalone: true,
  imports: [FormsModule, RouterLink, FilterDrawerComponent, SkeletonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="space-y-6">
      <!-- Page Title -->
      <div>
        <h1 class="font-display text-headline-lg text-primary">
          Operational Return Queue
        </h1>
        <p class="mt-1 text-body-md text-secondary">
          Tap any stage KPI tile to drill down, filter by TAT or Assigned In-charge,
          and open any return to inspect its full audit timeline.
        </p>
      </div>

      @if (errorMessage()) {
        <div
          role="alert"
          class="flex items-start gap-2.5 rounded-xl border border-status-danger bg-status-danger-bg p-4 text-body-md text-status-danger-fg"
        >
          <span class="material-symbols-outlined mt-0.5 text-[20px]" aria-hidden="true">
            error
          </span>
          <span>{{ errorMessage() }}</span>
        </div>
      }

      <!-- Tappable KPI Count Tiles -->
      <div
        aria-label="Operational Stage KPIs"
        data-testid="tracker-kpi-grid"
        class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6"
      >
        @if (loadingSummary()) {
          @for (idx of [0, 1, 2, 3, 4, 5]; track idx) {
            <app-skeleton variant="card" ariaLabel="Loading dashboard KPI count" />
          }
        } @else {
          @for (tile of kpiTiles; track tile.key) {
            <button
              type="button"
              [attr.data-testid]="'kpi-tile-' + tile.key"
              [attr.aria-pressed]="activeKpiTile() === tile.key"
              (click)="onTapKpiTile(tile.key)"
              [class]="kpiTileButtonClass(tile)"
            >
              <div class="flex w-full items-center justify-between gap-2">
                <span class="truncate text-label-sm font-semibold opacity-85">
                  {{ tile.label }}
                </span>
                <span
                  class="material-symbols-outlined text-[18px] opacity-80"
                  aria-hidden="true"
                >
                  {{ tile.icon }}
                </span>
              </div>
              <p class="mt-2 font-mono text-headline-lg font-bold leading-none">
                {{ kpiCount(tile.key) }}
              </p>
            </button>
          }
        }
      </div>

      <!-- Uniform Operational List Card -->
      <div class="rl-card p-0">
        <!-- Uniform List Toolbar Inside Card Header -->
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
                data-testid="tracker-search-input"
                aria-label="Search Return Code, Dealer Name, or Dealer Code"
                [ngModel]="searchQuery()"
                (ngModelChange)="onSearchInput($event)"
                placeholder="Search Return Code, Dealer Name, or Code..."
                class="min-h-touch w-full rounded-full border border-border bg-elevated pl-10 pr-4 text-body-md text-primary placeholder:text-muted focus:border-accent focus:bg-surface focus:outline-none"
              />
            </div>

            <button
              type="button"
              data-testid="my-action-items-toggle"
              [attr.aria-pressed]="myActionItems()"
              (click)="toggleMyActionItems()"
              [class]="
                myActionItems()
                  ? 'rl-filter-pill rl-filter-pill-active'
                  : 'rl-filter-pill'
              "
            >
              <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                assignment_ind
              </span>
              <span>My Action Items</span>
            </button>

            <button
              type="button"
              data-testid="open-tracker-filter-btn"
              (click)="openFilterDrawer()"
              class="rl-btn-secondary px-3.5 text-label-sm"
            >
              <span class="material-symbols-outlined text-[18px] text-accent" aria-hidden="true">
                tune
              </span>
              <span>Filter</span>
              @if (activeFilterCount() > 0) {
                <span
                  data-testid="tracker-filter-badge"
                  class="rl-badge-info font-mono text-mono-sm"
                >
                  {{ activeFilterCount() }}
                </span>
              }
            </button>

            <span class="rl-badge-neutral font-mono text-mono-sm">
              {{ totalCount() }} Return(s)
            </span>
          </div>

          @if (authService.canInitiateReturns()) {
            <a
              routerLink="/tracker/create"
              role="button"
              data-testid="dashboard-create-return-cta"
              class="rl-btn-primary px-5 text-label-sm"
            >
              <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                add
              </span>
              <span>+ Create Return</span>
            </a>
          }
        </div>

        <!-- Ticket List Body -->
        @if (loadingList()) {
          <app-skeleton
            variant="table"
            [rows]="6"
            [columns]="7"
            ariaLabel="Loading return tickets"
          />
        } @else if (items().length === 0) {
          <div class="px-5 py-12 text-center">
            <span
              class="material-symbols-outlined text-[40px] text-muted"
              aria-hidden="true"
            >
              inbox
            </span>
            <p class="mt-2 font-display text-title-md text-primary">
              No return tickets match your current filters
            </p>
            <p class="mt-1 text-body-sm text-secondary">
              Try clearing a KPI tile or adjusting your search and filter drawer
              criteria.
            </p>
            @if (hasAnyActiveFilter()) {
              <button
                type="button"
                (click)="clearAllFilters()"
                class="rl-btn-secondary mt-4 px-5 text-label-sm"
              >
                Reset All Filters
              </button>
            }
          </div>
        } @else {
          <!-- Desktop & Landscape iPad Table View -->
          <div class="hidden overflow-x-auto md:block">
            <table class="min-w-full divide-y divide-border text-left">
              <thead class="bg-elevated">
                <tr>
                  <th scope="col" class="rl-th">Return Code</th>
                  <th scope="col" class="rl-th">Dealer</th>
                  <th scope="col" class="rl-th">
                    {{ groupAlias('REGION') }} & {{ groupAlias('RETURN_TYPE') }}
                  </th>
                  <th scope="col" class="rl-th">Stage</th>
                  <th scope="col" class="rl-th">Initial Value</th>
                  <th scope="col" class="rl-th">Assigned In-Charge</th>
                  <th scope="col" class="rl-th">TAT</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-border">
                @for (ticket of items(); track ticket.id) {
                  <tr
                    data-testid="tracker-ticket-row"
                    (click)="openTicketDetail(ticket.id)"
                    class="cursor-pointer transition-colors hover:bg-elevated/60"
                  >
                    <td class="rl-td">
                      <p class="font-mono text-mono-md font-semibold text-accent">
                        {{ ticket.return_code }}
                      </p>
                      @if (ticket.is_direct_to_warehouse) {
                        <span class="rl-badge-info mt-1 text-[11px]">
                          Direct to Warehouse
                        </span>
                      }
                    </td>
                    <td class="rl-td">
                      <p class="font-semibold text-primary">
                        {{ ticket.dealer_name }}
                      </p>
                      <p class="font-mono text-mono-sm text-muted">
                        {{ ticket.dealer_code }}
                      </p>
                    </td>
                    <td class="rl-td">
                      <p class="text-body-sm font-medium text-primary">
                        {{ ticket.region_name ?? '—' }}
                      </p>
                      <p class="text-body-sm text-secondary">
                        {{ ticket.return_type_name ?? '—' }}
                      </p>
                    </td>
                    <td class="rl-td">
                      <span [class]="stageBadgeClass(ticket.current_stage)">
                        {{ stageLabel(ticket.current_stage) }}
                      </span>
                    </td>
                    <td class="rl-td font-mono text-mono-md font-semibold text-primary">
                      {{ formatCurrency(ticket.initial_value) }}
                    </td>
                    <td class="rl-td">
                      @if (ticket.assigned_user_name) {
                        <p class="text-body-sm font-medium text-primary">
                          {{ ticket.assigned_user_name }}
                        </p>
                        @if (ticket.assigned_user_phone) {
                          <a
                            [href]="'tel:' + ticket.assigned_user_phone"
                            (click)="$event.stopPropagation()"
                            class="mt-0.5 inline-flex items-center gap-1 font-mono text-mono-sm text-accent hover:underline"
                          >
                            <span
                              class="material-symbols-outlined text-[14px]"
                              aria-hidden="true"
                            >
                              call
                            </span>
                            <span>{{ ticket.assigned_user_phone }}</span>
                          </a>
                        }
                      } @else {
                        <span class="text-body-sm text-muted">Unassigned</span>
                      }
                    </td>
                    <td class="rl-td">
                      @let tat = tatBadge(ticket);
                      <span
                        [attr.data-testid]="'tat-badge-' + ticket.id"
                        [class]="tat.badgeClass"
                      >
                        <span [class]="tat.dotClass"></span>
                        <span class="font-mono text-mono-sm">{{ tat.label }}</span>
                      </span>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>

          <!-- Portrait iPad & Phone High-Readability Cards -->
          <div class="divide-y divide-border md:hidden">
            @for (ticket of items(); track ticket.id) {
              <div
                data-testid="tracker-ticket-card"
                (click)="openTicketDetail(ticket.id)"
                class="cursor-pointer space-y-3 p-4 transition-colors hover:bg-elevated/60"
              >
                <div class="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p class="font-mono text-mono-md font-semibold text-accent">
                      {{ ticket.return_code }}
                    </p>
                    <p class="mt-0.5 font-semibold text-primary">
                      {{ ticket.dealer_name }}
                      <span class="font-mono text-mono-sm font-normal text-muted">
                        ({{ ticket.dealer_code }})
                      </span>
                    </p>
                  </div>
                  @let tat = tatBadge(ticket);
                  <span [class]="tat.badgeClass">
                    <span [class]="tat.dotClass"></span>
                    <span class="font-mono text-mono-sm">{{ tat.label }}</span>
                  </span>
                </div>

                <div class="flex flex-wrap items-center gap-2">
                  <span [class]="stageBadgeClass(ticket.current_stage)">
                    {{ stageLabel(ticket.current_stage) }}
                  </span>
                  @if (ticket.is_direct_to_warehouse) {
                    <span class="rl-badge-info">Direct to Warehouse</span>
                  }
                  <span class="rl-badge-neutral font-mono text-mono-sm text-primary">
                    {{ formatCurrency(ticket.initial_value) }}
                  </span>
                </div>

                <div class="flex flex-wrap items-center justify-between gap-2 text-body-sm text-secondary">
                  <span>
                    {{ ticket.region_name ?? '—' }} •
                    {{ ticket.return_type_name ?? '—' }}
                  </span>
                  @if (ticket.assigned_user_name) {
                    <span class="flex items-center gap-2">
                      <span>{{ ticket.assigned_user_name }}</span>
                      @if (ticket.assigned_user_phone) {
                        <a
                          [href]="'tel:' + ticket.assigned_user_phone"
                          (click)="$event.stopPropagation()"
                          class="inline-flex min-h-touch items-center gap-1 rounded-full border border-border bg-elevated px-3 font-mono text-mono-sm text-accent"
                        >
                          <span
                            class="material-symbols-outlined text-[16px]"
                            aria-hidden="true"
                          >
                            call
                          </span>
                          <span>Call</span>
                        </a>
                      }
                    </span>
                  }
                </div>
              </div>
            }
          </div>

          <!-- Pagination Footer -->
          <div class="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-3.5">
            <span class="font-mono text-mono-sm text-muted">
              Page {{ page() }} of {{ totalPages() }} ({{ totalCount() }} total)
            </span>
            <div class="flex items-center gap-2">
              <button
                type="button"
                data-testid="tracker-prev-page"
                [disabled]="page() <= 1 || loadingList()"
                (click)="goToPage(page() - 1)"
                class="rl-btn-secondary px-4 text-label-sm"
              >
                Previous
              </button>
              <button
                type="button"
                data-testid="tracker-next-page"
                [disabled]="page() >= totalPages() || loadingList()"
                (click)="goToPage(page() + 1)"
                class="rl-btn-secondary px-4 text-label-sm"
              >
                Next
              </button>
            </div>
          </div>
        }
      </div>

      <!-- Right-Side Slide-Over Filter Drawer -->
      <app-filter-drawer
        [open]="filterDrawerOpen()"
        title="Filter Return Queue"
        subtitle="Combine date, value, stage, metadata, in-charge, and TAT criteria."
        [activeCount]="draftActiveFilterCount()"
        (closed)="filterDrawerOpen.set(false)"
        (applied)="applyDrawerFilters()"
        (cleared)="clearDrawerFilters()"
      >
        <!-- Date Range -->
        <fieldset class="space-y-2">
          <legend class="rl-label">Date Range (Created IST)</legend>
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label for="filterDateFrom" class="block text-body-sm text-muted">
                From
              </label>
              <input
                id="filterDateFrom"
                type="date"
                [ngModel]="draftFilters().dateFrom"
                (ngModelChange)="patchDraftFilter('dateFrom', $event)"
                class="rl-input mt-1 font-mono text-body-sm"
              />
            </div>
            <div>
              <label for="filterDateTo" class="block text-body-sm text-muted">
                To
              </label>
              <input
                id="filterDateTo"
                type="date"
                [ngModel]="draftFilters().dateTo"
                (ngModelChange)="patchDraftFilter('dateTo', $event)"
                class="rl-input mt-1 font-mono text-body-sm"
              />
            </div>
          </div>
        </fieldset>

        <!-- Value Range -->
        <fieldset class="space-y-2">
          <legend class="rl-label">Return Value Range (₹)</legend>
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label for="filterMinVal" class="block text-body-sm text-muted">
                Min Value
              </label>
              <input
                id="filterMinVal"
                type="number"
                min="0"
                placeholder="0"
                [ngModel]="draftFilters().minValue"
                (ngModelChange)="patchDraftFilter('minValue', $event)"
                class="rl-input mt-1 font-mono text-body-sm"
              />
            </div>
            <div>
              <label for="filterMaxVal" class="block text-body-sm text-muted">
                Max Value
              </label>
              <input
                id="filterMaxVal"
                type="number"
                min="0"
                placeholder="Any"
                [ngModel]="draftFilters().maxValue"
                (ngModelChange)="patchDraftFilter('maxValue', $event)"
                class="rl-input mt-1 font-mono text-body-sm"
              />
            </div>
          </div>
        </fieldset>

        <!-- Stage -->
        <div>
          <label for="filterStageSelect" class="rl-label">Workflow Stage</label>
          <select
            id="filterStageSelect"
            [ngModel]="draftFilters().stage"
            (ngModelChange)="patchDraftFilter('stage', $event)"
            class="rl-input mt-1.5"
          >
            <option value="">All Stages</option>
            @for (opt of stageOptions; track opt.value) {
              <option [value]="opt.value">{{ opt.label }}</option>
            }
          </select>
        </div>

        <!-- Region (Brand Group Alias) -->
        <div>
          <label for="filterRegionSelect" class="rl-label">
            {{ groupAlias('REGION') }}
          </label>
          @if (loadingFilterOptions()) {
            <div class="mt-1.5"><app-skeleton variant="select" /></div>
          } @else {
            <select
              id="filterRegionSelect"
              [ngModel]="draftFilters().regionId"
              (ngModelChange)="patchDraftFilter('regionId', $event)"
              class="rl-input mt-1.5"
            >
              <option value="">All {{ groupAlias('REGION') }}</option>
              @for (reg of filterOptions()?.regions ?? []; track reg.id) {
                <option [value]="reg.id">{{ reg.label }}</option>
              }
            </select>
          }
        </div>

        <!-- Return Type (Brand Group Alias) -->
        <div>
          <label for="filterReturnTypeSelect" class="rl-label">
            {{ groupAlias('RETURN_TYPE') }}
          </label>
          @if (loadingFilterOptions()) {
            <div class="mt-1.5"><app-skeleton variant="select" /></div>
          } @else {
            <select
              id="filterReturnTypeSelect"
              [ngModel]="draftFilters().returnTypeId"
              (ngModelChange)="patchDraftFilter('returnTypeId', $event)"
              class="rl-input mt-1.5"
            >
              <option value="">All {{ groupAlias('RETURN_TYPE') }}</option>
              @for (rt of filterOptions()?.returnTypes ?? []; track rt.id) {
                <option [value]="rt.id">{{ rt.label }}</option>
              }
            </select>
          }
        </div>

        <!-- Searchable Assigned In-Charge Combobox -->
        <div class="space-y-2">
          <label for="filterAssigneeSearch" class="rl-label">
            Assigned In-Charge
          </label>
          <input
            id="filterAssigneeSearch"
            type="search"
            autocorrect="off"
            spellcheck="false"
            [ngModel]="assigneeSearchQuery()"
            (ngModelChange)="assigneeSearchQuery.set($event)"
            placeholder="Search by User Code, Name, or Email..."
            class="rl-input text-body-sm"
          />
          @if (loadingFilterOptions()) {
            <app-skeleton variant="select" />
          } @else {
            <select
              id="filterAssigneeSelect"
              aria-label="Select Assigned In-Charge"
              [ngModel]="draftFilters().assignedUserId"
              (ngModelChange)="patchDraftFilter('assignedUserId', $event)"
              class="rl-input"
            >
              <option value="">All Assigned Users</option>
              @for (u of filteredAssignableUsers(); track u.userId) {
                <option [value]="u.userId">
                  {{ u.code ? u.code + ' — ' : '' }}{{ u.fullName }} ({{ u.email }})
                </option>
              }
            </select>
          }
        </div>

        <!-- TAT Status -->
        <div>
          <label for="filterTatSelect" class="rl-label">TAT Status</label>
          <select
            id="filterTatSelect"
            [ngModel]="draftFilters().tatFilter"
            (ngModelChange)="patchDraftFilter('tatFilter', $event)"
            class="rl-input mt-1.5"
          >
            <option value="">All TAT Statuses</option>
            <option value="GT_24H">&gt; 24 Hours</option>
            <option value="GT_48H">&gt; 48 Hours</option>
            <option value="STAGE_OVERDUE">Stage Overdue</option>
          </select>
        </div>
      </app-filter-drawer>
    </section>
  `,
})
export class TrackerDashboardComponent implements OnInit, OnDestroy {
  readonly authService = inject(AuthService);
  private readonly returnsApi = inject(ReturnsApiService);
  private readonly router = inject(Router);

  readonly kpiTiles = DASHBOARD_KPI_TILES;
  readonly stageOptions = DASHBOARD_STAGE_OPTIONS;

  readonly loadingSummary = signal<boolean>(true);
  readonly loadingList = signal<boolean>(true);
  readonly loadingFilterOptions = signal<boolean>(true);
  readonly errorMessage = signal<string | null>(null);

  readonly summary = signal<TrackerDashboardSummaryDto | null>(null);
  readonly filterOptions = signal<TrackerDashboardFilterOptionsDto | null>(null);
  readonly items = signal<TrackerReturnListItemDto[]>([]);
  readonly totalCount = signal<number>(0);
  readonly page = signal<number>(1);
  readonly limit = 20;

  readonly searchQuery = signal<string>('');
  readonly myActionItems = signal<boolean>(false);
  readonly activeKpiTile = signal<DashboardKpiTileKey | null>(null);

  readonly appliedFilters = signal<TrackerDashboardFilterState>(
    createEmptyTrackerFilters(),
  );
  readonly draftFilters = signal<TrackerDashboardFilterState>(
    createEmptyTrackerFilters(),
  );
  readonly filterDrawerOpen = signal<boolean>(false);
  readonly assigneeSearchQuery = signal<string>('');

  private searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;

  readonly activeFilterCount = computed<number>(() =>
    countActiveTrackerFilters(this.appliedFilters()),
  );

  readonly draftActiveFilterCount = computed<number>(() =>
    countActiveTrackerFilters(this.draftFilters()),
  );

  readonly hasAnyActiveFilter = computed<boolean>(
    () =>
      this.activeFilterCount() > 0 ||
      this.myActionItems() ||
      this.searchQuery().trim().length > 0 ||
      this.activeKpiTile() !== null,
  );

  readonly totalPages = computed<number>(() =>
    Math.max(1, Math.ceil(this.totalCount() / this.limit)),
  );

  readonly filteredAssignableUsers = computed<TrackerAssignableUserOptionDto[]>(
    () =>
      filterAssignableUsers(
        this.filterOptions()?.assignableUsers ?? [],
        this.assigneeSearchQuery(),
      ),
  );

  ngOnInit(): void {
    void this.loadInitialData();
  }

  ngOnDestroy(): void {
    if (this.searchDebounceTimer) {
      clearTimeout(this.searchDebounceTimer);
      this.searchDebounceTimer = null;
    }
  }

  kpiCount(key: DashboardKpiTileKey): number {
    return this.summary()?.[key] ?? 0;
  }

  kpiTileButtonClass(tile: DashboardKpiTileMeta): string {
    const isActive = this.activeKpiTile() === tile.key;
    const count = this.kpiCount(tile.key);

    if (isActive) {
      return 'flex min-h-touch flex-col items-start justify-between rounded-xl border-2 border-accent bg-brand p-4 text-left text-brand-contrast shadow-card transition duration-state';
    }
    if (tile.key === 'STAGE_BREACHED' && count > 0) {
      return 'flex min-h-touch flex-col items-start justify-between rounded-xl bg-accent-hero p-4 text-left text-accent-hero-contrast shadow-card transition duration-state hover:opacity-95';
    }
    return 'flex min-h-touch flex-col items-start justify-between rounded-xl border border-border bg-surface p-4 text-left text-primary shadow-card transition duration-state hover:border-border-strong hover:bg-elevated';
  }

  groupAlias(key: MetadataKey): string {
    const aliases: readonly MetadataGroupSettingDto[] =
      this.filterOptions()?.groupAliases ?? [];
    const found = aliases.find((a) => a.metaKey === key);
    return found?.aliasLabel?.trim() || METADATA_KEY_LABELS[key];
  }

  stageLabel(stage: ReturnTicketStage): string {
    return RETURN_TICKET_STAGE_LABELS[stage] ?? stage;
  }

  stageBadgeClass(stage: ReturnTicketStage): string {
    return resolveStageBadgeClass(stage);
  }

  tatBadge(item: TrackerReturnListItemDto): TatBadgePresentation {
    return resolveTatBadge(item);
  }

  formatCurrency(value: number): string {
    return formatTrackerCurrency(value);
  }

  onTapKpiTile(key: DashboardKpiTileKey): void {
    const currentlyActive = this.activeKpiTile() === key;
    const nextFilters = { ...this.appliedFilters() };

    if (currentlyActive) {
      this.activeKpiTile.set(null);
      if (key === 'OPEN_TODAY') {
        nextFilters.dateFrom = '';
        nextFilters.dateTo = '';
      } else if (key === 'ASSIGNED_TO_ME') {
        this.myActionItems.set(false);
      } else if (key === 'STAGE_BREACHED') {
        nextFilters.tatFilter = '';
      } else {
        nextFilters.stage = '';
      }
      this.appliedFilters.set(nextFilters);
      this.page.set(1);
      void this.loadReturnsList();
      return;
    }

    // Clear previous tile's exclusive filter before applying the newly tapped tile
    nextFilters.stage = '';
    nextFilters.tatFilter = '';
    if (this.activeKpiTile() === 'OPEN_TODAY') {
      nextFilters.dateFrom = '';
      nextFilters.dateTo = '';
    }
    if (this.activeKpiTile() === 'ASSIGNED_TO_ME') {
      this.myActionItems.set(false);
    }

    this.activeKpiTile.set(key);
    if (key === 'OPEN_TODAY') {
      const todayIst = getTodayIstDateString();
      nextFilters.dateFrom = todayIst;
      nextFilters.dateTo = todayIst;
    } else if (key === 'ASSIGNED_TO_ME') {
      this.myActionItems.set(true);
    } else if (key === 'STAGE_BREACHED') {
      nextFilters.tatFilter = 'STAGE_OVERDUE';
    } else {
      nextFilters.stage = key;
    }

    this.appliedFilters.set(nextFilters);
    this.page.set(1);
    void this.loadReturnsList();
  }

  onSearchInput(value: string): void {
    this.searchQuery.set(value);
    if (this.searchDebounceTimer) {
      clearTimeout(this.searchDebounceTimer);
    }
    this.searchDebounceTimer = setTimeout(() => {
      this.page.set(1);
      void this.loadReturnsList();
    }, 300);
  }

  toggleMyActionItems(): void {
    const next = !this.myActionItems();
    this.myActionItems.set(next);
    if (next) {
      this.activeKpiTile.set('ASSIGNED_TO_ME');
    } else if (this.activeKpiTile() === 'ASSIGNED_TO_ME') {
      this.activeKpiTile.set(null);
    }
    this.page.set(1);
    void this.loadReturnsList();
  }

  openFilterDrawer(): void {
    this.draftFilters.set({ ...this.appliedFilters() });
    this.assigneeSearchQuery.set('');
    this.filterDrawerOpen.set(true);
  }

  patchDraftFilter<K extends keyof TrackerDashboardFilterState>(
    key: K,
    value: TrackerDashboardFilterState[K],
  ): void {
    this.draftFilters.update((prev) => ({ ...prev, [key]: value }));
  }

  applyDrawerFilters(): void {
    this.appliedFilters.set({ ...this.draftFilters() });
    this.activeKpiTile.set(null);
    this.filterDrawerOpen.set(false);
    this.page.set(1);
    void this.loadReturnsList();
  }

  clearDrawerFilters(): void {
    const empty = createEmptyTrackerFilters();
    this.draftFilters.set(empty);
    this.appliedFilters.set(empty);
    this.assigneeSearchQuery.set('');
    this.activeKpiTile.set(null);
    this.filterDrawerOpen.set(false);
    this.page.set(1);
    void this.loadReturnsList();
  }

  clearAllFilters(): void {
    this.searchQuery.set('');
    this.myActionItems.set(false);
    this.clearDrawerFilters();
  }

  goToPage(nextPage: number): void {
    if (nextPage < 1 || nextPage > this.totalPages()) {
      return;
    }
    this.page.set(nextPage);
    void this.loadReturnsList();
  }

  openTicketDetail(ticketId: string): void {
    void this.router.navigate(['/tracker/returns', ticketId]);
  }

  private async loadInitialData(): Promise<void> {
    await Promise.all([
      this.loadSummary(),
      this.loadFilterOptions(),
      this.loadReturnsList(),
    ]);
  }

  private async loadSummary(): Promise<void> {
    this.loadingSummary.set(true);
    try {
      const data = await firstValueFrom(this.returnsApi.getDashboardSummary());
      this.summary.set(data);
    } catch (err) {
      this.errorMessage.set(
        this.extractErrorMessage(err, 'Unable to load dashboard KPI summary.'),
      );
    } finally {
      this.loadingSummary.set(false);
    }
  }

  private async loadFilterOptions(): Promise<void> {
    this.loadingFilterOptions.set(true);
    try {
      const opts = await firstValueFrom(
        this.returnsApi.getDashboardFilterOptions(),
      );
      this.filterOptions.set(opts);
    } catch {
      this.filterOptions.set(null);
    } finally {
      this.loadingFilterOptions.set(false);
    }
  }

  private async loadReturnsList(): Promise<void> {
    this.loadingList.set(true);
    this.errorMessage.set(null);
    const f = this.appliedFilters();

    const minValNum = f.minValue.trim() !== '' ? Number(f.minValue) : undefined;
    const maxValNum = f.maxValue.trim() !== '' ? Number(f.maxValue) : undefined;

    try {
      const res = await firstValueFrom(
        this.returnsApi.listReturns({
          page: this.page(),
          limit: this.limit,
          search: this.searchQuery().trim() || undefined,
          dateFrom: f.dateFrom || undefined,
          dateTo: f.dateTo || undefined,
          minValue:
            minValNum !== undefined && Number.isFinite(minValNum)
              ? minValNum
              : undefined,
          maxValue:
            maxValNum !== undefined && Number.isFinite(maxValNum)
              ? maxValNum
              : undefined,
          stage: f.stage || undefined,
          regionId: f.regionId || undefined,
          returnTypeId: f.returnTypeId || undefined,
          assignedUserId: f.assignedUserId || undefined,
          myActionItems: this.myActionItems() || undefined,
          tatFilter: f.tatFilter || undefined,
        }),
      );
      this.items.set(res.items);
      this.totalCount.set(res.total);
    } catch (err) {
      this.errorMessage.set(
        this.extractErrorMessage(err, 'Unable to load return tickets.'),
      );
    } finally {
      this.loadingList.set(false);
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
