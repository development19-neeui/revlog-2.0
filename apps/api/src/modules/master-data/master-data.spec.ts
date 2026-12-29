import { BadRequestException, ConflictException } from '@nestjs/common';
import type { SupabaseClient } from '@supabase/supabase-js';
import * as XLSX from 'xlsx';
import type { RequestSupabaseService } from '../../database/supabase-user-client.factory';
import { DealersService } from './dealers.service';
import { MetadataService } from './metadata.service';
import { PRODUCT_TEMPLATE_HEADERS, ProductsService } from './products.service';
import { TransportersService } from './transporters.service';

function makeWorkbookBuffer(rows: Array<Array<string | number>>): Buffer {
  const ws = XLSX.utils.aoa_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Products');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

describe('Step 3 — Master Data Services (Products Bulk, Dealers Auto-Code, Multi-Brand Transporters, Metadata)', () => {
  const brandA = '11111111-1111-4111-8111-111111111111';
  const brandB = '22222222-2222-4222-8222-222222222222';

  describe('ProductsService — Excel Template & Bulk Upsert (LP-08)', () => {
    it('generates an .xlsx template with strictly no pricing column (LP-08)', () => {
      const mockReq = { getClient: jest.fn() } as unknown as RequestSupabaseService;
      const service = new ProductsService(mockReq);

      const buffer = service.generateTemplateWorkbook();
      const wb = XLSX.read(buffer, { type: 'buffer' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<string[]>(ws, { header: 1 });

      expect(rows[0]).toEqual([...PRODUCT_TEMPLATE_HEADERS]);
      expect(rows[0].join(' ').toLowerCase()).not.toContain('price');
      expect(rows.length).toBeGreaterThanOrEqual(2);
    });

    it('validates row-level SKU/Name/duplicate errors and upserts only valid rows by (brand_id, sku)', async () => {
      const returnsMock = jest.fn().mockResolvedValue({
        data: [{ id: 'p-1' }, { id: 'p-2' }],
        error: null,
      });
      const selectMock = jest.fn().mockReturnValue({ returns: returnsMock });
      const upsertMock = jest.fn().mockReturnValue({ select: selectMock });
      const fromMock = jest.fn().mockReturnValue({ upsert: upsertMock });

      const mockReq = {
        getClient: () => ({ from: fromMock }) as unknown as SupabaseClient,
      } as unknown as RequestSupabaseService;

      const service = new ProductsService(mockReq);
      const buffer = makeWorkbookBuffer([
        ['SKU', 'Name', 'Product Type', 'Category'],
        ['PT-001', '18V Drill', 'Power Tool', 'Drills'],
        ['', 'Missing SKU Tool', 'Power Tool', 'Drills'],
        ['PT-002', '', 'Accessory', 'Bits'],
        ['PT-001', 'Duplicate SKU Drill', 'Power Tool', 'Drills'],
        ['PT-003', 'Angle Grinder', 'Power Tool', 'Grinders'],
      ]);

      const result = await service.bulkUpsertFromBuffer(brandA, buffer, false);

      expect(result.dryRun).toBe(false);
      expect(result.totalRows).toBe(5);
      expect(result.validCount).toBe(2);
      expect(result.upsertedCount).toBe(2);
      expect(result.errorCount).toBe(3);

      expect(result.errors).toEqual([
        { rowNumber: 3, sku: '', name: 'Missing SKU Tool', errors: ['SKU is required'] },
        { rowNumber: 4, sku: 'PT-002', name: '', errors: ['Name is required'] },
        {
          rowNumber: 5,
          sku: 'PT-001',
          name: 'Duplicate SKU Drill',
          errors: ['Duplicate SKU "PT-001" in uploaded sheet'],
        },
      ]);

      expect(upsertMock).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            brand_id: brandA,
            sku: 'PT-001',
            name: '18V Drill',
            product_type: 'Power Tool',
            category: 'Drills',
          }),
          expect.objectContaining({
            brand_id: brandA,
            sku: 'PT-003',
            name: 'Angle Grinder',
          }),
        ]),
        { onConflict: 'brand_id,sku' },
      );

      // Confirm no unit_price field exists in any upsert payload (LP-08)
      const upsertArg = upsertMock.mock.calls[0][0] as Array<Record<string, unknown>>;
      for (const payload of upsertArg) {
        expect(payload['unit_price']).toBeUndefined();
      }
    });

    it('supports dryRun=true preview without touching the database', async () => {
      const fromMock = jest.fn();
      const mockReq = {
        getClient: () => ({ from: fromMock }) as unknown as SupabaseClient,
      } as unknown as RequestSupabaseService;

      const service = new ProductsService(mockReq);
      const buffer = makeWorkbookBuffer([
        ['SKU', 'Name', 'Product Type', 'Category'],
        ['PT-100', 'Preview Hammer Drill', 'Power Tool', 'Drills'],
      ]);

      const result = await service.bulkUpsertFromBuffer(brandA, buffer, true);

      expect(result.dryRun).toBe(true);
      expect(result.validCount).toBe(1);
      expect(result.upsertedCount).toBe(0);
      expect(fromMock).not.toHaveBeenCalled();
    });
  });

  describe('DealersService — Auto Dealer Code & Active Region Validation', () => {
    it('auto-generates sequential dealer_code (DLR-0001) and validates active REGION metadata', async () => {
      const singleMock = jest.fn().mockResolvedValue({
        data: {
          id: 'dlr-uuid-1',
          brand_id: brandA,
          dealer_code: 'DLR-0001',
          name: 'Apex Hardware',
          company_name: 'Apex Tools Pvt Ltd',
          business_type: 'Distributor',
          customer_type: 'A-Class',
          email: 'apex@dealer.example.com',
          phone: '+91 98765 00001',
          address: '14 MG Road, Bengaluru 560001',
          region: 'South',
          legacy_mongo_id: null,
          created_at: '2026-01-03T00:00:00Z',
          updated_at: '2026-01-03T00:00:00Z',
        },
        error: null,
      });
      const selectMock = jest.fn().mockReturnValue({ single: singleMock });
      const insertMock = jest.fn().mockReturnValue({ select: selectMock });
      const rpcMock = jest.fn().mockResolvedValue({ data: 'DLR-0001', error: null });

      const mockReq = {
        getClient: () =>
          ({
            from: jest.fn().mockReturnValue({ insert: insertMock }),
            rpc: rpcMock,
          }) as unknown as SupabaseClient,
      } as unknown as RequestSupabaseService;

      const mockMetadata = {
        getActiveRegions: jest.fn().mockResolvedValue(['North', 'South', 'West 1']),
      } as unknown as MetadataService;

      const service = new DealersService(mockReq, mockMetadata);
      const created = await service.create(brandA, {
        name: 'Apex Hardware',
        companyName: 'Apex Tools Pvt Ltd',
        address: '14 MG Road, Bengaluru 560001',
        region: 'south', // case-insensitive match against active metadata 'South'
      });

      expect(rpcMock).toHaveBeenCalledWith('generate_next_dealer_code', {
        p_brand_id: brandA,
      });
      expect(insertMock).toHaveBeenCalledWith(
        expect.objectContaining({
          brand_id: brandA,
          dealer_code: 'DLR-0001',
          region: 'South',
          address: '14 MG Road, Bengaluru 560001',
        }),
      );
      expect(created.dealerCode).toBe('DLR-0001');
      expect(created.region).toBe('South');
    });

    it('rejects dealer creation if region is not in active REGION metadata', async () => {
      const rpcMock = jest.fn();
      const mockReq = {
        getClient: () => ({ rpc: rpcMock }) as unknown as SupabaseClient,
      } as unknown as RequestSupabaseService;

      const mockMetadata = {
        getActiveRegions: jest.fn().mockResolvedValue(['North', 'South']),
      } as unknown as MetadataService;

      const service = new DealersService(mockReq, mockMetadata);

      await expect(
        service.create(brandA, {
          name: 'Unknown Zone Dealer',
          address: 'Plot 9, East Industrial Area',
          region: 'East-Unmapped',
        }),
      ).rejects.toThrow(BadRequestException);

      expect(rpcMock).not.toHaveBeenCalled();
    });
  });

  describe('TransportersService — Multi-Region & Multi-Brand Account Provisioning (LP-03)', () => {
    it('provisions a shared TRANSPORTER email across Brand A and Brand B with multi-select regions[]', async () => {
      const rpcMock = jest.fn().mockResolvedValue({
        data: { user_id: 'transporter-user-1', membership_status: 'APPROVED' },
        error: null,
      });

      const makeSingle = (brandId: string, regions: string[]): jest.Mock =>
        jest.fn().mockResolvedValue({
          data: {
            id: `tr-${brandId}`,
            brand_id: brandId,
            name: 'Blue Dart Express',
            regions,
            email: 'ops@bluedart.example.com',
            phone: '+91 80000 12345',
            requirements: { vehicleType: 'Covered Van' },
            legacy_mongo_id: null,
            created_at: '2026-01-03T00:00:00Z',
            updated_at: '2026-01-03T00:00:00Z',
          },
          error: null,
        });

      const insertBrandA = jest
        .fn()
        .mockReturnValue({ select: jest.fn().mockReturnValue({ single: makeSingle(brandA, ['North', 'West 1']) }) });
      const insertBrandB = jest
        .fn()
        .mockReturnValue({ select: jest.fn().mockReturnValue({ single: makeSingle(brandB, ['South']) }) });

      let callCount = 0;
      const mockReq = {
        getClient: () =>
          ({
            rpc: rpcMock,
            from: jest.fn().mockImplementation(() => {
              callCount += 1;
              return { insert: callCount === 1 ? insertBrandA : insertBrandB };
            }),
          }) as unknown as SupabaseClient,
      } as unknown as RequestSupabaseService;

      const mockMetadata = {
        getActiveRegions: jest
          .fn()
          .mockResolvedValueOnce(['North', 'West 1', 'South'])
          .mockResolvedValueOnce(['South']),
      } as unknown as MetadataService;

      const service = new TransportersService(mockReq, mockMetadata);

      const tA = await service.create(brandA, {
        name: 'Blue Dart Express',
        email: 'OPS@BlueDart.example.com',
        phone: '+91 80000 12345',
        regions: ['north', 'West 1', 'North'], // deduplicates + normalizes casing
      });

      const tB = await service.create(brandB, {
        name: 'Blue Dart Express',
        email: 'ops@bluedart.example.com',
        phone: '+91 80000 12345',
        regions: ['South'],
      });

      expect(tA.regions).toEqual(['North', 'West 1']);
      expect(tB.regions).toEqual(['South']);
      expect(rpcMock).toHaveBeenNthCalledWith(1, 'provision_transporter_account', {
        p_brand_id: brandA,
        p_email: 'ops@bluedart.example.com',
        p_full_name: 'Blue Dart Express',
        p_phone: '+91 80000 12345',
      });
      expect(rpcMock).toHaveBeenNthCalledWith(2, 'provision_transporter_account', {
        p_brand_id: brandB,
        p_email: 'ops@bluedart.example.com',
        p_full_name: 'Blue Dart Express',
        p_phone: '+91 80000 12345',
      });
    });

    it('throws ConflictException when transporter email belongs to an internal user account', async () => {
      const rpcMock = jest.fn().mockResolvedValue({
        data: null,
        error: {
          code: '23505',
          message: 'Email admin@brand.com is already registered as an internal BRAND_ADMIN account',
        },
      });
      const mockReq = {
        getClient: () => ({ rpc: rpcMock }) as unknown as SupabaseClient,
      } as unknown as RequestSupabaseService;
      const mockMetadata = {
        getActiveRegions: jest.fn().mockResolvedValue(['North']),
      } as unknown as MetadataService;

      const service = new TransportersService(mockReq, mockMetadata);

      await expect(
        service.create(brandA, {
          name: 'Conflicting Email Carrier',
          email: 'admin@brand.com',
          regions: ['North'],
        }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('MetadataService — Parent-Child Hierarchy Validation', () => {
    it('rejects RETURN_REASON without a parent RETURN_TYPE', async () => {
      const mockReq = { getClient: jest.fn() } as unknown as RequestSupabaseService;
      const service = new MetadataService(mockReq);

      await expect(
        service.create(brandA, {
          metaKey: 'RETURN_REASON',
          metaValue: 'Transit Damage',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects REGION with a parentId (top-level key)', async () => {
      const mockReq = { getClient: jest.fn() } as unknown as RequestSupabaseService;
      const service = new MetadataService(mockReq);

      await expect(
        service.create(brandA, {
          metaKey: 'REGION',
          metaValue: 'North',
          parentId: '33333333-3333-4333-8333-333333333333',
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });
});
