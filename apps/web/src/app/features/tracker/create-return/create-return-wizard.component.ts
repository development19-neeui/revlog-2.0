import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  HostListener,
  inject,
  OnDestroy,
  OnInit,
  signal,
  ViewChild,
} from '@angular/core';
import {
  FormControl,
  FormGroup,
  FormsModule,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  MAX_ATTACHMENTS_PER_STAGE,
  METADATA_KEY_LABELS,
  RETURN_TICKET_STAGE_LABELS,
  TRACKER_DEALER_SEARCH_LIMIT,
  TRACKER_PRODUCT_SEARCH_LIMIT,
  TRACKER_SEARCH_DEBOUNCE_MS,
  TRACKER_SEARCH_MIN_CHARS,
  type BulkItemErrorDto,
  type CustomMetadataRecord,
  type MetadataGroupSettingDto,
  type MetadataKey,
  type ReturnTicketCreatedDto,
  type ReturnTicketStage,
  type TrackerCreateOptionsDto,
  type TrackerDealerOptionDto,
  type TrackerProductOptionDto,
  type TrackerReturnValueSlabOptionDto,
} from '@revlog/shared-types';
import { EMPTY, firstValueFrom, of, Subject, Subscription, timer } from 'rxjs';
import { catchError, finalize, map, switchMap } from 'rxjs/operators';
import { AuthService } from '../../../core/services/auth.service';
import {
  formatBytesCompact,
  ReturnsApiService,
  type QueuedReturnAttachment,
} from '../../../core/services/returns-api.service';
import { SkeletonComponent } from '../../../shared/components/skeleton/skeleton.component';

export type WizardStepNumber = 1 | 2 | 3 | 4 | 5;
export type LineItemInputMode = 'MANUAL' | 'BULK';

export interface WizardStepMeta {
  step: WizardStepNumber;
  shortTitle: string;
  subtitle: string;
  icon: string;
}

export const RETURN_WIZARD_STEPS: readonly WizardStepMeta[] = [
  {
    step: 1,
    shortTitle: 'Select Dealer',
    subtitle: 'Active dealer & region',
    icon: 'storefront',
  },
  {
    step: 2,
    shortTitle: 'Invoices & Products',
    subtitle: 'Manual or bulk Excel',
    icon: 'inventory_2',
  },
  {
    step: 3,
    shortTitle: 'Value & Classification',
    subtitle: 'Slab & return reason',
    icon: 'category',
  },
  {
    step: 4,
    shortTitle: 'Attachments',
    subtitle: 'Max 5 files (<= 5 MB)',
    icon: 'attach_file',
  },
  {
    step: 5,
    shortTitle: 'Review & Submit',
    subtitle: 'Verify & warehouse check',
    icon: 'task_alt',
  },
] as const;

export interface DraftReturnLineItem {
  localId: string;
  productId: string;
  productCode: string;
  productName: string;
  unitPrice: number;
  invoiceNumber: string;
  invoiceDate: string;
  initTotalQty: number;
  initOkQty: number;
  initScrapQty: number;
  initDamagedQty: number;
  lineTotal: number;
}

export interface InvoiceLineItemGroup {
  invoiceKey: string;
  invoiceNumber: string;
  invoiceDates: string[];
  primaryInvoiceDate: string;
  items: DraftReturnLineItem[];
  productCount: number;
  totalQty: number;
  subtotalValue: number;
}

type SearchTriggerRequest =
  | { kind: 'CANCEL' }
  | {
      kind: 'SEARCH';
      query: string;
      immediate: boolean;
      bypassCache?: boolean;
    };

const MAX_SESSION_SEARCH_CACHE_ENTRIES = 30;

export function normalizeSearchCacheKey(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLowerCase();
}

export interface ManualLineItemFormModel {
  invoiceNumber: FormControl<string>;
  invoiceDate: FormControl<string>;
  productId: FormControl<string>;
  initTotalQty: FormControl<number>;
  initOkQty: FormControl<number>;
  initScrapQty: FormControl<number>;
  initDamagedQty: FormControl<number>;
}

export interface ClassificationFormModel {
  initialValue: FormControl<number>;
  returnTypeId: FormControl<string>;
  returnReasonId: FormControl<string>;
  returnSubReasonId: FormControl<string>;
  purchaseDurationId: FormControl<string>;
  description: FormControl<string>;
}

