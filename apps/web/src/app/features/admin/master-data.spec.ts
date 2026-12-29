import type { BulkProductUpsertResponse } from '@revlog/shared-types';
import { describe, expect, it } from 'vitest';
import {
  createProductForm,
  summarizeBulkPreview,
} from './products/admin-products.component';
import {
  createTransporterForm,
  toggleRegionSelection,
} from './transporters/admin-transporters.component';

describe('Step 3 — Master Data Bulk Excel Preview & Multi-Region Selection', () => {
  it('summarizes bulk Excel dry-run preview with mixed valid and invalid rows', () => {
    const preview: BulkProductUpsertResponse = {
      dryRun: true,
      totalRows: 3,
      validCount: 2,
      upsertedCount: 0,
      errorCount: 1,
      rows: [
        {
          rowNumber: 2,
          sku: 'PT-001',
          name: '18V Drill',
          productType: 'Power Tool',
          category: 'Drills',
          isValid: true,
          errors: [],
        },
        {
          rowNumber: 3,
          sku: '',
          name: 'Missing SKU',
          productType: null,
          category: null,
          isValid: false,
          errors: ['SKU is required'],
        },
        {
          rowNumber: 4,
          sku: 'PT-002',
          name: 'Angle Grinder',
          productType: 'Power Tool',
          category: 'Grinders',
          isValid: true,
          errors: [],
        },
      ],
      errors: [
        { rowNumber: 3, sku: '', name: 'Missing SKU', errors: ['SKU is required'] },
      ],
    };

    const summary = summarizeBulkPreview(preview);
    expect(summary.canCommit).toBe(true);
    expect(summary.hasErrors).toBe(true);
    expect(summary.headline).toContain('2 of 3 rows ready to upsert');
    expect(summary.headline).toContain('1 with errors');
  });

  it('disables commit when zero rows are valid in bulk Excel preview', () => {
    const allInvalid: BulkProductUpsertResponse = {
      dryRun: true,
      totalRows: 1,
      validCount: 0,
      upsertedCount: 0,
      errorCount: 1,
      rows: [
        {
          rowNumber: 2,
          sku: '',
          name: '',
          productType: null,
          category: null,
          isValid: false,
          errors: ['SKU is required', 'Name is required'],
        },
      ],
      errors: [
        {
          rowNumber: 2,
          sku: '',
          name: '',
          errors: ['SKU is required', 'Name is required'],
        },
      ],
    };

    const summary = summarizeBulkPreview(allInvalid);
    expect(summary.canCommit).toBe(false);
    expect(summary.hasErrors).toBe(true);
  });

  it('validates pricing-free Product form (LP-08)', () => {
    const form = createProductForm();
    expect('unitPrice' in form.controls).toBe(false);
    expect(form.valid).toBe(false);

    form.patchValue({
      sku: 'PT-DRL-18V',
      name: '18V Cordless Drill',
      productType: 'Power Tool',
      category: 'Drills',
    });
    expect(form.valid).toBe(true);
  });

  it('toggles multi-select region chips cleanly without mutating previous array', () => {
    const initial: readonly string[] = ['North'];
    const added = toggleRegionSelection(initial, 'West 1');
    expect(added).toEqual(['North', 'West 1']);
    expect(initial).toEqual(['North']);

    const removed = toggleRegionSelection(added, 'North');
    expect(removed).toEqual(['West 1']);
  });

  it('validates Transporter Reactive Form email and carrier name', () => {
    const form = createTransporterForm();
    form.patchValue({ name: 'B', email: 'not-an-email' });
    expect(form.controls.name.invalid).toBe(true);
    expect(form.controls.email.invalid).toBe(true);

    form.patchValue({
      name: 'Blue Dart Express',
      email: 'ops@bluedart.example.com',
      phone: '+91 80000 12345',
    });
    expect(form.valid).toBe(true);
  });
});
