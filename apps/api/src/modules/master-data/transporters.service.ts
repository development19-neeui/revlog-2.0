import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  BulkImportErrorDto,
  BulkImportResultDto,
  TransporterRecord,
  TransporterRegionSummary,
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
import type {
  CreateTransporterDto,
  UpdateTransporterDto,
} from './dto/transporters.dto';
import { MetadataService } from './metadata.service';

interface TransporterRow {
  id: string;
  brand_id: string;
  code: string;
  name: string;
  region_ids: string[];
  email: string;
  phone: string | null;
  requirements: Record<string, unknown> | null;
  status: boolean;
  legacy_mongo_id: string | null;
  created_at: string;
  updated_at: string;
}

export const TRANSPORTER_TEMPLATE_HEADERS = [
  'Code',
  'Name',
  'Email',
  'Phone',
  'Regions',
  'Requirements',
  'Status',
] as const;

export const TRANSPORTER_DUMP_HEADERS = [
  'ID',
  ...TRANSPORTER_TEMPLATE_HEADERS,
] as const;

@Injectable()
export class TransportersService {
  constructor(
    private readonly requestSupabase: RequestSupabaseService,
    private readonly metadataService: MetadataService,
  ) {}

  async list(
    brandId: string,
    search?: string,
    regionId?: string,
    status?: string,
  ): Promise<TransporterRecord[]> {
    const supabase = this.requestSupabase.getClient();
    let query = supabase
      .from('transporters')
      .select('*')
      .eq('brand_id', brandId)
      .order('name', { ascending: true });

    const trimmedRegionId = regionId?.trim();
    if (trimmedRegionId) {
      query = query.contains('region_ids', [trimmedRegionId]);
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
        `code.ilike.%${escaped}%,name.ilike.%${escaped}%,email.ilike.%${escaped}%,phone.ilike.%${escaped}%`,
      );
    }

    const { data, error } = await query.returns<TransporterRow[]>();
    if (error) {
      throw new BadRequestException(`Failed to fetch transporters: ${error.message}`);
    }

