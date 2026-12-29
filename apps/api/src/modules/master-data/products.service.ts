import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  BulkProductRowError,
  BulkProductRowPreview,
  BulkProductUpsertResponse,
  PaginatedResult,
  ProductRecord,
} from '@revlog/shared-types';
import * as ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import { RequestSupabaseService } from '../../database/supabase-user-client.factory';
import type { CreateProductDto, UpdateProductDto } from './dto/products.dto';
import { MetadataService, normalizeMetadataCanonical } from './metadata.service';

interface ProductRow {
  id: string;
  brand_id: string;
  sku: string;
  name: string;
  product_type_id: string | null;
  product_group_id: string | null;
  product_category_id: string | null;
  extra_attrs: Record<string, unknown> | null;
  legacy_mongo_id: string | null;
  created_at: string;
  updated_at: string;
}

const MAX_BULK_ROWS = 2000;

export const PRODUCT_TEMPLATE_HEADERS = [
  'SKU',
  'Name',
  'Product Type',
  'Product Group',
  'Product Category',
] as const;

@Injectable()
export class ProductsService {
  constructor(
    private readonly requestSupabase: RequestSupabaseService,
    private readonly metadataService: MetadataService,
  ) {}

  async list(
    brandId: string,
    search?: string,
    page = 1,
    limit = 25,
  ): Promise<PaginatedResult<ProductRecord>> {
    const safePage = Number.isFinite(page) && page > 0 ? Math.floor(page) : 1;
    const safeLimit =
      Number.isFinite(limit) && limit > 0 ? Math.min(Math.floor(limit), 100) : 25;
    const from = (safePage - 1) * safeLimit;
    const to = from + safeLimit - 1;

    const supabase = this.requestSupabase.getClient();
    let query = supabase
      .from('products')
      .select('*', { count: 'exact' })
      .eq('brand_id', brandId)
      .order('updated_at', { ascending: false })
      .range(from, to);

    const trimmedSearch = search?.trim();
    if (trimmedSearch) {
      const escaped = trimmedSearch.replace(/[%_,]/g, '');
      query = query.or(`sku.ilike.%${escaped}%,name.ilike.%${escaped}%`);
    }

    const { data, count, error } = await query.returns<ProductRow[]>();
    if (error) {
      throw new BadRequestException(`Failed to fetch products: ${error.message}`);
    }

    const rows = data ?? [];
    const items = await this.enrichMetadataLabels(brandId, rows);

    return {
      items,
      total: count ?? 0,
      page: safePage,
      limit: safeLimit,
    };
  }

  async create(brandId: string, dto: CreateProductDto): Promise<ProductRecord> {
    const sku = dto.sku.trim();
    const name = dto.name.trim();
    if (!sku || !name) {
      throw new BadRequestException('SKU and Name are required');
    }

    const [productTypeId, productGroupId, productCategoryId] = await Promise.all([
      dto.productTypeId
        ? this.metadataService
            .assertActiveMetadataId(brandId, dto.productTypeId, 'PRODUCT_TYPE')
            .then((r) => r.id)
        : Promise.resolve(null),
      dto.productGroupId
        ? this.metadataService
            .assertActiveMetadataId(brandId, dto.productGroupId, 'PRODUCT_GROUP')
            .then((r) => r.id)
        : Promise.resolve(null),
      dto.productCategoryId
        ? this.metadataService
            .assertActiveMetadataId(brandId, dto.productCategoryId, 'PRODUCT_CATEGORY')
            .then((r) => r.id)
        : Promise.resolve(null),
    ]);

    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase
      .from('products')
      .insert({
        brand_id: brandId,
        sku,
        name,
        product_type_id: productTypeId,
        product_group_id: productGroupId,
        product_category_id: productCategoryId,
        extra_attrs: dto.extraAttrs ?? {},
      })
      .select('*')
      .single<ProductRow>();

    if (error) {
      if (error.code === '23505') {
        throw new ConflictException(`Product with SKU "${sku}" already exists`);
      }
      throw new BadRequestException(`Failed to create product: ${error.message}`);
    }

    const [enriched] = await this.enrichMetadataLabels(brandId, [data]);
    return enriched;
  }

