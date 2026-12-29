import { DatePipe } from '@angular/common';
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
  BulkProductUpsertResponse,
  ProductRecord,
} from '@revlog/shared-types';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { MasterDataApiService } from '../../../core/services/master-data-api.service';

export interface ProductFormModel {
  sku: FormControl<string>;
  name: FormControl<string>;
  productType: FormControl<string>;
  category: FormControl<string>;
}

/** LP-08: Intentionally omits any unit_price control. */
export function createProductForm(): FormGroup<ProductFormModel> {
  return new FormGroup<ProductFormModel>({
    sku: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(64)],
    }),
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(200)],
    }),
    productType: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(100)],
    }),
    category: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(100)],
    }),
  });
}

export interface BulkPreviewSummary {
  canCommit: boolean;
  hasErrors: boolean;
  headline: string;
}

export function summarizeBulkPreview(
  res: BulkProductUpsertResponse | null,
): BulkPreviewSummary {
  if (!res) {
    return { canCommit: false, hasErrors: false, headline: 'Select an Excel file to preview.' };
  }
  const hasErrors = res.errorCount > 0;
  const canCommit = res.validCount > 0;
  const headline = res.dryRun
    ? `${res.validCount} of ${res.totalRows} rows ready to upsert${hasErrors ? ` (${res.errorCount} with errors)` : ''}`
    : `Upserted ${res.upsertedCount} product(s)${hasErrors ? `; ${res.errorCount} invalid row(s) skipped` : ''}`;
  return { canCommit, hasErrors, headline };
}

