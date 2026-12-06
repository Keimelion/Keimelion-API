import { config } from 'dotenv'
import { z } from 'zod'
import {
  DEFAULT_MAIL_PROVIDER,
  MAIL_PROVIDER_NAMES,
  MailProviderNames,
} from '../shared/enums/mail-provider.js'
import type { MailProviderName } from '../shared/enums/mail-provider.js'
import { NODE_ENV_VALUES, NodeEnvs } from '../shared/enums/node-env.js'
import type { NodeEnv } from '../shared/enums/node-env.js'

config()

interface MailDeliverySettings {
  NODE_ENV: NodeEnv
  EMAIL_PROVIDER: MailProviderName
}

function sendsRealEmails(settings: MailDeliverySettings): boolean {
  return (
    settings.NODE_ENV === NodeEnvs.PRODUCTION && settings.EMAIL_PROVIDER !== MailProviderNames.LOG
  )
}

const AMAZON_ASSOCIATE_TAG_REGEX = /^[\w-]*$/

const LOCAL_HOSTNAMES = ['localhost', '127.0.0.1', '[::1]']
// Keeps createdAt + grace period far inside the Date range, so the deadline is always serialisable
const MAX_EMAIL_VERIFICATION_GRACE_DAYS = 365

function isLocalUrl(url: string): boolean {
  return LOCAL_HOSTNAMES.includes(new URL(url).hostname)
}

type PublicUrlKey = 'LANDING_URL' | 'WEB_APP_URL' | 'BACKOFFICE_URL'

interface PublicUrlSettings extends MailDeliverySettings, Record<PublicUrlKey, string> {}

// Links in real emails must not point to a local URL
function publicUrlRule(
  key: PublicUrlKey,
  label: string,
): [(settings: PublicUrlSettings) => boolean, { path: [PublicUrlKey]; error: string }] {
  return [
    (settings) => !sendsRealEmails(settings) || !isLocalUrl(settings[key]),
    {
      path: [key],
      error: `${key} must be the ${label} in production unless EMAIL_PROVIDER is log`,
    },
  ]
}

const baseEnvSchema = z.object({
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  PORT: z.coerce.number().int().positive().default(3000),
  NODE_ENV: z.enum(NODE_ENV_VALUES).default(NodeEnvs.DEVELOPMENT),
  CORS_ORIGINS: z.string().default('http://localhost:3001'),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(100),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(900000),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_EXPIRES_IN: z.string().default('7d'),
  EMAIL_VERIFY_TOKEN_TTL_HOURS: z.coerce.number().int().positive().default(24),
  EMAIL_VERIFICATION_GRACE_DAYS: z.coerce.number().int().min(1).max(MAX_EMAIL_VERIFICATION_GRACE_DAYS).default(7),
  BCRYPT_ROUNDS: z.coerce.number().int().positive().default(12),
  APP_URL: z.url().default('http://localhost:3000'),
  LANDING_URL: z.url().default('http://localhost:4321'),
  WEB_APP_URL: z.url().default('http://localhost:3002'),
  BACKOFFICE_URL: z.url().default('http://localhost:3001'),
  EMAIL_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().optional(),
  EMAIL_PROVIDER: z.enum(MAIL_PROVIDER_NAMES).default(DEFAULT_MAIL_PROVIDER),
  MAIL_TEST_TO: z.email().or(z.literal('')).optional(),
  JWT_CLEANUP_INTERVAL_MS: z.coerce.number().int().min(60_000).default(3_600_000),
  REFRESH_TOKEN_CLEANUP_INTERVAL_MS: z.coerce.number().int().min(60_000).default(3_600_000),
  LIST_INVITE_CLEANUP_INTERVAL_MS: z.coerce.number().int().min(60_000).default(3_600_000),
  EMAIL_VERIFY_TOKEN_CLEANUP_INTERVAL_MS: z.coerce.number().int().min(60_000).default(3_600_000),
  USER_HARD_DELETE_INTERVAL_MS: z.coerce.number().int().min(60_000).default(3_600_000),
  USER_INACTIVITY_STATUS_INTERVAL_MS: z.coerce.number().int().min(60_000).default(86_400_000),
  USER_HARD_DELETE_GRACE_DAYS: z.coerce.number().int().min(1).default(30),
  REFRESH_TOKEN_EXPIRES_IN: z.coerce.number().int().positive().min(3600).default(2592000),
  FX_REFRESH_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  FX_REFRESH_INTERVAL_MS: z.coerce.number().int().min(60_000).default(86_400_000),
  FX_PROVIDER_URL: z
    .url()
    .default('https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml'),
  FEEDBACK_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(5),
  FEEDBACK_RATE_LIMIT_PER_HOUR: z.coerce.number().int().positive().default(20),
  UPLOADS_DIR: z.string().min(1).default('./uploads'),
  UPLOADS_MAX_SIZE_BYTES: z.coerce.number().int().positive().default(10_000_000),
  UPLOADS_PUBLIC_BASE_URL: z.url().default('http://localhost:3000/uploads'),
  IMAGE_ORPHAN_CLEANUP_INTERVAL_MS: z.coerce.number().int().min(60_000).default(86_400_000),
  IMAGE_ORPHAN_GRACE_HOURS: z.coerce.number().int().min(1).default(24),
  WAITLIST_CONFIRMATION_VALIDITY_DAYS: z.coerce.number().int().min(1).default(7),
  WAITLIST_PURGE_INTERVAL_MS: z.coerce.number().int().min(60_000).default(3_600_000),
  RESERVATION_DIGEST_INTERVAL_MS: z.coerce.number().int().min(60_000).default(3_600_000),
  GUEST_RESERVATION_PURGE_INTERVAL_MS: z.coerce.number().int().min(60_000).default(86_400_000),
  GUEST_RESERVATION_RETENTION_MONTHS: z.coerce.number().int().min(1).default(6),
  AFFILIATE_URL_GENERATION_INTERVAL_MS: z.coerce.number().int().min(60_000).default(900_000),
  AMAZON_ASSOCIATE_TAG: z
    .string()
    .regex(AMAZON_ASSOCIATE_TAG_REGEX, 'AMAZON_ASSOCIATE_TAG must only contain letters, digits, _ or -')
    .optional(),
  INSPIRATION_OWNER_USER_ID: z
    .guid('INSPIRATION_OWNER_USER_ID must be a user uuid')
    .or(z.literal(''))
    .optional()
    .transform((value) => (value === undefined || value === '' ? null : value)),
})

const envSchema = baseEnvSchema
  .refine((settings) => !sendsRealEmails(settings) || Boolean(settings.EMAIL_API_KEY), {
    path: ['EMAIL_API_KEY'],
    error: 'EMAIL_API_KEY is required in production unless EMAIL_PROVIDER is log',
  })
  .refine((settings) => !sendsRealEmails(settings) || Boolean(settings.EMAIL_FROM), {
    path: ['EMAIL_FROM'],
    error: 'EMAIL_FROM is required in production unless EMAIL_PROVIDER is log',
  })
  .refine(...publicUrlRule('LANDING_URL', 'public landing URL'))
  .refine(...publicUrlRule('WEB_APP_URL', 'public web app URL'))
  .refine(...publicUrlRule('BACKOFFICE_URL', 'public Backoffice URL'))

const parsed = envSchema.safeParse(process.env)

if (!parsed.success) {
  console.error('❌ Invalid environment variables:')
  for (const issue of parsed.error.issues) {
    console.error(`  - ${issue.path.join('.')}: ${issue.message}`)
  }
  process.exit(1)
}

export const env = parsed.data