  async update(
    brandId: string,
    id: string,
    dto: UpdateProductDto,
  ): Promise<ProductRecord> {
    const updatePayload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (dto.sku !== undefined) {
      const sku = dto.sku.trim();
      if (!sku) {
        throw new BadRequestException('SKU cannot be blank');
      }
      updatePayload['sku'] = sku;
    }
    if (dto.name !== undefined) {
      const name = dto.name.trim();
      if (!name) {
        throw new BadRequestException('Name cannot be blank');
      }
      updatePayload['name'] = name;
    }
    if (dto.productTypeId !== undefined) {
      updatePayload['product_type_id'] = dto.productTypeId
        ? (
            await this.metadataService.assertActiveMetadataId(
              brandId,
              dto.productTypeId,
              'PRODUCT_TYPE',
            )
          ).id
        : null;
    }
    if (dto.productGroupId !== undefined) {
      updatePayload['product_group_id'] = dto.productGroupId
        ? (
            await this.metadataService.assertActiveMetadataId(
              brandId,
              dto.productGroupId,
              'PRODUCT_GROUP',
            )
          ).id
        : null;
    }
    if (dto.productCategoryId !== undefined) {
      updatePayload['product_category_id'] = dto.productCategoryId
        ? (
            await this.metadataService.assertActiveMetadataId(
              brandId,
              dto.productCategoryId,
              'PRODUCT_CATEGORY',
            )
          ).id
        : null;
    }
    if (dto.extraAttrs !== undefined) {
      updatePayload['extra_attrs'] = dto.extraAttrs;
    }

    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase
      .from('products')
      .update(updatePayload)
      .eq('brand_id', brandId)
      .eq('id', id)
      .select('*')
      .maybeSingle<ProductRow>();

    if (error) {
      if (error.code === '23505') {
        throw new ConflictException('Another product with this SKU already exists');
      }
      throw new BadRequestException(`Failed to update product: ${error.message}`);
    }
    if (!data) {
      throw new NotFoundException(`Product ${id} not found`);
    }

    const [enriched] = await this.enrichMetadataLabels(brandId, [data]);
    return enriched;
  }

  async remove(brandId: string, id: string): Promise<{ deleted: true; id: string }> {
    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase
      .from('products')
      .delete()
      .eq('brand_id', brandId)
      .eq('id', id)
      .select('id')
      .maybeSingle<{ id: string }>();

    if (error) {
      throw new BadRequestException(`Failed to delete product: ${error.message}`);
    }
    if (!data) {
      throw new NotFoundException(`Product ${id} not found`);
    }

    return { deleted: true, id: data.id };
  }