export function roundWizardCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatInrCurrency(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `₹${safe.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function isValidIsoCalendarDate(raw: string): boolean {
  const trimmed = raw.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1990 || year > 2100) {
    return false;
  }
  const utc = new Date(Date.UTC(year, month - 1, day));
  return (
    utc.getUTCFullYear() === year &&
    utc.getUTCMonth() + 1 === month &&
    utc.getUTCDate() === day
  );
}

export function validateDraftLineItemInput(input: {
  invoiceNumber: string;
  invoiceDate: string;
  productId: string;
  initTotalQty: number;
  initOkQty: number;
  initScrapQty: number;
  initDamagedQty: number;
}): string | null {
  if (!input.invoiceNumber.trim()) {
    return 'Invoice Number is mandatory for all return items.';
  }
  if (!isValidIsoCalendarDate(input.invoiceDate)) {
    return 'Invoice Date is mandatory and must be a valid YYYY-MM-DD date.';
  }
  if (!input.productId.trim()) {
    return 'Select an active product from your brand catalog.';
  }
  if (!Number.isInteger(input.initTotalQty) || input.initTotalQty < 1) {
    return 'Total Return Quantity must be a whole number >= 1.';
  }
  if (
    !Number.isInteger(input.initOkQty) ||
    input.initOkQty < 0 ||
    !Number.isInteger(input.initScrapQty) ||
    input.initScrapQty < 0 ||
    !Number.isInteger(input.initDamagedQty) ||
    input.initDamagedQty < 0
  ) {
    return 'OK, Scrap, and Damaged quantities must be whole numbers >= 0.';
  }

  const sum = input.initOkQty + input.initScrapQty + input.initDamagedQty;
  if (sum !== input.initTotalQty) {
    return `OK (${input.initOkQty}) + Scrap (${input.initScrapQty}) + Damaged (${input.initDamagedQty}) = ${sum}, which must equal Total Qty (${input.initTotalQty}).`;
  }

  return null;
}

export function calculateDraftItemsValue(
  items: readonly Pick<DraftReturnLineItem, 'unitPrice' | 'initTotalQty'>[],
): number {
  return roundWizardCurrency(
    items.reduce((sum, item) => sum + item.unitPrice * item.initTotalQty, 0),
  );
}

export function filterActiveDealerOptions(
  dealers: readonly TrackerDealerOptionDto[],
  query: string,
): TrackerDealerOptionDto[] {
  const q = query.trim().toLowerCase();
  if (!q) {
    return [...dealers];
  }
  return dealers.filter(
    (d) =>
      d.code.toLowerCase().includes(q) ||
      d.name.toLowerCase().includes(q) ||
      (d.companyName ?? '').toLowerCase().includes(q) ||
      d.address.toLowerCase().includes(q) ||
      (d.regionLabel ?? '').toLowerCase().includes(q),
  );
}

export function filterActiveProductOptions(
  products: readonly TrackerProductOptionDto[],
  query: string,
): TrackerProductOptionDto[] {
  const q = query.trim().toLowerCase();
  if (!q) {
    return [...products];
  }
  return products.filter(
    (p) =>
      p.code.toLowerCase().includes(q) ||
      p.name.toLowerCase().includes(q) ||
      (p.productCategoryLabel ?? '').toLowerCase().includes(q) ||
      (p.productGroupLabel ?? '').toLowerCase().includes(q),
  );
}

export function searchTopActiveProducts(
  products: readonly TrackerProductOptionDto[],
  query: string,
  limit = 5,
): TrackerProductOptionDto[] {
  const q = query.trim().toLowerCase();
  if (!q || limit <= 0) {
    return [];
  }

  const scored: Array<{ product: TrackerProductOptionDto; score: number }> = [];

  for (const product of products) {
    const codeLower = product.code.toLowerCase();
    const nameLower = product.name.toLowerCase();

    let score = -1;
    if (codeLower === q) {
      score = 0;
    } else if (nameLower === q) {
      score = 1;
    } else if (codeLower.startsWith(q)) {
      score = 2;
    } else if (nameLower.startsWith(q)) {
      score = 3;
    } else if (codeLower.includes(q)) {
      score = 4;
    } else if (nameLower.includes(q)) {
      score = 5;
    }

    if (score >= 0) {
      scored.push({ product, score });
    }
  }

  scored.sort((a, b) => {
    if (a.score !== b.score) {
      return a.score - b.score;
    }
    return a.product.code.localeCompare(b.product.code);
  });

  return scored.slice(0, limit).map((entry) => entry.product);
}

export function groupDraftItemsByInvoice(
  items: readonly DraftReturnLineItem[],
): InvoiceLineItemGroup[] {
  const groupsMap = new Map<string, InvoiceLineItemGroup>();

  for (const item of items) {
    const cleanInvoiceNo = item.invoiceNumber.trim();
    const key = cleanInvoiceNo.toUpperCase();
    const cleanDate = item.invoiceDate.trim();

    let group = groupsMap.get(key);
    if (!group) {
      group = {
        invoiceKey: key,
        invoiceNumber: cleanInvoiceNo,
        invoiceDates: cleanDate ? [cleanDate] : [],
        primaryInvoiceDate: cleanDate || '—',
        items: [],
        productCount: 0,
        totalQty: 0,
        subtotalValue: 0,
      };
      groupsMap.set(key, group);
    } else if (cleanDate && !group.invoiceDates.includes(cleanDate)) {
      group.invoiceDates.push(cleanDate);
      group.primaryInvoiceDate = group.invoiceDates.join(', ');
    }

    group.items.push(item);
    group.productCount = group.items.length;
    group.totalQty += item.initTotalQty;
    group.subtotalValue = roundWizardCurrency(
      group.subtotalValue + item.lineTotal,
    );
  }

  return Array.from(groupsMap.values());
}

export function matchValueSlabPreview(
  slabs: readonly TrackerReturnValueSlabOptionDto[],
  value: number,
): TrackerReturnValueSlabOptionDto | null {
  if (!Number.isFinite(value) || value < 0) {
    return null;
  }
  for (const slab of slabs) {
    const minOk = value >= slab.minValue;
    const maxOk = slab.maxValue === null || value < slab.maxValue;
    if (minOk && maxOk) {
      return slab;
    }
  }
  return null;
}

export function evaluateAttachmentSelectionLimit(
  existingCount: number,
  incomingFilesCount: number,
): { allowedCount: number; warning: string | null } {
  const remaining = Math.max(0, MAX_ATTACHMENTS_PER_STAGE - existingCount);
  if (incomingFilesCount <= remaining) {
    return { allowedCount: incomingFilesCount, warning: null };
  }
  if (remaining === 0) {
    return {
      allowedCount: 0,
      warning: `Maximum ${MAX_ATTACHMENTS_PER_STAGE} files allowed per stage. Remove an existing file to add another.`,
    };
  }
  return {
    allowedCount: remaining,
    warning: `Maximum ${MAX_ATTACHMENTS_PER_STAGE} files allowed per stage. Only the first ${remaining} file(s) were added.`,
  };
}

export function createManualLineItemForm(): FormGroup<ManualLineItemFormModel> {
  return new FormGroup<ManualLineItemFormModel>({
    invoiceNumber: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(120)],
    }),
    invoiceDate: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    productId: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    initTotalQty: new FormControl(1, {
      nonNullable: true,
      validators: [Validators.required, Validators.min(1)],
    }),
    initOkQty: new FormControl(1, {
      nonNullable: true,
      validators: [Validators.required, Validators.min(0)],
    }),
    initScrapQty: new FormControl(0, {
      nonNullable: true,
      validators: [Validators.required, Validators.min(0)],
    }),
    initDamagedQty: new FormControl(0, {
      nonNullable: true,
      validators: [Validators.required, Validators.min(0)],
    }),
  });
}

export function createClassificationForm(): FormGroup<ClassificationFormModel> {
  return new FormGroup<ClassificationFormModel>({
    initialValue: new FormControl(0, {
      nonNullable: true,
      validators: [Validators.required, Validators.min(0)],
    }),
    returnTypeId: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    returnReasonId: new FormControl(
      { value: '', disabled: true },
      {
        nonNullable: true,
        validators: [Validators.required],
      },
    ),
    returnSubReasonId: new FormControl(
      { value: '', disabled: true },
      { nonNullable: true },
    ),
    purchaseDurationId: new FormControl('', { nonNullable: true }),
    description: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(2000)],
    }),
  });
}

@Component({
  selector: 'app-create-return-wizard',
  standalone: true,
  imports: [FormsModule, ReactiveFormsModule, RouterLink, SkeletonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="space-y-6 pb-24">
      <!-- Page Header -->
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div class="flex flex-wrap items-center gap-2">
            <span class="rl-badge-neutral">Step 5 • iPad Return Initiation</span>
            @if (createdTicket(); as ticket) {
              <span class="rl-badge-ok">Submitted</span>
            }
          </div>
          <h1
            id="wizard-main-heading"
            tabindex="-1"
            class="mt-2.5 font-display text-headline-lg text-primary focus:outline-none"
          >
            Create Return Request
          </h1>
          <p class="mt-1 max-w-3xl text-body-md text-secondary">
            Capture dealer pickup details, invoice-linked product quantities, return
            valuation, and compressed photo/PDF attachments in 5 guided steps.
          </p>
        </div>

        <a routerLink="/tracker" role="button" class="rl-btn-secondary px-4 text-label-sm">
          <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
            arrow_back
          </span>
          <span>Back to Tracker</span>
        </a>
      </div>

      <!-- Read-Only Notice for GENERAL-only Users or Super Admin Read-Only Mode -->
      @if (isReadOnlyUser()) {
        <div
          role="status"
          data-testid="create-return-readonly-banner"
          class="flex items-start gap-3 rounded-xl border border-status-warn bg-status-warn-bg p-4 text-body-md text-status-warn-fg"
        >
          <span class="material-symbols-outlined mt-0.5 text-[20px]" aria-hidden="true">
            lock
          </span>
          <div>
            <p class="font-semibold">
              @if (authService.isReadOnlyBrandView()) {
                Super Admin Read-Only Mode — Submission Disabled
              } @else {
                Read-Only Tracker Access — Initiator Role Required
              }
            </p>
            <p class="mt-0.5 text-body-sm">
              @if (authService.isReadOnlyBrandView()) {
                You can inspect active dealers, products, and classification rules,
                but submitting returns is blocked in Super Admin Read-Only mode.
              } @else {
                Your account currently holds the default GENERAL read-only role. Ask
                your Brand Admin to grant the Initiator role (or Co-Brand Admin access)
                to submit return requests.
              }
            </p>
          </div>
        </div>
      }

      @if (globalError()) {
        <div
          role="alert"
          data-testid="wizard-global-error"
          class="flex items-start gap-2.5 rounded-xl border border-status-danger bg-status-danger-bg p-4 text-body-md text-status-danger-fg"
        >
          <span class="material-symbols-outlined mt-0.5 text-[20px]" aria-hidden="true">
            error
          </span>
          <span>{{ globalError() }}</span>
        </div>
      }

      <!-- Confirmation Screen Once Submitted -->
      @if (createdTicket(); as ticket) {
        <div
          data-testid="return-created-confirmation"
          class="rl-card space-y-6 sm:p-8"
        >
          <div class="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-6">
            <div class="space-y-2">
              <span class="rl-badge-ok">
                <span class="h-1.5 w-1.5 rounded-full bg-status-ok"></span>
                <span>Return Created Atomically</span>
              </span>
              <h2 class="font-display text-headline-md text-primary">
                Return Code:
                <span
                  data-testid="created-return-code"
                  class="ml-1 rounded-lg border border-border bg-elevated px-3 py-1 font-mono text-headline-md text-accent"
                >
                  {{ ticket.returnCode }}
                </span>
              </h2>
              <p class="text-body-md text-secondary">
                Dealer <strong class="text-primary">{{ ticket.dealerName }}</strong>
                (<span class="font-mono">{{ ticket.dealerCode }}</span>) •
                {{ groupAlias('REGION') }}:
                <strong class="text-primary">{{ ticket.regionLabel ?? '—' }}</strong>
              </p>
            </div>

            <div class="rl-subpanel min-w-[220px] space-y-1">
              <p class="text-label-sm font-semibold uppercase tracking-wider text-muted">
                Current Workflow Stage
              </p>
              <p
                data-testid="created-return-stage"
                class="font-display text-title-md text-primary"
              >
                {{ formatStageLabel(ticket.currentStage) }}
              </p>
              @if (ticket.assignedUserName) {
                <p class="text-body-sm text-secondary">
                  Assigned to: <strong class="text-primary">{{ ticket.assignedUserName }}</strong>
                </p>
              }
            </div>
          </div>

          <div class="grid gap-4 sm:grid-cols-3">
            <div class="rl-subpanel">
              <p class="text-label-sm font-semibold uppercase tracking-wider text-muted">
                Line Items & Units
              </p>
              <p class="mt-1 font-mono text-headline-sm font-semibold text-primary">
                {{ ticket.lineItemsCount }} item(s) • {{ ticket.totalQuantity }} qty
              </p>
            </div>
            <div class="rl-subpanel">
              <p class="text-label-sm font-semibold uppercase tracking-wider text-muted">
                Submitted Return Value
              </p>
              <p class="mt-1 font-mono text-headline-sm font-semibold text-primary">
                {{ formatCurrency(ticket.initialValue) }}
              </p>
              <p class="mt-0.5 font-mono text-mono-sm text-muted">
                Ref: {{ formatCurrency(ticket.calculatedValue) }}
              </p>
            </div>
            <div class="rl-subpanel">
              <p class="text-label-sm font-semibold uppercase tracking-wider text-muted">
                Uploaded Attachments
              </p>
              <p class="mt-1 font-mono text-headline-sm font-semibold text-primary">
                {{ uploadedAttachmentsCount() }} file(s)
              </p>
            </div>
          </div>

          @if (attachmentUploadWarning()) {
            <div
              role="alert"
              class="flex items-start gap-2.5 rounded-lg border border-status-warn bg-status-warn-bg p-3.5 text-body-sm text-status-warn-fg"
            >
              <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                warning
              </span>
              <span>{{ attachmentUploadWarning() }}</span>
            </div>
          }

          <div class="flex flex-wrap items-center justify-end gap-3 pt-2">
            <a routerLink="/tracker" role="button" class="rl-btn-secondary px-5">
              <span>Back to Tracker</span>
            </a>
            <button
              type="button"
              data-testid="create-another-return-btn"
              (click)="resetWizard()"
              class="rl-btn-primary px-6"
            >
              <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                add
              </span>
              <span>Create Another Return</span>
            </button>
          </div>
        </div>
      } @else {
        <!-- Top 5-Step Progress Stepper (iPad Portrait/Landscape & Desktop Friendly) -->
        <nav aria-label="Return Creation Wizard Steps" class="rl-card p-3 sm:p-4">
          <ol role="list" class="grid grid-cols-2 gap-2 sm:grid-cols-5">
            @for (s of steps; track s.step) {
              <li>
                <button
                  type="button"
                  [attr.data-testid]="'wizard-step-pill-' + s.step"
                  [attr.aria-current]="currentStep() === s.step ? 'step' : null"
                  [disabled]="!canJumpToStep(s.step)"
                  (click)="goToStep(s.step)"
                  [class]="
                    currentStep() === s.step
                      ? 'flex min-h-touch w-full items-center gap-2.5 rounded-xl bg-brand px-3 py-2.5 text-left text-brand-contrast transition duration-state'
                      : isStepComplete(s.step)
                        ? 'flex min-h-touch w-full items-center gap-2.5 rounded-xl border border-status-ok bg-status-ok-bg/40 px-3 py-2.5 text-left text-primary transition duration-state hover:bg-elevated'
                        : 'flex min-h-touch w-full items-center gap-2.5 rounded-xl border border-border bg-elevated/60 px-3 py-2.5 text-left text-secondary transition duration-state disabled:cursor-not-allowed disabled:opacity-60'
                  "
                >
                  <span
                    [class]="
                      currentStep() === s.step
                        ? 'flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent font-mono text-mono-sm font-bold text-accent-contrast'
                        : isStepComplete(s.step)
                          ? 'flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-status-ok text-brand-contrast'
                          : 'flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border bg-surface font-mono text-mono-sm text-muted'
                    "
                  >
                    @if (isStepComplete(s.step) && currentStep() !== s.step) {
                      <span class="material-symbols-outlined text-[16px]" aria-hidden="true">
                        check
                      </span>
                    } @else {
                      {{ s.step }}
                    }
                  </span>
                  <div class="min-w-0">
                    <p class="truncate text-label-sm font-semibold">
                      {{ s.shortTitle }}
                    </p>
                    <p
                      [class]="
                        currentStep() === s.step
                          ? 'hidden truncate text-body-sm opacity-80 xl:block'
                          : 'hidden truncate text-body-sm text-muted xl:block'
                      "
                    >
                      {{ s.subtitle }}
                    </p>
                  </div>
                </button>
              </li>
            }
          </ol>
        </nav>

        <!-- Step 1: Select Active Dealer -->
        @if (currentStep() === 1) {
          <div data-testid="wizard-step-1" class="rl-card space-y-5">
            <div>
              <h2 class="font-display text-headline-md text-primary">
                Step 1 — Select Active Dealer
              </h2>
              <p class="mt-1 text-body-md text-secondary">
                Search by dealer code, name, company, or city/address. Inactive dealers
                are automatically excluded from new return creation.
              </p>
            </div>

            @if (loadingOptions()) {
              <div class="space-y-4">
                <app-skeleton variant="select" ariaLabel="Loading active dealers" />
                <app-skeleton variant="card" ariaLabel="Loading dealer directory" />
              </div>
            } @else {
              <!-- Selected Dealer Summary Card -->
              @if (selectedDealer(); as dealer) {
                <div
                  data-testid="selected-dealer-card"
                  class="rounded-xl border-2 border-accent bg-elevated p-5"
                >
                  <div class="flex flex-wrap items-start justify-between gap-3">
                    <div class="space-y-1.5">
                      <div class="flex flex-wrap items-center gap-2">
                        <span class="rl-badge-ok">Selected Dealer</span>
                        <span class="rl-badge-neutral font-mono text-mono-sm">
                          {{ dealer.code }}
                        </span>
                        <span class="rl-badge-info">
                          {{ groupAlias('REGION') }}:
                          {{ dealer.regionLabel ?? 'Unlabeled' }}
                        </span>
                      </div>
                      <h3 class="font-display text-headline-sm text-primary">
                        {{ dealer.name }}
                      </h3>
                      @if (dealer.companyName) {
                        <p class="text-body-md font-medium text-secondary">
                          {{ dealer.companyName }}
                        </p>
                      }
                      <p class="text-body-sm text-secondary">
                        <strong class="text-primary">Pickup Address:</strong>
                        {{ dealer.address }}
                      </p>
                      @if (dealer.phone || dealer.email) {
                        <p class="font-mono text-mono-sm text-muted">
                          {{ dealer.phone ?? '' }}
                          {{ dealer.phone && dealer.email ? ' • ' : '' }}
                          {{ dealer.email ?? '' }}
                        </p>
                      }
                    </div>

                    <button
                      type="button"
                      data-testid="remove-selected-dealer-btn"
                      (click)="clearSelectedDealer()"
                      class="rl-btn-secondary px-4 text-label-sm"
                    >
                      Remove selected dealer
                    </button>
                  </div>
                </div>
              }

              <!-- On-Demand Debounced Active Dealer Search (Initial 10 + 800ms Live API, Zero-Flicker Stale-While-Revalidate) -->
              <div class="space-y-3">
                <div class="flex min-h-[24px] flex-wrap items-center justify-between gap-2">
                  <label for="dealerSearchInput" class="rl-label">
                    Search Active Dealers *
                  </label>

                  @if (searchingDealers()) {
                    <span
                      aria-live="polite"
                      class="inline-flex items-center gap-1.5 font-mono text-mono-sm text-accent"
                    >
                      <span
                        class="h-2 w-2 shrink-0 animate-pulse rounded-full bg-accent"
                        aria-hidden="true"
                      ></span>
                      <span>Searching dealers...</span>
                    </span>
                  } @else if (dealerSearchNeedsMoreChars()) {
                    <span
                      data-testid="dealer-search-min-chars-hint"
                      class="text-body-sm text-muted"
                    >
                      Type {{ minSearchChars }}+ chars for live search (or press Enter)
                    </span>
                  } @else {
                    <span class="font-mono text-mono-sm text-muted">
                      {{
                        dealerSearchQuery().trim()
                          ? 'Showing ' +
                            dealerOptions().length +
                            ' match(es) (top ' +
                            dealerSearchLimit +
                            ')'
                          : 'Showing initial ' +
                            dealerOptions().length +
                            ' active dealer(s)'
                      }}
                    </span>
                  }
                </div>

                <div role="search" aria-label="Search Active Dealers">
                  <div class="relative">
                    <div
                      class="pointer-events-none absolute inset-y-0 left-0 flex w-11 items-center justify-center"
                      aria-hidden="true"
                    >
                      @if (searchingDealers()) {
                        <svg
                          data-testid="dealer-search-spinner"
                          class="block h-[18px] w-[18px] shrink-0 origin-center animate-spin text-accent"
                          viewBox="0 0 24 24"
                          fill="none"
                        >
                          <circle
                            cx="12"
                            cy="12"
                            r="9"
                            stroke="currentColor"
                            stroke-width="2.5"
                            stroke-opacity="0.22"
                          />
                          <path
                            d="M21 12a9 9 0 0 0-9-9"
                            stroke="currentColor"
                            stroke-width="2.5"
                            stroke-linecap="round"
                          />
                        </svg>
                      } @else {
                        <span
                          class="material-symbols-outlined block h-5 w-5 text-[20px] leading-5 text-muted"
                        >
                          search
                        </span>
                      }
                    </div>
                    <input
                      id="dealerSearchInput"
                      data-testid="dealer-search-input"
                      type="text"
                      name="dealerSearch"
                      enterkeyhint="search"
                      autocomplete="off"
                      autocorrect="off"
                      autocapitalize="none"
                      spellcheck="false"
                      [ngModel]="dealerSearchQuery()"
                      (ngModelChange)="onDealerSearchInput($event)"
                      (keydown.enter)="onDealerSearchEnter($event)"
                      placeholder="Type Code (DLR-0001), Dealer Name, Company, or City..."
                      class="rl-input pl-11 pr-36"
                    />

                    <div class="absolute inset-y-0 right-1.5 flex items-center gap-1">
                      @if (dealerSearchQuery()) {
                        <button
                          type="button"
                          data-testid="clear-dealer-search-btn"
                          aria-label="Clear dealer search"
                          (click)="clearDealerSearchQuery()"
                          class="inline-flex h-8 w-8 items-center justify-center rounded-full text-muted transition duration-state hover:bg-elevated hover:text-primary"
                        >
                          <span
                            class="material-symbols-outlined block h-[18px] w-[18px] text-[18px] leading-[18px]"
                            aria-hidden="true"
                          >
                            close
                          </span>
                        </button>
                      }
                      <button
                        type="button"
                        data-testid="trigger-dealer-search-btn"
                        (click)="executeDealerSearch()"
                        class="inline-flex min-h-[36px] items-center gap-1 rounded-full bg-elevated px-3 py-1 text-label-sm font-semibold text-primary transition duration-state hover:bg-brand hover:text-brand-contrast"
                      >
                        <span>Search</span>
                        <span class="font-mono text-mono-sm opacity-75">&crarr;</span>
                      </button>
                    </div>
                  </div>
                </div>

                <div
                  role="listbox"
                  aria-label="Active Dealers"
                  data-testid="dealer-results-listbox"
                  [attr.aria-busy]="searchingDealers()"
                  [class]="
                    searchingDealers()
                      ? 'max-h-80 min-h-[220px] divide-y divide-border overflow-y-auto rounded-xl border border-border bg-surface opacity-60 transition-opacity duration-150'
                      : 'max-h-80 min-h-[220px] divide-y divide-border overflow-y-auto rounded-xl border border-border bg-surface transition-opacity duration-150'
                  "
                >
                  @for (dealer of dealerOptions(); track dealer.id) {
                    <button
                      type="button"
                      role="option"
                      [attr.data-testid]="'dealer-option-' + dealer.code"
                      [attr.aria-selected]="selectedDealerId() === dealer.id"
                      (click)="selectDealer(dealer)"
                      [class]="
                        selectedDealerId() === dealer.id
                          ? 'flex min-h-touch w-full flex-wrap items-center justify-between gap-3 bg-accent/10 px-4 py-3.5 text-left transition duration-state'
                          : 'flex min-h-touch w-full flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-left transition duration-state hover:bg-elevated'
                      "
                    >
                      <div class="min-w-0 flex-1">
                        <div class="flex flex-wrap items-center gap-2">
                          <span class="font-mono text-mono-sm font-semibold text-accent">
                            {{ dealer.code }}
                          </span>
                          <span class="font-semibold text-primary">
                            {{ dealer.name }}
                          </span>
                          @if (dealer.companyName) {
                            <span class="text-body-sm text-secondary">
                              — {{ dealer.companyName }}
                            </span>
                          }
                        </div>
                        <p class="mt-0.5 truncate text-body-sm text-muted">
                          {{ dealer.address }}
                        </p>
                      </div>
                      <span class="rl-badge-neutral shrink-0">
                        {{ dealer.regionLabel ?? groupAlias('REGION') }}
                      </span>
                    </button>
                  } @empty {
                    <div class="flex min-h-[220px] items-center justify-center px-4 py-8 text-center text-body-md text-muted">
                      No active dealers match your search.
                    </div>
                  }
                </div>
              </div>
            }
          </div>
        }

        <!-- Step 2: Invoices & Products (Manual Entry + Atomic Bulk Excel Upload) -->
        @if (currentStep() === 2) {
          <div data-testid="wizard-step-2" class="space-y-5">
            <div class="rl-card space-y-5">
              <div class="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 class="font-display text-headline-md text-primary">
                    Step 2 — Invoices & Products
                  </h2>
                  <p class="mt-1 text-body-md text-secondary">
                    Invoice Number and Invoice Date are mandatory on every line item, and
                    OK + Scrap + Damaged must equal Total Qty.
                  </p>
                </div>

                <!-- Entry Mode Switcher -->
                <div
                  role="group"
                  aria-label="Line Item Entry Mode"
                  class="inline-flex rounded-full border border-border bg-elevated p-1"
                >
                  <button
                    type="button"
                    data-testid="mode-manual-btn"
                    [attr.aria-pressed]="itemInputMode() === 'MANUAL'"
                    (click)="setItemInputMode('MANUAL')"
                    [class]="
                      itemInputMode() === 'MANUAL'
                        ? 'min-h-touch rounded-full bg-brand px-4 py-2 text-label-sm font-semibold text-brand-contrast transition duration-state'
                        : 'min-h-touch rounded-full px-4 py-2 text-label-sm font-semibold text-secondary transition duration-state hover:text-primary'
                    "
                  >
                    Manual Entry
                  </button>
                  <button
                    type="button"
                    data-testid="mode-bulk-btn"
                    [attr.aria-pressed]="itemInputMode() === 'BULK'"
                    (click)="setItemInputMode('BULK')"
                    [class]="
                      itemInputMode() === 'BULK'
                        ? 'min-h-touch rounded-full bg-brand px-4 py-2 text-label-sm font-semibold text-brand-contrast transition duration-state'
                        : 'min-h-touch rounded-full px-4 py-2 text-label-sm font-semibold text-secondary transition duration-state hover:text-primary'
                    "
                  >
                    Bulk Excel Upload
                  </button>
                </div>
              </div>

              @if (loadingOptions()) {
                <app-skeleton variant="form" [fields]="4" ariaLabel="Loading active products" />
              } @else if (itemInputMode() === 'MANUAL') {
                <!-- Manual Line Item Entry Panel -->
                <form
                  [formGroup]="manualItemForm"
                  (ngSubmit)="onAddManualLineItem()"
                  aria-label="Add Return Line Item"
                  class="rl-subpanel space-y-4"
                >
                  <div class="grid gap-4 sm:grid-cols-2">
                    <div>
                      <div class="flex flex-wrap items-center justify-between gap-2">
                        <label for="manualInvoiceNo" class="rl-label">
                          Invoice Number *
                        </label>
                        @if (lastAddedInvoice(); as prevInv) {
                          <button
                            type="button"
                            data-testid="use-previous-invoice-btn"
                            (click)="applyPreviousInvoice()"
                            class="min-h-touch rounded-full px-2.5 text-label-sm font-semibold text-accent hover:underline"
                          >
                            Use previous invoice # ({{ prevInv.invoiceNumber }})
                          </button>
                        }
                      </div>
                      <input
                        id="manualInvoiceNo"
                        type="text"
                        name="invoiceNumber"
                        formControlName="invoiceNumber"
                        autocorrect="off"
                        autocapitalize="characters"
                        spellcheck="false"
                        placeholder="e.g., INV-2026-1042"
                        class="rl-input mt-1.5 bg-surface font-mono"
                      />
                    </div>

                    <div>
                      <label for="manualInvoiceDate" class="rl-label">
                        Invoice Date *
                      </label>
                      <input
                        id="manualInvoiceDate"
                        type="date"
                        name="invoiceDate"
                        formControlName="invoiceDate"
                        class="rl-input mt-1.5 bg-surface font-mono"
                      />
                    </div>
                  </div>

                  <!-- Single 800ms Debounced Floating Combobox Product Search Bar (Top 5 Matches, Zero Layout Shift) -->
                  <div class="space-y-2.5">
                    <div class="flex min-h-[24px] flex-wrap items-center justify-between gap-2">
                      <label for="productSearchInput" class="rl-label">
                        Active Product (Search by Code or Name) *
                      </label>

                      @if (searchingProducts()) {
                        <span
                          aria-live="polite"
                          class="inline-flex items-center gap-1.5 font-mono text-mono-sm text-accent"
                        >
                          <span
                            class="h-2 w-2 shrink-0 animate-pulse rounded-full bg-accent"
                            aria-hidden="true"
                          ></span>
                          <span>Searching catalog...</span>
                        </span>
                      } @else if (productSearchNeedsMoreChars()) {
                        <span
                          data-testid="product-search-min-chars-hint"
                          class="text-body-sm text-muted"
                        >
                          Type at least {{ minSearchChars }} characters (or press Enter)
                        </span>
                      } @else {
                        <span class="font-mono text-mono-sm text-muted">
                          Auto-searches after pause or press Enter
                        </span>
                      }
                    </div>

                    <div #productComboboxContainer class="relative">
                      <div class="relative">
                        <div
                          class="pointer-events-none absolute inset-y-0 left-0 flex w-11 items-center justify-center"
                          aria-hidden="true"
                        >
                          @if (searchingProducts()) {
                            <svg
                              data-testid="product-search-spinner"
                              class="block h-[18px] w-[18px] shrink-0 origin-center animate-spin text-accent"
                              viewBox="0 0 24 24"
                              fill="none"
                            >
                              <circle
                                cx="12"
                                cy="12"
                                r="9"
                                stroke="currentColor"
                                stroke-width="2.5"
                                stroke-opacity="0.22"
                              />
                              <path
                                d="M21 12a9 9 0 0 0-9-9"
                                stroke="currentColor"
                                stroke-width="2.5"
                                stroke-linecap="round"
                              />
                            </svg>
                          } @else {
                            <span
                              class="material-symbols-outlined block h-5 w-5 text-[20px] leading-5 text-muted"
                            >
                              search
                            </span>
                          }
                        </div>
                        <input
                          id="productSearchInput"
                          data-testid="product-search-input"
                          type="text"
                          role="combobox"
                          aria-autocomplete="list"
                          aria-controls="product-search-listbox"
                          [attr.aria-expanded]="
                            productDropdownOpen() && productSearchExecuted()
                          "
                          name="productSearch"
                          enterkeyhint="search"
                          autocomplete="off"
                          autocorrect="off"
                          autocapitalize="none"
                          spellcheck="false"
                          [ngModel]="productSearchQuery()"
                          [ngModelOptions]="{ standalone: true }"
                          (ngModelChange)="onProductSearchInput($event)"
                          (focus)="onProductSearchFocus()"
                          (keydown)="onProductSearchKeydown($event)"
                          placeholder="Type Product Code or Name (e.g., SPT-DRL-10)..."
                          class="rl-input bg-surface pl-11 pr-36"
                        />

                        <div class="absolute inset-y-0 right-1.5 flex items-center gap-1">
                          @if (productSearchQuery()) {
                            <button
                              type="button"
                              data-testid="clear-product-search-btn"
                              aria-label="Clear product search"
                              (click)="clearProductSearchQuery()"
                              class="inline-flex h-8 w-8 items-center justify-center rounded-full text-muted transition duration-state hover:bg-elevated hover:text-primary"
                            >
                              <span
                                class="material-symbols-outlined block h-[18px] w-[18px] text-[18px] leading-[18px]"
                                aria-hidden="true"
                              >
                                close
                              </span>
                            </button>
                          }
                          <button
                            type="button"
                            data-testid="trigger-product-search-btn"
                            (click)="executeProductSearch()"
                            class="inline-flex min-h-[36px] items-center gap-1 rounded-full bg-elevated px-3 py-1 text-label-sm font-semibold text-primary transition duration-state hover:bg-brand hover:text-brand-contrast"
                          >
                            <span>Search</span>
                            <span class="font-mono text-mono-sm opacity-75">&crarr;</span>
                          </button>
                        </div>
                      </div>

                      <!-- Floating Anchored Dropdown Popover (Zero Vertical Shift on Quantity Inputs Below) -->
                      @if (searchingProducts() && !productSearchExecuted()) {
                        <div
                          class="absolute left-0 right-0 top-full z-30 mt-1.5 rounded-xl border border-border bg-surface p-2.5 shadow-modal"
                        >
                          <app-skeleton
                            variant="select"
                            ariaLabel="Searching active products"
                          />
                        </div>
                      } @else if (productSearchExecuted() && productDropdownOpen()) {
                        <div
                          id="product-search-listbox"
                          role="listbox"
                          aria-label="Top Matching Products"
                          data-testid="product-search-results"
                          [attr.aria-busy]="searchingProducts()"
                          [class]="
                            searchingProducts()
                              ? 'absolute left-0 right-0 top-full z-30 mt-1.5 overflow-hidden rounded-xl border border-border bg-surface opacity-70 shadow-modal transition-opacity duration-150'
                              : 'absolute left-0 right-0 top-full z-30 mt-1.5 overflow-hidden rounded-xl border border-border bg-surface shadow-modal transition-opacity duration-150'
                          "
                        >
                          <div class="flex items-center justify-between gap-2 border-b border-border bg-elevated px-4 py-2 text-label-sm text-muted">
                            <span>
                              Top {{ productSearchResults().length }} match(es) for
                              <strong class="font-mono text-primary">
                                "{{ submittedProductSearchQuery() }}"
                              </strong>
                            </span>
                            <span class="font-mono text-mono-sm">
                              {{
                                searchingProducts()
                                  ? 'Updating...'
                                  : 'Max ' + productSearchLimit + ' • Esc to close'
                              }}
                            </span>
                          </div>

                          @if (productSearchResults().length > 0) {
                            <div
                              (mouseleave)="activeProductOptionIndex.set(-1)"
                              class="max-h-72 divide-y divide-border overflow-y-auto"
                            >
                              @for (prod of productSearchResults(); track prod.id; let idx = $index) {
                                <button
                                  type="button"
                                  role="option"
                                  [attr.data-testid]="'product-search-option-' + prod.code"
                                  [attr.aria-selected]="
                                    activeProductOptionIndex() === idx ||
                                    selectedManualProduct()?.id === prod.id
                                  "
                                  (mousedown)="$event.preventDefault()"
                                  (mouseenter)="activeProductOptionIndex.set(idx)"
                                  (click)="selectProductFromSearch(prod)"
                                  [class]="
                                    activeProductOptionIndex() === idx
                                      ? 'flex min-h-touch w-full flex-wrap items-center justify-between gap-3 bg-elevated px-4 py-3 text-left transition duration-state'
                                      : 'flex min-h-touch w-full flex-wrap items-center justify-between gap-3 px-4 py-3 text-left transition duration-state hover:bg-elevated'
                                  "
                                >
                                  <div class="min-w-0 flex-1">
                                    <div class="flex flex-wrap items-center gap-2">
                                      <span class="font-mono text-mono-sm font-semibold text-accent">
                                        {{ prod.code }}
                                      </span>
                                      <span class="font-semibold text-primary">
                                        {{ prod.name }}
                                      </span>
                                      @if (prod.productGroupLabel || prod.productCategoryLabel) {
                                        <span class="rl-badge-neutral">
                                          {{ prod.productCategoryLabel ?? prod.productGroupLabel }}
                                        </span>
                                      }
                                    </div>
                                  </div>
                                  <span class="font-mono text-mono-md font-semibold text-primary">
                                    {{ formatCurrency(prod.price) }}
                                  </span>
                                </button>
                              }
                            </div>
                          } @else {
                            <div class="px-4 py-6 text-center text-body-sm text-muted">
                              No active products matched "{{ submittedProductSearchQuery() }}".
                              Refine your code or name to search again.
                            </div>
                          }
                        </div>
                      }
                    </div>

                    @if (selectedManualProduct(); as selectedProd) {
                      <div
                        data-testid="selected-manual-product-card"
                        class="flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-accent bg-surface px-4 py-3"
                      >
                        <div class="min-w-0">
                          <div class="flex flex-wrap items-center gap-2">
                            <span class="rl-badge-ok">Selected Product</span>
                            <span class="font-mono text-mono-sm font-semibold text-accent">
                              {{ selectedProd.code }}
                            </span>
                            <span class="font-semibold text-primary">
                              {{ selectedProd.name }}
                            </span>
                          </div>
                          <p class="mt-0.5 font-mono text-mono-sm text-secondary">
                            Reference Unit Price:
                            <strong class="text-primary">
                              {{ formatCurrency(selectedProd.price) }}
                            </strong>
                          </p>
                        </div>

                        <button
                          type="button"
                          data-testid="clear-selected-product-btn"
                          (click)="clearSelectedManualProduct()"
                          class="rl-btn-secondary px-3.5 py-1.5 text-label-sm"
                        >
                          Remove
                        </button>
                      </div>
                    }
                  </div>

                  <!-- iPad-Friendly >= 44px Quantity Inputs -->
                  <div class="grid gap-3 sm:grid-cols-4">
                    <div>
                      <label for="manualTotalQty" class="rl-label">Total Qty *</label>
                      <input
                        id="manualTotalQty"
                        type="number"
                        min="1"
                        step="1"
                        inputmode="numeric"
                        formControlName="initTotalQty"
                        class="rl-input mt-1.5 bg-surface font-mono"
                      />
                    </div>
                    <div>
                      <label for="manualOkQty" class="rl-label">OK Qty *</label>
                      <input
                        id="manualOkQty"
                        type="number"
                        min="0"
                        step="1"
                        inputmode="numeric"
                        formControlName="initOkQty"
                        class="rl-input mt-1.5 bg-surface font-mono"
                      />
                    </div>
                    <div>
                      <label for="manualScrapQty" class="rl-label">Scrap Qty *</label>
                      <input
                        id="manualScrapQty"
                        type="number"
                        min="0"
                        step="1"
                        inputmode="numeric"
                        formControlName="initScrapQty"
                        class="rl-input mt-1.5 bg-surface font-mono"
                      />
                    </div>
                    <div>
                      <label for="manualDamagedQty" class="rl-label">Damaged Qty *</label>
                      <input
                        id="manualDamagedQty"
                        type="number"
                        min="0"
                        step="1"
                        inputmode="numeric"
                        formControlName="initDamagedQty"
                        class="rl-input mt-1.5 bg-surface font-mono"
                      />
                    </div>
                  </div>

                  @if (manualLineError()) {
                    <div
                      role="alert"
                      data-testid="manual-line-item-error"
                      class="flex items-center gap-2 rounded-lg border border-status-danger bg-status-danger-bg px-3.5 py-2.5 text-body-sm font-semibold text-status-danger-fg"
                    >
                      <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                        error
                      </span>
                      <span>{{ manualLineError() }}</span>
                    </div>
                  }

                  <div class="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <span class="font-mono text-mono-sm text-secondary">
                      Breakdown check:
                      {{ manualItemForm.controls.initOkQty.value }} OK +
                      {{ manualItemForm.controls.initScrapQty.value }} Scrap +
                      {{ manualItemForm.controls.initDamagedQty.value }} Damaged =
                      <strong class="text-primary">
                        {{
                          manualItemForm.controls.initOkQty.value +
                            manualItemForm.controls.initScrapQty.value +
                            manualItemForm.controls.initDamagedQty.value
                        }}
                      </strong>
                      / Total {{ manualItemForm.controls.initTotalQty.value }}
                    </span>

                    <button
                      type="submit"
                      data-testid="add-manual-item-btn"
                      class="rl-btn-primary px-5 text-label-sm"
                    >
                      <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                        add
                      </span>
                      <span>Add Line Item</span>
                    </button>
                  </div>
                </form>
              } @else {
                <!-- Atomic Bulk Excel Upload Mode -->
                <div class="rl-subpanel space-y-4">
                  <div class="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 class="font-display text-title-md text-primary">
                        Atomic Bulk Line Items Spreadsheet (.xlsx)
                      </h3>
                      <p class="mt-0.5 text-body-sm text-secondary">
                        Every row is validated atomically. If any row has a missing
                        invoice date, inactive/unknown Product Code, or invalid quantity
                        sum, 0 items are imported.
                      </p>
                    </div>

                    <button
                      type="button"
                      data-testid="download-bulk-template-btn"
                      [disabled]="downloadingTemplate()"
                      (click)="onDownloadBulkTemplate()"
                      class="rl-btn-secondary px-4 text-label-sm"
                    >
                      <span
                        class="material-symbols-outlined text-[18px] text-accent"
                        aria-hidden="true"
                      >
                        download
                      </span>
                      <span>
                        {{
                          downloadingTemplate()
                            ? 'Preparing .xlsx...'
                            : 'Download .xlsx Template'
                        }}
                      </span>
                    </button>
                  </div>

                  <div
                    class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-border-strong bg-surface p-4"
                  >
                    <div>
                      <label for="bulkItemsFileInput" class="rl-label">
                        Select Populated Excel File
                      </label>
                      <input
                        id="bulkItemsFileInput"
                        type="file"
                        accept=".xlsx,.xls,.csv"
                        [disabled]="isReadOnlyUser() || validatingBulkFile()"
                        (change)="onBulkFileSelected($event)"
                        class="mt-2 text-body-sm text-secondary file:mr-3 file:min-h-touch file:rounded-full file:border-0 file:bg-brand file:px-4 file:py-2 file:text-label-sm file:font-semibold file:text-brand-contrast hover:file:bg-brand-hover"
                      />
                    </div>

                    @if (validatingBulkFile()) {
                      <div class="w-48">
                        <app-skeleton
                          variant="select"
                          ariaLabel="Validating spreadsheet rows"
                        />
                      </div>
                    }
                  </div>

                  @if (bulkValidationSuccessMsg()) {
                    <div
                      role="status"
                      class="flex items-center gap-2 rounded-lg border border-status-ok bg-status-ok-bg p-3.5 text-body-sm font-semibold text-status-ok-fg"
                    >
                      <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                        check_circle
                      </span>
                      <span>{{ bulkValidationSuccessMsg() }}</span>
                    </div>
                  }

                  @if (bulkRowErrors().length > 0) {
                    <div
                      role="alert"
                      class="space-y-3 rounded-xl border border-status-danger bg-status-danger-bg/30 p-4"
                    >
                      <div class="flex items-start gap-2 text-status-danger-fg">
                        <span
                          class="material-symbols-outlined mt-0.5 text-[20px]"
                          aria-hidden="true"
                        >
                          error
                        </span>
                        <div>
                          <p class="font-semibold">
                            Atomic Validation Failed — 0 Items Imported ({{
                              bulkRowErrors().length
                            }}
                            issue(s) found)
                          </p>
                          <p class="text-body-sm">
                            Fix all highlighted rows in your Excel sheet and re-upload.
                          </p>
                        </div>
                      </div>

                      <div
                        data-testid="bulk-items-error-table"
                        class="max-h-64 overflow-y-auto rounded-lg border border-border bg-surface"
                      >
                        <table class="min-w-full divide-y divide-border text-left">
                          <thead class="sticky top-0 bg-elevated">
                            <tr>
                              <th scope="col" class="rl-th">Row</th>
                              <th scope="col" class="rl-th">Column</th>
                              <th scope="col" class="rl-th">Value</th>
                              <th scope="col" class="rl-th">Validation Error</th>
                            </tr>
                          </thead>
                          <tbody class="divide-y divide-border">
                            @for (
                              err of bulkRowErrors();
                              track err.rowNumber + '-' + err.column + '-' + err.message
                            ) {
                              <tr class="bg-status-danger-bg/20">
                                <td class="rl-td font-mono text-mono-sm font-semibold">
                                  #{{ err.rowNumber }}
                                </td>
                                <td class="rl-td font-mono text-mono-sm">
                                  {{ err.column }}
                                </td>
                                <td class="rl-td font-mono text-mono-sm text-secondary">
                                  {{ err.value || '(blank)' }}
                                </td>
                                <td class="rl-td text-body-sm font-semibold text-status-danger-fg">
                                  {{ err.message }}
                                </td>
                              </tr>
                            }
                          </tbody>
                        </table>
                      </div>
                    </div>
                  }
                </div>
              }
            </div>

            <!-- Added Line Items Grouped by Invoice & Running Calculated Value -->
            <div class="rl-card p-0">
              <div class="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
                <div class="flex flex-wrap items-center gap-2.5">
                  <h3 class="font-display text-headline-sm text-primary">
                    Return Line Items
                  </h3>
                  <span
                    data-testid="invoice-count-badge"
                    class="rl-badge-info font-mono text-mono-sm"
                  >
                    {{ groupedInvoices().length }}
                    {{ groupedInvoices().length === 1 ? 'Invoice' : 'Invoices' }}
                  </span>
                  <span
                    data-testid="product-count-badge"
                    class="rl-badge-neutral font-mono text-mono-sm"
                  >
                    {{ lineItems().length }}
                    {{ lineItems().length === 1 ? 'Product' : 'Products' }} •
                    {{ totalUnitsCount() }} Qty
                  </span>
                </div>

                <div class="flex items-center gap-3">
                  <span class="text-body-sm text-secondary">
                    Live Calculated Value:
                    <strong
                      data-testid="live-calculated-value"
                      class="ml-1 font-mono text-title-md text-primary"
                    >
                      {{ formatCurrency(calculatedValue()) }}
                    </strong>
                  </span>
                  @if (lineItems().length > 0) {
                    <button
                      type="button"
                      (click)="clearAllLineItems()"
                      class="rl-btn-tonal-danger px-3.5 py-1.5 text-label-sm"
                    >
                      Clear All
                    </button>
                  }
                </div>
              </div>

              @if (lineItems().length === 0) {
                <div class="px-5 py-10 text-center text-body-md text-muted">
                  No line items added yet. Add items manually above or import a validated
                  .xlsx sheet.
                </div>
              } @else {
                <div class="space-y-4 p-4 sm:p-5">
                  @for (
                    group of groupedInvoices();
                    track group.invoiceKey;
                    let invIdx = $index
                  ) {
                    <div
                      data-testid="invoice-group-card"
                      [attr.data-invoice-number]="group.invoiceNumber"
                      class="overflow-hidden rounded-xl border border-border bg-surface"
                    >
                      <!-- Invoice Group Header -->
                      <div
                        class="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-elevated px-4 py-3 sm:px-5"
                      >
                        <div class="flex flex-wrap items-center gap-2.5">
                          <span
                            class="inline-flex h-7 w-7 items-center justify-center rounded-full bg-brand font-mono text-mono-sm font-bold text-brand-contrast"
                          >
                            {{ invIdx + 1 }}
                          </span>
                          <div>
                            <div class="flex flex-wrap items-center gap-2">
                              <span class="font-mono text-title-md font-semibold text-primary">
                                {{ group.invoiceNumber }}
                              </span>
                              <span
                                data-testid="invoice-group-product-count"
                                class="rl-badge-ok font-mono text-mono-sm"
                              >
                                {{ group.productCount }}
                                {{ group.productCount === 1 ? 'Product' : 'Products' }}
                              </span>
                              <span class="rl-badge-neutral font-mono text-mono-sm">
                                {{ group.totalQty }} Qty
                              </span>
                            </div>
                            <p class="mt-0.5 font-mono text-mono-sm text-muted">
                              Invoice Date: {{ group.primaryInvoiceDate }}
                            </p>
                          </div>
                        </div>

                        <div class="flex flex-wrap items-center gap-3">
                          <div class="text-right">
                            <p class="text-label-sm uppercase tracking-wider text-muted">
                              Invoice Subtotal
                            </p>
                            <p class="font-mono text-title-md font-semibold text-primary">
                              {{ formatCurrency(group.subtotalValue) }}
                            </p>
                          </div>

                          @if (itemInputMode() === 'MANUAL') {
                            <button
                              type="button"
                              [attr.data-testid]="'use-invoice-group-btn-' + group.invoiceNumber"
                              (click)="useInvoiceGroupForEntry(group)"
                              class="rl-btn-secondary px-3.5 py-1.5 text-label-sm"
                            >
                              <span
                                class="material-symbols-outlined text-[16px] text-accent"
                                aria-hidden="true"
                              >
                                add
                              </span>
                              <span>Add Product</span>
                            </button>
                          }
                        </div>
                      </div>

                      <!-- Products Under This Invoice -->
                      <div class="overflow-x-auto">
                        <table class="min-w-full divide-y divide-border text-left">
                          <thead class="bg-elevated/50">
                            <tr>
                              <th scope="col" class="rl-th">Product</th>
                              <th scope="col" class="rl-th">Unit Price</th>
                              <th scope="col" class="rl-th">Qty Breakdown</th>
                              <th scope="col" class="rl-th">Line Total</th>
                              <th scope="col" class="rl-th text-right">Action</th>
                            </tr>
                          </thead>
                          <tbody class="divide-y divide-border">
                            @for (item of group.items; track item.localId) {
                              <tr
                                data-testid="draft-line-item-row"
                                class="hover:bg-elevated/60"
                              >
                                <td class="rl-td">
                                  <p class="font-mono text-mono-sm font-semibold text-accent">
                                    {{ item.productCode }}
                                  </p>
                                  <p class="text-body-sm text-primary">
                                    {{ item.productName }}
                                  </p>
                                </td>
                                <td class="rl-td font-mono text-mono-md">
                                  {{ formatCurrency(item.unitPrice) }}
                                </td>
                                <td class="rl-td">
                                  <div
                                    class="flex flex-wrap items-center gap-1.5 font-mono text-mono-sm"
                                  >
                                    <span class="rl-badge-neutral">
                                      Total: {{ item.initTotalQty }}
                                    </span>
                                    <span class="rl-badge-ok">
                                      OK: {{ item.initOkQty }}
                                    </span>
                                    <span class="rl-badge-warn">
                                      Scrap: {{ item.initScrapQty }}
                                    </span>
                                    <span class="rl-badge-danger">
                                      Dmg: {{ item.initDamagedQty }}
                                    </span>
                                  </div>
                                </td>
                                <td
                                  class="rl-td font-mono text-mono-md font-semibold text-primary"
                                >
                                  {{ formatCurrency(item.lineTotal) }}
                                </td>
                                <td class="rl-td text-right">
                                  <button
                                    type="button"
                                    [attr.aria-label]="'Remove ' + item.productCode"
                                    (click)="removeLineItem(item.localId)"
                                    class="rl-btn-secondary px-3 py-1.5 text-label-sm"
                                  >
                                    Remove
                                  </button>
                                </td>
                              </tr>
                            }
                          </tbody>
                        </table>
                      </div>
                    </div>
                  }
                </div>
              }
            </div>
          </div>
        }

        <!-- Step 3: Return Value & Cascading Classification -->
        @if (currentStep() === 3) {
          <div data-testid="wizard-step-3" class="rl-card space-y-6">
            <div>
              <h2 class="font-display text-headline-md text-primary">
                Step 3 — Return Value & Classification
              </h2>
              <p class="mt-1 text-body-md text-secondary">
                Verify or override the auto-calculated return value and select the
                {{ groupAlias('RETURN_TYPE') }} &rarr;
                {{ groupAlias('RETURN_REASON') }} hierarchy for live DOA routing.
              </p>
            </div>

            @if (loadingOptions()) {
              <app-skeleton variant="form" [fields]="5" ariaLabel="Loading classification metadata" />
            } @else {
              <form [formGroup]="classificationForm" class="space-y-5">
                <!-- Editable Return Value + Matched Slab Preview (LP-08) -->
                <div class="rl-subpanel space-y-3">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <label for="initialValueInput" class="rl-label">
                      Submitted Return Value (₹) *
                    </label>
                    <div class="flex flex-wrap items-center gap-2">
                      @if (matchedSlab(); as slab) {
                        <span
                          data-testid="matched-value-slab-badge"
                          class="rl-badge-ok"
                        >
                          <span class="h-1.5 w-1.5 rounded-full bg-status-ok"></span>
                          <span>Matched Slab: {{ slab.label }}</span>
                        </span>
                      } @else {
                        <span
                          data-testid="matched-value-slab-badge"
                          class="rl-badge-warn"
                        >
                          <span>No Active Slab Match (Routes to Brand Owner)</span>
                        </span>
                      }

                      @if (initialValueManuallyEdited()) {
                        <button
                          type="button"
                          data-testid="reset-calculated-value-btn"
                          (click)="resetInitialValueToCalculated()"
                          class="rl-btn-secondary px-3 py-1 text-label-sm"
                        >
                          Reset to Auto-Calculated
                        </button>
                      }
                    </div>
                  </div>

                  <input
                    id="initialValueInput"
                    type="number"
                    min="0"
                    step="0.01"
                    inputmode="decimal"
                    formControlName="initialValue"
                    (input)="onInitialValueUserInput()"
                    aria-describedby="initialValueRefHint"
                    class="rl-input bg-surface font-mono text-headline-sm"
                  />

                  <p id="initialValueRefHint" class="text-body-sm text-secondary">
                    Auto-calculated reference:
                    <strong class="font-mono text-primary">
                      {{ formatCurrency(calculatedValue()) }}
                    </strong>
                    (editable before submission — manual overrides are recorded in the
                    ticket audit log).
                  </p>
                </div>

                <!-- Cascading Classification Dropdowns -->
                <div class="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label for="returnTypeSelect" class="rl-label">
                      {{ groupAlias('RETURN_TYPE') }} *
                    </label>
                    <select
                      id="returnTypeSelect"
                      formControlName="returnTypeId"
                      (change)="onReturnTypeChanged()"
                      class="rl-input mt-1.5"
                    >
                      <option value="">
                        -- Select {{ groupAlias('RETURN_TYPE') }} --
                      </option>
                      @for (rt of options()?.returnTypes ?? []; track rt.id) {
                        <option [value]="rt.id">{{ rt.metaValue }}</option>
                      }
                    </select>
                  </div>

                  <div>
                    <label for="returnReasonSelect" class="rl-label">
                      {{ groupAlias('RETURN_REASON') }} *
                    </label>
                    <select
                      id="returnReasonSelect"
                      formControlName="returnReasonId"
                      (change)="onReturnReasonChanged()"
                      class="rl-input mt-1.5 disabled:opacity-60"
                    >
                      <option value="">
                        -- Select {{ groupAlias('RETURN_REASON') }} --
                      </option>
                      @for (rr of availableReasons(); track rr.id) {
                        <option [value]="rr.id">{{ rr.metaValue }}</option>
                      }
                    </select>
                  </div>

                  <div>
                    <label for="returnSubReasonSelect" class="rl-label">
                      {{ groupAlias('RETURN_SUB_REASON') }} (Optional)
                    </label>
                    <select
                      id="returnSubReasonSelect"
                      formControlName="returnSubReasonId"
                      class="rl-input mt-1.5 disabled:opacity-60"
                    >
                      <option value="">
                        {{
                          availableSubReasons().length === 0
                            ? '-- None applicable --'
                            : '-- Optional --'
                        }}
                      </option>
                      @for (sub of availableSubReasons(); track sub.id) {
                        <option [value]="sub.id">{{ sub.metaValue }}</option>
                      }
                    </select>
                  </div>

                  <div>
                    <label for="purchaseDurationSelect" class="rl-label">
                      {{ groupAlias('PURCHASE_DURATION') }} (Optional)
                    </label>
                    <select
                      id="purchaseDurationSelect"
                      formControlName="purchaseDurationId"
                      class="rl-input mt-1.5"
                    >
                      <option value="">-- Optional --</option>
                      @for (dur of options()?.purchaseDurations ?? []; track dur.id) {
                        <option [value]="dur.id">{{ dur.metaValue }}</option>
                      }
                    </select>
                  </div>
                </div>

                <div>
                  <label for="returnDescriptionInput" class="rl-label">
                    Initiator Remarks / Return Description (Optional)
                  </label>
                  <textarea
                    id="returnDescriptionInput"
                    rows="3"
                    formControlName="description"
                    placeholder="Capture dealer claim context, batch notes, or visible packaging remarks..."
                    class="rl-input mt-1.5"
                  ></textarea>
                </div>
              </form>
            }
          </div>
        }

        <!-- Step 4: Attachments (Client-Side Compression & Zero Orphaned Uploads) -->
        @if (currentStep() === 4) {
          <div data-testid="wizard-step-4" class="rl-card space-y-5">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 class="font-display text-headline-md text-primary">
                  Step 4 — Attachments (Optional)
                </h2>
                <p class="mt-1 text-body-md text-secondary">
                  Attach up to {{ maxAttachments }} files (&le; 5 MB each; JPEG, PNG,
                  WebP, or PDF). Photos are compressed on-device and held in memory until
                  you submit the return so zero orphaned files hit cloud storage.
                </p>
              </div>
              <span class="rl-badge-neutral font-mono text-mono-sm">
                {{ queuedAttachments().length }} / {{ maxAttachments }} Queued
              </span>
            </div>

            @if (attachmentWarning()) {
              <div
                role="alert"
                data-testid="attachment-limit-warning"
                class="flex items-start gap-2.5 rounded-xl border border-status-warn bg-status-warn-bg p-4 text-body-sm font-semibold text-status-warn-fg"
              >
                <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                  warning
                </span>
                <span>{{ attachmentWarning() }}</span>
              </div>
            }

            <div
              class="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-dashed border-border-strong bg-elevated p-5"
            >
              <div>
                <label for="returnAttachmentsInput" class="rl-label">
                  Add Photos or Invoice PDFs
                </label>
                <p class="mt-0.5 text-body-sm text-muted">
                  iPad camera capture and multi-file selection supported.
                </p>
                <input
                  id="returnAttachmentsInput"
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  [disabled]="
                    compressingAttachments() ||
                    queuedAttachments().length >= maxAttachments
                  "
                  (change)="onAttachmentsSelected($event)"
                  class="mt-3 text-body-sm text-secondary file:mr-3 file:min-h-touch file:rounded-full file:border-0 file:bg-brand file:px-4 file:py-2 file:text-label-sm file:font-semibold file:text-brand-contrast hover:file:bg-brand-hover disabled:opacity-50"
                />
              </div>

              @if (compressingAttachments()) {
                <div class="w-56">
                  <app-skeleton
                    variant="select"
                    ariaLabel="Compressing selected images on device"
                  />
                </div>
              }
            </div>

            @if (queuedAttachments().length > 0) {
              <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                @for (att of queuedAttachments(); track att.localId) {
                  <div
                    data-testid="queued-attachment-card"
                    class="flex flex-col justify-between rounded-xl border border-border bg-surface p-4"
                  >
                    <div class="space-y-3">
                      @if (att.fileType.startsWith('image/') && att.previewUrl) {
                        <img
                          [src]="att.previewUrl"
                          [alt]="'Preview of ' + att.fileName"
                          class="h-36 w-full rounded-lg border border-border bg-elevated object-cover"
                        />
                      } @else {
                        <div
                          class="flex h-36 w-full flex-col items-center justify-center gap-2 rounded-lg border border-border bg-elevated text-secondary"
                        >
                          <span
                            class="material-symbols-outlined text-[36px] text-accent"
                            aria-hidden="true"
                          >
                            picture_as_pdf
                          </span>
                          <span class="font-mono text-mono-sm">PDF Document</span>
                        </div>
                      }

                      <div>
                        <p class="truncate text-body-sm font-semibold text-primary">
                          {{ att.fileName }}
                        </p>
                        <p
                          data-testid="attachment-size-caption"
                          class="mt-0.5 font-mono text-mono-sm text-muted"
                        >
                          @if (att.wasCompressed) {
                            {{ formatBytes(att.originalSizeBytes) }} &rarr;
                            <span class="font-semibold text-status-ok">
                              {{ formatBytes(att.compressedSizeBytes) }}
                            </span>
                          } @else {
                            {{ formatBytes(att.compressedSizeBytes) }}
                          }
                        </p>
                      </div>
                    </div>

                    <div class="mt-4 flex items-center justify-between gap-2 pt-2">
                      @if (att.previewUrl) {
                        <a
                          [href]="att.previewUrl"
                          target="_blank"
                          rel="noopener noreferrer"
                          role="button"
                          class="rl-btn-secondary px-3 py-1.5 text-label-sm"
                        >
                          Preview
                        </a>
                      } @else {
                        <span></span>
                      }
                      <button
                        type="button"
                        [attr.aria-label]="'Remove attachment ' + att.fileName"
                        (click)="removeQueuedAttachment(att.localId)"
                        class="rl-btn-tonal-danger px-3.5 py-1.5 text-label-sm"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                }
              </div>
            }
          </div>
        }

        <!-- Step 5: Review & Submit + Direct-to-Warehouse Bypass (LP-09) -->
        @if (currentStep() === 5) {
          <div data-testid="wizard-step-5" class="space-y-5">
            <div class="rl-card space-y-6">
              <div>
                <h2 class="font-display text-headline-md text-primary">
                  Step 5 — Review & Submit Return
                </h2>
                <p class="mt-1 text-body-md text-secondary">
                  Review all details before generating the sequential daily IST return
                  code.
                </p>
              </div>

              <!-- Summary Grid -->
              <div class="grid gap-4 sm:grid-cols-2">
                <div class="rl-subpanel space-y-1.5">
                  <p class="text-label-sm font-semibold uppercase tracking-wider text-muted">
                    Dealer & {{ groupAlias('REGION') }}
                  </p>
                  @if (selectedDealer(); as dealer) {
                    <p class="font-display text-title-md text-primary">
                      {{ dealer.name }}
                      <span class="font-mono text-mono-sm text-accent">
                        ({{ dealer.code }})
                      </span>
                    </p>
                    <p class="text-body-sm font-medium text-secondary">
                      {{ groupAlias('REGION') }}: {{ dealer.regionLabel ?? '—' }}
                    </p>
                    <p class="text-body-sm text-muted">{{ dealer.address }}</p>
                  }
                </div>

                <div class="rl-subpanel space-y-1.5">
                  <p class="text-label-sm font-semibold uppercase tracking-wider text-muted">
                    Valuation & Classification
                  </p>
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="font-mono text-headline-sm font-bold text-primary">
                      {{ formatCurrency(effectiveInitialValue()) }}
                    </span>
                    @if (matchedSlab(); as slab) {
                      <span class="rl-badge-ok">{{ slab.label }}</span>
                    }
                    @if (isValueOverridden()) {
                      <span class="rl-badge-warn">
                        Overridden (Ref: {{ formatCurrency(calculatedValue()) }})
                      </span>
                    }
                  </div>
                  <p class="text-body-sm text-primary">
                    {{ selectedReturnTypeLabel() }} &rarr;
                    {{ selectedReturnReasonLabel() }}
                    @if (selectedSubReasonLabel(); as subLbl) {
                      &rarr; {{ subLbl }}
                    }
                  </p>
                  @if (selectedDurationLabel(); as durLbl) {
                    <p class="text-body-sm text-muted">
                      {{ groupAlias('PURCHASE_DURATION') }}: {{ durLbl }}
                    </p>
                  }
                </div>
              </div>

              <div class="grid gap-4 sm:grid-cols-2">
                <div class="rl-subpanel">
                  <p class="text-label-sm font-semibold uppercase tracking-wider text-muted">
                    Invoices & Line Items
                  </p>
                  <p class="mt-1 font-mono text-title-md text-primary">
                    {{ groupedInvoices().length }} invoice(s) •
                    {{ lineItems().length }} product(s) • {{ totalUnitsCount() }} total
                    units
                  </p>
                </div>

                <div class="rl-subpanel">
                  <p class="text-label-sm font-semibold uppercase tracking-wider text-muted">
                    Queued Compressed Attachments
                  </p>
                  <p class="mt-1 font-mono text-title-md text-primary">
                    {{ queuedAttachments().length }} / {{ maxAttachments }} file(s)
                  </p>
                </div>
              </div>

              <!-- Direct-to-Warehouse Bypass Toggle (LP-09) -->
              <div
                class="rounded-xl border border-border-strong bg-elevated p-4 sm:p-5"
              >
                <div class="flex items-start gap-3.5">
                  <input
                    id="directToWarehouseCheckbox"
                    type="checkbox"
                    [ngModel]="isDirectToWarehouse()"
                    (ngModelChange)="isDirectToWarehouse.set($event)"
                    aria-describedby="directToWarehouseHelp"
                    class="mt-1 h-5 w-5 shrink-0 accent-[var(--color-accent)]"
                  />
                  <div>
                    <label
                      for="directToWarehouseCheckbox"
                      class="cursor-pointer font-display text-title-md text-primary"
                    >
                      This return is directly received at warehouse
                    </label>
                    <p
                      id="directToWarehouseHelp"
                      class="mt-1 text-body-sm text-secondary"
                    >
                      Bypasses DOA Approval, Transporter Assignment, Pickup, Warehouse
                      Receipt, and Inspection — automatically copies initial quantities
                      into inspected quantities and routes directly to Brand Admin
                      (<span class="font-mono">CLOSURE_TYPE_PENDING</span>) for CNAF /
                      FOC / Warranty assignment.
                    </p>
                  </div>
                </div>
              </div>

              @if (submitProgressText()) {
                <div
                  role="status"
                  aria-live="polite"
                  class="flex items-center gap-3 rounded-xl border border-status-info bg-status-info-bg p-4 text-body-md font-semibold text-status-info-fg"
                >
                  <span class="material-symbols-outlined text-[20px]" aria-hidden="true">
                    cloud_sync
                  </span>
                  <span>{{ submitProgressText() }}</span>
                </div>
              }
            </div>
          </div>
        }

        <!-- Sticky iPad Bottom Back / Next / Submit Action Bar -->
        <footer
          aria-label="Wizard Step Navigation"
          class="sticky bottom-3 z-20 rounded-xl border border-border bg-surface/95 px-4 py-3 shadow-card backdrop-blur sm:px-6"
        >
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              @if (currentStep() > 1) {
                <button
                  type="button"
                  data-testid="wizard-back-btn"
                  [disabled]="submitting()"
                  (click)="onBackStep()"
                  class="rl-btn-secondary px-5"
                >
                  <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                    arrow_back
                  </span>
                  <span>Back</span>
                </button>
              } @else {
                <span class="font-mono text-mono-sm text-muted">
                  Step 1 of 5
                </span>
              }
            </div>

            <div class="flex items-center gap-3">
              @if (stepValidationMessage()) {
                <span
                  data-testid="step-validation-hint"
                  class="hidden text-body-sm font-medium text-status-danger sm:inline"
                >
                  {{ stepValidationMessage() }}
                </span>
              }

              @if (currentStep() < 5) {
                <button
                  type="button"
                  data-testid="wizard-next-btn"
                  (click)="onNextStep()"
                  class="rl-btn-primary px-6"
                >
                  <span>Next Step</span>
                  <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                    arrow_forward
                  </span>
                </button>
              } @else {
                <button
                  type="button"
                  data-testid="submit-return-btn"
                  [disabled]="submitting() || isReadOnlyUser()"
                  (click)="onSubmitReturn()"
                  class="rl-btn-primary px-7"
                >
                  <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                    send
                  </span>
                  <span>
                    {{ submitting() ? 'Submitting Return...' : 'Submit Return' }}
                  </span>
                </button>
              }
            </div>
          </div>
        </footer>
      }
    </section>
  `,
})
export class CreateReturnWizardComponent implements OnInit, OnDestroy {
  readonly authService = inject(AuthService);
  private readonly returnsApi = inject(ReturnsApiService);

