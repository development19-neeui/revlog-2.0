import {
  createParamDecorator,
  ExecutionContext,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import type { RoleKey, UserType } from '@revlog/shared-types';
import type {
  AuthenticatedRequest,
  ResolvedAuthContext,
  TenantContext,
} from '../interfaces/authenticated-request.interface';

export const ROLES_KEY = 'revlog:roles';
export const ALLOWED_USER_TYPES_KEY = 'revlog:allowed_user_types';
export const ALLOW_SUPER_ADMIN_WRITE_KEY = 'revlog:allow_super_admin_write';

export const Roles = (...roles: RoleKey[]): MethodDecorator & ClassDecorator =>
  SetMetadata(ROLES_KEY, roles);

export const AllowedUserTypes = (
  ...userTypes: UserType[]
): MethodDecorator & ClassDecorator => SetMetadata(ALLOWED_USER_TYPES_KEY, userTypes);

export const AllowSuperAdminWrite = (): MethodDecorator & ClassDecorator =>
  SetMetadata(ALLOW_SUPER_ADMIN_WRITE_KEY, true);

export const CurrentAuth = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): ResolvedAuthContext => {
    const request = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.authContext) {
      throw new UnauthorizedException('Authenticated user context is not initialized');
    }
    return request.authContext;
  },
);

export const CurrentTenant = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): TenantContext => {
    const request = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.tenantContext) {
      throw new UnauthorizedException('Tenant context is not initialized');
    }
    return request.tenantContext;
  },
);
