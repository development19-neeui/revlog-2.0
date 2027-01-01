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
  RETURN_TICKET_STAGES,
  TRACKER_DEALER_SEARCH_LIMIT,
  TRACKER_PRODUCT_SEARCH_LIMIT,
  TRACKER_TAT_FILTERS,
  type BulkItemValidationResultDto,
  type PaginatedResult,
  type ReturnTicketCreatedDto,
  type TicketAttachmentDto,
  type TrackerCreateOptionsDto,
  type TrackerDashboardFilterOptionsDto,
  type TrackerDashboardStageFilter,
  type TrackerDashboardSummaryDto,
  type TrackerDealerOptionDto,
  type TrackerProductOptionDto,
  type TrackerReturnDetailActivityLogDto,
  type TrackerReturnDetailDto,
  type TrackerReturnListItemDto,
  type TrackerTatFilter,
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
  CreateTicketCommentInputDto,
} from './dto/returns.dto';
import { ReturnsService } from './returns.service';
import { TrackerDashboardService } from './tracker-dashboard.service';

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
    private readonly dashboardService: TrackerDashboardService,
  ) {}

  @Get('dashboard/summary')
  getDashboardSummary(
    @CurrentAuth() auth: ResolvedAuthContext,
    @CurrentTenant() tenant: TenantContext,
  ): Promise<TrackerDashboardSummaryDto> {
    return this.dashboardService.getDashboardSummary(
      tenant.brandId,
      auth.appUser?.id ?? null,
    );
  }

  @Get('dashboard/filter-options')
  getDashboardFilterOptions(
    @CurrentTenant() tenant: TenantContext,
  ): Promise<TrackerDashboardFilterOptionsDto> {
    return this.dashboardService.getDashboardFilterOptions(tenant.brandId);
  }

  @Get('returns')
  listReturns(
    @CurrentAuth() auth: ResolvedAuthContext,
    @CurrentTenant() tenant: TenantContext,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('minValue') minValue?: string,
    @Query('maxValue') maxValue?: string,
    @Query('stage') stage?: string,
    @Query('regionId') regionId?: string,
    @Query('returnTypeId') returnTypeId?: string,
    @Query('assignedUserId') assignedUserId?: string,
    @Query('myActionItems') myActionItems?: string,
    @Query('tatFilter') tatFilter?: string,
  ): Promise<PaginatedResult<TrackerReturnListItemDto>> {
    const validStageSet = new Set<string>([
      ...RETURN_TICKET_STAGES,
      'CLOSURE_PENDING',
    ]);
    const normalizedStage = stage?.trim().toUpperCase();
    const parsedStage: TrackerDashboardStageFilter | undefined =
      normalizedStage && validStageSet.has(normalizedStage)
        ? (normalizedStage as TrackerDashboardStageFilter)
        : undefined;

    const validTatSet = new Set<string>(TRACKER_TAT_FILTERS);
    const normalizedTat = tatFilter?.trim().toUpperCase();
    const parsedTat: TrackerTatFilter | undefined =
      normalizedTat && validTatSet.has(normalizedTat)
        ? (normalizedTat as TrackerTatFilter)
        : undefined;

    const parsedMin =
      minValue !== undefined && minValue.trim() !== ''
        ? Number(minValue)
        : undefined;
    const parsedMax =
      maxValue !== undefined && maxValue.trim() !== ''
        ? Number(maxValue)
        : undefined;

    return this.dashboardService.listReturns(
      tenant.brandId,
      auth.appUser?.id ?? null,
      {
        page: page ? Number(page) : 1,
        limit: limit ? Number(limit) : 20,
        search,
        dateFrom: dateFrom?.trim() || undefined,
        dateTo: dateTo?.trim() || undefined,
        minValue:
          parsedMin !== undefined && Number.isFinite(parsedMin)
            ? parsedMin
            : undefined,
        maxValue:
          parsedMax !== undefined && Number.isFinite(parsedMax)
            ? parsedMax
            : undefined,
        stage: parsedStage,
        regionId: regionId?.trim() || undefined,
        returnTypeId: returnTypeId?.trim() || undefined,
        assignedUserId: assignedUserId?.trim() || undefined,
        myActionItems: myActionItems === 'true',
        tatFilter: parsedTat,
      },
    );
  }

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

  @Get('returns/:id')
  getReturnDetail(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<TrackerReturnDetailDto> {
    return this.dashboardService.getReturnDetail(tenant.brandId, id);
  }

  @Post('returns/:id/comments')
  addComment(
    @CurrentAuth() auth: ResolvedAuthContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateTicketCommentInputDto,
  ): Promise<TrackerReturnDetailActivityLogDto> {
    return this.dashboardService.addComment(
      tenant.brandId,
      auth,
      id,
      dto.comment,
    );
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
