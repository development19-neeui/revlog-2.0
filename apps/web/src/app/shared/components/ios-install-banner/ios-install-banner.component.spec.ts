import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  detectIosSafariInstallPromptEligible,
  IOS_INSTALL_DISMISSED_KEY,
  IosInstallBannerComponent,
} from './ios-install-banner.component';

describe('IosInstallBannerComponent (LP-12)', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.resetTestingModule();
  });

  it('should detect iPadOS desktop-class Safari and iPhone Safari when not standalone', () => {
    expect(
      detectIosSafariInstallPromptEligible(
        {
          userAgent:
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/17.4 Safari/605.1.15',
          platform: 'MacIntel',
          maxTouchPoints: 5,
        },
        false,
      ),
    ).toBe(true);

    expect(
      detectIosSafariInstallPromptEligible(
        {
          userAgent:
            'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) Version/17.4 Mobile/15E148 Safari/604.1',
          platform: 'iPhone',
          maxTouchPoints: 5,
        },
        false,
      ),
    ).toBe(true);
  });

  it('should return false when already installed in standalone mode or running on desktop macOS', () => {
    expect(
      detectIosSafariInstallPromptEligible(
        {
          userAgent:
            'Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) Version/17.4 Mobile/15E148 Safari/604.1',
          platform: 'iPad',
          maxTouchPoints: 5,
          standalone: true,
        },
        false,
      ),
    ).toBe(false);

    expect(
      detectIosSafariInstallPromptEligible(
        {
          userAgent:
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/17.4 Safari/605.1.15',
          platform: 'MacIntel',
          maxTouchPoints: 0,
        },
        false,
      ),
    ).toBe(false);
  });

  it('should render banner on eligible iPad Safari and persist dismissal in localStorage', () => {
    Object.defineProperty(globalThis, 'matchMedia', {
      writable: true,
      value: vi.fn().mockReturnValue({ matches: false }),
    });
    Object.defineProperty(globalThis, 'navigator', {
      writable: true,
      configurable: true,
      value: {
        userAgent:
          'Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) Version/17.4 Mobile/15E148 Safari/604.1',
        platform: 'iPad',
        maxTouchPoints: 5,
        standalone: false,
      },
    });

    const fixture = TestBed.createComponent(IosInstallBannerComponent);
    fixture.detectChanges();

    const bannerEl = fixture.nativeElement as HTMLElement;
    expect(bannerEl.textContent).toContain('Add to Home Screen');

    fixture.componentInstance.dismiss();
    fixture.detectChanges();

    expect(fixture.componentInstance.shouldShow()).toBe(false);
    expect(localStorage.getItem(IOS_INSTALL_DISMISSED_KEY)).toBe('true');
  });
});
