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
import type {
  BulkImportResultDto,
  MasterStatusFilter,
  PaginatedResult,
  ProductRecord,
} from '@revlog/shared-types';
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
import { CreateProductDto, UpdateProductDto } from './dto/products.dto';
import { ProductsService } from './products.service';

interface UploadedSpreadsheetFile {
  buffer: Buffer;
  originalname?: string;
  mimetype?: string;
  size?: number;
}

@Controller('admin/products')
@UseGuards(SupabaseAuthGuard, ReadOnlySuperAdminGuard, TenantGuard, RolesGuard)
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Get()
  @AllowedUserTypes('BRAND_ADMIN', 'BUSINESS_USER')
  list(
    @CurrentTenant() tenant: TenantContext,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('onlyActive') onlyActive?: string,
    @Query('productTypeId') productTypeId?: string,
    @Query('productGroupId') productGroupId?: string,
    @Query('productCategoryId') productCategoryId?: string,
    @Query('minPrice') minPrice?: string,
    @Query('maxPrice') maxPrice?: string,
    @Query('status') status?: string,
  ): Promise<PaginatedResult<ProductRecord>> {
    const normalizedStatus = status?.trim().toUpperCase();
    const statusFilter: MasterStatusFilter | undefined =
      normalizedStatus === 'ACTIVE' ||
      normalizedStatus === 'INACTIVE' ||
      normalizedStatus === 'ALL'
        ? normalizedStatus
        : undefined;

    const parsedMinPrice =
      minPrice !== undefined && minPrice.trim() !== ''
        ? Number(minPrice)
        : undefined;
    const parsedMaxPrice =
      maxPrice !== undefined && maxPrice.trim() !== ''
        ? Number(maxPrice)
        : undefined;

    return this.productsService.list(
      tenant.brandId,
      search,
      page ? Number(page) : 1,
      limit ? Number(limit) : 25,
      onlyActive === 'true',
      {
        productTypeId,
        productGroupId,
        productCategoryId,
        minPrice:
          parsedMinPrice !== undefined && Number.isFinite(parsedMinPrice)
            ? parsedMinPrice
            : undefined,
        maxPrice:
          parsedMaxPrice !== undefined && Number.isFinite(parsedMaxPrice)
            ? parsedMaxPrice
            : undefined,
        status: statusFilter,
      },
    );
  }

  @Get('template')
  @AllowedUserTypes('BRAND_ADMIN', 'BUSINESS_USER')
  async downloadTemplate(
    @CurrentTenant() tenant: TenantContext,
    @Res() res: Response,
  ): Promise<void> {
    const buffer = await this.productsService.generateTemplateWorkbook(
      tenant.brandId,
    );
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="revlog-products-template.xlsx"',
    );
    res.send(buffer);
  }

  @Get('export-dump')
  @AllowedUserTypes('BRAND_ADMIN', 'BUSINESS_USER')
  async exportDump(
    @CurrentTenant() tenant: TenantContext,
    @Res() res: Response,
  ): Promise<void> {
    const buffer = await this.productsService.generateDumpWorkbook(
      tenant.brandId,
    );
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="revlog-products-dump.xlsx"',
    );
    res.send(buffer);
  }

  @Post()
  @AllowedUserTypes('BRAND_ADMIN')
  create(
    @CurrentTenant() tenant: TenantContext,
    @Body() dto: CreateProductDto,
  ): Promise<ProductRecord> {
    return this.productsService.create(tenant.brandId, dto);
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
    return this.productsService.bulkUpsertFromBuffer(tenant.brandId, file.buffer);
  }

  @Patch(':id')
  @AllowedUserTypes('BRAND_ADMIN')
  update(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProductDto,
  ): Promise<ProductRecord> {
    return this.productsService.update(tenant.brandId, id, dto);
  }

  @Delete(':id')
  @AllowedUserTypes('BRAND_ADMIN')
  remove(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<{ deleted: true; id: string }> {
    return this.productsService.remove(tenant.brandId, id);
  }
}
