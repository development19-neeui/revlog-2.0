import { Injectable } from '@nestjs/common';
import type { AuthMeResponse } from '@revlog/shared-types';
import type { ResolvedAuthContext } from '../../common/interfaces/authenticated-request.interface';

@Injectable()
export class AuthService {
  getMe(authContext: ResolvedAuthContext): AuthMeResponse {
    const needsOnboarding =
      !authContext.isSuperAdmin && authContext.appUser === null;

    return {
      authUserId: authContext.authUserId,
      email: authContext.email,
      isSuperAdmin: authContext.isSuperAdmin,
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
