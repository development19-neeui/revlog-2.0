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
  BRAND_STATUSES,
  type BrandGovernanceRecord,
  type BrandStatus,
  type SuperAdminAllowlistEntry,
} from '@revlog/shared-types';
import {
  AllowSuperAdminWrite,
  CurrentAuth,
} from '../../common/decorators/auth.decorators';
import { ReadOnlySuperAdminGuard } from '../../common/guards/read-only-super-admin.guard';
import { SuperAdminGuard } from '../../common/guards/super-admin.guard';
import { SupabaseAuthGuard } from '../../common/guards/supabase-auth.guard';
import type { ResolvedAuthContext } from '../../common/interfaces/authenticated-request.interface';
import {
  AddSuperAdminEmailDto,
  UpdateBrandStatusDto,
} from './dto/super-admin.dto';
import { SuperAdminService } from './super-admin.service';

@Controller('admin/super')
@UseGuards(SupabaseAuthGuard, SuperAdminGuard, ReadOnlySuperAdminGuard)
@AllowSuperAdminWrite()
export class SuperAdminController {
  constructor(private readonly superAdminService: SuperAdminService) {}

  @Get('brands')
  listBrands(@Query('status') status?: string): Promise<BrandGovernanceRecord[]> {
    const validStatus =
      status && (BRAND_STATUSES as readonly string[]).includes(status)
        ? (status as BrandStatus)
        : undefined;
    return this.superAdminService.listBrands(validStatus);
  }

  @Patch('brands/:brandId/status')
  updateBrandStatus(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Body() dto: UpdateBrandStatusDto,
  ): Promise<BrandGovernanceRecord> {
    return this.superAdminService.updateBrandStatus(brandId, dto);
  }

  @Get('allowlist')
  listAllowlist(): Promise<SuperAdminAllowlistEntry[]> {
    return this.superAdminService.listAllowlist();
  }

  @Post('allowlist')
  addAllowlistEmail(
    @CurrentAuth() authContext: ResolvedAuthContext,
    @Body() dto: AddSuperAdminEmailDto,
  ): Promise<SuperAdminAllowlistEntry> {
    return this.superAdminService.addAllowlistEmail(authContext, dto);
  }

  @Delete('allowlist/:id')
  removeAllowlistEmail(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<{ deletedId: string }> {
    return this.superAdminService.removeAllowlistEmail(id);
  }
}
