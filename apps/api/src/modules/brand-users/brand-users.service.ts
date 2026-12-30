import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  BrandBusinessUserRecord,
  MembershipStatus,
  RoleKey,
  UserType,
} from '@revlog/shared-types';
import { RequestSupabaseService } from '../../database/supabase-user-client.factory';
import type {
  DecideBusinessUserDto,
  UpdateBusinessUserRolesDto,
  UpdateUserDto,
} from './dto/brand-users.dto';

interface MembershipUserJoinRow {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  user_type: UserType;
}

interface BrandOwnerJoinRow {
  owner_email: string;
}

interface BrandMembershipRow {
  id: string;
  user_id: string;
  brand_id: string;
  status: MembershipStatus;
  roles?: RoleKey[] | null;
  is_brand_admin?: boolean | null;
  code?: string | null;
  region_id?: string | null;
  department?: string | null;
  function?: string | null;
  designation?: string | null;
  created_at: string;
  app_users?: MembershipUserJoinRow | MembershipUserJoinRow[] | null;
  brands?: BrandOwnerJoinRow | BrandOwnerJoinRow[] | null;
}

interface MembershipUpdateFields {
  status?: MembershipStatus;
  roles?: RoleKey[];
  is_brand_admin?: boolean;
  code?: string | null;
  region_id?: string | null;
  department?: string | null;
  function?: string | null;
  designation?: string | null;
}

/**
 * Ensures `'GENERAL'` is always included and ordered first for approved internal users.
 */
export function normalizeApprovedBusinessUserRoles(
  inputRoles?: readonly RoleKey[],
): RoleKey[] {
  const stageRoles = Array.from(
    new Set((inputRoles ?? []).filter((role) => role !== 'GENERAL')),
  );
  return ['GENERAL', ...stageRoles];
}

function resolveRequestedIsBrandAdmin(dto: {
  is_brand_admin?: boolean;
  isBrandAdmin?: boolean;
}): boolean | undefined {
  if (dto.is_brand_admin !== undefined) {
    return dto.is_brand_admin;
  }
  return dto.isBrandAdmin;
}

@Injectable()
export class BrandUsersService {
  constructor(private readonly requestSupabase: RequestSupabaseService) {}

