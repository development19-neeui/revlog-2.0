import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  ALLOWED_ATTACHMENT_MIME_TYPES,
  MAX_ATTACHMENT_SIZE_BYTES,
  type AllowedAttachmentMimeType,
  type ConfirmAttachmentDto,
  type CreateReturnLineItemDto,
  type CreateReturnTicketDto,
  type CreateTicketCommentDto,
  type SignedUploadUrlRequestDto,
} from '@revlog/shared-types';

const ISO_DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const STAGE_KEY_REGEX = /^[A-Za-z0-9_]{2,32}$/;

export class CreateReturnLineItemInputDto implements CreateReturnLineItemDto {
  @IsUUID()
  productId!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  invoiceNumber!: string;

  @IsString()
  @Matches(ISO_DATE_ONLY_REGEX, {
    message: 'invoiceDate must be in YYYY-MM-DD format',
  })
  invoiceDate!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  initTotalQty!: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  initOkQty!: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  initScrapQty!: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  initDamagedQty!: number;
}

export class CreateReturnTicketInputDto implements CreateReturnTicketDto {
  @IsUUID()
  dealerId!: string;

  @IsUUID()
  returnTypeId!: string;

  @IsUUID()
  returnReasonId!: string;

  @IsOptional()
  @IsUUID()
  returnSubReasonId?: string | null;

  @IsOptional()
  @IsUUID()
  purchaseDurationId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(9_999_999_999.99)
  initialValue!: number;

  @IsOptional()
  @IsBoolean()
  isDirectToWarehouse?: boolean;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(2000)
  @ValidateNested({ each: true })
  @Type(() => CreateReturnLineItemInputDto)
  lineItems!: CreateReturnLineItemInputDto[];
}

export class SignedUploadUrlInputDto implements SignedUploadUrlRequestDto {
  @IsUUID()
  ticketId!: string;

  @IsString()
  @Matches(STAGE_KEY_REGEX, {
    message:
      'stage must be 2–32 alphanumeric/underscore characters (e.g., INITIATION)',
  })
  stage!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  fileName!: string;

  @IsString()
  @IsIn(ALLOWED_ATTACHMENT_MIME_TYPES)
  fileType!: AllowedAttachmentMimeType;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_ATTACHMENT_SIZE_BYTES)
  fileSizeBytes!: number;
}

export class ConfirmAttachmentInputDto implements ConfirmAttachmentDto {
  @IsString()
  @Matches(STAGE_KEY_REGEX, {
    message:
      'stage must be 2–32 alphanumeric/underscore characters (e.g., INITIATION)',
  })
  stage!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  fileName!: string;

  @IsString()
  @IsIn(ALLOWED_ATTACHMENT_MIME_TYPES)
  fileType!: AllowedAttachmentMimeType;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_ATTACHMENT_SIZE_BYTES)
  fileSizeBytes!: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(512)
  storagePath!: string;
}

export class CreateTicketCommentInputDto implements CreateTicketCommentDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  comment!: string;
}
