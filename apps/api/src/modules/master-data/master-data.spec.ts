import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  METADATA_DELETE_CONFLICT_MESSAGE,
  type BulkImportErrorDto,
} from '@revlog/shared-types';
import type { SupabaseClient } from '@supabase/supabase-js';
import * as ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import type { RequestSupabaseService } from '../../database/supabase-user-client.factory';
import {
  DEALER_DUMP_HEADERS,
  DEALER_TEMPLATE_HEADERS,
  DealersService,
} from './dealers.service';
import {
  doReturnValueSlabsOverlap,
  MetadataService,
  normalizeMetadataCanonical,
} from './metadata.service';
import {
  PRODUCT_DUMP_HEADERS,
  PRODUCT_TEMPLATE_HEADERS,
  ProductsService,
} from './products.service';
import {
  TRANSPORTER_DUMP_HEADERS,
  TRANSPORTER_TEMPLATE_HEADERS,
  TransportersService,
} from './transporters.service';

function makeWorkbookBuffer(
  rows: Array<Array<string | number>>,
  sheetName = 'Sheet1',
): Buffer {
  const ws = XLSX.utils.aoa_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

function expectBulkErrors(err: unknown): BulkImportErrorDto[] {
  expect(err).toBeInstanceOf(BadRequestException);
  const res = (err as BadRequestException).getResponse() as {
    message: string;
    errors: BulkImportErrorDto[];
  };
  expect(res.message).toBe('Bulk upload failed. Fix all errors and re-upload.');
  expect(Array.isArray(res.errors)).toBe(true);
  return res.errors;
}

describe('Step 3, Step 3A & Step 3B — Master Data, Metadata Delete Protection & Atomic Bulk Upload/Dump', () => {
  const brandA = '11111111-1111-4111-8111-111111111111';
  const brandB = '22222222-2222-4222-8222-222222222222';
  const regionNorthId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const regionWestId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const regionSouthId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const typePowerToolId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  const groupCordlessId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  const catDrillsId = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
  const existingProductId = '77777777-7777-4777-8777-777777777777';
  const secondProductId = '88888888-8888-4888-8888-888888888888';
  const existingDealerId = '99999999-9999-4999-8999-999999999999';

  describe('MetadataService — Canonical Duplicates, RETURN_VALUE Slabs & 409 Delete Protection (including user_brand_memberships.region_id)', () => {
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
                        returns: jest.fn().mockResolvedValue({
                          data: [],
                          error: null,
                        }),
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

    it('blocks deleting a REGION referenced solely by user_brand_memberships.region_id (plus Products/Dealers/Transporters) with 409 Conflict', async () => {
      const buildDeleteMock = (
        counts: Record<string, number>,
      ): SupabaseClient =>
        ({
          from: jest.fn((table: string) => {
            if (table === 'custom_metadata') {
              return {
                select: (_cols: string, opts?: { head?: boolean }) => {
                  if (opts?.head) {
                    return {
                      eq: () => ({
                        eq: jest.fn().mockResolvedValue({
                          count: counts['childMetadata'] ?? 0,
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
                      count: counts['products'] ?? 0,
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
                      count: counts['dealers'] ?? 0,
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
                      count: counts['transporters'] ?? 0,
                      error: null,
                    }),
                  }),
                }),
              };
            }
            if (table === 'user_brand_memberships') {
              return {
                select: () => ({
                  eq: () => ({
                    eq: jest.fn().mockResolvedValue({
                      count: counts['userBrandMemberships'] ?? 0,
                      error: null,
                    }),
                  }),
                }),
              };
            }
            throw new Error(`Unexpected table ${table}`);
          }),
        }) as unknown as SupabaseClient;

      // 1. Region linked ONLY to user_brand_memberships.region_id -> blocked with 409
      const userOnlySupabase = buildDeleteMock({ userBrandMemberships: 2 });
      const userOnlyService = new MetadataService({
        getClient: () => userOnlySupabase,
      } as unknown as RequestSupabaseService);

      try {
        await userOnlyService.remove(brandA, regionNorthId);
        fail('Expected ConflictException when linked to user_brand_memberships');
      } catch (err) {
        expect(err).toBeInstanceOf(ConflictException);
        const res = (err as ConflictException).getResponse() as {
          message: string;
          meta: { linkedCounts: Record<string, number>; totalLinks: number };
        };
        expect(res.message).toBe(METADATA_DELETE_CONFLICT_MESSAGE);
        expect(res.meta.linkedCounts).toEqual({ userBrandMemberships: 2 });
        expect(res.meta.totalLinks).toBe(2);
      }

      // 2. Combined references across Master Data + Users + extensible Step 4 DOA checker
      const combinedSupabase = buildDeleteMock({
        products: 2,
        dealers: 1,
        transporters: 1,
        userBrandMemberships: 1,
      });
      const combinedService = new MetadataService({
        getClient: () => combinedSupabase,
      } as unknown as RequestSupabaseService);
      combinedService.registerDependencyChecker({
        source: 'doaRules',
        countReferences: async () => 1,
      });

      await expect(
        combinedService.remove(brandA, regionNorthId),
      ).rejects.toThrow(ConflictException);
    });

    it('rejects RETURN_REASON without parent RETURN_TYPE and REGION with a parentId', async () => {
      const mockReq = {
        getClient: jest.fn(),
      } as unknown as RequestSupabaseService;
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

  describe('ProductsService — ExcelJS Template/Dump & All-or-Nothing Atomic Bulk Upload (LP-08)', () => {
    const mockMetadataForProducts = {
      getActiveItemsByKey: jest.fn(async (_brandId: string, key: string) => {
        if (key === 'PRODUCT_TYPE') {
          return [
            {
              id: typePowerToolId,
              metaValue: 'Power Tool',
              normalizedValue: 'powertool',
            },
          ];
        }
        if (key === 'PRODUCT_GROUP') {
          return [
            {
              id: groupCordlessId,
              metaValue: 'Cordless 18V',
              normalizedValue: 'cordless18v',
            },
          ];
        }
        if (key === 'PRODUCT_CATEGORY') {
          return [
            {
              id: catDrillsId,
              metaValue: 'Drills',
              normalizedValue: 'drills',
            },
          ];
        }
        return [];
      }),
      getItemsByIds: jest.fn().mockResolvedValue(new Map()),
    } as unknown as MetadataService;

    it('generates Products Template (no ID column) and Dump (read-only ID column + Price + Status dropdowns)', async () => {
      const dumpRows = [
        {
          id: existingProductId,
          brand_id: brandA,
          code: 'PT-001',
          name: '18V Drill',
          description: 'Brushless drill',
          price: 4500,
          status: true,
          product_type_id: typePowerToolId,
          product_group_id: groupCordlessId,
          product_category_id: catDrillsId,
          extra_attrs: {},
          legacy_mongo_id: null,
          created_at: '2026-01-03T00:00:00Z',
          updated_at: '2026-01-03T00:00:00Z',
        },
      ];

      const mockSupabase = {
        from: jest.fn(() => ({
          select: () => ({
            eq: () => ({
              order: () => ({
                returns: jest.fn().mockResolvedValue({
                  data: dumpRows,
                  error: null,
                }),
              }),
            }),
          }),
        })),
      } as unknown as SupabaseClient;

      const service = new ProductsService(
        { getClient: () => mockSupabase } as unknown as RequestSupabaseService,
        mockMetadataForProducts,
      );

      // 1. Blank Template workbook
      const templateBuffer = await service.generateTemplateWorkbook(brandA);
      const tplWb = new ExcelJS.Workbook();
      await tplWb.xlsx.load(templateBuffer as unknown as ExcelJS.Buffer);

      const tplSheet = tplWb.getWorksheet('Products')!;
      const lookupsSheet = tplWb.getWorksheet('_Lookups')!;
      expect(lookupsSheet.state).toBe('hidden');
      expect((tplSheet.getRow(1).values as string[]).slice(1)).toEqual([
        ...PRODUCT_TEMPLATE_HEADERS,
      ]);
      expect(tplSheet.getCell('D2').dataValidation?.formulae).toEqual([
        "'_Lookups'!$A$1:$A$1",
      ]);
      expect(tplSheet.getCell('H2').dataValidation?.formulae).toEqual([
        "'_Lookups'!$D$1:$D$2",
      ]);

      // 2. Populated Dump workbook with read-only ID column
      const dumpBuffer = await service.generateDumpWorkbook(brandA);
      const dumpWb = new ExcelJS.Workbook();
      await dumpWb.xlsx.load(dumpBuffer as unknown as ExcelJS.Buffer);
      const dumpSheet = dumpWb.getWorksheet('Products')!;
      expect((dumpSheet.getRow(1).values as string[]).slice(1)).toEqual([
        ...PRODUCT_DUMP_HEADERS,
      ]);
      expect(dumpSheet.getCell('A2').value).toBe(existingProductId);
      expect(dumpSheet.getCell('B2').value).toBe('PT-001');
      expect(dumpSheet.getCell('H2').value).toBe(4500);
      expect(dumpSheet.getCell('I2').value).toBe('Active');
    });

    it('rejects the ENTIRE Products file with 0 writes if 1 row is invalid or has a duplicate Code in file', async () => {
      const rpcSpy = jest.fn();
      const mockSupabase = {
        rpc: rpcSpy,
        from: jest.fn(() => ({
          select: () => ({
            eq: () => ({
              returns: jest.fn().mockResolvedValue({
                data: [{ id: existingProductId, code: 'PT-001' }],
                error: null,
              }),
            }),
          }),
        })),
      } as unknown as SupabaseClient;

      const service = new ProductsService(
        { getClient: () => mockSupabase } as unknown as RequestSupabaseService,
        mockMetadataForProducts,
      );

      // (a) 1 valid row + 1 row with negative price & invalid metadata -> 0 writes!
      const badRowBuffer = makeWorkbookBuffer([
        [
          'Code',
          'Name',
          'Description',
          'Product Type',
          'Product Group',
          'Product Category',
          'Price',
          'Status',
        ],
        [
          'PT-001',
          '18V Drill',
          'Valid row',
          'Power Tool',
          'Cordless 18V',
          'Drills',
          4500,
          'Active',
        ],
        [
          'PT-002',
          'Bad Row',
          '',
          'InvalidType',
          'Cordless 18V',
          'Drills',
          -150,
          'Active',
        ],
      ]);

      try {
        await service.bulkUpsertFromBuffer(brandA, badRowBuffer);
        fail('Expected atomic rejection');
      } catch (err) {
        const errors = expectBulkErrors(err);
        expect(errors).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              rowNumber: 3,
              column: 'Price',
              value: '-150',
            }),
            expect.objectContaining({
              rowNumber: 3,
              column: 'Product Type',
              value: 'InvalidType',
            }),
          ]),
        );
      }
      expect(rpcSpy).not.toHaveBeenCalled();

      // (b) Duplicate Code inside the uploaded Excel file -> 0 writes!
      const dupCodeBuffer = makeWorkbookBuffer([
        ['Code', 'Name', 'Price', 'Status'],
        ['PT-NEW-1', 'Drill One', 1200, 'Active'],
        ['pt-new-1', 'Drill Duplicate Case', 1300, 'Active'],
      ]);

      try {
        await service.bulkUpsertFromBuffer(brandA, dupCodeBuffer);
        fail('Expected duplicate Code rejection');
      } catch (err) {
        const errors = expectBulkErrors(err);
        expect(errors).toEqual([
          expect.objectContaining({
            rowNumber: 3,
            column: 'Code',
            message: 'Duplicate Code "pt-new-1" in uploaded file',
          }),
        ]);
      }
      expect(rpcSpy).not.toHaveBeenCalled();
    });

    it('matches existing Code in Template upload AND updates by ID in Dump upload even when Code is renamed', async () => {
      const rpcSpy = jest.fn().mockResolvedValue({
        data: { insertedCount: 1, updatedCount: 2, totalProcessed: 3 },
        error: null,
      });
      const mockSupabase = {
        rpc: rpcSpy,
        from: jest.fn(() => ({
          select: () => ({
            eq: () => ({
              returns: jest.fn().mockResolvedValue({
                data: [
                  { id: existingProductId, code: 'PT-OLD-CODE' },
                  { id: secondProductId, code: 'PT-002' },
                ],
                error: null,
              }),
            }),
          }),
        })),
      } as unknown as SupabaseClient;

      const service = new ProductsService(
        { getClient: () => mockSupabase } as unknown as RequestSupabaseService,
        mockMetadataForProducts,
      );

      // Row 2: Dump row with ID -> renames Code from PT-OLD-CODE to PT-RENAMED
      // Row 3: Template-style row (blank ID) with existing Code PT-002 -> updates secondProductId
      // Row 4: Brand-new row (blank ID, new Code PT-003) -> inserts (id: null)
      const atomicDumpBuffer = makeWorkbookBuffer([
        [
          'ID',
          'Code',
          'Name',
          'Description',
          'Product Type',
          'Product Group',
          'Product Category',
          'Price',
          'Status',
        ],
        [
          existingProductId,
          'PT-RENAMED',
          'Renamed Drill',
          'Updated via ID',
          'Power Tool',
          'Cordless 18V',
          'Drills',
          4999.5,
          'Active',
        ],
        [
          '',
          'pt-002',
          'Updated By Code Match',
          '',
          'Power Tool',
          '',
          '',
          2100,
          'Inactive',
        ],
        ['', 'PT-003', 'Brand New Grinder', '', '', '', '', 3200, 'Active'],
      ]);

      const result = await service.bulkUpsertFromBuffer(
        brandA,
        atomicDumpBuffer,
      );

      expect(result).toEqual({
        insertedCount: 1,
        updatedCount: 2,
        totalProcessed: 3,
      });
      expect(rpcSpy).toHaveBeenCalledWith('bulk_atomic_upsert_products', {
        p_brand_id: brandA,
        p_rows: [
          expect.objectContaining({
            id: existingProductId,
            code: 'PT-RENAMED',
            price: 4999.5,
            status: true,
            product_type_id: typePowerToolId,
          }),
          expect.objectContaining({
            id: secondProductId,
            code: 'pt-002',
            price: 2100,
            status: false,
          }),
          expect.objectContaining({
            id: null,
            code: 'PT-003',
            price: 3200,
            status: true,
          }),
        ],
      });
    });
  });

  describe('DealersService — Auto/Manual Code & Atomic Bulk Upload Uniqueness', () => {
    const mockDealerMetadata = {
      assertActiveMetadataId: jest
        .fn()
        .mockResolvedValue({ id: regionSouthId, metaValue: 'South' }),
      getActiveItemsByKey: jest.fn().mockResolvedValue([
        { id: regionSouthId, metaValue: 'South', normalizedValue: 'south' },
      ]),
    } as unknown as MetadataService;

    it('auto-generates sequential code (DLR-0001) on single create and blocks duplicate email/phone in atomic bulk upload', async () => {
      const singleMock = jest.fn().mockResolvedValue({
        data: {
          id: existingDealerId,
          brand_id: brandA,
          code: 'DLR-0001',
          name: 'Apex Hardware',
          company_name: 'Apex Tools Pvt Ltd',
          business_type: 'Distributor',
          customer_type: 'A-Class',
          email: 'apex@dealer.example.com',
          phone: '+919876500001',
          address: '14 MG Road, Bengaluru 560001',
          region_id: regionSouthId,
          legacy_mongo_id: null,
          created_at: '2026-01-03T00:00:00Z',
          updated_at: '2026-01-03T00:00:00Z',
        },
        error: null,
      });

      const rpcMock = jest
        .fn()
        .mockResolvedValueOnce({ data: 'DLR-0001', error: null })
        .mockResolvedValueOnce({
          data: { insertedCount: 1, updatedCount: 1, totalProcessed: 2 },
          error: null,
        });

      const mockSupabase = {
        rpc: rpcMock,
        from: jest.fn(() => ({
          insert: () => ({ select: () => ({ single: singleMock }) }),
          select: () => ({
            eq: () => ({
              returns: jest.fn().mockResolvedValue({
                data: [
                  {
                    id: existingDealerId,
                    code: 'DLR-0001',
                    email: 'apex@dealer.example.com',
                    phone: '+919876500001',
                  },
                ],
                error: null,
              }),
            }),
          }),
        })),
      } as unknown as SupabaseClient;

      const service = new DealersService(
        { getClient: () => mockSupabase } as unknown as RequestSupabaseService,
        mockDealerMetadata,
      );

      const created = await service.create(brandA, {
        name: 'Apex Hardware',
        email: 'apex@dealer.example.com',
        phone: '+919876500001',
        address: '14 MG Road, Bengaluru 560001',
        regionId: regionSouthId,
      });
      expect(created.code).toBe('DLR-0001');

      // Bulk file with duplicate Email & Phone colliding with another row -> 0 bulk RPC calls!
      const badDealerBuffer = makeWorkbookBuffer([
        ['Code', 'Name', 'Email', 'Phone', 'Address', 'Region'],
        [
          'DLR-NEW-1',
          'Duplicate Email Dealer',
          'APEX@dealer.example.com',
          '+919876500001',
          '88 Residency Rd, Bengaluru',
          'South',
        ],
      ]);

      try {
        await service.bulkUpsertFromBuffer(brandA, badDealerBuffer);
        fail('Expected duplicate email/phone rejection');
      } catch (err) {
        const errors = expectBulkErrors(err);
        expect(errors).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ column: 'Email', rowNumber: 2 }),
            expect.objectContaining({ column: 'Phone', rowNumber: 2 }),
          ]),
        );
      }
      expect(rpcMock).toHaveBeenCalledTimes(1); // Only generate_next_dealer_code ran

      // Valid atomic dealer upload (updating DLR-0001 + inserting a new dealer with blank auto-code)
      const validDealerBuffer = makeWorkbookBuffer([
        ['Code', 'Name', 'Email', 'Phone', 'Address', 'Region'],
        [
          'DLR-0001',
          'Apex Hardware Updated',
          'apex@dealer.example.com',
          '+919876500001',
          '14 MG Road, Bengaluru 560001',
          'South',
        ],
        [
          '',
          'Kaveri Traders',
          'kaveri@dealer.example.com',
          '+919876500002',
          '22 Industrial Suburb, Mysuru',
          'South',
        ],
      ]);

      const bulkRes = await service.bulkUpsertFromBuffer(
        brandA,
        validDealerBuffer,
      );
      expect(bulkRes.totalProcessed).toBe(2);
      expect(rpcMock).toHaveBeenLastCalledWith(
        'bulk_atomic_upsert_dealers',
        expect.objectContaining({
          p_brand_id: brandA,
        }),
      );
    });
  });

  describe('TransportersService — Multi-Brand Provisioning, Valid Regions Sheet & Comma-Separated Atomic Bulk Upload', () => {
    it('provisions a shared TRANSPORTER email across Brand A and Brand B with auto-code and region_ids UUID[]', async () => {
      const rpcMock = jest
        .fn()
        .mockImplementation(async (fnName: string) => {
          if (fnName === 'generate_next_transporter_code') {
            return { data: 'TRN-0001', error: null };
          }
          return {
            data: {
              user_id: 'transporter-user-1',
              membership_status: 'APPROVED',
            },
            error: null,
          };
        });

      const makeSingle = (brandId: string, regionIds: string[]): jest.Mock =>
        jest.fn().mockResolvedValue({
          data: {
            id: `tr-${brandId}`,
            brand_id: brandId,
            code: 'TRN-0001',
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
        select: jest.fn().mockReturnValue({
          single: makeSingle(brandA, [regionNorthId, regionWestId]),
        }),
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
            {
              id: regionWestId,
              metaValue: 'West 1',
              normalizedValue: 'west1',
            },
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

      expect(tA.code).toBe('TRN-0001');
      expect(tA.regionIds).toEqual([regionNorthId, regionWestId]);
      expect(tB.regionLabels).toEqual([{ id: regionSouthId, label: 'South' }]);
    });

    it('includes visible "Valid Regions" sheet in Template and rejects whole file if any comma-separated region is invalid', async () => {
      const rpcSpy = jest.fn().mockResolvedValue({
        data: { insertedCount: 1, updatedCount: 0, totalProcessed: 1 },
        error: null,
      });

      const mockSupabase = {
        rpc: rpcSpy,
        from: jest.fn(() => ({
          select: () => ({
            eq: () => ({
              returns: jest.fn().mockResolvedValue({
                data: [],
                error: null,
              }),
            }),
          }),
        })),
      } as unknown as SupabaseClient;

      const mockMetadata = {
        getActiveItemsByKey: jest.fn().mockResolvedValue([
          { id: regionNorthId, metaValue: 'North', normalizedValue: 'north' },
          { id: regionWestId, metaValue: 'West 1', normalizedValue: 'west1' },
        ]),
      } as unknown as MetadataService;

      const service = new TransportersService(
        { getClient: () => mockSupabase } as unknown as RequestSupabaseService,
        mockMetadata,
      );

      // 1. Template has visible `Valid Regions` tab
      const tplBuffer = await service.generateTemplateWorkbook(brandA);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(tplBuffer as unknown as ExcelJS.Buffer);
      const validRegionsSheet = wb.getWorksheet('Valid Regions');
      expect(validRegionsSheet).toBeDefined();
      expect(validRegionsSheet?.state).toBe('visible');
      expect(validRegionsSheet?.getCell('A2').value).toBe('North');
      expect(validRegionsSheet?.getCell('A3').value).toBe('West 1');

      // 2. Invalid comma-separated region ("North, Atlantis") rejects entire file with 0 writes!
      const badRegionsBuffer = makeWorkbookBuffer(
        [
          ['Code', 'Name', 'Email', 'Phone', 'Regions', 'Requirements'],
          [
            'TRN-010',
            'Safe Carrier',
            'safe@carrier.example.com',
            '+918000011111',
            'North, West 1',
            'Covered truck',
          ],
          [
            'TRN-011',
            'Bad Region Carrier',
            'bad@carrier.example.com',
            '+918000022222',
            'North, Atlantis',
            '',
          ],
        ],
        'Transporters',
      );

      try {
        await service.bulkUpsertFromBuffer(brandA, badRegionsBuffer);
        fail('Expected invalid region rejection');
      } catch (err) {
        const errors = expectBulkErrors(err);
        expect(errors).toEqual([
          expect.objectContaining({
            rowNumber: 3,
            column: 'Regions',
            value: 'North, Atlantis',
            message: expect.stringContaining('Atlantis'),
          }),
        ]);
      }
      expect(rpcSpy).not.toHaveBeenCalled();

      // 3. Valid comma-separated regions resolve to deduplicated UUIDs and invoke atomic RPC
      const goodRegionsBuffer = makeWorkbookBuffer(
        [
          ['Code', 'Name', 'Email', 'Phone', 'Regions', 'Requirements'],
          [
            'TRN-010',
            'Safe Carrier',
            'safe@carrier.example.com',
            '+918000011111',
            'North, West 1, north',
            'Tail-lift required',
          ],
        ],
        'Transporters',
      );

      const res = await service.bulkUpsertFromBuffer(brandA, goodRegionsBuffer);
      expect(res.insertedCount).toBe(1);
      expect(rpcSpy).toHaveBeenCalledWith('bulk_atomic_upsert_transporters', {
        p_brand_id: brandA,
        p_rows: [
          expect.objectContaining({
            id: null,
            code: 'TRN-010',
            email: 'safe@carrier.example.com',
            region_ids: [regionNorthId, regionWestId],
            requirements: { notes: 'Tail-lift required' },
            status: true,
          }),
        ],
      });
    });
  });

  describe('Step 4B — Products Price/Status Filters & Dealers/Transporters Status CRUD + Excel Dropdowns', () => {
    it('applies productTypeId, productGroupId, productCategoryId, minPrice, maxPrice, and status filters in ProductsService.list', async () => {
      const eqCalls: Array<[string, unknown]> = [];
      const gteCalls: Array<[string, unknown]> = [];
      const lteCalls: Array<[string, unknown]> = [];

      const queryBuilder: Record<string, jest.Mock> = {
        eq: jest.fn((col: string, val: unknown): Record<string, jest.Mock> => {
          eqCalls.push([col, val]);
          return queryBuilder;
        }),
        gte: jest.fn((col: string, val: unknown): Record<string, jest.Mock> => {
          gteCalls.push([col, val]);
          return queryBuilder;
        }),
        lte: jest.fn((col: string, val: unknown): Record<string, jest.Mock> => {
          lteCalls.push([col, val]);
          return queryBuilder;
        }),
        order: jest.fn((): Record<string, jest.Mock> => queryBuilder),
        range: jest.fn((): Record<string, jest.Mock> => queryBuilder),
        or: jest.fn((): Record<string, jest.Mock> => queryBuilder),
        returns: jest.fn().mockResolvedValue({
          data: [],
          count: 0,
          error: null,
        }),
      };

      const mockSupabase = {
        from: jest.fn(() => ({
          select: () => queryBuilder,
        })),
      } as unknown as SupabaseClient;

      const service = new ProductsService(
        { getClient: () => mockSupabase } as unknown as RequestSupabaseService,
        {
          getItemsByIds: jest.fn().mockResolvedValue(new Map()),
        } as unknown as MetadataService,
      );

      await service.list(brandA, 'drill', 1, 25, false, {
        productTypeId: typePowerToolId,
        productGroupId: groupCordlessId,
        productCategoryId: catDrillsId,
        minPrice: 1000,
        maxPrice: 5000,
        status: 'INACTIVE',
      });

      expect(eqCalls).toEqual(
        expect.arrayContaining([
          ['brand_id', brandA],
          ['status', false],
          ['product_type_id', typePowerToolId],
          ['product_group_id', groupCordlessId],
          ['product_category_id', catDrillsId],
        ]),
      );
      expect(gteCalls).toEqual([['price', 1000]]);
      expect(lteCalls).toEqual([['price', 5000]]);
    });

    it('supports Dealers status filter, PATCH status toggle, Status Excel dropdowns, and atomic invalid-Status rejection', async () => {
      const eqCalls: Array<[string, unknown]> = [];
      const updateSpy = jest.fn((payload: Record<string, unknown>) => ({
        eq: () => ({
          eq: () => ({
            select: () => ({
              maybeSingle: jest.fn().mockResolvedValue({
                data: {
                  id: existingDealerId,
                  brand_id: brandA,
                  code: 'DLR-0001',
                  name: 'Apex Hardware',
                  company_name: null,
                  business_type: null,
                  customer_type: null,
                  email: 'apex@dealer.example.com',
                  phone: null,
                  address: '14 MG Road, Bengaluru',
                  region_id: regionSouthId,
                  status: Boolean(payload['status']),
                  legacy_mongo_id: null,
                  created_at: '2026-01-04T00:00:00Z',
                  updated_at: '2026-01-04T00:00:00Z',
                },
                error: null,
              }),
            }),
          }),
        }),
      }));

      const listQuery: Record<string, jest.Mock> = {
        eq: jest.fn((col: string, val: unknown): Record<string, jest.Mock> => {
          eqCalls.push([col, val]);
          return listQuery;
        }),
        order: jest.fn((): Record<string, jest.Mock> => listQuery),
        returns: jest.fn().mockResolvedValue({
          data: [
            {
              id: existingDealerId,
              brand_id: brandA,
              code: 'DLR-0001',
              name: 'Apex Hardware',
              company_name: null,
              business_type: null,
              customer_type: null,
              email: 'apex@dealer.example.com',
              phone: null,
              address: '14 MG Road, Bengaluru',
              region_id: regionSouthId,
              status: false,
              legacy_mongo_id: null,
              created_at: '2026-01-04T00:00:00Z',
              updated_at: '2026-01-04T00:00:00Z',
            },
          ],
          error: null,
        }),
      };

      const rpcSpy = jest.fn().mockResolvedValue({
        data: { insertedCount: 1, updatedCount: 1, totalProcessed: 2 },
        error: null,
      });

      const mockSupabase = {
        rpc: rpcSpy,
        from: jest.fn(() => ({
          select: () => listQuery,
          update: updateSpy,
        })),
      } as unknown as SupabaseClient;

      const mockMetadata = {
        getActiveItemsByKey: jest.fn().mockResolvedValue([
          { id: regionSouthId, metaValue: 'South', normalizedValue: 'south' },
        ]),
        getItemsByIds: jest.fn().mockResolvedValue(
          new Map([[regionSouthId, { id: regionSouthId, metaValue: 'South' }]]),
        ),
      } as unknown as MetadataService;

      const service = new DealersService(
        { getClient: () => mockSupabase } as unknown as RequestSupabaseService,
        mockMetadata,
      );

      // 1. Filter by INACTIVE
      const inactiveRows = await service.list(brandA, undefined, undefined, 'INACTIVE');
      expect(eqCalls).toContainEqual(['status', false]);
      expect(inactiveRows[0]?.status).toBe(false);

      // 2. Toggle status via update()
      const toggled = await service.update(brandA, existingDealerId, {
        status: false,
      });
      expect(updateSpy).toHaveBeenCalledWith(
        expect.objectContaining({ status: false }),
      );
      expect(toggled.status).toBe(false);

      // 3. Template & Dump include Status column + _Lookups dropdown
      const tplBuf = await service.generateTemplateWorkbook(brandA);
      const tplWb = new ExcelJS.Workbook();
      await tplWb.xlsx.load(tplBuf as unknown as ExcelJS.Buffer);
      const tplSheet = tplWb.getWorksheet('Dealers')!;
      expect((tplSheet.getRow(1).values as string[]).slice(1)).toEqual([
        ...DEALER_TEMPLATE_HEADERS,
      ]);
      expect(tplSheet.getCell('J2').dataValidation?.formulae).toEqual([
        "'_Lookups'!$B$1:$B$2",
      ]);

      const dumpBuf = await service.generateDumpWorkbook(brandA);
      const dumpWb = new ExcelJS.Workbook();
      await dumpWb.xlsx.load(dumpBuf as unknown as ExcelJS.Buffer);
      const dumpSheet = dumpWb.getWorksheet('Dealers')!;
      expect((dumpSheet.getRow(1).values as string[]).slice(1)).toEqual([
        ...DEALER_DUMP_HEADERS,
      ]);
      expect(dumpSheet.getCell('K2').value).toBe('Inactive');

      // 4. Invalid Status ("Archived") rejects entire Dealers bulk upload atomically
      const badStatusBuf = makeWorkbookBuffer([
        ['Code', 'Name', 'Email', 'Address', 'Region', 'Status'],
        [
          'DLR-0001',
          'Apex Hardware',
          'apex@dealer.example.com',
          '14 MG Road, Bengaluru',
          'South',
          'Archived',
        ],
      ]);

      try {
        await service.bulkUpsertFromBuffer(brandA, badStatusBuf);
        fail('Expected invalid dealer Status rejection');
      } catch (err) {
        const errors = expectBulkErrors(err);
        expect(errors).toEqual([
          expect.objectContaining({
            rowNumber: 2,
            column: 'Status',
            value: 'Archived',
          }),
        ]);
      }
      expect(rpcSpy).not.toHaveBeenCalled();

      // 5. Valid Status ("Inactive" + blank defaulting to true) passes status to atomic RPC
      const goodStatusBuf = makeWorkbookBuffer([
        ['Code', 'Name', 'Email', 'Address', 'Region', 'Status'],
        [
          'DLR-0001',
          'Apex Hardware',
          'apex@dealer.example.com',
          '14 MG Road, Bengaluru',
          'South',
          'Inactive',
        ],
        [
          '',
          'New Active Dealer',
          'new@dealer.example.com',
          '99 Residency Rd, Bengaluru',
          'South',
          '',
        ],
      ]);

      await service.bulkUpsertFromBuffer(brandA, goodStatusBuf);
      expect(rpcSpy).toHaveBeenCalledWith('bulk_atomic_upsert_dealers', {
        p_brand_id: brandA,
        p_rows: [
          expect.objectContaining({ code: 'DLR-0001', status: false }),
          expect.objectContaining({ name: 'New Active Dealer', status: true }),
        ],
      });
    });

    it('supports Transporters status filter, PATCH status toggle, Status Excel dropdowns, and atomic invalid-Status rejection', async () => {
      const eqCalls: Array<[string, unknown]> = [];
      const existingCarrierId = '55555555-5555-4555-8555-555555555555';

      const listQuery: Record<string, jest.Mock> = {
        eq: jest.fn((col: string, val: unknown): Record<string, jest.Mock> => {
          eqCalls.push([col, val]);
          return listQuery;
        }),
        contains: jest.fn((): Record<string, jest.Mock> => listQuery),
        order: jest.fn((): Record<string, jest.Mock> => listQuery),
        maybeSingle: jest.fn().mockResolvedValue({
          data: {
            id: existingCarrierId,
            brand_id: brandA,
            code: 'TRN-0001',
            name: 'Blue Dart',
            region_ids: [regionNorthId],
            email: 'ops@bluedart.example.com',
            phone: null,
            requirements: {},
            status: true,
            legacy_mongo_id: null,
            created_at: '2026-01-04T00:00:00Z',
            updated_at: '2026-01-04T00:00:00Z',
          },
          error: null,
        }),
        returns: jest.fn().mockResolvedValue({
          data: [
            {
              id: existingCarrierId,
              brand_id: brandA,
              code: 'TRN-0001',
              name: 'Blue Dart',
              region_ids: [regionNorthId],
              email: 'ops@bluedart.example.com',
              phone: null,
              requirements: {},
              status: false,
              legacy_mongo_id: null,
              created_at: '2026-01-04T00:00:00Z',
              updated_at: '2026-01-04T00:00:00Z',
            },
          ],
          error: null,
        }),
      };

      const updateSpy = jest.fn((payload: Record<string, unknown>) => ({
        eq: () => ({
          eq: () => ({
            select: () => ({
              single: jest.fn().mockResolvedValue({
                data: {
                  id: existingCarrierId,
                  brand_id: brandA,
                  code: 'TRN-0001',
                  name: 'Blue Dart',
                  region_ids: [regionNorthId],
                  email: 'ops@bluedart.example.com',
                  phone: null,
                  requirements: {},
                  status: Boolean(payload['status']),
                  legacy_mongo_id: null,
                  created_at: '2026-01-04T00:00:00Z',
                  updated_at: '2026-01-04T00:00:00Z',
                },
                error: null,
              }),
            }),
          }),
        }),
      }));

      const rpcSpy = jest.fn().mockImplementation(async (fnName: string) => {
        if (fnName === 'provision_transporter_account') {
          return { data: { user_id: 'u-tr' }, error: null };
        }
        return {
          data: { insertedCount: 0, updatedCount: 1, totalProcessed: 1 },
          error: null,
        };
      });

      const mockSupabase = {
        rpc: rpcSpy,
        from: jest.fn(() => ({
          select: () => listQuery,
          update: updateSpy,
        })),
      } as unknown as SupabaseClient;

      const mockMetadata = {
        getActiveItemsByKey: jest.fn().mockResolvedValue([
          { id: regionNorthId, metaValue: 'North', normalizedValue: 'north' },
        ]),
        getItemsByIds: jest.fn().mockResolvedValue(
          new Map([[regionNorthId, { id: regionNorthId, metaValue: 'North' }]]),
        ),
      } as unknown as MetadataService;

      const service = new TransportersService(
        { getClient: () => mockSupabase } as unknown as RequestSupabaseService,
        mockMetadata,
      );

      // 1. Filter by ACTIVE
      await service.list(brandA, undefined, undefined, 'ACTIVE');
      expect(eqCalls).toContainEqual(['status', true]);

      // 2. Toggle status via update()
      const updated = await service.update(brandA, existingCarrierId, {
        status: false,
      });
      expect(updateSpy).toHaveBeenCalledWith(
        expect.objectContaining({ status: false }),
      );
      expect(updated.status).toBe(false);

      // 3. Template & Dump include Status column + hidden _Lookups dropdown
      const tplBuf = await service.generateTemplateWorkbook(brandA);
      const tplWb = new ExcelJS.Workbook();
      await tplWb.xlsx.load(tplBuf as unknown as ExcelJS.Buffer);
      const tplSheet = tplWb.getWorksheet('Transporters')!;
      expect((tplSheet.getRow(1).values as string[]).slice(1)).toEqual([
        ...TRANSPORTER_TEMPLATE_HEADERS,
      ]);
      expect(tplSheet.getCell('G2').dataValidation?.formulae).toEqual([
        "'_Lookups'!$A$1:$A$2",
      ]);

      const dumpBuf = await service.generateDumpWorkbook(brandA);
      const dumpWb = new ExcelJS.Workbook();
      await dumpWb.xlsx.load(dumpBuf as unknown as ExcelJS.Buffer);
      const dumpSheet = dumpWb.getWorksheet('Transporters')!;
      expect((dumpSheet.getRow(1).values as string[]).slice(1)).toEqual([
        ...TRANSPORTER_DUMP_HEADERS,
      ]);
      expect(dumpSheet.getCell('H2').value).toBe('Inactive');

      // 4. Invalid Status ("Paused") rejects entire Transporters bulk upload atomically
      rpcSpy.mockClear();
      const badBuf = makeWorkbookBuffer([
        ['Code', 'Name', 'Email', 'Regions', 'Status'],
        ['TRN-0001', 'Blue Dart', 'ops@bluedart.example.com', 'North', 'Paused'],
      ]);

      try {
        await service.bulkUpsertFromBuffer(brandA, badBuf);
        fail('Expected invalid transporter Status rejection');
      } catch (err) {
        const errors = expectBulkErrors(err);
        expect(errors).toEqual([
          expect.objectContaining({
            rowNumber: 2,
            column: 'Status',
            value: 'Paused',
          }),
        ]);
      }
      expect(rpcSpy).not.toHaveBeenCalled();

      // 5. Valid Status ("Inactive") passes status: false to bulk_atomic_upsert_transporters
      const goodBuf = makeWorkbookBuffer([
        ['Code', 'Name', 'Email', 'Regions', 'Status'],
        ['TRN-0001', 'Blue Dart', 'ops@bluedart.example.com', 'North', 'Inactive'],
      ]);
      await service.bulkUpsertFromBuffer(brandA, goodBuf);
      expect(rpcSpy).toHaveBeenCalledWith('bulk_atomic_upsert_transporters', {
        p_brand_id: brandA,
        p_rows: [
          expect.objectContaining({
            code: 'TRN-0001',
            status: false,
          }),
        ],
      });
    });
  });
});
