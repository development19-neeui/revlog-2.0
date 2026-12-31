import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ALLOWED_ATTACHMENT_MIME_TYPES,
  MAX_ATTACHMENT_SIZE_BYTES,
  MAX_ATTACHMENTS_PER_STAGE,
  REVLOG_ATTACHMENTS_BUCKET,
  type AllowedAttachmentMimeType,
  type ConfirmAttachmentDto,
  type ReturnTicketStage,
  type SignedUploadUrlRequestDto,
  type SignedUploadUrlResponseDto,
  type TicketAttachmentDto,
} from '@revlog/shared-types';
import { RequestSupabaseService } from '../../database/supabase-user-client.factory';

interface TicketStageLookupRow {
  id: string;
  brand_id: string;
  return_code: string;
  current_stage: ReturnTicketStage;
}

interface TicketAttachmentRow {
  id: string;
  ticket_id: string;
  brand_id: string;
  stage: string;
  file_name: string;
  file_type: string;
  file_size_bytes: number;
  storage_path: string;
  uploaded_by: string;
  created_at: string;
}

const TERMINAL_STAGES = new Set<ReturnTicketStage>([
  'CLOSED',
  'REJECTED',
  'CANCELLED',
]);

const ALLOWED_MIME_SET = new Set<string>(ALLOWED_ATTACHMENT_MIME_TYPES);

export function sanitizeStorageFileName(rawName: string): string {
  const cleaned = rawName
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_{2,}/g, '_')
    .slice(0, 80);
  return cleaned || 'attachment';
}

export function normalizeAttachmentStage(rawStage: string): string {
  const normalized = rawStage.trim().toUpperCase();
  if (!/^[A-Z0-9_]{2,32}$/.test(normalized)) {
    throw new BadRequestException(
      'Invalid attachment stage identifier (expected e.g. INITIATION, WAREHOUSE_RECEIPT, INSPECTION, CLOSURE)',
    );
  }
  return normalized;
}

export function assertValidAttachmentFileMeta(
  fileType: string,
  fileSizeBytes: number,
): asserts fileType is AllowedAttachmentMimeType {
  if (!ALLOWED_MIME_SET.has(fileType)) {
    throw new BadRequestException(
      `Unsupported attachment MIME type "${fileType}". Allowed types: JPEG, PNG, WebP, and PDF.`,
    );
  }
  if (
    !Number.isInteger(fileSizeBytes) ||
    fileSizeBytes <= 0 ||
    fileSizeBytes > MAX_ATTACHMENT_SIZE_BYTES
  ) {
    throw new BadRequestException(
      `Attachment file size must be between 1 byte and 5 MB (${MAX_ATTACHMENT_SIZE_BYTES} bytes).`,
    );
  }
}

@Injectable()
export class StorageService {
  constructor(private readonly requestSupabase: RequestSupabaseService) {}

  async createSignedUploadUrl(
    brandId: string,
    dto: SignedUploadUrlRequestDto,
  ): Promise<SignedUploadUrlResponseDto> {
    const normalizedStage = normalizeAttachmentStage(dto.stage);
    assertValidAttachmentFileMeta(dto.fileType, dto.fileSizeBytes);

    const ticket = await this.loadMutableBrandTicket(brandId, dto.ticketId);
    await this.assertStageAttachmentQuotaAvailable(
      brandId,
      ticket.id,
      normalizedStage,
    );

    const sanitizedFileName = sanitizeStorageFileName(dto.fileName);
    const storagePath = `${brandId}/${ticket.id}/${normalizedStage}/${randomUUID()}-${sanitizedFileName}`;

    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase.storage
      .from(REVLOG_ATTACHMENTS_BUCKET)
      .createSignedUploadUrl(storagePath);

    if (error || !data) {
      throw new BadRequestException(
        `Unable to generate signed upload URL: ${error?.message ?? 'Unknown storage error'}`,
      );
    }

    return {
      signedUrl: data.signedUrl,
      token: data.token,
      storagePath: data.path || storagePath,
      bucket: REVLOG_ATTACHMENTS_BUCKET,
    };
  }

