import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type {
  ApprovedBrandOption,
  BrandLogoSignedUploadResponse,
  BrandStatus,
  MembershipStatus,
  OnboardingBrandRegionsResponse,
  OnboardingResultResponse,
} from '@revlog/shared-types';
import type { ResolvedAuthContext } from '../../common/interfaces/authenticated-request.interface';
import { RequestSupabaseService } from '../../database/supabase-user-client.factory';
import type {
  CreateBrandLogoUploadUrlDto,
  RegisterBrandDto,
  RegisterBusinessUserDto,
} from './dto/onboarding.dto';

interface RpcOnboardingResult {
  user_id: string;
  brand_id: string;
  brand_name: string;
  brand_status: BrandStatus;
  membership_id: string;
  membership_status: MembershipStatus;
}

@Injectable()
export class OnboardingService {
  constructor(private readonly requestSupabase: RequestSupabaseService) {}

  async listApprovedBrands(): Promise<ApprovedBrandOption[]> {
    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase
      .from('brands')
      .select('id, name, location')
      .eq('status', 'APPROVED')
      .order('name', { ascending: true })
      .returns<ApprovedBrandOption[]>();

    if (error) {
      throw new BadRequestException(`Failed to fetch approved brands: ${error.message}`);
    }

    return data ?? [];
  }

  async listApprovedBrandRegions(
    brandId: string,
  ): Promise<OnboardingBrandRegionsResponse> {
    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase.rpc('get_onboarding_brand_regions', {
      p_brand_id: brandId,
    });

    if (error || !data) {
      throw new BadRequestException(
        `Failed to fetch brand regions: ${error?.message ?? 'Unknown error'}`,
      );
    }

    const parsed = data as {
      regionAlias?: string;
      regions?: Array<{ id: string; label: string }>;
    };
    return {
      regionAlias: parsed.regionAlias ?? 'Regions',
      regions: Array.isArray(parsed.regions) ? parsed.regions : [],
    };
  }

  async createBrandLogoUploadUrl(
    authContext: ResolvedAuthContext,
    dto: CreateBrandLogoUploadUrlDto,
  ): Promise<BrandLogoSignedUploadResponse> {
    this.ensureEligibleForOnboarding(authContext);

    const sanitizedName = dto.fileName
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .slice(0, 80);
    const objectPath = `${authContext.authUserId}/${randomUUID()}-${sanitizedName}`;

    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase.storage
      .from('brand-logos')
      .createSignedUploadUrl(objectPath);

    if (error || !data) {
      throw new BadRequestException(
        `Unable to generate brand logo upload URL: ${error?.message ?? 'Unknown storage error'}`,
      );
    }

    const { data: publicUrlData } = supabase.storage
      .from('brand-logos')
      .getPublicUrl(objectPath);

    return {
      signedUrl: data.signedUrl,
      token: data.token,
      path: data.path,
      publicUrl: publicUrlData.publicUrl,
    };
  }

  async registerBrand(
    authContext: ResolvedAuthContext,
    dto: RegisterBrandDto,
  ): Promise<OnboardingResultResponse> {
    this.ensureEligibleForOnboarding(authContext);

    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase.rpc('register_brand_onboarding', {
      p_brand_name: dto.brandName.trim(),
      p_owner_full_name: dto.ownerFullName.trim(),
      p_owner_phone: dto.ownerPhone?.trim() ?? '',
      p_location: dto.location.trim(),
      p_warehouse_address: dto.warehouseAddress.trim(),
      p_company_details: dto.companyDetails ?? {},
      p_logo_url: dto.logoUrl?.trim() ?? null,
    });

    if (error || !data) {
      if (error?.code === '23505') {
        throw new ConflictException(
          error.message.toLowerCase().includes('phone')
            ? 'Phone number is already registered to another user'
            : 'Account is already onboarded',
        );
      }
      throw new BadRequestException(
        `Brand registration failed: ${error?.message ?? 'Unknown error'}`,
      );
    }

    return this.mapOnboardingResult(data as RpcOnboardingResult);
  }

  async registerBusinessUser(
    authContext: ResolvedAuthContext,
    dto: RegisterBusinessUserDto,
  ): Promise<OnboardingResultResponse> {
    this.ensureEligibleForOnboarding(authContext);

    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase.rpc('register_business_user_onboarding', {
      p_brand_id: dto.brandId,
      p_full_name: dto.fullName.trim(),
      p_phone: dto.phone.trim(),
      p_code: dto.code?.trim() || null,
      p_region_id: dto.regionId?.trim() || null,
      p_department: dto.department?.trim() || null,
      p_function: dto.function?.trim() || null,
      p_designation: dto.designation?.trim() || null,
    });

    if (error || !data) {
      if (error?.code === '23505') {
        if (error.message.toLowerCase().includes('phone')) {
          throw new ConflictException(
            'Phone number is already registered to another RevLog user',
          );
        }
        if (error.message.toLowerCase().includes('code')) {
          throw new ConflictException(
            `Employee Code "${dto.code?.trim() ?? ''}" already exists in this brand`,
          );
        }
        throw new ConflictException('Account is already onboarded');
      }
      throw new BadRequestException(
        `Business User registration failed: ${error?.message ?? 'Unknown error'}`,
      );
    }

    return this.mapOnboardingResult(data as RpcOnboardingResult);
  }

  private ensureEligibleForOnboarding(authContext: ResolvedAuthContext): void {
    if (authContext.isSuperAdmin) {
      throw new ForbiddenException('Super Admin accounts do not use tenant onboarding');
    }
    if (authContext.appUser !== null) {
      throw new ConflictException('User account is already onboarded');
    }
  }

  private mapOnboardingResult(raw: RpcOnboardingResult): OnboardingResultResponse {
    return {
      userId: raw.user_id,
      brandId: raw.brand_id,
      brandName: raw.brand_name,
      brandStatus: raw.brand_status,
      membershipId: raw.membership_id,
      membershipStatus: raw.membership_status,
    };
  }
}
