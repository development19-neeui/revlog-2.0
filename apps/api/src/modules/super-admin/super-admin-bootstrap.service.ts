import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient } from '@supabase/supabase-js';
import { parseCsvList, type ValidatedEnv } from '../../config/env.schema';

/**
 * Startup-only bootstrap seeder (NOT injected into any user-facing HTTP route).
 * Seeds initial SUPER_ADMIN_EMAILS into public.super_admin_allowlist on application boot
 * so the initial Super Admin is never locked out.
 */
@Injectable()
export class SuperAdminBootstrapService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SuperAdminBootstrapService.name);

  constructor(private readonly configService: ConfigService<ValidatedEnv, true>) {}

  async onApplicationBootstrap(): Promise<void> {
    const nodeEnv = this.configService.get('NODE_ENV', { infer: true });
    if (nodeEnv === 'test') {
      return;
    }

    const rawEmails = this.configService.get('SUPER_ADMIN_EMAILS', { infer: true });
    const emails = parseCsvList(rawEmails).map((email) => email.toLowerCase());
    if (emails.length === 0) {
      return;
    }

    const serviceRoleKey = this.configService.get('SUPABASE_SERVICE_ROLE_KEY', {
      infer: true,
    });
    const supabaseUrl = this.configService.get('SUPABASE_URL', { infer: true });

    if (
      !serviceRoleKey ||
      serviceRoleKey.startsWith('<') ||
      supabaseUrl.includes('<')
    ) {
      return;
    }

    try {
      const bootstrapClient = createClient(supabaseUrl, serviceRoleKey, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
      });

      const rows = emails.map((email) => ({ email }));
      const { error } = await bootstrapClient
        .from('super_admin_allowlist')
        .upsert(rows, { onConflict: 'email', ignoreDuplicates: true });

      if (error) {
        this.logger.warn(
          `Super Admin allowlist bootstrap skipped: ${error.message}`,
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      this.logger.warn(`Super Admin allowlist bootstrap warning: ${msg}`);
    }
  }
}