  /**
   * Generates an `.xlsx` workbook via `exceljs` with:
   * - Sheet 1 (`Products`): `SKU`, `Name`, `Product Type`, `Product Group`, `Product Category` (no pricing — LP-08)
   * - Sheet 2 (`_Lookups`, hidden): dynamic active `PRODUCT_TYPE`, `PRODUCT_GROUP`, `PRODUCT_CATEGORY` values
   * - Excel list Data Validation dropdowns on Columns C, D, and E (rows 2..1000).
   */
  async generateTemplateWorkbook(brandId: string): Promise<Buffer> {
    const [types, groups, categories] = await Promise.all([
      this.metadataService.getActiveItemsByKey(brandId, 'PRODUCT_TYPE'),
      this.metadataService.getActiveItemsByKey(brandId, 'PRODUCT_GROUP'),
      this.metadataService.getActiveItemsByKey(brandId, 'PRODUCT_CATEGORY'),
    ]);

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'RevLog 2.0';
    workbook.created = new Date();

    const productsSheet = workbook.addWorksheet('Products');
    productsSheet.columns = [
      { header: 'SKU', key: 'sku', width: 22 },
      { header: 'Name', key: 'name', width: 38 },
      { header: 'Product Type', key: 'productType', width: 24 },
      { header: 'Product Group', key: 'productGroup', width: 24 },
      { header: 'Product Category', key: 'productCategory', width: 26 },
    ];
    productsSheet.getRow(1).font = { bold: true };

    productsSheet.addRow({
      sku: 'PT-DRL-18V',
      name: '18V Brushless Cordless Drill',
      productType: types[0]?.metaValue ?? '',
      productGroup: groups[0]?.metaValue ?? '',
      productCategory: categories[0]?.metaValue ?? '',
    });

    const lookupsSheet = workbook.addWorksheet('_Lookups', { state: 'hidden' });
    const maxLen = Math.max(types.length, groups.length, categories.length, 1);
    for (let i = 0; i < maxLen; i++) {
      lookupsSheet.getRow(i + 1).values = [
        types[i]?.metaValue ?? '',
        groups[i]?.metaValue ?? '',
        categories[i]?.metaValue ?? '',
      ];
    }

    for (let rowIdx = 2; rowIdx <= 1000; rowIdx++) {
      if (types.length > 0) {
        productsSheet.getCell(`C${rowIdx}`).dataValidation = {
          type: 'list',
          allowBlank: true,
          formulae: [`'_Lookups'!$A$1:$A$${types.length}`],
          showErrorMessage: true,
          errorTitle: 'Invalid Product Type',
          error: 'Choose an active Product Type from the dropdown list.',
        };
      }
      if (groups.length > 0) {
        productsSheet.getCell(`D${rowIdx}`).dataValidation = {
          type: 'list',
          allowBlank: true,
          formulae: [`'_Lookups'!$B$1:$B$${groups.length}`],
          showErrorMessage: true,
          errorTitle: 'Invalid Product Group',
          error: 'Choose an active Product Group from the dropdown list.',
        };
      }
      if (categories.length > 0) {
        productsSheet.getCell(`E${rowIdx}`).dataValidation = {
          type: 'list',
          allowBlank: true,
          formulae: [`'_Lookups'!$C$1:$C$${categories.length}`],
          showErrorMessage: true,
          errorTitle: 'Invalid Product Category',
          error: 'Choose an active Product Category from the dropdown list.',
        };
      }
    }

    const arrayBuffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(arrayBuffer);
  }

  /**
   * Parses an uploaded Excel/CSV buffer, validates SKU, Name, and optional
   * Product Type / Product Group / Product Category names against active brand metadata,
   * maps matched names to `custom_metadata.id` UUIDs, and upserts valid rows by `(brand_id, sku)`.
   */
  async bulkUpsertFromBuffer(
    brandId: string,
    fileBuffer: Buffer,
    dryRun = false,
  ): Promise<BulkProductUpsertResponse> {
    if (!fileBuffer || fileBuffer.length === 0) {
      throw new BadRequestException('Uploaded Excel file is empty');
    }

    let workbook: XLSX.WorkBook;
    try {
      workbook = XLSX.read(fileBuffer, { type: 'buffer' });
    } catch {
      throw new BadRequestException(
        'Unable to parse spreadsheet. Please upload a valid .xlsx, .xls, or .csv file.',
      );
    }

    const targetSheetName =
      workbook.SheetNames.find((name) => name !== '_Lookups') ??
      workbook.SheetNames[0];
    if (!targetSheetName) {
      throw new BadRequestException('Spreadsheet contains no worksheets');
    }

    const worksheet = workbook.Sheets[targetSheetName];
    const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, {
      defval: '',
      raw: false,
    });

    if (rawRows.length === 0) {
      throw new BadRequestException('Spreadsheet has no product rows below the header');
    }
    if (rawRows.length > MAX_BULK_ROWS) {
      throw new BadRequestException(
        `Maximum ${MAX_BULK_ROWS} product rows allowed per bulk upload`,
      );
    }

