import { BadRequestException, ConflictException } from '@nestjs/common';
import { METADATA_DELETE_CONFLICT_MESSAGE } from '@revlog/shared-types';
import type { SupabaseClient } from '@supabase/supabase-js';
import * as ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import type { RequestSupabaseService } from '../../database/supabase-user-client.factory';
import { DealersService } from './dealers.service';
import {
  doReturnValueSlabsOverlap,
  MetadataService,
  normalizeMetadataCanonical,
} from './metadata.service';
import { PRODUCT_TEMPLATE_HEADERS, ProductsService } from './products.service';
import { TransportersService } from './transporters.service';

function makeWorkbookBuffer(rows: Array<Array<string | number>>): Buffer {
  const ws = XLSX.utils.aoa_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Products');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

describe('Step 3 & Step 3A — Master Data, Canonical Metadata, Delete Protection & Excel Dropdowns', () => {
  const brandA = '11111111-1111-4111-8111-111111111111';
  const brandB = '22222222-2222-4222-8222-222222222222';
  const regionNorthId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const regionWestId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const regionSouthId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const typePowerToolId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  const groupCordlessId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  const catDrillsId = 'ffffffff-ffff-4fff-8fff-ffffffffffff';

  describe('MetadataService — Canonical Duplicates, RETURN_VALUE Slabs & 409 Delete Protection', () => {
    it('normalizes canonical tokens and rejects near-duplicates ("North" vs "NORTH." / "North-") with 400 Bad Request', async () => {
      expect(normalizeMetadataCanonical('  North. ')).toBe('north');
      expect(normalizeMetadataCanonical('NORTH-')).toBe('north');
      expect(normalizeMetadataCanonical('West 1')).toBe('west1');
      expect(normalizeMetadataCanonical('CNAF')).toBe('cnaf');

      const mockSupabase = {
        from: jest.fn(() => ({
          select: () => ({
            eq: () => ({
              eq: () => ({
                is: () => ({
                  returns: jest.fn().mockResolvedValue({
                    data: [
                      {
                        id: regionNorthId,
                        meta_value: 'North',
                        normalized_value: 'north',
                      },
                    ],
                    error: null,
                  }),
                }),
              }),
            }),
          }),
        })),
      } as unknown as SupabaseClient;

      const service = new MetadataService({
        getClient: () => mockSupabase,
      } as unknown as RequestSupabaseService);

      await expect(
        service.create(brandA, {
          metaKey: 'REGION',
          metaValue: '  NORTH. ',
        }),
      ).rejects.toThrow(/A similar value "North" already exists in this group/);
    });

    it('rejects overlapping RETURN_VALUE slabs while allowing adjacent non-overlapping slabs', async () => {
      expect(
        doReturnValueSlabsOverlap(
          { min_value: 0, max_value: 50000 },
          { min_value: 50000, max_value: 100000 },
        ),
      ).toBe(false);
      expect(
        doReturnValueSlabsOverlap(
          { min_value: 25000, max_value: 75000 },
          { min_value: 50000, max_value: 100000 },
        ),
      ).toBe(true);

      const mockSupabase = {
        from: jest.fn((table: string) => {
          if (table !== 'custom_metadata') {
            throw new Error(`Unexpected table ${table}`);
          }
          return {
            select: (cols: string) => {
              if (cols.includes('normalized_value')) {
                return {
                  eq: () => ({
                    eq: () => ({
                      is: () => ({
                        returns: jest.fn().mockResolvedValue({ data: [], error: null }),
                      }),
                    }),
                  }),
                };
              }
              return {
                eq: () => ({
                  eq: () => ({
                    eq: () => ({
                      returns: jest.fn().mockResolvedValue({
                        data: [
                          {
                            id: 'slab-1',
                            meta_value: '50K - 1L',
                            meta: { min_value: 50000, max_value: 100000 },
                          },
                        ],
                        error: null,
                      }),
                    }),
                  }),
                }),
              };
            },
          };
        }),
      } as unknown as SupabaseClient;

      const service = new MetadataService({
        getClient: () => mockSupabase,
      } as unknown as RequestSupabaseService);

      await expect(
        service.create(brandA, {
          metaKey: 'RETURN_VALUE',
          metaValue: '75K - 1.5L',
          meta: { min_value: 75000, max_value: 150000 },
        }),
      ).rejects.toThrow(/overlaps with existing active slab "50K - 1L"/);
    });

    it('blocks deleting metadata referenced by child metadata, Products, Dealers, or Transporters with 409 Conflict', async () => {
      const mockCounts: Record<string, number> = {
        childMetadata: 0,
        products: 2,
        dealers: 1,
        transporters: 1,
      };

      const mockSupabase = {
        from: jest.fn((table: string) => {
          if (table === 'custom_metadata') {
            return {
              select: (_cols: string, opts?: { head?: boolean }) => {
                if (opts?.head) {
                  return {
                    eq: () => ({
                      eq: jest.fn().mockResolvedValue({
                        count: mockCounts['childMetadata'],
                        error: null,
                      }),
                    }),
                  };
                }
                return {
                  eq: () => ({
                    eq: () => ({
                      maybeSingle: jest.fn().mockResolvedValue({
                        data: { id: regionNorthId },
                        error: null,
                      }),
                    }),
                  }),
                };
              },
            };
          }
          if (table === 'products') {
            return {
              select: () => ({
                eq: () => ({
                  or: jest.fn().mockResolvedValue({
                    count: mockCounts['products'],
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === 'dealers') {
            return {
              select: () => ({
                eq: () => ({
                  eq: jest.fn().mockResolvedValue({
                    count: mockCounts['dealers'],
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === 'transporters') {
            return {
              select: () => ({
                eq: () => ({
                  contains: jest.fn().mockResolvedValue({
                    count: mockCounts['transporters'],
                    error: null,
                  }),
                }),
              }),
            };
          }
          throw new Error(`Unexpected table ${table}`);
        }),
      } as unknown as SupabaseClient;

      const service = new MetadataService({
        getClient: () => mockSupabase,
      } as unknown as RequestSupabaseService);

      // Register a synthetic Step 4 DOA checker to verify registry extensibility
      service.registerDependencyChecker({
        source: 'doaRules',
        countReferences: async () => 1,
      });

      try {
        await service.remove(brandA, regionNorthId);
        fail('Expected ConflictException');
      } catch (err) {
        expect(err).toBeInstanceOf(ConflictException);
        const res = (err as ConflictException).getResponse() as {
          message: string;
          meta: { linkedCounts: Record<string, number>; totalLinks: number };
        };
        expect(res.message).toBe(METADATA_DELETE_CONFLICT_MESSAGE);
        expect(res.meta.linkedCounts).toEqual({
          products: 2,
          dealers: 1,
          transporters: 1,
          doaRules: 1,
        });
        expect(res.meta.totalLinks).toBe(5);
      }
    });

    it('rejects RETURN_REASON without parent RETURN_TYPE and REGION with a parentId', async () => {
      const mockReq = { getClient: jest.fn() } as unknown as RequestSupabaseService;
      const service = new MetadataService(mockReq);

      await expect(
        service.create(brandA, {
          metaKey: 'RETURN_REASON',
          metaValue: 'Transit Damage',
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.create(brandA, {
          metaKey: 'REGION',
          metaValue: 'North',
          parentId: regionNorthId,
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('ProductsService — ExcelJS Dropdown Template & Metadata-Validated Bulk Upsert (LP-08)', () => {
    const mockMetadataForProducts = {
      getActiveItemsByKey: jest.fn(async (_brandId: string, key: string) => {
        if (key === 'PRODUCT_TYPE') {
          return [{ id: typePowerToolId, metaValue: 'Power Tool', normalizedValue: 'powertool' }];
        }
        if (key === 'PRODUCT_GROUP') {
          return [{ id: groupCordlessId, metaValue: 'Cordless 18V', normalizedValue: 'cordless18v' }];
        }
        if (key === 'PRODUCT_CATEGORY') {
          return [{ id: catDrillsId, metaValue: 'Drills', normalizedValue: 'drills' }];
        }
        return [];
      }),
      getItemsByIds: jest.fn().mockResolvedValue(new Map()),
    } as unknown as MetadataService;

    it('generates an ExcelJS .xlsx template with hidden _Lookups sheet, list dropdowns on C2:E1000, and zero pricing columns', async () => {
      const mockReq = { getClient: jest.fn() } as unknown as RequestSupabaseService;
      const service = new ProductsService(mockReq, mockMetadataForProducts);

      const buffer = await service.generateTemplateWorkbook(brandA);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buffer as unknown as ExcelJS.Buffer);

      const productsSheet = wb.getWorksheet('Products');
      const lookupsSheet = wb.getWorksheet('_Lookups');

      expect(productsSheet).toBeDefined();
      expect(lookupsSheet).toBeDefined();
      expect(lookupsSheet?.state).toBe('hidden');

      const headerValues = (productsSheet!.getRow(1).values as string[]).slice(1);
      expect(headerValues).toEqual([...PRODUCT_TEMPLATE_HEADERS]);
      expect(headerValues.join(' ').toLowerCase()).not.toContain('price');

      expect(lookupsSheet!.getCell('A1').value).toBe('Power Tool');
      expect(lookupsSheet!.getCell('B1').value).toBe('Cordless 18V');
      expect(lookupsSheet!.getCell('C1').value).toBe('Drills');

      expect(productsSheet!.getCell('C2').dataValidation?.formulae).toEqual([
        "'_Lookups'!$A$1:$A$1",
      ]);
      expect(productsSheet!.getCell('D2').dataValidation?.formulae).toEqual([
        "'_Lookups'!$B$1:$B$1",
      ]);
      expect(productsSheet!.getCell('E1000').dataValidation?.formulae).toEqual([
        "'_Lookups'!$C$1:$C$1",
      ]);
    });

    it('resolves metadata names to UUIDs and reports row-level errors for unknown metadata values', async () => {
      const returnsMock = jest.fn().mockResolvedValue({
        data: [{ id: 'p-1' }],
        error: null,
      });
      const selectMock = jest.fn().mockReturnValue({ returns: returnsMock });
      const upsertMock = jest.fn().mockReturnValue({ select: selectMock });
      const fromMock = jest.fn().mockReturnValue({ upsert: upsertMock });

      const mockReq = {
        getClient: () => ({ from: fromMock }) as unknown as SupabaseClient,
      } as unknown as RequestSupabaseService;

      const service = new ProductsService(mockReq, mockMetadataForProducts);
      const buffer = makeWorkbookBuffer([
        ['SKU', 'Name', 'Product Type', 'Product Group', 'Product Category'],
        ['PT-001', '18V Drill', 'power tool', 'Cordless 18V', 'Drills'],
        ['PT-002', 'Bad Meta Tool', 'Pneumatic', 'Cordless 18V', 'UnknownCat'],
        ['', 'Missing SKU Tool', '', '', ''],
      ]);

      const result = await service.bulkUpsertFromBuffer(brandA, buffer, false);

      expect(result.totalRows).toBe(3);
      expect(result.validCount).toBe(1);
      expect(result.upsertedCount).toBe(1);
      expect(result.errorCount).toBe(2);

      expect(result.errors[0]).toEqual({
        rowNumber: 3,
        sku: 'PT-002',
        name: 'Bad Meta Tool',
        errors: [
          'Product Type "Pneumatic" does not match any active brand Product Type metadata',
          'Product Category "UnknownCat" does not match any active brand Product Category metadata',
        ],
      });
      expect(result.errors[1]).toEqual({
        rowNumber: 4,
        sku: '',
        name: 'Missing SKU Tool',
        errors: ['SKU is required'],
      });

      expect(upsertMock).toHaveBeenCalledWith(
        [
          expect.objectContaining({
            brand_id: brandA,
            sku: 'PT-001',
            name: '18V Drill',
            product_type_id: typePowerToolId,
            product_group_id: groupCordlessId,
            product_category_id: catDrillsId,
          }),
        ],
        { onConflict: 'brand_id,sku' },
      );

      const upsertArg = upsertMock.mock.calls[0][0] as Array<Record<string, unknown>>;
      expect(upsertArg[0]['unit_price']).toBeUndefined();
    });
  });

  describe('DealersService & TransportersService — UUID Region Binding & Multi-Brand Provisioning', () => {
    it('auto-generates sequential dealer_code (DLR-0001) and binds region_id UUID', async () => {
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
          region_id: regionSouthId,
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
        assertActiveMetadataId: jest
          .fn()
          .mockResolvedValue({ id: regionSouthId, metaValue: 'South' }),
      } as unknown as MetadataService;

      const service = new DealersService(mockReq, mockMetadata);
      const created = await service.create(brandA, {
        name: 'Apex Hardware',
        companyName: 'Apex Tools Pvt Ltd',
        address: '14 MG Road, Bengaluru 560001',
        regionId: regionSouthId,
      });

      expect(rpcMock).toHaveBeenCalledWith('generate_next_dealer_code', {
        p_brand_id: brandA,
      });
      expect(insertMock).toHaveBeenCalledWith(
        expect.objectContaining({
          brand_id: brandA,
          dealer_code: 'DLR-0001',
          region_id: regionSouthId,
        }),
      );
      expect(created.dealerCode).toBe('DLR-0001');
      expect(created.regionId).toBe(regionSouthId);
      expect(created.regionLabel).toBe('South');
    });

    it('provisions a shared TRANSPORTER email across Brand A and Brand B with region_ids UUID[]', async () => {
      const rpcMock = jest.fn().mockResolvedValue({
        data: { user_id: 'transporter-user-1', membership_status: 'APPROVED' },
        error: null,
      });

      const makeSingle = (brandId: string, regionIds: string[]): jest.Mock =>
        jest.fn().mockResolvedValue({
          data: {
            id: `tr-${brandId}`,
            brand_id: brandId,
            name: 'Blue Dart Express',
            region_ids: regionIds,
            email: 'ops@bluedart.example.com',
            phone: '+91 80000 12345',
            requirements: {},
            legacy_mongo_id: null,
            created_at: '2026-01-03T00:00:00Z',
            updated_at: '2026-01-03T00:00:00Z',
          },
          error: null,
        });

      const insertBrandA = jest.fn().mockReturnValue({
        select: jest
          .fn()
          .mockReturnValue({ single: makeSingle(brandA, [regionNorthId, regionWestId]) }),
      });
      const insertBrandB = jest.fn().mockReturnValue({
        select: jest
          .fn()
          .mockReturnValue({ single: makeSingle(brandB, [regionSouthId]) }),
      });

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
        getActiveItemsByKey: jest
          .fn()
          .mockResolvedValueOnce([
            { id: regionNorthId, metaValue: 'North', normalizedValue: 'north' },
            { id: regionWestId, metaValue: 'West 1', normalizedValue: 'west1' },
          ])
          .mockResolvedValueOnce([
            { id: regionSouthId, metaValue: 'South', normalizedValue: 'south' },
          ]),
      } as unknown as MetadataService;

      const service = new TransportersService(mockReq, mockMetadata);

      const tA = await service.create(brandA, {
        name: 'Blue Dart Express',
        email: 'OPS@BlueDart.example.com',
        phone: '+91 80000 12345',
        regionIds: [regionNorthId, regionWestId, regionNorthId],
      });

      const tB = await service.create(brandB, {
        name: 'Blue Dart Express',
        email: 'ops@bluedart.example.com',
        phone: '+91 80000 12345',
        regionIds: [regionSouthId],
      });

      expect(tA.regionIds).toEqual([regionNorthId, regionWestId]);
      expect(tA.regionLabels).toEqual([
        { id: regionNorthId, label: 'North' },
        { id: regionWestId, label: 'West 1' },
      ]);
      expect(tB.regionLabels).toEqual([{ id: regionSouthId, label: 'South' }]);
      expect(rpcMock).toHaveBeenCalledTimes(2);
    });
  });
});
