import {
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export const SUPER_ADMIN_BRAND_DECISION_STATUSES = [
  'APPROVED',
  'ON_HOLD',
  'REJECTED',
] as const;

export type SuperAdminBrandDecisionStatus =
  (typeof SUPER_ADMIN_BRAND_DECISION_STATUSES)[number];

export class UpdateBrandStatusDto {
  @IsIn(SUPER_ADMIN_BRAND_DECISION_STATUSES)
  status!: SuperAdminBrandDecisionStatus;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  remarks?: string;
}

export class AddSuperAdminEmailDto {
  @IsEmail()
  @MaxLength(160)
  email!: string;
}
