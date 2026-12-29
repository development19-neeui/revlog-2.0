import { ROLE_KEYS, type RoleKey } from '@revlog/shared-types';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsOptional,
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
}

export class UpdateBusinessUserRolesDto {
  @IsArray()
  @ArrayMaxSize(ROLE_KEYS.length)
  @IsIn(ROLE_KEYS, { each: true })
  roles!: RoleKey[];
}
