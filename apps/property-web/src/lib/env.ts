import { z } from 'zod';

const publicEnvSchema = z.object({
  NEXT_PUBLIC_API_URL: z.string().url().optional(),
  NEXT_PUBLIC_API_PROXY: z.enum(['true', 'false']).optional(),
  NEXT_PUBLIC_SITE_URL: z.string().url().optional(),
  NEXT_PUBLIC_APP_URL: z.string().url().optional(),
  NEXT_PUBLIC_POS_URL: z.string().url().optional(),
  NEXT_PUBLIC_PMS_URL: z.string().url().optional(),
  NEXT_PUBLIC_PROPERTY_URL: z.string().url().optional(),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url().optional(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1).optional(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(1).optional(),
  NEXT_PUBLIC_SENTRY_DSN: z.string().url().optional(),
  NEXT_PUBLIC_SENTRY_ENABLED: z.enum(['true', 'false']).optional(),
  NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE: z
    .string()
    .regex(/^\d+(\.\d+)?$/)
    .optional(),
  NEXT_PUBLIC_SENTRY_ERRORS_SAMPLE_RATE: z
    .string()
    .regex(/^\d+(\.\d+)?$/)
    .optional(),
  NEXT_PUBLIC_API_CACHE_TTL_MS: z.string().regex(/^\d+$/).optional(),
  NEXT_PUBLIC_API_CACHE_ENABLED: z.enum(['true', 'false']).optional(),
});

export type PublicEnv = z.infer<typeof publicEnvSchema>;

export function parsePublicEnv(
  raw: Record<string, string | undefined> = {
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL || undefined,
    NEXT_PUBLIC_API_PROXY: process.env.NEXT_PUBLIC_API_PROXY || undefined,
    NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL || undefined,
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL || undefined,
    NEXT_PUBLIC_POS_URL: process.env.NEXT_PUBLIC_POS_URL || undefined,
    NEXT_PUBLIC_PMS_URL: process.env.NEXT_PUBLIC_PMS_URL || undefined,
    NEXT_PUBLIC_PROPERTY_URL: process.env.NEXT_PUBLIC_PROPERTY_URL || undefined,
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL || undefined,
    NEXT_PUBLIC_SUPABASE_ANON_KEY:
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || undefined,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || undefined,
    NEXT_PUBLIC_SENTRY_DSN: process.env.NEXT_PUBLIC_SENTRY_DSN || undefined,
    NEXT_PUBLIC_SENTRY_ENABLED:
      process.env.NEXT_PUBLIC_SENTRY_ENABLED || undefined,
    NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE:
      process.env.NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE || undefined,
    NEXT_PUBLIC_SENTRY_ERRORS_SAMPLE_RATE:
      process.env.NEXT_PUBLIC_SENTRY_ERRORS_SAMPLE_RATE || undefined,
    NEXT_PUBLIC_API_CACHE_TTL_MS:
      process.env.NEXT_PUBLIC_API_CACHE_TTL_MS || undefined,
    NEXT_PUBLIC_API_CACHE_ENABLED:
      process.env.NEXT_PUBLIC_API_CACHE_ENABLED || undefined,
  },
): PublicEnv {
  const result = publicEnvSchema.safeParse(raw);
  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `${i.path.join('.') || 'env'}: ${i.message}`)
      .join('; ');
    throw new Error(`Invalid public environment configuration: ${issues}`);
  }
  return result.data;
}

export const publicEnv = parsePublicEnv();
