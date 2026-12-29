import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  STAGE_ROLE_KEYS,
  type RoleKey,
  type StageRoleKey,
  type UserType,
} from '@revlog/shared-types';
import {
  ALLOWED_USER_TYPES_KEY,
  ROLES_KEY,
} from '../decorators/auth.decorators';
import type { AuthenticatedRequest } from '../interfaces/authenticated-request.interface';

const SAFE_READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const STAGE_ROLE_SET = new Set<string>(STAGE_ROLE_KEYS);

/**
 * Enforces multi-role RBAC, Transporter surface isolation, Super Admin read-only inspection,
 * and Step 3A default `GENERAL` role (Read-Only GET access on `/api/v1/tracker/*`, zero stage writes).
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

    const method = (request.method ?? 'GET').toUpperCase();
    const isSafeRead = SAFE_READ_METHODS.has(method);

    if (authContext.isSuperAdmin) {
      if (allowedUserTypes?.includes('SUPER_ADMIN')) {
        return true;
      }
      if (isSafeRead) {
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

    const rawUrl = (
      (request as { originalUrl?: string; url?: string }).originalUrl ??
      (request as { url?: string }).url ??
      ''
    ).toLowerCase();
    const isTrackerRoute = rawUrl.includes('/tracker');

    // Step 3A: Approved BUSINESS_USER holding `GENERAL` gets Read-Only GET access on `/api/v1/tracker/*`
    // (excluding transporter-only endpoints already blocked above by allowedUserTypes).
    if (isTrackerRoute && userType === 'BUSINESS_USER') {
      if (isSafeRead && authContext.activeRoles.includes('GENERAL')) {
        return true;
      }

      if (!isSafeRead) {
        const effectiveStageRoles = (requiredRoles ?? []).filter(
          (role): role is StageRoleKey => role !== 'GENERAL',
        );

        if (effectiveStageRoles.length > 0) {
          const hasStageRole = effectiveStageRoles.some((role) =>
            authContext.activeRoles.includes(role),
          );
          if (!hasStageRole) {
            throw new ForbiddenException(
              `Missing required operational stage role (${effectiveStageRoles.join(' or ')})`,
            );
          }
          return true;
        }

        // Unannotated write on /tracker/* still requires at least one stage role beyond GENERAL
        const hasAnyStageRole = authContext.activeRoles.some((role) =>
          STAGE_ROLE_SET.has(role),
        );
        if (!hasAnyStageRole) {
          throw new ForbiddenException(
            'GENERAL role grants read-only Tracker access; a stage role is required for mutations',
          );
        }
        return true;
      }
    }

    if (requiredRoles && requiredRoles.length > 0) {
      const isBrandAdminOverrideAllowed =
        userType === 'BRAND_ADMIN' &&
        (!allowedUserTypes || allowedUserTypes.includes('BRAND_ADMIN'));

      const effectiveRoles = isSafeRead
        ? requiredRoles
        : requiredRoles.filter((role) => role !== 'GENERAL');

      const rolesToCheck = effectiveRoles.length > 0 ? effectiveRoles : requiredRoles;
      const hasMatchingRole = rolesToCheck.some((role) =>
        authContext.activeRoles.includes(role),
      );

      if (!isBrandAdminOverrideAllowed && !hasMatchingRole) {
        throw new ForbiddenException(
          `Missing required operational role (${rolesToCheck.join(' or ')})`,
        );
      }
    }

    return true;
  }
}
