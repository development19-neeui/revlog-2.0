import {
  BadRequestException,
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
} from './dto/brand-users.dto';

interface MembershipUserJoinRow {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  user_type: UserType;
}

interface BrandMembershipRow {
  id: string;
  user_id: string;
  brand_id: string;
  status: MembershipStatus;
  created_at: string;
  app_users: MembershipUserJoinRow | MembershipUserJoinRow[] | null;
}

interface BrandUserRoleRow {
  user_id: string;
  role_key: RoleKey;
}

/**
 * Ensures `'GENERAL'` is always included and ordered first for approved Business Users.
 */
export function normalizeApprovedBusinessUserRoles(
  inputRoles?: readonly RoleKey[],
): RoleKey[] {
  const stageRoles = Array.from(
    new Set((inputRoles ?? []).filter((role) => role !== 'GENERAL')),
  );
  return ['GENERAL', ...stageRoles];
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
        'id, user_id, brand_id, status, created_at, app_users!inner(id, email, full_name, phone, user_type)',
      )
      .eq('brand_id', brandId)
      .eq('app_users.user_type', 'BUSINESS_USER')
      .order('created_at', { ascending: false });

    if (statusFilter) {
      membershipQuery = membershipQuery.eq('status', statusFilter);
    }

    const [{ data: membershipRows, error: memError }, { data: roleRows, error: roleError }] =
      await Promise.all([
        membershipQuery.returns<BrandMembershipRow[]>(),
        supabase
          .from('user_roles')
          .select('user_id, role_key')
          .eq('brand_id', brandId)
          .returns<BrandUserRoleRow[]>(),
      ]);

    if (memError) {
      throw new BadRequestException(
        `Failed to fetch brand business users: ${memError.message}`,
      );
    }
    if (roleError) {
      throw new BadRequestException(
        `Failed to fetch brand user roles: ${roleError.message}`,
      );
    }

    const rolesMap = new Map<string, RoleKey[]>();
    for (const r of roleRows ?? []) {
      const existing = rolesMap.get(r.user_id) ?? [];
      existing.push(r.role_key);
      rolesMap.set(r.user_id, existing);
    }

    const mapped: BrandBusinessUserRecord[] = [];
    for (const row of membershipRows ?? []) {
      const userObj = Array.isArray(row.app_users) ? row.app_users[0] : row.app_users;
      if (!userObj || userObj.user_type !== 'BUSINESS_USER') {
        continue;
      }
      const rawRoles = rolesMap.get(row.user_id) ?? [];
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
        membershipStatus: row.status,
        roles,
        joinedAt: row.created_at,
      });
    }

    const statusPriority: Record<MembershipStatus, number> = {
      PENDING: 0,
      APPROVED: 1,
      REJECTED: 2,
    };
    mapped.sort(
      (a, b) => statusPriority[a.membershipStatus] - statusPriority[b.membershipStatus],
    );

    return mapped;
  }

  async decideBusinessUser(
    brandId: string,
    targetUserId: string,
    dto: DecideBusinessUserDto,
  ): Promise<BrandBusinessUserRecord> {
    const rolesToPersist =
      dto.status === 'APPROVED'
        ? normalizeApprovedBusinessUserRoles(dto.roles)
        : [];

    await this.invokeAccessUpdateRpc(
      brandId,
      targetUserId,
      dto.status,
      rolesToPersist,
    );

    return this.fetchSingleBusinessUser(brandId, targetUserId);
  }

  async updateBusinessUserRoles(
    brandId: string,
    targetUserId: string,
    dto: UpdateBusinessUserRolesDto,
  ): Promise<BrandBusinessUserRecord> {
    const rolesToPersist = normalizeApprovedBusinessUserRoles(dto.roles);

    await this.invokeAccessUpdateRpc(brandId, targetUserId, 'APPROVED', rolesToPersist);

    return this.fetchSingleBusinessUser(brandId, targetUserId);
  }

  private async invokeAccessUpdateRpc(
    brandId: string,
    targetUserId: string,
    status: MembershipStatus,
    roles: RoleKey[],
  ): Promise<void> {
    const supabase = this.requestSupabase.getClient();
    const { error } = await supabase.rpc('update_brand_user_access', {
      p_brand_id: brandId,
      p_target_user_id: targetUserId,
      p_membership_status: status,
      p_roles: roles,
    });

    if (error) {
      if (error.code === '42501') {
        throw new ForbiddenException(error.message);
      }
      if (error.code === '23503') {
        throw new NotFoundException(error.message);
      }
      throw new BadRequestException(
        `Failed to update Business User access: ${error.message}`,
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
      throw new NotFoundException(`Business User ${targetUserId} not found in brand`);
    }
    return matched;
  }
}
