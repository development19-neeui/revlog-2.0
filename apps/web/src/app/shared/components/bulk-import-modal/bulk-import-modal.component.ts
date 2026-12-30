import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  inject,
  Input,
  Output,
  signal,
} from '@angular/core';
import type {
  BulkImportErrorDto,
  BulkImportResultDto,
} from '@revlog/shared-types';
import { firstValueFrom } from 'rxjs';
import {
  extractBulkImportErrors,
  MasterDataApiService,
  type BulkMasterModule,
} from '../../../core/services/master-data-api.service';

@Component({
  selector: 'app-bulk-import-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      role="dialog"
      aria-modal="true"
      class="fixed inset-0 z-50 flex items-center justify-center bg-app/80 p-4 backdrop-blur-sm"
    >
      <div class="rl-card flex max-h-[90vh] w-full max-w-4xl flex-col gap-4 shadow-modal sm:p-7">
        <div class="flex items-start justify-between gap-3">
          <div>
            <h2 class="font-display text-headline-md text-primary">
              {{ title }}
            </h2>
            <p class="mt-1 text-body-sm text-secondary">
              {{ subtitle }}
            </p>
            @if (hint) {
              <p class="mt-1.5 text-label-sm font-semibold text-accent">
                {{ hint }}
              </p>
            }
          </div>
          <button
            type="button"
            (click)="closed.emit()"
            class="rl-btn-secondary px-3.5 py-1 text-label-sm"
          >
            Close
          </button>
        </div>

        <div class="rl-subpanel flex flex-wrap items-center justify-between gap-3">
          <input
            type="file"
            accept=".xlsx,.xls,.csv"
            (change)="onFileSelected($event)"
            class="text-body-sm text-secondary file:mr-3 file:rounded-full file:border-0 file:bg-brand file:px-4 file:py-2 file:text-label-sm file:font-semibold file:text-brand-contrast hover:file:bg-brand-hover"
          />

          <button
            type="button"
            [disabled]="!selectedFile() || uploading()"
            (click)="onRunUpload()"
            class="rl-btn-primary px-5 text-label-sm"
          >
            <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
              cloud_upload
            </span>
            <span>
              {{ uploading() ? 'Validating & Saving...' : 'Upload & Apply Atomically' }}
            </span>
          </button>
        </div>

        @if (result(); as res) {
          <div
            role="status"
            class="flex items-center gap-2.5 rounded-lg border border-status-ok bg-status-ok-bg p-3.5 text-body-md font-semibold text-status-ok-fg"
          >
            <span class="material-symbols-outlined text-[20px]" aria-hidden="true">
              check_circle
            </span>
            <span>
              Atomic import succeeded: {{ res.insertedCount }} created,
              {{ res.updatedCount }} updated ({{ res.totalProcessed }} total).
            </span>
          </div>
        }

        @if (topErrorMessage()) {
          <div
            role="alert"
            class="flex items-start gap-2.5 rounded-lg border border-status-danger bg-status-danger-bg p-3.5 text-body-md font-semibold text-status-danger-fg"
          >
            <span class="material-symbols-outlined text-[20px]" aria-hidden="true">
              error
            </span>
            <div>
              <p>{{ topErrorMessage() }}</p>
              @if (rowErrors().length > 0) {
                <p class="mt-0.5 text-body-sm font-normal">
                  0 rows were committed. Fix all {{ rowErrors().length }} issue(s) below
                  in your spreadsheet and re-upload.
                </p>
              }
            </div>
          </div>
        }

        @if (rowErrors().length > 0) {
          <div
            data-testid="bulk-error-table"
            class="overflow-y-auto rounded-lg border border-border"
          >
            <table class="min-w-full divide-y divide-border text-left">
              <thead class="sticky top-0 bg-elevated">
                <tr>
                  <th class="rl-th">Row</th>
                  <th class="rl-th">Column</th>
                  <th class="rl-th">Submitted Value</th>
                  <th class="rl-th">Validation Error</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-border">
                @for (
                  err of rowErrors();
                  track err.rowNumber + '-' + err.column + '-' + err.message
                ) {
                  <tr class="bg-status-danger-bg/30">
                    <td class="rl-td font-mono text-mono-sm text-primary">
                      #{{ err.rowNumber }}
                    </td>
                    <td class="rl-td font-mono text-mono-sm font-semibold text-primary">
                      {{ err.column }}
                    </td>
                    <td class="rl-td font-mono text-mono-sm text-secondary">
                      {{ err.value || '(blank)' }}
                    </td>
                    <td class="rl-td text-body-sm font-semibold text-status-danger-fg">
                      {{ err.message }}
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </div>
    </div>
  `,
})
export class BulkImportModalComponent {
  private readonly masterDataApi = inject(MasterDataApiService);

  @Input({ required: true }) module!: BulkMasterModule;
  @Input({ required: true }) title!: string;
  @Input({ required: true }) subtitle!: string;
  @Input() hint = '';

  @Output() readonly closed = new EventEmitter<void>();
  @Output() readonly imported = new EventEmitter<BulkImportResultDto>();

  readonly selectedFile = signal<File | null>(null);
  readonly uploading = signal<boolean>(false);
  readonly result = signal<BulkImportResultDto | null>(null);
  readonly topErrorMessage = signal<string | null>(null);
  readonly rowErrors = signal<BulkImportErrorDto[]>([]);

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    this.selectedFile.set(file);
    this.result.set(null);
    this.topErrorMessage.set(null);
    this.rowErrors.set([]);
  }

  async onRunUpload(): Promise<void> {
    const file = this.selectedFile();
    if (!file) {
      return;
    }

    this.uploading.set(true);
    this.result.set(null);
    this.topErrorMessage.set(null);
    this.rowErrors.set([]);

    try {
      const res = await firstValueFrom(
        this.masterDataApi.bulkImport(this.module, file),
      );
      this.result.set(res);
      this.imported.emit(res);
    } catch (err) {
      const extracted = extractBulkImportErrors(err);
      this.rowErrors.set(extracted);
      this.topErrorMessage.set(
        this.extractTopMessage(
          err,
          'Bulk upload failed. Fix all errors and re-upload.',
        ),
      );
    } finally {
      this.uploading.set(false);
    }
  }

  private extractTopMessage(err: unknown, fallback: string): string {
    if (typeof err === 'object' && err !== null && 'error' in err) {
      const body = (err as { error?: unknown }).error;
      if (typeof body === 'object' && body !== null) {
        const directMsg = (body as { message?: string | string[] }).message;
        if (Array.isArray(directMsg)) {
          return directMsg.join(', ');
        }
        if (typeof directMsg === 'string') {
          return directMsg;
        }
        const nestedMsg = (
          body as { error?: { message?: string | string[] } }
        ).error?.message;
        if (Array.isArray(nestedMsg)) {
          return nestedMsg.join(', ');
        }
        if (typeof nestedMsg === 'string') {
          return nestedMsg;
        }
      }
    }
    return err instanceof Error ? err.message : fallback;
  }
}
