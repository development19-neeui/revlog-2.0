import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type {
  BrandBusinessUserRecord,
  BulkImportErrorDto,
  CustomMetadataRecord,
  MetadataGroupSettingDto,
} from '@revlog/shared-types';
import { of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../core/services/auth.service';
import { BrandUsersApiService } from '../../core/services/brand-users-api.service';
import { MasterDataApiService } from '../../core/services/master-data-api.service';
import { BulkImportModalComponent } from '../../shared/components/bulk-import-modal/bulk-import-modal.component';
import {
  filterReasonsByReturnType,
  resolveGroupAlias,
} from './metadata/admin-metadata.component';
import { createProductForm } from './products/admin-products.component';
import {
  createTransporterForm,
  toggleRegionSelection,
} from './transporters/admin-transporters.component';
import {
  BrandUsersQueueComponent,
  buildPersistedRolesWithLockedGeneral,
  canToggleCoBrandAdmin,
} from './users/brand-users-queue.component';

describe('Step 3, Step 3A & Step 3B — Metadata Cascades, Co-Brand Admin Owner Lock, Product Pricing/Status & Atomic Bulk Error Table', () => {
  beforeEach(() => {
    TestBed.resetTestingModule();
  });

  it('resolves customized Group Aliases and falls back to default group labels', () => {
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
  });

  it('cascades Return Type -> Return Reason cleanly when creating Return Sub-Reasons', () => {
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

  it('renders locked GENERAL role chip and locks Brand Owner row from Co-Brand Admin demotion while enabling delegation on regular users', async () => {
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
    await fixture.componentInstance.loadUsers();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;

    const lockedGeneralChips = el.querySelectorAll(
      '[data-testid="locked-general-role"]',
    );
    expect(lockedGeneralChips.length).toBe(2);
    expect(lockedGeneralChips[0]?.textContent).toContain(
      'GENERAL (Default — Read-Only Tracker)',
    );

    const ownerBadge = el.querySelector(
      '[data-testid="locked-brand-owner-badge"]',
    );
    expect(ownerBadge).not.toBeNull();
    expect(ownerBadge?.textContent).toContain('Brand Owner');

    const adminToggles = el.querySelectorAll<HTMLButtonElement>(
      '[data-testid="brand-admin-toggle"]',
    );
    expect(adminToggles.length).toBe(2);
    // First card is Brand Owner -> toggle button disabled
    expect(adminToggles[0]?.disabled).toBe(true);
    expect(adminToggles[0]?.textContent).toContain('Owner Locked');
    // Second card is regular Business User -> toggle button enabled
    expect(adminToggles[1]?.disabled).toBe(false);
    expect(adminToggles[1]?.textContent).toContain('Grant Brand Admin Access');

    // Clicking toggle immediately calls PATCH /admin/users/:id with `{ is_brand_admin: true }` and syncs UI
    await fixture.componentInstance.onToggleBrandAdmin(
      fixture.componentInstance.users()[1],
    );
    fixture.detectChanges();

    expect(updateUserSpy).toHaveBeenNthCalledWith(1, 'u-regular', {
      is_brand_admin: true,
    });
    expect(fixture.componentInstance.users()[1].isBrandAdmin).toBe(true);
    expect(el.querySelector('[data-testid="co-brand-admin-badge"]')).not.toBeNull();

    // If backend returns an error on subsequent toggle, optimistic UI reverts back to server state (`true`)
    await fixture.componentInstance.onToggleBrandAdmin(
      fixture.componentInstance.users()[1],
    );
    fixture.detectChanges();

    expect(updateUserSpy).toHaveBeenNthCalledWith(2, 'u-regular', {
      is_brand_admin: false,
    });
    expect(fixture.componentInstance.getDraftBrandAdmin(fixture.componentInstance.users()[1])).toBe(
      true,
    );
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

  it('toggles multi-select region UUID chips cleanly and validates Transporter form', () => {
    const regA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const regB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

    const added = toggleRegionSelection([regA], regB);
    expect(added).toEqual([regA, regB]);
    expect(toggleRegionSelection(added, regA)).toEqual([regB]);

    const form = createTransporterForm();
    form.patchValue({
      code: 'TRN-0001',
      name: 'Blue Dart Express',
      email: 'ops@bluedart.example.com',
      phone: '+91 80000 12345',
    });
    expect(form.valid).toBe(true);
  });
});
