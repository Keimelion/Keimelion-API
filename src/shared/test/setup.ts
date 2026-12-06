import { beforeEach, vi } from 'vitest'
import { DEFAULT_MAIL_PROVIDER } from '../enums/mail-provider.js'
import { NodeEnvs } from '../enums/node-env.js'

vi.mock('../../config/env.js', () => ({
  env: {
    DATABASE_URL: 'postgres://localhost/test',
    PORT: 3000,
    NODE_ENV: NodeEnvs.TEST,
    CORS_ORIGINS: 'http://localhost:3001',
    RATE_LIMIT_MAX: 1000,
    RATE_LIMIT_WINDOW_MS: 900000,
    JWT_SECRET: 'test-secret-key-that-is-at-least-32-chars-long',
    JWT_EXPIRES_IN: '7d',
    EMAIL_VERIFY_TOKEN_TTL_HOURS: 24,
    EMAIL_VERIFICATION_GRACE_DAYS: 7,
    BCRYPT_ROUNDS: 4,
    APP_URL: 'http://localhost:3000',
    LANDING_URL: 'https://keimelion.test',
    WEB_APP_URL: 'https://app.keimelion.test',
    BACKOFFICE_URL: 'https://backoffice.keimelion.test',
    EMAIL_API_KEY: undefined,
    EMAIL_FROM: undefined,
    EMAIL_PROVIDER: DEFAULT_MAIL_PROVIDER,
    MAIL_TEST_TO: undefined,
    JWT_CLEANUP_INTERVAL_MS: 3_600_000,
    REFRESH_TOKEN_CLEANUP_INTERVAL_MS: 3_600_000,
    LIST_INVITE_CLEANUP_INTERVAL_MS: 3_600_000,
    EMAIL_VERIFY_TOKEN_CLEANUP_INTERVAL_MS: 3_600_000,
    USER_HARD_DELETE_INTERVAL_MS: 3_600_000,
    USER_INACTIVITY_STATUS_INTERVAL_MS: 86_400_000,
    USER_HARD_DELETE_GRACE_DAYS: 30,
    REFRESH_TOKEN_EXPIRES_IN: 2592000,
    FX_REFRESH_ENABLED: false,
    FX_REFRESH_INTERVAL_MS: 86_400_000,
    FX_PROVIDER_URL: 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml',
    FEEDBACK_RATE_LIMIT_PER_MINUTE: 5,
    FEEDBACK_RATE_LIMIT_PER_HOUR: 20,
    UPLOADS_DIR: '/tmp/keimelion-test-uploads',
    UPLOADS_MAX_SIZE_BYTES: 10_000_000,
    UPLOADS_PUBLIC_BASE_URL: 'http://localhost:3000/uploads',
    IMAGE_ORPHAN_CLEANUP_INTERVAL_MS: 86_400_000,
    IMAGE_ORPHAN_GRACE_HOURS: 24,
    WAITLIST_CONFIRMATION_VALIDITY_DAYS: 7,
    WAITLIST_PURGE_INTERVAL_MS: 3_600_000,
    RESERVATION_DIGEST_INTERVAL_MS: 3_600_000,
    GUEST_RESERVATION_PURGE_INTERVAL_MS: 86_400_000,
    GUEST_RESERVATION_RETENTION_MONTHS: 6,
    AFFILIATE_URL_GENERATION_INTERVAL_MS: 900_000,
    AMAZON_ASSOCIATE_TAG: 'keimelion-21',
    INSPIRATION_OWNER_USER_ID: null,
  },
}))

const buildSelectChain = (resolvedValue: unknown[] = []) => {
  const chain = {
    orderBy: vi.fn(() => Promise.resolve(resolvedValue)),
    where: vi.fn(),
    leftJoin: vi.fn(),
    innerJoin: vi.fn(),
    from: vi.fn(),
    for: vi.fn(() => Promise.resolve(resolvedValue)),
  }
  chain.where.mockReturnValue(chain)
  chain.leftJoin.mockReturnValue(chain)
  chain.innerJoin.mockReturnValue(chain)
  chain.from.mockReturnValue(chain)
  return chain
}

