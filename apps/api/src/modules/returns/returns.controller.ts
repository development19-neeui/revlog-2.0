import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  TRACKER_DEALER_SEARCH_LIMIT,
  TRACKER_PRODUCT_SEARCH_LIMIT,
  type BulkItemValidationResultDto,
  type ReturnTicketCreatedDto,
  type TicketAttachmentDto,
  type TrackerCreateOptionsDto,
  type TrackerDealerOptionDto,
  type TrackerProductOptionDto,
} from '@revlog/shared-types';
import type { Response } from 'express';
import {
  AllowedUserTypes,
  CurrentAuth,
  CurrentTenant,
  Roles,
} from '../../common/decorators/auth.decorators';
import { ReadOnlySuperAdminGuard } from '../../common/guards/read-only-super-admin.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { SupabaseAuthGuard } from '../../common/guards/supabase-auth.guard';
import { TenantGuard } from '../../common/guards/tenant.guard';
import type {
  ResolvedAuthContext,
  TenantContext,
} from '../../common/interfaces/authenticated-request.interface';
import { StorageService } from '../storage/storage.service';
import {
  ConfirmAttachmentInputDto,
  CreateReturnTicketInputDto,
} from './dto/returns.dto';
import { ReturnsService } from './returns.service';

interface UploadedSpreadsheetFile {
  buffer: Buffer;
  originalname?: string;
  mimetype?: string;
  size?: number;
}

@Controller('tracker')
@UseGuards(SupabaseAuthGuard, ReadOnlySuperAdminGuard, TenantGuard, RolesGuard)
@AllowedUserTypes('BRAND_ADMIN', 'BUSINESS_USER')
export class ReturnsController {
  constructor(
    private readonly returnsService: ReturnsService,
    private readonly storageService: StorageService,
  ) {}

  @Get('create-options')
  getCreateOptions(
    @CurrentTenant() tenant: TenantContext,
  ): Promise<TrackerCreateOptionsDto> {
    return this.returnsService.getCreateOptions(tenant.brandId);
  }

  @Get('dealers/search')
  searchDealers(
    @CurrentTenant() tenant: TenantContext,
    @Query('q') q?: string,
    @Query('limit') limit?: string,
  ): Promise<TrackerDealerOptionDto[]> {
    const parsedLimit = limit ? Number(limit) : TRACKER_DEALER_SEARCH_LIMIT;
    return this.returnsService.searchActiveDealers(
      tenant.brandId,
      q,
      parsedLimit,
    );
  }

  @Get('products/search')
  searchProducts(
    @CurrentTenant() tenant: TenantContext,
    @Query('q') q?: string,
    @Query('limit') limit?: string,
  ): Promise<TrackerProductOptionDto[]> {
    const parsedLimit = limit ? Number(limit) : TRACKER_PRODUCT_SEARCH_LIMIT;
    return this.returnsService.searchActiveProducts(
      tenant.brandId,
      q,
      parsedLimit,
    );
  }

  @Get('returns/bulk-items/template')
  async downloadBulkItemsTemplate(
    @CurrentTenant() tenant: TenantContext,
    @Res() res: Response,
  ): Promise<void> {
    const buffer = await this.returnsService.generateBulkItemsTemplateWorkbook(
      tenant.brandId,
    );
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="revlog-return-items-template.xlsx"',
    );
    res.send(buffer);
  }

  @Post('returns/bulk-items/validate')
  @Roles('INITIATOR')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 5 * 1024 * 1024 },
    }),
  )
  validateBulkItems(
    @CurrentTenant() tenant: TenantContext,
    @UploadedFile() file?: UploadedSpreadsheetFile,
  ): Promise<BulkItemValidationResultDto> {
    if (!file) {
      throw new BadRequestException(
        'Please attach an Excel (.xlsx/.xls/.csv) file to validate',
      );
    }
    return this.returnsService.validateBulkItemsFromBuffer(
      tenant.brandId,
      file.buffer,
    );
  }

  @Post('returns')
  @Roles('INITIATOR')
  createReturn(
    @CurrentAuth() auth: ResolvedAuthContext,
    @CurrentTenant() tenant: TenantContext,
    @Body() dto: CreateReturnTicketInputDto,
  ): Promise<ReturnTicketCreatedDto> {
    const actorUserId = auth.appUser?.id;
    if (!actorUserId) {
      throw new ForbiddenException(
        'Authenticated app_users profile is required to initiate a return',
      );
    }
    return this.returnsService.create(tenant.brandId, actorUserId, dto);
  }

  @Post('returns/:ticketId/attachments')
  @Roles('INITIATOR')
  confirmAttachment(
    @CurrentAuth() auth: ResolvedAuthContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Body() dto: ConfirmAttachmentInputDto,
  ): Promise<TicketAttachmentDto> {
    const actorUserId = auth.appUser?.id;
    if (!actorUserId) {
      throw new ForbiddenException(
        'Authenticated app_users profile is required to register attachments',
      );
    }
    return this.storageService.confirmTicketAttachment(
      tenant.brandId,
      actorUserId,
      ticketId,
      dto,
    );
  }
}
