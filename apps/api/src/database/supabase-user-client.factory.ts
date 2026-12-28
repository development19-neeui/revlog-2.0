import { Injectable, Scope, Inject, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { REQUEST } from '@nestjs/core';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import type { Request } from 'express';
import type { ValidatedEnv } from '../config/env.schema';

export function extractBearerToken(authorizationHeader?: string): string | null {
  if (!authorizationHeader) {
    return null;
  }
  const [scheme, token, ...extra] = authorizationHeader.trim().split(/\s+/);
  if (!scheme || scheme.toLowerCase() !== 'bearer' || !token || extra.length > 0) {
    return null;
  }
  return token;
}

/**
 * LP-01 Enforcement:
 * Builds Supabase clients strictly with SUPABASE_URL + SUPABASE_ANON_KEY and the caller's
 * Authorization: Bearer <JWT> header so PostgreSQL RLS policies execute as the caller.
 * SUPABASE_SERVICE_ROLE_KEY is NEVER read or injected here.
 */
@Injectable()
export class SupabaseUserClientFactory {
  private readonly supabaseUrl: string;
  private readonly supabaseAnonKey: string;

  constructor(private readonly configService: ConfigService<ValidatedEnv, true>) {
    this.supabaseUrl = this.configService.get('SUPABASE_URL', { infer: true });
    this.supabaseAnonKey = this.configService.get('SUPABASE_ANON_KEY', { infer: true });
  }

  createForToken(jwt: string): SupabaseClient {
    if (!jwt || jwt.trim().length === 0) {
      throw new UnauthorizedException('Bearer token is required to initialize RLS database client');
    }

    return createClient(this.supabaseUrl, this.supabaseAnonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      global: {
        headers: {
          Authorization: `Bearer ${jwt}`,
        },
      },
    });
  }
}

/**
 * Request-scoped Supabase client provider for user-facing services.
 * Lazily instantiates and caches the caller's JWT-scoped SupabaseClient for the current HTTP request.
 */
@Injectable({ scope: Scope.REQUEST })
export class RequestSupabaseService {
  private cachedClient: SupabaseClient | null = null;

  constructor(
    @Inject(REQUEST) private readonly request: Request,
    private readonly clientFactory: SupabaseUserClientFactory,
  ) {}

  getClient(): SupabaseClient {
    if (this.cachedClient) {
      return this.cachedClient;
    }

    const token = extractBearerToken(this.request.headers.authorization);
    if (!token) {
      throw new UnauthorizedException('Missing or invalid Authorization Bearer header');
    }

    this.cachedClient = this.clientFactory.createForToken(token);
    return this.cachedClient;
  }
}
