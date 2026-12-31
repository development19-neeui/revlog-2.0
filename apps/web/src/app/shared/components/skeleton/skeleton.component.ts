import {
  ChangeDetectionStrategy,
  Component,
  computed,
  Input,
  signal,
} from '@angular/core';

export type SkeletonVariant =
  | 'table'
  | 'select'
  | 'form'
  | 'text'
  | 'card'
  | 'sidebar';

@Component({
  selector: 'app-skeleton',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      role="status"
      aria-busy="true"
      [attr.aria-label]="ariaLabelSig()"
      [attr.data-testid]="'skeleton-' + variantSig()"
      class="w-full"
    >
      @switch (variantSig()) {
        @case ('table') {
          <div class="w-full overflow-hidden">
            <div
              class="grid gap-4 border-b border-border bg-elevated px-4 py-3.5"
              [style.grid-template-columns]="gridColumnsStyle()"
            >
              @for (col of columnIndices(); track col) {
                <div class="rl-skeleton-shimmer h-3.5 w-2/3 rounded-full"></div>
              }
            </div>
            <div class="divide-y divide-border bg-surface">
              @for (row of rowIndices(); track row) {
                <div
                  data-testid="skeleton-table-row"
                  class="grid items-center gap-4 px-4 py-4"
                  [style.grid-template-columns]="gridColumnsStyle()"
                >
                  @for (col of columnIndices(); track col) {
                    <div
                      class="rl-skeleton-shimmer h-4 rounded-md"
                      [class.w-16]="col === 0"
                      [class.w-4/5]="col === 1"
                      [class.w-3/5]="col > 1"
                    ></div>
                  }
                </div>
              }
            </div>
          </div>
        }

        @case ('select') {
          <div
            class="rl-skeleton-shimmer min-h-touch w-full rounded-lg border border-border"
          ></div>
        }

        @case ('form') {
          <div class="space-y-4">
            @for (field of fieldIndices(); track field) {
              <div data-testid="skeleton-form-field" class="space-y-1.5">
                <div class="rl-skeleton-shimmer h-3.5 w-28 rounded-full"></div>
                <div
                  class="rl-skeleton-shimmer min-h-touch w-full rounded-lg border border-border"
                ></div>
              </div>
            }
          </div>
        }

        @case ('sidebar') {
          <div class="space-y-4 p-3">
            @for (group of [0, 1, 2]; track group) {
              <div class="space-y-1.5">
                <div class="rl-skeleton-shimmer h-3 w-24 rounded-full"></div>
                @for (item of [0, 1]; track item) {
                  <div
                    class="rl-skeleton-shimmer min-h-touch w-full rounded-lg"
                  ></div>
                }
              </div>
            }
          </div>
        }

        @case ('card') {
          <div class="rl-card space-y-3">
            <div class="rl-skeleton-shimmer h-5 w-1/3 rounded-md"></div>
            <div class="rl-skeleton-shimmer h-4 w-2/3 rounded-md"></div>
            <div class="rl-skeleton-shimmer h-10 w-full rounded-lg"></div>
          </div>
        }

        @default {
          <div class="rl-skeleton-shimmer h-4 w-32 rounded-full"></div>
        }
      }
    </div>
  `,
})
export class SkeletonComponent {
  readonly variantSig = signal<SkeletonVariant>('text');
  readonly rowsSig = signal<number>(5);
  readonly columnsSig = signal<number>(5);
  readonly fieldsSig = signal<number>(4);
  readonly ariaLabelSig = signal<string>('Content loading');

  @Input()
  set variant(value: SkeletonVariant) {
    this.variantSig.set(value);
  }
  get variant(): SkeletonVariant {
    return this.variantSig();
  }

  @Input()
  set rows(value: number) {
    this.rowsSig.set(value);
  }
  get rows(): number {
    return this.rowsSig();
  }

  @Input()
  set columns(value: number) {
    this.columnsSig.set(value);
  }
  get columns(): number {
    return this.columnsSig();
  }

  @Input()
  set fields(value: number) {
    this.fieldsSig.set(value);
  }
  get fields(): number {
    return this.fieldsSig();
  }

  @Input()
  set ariaLabel(value: string) {
    this.ariaLabelSig.set(value);
  }
  get ariaLabel(): string {
    return this.ariaLabelSig();
  }

  readonly rowIndices = computed<number[]>(() =>
    Array.from({ length: Math.max(1, this.rowsSig()) }, (_, idx) => idx),
  );

  readonly columnIndices = computed<number[]>(() =>
    Array.from({ length: Math.max(1, this.columnsSig()) }, (_, idx) => idx),
  );

  readonly fieldIndices = computed<number[]>(() =>
    Array.from({ length: Math.max(1, this.fieldsSig()) }, (_, idx) => idx),
  );

  readonly gridColumnsStyle = computed<string>(
    () => `repeat(${Math.max(1, this.columnsSig())}, minmax(0, 1fr))`,
  );
}
