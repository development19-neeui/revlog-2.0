import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  BulkImportErrorDto,
  BulkImportResultDto,
  DealerRecord,
} from '@revlog/shared-types';
import * as ExcelJS from 'exceljs';
import { RequestSupabaseService } from '../../database/supabase-user-client.factory';
import {
  buildMetadataNameLookup,
  isValidEmail,
  isValidUuid,
  matchMetadataByLabel,
  normalizeSheetRowKeys,
  parseSpreadsheetRows,
  readCellString,
  styleHeaderRow,
  throwBulkValidationFailure,
} from './bulk-excel.util';
import type { CreateDealerDto, UpdateDealerDto } from './dto/dealers.dto';
import { MetadataService } from './metadata.service';

interface DealerRow {
  id: string;
  brand_id: string;
  code: string;
  name: string;
  company_name: string | null;
  business_type: string | null;
  customer_type: string | null;
  email: string | null;
  phone: string | null;
  address: string;
  region_id: string;
  status: boolean;
  legacy_mongo_id: string | null;
  created_at: string;
  updated_at: string;
}

export const DEALER_TEMPLATE_HEADERS = [
  'Code',
  'Name',
  'Company Name',
  'Business Type',
  'Customer Type',
  'Email',
  'Phone',
  'Address',
  'Region',
  'Status',
] as const;

export const DEALER_DUMP_HEADERS = ['ID', ...DEALER_TEMPLATE_HEADERS] as const;

@Injectable()
export class DealersService {
  constructor(
    private readonly requestSupabase: RequestSupabaseService,
    private readonly metadataService: MetadataService,
  ) {}

  async list(
    brandId: string,
    search?: string,
    regionId?: string,
    status?: string,
  ): Promise<DealerRecord[]> {
    const supabase = this.requestSupabase.getClient();
    let query = supabase
      .from('dealers')
      .select('*')
      .eq('brand_id', brandId)
      .order('created_at', { ascending: false });

    const trimmedRegionId = regionId?.trim();
    if (trimmedRegionId) {
      query = query.eq('region_id', trimmedRegionId);
    }

    const normalizedStatus = status?.trim().toUpperCase();
    if (normalizedStatus === 'ACTIVE') {
      query = query.eq('status', true);
    } else if (normalizedStatus === 'INACTIVE') {
      query = query.eq('status', false);
    }

    const trimmedSearch = search?.trim();
    if (trimmedSearch) {
      const escaped = trimmedSearch.replace(/[%_,]/g, '');
      query = query.or(
        `code.ilike.%${escaped}%,name.ilike.%${escaped}%,company_name.ilike.%${escaped}%,email.ilike.%${escaped}%`,
      );
    }

    const { data, error } = await query.returns<DealerRow[]>();
    if (error) {
      throw new BadRequestException(`Failed to fetch dealers: ${error.message}`);
    }

    return this.enrichRegionLabels(brandId, data ?? []);
  }

  async create(brandId: string, dto: CreateDealerDto): Promise<DealerRecord> {
    const regionMeta = await this.metadataService.assertActiveMetadataId(
      brandId,
      dto.regionId,
      'REGION',
    );
    const manualCode = dto.code?.trim();
    const code = manualCode || (await this.generateNextDealerCode(brandId));

    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase
      .from('dealers')
      .insert({
        brand_id: brandId,
        code,
        name: dto.name.trim(),
        company_name: dto.companyName?.trim() || null,
        business_type: dto.businessType?.trim() || null,
        customer_type: dto.customerType?.trim() || null,
        email: dto.email?.trim().toLowerCase() || null,
        phone: dto.phone?.trim() || null,
        address: dto.address.trim(),
        region_id: regionMeta.id,
        status: dto.status ?? true,
      })
      .select('*')
      .single<DealerRow>();

    if (error) {
      this.throwFormattedDealerDbError(error, 'create');
    }

    return this.mapRow(data, regionMeta.metaValue);
  }