    const [activeTypes, activeGroups, activeCategories] = await Promise.all([
      this.metadataService.getActiveItemsByKey(brandId, 'PRODUCT_TYPE'),
      this.metadataService.getActiveItemsByKey(brandId, 'PRODUCT_GROUP'),
      this.metadataService.getActiveItemsByKey(brandId, 'PRODUCT_CATEGORY'),
    ]);

    const typeLookup = this.buildMetadataLookup(activeTypes);
    const groupLookup = this.buildMetadataLookup(activeGroups);
    const categoryLookup = this.buildMetadataLookup(activeCategories);

    const seenSkus = new Set<string>();
    const previews: BulkProductRowPreview[] = [];
    const errors: BulkProductRowError[] = [];
    const validUpsertPayloads: Array<{
      brand_id: string;
      sku: string;
      name: string;
      product_type_id: string | null;
      product_group_id: string | null;
      product_category_id: string | null;
      updated_at: string;
    }> = [];

    const nowIso = new Date().toISOString();

    rawRows.forEach((rawRow, idx) => {
      const rowNumber = idx + 2;
      const normalized = this.normalizeRowKeys(rawRow);

      const sku = this.readString(normalized, ['sku', 'productsku', 'itemcode']);
      const name = this.readString(normalized, ['name', 'productname', 'title']);
      const rawType = this.readString(normalized, ['producttype', 'type']);
      const rawGroup = this.readString(normalized, ['productgroup', 'group']);
      const rawCategory = this.readString(normalized, [
        'productcategory',
        'category',
      ]);

      const rowErrors: string[] = [];

      if (!sku) {
        rowErrors.push('SKU is required');
      } else if (sku.length > 64) {
        rowErrors.push('SKU must be 64 characters or fewer');
      } else {
        const lowerSku = sku.toLowerCase();
        if (seenSkus.has(lowerSku)) {
          rowErrors.push(`Duplicate SKU "${sku}" in uploaded sheet`);
        } else {
          seenSkus.add(lowerSku);
        }
      }

      if (!name) {
        rowErrors.push('Name is required');
      } else if (name.length > 200) {
        rowErrors.push('Name must be 200 characters or fewer');
      }

      let productTypeId: string | null = null;
      let productTypeLabel: string | null = null;
      if (rawType) {
        const matched = this.matchMetadataByLabel(typeLookup, rawType);
        if (!matched) {
          rowErrors.push(
            `Product Type "${rawType}" does not match any active brand Product Type metadata`,
          );
          productTypeLabel = rawType;
        } else {
          productTypeId = matched.id;
          productTypeLabel = matched.metaValue;
        }
      }

      let productGroupId: string | null = null;
      let productGroupLabel: string | null = null;
      if (rawGroup) {
        const matched = this.matchMetadataByLabel(groupLookup, rawGroup);
        if (!matched) {
          rowErrors.push(
            `Product Group "${rawGroup}" does not match any active brand Product Group metadata`,
          );
          productGroupLabel = rawGroup;
        } else {
          productGroupId = matched.id;
          productGroupLabel = matched.metaValue;
        }
      }

      let productCategoryId: string | null = null;
      let productCategoryLabel: string | null = null;
      if (rawCategory) {
        const matched = this.matchMetadataByLabel(categoryLookup, rawCategory);
        if (!matched) {
          rowErrors.push(
            `Product Category "${rawCategory}" does not match any active brand Product Category metadata`,
          );
          productCategoryLabel = rawCategory;
        } else {
          productCategoryId = matched.id;
          productCategoryLabel = matched.metaValue;
        }
      }

      const isValid = rowErrors.length === 0;
      previews.push({
        rowNumber,
        sku,
        name,
        productTypeLabel,
        productGroupLabel,
        productCategoryLabel,
        isValid,
        errors: rowErrors,
      });

      if (!isValid) {
        errors.push({ rowNumber, sku, name, errors: rowErrors });
      } else {
        validUpsertPayloads.push({
          brand_id: brandId,
          sku,
          name,
          product_type_id: productTypeId,
          product_group_id: productGroupId,
          product_category_id: productCategoryId,
          updated_at: nowIso,
        });
      }
    });

