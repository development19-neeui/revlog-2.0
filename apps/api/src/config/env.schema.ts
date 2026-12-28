import { z } from 'zod';

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  SUPABASE_URL: z.string().url('SUPABASE_URL must be a valid URL'),
  SUPABASE_ANON_KEY: z.string().min(1, 'SUPABASE_ANON_KEY is required'),
  // LP-01: Reserved strictly for Step 9 internal pg_cron escalation routes.
  // Never exposed through PublicRuntimeConfig used by user-facing modules.
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
  SUPER_ADMIN_EMAILS: z.string().default(''),
  ALLOWED_ORIGINS: z.string().default('http://localhost:4200'),
  RESEND_API_KEY: z.string().optional(),
  RESEND_FROM_EMAIL: z.string().optional(),
  CRON_SECRET: z.string().optional(),
});

export type ValidatedEnv = z.infer<typeof envSchema>;

export interface PublicRuntimeConfig {
  nodeEnv: ValidatedEnv['NODE_ENV'];
  port: number;
  supabaseUrl: string;
  supabaseAnonKey: string;
  superAdminEmails: string[];
  allowedOrigins: string[];
}

export function validateEnv(config: Record<string, unknown>): ValidatedEnv {
  const parsed = envSchema.safeParse(config);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid API environment configuration: ${details}`);
  }
  return parsed.data;
}

export function parseCsvList(raw: string): string[] {
  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}
