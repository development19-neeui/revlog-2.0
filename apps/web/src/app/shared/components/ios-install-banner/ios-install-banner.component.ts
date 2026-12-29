import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';

export const IOS_INSTALL_DISMISSED_KEY = 'revlog-ios-a2hs-dismissed';

export interface NavigatorWithStandalone {
  userAgent?: string;
  platform?: string;
  maxTouchPoints?: number;
  standalone?: boolean;
}

export function detectIosSafariInstallPromptEligible(
  nav: NavigatorWithStandalone,
  isDisplayStandalone: boolean,
): boolean {
  if (isDisplayStandalone || Boolean(nav.standalone)) {
    return false;
  }

  const ua = nav.userAgent ?? '';
  const platform = nav.platform ?? '';
  const maxTouchPoints = nav.maxTouchPoints ?? 0;

  const isIosDevice =
    /iPad|iPhone|iPod/i.test(ua) ||
    (platform === 'MacIntel' && maxTouchPoints > 1) ||
    (/Macintosh/i.test(ua) && maxTouchPoints > 1);

  if (!isIosDevice) {
    return false;
  }

  const isSafariEngine =
    /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);

  return isSafariEngine;
}

/**
 * LP-12 Fix:
 * iPadOS / iOS Safari does not fire `beforeinstallprompt`.
 * Displays a lightweight dismissible banner guiding warehouse/field iPad users
 * to install RevLog Tracker directly onto their Home Screen (`start_url: "/tracker"`).
 */
@Component({
  selector: 'app-ios-install-banner',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (shouldShow()) {
      <aside
        role="region"
        aria-label="Install RevLog Tracker PWA"
        class="border-b border-border bg-status-info-bg px-4 py-2.5 text-status-info-fg"
      >
        <div class="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-2.5 text-body-md">
            <span class="material-symbols-outlined text-[20px] text-status-info" aria-hidden="true">
              install_mobile
            </span>
            <div>
              <strong class="font-semibold">Install RevLog on iPad:</strong>
              <span class="ml-1.5">
                Tap Safari's <strong>Share</strong> icon and choose
                <strong>Add to Home Screen</strong> for full-screen standalone Tracker mode.
              </span>
            </div>
          </div>
          <button
            type="button"
            (click)="dismiss()"
            class="rl-btn-secondary px-4 py-1.5 text-label-sm font-semibold"
          >
            Dismiss
          </button>
        </div>
      </aside>
    }
  `,
})
export class IosInstallBannerComponent {
  private readonly dismissedSignal = signal<boolean>(this.readDismissedFlag());
  private readonly eligibleSignal = signal<boolean>(this.evaluateBrowserEligibility());

  readonly shouldShow = computed<boolean>(
    () => this.eligibleSignal() && !this.dismissedSignal(),
  );

  dismiss(): void {
    this.dismissedSignal.set(true);
    try {
      globalThis.localStorage?.setItem(IOS_INSTALL_DISMISSED_KEY, 'true');
    } catch {
      // Ignore storage failures in private browsing
    }
  }

  private readDismissedFlag(): boolean {
    try {
      return globalThis.localStorage?.getItem(IOS_INSTALL_DISMISSED_KEY) === 'true';
    } catch {
      return false;
    }
  }

  private evaluateBrowserEligibility(): boolean {
    const standaloneMedia =
      typeof globalThis.matchMedia === 'function' &&
      globalThis.matchMedia('(display-mode: standalone)').matches;

    const nav = (globalThis.navigator ?? {}) as NavigatorWithStandalone;
    return detectIosSafariInstallPromptEligible(nav, standaloneMedia);
  }
}