    let upsertedCount = 0;
    if (!dryRun && validUpsertPayloads.length > 0) {
      const supabase = this.requestSupabase.getClient();
      const { data, error } = await supabase
        .from('products')
        .upsert(validUpsertPayloads, { onConflict: 'brand_id,sku' })
        .select('id')
        .returns<Array<{ id: string }>>();

      if (error) {
        throw new BadRequestException(`Bulk product upsert failed: ${error.message}`);
      }
      upsertedCount = data?.length ?? validUpsertPayloads.length;
    }

    return {
      dryRun,
      totalRows: rawRows.length,
      validCount: validUpsertPayloads.length,
      upsertedCount,
      errorCount: errors.length,
      rows: previews,
      errors,
    };
  }

  private buildMetadataLookup(
    items: Array<{ id: string; metaValue: string; normalizedValue: string }>,
  ): {
    byLower: Map<string, { id: string; metaValue: string }>;
    byCanonical: Map<string, { id: string; metaValue: string }>;
  } {
    const byLower = new Map<string, { id: string; metaValue: string }>();
    const byCanonical = new Map<string, { id: string; metaValue: string }>();
    for (const item of items) {
      const cleanLower = item.metaValue.trim().replace(/\s+/g, ' ').toLowerCase();
      byLower.set(cleanLower, { id: item.id, metaValue: item.metaValue });
      byCanonical.set(item.normalizedValue, {
        id: item.id,
        metaValue: item.metaValue,
      });
    }
    return { byLower, byCanonical };
  }

  private matchMetadataByLabel(
    lookup: {
      byLower: Map<string, { id: string; metaValue: string }>;
      byCanonical: Map<string, { id: string; metaValue: string }>;
    },
    input: string,
  ): { id: string; metaValue: string } | undefined {
    const cleanLower = input.trim().replace(/\s+/g, ' ').toLowerCase();
    return (
      lookup.byLower.get(cleanLower) ??
      lookup.byCanonical.get(normalizeMetadataCanonical(input))
    );
  }

  private normalizeRowKeys(row: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(row)) {
      const cleanKey = key.toLowerCase().replace(/[^a-z0-9]/g, '');
      out[cleanKey] = value;
    }
    return out;
  }

  private readString(row: Record<string, unknown>, candidateKeys: string[]): string {
    for (const key of candidateKeys) {
      const val = row[key];
      if (val !== undefined && val !== null) {
        const str = String(val).trim();
        if (str.length > 0) {
          return str;
        }
      }
    }
    return '';
  }

  private async enrichMetadataLabels(
    brandId: string,
    rows: ProductRow[],
  ): Promise<ProductRecord[]> {
    const ids: string[] = [];
    for (const r of rows) {
      if (r.product_type_id) ids.push(r.product_type_id);
      if (r.product_group_id) ids.push(r.product_group_id);
      if (r.product_category_id) ids.push(r.product_category_id);
    }

    const labelMap = await this.metadataService.getItemsByIds(brandId, ids);

    return rows.map((row) => ({
      id: row.id,
      brandId: row.brand_id,
      sku: row.sku,
      name: row.name,
      productTypeId: row.product_type_id,
      productTypeLabel: row.product_type_id
        ? (labelMap.get(row.product_type_id)?.metaValue ?? null)
        : null,
      productGroupId: row.product_group_id,
      productGroupLabel: row.product_group_id
        ? (labelMap.get(row.product_group_id)?.metaValue ?? null)
        : null,
      productCategoryId: row.product_category_id,
      productCategoryLabel: row.product_category_id
        ? (labelMap.get(row.product_category_id)?.metaValue ?? null)
        : null,
      extraAttrs: row.extra_attrs ?? {},
      legacyMongoId: row.legacy_mongo_id,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  }
}
