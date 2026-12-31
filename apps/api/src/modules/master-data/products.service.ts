import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  BulkImportErrorDto,
  BulkImportResultDto,
  PaginatedResult,
  ProductFilterQueryDto,
  ProductRecord,
} from '@revlog/shared-types';
import * as ExcelJS from 'exceljs';
import { RequestSupabaseService } from '../../database/supabase-user-client.factory';
import {
  buildMetadataNameLookup,
  isValidUuid,
  matchMetadataByLabel,
  normalizeSheetRowKeys,
  parseSpreadsheetRows,
  readCellString,
  styleHeaderRow,
  throwBulkValidationFailure,
} from './bulk-excel.util';
import type { CreateProductDto, UpdateProductDto } from './dto/products.dto';
import { MetadataService } from './metadata.service';

interface ProductRow {
  id: string;
  brand_id: string;
  code: string;
  name: string;
  description: string | null;
  price: number | string;
  status: boolean;
  product_type_id: string | null;
  product_group_id: string | null;
  product_category_id: string | null;
  extra_attrs: Record<string, unknown> | null;
  legacy_mongo_id: string | null;
  created_at: string;
  updated_at: string;
}

export const PRODUCT_TEMPLATE_HEADERS = [
  'Code',
  'Name',
  'Description',
  'Product Type',
  'Product Group',
  'Product Category',
  'Price',
  'Status',
] as const;