  readonly steps = RETURN_WIZARD_STEPS;
  readonly maxAttachments = MAX_ATTACHMENTS_PER_STAGE;
  readonly minSearchChars = TRACKER_SEARCH_MIN_CHARS;
  readonly dealerSearchLimit = TRACKER_DEALER_SEARCH_LIMIT;
  readonly productSearchLimit = TRACKER_PRODUCT_SEARCH_LIMIT;

  @ViewChild('productComboboxContainer')
  private productComboboxContainer?: ElementRef<HTMLElement>;

  private readonly dealerSearchRequests$ = new Subject<SearchTriggerRequest>();
  private readonly productSearchRequests$ = new Subject<SearchTriggerRequest>();
  private readonly subscriptions = new Subscription();
  private readonly dealerQueryCache = new Map<string, TrackerDealerOptionDto[]>();
  private readonly productQueryCache = new Map<
    string,
    TrackerProductOptionDto[]
  >();
  private lastResolvedDealerKey: string | null = null;
  private lastResolvedProductKey: string | null = null;

  readonly loadingOptions = signal<boolean>(true);
  readonly options = signal<TrackerCreateOptionsDto | null>(null);
  readonly globalError = signal<string | null>(null);
  readonly stepValidationMessage = signal<string | null>(null);

  readonly currentStep = signal<WizardStepNumber>(1);

