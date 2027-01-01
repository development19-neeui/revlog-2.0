import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  METADATA_DELETE_CONFLICT_MESSAGE,
  METADATA_KEY_LABELS,
  METADATA_KEYS,
  type CustomMetadataRecord,
  type MetadataGroupSettingDto,
  type MetadataKey,
  type ReturnValueSlabMeta,
} from '@revlog/shared-types';
import type { SupabaseClient } from '@supabase/supabase-js';
import { RequestSupabaseService } from '../../database/supabase-user-client.factory';
import type { CreateMetadataDto, UpdateMetadataDto } from './dto/metadata.dto';

interface CustomMetadataRow {
  id: string;
  brand_id: string;
  meta_key: MetadataKey;
  meta_value: string;
  description: string | null;
  normalized_value?: string;
  parent_id: string | null;
  meta: Record<string, unknown> | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

interface MetadataGroupSettingRow {
  id: string;
  brand_id: string;
  meta_key: MetadataKey;
  alias_label: string;
  updated_at: string;
}

export interface MetadataDependencyChecker {
  source: string;
  countReferences: (
    supabase: SupabaseClient,
    brandId: string,
    metadataId: string,
  ) => Promise<number>;
}

const REQUIRED_PARENT_KEY: Partial<Record<MetadataKey, MetadataKey>> = {
  RETURN_REASON: 'RETURN_TYPE',
  RETURN_SUB_REASON: 'RETURN_REASON',
};

export function sanitizeMetadataDisplayValue(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

export function normalizeMetadataCanonical(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
}

export function parseReturnValueSlab(
  meta: Record<string, unknown> | undefined | null,
): ReturnValueSlabMeta {
  if (!meta || typeof meta !== 'object') {
    throw new BadRequestException(
      'RETURN_VALUE metadata requires meta.min_value (>= 0) and optional meta.max_value (> min_value)',
    );
  }

  const rawMin = meta['min_value'];
  const rawMax = meta['max_value'];

  const minVal = typeof rawMin === 'number' ? rawMin : Number(rawMin);
  if (!Number.isFinite(minVal) || minVal < 0) {
    throw new BadRequestException(
      'RETURN_VALUE min_value must be a finite number >= 0',
    );
  }

  let maxVal: number | null = null;
  if (rawMax !== null && rawMax !== undefined && rawMax !== '') {
    const parsedMax = typeof rawMax === 'number' ? rawMax : Number(rawMax);
    if (!Number.isFinite(parsedMax) || parsedMax <= minVal) {
      throw new BadRequestException(
        'RETURN_VALUE max_value must be null (unbounded) or strictly greater than min_value',
      );
    }
    maxVal = parsedMax;
  }

  return { min_value: minVal, max_value: maxVal };
}

export function normalizeReturnTypeMeta(
  meta: Record<string, unknown> | undefined | null,
): Record<string, unknown> {
  if (!meta || typeof meta !== 'object') {
    return {};
  }
  const next: Record<string, unknown> = { ...meta };
  const rawShort = next['short_code'];
  if (rawShort === undefined || rawShort === null || String(rawShort).trim() === '') {
    delete next['short_code'];
    return next;
  }
  const normalized = String(rawShort).trim().toUpperCase();
  if (!/^[A-Z0-9]{2}$/.test(normalized)) {
    throw new BadRequestException(
      'RETURN_TYPE short_code must be exactly 2 uppercase alphanumeric characters (e.g., "SC" or "WR")',
    );
  }
  next['short_code'] = normalized;
  return next;
}

export function doReturnValueSlabsOverlap(
  a: ReturnValueSlabMeta,
  b: ReturnValueSlabMeta,
): boolean {
  const aEnd = a.max_value ?? Number.POSITIVE_INFINITY;
  const bEnd = b.max_value ?? Number.POSITIVE_INFINITY;
  return a.min_value < bEnd && b.min_value < aEnd;
}

@Injectable()
export class MetadataService {
  private static readonly globalDependencyCheckers = new Map<
    string,
    MetadataDependencyChecker
  >();

  private readonly dependencyCheckers: MetadataDependencyChecker[] = [];

  constructor(private readonly requestSupabase: RequestSupabaseService) {
    this.registerDefaultDependencyCheckers();
  }

  /**
   * Registers a cross-module metadata dependency checker globally so every
   * request-scoped MetadataService instance enforces 409 delete protection.
   */
  static registerGlobalDependencyChecker(
    checker: MetadataDependencyChecker,
  ): void {
    MetadataService.globalDependencyCheckers.set(checker.source, checker);
  }

  /**
   * Extensible registry so Steps 4 (`doa_rules`) and 5 (`return_tickets`)
   * automatically participate in Metadata delete-protection checks.
   */
  registerDependencyChecker(checker: MetadataDependencyChecker): void {
    const existingIdx = this.dependencyCheckers.findIndex(
      (c) => c.source === checker.source,
    );
    if (existingIdx >= 0) {
      this.dependencyCheckers[existingIdx] = checker;
    } else {
      this.dependencyCheckers.push(checker);
    }
  }

  async listGroupSettings(brandId: string): Promise<MetadataGroupSettingDto[]> {
    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase
      .from('metadata_group_settings')
      .select('*')
      .eq('brand_id', brandId)
      .returns<MetadataGroupSettingRow[]>();

    if (error) {
      throw new BadRequestException(
        `Failed to fetch metadata group aliases: ${error.message}`,
      );
    }

    const byKey = new Map<MetadataKey, MetadataGroupSettingRow>();
    for (const row of data ?? []) {
      byKey.set(row.meta_key, row);
    }

    return METADATA_KEYS.map((key) => {
      const custom = byKey.get(key);
      const defaultLabel = METADATA_KEY_LABELS[key];
      return {
        metaKey: key,
        defaultLabel,
        aliasLabel: custom?.alias_label ?? defaultLabel,
        isCustomized: Boolean(custom),
        updatedAt: custom?.updated_at ?? null,
      };
    });
  }

  async upsertGroupAlias(
    brandId: string,
    metaKey: MetadataKey,
    rawAliasLabel: string,
  ): Promise<MetadataGroupSettingDto> {
    const aliasLabel = sanitizeMetadataDisplayValue(rawAliasLabel);
    if (!aliasLabel) {
      throw new BadRequestException('Group alias label cannot be blank');
    }

    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase
      .from('metadata_group_settings')
      .upsert(
        {
          brand_id: brandId,
          meta_key: metaKey,
          alias_label: aliasLabel,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'brand_id,meta_key' },
      )
      .select('*')
      .single<MetadataGroupSettingRow>();

    if (error) {
      throw new BadRequestException(
        `Failed to update metadata group alias: ${error.message}`,
      );
    }

    return {
      metaKey,
      defaultLabel: METADATA_KEY_LABELS[metaKey],
      aliasLabel: data.alias_label,
      isCustomized: true,
      updatedAt: data.updated_at,
    };
  }

  async list(
    brandId: string,
    metaKey?: MetadataKey,
    parentId?: string,
    includeInactive = true,
  ): Promise<CustomMetadataRecord[]> {
    const supabase = this.requestSupabase.getClient();

    let query = supabase
      .from('custom_metadata')
      .select('*')
      .eq('brand_id', brandId)
      .order('meta_key', { ascending: true })
      .order('meta_value', { ascending: true });

    if (metaKey) {
      query = query.eq('meta_key', metaKey);
    }
    if (parentId) {
      query = query.eq('parent_id', parentId);
    }
    if (!includeInactive) {
      query = query.eq('is_active', true);
    }

    const { data, error } = await query.returns<CustomMetadataRow[]>();
    if (error) {
      throw new BadRequestException(`Failed to fetch custom metadata: ${error.message}`);
    }

    const rows = data ?? [];
    return this.enrichHierarchy(supabase, brandId, rows);
  }

  async create(
    brandId: string,
    dto: CreateMetadataDto,
  ): Promise<CustomMetadataRecord> {
    const sanitizedValue = sanitizeMetadataDisplayValue(dto.metaValue);
    const canonical = normalizeMetadataCanonical(sanitizedValue);
    if (!sanitizedValue || !canonical) {
      throw new BadRequestException(
        'Metadata value must contain at least one alphanumeric character',
      );
    }

    const parentId = dto.parentId ?? null;
    await this.validateParentHierarchy(brandId, dto.metaKey, parentId);
    await this.assertNoCanonicalDuplicate(
      brandId,
      dto.metaKey,
      parentId,
      canonical,
    );

    const isActive = dto.isActive ?? true;
    let normalizedMeta: Record<string, unknown> = dto.meta ?? {};
    if (dto.metaKey === 'RETURN_VALUE') {
      const slab = parseReturnValueSlab(dto.meta);
      if (isActive) {
        await this.assertNoSlabOverlap(brandId, slab);
      }
      normalizedMeta = { min_value: slab.min_value, max_value: slab.max_value };
    } else if (dto.metaKey === 'RETURN_TYPE') {
      normalizedMeta = normalizeReturnTypeMeta(dto.meta);
    }

    const description = dto.description?.trim() || null;

    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase
      .from('custom_metadata')
      .insert({
        brand_id: brandId,
        meta_key: dto.metaKey,
        meta_value: sanitizedValue,
        description,
        parent_id: parentId,
        meta: normalizedMeta,
        is_active: isActive,
      })
      .select('*')
      .single<CustomMetadataRow>();

    if (error) {
      if (error.code === '23505') {
        throw new BadRequestException(
          `A similar value to "${sanitizedValue}" already exists in this group`,
        );
      }
      throw new BadRequestException(`Failed to create metadata: ${error.message}`);
    }

    const [enriched] = await this.enrichHierarchy(supabase, brandId, [data]);
    return enriched;
  }

  async update(
    brandId: string,
    id: string,
    dto: UpdateMetadataDto,
  ): Promise<CustomMetadataRecord> {
    const supabase = this.requestSupabase.getClient();
    const { data: existing, error: fetchError } = await supabase
      .from('custom_metadata')
      .select('*')
      .eq('brand_id', brandId)
      .eq('id', id)
      .maybeSingle<CustomMetadataRow>();

    if (fetchError) {
      throw new BadRequestException(`Failed to load metadata item: ${fetchError.message}`);
    }
    if (!existing) {
      throw new NotFoundException(`Metadata item ${id} not found`);
    }

    const targetParentId =
      dto.parentId !== undefined ? dto.parentId : existing.parent_id;

    if (targetParentId === id) {
      throw new BadRequestException('A metadata item cannot be its own parent');
    }

    await this.validateParentHierarchy(brandId, existing.meta_key, targetParentId);

    const nextValue =
      dto.metaValue !== undefined
        ? sanitizeMetadataDisplayValue(dto.metaValue)
        : existing.meta_value;
    const canonical = normalizeMetadataCanonical(nextValue);
    if (!nextValue || !canonical) {
      throw new BadRequestException(
        'Metadata value must contain at least one alphanumeric character',
      );
    }

    await this.assertNoCanonicalDuplicate(
      brandId,
      existing.meta_key,
      targetParentId,
      canonical,
      id,
    );

    const nextIsActive =
      dto.isActive !== undefined ? dto.isActive : existing.is_active;

    let nextMeta: Record<string, unknown> =
      dto.meta !== undefined ? dto.meta : (existing.meta ?? {});

    if (existing.meta_key === 'RETURN_VALUE') {
      const slab = parseReturnValueSlab(nextMeta);
      if (nextIsActive) {
        await this.assertNoSlabOverlap(brandId, slab, id);
      }
      nextMeta = { min_value: slab.min_value, max_value: slab.max_value };
    } else if (existing.meta_key === 'RETURN_TYPE') {
      nextMeta = normalizeReturnTypeMeta(nextMeta);
    }

    const updatePayload: Record<string, unknown> = {
      meta_value: nextValue,
      parent_id: targetParentId,
      meta: nextMeta,
      is_active: nextIsActive,
      updated_at: new Date().toISOString(),
    };

    if (dto.description !== undefined) {
      updatePayload['description'] = dto.description?.trim() || null;
    }

    const { data: updated, error: updateError } = await supabase
      .from('custom_metadata')
      .update(updatePayload)
      .eq('brand_id', brandId)
      .eq('id', id)
      .select('*')
      .single<CustomMetadataRow>();

    if (updateError) {
      if (updateError.code === '23505') {
        throw new BadRequestException(
          `A similar value to "${nextValue}" already exists in this group`,
        );
      }
      throw new BadRequestException(`Failed to update metadata: ${updateError.message}`);
    }

    const [enriched] = await this.enrichHierarchy(supabase, brandId, [updated]);
    return enriched;
  }

  async toggleActive(brandId: string, id: string): Promise<CustomMetadataRecord> {
    const supabase = this.requestSupabase.getClient();
    const { data: existing, error } = await supabase
      .from('custom_metadata')
      .select('*')
      .eq('brand_id', brandId)
      .eq('id', id)
      .maybeSingle<CustomMetadataRow>();

    if (error) {
      throw new BadRequestException(`Failed to load metadata item: ${error.message}`);
    }
    if (!existing) {
      throw new NotFoundException(`Metadata item ${id} not found`);
    }

    return this.update(brandId, id, { isActive: !existing.is_active });
  }

  async remove(brandId: string, id: string): Promise<{ deleted: true; id: string }> {
    const supabase = this.requestSupabase.getClient();
    const { data: existing, error: fetchErr } = await supabase
      .from('custom_metadata')
      .select('id')
      .eq('brand_id', brandId)
      .eq('id', id)
      .maybeSingle<{ id: string }>();

    if (fetchErr) {
      throw new BadRequestException(`Failed to verify metadata item: ${fetchErr.message}`);
    }
    if (!existing) {
      throw new NotFoundException(`Metadata item ${id} not found`);
    }

    const mergedCheckers = new Map<string, MetadataDependencyChecker>();
    for (const [src, checker] of MetadataService.globalDependencyCheckers) {
      mergedCheckers.set(src, checker);
    }
    for (const checker of this.dependencyCheckers) {
      mergedCheckers.set(checker.source, checker);
    }

    const linkedCounts: Record<string, number> = {};
    let totalLinks = 0;

    for (const checker of mergedCheckers.values()) {
      const count = await checker.countReferences(supabase, brandId, id);
      if (count > 0) {
        linkedCounts[checker.source] = count;
        totalLinks += count;
      }
    }

    if (totalLinks > 0) {
      throw new ConflictException({
        message: METADATA_DELETE_CONFLICT_MESSAGE,
        error: 'Conflict',
        meta: { linkedCounts, totalLinks },
      });
    }

    const { data, error } = await supabase
      .from('custom_metadata')
      .delete()
      .eq('brand_id', brandId)
      .eq('id', id)
      .select('id')
      .maybeSingle<{ id: string }>();

    if (error) {
      if (error.code === '23503') {
        throw new ConflictException({
          message: METADATA_DELETE_CONFLICT_MESSAGE,
          error: 'Conflict',
        });
      }
      throw new BadRequestException(`Failed to delete metadata item: ${error.message}`);
    }
    if (!data) {
      throw new NotFoundException(`Metadata item ${id} not found`);
    }

    return { deleted: true, id: data.id };
  }

  async getActiveItemsByKey(
    brandId: string,
    metaKey: MetadataKey,
  ): Promise<Array<{ id: string; metaValue: string; normalizedValue: string }>> {
    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase
      .from('custom_metadata')
      .select('id, meta_value, normalized_value')
      .eq('brand_id', brandId)
      .eq('meta_key', metaKey)
      .eq('is_active', true)
      .order('meta_value', { ascending: true })
      .returns<
        Array<{ id: string; meta_value: string; normalized_value?: string }>
      >();

    if (error) {
      throw new BadRequestException(
        `Failed to fetch active ${metaKey} metadata: ${error.message}`,
      );
    }

    return (data ?? []).map((row) => ({
      id: row.id,
      metaValue: row.meta_value,
      normalizedValue:
        row.normalized_value ?? normalizeMetadataCanonical(row.meta_value),
    }));
  }

  async getItemsByIds(
    brandId: string,
    ids: readonly string[],
  ): Promise<
    Map<
      string,
      { id: string; metaKey: MetadataKey; metaValue: string; isActive: boolean }
    >
  > {
    const uniqueIds = Array.from(new Set(ids.filter((id) => Boolean(id))));
    const out = new Map<
      string,
      { id: string; metaKey: MetadataKey; metaValue: string; isActive: boolean }
    >();
    if (uniqueIds.length === 0) {
      return out;
    }

    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase
      .from('custom_metadata')
      .select('id, meta_key, meta_value, is_active')
      .eq('brand_id', brandId)
      .in('id', uniqueIds)
      .returns<
        Array<{
          id: string;
          meta_key: MetadataKey;
          meta_value: string;
          is_active: boolean;
        }>
      >();

    if (error) {
      throw new BadRequestException(
        `Failed to resolve metadata labels: ${error.message}`,
      );
    }

    for (const row of data ?? []) {
      out.set(row.id, {
        id: row.id,
        metaKey: row.meta_key,
        metaValue: row.meta_value,
        isActive: row.is_active,
      });
    }

    return out;
  }

  async assertActiveMetadataId(
    brandId: string,
    id: string,
    expectedKey: MetadataKey,
  ): Promise<{ id: string; metaValue: string }> {
    const map = await this.getItemsByIds(brandId, [id]);
    const item = map.get(id);
    if (!item || item.metaKey !== expectedKey || !item.isActive) {
      throw new BadRequestException(
        `Metadata ID "${id}" is not an active ${METADATA_KEY_LABELS[expectedKey]} entry for this brand`,
      );
    }
    return { id: item.id, metaValue: item.metaValue };
  }

  private async assertNoCanonicalDuplicate(
    brandId: string,
    metaKey: MetadataKey,
    parentId: string | null,
    canonical: string,
    excludeId?: string,
  ): Promise<void> {
    const supabase = this.requestSupabase.getClient();
    let query = supabase
      .from('custom_metadata')
      .select('id, meta_value, normalized_value')
      .eq('brand_id', brandId)
      .eq('meta_key', metaKey);

    if (parentId) {
      query = query.eq('parent_id', parentId);
    } else {
      query = query.is('parent_id', null);
    }

    const { data, error } = await query.returns<
      Array<{ id: string; meta_value: string; normalized_value?: string }>
    >();

    if (error) {
      throw new BadRequestException(
        `Failed to check duplicate metadata values: ${error.message}`,
      );
    }

    const conflict = (data ?? []).find((row) => {
      if (excludeId && row.id === excludeId) {
        return false;
      }
      const rowCanonical =
        row.normalized_value ?? normalizeMetadataCanonical(row.meta_value);
      return rowCanonical === canonical;
    });

    if (conflict) {
      throw new BadRequestException(
        `A similar value "${conflict.meta_value}" already exists in this group`,
      );
    }
  }

  private async assertNoSlabOverlap(
    brandId: string,
    candidate: ReturnValueSlabMeta,
    excludeId?: string,
  ): Promise<void> {
    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase
      .from('custom_metadata')
      .select('id, meta_value, meta')
      .eq('brand_id', brandId)
      .eq('meta_key', 'RETURN_VALUE')
      .eq('is_active', true)
      .returns<
        Array<{ id: string; meta_value: string; meta: Record<string, unknown> | null }>
      >();

    if (error) {
      throw new BadRequestException(
        `Failed to validate RETURN_VALUE slabs: ${error.message}`,
      );
    }

    for (const row of data ?? []) {
      if (excludeId && row.id === excludeId) {
        continue;
      }
      if (!row.meta) {
        continue;
      }
      const existingSlab = parseReturnValueSlab(row.meta);
      if (doReturnValueSlabsOverlap(candidate, existingSlab)) {
        const rangeText = `${existingSlab.min_value} to ${existingSlab.max_value ?? 'Unbounded'}`;
        throw new BadRequestException(
          `Return Value slab overlaps with existing active slab "${row.meta_value}" (${rangeText})`,
        );
      }
    }
  }

  private async validateParentHierarchy(
    brandId: string,
    metaKey: MetadataKey,
    parentId: string | null,
  ): Promise<void> {
    const requiredParentKey = REQUIRED_PARENT_KEY[metaKey];

    if (!requiredParentKey) {
      if (parentId) {
        throw new BadRequestException(
          `${metaKey} is a top-level metadata group and cannot have a parent`,
        );
      }
      return;
    }

    if (!parentId) {
      throw new BadRequestException(
        `${metaKey} must reference a parent ${requiredParentKey}`,
      );
    }

    const supabase = this.requestSupabase.getClient();
    const { data: parentRow, error } = await supabase
      .from('custom_metadata')
      .select('id, meta_key, meta_value')
      .eq('brand_id', brandId)
      .eq('id', parentId)
      .maybeSingle<{ id: string; meta_key: MetadataKey; meta_value: string }>();

    if (error) {
      throw new BadRequestException(`Failed to validate parent metadata: ${error.message}`);
    }
    if (!parentRow) {
      throw new BadRequestException(
        `Parent metadata record ${parentId} was not found in this brand`,
      );
    }
    if (parentRow.meta_key !== requiredParentKey) {
      throw new BadRequestException(
        `${metaKey} must link to a ${requiredParentKey} parent (received ${parentRow.meta_key})`,
      );
    }
  }

  private async enrichHierarchy(
    supabase: SupabaseClient,
    brandId: string,
    rows: CustomMetadataRow[],
  ): Promise<CustomMetadataRecord[]> {
    if (rows.length === 0) {
      return [];
    }

    const needsHierarchyLookup = rows.some(
      (r) => r.meta_key === 'RETURN_REASON' || r.meta_key === 'RETURN_SUB_REASON',
    );

    const lookupMap = new Map<
      string,
      { id: string; meta_key: MetadataKey; meta_value: string; parent_id: string | null }
    >();

    if (needsHierarchyLookup) {
      const { data: hierarchyRows } = await supabase
        .from('custom_metadata')
        .select('id, meta_key, meta_value, parent_id')
        .eq('brand_id', brandId)
        .in('meta_key', ['RETURN_TYPE', 'RETURN_REASON'])
        .returns<
          Array<{
            id: string;
            meta_key: MetadataKey;
            meta_value: string;
            parent_id: string | null;
          }>
        >();

      for (const h of hierarchyRows ?? []) {
        lookupMap.set(h.id, h);
      }
    }

    return rows.map((row) => {
      let parentValue: string | null = null;
      let parentReasonId: string | null = null;
      let parentReasonValue: string | null = null;
      let returnTypeId: string | null = null;
      let returnTypeValue: string | null = null;

      if (row.meta_key === 'RETURN_REASON' && row.parent_id) {
        const rt = lookupMap.get(row.parent_id);
        parentValue = rt?.meta_value ?? null;
        returnTypeId = rt?.id ?? row.parent_id;
        returnTypeValue = rt?.meta_value ?? null;
      } else if (row.meta_key === 'RETURN_SUB_REASON' && row.parent_id) {
        const reason = lookupMap.get(row.parent_id);
        parentValue = reason?.meta_value ?? null;
        parentReasonId = reason?.id ?? row.parent_id;
        parentReasonValue = reason?.meta_value ?? null;

        if (reason?.parent_id) {
          const rt = lookupMap.get(reason.parent_id);
          returnTypeId = rt?.id ?? reason.parent_id;
          returnTypeValue = rt?.meta_value ?? null;
        }
      }

      return {
        id: row.id,
        brandId: row.brand_id,
        metaKey: row.meta_key,
        metaValue: row.meta_value,
        description: row.description ?? null,
        normalizedValue:
          row.normalized_value ?? normalizeMetadataCanonical(row.meta_value),
        parentId: row.parent_id,
        parentValue,
        parentReasonId,
        parentReasonValue,
        returnTypeId,
        returnTypeValue,
        meta: row.meta ?? {},
        isActive: row.is_active,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    });
  }

  private registerDefaultDependencyCheckers(): void {
    this.registerDependencyChecker({
      source: 'childMetadata',
      countReferences: async (supabase, brandId, metadataId) => {
        const { count, error } = await supabase
          .from('custom_metadata')
          .select('id', { count: 'exact', head: true })
          .eq('brand_id', brandId)
          .eq('parent_id', metadataId);
        if (error) {
          throw new BadRequestException(error.message);
        }
        return count ?? 0;
      },
    });

    this.registerDependencyChecker({
      source: 'products',
      countReferences: async (supabase, brandId, metadataId) => {
        const { count, error } = await supabase
          .from('products')
          .select('id', { count: 'exact', head: true })
          .eq('brand_id', brandId)
          .or(
            `product_type_id.eq.${metadataId},product_group_id.eq.${metadataId},product_category_id.eq.${metadataId}`,
          );
        if (error) {
          throw new BadRequestException(error.message);
        }
        return count ?? 0;
      },
    });

    this.registerDependencyChecker({
      source: 'dealers',
      countReferences: async (supabase, brandId, metadataId) => {
        const { count, error } = await supabase
          .from('dealers')
          .select('id', { count: 'exact', head: true })
          .eq('brand_id', brandId)
          .eq('region_id', metadataId);
        if (error) {
          throw new BadRequestException(error.message);
        }
        return count ?? 0;
      },
    });

    this.registerDependencyChecker({
      source: 'transporters',
      countReferences: async (supabase, brandId, metadataId) => {
        const { count, error } = await supabase
          .from('transporters')
          .select('id', { count: 'exact', head: true })
          .eq('brand_id', brandId)
          .contains('region_ids', [metadataId]);
        if (error) {
          throw new BadRequestException(error.message);
        }
        return count ?? 0;
      },
    });

    this.registerDependencyChecker({
      source: 'userBrandMemberships',
      countReferences: async (supabase, brandId, metadataId) => {
        const { count, error } = await supabase
          .from('user_brand_memberships')
          .select('id', { count: 'exact', head: true })
          .eq('brand_id', brandId)
          .eq('region_id', metadataId);
        if (error) {
          throw new BadRequestException(error.message);
        }
        return count ?? 0;
      },
    });
  }
}
