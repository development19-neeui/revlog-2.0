import { Type } from 'class-transformer';
import {
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

export const ALLOWED_LOGO_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/svg+xml',
] as const;

export const MAX_BRAND_LOGO_BYTES = 2_097_152; // 2 MB

export class BrandCompanyDetailsDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  gstTaxId?: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(160)
  supportEmail?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  supportPhone?: string;
}

export class CreateBrandLogoUploadUrlDto {
  @IsString()
  @MinLength(1)
  @MaxLength(140)
  fileName!: string;

  @IsIn(ALLOWED_LOGO_MIME_TYPES)
  contentType!: (typeof ALLOWED_LOGO_MIME_TYPES)[number];

  @IsInt()
  @Min(1)
  @Max(MAX_BRAND_LOGO_BYTES)
  fileSizeBytes!: number;
}

export class RegisterBrandDto {
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  brandName!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  ownerFullName!: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  ownerPhone?: string;

  @IsString()
  @MinLength(2)
  @MaxLength(160)
  location!: string;

  @IsString()
  @MinLength(5)
  @MaxLength(500)
  warehouseAddress!: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => BrandCompanyDetailsDto)
  companyDetails?: BrandCompanyDetailsDto;

  @IsOptional()
  @IsUrl({ require_tld: false })
  @MaxLength(1000)
  logoUrl?: string;
}

export class RegisterBusinessUserDto {
  @IsUUID()
  brandId!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  fullName!: string;

  @IsString()
  @MinLength(6)
  @MaxLength(30)
  phone!: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  code?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined && v !== '')
  @IsUUID()
  regionId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  department?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  function?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  designation?: string;
}