@Component({
  selector: 'app-admin-products',
  standalone: true,
  imports: [ReactiveFormsModule, FormsModule, DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="space-y-6">
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 class="font-display text-headline-lg text-primary">Products Catalog</h1>
          <p class="mt-1 text-body-md text-secondary">
            Manage brand SKUs individually or bulk upsert via Excel. Product pricing is
            intentionally omitted (Return Value is entered manually on tickets).
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <button
            type="button"
            (click)="onDownloadTemplate()"
            class="rl-btn-secondary"
          >
            <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
              download
            </span>
            <span>Download Template</span>
          </button>

          @if (!authService.isReadOnlyBrandView()) {
            <button
              type="button"
              (click)="openBulkModal()"
              class="rl-btn-secondary"
            >
              <span class="material-symbols-outlined text-[18px] text-accent" aria-hidden="true">
                upload_file
              </span>
              <span>Bulk Upload / Update Excel</span>
            </button>

            <button
              type="button"
              (click)="openFormModal(null)"
              class="rl-btn-primary"
            >
              <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                add
              </span>
              <span>Add Product</span>
            </button>
          }
        </div>
      </div>

      <!-- Search & Summary Bar -->
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="relative w-full sm:w-80">
          <span
            class="material-symbols-outlined pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[18px] text-muted"
            aria-hidden="true"
          >
            search
          </span>
          <input
            type="search"
            aria-label="Search products by SKU, name, or category"
            [ngModel]="searchQuery()"
            (ngModelChange)="onSearchChange($event)"
            placeholder="Search SKU, name, type, or category..."
            class="min-h-touch w-full rounded-full border border-border bg-surface pl-10 pr-4 text-body-md text-primary placeholder:text-muted focus:border-accent focus:outline-none"
          />
        </div>

        <span class="rl-badge-neutral font-mono text-mono-sm">
          {{ totalCount() }} Total SKU(s)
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

      <!-- Products Table (Zero Pricing Columns — LP-08) -->
      <div class="rl-table-wrap">
        <table class="min-w-full divide-y divide-border">
          <thead class="bg-elevated">
            <tr>
              <th class="rl-th">SKU</th>
              <th class="rl-th">Product Name</th>
              <th class="rl-th">Product Type</th>
              <th class="rl-th">Category</th>
              <th class="rl-th">Updated</th>
              @if (!authService.isReadOnlyBrandView()) {
                <th class="rl-th text-right">Actions</th>
              }
            </tr>
          </thead>
          <tbody class="divide-y divide-border">
            @for (product of products(); track product.id) {
              <tr class="transition-colors duration-state hover:bg-elevated/60">
                <td class="rl-td font-mono text-mono-md text-primary">
                  {{ product.sku }}
                </td>
                <td class="rl-td font-display text-title-md text-primary">
                  {{ product.name }}
                </td>
                <td class="rl-td text-body-md text-secondary">
                  {{ product.productType ?? '—' }}
                </td>
                <td class="rl-td">
                  @if (product.category) {
                    <span class="rl-badge-neutral">{{ product.category }}</span>
                  } @else {
                    <span class="text-muted">—</span>
                  }
                </td>
                <td class="rl-td font-mono text-mono-sm text-muted">
                  {{ product.updatedAt | date: 'mediumDate' }}
                </td>
                @if (!authService.isReadOnlyBrandView()) {
                  <td class="rl-td">
                    <div class="flex justify-end gap-2">
                      <button
                        type="button"
                        (click)="openFormModal(product)"
                        class="rl-btn-secondary px-3.5 py-1.5 text-label-sm"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        (click)="onDeleteProduct(product)"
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
                  [attr.colspan]="authService.isReadOnlyBrandView() ? 5 : 6"
                  class="px-4 py-12 text-center text-body-md text-muted"
                >
                  {{
                    loading()
                      ? 'Loading products...'
                      : 'No products found. Add a SKU or upload an Excel sheet.'
                  }}
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>

      <!-- Pagination -->
      @if (totalPages() > 1) {
        <div class="flex items-center justify-between gap-3">
          <p class="font-mono text-mono-sm text-muted">
            Page {{ page() }} of {{ totalPages() }}
          </p>
          <div class="flex items-center gap-2">
            <button
              type="button"
              [disabled]="page() <= 1 || loading()"
              (click)="goToPage(page() - 1)"
              class="rl-btn-secondary px-4 py-1.5 text-label-sm"
            >
              Previous
            </button>
            <button
              type="button"
              [disabled]="page() >= totalPages() || loading()"
              (click)="goToPage(page() + 1)"
              class="rl-btn-secondary px-4 py-1.5 text-label-sm"
            >
              Next
            </button>
          </div>
        </div>
      }

      <!-- Single Product Add/Edit Modal -->
      @if (formModalOpen()) {
        <div
          role="dialog"
          aria-modal="true"
          class="fixed inset-0 z-50 flex items-center justify-center bg-app/80 p-4 backdrop-blur-sm"
        >
          <form
            [formGroup]="productForm"
            (ngSubmit)="onSaveProduct()"
            class="rl-card w-full max-w-lg space-y-4 shadow-modal sm:p-7"
          >
            <h2 class="font-display text-headline-md text-primary">
              {{ editingProduct() ? 'Edit Product' : 'Add Product' }}
            </h2>

            <div class="grid gap-4 sm:grid-cols-2">
              <div>
                <label for="prodSku" class="rl-label">SKU *</label>
                <input
                  id="prodSku"
                  type="text"
                  formControlName="sku"
                  placeholder="e.g., PT-DRL-18V"
                  class="rl-input mt-1.5 font-mono"
                />
              </div>
              <div>
                <label for="prodType" class="rl-label">Product Type</label>
                <input
                  id="prodType"
                  type="text"
                  formControlName="productType"
                  placeholder="e.g., Power Tool"
                  class="rl-input mt-1.5"
                />
              </div>
            </div>

            <div>
              <label for="prodName" class="rl-label">Product Name *</label>
              <input
                id="prodName"
                type="text"
                formControlName="name"
                placeholder="e.g., 18V Brushless Cordless Drill"
                class="rl-input mt-1.5"
              />
            </div>

            <div>
              <label for="prodCategory" class="rl-label">Category</label>
              <input
                id="prodCategory"
                type="text"
                formControlName="category"
                placeholder="e.g., Drills & Drivers"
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
                [disabled]="saving()"
                class="rl-btn-primary"
              >
                {{ saving() ? 'Saving...' : editingProduct() ? 'Save Changes' : 'Create Product' }}
              </button>
            </div>
          </form>
        </div>
      }

      <!-- Bulk Excel Upload / Update Modal with Inline Row Error Preview -->
      @if (bulkModalOpen()) {
        <div
          role="dialog"
          aria-modal="true"
          class="fixed inset-0 z-50 flex items-center justify-center bg-app/80 p-4 backdrop-blur-sm"
        >
          <div class="rl-card flex max-h-[90vh] w-full max-w-3xl flex-col gap-4 shadow-modal sm:p-7">
            <div class="flex items-start justify-between gap-3">
              <div>
                <h2 class="font-display text-headline-md text-primary">
                  Bulk Upload / Update Products (Excel)
                </h2>
                <p class="mt-1 text-body-sm text-secondary">
                  Columns: <span class="font-mono">SKU</span>,
                  <span class="font-mono">Name</span>,
                  <span class="font-mono">Product Type</span>,
                  <span class="font-mono">Category</span>. Existing SKUs update in place;
                  new SKUs are created.
                </p>
              </div>
              <button
                type="button"
                (click)="closeBulkModal()"
                class="rl-btn-secondary px-3 py-1 text-label-sm"
              >
                Close
              </button>
            </div>

            <div class="rl-subpanel flex flex-wrap items-center justify-between gap-3">
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                (change)="onBulkFileSelected($event)"
                class="text-body-sm text-secondary file:mr-3 file:rounded-full file:border-0 file:bg-brand file:px-4 file:py-2 file:text-label-sm file:font-semibold file:text-brand-contrast hover:file:bg-brand-hover"
              />

              <div class="flex items-center gap-2">
                <button
                  type="button"
                  [disabled]="!selectedBulkFile() || bulkBusy()"
                  (click)="runBulkUpload(true)"
                  class="rl-btn-secondary px-4 text-label-sm"
                >
                  {{ bulkBusy() ? 'Validating...' : 'Preview & Validate' }}
                </button>
                <button
                  type="button"
                  [disabled]="!selectedBulkFile() || bulkBusy() || (bulkResult() !== null && !bulkSummary().canCommit)"
                  (click)="runBulkUpload(false)"
                  class="rl-btn-primary px-5 text-label-sm"
                >
                  {{ bulkBusy() ? 'Uploading...' : 'Upsert Valid Rows' }}
                </button>
              </div>
            </div>

            @if (bulkResult(); as res) {
              <div
                [class]="
                  bulkSummary().hasErrors
                    ? 'rounded-lg border border-status-warn bg-status-warn-bg p-3 text-body-sm font-semibold text-status-warn-fg'
                    : 'rounded-lg border border-status-ok bg-status-ok-bg p-3 text-body-sm font-semibold text-status-ok-fg'
                "
              >
                {{ bulkSummary().headline }}
              </div>

              <div class="overflow-y-auto rounded-lg border border-border">
                <table class="min-w-full divide-y divide-border text-left">
                  <thead class="sticky top-0 bg-elevated">
                    <tr>
                      <th class="rl-th">Row</th>
                      <th class="rl-th">SKU</th>
                      <th class="rl-th">Name</th>
                      <th class="rl-th">Validation</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-border">
                    @for (row of res.rows; track row.rowNumber) {
                      <tr
                        [class]="
                          row.isValid
                            ? 'bg-surface'
                            : 'bg-status-danger-bg/50'
                        "
                      >
                        <td class="rl-td font-mono text-mono-sm text-muted">
                          #{{ row.rowNumber }}
                        </td>
                        <td class="rl-td font-mono text-mono-sm text-primary">
                          {{ row.sku || '—' }}
                        </td>
                        <td class="rl-td text-body-sm text-primary">
                          {{ row.name || '—' }}
                        </td>
                        <td class="rl-td">
                          @if (row.isValid) {
                            <span class="rl-badge-ok">Valid</span>
                          } @else {
                            <div class="space-y-1">
                              @for (err of row.errors; track err) {
                                <p class="text-body-sm font-semibold text-status-danger-fg">
                                  • {{ err }}
                                </p>
                              }
                            </div>
                          }
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
          </div>
        </div>
      }
    </section>
  `,
})
export class AdminProductsComponent implements OnInit {
  readonly authService = inject(AuthService);
  private readonly masterDataApi = inject(MasterDataApiService);

  readonly products = signal<ProductRecord[]>([]);
  readonly totalCount = signal<number>(0);
  readonly page = signal<number>(1);
  readonly limit = 25;
  readonly searchQuery = signal<string>('');
  readonly loading = signal<boolean>(false);
  readonly saving = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly successMessage = signal<string | null>(null);

  readonly formModalOpen = signal<boolean>(false);
  readonly editingProduct = signal<ProductRecord | null>(null);
  readonly productForm = createProductForm();

  readonly bulkModalOpen = signal<boolean>(false);
  readonly selectedBulkFile = signal<File | null>(null);
  readonly bulkBusy = signal<boolean>(false);
  readonly bulkResult = signal<BulkProductUpsertResponse | null>(null);

  readonly totalPages = computed<number>(() =>
    Math.max(1, Math.ceil(this.totalCount() / this.limit)),
  );
  readonly bulkSummary = computed<BulkPreviewSummary>(() =>
    summarizeBulkPreview(this.bulkResult()),
  );

  constructor() {
    effect(() => {
      const overrideId = this.authService.selectedBrandOverrideId();
      if (this.authService.isSuperAdmin() && overrideId) {
        this.page.set(1);
        void this.loadProducts();
      }
    });
  }

  ngOnInit(): void {
    void this.loadProducts();
  }

  onSearchChange(value: string): void {
    this.searchQuery.set(value);
    this.page.set(1);
    void this.loadProducts();
  }

  goToPage(nextPage: number): void {
    this.page.set(nextPage);
    void this.loadProducts();
  }

  async loadProducts(): Promise<void> {
    if (this.authService.isSuperAdmin() && !this.authService.selectedBrandOverrideId()) {
      this.products.set([]);
      this.totalCount.set(0);
      return;
    }

    this.loading.set(true);
    this.errorMessage.set(null);
    try {
      const res = await firstValueFrom(
        this.masterDataApi.listProducts(this.searchQuery(), this.page(), this.limit),
      );
      this.products.set(res.items);
      this.totalCount.set(res.total);
    } catch (err) {
      this.errorMessage.set(this.extractMessage(err, 'Failed to load products'));
    } finally {
      this.loading.set(false);
    }
  }

  openFormModal(product: ProductRecord | null): void {
    this.editingProduct.set(product);
    this.productForm.reset({
      sku: product?.sku ?? '',
      name: product?.name ?? '',
      productType: product?.productType ?? '',
      category: product?.category ?? '',
    });
    this.formModalOpen.set(true);
  }

  closeFormModal(): void {
    this.formModalOpen.set(false);
    this.editingProduct.set(null);
  }

  async onSaveProduct(): Promise<void> {
    this.productForm.markAllAsTouched();
    if (this.productForm.invalid) {
      return;
    }

    this.saving.set(true);
    this.errorMessage.set(null);
    this.successMessage.set(null);
    const raw = this.productForm.getRawValue();
    const editing = this.editingProduct();

    try {
      if (editing) {
        await firstValueFrom(
          this.masterDataApi.updateProduct(editing.id, {
            sku: raw.sku.trim(),
            name: raw.name.trim(),
            productType: raw.productType.trim() || undefined,
            category: raw.category.trim() || undefined,
          }),
        );
        this.successMessage.set(`Updated product "${raw.sku.trim()}".`);
      } else {
        await firstValueFrom(
          this.masterDataApi.createProduct({
            sku: raw.sku.trim(),
            name: raw.name.trim(),
            productType: raw.productType.trim() || undefined,
            category: raw.category.trim() || undefined,
          }),
        );
        this.successMessage.set(`Created product "${raw.sku.trim()}".`);
      }
      this.closeFormModal();
      await this.loadProducts();
    } catch (err) {
      this.errorMessage.set(this.extractMessage(err, 'Failed to save product'));
    } finally {
      this.saving.set(false);
    }
  }

  async onDeleteProduct(product: ProductRecord): Promise<void> {
    this.errorMessage.set(null);
    try {
      await firstValueFrom(this.masterDataApi.deleteProduct(product.id));
      this.successMessage.set(`Deleted SKU "${product.sku}".`);
      await this.loadProducts();
    } catch (err) {
      this.errorMessage.set(this.extractMessage(err, 'Failed to delete product'));
    }
  }

  async onDownloadTemplate(): Promise<void> {
    this.errorMessage.set(null);
    try {
      const blob = await firstValueFrom(this.masterDataApi.downloadProductTemplate());
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'revlog-products-template.xlsx';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      this.errorMessage.set(this.extractMessage(err, 'Unable to download template'));
    }
  }

  openBulkModal(): void {
    this.selectedBulkFile.set(null);
    this.bulkResult.set(null);
    this.bulkModalOpen.set(true);
  }

  closeBulkModal(): void {
    this.bulkModalOpen.set(false);
  }

  onBulkFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    this.selectedBulkFile.set(file);
    this.bulkResult.set(null);
    if (file) {
      void this.runBulkUpload(true);
    }
  }

  async runBulkUpload(dryRun: boolean): Promise<void> {
    const file = this.selectedBulkFile();
    if (!file) {
      return;
    }

    this.bulkBusy.set(true);
    this.errorMessage.set(null);
    try {
      const res = await firstValueFrom(
        this.masterDataApi.bulkUploadProducts(file, dryRun),
      );
      this.bulkResult.set(res);
      if (!dryRun && res.upsertedCount > 0) {
        this.successMessage.set(
          `Bulk upsert complete: ${res.upsertedCount} SKU(s) saved.`,
        );
        await this.loadProducts();
      }
    } catch (err) {
      this.errorMessage.set(this.extractMessage(err, 'Bulk Excel upload failed'));
    } finally {
      this.bulkBusy.set(false);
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
