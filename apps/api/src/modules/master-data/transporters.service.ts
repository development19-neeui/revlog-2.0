import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { TransporterRecord } from '@revlog/shared-types';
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
  regions: string[];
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
    region?: string,
  ): Promise<TransporterRecord[]> {
    const supabase = this.requestSupabase.getClient();
    let query = supabase
      .from('transporters')
      .select('*')
      .eq('brand_id', brandId)
      .order('name', { ascending: true });

    const trimmedRegion = region?.trim();
    if (trimmedRegion) {
      query = query.contains('regions', [trimmedRegion]);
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

    return (data ?? []).map((row) => this.mapRow(row));
  }

  async create(
    brandId: string,
    dto: CreateTransporterDto,
  ): Promise<TransporterRecord> {
    const normalizedRegions = await this.validateActiveRegions(brandId, dto.regions);
    const normalizedEmail = dto.email.trim().toLowerCase();
    const trimmedName = dto.name.trim();
    const trimmedPhone = dto.phone?.trim() || null;

    // Provision app_users (TRANSPORTER) + APPROVED membership FIRST so internal email
    // conflicts fail cleanly before inserting into transporters.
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
        regions: normalizedRegions,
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

    return this.mapRow(data);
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
    if (dto.regions !== undefined) {
      updatePayload['regions'] = await this.validateActiveRegions(brandId, dto.regions);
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

    return this.mapRow(updated);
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

  private async validateActiveRegions(
    brandId: string,
    inputRegions: string[],
  ): Promise<string[]> {
    const activeRegions = await this.metadataService.getActiveRegions(brandId);
    const activeByLower = new Map<string, string>(
      activeRegions.map((r) => [r.toLowerCase(), r]),
    );

    const matched: string[] = [];
    const seen = new Set<string>();
    const invalid: string[] = [];

    for (const raw of inputRegions) {
      const trimmed = raw.trim();
      if (!trimmed) {
        continue;
      }
      const lower = trimmed.toLowerCase();
      const canonical = activeByLower.get(lower);
      if (!canonical) {
        invalid.push(trimmed);
      } else if (!seen.has(lower)) {
        seen.add(lower);
        matched.push(canonical);
      }
    }

    if (invalid.length > 0) {
      throw new BadRequestException(
        `Unknown or inactive region(s): ${invalid.join(', ')}. Add them under /admin/metadata first.`,
      );
    }

    if (matched.length === 0) {
      throw new BadRequestException('Select at least one active region for the transporter');
    }

    return matched;
  }

  private mapRow(row: TransporterRow): TransporterRecord {
    return {
      id: row.id,
      brandId: row.brand_id,
      name: row.name,
      regions: row.regions ?? [],
      email: row.email,
      phone: row.phone,
      requirements: row.requirements ?? {},
      legacyMongoId: row.legacy_mongo_id,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}