  // Step 1 Signals (On-Demand Dealer Search)
  readonly dealerSearchQuery = signal<string>('');
  readonly dealerOptions = signal<TrackerDealerOptionDto[]>([]);
  readonly searchingDealers = signal<boolean>(false);
  readonly selectedDealerId = signal<string>('');
  readonly selectedDealer = signal<TrackerDealerOptionDto | null>(null);

  // Step 2 Signals (On-Demand Product Search)
  readonly itemInputMode = signal<LineItemInputMode>('MANUAL');
  readonly productSearchQuery = signal<string>('');
  readonly submittedProductSearchQuery = signal<string>('');
  readonly productSearchExecuted = signal<boolean>(false);
  readonly productDropdownOpen = signal<boolean>(false);
  readonly activeProductOptionIndex = signal<number>(-1);
  readonly searchingProducts = signal<boolean>(false);
  readonly productSearchResults = signal<TrackerProductOptionDto[]>([]);
  readonly selectedManualProduct = signal<TrackerProductOptionDto | null>(null);
  readonly lineItems = signal<DraftReturnLineItem[]>([]);
  readonly manualLineError = signal<string | null>(null);
  readonly downloadingTemplate = signal<boolean>(false);
  readonly validatingBulkFile = signal<boolean>(false);
  readonly bulkRowErrors = signal<BulkItemErrorDto[]>([]);
  readonly bulkValidationSuccessMsg = signal<string | null>(null);

