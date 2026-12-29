import type { BrandStatus, MembershipStatus } from '@revlog/shared-types';

/**
 * Shared Stitch "Precision Operations" UI class & status helpers (`docs/design/DESIGN_SYSTEM.md`).
 * Centralizes semantic status badge mappings and reusable primitive class tokens for Steps 1–10
 * with zero hardcoded hex colors.
 */
export const STITCH_UI_CLASSES = {
  pageShell: 'flex min-h-screen flex-col bg-app text-primary',
  adminContainer: 'mx-auto w-full max-w-[1440px] px-4 sm:px-6',
  trackerContainer: 'mx-auto w-full max-w-6xl px-4 sm:px-6',
  card: 'rl-card',
  heroCard: 'rl-card-hero',
  subpanel: 'rl-subpanel',
  primaryBtn: 'rl-btn-primary',
  secondaryBtn: 'rl-btn-secondary',
  input: 'rl-input',
  tableWrap: 'rl-table-wrap',
} as const;

export function resolveBrandStatusBadgeClass(status: BrandStatus): string {
  switch (status) {
    case 'APPROVED':
      return 'rl-badge-ok';
    case 'PENDING':
      return 'rl-badge-warn';
    case 'ON_HOLD':
      return 'rl-badge-warn';
    case 'REJECTED':
      return 'rl-badge-danger';
  }
}

export function resolveBrandStatusDotClass(status: BrandStatus): string {
  switch (status) {
    case 'APPROVED':
      return 'h-1.5 w-1.5 rounded-full bg-status-ok';
    case 'PENDING':
      return 'h-1.5 w-1.5 rounded-full bg-status-warn';
    case 'ON_HOLD':
      return 'h-1.5 w-1.5 rounded-full bg-status-warn';
    case 'REJECTED':
      return 'h-1.5 w-1.5 rounded-full bg-status-danger';
  }
}

export function resolveMembershipStatusBadgeClass(status: MembershipStatus): string {
  switch (status) {
    case 'APPROVED':
      return 'rl-badge-ok';
    case 'PENDING':
      return 'rl-badge-warn';
    case 'REJECTED':
      return 'rl-badge-danger';
  }
}

export function resolveMembershipStatusDotClass(status: MembershipStatus): string {
  switch (status) {
    case 'APPROVED':
      return 'h-1.5 w-1.5 rounded-full bg-status-ok';
    case 'PENDING':
      return 'h-1.5 w-1.5 rounded-full bg-status-warn';
    case 'REJECTED':
      return 'h-1.5 w-1.5 rounded-full bg-status-danger';
  }
}
