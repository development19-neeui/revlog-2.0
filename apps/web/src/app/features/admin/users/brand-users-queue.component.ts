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
import { FormsModule } from '@angular/forms';
import {
  ROLE_DISPLAY_LABELS,
  STAGE_ROLE_KEYS,
  type BrandBusinessUserRecord,
  type MembershipStatus,
  type RoleKey,
  type StageRoleKey,
} from '@revlog/shared-types';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { BrandUsersApiService } from '../../../core/services/brand-users-api.service';
import {
  resolveMembershipStatusBadgeClass,
  resolveMembershipStatusDotClass,
} from '../../../shared/ui/stitch-ui';

type QueueFilter = 'ALL' | MembershipStatus;

export function buildPersistedRolesWithLockedGeneral(
  stageRoles: readonly StageRoleKey[],
): RoleKey[] {
  const uniqueStages = Array.from(new Set(stageRoles));
  return ['GENERAL', ...uniqueStages];
}

@Component({
  selector: 'app-brand-users-queue',
  standalone: true,
  imports: [DatePipe, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="space-y-6">
      <div class="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 class="font-display text-headline-lg text-primary">
            Business Users & Multi-Role Queue
          </h1>
          <p class="mt-1 text-body-md text-secondary">
            Every approved Business User receives locked
            <span class="font-mono">GENERAL</span> (Read-Only Tracker) access by default,
            plus any combination of the 7 stage write roles below.
          </p>
        </div>

        <button
          type="button"
          [disabled]="loading()"
          (click)="loadUsers()"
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
              Approved Users
            </span>
            <span class="material-symbols-outlined text-[20px] text-status-ok" aria-hidden="true">
              how_to_reg
            </span>
          </div>
          <p class="mt-3 font-display text-headline-lg tabular-nums text-primary">
            {{ approvedCount() }}
          </p>
          <span class="mt-1 text-body-sm text-secondary">Active Tracker operators</span>
        </button>

        <div class="rl-card flex flex-col items-start justify-between">
          <div class="flex w-full items-center justify-between">
            <span class="text-label-sm font-semibold uppercase tracking-wider text-muted">
              Stage-Role Operators
            </span>
            <span class="material-symbols-outlined text-[20px] text-accent" aria-hidden="true">
              workspace_premium
            </span>
          </div>
          <p class="mt-3 font-display text-headline-lg tabular-nums text-primary">
            {{ stageRoleOperatorCount() }}
          </p>
          <span class="mt-1 text-body-sm text-secondary">1+ stage write roles assigned</span>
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
            aria-label="Search business users"
            [ngModel]="searchQuery()"
            (ngModelChange)="searchQuery.set($event)"
            placeholder="Search name, email, or phone..."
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
                  <div class="flex flex-wrap items-center gap-2.5">
                    <h2 class="font-display text-title-md text-primary">
                      {{ user.fullName }}
                    </h2>
                    <span [class]="membershipBadgeClass(user.membershipStatus)">
                      <span [class]="membershipDotClass(user.membershipStatus)"></span>
                      <span>{{ user.membershipStatus }}</span>
                    </span>
                  </div>
                  <p class="mt-1 font-mono text-mono-md text-secondary">
                    {{ user.email }}
                    @if (user.phone) {
                      <span> • {{ user.phone }}</span>
                    }
                  </p>
                  <p class="mt-0.5 font-mono text-mono-sm text-muted">
                    Requested {{ user.joinedAt | date: 'medium' }}
                  </p>
                </div>
              </div>

              <div class="flex flex-wrap items-center gap-2">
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
                    (click)="onSaveApprovedRoles(user)"
                    class="rl-btn-primary px-4 py-2 text-label-sm"
                  >
                    <span class="material-symbols-outlined text-[16px]" aria-hidden="true">
                      save
                    </span>
                    <span>Save Roles</span>
                  </button>
                  <button
                    type="button"
                    [disabled]="
                      authService.isReadOnlyBrandView() || busyUserId() === user.userId
                    "
                    (click)="onRejectUser(user)"
                    class="rl-btn-tonal-danger"
                  >
                    <span>Revoke Access</span>
                  </button>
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
                  Tracker Access & Stage Write Roles
                </p>
                <span class="font-mono text-mono-sm text-muted">
                  GENERAL + {{ getDraftStageRoles(user.userId).length }} stage role(s)
                </span>
              </div>

              <div class="flex flex-wrap gap-2">
                <!-- Locked Default GENERAL Role Badge -->
                <span
                  data-testid="locked-general-role"
                  aria-disabled="true"
                  title="Assigned automatically to every approved Business User for Read-Only Tracker visibility"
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
                ? 'Loading Business Users...'
                : 'No Business Users found for this filter.'
            }}
          </div>
        }
      </div>
    </section>
  `,
})
export class BrandUsersQueueComponent implements OnInit {
  readonly authService = inject(AuthService);
  private readonly brandUsersApi = inject(BrandUsersApiService);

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
  readonly draftStageRolesByUser = signal<Record<string, StageRoleKey[]>>({});
  readonly loading = signal<boolean>(false);
  readonly busyUserId = signal<string | null>(null);
  readonly errorMessage = signal<string | null>(null);
  readonly successMessage = signal<string | null>(null);

  readonly pendingCount = computed<number>(
    () => this.users().filter((u) => u.membershipStatus === 'PENDING').length,
  );
  readonly approvedCount = computed<number>(
    () => this.users().filter((u) => u.membershipStatus === 'APPROVED').length,
  );
  readonly stageRoleOperatorCount = computed<number>(
    () =>
      this.users().filter(
        (u) =>
          u.membershipStatus === 'APPROVED' &&
          u.roles.some((r) => r !== 'GENERAL'),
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
        (u.phone ?? '').toLowerCase().includes(query)
      );
    });
  });

  constructor() {
    effect(() => {
      const overrideId = this.authService.selectedBrandOverrideId();
      if (this.authService.isSuperAdmin() && overrideId) {
        void this.loadUsers();
      }
    });
  }

  ngOnInit(): void {
    void this.loadUsers();
  }

  countForTab(tab: QueueFilter): number {
    if (tab === 'ALL') {
      return this.users().length;
    }
    return this.users().filter((u) => u.membershipStatus === tab).length;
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
      for (const u of list) {
        drafts[u.userId] = u.roles.filter(
          (r): r is StageRoleKey => r !== 'GENERAL',
        );
      }
      this.draftStageRolesByUser.set(drafts);
    } catch (err) {
      this.errorMessage.set(
        this.extractApiMessage(err, 'Failed to load brand Business Users'),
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

    this.busyUserId.set(user.userId);
    this.errorMessage.set(null);
    this.successMessage.set(null);

    try {
      const updated = await firstValueFrom(
        this.brandUsersApi.decideUser(user.userId, {
          status: 'APPROVED',
          roles,
        }),
      );
      this.replaceUserRecord(updated);
      this.successMessage.set(
        `Approved ${updated.fullName} with ${updated.roles.join(', ')}.`,
      );
    } catch (err) {
      this.errorMessage.set(
        this.extractApiMessage(err, 'Failed to approve Business User'),
      );
    } finally {
      this.busyUserId.set(null);
    }
  }

  async onRejectUser(user: BrandBusinessUserRecord): Promise<void> {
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
        this.extractApiMessage(err, 'Failed to reject Business User'),
      );
    } finally {
      this.busyUserId.set(null);
    }
  }

  async onSaveApprovedRoles(user: BrandBusinessUserRecord): Promise<void> {
    const roles = buildPersistedRolesWithLockedGeneral(
      this.getDraftStageRoles(user.userId),
    );

    this.busyUserId.set(user.userId);
    this.errorMessage.set(null);
    this.successMessage.set(null);

    try {
      const updated = await firstValueFrom(
        this.brandUsersApi.updateRoles(user.userId, roles),
      );
      this.replaceUserRecord(updated);
      this.successMessage.set(`Updated roles for ${updated.fullName}.`);
    } catch (err) {
      this.errorMessage.set(this.extractApiMessage(err, 'Failed to update roles'));
    } finally {
      this.busyUserId.set(null);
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
