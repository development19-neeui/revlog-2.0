import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ThemeService } from '../../../core/services/theme.service';

@Component({
  selector: 'app-theme-toggle',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      type="button"
      (click)="onToggle()"
      [attr.aria-label]="
        themeService.isDark() ? 'Switch to light theme' : 'Switch to dark theme'
      "
      class="inline-flex min-h-touch items-center gap-2 rounded-md border border-border bg-elevated px-3.5 py-2 text-sm font-medium text-primary transition hover:border-brand"
    >
      @if (themeService.isDark()) {
        <span aria-hidden="true">☀</span>
        <span>Light</span>
      } @else {
        <span aria-hidden="true">☾</span>
        <span>Dark</span>
      }
    </button>
  `,
})
export class ThemeToggleComponent {
  readonly themeService = inject(ThemeService);

  onToggle(): void {
    this.themeService.toggleTheme();
  }
}
