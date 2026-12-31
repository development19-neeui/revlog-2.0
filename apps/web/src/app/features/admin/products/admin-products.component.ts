import { DecimalPipe } from '@angular/common';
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
import { RouterLink } from '@angular/router';
import type {
  BulkImportResultDto,
  CustomMetadataRecord,
  MasterStatusFilter,
  MetadataGroupSettingDto,
  MetadataKey,
  ProductRecord,
} from '@revlog/shared-types';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { MasterDataApiService } from '../../../core/services/master-data-api.service';
import { BulkImportModalComponent } from '../../../shared/components/bulk-import-modal/bulk-import-modal.component';
import { FilterDrawerComponent } from '../../../shared/components/filter-drawer/filter-drawer.component';
import { SkeletonComponent } from '../../../shared/components/skeleton/skeleton.component';
import { resolveGroupAlias } from '../metadata/admin-metadata.component';

export interface ProductFormModel {
  code: FormControl<string>;
  name: FormControl<string>;
  description: FormControl<string>;
  price: FormControl<number>;
  status: FormControl<boolean>;
  productTypeId: FormControl<string>;
  productGroupId: FormControl<string>;
  productCategoryId: FormControl<string>;
}

export interface ProductFilterCriteria {
  productTypeId: string;
  productGroupId: string;
  productCategoryId: string;
  minPrice: string;
  maxPrice: string;
  status: MasterStatusFilter;
}

export function createEmptyProductFilters(): ProductFilterCriteria {
  return {
    productTypeId: '',
    productGroupId: '',
    productCategoryId: '',
    minPrice: '',
    maxPrice: '',
    status: 'ALL',
  };
}

export function countActiveProductFilters(
  filters: ProductFilterCriteria,
): number {
  let count = 0;
  if (filters.productTypeId) count += 1;
  if (filters.productGroupId) count += 1;
  if (filters.productCategoryId) count += 1;
  if (String(filters.minPrice ?? '').trim() !== '') count += 1;
  if (String(filters.maxPrice ?? '').trim() !== '') count += 1;
  if (filters.status !== 'ALL') count += 1;
  return count;
}

export function createProductForm(): FormGroup<ProductFormModel> {
  return new FormGroup<ProductFormModel>({
    code: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(64)],
    }),
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(200)],
    }),
    description: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(1000)],
    }),
    price: new FormControl(0, {
      nonNullable: true,
      validators: [Validators.required, Validators.min(0)],
    }),
    status: new FormControl(true, { nonNullable: true }),
    productTypeId: new FormControl('', { nonNullable: true }),
    productGroupId: new FormControl('', { nonNullable: true }),
    productCategoryId: new FormControl('', { nonNullable: true }),
  });
}

