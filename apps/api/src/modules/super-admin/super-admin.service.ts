import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  BrandCompanyDetails,
  BrandGovernanceRecord,
  BrandStatus,
  SuperAdminAllowlistEntry,
} from '@revlog/shared-types';
import type { ResolvedAuthContext } from '../../common/interfaces/authenticated-request.interface';
import { RequestSupabaseService } from '../../database/supabase-user-client.factory';
import type {
  AddSuperAdminEmailDto,
  UpdateBrandStatusDto,
} from './dto/super-admin.dto';

interface BrandRow {
  id: string;
  name: string;
  location: string | null;
  warehouse_address: string | null;
  logo_url: string | null;
  company_details: BrandCompanyDetails | null;
  owner_email: string;
  status: BrandStatus;
  status_remarks: string | null;
  created_at: string;
  updated_at: string;
}

interface AllowlistRow {
  id: string;
  email: string;
  added_by: string | null;
  created_at: string;
}

@Injectable()
export class SuperAdminService {
  constructor(private readonly requestSupabase: RequestSupabaseService) {}

  async listBrands(statusFilter?: BrandStatus): Promise<BrandGovernanceRecord[]> {
    const supabase = this.requestSupabase.getClient();
    let query = supabase
      .from('brands')
      .select(
        'id, name, location, warehouse_address, logo_url, company_details, owner_email, status, status_remarks, created_at, updated_at',
      )
      .order('created_at', { ascending: false });

    if (statusFilter) {
      query = query.eq('status', statusFilter);
    }

    const { data, error } = await query.returns<BrandRow[]>();
    if (error) {
      throw new BadRequestException(`Failed to list brands: ${error.message}`);
    }

    return (data ?? []).map((row) => this.mapBrandRow(row));
  }

  async updateBrandStatus(
    brandId: string,
    dto: UpdateBrandStatusDto,
  ): Promise<BrandGovernanceRecord> {
    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase
      .from('brands')
      .update({
        status: dto.status,
        status_remarks: dto.remarks?.trim() ? dto.remarks.trim() : null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', brandId)
      .select(
        'id, name, location, warehouse_address, logo_url, company_details, owner_email, status, status_remarks, created_at, updated_at',
      )
      .maybeSingle<BrandRow>();

    if (error) {
      throw new BadRequestException(`Failed to update brand status: ${error.message}`);
    }
    if (!data) {
      throw new NotFoundException(`Brand ${brandId} was not found`);
    }

    return this.mapBrandRow(data);
  }

  async listAllowlist(): Promise<SuperAdminAllowlistEntry[]> {
    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase
      .from('super_admin_allowlist')
      .select('id, email, added_by, created_at')
      .order('created_at', { ascending: true })
      .returns<AllowlistRow[]>();

    if (error) {
      throw new BadRequestException(
        `Failed to list Super Admin allowlist: ${error.message}`,
      );
    }

    return (data ?? []).map((row) => this.mapAllowlistRow(row));
  }

  async addAllowlistEmail(
    authContext: ResolvedAuthContext,
    dto: AddSuperAdminEmailDto,
  ): Promise<SuperAdminAllowlistEntry> {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const supabase = this.requestSupabase.getClient();

    const { data: existing } = await supabase
      .from('super_admin_allowlist')
      .select('id')
      .ilike('email', normalizedEmail)
      .maybeSingle<{ id: string }>();

    if (existing) {
      throw new ConflictException(
        `Email ${normalizedEmail} is already in the Super Admin allowlist`,
      );
    }

    const { data, error } = await supabase
      .from('super_admin_allowlist')
      .insert({
        email: normalizedEmail,
        added_by: authContext.appUser?.id ?? null,
      })
      .select('id, email, added_by, created_at')
      .single<AllowlistRow>();

    if (error || !data) {
      if (error?.code === '23505') {
        throw new ConflictException(
          `Email ${normalizedEmail} is already in the Super Admin allowlist`,
        );
      }
      throw new BadRequestException(
        `Failed to add Super Admin email: ${error?.message ?? 'Unknown error'}`,
      );
    }

    return this.mapAllowlistRow(data);
  }

  async removeAllowlistEmail(id: string): Promise<{ deletedId: string }> {
    const supabase = this.requestSupabase.getClient();
    const { data: allRows, error: listError } = await supabase
      .from('super_admin_allowlist')
      .select('id, email')
      .returns<{ id: string; email: string }[]>();

    if (listError) {
      throw new BadRequestException(
        `Failed to check Super Admin allowlist count: ${listError.message}`,
      );
    }

    const entries = allRows ?? [];
    const targetExists = entries.some((entry) => entry.id === id);
    if (!targetExists) {
      throw new NotFoundException('Super Admin allowlist entry was not found');
    }

    if (entries.length <= 1) {
      throw new BadRequestException(
        'Cannot remove the last remaining Super Admin email',
      );
    }

    const { error: deleteError } = await supabase
      .from('super_admin_allowlist')
      .delete()
      .eq('id', id);

    if (deleteError) {
      throw new BadRequestException(
        `Failed to remove Super Admin email: ${deleteError.message}`,
      );
    }

    return { deletedId: id };
  }

  private mapBrandRow(row: BrandRow): BrandGovernanceRecord {
    return {
      id: row.id,
      name: row.name,
      location: row.location,
      warehouseAddress: row.warehouse_address,
      logoUrl: row.logo_url,
      companyDetails: row.company_details ?? {},
      ownerEmail: row.owner_email,
      status: row.status,
      statusRemarks: row.status_remarks,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  private mapAllowlistRow(row: AllowlistRow): SuperAdminAllowlistEntry {
    return {
      id: row.id,
      email: row.email,
      addedBy: row.added_by,
      createdAt: row.created_at,
    };
  }
}
