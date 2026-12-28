import { z } from 'zod';

/** All settings come from here, so a missing one is noticed when the server starts and not at the first payment. */

/** An empty line in .env, such as `N8N_URL=`, means "not set". */
const optional = z
  .string()
  .trim()
  .optional()
  .transform((value) => value || null);

/** True for a time zone that exists, such as Asia/Manila. */
function isTimeZone(name: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

const schema = z
  .object({
    PORT: z.coerce.number().int().min(1).max(65535).default(3300),
    BUSINESS_NAME: z.string().trim().min(1),
    CURRENCY: z.string().regex(/^[A-Z]{3}$/, 'must be three capital letters, such as USD'),
    TIME_ZONE: z.string().refine(isTimeZone, 'must be a name such as Asia/Manila'),
    ATTRIBUTION_DAYS: z.coerce.number().int().min(1).max(365).default(30),
    ADTSEK_SECRET: z.string().min(32, 'must be at least 32 characters'),
    WHOP_WEBHOOK_SECRET: z.string().min(16, 'must be the secret of your Whop webhook'),
    SUPABASE_URL: z.url(),
    SUPABASE_SECRET_KEY: z.string().min(1),
    N8N_URL: optional.pipe(z.url().nullable()),
    EMAIL_TO: optional.pipe(z.email().nullable()),
    EMAIL_FROM: z.string().trim().min(1).default('AdTsek <onboarding@resend.dev>'),
    META_AD_ACCOUNT_ID: optional.pipe(z.string().regex(/^\d+$/, 'must be only the numbers, without act_').nullable()),
    META_ACCESS_TOKEN: optional,
    META_API_VERSION: z.string().regex(/^v\d+\.\d+$/).default('v27.0'),
  })
  .refine((env) => !env.META_AD_ACCOUNT_ID === !env.META_ACCESS_TOKEN, {
    path: ['META_ACCESS_TOKEN'],
    message: 'set both META_AD_ACCOUNT_ID and META_ACCESS_TOKEN, or neither',
  });

export type Config = z.infer<typeof schema>;

/** Checks every setting. The error names each problem, but never shows a value, because it could be a secret. */
export function loadConfig(env: Record<string, string | undefined>): Config {
  const result = schema.safeParse(env);
  if (result.success) return result.data;
  const problems = result.error.issues.map((issue) => `- ${issue.path.join('.')}: ${env[String(issue.path[0])] ? issue.message : 'is missing'}`);
  throw new Error(`Check your .env file:\n${problems.join('\n')}`);
}
