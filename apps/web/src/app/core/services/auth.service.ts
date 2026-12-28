import { computed, inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import type { AuthMeResponse } from '@revlog/shared-types';
import type { Session } from '@supabase/supabase-js';
import { firstValueFrom } from 'rxjs';
import { ApiService } from './api.service';
import { SupabaseClientService } from './supabase-client.service';

@Injectable({
  providedIn: 'root',
})
export class AuthService {
  private readonly supabaseClient = inject(SupabaseClientService);
  private readonly apiService = inject(ApiService);
  private readonly router = inject(Router);

  private readonly sessionSignal = signal<Session | null>(null);
  private readonly meSignal = signal<AuthMeResponse | null>(null);
  private readonly loadingSignal = signal<boolean>(true);
  private readonly errorSignal = signal<string | null>(null);
  private readonly superAdminBrandOverrideSignal = signal<string | null>(null);

  private initPromise: Promise<void> | null = null;

  readonly session = this.sessionSignal.asReadonly();
  readonly me = this.meSignal.asReadonly();
  readonly isLoading = this.loadingSignal.asReadonly();
  readonly error = this.errorSignal.asReadonly();
  readonly selectedBrandOverrideId = this.superAdminBrandOverrideSignal.asReadonly();

  readonly isAuthenticated = computed<boolean>(() => Boolean(this.sessionSignal()));
  readonly isSuperAdmin = computed<boolean>(() => Boolean(this.meSignal()?.isSuperAdmin));
  readonly isReadOnlyBrandView = computed<boolean>(() => {
    const profile = this.meSignal();
    return Boolean(
      profile?.isSuperAdmin &&
        (profile.isReadOnlyBrandView || this.superAdminBrandOverrideSignal() !== null),
    );
  });
  readonly displayName = computed<string>(() => {
    const profile = this.meSignal();
    if (profile?.appUser?.fullName) {
      return profile.appUser.fullName;
    }
    return profile?.email ?? this.sessionSignal()?.user?.email ?? 'RevLog User';
  });

  initialize(): Promise<void> {
    if (this.initPromise) {
      return this.initPromise;
    }

    this.initPromise = this.bootstrapSession();
    return this.initPromise;
  }

  getAccessToken(): string | null {
    return this.sessionSignal()?.access_token ?? null;
  }

  async signInWithGoogle(): Promise<void> {
    this.errorSignal.set(null);
    try {
      await this.supabaseClient.signInWithGoogle('/auth/callback');
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to start Google Sign-In';
      this.errorSignal.set(message);
      throw err;
    }
  }

  async refreshProfile(): Promise<AuthMeResponse | null> {
    const currentSession = this.sessionSignal();
    if (!currentSession) {
      this.meSignal.set(null);
      return null;
    }

    try {
      const profile = await firstValueFrom(
        this.apiService.get<AuthMeResponse>('/auth/me'),
      );
      this.meSignal.set(profile);
      this.errorSignal.set(null);
      return profile;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to load RevLog user profile';
      this.errorSignal.set(message);
      return null;
    }
  }

  async setSuperAdminBrandView(brandId: string | null): Promise<void> {
    this.superAdminBrandOverrideSignal.set(brandId);
    if (this.sessionSignal()) {
      await this.refreshProfile();
    }
  }

  async signOut(): Promise<void> {
    await this.supabaseClient.signOut();
    this.sessionSignal.set(null);
    this.meSignal.set(null);
    this.superAdminBrandOverrideSignal.set(null);
    await this.router.navigateByUrl('/login');
  }

  resolveDefaultLandingRoute(): string {
    const profile = this.meSignal();
    if (profile?.isSuperAdmin || profile?.appUser?.userType === 'BRAND_ADMIN') {
      return '/admin';
    }
    return '/tracker';
  }

  private async bootstrapSession(): Promise<void> {
    this.loadingSignal.set(true);
    try {
      const initialSession = await this.supabaseClient.getSession();
      this.sessionSignal.set(initialSession);

      if (initialSession) {
        await this.refreshProfile();
      }

      this.supabaseClient.onAuthStateChange((_event, nextSession) => {
        this.sessionSignal.set(nextSession);
        if (nextSession) {
          void this.refreshProfile();
        } else {
          this.meSignal.set(null);
        }
      });
    } finally {
      this.loadingSignal.set(false);
    }
  }
}