  async listBusinessUsers(
    brandId: string,
    statusFilter?: MembershipStatus,
  ): Promise<BrandBusinessUserRecord[]> {
    const supabase = this.requestSupabase.getClient();

    let membershipQuery = supabase
      .from('user_brand_memberships')
      .select(
        'id, user_id, brand_id, status, roles, is_brand_admin, code, region_id, department, function, designation, created_at, app_users!inner(id, email, full_name, phone, user_type), brands(owner_email)',
      )
      .eq('brand_id', brandId)
      .in('app_users.user_type', ['BRAND_ADMIN', 'BUSINESS_USER'])
      .order('created_at', { ascending: false });

    if (statusFilter) {
      membershipQuery = membershipQuery.eq('status', statusFilter);
    }

    const { data: membershipRows, error: memError } =
      await membershipQuery.returns<BrandMembershipRow[]>();

    if (memError) {
      throw new BadRequestException(
        `Failed to fetch brand users: ${memError.message}`,
      );
    }

    const rows = membershipRows ?? [];
    const regionIds = Array.from(
      new Set(
        rows.map((r) => r.region_id).filter((id): id is string => Boolean(id)),
      ),
    );

    const regionLabelMap = new Map<string, string>();
    if (regionIds.length > 0) {
      const { data: regionRows } = await supabase
        .from('custom_metadata')
        .select('id, meta_value')
        .eq('brand_id', brandId)
        .in('id', regionIds)
        .returns<Array<{ id: string; meta_value: string }>>();

      for (const r of regionRows ?? []) {
        regionLabelMap.set(r.id, r.meta_value);
      }
    }

    const mapped: BrandBusinessUserRecord[] = [];
    for (const row of rows) {
      const userObj = Array.isArray(row.app_users)
        ? row.app_users[0]
        : row.app_users;
      if (
        !userObj ||
        (userObj.user_type !== 'BUSINESS_USER' &&
          userObj.user_type !== 'BRAND_ADMIN')
      ) {
        continue;
      }

      const brandObj = Array.isArray(row.brands) ? row.brands[0] : row.brands;
      const ownerEmail = brandObj?.owner_email?.trim().toLowerCase() ?? '';
      const isBrandOwner =
        Boolean(ownerEmail) &&
        ownerEmail === userObj.email.trim().toLowerCase();

      const rawRoles = Array.isArray(row.roles) ? row.roles : [];
      const roles =
        row.status === 'APPROVED'
          ? normalizeApprovedBusinessUserRoles(rawRoles)
          : rawRoles;

      mapped.push({
        userId: row.user_id,
        membershipId: row.id,
        email: userObj.email,
        fullName: userObj.full_name,
        phone: userObj.phone,
        userType: userObj.user_type,
        membershipStatus: row.status,
        roles,
        isBrandAdmin:
          isBrandOwner ||
          userObj.user_type === 'BRAND_ADMIN' ||
          Boolean(row.is_brand_admin),
        isBrandOwner,
        code: row.code ?? null,
        regionId: row.region_id ?? null,
        regionLabel: row.region_id
          ? (regionLabelMap.get(row.region_id) ?? null)
          : null,
        department: row.department ?? null,
        function: row.function ?? null,
        designation: row.designation ?? null,
        joinedAt: row.created_at,
      });
    }

    const statusPriority: Record<MembershipStatus, number> = {
      PENDING: 0,
      APPROVED: 1,
      REJECTED: 2,
    };
    mapped.sort((a, b) => {
      if (
        statusPriority[a.membershipStatus] !== statusPriority[b.membershipStatus]
      ) {
        return (
          statusPriority[a.membershipStatus] - statusPriority[b.membershipStatus]
        );
      }
      if (a.isBrandOwner !== b.isBrandOwner) {
        return a.isBrandOwner ? -1 : 1;
      }
      return 0;
    });

    return mapped;
  }

  async decideBusinessUser(
    brandId: string,
    targetUserId: string,
    dto: DecideBusinessUserDto,
  ): Promise<BrandBusinessUserRecord> {
    const existing = await this.fetchSingleBusinessUser(brandId, targetUserId);
    const requestedIsBrandAdmin = resolveRequestedIsBrandAdmin(dto);

    this.assertNotDemotingBrandOwner(existing, {
      status: dto.status,
      is_brand_admin: requestedIsBrandAdmin,
    });

    if (dto.regionId) {
      await this.assertValidActiveRegion(brandId, dto.regionId);
    }

    const rolesToPersist =
      dto.status === 'APPROVED'
        ? normalizeApprovedBusinessUserRoles(dto.roles ?? existing.roles)
        : [];

    const nextIsBrandAdmin =
      dto.status === 'APPROVED'
        ? existing.isBrandOwner
          ? true
          : (requestedIsBrandAdmin ?? existing.isBrandAdmin)
        : false;

    let nextCode =
      dto.code !== undefined ? dto.code.trim() || null : existing.code;
    if (dto.status === 'APPROVED' && !nextCode) {
      nextCode = await this.generateNextUserCode(brandId);
    }

    const updatePayload: MembershipUpdateFields = {
      status: dto.status,
      roles: rolesToPersist,
      is_brand_admin: nextIsBrandAdmin,
      code: nextCode,
    };

    if (dto.regionId !== undefined) {
      updatePayload.region_id = dto.regionId ? dto.regionId : null;
    }
    if (dto.department !== undefined) {
      updatePayload.department = dto.department.trim() || null;
    }
    if (dto.function !== undefined) {
      updatePayload.function = dto.function.trim() || null;
    }
    if (dto.designation !== undefined) {
      updatePayload.designation = dto.designation.trim() || null;
    }

    await this.persistMembershipUpdate(brandId, targetUserId, updatePayload);
    return this.fetchSingleBusinessUser(brandId, targetUserId);
  }

