import { computed, inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import {
  STAGE_ROLE_KEYS,
  type AuthMeResponse,
  type BrandStatus,
  type UserBrandMembershipSummary,
} from '@revlog/shared-types';
import type { Session } from '@supabase/supabase-js';
import { firstValueFrom } from 'rxjs';
import { ApiService } from './api.service';
import { SupabaseClientService } from './supabase-client.service';

export type BlockingAccountState =
  | 'NEEDS_ONBOARDING'
  | 'BRAND_PENDING'
  | 'BRAND_ON_HOLD'
  | 'BRAND_REJECTED'
  | 'MEMBERSHIP_PENDING'
  | 'MEMBERSHIP_REJECTED';

export interface SelectedBrandOverride {
  id: string;
  name: string;
  status?: BrandStatus;
}

const SA_BRAND_STORAGE_KEY = 'revlog-sa-brand-override';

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
  private readonly selectedBrandSignal = signal<SelectedBrandOverride | null>(
    this.readStoredBrandOverride(),
  );

  private initPromise: Promise<void> | null = null;

  readonly session = this.sessionSignal.asReadonly();
  readonly me = this.meSignal.asReadonly();
  readonly isLoading = this.loadingSignal.asReadonly();
  readonly error = this.errorSignal.asReadonly();
  readonly selectedBrandOverride = this.selectedBrandSignal.asReadonly();

  readonly selectedBrandOverrideId = computed<string | null>(
    () => this.selectedBrandSignal()?.id ?? null,
  );

  readonly isAuthenticated = computed<boolean>(() => Boolean(this.sessionSignal()));
  readonly isSuperAdmin = computed<boolean>(() => Boolean(this.meSignal()?.isSuperAdmin));
  readonly isBrandAdmin = computed<boolean>(() => {
    const profile = this.meSignal();
    return Boolean(
      profile?.isBrandAdmin || profile?.appUser?.userType === 'BRAND_ADMIN',
    );
  });

  readonly canInitiateReturns = computed<boolean>(() => {
    const profile = this.meSignal();
    if (!profile || profile.isSuperAdmin || this.isReadOnlyBrandView()) {
      return false;
    }
    if (profile.appUser?.userType === 'TRANSPORTER') {
      return false;
    }
    if (this.isBrandAdmin()) {
      return true;
    }
    return profile.roles.includes('INITIATOR');
  });

  readonly canPostTicketComments = computed<boolean>(() => {
    const profile = this.meSignal();
    if (!profile || profile.isSuperAdmin || this.isReadOnlyBrandView()) {
      return false;
    }
    if (profile.appUser?.userType === 'TRANSPORTER') {
      return false;
    }
    if (this.isBrandAdmin()) {
      return true;
    }
    const stageSet = new Set<string>(STAGE_ROLE_KEYS);
    return profile.roles.some((role) => stageSet.has(role));
  });

  readonly isReadOnlyBrandView = computed<boolean>(() => {
    const profile = this.meSignal();
    return Boolean(
      profile?.isSuperAdmin &&
        (profile.isReadOnlyBrandView || this.selectedBrandSignal() !== null),
    );
  });

  readonly inspectedBrandName = computed<string>(() => {
    const override = this.selectedBrandSignal();
    if (override?.name) {
      return override.name;
    }
    return this.meSignal()?.activeBrandName ?? 'Selected Brand';
  });

  readonly primaryMembership = computed<UserBrandMembershipSummary | null>(
    () => this.meSignal()?.memberships?.[0] ?? null,
  );

  readonly blockingAccountState = computed<BlockingAccountState | null>(() => {
    const profile = this.meSignal();
    if (!profile || profile.isSuperAdmin) {
      return null;
    }

    if (profile.needsOnboarding || !profile.appUser) {
      return 'NEEDS_ONBOARDING';
    }

    if (profile.appUser.userType === 'TRANSPORTER') {
      const hasActive = profile.memberships.some(
        (m) => m.membershipStatus === 'APPROVED' && m.brandStatus === 'APPROVED',
      );
      return hasActive ? null : 'MEMBERSHIP_PENDING';
    }

    const membership = profile.memberships[0];
    if (!membership) {
      return 'NEEDS_ONBOARDING';
    }

    if (membership.brandStatus === 'ON_HOLD') {
      return 'BRAND_ON_HOLD';
    }
    if (membership.brandStatus === 'PENDING') {
      return 'BRAND_PENDING';
    }
    if (membership.brandStatus === 'REJECTED') {
      return 'BRAND_REJECTED';
    }
    if (membership.membershipStatus === 'PENDING') {
      return 'MEMBERSHIP_PENDING';
    }
    if (membership.membershipStatus === 'REJECTED') {
      return 'MEMBERSHIP_REJECTED';
    }

    return null;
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

  async setSuperAdminBrandView(brand: SelectedBrandOverride | null): Promise<void> {
    this.selectedBrandSignal.set(brand);
    this.persistBrandOverride(brand);

    if (this.sessionSignal()) {
      await this.refreshProfile();
    }
  }

  async signOut(): Promise<void> {
    await this.supabaseClient.signOut();
    this.sessionSignal.set(null);
    this.meSignal.set(null);
    this.selectedBrandSignal.set(null);
    this.persistBrandOverride(null);
    await this.router.navigateByUrl('/login');
  }

  resolveDefaultLandingRoute(): string {
    const blockState = this.blockingAccountState();
    if (blockState === 'NEEDS_ONBOARDING') {
      return '/onboarding';
    }
    if (blockState !== null) {
      return '/account-status';
    }

    const profile = this.meSignal();
    if (profile?.isSuperAdmin) {
      return this.selectedBrandSignal() ? '/admin/users' : '/admin/super';
    }
    if (this.isBrandAdmin()) {
      return '/admin/users';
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
          this.selectedBrandSignal.set(null);
          this.persistBrandOverride(null);
        }
      });
    } finally {
      this.loadingSignal.set(false);
    }
  }

  private readStoredBrandOverride(): SelectedBrandOverride | null {
    try {
      const raw = globalThis.sessionStorage?.getItem(SA_BRAND_STORAGE_KEY);
      if (!raw) {
        return null;
      }
      const parsed = JSON.parse(raw) as Partial<SelectedBrandOverride>;
      if (typeof parsed.id === 'string' && typeof parsed.name === 'string') {
        return {
          id: parsed.id,
          name: parsed.name,
          status: parsed.status,
        };
      }
    } catch {
      // Ignore storage access errors
    }
    return null;
  }

  private persistBrandOverride(brand: SelectedBrandOverride | null): void {
    try {
      if (!brand) {
        globalThis.sessionStorage?.removeItem(SA_BRAND_STORAGE_KEY);
      } else {
        globalThis.sessionStorage?.setItem(SA_BRAND_STORAGE_KEY, JSON.stringify(brand));
      }
    } catch {
      // Ignore storage write errors
    }
  }
}