  // Step 3 Signals
  readonly initialValueSignal = signal<number>(0);
  readonly initialValueManuallyEdited = signal<boolean>(false);
  readonly selectedReturnTypeId = signal<string>('');
  readonly selectedReturnReasonId = signal<string>('');

  // Step 4 Signals
  readonly queuedAttachments = signal<QueuedReturnAttachment[]>([]);
  readonly compressingAttachments = signal<boolean>(false);
  readonly attachmentWarning = signal<string | null>(null);

  // Step 5 Signals
  readonly isDirectToWarehouse = signal<boolean>(false);
  readonly submitting = signal<boolean>(false);
  readonly submitProgressText = signal<string | null>(null);
  readonly createdTicket = signal<ReturnTicketCreatedDto | null>(null);
  readonly uploadedAttachmentsCount = signal<number>(0);
  readonly attachmentUploadWarning = signal<string | null>(null);

  readonly manualItemForm: FormGroup<ManualLineItemFormModel> =
    createManualLineItemForm();
  readonly classificationForm: FormGroup<ClassificationFormModel> =
    createClassificationForm();

  readonly isReadOnlyUser = computed<boolean>(
    () => !this.authService.canInitiateReturns(),
  );

  readonly dealerSearchNeedsMoreChars = computed<boolean>(() => {
    const len = this.dealerSearchQuery().trim().length;
    return len > 0 && len < TRACKER_SEARCH_MIN_CHARS;
  });