    return this.enrichRegionLabels(brandId, data ?? []);
  }

  async create(
    brandId: string,
    dto: CreateTransporterDto,
  ): Promise<TransporterRecord> {
    const validatedRegions = await this.validateActiveRegionIds(
      brandId,
      dto.regionIds,
    );
    const normalizedEmail = dto.email.trim().toLowerCase();
    const trimmedName = dto.name.trim();
    const trimmedPhone = dto.phone?.trim() || null;
    const manualCode = dto.code?.trim();
    const code = manualCode || (await this.generateNextTransporterCode(brandId));

    await this.provisionTransporterUser(
      brandId,
      normalizedEmail,
      trimmedName,
      trimmedPhone,
    );

    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase
      .from('transporters')
      .insert({
        brand_id: brandId,
        code,
        name: trimmedName,
        region_ids: validatedRegions.map((r) => r.id),
        email: normalizedEmail,
        phone: trimmedPhone,
        requirements: dto.requirements ?? {},
        status: dto.status ?? true,
      })
      .select('*')
      .single<TransporterRow>();

    if (error) {
      this.throwFormattedTransporterDbError(error, 'create');
    }

    return this.mapRow(data, validatedRegions);
  }

  async update(
    brandId: string,
    id: string,
    dto: UpdateTransporterDto,
  ): Promise<TransporterRecord> {
    const supabase = this.requestSupabase.getClient();
    const { data: existing, error: fetchError } = await supabase
      .from('transporters')
      .select('*')
      .eq('brand_id', brandId)
      .eq('id', id)
      .maybeSingle<TransporterRow>();

    if (fetchError) {
      throw new BadRequestException(`Failed to load transporter: ${fetchError.message}`);
    }
    if (!existing) {
      throw new NotFoundException(`Transporter ${id} not found`);
    }

    const nextEmail = dto.email
      ? dto.email.trim().toLowerCase()
      : existing.email.toLowerCase();
    const nextName = dto.name ? dto.name.trim() : existing.name;
    const nextPhone =
      dto.phone !== undefined ? dto.phone?.trim() || null : existing.phone;

    const updatePayload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (dto.code !== undefined) {
      const trimmedCode = dto.code.trim();
      if (!trimmedCode) {
        throw new BadRequestException('Transporter Code cannot be blank');
      }
      updatePayload['code'] = trimmedCode;
    }
    if (dto.name !== undefined) {
      updatePayload['name'] = nextName;
    }
    if (dto.email !== undefined) {
      updatePayload['email'] = nextEmail;
    }
    if (dto.phone !== undefined) {
      updatePayload['phone'] = nextPhone;
    }
    if (dto.requirements !== undefined) {
      updatePayload['requirements'] = dto.requirements;
    }
    if (dto.regionIds !== undefined) {
      const validated = await this.validateActiveRegionIds(brandId, dto.regionIds);
      updatePayload['region_ids'] = validated.map((r) => r.id);
    }
    if (dto.status !== undefined) {
      updatePayload['status'] = dto.status;
    }

    await this.provisionTransporterUser(brandId, nextEmail, nextName, nextPhone);

    const { data: updated, error: updateError } = await supabase
      .from('transporters')
      .update(updatePayload)
      .eq('brand_id', brandId)
      .eq('id', id)
      .select('*')
      .single<TransporterRow>();

    if (updateError) {
      this.throwFormattedTransporterDbError(updateError, 'update');
    }

    const [enriched] = await this.enrichRegionLabels(brandId, [updated]);
    return enriched;
  }

  async remove(brandId: string, id: string): Promise<{ deleted: true; id: string }> {
    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase
      .from('transporters')
      .delete()
      .eq('brand_id', brandId)
      .eq('id', id)
      .select('id')
      .maybeSingle<{ id: string }>();

    if (error) {
      throw new BadRequestException(`Failed to delete transporter: ${error.message}`);
    }
    if (!data) {
      throw new NotFoundException(`Transporter ${id} not found`);
    }

    return { deleted: true, id: data.id };
  }

  async generateTemplateWorkbook(brandId: string): Promise<Buffer> {
    return this.buildTransportersWorkbook(brandId, false);
  }

  async generateDumpWorkbook(brandId: string): Promise<Buffer> {
    return this.buildTransportersWorkbook(brandId, true);
  }

  private async buildTransportersWorkbook(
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

    const sheet = workbook.addWorksheet('Transporters');
    if (includeDumpRows) {
      sheet.columns = [
        { header: 'ID', key: 'id', width: 38 },
        { header: 'Code', key: 'code', width: 18 },
        { header: 'Name', key: 'name', width: 28 },
        { header: 'Email', key: 'email', width: 30 },
        { header: 'Phone', key: 'phone', width: 18 },
        { header: 'Regions', key: 'regions', width: 34 },
        { header: 'Requirements', key: 'requirements', width: 36 },
        { header: 'Status', key: 'status', width: 14 },
      ];

      const carriers = await this.list(brandId);
      for (const c of carriers) {
        const reqNotes =
          typeof c.requirements['notes'] === 'string'
            ? c.requirements['notes']
            : Object.keys(c.requirements).length > 0
              ? JSON.stringify(c.requirements)
              : '';
        sheet.addRow({
          id: c.id,
          code: c.code,
          name: c.name,
          email: c.email,
          phone: c.phone ?? '',
          regions: c.regionLabels.map((r) => r.label).join(', '),
          requirements: reqNotes,
          status: c.status ? 'Active' : 'Inactive',
        });
      }
    } else {
      sheet.columns = [
        { header: 'Code', key: 'code', width: 18 },
        { header: 'Name', key: 'name', width: 28 },
        { header: 'Email', key: 'email', width: 30 },
        { header: 'Phone', key: 'phone', width: 18 },
        { header: 'Regions', key: 'regions', width: 34 },
        { header: 'Requirements', key: 'requirements', width: 36 },
        { header: 'Status', key: 'status', width: 14 },
      ];
      const sampleRegions = regions
        .slice(0, 2)
        .map((r) => r.metaValue)
        .join(', ');
      sheet.addRow({
        code: '',
        name: 'Blue Dart Express',
        email: 'dispatch@bluedart.example.com',
        phone: '+91 80000 12345',
        regions: sampleRegions || 'North, South',
        requirements: 'Covered Van required',
        status: 'Active',
      });
    }

    styleHeaderRow(sheet, includeDumpRows);

    const lookupsSheet = workbook.addWorksheet('_Lookups', { state: 'hidden' });
    lookupsSheet.getRow(1).values = ['Active'];
    lookupsSheet.getRow(2).values = ['Inactive'];

    const statusCol = includeDumpRows ? 'H' : 'G';
    for (let rowIdx = 2; rowIdx <= 1000; rowIdx++) {
      sheet.getCell(`${statusCol}${rowIdx}`).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: ["'_Lookups'!$A$1:$A$2"],
        showErrorMessage: true,
      };
    }

    // Visible `Valid Regions` reference sheet so users copy exact active region names
    const validRegionsSheet = workbook.addWorksheet('Valid Regions');
    validRegionsSheet.columns = [
      { header: 'Active Region Name (Copy Comma-Separated into Regions Column)', key: 'name', width: 58 },
    ];
    validRegionsSheet.getRow(1).font = { bold: true };
    for (const reg of regions) {
      validRegionsSheet.addRow({ name: reg.metaValue });
    }

    const arrayBuffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(arrayBuffer);
  }

  /**
   * Strict All-or-Nothing Atomic Bulk Upload / Dump Update for Transporters.
   * Rejects the entire file if ANY row has an invalid field, comma-separated region, or duplicate.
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
          .from('transporters')
          .select('id, code, email, phone')
          .eq('brand_id', brandId)
          .returns<
            Array<{
              id: string;
              code: string;
              email: string;
              phone: string | null;
            }>
          >(),
        this.metadataService.getActiveItemsByKey(brandId, 'REGION'),
      ]);

    if (existingErr) {
      throw new BadRequestException(
        `Failed to load existing transporters for validation: ${existingErr.message}`,
      );
    }

    const existingById = new Map<
      string,
      { id: string; code: string; email: string; phone: string | null }
    >();
    const existingByCodeLower = new Map<string, string>();
    const existingByEmailLower = new Map<string, string>();
    const existingByPhone = new Map<string, string>();

    for (const row of existingRows ?? []) {
      existingById.set(row.id.toLowerCase(), row);
      existingByCodeLower.set(row.code.trim().toLowerCase(), row.id);
      existingByEmailLower.set(row.email.trim().toLowerCase(), row.id);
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
      const code = readCellString(normalized, ['code', 'transportercode']);
      const name = readCellString(normalized, ['name', 'transportername', 'carrier']);
      const email = readCellString(normalized, ['email']);
      const phone = readCellString(normalized, ['phone', 'mobile']);
      const rawRegions = readCellString(normalized, ['regions', 'region']);
      const rawRequirements = readCellString(normalized, ['requirements', 'notes']);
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
                message: `Transporter ID "${rawId}" does not exist in this brand`,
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
                message: `Transporter Code "${code}" already belongs to another carrier`,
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
          message: 'Enter a valid Google Sign-In email address',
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
              message: `Email "${email}" is already used by another transporter in this brand`,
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
              message: `Phone "${phone}" is already used by another transporter in this brand`,
            });
          }
        }
      }

      const resolvedRegionIds: string[] = [];
      if (!rawRegions) {
        errors.push({
          rowNumber,
          column: 'Regions',
          value: '',
          message: 'Enter at least one active Region (comma-separated)',
        });
      } else {
        const tokens = rawRegions
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean);
        if (tokens.length === 0) {
          errors.push({
            rowNumber,
            column: 'Regions',
            value: rawRegions,
            message: 'Enter at least one active Region (comma-separated)',
          });
        } else {
          const invalidTokens: string[] = [];
          const seenRegionId = new Set<string>();
          for (const token of tokens) {
            const matched = matchMetadataByLabel(regionLookup, token);
            if (!matched) {
              invalidTokens.push(token);
            } else if (!seenRegionId.has(matched.id)) {
              seenRegionId.add(matched.id);
              resolvedRegionIds.push(matched.id);
            }
          }
          if (invalidTokens.length > 0) {
            errors.push({
              rowNumber,
              column: 'Regions',
              value: rawRegions,
              message: `Invalid or inactive region(s): ${invalidTokens.join(', ')}. Check the "Valid Regions" sheet.`,
            });
          }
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

      const requirements = rawRequirements ? { notes: rawRequirements } : {};

      atomicPayloads.push({
        id: matchedTargetId,
        code: code || null,
        name,
        email: email.toLowerCase(),
        phone: phone || null,
        region_ids: resolvedRegionIds,
        requirements,
        status,
      });
    });

    if (errors.length > 0) {
      throwBulkValidationFailure(errors);
    }

    const { data: rpcResult, error: rpcErr } = await supabase.rpc(
      'bulk_atomic_upsert_transporters',
      {
        p_brand_id: brandId,
        p_rows: atomicPayloads,
      },
    );

    if (rpcErr || !rpcResult) {
      if (rpcErr?.code === '23505') {
        throw new ConflictException(rpcErr.message);
      }
      throw new BadRequestException(
        `Atomic bulk transporter import failed: ${rpcErr?.message ?? 'Unknown error'}`,
      );
    }

    return rpcResult as BulkImportResultDto;
  }

  private async generateNextTransporterCode(brandId: string): Promise<string> {
    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase.rpc('generate_next_transporter_code', {
      p_brand_id: brandId,
    });

    if (error || typeof data !== 'string' || !data) {
      throw new BadRequestException(
        `Failed to generate transporter code: ${error?.message ?? 'empty sequence value'}`,
      );
    }

    return data;
  }

  private throwFormattedTransporterDbError(
    error: { code?: string; message: string },
    op: 'create' | 'update',
  ): never {
    if (error.code === '23505') {
      const lower = error.message.toLowerCase();
      if (lower.includes('email')) {
        throw new ConflictException(
          'A transporter with this email address already exists in this brand',
        );
      }
      if (lower.includes('phone')) {
        throw new ConflictException(
          'A transporter with this phone number already exists in this brand',
        );
      }
      throw new ConflictException(
        'A transporter with this Code already exists in this brand',
      );
    }
    throw new BadRequestException(`Failed to ${op} transporter: ${error.message}`);
  }

  private async provisionTransporterUser(
    brandId: string,
    email: string,
    fullName: string,
    phone: string | null,
  ): Promise<void> {
    const supabase = this.requestSupabase.getClient();
    const { error } = await supabase.rpc('provision_transporter_account', {
      p_brand_id: brandId,
      p_email: email,
      p_full_name: fullName,
      p_phone: phone,
    });

    if (error) {
      if (error.code === '42501') {
        throw new ForbiddenException(error.message);
      }
      if (error.code === '23505') {
        throw new ConflictException(error.message);
      }
      throw new BadRequestException(
        `Failed to provision Transporter account: ${error.message}`,
      );
    }
  }

  private async validateActiveRegionIds(
    brandId: string,
    inputRegionIds: string[],
  ): Promise<TransporterRegionSummary[]> {
    const dedupedIds = Array.from(
      new Set(inputRegionIds.map((id) => id.trim()).filter(Boolean)),
    );
    if (dedupedIds.length === 0) {
      throw new BadRequestException(
        'Select at least one active region for the transporter',
      );
    }

    const activeRegions = await this.metadataService.getActiveItemsByKey(
      brandId,
      'REGION',
    );
    const activeById = new Map(
      activeRegions.map((r) => [r.id, { id: r.id, label: r.metaValue }]),
    );

    const invalidIds = dedupedIds.filter((id) => !activeById.has(id));
    if (invalidIds.length > 0) {
      throw new BadRequestException(
        `Unknown or inactive region UUID(s): ${invalidIds.join(', ')}. Configure active Regions under /admin/metadata first.`,
      );
    }

    return dedupedIds.map((id) => activeById.get(id)!);
  }

  private async enrichRegionLabels(
    brandId: string,
    rows: TransporterRow[],
  ): Promise<TransporterRecord[]> {
    const allIds: string[] = [];
    for (const r of rows) {
      for (const id of r.region_ids ?? []) {
        allIds.push(id);
      }
    }

    const labelMap = await this.metadataService.getItemsByIds(brandId, allIds);

    return rows.map((row) => {
      const regionIds = row.region_ids ?? [];
      const regionLabels: TransporterRegionSummary[] = regionIds.map((id) => ({
        id,
        label: labelMap.get(id)?.metaValue ?? id,
      }));
      return this.mapRow(row, regionLabels);
    });
  }

  private mapRow(
    row: TransporterRow,
    regionLabels: TransporterRegionSummary[],
  ): TransporterRecord {
    return {
      id: row.id,
      brandId: row.brand_id,
      code: row.code,
      name: row.name,
      regionIds: row.region_ids ?? [],
      regionLabels,
      email: row.email,
      phone: row.phone,
      requirements: row.requirements ?? {},
      status: row.status !== false,
      legacyMongoId: row.legacy_mongo_id,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}
