import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import type {
  ApprovedBrandOption,
  BrandLogoSignedUploadResponse,
  OnboardingBrandRegionsResponse,
  OnboardingResultResponse,
} from '@revlog/shared-types';
import { CurrentAuth } from '../../common/decorators/auth.decorators';
import { ReadOnlySuperAdminGuard } from '../../common/guards/read-only-super-admin.guard';
import { SupabaseAuthGuard } from '../../common/guards/supabase-auth.guard';
import type { ResolvedAuthContext } from '../../common/interfaces/authenticated-request.interface';
import {
  CreateBrandLogoUploadUrlDto,
  RegisterBrandDto,
  RegisterBusinessUserDto,
} from './dto/onboarding.dto';
import { OnboardingService } from './onboarding.service';

@Controller('onboarding')
@UseGuards(SupabaseAuthGuard, ReadOnlySuperAdminGuard)
export class OnboardingController {
  constructor(private readonly onboardingService: OnboardingService) {}

  @Get('brands')
  listApprovedBrands(): Promise<ApprovedBrandOption[]> {
    return this.onboardingService.listApprovedBrands();
  }

  @Get('brands/:brandId/regions')
  listBrandRegions(
    @Param('brandId', ParseUUIDPipe) brandId: string,
  ): Promise<OnboardingBrandRegionsResponse> {
    return this.onboardingService.listApprovedBrandRegions(brandId);
  }

  @Post('brand-logo/signed-url')
  createBrandLogoUploadUrl(
    @CurrentAuth() authContext: ResolvedAuthContext,
    @Body() dto: CreateBrandLogoUploadUrlDto,
  ): Promise<BrandLogoSignedUploadResponse> {
    return this.onboardingService.createBrandLogoUploadUrl(authContext, dto);
  }

  @Post('brand')
  registerBrand(
    @CurrentAuth() authContext: ResolvedAuthContext,
    @Body() dto: RegisterBrandDto,
  ): Promise<OnboardingResultResponse> {
    return this.onboardingService.registerBrand(authContext, dto);
  }

  @Post('business-user')
  registerBusinessUser(
    @CurrentAuth() authContext: ResolvedAuthContext,
    @Body() dto: RegisterBusinessUserDto,
  ): Promise<OnboardingResultResponse> {
    return this.onboardingService.registerBusinessUser(authContext, dto);
  }
}
