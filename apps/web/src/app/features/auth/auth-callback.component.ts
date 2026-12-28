import { ChangeDetectionStrategy, Component, inject, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';

@Component({
  selector: 'app-auth-callback',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="flex min-h-screen items-center justify-center bg-app px-4 text-primary">
      <div class="rounded-lg border border-border bg-surface p-8 text-center">
        <p class="text-base font-semibold text-primary">Completing Google Sign-In...</p>
        <p class="mt-2 text-sm text-secondary">
          Verifying your RevLog workspace permissions and brand context.
        </p>
      </div>
    </div>
  `,
})
export class AuthCallbackComponent implements OnInit {
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);

  ngOnInit(): void {
    void this.completeLogin();
  }

  private async completeLogin(): Promise<void> {
    await this.authService.initialize();
    await this.authService.refreshProfile();

    if (!this.authService.isAuthenticated()) {
      await this.router.navigateByUrl('/login');
      return;
    }

    await this.router.navigateByUrl(this.authService.resolveDefaultLandingRoute());
  }
}
