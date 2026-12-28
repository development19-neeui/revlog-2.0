import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ALLOW_SUPER_ADMIN_WRITE_KEY } from '../decorators/auth.decorators';
import type { AuthenticatedRequest } from '../interfaces/authenticated-request.interface';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Enforces strict Read-Only brand inspection for Super Admins:
 * Blocks POST/PUT/PATCH/DELETE on brand operational routes with 403 Forbidden
 * unless the route explicitly opts in with @AllowSuperAdminWrite() (e.g., /admin/super/* governance).
 */
@Injectable()
export class ReadOnlySuperAdminGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const allowWrite = this.reflector.getAllAndOverride<boolean>(
      ALLOW_SUPER_ADMIN_WRITE_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (allowWrite) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authContext = request.authContext;

    if (
      authContext?.isSuperAdmin &&
      MUTATING_METHODS.has(request.method.toUpperCase())
    ) {
      throw new ForbiddenException(
        'Super Admin has strictly Read-Only visibility on brand operational routes',
      );
    }

    return true;
  }
}