  async update(
    brandId: string,
    id: string,
    dto: UpdateDealerDto,
  ): Promise<DealerRecord> {
    const updatePayload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (dto.code !== undefined) {
      const trimmedCode = dto.code.trim();
      if (!trimmedCode) {
        throw new BadRequestException('Dealer Code cannot be blank');
      }
      updatePayload['code'] = trimmedCode;
    }
    if (dto.name !== undefined) {
      updatePayload['name'] = dto.name.trim();
    }
    if (dto.companyName !== undefined) {
      updatePayload['company_name'] = dto.companyName.trim() || null;
    }
    if (dto.businessType !== undefined) {
      updatePayload['business_type'] = dto.businessType.trim() || null;
    }
    if (dto.customerType !== undefined) {
      updatePayload['customer_type'] = dto.customerType.trim() || null;
    }
    if (dto.email !== undefined) {
      updatePayload['email'] = dto.email?.trim().toLowerCase() || null;
    }
    if (dto.phone !== undefined) {
      updatePayload['phone'] = dto.phone?.trim() || null;
    }
    if (dto.address !== undefined) {
      updatePayload['address'] = dto.address.trim();
    }
    if (dto.regionId !== undefined) {
      const regionMeta = await this.metadataService.assertActiveMetadataId(
        brandId,
        dto.regionId,
        'REGION',
      );
      updatePayload['region_id'] = regionMeta.id;
    }
    if (dto.status !== undefined) {
      updatePayload['status'] = dto.status;
    }

    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase
      .from('dealers')
      .update(updatePayload)
      .eq('brand_id', brandId)
      .eq('id', id)
      .select('*')
      .maybeSingle<DealerRow>();

    if (error) {
      this.throwFormattedDealerDbError(error, 'update');
    }
    if (!data) {
      throw new NotFoundException(`Dealer ${id} not found`);
    }

    const [enriched] = await this.enrichRegionLabels(brandId, [data]);
    return enriched;
  }

  async remove(brandId: string, id: string): Promise<{ deleted: true; id: string }> {
    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase
      .from('dealers')
      .delete()
      .eq('brand_id', brandId)
      .eq('id', id)
      .select('id')
      .maybeSingle<{ id: string }>();

    if (error) {
      throw new BadRequestException(`Failed to delete dealer: ${error.message}`);
    }
    if (!data) {
      throw new NotFoundException(`Dealer ${id} not found`);
    }

    return { deleted: true, id: data.id };
  }

  async generateTemplateWorkbook(brandId: string): Promise<Buffer> {
    return this.buildDealersWorkbook(brandId, false);
  }

  async generateDumpWorkbook(brandId: string): Promise<Buffer> {
    return this.buildDealersWorkbook(brandId, true);
  }

  private async buildDealersWorkbook(
    brandId: string,
    includeDumpRows: boolean,
  ): Promise<Buffer> {
    const regions = await this.metadataService.getActiveItemsByKey(
      brandId,
      'REGION',
    );

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'RevLog 2.0';
    workbook.created = new Date();

    const sheet = workbook.addWorksheet('Dealers');
    if (includeDumpRows) {
      sheet.columns = [
        { header: 'ID', key: 'id', width: 38 },
        { header: 'Code', key: 'code', width: 18 },
        { header: 'Name', key: 'name', width: 28 },
        { header: 'Company Name', key: 'companyName', width: 28 },
        { header: 'Business Type', key: 'businessType', width: 18 },
        { header: 'Customer Type', key: 'customerType', width: 18 },
        { header: 'Email', key: 'email', width: 28 },
        { header: 'Phone', key: 'phone', width: 18 },
        { header: 'Address', key: 'address', width: 38 },
        { header: 'Region', key: 'region', width: 20 },
        { header: 'Status', key: 'status', width: 14 },
      ];

      const dealers = await this.list(brandId);
      for (const d of dealers) {
        sheet.addRow({
          id: d.id,
          code: d.code,
          name: d.name,
          companyName: d.companyName ?? '',
          businessType: d.businessType ?? '',
          customerType: d.customerType ?? '',
          email: d.email ?? '',
          phone: d.phone ?? '',
          address: d.address,
          region: d.regionLabel ?? '',
          status: d.status ? 'Active' : 'Inactive',
        });
      }
    } else {
      sheet.columns = [
        { header: 'Code', key: 'code', width: 18 },
        { header: 'Name', key: 'name', width: 28 },
        { header: 'Company Name', key: 'companyName', width: 28 },
        { header: 'Business Type', key: 'businessType', width: 18 },
        { header: 'Customer Type', key: 'customerType', width: 18 },
        { header: 'Email', key: 'email', width: 28 },
        { header: 'Phone', key: 'phone', width: 18 },
        { header: 'Address', key: 'address', width: 38 },
        { header: 'Region', key: 'region', width: 20 },
        { header: 'Status', key: 'status', width: 14 },
      ];
      sheet.addRow({
        code: '',
        name: 'Apex Hardware',
        companyName: 'Apex Tools Pvt Ltd',
        businessType: 'Distributor',
        customerType: 'Tier-1',
        email: 'apex@dealer.example.com',
        phone: '+91 98765 00001',
        address: '14 MG Road, Bengaluru 560001',
        region: regions[0]?.metaValue ?? '',
        status: 'Active',
      });
    }

    styleHeaderRow(sheet, includeDumpRows);

    const lookupsSheet = workbook.addWorksheet('_Lookups', { state: 'hidden' });
    const statuses = ['Active', 'Inactive'];
    const maxLen = Math.max(regions.length, statuses.length, 1);
    for (let i = 0; i < maxLen; i++) {
      lookupsSheet.getRow(i + 1).values = [
        regions[i]?.metaValue ?? '',
        statuses[i] ?? '',
      ];
    }

    const regionCol = includeDumpRows ? 'J' : 'I';
    const statusCol = includeDumpRows ? 'K' : 'J';
    for (let rowIdx = 2; rowIdx <= 1000; rowIdx++) {
      if (regions.length > 0) {
        sheet.getCell(`${regionCol}${rowIdx}`).dataValidation = {
          type: 'list',
          allowBlank: false,
          formulae: [`'_Lookups'!$A$1:$A$${regions.length}`],
          showErrorMessage: true,
        };
      }
      sheet.getCell(`${statusCol}${rowIdx}`).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: ["'_Lookups'!$B$1:$B$2"],
        showErrorMessage: true,
      };
    }

