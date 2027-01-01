import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import {
  ALLOWED_ATTACHMENT_MIME_TYPES,
  MAX_ATTACHMENT_SIZE_BYTES,
  REVLOG_ATTACHMENTS_BUCKET,
  TRACKER_DEALER_SEARCH_LIMIT,
  TRACKER_PRODUCT_SEARCH_LIMIT,
  type AllowedAttachmentMimeType,
  type ApiSuccessEnvelope,
  type BulkItemValidationResultDto,
  type ConfirmAttachmentDto,
  type CreateReturnTicketDto,
  type CreateTicketCommentDto,
  type PaginatedResult,
  type ReturnTicketCreatedDto,
  type SignedUploadUrlRequestDto,
  type SignedUploadUrlResponseDto,
  type TicketAttachmentDto,
  type TrackerCreateOptionsDto,
  type TrackerDashboardFilterOptionsDto,
  type TrackerDashboardSummaryDto,
  type TrackerDealerOptionDto,
  type TrackerProductOptionDto,
  type TrackerReturnDetailActivityLogDto,
  type TrackerReturnDetailDto,
  type TrackerReturnListItemDto,
  type TrackerReturnListQueryDto,
} from '@revlog/shared-types';
import imageCompression from 'browser-image-compression';
import { firstValueFrom, Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { environment } from '../../../environments/environment';
import { ApiService } from './api.service';
import { SupabaseClientService } from './supabase-client.service';

export interface QueuedReturnAttachment {
  localId: string;
  fileName: string;
  fileType: AllowedAttachmentMimeType;
  originalSizeBytes: number;
  compressedSizeBytes: number;
  wasCompressed: boolean;
  blob: Blob;
  previewUrl: string | null;
}

const ALLOWED_MIME_SET = new Set<string>(ALLOWED_ATTACHMENT_MIME_TYPES);

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 KB';
  }
  if (bytes >= 1_048_576) {
    return `${(bytes / 1_048_576).toFixed(2)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function isAllowedAttachmentMime(
  mimeType: string,
): mimeType is AllowedAttachmentMimeType {
  return ALLOWED_MIME_SET.has(mimeType);
}

@Injectable({
  providedIn: 'root',
})
export class ReturnsApiService {
  private readonly api = inject(ApiService);
  private readonly http = inject(HttpClient);
  private readonly supabaseClient = inject(SupabaseClientService);
  private readonly baseUrl = environment.apiBaseUrl.replace(/\/$/, '');

  getDashboardSummary(): Observable<TrackerDashboardSummaryDto> {
    return this.api.get<TrackerDashboardSummaryDto>(
      '/tracker/dashboard/summary',
    );
  }

  getDashboardFilterOptions(): Observable<TrackerDashboardFilterOptionsDto> {
    return this.api.get<TrackerDashboardFilterOptionsDto>(
      '/tracker/dashboard/filter-options',
    );
  }

  listReturns(
    query: TrackerReturnListQueryDto = {},
  ): Observable<PaginatedResult<TrackerReturnListItemDto>> {
    return this.api.get<PaginatedResult<TrackerReturnListItemDto>>(
      '/tracker/returns',
      {
        page: query.page,
        limit: query.limit,
        search: query.search?.trim() || undefined,
        dateFrom: query.dateFrom || undefined,
        dateTo: query.dateTo || undefined,
        minValue: query.minValue,
        maxValue: query.maxValue,
        stage: query.stage || undefined,
        regionId: query.regionId || undefined,
        returnTypeId: query.returnTypeId || undefined,
        assignedUserId: query.assignedUserId || undefined,
        myActionItems: query.myActionItems ? true : undefined,
        tatFilter: query.tatFilter || undefined,
      },
    );
  }

  getReturnDetail(ticketId: string): Observable<TrackerReturnDetailDto> {
    return this.api.get<TrackerReturnDetailDto>(`/tracker/returns/${ticketId}`);
  }

  addTicketComment(
    ticketId: string,
    comment: string,
  ): Observable<TrackerReturnDetailActivityLogDto> {
    return this.api.post<
      TrackerReturnDetailActivityLogDto,
      CreateTicketCommentDto
    >(`/tracker/returns/${ticketId}/comments`, { comment });
  }

  getCreateOptions(): Observable<TrackerCreateOptionsDto> {
    return this.api.get<TrackerCreateOptionsDto>('/tracker/create-options');
  }

  searchDealers(
    query = '',
    limit = TRACKER_DEALER_SEARCH_LIMIT,
  ): Observable<TrackerDealerOptionDto[]> {
    return this.api.get<TrackerDealerOptionDto[]>('/tracker/dealers/search', {
      q: query.trim() || undefined,
      limit,
    });
  }

  searchProducts(
    query: string,
    limit = TRACKER_PRODUCT_SEARCH_LIMIT,
  ): Observable<TrackerProductOptionDto[]> {
    return this.api.get<TrackerProductOptionDto[]>('/tracker/products/search', {
      q: query.trim(),
      limit,
    });
  }

  async downloadBulkItemsTemplate(): Promise<void> {
    const blob = await firstValueFrom(
      this.http.get(`${this.baseUrl}/tracker/returns/bulk-items/template`, {
        responseType: 'blob',
      }),
    );

    const url = URL.createObjectURL(blob);
    try {
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'revlog-return-items-template.xlsx';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  validateBulkItems(file: File): Observable<BulkItemValidationResultDto> {
    const formData = new FormData();
    formData.append('file', file);
    return this.http
      .post<ApiSuccessEnvelope<BulkItemValidationResultDto>>(
        `${this.baseUrl}/tracker/returns/bulk-items/validate`,
        formData,
      )
      .pipe(map((env) => env.data));
  }

  createReturn(dto: CreateReturnTicketDto): Observable<ReturnTicketCreatedDto> {
    return this.api.post<ReturnTicketCreatedDto, CreateReturnTicketDto>(
      '/tracker/returns',
      dto,
    );
  }

  createSignedUploadUrl(
    dto: SignedUploadUrlRequestDto,
  ): Observable<SignedUploadUrlResponseDto> {
    return this.api.post<SignedUploadUrlResponseDto, SignedUploadUrlRequestDto>(
      '/tracker/storage/signed-upload-url',
      dto,
    );
  }

  confirmAttachment(
    ticketId: string,
    dto: ConfirmAttachmentDto,
  ): Observable<TicketAttachmentDto> {
    return this.api.post<TicketAttachmentDto, ConfirmAttachmentDto>(
      `/tracker/returns/${ticketId}/attachments`,
      dto,
    );
  }

  async prepareLocalAttachment(file: File): Promise<QueuedReturnAttachment> {
    if (!isAllowedAttachmentMime(file.type)) {
      throw new Error(
        `Unsupported file "${file.name}". Only JPEG, PNG, WebP images and PDF documents are allowed.`,
      );
    }

    let finalBlob: Blob = file;
    let wasCompressed = false;

    if (file.type.startsWith('image/')) {
      try {
        const compressed = await imageCompression(file, {
          maxSizeMB: 1.2,
          maxWidthOrHeight: 1920,
          useWebWorker: true,
        });
        if (compressed.size > 0 && compressed.size < file.size) {
          finalBlob = compressed;
          wasCompressed = true;
        }
      } catch {
        // Fallback without WebWorker (e.g. restricted Safari / test environments)
        try {
          const fallbackCompressed = await imageCompression(file, {
            maxSizeMB: 1.2,
            maxWidthOrHeight: 1920,
            useWebWorker: false,
          });
          if (fallbackCompressed.size > 0 && fallbackCompressed.size < file.size) {
            finalBlob = fallbackCompressed;
            wasCompressed = true;
          }
        } catch {
          finalBlob = file;
        }
      }
    }

    if (finalBlob.size <= 0) {
      throw new Error(`File "${file.name}" is empty (0 bytes).`);
    }

    if (finalBlob.size > MAX_ATTACHMENT_SIZE_BYTES) {
      throw new Error(
        `File "${file.name}" (${formatBytesCompact(finalBlob.size)}) exceeds the 5 MB per-file limit.`,
      );
    }

    let previewUrl: string | null = null;
    if (typeof URL.createObjectURL === 'function') {
      try {
        previewUrl = URL.createObjectURL(finalBlob);
      } catch {
        previewUrl = null;
      }
    }

    const randomPart =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

    return {
      localId: randomPart,
      fileName: file.name,
      fileType: file.type,
      originalSizeBytes: file.size,
      compressedSizeBytes: finalBlob.size,
      wasCompressed,
      blob: finalBlob,
      previewUrl,
    };
  }

  async uploadQueuedAttachments(
    ticketId: string,
    stage: string,
    items: readonly QueuedReturnAttachment[],
    onProgress?: (completedCount: number, totalCount: number) => void,
  ): Promise<TicketAttachmentDto[]> {
    const confirmed: TicketAttachmentDto[] = [];
    const total = items.length;

    for (let idx = 0; idx < total; idx += 1) {
      const item = items[idx];
      onProgress?.(idx, total);

      const signed = await firstValueFrom(
        this.createSignedUploadUrl({
          ticketId,
          stage,
          fileName: item.fileName,
          fileType: item.fileType,
          fileSizeBytes: item.compressedSizeBytes,
        }),
      );

      await this.supabaseClient.uploadToSignedStorageUrl(
        signed.bucket || REVLOG_ATTACHMENTS_BUCKET,
        signed.storagePath,
        signed.token,
        item.blob,
        item.fileType,
      );

      const registered = await firstValueFrom(
        this.confirmAttachment(ticketId, {
          stage,
          fileName: item.fileName,
          fileType: item.fileType,
          fileSizeBytes: item.compressedSizeBytes,
          storagePath: signed.storagePath,
        }),
      );

      confirmed.push(registered);
      onProgress?.(idx + 1, total);
    }

    return confirmed;
  }
}
