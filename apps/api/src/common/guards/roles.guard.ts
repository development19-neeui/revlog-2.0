import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { RoleKey, UserType } from '@revlog/shared-types';
import {
  ALLOWED_USER_TYPES_KEY,
  ROLES_KEY,
} from '../decorators/auth.decorators';
import type { AuthenticatedRequest } from '../interfaces/authenticated-request.interface';

const SAFE_READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Enforces multi-role RBAC, Transporter surface isolation, and Super Admin read-only inspection.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const allowedUserTypes = this.reflector.getAllAndOverride<UserType[] | undefined>(
      ALLOWED_USER_TYPES_KEY,
      [context.getHandler(), context.getClass()],
    );
    const requiredRoles = this.reflector.getAllAndOverride<RoleKey[] | undefined>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authContext = request.authContext;

    if (!authContext) {
      throw new UnauthorizedException('Authentication context is required before RolesGuard');
    }

    if (authContext.isSuperAdmin) {
      if (allowedUserTypes?.includes('SUPER_ADMIN')) {
        return true;
      }
      if (SAFE_READ_METHODS.has(request.method.toUpperCase())) {
        return true;
      }
      throw new ForbiddenException(
        'Super Admin cannot execute operational role-protected mutations',
      );
    }

    const userType = authContext.appUser?.userType;
    if (!userType) {
      throw new ForbiddenException('User profile is required to evaluate permissions');
    }

    // Strict Transporter isolation: Transporters may ONLY hit routes explicitly allowing TRANSPORTER
    if (userType === 'TRANSPORTER' && !allowedUserTypes?.includes('TRANSPORTER')) {
      throw new ForbiddenException(
        'Transporters are restricted exclusively to isolated transporter endpoints',
      );
    }

    if (allowedUserTypes && allowedUserTypes.length > 0) {
      if (!allowedUserTypes.includes(userType)) {
        throw new ForbiddenException('User type is not permitted to access this resource');
      }
    }

    if (requiredRoles && requiredRoles.length > 0) {
      const isBrandAdminOverrideAllowed =
        userType === 'BRAND_ADMIN' &&
        (!allowedUserTypes || allowedUserTypes.includes('BRAND_ADMIN'));

      const hasMatchingRole = requiredRoles.some((role) =>
        authContext.activeRoles.includes(role),
      );

      if (!isBrandAdminOverrideAllowed && !hasMatchingRole) {
        throw new ForbiddenException(
          `Missing required operational role (${requiredRoles.join(' or ')})`,
        );
      }
    }

    return true;
  }
}
