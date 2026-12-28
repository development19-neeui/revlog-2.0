import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { AuthenticatedRequest } from '../interfaces/authenticated-request.interface';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Resolves and verifies the active tenant brand_id for operational endpoints:
 * - Super Admin: inspects target brand passed via X-Brand-Id header in Read-Only mode.
 * - BRAND_ADMIN / BUSINESS_USER: strictly bound to their single APPROVED brand (blocks ON_HOLD/PENDING/REJECTED and cross-brand spoofing).
 * - TRANSPORTER: verified against their APPROVED multi-brand memberships.
 */
@Injectable()
export class TenantGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authContext = request.authContext;

    if (!authContext) {
      throw new UnauthorizedException('Authentication context is required before TenantGuard');
    }

    const rawHeaderBrand = request.headers['x-brand-id'];
    const headerBrandId =
      typeof rawHeaderBrand === 'string' && rawHeaderBrand.trim().length > 0
        ? rawHeaderBrand.trim()
        : null;

    if (headerBrandId && !UUID_REGEX.test(headerBrandId)) {
      throw new ForbiddenException('Invalid X-Brand-Id header format');
    }

    if (authContext.isSuperAdmin) {
      const queryBrand = request.query?.['brandId'];
      const candidateBrandId =
        headerBrandId ?? (typeof queryBrand === 'string' ? queryBrand.trim() : null);

      if (!candidateBrandId || !UUID_REGEX.test(candidateBrandId)) {
        throw new ForbiddenException(
          'Super Admin must provide a valid X-Brand-Id header to inspect brand resources',
        );
      }

      request.tenantContext = {
        brandId: candidateBrandId,
        isReadOnly: true,
      };
      return true;
    }

    if (!authContext.appUser) {
      throw new ForbiddenException('User onboarding is incomplete');
    }

    if (
      authContext.appUser.userType === 'BRAND_ADMIN' ||
      authContext.appUser.userType === 'BUSINESS_USER'
    ) {
      const membership = authContext.memberships[0];
      if (!membership) {
        throw new ForbiddenException('No brand membership found for internal user');
      }

      if (headerBrandId && headerBrandId !== membership.brandId) {
        throw new ForbiddenException('Cross-brand tenant access is forbidden');
      }

      if (membership.brandStatus !== 'APPROVED') {
        throw new ForbiddenException(
          `Brand operational access blocked: brand status is ${membership.brandStatus}`,
        );
      }

      if (membership.membershipStatus !== 'APPROVED') {
        throw new ForbiddenException(
          `User membership is ${membership.membershipStatus} and awaiting approval`,
        );
      }

      request.tenantContext = {
        brandId: membership.brandId,
        isReadOnly: false,
      };
      return true;
    }

    if (authContext.appUser.userType === 'TRANSPORTER') {
      const approvedMemberships = authContext.memberships.filter(
        (m) => m.membershipStatus === 'APPROVED' && m.brandStatus === 'APPROVED',
      );

      if (approvedMemberships.length === 0) {
        throw new ForbiddenException('No active approved transporter brand memberships found');
      }

      if (headerBrandId) {
        const matched = approvedMemberships.find((m) => m.brandId === headerBrandId);
        if (!matched) {
          throw new ForbiddenException('Cross-brand transporter access is forbidden');
        }
        request.tenantContext = {
          brandId: matched.brandId,
          isReadOnly: false,
        };
        return true;
      }

      request.tenantContext = {
        brandId: approvedMemberships[0].brandId,
        isReadOnly: false,
      };
      return true;
    }

    throw new ForbiddenException('Unsupported user type for tenant access');
  }
}
