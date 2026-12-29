import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import type { DealerRecord } from '@revlog/shared-types';
import {
  AllowedUserTypes,
  CurrentTenant,
} from '../../common/decorators/auth.decorators';
import { ReadOnlySuperAdminGuard } from '../../common/guards/read-only-super-admin.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { SupabaseAuthGuard } from '../../common/guards/supabase-auth.guard';
import { TenantGuard } from '../../common/guards/tenant.guard';
import type { TenantContext } from '../../common/interfaces/authenticated-request.interface';
import { DealersService } from './dealers.service';
import { CreateDealerDto, UpdateDealerDto } from './dto/dealers.dto';

@Controller('admin/dealers')
@UseGuards(SupabaseAuthGuard, ReadOnlySuperAdminGuard, TenantGuard, RolesGuard)
export class DealersController {
  constructor(private readonly dealersService: DealersService) {}

  @Get()
  @AllowedUserTypes('BRAND_ADMIN', 'BUSINESS_USER')
  list(
    @CurrentTenant() tenant: TenantContext,
    @Query('search') search?: string,
    @Query('regionId') regionId?: string,
  ): Promise<DealerRecord[]> {
    return this.dealersService.list(tenant.brandId, search, regionId);
  }

  @Post()
  @AllowedUserTypes('BRAND_ADMIN')
  create(
    @CurrentTenant() tenant: TenantContext,
    @Body() dto: CreateDealerDto,
  ): Promise<DealerRecord> {
    return this.dealersService.create(tenant.brandId, dto);
  }

  @Patch(':id')
  @AllowedUserTypes('BRAND_ADMIN')
  update(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDealerDto,
  ): Promise<DealerRecord> {
    return this.dealersService.update(tenant.brandId, id, dto);
  }

  @Delete(':id')
  @AllowedUserTypes('BRAND_ADMIN')
  remove(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<{ deleted: true; id: string }> {
    return this.dealersService.remove(tenant.brandId, id);
  }
}
