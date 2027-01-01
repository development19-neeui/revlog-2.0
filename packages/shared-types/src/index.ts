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

export type MasterStatusFilter = 'ALL' | 'ACTIVE' | 'INACTIVE';

export interface ProductFilterQueryDto {
  search?: string;
  page?: number;
  limit?: number;
  productTypeId?: string;
  productGroupId?: string;
  productCategoryId?: string;
  minPrice?: number;
  maxPrice?: number;
  status?: MasterStatusFilter;
}

export interface DealerFilterQueryDto {
  search?: string;
  regionId?: string;
  status?: MasterStatusFilter;
}

export interface TransporterFilterQueryDto {
  search?: string;
  regionId?: string;
  status?: MasterStatusFilter;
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
  status: boolean;
  legacyMongoId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateDealerInputDto {
  code?: string;
  name: string;
  companyName?: string;
  businessType?: string;
  customerType?: string;
  email?: string;
  phone?: string;
  address: string;
  regionId: string;
  status?: boolean;
}

export interface UpdateDealerInputDto {
  code?: string;
  name?: string;
  companyName?: string;
  businessType?: string;
  customerType?: string;
  email?: string | null;
  phone?: string | null;
  address?: string;
  regionId?: string;
  status?: boolean;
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
  status: boolean;
  legacyMongoId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateTransporterInputDto {
  code?: string;
  name: string;
  regionIds: string[];
  email: string;
  phone?: string;
  requirements?: Record<string, unknown>;
  status?: boolean;
}

export interface UpdateTransporterInputDto {
  code?: string;
  name?: string;
  regionIds?: string[];
  email?: string;
  phone?: string | null;
  requirements?: Record<string, unknown>;
  status?: boolean;
}

// ----------------------------------------------------------------------------
// Step 4: Live DOA Matrix Engine & Configurable Stage TAT Settings
// ----------------------------------------------------------------------------

export const TAT_STAGES = [
  'APPROVAL',
  'TRANSPORT_ASSIGN',
  'PICKUP_PENDING',
  'IN_TRANSIT',
  'WAREHOUSE_RECEIPT',
  'INSPECTION',
  'CLOSURE_TYPE_PENDING',
  'CLOSURE_SETTLEMENT',
] as const;
export type TatStage = (typeof TAT_STAGES)[number];

export const TAT_STAGE_LABELS: Record<TatStage, string> = {
  APPROVAL: 'Approval',
  TRANSPORT_ASSIGN: 'Transporter Assignment',
  PICKUP_PENDING: 'Pickup Pending',
  IN_TRANSIT: 'In Transit',
  WAREHOUSE_RECEIPT: 'Warehouse Receipt',
  INSPECTION: 'Inspection',
  CLOSURE_TYPE_PENDING: 'Closure Type Selection',
  CLOSURE_SETTLEMENT: 'Closure Settlement',
};

export const DEFAULT_STAGE_TAT_SETTINGS: Record<
  TatStage,
  {
    thresholdHours: number;
    escalationIntervalHours: number;
    escalateAfterEtaOnly: boolean;
  }
> = {
  APPROVAL: {
    thresholdHours: 12,
    escalationIntervalHours: 12,
    escalateAfterEtaOnly: false,
  },
  TRANSPORT_ASSIGN: {
    thresholdHours: 6,
    escalationIntervalHours: 6,
    escalateAfterEtaOnly: false,
  },
  PICKUP_PENDING: {
    thresholdHours: 12,
    escalationIntervalHours: 12,
    escalateAfterEtaOnly: false,
  },
  IN_TRANSIT: {
    thresholdHours: 24,
    escalationIntervalHours: 12,
    escalateAfterEtaOnly: true,
  },
  WAREHOUSE_RECEIPT: {
    thresholdHours: 12,
    escalationIntervalHours: 12,
    escalateAfterEtaOnly: false,
  },
  INSPECTION: {
    thresholdHours: 12,
    escalationIntervalHours: 12,
    escalateAfterEtaOnly: false,
  },
  CLOSURE_TYPE_PENDING: {
    thresholdHours: 8,
    escalationIntervalHours: 8,
    escalateAfterEtaOnly: false,
  },
  CLOSURE_SETTLEMENT: {
    thresholdHours: 12,
    escalationIntervalHours: 12,
    escalateAfterEtaOnly: false,
  },
};

export interface EligibleApproverDto {
  userId: string;
  fullName: string;
  email: string;
  code: string | null;
  designation: string | null;
  department: string | null;
  isBrandAdmin: boolean;
  isBrandOwner: boolean;
  roles: RoleKey[];
}

export interface DoaApproverStepDto {
  stepOrder: number;
  userId: string;
  fullName: string;
  email: string;
  code: string | null;
  isBrandAdmin: boolean;
}

export interface DoaRuleDto {
  id: string;
  brandId: string;
  regionId: string;
  regionLabel: string | null;
  returnTypeId: string;
  returnTypeLabel: string | null;
  returnReasonId: string;
  returnReasonLabel: string | null;
  returnSubReasonId: string | null;
  returnSubReasonLabel: string | null;
  purchaseDurationId: string | null;
  purchaseDurationLabel: string | null;
  returnValueSlabId: string;
  returnValueSlabLabel: string | null;
  slabMinValue: number | null;
  slabMaxValue: number | null;
  approverSequence: string[];
  approvers: DoaApproverStepDto[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateDoaRuleDto {
  regionId: string;
  returnTypeId: string;
  returnReasonId: string;
  returnSubReasonId?: string | null;
  purchaseDurationId?: string | null;
  returnValueSlabId: string;
  approverSequence: string[];
}

export interface UpdateDoaRuleDto {
  regionId?: string;
  returnTypeId?: string;
  returnReasonId?: string;
  returnSubReasonId?: string | null;
  purchaseDurationId?: string | null;
  returnValueSlabId?: string;
  approverSequence?: string[];
}

export type DoaSpecificityTier =
  | 'EXACT_SUB_REASON_AND_DURATION'
  | 'EXACT_SUB_REASON_ANY_DURATION'
  | 'ANY_SUB_REASON_EXACT_DURATION'
  | 'ANY_SUB_REASON_ANY_DURATION'
  | 'FALLBACK_BRAND_OWNER';

export interface SimulateDoaDto {
  regionId: string;
  returnTypeId: string;
  returnReasonId: string;
  returnSubReasonId?: string | null;
  purchaseDurationId?: string | null;
  initialValue: number;
  completedApproverIds?: string[];
}

export interface SimulatedApproverStepDto extends DoaApproverStepDto {
  alreadyApproved: boolean;
  isNext: boolean;
}

export interface SimulateDoaResultDto {
  matchedSlab: {
    id: string;
    label: string;
    minValue: number;
    maxValue: number | null;
  } | null;
  matchedRuleId: string | null;
  fallbackToBrandAdmin: boolean;
  fallbackReason: string | null;
  specificityScore: number | null;
  specificityTier: DoaSpecificityTier;
  completed: boolean;
  nextApprover: DoaApproverStepDto | null;
  approvers: SimulatedApproverStepDto[];
}

export interface StageTatSettingDto {
  id: string | null;
  brandId: string;
  stage: TatStage;
  stageLabel: string;
  thresholdHours: number;
  escalationIntervalHours: number;
  escalateAfterEtaOnly: boolean;
  isDefault: boolean;
  updatedAt: string | null;
}

export interface StageTatItemInputDto {
  stage: TatStage;
  thresholdHours: number;
  escalationIntervalHours: number;
  escalateAfterEtaOnly: boolean;
}

export interface BulkUpdateStageTatDto {
  settings: StageTatItemInputDto[];
}

export interface UpdateSingleStageTatDto {
  threshold_hours: number;
  escalation_interval_hours: number;
  escalate_after_eta_only?: boolean;
}

// ----------------------------------------------------------------------------
// Step 5: Return Creation Wizard, Atomic Bulk Items & Compressed Storage Uploads
// ----------------------------------------------------------------------------

export const RETURN_TICKET_STAGES = [
  'APPROVAL',
  'TRANSPORT_ASSIGN',
  'PICKUP_PENDING',
  'IN_TRANSIT',
  'WAREHOUSE_RECEIPT',
  'INSPECTION',
  'CLOSURE_TYPE_PENDING',
  'CLOSURE_SETTLEMENT',
  'CLOSED',
  'REJECTED',
  'CANCELLED',
] as const;
export type ReturnTicketStage = (typeof RETURN_TICKET_STAGES)[number];

export const RETURN_TICKET_STAGE_LABELS: Record<ReturnTicketStage, string> = {
  APPROVAL: 'Pending DOA Approval',
  TRANSPORT_ASSIGN: 'Transporter Assignment',
  PICKUP_PENDING: 'Pickup Pending',
  IN_TRANSIT: 'In Transit',
  WAREHOUSE_RECEIPT: 'Warehouse Receipt',
  INSPECTION: 'Inspection',
  CLOSURE_TYPE_PENDING: 'Closure Type Pending',
  CLOSURE_SETTLEMENT: 'Closure Settlement',
  CLOSED: 'Closed',
  REJECTED: 'Rejected',
  CANCELLED: 'Cancelled',
};

export const ALLOWED_ATTACHMENT_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;
export type AllowedAttachmentMimeType =
  (typeof ALLOWED_ATTACHMENT_MIME_TYPES)[number];

export const MAX_ATTACHMENT_SIZE_BYTES = 5_242_880; // 5 MB
export const MAX_ATTACHMENTS_PER_STAGE = 5;
export const REVLOG_ATTACHMENTS_BUCKET = 'revlog-attachments';

export const TRACKER_SEARCH_DEBOUNCE_MS = 800;
export const TRACKER_SEARCH_MIN_CHARS = 2;
export const TRACKER_DEALER_SEARCH_LIMIT = 10;
export const TRACKER_PRODUCT_SEARCH_LIMIT = 5;

export interface TrackerDealerOptionDto {
  id: string;
  code: string;
  name: string;
  companyName: string | null;
  address: string;
  phone: string | null;
  email: string | null;
  regionId: string;
  regionLabel: string | null;
}

export interface TrackerProductOptionDto {
  id: string;
  code: string;
  name: string;
  description: string | null;
  price: number;
  productTypeLabel: string | null;
  productGroupLabel: string | null;
  productCategoryLabel: string | null;
}

export interface TrackerReturnValueSlabOptionDto {
  id: string;
  label: string;
  minValue: number;
  maxValue: number | null;
}

/**
 * Lightweight metadata-only bootstrap payload for `/api/v1/tracker/create-options`.
 * Dealers and Products are fetched on-demand via `/tracker/dealers/search` and `/tracker/products/search`.
 */
export interface TrackerCreateOptionsDto {
  groupAliases: MetadataGroupSettingDto[];
  returnTypes: CustomMetadataRecord[];
  returnReasons: CustomMetadataRecord[];
  returnSubReasons: CustomMetadataRecord[];
  purchaseDurations: CustomMetadataRecord[];
  returnValueSlabs: TrackerReturnValueSlabOptionDto[];
}

export interface CreateReturnLineItemDto {
  productId: string;
  invoiceNumber: string;
  invoiceDate: string;
  initTotalQty: number;
  initOkQty: number;
  initScrapQty: number;
  initDamagedQty: number;
}

export interface CreateReturnTicketDto {
  dealerId: string;
  returnTypeId: string;
  returnReasonId: string;
  returnSubReasonId?: string | null;
  purchaseDurationId?: string | null;
  description?: string | null;
  initialValue: number;
  isDirectToWarehouse?: boolean;
  lineItems: CreateReturnLineItemDto[];
}

export interface ReturnLineItemCreatedDto {
  id: string;
  ticketId: string;
  productId: string;
  productCode: string;
  productName: string;
  unitPriceSnapshot: number;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  isExcessItem: boolean;
  initTotalQty: number;
  initOkQty: number;
  initScrapQty: number;
  initDamagedQty: number;
  inspTotalQty: number | null;
  inspOkQty: number | null;
  inspScrapQty: number | null;
  inspDamagedQty: number | null;
}

export interface ReturnTicketCreatedDto {
  id: string;
  brandId: string;
  returnCode: string;
  dealerId: string;
  dealerCode: string;
  dealerName: string;
  regionId: string;
  regionLabel: string | null;
  returnTypeId: string;
  returnTypeLabel: string | null;
  returnReasonId: string;
  returnReasonLabel: string | null;
  returnSubReasonId: string | null;
  returnSubReasonLabel: string | null;
  purchaseDurationId: string | null;
  purchaseDurationLabel: string | null;
  returnValueSlabId: string | null;
  returnValueSlabLabel: string | null;
  description: string | null;
  calculatedValue: number;
  initialValue: number;
  isDirectToWarehouse: boolean;
  currentStage: ReturnTicketStage;
  assignedUserId: string | null;
  assignedUserName: string | null;
  fallbackToBrandAdmin: boolean;
  lineItemsCount: number;
  totalQuantity: number;
  lineItems: ReturnLineItemCreatedDto[];
  createdAt: string;
}

export interface BulkItemErrorDto {
  rowNumber: number;
  column: string;
  value: string;
  message: string;
}

export interface ValidatedBulkLineItemDto {
  rowNumber: number;
  invoiceNumber: string;
  invoiceDate: string;
  productId: string;
  productCode: string;
  productName: string;
  unitPrice: number;
  initTotalQty: number;
  initOkQty: number;
  initScrapQty: number;
  initDamagedQty: number;
  lineTotal: number;
}

export interface BulkItemValidationResultDto {
  valid: boolean;
  errors: BulkItemErrorDto[];
  items: ValidatedBulkLineItemDto[];
  calculatedValue: number;
}

export interface SignedUploadUrlRequestDto {
  ticketId: string;
  stage: string;
  fileName: string;
  fileType: AllowedAttachmentMimeType;
  fileSizeBytes: number;
}

export interface SignedUploadUrlResponseDto {
  signedUrl: string;
  token: string;
  storagePath: string;
  bucket: string;
}

export interface ConfirmAttachmentDto {
  stage: string;
  fileName: string;
  fileType: AllowedAttachmentMimeType;
  fileSizeBytes: number;
  storagePath: string;
}

export interface TicketAttachmentDto {
  id: string;
  ticketId: string;
  brandId: string;
  stage: string;
  fileName: string;
  fileType: string;
  fileSizeBytes: number;
  storagePath: string;
  uploadedBy: string;
  createdAt: string;
}
