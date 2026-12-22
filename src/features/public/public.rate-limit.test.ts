import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { ErrorCode } from '@keimelion/sdk/enums'
import { apiErrorBodySchema } from '@keimelion/sdk/schemas'
import type * as HonoRateLimiter from 'hono-rate-limiter'

const PUBLIC_LIMIT = 60

describe('public rate limiters', () => {
  interface AppModule {
    app: { request: (path: string, init?: RequestInit) => Promise<Response> }
  }
  let appModule: AppModule

  beforeAll(async () => {
    vi.doMock('hono-rate-limiter', async () =>
      vi.importActual<typeof HonoRateLimiter>('hono-rate-limiter'),
    )
    vi.resetModules()
    appModule = (await import('../../app.js')) as unknown as AppModule
  })

  afterAll(() => {
    vi.doUnmock('hono-rate-limiter')
    vi.resetModules()
  })

  async function getFrom(path: string, ip: string): Promise<Response> {
    return appModule.app.request(path, { headers: { 'x-forwarded-for': ip } })
  }

  it.each([
    ['/v1/public/inspiration-lists', '203.0.113.31'],
    ['/v1/public/lists/birthday-list', '203.0.113.32'],
    ['/v1/public/item-sources/00000000-0000-0000-0000-000000000050/click', '203.0.113.33'],
  ])('returns 429 on %s only once RATE_LIMITS.PUBLIC is exceeded', async (path, ip) => {
    const allowedResponses = await Promise.all(
      Array.from({ length: PUBLIC_LIMIT }, () => getFrom(path, ip)),
    )
    expect(allowedResponses.map((response) => response.status)).not.toContain(429)

    const limited = await getFrom(path, ip)

    expect(limited.status).toBe(429)
    expect(limited.headers.get('RateLimit-Limit')).toBe(String(PUBLIC_LIMIT))
    expect(limited.headers.get('RateLimit-Remaining')).toBe('0')
    expect(apiErrorBodySchema.parse(await limited.json()).code).toBe(ErrorCode.RATE_LIMIT_EXCEEDED)
  })

  it('counts each IP separately', async () => {
    const response = await getFrom('/v1/public/inspiration-lists', '198.51.100.31')

    expect(response.status).not.toBe(429)
  })
})