  async confirmTicketAttachment(
    brandId: string,
    actorUserId: string,
    ticketId: string,
    dto: ConfirmAttachmentDto,
  ): Promise<TicketAttachmentDto> {
    const normalizedStage = normalizeAttachmentStage(dto.stage);
    assertValidAttachmentFileMeta(dto.fileType, dto.fileSizeBytes);

    const ticket = await this.loadMutableBrandTicket(brandId, ticketId);

    const expectedPrefix = `${brandId}/${ticket.id}/${normalizedStage}/`;
    const trimmedPath = dto.storagePath.trim();
    if (!trimmedPath.startsWith(expectedPrefix) || trimmedPath.includes('..')) {
      throw new BadRequestException(
        'Attachment storagePath does not match the authorized brand/ticket/stage folder prefix',
      );
    }

    await this.assertStageAttachmentQuotaAvailable(
      brandId,
      ticket.id,
      normalizedStage,
    );

    const supabase = this.requestSupabase.getClient();
    const { data: inserted, error: insertErr } = await supabase
      .from('ticket_attachments')
      .insert({
        ticket_id: ticket.id,
        brand_id: brandId,
        stage: normalizedStage,
        file_name: dto.fileName.trim(),
        file_type: dto.fileType,
        file_size_bytes: dto.fileSizeBytes,
        storage_path: trimmedPath,
        uploaded_by: actorUserId,
      })
      .select('*')
      .single<TicketAttachmentRow>();

    if (insertErr || !inserted) {
      if (insertErr?.code === '42501') {
        throw new ForbiddenException(
          'Registering ticket attachment was blocked by RLS policy',
        );
      }
      throw new BadRequestException(
        `Failed to register ticket attachment: ${insertErr?.message ?? 'Unknown error'}`,
      );
    }

    const nowIso = new Date().toISOString();
    await supabase.from('ticket_activity_logs').insert({
      ticket_id: ticket.id,
      brand_id: brandId,
      actor_user_id: actorUserId,
      event_type: 'ATTACHMENT_ADDED',
      message: `Attached "${inserted.file_name}" (${normalizedStage})`,
      meta: {
        attachmentId: inserted.id,
        stage: normalizedStage,
        fileName: inserted.file_name,
        fileType: inserted.file_type,
        fileSizeBytes: inserted.file_size_bytes,
      },
    });

    await supabase
      .from('return_tickets')
      .update({
        last_activity_at: nowIso,
        updated_at: nowIso,
      })
      .eq('brand_id', brandId)
      .eq('id', ticket.id);

    return {
      id: inserted.id,
      ticketId: inserted.ticket_id,
      brandId: inserted.brand_id,
      stage: inserted.stage,
      fileName: inserted.file_name,
      fileType: inserted.file_type,
      fileSizeBytes: inserted.file_size_bytes,
      storagePath: inserted.storage_path,
      uploadedBy: inserted.uploaded_by,
      createdAt: inserted.created_at,
    };
  }

  private async loadMutableBrandTicket(
    brandId: string,
    ticketId: string,
  ): Promise<TicketStageLookupRow> {
    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase
      .from('return_tickets')
      .select('id, brand_id, return_code, current_stage')
      .eq('brand_id', brandId)
      .eq('id', ticketId)
      .maybeSingle<TicketStageLookupRow>();

    if (error) {
      throw new BadRequestException(
        `Failed to verify return ticket: ${error.message}`,
      );
    }
    if (!data) {
      throw new NotFoundException(`Return ticket ${ticketId} not found`);
    }
    if (TERMINAL_STAGES.has(data.current_stage)) {
      throw new ConflictException(
        `Return ticket ${data.return_code} is ${data.current_stage} and cannot be modified`,
      );
    }

    return data;
  }

  private async assertStageAttachmentQuotaAvailable(
    brandId: string,
    ticketId: string,
    stage: string,
  ): Promise<void> {
    const supabase = this.requestSupabase.getClient();
    const { count, error } = await supabase
      .from('ticket_attachments')
      .select('id', { count: 'exact', head: true })
      .eq('brand_id', brandId)
      .eq('ticket_id', ticketId)
      .eq('stage', stage);

    if (error) {
      throw new BadRequestException(
        `Failed to check existing attachments count: ${error.message}`,
      );
    }

    if ((count ?? 0) >= MAX_ATTACHMENTS_PER_STAGE) {
      throw new BadRequestException(
        `Maximum ${MAX_ATTACHMENTS_PER_STAGE} attachments allowed per stage (${stage})`,
      );
    }
  }
}
