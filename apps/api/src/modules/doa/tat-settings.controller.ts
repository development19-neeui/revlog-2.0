import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import type { StageTatSettingDto } from '@revlog/shared-types';
import {
  AllowedUserTypes,
  CurrentTenant,
} from '../../common/decorators/auth.decorators';
import { ReadOnlySuperAdminGuard } from '../../common/guards/read-only-super-admin.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { SupabaseAuthGuard } from '../../common/guards/supabase-auth.guard';
import { TenantGuard } from '../../common/guards/tenant.guard';
import type { TenantContext } from '../../common/interfaces/authenticated-request.interface';
import { BulkUpdateStageTatRequestDto } from './dto/doa.dto';
import { TatSettingsService } from './tat-settings.service';

@Controller('admin/tat-settings')
@UseGuards(SupabaseAuthGuard, ReadOnlySuperAdminGuard, TenantGuard, RolesGuard)
@AllowedUserTypes('BRAND_ADMIN')
export class TatSettingsController {
  constructor(private readonly tatSettingsService: TatSettingsService) {}

  @Get()
  listSettings(
    @CurrentTenant() tenant: TenantContext,
  ): Promise<StageTatSettingDto[]> {
    return this.tatSettingsService.listSettings(tenant.brandId);
  }

  @Put()
  bulkUpsertSettings(
    @CurrentTenant() tenant: TenantContext,
    @Body() dto: BulkUpdateStageTatRequestDto,
  ): Promise<StageTatSettingDto[]> {
    return this.tatSettingsService.bulkUpsertSettings(tenant.brandId, dto);
  }
}