    const arrayBuffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(arrayBuffer);
  }

  /**
   * Strict All-or-Nothing Atomic Bulk Upload / Dump Update for Dealers.
   */
  async bulkUpsertFromBuffer(
    brandId: string,
    fileBuffer: Buffer,
  ): Promise<BulkImportResultDto> {
    const rawRows = parseSpreadsheetRows(fileBuffer);
    const supabase = this.requestSupabase.getClient();

    const [{ data: existingRows, error: existingErr }, activeRegions] =
      await Promise.all([
        supabase
          .from('dealers')
          .select('id, code, email, phone')
          .eq('brand_id', brandId)
          .returns<
            Array<{
              id: string;
              code: string;
              email: string | null;
              phone: string | null;
            }>
          >(),
        this.metadataService.getActiveItemsByKey(brandId, 'REGION'),
      ]);

    if (existingErr) {
      throw new BadRequestException(
        `Failed to load existing dealers for validation: ${existingErr.message}`,
      );
    }

    const existingById = new Map<
      string,
      { id: string; code: string; email: string | null; phone: string | null }
    >();
    const existingByCodeLower = new Map<string, string>();
    const existingByEmailLower = new Map<string, string>();
    const existingByPhone = new Map<string, string>();

    for (const row of existingRows ?? []) {
      existingById.set(row.id.toLowerCase(), row);
      existingByCodeLower.set(row.code.trim().toLowerCase(), row.id);
      if (row.email?.trim()) {
        existingByEmailLower.set(row.email.trim().toLowerCase(), row.id);
      }
      if (row.phone?.trim()) {
        existingByPhone.set(row.phone.trim(), row.id);
      }
    }

    const regionLookup = buildMetadataNameLookup(activeRegions);

    const seenIdsInFile = new Set<string>();
    const seenCodesInFile = new Set<string>();
    const seenEmailsInFile = new Set<string>();
    const seenPhonesInFile = new Set<string>();
    const errors: BulkImportErrorDto[] = [];
    const atomicPayloads: Array<Record<string, unknown>> = [];

    rawRows.forEach((rawRow, idx) => {
      const rowNumber = idx + 2;
      const normalized = normalizeSheetRowKeys(rawRow);

      const rawId = readCellString(normalized, ['id']);
      const code = readCellString(normalized, ['code', 'dealercode']);
      const name = readCellString(normalized, ['name', 'dealername']);
      const companyName = readCellString(normalized, ['companyname', 'company']);
      const businessType = readCellString(normalized, ['businesstype']);
      const customerType = readCellString(normalized, ['customertype']);
      const email = readCellString(normalized, ['email']);
      const phone = readCellString(normalized, ['phone', 'mobile']);
      const address = readCellString(normalized, ['address', 'pickupaddress']);
      const rawRegion = readCellString(normalized, ['region']);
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
                message: `Dealer ID "${rawId}" does not exist in this brand`,
              });
            } else {
              matchedTargetId = found.id;
            }
          }
        }
      }

      if (code) {
        if (code.length > 64) {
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
            const ownerId = existingByCodeLower.get(lowerCode);
            if (!rawId && ownerId) {
              matchedTargetId = ownerId;
            } else if (rawId && ownerId && ownerId !== matchedTargetId) {
              errors.push({
                rowNumber,
                column: 'Code',
                value: code,
                message: `Dealer Code "${code}" already belongs to another dealer`,
              });
            }
          }
        }
      }

      if (!name || name.length < 2) {
        errors.push({
          rowNumber,
          column: 'Name',
          value: name,
          message: 'Name is required (minimum 2 characters)',
        });
      }

      if (!email) {
        errors.push({
          rowNumber,
          column: 'Email',
          value: '',
          message: 'Email is required',
        });
      } else if (!isValidEmail(email)) {
        errors.push({
          rowNumber,
          column: 'Email',
          value: email,
          message: 'Enter a valid email address',
        });
      } else {
        const lowerEmail = email.toLowerCase();
        if (seenEmailsInFile.has(lowerEmail)) {
          errors.push({
            rowNumber,
            column: 'Email',
            value: email,
            message: `Duplicate Email "${email}" in uploaded file`,
          });
        } else {
          seenEmailsInFile.add(lowerEmail);
          const ownerId = existingByEmailLower.get(lowerEmail);
          if (ownerId && ownerId !== matchedTargetId) {
            errors.push({
              rowNumber,
              column: 'Email',
              value: email,
              message: `Email "${email}" is already used by another dealer in this brand`,
            });
          }
        }
      }

      if (phone) {
        if (seenPhonesInFile.has(phone)) {
          errors.push({
            rowNumber,
            column: 'Phone',
            value: phone,
            message: `Duplicate Phone "${phone}" in uploaded file`,
          });
        } else {
          seenPhonesInFile.add(phone);
          const ownerId = existingByPhone.get(phone);
          if (ownerId && ownerId !== matchedTargetId) {
            errors.push({
              rowNumber,
              column: 'Phone',
              value: phone,
              message: `Phone "${phone}" is already used by another dealer in this brand`,
            });
          }
        }
      }

      if (!address || address.length < 5) {
        errors.push({
          rowNumber,
          column: 'Address',
          value: address,
          message: 'Address is required (minimum 5 characters)',
        });
      }

      let regionId = '';
      if (!rawRegion) {
        errors.push({
          rowNumber,
          column: 'Region',
          value: '',
          message: 'Region is required',
        });
      } else {
        const matched = matchMetadataByLabel(regionLookup, rawRegion);
        if (!matched) {
          errors.push({
            rowNumber,
            column: 'Region',
            value: rawRegion,
            message: `Region "${rawRegion}" does not match any active brand Region metadata`,
          });
        } else {
          regionId = matched.id;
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

      atomicPayloads.push({
        id: matchedTargetId,
        code: code || null,
        name,
        company_name: companyName || null,
        business_type: businessType || null,
        customer_type: customerType || null,
        email: email.toLowerCase(),
        phone: phone || null,
        address,
        region_id: regionId,
        status,
      });
    });

    if (errors.length > 0) {
      throwBulkValidationFailure(errors);
    }

    const { data: rpcResult, error: rpcErr } = await supabase.rpc(
      'bulk_atomic_upsert_dealers',
      {
        p_brand_id: brandId,
        p_rows: atomicPayloads,
      },
    );

    if (rpcErr || !rpcResult) {
      throw new BadRequestException(
        `Atomic bulk dealer import failed: ${rpcErr?.message ?? 'Unknown error'}`,
      );
    }

    return rpcResult as BulkImportResultDto;
  }

  private async generateNextDealerCode(brandId: string): Promise<string> {
    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase.rpc('generate_next_dealer_code', {
      p_brand_id: brandId,
    });

    if (error || typeof data !== 'string' || !data) {
      throw new BadRequestException(
        `Failed to generate dealer code: ${error?.message ?? 'empty sequence value'}`,
      );
    }

    return data;
  }

  private throwFormattedDealerDbError(
    error: { code?: string; message: string },
    op: 'create' | 'update',
  ): never {
    if (error.code === '23505') {
      const lower = error.message.toLowerCase();
      if (lower.includes('email')) {
        throw new ConflictException(
          'A dealer with this email address already exists in this brand',
        );
      }
      if (lower.includes('phone')) {
        throw new ConflictException(
          'A dealer with this phone number already exists in this brand',
        );
      }
      throw new ConflictException(
        'A dealer with this Code already exists in this brand',
      );
    }
    throw new BadRequestException(`Failed to ${op} dealer: ${error.message}`);
  }

  private async enrichRegionLabels(
    brandId: string,
    rows: DealerRow[],
  ): Promise<DealerRecord[]> {
    const regionIds = rows.map((r) => r.region_id);
    const labelMap = await this.metadataService.getItemsByIds(brandId, regionIds);
    return rows.map((row) =>
      this.mapRow(row, labelMap.get(row.region_id)?.metaValue ?? null),
    );
  }

  private mapRow(row: DealerRow, regionLabel: string | null): DealerRecord {
    return {
      id: row.id,
      brandId: row.brand_id,
      code: row.code,
      name: row.name,
      companyName: row.company_name,
      businessType: row.business_type,
      customerType: row.customer_type,
      email: row.email,
      phone: row.phone,
      address: row.address,
      regionId: row.region_id,
      regionLabel,
      status: row.status !== false,
      legacyMongoId: row.legacy_mongo_id,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}