  readonly productSearchNeedsMoreChars = computed<boolean>(() => {
    const len = this.productSearchQuery().trim().length;
    return (
      len > 0 &&
      len < TRACKER_SEARCH_MIN_CHARS &&
      !this.productSearchExecuted()
    );
  });

  readonly groupedInvoices = computed<InvoiceLineItemGroup[]>(() =>
    groupDraftItemsByInvoice(this.lineItems()),
  );

  readonly lastAddedInvoice = computed<{
    invoiceNumber: string;
    invoiceDate: string;
  } | null>(() => {
    const items = this.lineItems();
    if (items.length === 0) {
      return null;
    }
    const last = items[items.length - 1];
    return {
      invoiceNumber: last.invoiceNumber,
      invoiceDate: last.invoiceDate,
    };
  });

  readonly calculatedValue = computed<number>(() =>
    calculateDraftItemsValue(this.lineItems()),
  );

  readonly totalUnitsCount = computed<number>(() =>
    this.lineItems().reduce((sum, li) => sum + li.initTotalQty, 0),
  );

  readonly effectiveInitialValue = computed<number>(() =>
    roundWizardCurrency(this.initialValueSignal()),
  );

  readonly isValueOverridden = computed<boolean>(
    () =>
      Math.abs(this.effectiveInitialValue() - this.calculatedValue()) >= 0.01,
  );

  readonly matchedSlab = computed<TrackerReturnValueSlabOptionDto | null>(() =>
    matchValueSlabPreview(
      this.options()?.returnValueSlabs ?? [],
      this.effectiveInitialValue(),
    ),
  );

  readonly availableReasons = computed<CustomMetadataRecord[]>(() => {
    const rtId = this.selectedReturnTypeId();
    if (!rtId) {
      return [];
    }
    return (this.options()?.returnReasons ?? []).filter(
      (r) => r.parentId === rtId && r.isActive,
    );
  });

  readonly availableSubReasons = computed<CustomMetadataRecord[]>(() => {
    const rrId = this.selectedReturnReasonId();
    if (!rrId) {
      return [];
    }
    return (this.options()?.returnSubReasons ?? []).filter(
      (s) => s.parentId === rrId && s.isActive,
    );
  });

  readonly selectedReturnTypeLabel = computed<string>(() => {
    const id = this.selectedReturnTypeId();
    return (
      (this.options()?.returnTypes ?? []).find((r) => r.id === id)?.metaValue ??
      '—'
    );
  });

  readonly selectedReturnReasonLabel = computed<string>(() => {
    const id = this.selectedReturnReasonId();
    return (
      (this.options()?.returnReasons ?? []).find((r) => r.id === id)
        ?.metaValue ?? '—'
    );
  });

  readonly selectedSubReasonLabel = computed<string | null>(() => {
    const id = this.classificationForm.controls.returnSubReasonId.value;
    if (!id) {
      return null;
    }
    return (
      (this.options()?.returnSubReasons ?? []).find((s) => s.id === id)
        ?.metaValue ?? null
    );
  });

  readonly selectedDurationLabel = computed<string | null>(() => {
    const id = this.classificationForm.controls.purchaseDurationId.value;
    if (!id) {
      return null;
    }
    return (
      (this.options()?.purchaseDurations ?? []).find((d) => d.id === id)
        ?.metaValue ?? null
    );
  });

  ngOnInit(): void {
    this.setupLiveSearchStreams();
    void this.loadCreateOptions();
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
    this.dealerSearchRequests$.complete();
    this.productSearchRequests$.complete();
    this.revokeAllAttachmentUrls();
  }

  formatCurrency(value: number): string {
    return formatInrCurrency(value);
  }

  formatBytes(bytes: number): string {
    return formatBytesCompact(bytes);
  }

  formatStageLabel(stage: ReturnTicketStage): string {
    return RETURN_TICKET_STAGE_LABELS[stage] ?? stage;
  }

  groupAlias(key: MetadataKey): string {
    const aliases: readonly MetadataGroupSettingDto[] =
      this.options()?.groupAliases ?? [];
    const found = aliases.find((a) => a.metaKey === key);
    return found?.aliasLabel?.trim() || METADATA_KEY_LABELS[key];
  }

  isStepComplete(step: WizardStepNumber): boolean {
    switch (step) {
      case 1:
        return Boolean(this.selectedDealer());
      case 2:
        return this.lineItems().length > 0;
      case 3:
        return (
          Boolean(this.selectedReturnTypeId()) &&
          Boolean(this.selectedReturnReasonId()) &&
          Number.isFinite(this.effectiveInitialValue()) &&
          this.effectiveInitialValue() >= 0
        );
      case 4:
        return this.currentStep() > 4;
      case 5:
        return Boolean(this.createdTicket());
    }
  }

  canJumpToStep(target: WizardStepNumber): boolean {
    if (target <= this.currentStep()) {
      return true;
    }
    for (let s = 1; s < target; s += 1) {
      if (s <= 3 && !this.isStepComplete(s as WizardStepNumber)) {
        return false;
      }
    }
    return true;
  }

  goToStep(target: WizardStepNumber): void {
    if (!this.canJumpToStep(target)) {
      return;
    }
    this.stepValidationMessage.set(null);
    this.currentStep.set(target);
  }

