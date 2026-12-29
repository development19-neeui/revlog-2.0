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
import * as XLSX from 'xlsx';
import { RequestSupabaseService } from '../../database/supabase-user-client.factory';
import type { CreateProductDto, UpdateProductDto } from './dto/products.dto';

interface ProductRow {
  id: string;
  brand_id: string;
  sku: string;
  name: string;
  product_type: string | null;
  category: string | null;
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
  'Category',
] as const;

@Injectable()
export class ProductsService {
  constructor(private readonly requestSupabase: RequestSupabaseService) {}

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
      query = query.or(
        `sku.ilike.%${escaped}%,name.ilike.%${escaped}%,product_type.ilike.%${escaped}%,category.ilike.%${escaped}%`,
      );
    }

    const { data, count, error } = await query.returns<ProductRow[]>();
    if (error) {
      throw new BadRequestException(`Failed to fetch products: ${error.message}`);
    }

    return {
      items: (data ?? []).map((row) => this.mapRow(row)),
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

    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase
      .from('products')
      .insert({
        brand_id: brandId,
        sku,
        name,
        product_type: dto.productType?.trim() || null,
        category: dto.category?.trim() || null,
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

    return this.mapRow(data);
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
    if (dto.productType !== undefined) {
      updatePayload['product_type'] = dto.productType.trim() || null;
    }
    if (dto.category !== undefined) {
      updatePayload['category'] = dto.category.trim() || null;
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

    return this.mapRow(data);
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
   * Generates a clean `.xlsx` upload template without any pricing column (LP-08).
   */
  generateTemplateWorkbook(): Buffer {
    const rows = [
      [...PRODUCT_TEMPLATE_HEADERS],
      ['PT-DRL-18V', '18V Brushless Cordless Drill', 'Power Tool', 'Drills & Drivers'],
      ['PT-GRD-125', '125mm Angle Grinder 900W', 'Power Tool', 'Grinders'],
    ];

    const worksheet = XLSX.utils.aoa_to_sheet(rows);
    worksheet['!cols'] = [{ wch: 20 }, { wch: 36 }, { wch: 22 }, { wch: 24 }];

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Products');
    return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  }

  /**
   * Parses an uploaded Excel/CSV buffer, validates SKU and Name per row,
   * returns structured inline row-level errors, and upserts valid rows by (brand_id, sku)
   * unless `dryRun` is true.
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

    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      throw new BadRequestException('Spreadsheet contains no worksheets');
    }

    const worksheet = workbook.Sheets[firstSheetName];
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

    const seenSkus = new Set<string>();
    const previews: BulkProductRowPreview[] = [];
    const errors: BulkProductRowError[] = [];
    const validUpsertPayloads: Array<{
      brand_id: string;
      sku: string;
      name: string;
      product_type: string | null;
      category: string | null;
      updated_at: string;
    }> = [];

    const nowIso = new Date().toISOString();

    rawRows.forEach((rawRow, idx) => {
      const rowNumber = idx + 2; // Row 1 is header
      const normalized = this.normalizeRowKeys(rawRow);

      const sku = this.readString(normalized, ['sku', 'productsku', 'itemcode']);
      const name = this.readString(normalized, ['name', 'productname', 'title']);
      const productType =
        this.readString(normalized, ['producttype', 'type']) || null;
      const category = this.readString(normalized, ['category', 'productcategory']) || null;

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

      if (productType && productType.length > 100) {
        rowErrors.push('Product Type must be 100 characters or fewer');
      }
      if (category && category.length > 100) {
        rowErrors.push('Category must be 100 characters or fewer');
      }

      const isValid = rowErrors.length === 0;
      previews.push({
        rowNumber,
        sku,
        name,
        productType,
        category,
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
          product_type: productType,
          category,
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

  private mapRow(row: ProductRow): ProductRecord {
    return {
      id: row.id,
      brandId: row.brand_id,
      sku: row.sku,
      name: row.name,
      productType: row.product_type,
      category: row.category,
      extraAttrs: row.extra_attrs ?? {},
      legacyMongoId: row.legacy_mongo_id,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}
