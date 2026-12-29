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

export const ROLE_DISPLAY_LABELS: Record<RoleKey, string> = {
  INITIATOR: 'Initiator',
  APPROVER: 'DOA Approver',
  WAREHOUSE_INCHARGE: 'Warehouse In-charge',
  INSPECTION_INCHARGE: 'Inspection In-charge',
  CLOSURE_CNAF: 'Closure In-charge (CNAF)',
  CLOSURE_FOC: 'Closure In-charge (FOC)',
  CLOSURE_WARRANTY: 'Closure In-charge (Warranty)',
};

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
  brandStatusRemarks?: string | null;
  membershipStatus: MembershipStatus;
  roles: RoleKey[];
}

export interface AuthMeResponse {
  authUserId: string;
  email: string;
  isSuperAdmin: boolean;
  isReadOnlyBrandView: boolean;
  activeBrandId: string | null;
  activeBrandName?: string | null;
  appUser: AppUserProfile | null;
  memberships: UserBrandMembershipSummary[];
  roles: RoleKey[];
  needsOnboarding: boolean;
}

export interface BrandCompanyDetails {
  gstTaxId?: string;
  supportEmail?: string;
  supportPhone?: string;
}

export interface ApprovedBrandOption {
  id: string;
  name: string;
  location: string | null;
}

export interface BrandLogoSignedUploadResponse {
  signedUrl: string;
  token: string;
  path: string;
  publicUrl: string;
}

export interface OnboardingResultResponse {
  userId: string;
  brandId: string;
  brandName: string;
  brandStatus: BrandStatus;
  membershipId: string;
  membershipStatus: MembershipStatus;
}

export interface BrandGovernanceRecord {
  id: string;
  name: string;
  location: string | null;
  warehouseAddress: string | null;
  logoUrl: string | null;
  companyDetails: BrandCompanyDetails;
  ownerEmail: string;
  status: BrandStatus;
  statusRemarks: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SuperAdminAllowlistEntry {
  id: string;
  email: string;
  addedBy: string | null;
  createdAt: string;
}

export interface BrandBusinessUserRecord {
  userId: string;
  membershipId: string;
  email: string;
  fullName: string;
  phone: string | null;
  membershipStatus: MembershipStatus;
  roles: RoleKey[];
  joinedAt: string;
}