@Component({
  selector: 'app-admin-products',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    FormsModule,
    DecimalPipe,
    RouterLink,
    BulkImportModalComponent,
    FilterDrawerComponent,
    SkeletonComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="space-y-6">
      <div>
        <h1 class="font-display text-headline-lg text-primary">Products Catalog</h1>
        <p class="mt-1 text-body-md text-secondary">
          Manage brand Product Codes, reference Prices, Active/Inactive status, and
          UUID-linked Metadata, or perform atomic all-or-nothing Excel Bulk Uploads &
          Dump updates.
        </p>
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

      <!-- Products Directory Card with Uniform List-Header Toolbar & Primary CTA -->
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
                aria-label="Search products by code, name, or description"
                [ngModel]="searchQuery()"
                (ngModelChange)="onSearchChange($event)"
                placeholder="Search code, name, or description..."
                class="min-h-touch w-full rounded-full border border-border bg-elevated pl-10 pr-4 text-body-md text-primary placeholder:text-muted focus:border-accent focus:bg-surface focus:outline-none"
              />
            </div>

            <button
              type="button"
              data-testid="open-products-filter-btn"
              (click)="openFilterDrawer()"
              class="rl-btn-secondary px-3.5 text-label-sm"
            >
              <span class="material-symbols-outlined text-[18px] text-accent" aria-hidden="true">
                tune
              </span>
              <span>Filter</span>
              @if (activeFilterCount() > 0) {
                <span
                  data-testid="products-filter-badge"
                  class="rl-badge-info font-mono text-mono-sm"
                >
                  {{ activeFilterCount() }}
                </span>
              }
            </button>

            <span class="rl-badge-neutral font-mono text-mono-sm">
              {{ totalCount() }} Product(s)
            </span>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              (click)="onDownloadFile('template')"
              class="rl-btn-secondary px-3.5 text-label-sm"
            >
              <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                download
              </span>
              <span>Template</span>
            </button>

            <button
              type="button"
              (click)="onDownloadFile('dump')"
              class="rl-btn-secondary px-3.5 text-label-sm"
            >
              <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                table_view
              </span>
              <span>Bulk Dump</span>
            </button>

            @if (!authService.isReadOnlyBrandView()) {
              <button
                type="button"
                (click)="bulkModalOpen.set(true)"
                class="rl-btn-secondary px-3.5 text-label-sm"
              >
                <span class="material-symbols-outlined text-[18px] text-accent" aria-hidden="true">
                  upload_file
                </span>
                <span>Bulk Upload</span>
              </button>

              <button
                type="button"
                (click)="openFormModal(null)"
                class="rl-btn-primary text-label-sm"
              >
                <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                  add
                </span>
                <span>Add Product</span>
              </button>
            }
          </div>
        </div>

        <div class="rl-table-wrap rounded-t-none border-0 shadow-none">
          @if (loading()) {
            <app-skeleton
              variant="table"
              [rows]="6"
              [columns]="authService.isReadOnlyBrandView() ? 7 : 8"
            />
          } @else {
            <table class="min-w-full divide-y divide-border">
              <thead class="bg-elevated">
                <tr>
                  <th class="rl-th">Code</th>
                  <th class="rl-th">Product & Description</th>
                  <th class="rl-th">{{ groupLabel('PRODUCT_TYPE') }}</th>
                  <th class="rl-th">{{ groupLabel('PRODUCT_GROUP') }}</th>
                  <th class="rl-th">{{ groupLabel('PRODUCT_CATEGORY') }}</th>
                  <th class="rl-th text-right">Price</th>
                  <th class="rl-th">Status</th>
                  @if (!authService.isReadOnlyBrandView()) {
                    <th class="rl-th text-right">Actions</th>
                  }
                </tr>
              </thead>
              <tbody class="divide-y divide-border">
                @for (product of products(); track product.id) {
                  <tr class="transition-colors duration-state hover:bg-elevated/60">
                    <td class="rl-td font-mono text-mono-md text-primary">
                      {{ product.code }}
                    </td>
                    <td class="rl-td">
                      <p class="font-display text-title-md text-primary">
                        {{ product.name }}
                      </p>
                      @if (product.description) {
                        <p class="mt-0.5 max-w-xs text-body-sm text-secondary">
                          {{ product.description }}
                        </p>
                      }
                    </td>
                    <td class="rl-td text-body-sm text-secondary">
                      {{ product.productTypeLabel ?? '—' }}
                    </td>
                    <td class="rl-td text-body-sm text-secondary">
                      {{ product.productGroupLabel ?? '—' }}
                    </td>
                    <td class="rl-td">
                      @if (product.productCategoryLabel) {
                        <span class="rl-badge-neutral">
                          {{ product.productCategoryLabel }}
                        </span>
                      } @else {
                        <span class="text-muted">—</span>
                      }
                    </td>
                    <td class="rl-td text-right font-mono text-mono-md tabular-nums text-primary">
                      {{ product.price | number: '1.2-2' }}
                    </td>
                    <td class="rl-td">
                      <button
                        type="button"
                        [disabled]="authService.isReadOnlyBrandView()"
                        (click)="onToggleStatus(product)"
                        [class]="product.status ? 'rl-badge-ok' : 'rl-badge-neutral'"
                        title="Click to toggle Active / Inactive status"
                      >
                        <span
                          [class]="
                            product.status
                              ? 'h-1.5 w-1.5 rounded-full bg-status-ok'
                              : 'h-1.5 w-1.5 rounded-full bg-muted'
                          "
                        ></span>
                        <span>{{ product.status ? 'Active' : 'Inactive' }}</span>
                      </button>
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
                      [attr.colspan]="authService.isReadOnlyBrandView() ? 7 : 8"
                      class="px-4 py-12 text-center text-body-md text-muted"
                    >
                      No products found. Add a product or upload an Excel sheet.
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          }
        </div>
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

      <!-- Products Right-Side Slide-Over Filter Drawer -->
      <app-filter-drawer
        [open]="filterDrawerOpen()"
        title="Filter Products"
        subtitle="Filter catalog items by metadata dimensions, price range, and status."
        [activeCount]="activeFilterCount()"
        (closed)="filterDrawerOpen.set(false)"
        (applied)="applyFilters()"
        (cleared)="clearFilters()"
      >
        <div>
          <label for="prodFltType" class="rl-label">
            {{ groupLabel('PRODUCT_TYPE') }}
          </label>
          @if (loadingMetadata()) {
            <div class="mt-1.5"><app-skeleton variant="select" /></div>
          } @else {
            <select
              id="prodFltType"
              [ngModel]="draftFilters().productTypeId"
              (ngModelChange)="patchDraftFilter('productTypeId', $event)"
              class="rl-input mt-1.5"
            >
              <option value="">All {{ groupLabel('PRODUCT_TYPE') }}</option>
              @for (opt of productTypes(); track opt.id) {
                <option [value]="opt.id">{{ opt.metaValue }}</option>
              }
            </select>
          }
        </div>

        <div>
          <label for="prodFltGroup" class="rl-label">
            {{ groupLabel('PRODUCT_GROUP') }}
          </label>
          @if (loadingMetadata()) {
            <div class="mt-1.5"><app-skeleton variant="select" /></div>
          } @else {
            <select
              id="prodFltGroup"
              [ngModel]="draftFilters().productGroupId"
              (ngModelChange)="patchDraftFilter('productGroupId', $event)"
              class="rl-input mt-1.5"
            >
              <option value="">All {{ groupLabel('PRODUCT_GROUP') }}</option>
              @for (opt of productGroups(); track opt.id) {
                <option [value]="opt.id">{{ opt.metaValue }}</option>
              }
            </select>
          }
        </div>

        <div>
          <label for="prodFltCategory" class="rl-label">
            {{ groupLabel('PRODUCT_CATEGORY') }}
          </label>
          @if (loadingMetadata()) {
            <div class="mt-1.5"><app-skeleton variant="select" /></div>
          } @else {
            <select
              id="prodFltCategory"
              [ngModel]="draftFilters().productCategoryId"
              (ngModelChange)="patchDraftFilter('productCategoryId', $event)"
              class="rl-input mt-1.5"
            >
              <option value="">All {{ groupLabel('PRODUCT_CATEGORY') }}</option>
              @for (opt of productCategories(); track opt.id) {
                <option [value]="opt.id">{{ opt.metaValue }}</option>
              }
            </select>
          }
        </div>

        <div class="grid gap-3 sm:grid-cols-2">
          <div>
            <label for="prodFltMinPrice" class="rl-label">Min Price</label>
            <input
              id="prodFltMinPrice"
              type="number"
              min="0"
              step="0.01"
              [ngModel]="draftFilters().minPrice"
              (ngModelChange)="patchDraftFilter('minPrice', $event)"
              placeholder="0.00"
              class="rl-input mt-1.5 font-mono"
            />
          </div>

          <div>
            <label for="prodFltMaxPrice" class="rl-label">Max Price</label>
            <input
              id="prodFltMaxPrice"
              type="number"
              min="0"
              step="0.01"
              [ngModel]="draftFilters().maxPrice"
              (ngModelChange)="patchDraftFilter('maxPrice', $event)"
              placeholder="Any"
              class="rl-input mt-1.5 font-mono"
            />
          </div>
        </div>

        <div>
          <label for="prodFltStatus" class="rl-label">Status</label>
          <select
            id="prodFltStatus"
            [ngModel]="draftFilters().status"
            (ngModelChange)="patchDraftFilter('status', $event)"
            class="rl-input mt-1.5"
          >
            <option value="ALL">All Statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
          </select>
        </div>
      </app-filter-drawer>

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
            class="rl-card max-h-[90vh] w-full max-w-2xl space-y-4 overflow-y-auto shadow-modal sm:p-7"
          >
            <div class="flex items-center justify-between gap-2">
              <h2 class="font-display text-headline-md text-primary">
                {{ editingProduct() ? 'Edit Product' : 'Add Product' }}
              </h2>
              <a
                routerLink="/admin/metadata"
                class="text-label-sm font-semibold text-accent underline"
              >
                Manage Metadata Options
              </a>
            </div>

            <div class="grid gap-4 sm:grid-cols-2">
              <div>
                <label for="prodCode" class="rl-label">Product Code *</label>
                <input
                  id="prodCode"
                  type="text"
                  formControlName="code"
                  placeholder="e.g., PT-DRL-18V"
                  class="rl-input mt-1.5 font-mono"
                />
              </div>
              <div>
                <label for="prodName" class="rl-label">Product Name *</label>
                <input
                  id="prodName"
                  type="text"
                  formControlName="name"
                  placeholder="e.g., 18V Brushless Drill"
                  class="rl-input mt-1.5"
                />
              </div>
            </div>

            <div class="grid gap-4 sm:grid-cols-2">
              <div>
                <label for="prodPrice" class="rl-label">Reference Price (≥ 0) *</label>
                <input
                  id="prodPrice"
                  type="number"
                  min="0"
                  step="0.01"
                  formControlName="price"
                  placeholder="0.00"
                  class="rl-input mt-1.5 font-mono"
                />
              </div>

              <div>
                <label for="prodStatus" class="rl-label">Status</label>
                <select
                  id="prodStatus"
                  formControlName="status"
                  class="rl-input mt-1.5"
                >
                  <option [ngValue]="true">Active (Selectable on New Returns)</option>
                  <option [ngValue]="false">Inactive</option>
                </select>
              </div>
            </div>

            <div>
              <label for="prodDesc" class="rl-label">Description</label>
              <textarea
                id="prodDesc"
                rows="2"
                formControlName="description"
                placeholder="Optional product specification or model notes"
                class="rl-input mt-1.5"
              ></textarea>
            </div>

            <div>
              <label for="metaOptionFilter" class="block text-label-sm text-muted">
                Quick-filter metadata dropdown options
              </label>
              <input
                id="metaOptionFilter"
                type="search"
                [ngModel]="metaSearchFilter()"
                [ngModelOptions]="{ standalone: true }"
                (ngModelChange)="metaSearchFilter.set($event)"
                placeholder="Type to filter Type / Group / Category options..."
                class="rl-input mt-1 py-2 text-body-sm"
              />
            </div>

            <div class="grid gap-4 sm:grid-cols-3">
              <div>
                <label for="prodTypeId" class="rl-label">
                  {{ groupLabel('PRODUCT_TYPE') }}
                </label>
                @if (loadingMetadata()) {
                  <div class="mt-1.5"><app-skeleton variant="select" /></div>
                } @else {
                  <select
                    id="prodTypeId"
                    formControlName="productTypeId"
                    class="rl-input mt-1.5"
                  >
                    <option value="">-- None --</option>
                    @for (opt of filteredTypes(); track opt.id) {
                      <option [value]="opt.id">{{ opt.metaValue }}</option>
                    }
                  </select>
                }
              </div>

              <div>
                <label for="prodGroupId" class="rl-label">
                  {{ groupLabel('PRODUCT_GROUP') }}
                </label>
                @if (loadingMetadata()) {
                  <div class="mt-1.5"><app-skeleton variant="select" /></div>
                } @else {
                  <select
                    id="prodGroupId"
                    formControlName="productGroupId"
                    class="rl-input mt-1.5"
                  >
                    <option value="">-- None --</option>
                    @for (opt of filteredGroups(); track opt.id) {
                      <option [value]="opt.id">{{ opt.metaValue }}</option>
                    }
                  </select>
                }
              </div>

              <div>
                <label for="prodCatId" class="rl-label">
                  {{ groupLabel('PRODUCT_CATEGORY') }}
                </label>
                @if (loadingMetadata()) {
                  <div class="mt-1.5"><app-skeleton variant="select" /></div>
                } @else {
                  <select
                    id="prodCatId"
                    formControlName="productCategoryId"
                    class="rl-input mt-1.5"
                  >
                    <option value="">-- None --</option>
                    @for (opt of filteredCategories(); track opt.id) {
                      <option [value]="opt.id">{{ opt.metaValue }}</option>
                    }
                  </select>
                }
              </div>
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
                {{
                  saving()
                    ? 'Saving...'
                    : editingProduct()
                      ? 'Save Changes'
                      : 'Create Product'
                }}
              </button>
            </div>
          </form>
        </div>
      }

      @if (bulkModalOpen()) {
        <app-bulk-import-modal
          module="products"
          title="Bulk Upload / Update Products (Atomic)"
          subtitle="Upload a Template or exported Bulk Dump (.xlsx). Rows with an ID update that exact product (even if Code changed); rows without ID match by Code. Any invalid row rejects the entire file with 0 changes."
          (closed)="bulkModalOpen.set(false)"
          (imported)="onBulkImported($event)"
        />
      }
    </section>
  `,
})
export class AdminProductsComponent implements OnInit {
  readonly authService = inject(AuthService);
  private readonly masterDataApi = inject(MasterDataApiService);

  readonly products = signal<ProductRecord[]>([]);
  readonly groupSettings = signal<MetadataGroupSettingDto[]>([]);
  readonly productTypes = signal<CustomMetadataRecord[]>([]);
  readonly productGroups = signal<CustomMetadataRecord[]>([]);
  readonly productCategories = signal<CustomMetadataRecord[]>([]);
  readonly metaSearchFilter = signal<string>('');

  readonly totalCount = signal<number>(0);
  readonly page = signal<number>(1);
  readonly limit = 25;
  readonly searchQuery = signal<string>('');
  readonly filterDrawerOpen = signal<boolean>(false);
  readonly appliedFilters = signal<ProductFilterCriteria>(
    createEmptyProductFilters(),
  );
  readonly draftFilters = signal<ProductFilterCriteria>(
    createEmptyProductFilters(),
  );

  readonly loading = signal<boolean>(false);
  readonly loadingMetadata = signal<boolean>(false);
  readonly saving = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly successMessage = signal<string | null>(null);
  private initialLoadStarted = false;

  readonly formModalOpen = signal<boolean>(false);
  readonly editingProduct = signal<ProductRecord | null>(null);
  readonly productForm = createProductForm();

  readonly bulkModalOpen = signal<boolean>(false);

  readonly activeFilterCount = computed<number>(() =>
    countActiveProductFilters(this.appliedFilters()),
  );

  readonly totalPages = computed<number>(() =>
    Math.max(1, Math.ceil(this.totalCount() / this.limit)),
  );

  readonly filteredTypes = computed<CustomMetadataRecord[]>(() =>
    this.filterOptions(
      this.productTypes(),
      this.productForm.controls.productTypeId.value,
    ),
  );
  readonly filteredGroups = computed<CustomMetadataRecord[]>(() =>
    this.filterOptions(
      this.productGroups(),
      this.productForm.controls.productGroupId.value,
    ),
  );
  readonly filteredCategories = computed<CustomMetadataRecord[]>(() =>
    this.filterOptions(
      this.productCategories(),
      this.productForm.controls.productCategoryId.value,
    ),
  );

  constructor() {
    effect(() => {
      const overrideId = this.authService.selectedBrandOverrideId();
      if (this.authService.isSuperAdmin() && overrideId) {
        this.page.set(1);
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

  onSearchChange(value: string): void {
    this.searchQuery.set(value);
    this.page.set(1);
    void this.loadProducts();
  }

  openFilterDrawer(): void {
    this.draftFilters.set({ ...this.appliedFilters() });
    this.filterDrawerOpen.set(true);
  }

  patchDraftFilter<K extends keyof ProductFilterCriteria>(
    key: K,
    value: ProductFilterCriteria[K],
  ): void {
    this.draftFilters.update((prev) => ({
      ...prev,
      [key]: value ?? '',
    }));
  }

  applyFilters(): void {
    this.appliedFilters.set({ ...this.draftFilters() });
    this.page.set(1);
    this.filterDrawerOpen.set(false);
    void this.loadProducts();
  }

  clearFilters(): void {
    const empty = createEmptyProductFilters();
    this.draftFilters.set(empty);
    this.appliedFilters.set(empty);
    this.page.set(1);
    this.filterDrawerOpen.set(false);
    void this.loadProducts();
  }

  goToPage(nextPage: number): void {
    this.page.set(nextPage);
    void this.loadProducts();
  }

  async loadAll(): Promise<void> {
    this.initialLoadStarted = true;
    if (this.authService.isSuperAdmin() && !this.authService.selectedBrandOverrideId()) {
      this.products.set([]);
      this.totalCount.set(0);
      return;
    }
    await Promise.all([this.loadMetadataOptions(), this.loadProducts()]);
  }

  async loadMetadataOptions(): Promise<void> {
    this.loadingMetadata.set(true);
    try {
      const [groups, allActive] = await Promise.all([
        firstValueFrom(this.masterDataApi.listGroupSettings()),
        firstValueFrom(this.masterDataApi.listMetadata(undefined, false)),
      ]);
      this.groupSettings.set(groups);
      this.productTypes.set(allActive.filter((m) => m.metaKey === 'PRODUCT_TYPE'));
      this.productGroups.set(allActive.filter((m) => m.metaKey === 'PRODUCT_GROUP'));
      this.productCategories.set(
        allActive.filter((m) => m.metaKey === 'PRODUCT_CATEGORY'),
      );
    } catch {
      // Non-blocking metadata load
    } finally {
      this.loadingMetadata.set(false);
    }
  }

  async loadProducts(): Promise<void> {
    this.initialLoadStarted = true;
    this.loading.set(true);
    this.errorMessage.set(null);

    const flt = this.appliedFilters();
    const minStr = String(flt.minPrice ?? '').trim();
    const maxStr = String(flt.maxPrice ?? '').trim();
    const minPrice = minStr !== '' ? Number(minStr) : undefined;
    const maxPrice = maxStr !== '' ? Number(maxStr) : undefined;

    try {
      const res = await firstValueFrom(
        this.masterDataApi.listProducts(
          this.searchQuery(),
          this.page(),
          this.limit,
          undefined,
          {
            productTypeId: flt.productTypeId || undefined,
            productGroupId: flt.productGroupId || undefined,
            productCategoryId: flt.productCategoryId || undefined,
            minPrice:
              minPrice !== undefined && Number.isFinite(minPrice)
                ? minPrice
                : undefined,
            maxPrice:
              maxPrice !== undefined && Number.isFinite(maxPrice)
                ? maxPrice
                : undefined,
            status: flt.status,
          },
        ),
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
    this.metaSearchFilter.set('');
    this.productForm.reset({
      code: product?.code ?? '',
      name: product?.name ?? '',
      description: product?.description ?? '',
      price: product?.price ?? 0,
      status: product?.status ?? true,
      productTypeId: product?.productTypeId ?? '',
      productGroupId: product?.productGroupId ?? '',
      productCategoryId: product?.productCategoryId ?? '',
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

    const payload = {
      code: raw.code.trim(),
      name: raw.name.trim(),
      description: raw.description.trim() || null,
      price: Number(raw.price),
      status: Boolean(raw.status),
      productTypeId: raw.productTypeId || null,
      productGroupId: raw.productGroupId || null,
      productCategoryId: raw.productCategoryId || null,
    };

    try {
      if (editing) {
        await firstValueFrom(this.masterDataApi.updateProduct(editing.id, payload));
        this.successMessage.set(`Updated product "${payload.code}".`);
      } else {
        await firstValueFrom(this.masterDataApi.createProduct(payload));
        this.successMessage.set(`Created product "${payload.code}".`);
      }
      this.closeFormModal();
      await this.loadProducts();
    } catch (err) {
      this.errorMessage.set(this.extractMessage(err, 'Failed to save product'));
    } finally {
      this.saving.set(false);
    }
  }

  async onToggleStatus(product: ProductRecord): Promise<void> {
    if (this.authService.isReadOnlyBrandView()) {
      return;
    }
    this.errorMessage.set(null);
    try {
      await firstValueFrom(
        this.masterDataApi.updateProduct(product.id, { status: !product.status }),
      );
      await this.loadProducts();
    } catch (err) {
      this.errorMessage.set(this.extractMessage(err, 'Failed to toggle status'));
    }
  }

  async onDeleteProduct(product: ProductRecord): Promise<void> {
    this.errorMessage.set(null);
    try {
      await firstValueFrom(this.masterDataApi.deleteProduct(product.id));
      this.successMessage.set(`Deleted product "${product.code}".`);
      await this.loadProducts();
    } catch (err) {
      this.errorMessage.set(this.extractMessage(err, 'Failed to delete product'));
    }
  }

  async onDownloadFile(kind: 'template' | 'dump'): Promise<void> {
    this.errorMessage.set(null);
    try {
      const blob = await firstValueFrom(
        kind === 'template'
          ? this.masterDataApi.downloadTemplate('products')
          : this.masterDataApi.downloadDump('products'),
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download =
        kind === 'template'
          ? 'revlog-products-template.xlsx'
          : 'revlog-products-dump.xlsx';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      this.errorMessage.set(this.extractMessage(err, 'Unable to download Excel file'));
    }
  }

  onBulkImported(res: BulkImportResultDto): void {
    this.successMessage.set(
      `Bulk products import complete: ${res.insertedCount} created, ${res.updatedCount} updated.`,
    );
    void this.loadProducts();
  }

  private filterOptions(
    items: readonly CustomMetadataRecord[],
    selectedId: string,
  ): CustomMetadataRecord[] {
    const q = this.metaSearchFilter().trim().toLowerCase();
    if (!q) {
      return [...items];
    }
    return items.filter(
      (item) =>
        item.id === selectedId || item.metaValue.toLowerCase().includes(q),
    );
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