const applyDbMockDefaults = (db: Record<string, unknown>): void => {
  vi.mocked(db.select as ReturnType<typeof vi.fn>).mockImplementation(() => buildSelectChain())
  vi.mocked(db.insert as ReturnType<typeof vi.fn>).mockImplementation(() => ({
    values: vi.fn(() => ({
      returning: vi.fn(),
      onConflictDoNothing: vi.fn(() => ({
        returning: vi.fn(),
      })),
    })),
  }))
  vi.mocked(db.update as ReturnType<typeof vi.fn>).mockImplementation(() => ({
    set: vi.fn(() => ({
      where: vi.fn(() => ({
        returning: vi.fn(() => Promise.resolve([])),
      })),
    })),
  }))
  vi.mocked(db.delete as ReturnType<typeof vi.fn>).mockImplementation(() => ({
    where: vi.fn(() => ({
      returning: vi.fn(),
    })),
  }))
  const passThrough = (async (callback: (tx: unknown) => Promise<unknown>) => callback(db)) as never
  vi.mocked(db.transaction as ReturnType<typeof vi.fn>).mockImplementation(passThrough)
  const emptyFindMany = ['lists', 'listUsers', 'listInvites', 'items', 'itemSources', 'listItems', 'shops', 'categories', 'itemCategories', 'tags', 'itemTags', 'listTags', 'feedback', 'images', 'reservations', 'reservationDigests', 'reports', 'itemContributions']
  for (const table of emptyFindMany) {
    const q = (db.query as Record<string, { findMany: ReturnType<typeof vi.fn> }>)[table]
    if (q !== undefined) q.findMany.mockResolvedValue([])
  }
}

vi.mock('../../db/client.js', () => {
  const db: Record<string, unknown> = {
    execute: vi.fn(),
    select: vi.fn(() => buildSelectChain()),
    query: {
      users: {
        findFirst: vi.fn(),
        findMany: vi.fn(),
      },
      accessTokens: {
        findFirst: vi.fn(),
      },
      refreshTokens: {
        findFirst: vi.fn(),
      },
      occasionTypes: {
        findMany: vi.fn(),
        findFirst: vi.fn(),
      },
      occasionTypeTranslations: {
        findMany: vi.fn(),
      },
      lists: {
        findFirst: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
      },
      listUsers: {
        findFirst: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
      },
      listInvites: {
        findFirst: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
      },
      items: {
        findFirst: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
      },
      itemSources: {
        findFirst: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
      },
      listItems: {
        findFirst: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
      },
      shops: {
        findFirst: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
      },
      categories: {
        findFirst: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
      },
      itemCategories: {
        findFirst: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
      },
      tags: {
        findFirst: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
      },
      itemTags: {
        findFirst: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
      },
      listTags: {
        findFirst: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
      },
      feedback: {
        findFirst: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
      },
      images: {
        findFirst: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
      },
      reservations: {
        findFirst: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
      },
      reports: {
        findFirst: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
      },
      reservationDigests: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      itemContributions: {
        findMany: vi.fn().mockResolvedValue([]),
      },
    },
    insert: vi.fn(() => ({
      values: vi.fn(() => ({
        returning: vi.fn(),
        onConflictDoNothing: vi.fn(() => ({
          returning: vi.fn(),
        })),
      })),
    })),
    update: vi.fn(() => ({
      set: vi.fn(() => ({
        where: vi.fn(() => ({
          returning: vi.fn(),
        })),
      })),
    })),
    delete: vi.fn(() => ({
      where: vi.fn(() => ({
        returning: vi.fn(),
      })),
    })),
  }
  db.transaction = vi.fn(async (callback: (tx: unknown) => Promise<unknown>) => callback(db))
  return { db }
})

vi.mock('hono-rate-limiter', () => ({
  rateLimiter: () => async (_context: unknown, next: () => Promise<void>) => {
    await next()
  },
}))

beforeEach(async () => {
  vi.resetAllMocks()
  const { db } = await import('../../db/client.js')
  applyDbMockDefaults(db as unknown as Record<string, unknown>)
})
