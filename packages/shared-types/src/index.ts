export const BRAND_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'ON_HOLD'] as const;
export type BrandStatus = (typeof BRAND_STATUSES)[number];

export const USER_TYPES = ['SUPER_ADMIN', 'BRAND_ADMIN', 'BUSINESS_USER', 'TRANSPORTER'] as const;
export type UserType = (typeof USER_TYPES)[number];

export const MEMBERSHIP_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

export const STAGE_ROLE_KEYS = [
  'INITIATOR',
  'APPROVER',
  'WAREHOUSE_INCHARGE',
  'INSPECTION_INCHARGE',
  'CLOSURE_CNAF',
  'CLOSURE_FOC',
  'CLOSURE_WARRANTY',
] as const;
export type StageRoleKey = (typeof STAGE_ROLE_KEYS)[number];

export const ROLE_KEYS = ['GENERAL', ...STAGE_ROLE_KEYS] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];
export type UserRole = RoleKey;

export const ROLE_DISPLAY_LABELS: Record<RoleKey, string> = {
  GENERAL: 'General (Read-Only Tracker)',
  INITIATOR: 'Initiator',
  APPROVER: 'DOA Approver',
  WAREHOUSE_INCHARGE: 'Warehouse In-charge',
  INSPECTION_INCHARGE: 'Inspection In-charge',
  CLOSURE_CNAF: 'Closure In-charge (CNAF)',
  CLOSURE_FOC: 'Closure In-charge (FOC)',
  CLOSURE_WARRANTY: 'Closure In-charge (Warranty)',
};

export type ThemeMode = 'light' | 'dark';

export interface BulkImportErrorDto {
  rowNumber: number;
  column: string;
  value: string;
  message: string;
}

export interface BulkImportResultDto {
  insertedCount: number;
  updatedCount: number;
  totalProcessed: number;
}

export interface ApiSuccessEnvelope<T, M = Record<string, unknown>> {
  success: true;
  data: T;
  meta?: M;
}

export interface ApiErrorEnvelope {
  success: false;
  message?: string | string[];
  errors?: BulkImportErrorDto[];
  error: {
    statusCode: number;
    message: string | string[];
    code?: string;
    meta?: Record<string, unknown>;
    errors?: BulkImportErrorDto[];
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
  isBrandAdmin: boolean;
  isBrandOwner?: boolean;
  code?: string | null;
  regionId?: string | null;
  department?: string | null;
  function?: string | null;
  designation?: string | null;
}

export interface AuthMeResponse {
  authUserId: string;
  email: string;
  isSuperAdmin: boolean;
  isBrandAdmin: boolean;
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

export interface OnboardingBrandRegionsResponse {
  regionAlias: string;
  regions: Array<{ id: string; label: string }>;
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
  userType: UserType;
  membershipStatus: MembershipStatus;
  roles: RoleKey[];
  isBrandAdmin: boolean;
  isBrandOwner: boolean;
  code: string | null;
  regionId: string | null;
  regionLabel: string | null;
  department: string | null;
  function: string | null;
  designation: string | null;
  joinedAt: string;
}

// ----------------------------------------------------------------------------
// Step 3, 3A & 3B: Custom Metadata (9 Groups + UUID FKs) & Master Data Types
// ----------------------------------------------------------------------------

export const METADATA_KEYS = [
  'REGION',
  'RETURN_TYPE',
  'RETURN_REASON',
  'RETURN_SUB_REASON',
  'PRODUCT_TYPE',
  'PRODUCT_GROUP',
  'PRODUCT_CATEGORY',
  'PURCHASE_DURATION',
  'RETURN_VALUE',
] as const;
export type MetadataKey = (typeof METADATA_KEYS)[number];

export const METADATA_KEY_LABELS: Record<MetadataKey, string> = {
  REGION: 'Regions',
  RETURN_TYPE: 'Return Types',
  RETURN_REASON: 'Return Reasons',
  RETURN_SUB_REASON: 'Return Sub-Reasons',
  PRODUCT_TYPE: 'Product Types',
  PRODUCT_GROUP: 'Product Groups',
  PRODUCT_CATEGORY: 'Product Categories',
  PURCHASE_DURATION: 'Purchase Durations',
  RETURN_VALUE: 'Return Value Slabs',
};

export const METADATA_DELETE_CONFLICT_MESSAGE =
  'There are records found or linked to this metadata so it cannot be deleted';

export interface MetadataGroupSettingDto {
  metaKey: MetadataKey;
  defaultLabel: string;
  aliasLabel: string;
  isCustomized: boolean;
  updatedAt: string | null;
}

export interface ReturnValueSlabMeta {
  min_value: number;
  max_value: number | null;
}

export interface CustomMetadataRecord {
  id: string;
  brandId: string;
  metaKey: MetadataKey;
  metaValue: string;
  description: string | null;
  normalizedValue?: string;
  parentId: string | null;
  parentValue?: string | null;
  parentReasonId?: string | null;
  parentReasonValue?: string | null;
  returnTypeId?: string | null;
  returnTypeValue?: string | null;
  meta: Record<string, unknown>;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProductRecord {
  id: string;
  brandId: string;
  code: string;
  name: string;
  description: string | null;
  price: number;
  status: boolean;
  productTypeId: string | null;
  productTypeLabel: string | null;
  productGroupId: string | null;
  productGroupLabel: string | null;
  productCategoryId: string | null;
  productCategoryLabel: string | null;
  extraAttrs: Record<string, unknown>;
  legacyMongoId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

export interface DealerRecord {
  id: string;
  brandId: string;
  code: string;
  name: string;
  companyName: string | null;
  businessType: string | null;
  customerType: string | null;
  email: string | null;
  phone: string | null;
  address: string;
  regionId: string;
  regionLabel: string | null;
  legacyMongoId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TransporterRegionSummary {
  id: string;
  label: string;
}

export interface TransporterRecord {
  id: string;
  brandId: string;
  code: string;
  name: string;
  regionIds: string[];
  regionLabels: TransporterRegionSummary[];
  email: string;
  phone: string | null;
  requirements: Record<string, unknown>;
  legacyMongoId: string | null;
  createdAt: string;
  updatedAt: string;
}