  async updateBusinessUserRoles(
    brandId: string,
    targetUserId: string,
    dto: UpdateBusinessUserRolesDto,
  ): Promise<BrandBusinessUserRecord> {
    const existing = await this.fetchSingleBusinessUser(brandId, targetUserId);
    const requestedIsBrandAdmin = resolveRequestedIsBrandAdmin(dto);

    this.assertNotDemotingBrandOwner(existing, {
      status: 'APPROVED',
      is_brand_admin: requestedIsBrandAdmin,
    });

    const rolesToPersist = normalizeApprovedBusinessUserRoles(dto.roles);
    const updatePayload: MembershipUpdateFields = {
      status: 'APPROVED',
      roles: rolesToPersist,
    };

    if (requestedIsBrandAdmin !== undefined) {
      updatePayload.is_brand_admin = existing.isBrandOwner
        ? true
        : requestedIsBrandAdmin;
    }

    if (!existing.code) {
      updatePayload.code = await this.generateNextUserCode(brandId);
    }

    await this.persistMembershipUpdate(brandId, targetUserId, updatePayload);
    return this.fetchSingleBusinessUser(brandId, targetUserId);
  }

  async updateBrandUser(
    brandId: string,
    targetUserId: string,
    dto: UpdateUserDto,
  ): Promise<BrandBusinessUserRecord> {
    const existing = await this.fetchSingleBusinessUser(brandId, targetUserId);
    const requestedIsBrandAdmin = resolveRequestedIsBrandAdmin(dto);

    this.assertNotDemotingBrandOwner(existing, {
      is_brand_admin: requestedIsBrandAdmin,
    });

    if (dto.regionId) {
      await this.assertValidActiveRegion(brandId, dto.regionId);
    }

    if (dto.fullName !== undefined || dto.phone !== undefined) {
      await this.persistAppUserProfileUpdate(targetUserId, {
        fullName: dto.fullName,
        phone: dto.phone,
      });
    }

    const membershipUpdatePayload: MembershipUpdateFields = {};

    if (requestedIsBrandAdmin !== undefined) {
      membershipUpdatePayload.is_brand_admin = existing.isBrandOwner
        ? true
        : requestedIsBrandAdmin;
    }

    if (dto.roles !== undefined) {
      membershipUpdatePayload.roles =
        existing.membershipStatus === 'APPROVED'
          ? normalizeApprovedBusinessUserRoles(dto.roles)
          : dto.roles;
    }

    if (dto.code !== undefined) {
      const trimmedCode = dto.code.trim();
      membershipUpdatePayload.code =
        trimmedCode ||
        (existing.membershipStatus === 'APPROVED'
          ? await this.generateNextUserCode(brandId)
          : null);
    }

    if (dto.regionId !== undefined) {
      membershipUpdatePayload.region_id = dto.regionId ? dto.regionId : null;
    }
    if (dto.department !== undefined) {
      membershipUpdatePayload.department = dto.department.trim() || null;
    }
    if (dto.function !== undefined) {
      membershipUpdatePayload.function = dto.function.trim() || null;
    }
    if (dto.designation !== undefined) {
      membershipUpdatePayload.designation = dto.designation.trim() || null;
    }

    if (Object.keys(membershipUpdatePayload).length > 0) {
      await this.persistMembershipUpdate(
        brandId,
        targetUserId,
        membershipUpdatePayload,
      );
    }

    return this.fetchSingleBusinessUser(brandId, targetUserId);
  }

  private assertNotDemotingBrandOwner(
    target: BrandBusinessUserRecord,
    intent: { status?: MembershipStatus; is_brand_admin?: boolean },
  ): void {
    if (!target.isBrandOwner) {
      return;
    }
    if (
      intent.is_brand_admin === false ||
      (intent.status !== undefined && intent.status !== 'APPROVED')
    ) {
      throw new ForbiddenException(
        'Original Brand Owner cannot be demoted from Brand Admin or removed from APPROVED status',
      );
    }
  }

