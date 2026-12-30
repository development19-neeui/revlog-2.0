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
import {
  resolveMembershipStatusBadgeClass,
  resolveMembershipStatusDotClass,
} from '../../../shared/ui/stitch-ui';
import { resolveGroupAlias } from '../metadata/admin-metadata.component';

type QueueFilter = 'ALL' | MembershipStatus;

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
  imports: [DatePipe, FormsModule, ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="space-y-6">
      <div class="flex flex-wrap items-center justify-between gap-4">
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

        <button
          type="button"
          [disabled]="loading()"
          (click)="loadAll()"
          class="rl-btn-secondary"
        >
          <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
            refresh
          </span>
          <span>{{ loading() ? 'Refreshing...' : 'Refresh Queue' }}</span>
        </button>
      </div>

      <!-- Stitch 4-Card Bento Summary Strip -->
      <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          (click)="activeFilter.set('PENDING')"
          class="rl-card-hero flex flex-col items-start justify-between text-left transition duration-state hover:opacity-95"
        >
          <div class="flex w-full items-center justify-between">
            <span class="text-label-sm font-semibold uppercase tracking-wider opacity-90">
              Pending Requests
            </span>
            <span class="material-symbols-outlined text-[20px] opacity-90" aria-hidden="true">
              person_add
            </span>
          </div>
          <p class="mt-3 font-display text-display-lg tabular-nums">
            {{ pendingCount() }}
          </p>
          <span class="mt-1 text-body-sm opacity-85">Awaiting approval</span>
        </button>

        <button
          type="button"
          (click)="activeFilter.set('APPROVED')"
          class="rl-card flex flex-col items-start justify-between text-left transition duration-state hover:border-border-strong"
        >
          <div class="flex w-full items-center justify-between">
            <span class="text-label-sm font-semibold uppercase tracking-wider text-muted">
              Approved Members
            </span>
            <span class="material-symbols-outlined text-[20px] text-status-ok" aria-hidden="true">
              how_to_reg
            </span>
          </div>
          <p class="mt-3 font-display text-headline-lg tabular-nums text-primary">
            {{ approvedCount() }}
          </p>
          <span class="mt-1 text-body-sm text-secondary">Active brand users</span>
        </button>

        <div class="rl-card flex flex-col items-start justify-between">
          <div class="flex w-full items-center justify-between">
            <span class="text-label-sm font-semibold uppercase tracking-wider text-muted">
              Brand Admins
            </span>
            <span class="material-symbols-outlined text-[20px] text-accent" aria-hidden="true">
              admin_panel_settings
            </span>
          </div>
          <p class="mt-3 font-display text-headline-lg tabular-nums text-primary">
            {{ brandAdminCount() }}
          </p>
          <span class="mt-1 text-body-sm text-secondary">Owner + Co-Brand Admins</span>
        </div>

        <button
          type="button"
          (click)="activeFilter.set('REJECTED')"
          class="rl-card flex flex-col items-start justify-between text-left transition duration-state hover:border-border-strong"
        >
          <div class="flex w-full items-center justify-between">
            <span class="text-label-sm font-semibold uppercase tracking-wider text-muted">
              Declined / Revoked
            </span>
            <span class="material-symbols-outlined text-[20px] text-status-danger" aria-hidden="true">
              person_off
            </span>
          </div>
          <p class="mt-3 font-display text-headline-lg tabular-nums text-primary">
            {{ rejectedCount() }}
          </p>
          <span class="mt-1 text-body-sm text-secondary">Blocked from brand access</span>
        </button>
      </div>

      <!-- Filter Pills & Search Bar -->
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap gap-2">
          @for (tab of filterTabs; track tab) {
            <button
              type="button"
              (click)="activeFilter.set(tab)"
              [class]="
                activeFilter() === tab
                  ? 'rl-filter-pill rl-filter-pill-active'
                  : 'rl-filter-pill'
              "
            >
              <span>{{ tab }}</span>
              <span class="font-mono text-mono-sm opacity-80">
                {{ countForTab(tab) }}
              </span>
            </button>
          }
        </div>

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
            class="min-h-touch w-full rounded-full border border-border bg-surface pl-10 pr-4 text-body-md text-primary placeholder:text-muted focus:border-accent focus:outline-none"
          />
        </div>
      </div>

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

      <div class="space-y-4">
        @for (user of filteredUsers(); track user.userId) {
          <article class="rl-card">
            <div class="flex flex-wrap items-start justify-between gap-4">
              <div class="flex items-start gap-3.5">
                <div
                  class="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border bg-elevated font-display text-label-lg font-bold text-primary"
                >
                  {{ user.fullName.slice(0, 2).toUpperCase() }}
                </div>
                <div>
                  <div class="flex flex-wrap items-center gap-2">
                    <h2 class="font-display text-title-md text-primary">
                      {{ user.fullName }}
                    </h2>
                    @if (user.code) {
                      <span class="rl-badge-neutral font-mono text-mono-sm">
                        {{ user.code }}
                      </span>
                    }
                    <span [class]="membershipBadgeClass(user.membershipStatus)">
                      <span [class]="membershipDotClass(user.membershipStatus)"></span>
                      <span>{{ user.membershipStatus }}</span>
                    </span>
                    @if (user.isBrandOwner) {
                      <span
                        data-testid="locked-brand-owner-badge"
                        class="rl-badge-warn"
                      >
                        <span class="material-symbols-outlined text-[14px]" aria-hidden="true">
                          lock
                        </span>
                        <span>Brand Owner</span>
                      </span>
                    } @else if (user.isBrandAdmin) {
                      <span data-testid="co-brand-admin-badge" class="rl-badge-info">
                        Co-Brand Admin
                      </span>
                    }
                  </div>

                  <p class="mt-1 font-mono text-mono-md text-secondary">
                    {{ user.email }}
                    @if (user.phone) {
                      <span> • {{ user.phone }}</span>
                    }
                  </p>

                  <div class="mt-1 flex flex-wrap items-center gap-2 text-body-sm text-muted">
                    @if (user.regionLabel) {
                      <span>{{ regionAlias() }}: <strong class="text-secondary">{{ user.regionLabel }}</strong></span>
                      <span>•</span>
                    }
                    @if (user.department || user.function || user.designation) {
                      <span>
                        {{ user.designation || 'Member' }}
                        @if (user.department) {
                          <span> ({{ user.department }}{{ user.function ? ' / ' + user.function : '' }})</span>
                        }
                      </span>
                      <span>•</span>
                    }
                    <span class="font-mono text-mono-sm">
                      Joined {{ user.joinedAt | date: 'mediumDate' }}
                    </span>
                  </div>
                </div>
              </div>

              <div class="flex flex-wrap items-center gap-2">
                @if (!authService.isReadOnlyBrandView()) {
                  <button
                    type="button"
                    (click)="openProfileModal(user)"
                    class="rl-btn-secondary px-3.5 py-1.5 text-label-sm"
                  >
                    <span class="material-symbols-outlined text-[16px]" aria-hidden="true">
                      edit
                    </span>
                    <span>Edit Profile</span>
                  </button>
                }

                @if (user.membershipStatus === 'PENDING') {
                  <button
                    type="button"
                    [disabled]="
                      authService.isReadOnlyBrandView() || busyUserId() === user.userId
                    "
                    (click)="onApproveUser(user)"
                    class="rl-btn-tonal-ok"
                  >
                    <span class="material-symbols-outlined text-[16px]" aria-hidden="true">
                      check_circle
                    </span>
                    <span>Approve User</span>
                  </button>
                  <button
                    type="button"
                    [disabled]="
                      authService.isReadOnlyBrandView() || busyUserId() === user.userId
                    "
                    (click)="onRejectUser(user)"
                    class="rl-btn-tonal-danger"
                  >
                    <span class="material-symbols-outlined text-[16px]" aria-hidden="true">
                      cancel
                    </span>
                    <span>Reject</span>
                  </button>
                } @else if (user.membershipStatus === 'APPROVED') {
                  <button
                    type="button"
                    [disabled]="
                      authService.isReadOnlyBrandView() || busyUserId() === user.userId
                    "
                    (click)="onSaveApprovedAccess(user)"
                    class="rl-btn-primary px-4 py-2 text-label-sm"
                  >
                    <span class="material-symbols-outlined text-[16px]" aria-hidden="true">
                      save
                    </span>
                    <span>Save Access</span>
                  </button>
                  @if (!user.isBrandOwner) {
                    <button
                      type="button"
                      [disabled]="
                        authService.isReadOnlyBrandView() ||
                        busyUserId() === user.userId
                      "
                      (click)="onRejectUser(user)"
                      class="rl-btn-tonal-danger"
                    >
                      <span>Revoke Access</span>
                    </button>
                  }
                } @else {
                  <button
                    type="button"
                    [disabled]="
                      authService.isReadOnlyBrandView() || busyUserId() === user.userId
                    "
                    (click)="onApproveUser(user)"
                    class="rl-btn-tonal-ok"
                  >
                    <span>Re-Approve User</span>
                  </button>
                }
              </div>
            </div>

            <div class="mt-5 border-t border-border pt-4">
              <div class="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <p class="text-label-sm font-semibold uppercase tracking-wider text-muted">
                  Admin Delegation, Tracker Access & Stage Write Roles
                </p>

                <!-- Brand Admin Access Toggle (Locked for Original Brand Owner) -->
                <button
                  type="button"
                  data-testid="brand-admin-toggle"
                  [disabled]="!canToggleAdmin(user) || busyUserId() === user.userId"
                  (click)="onToggleBrandAdmin(user)"
                  [attr.aria-pressed]="getDraftBrandAdmin(user)"
                  [class]="
                    getDraftBrandAdmin(user)
                      ? 'inline-flex min-h-touch items-center gap-1.5 rounded-full border border-accent bg-accent px-3.5 py-1.5 text-label-sm font-semibold text-accent-contrast transition duration-state disabled:opacity-75'
                      : 'inline-flex min-h-touch items-center gap-1.5 rounded-full border border-border bg-elevated px-3.5 py-1.5 text-label-sm font-semibold text-secondary transition duration-state hover:border-border-strong hover:text-primary disabled:opacity-60'
                  "
                >
                  <span class="material-symbols-outlined text-[16px]" aria-hidden="true">
                    {{
                      user.isBrandOwner
                        ? 'lock'
                        : getDraftBrandAdmin(user)
                          ? 'verified_user'
                          : 'admin_panel_settings'
                    }}
                  </span>
                  <span>
                    {{
                      user.isBrandOwner
                        ? 'Brand Admin Access (Owner Locked)'
                        : getDraftBrandAdmin(user)
                          ? 'Brand Admin Access: Enabled'
                          : 'Grant Brand Admin Access'
                    }}
                  </span>
                </button>
              </div>

              <div class="flex flex-wrap gap-2">
                <!-- Locked Default GENERAL Role Badge -->
                <span
                  data-testid="locked-general-role"
                  aria-disabled="true"
                  title="Assigned automatically to every approved user for Read-Only Tracker visibility"
                  class="inline-flex min-h-touch items-center gap-1.5 rounded-full border border-status-info bg-status-info-bg px-3.5 py-1.5 text-label-sm font-semibold text-status-info-fg"
                >
                  <span class="material-symbols-outlined text-[16px]" aria-hidden="true">
                    lock
                  </span>
                  <span>GENERAL (Default — Read-Only Tracker)</span>
                </span>

                <!-- 7 Optional Stage Roles -->
                @for (role of stageRoles; track role) {
                  <button
                    type="button"
                    [disabled]="authService.isReadOnlyBrandView()"
                    (click)="toggleDraftStageRole(user.userId, role)"
                    [attr.aria-pressed]="hasDraftStageRole(user.userId, role)"
                    [class]="
                      hasDraftStageRole(user.userId, role)
                        ? 'inline-flex min-h-touch items-center gap-1.5 rounded-full border border-brand bg-brand px-3.5 py-1.5 text-label-sm font-semibold text-brand-contrast transition duration-state disabled:opacity-60'
                        : 'inline-flex min-h-touch items-center gap-1.5 rounded-full border border-border bg-elevated px-3.5 py-1.5 text-label-sm font-medium text-secondary transition duration-state hover:border-border-strong hover:text-primary disabled:opacity-60'
                    "
                  >
                    <span class="material-symbols-outlined text-[16px]" aria-hidden="true">
                      {{ hasDraftStageRole(user.userId, role) ? 'check' : 'add' }}
                    </span>
                    <span>{{ roleLabels[role] }}</span>
                  </button>
                }
              </div>
            </div>
          </article>
        } @empty {
          <div class="rl-card py-12 text-center text-body-md text-muted">
            {{
              loading()
                ? 'Loading Brand Users...'
                : 'No users found for this filter.'
            }}
          </div>
        }
      </div>

      <!-- Edit User Organization Profile Modal -->
      @if (editingProfileUser(); as target) {
        <div
          role="dialog"
          aria-modal="true"
          class="fixed inset-0 z-50 flex items-center justify-center bg-app/80 p-4 backdrop-blur-sm"
        >
          <form
            [formGroup]="profileForm"
            (ngSubmit)="onSaveProfile()"
            class="rl-card max-h-[90vh] w-full max-w-xl space-y-4 overflow-y-auto shadow-modal sm:p-7"
          >
            <div>
              <h2 class="font-display text-headline-md text-primary">
                Edit Profile — {{ target.fullName }}
              </h2>
              <p class="mt-0.5 font-mono text-mono-sm text-muted">
                {{ target.email }}
              </p>
            </div>

            <div class="grid gap-4 sm:grid-cols-2">
              <div>
                <label for="profName" class="rl-label">Full Name *</label>
                <input id="profName" type="text" formControlName="fullName" class="rl-input mt-1.5" />
              </div>
              <div>
                <label for="profPhone" class="rl-label">Unique Phone</label>
                <input id="profPhone" type="tel" formControlName="phone" class="rl-input mt-1.5 font-mono" />
              </div>
            </div>

            <div class="grid gap-4 sm:grid-cols-2">
              <div>
                <label for="profCode" class="rl-label">Employee Code</label>
                <input
                  id="profCode"
                  type="text"
                  formControlName="code"
                  placeholder="USR-0001"
                  class="rl-input mt-1.5 font-mono"
                />
              </div>

              <div>
                <label for="profRegion" class="rl-label">{{ regionAlias() }}</label>
                <select id="profRegion" formControlName="regionId" class="rl-input mt-1.5">
                  <option value="">-- Unassigned --</option>
                  @for (r of activeRegions(); track r.id) {
                    <option [value]="r.id">{{ r.metaValue }}</option>
                  }
                </select>
              </div>
            </div>

            <div class="grid gap-4 sm:grid-cols-3">
              <div>
                <label for="profDept" class="rl-label">Department</label>
                <input id="profDept" type="text" formControlName="department" class="rl-input mt-1.5" />
              </div>
              <div>
                <label for="profFunc" class="rl-label">Function</label>
                <input id="profFunc" type="text" formControlName="function" class="rl-input mt-1.5" />
              </div>
              <div>
                <label for="profDesig" class="rl-label">Designation</label>
                <input id="profDesig" type="text" formControlName="designation" class="rl-input mt-1.5" />
              </div>
            </div>

            <div class="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                (click)="editingProfileUser.set(null)"
                class="rl-btn-secondary"
              >
                Cancel
              </button>
              <button
                type="submit"
                [disabled]="savingProfile()"
                class="rl-btn-primary"
              >
                {{ savingProfile() ? 'Saving...' : 'Save Profile' }}
              </button>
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

  readonly stageRoles: readonly StageRoleKey[] = STAGE_ROLE_KEYS;
  readonly roleLabels = ROLE_DISPLAY_LABELS;
  readonly filterTabs: readonly QueueFilter[] = [
    'ALL',
    'PENDING',
    'APPROVED',
    'REJECTED',
  ];

  readonly activeFilter = signal<QueueFilter>('ALL');
  readonly searchQuery = signal<string>('');
  readonly users = signal<BrandBusinessUserRecord[]>([]);
  readonly groupSettings = signal<MetadataGroupSettingDto[]>([]);
  readonly activeRegions = signal<CustomMetadataRecord[]>([]);
  readonly draftStageRolesByUser = signal<Record<string, StageRoleKey[]>>({});
  readonly draftBrandAdminByUser = signal<Record<string, boolean>>({});
  readonly loading = signal<boolean>(false);
  readonly busyUserId = signal<string | null>(null);
  readonly errorMessage = signal<string | null>(null);
  readonly successMessage = signal<string | null>(null);

  readonly editingProfileUser = signal<BrandBusinessUserRecord | null>(null);
  readonly savingProfile = signal<boolean>(false);

  readonly profileForm = new FormGroup({
    fullName: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(2), Validators.maxLength(120)],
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
  readonly approvedCount = computed<number>(
    () => this.users().filter((u) => u.membershipStatus === 'APPROVED').length,
  );
  readonly brandAdminCount = computed<number>(
    () =>
      this.users().filter(
        (u) => u.membershipStatus === 'APPROVED' && u.isBrandAdmin,
      ).length,
  );
  readonly rejectedCount = computed<number>(
    () => this.users().filter((u) => u.membershipStatus === 'REJECTED').length,
  );

  readonly filteredUsers = computed<BrandBusinessUserRecord[]>(() => {
    const filter = this.activeFilter();
    const query = this.searchQuery().trim().toLowerCase();
    return this.users().filter((u) => {
      if (filter !== 'ALL' && u.membershipStatus !== filter) {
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
    void this.loadAll();
  }

  countForTab(tab: QueueFilter): number {
    if (tab === 'ALL') {
      return this.users().length;
    }
    return this.users().filter((u) => u.membershipStatus === tab).length;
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

    // For PENDING / REJECTED users, persist when "Approve User" is clicked.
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
      // Revert optimistic UI toggle on backend/RLS error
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
    if (this.authService.isSuperAdmin() && !this.authService.selectedBrandOverrideId()) {
      this.users.set([]);
      return;
    }
    await Promise.all([this.loadRegionsAndAliases(), this.loadUsers()]);
  }

  async loadRegionsAndAliases(): Promise<void> {
    try {
      const [groups, regions] = await Promise.all([
        firstValueFrom(this.masterDataApi.listGroupSettings()),
        firstValueFrom(this.masterDataApi.listMetadata('REGION', false)),
      ]);
      this.groupSettings.set(groups);
      this.activeRegions.set(regions);
    } catch {
      // Optional metadata enrichment
    }
  }

  async loadUsers(): Promise<void> {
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
    const roles = buildPersistedRolesWithLockedGeneral(
      this.getDraftStageRoles(user.userId),
    );
    const isBrandAdmin = this.getDraftBrandAdmin(user);

    this.busyUserId.set(user.userId);
    this.errorMessage.set(null);
    this.successMessage.set(null);

    try {
      const updated = await firstValueFrom(
        this.brandUsersApi.decideUser(user.userId, {
          status: 'APPROVED',
          roles,
          is_brand_admin: isBrandAdmin,
        }),
      );
      this.replaceUserRecord(updated);
      this.successMessage.set(`Approved ${updated.fullName}.`);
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
    if (user.isBrandOwner) {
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
      this.successMessage.set(`Updated ${updated.fullName} status to REJECTED.`);
    } catch (err) {
      this.errorMessage.set(
        this.extractApiMessage(err, 'Failed to revoke user access'),
      );
    } finally {
      this.busyUserId.set(null);
    }
  }

  async onSaveApprovedAccess(user: BrandBusinessUserRecord): Promise<void> {
    const roles = buildPersistedRolesWithLockedGeneral(
      this.getDraftStageRoles(user.userId),
    );
    const isBrandAdmin = this.getDraftBrandAdmin(user);

    this.busyUserId.set(user.userId);
    this.errorMessage.set(null);
    this.successMessage.set(null);

    try {
      const updated = await firstValueFrom(
        this.brandUsersApi.updateUser(user.userId, {
          roles,
          is_brand_admin: isBrandAdmin,
        }),
      );
      this.replaceUserRecord(updated);
      this.successMessage.set(`Saved roles & admin access for ${updated.fullName}.`);
    } catch (err) {
      // Revert local draft state back to server-persisted record on failure
      this.replaceUserRecord(user);
      this.errorMessage.set(this.extractApiMessage(err, 'Failed to update access'));
    } finally {
      this.busyUserId.set(null);
    }
  }

  openProfileModal(user: BrandBusinessUserRecord): void {
    this.editingProfileUser.set(user);
    this.profileForm.reset({
      fullName: user.fullName,
      phone: user.phone ?? '',
      code: user.code ?? '',
      regionId: user.regionId ?? '',
      department: user.department ?? '',
      function: user.function ?? '',
      designation: user.designation ?? '',
    });
  }

  async onSaveProfile(): Promise<void> {
    const target = this.editingProfileUser();
    if (!target) {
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
        }),
      );
      this.replaceUserRecord(updated);
      this.editingProfileUser.set(null);
      this.successMessage.set(`Updated profile for ${updated.fullName}.`);
    } catch (err) {
      this.errorMessage.set(this.extractApiMessage(err, 'Failed to update profile'));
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
