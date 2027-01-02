import { Hono } from 'hono'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { HttpStatus } from '@keimelion/sdk/enums'
import type { UserRole } from '@keimelion/sdk/enums'
import type * as HonoRateLimiter from 'hono-rate-limiter'
import { generateTestToken } from '../test/auth.js'
import { makeAdminUser } from '../test/fixtures/users.js'
import { HonoContextKey } from '../enums/context-key.js'
import type { AppVariables } from '../types/app.js'

const VISITOR_LIMIT = 2
const STAFF_LIMIT = 4
const ADMIN_ROUTE_LIMIT = 120
const IP = '203.0.113.50'
const FIRST_ID = '00000000-0000-0000-0000-000000000001'
const SECOND_ID = '00000000-0000-0000-0000-000000000002'

beforeEach(async () => {
  vi.doMock('hono-rate-limiter', async () =>
    vi.importActual<typeof HonoRateLimiter>('hono-rate-limiter'),
  )
  vi.resetModules()
  const { env } = await import('../../config/env.js')
  Object.assign(env, { RATE_LIMIT_MAX: VISITOR_LIMIT, RATE_LIMIT_STAFF_MAX: STAFF_LIMIT })
})

afterAll(() => {
  vi.doUnmock('hono-rate-limiter')
  vi.resetModules()
})

describe('rateLimitMiddleware', () => {
  async function buildApp(): Promise<Hono> {
    const { rateLimitMiddleware } = await import('./rate-limit.js')
    const app = new Hono()
    app.use('*', rateLimitMiddleware)
    app.get('/', (context) => context.text('ok'))
    return app
  }

  async function countAllowed(app: Hono, token: string | null, ip = IP): Promise<number> {
    const headers: Record<string, string> = { 'x-forwarded-for': ip }
    if (token !== null) headers.Authorization = `Bearer ${token}`
    let allowed = 0
    // One at a time: the in-memory store makes simultaneous requests all read the final count
    for (let sent = 0; sent <= STAFF_LIMIT; sent += 1) {
      const response = await app.request('/', { headers })
      if (response.status === HttpStatus.OK) allowed += 1
    }
    return allowed
  }

  it.each<UserRole>(['moderator', 'admin'])('gives a %s the staff limit', async (role) => {
    const app = await buildApp()

    expect(await countAllowed(app, await generateTestToken(FIRST_ID, { role }))).toBe(STAFF_LIMIT)
  })

  it('counts staff per account, apart from the visitors of the same IP', async () => {
    const app = await buildApp()
    const first = await generateTestToken(FIRST_ID, { role: 'admin' })
    const second = await generateTestToken(SECOND_ID, { role: 'admin' })

    expect(await countAllowed(app, null)).toBe(VISITOR_LIMIT)
    expect(await countAllowed(app, first)).toBe(STAFF_LIMIT)
    expect(await countAllowed(app, second)).toBe(STAFF_LIMIT)
    expect(await countAllowed(app, first, '198.51.100.50')).toBe(0)
  })

  it('keeps the visitor limit for users and for invalid or expired staff tokens', async () => {
    const tokens = [
      await generateTestToken(FIRST_ID),
      await generateTestToken(FIRST_ID, { role: 'admin', expired: true }),
      'not-a-token',
    ]

    for (const token of tokens) {
      vi.resetModules()
      const { env } = await import('../../config/env.js')
      Object.assign(env, { RATE_LIMIT_MAX: VISITOR_LIMIT, RATE_LIMIT_STAFF_MAX: STAFF_LIMIT })
      expect(await countAllowed(await buildApp(), token)).toBe(VISITOR_LIMIT)
    }
  })
})

describe('RATE_LIMITS.ADMIN', () => {
  it('counts per account on a shared IP', async () => {
    const { RATE_LIMITS } = await import('../utils/rate-limiter.js')
    const app = new Hono<{ Variables: AppVariables }>()
    app.use('*', async (context, next) => {
      const id = context.req.header('x-test-user') ?? FIRST_ID
      context.set(HonoContextKey.USER, { ...makeAdminUser(), id })
      await next()
    })
    app.get('/', RATE_LIMITS.ADMIN(), (context) => context.text('ok'))
    const requestAs = async (id: string): Promise<number> =>
      (await app.request('/', { headers: { 'x-forwarded-for': IP, 'x-test-user': id } })).status

    const statuses = await Promise.all(
      Array.from({ length: ADMIN_ROUTE_LIMIT }, () => requestAs(FIRST_ID)),
    )

    expect(new Set(statuses)).toEqual(new Set([HttpStatus.OK]))
    expect(await requestAs(FIRST_ID)).toBe(HttpStatus.TOO_MANY_REQUESTS)
    expect(await requestAs(SECOND_ID)).toBe(HttpStatus.OK)
  })
})
