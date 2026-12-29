import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type {
  BrandBusinessUserRecord,
  BulkProductUpsertResponse,
  CustomMetadataRecord,
  MetadataGroupSettingDto,
} from '@revlog/shared-types';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it } from 'vitest';
import { AuthService } from '../../core/services/auth.service';
import { BrandUsersApiService } from '../../core/services/brand-users-api.service';
import {
  filterReasonsByReturnType,
  resolveGroupAlias,
} from './metadata/admin-metadata.component';
import {
  createProductForm,
  summarizeBulkPreview,
} from './products/admin-products.component';
import {
  createTransporterForm,
  toggleRegionSelection,
} from './transporters/admin-transporters.component';
import {
  BrandUsersQueueComponent,
  buildPersistedRolesWithLockedGeneral,
} from './users/brand-users-queue.component';

describe('Step 3 & Step 3A — Metadata Cascades, Group Aliases, Bulk Preview & Locked GENERAL Role', () => {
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
      filterReasonsByReturnType(metadataItems, typeWarrantyId).map((r) => r.metaValue),
    ).toEqual(['Defective Motor']);
    expect(
      filterReasonsByReturnType(metadataItems, typeCommercialId).map((r) => r.metaValue),
    ).toEqual(['Slow Moving Stock']);
  });

  it('renders locked GENERAL (Default — Read-Only Tracker) chip in /admin/users alongside 7 stage roles', async () => {
    expect(buildPersistedRolesWithLockedGeneral([])).toEqual(['GENERAL']);
    expect(buildPersistedRolesWithLockedGeneral(['INITIATOR', 'APPROVER'])).toEqual([
      'GENERAL',
      'INITIATOR',
      'APPROVER',
    ]);

    const mockUsers: BrandBusinessUserRecord[] = [
      {
        userId: 'u-1',
        membershipId: 'm-1',
        email: 'operator@brand.com',
        fullName: 'Anita Sharma',
        phone: '+91 98765 11111',
        membershipStatus: 'APPROVED',
        roles: ['GENERAL', 'INITIATOR'],
        joinedAt: '2026-01-03T00:00:00Z',
      },
    ];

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
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(BrandUsersQueueComponent);
    await fixture.componentInstance.loadUsers();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const lockedChip = el.querySelector('[data-testid="locked-general-role"]');
    expect(lockedChip).not.toBeNull();
    expect(lockedChip?.textContent).toContain('GENERAL (Default — Read-Only Tracker)');
    expect(lockedChip?.getAttribute('aria-disabled')).toBe('true');
  });

  it('summarizes bulk Excel dry-run preview including Product Group and validates UUID-linked Product form', () => {
    const preview: BulkProductUpsertResponse = {
      dryRun: true,
      totalRows: 2,
      validCount: 1,
      upsertedCount: 0,
      errorCount: 1,
      rows: [
        {
          rowNumber: 2,
          sku: 'PT-001',
          name: '18V Drill',
          productTypeLabel: 'Power Tool',
          productGroupLabel: 'Cordless 18V',
          productCategoryLabel: 'Drills',
          isValid: true,
          errors: [],
        },
        {
          rowNumber: 3,
          sku: 'PT-002',
          name: 'Unknown Group Tool',
          productTypeLabel: 'Power Tool',
          productGroupLabel: 'InvalidGroup',
          productCategoryLabel: 'Drills',
          isValid: false,
          errors: [
            'Product Group "InvalidGroup" does not match any active brand Product Group metadata',
          ],
        },
      ],
      errors: [
        {
          rowNumber: 3,
          sku: 'PT-002',
          name: 'Unknown Group Tool',
          errors: [
            'Product Group "InvalidGroup" does not match any active brand Product Group metadata',
          ],
        },
      ],
    };

    const summary = summarizeBulkPreview(preview);
    expect(summary.canCommit).toBe(true);
    expect(summary.hasErrors).toBe(true);
    expect(summary.headline).toContain('1 of 2 rows ready to upsert');

    const form = createProductForm();
    expect('unitPrice' in form.controls).toBe(false);
    form.patchValue({
      sku: 'PT-DRL-18V',
      name: '18V Cordless Drill',
      productTypeId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      productGroupId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      productCategoryId: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
    });
    expect(form.valid).toBe(true);
  });

  it('toggles multi-select region UUID chips cleanly and validates Transporter form', () => {
    const regA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const regB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

    const added = toggleRegionSelection([regA], regB);
    expect(added).toEqual([regA, regB]);
    expect(toggleRegionSelection(added, regA)).toEqual([regB]);

    const form = createTransporterForm();
    form.patchValue({
      name: 'Blue Dart Express',
      email: 'ops@bluedart.example.com',
      phone: '+91 80000 12345',
    });
    expect(form.valid).toBe(true);
  });
});
