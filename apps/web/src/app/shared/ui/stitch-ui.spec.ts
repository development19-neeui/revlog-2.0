import { describe, expect, it } from 'vitest';
import {
  resolveBrandStatusBadgeClass,
  resolveBrandStatusDotClass,
  resolveMembershipStatusBadgeClass,
  resolveMembershipStatusDotClass,
} from './stitch-ui';

describe('Stitch UI Shared Helpers', () => {
  it('maps BrandStatus values to semantic Stitch badge and dot classes', () => {
    expect(resolveBrandStatusBadgeClass('APPROVED')).toBe('rl-badge-ok');
    expect(resolveBrandStatusBadgeClass('PENDING')).toBe('rl-badge-warn');
    expect(resolveBrandStatusBadgeClass('ON_HOLD')).toBe('rl-badge-warn');
    expect(resolveBrandStatusBadgeClass('REJECTED')).toBe('rl-badge-danger');

    expect(resolveBrandStatusDotClass('APPROVED')).toContain('bg-status-ok');
    expect(resolveBrandStatusDotClass('REJECTED')).toContain('bg-status-danger');
  });

  it('maps MembershipStatus values to semantic Stitch badge and dot classes', () => {
    expect(resolveMembershipStatusBadgeClass('APPROVED')).toBe('rl-badge-ok');
    expect(resolveMembershipStatusBadgeClass('PENDING')).toBe('rl-badge-warn');
    expect(resolveMembershipStatusBadgeClass('REJECTED')).toBe('rl-badge-danger');

    expect(resolveMembershipStatusDotClass('PENDING')).toContain('bg-status-warn');
  });
});