  selectDealer(dealerOrId: TrackerDealerOptionDto | string): void {
    if (typeof dealerOrId === 'string') {
      const found =
        this.dealerOptions().find((d) => d.id === dealerOrId) ?? null;
      this.selectedDealerId.set(found ? found.id : '');
      this.selectedDealer.set(found);
    } else {
      this.selectedDealerId.set(dealerOrId.id);
      this.selectedDealer.set(dealerOrId);
    }
    this.stepValidationMessage.set(null);
  }

  @HostListener('document:mousedown', ['$event'])
  onDocumentMouseDown(event: MouseEvent): void {
    if (!this.productDropdownOpen()) {
      return;
    }
    const container = this.productComboboxContainer?.nativeElement;
    const target = event.target;
    if (container && target instanceof Node && !container.contains(target)) {
      this.productDropdownOpen.set(false);
      this.activeProductOptionIndex.set(-1);
    }
  }

  clearSelectedDealer(): void {
    this.selectedDealerId.set('');
    this.selectedDealer.set(null);
  }

  onDealerSearchInput(value: string): void {
    this.dealerSearchQuery.set(value);
    const trimmed = value.trim();
    const cacheKey = normalizeSearchCacheKey(trimmed);

    if (trimmed.length === 0) {
      if (this.lastResolvedDealerKey === '') {
        this.dealerSearchRequests$.next({ kind: 'CANCEL' });
        return;
      }
      // Restore initial 10 active dealers smoothly after debounce
      this.dealerSearchRequests$.next({
        kind: 'SEARCH',
        query: '',
        immediate: false,
      });
      return;
    }

    if (trimmed.length < TRACKER_SEARCH_MIN_CHARS) {
      this.dealerSearchRequests$.next({ kind: 'CANCEL' });
      return;
    }

    if (cacheKey === this.lastResolvedDealerKey) {
      this.dealerSearchRequests$.next({ kind: 'CANCEL' });
      return;
    }

    this.dealerSearchRequests$.next({
      kind: 'SEARCH',
      query: trimmed,
      immediate: false,
    });
  }

  onDealerSearchEnter(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    this.executeDealerSearch();
  }

  executeDealerSearch(): void {
    const trimmed = this.dealerSearchQuery().trim();
    this.dealerSearchRequests$.next({
      kind: 'SEARCH',
      query: trimmed,
      immediate: true,
    });
  }

  clearDealerSearchQuery(): void {
    this.dealerSearchQuery.set('');
    this.dealerSearchRequests$.next({
      kind: 'SEARCH',
      query: '',
      immediate: true,
    });
  }

  setItemInputMode(mode: LineItemInputMode): void {
    this.itemInputMode.set(mode);
    this.manualLineError.set(null);
  }

  applyPreviousInvoice(): void {
    const prev = this.lastAddedInvoice();
    if (!prev) {
      return;
    }
    this.manualItemForm.patchValue({
      invoiceNumber: prev.invoiceNumber,
      invoiceDate: prev.invoiceDate,
    });
  }

  useInvoiceGroupForEntry(group: InvoiceLineItemGroup): void {
    this.manualItemForm.patchValue({
      invoiceNumber: group.invoiceNumber,
      invoiceDate: group.invoiceDates[0] ?? '',
    });
  }

  onProductSearchFocus(): void {
    if (this.productSearchExecuted()) {
      this.productDropdownOpen.set(true);
    }
  }

  onProductSearchInput(value: string): void {
    this.productSearchQuery.set(value);
    this.activeProductOptionIndex.set(-1);
    const trimmed = value.trim();

    if (!trimmed) {
      this.productSearchRequests$.next({ kind: 'CANCEL' });
      this.lastResolvedProductKey = null;
      this.productDropdownOpen.set(false);
      this.productSearchExecuted.set(false);
      this.submittedProductSearchQuery.set('');
      this.productSearchResults.set([]);
      return;
    }

    if (trimmed.length < TRACKER_SEARCH_MIN_CHARS) {
      this.productSearchRequests$.next({ kind: 'CANCEL' });
      return;
    }

    const cacheKey = normalizeSearchCacheKey(trimmed);
    if (cacheKey === this.lastResolvedProductKey && this.productSearchExecuted()) {
      this.productSearchRequests$.next({ kind: 'CANCEL' });
      this.productDropdownOpen.set(true);
      return;
    }

    this.productSearchRequests$.next({
      kind: 'SEARCH',
      query: trimmed,
      immediate: false,
    });
  }

  onProductSearchKeydown(event: KeyboardEvent): void {
    const results = this.productSearchResults();

    if (event.key === 'ArrowDown') {
      if (this.productSearchExecuted() && results.length > 0) {
        event.preventDefault();
        this.productDropdownOpen.set(true);
        const nextIdx = Math.min(
          results.length - 1,
          this.activeProductOptionIndex() + 1,
        );
        this.activeProductOptionIndex.set(nextIdx);
      }
      return;
    }

    if (event.key === 'ArrowUp') {
      if (this.productDropdownOpen() && results.length > 0) {
        event.preventDefault();
        const prevIdx = Math.max(0, this.activeProductOptionIndex() - 1);
        this.activeProductOptionIndex.set(prevIdx);
      }
      return;
    }

    if (event.key === 'Escape') {
      if (this.productDropdownOpen()) {
        event.preventDefault();
        event.stopPropagation();
        this.productDropdownOpen.set(false);
        this.activeProductOptionIndex.set(-1);
      }
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      const highlightedIdx = this.activeProductOptionIndex();
      if (
        this.productDropdownOpen() &&
        highlightedIdx >= 0 &&
        highlightedIdx < results.length
      ) {
        this.selectProductFromSearch(results[highlightedIdx]);
        return;
      }
      this.executeProductSearch();
    }
  }

  onProductSearchEnter(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    this.executeProductSearch();
  }

  executeProductSearch(): void {
    const query = this.productSearchQuery().trim();
    if (!query) {
      this.productSearchRequests$.next({ kind: 'CANCEL' });
      this.lastResolvedProductKey = null;
      this.productDropdownOpen.set(false);
      this.productSearchExecuted.set(false);
      this.submittedProductSearchQuery.set('');
      this.productSearchResults.set([]);
      this.manualLineError.set(
        'Type a product code or name to search active products.',
      );
      return;
    }

    this.manualLineError.set(null);
    this.productDropdownOpen.set(true);
    this.productSearchRequests$.next({
      kind: 'SEARCH',
      query,
      immediate: true,
    });
  }

  clearProductSearchQuery(): void {
    this.productSearchRequests$.next({ kind: 'CANCEL' });
    this.lastResolvedProductKey = null;
    this.productSearchQuery.set('');
    this.submittedProductSearchQuery.set('');
    this.productSearchResults.set([]);
    this.productSearchExecuted.set(false);
    this.productDropdownOpen.set(false);
    this.activeProductOptionIndex.set(-1);
  }

  selectProductFromSearch(product: TrackerProductOptionDto): void {
    this.productSearchRequests$.next({ kind: 'CANCEL' });
    this.lastResolvedProductKey = null;
    this.manualItemForm.controls.productId.setValue(product.id);
    this.selectedManualProduct.set(product);
    this.productSearchQuery.set('');
    this.submittedProductSearchQuery.set('');
    this.productSearchResults.set([]);
    this.productSearchExecuted.set(false);
    this.productDropdownOpen.set(false);
    this.activeProductOptionIndex.set(-1);
    this.manualLineError.set(null);
  }

  clearSelectedManualProduct(): void {
    this.manualItemForm.controls.productId.setValue('');
    this.selectedManualProduct.set(null);
  }

  onAddManualLineItem(): void {
    const raw = this.manualItemForm.getRawValue();
    const validationErr = validateDraftLineItemInput({
      invoiceNumber: raw.invoiceNumber,
      invoiceDate: raw.invoiceDate,
      productId: raw.productId,
      initTotalQty: Number(raw.initTotalQty),
      initOkQty: Number(raw.initOkQty),
      initScrapQty: Number(raw.initScrapQty),
      initDamagedQty: Number(raw.initDamagedQty),
    });

    if (validationErr) {
      this.manualLineError.set(validationErr);
      return;
    }

    const product =
      this.selectedManualProduct()?.id === raw.productId
        ? this.selectedManualProduct()
        : (this.productSearchResults().find((p) => p.id === raw.productId) ??
          null);
    if (!product) {
      this.manualLineError.set(
        'Search and select an active product from your brand catalog.',
      );
      return;
    }

    const totalQty = Number(raw.initTotalQty);
    const newItem: DraftReturnLineItem = {
      localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      productId: product.id,
      productCode: product.code,
      productName: product.name,
      unitPrice: product.price,
      invoiceNumber: raw.invoiceNumber.trim(),
      invoiceDate: raw.invoiceDate.trim(),
      initTotalQty: totalQty,
      initOkQty: Number(raw.initOkQty),
      initScrapQty: Number(raw.initScrapQty),
      initDamagedQty: Number(raw.initDamagedQty),
      lineTotal: roundWizardCurrency(product.price * totalQty),
    };

    const nextList = [...this.lineItems(), newItem];
    this.updateLineItemsAndSyncInitialValue(nextList);

    this.manualLineError.set(null);
    this.stepValidationMessage.set(null);

    // Keep invoice number/date easy to reuse via "Use previous invoice #" while resetting product & quantities
    this.manualItemForm.patchValue({
      productId: '',
      initTotalQty: 1,
      initOkQty: 1,
      initScrapQty: 0,
      initDamagedQty: 0,
    });
    this.selectedManualProduct.set(null);
    this.lastResolvedProductKey = null;
    this.productSearchQuery.set('');
    this.submittedProductSearchQuery.set('');
    this.productSearchResults.set([]);
    this.productSearchExecuted.set(false);
    this.productDropdownOpen.set(false);
    this.activeProductOptionIndex.set(-1);
  }

  removeLineItem(localId: string): void {
    const nextList = this.lineItems().filter((li) => li.localId !== localId);
    this.updateLineItemsAndSyncInitialValue(nextList);
  }

  clearAllLineItems(): void {
    this.updateLineItemsAndSyncInitialValue([]);
    this.bulkValidationSuccessMsg.set(null);
  }

  async onDownloadBulkTemplate(): Promise<void> {
    this.downloadingTemplate.set(true);
    this.globalError.set(null);
    try {
      await this.returnsApi.downloadBulkItemsTemplate();
    } catch (err) {
      this.globalError.set(
        this.extractErrorMessage(
          err,
          'Unable to download bulk items .xlsx template.',
        ),
      );
    } finally {
      this.downloadingTemplate.set(false);
    }
  }

