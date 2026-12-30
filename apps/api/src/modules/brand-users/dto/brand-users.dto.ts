import { ROLE_KEYS, type RoleKey } from '@revlog/shared-types';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';

export const BUSINESS_USER_DECISION_STATUSES = ['APPROVED', 'REJECTED'] as const;
export type BusinessUserDecisionStatus =
  (typeof BUSINESS_USER_DECISION_STATUSES)[number];

export class DecideBusinessUserDto {
  @IsIn(BUSINESS_USER_DECISION_STATUSES)
  status!: BusinessUserDecisionStatus;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(ROLE_KEYS.length)
  @IsIn(ROLE_KEYS, { each: true })
  roles?: RoleKey[];

  @IsOptional()
  @IsBoolean()
  is_brand_admin?: boolean;

  @IsOptional()
  @IsBoolean()
  isBrandAdmin?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  code?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined && v !== '')
  @IsUUID()
  regionId?: string | null;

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

export class UpdateBusinessUserRolesDto {
  @IsArray()
  @ArrayMaxSize(ROLE_KEYS.length)
  @IsIn(ROLE_KEYS, { each: true })
  roles!: RoleKey[];

  @IsOptional()
  @IsBoolean()
  is_brand_admin?: boolean;

  @IsOptional()
  @IsBoolean()
  isBrandAdmin?: boolean;
}

export class UpdateUserDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(ROLE_KEYS.length)
  @IsIn(ROLE_KEYS, { each: true })
  roles?: RoleKey[];

  @IsOptional()
  @IsBoolean()
  is_brand_admin?: boolean;

  @IsOptional()
  @IsBoolean()
  isBrandAdmin?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  code?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined && v !== '')
  @IsUUID()
  regionId?: string | null;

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

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  fullName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string;
}

export { UpdateUserDto as UpdateBrandUserDto };
