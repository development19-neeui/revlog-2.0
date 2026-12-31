import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type {
  BrandBusinessUserRecord,
  BulkImportErrorDto,
  CustomMetadataRecord,
  MetadataGroupSettingDto,
  PaginatedResult,
  ProductRecord,
} from '@revlog/shared-types';
import { of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../core/services/auth.service';
import { BrandUsersApiService } from '../../core/services/brand-users-api.service';
import { MasterDataApiService } from '../../core/services/master-data-api.service';
import { BulkImportModalComponent } from '../../shared/components/bulk-import-modal/bulk-import-modal.component';
import { SkeletonComponent } from '../../shared/components/skeleton/skeleton.component';
import {
  AdminMetadataComponent,
  filterReasonsByReturnType,
  METADATA_SIDEBAR_SECTIONS,
  resolveGroupAlias,
} from './metadata/admin-metadata.component';
import {
  AdminProductsComponent,
  countActiveProductFilters,
  createEmptyProductFilters,
  createProductForm,
} from './products/admin-products.component';
import {
  createTransporterForm,
  toggleRegionSelection,
} from './transporters/admin-transporters.component';
import {
  BrandUsersQueueComponent,
  buildPersistedRolesWithLockedGeneral,
  canToggleCoBrandAdmin,
} from './users/brand-users-queue.component';

describe('Step 3, 3A, 3B & 4B — Metadata Sidebar, Shimmer Skeletons, Products Filter Drawer, Users Tabular Modal & Bulk Errors', () => {
  beforeEach(() => {
    TestBed.resetTestingModule();
  });

  it('renders <app-skeleton> cleanly across table, select, and form variants', () => {
    TestBed.configureTestingModule({
      imports: [SkeletonComponent],
    });

    // 1. Table variant
    const tableFixture = TestBed.createComponent(SkeletonComponent);
    tableFixture.componentRef.setInput('variant', 'table');
    tableFixture.componentRef.setInput('rows', 4);
    tableFixture.componentRef.setInput('columns', 6);
    tableFixture.detectChanges();

    const tableEl = tableFixture.nativeElement as HTMLElement;
    expect(tableEl.querySelector('[data-testid="skeleton-table"]')).not.toBeNull();
    expect(
      tableEl.querySelectorAll('[data-testid="skeleton-table-row"]').length,
    ).toBe(4);

    // 2. Select variant
    const selectFixture = TestBed.createComponent(SkeletonComponent);
    selectFixture.componentRef.setInput('variant', 'select');
    selectFixture.detectChanges();

    const selectEl = selectFixture.nativeElement as HTMLElement;
    expect(
      selectEl.querySelector('[data-testid="skeleton-select"]'),
    ).not.toBeNull();

    // 3. Form variant
    const formFixture = TestBed.createComponent(SkeletonComponent);
    formFixture.componentRef.setInput('variant', 'form');
    formFixture.componentRef.setInput('fields', 3);
    formFixture.detectChanges();

    const formEl = formFixture.nativeElement as HTMLElement;
    expect(formEl.querySelector('[data-testid="skeleton-form"]')).not.toBeNull();
    expect(
      formEl.querySelectorAll('[data-testid="skeleton-form-field"]').length,
    ).toBe(3);
  });

  it('resolves customized Group Aliases and cascades Return Type -> Return Reason cleanly', () => {
    const groups: MetadataGroupSettingDto[] = [
      {
        metaKey: 'REGION',
        defaultLabel: 'Regions',
        aliasLabel: 'Belts',
        isCustomized: true,
        updatedAt: '2026-01-03T10:00:00Z',
      },
      {
        metaKey: 'PRODUCT_GROUP',
        defaultLabel: 'Product Groups',
        aliasLabel: 'Tool Lines',
        isCustomized: true,
        updatedAt: '2026-01-03T10:00:00Z',
      },
    ];

    expect(resolveGroupAlias(groups, 'REGION')).toBe('Belts');
    expect(resolveGroupAlias(groups, 'PRODUCT_GROUP')).toBe('Tool Lines');
    expect(resolveGroupAlias(groups, 'RETURN_TYPE')).toBe('Return Types');

    const typeWarrantyId = '10000000-0000-4000-8000-000000000001';
    const typeCommercialId = '10000000-0000-4000-8000-000000000002';

    const metadataItems: CustomMetadataRecord[] = [
      {
        id: typeWarrantyId,
        brandId: 'b-1',
        metaKey: 'RETURN_TYPE',
        metaValue: 'Warranty Return',
        description: null,
        parentId: null,
        meta: {},
        isActive: true,
        createdAt: '2026-01-03T00:00:00Z',
        updatedAt: '2026-01-03T00:00:00Z',
      },
      {
        id: 'reason-motor',
        brandId: 'b-1',
        metaKey: 'RETURN_REASON',
        metaValue: 'Defective Motor',
        description: null,
        parentId: typeWarrantyId,
        meta: {},
        isActive: true,
        createdAt: '2026-01-03T00:00:00Z',
        updatedAt: '2026-01-03T00:00:00Z',
      },
      {
        id: 'reason-inactive',
        brandId: 'b-1',
        metaKey: 'RETURN_REASON',
        metaValue: 'Retired Reason',
        description: null,
        parentId: typeWarrantyId,
        meta: {},
        isActive: false,
        createdAt: '2026-01-03T00:00:00Z',
        updatedAt: '2026-01-03T00:00:00Z',
      },
      {
        id: 'reason-stock',
        brandId: 'b-1',
        metaKey: 'RETURN_REASON',
        metaValue: 'Slow Moving Stock',
        description: null,
        parentId: typeCommercialId,
        meta: {},
        isActive: true,
        createdAt: '2026-01-03T00:00:00Z',
        updatedAt: '2026-01-03T00:00:00Z',
      },
    ];

    expect(filterReasonsByReturnType(metadataItems, '')).toEqual([]);
    expect(
      filterReasonsByReturnType(metadataItems, typeWarrantyId).map(
        (r) => r.metaValue,
      ),
    ).toEqual(['Defective Motor']);
    expect(
      filterReasonsByReturnType(metadataItems, typeCommercialId).map(
        (r) => r.metaValue,
      ),
    ).toEqual(['Slow Moving Stock']);
  });

  it('switches Metadata groups via the grouped left vertical sidebar and opens the Add/Edit Metadata modal', async () => {
    expect(METADATA_SIDEBAR_SECTIONS.map((s) => s.title)).toEqual([
      'Organization',
      'Return Classification',
      'Product Catalog',
    ]);

    const items: CustomMetadataRecord[] = [
      {
        id: 'reg-north',
        brandId: 'b-1',
        metaKey: 'REGION',
        metaValue: 'North',
        description: 'Northern belt',
        parentId: null,
        meta: {},
        isActive: true,
        createdAt: '2026-01-04T00:00:00Z',
        updatedAt: '2026-01-04T00:00:00Z',
      },
      {
        id: 'slab-1',
        brandId: 'b-1',
        metaKey: 'RETURN_VALUE',
        metaValue: 'Up to 50K',
        description: 'Tier 1 value slab',
        parentId: null,
        meta: { min_value: 0, max_value: 50000 },
        isActive: true,
        createdAt: '2026-01-04T00:00:00Z',
        updatedAt: '2026-01-04T00:00:00Z',
      },
    ];

    TestBed.configureTestingModule({
      imports: [AdminMetadataComponent],
      providers: [
        {
          provide: AuthService,
          useValue: {
            isSuperAdmin: signal(false),
            selectedBrandOverrideId: signal(null),
            isReadOnlyBrandView: signal(false),
          },
        },
        {
          provide: MasterDataApiService,
          useValue: {
            listGroupSettings: () =>
              of([
                {
                  metaKey: 'REGION',
                  defaultLabel: 'Regions',
                  aliasLabel: 'Belts',
                  isCustomized: true,
                  updatedAt: '2026-01-04T00:00:00Z',
                },
              ]),
            listMetadata: () => of(items),
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(AdminMetadataComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="metadata-grouped-sidebar"]')).not.toBeNull();
    expect(
      el.querySelector('[data-testid="selected-metadata-group-title"]')?.textContent?.trim(),
    ).toBe('Belts');
    expect(el.textContent).toContain('North');

    // Switch via left sidebar button to RETURN_VALUE
    const returnValueNavBtn = el.querySelector<HTMLButtonElement>(
      '[data-testid="metadata-nav-RETURN_VALUE"]',
    )!;
    returnValueNavBtn.click();
    fixture.detectChanges();

    expect(
      el.querySelector('[data-testid="selected-metadata-group-title"]')?.textContent?.trim(),
    ).toBe('Return Value Slabs');
    expect(el.textContent).toContain('Up to 50K');

    // Click "+ Add Return Value Slabs" CTA in list header -> opens Add/Edit Metadata modal
    const addBtn = el.querySelector<HTMLButtonElement>(
      '[data-testid="open-add-metadata-btn"]',
    )!;
    addBtn.click();
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="metadata-form-modal"]')).not.toBeNull();
    expect(el.querySelector('#minValue')).not.toBeNull();
  });

  it('opens /admin/products Filter Drawer and applies type, group, category, price range, and status filters', async () => {
    expect(countActiveProductFilters(createEmptyProductFilters())).toBe(0);
    expect(
      countActiveProductFilters({
        productTypeId: 'type-1',
        productGroupId: 'grp-1',
        productCategoryId: 'cat-1',
        minPrice: '500',
        maxPrice: '5000',
        status: 'ACTIVE',
      }),
    ).toBe(6);

    const mockPage: PaginatedResult<ProductRecord> = {
      items: [],
      total: 0,
      page: 1,
      limit: 25,
    };
    const listProductsSpy = vi.fn().mockReturnValue(of(mockPage));

    TestBed.configureTestingModule({
      imports: [AdminProductsComponent],
      providers: [
        provideRouter([]),
        {
          provide: AuthService,
          useValue: {
            isSuperAdmin: signal(false),
            selectedBrandOverrideId: signal(null),
            isReadOnlyBrandView: signal(false),
          },
        },
        {
          provide: MasterDataApiService,
          useValue: {
            listGroupSettings: () => of([]),
            listMetadata: () => of([]),
            listProducts: listProductsSpy,
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(AdminProductsComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    fixture.componentInstance.openFilterDrawer();
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="filter-drawer"]')).not.toBeNull();

    fixture.componentInstance.patchDraftFilter('productTypeId', 'type-1');
    fixture.componentInstance.patchDraftFilter('productGroupId', 'group-1');
    fixture.componentInstance.patchDraftFilter('productCategoryId', 'cat-1');
    fixture.componentInstance.patchDraftFilter('minPrice', '1200');
    fixture.componentInstance.patchDraftFilter('maxPrice', '8500');
    fixture.componentInstance.patchDraftFilter('status', 'INACTIVE');

    fixture.componentInstance.applyFilters();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(
      el.querySelector('[data-testid="products-filter-badge"]')?.textContent?.trim(),
    ).toBe('6');
    expect(listProductsSpy).toHaveBeenLastCalledWith('', 1, 25, undefined, {
      productTypeId: 'type-1',
      productGroupId: 'group-1',
      productCategoryId: 'cat-1',
      minPrice: 1200,
      maxPrice: 8500,
      status: 'INACTIVE',
    });

    fixture.componentInstance.clearFilters();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="products-filter-badge"]')).toBeNull();
  });

  it('renders /admin/users tabular directory, pending alert strip, and Manage User modal with Brand Owner lock + locked GENERAL role', async () => {
    expect(buildPersistedRolesWithLockedGeneral([])).toEqual(['GENERAL']);
    expect(
      buildPersistedRolesWithLockedGeneral(['INITIATOR', 'APPROVER']),
    ).toEqual(['GENERAL', 'INITIATOR', 'APPROVER']);

    expect(canToggleCoBrandAdmin({ isBrandOwner: true }, false)).toBe(false);
    expect(canToggleCoBrandAdmin({ isBrandOwner: false }, true)).toBe(false);
    expect(canToggleCoBrandAdmin({ isBrandOwner: false }, false)).toBe(true);

    const mockUsers: BrandBusinessUserRecord[] = [
      {
        userId: 'u-owner',
        membershipId: 'm-owner',
        email: 'owner@brand.com',
        fullName: 'Dileep Bansa',
        phone: '+91 98765 00000',
        userType: 'BRAND_ADMIN',
        membershipStatus: 'APPROVED',
        roles: ['GENERAL'],
        isBrandAdmin: true,
        isBrandOwner: true,
        code: 'USR-0001',
        regionId: null,
        regionLabel: null,
        department: 'Leadership',
        function: 'Executive',
        designation: 'Brand Owner',
        joinedAt: '2026-01-01T00:00:00Z',
      },
      {
        userId: 'u-regular',
        membershipId: 'm-regular',
        email: 'operator@brand.com',
        fullName: 'Anita Sharma',
        phone: '+91 98765 11111',
        userType: 'BUSINESS_USER',
        membershipStatus: 'APPROVED',
        roles: ['GENERAL', 'INITIATOR'],
        isBrandAdmin: false,
        isBrandOwner: false,
        code: 'USR-0002',
        regionId: null,
        regionLabel: 'North',
        department: 'Operations',
        function: 'Logistics',
        designation: 'Executive',
        joinedAt: '2026-01-03T00:00:00Z',
      },
      {
        userId: 'u-pending',
        membershipId: 'm-pending',
        email: 'newuser@brand.com',
        fullName: 'Ravi Kumar',
        phone: '+91 98765 22222',
        userType: 'BUSINESS_USER',
        membershipStatus: 'PENDING',
        roles: ['GENERAL'],
        isBrandAdmin: false,
        isBrandOwner: false,
        code: null,
        regionId: null,
        regionLabel: null,
        department: 'Sales',
        function: null,
        designation: null,
        joinedAt: '2026-01-04T00:00:00Z',
      },
    ];

    const updateUserSpy = vi
      .fn()
      .mockReturnValueOnce(
        of({
          ...mockUsers[1],
          isBrandAdmin: true,
        }),
      )
      .mockReturnValueOnce(
        throwError(() => ({
          status: 403,
          error: {
            error: {
              message:
                'Update to user_brand_memberships affected 0 rows (blocked by RLS policy)',
            },
          },
        })),
      );

    TestBed.configureTestingModule({
      imports: [BrandUsersQueueComponent],
      providers: [
        {
          provide: AuthService,
          useValue: {
            isSuperAdmin: signal(false),
            selectedBrandOverrideId: signal(null),
            isReadOnlyBrandView: signal(false),
          },
        },
        {
          provide: BrandUsersApiService,
          useValue: {
            listUsers: () => of(mockUsers),
            updateUser: updateUserSpy,
          },
        },
        {
          provide: MasterDataApiService,
          useValue: {
            listGroupSettings: () => of([]),
            listMetadata: () => of([]),
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(BrandUsersQueueComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;

    // 1. Subtle pending alert strip shown when pendingCount > 0
    const pendingStrip = el.querySelector('[data-testid="pending-users-alert"]');
    expect(pendingStrip).not.toBeNull();
    expect(pendingStrip?.textContent).toContain(
      '1 pending business user request(s) awaiting approval',
    );

    // 2. Tabular row badges & Review/Edit action buttons
    expect(
      el.querySelector('[data-testid="locked-brand-owner-badge"]')?.textContent,
    ).toContain('Brand Owner');
    expect(
      el.querySelector('[data-testid="manage-user-btn-u-pending"]')?.textContent?.trim(),
    ).toBe('Review');
    expect(
      el.querySelector('[data-testid="manage-user-btn-u-owner"]')?.textContent?.trim(),
    ).toBe('Edit');

    // 3. Open Manage User modal on Brand Owner -> Brand Admin toggle locked & GENERAL role locked
    fixture.componentInstance.openManageModal(
      fixture.componentInstance.users()[0],
    );
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="manage-user-modal"]')).not.toBeNull();
    expect(
      el.querySelector('[data-testid="modal-brand-owner-badge"]')?.textContent,
    ).toContain('Brand Owner');

    const ownerAdminToggle = el.querySelector<HTMLButtonElement>(
      '[data-testid="brand-admin-toggle"]',
    )!;
    expect(ownerAdminToggle.disabled).toBe(true);
    expect(ownerAdminToggle.textContent).toContain('Owner Locked');

    const lockedGeneral = el.querySelector('[data-testid="locked-general-role"]');
    expect(lockedGeneral?.textContent).toContain(
      'GENERAL (Default — Read-Only Tracker)',
    );

    // 4. Open Manage User modal on regular user -> Co-Brand Admin toggle enabled & persists / reverts cleanly
    fixture.componentInstance.openManageModal(
      fixture.componentInstance.users()[1],
    );
    fixture.detectChanges();

    const regularAdminToggle = el.querySelector<HTMLButtonElement>(
      '[data-testid="brand-admin-toggle"]',
    )!;
    expect(regularAdminToggle.disabled).toBe(false);

    await fixture.componentInstance.onToggleBrandAdmin(
      fixture.componentInstance.users()[1],
    );
    fixture.detectChanges();

    expect(updateUserSpy).toHaveBeenNthCalledWith(1, 'u-regular', {
      is_brand_admin: true,
    });
    expect(fixture.componentInstance.users()[1].isBrandAdmin).toBe(true);
    expect(el.querySelector('[data-testid="co-brand-admin-badge"]')).not.toBeNull();

    // Error revert check
    await fixture.componentInstance.onToggleBrandAdmin(
      fixture.componentInstance.users()[1],
    );
    fixture.detectChanges();
    expect(
      fixture.componentInstance.getDraftBrandAdmin(
        fixture.componentInstance.users()[1],
      ),
    ).toBe(true);
    expect(fixture.componentInstance.errorMessage()).toContain('affected 0 rows');
  });

  it('validates Products Reactive Form controls for code, price >= 0, status toggle, and metadata UUIDs', () => {
    const form = createProductForm();
    expect(form.controls.price.value).toBe(0);
    expect(form.controls.status.value).toBe(true);
    expect(form.valid).toBe(false);

    form.patchValue({
      code: 'PT-DRL-18V',
      name: '18V Cordless Drill',
      description: 'Brushless hammer drill',
      price: -25,
      status: false,
      productTypeId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      productGroupId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      productCategoryId: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
    });

    expect(form.controls.price.hasError('min')).toBe(true);
    expect(form.valid).toBe(false);

    form.patchValue({ price: 4599.5, status: true });
    expect(form.valid).toBe(true);
  });

  it('displays row-by-row atomic validation errors in BulkImportModalComponent when whole file is rejected', async () => {
    const atomicErrors: BulkImportErrorDto[] = [
      {
        rowNumber: 3,
        column: 'Price',
        value: '-150',
        message: 'Price must be a valid number >= 0',
      },
      {
        rowNumber: 5,
        column: 'Regions',
        value: 'North, Atlantis',
        message: 'Invalid or inactive region(s): Atlantis',
      },
    ];

    TestBed.configureTestingModule({
      imports: [BulkImportModalComponent],
      providers: [
        {
          provide: MasterDataApiService,
          useValue: {
            bulkImport: () =>
              throwError(() => ({
                status: 400,
                error: {
                  success: false,
                  message: 'Bulk upload failed. Fix all errors and re-upload.',
                  errors: atomicErrors,
                },
              })),
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(BulkImportModalComponent);
    fixture.componentInstance.module = 'products';
    fixture.componentInstance.title = 'Bulk Upload / Update Products';
    fixture.componentInstance.subtitle = 'Atomic validation';
    fixture.componentInstance.selectedFile.set(
      new File(['dummy'], 'products.xlsx'),
    );

    await fixture.componentInstance.onRunUpload();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const errorTable = el.querySelector('[data-testid="bulk-error-table"]');
    expect(errorTable).not.toBeNull();
    expect(errorTable?.textContent).toContain('#3');
    expect(errorTable?.textContent).toContain('Price');
    expect(errorTable?.textContent).toContain('-150');
    expect(errorTable?.textContent).toContain('#5');
    expect(errorTable?.textContent).toContain('Atlantis');
  });

  it('toggles multi-select region UUID chips cleanly and validates Transporter form including status', () => {
    const regA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const regB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

    const added = toggleRegionSelection([regA], regB);
    expect(added).toEqual([regA, regB]);
    expect(toggleRegionSelection(added, regA)).toEqual([regB]);

    const form = createTransporterForm();
    expect(form.controls.status.value).toBe(true);
    form.patchValue({
      code: 'TRN-0001',
      name: 'Blue Dart Express',
      email: 'ops@bluedart.example.com',
      phone: '+91 80000 12345',
      status: false,
    });
    expect(form.valid).toBe(true);
    expect(form.controls.status.value).toBe(false);
  });
});