  async onBulkFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) {
      return;
    }

    this.validatingBulkFile.set(true);
    this.bulkRowErrors.set([]);
    this.bulkValidationSuccessMsg.set(null);
    this.globalError.set(null);

    try {
      const result = await firstValueFrom(
        this.returnsApi.validateBulkItems(file),
      );
      if (!result.valid || result.errors.length > 0) {
        this.bulkRowErrors.set(result.errors);
      } else {
        const imported: DraftReturnLineItem[] = result.items.map((row) => ({
          localId: `bulk-${row.rowNumber}-${Math.random().toString(36).slice(2, 7)}`,
          productId: row.productId,
          productCode: row.productCode,
          productName: row.productName,
          unitPrice: row.unitPrice,
          invoiceNumber: row.invoiceNumber,
          invoiceDate: row.invoiceDate,
          initTotalQty: row.initTotalQty,
          initOkQty: row.initOkQty,
          initScrapQty: row.initScrapQty,
          initDamagedQty: row.initDamagedQty,
          lineTotal: row.lineTotal,
        }));
        this.updateLineItemsAndSyncInitialValue(imported);
        this.bulkValidationSuccessMsg.set(
          `Validated ${imported.length} line item(s) atomically (${formatInrCurrency(result.calculatedValue)}). Review items below before continuing.`,
        );
        this.stepValidationMessage.set(null);
      }
    } catch (err) {
      this.globalError.set(
        this.extractErrorMessage(
          err,
          'Failed to validate uploaded Excel spreadsheet.',
        ),
      );
    } finally {
      this.validatingBulkFile.set(false);
      input.value = '';
    }
  }

  onInitialValueUserInput(): void {
    const rawVal = Number(this.classificationForm.controls.initialValue.value);
    this.initialValueManuallyEdited.set(true);
    this.initialValueSignal.set(Number.isFinite(rawVal) ? rawVal : 0);
  }

  resetInitialValueToCalculated(): void {
    const calc = this.calculatedValue();
    this.initialValueManuallyEdited.set(false);
    this.initialValueSignal.set(calc);
    this.classificationForm.controls.initialValue.setValue(calc);
  }

  onReturnTypeChanged(): void {
    const rtId = this.classificationForm.controls.returnTypeId.value;
    this.selectedReturnTypeId.set(rtId);
    this.selectedReturnReasonId.set('');
    this.classificationForm.patchValue({
      returnReasonId: '',
      returnSubReasonId: '',
    });
    if (rtId) {
      this.classificationForm.controls.returnReasonId.enable({ emitEvent: false });
    } else {
      this.classificationForm.controls.returnReasonId.disable({ emitEvent: false });
    }
    this.classificationForm.controls.returnSubReasonId.disable({ emitEvent: false });
  }

  onReturnReasonChanged(): void {
    const rrId = this.classificationForm.controls.returnReasonId.value;
    this.selectedReturnReasonId.set(rrId);
    this.classificationForm.controls.returnSubReasonId.setValue('');
    if (this.availableSubReasons().length > 0) {
      this.classificationForm.controls.returnSubReasonId.enable({ emitEvent: false });
    } else {
      this.classificationForm.controls.returnSubReasonId.disable({ emitEvent: false });
    }
  }

  async onAttachmentsSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    if (files.length === 0) {
      return;
    }

    this.attachmentWarning.set(null);
    const { allowedCount, warning } = evaluateAttachmentSelectionLimit(
      this.queuedAttachments().length,
      files.length,
    );

    const warnings: string[] = warning ? [warning] : [];
    const sliceToProcess = files.slice(0, allowedCount);

    if (sliceToProcess.length > 0) {
      this.compressingAttachments.set(true);
      try {
        const prepared: QueuedReturnAttachment[] = [];
        for (const file of sliceToProcess) {
          try {
            const item = await this.returnsApi.prepareLocalAttachment(file);
            prepared.push(item);
          } catch (fileErr) {
            warnings.push(
              fileErr instanceof Error
                ? fileErr.message
                : `Could not attach "${file.name}".`,
            );
          }
        }
        if (prepared.length > 0) {
          this.queuedAttachments.update((curr) => [...curr, ...prepared]);
        }
      } finally {
        this.compressingAttachments.set(false);
      }
    }

    if (warnings.length > 0) {
      this.attachmentWarning.set(warnings.join(' '));
    }

    input.value = '';
  }

  removeQueuedAttachment(localId: string): void {
    const existing = this.queuedAttachments().find((a) => a.localId === localId);
    if (existing?.previewUrl && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(existing.previewUrl);
    }
    this.queuedAttachments.update((list) =>
      list.filter((a) => a.localId !== localId),
    );
    this.attachmentWarning.set(null);
  }

  onBackStep(): void {
    const curr = this.currentStep();
    if (curr > 1) {
      this.stepValidationMessage.set(null);
      this.currentStep.set((curr - 1) as WizardStepNumber);
    }
  }

  onNextStep(): void {
    const curr = this.currentStep();
    const error = this.validateStepBeforeAdvance(curr);
    if (error) {
      this.stepValidationMessage.set(error);
      return;
    }

    this.stepValidationMessage.set(null);
    if (curr < 5) {
      this.currentStep.set((curr + 1) as WizardStepNumber);
    }
  }

  async onSubmitReturn(): Promise<void> {
    if (this.isReadOnlyUser()) {
      return;
    }

    for (const step of [1, 2, 3] as const) {
      const err = this.validateStepBeforeAdvance(step);
      if (err) {
        this.currentStep.set(step);
        this.stepValidationMessage.set(err);
        return;
      }
    }

    const dealer = this.selectedDealer();
    if (!dealer) {
      return;
    }

    this.submitting.set(true);
    this.globalError.set(null);
    this.attachmentUploadWarning.set(null);
    this.submitProgressText.set('Creating return ticket & resolving routing...');

    const clsRaw = this.classificationForm.getRawValue();

    try {
      const created = await firstValueFrom(
        this.returnsApi.createReturn({
          dealerId: dealer.id,
          returnTypeId: clsRaw.returnTypeId,
          returnReasonId: clsRaw.returnReasonId,
          returnSubReasonId: clsRaw.returnSubReasonId.trim() || null,
          purchaseDurationId: clsRaw.purchaseDurationId.trim() || null,
          description: clsRaw.description.trim() || null,
          initialValue: this.effectiveInitialValue(),
          isDirectToWarehouse: this.isDirectToWarehouse(),
          lineItems: this.lineItems().map((li) => ({
            productId: li.productId,
            invoiceNumber: li.invoiceNumber,
            invoiceDate: li.invoiceDate,
            initTotalQty: li.initTotalQty,
            initOkQty: li.initOkQty,
            initScrapQty: li.initScrapQty,
            initDamagedQty: li.initDamagedQty,
          })),
        }),
      );

      const attachments = this.queuedAttachments();
      if (attachments.length > 0) {
        try {
          const uploaded = await this.returnsApi.uploadQueuedAttachments(
            created.id,
            'INITIATION',
            attachments,
            (done, total) => {
              this.submitProgressText.set(
                `Uploading compressed attachment ${Math.min(done + 1, total)} of ${total}...`,
              );
            },
          );
          this.uploadedAttachmentsCount.set(uploaded.length);
        } catch (uploadErr) {
          this.attachmentUploadWarning.set(
            `Return ${created.returnCode} was created, but one or more attachments could not finish uploading: ${this.extractErrorMessage(uploadErr, 'Storage error')}`,
          );
        }
      } else {
        this.uploadedAttachmentsCount.set(0);
      }

      this.createdTicket.set(created);
    } catch (err) {
      this.globalError.set(
        this.extractErrorMessage(err, 'Unable to submit return request.'),
      );
    } finally {
      this.submitting.set(false);
      this.submitProgressText.set(null);
    }
  }

  resetWizard(): void {
    this.revokeAllAttachmentUrls();
    this.createdTicket.set(null);
    this.uploadedAttachmentsCount.set(0);
    this.attachmentUploadWarning.set(null);
    this.globalError.set(null);
    this.stepValidationMessage.set(null);

    this.dealerQueryCache.clear();
    this.productQueryCache.clear();
    this.lastResolvedDealerKey = null;
    this.lastResolvedProductKey = null;

    this.currentStep.set(1);
    this.dealerSearchQuery.set('');
    this.selectedDealerId.set('');
    this.selectedDealer.set(null);
    this.dealerSearchRequests$.next({
      kind: 'SEARCH',
      query: '',
      immediate: true,
      bypassCache: true,
    });

    this.itemInputMode.set('MANUAL');
    this.productSearchRequests$.next({ kind: 'CANCEL' });
    this.productSearchQuery.set('');
    this.submittedProductSearchQuery.set('');
    this.productSearchResults.set([]);
    this.productSearchExecuted.set(false);
    this.productDropdownOpen.set(false);
    this.activeProductOptionIndex.set(-1);
    this.selectedManualProduct.set(null);
    this.lineItems.set([]);
    this.manualLineError.set(null);
    this.bulkRowErrors.set([]);
    this.bulkValidationSuccessMsg.set(null);
    this.manualItemForm.reset({
      invoiceNumber: '',
      invoiceDate: '',
      productId: '',
      initTotalQty: 1,
      initOkQty: 1,
      initScrapQty: 0,
      initDamagedQty: 0,
    });

    this.initialValueSignal.set(0);
    this.initialValueManuallyEdited.set(false);
    this.selectedReturnTypeId.set('');
    this.selectedReturnReasonId.set('');
    this.classificationForm.reset({
      initialValue: 0,
      returnTypeId: '',
      returnReasonId: '',
      returnSubReasonId: '',
      purchaseDurationId: '',
      description: '',
    });
    this.classificationForm.controls.returnReasonId.disable({ emitEvent: false });
    this.classificationForm.controls.returnSubReasonId.disable({ emitEvent: false });

    this.queuedAttachments.set([]);
    this.attachmentWarning.set(null);
    this.isDirectToWarehouse.set(false);
  }

  private updateLineItemsAndSyncInitialValue(
    nextList: DraftReturnLineItem[],
  ): void {
    this.lineItems.set(nextList);
    if (!this.initialValueManuallyEdited()) {
      const calc = calculateDraftItemsValue(nextList);
      this.initialValueSignal.set(calc);
      this.classificationForm.controls.initialValue.setValue(calc);
    }
  }

  private validateStepBeforeAdvance(step: WizardStepNumber): string | null {
    if (step === 1) {
      if (!this.selectedDealer()) {
        return 'Select an active dealer to continue.';
      }
      return null;
    }

    if (step === 2) {
      if (this.lineItems().length === 0) {
        return 'Add at least one invoice line item before continuing.';
      }
      return null;
    }

    if (step === 3) {
      const val = this.effectiveInitialValue();
      if (!Number.isFinite(val) || val < 0) {
        return 'Enter a valid non-negative Return Value.';
      }
      if (!this.selectedReturnTypeId()) {
        return `Select a ${this.groupAlias('RETURN_TYPE')}.`;
      }
      if (!this.selectedReturnReasonId()) {
        return `Select a ${this.groupAlias('RETURN_REASON')}.`;
      }
      return null;
    }

    return null;
  }

  private setupLiveSearchStreams(): void {
    const dealerSub = this.dealerSearchRequests$
      .pipe(
        switchMap((req) => {
          if (req.kind === 'CANCEL') {
            this.searchingDealers.set(false);
            return EMPTY;
          }
          const cacheKey = normalizeSearchCacheKey(req.query);
          const delay$ = req.immediate
            ? of(0)
            : timer(TRACKER_SEARCH_DEBOUNCE_MS);
          return delay$.pipe(
            switchMap(() => {
              if (!req.bypassCache && this.dealerQueryCache.has(cacheKey)) {
                this.searchingDealers.set(false);
                return of({
                  cacheKey,
                  dealers: this.dealerQueryCache.get(cacheKey) ?? [],
                  fromCache: true,
                });
              }
              this.searchingDealers.set(true);
              return this.returnsApi
                .searchDealers(req.query, TRACKER_DEALER_SEARCH_LIMIT)
                .pipe(
                  map((dealers) => ({ cacheKey, dealers, fromCache: false })),
                  catchError((err) => {
                    this.globalError.set(
                      this.extractErrorMessage(
                        err,
                        'Failed to search active dealers.',
                      ),
                    );
                    return of({
                      cacheKey,
                      dealers: [] as TrackerDealerOptionDto[],
                      fromCache: true,
                    });
                  }),
                  finalize(() => {
                    this.searchingDealers.set(false);
                  }),
                );
            }),
          );
        }),
      )
      .subscribe(({ cacheKey, dealers, fromCache }) => {
        if (!fromCache) {
          this.writeBoundedCache(this.dealerQueryCache, cacheKey, dealers);
        }
        this.lastResolvedDealerKey = cacheKey;
        this.dealerOptions.set(dealers);
      });

    const productSub = this.productSearchRequests$
      .pipe(
        switchMap((req) => {
          if (req.kind === 'CANCEL') {
            this.searchingProducts.set(false);
            return EMPTY;
          }
          const cacheKey = normalizeSearchCacheKey(req.query);
          const delay$ = req.immediate
            ? of(0)
            : timer(TRACKER_SEARCH_DEBOUNCE_MS);
          return delay$.pipe(
            switchMap(() => {
              this.manualLineError.set(null);
              if (!req.bypassCache && this.productQueryCache.has(cacheKey)) {
                this.searchingProducts.set(false);
                return of({
                  cacheKey,
                  query: req.query,
                  results: this.productQueryCache.get(cacheKey) ?? [],
                  fromCache: true,
                });
              }
              this.searchingProducts.set(true);
              return this.returnsApi
                .searchProducts(req.query, TRACKER_PRODUCT_SEARCH_LIMIT)
                .pipe(
                  map((results) => ({
                    cacheKey,
                    query: req.query,
                    results,
                    fromCache: false,
                  })),
                  catchError((err) => {
                    this.manualLineError.set(
                      this.extractErrorMessage(
                        err,
                        'Failed to search active products.',
                      ),
                    );
                    return of({
                      cacheKey,
                      query: req.query,
                      results: [] as TrackerProductOptionDto[],
                      fromCache: true,
                    });
                  }),
                  finalize(() => {
                    this.searchingProducts.set(false);
                  }),
                );
            }),
          );
        }),
      )
      .subscribe(({ cacheKey, query, results, fromCache }) => {
        if (!fromCache) {
          this.writeBoundedCache(this.productQueryCache, cacheKey, results);
        }
        this.lastResolvedProductKey = cacheKey;
        this.submittedProductSearchQuery.set(query);
        this.productSearchResults.set(results);
        this.productSearchExecuted.set(true);
        this.productDropdownOpen.set(true);
        this.activeProductOptionIndex.set(-1);
      });

    this.subscriptions.add(dealerSub);
    this.subscriptions.add(productSub);
  }

  private writeBoundedCache<T>(
    cache: Map<string, T>,
    key: string,
    value: T,
  ): void {
    if (cache.has(key)) {
      cache.delete(key);
    } else if (cache.size >= MAX_SESSION_SEARCH_CACHE_ENTRIES) {
      const oldestKey = cache.keys().next().value;
      if (typeof oldestKey === 'string') {
        cache.delete(oldestKey);
      }
    }
    cache.set(key, value);
  }

  private async loadCreateOptions(): Promise<void> {
    this.loadingOptions.set(true);
    this.globalError.set(null);
    try {
      const [opts, initialDealers] = await Promise.all([
        firstValueFrom(this.returnsApi.getCreateOptions()),
        firstValueFrom(
          this.returnsApi.searchDealers('', TRACKER_DEALER_SEARCH_LIMIT),
        ),
      ]);
      this.options.set(opts);
      this.writeBoundedCache(this.dealerQueryCache, '', initialDealers);
      this.lastResolvedDealerKey = '';
      this.dealerOptions.set(initialDealers);
    } catch (err) {
      this.globalError.set(
        this.extractErrorMessage(
          err,
          'Unable to load return metadata and active dealers.',
        ),
      );
    } finally {
      this.loadingOptions.set(false);
    }
  }

  private revokeAllAttachmentUrls(): void {
    if (typeof URL.revokeObjectURL !== 'function') {
      return;
    }
    for (const att of this.queuedAttachments()) {
      if (att.previewUrl) {
        try {
          URL.revokeObjectURL(att.previewUrl);
        } catch {
          // Ignore revoke failures
        }
      }
    }
  }

  private extractErrorMessage(err: unknown, fallback: string): string {
    if (typeof err === 'object' && err !== null && 'error' in err) {
      const body = (err as { error?: unknown }).error;
      if (typeof body === 'object' && body !== null) {
        const directMsg = (body as { message?: string | string[] }).message;
        if (Array.isArray(directMsg)) {
          return directMsg.join(', ');
        }
        if (typeof directMsg === 'string' && directMsg.trim()) {
          return directMsg;
        }
        const nestedMsg = (
          body as { error?: { message?: string | string[] } }
        ).error?.message;
        if (Array.isArray(nestedMsg)) {
          return nestedMsg.join(', ');
        }
        if (typeof nestedMsg === 'string' && nestedMsg.trim()) {
          return nestedMsg;
        }
      }
    }
    return err instanceof Error ? err.message : fallback;
  }
}
