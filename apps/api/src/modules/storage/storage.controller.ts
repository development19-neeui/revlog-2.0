import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import type { SignedUploadUrlResponseDto } from '@revlog/shared-types';
import {
  AllowedUserTypes,
  CurrentTenant,
  Roles,
} from '../../common/decorators/auth.decorators';
import { ReadOnlySuperAdminGuard } from '../../common/guards/read-only-super-admin.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { SupabaseAuthGuard } from '../../common/guards/supabase-auth.guard';
import { TenantGuard } from '../../common/guards/tenant.guard';
import type { TenantContext } from '../../common/interfaces/authenticated-request.interface';
import { SignedUploadUrlInputDto } from '../returns/dto/returns.dto';
import { StorageService } from './storage.service';

@Controller('tracker/storage')
@UseGuards(SupabaseAuthGuard, ReadOnlySuperAdminGuard, TenantGuard, RolesGuard)
@AllowedUserTypes('BRAND_ADMIN', 'BUSINESS_USER')
export class StorageController {
  constructor(private readonly storageService: StorageService) {}

  @Post('signed-upload-url')
  @Roles('INITIATOR')
  createSignedUploadUrl(
    @CurrentTenant() tenant: TenantContext,
    @Body() dto: SignedUploadUrlInputDto,
  ): Promise<SignedUploadUrlResponseDto> {
    return this.storageService.createSignedUploadUrl(tenant.brandId, dto);
  }
}
