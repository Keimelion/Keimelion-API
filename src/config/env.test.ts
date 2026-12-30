import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MailProviderNames } from '../shared/enums/mail-provider.js'
import { NodeEnvs } from '../shared/enums/node-env.js'

const EXIT_ERROR = 'process.exit called'
const API_KEY = 'test-provider-key'
const FROM = 'noreply@keimelion.app'
const PUBLIC_LANDING_URL = 'https://keimelion.app'
const PUBLIC_WEB_APP_URL = 'https://app.keimelion.app'
const PUBLIC_BACKOFFICE_URL = 'https://backoffice.keimelion.app'
const REAL_SENDING = {
  EMAIL_API_KEY: API_KEY,
  EMAIL_FROM: FROM,
  LANDING_URL: PUBLIC_LANDING_URL,
  WEB_APP_URL: PUBLIC_WEB_APP_URL,
  BACKOFFICE_URL: PUBLIC_BACKOFFICE_URL,
}

// Blank rather than unset: dotenv would otherwise fill the value from a developer's local .env.
const NO_VALUE = ''

async function loadEnv(mailSettings: Record<string, string>): Promise<void> {
  vi.stubEnv('DATABASE_URL', 'postgres://localhost/test')
  vi.stubEnv('JWT_SECRET', 'a'.repeat(32))
  for (const [key, value] of Object.entries(mailSettings)) vi.stubEnv(key, value)
  await vi.importActual('./env.js')
}

describe('env mail settings', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error(EXIT_ERROR)
    })
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('boots in production with a key, a sender and public link base URLs', async () => {
    await expect(
      loadEnv({ NODE_ENV: NodeEnvs.PRODUCTION, ...REAL_SENDING }),
    ).resolves.toBeUndefined()
  })

  it.each([
    ['EMAIL_API_KEY', { ...REAL_SENDING, EMAIL_API_KEY: NO_VALUE }],
    ['EMAIL_FROM', { ...REAL_SENDING, EMAIL_FROM: NO_VALUE }],
    ['LANDING_URL', { ...REAL_SENDING, LANDING_URL: 'http://localhost:4321' }],
    ['WEB_APP_URL', { ...REAL_SENDING, WEB_APP_URL: 'http://localhost:3002' }],
    ['BACKOFFICE_URL', { ...REAL_SENDING, BACKOFFICE_URL: 'http://127.0.0.1:3001' }],
  ])('refuses to boot in production without %s', async (missingKey, mailSettings) => {
    await expect(loadEnv({ NODE_ENV: NodeEnvs.PRODUCTION, ...mailSettings })).rejects.toThrow(
      EXIT_ERROR,
    )

    expect(console.error).toHaveBeenCalledWith(expect.stringContaining(missingKey))
  })

  it('boots in production without key or sender when the provider is log', async () => {
    await expect(
      loadEnv({
        NODE_ENV: NodeEnvs.PRODUCTION,
        EMAIL_PROVIDER: MailProviderNames.LOG,
        EMAIL_API_KEY: NO_VALUE,
        EMAIL_FROM: NO_VALUE,
      }),
    ).resolves.toBeUndefined()
  })

  it('boots outside production without key or sender', async () => {
    await expect(
      loadEnv({
        NODE_ENV: NodeEnvs.DEVELOPMENT,
        EMAIL_API_KEY: NO_VALUE,
        EMAIL_FROM: NO_VALUE,
      }),
    ).resolves.toBeUndefined()
  })

  it('boots in production with local link base URLs when the provider is log', async () => {
    await expect(
      loadEnv({
        NODE_ENV: NodeEnvs.PRODUCTION,
        EMAIL_PROVIDER: MailProviderNames.LOG,
        LANDING_URL: 'http://localhost:4321',
        WEB_APP_URL: 'http://localhost:3002',
        BACKOFFICE_URL: 'http://localhost:3001',
      }),
    ).resolves.toBeUndefined()
  })

  it('treats a blank MAIL_TEST_TO as unset and rejects a malformed one', async () => {
    await expect(loadEnv({ MAIL_TEST_TO: NO_VALUE })).resolves.toBeUndefined()

    vi.resetModules()
    await expect(loadEnv({ MAIL_TEST_TO: 'not-an-email' })).rejects.toThrow(EXIT_ERROR)
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('MAIL_TEST_TO'))
  })
})

describe('env Google sign-in', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error(EXIT_ERROR)
    })
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it.each([
    ['both credentials', { GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret' }],
    ['no credentials', { GOOGLE_CLIENT_ID: NO_VALUE, GOOGLE_CLIENT_SECRET: NO_VALUE }],
  ])('boots with %s', async (_label, settings) => {
    await expect(loadEnv(settings)).resolves.toBeUndefined()
  })

  it.each([
    { GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: NO_VALUE },
    { GOOGLE_CLIENT_ID: NO_VALUE, GOOGLE_CLIENT_SECRET: 'secret' },
  ])('refuses to boot with only one of them (%o)', async (settings) => {
    await expect(loadEnv(settings)).rejects.toThrow(EXIT_ERROR)

    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('GOOGLE_CLIENT_SECRET'))
  })
})

describe('env EMAIL_VERIFICATION_GRACE_DAYS', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error(EXIT_ERROR)
    })
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it.each(['1', '365'])('boots with a grace period of %s days', async (graceDays) => {
    await expect(
      loadEnv({ NODE_ENV: NodeEnvs.TEST, EMAIL_VERIFICATION_GRACE_DAYS: graceDays }),
    ).resolves.toBeUndefined()
  })

  // 0 would issue a register session that is already overdue; past 365 the deadline nears the Date limit
  it.each(['0', '366', '1e9'])(
    'refuses to boot with a grace period of %s days',
    async (graceDays) => {
      await expect(
        loadEnv({ NODE_ENV: NodeEnvs.TEST, EMAIL_VERIFICATION_GRACE_DAYS: graceDays }),
      ).rejects.toThrow(EXIT_ERROR)

      expect(console.error).toHaveBeenCalledWith(
        expect.stringContaining('EMAIL_VERIFICATION_GRACE_DAYS'),
      )
    },
  )
})
