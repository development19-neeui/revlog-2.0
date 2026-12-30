import type { Request } from 'express';
import type {
  AppUserProfile,
  RoleKey,
  UserBrandMembershipSummary,
} from '@revlog/shared-types';

export interface ResolvedAuthContext {
  authUserId: string;
  email: string;
  accessToken: string;
  isSuperAdmin: boolean;
  isBrandAdmin?: boolean;
  appUser: AppUserProfile | null;
  memberships: UserBrandMembershipSummary[];
  activeBrandId: string | null;
  activeBrandName: string | null;
  activeRoles: RoleKey[];
  isReadOnlyBrandView: boolean;
}

export interface TenantContext {
  brandId: string;
  isReadOnly: boolean;
}

export interface AuthenticatedRequest extends Request {
  authContext?: ResolvedAuthContext;
  tenantContext?: TenantContext;
}
