import { Injectable } from '@angular/core';
import {
  AuthChangeEvent,
  createClient,
  Session,
  Subscription,
  SupabaseClient,
} from '@supabase/supabase-js';
import { environment } from '../../../environments/environment';

/**
 * Browser Supabase Auth wrapper.
 * LP-04: Strictly exposes Google OAuth sign-in only (zero password or OTP methods).
 * Business data reads/writes go through ApiService -> NestJS with forwarded JWT.
 */
@Injectable({
  providedIn: 'root',
})
export class SupabaseClientService {
  private readonly client: SupabaseClient = createClient(
    environment.supabaseUrl,
    environment.supabaseAnonKey,
    {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    },
  );

  async getSession(): Promise<Session | null> {
    const { data, error } = await this.client.auth.getSession();
    if (error) {
      return null;
    }
    return data.session;
  }

  onAuthStateChange(
    callback: (event: AuthChangeEvent, session: Session | null) => void,
  ): Subscription {
    const { data } = this.client.auth.onAuthStateChange(callback);
    return data.subscription;
  }

  async signInWithGoogle(redirectPath = '/auth/callback'): Promise<void> {
    const redirectTo = `${globalThis.location.origin}${redirectPath}`;
    const { error } = await this.client.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo,
        queryParams: {
          prompt: 'select_account',
        },
      },
    });

    if (error) {
      throw new Error(error.message);
    }
  }

  async signOut(): Promise<void> {
    const { error } = await this.client.auth.signOut();
    if (error) {
      throw new Error(error.message);
    }
  }

  async uploadToSignedStorageUrl(
    bucket: string,
    path: string,
    token: string,
    fileBody: Blob | File,
    contentType: string,
  ): Promise<void> {
    const { error } = await this.client.storage
      .from(bucket)
      .uploadToSignedUrl(path, token, fileBody, {
        contentType,
      });

    if (error) {
      throw new Error(error.message);
    }
  }
}
