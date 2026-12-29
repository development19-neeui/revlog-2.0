import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { DealerRecord } from '@revlog/shared-types';
import { RequestSupabaseService } from '../../database/supabase-user-client.factory';
import type { CreateDealerDto, UpdateDealerDto } from './dto/dealers.dto';
import { MetadataService } from './metadata.service';

interface DealerRow {
  id: string;
  brand_id: string;
  dealer_code: string;
  name: string;
  company_name: string | null;
  business_type: string | null;
  customer_type: string | null;
  email: string | null;
  phone: string | null;
  address: string;
  region_id: string;
  legacy_mongo_id: string | null;
  created_at: string;
  updated_at: string;
}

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

    const trimmedSearch = search?.trim();
    if (trimmedSearch) {
      const escaped = trimmedSearch.replace(/[%_,]/g, '');
      query = query.or(
        `dealer_code.ilike.%${escaped}%,name.ilike.%${escaped}%,company_name.ilike.%${escaped}%`,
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
    const dealerCode = await this.generateNextDealerCode(brandId);

    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase
      .from('dealers')
      .insert({
        brand_id: brandId,
        dealer_code: dealerCode,
        name: dto.name.trim(),
        company_name: dto.companyName?.trim() || null,
        business_type: dto.businessType?.trim() || null,
        customer_type: dto.customerType?.trim() || null,
        email: dto.email?.trim().toLowerCase() || null,
        phone: dto.phone?.trim() || null,
        address: dto.address.trim(),
        region_id: regionMeta.id,
      })
      .select('*')
      .single<DealerRow>();

    if (error) {
      throw new BadRequestException(`Failed to create dealer: ${error.message}`);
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
      updatePayload['email'] = dto.email.trim().toLowerCase() || null;
    }
    if (dto.phone !== undefined) {
      updatePayload['phone'] = dto.phone.trim() || null;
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

    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase
      .from('dealers')
      .update(updatePayload)
      .eq('brand_id', brandId)
      .eq('id', id)
      .select('*')
      .maybeSingle<DealerRow>();

    if (error) {
      throw new BadRequestException(`Failed to update dealer: ${error.message}`);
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
      dealerCode: row.dealer_code,
      name: row.name,
      companyName: row.company_name,
      businessType: row.business_type,
      customerType: row.customer_type,
      email: row.email,
      phone: row.phone,
      address: row.address,
      regionId: row.region_id,
      regionLabel,
      legacyMongoId: row.legacy_mongo_id,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}
