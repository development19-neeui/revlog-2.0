import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { CustomMetadataRecord, MetadataKey } from '@revlog/shared-types';
import { RequestSupabaseService } from '../../database/supabase-user-client.factory';
import type { CreateMetadataDto, UpdateMetadataDto } from './dto/metadata.dto';

interface CustomMetadataRow {
  id: string;
  brand_id: string;
  meta_key: MetadataKey;
  meta_value: string;
  parent_id: string | null;
  meta: Record<string, unknown> | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

const REQUIRED_PARENT_KEY: Partial<Record<MetadataKey, MetadataKey>> = {
  RETURN_REASON: 'RETURN_TYPE',
  RETURN_SUB_REASON: 'RETURN_REASON',
};

@Injectable()
export class MetadataService {
  constructor(private readonly requestSupabase: RequestSupabaseService) {}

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
    const parentIds = Array.from(
      new Set(rows.map((r) => r.parent_id).filter((id): id is string => Boolean(id))),
    );

    const parentValueMap = new Map<string, string>();
    if (parentIds.length > 0) {
      const { data: parents } = await supabase
        .from('custom_metadata')
        .select('id, meta_value')
        .eq('brand_id', brandId)
        .in('id', parentIds)
        .returns<Array<{ id: string; meta_value: string }>>();

      for (const p of parents ?? []) {
        parentValueMap.set(p.id, p.meta_value);
      }
    }

    return rows.map((row) =>
      this.mapRow(row, row.parent_id ? parentValueMap.get(row.parent_id) ?? null : null),
    );
  }

  async create(
    brandId: string,
    dto: CreateMetadataDto,
  ): Promise<CustomMetadataRecord> {
    const trimmedValue = dto.metaValue.trim();
    if (!trimmedValue) {
      throw new BadRequestException('Metadata value cannot be blank');
    }

    const parentValue = await this.validateParentHierarchy(
      brandId,
      dto.metaKey,
      dto.parentId ?? null,
    );

    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase
      .from('custom_metadata')
      .insert({
        brand_id: brandId,
        meta_key: dto.metaKey,
        meta_value: trimmedValue,
        parent_id: dto.parentId ?? null,
        meta: dto.meta ?? {},
        is_active: dto.isActive ?? true,
      })
      .select('*')
      .single<CustomMetadataRow>();

    if (error) {
      if (error.code === '23505') {
        throw new ConflictException(
          `Metadata value "${trimmedValue}" already exists for ${dto.metaKey}`,
        );
      }
      throw new BadRequestException(`Failed to create metadata: ${error.message}`);
    }

    return this.mapRow(data, parentValue);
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

    const parentValue = await this.validateParentHierarchy(
      brandId,
      existing.meta_key,
      targetParentId,
    );

    const updatePayload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (dto.metaValue !== undefined) {
      const trimmed = dto.metaValue.trim();
      if (!trimmed) {
        throw new BadRequestException('Metadata value cannot be blank');
      }
      updatePayload['meta_value'] = trimmed;
    }
    if (dto.parentId !== undefined) {
      updatePayload['parent_id'] = dto.parentId;
    }
    if (dto.meta !== undefined) {
      updatePayload['meta'] = dto.meta;
    }
    if (dto.isActive !== undefined) {
      updatePayload['is_active'] = dto.isActive;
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
        throw new ConflictException('A duplicate metadata entry already exists');
      }
      throw new BadRequestException(`Failed to update metadata: ${updateError.message}`);
    }

    return this.mapRow(updated, parentValue);
  }

  async remove(brandId: string, id: string): Promise<{ deleted: true; id: string }> {
    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase
      .from('custom_metadata')
      .delete()
      .eq('brand_id', brandId)
      .eq('id', id)
      .select('id')
      .maybeSingle<{ id: string }>();

    if (error) {
      throw new BadRequestException(`Failed to delete metadata item: ${error.message}`);
    }
    if (!data) {
      throw new NotFoundException(`Metadata item ${id} not found`);
    }
    return { deleted: true, id: data.id };
  }

  async getActiveRegions(brandId: string): Promise<string[]> {
    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase
      .from('custom_metadata')
      .select('meta_value')
      .eq('brand_id', brandId)
      .eq('meta_key', 'REGION')
      .eq('is_active', true)
      .returns<Array<{ meta_value: string }>>();

    if (error) {
      throw new BadRequestException(`Failed to verify brand regions: ${error.message}`);
    }

    return (data ?? []).map((row) => row.meta_value);
  }

  private async validateParentHierarchy(
    brandId: string,
    metaKey: MetadataKey,
    parentId: string | null,
  ): Promise<string | null> {
    const requiredParentKey = REQUIRED_PARENT_KEY[metaKey];

    if (!requiredParentKey) {
      if (parentId) {
        throw new BadRequestException(
          `${metaKey} is a top-level metadata key and cannot have a parent`,
        );
      }
      return null;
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

    return parentRow.meta_value;
  }

  private mapRow(
    row: CustomMetadataRow,
    parentValue: string | null,
  ): CustomMetadataRecord {
    return {
      id: row.id,
      brandId: row.brand_id,
      metaKey: row.meta_key,
      metaValue: row.meta_value,
      parentId: row.parent_id,
      parentValue,
      meta: row.meta ?? {},
      isActive: row.is_active,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}
