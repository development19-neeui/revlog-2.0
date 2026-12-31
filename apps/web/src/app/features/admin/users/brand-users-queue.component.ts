import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import {
  FormControl,
  FormGroup,
  FormsModule,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import {
  ROLE_DISPLAY_LABELS,
  ROLE_KEYS,
  STAGE_ROLE_KEYS,
  type BrandBusinessUserRecord,
  type CustomMetadataRecord,
  type MembershipStatus,
  type MetadataGroupSettingDto,
  type RoleKey,
  type StageRoleKey,
} from '@revlog/shared-types';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { BrandUsersApiService } from '../../../core/services/brand-users-api.service';
import { MasterDataApiService } from '../../../core/services/master-data-api.service';
import { FilterDrawerComponent } from '../../../shared/components/filter-drawer/filter-drawer.component';
import { SkeletonComponent } from '../../../shared/components/skeleton/skeleton.component';
import {
  resolveMembershipStatusBadgeClass,
  resolveMembershipStatusDotClass,
} from '../../../shared/ui/stitch-ui';
import { resolveGroupAlias } from '../metadata/admin-metadata.component';

export type UserStatusFilter = 'ALL' | MembershipStatus;
export type BrandAdminFilter = 'ALL' | 'ADMIN_ONLY' | 'NON_ADMIN';

export interface UserDirectoryFilters {
  status: UserStatusFilter;
  role: 'ALL' | RoleKey;
  regionId: string;
  brandAdmin: BrandAdminFilter;
}

export function createEmptyUserDirectoryFilters(): UserDirectoryFilters {
  return {
    status: 'ALL',
    role: 'ALL',
    regionId: '',
    brandAdmin: 'ALL',
  };
}

export function countActiveUserFilters(filters: UserDirectoryFilters): number {
  let count = 0;
  if (filters.status !== 'ALL') count += 1;
  if (filters.role !== 'ALL') count += 1;
  if (filters.regionId) count += 1;
  if (filters.brandAdmin !== 'ALL') count += 1;
  return count;
}

export function buildPersistedRolesWithLockedGeneral(
  stageRoles: readonly StageRoleKey[],
): RoleKey[] {
  const uniqueStages = Array.from(new Set(stageRoles));
  return ['GENERAL', ...uniqueStages];
}

export function canToggleCoBrandAdmin(
  user: Pick<BrandBusinessUserRecord, 'isBrandOwner'>,
  isReadOnlyBrandView: boolean,
): boolean {
  return !isReadOnlyBrandView && !user.isBrandOwner;
}

@Component({
  selector: 'app-brand-users-queue',
  standalone: true,
  imports: [
    DatePipe,
    FormsModule,
    ReactiveFormsModule,
    FilterDrawerComponent,
    SkeletonComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="space-y-6">
      <div>
        <h1 class="font-display text-headline-lg text-primary">
          Users, Roles & Co-Brand Admins
        </h1>
        <p class="mt-1 text-body-md text-secondary">
          Manage brand team members, employee profiles, locked
          <span class="font-mono">GENERAL</span> Tracker access, stage write roles,
          and Co-Brand Admin delegation (original Brand Owner is protected).
        </p>
      </div>

      @if (pendingCount() > 0) {
        <div
          role="status"
          data-testid="pending-users-alert"
          class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-status-warn bg-status-warn-bg px-4 py-3 text-body-sm text-status-warn-fg"
        >
          <div class="flex items-center gap-2.5">
            <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
              person_add
            </span>
            <span class="font-semibold">
              {{ pendingCount() }} pending business user request(s) awaiting approval
            </span>
          </div>
          <button
            type="button"
            data-testid="view-pending-users-btn"
            (click)="viewPendingRequests()"
            class="rl-btn-secondary px-3.5 py-1.5 text-label-sm font-semibold"
          >
            View Pending
          </button>
        </div>
      }

      @if (errorMessage()) {
        <div
          role="alert"
          class="flex items-start gap-2.5 rounded-lg border border-status-danger bg-status-danger-bg p-3.5 text-body-md text-status-danger-fg"
        >
          <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
            error
          </span>
          <span>{{ errorMessage() }}</span>
        </div>
      }

      @if (successMessage()) {
        <div
          role="status"
          class="flex items-start gap-2.5 rounded-lg border border-status-ok bg-status-ok-bg p-3.5 text-body-md text-status-ok-fg"
        >
          <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
            check_circle
          </span>
          <span>{{ successMessage() }}</span>
        </div>
      }

      <!-- Uniform Users Directory Table Card -->
      <div class="rl-card p-0">
        <div class="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
          <div class="flex flex-wrap items-center gap-2.5">
            <div class="relative w-full sm:w-72">
              <span
                class="material-symbols-outlined pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[18px] text-muted"
                aria-hidden="true"
              >
                search
              </span>
              <input
                type="search"
                aria-label="Search brand users"
                [ngModel]="searchQuery()"
                (ngModelChange)="searchQuery.set($event)"
                placeholder="Search code, name, email, or dept..."
                class="min-h-touch w-full rounded-full border border-border bg-elevated pl-10 pr-4 text-body-md text-primary placeholder:text-muted focus:border-accent focus:bg-surface focus:outline-none"
              />
            </div>

            <button
              type="button"
              data-testid="open-users-filter-btn"
              (click)="openFilterDrawer()"
              class="rl-btn-secondary px-3.5 text-label-sm"
            >
              <span class="material-symbols-outlined text-[18px] text-accent" aria-hidden="true">
                tune
              </span>
              <span>Filter</span>
              @if (activeFilterCount() > 0) {
                <span
                  data-testid="users-filter-badge"
                  class="rl-badge-info font-mono text-mono-sm"
                >
                  {{ activeFilterCount() }}
                </span>
              }
            </button>

            <span class="rl-badge-neutral font-mono text-mono-sm">
              {{ filteredUsers().length }} User(s)
            </span>
          </div>
        </div>

        <div class="rl-table-wrap rounded-t-none border-0 shadow-none">
          @if (loading()) {
            <app-skeleton variant="table" [rows]="5" [columns]="6" />
          } @else {
            <table class="min-w-full divide-y divide-border">
              <thead class="bg-elevated">
                <tr>
                  <th class="rl-th">Code</th>
                  <th class="rl-th">User & Contact</th>
                  <th class="rl-th">{{ regionAlias() }} & Dept</th>
                  <th class="rl-th">Status</th>
                  <th class="rl-th">Roles & Access</th>
                  <th class="rl-th text-right">Actions</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-border">
                @for (user of filteredUsers(); track user.userId) {
                  <tr class="transition-colors duration-state hover:bg-elevated/60">
                    <td class="rl-td">
                      @if (user.code) {
                        <span class="rl-badge-info font-mono text-mono-sm">
                          {{ user.code }}
                        </span>
                      } @else {
                        <span class="font-mono text-mono-sm text-muted">Pending</span>
                      }
                    </td>

                    <td class="rl-td">
                      <p class="font-display text-title-md text-primary">
                        {{ user.fullName }}
                      </p>
                      <p class="mt-0.5 font-mono text-mono-sm text-secondary">
                        {{ user.email }}
                      </p>
                      @if (user.phone) {
                        <p class="mt-0.5 font-mono text-mono-sm text-muted">
                          {{ user.phone }}
                        </p>
                      }
                    </td>

                    <td class="rl-td">
                      @if (user.regionLabel) {
                        <span class="rl-badge-neutral">{{ user.regionLabel }}</span>
                      } @else {
                        <span class="text-body-sm text-muted">—</span>
                      }
                      @if (user.department || user.designation) {
                        <p class="mt-1 text-body-sm text-secondary">
                          {{ user.designation || user.department }}
                          @if (user.designation && user.department) {
                            <span class="text-muted"> • {{ user.department }}</span>
                          }
                        </p>
                      }
                      <p class="mt-0.5 font-mono text-mono-sm text-muted">
                        Joined {{ user.joinedAt | date: 'mediumDate' }}
                      </p>
                    </td>

                    <td class="rl-td">
                      <span [class]="membershipBadgeClass(user.membershipStatus)">
                        <span [class]="membershipDotClass(user.membershipStatus)"></span>
                        <span>{{ formatStatusLabel(user.membershipStatus) }}</span>
                      </span>
                    </td>

                    <td class="rl-td">
                      <div class="flex flex-wrap items-center gap-1.5">
                        @if (user.isBrandOwner) {
                          <span
                            data-testid="locked-brand-owner-badge"
                            class="rl-badge-warn"
                          >
                            <span
                              class="material-symbols-outlined text-[14px]"
                              aria-hidden="true"
                            >
                              lock
                            </span>
                            <span>Brand Owner</span>
                          </span>
                        } @else if (user.isBrandAdmin) {
                          <span
                            data-testid="co-brand-admin-badge"
                            class="rl-badge-info"
                          >
                            Co-Brand Admin
                          </span>
                        }

                        @if (user.membershipStatus === 'APPROVED') {
                          <span class="rl-badge-neutral font-mono text-mono-sm">
                            GENERAL
                          </span>
                          @if (countStageRoles(user) > 0) {
                            <span class="rl-badge-neutral">
                              +{{ countStageRoles(user) }} Stage Role(s)
                            </span>
                          }
                        } @else {
                          <span class="text-body-sm text-muted">
                            No active access
                          </span>
                        }
                      </div>
                    </td>

                    <td class="rl-td text-right">
                      <button
                        type="button"
                        [attr.data-testid]="'manage-user-btn-' + user.userId"
                        (click)="openManageModal(user)"
                        [class]="
                          user.membershipStatus === 'PENDING' &&
                          !authService.isReadOnlyBrandView()
                            ? 'rl-btn-primary px-3.5 py-1.5 text-label-sm'
                            : 'rl-btn-secondary px-3.5 py-1.5 text-label-sm'
                        "
                      >
                        {{
                          user.membershipStatus === 'PENDING' &&
                          !authService.isReadOnlyBrandView()
                            ? 'Review'
                            : 'Edit'
                        }}
                      </button>
                    </td>
                  </tr>
                } @empty {
                  <tr>
                    <td
                      colspan="6"
                      class="px-4 py-12 text-center text-body-md text-muted"
                    >
                      No users found matching the selected criteria.
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          }
        </div>
      </div>

      <!-- Right-Side Filter Drawer -->
      <app-filter-drawer
        [open]="filterDrawerOpen()"
        title="Filter Users"
        subtitle="Filter brand members by approval status, role, region, and admin access."
        [activeCount]="activeFilterCount()"
        (closed)="filterDrawerOpen.set(false)"
        (applied)="applyFilters()"
        (cleared)="clearFilters()"
      >
        <div>
          <label for="usrFltStatus" class="rl-label">Status</label>
          <select
            id="usrFltStatus"
            [ngModel]="draftFilters().status"
            (ngModelChange)="patchDraftFilter('status', $event)"
            class="rl-input mt-1.5"
          >
            <option value="ALL">All Statuses</option>
            <option value="PENDING">Pending</option>
            <option value="APPROVED">Approved</option>
            <option value="REJECTED">Rejected</option>
          </select>
        </div>

        <div>
          <label for="usrFltRole" class="rl-label">Assigned Role</label>
          <select
            id="usrFltRole"
            [ngModel]="draftFilters().role"
            (ngModelChange)="patchDraftFilter('role', $event)"
            class="rl-input mt-1.5"
          >
            <option value="ALL">All Roles</option>
            @for (rk of allRoleKeys; track rk) {
              <option [value]="rk">{{ roleLabels[rk] }}</option>
            }
          </select>
        </div>

        <div>
          <label for="usrFltRegion" class="rl-label">{{ regionAlias() }}</label>
          @if (loadingRegions()) {
            <div class="mt-1.5"><app-skeleton variant="select" /></div>
          } @else {
            <select
              id="usrFltRegion"
              [ngModel]="draftFilters().regionId"
              (ngModelChange)="patchDraftFilter('regionId', $event)"
              class="rl-input mt-1.5"
            >
              <option value="">All {{ regionAlias() }}</option>
              @for (r of activeRegions(); track r.id) {
                <option [value]="r.id">{{ r.metaValue }}</option>
              }
            </select>
          }
        </div>

        <div>
          <label for="usrFltAdmin" class="rl-label">Brand Admin Access</label>
          <select
            id="usrFltAdmin"
            [ngModel]="draftFilters().brandAdmin"
            (ngModelChange)="patchDraftFilter('brandAdmin', $event)"
            class="rl-input mt-1.5"
          >
            <option value="ALL">All Users</option>
            <option value="ADMIN_ONLY">Brand Owners & Co-Brand Admins</option>
            <option value="NON_ADMIN">Standard Business Users</option>
          </select>
        </div>
      </app-filter-drawer>

      <!-- Unified "Manage User" Modal -->
      @if (managingUser(); as target) {
        <div
          role="dialog"
          aria-modal="true"
          data-testid="manage-user-modal"
          class="fixed inset-0 z-50 flex items-center justify-center bg-app/80 p-4 backdrop-blur-sm"
        >
          <form
            [formGroup]="profileForm"
            (ngSubmit)="onSaveManagedUser()"
            class="rl-card max-h-[92vh] w-full max-w-2xl space-y-5 overflow-y-auto shadow-modal sm:p-7"
          >
            <div class="flex items-start justify-between gap-3">
              <div>
                <div class="flex flex-wrap items-center gap-2">
                  <h2 class="font-display text-headline-md text-primary">
                    Manage User — {{ target.fullName }}
                  </h2>
                  <span [class]="membershipBadgeClass(target.membershipStatus)">
                    <span [class]="membershipDotClass(target.membershipStatus)"></span>
                    <span>{{ formatStatusLabel(target.membershipStatus) }}</span>
                  </span>
                </div>
                <p class="mt-1 font-mono text-mono-sm text-muted">
                  {{ target.email }}
                </p>
              </div>

              <button
                type="button"
                (click)="closeManageModal()"
                class="rl-btn-secondary px-3.5 py-1 text-label-sm"
              >
                Close
              </button>
            </div>

            <!-- Pending Approval Decision Banner -->
            @if (target.membershipStatus === 'PENDING') {
              <div
                class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-status-warn bg-status-warn-bg p-4"
              >
                <div>
                  <p class="text-label-lg font-semibold text-status-warn-fg">
                    Pending Onboarding Request
                  </p>
                  <p class="mt-0.5 text-body-sm text-status-warn-fg">
                    Configure profile details and roles below, then Approve or Reject.
                  </p>
                </div>
                <div class="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="approve-user-btn"
                    [disabled]="
                      authService.isReadOnlyBrandView() ||
                      busyUserId() === target.userId
                    "
                    (click)="onApproveUser(target)"
                    class="rl-btn-tonal-ok"
                  >
                    <span class="material-symbols-outlined text-[16px]" aria-hidden="true">
                      check_circle
                    </span>
                    <span>Approve</span>
                  </button>
                  <button
                    type="button"
                    data-testid="reject-user-btn"
                    [disabled]="
                      authService.isReadOnlyBrandView() ||
                      busyUserId() === target.userId
                    "
                    (click)="onRejectUser(target)"
                    class="rl-btn-tonal-danger"
                  >
                    <span class="material-symbols-outlined text-[16px]" aria-hidden="true">
                      cancel
                    </span>
                    <span>Reject</span>
                  </button>
                </div>
              </div>
            }

            <!-- Employee Profile Section -->
            <fieldset class="rl-subpanel space-y-4">
              <legend class="px-2 text-label-sm font-semibold uppercase tracking-wider text-muted">
                Employee Profile
              </legend>

              <div class="grid gap-4 sm:grid-cols-2">
                <div>
                  <label for="profName" class="rl-label">Full Name *</label>
                  <input
                    id="profName"
                    type="text"
                    formControlName="fullName"
                    class="rl-input mt-1.5 bg-surface"
                  />
                </div>
                <div>
                  <label for="profPhone" class="rl-label">Unique Phone</label>
                  <input
                    id="profPhone"
                    type="tel"
                    formControlName="phone"
                    class="rl-input mt-1.5 bg-surface font-mono"
                  />
                </div>
              </div>

              <div class="grid gap-4 sm:grid-cols-2">
                <div>
                  <label for="profCode" class="rl-label">Employee Code</label>
                  <input
                    id="profCode"
                    type="text"
                    formControlName="code"
                    placeholder="Auto USR-XXXX on approval"
                    class="rl-input mt-1.5 bg-surface font-mono"
                  />
                </div>

                <div>
                  <label for="profRegion" class="rl-label">{{ regionAlias() }}</label>
                  @if (loadingRegions()) {
                    <div class="mt-1.5"><app-skeleton variant="select" /></div>
                  } @else {
                    <select
                      id="profRegion"
                      formControlName="regionId"
                      class="rl-input mt-1.5 bg-surface"
                    >
                      <option value="">-- Unassigned --</option>
                      @for (r of activeRegions(); track r.id) {
                        <option [value]="r.id">{{ r.metaValue }}</option>
                      }
                    </select>
                  }
                </div>
              </div>

              <div class="grid gap-4 sm:grid-cols-3">
                <div>
                  <label for="profDept" class="rl-label">Department</label>
                  <input
                    id="profDept"
                    type="text"
                    formControlName="department"
                    class="rl-input mt-1.5 bg-surface"
                  />
                </div>
                <div>
                  <label for="profFunc" class="rl-label">Function</label>
                  <input
                    id="profFunc"
                    type="text"
                    formControlName="function"
                    class="rl-input mt-1.5 bg-surface"
                  />
                </div>
                <div>
                  <label for="profDesig" class="rl-label">Designation</label>
                  <input
                    id="profDesig"
                    type="text"
                    formControlName="designation"
                    class="rl-input mt-1.5 bg-surface"
                  />
                </div>
              </div>
            </fieldset>

            <!-- Brand Admin Access Delegation -->
            <div class="rl-subpanel flex flex-wrap items-center justify-between gap-3">
              <div>
                <div class="flex items-center gap-2">
                  <p class="text-label-lg font-semibold text-primary">
                    Brand Admin Access
                  </p>
                  @if (target.isBrandOwner) {
                    <span
                      data-testid="modal-brand-owner-badge"
                      class="rl-badge-warn"
                    >
                      <span
                        class="material-symbols-outlined text-[14px]"
                        aria-hidden="true"
                      >
                        lock
                      </span>
                      <span>Brand Owner</span>
                    </span>
                  }
                </div>
                <p class="mt-0.5 text-body-sm text-secondary">
                  Grants Co-Brand Admin governance over Master Data, Users, DOA, and TAT.
                </p>
              </div>

              <button
                type="button"
                data-testid="brand-admin-toggle"
                [disabled]="!canToggleAdmin(target) || busyUserId() === target.userId"
                (click)="onToggleBrandAdmin(target)"
                [attr.aria-pressed]="getDraftBrandAdmin(target)"
                [class]="
                  getDraftBrandAdmin(target)
                    ? 'inline-flex min-h-touch items-center gap-1.5 rounded-full border border-accent bg-accent px-4 py-1.5 text-label-sm font-semibold text-accent-contrast transition duration-state disabled:opacity-75'
                    : 'inline-flex min-h-touch items-center gap-1.5 rounded-full border border-border bg-surface px-4 py-1.5 text-label-sm font-semibold text-secondary transition duration-state hover:border-border-strong hover:text-primary disabled:opacity-60'
                "
              >
                <span class="material-symbols-outlined text-[16px]" aria-hidden="true">
                  {{
                    target.isBrandOwner
                      ? 'lock'
                      : getDraftBrandAdmin(target)
                        ? 'verified_user'
                        : 'admin_panel_settings'
                  }}
                </span>
                <span>
                  {{
                    target.isBrandOwner
                      ? 'Brand Admin Access (Owner Locked)'
                      : getDraftBrandAdmin(target)
                        ? 'Brand Admin Access: Enabled'
                        : 'Grant Brand Admin Access'
                  }}
                </span>
              </button>
            </div>

            <!-- Stage Write Roles + Locked Default GENERAL Role -->
            <div class="rl-subpanel space-y-3">
              <p class="text-label-sm font-semibold uppercase tracking-wider text-muted">
                Tracker Access & Stage Write Roles
              </p>

              <div class="grid gap-2.5 sm:grid-cols-2">
                <!-- Locked GENERAL Checkbox Row -->
                <label
                  data-testid="locked-general-role"
                  aria-disabled="true"
                  class="flex min-h-touch items-center gap-2.5 rounded-lg border border-status-info bg-status-info-bg px-3.5 py-2 text-label-sm font-semibold text-status-info-fg"
                >
                  <input
                    type="checkbox"
                    checked
                    disabled
                    class="h-4 w-4 rounded accent-accent"
                  />
                  <span class="material-symbols-outlined text-[16px]" aria-hidden="true">
                    lock
                  </span>
                  <span>GENERAL (Default — Read-Only Tracker)</span>
                </label>

                @for (role of stageRoles; track role) {
                  <label
                    class="flex min-h-touch cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-surface px-3.5 py-2 text-label-sm font-medium text-primary transition hover:border-border-strong"
                  >
                    <input
                      type="checkbox"
                      [checked]="hasDraftStageRole(target.userId, role)"
                      [disabled]="authService.isReadOnlyBrandView()"
                      (change)="toggleDraftStageRole(target.userId, role)"
                      class="h-4 w-4 rounded border-border accent-accent"
                    />
                    <span>{{ roleLabels[role] }}</span>
                  </label>
                }
              </div>
            </div>

            <!-- Modal Footer Actions -->
            <div class="flex flex-wrap items-center justify-between gap-2.5 pt-2">
              <div>
                @if (
                  target.membershipStatus === 'APPROVED' &&
                  !target.isBrandOwner &&
                  !authService.isReadOnlyBrandView()
                ) {
                  <button
                    type="button"
                    [disabled]="busyUserId() === target.userId"
                    (click)="onRejectUser(target)"
                    class="rl-btn-tonal-danger"
                  >
                    Revoke Access
                  </button>
                } @else if (
                  target.membershipStatus === 'REJECTED' &&
                  !authService.isReadOnlyBrandView()
                ) {
                  <button
                    type="button"
                    [disabled]="busyUserId() === target.userId"
                    (click)="onApproveUser(target)"
                    class="rl-btn-tonal-ok"
                  >
                    Re-Approve User
                  </button>
                }
              </div>

              <div class="flex items-center gap-2.5">
                <button
                  type="button"
                  (click)="closeManageModal()"
                  class="rl-btn-secondary"
                >
                  Cancel
                </button>
                @if (!authService.isReadOnlyBrandView()) {
                  <button
                    type="submit"
                    data-testid="save-managed-user-btn"
                    [disabled]="busyUserId() === target.userId || savingProfile()"
                    class="rl-btn-primary"
                  >
                    {{
                      savingProfile() || busyUserId() === target.userId
                        ? 'Saving...'
                        : 'Save Changes'
                    }}
                  </button>
                }
              </div>
            </div>
          </form>
        </div>
      }
    </section>
  `,
})
export class BrandUsersQueueComponent implements OnInit {
  readonly authService = inject(AuthService);
  private readonly brandUsersApi = inject(BrandUsersApiService);
  private readonly masterDataApi = inject(MasterDataApiService);

  readonly allRoleKeys: readonly RoleKey[] = ROLE_KEYS;
  readonly stageRoles: readonly StageRoleKey[] = STAGE_ROLE_KEYS;
  readonly roleLabels = ROLE_DISPLAY_LABELS;

  readonly searchQuery = signal<string>('');
  readonly filterDrawerOpen = signal<boolean>(false);
  readonly appliedFilters = signal<UserDirectoryFilters>(
    createEmptyUserDirectoryFilters(),
  );
  readonly draftFilters = signal<UserDirectoryFilters>(
    createEmptyUserDirectoryFilters(),
  );

  readonly users = signal<BrandBusinessUserRecord[]>([]);
  readonly groupSettings = signal<MetadataGroupSettingDto[]>([]);
  readonly activeRegions = signal<CustomMetadataRecord[]>([]);
  readonly draftStageRolesByUser = signal<Record<string, StageRoleKey[]>>({});
  readonly draftBrandAdminByUser = signal<Record<string, boolean>>({});
  readonly loading = signal<boolean>(false);
  readonly loadingRegions = signal<boolean>(false);
  readonly busyUserId = signal<string | null>(null);
  readonly errorMessage = signal<string | null>(null);
  readonly successMessage = signal<string | null>(null);
  private initialLoadStarted = false;

  readonly managingUserId = signal<string | null>(null);
  readonly savingProfile = signal<boolean>(false);

  readonly managingUser = computed<BrandBusinessUserRecord | null>(() => {
    const targetId = this.managingUserId();
    if (!targetId) return null;
    return this.users().find((u) => u.userId === targetId) ?? null;
  });

  readonly profileForm = new FormGroup({
    fullName: new FormControl('', {
      nonNullable: true,
      validators: [
        Validators.required,
        Validators.minLength(2),
        Validators.maxLength(120),
      ],
    }),
    phone: new FormControl('', { nonNullable: true }),
    code: new FormControl('', { nonNullable: true }),
    regionId: new FormControl('', { nonNullable: true }),
    department: new FormControl('', { nonNullable: true }),
    function: new FormControl('', { nonNullable: true }),
    designation: new FormControl('', { nonNullable: true }),
  });

  readonly regionAlias = computed<string>(() =>
    resolveGroupAlias(this.groupSettings(), 'REGION'),
  );

  readonly pendingCount = computed<number>(
    () => this.users().filter((u) => u.membershipStatus === 'PENDING').length,
  );

  readonly activeFilterCount = computed<number>(() =>
    countActiveUserFilters(this.appliedFilters()),
  );

  readonly filteredUsers = computed<BrandBusinessUserRecord[]>(() => {
    const flt = this.appliedFilters();
    const query = this.searchQuery().trim().toLowerCase();

    return this.users().filter((u) => {
      if (flt.status !== 'ALL' && u.membershipStatus !== flt.status) {
        return false;
      }
      if (flt.role !== 'ALL' && !u.roles.includes(flt.role)) {
        return false;
      }
      if (flt.regionId && u.regionId !== flt.regionId) {
        return false;
      }
      if (flt.brandAdmin === 'ADMIN_ONLY' && !u.isBrandAdmin) {
        return false;
      }
      if (flt.brandAdmin === 'NON_ADMIN' && u.isBrandAdmin) {
        return false;
      }
      if (!query) {
        return true;
      }
      return (
        u.fullName.toLowerCase().includes(query) ||
        u.email.toLowerCase().includes(query) ||
        (u.code ?? '').toLowerCase().includes(query) ||
        (u.department ?? '').toLowerCase().includes(query) ||
        (u.designation ?? '').toLowerCase().includes(query) ||
        (u.phone ?? '').toLowerCase().includes(query)
      );
    });
  });

  constructor() {
    effect(() => {
      const overrideId = this.authService.selectedBrandOverrideId();
      if (this.authService.isSuperAdmin() && overrideId) {
        void this.loadAll();
      }
    });
  }

  ngOnInit(): void {
    if (!this.initialLoadStarted) {
      void this.loadAll();
    }
  }

  formatStatusLabel(status: MembershipStatus): string {
    switch (status) {
      case 'PENDING':
        return 'Pending';
      case 'APPROVED':
        return 'Approved';
      case 'REJECTED':
        return 'Rejected';
    }
  }

  countStageRoles(user: BrandBusinessUserRecord): number {
    return user.roles.filter((r) => r !== 'GENERAL').length;
  }

  viewPendingRequests(): void {
    const next: UserDirectoryFilters = {
      ...createEmptyUserDirectoryFilters(),
      status: 'PENDING',
    };
    this.appliedFilters.set(next);
    this.draftFilters.set(next);
  }

  openFilterDrawer(): void {
    this.draftFilters.set({ ...this.appliedFilters() });
    this.filterDrawerOpen.set(true);
  }

  patchDraftFilter<K extends keyof UserDirectoryFilters>(
    key: K,
    value: UserDirectoryFilters[K],
  ): void {
    this.draftFilters.update((prev) => ({ ...prev, [key]: value }));
  }

  applyFilters(): void {
    this.appliedFilters.set({ ...this.draftFilters() });
    this.filterDrawerOpen.set(false);
  }

  clearFilters(): void {
    const empty = createEmptyUserDirectoryFilters();
    this.draftFilters.set(empty);
    this.appliedFilters.set(empty);
    this.filterDrawerOpen.set(false);
  }

  canToggleAdmin(user: BrandBusinessUserRecord): boolean {
    return canToggleCoBrandAdmin(user, this.authService.isReadOnlyBrandView());
  }

  getDraftBrandAdmin(user: BrandBusinessUserRecord): boolean {
    if (user.isBrandOwner) {
      return true;
    }
    const map = this.draftBrandAdminByUser();
    return user.userId in map ? map[user.userId] : user.isBrandAdmin;
  }

  async onToggleBrandAdmin(user: BrandBusinessUserRecord): Promise<void> {
    if (!this.canToggleAdmin(user) || this.busyUserId() === user.userId) {
      return;
    }

    this.errorMessage.set(null);
    this.successMessage.set(null);

    const previousValue = this.getDraftBrandAdmin(user);
    const nextValue = !previousValue;

    this.draftBrandAdminByUser.update((prev) => ({
      ...prev,
      [user.userId]: nextValue,
    }));

    if (user.membershipStatus !== 'APPROVED') {
      return;
    }

    this.busyUserId.set(user.userId);
    try {
      const updated = await firstValueFrom(
        this.brandUsersApi.updateUser(user.userId, {
          is_brand_admin: nextValue,
        }),
      );
      this.replaceUserRecord(updated);
      this.successMessage.set(
        updated.isBrandAdmin
          ? `Granted Brand Admin access to ${updated.fullName}.`
          : `Revoked Brand Admin access for ${updated.fullName}.`,
      );
    } catch (err) {
      this.draftBrandAdminByUser.update((prev) => ({
        ...prev,
        [user.userId]: user.isBrandAdmin,
      }));
      this.errorMessage.set(
        this.extractApiMessage(err, 'Failed to update Brand Admin access'),
      );
    } finally {
      this.busyUserId.set(null);
    }
  }

  async loadAll(): Promise<void> {
    this.initialLoadStarted = true;
    if (this.authService.isSuperAdmin() && !this.authService.selectedBrandOverrideId()) {
      this.users.set([]);
      return;
    }
    await Promise.all([this.loadRegionsAndAliases(), this.loadUsers()]);
  }

  async loadRegionsAndAliases(): Promise<void> {
    this.loadingRegions.set(true);
    try {
      const [groups, regions] = await Promise.all([
        firstValueFrom(this.masterDataApi.listGroupSettings()),
        firstValueFrom(this.masterDataApi.listMetadata('REGION', false)),
      ]);
      this.groupSettings.set(groups);
      this.activeRegions.set(regions);
    } catch {
      // Optional metadata enrichment
    } finally {
      this.loadingRegions.set(false);
    }
  }

  async loadUsers(): Promise<void> {
    this.initialLoadStarted = true;
    if (this.authService.isSuperAdmin() && !this.authService.selectedBrandOverrideId()) {
      this.users.set([]);
      return;
    }

    this.loading.set(true);
    this.errorMessage.set(null);
    try {
      const list = await firstValueFrom(this.brandUsersApi.listUsers());
      this.users.set(list);

      const drafts: Record<string, StageRoleKey[]> = {};
      const adminDrafts: Record<string, boolean> = {};
      for (const u of list) {
        drafts[u.userId] = u.roles.filter(
          (r): r is StageRoleKey => r !== 'GENERAL',
        );
        adminDrafts[u.userId] = u.isBrandAdmin;
      }
      this.draftStageRolesByUser.set(drafts);
      this.draftBrandAdminByUser.set(adminDrafts);
    } catch (err) {
      this.errorMessage.set(
        this.extractApiMessage(err, 'Failed to load brand users'),
      );
    } finally {
      this.loading.set(false);
    }
  }

  openManageModal(user: BrandBusinessUserRecord): void {
    this.managingUserId.set(user.userId);
    this.profileForm.reset({
      fullName: user.fullName,
      phone: user.phone ?? '',
      code: user.code ?? '',
      regionId: user.regionId ?? '',
      department: user.department ?? '',
      function: user.function ?? '',
      designation: user.designation ?? '',
    });
    if (this.authService.isReadOnlyBrandView()) {
      this.profileForm.disable({ emitEvent: false });
    } else {
      this.profileForm.enable({ emitEvent: false });
    }
  }

  closeManageModal(): void {
    this.managingUserId.set(null);
  }

  getDraftStageRoles(userId: string): StageRoleKey[] {
    return this.draftStageRolesByUser()[userId] ?? [];
  }

  hasDraftStageRole(userId: string, role: StageRoleKey): boolean {
    return this.getDraftStageRoles(userId).includes(role);
  }

  toggleDraftStageRole(userId: string, role: StageRoleKey): void {
    if (this.authService.isReadOnlyBrandView()) {
      return;
    }
    this.successMessage.set(null);
    this.draftStageRolesByUser.update((prev) => {
      const current = prev[userId] ?? [];
      const next = current.includes(role)
        ? current.filter((r) => r !== role)
        : [...current, role];
      return {
        ...prev,
        [userId]: next,
      };
    });
  }

  async onApproveUser(user: BrandBusinessUserRecord): Promise<void> {
    if (this.authService.isReadOnlyBrandView()) {
      return;
    }
    const roles = buildPersistedRolesWithLockedGeneral(
      this.getDraftStageRoles(user.userId),
    );
    const isBrandAdmin = this.getDraftBrandAdmin(user);

    this.busyUserId.set(user.userId);
    this.errorMessage.set(null);
    this.successMessage.set(null);

    try {
      const decided = await firstValueFrom(
        this.brandUsersApi.decideUser(user.userId, {
          status: 'APPROVED',
          roles,
          is_brand_admin: isBrandAdmin,
        }),
      );
      this.replaceUserRecord(decided);

      if (this.managingUserId() === user.userId && this.profileForm.valid) {
        const raw = this.profileForm.getRawValue();
        const updatedProfile = await firstValueFrom(
          this.brandUsersApi.updateUser(user.userId, {
            fullName: raw.fullName.trim(),
            phone: raw.phone.trim(),
            code: raw.code.trim() || undefined,
            regionId: raw.regionId ? raw.regionId : null,
            department: raw.department.trim(),
            function: raw.function.trim(),
            designation: raw.designation.trim(),
          }),
        );
        this.replaceUserRecord(updatedProfile);
      }

      this.closeManageModal();
      this.successMessage.set(`Approved ${decided.fullName}.`);
    } catch (err) {
      this.draftBrandAdminByUser.update((prev) => ({
        ...prev,
        [user.userId]: user.isBrandAdmin,
      }));
      this.errorMessage.set(
        this.extractApiMessage(err, 'Failed to approve user'),
      );
    } finally {
      this.busyUserId.set(null);
    }
  }

  async onRejectUser(user: BrandBusinessUserRecord): Promise<void> {
    if (user.isBrandOwner || this.authService.isReadOnlyBrandView()) {
      return;
    }
    this.busyUserId.set(user.userId);
    this.errorMessage.set(null);
    this.successMessage.set(null);

    try {
      const updated = await firstValueFrom(
        this.brandUsersApi.decideUser(user.userId, {
          status: 'REJECTED',
        }),
      );
      this.replaceUserRecord(updated);
      this.closeManageModal();
      this.successMessage.set(`Updated ${updated.fullName} status to REJECTED.`);
    } catch (err) {
      this.errorMessage.set(
        this.extractApiMessage(err, 'Failed to revoke user access'),
      );
    } finally {
      this.busyUserId.set(null);
    }
  }

  async onSaveManagedUser(): Promise<void> {
    const target = this.managingUser();
    if (!target || this.authService.isReadOnlyBrandView()) {
      return;
    }

    this.profileForm.markAllAsTouched();
    if (this.profileForm.invalid) {
      return;
    }

    this.savingProfile.set(true);
    this.errorMessage.set(null);
    this.successMessage.set(null);

    const raw = this.profileForm.getRawValue();
    const roles =
      target.membershipStatus === 'APPROVED'
        ? buildPersistedRolesWithLockedGeneral(
            this.getDraftStageRoles(target.userId),
          )
        : undefined;
    const isBrandAdmin =
      target.membershipStatus === 'APPROVED'
        ? this.getDraftBrandAdmin(target)
        : undefined;

    try {
      const updated = await firstValueFrom(
        this.brandUsersApi.updateUser(target.userId, {
          fullName: raw.fullName.trim(),
          phone: raw.phone.trim(),
          code: raw.code.trim(),
          regionId: raw.regionId ? raw.regionId : null,
          department: raw.department.trim(),
          function: raw.function.trim(),
          designation: raw.designation.trim(),
          ...(roles ? { roles } : {}),
          ...(isBrandAdmin !== undefined ? { is_brand_admin: isBrandAdmin } : {}),
        }),
      );
      this.replaceUserRecord(updated);
      this.closeManageModal();
      this.successMessage.set(`Saved user settings for ${updated.fullName}.`);
    } catch (err) {
      this.replaceUserRecord(target);
      this.errorMessage.set(
        this.extractApiMessage(err, 'Failed to save user changes'),
      );
    } finally {
      this.savingProfile.set(false);
    }
  }

  membershipBadgeClass(status: MembershipStatus): string {
    return resolveMembershipStatusBadgeClass(status);
  }

  membershipDotClass(status: MembershipStatus): string {
    return resolveMembershipStatusDotClass(status);
  }

  private replaceUserRecord(updated: BrandBusinessUserRecord): void {
    this.users.update((list) =>
      list.map((u) => (u.userId === updated.userId ? updated : u)),
    );
    this.draftStageRolesByUser.update((prev) => ({
      ...prev,
      [updated.userId]: updated.roles.filter(
        (r): r is StageRoleKey => r !== 'GENERAL',
      ),
    }));
    this.draftBrandAdminByUser.update((prev) => ({
      ...prev,
      [updated.userId]: updated.isBrandAdmin,
    }));
  }

  private extractApiMessage(err: unknown, fallback: string): string {
    if (typeof err === 'object' && err !== null && 'error' in err) {
      const httpErr = err as { error?: { error?: { message?: string | string[] } } };
      const msg = httpErr.error?.error?.message;
      if (Array.isArray(msg)) {
        return msg.join(', ');
      }
      if (typeof msg === 'string') {
        return msg;
      }
    }
    return err instanceof Error ? err.message : fallback;
  }
}
