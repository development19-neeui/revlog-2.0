import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { AuthenticatedRequest } from '../interfaces/authenticated-request.interface';

@Injectable()
export class SuperAdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.authContext) {
      throw new UnauthorizedException('Authentication context is required');
    }

    if (!request.authContext.isSuperAdmin) {
      throw new ForbiddenException(
        'Access denied: caller email is not in super_admin_allowlist',
      );
    }

    return true;
  }
}