export const PRODUCT_DUMP_HEADERS = ['ID', ...PRODUCT_TEMPLATE_HEADERS] as const;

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
    onlyActive?: boolean,
    filters?: ProductFilterQueryDto,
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

    if (filters?.status === 'ACTIVE' || (filters?.status === undefined && onlyActive)) {
      query = query.eq('status', true);
    } else if (filters?.status === 'INACTIVE') {
      query = query.eq('status', false);
    }

    const trimmedTypeId = filters?.productTypeId?.trim();
    if (trimmedTypeId) {
      query = query.eq('product_type_id', trimmedTypeId);
    }

    const trimmedGroupId = filters?.productGroupId?.trim();
    if (trimmedGroupId) {
      query = query.eq('product_group_id', trimmedGroupId);
    }

    const trimmedCategoryId = filters?.productCategoryId?.trim();
    if (trimmedCategoryId) {
      query = query.eq('product_category_id', trimmedCategoryId);
    }

    if (filters?.minPrice !== undefined && Number.isFinite(filters.minPrice)) {
      query = query.gte('price', filters.minPrice);
    }

    if (filters?.maxPrice !== undefined && Number.isFinite(filters.maxPrice)) {
      query = query.lte('price', filters.maxPrice);
    }

    const trimmedSearch = search?.trim();
    if (trimmedSearch) {
      const escaped = trimmedSearch.replace(/[%_,]/g, '');
      query = query.or(
        `code.ilike.%${escaped}%,name.ilike.%${escaped}%,description.ilike.%${escaped}%`,
      );
    }

    const { data, count, error } = await query.returns<ProductRow[]>();
    if (error) {
      throw new BadRequestException(`Failed to fetch products: ${error.message}`);
    }

    const items = await this.enrichMetadataLabels(brandId, data ?? []);
    return {
      items,
      total: count ?? 0,
      page: safePage,
      limit: safeLimit,
    };
  }

  async create(brandId: string, dto: CreateProductDto): Promise<ProductRecord> {
    const code = dto.code.trim();
    const name = dto.name.trim();
    if (!code || !name) {
      throw new BadRequestException('Code and Name are required');
    }

    const price = dto.price ?? 0;
    if (!Number.isFinite(price) || price < 0) {
      throw new BadRequestException('Price must be a valid number >= 0');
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
        code,
        name,
        description: dto.description?.trim() || null,
        price,
        status: dto.status ?? true,
        product_type_id: productTypeId,
        product_group_id: productGroupId,
        product_category_id: productCategoryId,
        extra_attrs: dto.extraAttrs ?? {},
      })
      .select('*')
      .single<ProductRow>();

    if (error) {
      if (error.code === '23505') {
        throw new ConflictException(`Product with Code "${code}" already exists`);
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

    if (dto.code !== undefined) {
      const code = dto.code.trim();
      if (!code) {
        throw new BadRequestException('Code cannot be blank');
      }
      updatePayload['code'] = code;
    }
    if (dto.name !== undefined) {
      const name = dto.name.trim();
      if (!name) {
        throw new BadRequestException('Name cannot be blank');
      }
      updatePayload['name'] = name;
    }
    if (dto.description !== undefined) {
      updatePayload['description'] = dto.description?.trim() || null;
    }
    if (dto.price !== undefined) {
      if (!Number.isFinite(dto.price) || dto.price < 0) {
        throw new BadRequestException('Price must be a valid number >= 0');
      }
      updatePayload['price'] = dto.price;
    }
    if (dto.status !== undefined) {
      updatePayload['status'] = dto.status;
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
        throw new ConflictException('Another product with this Code already exists');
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

  async generateTemplateWorkbook(brandId: string): Promise<Buffer> {
    return this.buildProductsWorkbook(brandId, false);
  }

  async generateDumpWorkbook(brandId: string): Promise<Buffer> {
    return this.buildProductsWorkbook(brandId, true);
  }

  private async buildProductsWorkbook(
    brandId: string,
    includeDumpRows: boolean,
  ): Promise<Buffer> {
    const [types, groups, categories] = await Promise.all([
      this.metadataService.getActiveItemsByKey(brandId, 'PRODUCT_TYPE'),
      this.metadataService.getActiveItemsByKey(brandId, 'PRODUCT_GROUP'),
      this.metadataService.getActiveItemsByKey(brandId, 'PRODUCT_CATEGORY'),
    ]);

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'RevLog 2.0';
    workbook.created = new Date();

    const sheet = workbook.addWorksheet('Products');
    if (includeDumpRows) {
      sheet.columns = [
        { header: 'ID', key: 'id', width: 38 },
        { header: 'Code', key: 'code', width: 20 },
        { header: 'Name', key: 'name', width: 36 },
        { header: 'Description', key: 'description', width: 32 },
        { header: 'Product Type', key: 'productType', width: 22 },
        { header: 'Product Group', key: 'productGroup', width: 22 },
        { header: 'Product Category', key: 'productCategory', width: 24 },
        { header: 'Price', key: 'price', width: 14 },
        { header: 'Status', key: 'status', width: 14 },
      ];

      const supabase = this.requestSupabase.getClient();
      const { data: rows, error } = await supabase
        .from('products')
        .select('*')
        .eq('brand_id', brandId)
        .order('code', { ascending: true })
        .returns<ProductRow[]>();

      if (error) {
        throw new BadRequestException(`Failed to export product dump: ${error.message}`);
      }

      const enriched = await this.enrichMetadataLabels(brandId, rows ?? []);
      for (const p of enriched) {
        sheet.addRow({
          id: p.id,
          code: p.code,
          name: p.name,
          description: p.description ?? '',
          productType: p.productTypeLabel ?? '',
          productGroup: p.productGroupLabel ?? '',
          productCategory: p.productCategoryLabel ?? '',
          price: p.price,
          status: p.status ? 'Active' : 'Inactive',
        });
      }
    } else {
      sheet.columns = [
        { header: 'Code', key: 'code', width: 20 },
        { header: 'Name', key: 'name', width: 36 },
        { header: 'Description', key: 'description', width: 32 },
        { header: 'Product Type', key: 'productType', width: 22 },
        { header: 'Product Group', key: 'productGroup', width: 22 },
        { header: 'Product Category', key: 'productCategory', width: 24 },
        { header: 'Price', key: 'price', width: 14 },
        { header: 'Status', key: 'status', width: 14 },
      ];
      sheet.addRow({
        code: 'PT-DRL-18V',
        name: '18V Brushless Cordless Drill',
        description: 'Heavy-duty cordless drill driver',
        productType: types[0]?.metaValue ?? '',
        productGroup: groups[0]?.metaValue ?? '',
        productCategory: categories[0]?.metaValue ?? '',
        price: 4500,
        status: 'Active',
      });
    }

    styleHeaderRow(sheet, includeDumpRows);

    const lookupsSheet = workbook.addWorksheet('_Lookups', { state: 'hidden' });
    const statuses = ['Active', 'Inactive'];
    const maxLen = Math.max(
      types.length,
      groups.length,
      categories.length,
      statuses.length,
      1,
    );
    for (let i = 0; i < maxLen; i++) {
      lookupsSheet.getRow(i + 1).values = [
        types[i]?.metaValue ?? '',
        groups[i]?.metaValue ?? '',
        categories[i]?.metaValue ?? '',
        statuses[i] ?? '',
      ];
    }

    const typeCol = includeDumpRows ? 'E' : 'D';
    const groupCol = includeDumpRows ? 'F' : 'E';
    const catCol = includeDumpRows ? 'G' : 'F';
    const statusCol = includeDumpRows ? 'I' : 'H';

    for (let rowIdx = 2; rowIdx <= 1000; rowIdx++) {
      if (types.length > 0) {
        sheet.getCell(`${typeCol}${rowIdx}`).dataValidation = {
          type: 'list',
          allowBlank: true,
          formulae: [`'_Lookups'!$A$1:$A$${types.length}`],
          showErrorMessage: true,
        };
      }
      if (groups.length > 0) {
        sheet.getCell(`${groupCol}${rowIdx}`).dataValidation = {
          type: 'list',
          allowBlank: true,
          formulae: [`'_Lookups'!$B$1:$B$${groups.length}`],
          showErrorMessage: true,
        };
      }
      if (categories.length > 0) {
        sheet.getCell(`${catCol}${rowIdx}`).dataValidation = {
          type: 'list',
          allowBlank: true,
          formulae: [`'_Lookups'!$C$1:$C$${categories.length}`],
          showErrorMessage: true,
        };
      }
      sheet.getCell(`${statusCol}${rowIdx}`).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: ["'_Lookups'!$D$1:$D$2"],
        showErrorMessage: true,
      };
    }

    const arrayBuffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(arrayBuffer);
  }

  /**
   * Strict All-or-Nothing Atomic Bulk Upload / Dump Update for Products.
   * Validates 100% of rows upfront; if `errors.length > 0`, rejects the whole file with 400 and commits 0 rows.
   */
  async bulkUpsertFromBuffer(
    brandId: string,
    fileBuffer: Buffer,
  ): Promise<BulkImportResultDto> {
    const rawRows = parseSpreadsheetRows(fileBuffer);
    const supabase = this.requestSupabase.getClient();

    const [
      { data: existingRows, error: existingErr },
      activeTypes,
      activeGroups,
      activeCategories,
    ] = await Promise.all([
      supabase
        .from('products')
        .select('id, code')
        .eq('brand_id', brandId)
        .returns<Array<{ id: string; code: string }>>(),
      this.metadataService.getActiveItemsByKey(brandId, 'PRODUCT_TYPE'),
      this.metadataService.getActiveItemsByKey(brandId, 'PRODUCT_GROUP'),
      this.metadataService.getActiveItemsByKey(brandId, 'PRODUCT_CATEGORY'),
    ]);

    if (existingErr) {
      throw new BadRequestException(
        `Failed to load existing products for validation: ${existingErr.message}`,
      );
    }

    const existingById = new Map<string, { id: string; code: string }>();
    const existingByCodeLower = new Map<string, { id: string; code: string }>();
    for (const row of existingRows ?? []) {
      existingById.set(row.id.toLowerCase(), row);
      existingByCodeLower.set(row.code.trim().toLowerCase(), row);
    }

    const typeLookup = buildMetadataNameLookup(activeTypes);
    const groupLookup = buildMetadataNameLookup(activeGroups);
    const categoryLookup = buildMetadataNameLookup(activeCategories);

    const seenIdsInFile = new Set<string>();
    const seenCodesInFile = new Set<string>();
    const errors: BulkImportErrorDto[] = [];
    const atomicPayloads: Array<Record<string, unknown>> = [];

    rawRows.forEach((rawRow, idx) => {
      const rowNumber = idx + 2;
      const normalized = normalizeSheetRowKeys(rawRow);

      const rawId = readCellString(normalized, ['id']);
      const code = readCellString(normalized, ['code', 'productcode', 'sku']);
      const name = readCellString(normalized, ['name', 'productname', 'title']);
      const description = readCellString(normalized, ['description', 'desc']);
      const rawType = readCellString(normalized, ['producttype', 'type']);
      const rawGroup = readCellString(normalized, ['productgroup', 'group']);
      const rawCategory = readCellString(normalized, [
        'productcategory',
        'category',
      ]);
      const rawPrice = readCellString(normalized, ['price', 'unitprice']);
      const rawStatus = readCellString(normalized, ['status']);

      let matchedTargetId: string | null = null;

      if (rawId) {
        if (!isValidUuid(rawId)) {
          errors.push({
            rowNumber,
            column: 'ID',
            value: rawId,
            message: 'ID must be a valid UUID',
          });
        } else {
          const lowerId = rawId.toLowerCase();
          if (seenIdsInFile.has(lowerId)) {
            errors.push({
              rowNumber,
              column: 'ID',
              value: rawId,
              message: `Duplicate ID "${rawId}" in uploaded file`,
            });
          } else {
            seenIdsInFile.add(lowerId);
            const found = existingById.get(lowerId);
            if (!found) {
              errors.push({
                rowNumber,
                column: 'ID',
                value: rawId,
                message: `Product ID "${rawId}" does not exist in this brand`,
              });
            } else {
              matchedTargetId = found.id;
            }
          }
        }
      }

      if (!code) {
        errors.push({
          rowNumber,
          column: 'Code',
          value: '',
          message: 'Code is required',
        });
      } else if (code.length > 64) {
        errors.push({
          rowNumber,
          column: 'Code',
          value: code,
          message: 'Code must be 64 characters or fewer',
        });
      } else {
        const lowerCode = code.toLowerCase();
        if (seenCodesInFile.has(lowerCode)) {
          errors.push({
            rowNumber,
            column: 'Code',
            value: code,
            message: `Duplicate Code "${code}" in uploaded file`,
          });
        } else {
          seenCodesInFile.add(lowerCode);
          const existingCodeOwner = existingByCodeLower.get(lowerCode);
          if (!rawId && existingCodeOwner) {
            matchedTargetId = existingCodeOwner.id;
          } else if (
            rawId &&
            existingCodeOwner &&
            existingCodeOwner.id !== matchedTargetId
          ) {
            errors.push({
              rowNumber,
              column: 'Code',
              value: code,
              message: `Code "${code}" already belongs to another product`,
            });
          }
        }
      }

      if (!name) {
        errors.push({
          rowNumber,
          column: 'Name',
          value: '',
          message: 'Name is required',
        });
      } else if (name.length > 200) {
        errors.push({
          rowNumber,
          column: 'Name',
          value: name,
          message: 'Name must be 200 characters or fewer',
        });
      }

      if (description.length > 1000) {
        errors.push({
          rowNumber,
          column: 'Description',
          value: description.slice(0, 40),
          message: 'Description must be 1000 characters or fewer',
        });
      }

      let price = 0;
      if (rawPrice !== '') {
        const parsedPrice = Number(rawPrice.replace(/,/g, ''));
        if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
          errors.push({
            rowNumber,
            column: 'Price',
            value: rawPrice,
            message: 'Price must be a valid number >= 0',
          });
        } else {
          price = Math.round(parsedPrice * 100) / 100;
        }
      }

      let status = true;
      if (rawStatus !== '') {
        const lowerStatus = rawStatus.toLowerCase();
        if (lowerStatus === 'active' || lowerStatus === 'true' || lowerStatus === '1') {
          status = true;
        } else if (
          lowerStatus === 'inactive' ||
          lowerStatus === 'false' ||
          lowerStatus === '0'
        ) {
          status = false;
        } else {
          errors.push({
            rowNumber,
            column: 'Status',
            value: rawStatus,
            message: 'Status must be "Active" or "Inactive"',
          });
        }
      }

      let productTypeId: string | null = null;
      if (rawType) {
        const matched = matchMetadataByLabel(typeLookup, rawType);
        if (!matched) {
          errors.push({
            rowNumber,
            column: 'Product Type',
            value: rawType,
            message: `Product Type "${rawType}" does not match any active brand Product Type metadata`,
          });
        } else {
          productTypeId = matched.id;
        }
      }

      let productGroupId: string | null = null;
      if (rawGroup) {
        const matched = matchMetadataByLabel(groupLookup, rawGroup);
        if (!matched) {
          errors.push({
            rowNumber,
            column: 'Product Group',
            value: rawGroup,
            message: `Product Group "${rawGroup}" does not match any active brand Product Group metadata`,
          });
        } else {
          productGroupId = matched.id;
        }
      }

      let productCategoryId: string | null = null;
      if (rawCategory) {
        const matched = matchMetadataByLabel(categoryLookup, rawCategory);
        if (!matched) {
          errors.push({
            rowNumber,
            column: 'Product Category',
            value: rawCategory,
            message: `Product Category "${rawCategory}" does not match any active brand Product Category metadata`,
          });
        } else {
          productCategoryId = matched.id;
        }
      }

      atomicPayloads.push({
        id: matchedTargetId,
        code,
        name,
        description: description || null,
        price,
        status,
        product_type_id: productTypeId,
        product_group_id: productGroupId,
        product_category_id: productCategoryId,
      });
    });

    if (errors.length > 0) {
      throwBulkValidationFailure(errors);
    }

    const { data: rpcResult, error: rpcErr } = await supabase.rpc(
      'bulk_atomic_upsert_products',
      {
        p_brand_id: brandId,
        p_rows: atomicPayloads,
      },
    );

    if (rpcErr || !rpcResult) {
      throw new BadRequestException(
        `Atomic bulk product import failed: ${rpcErr?.message ?? 'Unknown error'}`,
      );
    }

    return rpcResult as BulkImportResultDto;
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
      code: row.code,
      name: row.name,
      description: row.description ?? null,
      price: typeof row.price === 'number' ? row.price : Number(row.price ?? 0),
      status: Boolean(row.status),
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
