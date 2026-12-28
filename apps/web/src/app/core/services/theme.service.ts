import { DOCUMENT } from '@angular/common';
import { computed, inject, Injectable, signal } from '@angular/core';
import type { ThemeMode } from '@revlog/shared-types';

export const THEME_STORAGE_KEY = 'revlog-theme';

@Injectable({
  providedIn: 'root',
})
export class ThemeService {
  private readonly document = inject(DOCUMENT);
  private readonly modeSignal = signal<ThemeMode>('light');

  readonly theme = this.modeSignal.asReadonly();
  readonly isDark = computed<boolean>(() => this.modeSignal() === 'dark');

  constructor() {
    this.initializeTheme();
  }

  initializeTheme(): void {
    const resolved = this.readInitialTheme();
    this.applyTheme(resolved, false);
  }

  setTheme(mode: ThemeMode): void {
    this.applyTheme(mode, true);
  }

  toggleTheme(): ThemeMode {
    const nextMode: ThemeMode = this.modeSignal() === 'dark' ? 'light' : 'dark';
    this.applyTheme(nextMode, true);
    return nextMode;
  }

  private readInitialTheme(): ThemeMode {
    try {
      const stored = globalThis.localStorage?.getItem(THEME_STORAGE_KEY);
      if (stored === 'dark' || stored === 'light') {
        return stored;
      }
    } catch {
      // Ignore storage access errors in restricted webviews
    }

    const prefersDark =
      typeof globalThis.matchMedia === 'function' &&
      globalThis.matchMedia('(prefers-color-scheme: dark)').matches;

    return prefersDark ? 'dark' : 'light';
  }

  private applyTheme(mode: ThemeMode, persist: boolean): void {
    this.modeSignal.set(mode);
    this.document.documentElement.setAttribute('data-theme', mode);

    if (persist) {
      try {
        globalThis.localStorage?.setItem(THEME_STORAGE_KEY, mode);
      } catch {
        // Ignore storage write errors in restricted webviews
      }
    }
  }
}
