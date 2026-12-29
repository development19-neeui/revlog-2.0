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
  ROLE_DISPLAY_LABELS,
  ROLE_KEYS,
  type BrandBusinessUserRecord,
  type MembershipStatus,
  type RoleKey,
} from '@revlog/shared-types';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { BrandUsersApiService } from '../../../core/services/brand-users-api.service';

type QueueFilter = 'ALL' | MembershipStatus;

@Component({
  selector: 'app-brand-users-queue',
  standalone: true,
  imports: [DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="space-y-6">
      <div class="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 class="text-2xl font-bold text-primary">
            Business Users & Multi-Role Queue
          </h1>
          <p class="mt-1 text-sm text-secondary">
            Approve or reject Business User onboarding requests and assign one or multiple
            operational roles simultaneously.
          </p>
        </div>

        <button
          type="button"
          [disabled]="loading()"
          (click)="loadUsers()"
          class="inline-flex min-h-touch items-center rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-primary transition hover:bg-elevated"
        >
          {{ loading() ? 'Refreshing...' : 'Refresh Queue' }}
        </button>
      </div>

      <div class="flex flex-wrap gap-2">
        @for (tab of filterTabs; track tab) {
          <button
            type="button"
            (click)="activeFilter.set(tab)"
            [class]="
              activeFilter() === tab
                ? 'inline-flex min-h-touch items-center rounded-md bg-brand px-4 py-2 text-xs font-semibold text-brand-contrast'
                : 'inline-flex min-h-touch items-center rounded-md border border-border bg-surface px-4 py-2 text-xs font-semibold text-secondary hover:bg-elevated hover:text-primary'
            "
          >
            {{ tab }}
          </button>
        }
      </div>

      @if (errorMessage()) {
        <div
          role="alert"
          class="rounded-md border border-status-danger bg-status-danger-bg p-3.5 text-sm text-status-danger"
        >
          {{ errorMessage() }}
        </div>
      }

      @if (successMessage()) {
        <div
          role="status"
          class="rounded-md border border-status-ok bg-status-ok-bg p-3.5 text-sm text-status-ok"
        >
          {{ successMessage() }}
        </div>
      }

      <div class="space-y-4">
        @for (user of filteredUsers(); track user.userId) {
          <article class="rounded-lg border border-border bg-surface p-5">
            <div class="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div class="flex flex-wrap items-center gap-2.5">
                  <h2 class="text-base font-bold text-primary">{{ user.fullName }}</h2>
                  <span [class]="membershipBadgeClass(user.membershipStatus)">
                    {{ user.membershipStatus }}
                  </span>
                </div>
                <p class="mt-1 text-sm text-secondary">
                  {{ user.email }}
                  @if (user.phone) {
                    <span> • {{ user.phone }}</span>
                  }
                </p>
                <p class="mt-0.5 text-xs text-muted">
                  Requested {{ user.joinedAt | date: 'medium' }}
                </p>
              </div>

              <div class="flex flex-wrap items-center gap-2">
                @if (user.membershipStatus === 'PENDING') {
                  <button
                    type="button"
                    [disabled]="
                      authService.isReadOnlyBrandView() ||
                      busyUserId() === user.userId ||
                      getDraftRoles(user.userId).length === 0
                    "
                    (click)="onApproveUser(user)"
                    class="inline-flex min-h-touch items-center rounded-md bg-status-ok-bg px-4 py-2 text-xs font-semibold text-status-ok transition hover:opacity-90 disabled:opacity-50"
                  >
                    Approve & Assign Roles
                  </button>
                  <button
                    type="button"
                    [disabled]="
                      authService.isReadOnlyBrandView() || busyUserId() === user.userId
                    "
                    (click)="onRejectUser(user)"
                    class="inline-flex min-h-touch items-center rounded-md bg-status-danger-bg px-4 py-2 text-xs font-semibold text-status-danger transition hover:opacity-90 disabled:opacity-50"
                  >
                    Reject
                  </button>
                } @else if (user.membershipStatus === 'APPROVED') {
                  <button
                    type="button"
                    [disabled]="
                      authService.isReadOnlyBrandView() ||
                      busyUserId() === user.userId ||
                      getDraftRoles(user.userId).length === 0
                    "
                    (click)="onSaveApprovedRoles(user)"
                    class="inline-flex min-h-touch items-center rounded-md bg-brand px-4 py-2 text-xs font-semibold text-brand-contrast transition hover:bg-brand-hover disabled:opacity-50"
                  >
                    Save Updated Roles
                  </button>
                  <button
                    type="button"
                    [disabled]="
                      authService.isReadOnlyBrandView() || busyUserId() === user.userId
                    "
                    (click)="onRejectUser(user)"
                    class="inline-flex min-h-touch items-center rounded-md border border-border bg-elevated px-3.5 py-2 text-xs font-semibold text-status-danger transition hover:opacity-90 disabled:opacity-50"
                  >
                    Revoke Access
                  </button>
                } @else {
                  <button
                    type="button"
                    [disabled]="
                      authService.isReadOnlyBrandView() ||
                      busyUserId() === user.userId ||
                      getDraftRoles(user.userId).length === 0
                    "
                    (click)="onApproveUser(user)"
                    class="inline-flex min-h-touch items-center rounded-md bg-status-ok-bg px-4 py-2 text-xs font-semibold text-status-ok transition hover:opacity-90 disabled:opacity-50"
                  >
                    Re-Approve with Selected Roles
                  </button>
                }
              </div>
            </div>

            <div class="mt-4 border-t border-border pt-4">
              <p class="mb-2.5 text-xs font-semibold uppercase tracking-wide text-muted">
                Operational Roles (Select 1 or more)
              </p>
              <div class="flex flex-wrap gap-2">
                @for (role of allRoles; track role) {
                  <button
                    type="button"
                    [disabled]="authService.isReadOnlyBrandView()"
                    (click)="toggleDraftRole(user.userId, role)"
                    [attr.aria-pressed]="hasDraftRole(user.userId, role)"
                    [class]="
                      hasDraftRole(user.userId, role)
                        ? 'inline-flex min-h-touch items-center gap-1.5 rounded-md border border-brand bg-brand px-3 py-1.5 text-xs font-semibold text-brand-contrast disabled:opacity-60'
                        : 'inline-flex min-h-touch items-center gap-1.5 rounded-md border border-border bg-elevated px-3 py-1.5 text-xs font-medium text-secondary hover:text-primary disabled:opacity-60'
                    "
                  >
                    <span>{{ hasDraftRole(user.userId, role) ? '✓' : '+' }}</span>
                    <span>{{ roleLabels[role] }}</span>
                  </button>
                }
              </div>
            </div>
          </article>
        } @empty {
          <div class="rounded-lg border border-border bg-surface p-10 text-center text-sm text-muted">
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

  readonly allRoles: readonly RoleKey[] = ROLE_KEYS;
  readonly roleLabels = ROLE_DISPLAY_LABELS;
  readonly filterTabs: readonly QueueFilter[] = [
    'ALL',
    'PENDING',
    'APPROVED',
    'REJECTED',
  ];

  readonly activeFilter = signal<QueueFilter>('ALL');
  readonly users = signal<BrandBusinessUserRecord[]>([]);
  readonly draftRolesByUser = signal<Record<string, RoleKey[]>>({});
  readonly loading = signal<boolean>(false);
  readonly busyUserId = signal<string | null>(null);
  readonly errorMessage = signal<string | null>(null);
  readonly successMessage = signal<string | null>(null);

  readonly filteredUsers = computed<BrandBusinessUserRecord[]>(() => {
    const filter = this.activeFilter();
    const list = this.users();
    if (filter === 'ALL') {
      return list;
    }
    return list.filter((u) => u.membershipStatus === filter);
  });

  constructor() {
    // Reload automatically if Super Admin switches to another Brand in the header dropdown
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

      const drafts: Record<string, RoleKey[]> = {};
      for (const u of list) {
        drafts[u.userId] = [...u.roles];
      }
      this.draftRolesByUser.set(drafts);
    } catch (err) {
      this.errorMessage.set(
        this.extractApiMessage(err, 'Failed to load brand Business Users'),
      );
    } finally {
      this.loading.set(false);
    }
  }

  getDraftRoles(userId: string): RoleKey[] {
    return this.draftRolesByUser()[userId] ?? [];
  }

  hasDraftRole(userId: string, role: RoleKey): boolean {
    return this.getDraftRoles(userId).includes(role);
  }

  toggleDraftRole(userId: string, role: RoleKey): void {
    if (this.authService.isReadOnlyBrandView()) {
      return;
    }
    this.successMessage.set(null);
    this.draftRolesByUser.update((prev) => {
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
    const selectedRoles = this.getDraftRoles(user.userId);
    if (selectedRoles.length === 0) {
      this.errorMessage.set('Select at least one operational role before approving.');
      return;
    }

    this.busyUserId.set(user.userId);
    this.errorMessage.set(null);
    this.successMessage.set(null);

    try {
      const updated = await firstValueFrom(
        this.brandUsersApi.decideUser(user.userId, {
          status: 'APPROVED',
          roles: selectedRoles,
        }),
      );
      this.replaceUserRecord(updated);
      this.successMessage.set(`Approved ${updated.fullName} with ${updated.roles.length} role(s).`);
    } catch (err) {
      this.errorMessage.set(this.extractApiMessage(err, 'Failed to approve Business User'));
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
      this.errorMessage.set(this.extractApiMessage(err, 'Failed to reject Business User'));
    } finally {
      this.busyUserId.set(null);
    }
  }

  async onSaveApprovedRoles(user: BrandBusinessUserRecord): Promise<void> {
    const selectedRoles = this.getDraftRoles(user.userId);
    if (selectedRoles.length === 0) {
      this.errorMessage.set('Approved Business Users must keep at least one role.');
      return;
    }

    this.busyUserId.set(user.userId);
    this.errorMessage.set(null);
    this.successMessage.set(null);

    try {
      const updated = await firstValueFrom(
        this.brandUsersApi.updateRoles(user.userId, selectedRoles),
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
    switch (status) {
      case 'APPROVED':
        return 'inline-flex rounded-md bg-status-ok-bg px-2.5 py-0.5 text-xs font-semibold text-status-ok';
      case 'PENDING':
        return 'inline-flex rounded-md bg-status-warn-bg px-2.5 py-0.5 text-xs font-semibold text-status-warn';
      case 'REJECTED':
        return 'inline-flex rounded-md bg-status-danger-bg px-2.5 py-0.5 text-xs font-semibold text-status-danger';
    }
  }

  private replaceUserRecord(updated: BrandBusinessUserRecord): void {
    this.users.update((list) =>
      list.map((u) => (u.userId === updated.userId ? updated : u)),
    );
    this.draftRolesByUser.update((prev) => ({
      ...prev,
      [updated.userId]: [...updated.roles],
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
