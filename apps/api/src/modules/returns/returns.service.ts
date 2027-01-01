import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import {
  TRACKER_DEALER_SEARCH_LIMIT,
  TRACKER_PRODUCT_SEARCH_LIMIT,
  type BulkItemErrorDto,
  type BulkItemValidationResultDto,
  type CreateReturnTicketDto,
  type MetadataKey,
  type ReturnLineItemCreatedDto,
  type ReturnTicketCreatedDto,
  type ReturnTicketStage,
  type TrackerCreateOptionsDto,
  type TrackerDealerOptionDto,
  type TrackerProductOptionDto,
  type TrackerReturnValueSlabOptionDto,
  type ValidatedBulkLineItemDto,
} from '@revlog/shared-types';
import * as ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import { RequestSupabaseService } from '../../database/supabase-user-client.factory';
import { DoaService, matchReturnValueSlab } from '../doa/doa.service';
import {
  MAX_BULK_IMPORT_ROWS,
  normalizeSheetRowKeys,
  readCellString,
} from '../master-data/bulk-excel.util';
import {
  MetadataService,
  parseReturnValueSlab,
  type MetadataDependencyChecker,
} from '../master-data/metadata.service';

interface ActiveDealerRow {
  id: string;
  brand_id: string;
  code: string;
  name: string;
  company_name: string | null;
  address: string;
  phone: string | null;
  email: string | null;
  region_id: string;
  status: boolean;
}

interface ActiveProductRow {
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
}

interface MetadataRow {
  id: string;
  brand_id: string;
  meta_key: MetadataKey;
  meta_value: string;
  parent_id: string | null;
  meta: Record<string, unknown> | null;
  is_active: boolean;
}

interface InsertedReturnTicketRow {
  id: string;
  brand_id: string;
  return_code: string;
  dealer_id: string;
  region_id: string;
  return_type_id: string;
  return_reason_id: string;
  return_sub_reason_id: string | null;
  purchase_duration_id: string | null;
  return_value_slab_id: string | null;
  description: string | null;
  calculated_value: number | string;
  initial_value: number | string;
  is_direct_to_warehouse: boolean;
  current_stage: ReturnTicketStage;
  assigned_user_id: string | null;
  created_by: string;
  created_at: string;
}

interface InsertedReturnLineItemRow {
  id: string;
  ticket_id: string;
  brand_id: string;
  product_id: string;
  product_code: string;
  product_name: string;
  unit_price_snapshot: number | string;
  invoice_number: string | null;
  invoice_date: string | null;
  is_excess_item: boolean;
  init_total_qty: number;
  init_ok_qty: number;
  init_scrap_qty: number;
  init_damaged_qty: number;
  insp_total_qty: number | null;
  insp_ok_qty: number | null;
  insp_scrap_qty: number | null;
  insp_damaged_qty: number | null;
}

/**
 * Step 5 Metadata Delete-Protection Checker (`return_tickets`).
 * Blocks deleting any metadata UUID referenced by a return ticket with 409 Conflict:
 * "There are records found or linked to this metadata so it cannot be deleted".
 */
export const RETURN_TICKETS_METADATA_DEPENDENCY_CHECKER: MetadataDependencyChecker =
  {
    source: 'returnTickets',
    countReferences: async (supabase, brandId, metadataId) => {
      const { count, error } = await supabase
        .from('return_tickets')
        .select('id', { count: 'exact', head: true })
        .eq('brand_id', brandId)
        .or(
          `region_id.eq.${metadataId},return_type_id.eq.${metadataId},return_reason_id.eq.${metadataId},return_sub_reason_id.eq.${metadataId},purchase_duration_id.eq.${metadataId},return_value_slab_id.eq.${metadataId}`,
        );

      if (error) {
        throw new BadRequestException(
          `Failed to check return ticket metadata references: ${error.message}`,
        );
      }

      return count ?? 0;
    },
  };

export function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Derives 2-char uppercase alphanumeric `RETURN_TYPE` code:
 * 1. `meta.short_code` if valid 2-char alphanumeric (`^[A-Z0-9]{2}$`)
 * 2. First letter of first two alphanumeric words if multi-word (e.g., "Stock Clearance" -> "SC")
 * 3. First two alphanumeric characters of single word (e.g., "Warranty" -> "WA", "FOC" -> "FO"), padded with "X" if 1 char
 */
