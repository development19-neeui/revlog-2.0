import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { ThemeService } from './core/services/theme.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<router-outlet />`,
})
export class AppComponent {
  // Eagerly instantiate ThemeService so saved/OS data-theme applies on boot
  private readonly themeService = inject(ThemeService);

  constructor() {
    this.themeService.initializeTheme();
  }
}
