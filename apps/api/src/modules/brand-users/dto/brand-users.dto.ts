import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsOptional,
} from 'class-validator';
import { ROLE_KEYS, type RoleKey } from '@revlog/shared-types';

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
  @ArrayMinSize(1)
  @ArrayMaxSize(ROLE_KEYS.length)
  @IsIn(ROLE_KEYS, { each: true })
  roles!: RoleKey[];
}
