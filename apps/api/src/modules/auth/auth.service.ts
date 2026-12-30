import { Injectable } from '@nestjs/common';
import type { AuthMeResponse } from '@revlog/shared-types';
import type { ResolvedAuthContext } from '../../common/interfaces/authenticated-request.interface';

@Injectable()
export class AuthService {
  getMe(authContext: ResolvedAuthContext): AuthMeResponse {
    const needsOnboarding =
      !authContext.isSuperAdmin && authContext.appUser === null;

    const activeMem = authContext.memberships.find(
      (m) => m.brandId === authContext.activeBrandId,
    );
    const isBrandAdmin = Boolean(
      authContext.isBrandAdmin ||
        activeMem?.isBrandAdmin ||
        authContext.appUser?.userType === 'BRAND_ADMIN',
    );

    return {
      authUserId: authContext.authUserId,
      email: authContext.email,
      isSuperAdmin: authContext.isSuperAdmin,
      isBrandAdmin,
      isReadOnlyBrandView: authContext.isReadOnlyBrandView,
      activeBrandId: authContext.activeBrandId,
      activeBrandName: authContext.activeBrandName,
      appUser: authContext.appUser,
      memberships: authContext.memberships,
      roles: authContext.activeRoles,
      needsOnboarding,
    };
  }
}
