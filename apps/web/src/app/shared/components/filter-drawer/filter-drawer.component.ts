import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  HostListener,
  Input,
  Output,
} from '@angular/core';

@Component({
  selector: 'app-filter-drawer',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (open) {
      <div
        role="dialog"
        aria-modal="true"
        [attr.aria-label]="title"
        data-testid="filter-drawer"
        class="fixed inset-0 z-50 flex justify-end bg-app/75 backdrop-blur-sm transition-opacity duration-200"
        (click)="onBackdropClick($event)"
      >
        <div
          class="flex h-full w-full max-w-md flex-col border-l border-border bg-surface shadow-modal"
          (click)="$event.stopPropagation()"
        >
          <!-- Drawer Header -->
          <div class="flex items-start justify-between gap-3 border-b border-border px-6 py-5">
            <div>
              <div class="flex items-center gap-2">
                <span
                  class="material-symbols-outlined text-[20px] text-accent"
                  aria-hidden="true"
                >
                  tune
                </span>
                <h2 class="font-display text-headline-sm text-primary">
                  {{ title }}
                </h2>
                @if (activeCount > 0) {
                  <span
                    data-testid="filter-drawer-active-count"
                    class="rl-badge-info font-mono text-mono-sm"
                  >
                    {{ activeCount }} active
                  </span>
                }
              </div>
              @if (subtitle) {
                <p class="mt-1 text-body-sm text-secondary">{{ subtitle }}</p>
              }
            </div>

            <button
              type="button"
              data-testid="filter-drawer-close"
              aria-label="Close filter drawer"
              (click)="closed.emit()"
              class="inline-flex min-h-touch min-w-touch items-center justify-center rounded-full border border-border bg-elevated text-secondary transition hover:border-border-strong hover:text-primary"
            >
              <span class="material-symbols-outlined text-[20px]" aria-hidden="true">
                close
              </span>
            </button>
          </div>

          <!-- Projected Filter Fields -->
          <div class="flex-1 space-y-4 overflow-y-auto px-6 py-5">
            <ng-content />
          </div>

          <!-- Sticky Action Footer -->
          <div class="flex items-center justify-between gap-3 border-t border-border bg-surface px-6 py-4">
            <button
              type="button"
              data-testid="filter-drawer-clear"
              (click)="cleared.emit()"
              class="rl-btn-secondary flex-1 text-label-sm"
            >
              {{ clearLabel }}
            </button>
            <button
              type="button"
              data-testid="filter-drawer-apply"
              (click)="applied.emit()"
              class="rl-btn-primary flex-1 text-label-sm"
            >
              {{ applyLabel }}
            </button>
          </div>
        </div>
      </div>
    }
  `,
})
export class FilterDrawerComponent {
  @Input() open = false;
  @Input() title = 'Filters';
  @Input() subtitle = '';
  @Input() activeCount = 0;
  @Input() applyLabel = 'Apply Filters';
  @Input() clearLabel = 'Clear Filters';

  @Output() readonly closed = new EventEmitter<void>();
  @Output() readonly applied = new EventEmitter<void>();
  @Output() readonly cleared = new EventEmitter<void>();

  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    if (this.open) {
      this.closed.emit();
    }
  }

  onBackdropClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) {
      this.closed.emit();
    }
  }
}
