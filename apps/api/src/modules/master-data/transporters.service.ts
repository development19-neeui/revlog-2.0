import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  TransporterRecord,
  TransporterRegionSummary,
} from '@revlog/shared-types';
import { RequestSupabaseService } from '../../database/supabase-user-client.factory';
import type {
  CreateTransporterDto,
  UpdateTransporterDto,
} from './dto/transporters.dto';
import { MetadataService } from './metadata.service';

interface TransporterRow {
  id: string;
  brand_id: string;
  name: string;
  region_ids: string[];
  email: string;
  phone: string | null;
  requirements: Record<string, unknown> | null;
  legacy_mongo_id: string | null;
  created_at: string;
  updated_at: string;
}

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

    const trimmedSearch = search?.trim();
    if (trimmedSearch) {
      const escaped = trimmedSearch.replace(/[%_,]/g, '');
      query = query.or(
        `name.ilike.%${escaped}%,email.ilike.%${escaped}%,phone.ilike.%${escaped}%`,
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
        name: trimmedName,
        region_ids: validatedRegions.map((r) => r.id),
        email: normalizedEmail,
        phone: trimmedPhone,
        requirements: dto.requirements ?? {},
      })
      .select('*')
      .single<TransporterRow>();

    if (error) {
      if (error.code === '23505') {
        throw new ConflictException(
          `A transporter with email "${normalizedEmail}" already exists for this brand`,
        );
      }
      throw new BadRequestException(`Failed to create transporter: ${error.message}`);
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
      dto.phone !== undefined ? dto.phone.trim() || null : existing.phone;

    const updatePayload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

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

    await this.provisionTransporterUser(brandId, nextEmail, nextName, nextPhone);

    const { data: updated, error: updateError } = await supabase
      .from('transporters')
      .update(updatePayload)
      .eq('brand_id', brandId)
      .eq('id', id)
      .select('*')
      .single<TransporterRow>();

    if (updateError) {
      if (updateError.code === '23505') {
        throw new ConflictException(
          `Another transporter with email "${nextEmail}" already exists for this brand`,
        );
      }
      throw new BadRequestException(`Failed to update transporter: ${updateError.message}`);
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
      name: row.name,
      regionIds: row.region_ids ?? [],
      regionLabels,
      email: row.email,
      phone: row.phone,
      requirements: row.requirements ?? {},
      legacyMongoId: row.legacy_mongo_id,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}
