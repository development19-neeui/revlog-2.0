import { BadRequestException } from '@nestjs/common';
import type { BulkImportErrorDto } from '@revlog/shared-types';
import * as ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import { normalizeMetadataCanonical } from './metadata.service';

export const BULK_UPLOAD_FAILURE_MESSAGE =
  'Bulk upload failed. Fix all errors and re-upload.';

export const MAX_BULK_IMPORT_ROWS = 2000;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidUuid(value: string): boolean {
  return UUID_PATTERN.test(value.trim());
}

export function isValidEmail(value: string): boolean {
  return EMAIL_PATTERN.test(value.trim());
}

export function parseSpreadsheetRows(fileBuffer: Buffer): Array<Record<string, unknown>> {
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

  const ignoredSheets = new Set(['_Lookups', 'Valid Regions']);
  const targetSheetName =
    workbook.SheetNames.find((name) => !ignoredSheets.has(name)) ??
    workbook.SheetNames[0];

  if (!targetSheetName) {
    throw new BadRequestException('Spreadsheet contains no worksheets');
  }

  const worksheet = workbook.Sheets[targetSheetName];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, {
    defval: '',
    raw: false,
  });

  // Ignore trailing completely blank Excel rows
  const nonEmptyRows = rawRows.filter((row) =>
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

export function normalizeSheetRowKeys(
  row: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    const cleanKey = key.toLowerCase().replace(/[^a-z0-9]/g, '');
    out[cleanKey] = value;
  }
  return out;
}

export function readCellString(
  normalizedRow: Record<string, unknown>,
  candidateKeys: readonly string[],
): string {
  for (const key of candidateKeys) {
    const val = normalizedRow[key];
    if (val !== undefined && val !== null) {
      const str = String(val).trim();
      if (str.length > 0) {
        return str;
      }
    }
  }
  return '';
}

export interface MetadataNameLookup {
  byLower: Map<string, { id: string; metaValue: string }>;
  byCanonical: Map<string, { id: string; metaValue: string }>;
}

export function buildMetadataNameLookup(
  items: ReadonlyArray<{ id: string; metaValue: string; normalizedValue: string }>,
): MetadataNameLookup {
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

export function matchMetadataByLabel(
  lookup: MetadataNameLookup,
  input: string,
): { id: string; metaValue: string } | undefined {
  const cleanLower = input.trim().replace(/\s+/g, ' ').toLowerCase();
  return (
    lookup.byLower.get(cleanLower) ??
    lookup.byCanonical.get(normalizeMetadataCanonical(input))
  );
}

export function styleHeaderRow(sheet: ExcelJS.Worksheet, hasReadOnlyIdCol: boolean): void {
  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true };
  if (hasReadOnlyIdCol) {
    const idCol = sheet.getColumn(1);
    idCol.eachCell((cell, rowNumber) => {
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF3F4F6' },
      };
      if (rowNumber > 1) {
        cell.font = { italic: true, color: { argb: 'FF6B7280' } };
      }
    });
  }
}

export function throwBulkValidationFailure(errors: BulkImportErrorDto[]): never {
  throw new BadRequestException({
    message: BULK_UPLOAD_FAILURE_MESSAGE,
    error: 'Bad Request',
    errors,
  });
}
