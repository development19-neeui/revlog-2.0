import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import type {
  DoaRuleDto,
  EligibleApproverDto,
  SimulateDoaResultDto,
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
import { DoaService } from './doa.service';
import {
  CreateDoaRuleRequestDto,
  SimulateDoaRequestDto,
  UpdateDoaRuleRequestDto,
} from './dto/doa.dto';

@Controller('admin/doa')
@UseGuards(SupabaseAuthGuard, ReadOnlySuperAdminGuard, TenantGuard, RolesGuard)
@AllowedUserTypes('BRAND_ADMIN')
export class DoaController {
  constructor(private readonly doaService: DoaService) {}

  @Get('approvers')
  listEligibleApprovers(
    @CurrentTenant() tenant: TenantContext,
  ): Promise<EligibleApproverDto[]> {
    return this.doaService.listEligibleApprovers(tenant.brandId);
  }

  @Get()
  listRules(@CurrentTenant() tenant: TenantContext): Promise<DoaRuleDto[]> {
    return this.doaService.listRules(tenant.brandId);
  }

  @Post()
  createRule(
    @CurrentTenant() tenant: TenantContext,
    @Body() dto: CreateDoaRuleRequestDto,
  ): Promise<DoaRuleDto> {
    return this.doaService.createRule(tenant.brandId, dto);
  }

  @Put(':id')
  updateRule(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDoaRuleRequestDto,
  ): Promise<DoaRuleDto> {
    return this.doaService.updateRule(tenant.brandId, id, dto);
  }

  @Delete(':id')
  removeRule(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<{ deleted: true; id: string }> {
    return this.doaService.removeRule(tenant.brandId, id);
  }

  @Post('simulate')
  @HttpCode(HttpStatus.OK)
  simulate(
    @CurrentTenant() tenant: TenantContext,
    @Body() dto: SimulateDoaRequestDto,
  ): Promise<SimulateDoaResultDto> {
    return this.doaService.simulate(tenant.brandId, dto);
  }
}
