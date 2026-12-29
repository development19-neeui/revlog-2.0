import { METADATA_KEYS, type MetadataKey } from '@revlog/shared-types';
import {
  IsBoolean,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateMetadataDto {
  @IsIn(METADATA_KEYS)
  metaKey!: MetadataKey;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  metaValue!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsUUID()
  parentId?: string;

  @IsOptional()
  @IsObject()
  meta?: Record<string, unknown>;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateMetadataDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  metaValue?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @IsOptional()
  @IsUUID()
  parentId?: string | null;

  @IsOptional()
  @IsObject()
  meta?: Record<string, unknown>;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateMetadataGroupAliasDto {
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  aliasLabel!: string;
}
