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

@Component({
  selector: 'app-super-admin-allowlist',
  standalone: true,
  imports: [ReactiveFormsModule, DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="space-y-6">
      <div>
        <h1 class="text-2xl font-bold text-primary">Super Admin Email Allowlist</h1>
        <p class="mt-1 text-sm text-secondary">
          Manage Google accounts authorized to govern brand approvals. The last remaining
          Super Admin email cannot be removed to prevent lockout.
        </p>
      </div>

      <form
        [formGroup]="addForm"
        (ngSubmit)="onAddEmail()"
        class="flex flex-wrap items-start gap-3 rounded-lg border border-border bg-surface p-5"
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
            class="w-full rounded-md border border-border bg-app px-3.5 py-2.5 text-sm text-primary focus:border-brand focus:outline-none"
          />
          @if (addForm.controls.email.touched && addForm.controls.email.invalid) {
            <p class="mt-1 text-xs text-status-danger">
              Enter a valid Google email address.
            </p>
          }
        </div>

        <button
          type="submit"
          [disabled]="submitting()"
          class="inline-flex min-h-touch items-center rounded-md bg-brand px-5 py-2.5 text-sm font-semibold text-brand-contrast transition hover:bg-brand-hover disabled:opacity-60"
        >
          {{ submitting() ? 'Adding...' : 'Add Super Admin' }}
        </button>
      </form>

      @if (errorMessage()) {
        <div
          role="alert"
          class="rounded-md border border-status-danger bg-status-danger-bg p-3.5 text-sm text-status-danger"
        >
          {{ errorMessage() }}
        </div>
      }

      <div class="overflow-x-auto rounded-lg border border-border bg-surface">
        <table class="min-w-full divide-y divide-border text-left text-sm">
          <thead class="bg-elevated text-xs font-semibold uppercase tracking-wide text-muted">
            <tr>
              <th class="px-4 py-3.5">Email Address</th>
              <th class="px-4 py-3.5">Added At</th>
              <th class="px-4 py-3.5 text-right">Action</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-border">
            @for (item of entries(); track item.id) {
              <tr>
                <td class="px-4 py-3.5 font-medium text-primary">{{ item.email }}</td>
                <td class="px-4 py-3.5 text-xs text-muted">
                  {{ item.createdAt | date: 'medium' }}
                </td>
                <td class="px-4 py-3.5 text-right">
                  @if (entries().length <= 1) {
                    <span
                      class="inline-flex min-h-touch items-center rounded-md bg-elevated px-3 py-1.5 text-xs font-medium text-muted"
                      title="Cannot remove the last remaining Super Admin email"
                    >
                      Last Admin Protected
                    </span>
                  } @else {
                    <button
                      type="button"
                      [disabled]="deletingId() === item.id"
                      (click)="onRemoveEmail(item)"
                      class="inline-flex min-h-touch items-center rounded-md bg-status-danger-bg px-3.5 py-1.5 text-xs font-semibold text-status-danger transition hover:opacity-90 disabled:opacity-60"
                    >
                      {{ deletingId() === item.id ? 'Removing...' : 'Remove' }}
                    </button>
                  }
                </td>
              </tr>
            } @empty {
              <tr>
                <td colspan="3" class="px-4 py-8 text-center text-sm text-muted">
                  {{ loading() ? 'Loading allowlist...' : 'No entries found.' }}
                </td>
              </tr>
            }
          </tbody>
        </table>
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
