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
import {
  METADATA_KEYS,
  type CustomMetadataRecord,
  type MetadataKey,
} from '@revlog/shared-types';
import {
  AllowedUserTypes,
  CurrentTenant,
} from '../../common/decorators/auth.decorators';
import { ReadOnlySuperAdminGuard } from '../../common/guards/read-only-super-admin.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { SupabaseAuthGuard } from '../../common/guards/supabase-auth.guard';
import { TenantGuard } from '../../common/guards/tenant.guard';
import type { TenantContext } from '../../common/interfaces/authenticated-request.interface';
import { CreateMetadataDto, UpdateMetadataDto } from './dto/metadata.dto';
import { MetadataService } from './metadata.service';

@Controller('admin/metadata')
@UseGuards(SupabaseAuthGuard, ReadOnlySuperAdminGuard, TenantGuard, RolesGuard)
export class MetadataController {
  constructor(private readonly metadataService: MetadataService) {}

  @Get()
  @AllowedUserTypes('BRAND_ADMIN', 'BUSINESS_USER')
  list(
    @CurrentTenant() tenant: TenantContext,
    @Query('metaKey') metaKey?: string,
    @Query('parentId') parentId?: string,
    @Query('includeInactive') includeInactive?: string,
  ): Promise<CustomMetadataRecord[]> {
    const validKey =
      metaKey && (METADATA_KEYS as readonly string[]).includes(metaKey)
        ? (metaKey as MetadataKey)
        : undefined;
    const includeInactiveBool = includeInactive !== 'false';
    return this.metadataService.list(
      tenant.brandId,
      validKey,
      parentId?.trim() || undefined,
      includeInactiveBool,
    );
  }

  @Post()
  @AllowedUserTypes('BRAND_ADMIN')
  create(
    @CurrentTenant() tenant: TenantContext,
    @Body() dto: CreateMetadataDto,
  ): Promise<CustomMetadataRecord> {
    return this.metadataService.create(tenant.brandId, dto);
  }

  @Patch(':id')
  @AllowedUserTypes('BRAND_ADMIN')
  update(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateMetadataDto,
  ): Promise<CustomMetadataRecord> {
    return this.metadataService.update(tenant.brandId, id, dto);
  }

  @Delete(':id')
  @AllowedUserTypes('BRAND_ADMIN')
  remove(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<{ deleted: true; id: string }> {
    return this.metadataService.remove(tenant.brandId, id);
  }
}
