export const BRAND_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'ON_HOLD'] as const;
export type BrandStatus = (typeof BRAND_STATUSES)[number];

export const USER_TYPES = ['SUPER_ADMIN', 'BRAND_ADMIN', 'BUSINESS_USER', 'TRANSPORTER'] as const;
export type UserType = (typeof USER_TYPES)[number];

export const MEMBERSHIP_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

export const ROLE_KEYS = [
  'INITIATOR',
  'APPROVER',
  'WAREHOUSE_INCHARGE',
  'INSPECTION_INCHARGE',
  'CLOSURE_CNAF',
  'CLOSURE_FOC',
  'CLOSURE_WARRANTY',
] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];

export type ThemeMode = 'light' | 'dark';

export interface ApiSuccessEnvelope<T, M = Record<string, unknown>> {
  success: true;
  data: T;
  meta?: M;
}

export interface ApiErrorEnvelope {
  success: false;
  error: {
    statusCode: number;
    message: string | string[];
    code?: string;
    timestamp: string;
    path: string;
  };
}

export interface AppUserProfile {
  id: string;
  authUserId: string | null;
  legacyMongoId: string | null;
  email: string;
  fullName: string;
  phone: string | null;
  userType: UserType;
  createdAt: string;
}

export interface UserBrandMembershipSummary {
  id: string;
  brandId: string;
  brandName: string;
  brandStatus: BrandStatus;
  membershipStatus: MembershipStatus;
  roles: RoleKey[];
}

export interface AuthMeResponse {
  authUserId: string;
  email: string;
  isSuperAdmin: boolean;
  isReadOnlyBrandView: boolean;
  activeBrandId: string | null;
  appUser: AppUserProfile | null;
  memberships: UserBrandMembershipSummary[];
  roles: RoleKey[];
  needsOnboarding: boolean;
}