  /**
   * Explicitly writes to `user_brand_memberships` with `.select('*').single()`
   * and throws an explicit exception if `0` rows were updated (prevents silent 200 on RLS no-op).
   */
  private async persistMembershipUpdate(
    brandId: string,
    targetUserId: string,
    payload: MembershipUpdateFields,
  ): Promise<BrandMembershipRow> {
    const supabase = this.requestSupabase.getClient();
    const { data: updatedRow, error } = await supabase
      .from('user_brand_memberships')
      .update(payload)
      .eq('brand_id', brandId)
      .eq('user_id', targetUserId)
      .select('*')
      .single<BrandMembershipRow>();

    if (error) {
      if (error.code === '42501') {
        throw new ForbiddenException(error.message);
      }
      if (error.code === 'PGRST116') {
        throw new ForbiddenException(
          'Update to user_brand_memberships affected 0 rows (blocked by RLS policy or insufficient Brand Admin permissions)',
        );
      }
      if (error.code === '23503') {
        throw new BadRequestException(error.message);
      }
      if (error.code === '23505') {
        throw new ConflictException(
          'Employee Code already exists in this brand',
        );
      }
      throw new BadRequestException(
        `Failed to update user membership: ${error.message}`,
      );
    }

    if (!updatedRow) {
      throw new ForbiddenException(
        'Update to user_brand_memberships affected 0 rows (blocked by RLS policy)',
      );
    }

    if (
      payload.is_brand_admin !== undefined &&
      Boolean(updatedRow.is_brand_admin) !== payload.is_brand_admin
    ) {
      throw new BadRequestException(
        'Failed to persist is_brand_admin update on user_brand_memberships',
      );
    }

    return updatedRow;
  }

  private async persistAppUserProfileUpdate(
    targetUserId: string,
    profile: { fullName?: string; phone?: string },
  ): Promise<void> {
    const updatePayload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (profile.fullName !== undefined) {
      const trimmedName = profile.fullName.trim();
      if (trimmedName.length < 2) {
        throw new BadRequestException(
          'Full name must be at least 2 characters',
        );
      }
      updatePayload['full_name'] = trimmedName;
    }
    if (profile.phone !== undefined) {
      updatePayload['phone'] = profile.phone.trim() || null;
    }

    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase
      .from('app_users')
      .update(updatePayload)
      .eq('id', targetUserId)
      .select('id')
      .single<{ id: string }>();

    if (error) {
      if (error.code === '42501' || error.code === 'PGRST116') {
        throw new ForbiddenException(
          'Update to app_users affected 0 rows (blocked by RLS policy or insufficient Brand Admin permissions)',
        );
      }
      if (error.code === '23505') {
        throw new ConflictException(
          'Phone number is already registered to another user',
        );
      }
      throw new BadRequestException(
        `Failed to update user profile: ${error.message}`,
      );
    }

    if (!data) {
      throw new ForbiddenException(
        'Update to app_users affected 0 rows (blocked by RLS policy)',
      );
    }
  }

  private async generateNextUserCode(brandId: string): Promise<string> {
    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase.rpc('generate_next_user_code', {
      p_brand_id: brandId,
    });
    if (error || typeof data !== 'string' || !data) {
      throw new BadRequestException(
        `Failed to generate employee code: ${error?.message ?? 'empty sequence value'}`,
      );
    }
    return data;
  }

  private async assertValidActiveRegion(
    brandId: string,
    regionId: string,
  ): Promise<void> {
    const supabase = this.requestSupabase.getClient();
    const { data } = await supabase
      .from('custom_metadata')
      .select('id')
      .eq('brand_id', brandId)
      .eq('id', regionId)
      .eq('meta_key', 'REGION')
      .eq('is_active', true)
      .maybeSingle<{ id: string }>();

    if (!data) {
      throw new BadRequestException(
        `Region ID "${regionId}" is not an active REGION in Custom Metadata`,
      );
    }
  }

  private async fetchSingleBusinessUser(
    brandId: string,
    targetUserId: string,
  ): Promise<BrandBusinessUserRecord> {
    const users = await this.listBusinessUsers(brandId);
    const matched = users.find((u) => u.userId === targetUserId);
    if (!matched) {
      throw new NotFoundException(`User ${targetUserId} not found in brand`);
    }
    return matched;
  }
}
