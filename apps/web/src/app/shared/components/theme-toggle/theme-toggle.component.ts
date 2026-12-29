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
      class="rl-btn-secondary px-3.5 text-label-sm font-semibold"
    >
      @if (themeService.isDark()) {
        <span class="material-symbols-outlined text-[18px] text-accent" aria-hidden="true">
          light_mode
        </span>
        <span class="hidden sm:inline">Light</span>
      } @else {
        <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
          dark_mode
        </span>
        <span class="hidden sm:inline">Dark</span>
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
