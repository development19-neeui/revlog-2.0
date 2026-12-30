import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  AppUserProfile,
  BrandStatus,
  MembershipStatus,
  RoleKey,
  UserBrandMembershipSummary,
  UserType,
} from '@revlog/shared-types';
import type { User } from '@supabase/supabase-js';
import { parseCsvList, type ValidatedEnv } from '../../config/env.schema';
import {
  extractBearerToken,
  SupabaseUserClientFactory,
} from '../../database/supabase-user-client.factory';
import type { AuthenticatedRequest } from '../interfaces/authenticated-request.interface';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

interface AppUserRow {
  id: string;
  auth_user_id: string | null;
  legacy_mongo_id: string | null;
  email: string;
  full_name: string;
  phone: string | null;
  user_type: UserType;
  created_at: string;
}

interface BrandJoinRow {
  id: string;
  name: string;
  status: BrandStatus;
  status_remarks?: string | null;
  owner_email?: string | null;
}

interface MembershipRow {
  id: string;
  brand_id: string;
  status: MembershipStatus;
  roles?: RoleKey[] | null;
  is_brand_admin?: boolean | null;
  code?: string | null;
  region_id?: string | null;
  department?: string | null;
  function?: string | null;
  designation?: string | null;
  brands: BrandJoinRow | BrandJoinRow[] | null;
}

export function isGoogleAuthenticatedUser(user: User): boolean {
  const appMeta = user.app_metadata ?? {};
  const primaryProvider =
    typeof appMeta['provider'] === 'string' ? appMeta['provider'].toLowerCase() : '';
  const providers = Array.isArray(appMeta['providers'])
    ? appMeta['providers'].map((entry) => String(entry).toLowerCase())
    : [];
  const hasGoogleIdentity =
    Array.isArray(user.identities) &&
    user.identities.some((identity) => identity.provider?.toLowerCase() === 'google');

  return (
    primaryProvider === 'google' || providers.includes('google') || hasGoogleIdentity
  );
}

@Injectable()
export class SupabaseAuthGuard implements CanActivate {
  private readonly bootstrapSuperAdmins: Set<string>;

