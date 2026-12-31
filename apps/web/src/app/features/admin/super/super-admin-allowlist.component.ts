import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import {
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import type { SuperAdminAllowlistEntry } from '@revlog/shared-types';
import { firstValueFrom } from 'rxjs';
import { SuperAdminApiService } from '../../../core/services/super-admin-api.service';
import { SkeletonComponent } from '../../../shared/components/skeleton/skeleton.component';

@Component({
  selector: 'app-super-admin-allowlist',
  standalone: true,
  imports: [ReactiveFormsModule, DatePipe, SkeletonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="space-y-6">
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 class="font-display text-headline-lg text-primary">
            Super Admin Email Allowlist
          </h1>
          <p class="mt-1 text-body-md text-secondary">
            Manage Google Workspace / Gmail accounts authorized to govern brand approvals.
            The last remaining Super Admin email is protected against deletion.
          </p>
        </div>

        <span class="rl-badge-info">
          <span class="material-symbols-outlined text-[16px]" aria-hidden="true">
            shield_lock
          </span>
          <span class="font-mono text-mono-sm">{{ entries().length }} Authorized</span>
        </span>
      </div>

      <form
        [formGroup]="addForm"
        (ngSubmit)="onAddEmail()"
        class="rl-card flex flex-wrap items-start gap-3"
      >
        <div class="min-w-64 flex-1">
          <label for="newSuperAdminEmail" class="sr-only">
            Google Email Address
          </label>
          <input
            id="newSuperAdminEmail"
            type="email"
            formControlName="email"
            placeholder="colleague@company.com"
            class="rl-input rounded-full px-4 font-mono"
          />
          @if (addForm.controls.email.touched && addForm.controls.email.invalid) {
            <p class="mt-1.5 pl-2 text-body-sm text-status-danger">
              Enter a valid Google email address.
            </p>
          }
        </div>

        <button
          type="submit"
          [disabled]="submitting()"
          class="rl-btn-primary"
        >
          <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
            person_add
          </span>
          <span>{{ submitting() ? 'Adding...' : 'Add Super Admin' }}</span>
        </button>
      </form>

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

      <div class="rl-table-wrap">
        @if (loading()) {
          <app-skeleton variant="table" [rows]="4" [columns]="3" />
        } @else {
          <table class="min-w-full divide-y divide-border">
          <thead class="bg-elevated">
            <tr>
              <th class="rl-th">Authorized Google Email</th>
              <th class="rl-th">Added At</th>
              <th class="rl-th text-right">Governance Action</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-border">
            @for (item of entries(); track item.id) {
              <tr class="transition-colors duration-state hover:bg-elevated/60">
                <td class="rl-td">
                  <div class="flex items-center gap-2.5">
                    <span
                      class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-elevated text-accent"
                    >
                      <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                        verified_user
                      </span>
                    </span>
                    <span class="font-mono text-mono-md text-primary">{{ item.email }}</span>
                  </div>
                </td>
                <td class="rl-td font-mono text-mono-sm text-muted">
                  {{ item.createdAt | date: 'medium' }}
                </td>
                <td class="rl-td text-right">
                  @if (entries().length <= 1) {
                    <span
                      class="rl-badge-neutral min-h-touch px-3.5"
                      title="Cannot remove the last remaining Super Admin email"
                    >
                      <span class="material-symbols-outlined text-[16px]" aria-hidden="true">
                        lock
                      </span>
                      <span>Last Admin Protected</span>
                    </span>
                  } @else {
                    <button
                      type="button"
                      [disabled]="deletingId() === item.id"
                      (click)="onRemoveEmail(item)"
                      class="rl-btn-tonal-danger"
                    >
                      <span class="material-symbols-outlined text-[16px]" aria-hidden="true">
                        person_remove
                      </span>
                      <span>
                        {{ deletingId() === item.id ? 'Removing...' : 'Remove' }}
                      </span>
                    </button>
                  }
                </td>
              </tr>
            } @empty {
              <tr>
                <td colspan="3" class="px-4 py-10 text-center text-body-md text-muted">
                  No entries found.
                </td>
              </tr>
            }
          </tbody>
        </table>
        }
      </div>
    </section>
  `,
})
export class SuperAdminAllowlistComponent implements OnInit {
  private readonly superAdminApi = inject(SuperAdminApiService);

  readonly entries = signal<SuperAdminAllowlistEntry[]>([]);
  readonly loading = signal<boolean>(false);
  readonly submitting = signal<boolean>(false);
  readonly deletingId = signal<string | null>(null);
  readonly errorMessage = signal<string | null>(null);

  readonly addForm = new FormGroup({
    email: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.email, Validators.maxLength(160)],
    }),
  });

  ngOnInit(): void {
    void this.loadAllowlist();
  }

  async loadAllowlist(): Promise<void> {
    this.loading.set(true);
    this.errorMessage.set(null);
    try {
      const rows = await firstValueFrom(this.superAdminApi.listAllowlist());
      this.entries.set(rows);
    } catch (err) {
      this.errorMessage.set(
        err instanceof Error ? err.message : 'Unable to load Super Admin allowlist',
      );
    } finally {
      this.loading.set(false);
    }
  }

  async onAddEmail(): Promise<void> {
    this.addForm.markAllAsTouched();
    if (this.addForm.invalid) {
      return;
    }

    this.submitting.set(true);
    this.errorMessage.set(null);
    const email = this.addForm.controls.email.getRawValue().trim().toLowerCase();

    try {
      const created = await firstValueFrom(
        this.superAdminApi.addAllowlistEmail(email),
      );
      this.entries.update((prev) => [...prev, created]);
      this.addForm.reset({ email: '' });
    } catch (err) {
      this.errorMessage.set(this.extractApiMessage(err, 'Failed to add email'));
    } finally {
      this.submitting.set(false);
    }
  }

  async onRemoveEmail(entry: SuperAdminAllowlistEntry): Promise<void> {
    if (this.entries().length <= 1) {
      return;
    }

    this.deletingId.set(entry.id);
    this.errorMessage.set(null);
    try {
      await firstValueFrom(this.superAdminApi.removeAllowlistEmail(entry.id));
      this.entries.update((prev) => prev.filter((item) => item.id !== entry.id));
    } catch (err) {
      this.errorMessage.set(this.extractApiMessage(err, 'Failed to remove email'));
    } finally {
      this.deletingId.set(null);
    }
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