export function deriveReturnTypeShortCode(
  metaValue: string,
  meta?: Record<string, unknown> | null,
): string {
  const customShort = meta?.['short_code'];
  if (typeof customShort === 'string') {
    const cleaned = customShort.trim().toUpperCase();
    if (/^[A-Z0-9]{2}$/.test(cleaned)) {
      return cleaned;
    }
  }

  const words = metaValue
    .trim()
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter((token) => token.length > 0);

  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`;
  }

  if (words.length === 1) {
    return words[0].slice(0, 2).padEnd(2, 'X');
  }

  return 'RT';
}

/**
 * Pure reference formatter matching PostgreSQL `next_return_code(p_brand_id, p_return_type_code)`:
 * `{BRAND_3}-{RETURN_TYPE_2}-{YYYYMMDD}-{COUNTER}` (3-digit zero-padded, auto-expanding to 4+ digits).
 */
export function formatDailyReturnCode(
  brandCode: string,
  returnTypeCode: string,
  dateYyyyMmDd: string,
  sequenceNumber: number,
): string {
  const cleanBrand = brandCode
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '')
    .slice(0, 3)
    .padEnd(3, 'X');
  const cleanType = returnTypeCode
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '')
    .slice(0, 2)
    .padEnd(2, 'X');
  const seqStr = String(Math.max(1, Math.trunc(sequenceNumber)));
  const paddedSeq = seqStr.padStart(Math.max(3, seqStr.length), '0');
  return `${cleanBrand}-${cleanType}-${dateYyyyMmDd}-${paddedSeq}`;
}

/**
 * Strictly validates an ISO calendar date string (`YYYY-MM-DD`), rejecting
 * non-existent calendar dates like `2026-02-30`.
 */
export function parseStrictIsoDate(raw: string): string | null {
  const trimmed = raw.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1990 || year > 2100) {
    return null;
  }

  const utc = new Date(Date.UTC(year, month - 1, day));
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() + 1 !== month ||
    utc.getUTCDate() !== day
  ) {
    return null;
  }

  return trimmed;
}

function parseBulkItemSpreadsheetRows(
  fileBuffer: Buffer,
): Array<Record<string, unknown>> {
  if (!fileBuffer || fileBuffer.length === 0) {
    throw new BadRequestException('Uploaded Excel file is empty');
  }

  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(fileBuffer, { type: 'buffer', cellDates: true });
  } catch {
    throw new BadRequestException(
      'Unable to parse spreadsheet. Please upload a valid .xlsx, .xls, or .csv file.',
    );
  }

  const ignoredSheets = new Set(['_Lookups', 'Instructions', 'Valid Regions']);
  const targetSheetName =
    workbook.SheetNames.find((name) => !ignoredSheets.has(name)) ??
    workbook.SheetNames[0];

  if (!targetSheetName) {
    throw new BadRequestException('Spreadsheet contains no worksheets');
  }

  const worksheet = workbook.Sheets[targetSheetName];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, {
    defval: '',
    raw: true,
  });

  const normalizedRows = rawRows.map((row) => {
    const converted: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(row)) {
      if (val instanceof Date && !Number.isNaN(val.getTime())) {
        const y = val.getUTCFullYear();
        const m = String(val.getUTCMonth() + 1).padStart(2, '0');
        const d = String(val.getUTCDate()).padStart(2, '0');
        converted[key] = `${y}-${m}-${d}`;
      } else {
        converted[key] = val;
      }
    }
    return converted;
  });

  const nonEmptyRows = normalizedRows.filter((row) =>
    Object.values(row).some((val) => String(val ?? '').trim().length > 0),
  );

  if (nonEmptyRows.length === 0) {
    throw new BadRequestException('Spreadsheet has no data rows below the header');
  }
  if (nonEmptyRows.length > MAX_BULK_IMPORT_ROWS) {
    throw new BadRequestException(
      `Maximum ${MAX_BULK_IMPORT_ROWS} rows allowed per bulk upload`,
    );
  }

  return nonEmptyRows;
}

function parseNonNegativeIntCell(raw: string, allowBlankZero: boolean): number | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return allowBlankZero ? 0 : null;
  }
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > 1_000_000) {
    return null;
  }
  return parsed;
}

function sanitizePostgrestSearchTerm(raw?: string): string {
  return (raw ?? '')
    .trim()
    .replace(/[%_,()*\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function scoreDealerSearchMatch(
  row: Pick<ActiveDealerRow, 'code' | 'name' | 'company_name' | 'address'>,
  queryLower: string,
): number {
  const code = row.code.toLowerCase();
  const name = row.name.toLowerCase();
  const company = (row.company_name ?? '').toLowerCase();
  if (code === queryLower) return 0;
  if (name === queryLower) return 1;
  if (code.startsWith(queryLower)) return 2;
  if (name.startsWith(queryLower)) return 3;
  if (code.includes(queryLower)) return 4;
  if (name.includes(queryLower)) return 5;
  if (company.includes(queryLower)) return 6;
  return 7;
}

function scoreProductSearchMatch(
  row: Pick<ActiveProductRow, 'code' | 'name'>,
  queryLower: string,
): number {
  const code = row.code.toLowerCase();
  const name = row.name.toLowerCase();
  if (code === queryLower) return 0;
  if (name === queryLower) return 1;
  if (code.startsWith(queryLower)) return 2;
  if (name.startsWith(queryLower)) return 3;
  if (code.includes(queryLower)) return 4;
  return 5;
}

@Injectable()
export class ReturnsService {
  constructor(
    private readonly requestSupabase: RequestSupabaseService,
    private readonly metadataService: MetadataService,
    private readonly doaService: DoaService,
  ) {}

  async getCreateOptions(brandId: string): Promise<TrackerCreateOptionsDto> {
    const [groupAliases, allActiveMetadata] = await Promise.all([
      this.metadataService.listGroupSettings(brandId),
      this.metadataService.list(brandId, undefined, undefined, false),
    ]);

    const returnTypes = allActiveMetadata.filter(
      (m) => m.metaKey === 'RETURN_TYPE',
    );
    const returnReasons = allActiveMetadata.filter(
      (m) => m.metaKey === 'RETURN_REASON',
    );
    const returnSubReasons = allActiveMetadata.filter(
      (m) => m.metaKey === 'RETURN_SUB_REASON',
    );
    const purchaseDurations = allActiveMetadata.filter(
      (m) => m.metaKey === 'PURCHASE_DURATION',
    );

    const returnValueSlabs: TrackerReturnValueSlabOptionDto[] = [];
    for (const item of allActiveMetadata) {
      if (item.metaKey !== 'RETURN_VALUE') {
        continue;
      }
      const parsed = parseReturnValueSlab(item.meta);
      returnValueSlabs.push({
        id: item.id,
        label: item.metaValue,
        minValue: parsed.min_value,
        maxValue: parsed.max_value,
      });
    }
    returnValueSlabs.sort((a, b) => a.minValue - b.minValue);

    return {
      groupAliases,
      returnTypes,
      returnReasons,
      returnSubReasons,
      purchaseDurations,
      returnValueSlabs,
    };
  }

  async searchActiveDealers(
    brandId: string,
    rawQuery?: string,
    rawLimit = TRACKER_DEALER_SEARCH_LIMIT,
  ): Promise<TrackerDealerOptionDto[]> {
    const safeLimit =
      Number.isFinite(rawLimit) && rawLimit > 0
        ? Math.min(Math.floor(rawLimit), 25)
        : TRACKER_DEALER_SEARCH_LIMIT;
    const sanitized = sanitizePostgrestSearchTerm(rawQuery);

    const supabase = this.requestSupabase.getClient();
    let query = supabase
      .from('dealers')
      .select(
        'id, brand_id, code, name, company_name, address, phone, email, region_id, status',
      )
      .eq('brand_id', brandId)
      .eq('status', true);

    if (sanitized) {
      query = query
        .or(
          `code.ilike.%${sanitized}%,name.ilike.%${sanitized}%,company_name.ilike.%${sanitized}%,address.ilike.%${sanitized}%`,
        )
        .order('name', { ascending: true })
        .limit(Math.max(safeLimit * 3, 25));
    } else {
      query = query.order('name', { ascending: true }).limit(safeLimit);
    }

    const { data, error } = await query.returns<ActiveDealerRow[]>();
    if (error) {
      throw new BadRequestException(
        `Failed to search active dealers: ${error.message}`,
      );
    }

    let rows = data ?? [];
    if (sanitized && rows.length > 0) {
      const qLower = sanitized.toLowerCase();
      rows = [...rows]
        .sort((a, b) => {
          const scoreDiff =
            scoreDealerSearchMatch(a, qLower) - scoreDealerSearchMatch(b, qLower);
          if (scoreDiff !== 0) {
            return scoreDiff;
          }
          return a.name.localeCompare(b.name);
        })
        .slice(0, safeLimit);
    } else {
      rows = rows.slice(0, safeLimit);
    }

    const regionIds = Array.from(
      new Set(rows.map((d) => d.region_id).filter(Boolean)),
    );
    const metaLookup = await this.metadataService.getItemsByIds(
      brandId,
      regionIds,
    );

    return rows.map((d) => ({
      id: d.id,
      code: d.code,
      name: d.name,
      companyName: d.company_name ?? null,
      address: d.address,
      phone: d.phone ?? null,
      email: d.email ?? null,
      regionId: d.region_id,
      regionLabel: metaLookup.get(d.region_id)?.metaValue ?? null,
    }));
  }

  async searchActiveProducts(
    brandId: string,
    rawQuery?: string,
    rawLimit = TRACKER_PRODUCT_SEARCH_LIMIT,
  ): Promise<TrackerProductOptionDto[]> {
    const safeLimit =
      Number.isFinite(rawLimit) && rawLimit > 0
        ? Math.min(Math.floor(rawLimit), 20)
        : TRACKER_PRODUCT_SEARCH_LIMIT;
    const sanitized = sanitizePostgrestSearchTerm(rawQuery);
    if (!sanitized) {
      return [];
    }

    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase
      .from('products')
      .select(
        'id, brand_id, code, name, description, price, status, product_type_id, product_group_id, product_category_id',
      )
      .eq('brand_id', brandId)
      .eq('status', true)
      .or(`code.ilike.%${sanitized}%,name.ilike.%${sanitized}%`)
      .order('code', { ascending: true })
      .limit(Math.max(safeLimit * 4, 20))
      .returns<ActiveProductRow[]>();

    if (error) {
      throw new BadRequestException(
        `Failed to search active products: ${error.message}`,
      );
    }

    const qLower = sanitized.toLowerCase();
    const topRows = [...(data ?? [])]
      .sort((a, b) => {
        const scoreDiff =
          scoreProductSearchMatch(a, qLower) - scoreProductSearchMatch(b, qLower);
        if (scoreDiff !== 0) {
          return scoreDiff;
        }
        return a.code.localeCompare(b.code);
      })
      .slice(0, safeLimit);

    const metaIds = new Set<string>();
    for (const p of topRows) {
      if (p.product_type_id) metaIds.add(p.product_type_id);
      if (p.product_group_id) metaIds.add(p.product_group_id);
      if (p.product_category_id) metaIds.add(p.product_category_id);
    }

    const metaLookup = await this.metadataService.getItemsByIds(
      brandId,
      Array.from(metaIds),
    );

    return topRows.map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      description: p.description ?? null,
      price: roundCurrency(Number(p.price ?? 0)),
      productTypeLabel: p.product_type_id
        ? (metaLookup.get(p.product_type_id)?.metaValue ?? null)
        : null,
      productGroupLabel: p.product_group_id
        ? (metaLookup.get(p.product_group_id)?.metaValue ?? null)
        : null,
      productCategoryLabel: p.product_category_id
        ? (metaLookup.get(p.product_category_id)?.metaValue ?? null)
        : null,
    }));
  }

  async generateBulkItemsTemplateWorkbook(brandId: string): Promise<Buffer> {
    const supabase = this.requestSupabase.getClient();
    const { data: sampleProducts } = await supabase
      .from('products')
      .select('code')
      .eq('brand_id', brandId)
      .eq('status', true)
      .order('code', { ascending: true })
      .limit(1)
      .returns<Array<{ code: string }>>();

    const sampleCode = sampleProducts?.[0]?.code ?? 'PRD-0001';

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'RevLog 2.0';
    workbook.created = new Date();

    const sheet = workbook.addWorksheet('Return Line Items');
    sheet.columns = [
      { header: 'Invoice Number', key: 'invoiceNumber', width: 22 },
      { header: 'Invoice Date (YYYY-MM-DD)', key: 'invoiceDate', width: 26 },
      { header: 'Product Code', key: 'productCode', width: 22 },
      { header: 'Total Return Quantity', key: 'totalQty', width: 22 },
      { header: 'OK Qty', key: 'okQty', width: 14 },
      { header: 'Scrap Qty', key: 'scrapQty', width: 14 },
      { header: 'Damaged Qty', key: 'damagedQty', width: 16 },
    ];

    const headerRow = sheet.getRow(1);
    headerRow.font = { bold: true };

    const instructionsSheet = workbook.addWorksheet('Instructions');
    instructionsSheet.columns = [
      { header: 'Column / Rule', key: 'rule', width: 30 },
      { header: 'Requirement & Sample', key: 'detail', width: 70 },
    ];
    instructionsSheet.getRow(1).font = { bold: true };
    instructionsSheet.addRows([
      {
        rule: 'Atomic Validation Policy',
        detail:
          'All rows are validated atomically. If any row contains an error, 0 items are imported until fixed.',
      },
      {
        rule: 'Invoice Number (Mandatory)',
        detail: 'Required non-empty invoice reference (e.g., INV-2026-1042).',
      },
      {
        rule: 'Invoice Date (Mandatory)',
        detail: 'Strict YYYY-MM-DD calendar format (e.g., 2026-12-15).',
      },
      {
        rule: 'Product Code (Mandatory — Plain Text)',
        detail: `Enter an ACTIVE Product Code from your brand catalog (e.g., ${sampleCode}). Validated against the database in batches on upload.`,
      },
      {
        rule: 'Quantity Sum Integrity (LP-07)',
        detail:
          'Total Return Quantity must be >= 1, and OK Qty + Scrap Qty + Damaged Qty MUST equal Total Return Quantity.',
      },
      {
        rule: 'Sample Valid Row',
        detail: `INV-2026-1042 | 2026-12-15 | ${sampleCode} | Total: 10 | OK: 6 | Scrap: 2 | Damaged: 2`,
      },
    ]);

    const arrayBuffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(arrayBuffer);
  }

  async validateBulkItemsFromBuffer(
    brandId: string,
    fileBuffer: Buffer,
  ): Promise<BulkItemValidationResultDto> {
    const rawRows = parseBulkItemSpreadsheetRows(fileBuffer);

    // Collect only the unique non-empty lowercase product codes present in the uploaded sheet
    const uniqueLowerCodes = Array.from(
      new Set(
        rawRows
          .map((rawRow) => {
            const norm = normalizeSheetRowKeys(rawRow);
            return readCellString(norm, ['productcode', 'code', 'sku'])
              .trim()
              .toLowerCase();
          })
          .filter((code) => code.length > 0),
      ),
    );

    const catalogRows = await this.fetchProductsByLowerCodesInBatches(
      brandId,
      uniqueLowerCodes,
    );

    const activeByCode = new Map<
      string,
      { id: string; code: string; name: string; price: number }
    >();
    const inactiveCodes = new Set<string>();

    for (const prod of catalogRows ?? []) {
      const lower = prod.code.trim().toLowerCase();
      if (prod.status) {
        activeByCode.set(lower, {
          id: prod.id,
          code: prod.code,
          name: prod.name,
          price: roundCurrency(Number(prod.price ?? 0)),
        });
      } else {
        inactiveCodes.add(lower);
      }
    }

    const errors: BulkItemErrorDto[] = [];
    const validatedItems: ValidatedBulkLineItemDto[] = [];

    rawRows.forEach((rawRow, idx) => {
      const excelRowNumber = idx + 2;
      const norm = normalizeSheetRowKeys(rawRow);

      const invoiceNumber = readCellString(norm, [
        'invoicenumber',
        'invoiceno',
        'invoice',
      ]);
      const rawInvoiceDate = readCellString(norm, [
        'invoicedateyyyymmdd',
        'invoicedate',
        'date',
      ]);
      const rawProductCode = readCellString(norm, [
        'productcode',
        'code',
        'sku',
      ]);
      const rawTotalQty = readCellString(norm, [
        'totalreturnquantity',
        'totalqty',
        'totalquantity',
        'returnquantity',
      ]);
      const rawOkQty = readCellString(norm, ['okqty', 'okquantity', 'ok']);
      const rawScrapQty = readCellString(norm, [
        'scrapqty',
        'scrapquantity',
        'scrap',
      ]);
      const rawDamagedQty = readCellString(norm, [
        'damagedqty',
        'damagedquantity',
        'damaged',
      ]);

      let rowHasError = false;

      if (!invoiceNumber) {
        errors.push({
          rowNumber: excelRowNumber,
          column: 'Invoice Number',
          value: '',
          message: 'Invoice Number is mandatory for all initiated return items',
        });
        rowHasError = true;
      }

      const parsedDate = rawInvoiceDate
        ? parseStrictIsoDate(rawInvoiceDate)
        : null;
      if (!parsedDate) {
        errors.push({
          rowNumber: excelRowNumber,
          column: 'Invoice Date (YYYY-MM-DD)',
          value: rawInvoiceDate,
          message:
            'Invoice Date is mandatory and must be a valid YYYY-MM-DD calendar date',
        });
        rowHasError = true;
      }

      const matchedProduct = rawProductCode
        ? activeByCode.get(rawProductCode.toLowerCase())
        : undefined;
      if (!rawProductCode) {
        errors.push({
          rowNumber: excelRowNumber,
          column: 'Product Code',
          value: '',
          message: 'Product Code is mandatory',
        });
        rowHasError = true;
      } else if (!matchedProduct) {
        const isInactive = inactiveCodes.has(rawProductCode.toLowerCase());
        errors.push({
          rowNumber: excelRowNumber,
          column: 'Product Code',
          value: rawProductCode,
          message: isInactive
            ? `Product Code "${rawProductCode}" is inactive and cannot be added to new returns`
            : `Product Code "${rawProductCode}" does not exist in active brand products`,
        });
        rowHasError = true;
      }

      const totalQty = parseNonNegativeIntCell(rawTotalQty, false);
      if (totalQty === null || totalQty < 1) {
        errors.push({
          rowNumber: excelRowNumber,
          column: 'Total Return Quantity',
          value: rawTotalQty,
          message: 'Total Return Quantity must be a positive whole number (>= 1)',
        });
        rowHasError = true;
      }

      const okQty = parseNonNegativeIntCell(rawOkQty, true);
      if (okQty === null) {
        errors.push({
          rowNumber: excelRowNumber,
          column: 'OK Qty',
          value: rawOkQty,
          message: 'OK Qty must be a non-negative whole number (>= 0)',
        });
        rowHasError = true;
      }

      const scrapQty = parseNonNegativeIntCell(rawScrapQty, true);
      if (scrapQty === null) {
        errors.push({
          rowNumber: excelRowNumber,
          column: 'Scrap Qty',
          value: rawScrapQty,
          message: 'Scrap Qty must be a non-negative whole number (>= 0)',
        });
        rowHasError = true;
      }

      const damagedQty = parseNonNegativeIntCell(rawDamagedQty, true);
      if (damagedQty === null) {
        errors.push({
          rowNumber: excelRowNumber,
          column: 'Damaged Qty',
          value: rawDamagedQty,
          message: 'Damaged Qty must be a non-negative whole number (>= 0)',
        });
        rowHasError = true;
      }

      if (
        totalQty !== null &&
        totalQty >= 1 &&
        okQty !== null &&
        scrapQty !== null &&
        damagedQty !== null
      ) {
        const breakdownSum = okQty + scrapQty + damagedQty;
        if (breakdownSum !== totalQty) {
          errors.push({
            rowNumber: excelRowNumber,
            column: 'Quantity Breakdown',
            value: `${okQty} + ${scrapQty} + ${damagedQty} = ${breakdownSum}`,
            message: `OK (${okQty}) + Scrap (${scrapQty}) + Damaged (${damagedQty}) must equal Total Return Quantity (${totalQty})`,
          });
          rowHasError = true;
        }
      }

      if (
        !rowHasError &&
        matchedProduct &&
        parsedDate &&
        totalQty !== null &&
        okQty !== null &&
        scrapQty !== null &&
        damagedQty !== null
      ) {
        validatedItems.push({
          rowNumber: excelRowNumber,
          invoiceNumber,
          invoiceDate: parsedDate,
          productId: matchedProduct.id,
          productCode: matchedProduct.code,
          productName: matchedProduct.name,
          unitPrice: matchedProduct.price,
          initTotalQty: totalQty,
          initOkQty: okQty,
          initScrapQty: scrapQty,
          initDamagedQty: damagedQty,
          lineTotal: roundCurrency(matchedProduct.price * totalQty),
        });
      }
    });

    if (errors.length > 0) {
      return {
        valid: false,
        errors,
        items: [],
        calculatedValue: 0,
      };
    }

    const calculatedValue = roundCurrency(
      validatedItems.reduce((acc, item) => acc + item.lineTotal, 0),
    );

    return {
      valid: true,
      errors: [],
      items: validatedItems,
      calculatedValue,
    };
  }

  async create(
    brandId: string,
    actorUserId: string,
    dto: CreateReturnTicketDto,
  ): Promise<ReturnTicketCreatedDto> {
    if (!Array.isArray(dto.lineItems) || dto.lineItems.length === 0) {
      throw new BadRequestException(
        'At least one return line item is required',
      );
    }

    if (!Number.isFinite(dto.initialValue) || dto.initialValue < 0) {
      throw new BadRequestException(
        'Initial return value must be a finite number >= 0',
      );
    }
    const initialValue = roundCurrency(dto.initialValue);
    const isDirectToWarehouse = Boolean(dto.isDirectToWarehouse);

    const supabase = this.requestSupabase.getClient();

    // 1. Validate Dealer belongs to brand & is active; auto-pull region_id from dealer
    const { data: dealerRow, error: dealerErr } = await supabase
      .from('dealers')
      .select(
        'id, brand_id, code, name, company_name, address, phone, email, region_id, status',
      )
      .eq('brand_id', brandId)
      .eq('id', dto.dealerId)
      .maybeSingle<ActiveDealerRow>();

    if (dealerErr) {
      throw new BadRequestException(
        `Failed to validate dealer: ${dealerErr.message}`,
      );
    }
    if (!dealerRow) {
      throw new BadRequestException('Selected dealer was not found in this brand');
    }
    if (!dealerRow.status) {
      throw new BadRequestException(
        `Dealer "${dealerRow.name}" (${dealerRow.code}) is inactive and cannot be selected for new returns`,
      );
    }

    const regionId = dealerRow.region_id;

    // 2. Validate Metadata UUIDs & Return Type -> Reason -> Sub-Reason parent-child consistency
    const returnSubReasonId = dto.returnSubReasonId?.trim() || null;
    const purchaseDurationId = dto.purchaseDurationId?.trim() || null;

    const metaIdsToCheck = [
      regionId,
      dto.returnTypeId,
      dto.returnReasonId,
      ...(returnSubReasonId ? [returnSubReasonId] : []),
      ...(purchaseDurationId ? [purchaseDurationId] : []),
    ];

    const { data: metaRows, error: metaErr } = await supabase
      .from('custom_metadata')
      .select('id, brand_id, meta_key, meta_value, parent_id, meta, is_active')
      .eq('brand_id', brandId)
      .in('id', Array.from(new Set(metaIdsToCheck)))
      .returns<MetadataRow[]>();

    if (metaErr) {
      throw new BadRequestException(
        `Failed to validate classification metadata: ${metaErr.message}`,
      );
    }

    const metaById = new Map<string, MetadataRow>();
    for (const row of metaRows ?? []) {
      metaById.set(row.id, row);
    }

    const regionMeta = metaById.get(regionId);
    if (!regionMeta || regionMeta.meta_key !== 'REGION') {
      throw new BadRequestException(
        'Dealer region metadata record is missing or invalid for this brand',
      );
    }

    const returnTypeMeta = metaById.get(dto.returnTypeId);
    if (
      !returnTypeMeta ||
      returnTypeMeta.meta_key !== 'RETURN_TYPE' ||
      !returnTypeMeta.is_active
    ) {
      throw new BadRequestException(
        'Selected Return Type must be an active RETURN_TYPE metadata item in this brand',
      );
    }

    const returnReasonMeta = metaById.get(dto.returnReasonId);
    if (
      !returnReasonMeta ||
      returnReasonMeta.meta_key !== 'RETURN_REASON' ||
      !returnReasonMeta.is_active
    ) {
      throw new BadRequestException(
        'Selected Return Reason must be an active RETURN_REASON metadata item in this brand',
      );
    }
    if (returnReasonMeta.parent_id !== returnTypeMeta.id) {
      throw new BadRequestException(
        `Return Reason "${returnReasonMeta.meta_value}" does not belong to Return Type "${returnTypeMeta.meta_value}"`,
      );
    }

    let returnSubReasonMeta: MetadataRow | null = null;
    if (returnSubReasonId) {
      const sub = metaById.get(returnSubReasonId);
      if (!sub || sub.meta_key !== 'RETURN_SUB_REASON' || !sub.is_active) {
        throw new BadRequestException(
          'Selected Return Sub-Reason must be an active RETURN_SUB_REASON metadata item in this brand',
        );
      }
      if (sub.parent_id !== returnReasonMeta.id) {
        throw new BadRequestException(
          `Return Sub-Reason "${sub.meta_value}" does not belong to Return Reason "${returnReasonMeta.meta_value}"`,
        );
      }
      returnSubReasonMeta = sub;
    }

    let purchaseDurationMeta: MetadataRow | null = null;
    if (purchaseDurationId) {
      const dur = metaById.get(purchaseDurationId);
      if (!dur || dur.meta_key !== 'PURCHASE_DURATION' || !dur.is_active) {
        throw new BadRequestException(
          'Selected Purchase Duration must be an active PURCHASE_DURATION metadata item in this brand',
        );
      }
      purchaseDurationMeta = dur;
    }

    // 3. Validate Line Items (mandatory invoice #, date, active product, OK+Scrap+Damaged=Total — LP-07 & LP-08)
    const uniqueProductIds = Array.from(
      new Set(dto.lineItems.map((li) => li.productId)),
    );
    const { data: productRows, error: prodErr } = await supabase
      .from('products')
      .select('id, brand_id, code, name, price, status')
      .eq('brand_id', brandId)
      .in('id', uniqueProductIds)
      .returns<
        Array<{
          id: string;
          brand_id: string;
          code: string;
          name: string;
          price: number | string;
          status: boolean;
        }>
      >();

    if (prodErr) {
      throw new BadRequestException(
        `Failed to validate line item products: ${prodErr.message}`,
      );
    }

    const productById = new Map<
      string,
      { id: string; code: string; name: string; price: number; status: boolean }
    >();
    for (const p of productRows ?? []) {
      productById.set(p.id, {
        id: p.id,
        code: p.code,
        name: p.name,
        price: roundCurrency(Number(p.price ?? 0)),
        status: p.status,
      });
    }

    let rawCalculatedSum = 0;
    let totalQuantity = 0;

    const preparedLineItems = dto.lineItems.map((item, idx) => {
      const itemLabel = `Line item #${idx + 1}`;
      const cleanInvoiceNo = item.invoiceNumber?.trim() ?? '';
      if (!cleanInvoiceNo) {
        throw new BadRequestException(
          `${itemLabel}: Invoice Number is mandatory for initiated return items`,
        );
      }

      const validDate = item.invoiceDate
        ? parseStrictIsoDate(item.invoiceDate)
        : null;
      if (!validDate) {
        throw new BadRequestException(
          `${itemLabel}: Invoice Date is mandatory and must be a valid YYYY-MM-DD calendar date`,
        );
      }

      if (
        !Number.isInteger(item.initTotalQty) ||
        item.initTotalQty < 1 ||
        !Number.isInteger(item.initOkQty) ||
        item.initOkQty < 0 ||
        !Number.isInteger(item.initScrapQty) ||
        item.initScrapQty < 0 ||
        !Number.isInteger(item.initDamagedQty) ||
        item.initDamagedQty < 0
      ) {
        throw new BadRequestException(
          `${itemLabel}: Total quantity must be >= 1 and OK/Scrap/Damaged quantities must be >= 0`,
        );
      }

      const sumBreakdown =
        item.initOkQty + item.initScrapQty + item.initDamagedQty;
      if (sumBreakdown !== item.initTotalQty) {
        throw new BadRequestException(
          `${itemLabel}: OK (${item.initOkQty}) + Scrap (${item.initScrapQty}) + Damaged (${item.initDamagedQty}) must equal Total Qty (${item.initTotalQty})`,
        );
      }

      const product = productById.get(item.productId);
      if (!product) {
        throw new BadRequestException(
          `${itemLabel}: Product ${item.productId} was not found in this brand`,
        );
      }
      if (!product.status) {
        throw new BadRequestException(
          `${itemLabel}: Product "${product.code}" (${product.name}) is inactive and cannot be added to new returns`,
        );
      }

      rawCalculatedSum += product.price * item.initTotalQty;
      totalQuantity += item.initTotalQty;

      return {
        product_id: product.id,
        product_code: product.code,
        product_name: product.name,
        unit_price_snapshot: product.price,
        invoice_number: cleanInvoiceNo,
        invoice_date: validDate,
        is_excess_item: false,
        init_total_qty: item.initTotalQty,
        init_ok_qty: item.initOkQty,
        init_scrap_qty: item.initScrapQty,
        init_damaged_qty: item.initDamagedQty,
        // LP-09: Direct-to-Warehouse auto-copies init_*_qty into insp_*_qty so variance reports never see NULL
        insp_total_qty: isDirectToWarehouse ? item.initTotalQty : null,
        insp_ok_qty: isDirectToWarehouse ? item.initOkQty : null,
        insp_scrap_qty: isDirectToWarehouse ? item.initScrapQty : null,
        insp_damaged_qty: isDirectToWarehouse ? item.initDamagedQty : null,
      };
    });

    const calculatedValue = roundCurrency(rawCalculatedSum);

    // 4. Resolve active RETURN_VALUE slab + Routing (Normal DOA vs Direct-to-Warehouse LP-09)
    let currentStage: ReturnTicketStage;
    let assignedUserId: string | null = null;
    let returnValueSlabId: string | null = null;
    let returnValueSlabLabel: string | null = null;
    let fallbackToBrandAdmin = false;

    if (isDirectToWarehouse) {
      const matchedSlab = await this.resolveActiveValueSlab(
        brandId,
        initialValue,
      );
      returnValueSlabId = matchedSlab?.id ?? null;
      returnValueSlabLabel = matchedSlab?.label ?? null;
      currentStage = 'CLOSURE_TYPE_PENDING';
      assignedUserId = await this.resolveBrandOwnerUserId(brandId);
    } else {
      const doaResolution = await this.doaService.resolveNextApprover(
        {
          brandId,
          regionId,
          returnTypeId: returnTypeMeta.id,
          returnReasonId: returnReasonMeta.id,
          returnSubReasonId,
          purchaseDurationId,
          initialValue,
        },
        [],
      );
      currentStage = 'APPROVAL';
      assignedUserId = doaResolution.nextApproverId;
      returnValueSlabId = doaResolution.matchedSlab?.id ?? null;
      returnValueSlabLabel = doaResolution.matchedSlab?.label ?? null;
      fallbackToBrandAdmin = doaResolution.fallbackToBrandAdmin;
    }

    // 5. Generate atomic daily IST return_code: {BRAND_3}-{RETURN_TYPE_2}-{YYYYMMDD}-{COUNTER}
    const returnTypeShortCode = deriveReturnTypeShortCode(
      returnTypeMeta.meta_value,
      returnTypeMeta.meta,
    );
    const { data: generatedCode, error: codeErr } = await supabase.rpc(
      'next_return_code',
      {
        p_brand_id: brandId,
        p_return_type_code: returnTypeShortCode,
      },
    );

    if (codeErr || typeof generatedCode !== 'string' || !generatedCode.trim()) {
      if (codeErr?.code === '42501') {
        throw new ForbiddenException(codeErr.message);
      }
      throw new BadRequestException(
        `Failed to generate sequential return code: ${codeErr?.message ?? 'Empty RPC response'}`,
      );
    }

    const returnCode = generatedCode.trim();
    const cleanDescription = dto.description?.trim() || null;

    // 6. Persist return_tickets, return_line_items, ticket_stage_history, and ticket_activity_logs
    const { data: insertedTicket, error: ticketErr } = await supabase
      .from('return_tickets')
      .insert({
        brand_id: brandId,
        return_code: returnCode,
        dealer_id: dealerRow.id,
        region_id: regionId,
        return_type_id: returnTypeMeta.id,
        return_reason_id: returnReasonMeta.id,
        return_sub_reason_id: returnSubReasonId,
        purchase_duration_id: purchaseDurationId,
        return_value_slab_id: returnValueSlabId,
        description: cleanDescription,
        calculated_value: calculatedValue,
        initial_value: initialValue,
        is_direct_to_warehouse: isDirectToWarehouse,
        current_stage: currentStage,
        assigned_user_id: assignedUserId,
        created_by: actorUserId,
      })
      .select('*')
      .single<InsertedReturnTicketRow>();

    if (ticketErr || !insertedTicket) {
      if (ticketErr?.code === '42501') {
        throw new ForbiddenException(
          'Creating return ticket was blocked by RLS policy',
        );
      }
      if (ticketErr?.code === '23505') {
        throw new ConflictException(
          `Return code ${returnCode} already exists in this brand`,
        );
      }
      throw new BadRequestException(
        `Failed to create return ticket: ${ticketErr?.message ?? 'Unknown error'}`,
      );
    }

    const lineItemInsertPayloads = preparedLineItems.map((li) => ({
      ticket_id: insertedTicket.id,
      brand_id: brandId,
      ...li,
    }));

    const { data: insertedLines, error: lineErr } = await supabase
      .from('return_line_items')
      .insert(lineItemInsertPayloads)
      .select('*')
      .returns<InsertedReturnLineItemRow[]>();

    if (lineErr || !insertedLines) {
      // Best-effort cleanup so partial ticket header never orphans
      await supabase
        .from('return_tickets')
        .delete()
        .eq('brand_id', brandId)
        .eq('id', insertedTicket.id);
      throw new BadRequestException(
        `Failed to insert return line items: ${lineErr?.message ?? 'Unknown error'}`,
      );
    }

    const { error: historyErr } = await supabase
      .from('ticket_stage_history')
      .insert({
        ticket_id: insertedTicket.id,
        brand_id: brandId,
        stage: currentStage,
        assigned_to_user_id: assignedUserId,
        acted_by_user_id: actorUserId,
        action: isDirectToWarehouse ? 'DIRECT_TO_WAREHOUSE_CREATED' : 'CREATED',
        remarks: cleanDescription,
      });

    if (historyErr) {
      throw new BadRequestException(
        `Failed to record initial ticket stage history: ${historyErr.message}`,
      );
    }

    const activityLogs: Array<{
      ticket_id: string;
      brand_id: string;
      actor_user_id: string;
      event_type: string;
      message: string;
      meta: Record<string, unknown>;
    }> = [
      {
        ticket_id: insertedTicket.id,
        brand_id: brandId,
        actor_user_id: actorUserId,
        event_type: 'CREATED',
        message: `Return ticket ${returnCode} created (${insertedLines.length} item(s), total qty ${totalQuantity})`,
        meta: {
          returnCode,
          dealerId: dealerRow.id,
          dealerCode: dealerRow.code,
          lineItemsCount: insertedLines.length,
          totalQuantity,
          calculatedValue,
          initialValue,
          currentStage,
          assignedUserId,
          fallbackToBrandAdmin,
        },
      },
    ];

    if (Math.abs(initialValue - calculatedValue) >= 0.01) {
      activityLogs.push({
        ticket_id: insertedTicket.id,
        brand_id: brandId,
        actor_user_id: actorUserId,
        event_type: 'VALUE_OVERRIDDEN',
        message: `Initial return value manually set to ${initialValue.toFixed(2)} (auto-calculated reference: ${calculatedValue.toFixed(2)})`,
        meta: {
          calculatedValue,
          initialValue,
          delta: roundCurrency(initialValue - calculatedValue),
        },
      });
    }

    if (isDirectToWarehouse) {
      activityLogs.push({
        ticket_id: insertedTicket.id,
        brand_id: brandId,
        actor_user_id: actorUserId,
        event_type: 'DIRECT_TO_WAREHOUSE_BYPASS',
        message:
          'Direct-to-Warehouse bypass enabled: Approval, Transport, and Inspection skipped with initial quantities copied to inspected quantities',
        meta: {
          targetStage: 'CLOSURE_TYPE_PENDING',
          assignedUserId,
          autoCopiedLineItemsCount: insertedLines.length,
        },
      });
    }

    const { error: activityErr } = await supabase
      .from('ticket_activity_logs')
      .insert(activityLogs);

    if (activityErr) {
      throw new BadRequestException(
        `Failed to record ticket activity log: ${activityErr.message}`,
      );
    }

    const assignedUserName = assignedUserId
      ? await this.resolveUserFullName(assignedUserId)
      : null;

    const mappedLines: ReturnLineItemCreatedDto[] = insertedLines.map((row) => ({
      id: row.id,
      ticketId: row.ticket_id,
      productId: row.product_id,
      productCode: row.product_code,
      productName: row.product_name,
      unitPriceSnapshot: roundCurrency(Number(row.unit_price_snapshot)),
      invoiceNumber: row.invoice_number,
      invoiceDate: row.invoice_date,
      isExcessItem: row.is_excess_item,
      initTotalQty: row.init_total_qty,
      initOkQty: row.init_ok_qty,
      initScrapQty: row.init_scrap_qty,
      initDamagedQty: row.init_damaged_qty,
      inspTotalQty: row.insp_total_qty,
      inspOkQty: row.insp_ok_qty,
      inspScrapQty: row.insp_scrap_qty,
      inspDamagedQty: row.insp_damaged_qty,
    }));

    return {
      id: insertedTicket.id,
      brandId: insertedTicket.brand_id,
      returnCode: insertedTicket.return_code,
      dealerId: dealerRow.id,
      dealerCode: dealerRow.code,
      dealerName: dealerRow.name,
      regionId: regionMeta.id,
      regionLabel: regionMeta.meta_value,
      returnTypeId: returnTypeMeta.id,
      returnTypeLabel: returnTypeMeta.meta_value,
      returnReasonId: returnReasonMeta.id,
      returnReasonLabel: returnReasonMeta.meta_value,
      returnSubReasonId,
      returnSubReasonLabel: returnSubReasonMeta?.meta_value ?? null,
      purchaseDurationId,
      purchaseDurationLabel: purchaseDurationMeta?.meta_value ?? null,
      returnValueSlabId,
      returnValueSlabLabel,
      description: insertedTicket.description,
      calculatedValue: roundCurrency(Number(insertedTicket.calculated_value)),
      initialValue: roundCurrency(Number(insertedTicket.initial_value)),
      isDirectToWarehouse: insertedTicket.is_direct_to_warehouse,
      currentStage: insertedTicket.current_stage,
      assignedUserId: insertedTicket.assigned_user_id,
      assignedUserName,
      fallbackToBrandAdmin,
      lineItemsCount: mappedLines.length,
      totalQuantity,
      lineItems: mappedLines,
      createdAt: insertedTicket.created_at,
    };
  }

  private async resolveActiveValueSlab(
    brandId: string,
    initialValue: number,
  ): Promise<{ id: string; label: string } | null> {
    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase
      .from('custom_metadata')
      .select('id, meta_value, meta')
      .eq('brand_id', brandId)
      .eq('meta_key', 'RETURN_VALUE')
      .eq('is_active', true)
      .returns<
        Array<{
          id: string;
          meta_value: string;
          meta: Record<string, unknown> | null;
        }>
      >();

    if (error) {
      throw new BadRequestException(
        `Failed to resolve RETURN_VALUE slabs: ${error.message}`,
      );
    }

    const candidates = (data ?? [])
      .filter((r) => Boolean(r.meta))
      .map((r) => {
        const parsed = parseReturnValueSlab(r.meta);
        return {
          id: r.id,
          label: r.meta_value,
          minValue: parsed.min_value,
          maxValue: parsed.max_value,
        };
      })
      .sort((a, b) => a.minValue - b.minValue);

    const matched = matchReturnValueSlab(candidates, initialValue);
    return matched ? { id: matched.id, label: matched.label } : null;
  }

  private async resolveBrandOwnerUserId(brandId: string): Promise<string> {
    const supabase = this.requestSupabase.getClient();
    const { data: brandRow, error: brandErr } = await supabase
      .from('brands')
      .select('id, owner_email')
      .eq('id', brandId)
      .maybeSingle<{ id: string; owner_email: string }>();

    if (brandErr || !brandRow) {
      throw new BadRequestException(
        `Failed to resolve Brand Owner for Direct-to-Warehouse routing: ${brandErr?.message ?? 'Brand not found'}`,
      );
    }

    const ownerEmail = brandRow.owner_email.trim().toLowerCase();
    const { data: ownerUser, error: ownerErr } = await supabase
      .from('app_users')
      .select('id, email')
      .ilike('email', ownerEmail)
      .maybeSingle<{ id: string; email: string }>();

    if (ownerErr || !ownerUser) {
      throw new BadRequestException(
        `Original Brand Owner (${brandRow.owner_email}) has no app_users record to receive assignment`,
      );
    }

    return ownerUser.id;
  }

  private async fetchProductsByLowerCodesInBatches(
    brandId: string,
    uniqueLowerCodes: readonly string[],
  ): Promise<
    Array<{
      id: string;
      code: string;
      name: string;
      price: number | string;
      status: boolean;
    }>
  > {
    if (uniqueLowerCodes.length === 0) {
      return [];
    }

    const supabase = this.requestSupabase.getClient();
    const batchSize = 200;
    const collected: Array<{
      id: string;
      code: string;
      name: string;
      price: number | string;
      status: boolean;
    }> = [];

    for (let offset = 0; offset < uniqueLowerCodes.length; offset += batchSize) {
      const chunk = uniqueLowerCodes.slice(offset, offset + batchSize);

      const { data: rpcRows, error: rpcError } = await supabase.rpc(
        'lookup_brand_products_by_codes',
        {
          p_brand_id: brandId,
          p_lower_codes: chunk,
        },
      );

      if (!rpcError && Array.isArray(rpcRows)) {
        collected.push(
          ...(rpcRows as Array<{
            id: string;
            code: string;
            name: string;
            price: number | string;
            status: boolean;
          }>),
        );
        continue;
      }

      // Fallback batched query if migration 20260105100000 is not yet applied on Dev DB or in lightweight mocks
      const safeClauses = chunk
        .map((code) => code.replace(/[,()*%\\]/g, ''))
        .filter((code) => code.length > 0)
        .map((code) => `code.ilike.${code}`);

      if (safeClauses.length === 0) {
        continue;
      }

      const { data: fallbackRows, error: fallbackError } = await supabase
        .from('products')
        .select('id, code, name, price, status')
        .eq('brand_id', brandId)
        .or(safeClauses.join(','))
        .returns<
          Array<{
            id: string;
            code: string;
            name: string;
            price: number | string;
            status: boolean;
          }>
        >();

      if (fallbackError) {
        throw new BadRequestException(
          `Failed to load brand products for uploaded codes: ${fallbackError.message}`,
        );
      }

      const chunkSet = new Set(chunk);
      for (const row of fallbackRows ?? []) {
        if (chunkSet.has(row.code.trim().toLowerCase())) {
          collected.push(row);
        }
      }
    }

    return collected;
  }

  private async resolveUserFullName(userId: string): Promise<string | null> {
    const supabase = this.requestSupabase.getClient();
    const { data } = await supabase
      .from('app_users')
      .select('full_name')
      .eq('id', userId)
      .maybeSingle<{ full_name: string }>();
    return data?.full_name ?? null;
  }
}
