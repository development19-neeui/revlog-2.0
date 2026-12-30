import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  MEMBERSHIP_STATUSES,
  type BrandBusinessUserRecord,
  type MembershipStatus,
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
import { BrandUsersService } from './brand-users.service';
import {
  DecideBusinessUserDto,
  UpdateBusinessUserRolesDto,
  UpdateUserDto,
} from './dto/brand-users.dto';

@Controller('admin/users')
@UseGuards(SupabaseAuthGuard, ReadOnlySuperAdminGuard, TenantGuard, RolesGuard)
@AllowedUserTypes('BRAND_ADMIN')
export class BrandUsersController {
  constructor(private readonly brandUsersService: BrandUsersService) {}

  @Get()
  listUsers(
    @CurrentTenant() tenant: TenantContext,
    @Query('status') status?: string,
  ): Promise<BrandBusinessUserRecord[]> {
    const validStatus =
      status && (MEMBERSHIP_STATUSES as readonly string[]).includes(status)
        ? (status as MembershipStatus)
        : undefined;
    return this.brandUsersService.listBusinessUsers(tenant.brandId, validStatus);
  }

  @Patch(':userId/decision')
  decideUser(
    @CurrentTenant() tenant: TenantContext,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: DecideBusinessUserDto,
  ): Promise<BrandBusinessUserRecord> {
    return this.brandUsersService.decideBusinessUser(tenant.brandId, userId, dto);
  }

  @Put(':userId/roles')
  updateRoles(
    @CurrentTenant() tenant: TenantContext,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: UpdateBusinessUserRolesDto,
  ): Promise<BrandBusinessUserRecord> {
    return this.brandUsersService.updateBusinessUserRoles(
      tenant.brandId,
      userId,
      dto,
    );
  }

  @Patch(':userId')
  updateUser(
    @CurrentTenant() tenant: TenantContext,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: UpdateUserDto,
  ): Promise<BrandBusinessUserRecord> {
    return this.brandUsersService.updateBrandUser(tenant.brandId, userId, dto);
  }
}
