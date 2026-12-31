import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { BulkImportResultDto, DealerRecord } from '@revlog/shared-types';
import type { Response } from 'express';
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

interface UploadedSpreadsheetFile {
  buffer: Buffer;
  originalname?: string;
}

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
    @Query('status') status?: string,
  ): Promise<DealerRecord[]> {
    return this.dealersService.list(tenant.brandId, search, regionId, status);
  }

  @Get('template')
  @AllowedUserTypes('BRAND_ADMIN', 'BUSINESS_USER')
  async downloadTemplate(
    @CurrentTenant() tenant: TenantContext,
    @Res() res: Response,
  ): Promise<void> {
    const buffer = await this.dealersService.generateTemplateWorkbook(
      tenant.brandId,
    );
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="revlog-dealers-template.xlsx"',
    );
    res.send(buffer);
  }

  @Get('export-dump')
  @AllowedUserTypes('BRAND_ADMIN', 'BUSINESS_USER')
  async exportDump(
    @CurrentTenant() tenant: TenantContext,
    @Res() res: Response,
  ): Promise<void> {
    const buffer = await this.dealersService.generateDumpWorkbook(
      tenant.brandId,
    );
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="revlog-dealers-dump.xlsx"',
    );
    res.send(buffer);
  }

  @Post()
  @AllowedUserTypes('BRAND_ADMIN')
  create(
    @CurrentTenant() tenant: TenantContext,
    @Body() dto: CreateDealerDto,
  ): Promise<DealerRecord> {
    return this.dealersService.create(tenant.brandId, dto);
  }

  @Post('bulk')
  @AllowedUserTypes('BRAND_ADMIN')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 5 * 1024 * 1024 },
    }),
  )
  bulkUpsert(
    @CurrentTenant() tenant: TenantContext,
    @UploadedFile() file?: UploadedSpreadsheetFile,
  ): Promise<BulkImportResultDto> {
    if (!file) {
      throw new BadRequestException('Please attach an Excel (.xlsx/.xls/.csv) file');
    }
    return this.dealersService.bulkUpsertFromBuffer(tenant.brandId, file.buffer);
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