  constructor(
    private readonly supabaseClientFactory: SupabaseUserClientFactory,
    private readonly configService: ConfigService<ValidatedEnv, true>,
  ) {
    const rawEmails = this.configService.get('SUPER_ADMIN_EMAILS', { infer: true });
    this.bootstrapSuperAdmins = new Set(
      parseCsvList(rawEmails).map((email) => email.toLowerCase()),
    );
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = extractBearerToken(request.headers.authorization);

    if (!token) {
      throw new UnauthorizedException('Missing or malformed Authorization Bearer token');
    }

    // LP-01: Create request-scoped client with caller's JWT (zero service_role usage)
    const supabase = this.supabaseClientFactory.createForToken(token);
    const { data: authData, error: authError } = await supabase.auth.getUser(token);

    if (authError || !authData?.user || !authData.user.email) {
      throw new UnauthorizedException('Invalid or expired Supabase session token');
    }

    // LP-04: Strict Google Sign-In only across all user types
    if (!isGoogleAuthenticatedUser(authData.user)) {
      throw new ForbiddenException(
        'Strict Google Sign-In policy: only Google OAuth accounts are permitted',
      );
    }

    const normalizedEmail = authData.user.email.trim().toLowerCase();

    const { data: allowlistRows } = await supabase
      .from('super_admin_allowlist')
      .select('email')
      .ilike('email', normalizedEmail)
      .limit(1);

    let isSuperAdmin = Boolean(allowlistRows && allowlistRows.length > 0);

    if (
      !isSuperAdmin &&
      this.bootstrapSuperAdmins.has(normalizedEmail) &&
      typeof supabase.rpc === 'function'
    ) {
      const { data: seededRow, error: seedErr } = await supabase.rpc(
        'ensure_super_admin_profile',
        { p_allow_initial_seed: true },
      );
      if (!seedErr && seededRow) {
        isSuperAdmin = true;
      }
    }

    let appUserRow: AppUserRow | null = null;
    const { data: linkedUser } = await supabase
      .from('app_users')
      .select(
        'id, auth_user_id, legacy_mongo_id, email, full_name, phone, user_type, created_at',
      )
      .eq('auth_user_id', authData.user.id)
      .maybeSingle<AppUserRow>();

    if (linkedUser) {
      appUserRow = linkedUser;
    } else {
      const { data: emailMatchedUser } = await supabase
        .from('app_users')
        .select(
          'id, auth_user_id, legacy_mongo_id, email, full_name, phone, user_type, created_at',
        )
        .ilike('email', normalizedEmail)
        .maybeSingle<AppUserRow>();
      appUserRow = emailMatchedUser ?? null;
    }

    if (isSuperAdmin && !appUserRow && typeof supabase.rpc === 'function') {
      const { data: ensuredProfile } = await supabase
        .rpc('ensure_super_admin_profile', { p_allow_initial_seed: false })
        .maybeSingle<AppUserRow>();
      if (ensuredProfile) {
        appUserRow = ensuredProfile;
      }
    }

    const appUser: AppUserProfile | null = appUserRow
      ? {
          id: appUserRow.id,
          authUserId: appUserRow.auth_user_id,
          legacyMongoId: appUserRow.legacy_mongo_id,
          email: appUserRow.email,
          fullName: appUserRow.full_name,
          phone: appUserRow.phone,
          userType: appUserRow.user_type,
          createdAt: appUserRow.created_at,
        }
      : null;

    let memberships: UserBrandMembershipSummary[] = [];
    if (appUser && !isSuperAdmin) {
      const { data: membershipRows } = await supabase
        .from('user_brand_memberships')
        .select(
          'id, brand_id, status, roles, is_brand_admin, code, region_id, department, function, designation, brands(id, name, status, status_remarks, owner_email)',
        )
        .eq('user_id', appUser.id)
        .returns<MembershipRow[]>();

      memberships = (membershipRows ?? []).map((row) => {
        const brandObj = Array.isArray(row.brands) ? row.brands[0] : row.brands;
        const ownerEmail = brandObj?.owner_email?.trim().toLowerCase() ?? '';
        const isBrandOwner =
          Boolean(ownerEmail) && ownerEmail === appUser.email.trim().toLowerCase();
        const isBrandAdmin =
          appUser.userType === 'BRAND_ADMIN' ||
          isBrandOwner ||
          Boolean(row.is_brand_admin);

        return {
          id: row.id,
          brandId: row.brand_id,
          brandName: brandObj?.name ?? 'Unknown Brand',
          brandStatus: brandObj?.status ?? 'PENDING',
          brandStatusRemarks: brandObj?.status_remarks ?? null,
          membershipStatus: row.status,
          roles: Array.isArray(row.roles) ? row.roles : [],
          isBrandAdmin,
          isBrandOwner,
          code: row.code ?? null,
          regionId: row.region_id ?? null,
          department: row.department ?? null,
          function: row.function ?? null,
          designation: row.designation ?? null,
        };
      });
    }

    const rawBrandHeader = request.headers['x-brand-id'];
    const requestedBrandId =
      typeof rawBrandHeader === 'string' && UUID_REGEX.test(rawBrandHeader.trim())
        ? rawBrandHeader.trim()
        : null;

    let activeBrandId: string | null = null;
    let activeBrandName: string | null = null;
    let activeRoles: RoleKey[] = [];
    let isBrandAdmin = false;
    let isReadOnlyBrandView = false;

    if (isSuperAdmin) {
      if (requestedBrandId) {
        activeBrandId = requestedBrandId;
        isReadOnlyBrandView = true;

        const { data: inspectedBrand } = await supabase
          .from('brands')
          .select('id, name')
          .eq('id', requestedBrandId)
          .maybeSingle<{ id: string; name: string }>();
        activeBrandName = inspectedBrand?.name ?? null;
      }
    } else {
      const activeMemberships = memberships.filter(
        (m) => m.membershipStatus === 'APPROVED' && m.brandStatus === 'APPROVED',
      );
      const selected = requestedBrandId
        ? activeMemberships.find((m) => m.brandId === requestedBrandId)
        : activeMemberships[0];

      activeBrandId = selected?.brandId ?? null;
      activeBrandName = selected?.brandName ?? null;
      activeRoles = selected?.roles ?? [];
      isBrandAdmin = Boolean(
        selected?.isBrandAdmin || appUser?.userType === 'BRAND_ADMIN',
      );
    }

    request.authContext = {
      authUserId: authData.user.id,
      email: normalizedEmail,
      accessToken: token,
      isSuperAdmin,
      isBrandAdmin,
      appUser,
      memberships,
      activeBrandId,
      activeBrandName,
      activeRoles,
      isReadOnlyBrandView,
    };

    return true;
  }
}
