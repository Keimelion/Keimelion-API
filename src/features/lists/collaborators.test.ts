import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createHash } from 'crypto'
import type { SQL } from 'drizzle-orm'
import { PgDialect } from 'drizzle-orm/pg-core'
import { db } from '../../db/client.js'
import { env } from '../../config/env.js'
import { NodeEnvs } from '../../shared/enums/node-env.js'
import { sendMail } from '../../shared/mail/mail.sender.js'
import { apiRequest } from '../../shared/test/api-request.js'
import { generateTestToken, makeAccessTokenEntry } from '../../shared/test/auth.js'
import { logger } from '../../shared/utils/logger.js'
import { listInvites } from '../../db/entities/list-invites/list-invites.schema.js'
import { resolveInviteStatus } from '../../shared/types/collaborator.js'
import { listUsers } from '../../db/entities/list-users/list-users.schema.js'
import {
  COLLAB_INVITE_RESEND_COOLDOWN_SECONDS,
  collaboratorsAcceptInviteResponseSchema,
  collaboratorsCreateInviteResponseSchema,
  collaboratorsListInvitesResponseSchema,
  collaboratorsPreviewInviteResponseSchema,
  collaboratorsResendInviteResponseSchema,
  listsGetResponseSchema,
} from '@keimelion/sdk/schemas'

vi.mock('../../shared/mail/mail.sender.js', () => ({ sendMail: vi.fn() }))

const WEB_APP_URL = 'https://app.keimelion.test'
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000
const ONE_MINUTE_MS = 60 * 1000

interface SentMail {
  to: string
  subject: string
  html: string
  text: string
}

async function waitForSentMail(): Promise<SentMail> {
  await vi.waitFor(() => {
    expect(sendMail).toHaveBeenCalledOnce()
  })
  return vi.mocked(sendMail).mock.calls[0]?.[0] as SentMail
}

function spyOnAllLogLevels(): () => string {
  const spies = (['debug', 'info', 'warn', 'error'] as const).map((level) =>
    vi.spyOn(logger, level).mockImplementation(() => undefined),
  )
  return () => JSON.stringify(spies.map((spy) => spy.mock.calls))
}

const OWNER_USER = {
  id: '00000000-0000-0000-0000-000000000001',
  email: 'owner@example.com',
  username: 'owner' as string | null,
  firstName: null,
  lastName: null,
  passwordHash: 'hashed',
  authProvider: 'email' as const,
  role: 'user' as const,
  avatarImageId: null,
  cgvAcceptedAt: new Date('2024-01-01'),
  isMarketingOptedIn: false,
  isGiftReservedEmailOptedIn: false,
  locale: 'fr' as const,
  defaultCurrencyCode: 'USD',
  emailVerifyTokenHash: null,
  emailVerifyTokenExpiresAt: null,
  emailVerifiedAt: new Date('2024-01-02') as Date | null,
  passwordResetTokenHash: null,
  passwordResetTokenExpiresAt: null,
  pendingEmail: null,
  emailChangeTokenHash: null,
  emailChangeTokenExpiresAt: null,
  lastActiveAt: null,
  activatedAt: new Date('2024-01-01'),
  userStatus: 'active' as const,
  deletedAt: null,
  bannedAt: null,
  banReason: null,
  createdAt: new Date('2024-01-01'),
  updatedAt: new Date('2024-01-01'),
}

const INVITEE_USER = {
  ...OWNER_USER,
  id: '00000000-0000-0000-0000-000000000002',
  email: 'invitee@example.com',
  username: 'invitee',
}

const UNVERIFIED_USER = { ...INVITEE_USER, emailVerifiedAt: null }

const LIST_ID = '00000000-0000-0000-0000-000000000010'

const MOCK_LIST = {
  id: LIST_ID,
  occasionTypeId: null,
  eventDate: null,
  title: 'Birthday wishlist',
  slug: 'birthday-abc',
  description: null,
  visibility: 'public' as const,
  isInspiration: false,
  coverImageId: null,
  coverImage: null,
  personalNote: null,
  language: null,
  createdAt: new Date('2024-01-01'),
  updatedAt: new Date('2024-01-01'),
}

const OWNER_ACCESS_TOKEN_ENTRY = makeAccessTokenEntry(OWNER_USER.id)
const INVITEE_ACCESS_TOKEN_ENTRY = makeAccessTokenEntry(INVITEE_USER.id)

function rowWithOwner(row: object, owner: unknown): object {
  if (owner === null) return { ...row, listUsers: [], listTags: [] }
  const ownerId = (owner as { id: string }).id
  return {
    ...row,
    listUsers: [{ userId: ownerId, role: 'owner' as const, user: owner }],
    listTags: [],
  }
}

const dialect = new PgDialect()

interface MockedUpdateBuilder {
  set: { mock: { results: { value: { where: ReturnType<typeof vi.fn> } }[] } }
}

function firstUpdateWhere(): SQL {
  const builder = vi.mocked(db.update).mock.results[0]?.value as MockedUpdateBuilder
  return builder.set.mock.results[0]?.value.where.mock.calls[0]?.[0] as SQL
}

function mockOwnerAuth(): void {
  vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(OWNER_ACCESS_TOKEN_ENTRY)
  vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(OWNER_USER)
}

function mockInviteeAuth(user: typeof INVITEE_USER = INVITEE_USER): void {
  vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(INVITEE_ACCESS_TOKEN_ENTRY)
  vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(user)
}

function mockEditorUpsert(rows: unknown[]): ReturnType<typeof vi.fn> {
  const onConflictDoUpdate = vi.fn().mockReturnValueOnce({
    returning: vi.fn().mockResolvedValueOnce(rows),
  })
  vi.mocked(db.insert).mockReturnValueOnce({
    values: vi.fn().mockReturnValueOnce({ onConflictDoUpdate }),
  } as never)
  return onConflictDoUpdate
}

function mockListWithOwner(owner: unknown = OWNER_USER): void {
  vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce(rowWithOwner(MOCK_LIST, owner) as never)
}

function mockInsertInvite(returnRow: unknown): void {
  vi.mocked(db.insert).mockReturnValueOnce({
    values: vi.fn().mockReturnValueOnce({
      returning: vi.fn().mockResolvedValueOnce([returnRow]),
    }),
  } as never)
}

interface MockedSelectChain {
  for: ReturnType<typeof vi.fn>
}

function listLockSpies(): ReturnType<typeof vi.fn>[] {
  return vi
    .mocked(db.select)
    .mock.results.map((result) => (result.value as MockedSelectChain).for)
    .filter((forSpy) => forSpy.mock.calls.length > 0)
}

function listInviteFindFirstWhere(callIndex: number): ReturnType<PgDialect['sqlToQuery']> {
  const args = vi.mocked(db.query.listInvites.findFirst).mock.calls[callIndex]?.[0] as {
    where: SQL
  }
  return dialect.sqlToQuery(args.where)
}

const OTHER_ACTIVE_INVITE = { id: '00000000-0000-0000-0000-00000000d0ff' }

function mockInviteListExists(): void {
  vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce(MOCK_LIST)
}

const EDITOR_MEMBERSHIP = {
  id: '00000000-0000-0000-0000-00000000d100',
  listId: LIST_ID,
  userId: INVITEE_USER.id,
  role: 'editor' as const,
  createdAt: new Date('2024-01-02'),
  updatedAt: new Date('2024-01-02'),
}

function mockListWithOwnerAndEditor(): void {
  vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce({
    ...MOCK_LIST,
    listUsers: [
      {
        userId: OWNER_USER.id,
        role: 'owner' as const,
        createdAt: new Date('2024-01-01'),
        user: OWNER_USER,
      },
      {
        userId: INVITEE_USER.id,
        role: 'editor' as const,
        createdAt: new Date('2024-01-02'),
        user: INVITEE_USER,
      },
    ],
    listTags: [],
  } as never)
}

function mockInviteUpdate(returnRows: unknown[]): ReturnType<typeof vi.fn> {
  const setSpy = vi.fn().mockReturnValueOnce({
    where: vi.fn().mockReturnValueOnce({
      returning: vi.fn().mockResolvedValueOnce(returnRows),
    }),
  })
  vi.mocked(db.update).mockReturnValueOnce({ set: setSpy } as never)
  return setSpy
}

function mockMembershipDelete(returnRows: unknown[]): void {
  vi.mocked(db.delete).mockReturnValueOnce({
    where: vi.fn().mockReturnValueOnce({
      returning: vi.fn().mockResolvedValueOnce(returnRows),
    }),
  } as never)
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

const RAW_TOKEN = 'a'.repeat(64)
const RAW_TOKEN_HASH = sha256Hex(RAW_TOKEN)

const BASE_INVITE_ROW = {
  id: '00000000-0000-0000-0000-00000000d001',
  listId: LIST_ID,
  invitedByUserId: OWNER_USER.id as string | null,
  invitedEmail: 'invitee@example.com',
  role: 'editor' as const,
  inviteTokenHash: RAW_TOKEN_HASH,
  inviteTokenExpiresAt: new Date(Date.now() + 60_000),
  inviteStatus: 'pending' as const,
  acceptedAt: null as Date | null,
  acceptedByUserId: null as string | null,
  createdAt: new Date('2024-01-01'),
  updatedAt: new Date('2024-01-01'),
}

describe('POST /v1/lists/:listId/collaborators/invites', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(sendMail).mockResolvedValue({ isSuccess: true, messageId: 'message-1' })
  })

  async function postInvite(
    owner: typeof OWNER_USER = OWNER_USER,
    list: typeof MOCK_LIST = MOCK_LIST,
  ): Promise<Response> {
    const token = await generateTestToken(owner.id)
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(OWNER_ACCESS_TOKEN_ENTRY)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(owner)
    vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce(rowWithOwner(list, owner) as never)
    vi.mocked(db.query.listUsers.findFirst).mockResolvedValueOnce(undefined)
    return apiRequest(`/v1/lists/${LIST_ID}/collaborators/invites`, {
      method: 'POST',
      token,
      body: { email: 'Invitee@Example.com' },
    })
  }

  it('emails the invited address a French invitation linking the web app with the raw token', async () => {
    const valuesSpy = vi.fn().mockReturnValueOnce({
      returning: vi.fn().mockResolvedValueOnce([BASE_INVITE_ROW]),
    })
    vi.mocked(db.insert).mockReturnValueOnce({ values: valuesSpy } as never)

    const before = Date.now()
    const response = await postInvite()

    const body = (await response.json()) as { inviteToken: string }
    const mail = await waitForSentMail()
    const acceptUrl = `${WEB_APP_URL}/invites/accept#token=${body.inviteToken}`
    const inserted = valuesSpy.mock.calls[0]?.[0] as {
      inviteTokenHash: string
      inviteTokenExpiresAt: Date
    }
    expect(response.status).toBe(201)
    expect(mail.to).toBe('invitee@example.com')
    expect(mail.subject).toBe('owner vous invite sur la liste « Birthday wishlist »')
    expect(mail.html).toContain('<html lang="fr">')
    expect(mail.html).toContain('<strong>owner</strong> (owner@example.com) vous invite')
    expect(mail.html).toContain(`href="${acceptUrl}"`)
    expect(mail.html).toContain('banner-invitation.png')
    expect(mail.text).toContain(`Rejoindre la liste :\n${acceptUrl}`)
    expect(mail.text).toContain("L'invitation est valable 7 jours.")
    expect(inserted.inviteTokenHash).toBe(sha256Hex(body.inviteToken))
    expect(inserted.inviteTokenExpiresAt.getTime() - before).toBeGreaterThanOrEqual(SEVEN_DAYS_MS)
    expect(inserted.inviteTokenExpiresAt.getTime() - before).toBeLessThan(
      SEVEN_DAYS_MS + ONE_MINUTE_MS,
    )
  })

  it('escapes the list title and names an inviter without username by address', async () => {
    mockInsertInvite(BASE_INVITE_ROW)
    const owner = { ...OWNER_USER, username: null }

    await postInvite(owner, { ...MOCK_LIST, title: '<b>Léa & Axel</b>' })

    const mail = await waitForSentMail()
    expect(mail.html).toContain('<strong>&lt;b&gt;Léa &amp; Axel&lt;/b&gt;</strong>')
    expect(mail.html).not.toContain('<b>Léa')
    expect(mail.html).toContain('<strong>owner@example.com</strong> vous invite')
    expect(mail.subject).toBe('owner@example.com vous invite sur la liste « <b>Léa & Axel</b> »')
  })

  it('still returns 201 when the provider fails, logging neither recipient nor link', async () => {
    mockInsertInvite(BASE_INVITE_ROW)
    vi.mocked(sendMail).mockResolvedValueOnce({ isSuccess: false, reason: 'provider_error' })
    const readLogs = spyOnAllLogLevels()

    const response = await postInvite()

    expect(response.status).toBe(201)
    await vi.waitFor(() => {
      expect(logger.warn).toHaveBeenCalledWith({
        event: 'list_invitation_email_failed',
        reason: 'provider_error',
      })
    })
    expect(readLogs()).not.toContain('invitee@example.com')
    expect(readLogs()).not.toContain('#token=')
  })

  it('keeps the invited address and the token out of the production logs and response', async () => {
    const originalNodeEnv = env.NODE_ENV
    env.NODE_ENV = NodeEnvs.PRODUCTION
    const readLogs = spyOnAllLogLevels()
    try {
      mockInsertInvite(BASE_INVITE_ROW)

      const response = await postInvite()

      const body = (await response.json()) as { inviteToken?: string }
      const emailedToken = /#token=([a-f0-9]+)/.exec((await waitForSentMail()).text)?.[1] ?? ''
      expect(response.status).toBe(201)
      expect(body.inviteToken).toBeUndefined()
      expect(emailedToken).toMatch(/^[a-f0-9]{64}$/)
      expect(readLogs()).not.toContain(emailedToken)
      expect(readLogs()).not.toContain('invitee@example.com')
      expect(logger.info).toHaveBeenCalledWith(
        { ownerId: OWNER_USER.id, listId: LIST_ID, inviteId: BASE_INVITE_ROW.id },
        'Collaborator invite created',
      )
    } finally {
      env.NODE_ENV = originalNodeEnv
    }
  })

  it('returns 201 with the created invite and raw token in non-production', async () => {
    const token = await generateTestToken(OWNER_USER.id)
    mockOwnerAuth()
    mockListWithOwner()
    vi.mocked(db.query.listUsers.findFirst).mockResolvedValueOnce(undefined)
    mockInsertInvite(BASE_INVITE_ROW)

    const response = await apiRequest(`/v1/lists/${LIST_ID}/collaborators/invites`, {
      method: 'POST',
      token,
      body: { email: 'Invitee@Example.com' },
    })

    const body = (await response.json()) as {
      invite: { invitedEmail: string; role: string; inviteStatus: string }
      inviteToken: string
    }
    collaboratorsCreateInviteResponseSchema.parse(body)
    expect(response.status).toBe(201)
    expect(body.invite.invitedEmail).toBe('invitee@example.com')
    expect(body.invite.role).toBe('editor')
    expect(body.invite.inviteStatus).toBe('pending')
    expect(body.inviteToken).toMatch(/^[a-f0-9]{64}$/)
    expect(body.invite).not.toHaveProperty('inviteTokenHash')
    expect(body.invite).not.toHaveProperty('inviteTokenExpiresAt')
  })

  it('inserts under the list row lock and only counts an unexpired pending invite as holding the slot', async () => {
    const token = await generateTestToken(OWNER_USER.id)
    mockOwnerAuth()
    mockListWithOwner()
    vi.mocked(db.query.listUsers.findFirst).mockResolvedValueOnce(undefined)
    mockInsertInvite(BASE_INVITE_ROW)

    const response = await apiRequest(`/v1/lists/${LIST_ID}/collaborators/invites`, {
      method: 'POST',
      token,
      body: { email: 'invitee@example.com' },
    })

    const [lockSpy] = listLockSpies()
    const slotCheck = listInviteFindFirstWhere(1)
    expect(response.status).toBe(201)
    expect(vi.mocked(db.transaction)).toHaveBeenCalledOnce()
    expect(lockSpy).toHaveBeenCalledExactlyOnceWith('no key update')
    expect(lockSpy?.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(db.insert).mock.invocationCallOrder[0] ?? -Infinity,
    )
    expect(slotCheck.sql).toMatch(/"id" <> \$\d+/)
    expect(slotCheck.sql).toMatch(/"invite_token_expires_at" > \$\d+/)
    expect(slotCheck.params).toEqual(
      expect.arrayContaining([LIST_ID, BASE_INVITE_ROW.id, 'pending']),
    )
    expect(vi.mocked(db.update)).not.toHaveBeenCalled()
    expect(vi.mocked(db.delete)).not.toHaveBeenCalled()
  })

  it('reissues the expired invitation of the same address (same row) instead of inserting a new one', async () => {
    const token = await generateTestToken(OWNER_USER.id)
    mockOwnerAuth()
    mockListWithOwner()
    vi.mocked(db.query.listUsers.findFirst).mockResolvedValueOnce(undefined)
    vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce(EXPIRED_INVITE_ROW)
    const rotateSpy = mockInviteUpdate([{ ...BASE_INVITE_ROW, updatedAt: new Date() }])
    vi.mocked(sendMail).mockResolvedValue({ isSuccess: true, messageId: 'message-1' })

    const response = await apiRequest(`/v1/lists/${LIST_ID}/collaborators/invites`, {
      method: 'POST',
      token,
      body: { email: 'invitee@example.com' },
    })

    const body = collaboratorsCreateInviteResponseSchema.parse(await response.json())
    const expiredLookup = listInviteFindFirstWhere(0)
    expect(response.status).toBe(201)
    expect(body.invite.id).toBe(BASE_INVITE_ROW.id)
    expect(body.invite.inviteStatus).toBe('pending')
    expect(expiredLookup.sql).toMatch(/"invite_token_expires_at" <= \$\d+/)
    expect(expiredLookup.params).toEqual(
      expect.arrayContaining([LIST_ID, 'invitee@example.com', 'pending']),
    )
    expect(expiredLookup.params).not.toContain('expired')
    expect(rotateSpy.mock.calls[0]?.[0]).not.toHaveProperty('inviteStatus')
    expect(listLockSpies()).toHaveLength(1)
    expect(vi.mocked(db.insert)).not.toHaveBeenCalled()
    expect((await waitForSentMail()).to).toBe('invitee@example.com')
  })

  it('returns 422 COLLAB_SELF_INVITE when the invited email matches the owner', async () => {
    const token = await generateTestToken(OWNER_USER.id)
    mockOwnerAuth()
    mockListWithOwner()

    const response = await apiRequest(`/v1/lists/${LIST_ID}/collaborators/invites`, {
      method: 'POST',
      token,
      body: { email: 'owner@example.com' },
    })

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(422)
    expect(body.code).toBe('COLLAB_SELF_INVITE')
  })

  it('returns 409 COLLAB_ALREADY_MEMBER and rolls the insert back when another invite is active (concurrent invites)', async () => {
    const token = await generateTestToken(OWNER_USER.id)
    mockOwnerAuth()
    mockListWithOwner()
    vi.mocked(db.query.listUsers.findFirst).mockResolvedValueOnce(undefined)
    vi.mocked(db.query.listInvites.findFirst)
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(OTHER_ACTIVE_INVITE as never)
    mockInsertInvite(BASE_INVITE_ROW)

    const response = await apiRequest(`/v1/lists/${LIST_ID}/collaborators/invites`, {
      method: 'POST',
      token,
      body: { email: 'invitee@example.com' },
    })

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(409)
    expect(body.code).toBe('COLLAB_ALREADY_MEMBER')
    await expect(vi.mocked(db.transaction).mock.results[0]?.value).rejects.toThrow(
      'List already has an active invitation',
    )
    expect(sendMail).not.toHaveBeenCalled()
  })

  it('returns 409 COLLAB_ALREADY_MEMBER when an accepted editor already exists', async () => {
    const token = await generateTestToken(OWNER_USER.id)
    mockOwnerAuth()
    mockListWithOwner()
    vi.mocked(db.query.listUsers.findFirst).mockResolvedValueOnce({
      id: '00000000-0000-0000-0000-00000000d100',
      listId: LIST_ID,
      userId: INVITEE_USER.id,
      role: 'editor' as const,
      createdAt: new Date('2024-01-02'),
      updatedAt: new Date('2024-01-02'),
    })

    const response = await apiRequest(`/v1/lists/${LIST_ID}/collaborators/invites`, {
      method: 'POST',
      token,
      body: { email: 'invitee@example.com' },
    })

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(409)
    expect(body.code).toBe('COLLAB_ALREADY_MEMBER')
  })

  it('returns 403 when the caller is not the list owner', async () => {
    const token = await generateTestToken(INVITEE_USER.id)
    mockInviteeAuth()
    mockListWithOwner()

    const response = await apiRequest(`/v1/lists/${LIST_ID}/collaborators/invites`, {
      method: 'POST',
      token,
      body: { email: 'other@example.com' },
    })

    expect(response.status).toBe(403)
  })

  it('returns 404 when the list does not exist', async () => {
    const token = await generateTestToken(OWNER_USER.id)
    mockOwnerAuth()
    vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce(undefined)

    const response = await apiRequest(`/v1/lists/${LIST_ID}/collaborators/invites`, {
      method: 'POST',
      token,
      body: { email: 'invitee@example.com' },
    })

    expect(response.status).toBe(404)
  })

  it('returns 422 when email is missing or malformed', async () => {
    const token = await generateTestToken(OWNER_USER.id)
    mockOwnerAuth()

    const response = await apiRequest(`/v1/lists/${LIST_ID}/collaborators/invites`, {
      method: 'POST',
      token,
      body: { email: 'not-an-email' },
    })

    expect(response.status).toBe(422)
  })

  it('returns 401 when not authenticated', async () => {
    const response = await apiRequest(`/v1/lists/${LIST_ID}/collaborators/invites`, {
      method: 'POST',
      body: { email: 'x@example.com' },
    })

    expect(response.status).toBe(401)
  })
})

describe('POST /v1/collaborators/invites/accept', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 200 and marks the invite accepted when the token matches a pending invite', async () => {
    const token = await generateTestToken(INVITEE_USER.id)
    mockInviteeAuth()
    vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce(BASE_INVITE_ROW)
    mockInviteListExists()
    const acceptedRow = {
      ...BASE_INVITE_ROW,
      inviteStatus: 'accepted' as const,
      acceptedByUserId: INVITEE_USER.id,
      acceptedAt: new Date(),
    }
    vi.mocked(db.update).mockReturnValueOnce({
      set: vi.fn().mockReturnValueOnce({
        where: vi.fn().mockReturnValueOnce({
          returning: vi.fn().mockResolvedValueOnce([acceptedRow]),
        }),
      }),
    } as never)
    mockEditorUpsert([
      {
        id: '00000000-0000-0000-0000-00000000d200',
        listId: LIST_ID,
        userId: INVITEE_USER.id,
        role: 'editor' as const,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ])
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce({
      ...INVITEE_USER,
      avatarImage: null,
    } as never)

    const response = await apiRequest('/v1/collaborators/invites/accept', {
      method: 'POST',
      token,
      body: { token: RAW_TOKEN },
    })

    const body = (await response.json()) as {
      invite: { inviteStatus: string; user: { id: string } | null }
    }
    collaboratorsAcceptInviteResponseSchema.parse(body)
    expect(response.status).toBe(200)
    expect(body.invite.inviteStatus).toBe('accepted')
    expect(body.invite.user?.id).toBe(INVITEE_USER.id)
  })

  it('returns 403 EMAIL_NOT_VERIFIED when caller has not verified their email, even inside the grace period', async () => {
    const token = await generateTestToken(UNVERIFIED_USER.id)
    mockInviteeAuth({ ...UNVERIFIED_USER, createdAt: new Date() })

    const response = await apiRequest('/v1/collaborators/invites/accept', {
      method: 'POST',
      token,
      body: { token: RAW_TOKEN },
    })

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(403)
    expect(body.code).toBe('EMAIL_NOT_VERIFIED')
  })

  it('returns 404 COLLAB_INVITE_NOT_FOUND when the token hash does not match', async () => {
    const token = await generateTestToken(INVITEE_USER.id)
    mockInviteeAuth()
    vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce(undefined)

    const response = await apiRequest('/v1/collaborators/invites/accept', {
      method: 'POST',
      token,
      body: { token: RAW_TOKEN },
    })

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(404)
    expect(body.code).toBe('COLLAB_INVITE_NOT_FOUND')
  })

  it('returns 409 COLLAB_INVITE_ALREADY_RESOLVED when the invite is already accepted', async () => {
    const token = await generateTestToken(INVITEE_USER.id)
    mockInviteeAuth()
    vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce({
      ...BASE_INVITE_ROW,
      inviteStatus: 'accepted',
    } as never)

    const response = await apiRequest('/v1/collaborators/invites/accept', {
      method: 'POST',
      token,
      body: { token: RAW_TOKEN },
    })

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(409)
    expect(body.code).toBe('COLLAB_INVITE_ALREADY_RESOLVED')
  })

  it.each(['declined', 'revoked'] as const)(
    'returns 409 COLLAB_INVITE_ALREADY_RESOLVED when the invite was %s',
    async (inviteStatus) => {
      const token = await generateTestToken(INVITEE_USER.id)
      mockInviteeAuth()
      vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce({
        ...BASE_INVITE_ROW,
        inviteStatus,
      })

      const response = await apiRequest('/v1/collaborators/invites/accept', {
        method: 'POST',
        token,
        body: { token: RAW_TOKEN },
      })

      const body = (await response.json()) as { code: string }
      expect(response.status).toBe(409)
      expect(body.code).toBe('COLLAB_INVITE_ALREADY_RESOLVED')
      expect(vi.mocked(db.insert)).not.toHaveBeenCalled()
    },
  )

  it('returns 410 COLLAB_INVITE_EXPIRED when the invite TTL has passed', async () => {
    const token = await generateTestToken(INVITEE_USER.id)
    mockInviteeAuth()
    vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce({
      ...BASE_INVITE_ROW,
      inviteTokenExpiresAt: new Date(Date.now() - 60_000),
    })

    const response = await apiRequest('/v1/collaborators/invites/accept', {
      method: 'POST',
      token,
      body: { token: RAW_TOKEN },
    })

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(410)
    expect(body.code).toBe('COLLAB_INVITE_EXPIRED')
  })

  it('returns 403 COLLAB_EMAIL_MISMATCH when caller email does not match invitedEmail', async () => {
    const token = await generateTestToken(INVITEE_USER.id)
    mockInviteeAuth()
    vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce({
      ...BASE_INVITE_ROW,
      invitedEmail: 'someone-else@example.com',
    })

    const response = await apiRequest('/v1/collaborators/invites/accept', {
      method: 'POST',
      token,
      body: { token: RAW_TOKEN },
    })

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(403)
    expect(body.code).toBe('COLLAB_EMAIL_MISMATCH')
  })

  it('returns 409 COLLAB_INVITE_ALREADY_RESOLVED when the invite is revoked/expired between read and update (TOCTOU)', async () => {
    const token = await generateTestToken(INVITEE_USER.id)
    mockInviteeAuth()
    // findInviteByTokenHash returns a pending invite, but markInviteAccepted's
    // WHERE narrows to still-pending/not-expired and finds nothing → the
    // transaction throws the sentinel which maps to COLLAB_INVITE_ALREADY_RESOLVED.
    vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce(BASE_INVITE_ROW)
    mockInviteListExists()
    vi.mocked(db.update).mockReturnValueOnce({
      set: vi.fn().mockReturnValueOnce({
        where: vi.fn().mockReturnValueOnce({
          returning: vi.fn().mockResolvedValueOnce([]),
        }),
      }),
    } as never)

    const response = await apiRequest('/v1/collaborators/invites/accept', {
      method: 'POST',
      token,
      body: { token: RAW_TOKEN },
    })

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(409)
    expect(body.code).toBe('COLLAB_INVITE_ALREADY_RESOLVED')
  })

  it('turns the row of a viewer who accepts into an editor row with a fresh join date', async () => {
    const token = await generateTestToken(INVITEE_USER.id)
    mockInviteeAuth()
    vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce(BASE_INVITE_ROW)
    mockInviteListExists()
    mockInviteUpdate([{ ...BASE_INVITE_ROW, inviteStatus: 'accepted', acceptedAt: new Date() }])
    const upsert = mockEditorUpsert([EDITOR_MEMBERSHIP])

    const response = await apiRequest('/v1/collaborators/invites/accept', {
      method: 'POST',
      token,
      body: { token: RAW_TOKEN },
    })

    const config = upsert.mock.calls[0]?.[0] as { set: object; setWhere: SQL }
    const setWhere = dialect.sqlToQuery(config.setWhere)
    expect(response.status).toBe(200)
    expect(config.set).toEqual({
      role: 'editor',
      createdAt: expect.any(Date) as Date,
      updatedAt: expect.any(Date) as Date,
    })
    expect(setWhere.sql).toBe('"list_users"."role" = $1')
    expect(setWhere.params).toEqual(['viewer'])
  })

  it('returns 409 COLLAB_ALREADY_MEMBER when the acceptor is already the owner or an editor', async () => {
    const token = await generateTestToken(INVITEE_USER.id)
    mockInviteeAuth()
    vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce(BASE_INVITE_ROW)
    mockInviteListExists()
    mockInviteUpdate([{ ...BASE_INVITE_ROW, inviteStatus: 'accepted', acceptedAt: new Date() }])
    mockEditorUpsert([])

    const response = await apiRequest('/v1/collaborators/invites/accept', {
      method: 'POST',
      token,
      body: { token: RAW_TOKEN },
    })

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(409)
    expect(body.code).toBe('COLLAB_ALREADY_MEMBER')
  })

  it('returns 409 COLLAB_ALREADY_MEMBER on 23505 race during accept', async () => {
    const token = await generateTestToken(INVITEE_USER.id)
    mockInviteeAuth()
    vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce(BASE_INVITE_ROW)
    mockInviteListExists()
    vi.mocked(db.update).mockReturnValueOnce({
      set: vi.fn().mockReturnValueOnce({
        where: vi.fn().mockReturnValueOnce({
          returning: vi
            .fn()
            .mockRejectedValueOnce(Object.assign(new Error('unique'), { code: '23505' })),
        }),
      }),
    } as never)

    const response = await apiRequest('/v1/collaborators/invites/accept', {
      method: 'POST',
      token,
      body: { token: RAW_TOKEN },
    })

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(409)
    expect(body.code).toBe('COLLAB_ALREADY_MEMBER')
  })

  it('returns 404 COLLAB_INVITE_NOT_FOUND when the invited list no longer exists', async () => {
    const token = await generateTestToken(INVITEE_USER.id)
    mockInviteeAuth()
    vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce(BASE_INVITE_ROW)
    vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce(undefined)

    const response = await apiRequest('/v1/collaborators/invites/accept', {
      method: 'POST',
      token,
      body: { token: RAW_TOKEN },
    })

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(404)
    expect(body.code).toBe('COLLAB_INVITE_NOT_FOUND')
    expect(vi.mocked(db.update)).not.toHaveBeenCalled()
  })

  it('returns 422 when token format is invalid', async () => {
    const token = await generateTestToken(INVITEE_USER.id)
    mockInviteeAuth()

    const response = await apiRequest('/v1/collaborators/invites/accept', {
      method: 'POST',
      token,
      body: { token: 'short' },
    })

    expect(response.status).toBe(422)
  })

  it('returns 401 when not authenticated', async () => {
    const response = await apiRequest('/v1/collaborators/invites/accept', {
      method: 'POST',
      body: { token: RAW_TOKEN },
    })

    expect(response.status).toBe(401)
  })
})

describe('GET /v1/lists/:id — embeds collaborators for owner', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('embeds owner first and includes a pending invite as a separate entry', async () => {
    const token = await generateTestToken(OWNER_USER.id)
    mockOwnerAuth()
    mockListWithOwner()
    vi.mocked(db.query.listInvites.findMany).mockResolvedValueOnce([
      {
        id: '00000000-0000-0000-0000-00000000d101',
        listId: LIST_ID,
        invitedByUserId: OWNER_USER.id,
        invitedEmail: 'pending@example.com',
        role: 'editor' as const,
        inviteTokenHash: RAW_TOKEN_HASH,
        inviteTokenExpiresAt: new Date(Date.now() + 60_000),
        inviteStatus: 'pending' as const,
        acceptedAt: null,
        acceptedByUserId: null,
        createdAt: new Date('2024-01-02'),
        updatedAt: new Date('2024-01-02'),
      },
    ] as never)

    const response = await apiRequest(`/v1/lists/${LIST_ID}`, { token })

    const body = (await response.json()) as {
      list: {
        collaborators: {
          inviteId: string | null
          user: { id: string } | null
          invitedEmail: string | null
          status: string
          role: string
        }[]
      }
    }
    listsGetResponseSchema.parse(body)
    expect(response.status).toBe(200)
    expect(body.list.collaborators[0]?.inviteId).toBeNull()
    expect(body.list.collaborators[1]?.inviteId).toBe('00000000-0000-0000-0000-00000000d101')
    expect(body.list.collaborators).toHaveLength(2)
    expect(body.list.collaborators[0]?.role).toBe('owner')
    expect(body.list.collaborators[0]?.user?.id).toBe(OWNER_USER.id)
    expect(body.list.collaborators[1]?.role).toBe('editor')
    expect(body.list.collaborators[1]?.status).toBe('pending')
    expect(body.list.collaborators[1]?.invitedEmail).toBe('pending@example.com')
    expect(JSON.stringify(body)).not.toContain('inviteToken')
    expect(JSON.stringify(body)).not.toContain('inviteTokenExpiresAt')
  })

  it('hides a banned editor from the members and keeps the owner (shadow ban)', async () => {
    const token = await generateTestToken(OWNER_USER.id)
    mockOwnerAuth()
    vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce({
      ...MOCK_LIST,
      listUsers: [
        {
          userId: OWNER_USER.id,
          role: 'owner' as const,
          createdAt: new Date('2024-01-01'),
          user: OWNER_USER,
        },
        {
          userId: INVITEE_USER.id,
          role: 'editor' as const,
          createdAt: new Date('2024-01-02'),
          user: { ...INVITEE_USER, bannedAt: new Date('2026-12-01') },
        },
      ],
      listTags: [],
    } as never)

    const response = await apiRequest(`/v1/lists/${LIST_ID}`, { token })

    const body = listsGetResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(body.list.collaborators.map((collaborator) => collaborator.user?.id)).toEqual([
      OWNER_USER.id,
    ])
  })

  it('shows a pending invite past its expiry as expired with its expiry date', async () => {
    const token = await generateTestToken(OWNER_USER.id)
    mockOwnerAuth()
    mockListWithOwner()
    vi.mocked(db.query.listInvites.findMany).mockResolvedValueOnce([EXPIRED_INVITE_ROW] as never)

    const response = await apiRequest(`/v1/lists/${LIST_ID}`, { token })

    const body = listsGetResponseSchema.parse(await response.json())
    const findManyArgs = vi.mocked(db.query.listInvites.findMany).mock.calls[0]?.[0] as {
      where: SQL
    }
    expect(body.list.collaborators[1]).toMatchObject({
      inviteId: EXPIRED_INVITE_ROW.id,
      status: 'expired',
      expiresAt: EXPIRED_INVITE_ROW.inviteTokenExpiresAt,
    })
    expect(body.list.collaborators[0]?.expiresAt).toBeNull()
    expect(dialect.sqlToQuery(findManyArgs.where).params).toContain('pending')
    expect(dialect.sqlToQuery(findManyArgs.where).params).not.toContain('expired')
  })

  it('lets the editor read the list but only exposes a narrow identity of the owner', async () => {
    const token = await generateTestToken(INVITEE_USER.id)
    mockInviteeAuth()
    vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce({
      ...MOCK_LIST,
      listUsers: [
        {
          userId: OWNER_USER.id,
          role: 'owner' as const,
          createdAt: new Date('2024-01-01'),
          user: OWNER_USER,
        },
        {
          userId: INVITEE_USER.id,
          role: 'editor' as const,
          createdAt: new Date('2024-01-02'),
          user: INVITEE_USER,
        },
      ],
      listTags: [],
    } as never)

    const response = await apiRequest(`/v1/lists/${LIST_ID}`, { token })

    const body = (await response.json()) as {
      list: {
        owner: Record<string, unknown> | null
        collaborators: {
          inviteId: string | null
          user: Record<string, unknown> | null
          role: string
        }[]
      }
    }
    expect(response.status).toBe(200)
    expect(body.list.collaborators.map((entry) => entry.role)).toEqual(['owner', 'editor'])
    expect(body.list.collaborators.map((entry) => entry.inviteId)).toEqual([null, null])
    expect(Object.keys(body.list.owner ?? {}).sort()).toEqual(['avatar', 'email', 'id', 'username'])
    for (const entry of body.list.collaborators) {
      expect(entry.user).not.toHaveProperty('isMarketingOptedIn')
      expect(entry.user).not.toHaveProperty('role')
      expect(entry.user).not.toHaveProperty('cgvAcceptedAt')
    }
  })
})

describe('GET /v1/lists/:id — after the editor was removed or left', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 403 to the former editor once their membership is gone', async () => {
    const token = await generateTestToken(INVITEE_USER.id)
    mockInviteeAuth()
    mockListWithOwner()

    const response = await apiRequest(`/v1/lists/${LIST_ID}`, { token })

    expect(response.status).toBe(403)
  })
})

describe('POST /v1/collaborators/invites/decline', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  function postDecline(options: { token?: string; body?: unknown } = {}): Promise<Response> {
    return apiRequest('/v1/collaborators/invites/decline', {
      method: 'POST',
      body: options.body ?? { token: RAW_TOKEN },
      ...(options.token === undefined ? {} : { token: options.token }),
    })
  }

  it('returns 204 without auth, marks the invite declined and creates no membership', async () => {
    const readLogs = spyOnAllLogLevels()
    vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce(BASE_INVITE_ROW)
    const setSpy = mockInviteUpdate([{ ...BASE_INVITE_ROW, inviteStatus: 'declined' }])

    const response = await postDecline()

    expect(response.status).toBe(204)
    expect(await response.text()).toBe('')
    expect(setSpy).toHaveBeenCalledExactlyOnceWith({ inviteStatus: 'declined' })
    expect(vi.mocked(db.insert)).not.toHaveBeenCalled()
    expect(vi.mocked(db.query.listInvites.findFirst)).toHaveBeenCalledOnce()
    expect(logger.info).toHaveBeenCalledWith(
      { listId: LIST_ID, inviteId: BASE_INVITE_ROW.id },
      'Collaborator invite declined',
    )
    expect(readLogs()).not.toContain(RAW_TOKEN)
    expect(readLogs()).not.toContain('invitee@example.com')
  })

  it('applies no email-match and no verified-email check for a logged-in caller', async () => {
    const token = await generateTestToken(UNVERIFIED_USER.id)
    vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce({
      ...BASE_INVITE_ROW,
      invitedEmail: 'someone-else@example.com',
    })
    mockInviteUpdate([{ ...BASE_INVITE_ROW, inviteStatus: 'declined' }])

    const response = await postDecline({ token })

    expect(response.status).toBe(204)
    expect(vi.mocked(db.query.accessTokens.findFirst)).not.toHaveBeenCalled()
  })

  it('returns 404 COLLAB_INVITE_NOT_FOUND for an unknown token', async () => {
    vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce(undefined)

    const response = await postDecline()

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(404)
    expect(body.code).toBe('COLLAB_INVITE_NOT_FOUND')
    expect(vi.mocked(db.update)).not.toHaveBeenCalled()
  })

  it('returns 410 COLLAB_INVITE_EXPIRED for an expired pending invite', async () => {
    vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce({
      ...BASE_INVITE_ROW,
      inviteTokenExpiresAt: new Date(Date.now() - 60_000),
    })

    const response = await postDecline()

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(410)
    expect(body.code).toBe('COLLAB_INVITE_EXPIRED')
    expect(vi.mocked(db.update)).not.toHaveBeenCalled()
  })

  it.each(['accepted', 'declined', 'revoked'] as const)(
    'returns 409 COLLAB_INVITE_ALREADY_RESOLVED when the invite is already %s',
    async (inviteStatus) => {
      vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce({
        ...BASE_INVITE_ROW,
        inviteStatus,
      })

      const response = await postDecline()

      const body = (await response.json()) as { code: string }
      expect(response.status).toBe(409)
      expect(body.code).toBe('COLLAB_INVITE_ALREADY_RESOLVED')
      expect(vi.mocked(db.update)).not.toHaveBeenCalled()
    },
  )

  it('returns 409 COLLAB_INVITE_ALREADY_RESOLVED when an accept wins the race (conditional update returns no row)', async () => {
    vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce(BASE_INVITE_ROW)
    mockInviteUpdate([])

    const response = await postDecline()

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(409)
    expect(body.code).toBe('COLLAB_INVITE_ALREADY_RESOLVED')
  })

  it.each([
    ['missing', {}],
    ['empty', { token: '' }],
  ])('returns 422 when the token is %s', async (_label, body) => {
    const response = await postDecline({ body })

    const responseBody = (await response.json()) as { code: string }
    expect(response.status).toBe(422)
    expect(responseBody.code).toBe('UNPROCESSABLE_ENTITY')
    expect(vi.mocked(db.query.listInvites.findFirst)).not.toHaveBeenCalled()
  })
})

describe('DELETE /v1/lists/:id/collaborators/invites/:inviteId', () => {
  const REVOKE_PATH = `/v1/lists/${LIST_ID}/collaborators/invites/${BASE_INVITE_ROW.id}`

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 204 and marks the pending invite revoked', async () => {
    const token = await generateTestToken(OWNER_USER.id)
    mockOwnerAuth()
    mockListWithOwner()
    const setSpy = mockInviteUpdate([{ ...BASE_INVITE_ROW, inviteStatus: 'revoked' }])

    const response = await apiRequest(REVOKE_PATH, { method: 'DELETE', token })

    expect(response.status).toBe(204)
    expect(setSpy).toHaveBeenCalledExactlyOnceWith({ inviteStatus: 'revoked' })
    expect(logger.info).toHaveBeenCalledWith(
      { ownerId: OWNER_USER.id, listId: LIST_ID, inviteId: BASE_INVITE_ROW.id },
      'Collaborator invite revoked',
    )
  })

  it('returns 204 and revokes an expired invite too', async () => {
    const token = await generateTestToken(OWNER_USER.id)
    mockOwnerAuth()
    mockListWithOwner()
    mockInviteUpdate([{ ...BASE_INVITE_ROW, inviteStatus: 'revoked' }])

    const response = await apiRequest(REVOKE_PATH, { method: 'DELETE', token })

    const where = dialect.sqlToQuery(firstUpdateWhere())
    expect(response.status).toBe(204)
    expect(where.params).toContain('pending')
    expect(where.sql).not.toContain('invite_token_expires_at')
  })

  it('returns 404 COLLAB_INVITE_NOT_FOUND when the invite does not exist on this list', async () => {
    const token = await generateTestToken(OWNER_USER.id)
    mockOwnerAuth()
    mockListWithOwner()
    mockInviteUpdate([])
    vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce(undefined)

    const response = await apiRequest(REVOKE_PATH, { method: 'DELETE', token })

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(404)
    expect(body.code).toBe('COLLAB_INVITE_NOT_FOUND')
  })

  it.each(['accepted', 'declined', 'revoked'] as const)(
    'returns 409 COLLAB_INVITE_ALREADY_RESOLVED when the invite is %s (including an accept winning the race)',
    async (inviteStatus) => {
      const token = await generateTestToken(OWNER_USER.id)
      mockOwnerAuth()
      mockListWithOwner()
      mockInviteUpdate([])
      vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce({
        ...BASE_INVITE_ROW,
        inviteStatus,
      })

      const response = await apiRequest(REVOKE_PATH, { method: 'DELETE', token })

      const body = (await response.json()) as { code: string }
      expect(response.status).toBe(409)
      expect(body.code).toBe('COLLAB_INVITE_ALREADY_RESOLVED')
    },
  )

  it('returns 403 when the editor calls revoke', async () => {
    const token = await generateTestToken(INVITEE_USER.id)
    mockInviteeAuth()
    mockListWithOwnerAndEditor()

    const response = await apiRequest(REVOKE_PATH, { method: 'DELETE', token })

    expect(response.status).toBe(403)
    expect(vi.mocked(db.update)).not.toHaveBeenCalled()
  })

  it('returns 403 when a non-member calls revoke', async () => {
    const token = await generateTestToken(INVITEE_USER.id)
    mockInviteeAuth()
    mockListWithOwner()

    const response = await apiRequest(REVOKE_PATH, { method: 'DELETE', token })

    expect(response.status).toBe(403)
  })

  it('returns 401 without auth', async () => {
    const response = await apiRequest(REVOKE_PATH, { method: 'DELETE' })

    expect(response.status).toBe(401)
  })

  it('returns 422 when the inviteId is not a uuid', async () => {
    const token = await generateTestToken(OWNER_USER.id)
    mockOwnerAuth()

    const response = await apiRequest(`/v1/lists/${LIST_ID}/collaborators/invites/not-a-uuid`, {
      method: 'DELETE',
      token,
    })

    expect(response.status).toBe(422)
  })
})

describe('DELETE /v1/lists/:id/collaborators/:userId', () => {
  const REMOVE_PATH = `/v1/lists/${LIST_ID}/collaborators/${INVITEE_USER.id}`

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 204, deletes the editor membership and its accepted invite in one transaction', async () => {
    const token = await generateTestToken(OWNER_USER.id)
    mockOwnerAuth()
    mockListWithOwnerAndEditor()
    mockMembershipDelete([EDITOR_MEMBERSHIP])

    const response = await apiRequest(REMOVE_PATH, { method: 'DELETE', token })

    expect(response.status).toBe(204)
    expect(vi.mocked(db.transaction)).toHaveBeenCalledOnce()
    expect(vi.mocked(db.delete).mock.calls.map(([table]) => table)).toEqual([
      listUsers,
      listInvites,
    ])
    expect(vi.mocked(db.update)).not.toHaveBeenCalled()
    expect(logger.info).toHaveBeenCalledWith(
      { ownerId: OWNER_USER.id, listId: LIST_ID, editorId: INVITEE_USER.id },
      'Collaborator removed from list',
    )
  })

  it.each([
    ['an unknown user or non-member', '00000000-0000-0000-0000-00000000ffff'],
    ["the owner's own id", OWNER_USER.id],
  ])('returns 404 COLLAB_MEMBER_NOT_FOUND for %s', async (_label, userId) => {
    const token = await generateTestToken(OWNER_USER.id)
    mockOwnerAuth()
    mockListWithOwner()
    mockMembershipDelete([])

    const response = await apiRequest(`/v1/lists/${LIST_ID}/collaborators/${userId}`, {
      method: 'DELETE',
      token,
    })

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(404)
    expect(body.code).toBe('COLLAB_MEMBER_NOT_FOUND')
    expect(vi.mocked(db.delete).mock.calls.map(([table]) => table)).toEqual([listUsers])
  })

  it('returns 403 when the editor calls remove', async () => {
    const token = await generateTestToken(INVITEE_USER.id)
    mockInviteeAuth()
    mockListWithOwnerAndEditor()

    const response = await apiRequest(REMOVE_PATH, { method: 'DELETE', token })

    expect(response.status).toBe(403)
    expect(vi.mocked(db.delete)).not.toHaveBeenCalled()
  })

  it('returns 401 without auth', async () => {
    const response = await apiRequest(REMOVE_PATH, { method: 'DELETE' })

    expect(response.status).toBe(401)
  })

  it('returns 422 when the userId is not a uuid', async () => {
    const token = await generateTestToken(OWNER_USER.id)
    mockOwnerAuth()

    const response = await apiRequest(`/v1/lists/${LIST_ID}/collaborators/not-a-uuid`, {
      method: 'DELETE',
      token,
    })

    expect(response.status).toBe(422)
  })
})

describe('DELETE /v1/lists/:id/collaborators/me', () => {
  const LEAVE_PATH = `/v1/lists/${LIST_ID}/collaborators/me`

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 204 and deletes the editor membership (the /me route is not captured by /:userId)', async () => {
    const token = await generateTestToken(INVITEE_USER.id)
    mockInviteeAuth()
    mockListWithOwnerAndEditor()
    mockMembershipDelete([EDITOR_MEMBERSHIP])

    const response = await apiRequest(LEAVE_PATH, { method: 'DELETE', token })

    expect(response.status).toBe(204)
    expect(vi.mocked(db.transaction)).toHaveBeenCalledOnce()
    expect(vi.mocked(db.delete).mock.calls.map(([table]) => table)).toEqual([
      listUsers,
      listInvites,
    ])
    expect(vi.mocked(db.update)).not.toHaveBeenCalled()
    expect(logger.info).toHaveBeenCalledWith(
      { editorId: INVITEE_USER.id, listId: LIST_ID },
      'Collaborator left list',
    )
  })

  it('returns 422 COLLAB_OWNER_CANNOT_LEAVE for the owner and deletes nothing', async () => {
    const token = await generateTestToken(OWNER_USER.id)
    mockOwnerAuth()
    mockListWithOwnerAndEditor()

    const response = await apiRequest(LEAVE_PATH, { method: 'DELETE', token })

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(422)
    expect(body.code).toBe('COLLAB_OWNER_CANNOT_LEAVE')
    expect(vi.mocked(db.delete)).not.toHaveBeenCalled()
  })

  it('returns 403 for a user who is not a contributor (e.g. a second leave call)', async () => {
    const token = await generateTestToken(INVITEE_USER.id)
    mockInviteeAuth()
    mockListWithOwner()

    const response = await apiRequest(LEAVE_PATH, { method: 'DELETE', token })

    expect(response.status).toBe(403)
    expect(vi.mocked(db.delete)).not.toHaveBeenCalled()
  })

  it('returns 404 COLLAB_MEMBER_NOT_FOUND when a concurrent remove already deleted the membership', async () => {
    const token = await generateTestToken(INVITEE_USER.id)
    mockInviteeAuth()
    mockListWithOwnerAndEditor()
    mockMembershipDelete([])

    const response = await apiRequest(LEAVE_PATH, { method: 'DELETE', token })

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(404)
    expect(body.code).toBe('COLLAB_MEMBER_NOT_FOUND')
    expect(vi.mocked(db.delete).mock.calls.map(([table]) => table)).toEqual([listUsers])
  })

  it('returns 401 without auth', async () => {
    const response = await apiRequest(LEAVE_PATH, { method: 'DELETE' })

    expect(response.status).toBe(401)
  })
})

const EXPIRED_INVITE_ROW = { ...BASE_INVITE_ROW, inviteTokenExpiresAt: new Date(Date.now() - 1000) }

const RECEIVED_INVITE_ROW = {
  ...BASE_INVITE_ROW,
  list: { ...MOCK_LIST, occasionTypeId: '00000000-0000-0000-0000-0000000000aa' },
  invitedByUser: { ...OWNER_USER, avatarImage: null },
}

function mockCountChain(total: number): void {
  const chain = {} as Record<string, unknown>
  chain.from = vi.fn().mockReturnValue(chain)
  chain.where = vi.fn().mockReturnValue(chain)
  chain.then = (resolve: (value: { count: number }[]) => unknown): unknown =>
    Promise.resolve([{ count: total }]).then(resolve)
  vi.mocked(db.select).mockReturnValue(chain as never)
}

function mockAcceptWrites(): void {
  mockInviteUpdate([
    {
      ...BASE_INVITE_ROW,
      inviteStatus: 'accepted',
      acceptedByUserId: INVITEE_USER.id,
      acceptedAt: new Date(),
    },
  ])
  mockEditorUpsert([{ ...EDITOR_MEMBERSHIP, id: '00000000-0000-0000-0000-00000000d200' }])
}

describe('POST /v1/collaborators/invites/preview', () => {
  const PREVIEW_PATH = '/v1/collaborators/invites/preview'

  beforeEach(() => {
    vi.clearAllMocks()
  })

  function postPreview(body: unknown = { token: RAW_TOKEN }): Promise<Response> {
    return apiRequest(PREVIEW_PATH, { method: 'POST', body })
  }

  it('returns 200 without auth with the list, the inviter public summary and the invited email', async () => {
    vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce(RECEIVED_INVITE_ROW)

    const response = await postPreview()

    const body = collaboratorsPreviewInviteResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(body.invite).toEqual({
      id: BASE_INVITE_ROW.id,
      list: {
        id: LIST_ID,
        title: MOCK_LIST.title,
        occasionTypeId: RECEIVED_INVITE_ROW.list.occasionTypeId,
      },
      inviter: { id: OWNER_USER.id, username: 'owner', avatar: null },
      invitedEmail: 'invitee@example.com',
      role: 'editor',
      createdAt: BASE_INVITE_ROW.createdAt,
      expiresAt: BASE_INVITE_ROW.inviteTokenExpiresAt,
    })
  })

  it('never sends the inviter email nor the token hash', async () => {
    vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce(RECEIVED_INVITE_ROW)

    const response = await postPreview()

    const raw = JSON.stringify(await response.json())
    expect(raw).not.toContain(OWNER_USER.email)
    expect(raw).not.toContain(RAW_TOKEN_HASH)
  })

  it('returns a null inviter once the inviter account is deleted', async () => {
    vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce({
      ...RECEIVED_INVITE_ROW,
      invitedByUser: { ...RECEIVED_INVITE_ROW.invitedByUser, deletedAt: new Date() },
    } as never)

    const response = await postPreview()

    const body = collaboratorsPreviewInviteResponseSchema.parse(await response.json())
    expect(body.invite.inviter).toBeNull()
  })

  it('returns 404 COLLAB_INVITE_NOT_FOUND for an unknown token', async () => {
    vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce(undefined)

    const response = await postPreview()

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(404)
    expect(body.code).toBe('COLLAB_INVITE_NOT_FOUND')
  })

  it.each(['accepted', 'declined', 'revoked'] as const)(
    'returns 409 COLLAB_INVITE_ALREADY_RESOLVED when the invite is %s',
    async (inviteStatus) => {
      vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce({
        ...RECEIVED_INVITE_ROW,
        inviteStatus,
      })

      const response = await postPreview()

      const body = (await response.json()) as { code: string }
      expect(response.status).toBe(409)
      expect(body.code).toBe('COLLAB_INVITE_ALREADY_RESOLVED')
    },
  )

  it('returns 410 COLLAB_INVITE_EXPIRED when the invite TTL has passed', async () => {
    vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce({
      ...RECEIVED_INVITE_ROW,
      inviteTokenExpiresAt: EXPIRED_INVITE_ROW.inviteTokenExpiresAt,
    })

    const response = await postPreview()

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(410)
    expect(body.code).toBe('COLLAB_INVITE_EXPIRED')
  })

  it.each([{}, { token: 'z'.repeat(64) }, { token: RAW_TOKEN, extra: 1 }])(
    'returns 422 for the body %j',
    async (body) => {
      const response = await postPreview(body)

      expect(response.status).toBe(422)
      expect(vi.mocked(db.query.listInvites.findFirst)).not.toHaveBeenCalled()
    },
  )
})

describe('GET /v1/collaborators/invites', () => {
  const MY_INVITES_PATH = '/v1/collaborators/invites'

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 200 with the pending invitations addressed to the caller, paginated', async () => {
    const token = await generateTestToken(INVITEE_USER.id)
    mockInviteeAuth({ ...INVITEE_USER, email: 'Invitee@Example.com' })
    vi.mocked(db.query.listInvites.findMany).mockResolvedValueOnce([RECEIVED_INVITE_ROW] as never)
    mockCountChain(3)

    const response = await apiRequest(`${MY_INVITES_PATH}?page=2&limit=1`, { token })

    const body = collaboratorsListInvitesResponseSchema.parse(await response.json())
    const findManyArgs = vi.mocked(db.query.listInvites.findMany).mock.calls[0]?.[0] as {
      limit: number
      offset: number
    }
    expect(response.status).toBe(200)
    expect(body.items).toHaveLength(1)
    expect(body.items[0]?.list.title).toBe(MOCK_LIST.title)
    expect(body.items[0]?.inviter?.username).toBe('owner')
    expect(body.pagination).toEqual({ page: 2, limit: 1, total: 3, totalPages: 3 })
    expect(findManyArgs.limit).toBe(1)
    expect(findManyArgs.offset).toBe(1)
  })

  it('returns 200 with an empty page when nothing is pending', async () => {
    const token = await generateTestToken(INVITEE_USER.id)
    mockInviteeAuth()
    mockCountChain(0)

    const response = await apiRequest(MY_INVITES_PATH, { token })

    const body = collaboratorsListInvitesResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(body.items).toEqual([])
    expect(body.pagination.total).toBe(0)
  })

  it('returns 403 EMAIL_NOT_VERIFIED before reading any invitation', async () => {
    const token = await generateTestToken(UNVERIFIED_USER.id)
    mockInviteeAuth(UNVERIFIED_USER)

    const response = await apiRequest(MY_INVITES_PATH, { token })

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(403)
    expect(body.code).toBe('EMAIL_NOT_VERIFIED')
    expect(vi.mocked(db.query.listInvites.findMany)).not.toHaveBeenCalled()
  })

  it('returns 422 when the limit is out of range', async () => {
    const token = await generateTestToken(INVITEE_USER.id)
    mockInviteeAuth()

    const response = await apiRequest(`${MY_INVITES_PATH}?limit=500`, { token })

    expect(response.status).toBe(422)
  })

  it('returns 401 without auth', async () => {
    const response = await apiRequest(MY_INVITES_PATH)

    expect(response.status).toBe(401)
  })
})

describe('POST /v1/collaborators/invites/:inviteId/accept', () => {
  const ACCEPT_BY_ID_PATH = `/v1/collaborators/invites/${BASE_INVITE_ROW.id}/accept`

  beforeEach(() => {
    vi.clearAllMocks()
  })

  async function postAccept(
    user: typeof INVITEE_USER = INVITEE_USER,
    path: string = ACCEPT_BY_ID_PATH,
  ): Promise<Response> {
    const token = await generateTestToken(user.id)
    mockInviteeAuth(user)
    return apiRequest(path, { method: 'POST', token })
  }

  it('returns 200, accepts the invite and creates the editor membership', async () => {
    vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce(BASE_INVITE_ROW)
    mockInviteListExists()
    mockAcceptWrites()
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce({
      ...INVITEE_USER,
      avatarImage: null,
    } as never)

    const response = await postAccept({ ...INVITEE_USER, email: 'INVITEE@example.com' })

    const body = collaboratorsAcceptInviteResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(body.invite.inviteStatus).toBe('accepted')
    expect(body.invite.listId).toBe(LIST_ID)
    expect(body.invite.user?.id).toBe(INVITEE_USER.id)
    expect(vi.mocked(db.insert)).toHaveBeenCalledOnce()
  })

  it('returns 404 COLLAB_INVITE_NOT_FOUND when the invite is addressed to another email', async () => {
    vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce({
      ...BASE_INVITE_ROW,
      invitedEmail: 'someone@example.com',
    })

    const response = await postAccept()

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(404)
    expect(body.code).toBe('COLLAB_INVITE_NOT_FOUND')
    expect(vi.mocked(db.update)).not.toHaveBeenCalled()
  })

  it('hides the state of an invite addressed to another email', async () => {
    vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce({
      ...EXPIRED_INVITE_ROW,
      invitedEmail: 'someone@example.com',
    })

    const response = await postAccept()

    const body = (await response.json()) as { code: string }
    expect(body.code).toBe('COLLAB_INVITE_NOT_FOUND')
  })

  it('returns 404 COLLAB_INVITE_NOT_FOUND for an unknown invite id', async () => {
    vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce(undefined)

    const response = await postAccept()

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(404)
    expect(body.code).toBe('COLLAB_INVITE_NOT_FOUND')
  })

  it('returns 404 COLLAB_INVITE_NOT_FOUND when the list no longer exists', async () => {
    vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce(BASE_INVITE_ROW)
    vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce(undefined)

    const response = await postAccept()

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(404)
    expect(body.code).toBe('COLLAB_INVITE_NOT_FOUND')
  })

  it('returns 409 COLLAB_INVITE_ALREADY_RESOLVED when the invite was declined', async () => {
    vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce({
      ...BASE_INVITE_ROW,
      inviteStatus: 'declined',
    })

    const response = await postAccept()

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(409)
    expect(body.code).toBe('COLLAB_INVITE_ALREADY_RESOLVED')
  })

  it('returns 409 COLLAB_INVITE_ALREADY_RESOLVED when a revoke wins the race', async () => {
    vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce(BASE_INVITE_ROW)
    mockInviteListExists()
    mockInviteUpdate([])

    const response = await postAccept()

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(409)
    expect(body.code).toBe('COLLAB_INVITE_ALREADY_RESOLVED')
    expect(vi.mocked(db.insert)).not.toHaveBeenCalled()
  })

  it('returns 410 COLLAB_INVITE_EXPIRED when the invite TTL has passed', async () => {
    vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce(EXPIRED_INVITE_ROW)

    const response = await postAccept()

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(410)
    expect(body.code).toBe('COLLAB_INVITE_EXPIRED')
  })

  it('returns 403 EMAIL_NOT_VERIFIED for an unverified caller', async () => {
    const response = await postAccept(UNVERIFIED_USER)

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(403)
    expect(body.code).toBe('EMAIL_NOT_VERIFIED')
    expect(vi.mocked(db.query.listInvites.findFirst)).not.toHaveBeenCalled()
  })

  it('returns 422 when the inviteId is not a uuid', async () => {
    const response = await postAccept(INVITEE_USER, '/v1/collaborators/invites/not-a-uuid/accept')

    expect(response.status).toBe(422)
  })

  it('returns 401 without auth', async () => {
    const response = await apiRequest(ACCEPT_BY_ID_PATH, { method: 'POST' })

    expect(response.status).toBe(401)
  })
})

describe('POST /v1/collaborators/invites/:inviteId/decline', () => {
  const DECLINE_BY_ID_PATH = `/v1/collaborators/invites/${BASE_INVITE_ROW.id}/decline`

  beforeEach(() => {
    vi.clearAllMocks()
  })

  async function postDecline(user: typeof INVITEE_USER = INVITEE_USER): Promise<Response> {
    const token = await generateTestToken(user.id)
    mockInviteeAuth(user)
    return apiRequest(DECLINE_BY_ID_PATH, { method: 'POST', token })
  }

  it('returns 204, marks the invite declined and creates no membership', async () => {
    vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce(BASE_INVITE_ROW)
    const setSpy = mockInviteUpdate([{ ...BASE_INVITE_ROW, inviteStatus: 'declined' }])

    const response = await postDecline()

    expect(response.status).toBe(204)
    expect(setSpy).toHaveBeenCalledExactlyOnceWith({ inviteStatus: 'declined' })
    expect(vi.mocked(db.insert)).not.toHaveBeenCalled()
  })

  it('returns 404 COLLAB_INVITE_NOT_FOUND when the invite is addressed to another email', async () => {
    vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce({
      ...BASE_INVITE_ROW,
      invitedEmail: 'someone@example.com',
    })

    const response = await postDecline()

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(404)
    expect(body.code).toBe('COLLAB_INVITE_NOT_FOUND')
    expect(vi.mocked(db.update)).not.toHaveBeenCalled()
  })

  it('returns 409 COLLAB_INVITE_ALREADY_RESOLVED when an accept wins the race', async () => {
    vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce(BASE_INVITE_ROW)
    mockInviteUpdate([])

    const response = await postDecline()

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(409)
    expect(body.code).toBe('COLLAB_INVITE_ALREADY_RESOLVED')
  })

  it('returns 410 COLLAB_INVITE_EXPIRED when the invite TTL has passed', async () => {
    vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce(EXPIRED_INVITE_ROW)

    const response = await postDecline()

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(410)
    expect(body.code).toBe('COLLAB_INVITE_EXPIRED')
  })

  it('returns 403 EMAIL_NOT_VERIFIED for an unverified caller', async () => {
    const response = await postDecline(UNVERIFIED_USER)

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(403)
    expect(body.code).toBe('EMAIL_NOT_VERIFIED')
  })

  it('returns 401 without auth', async () => {
    const response = await apiRequest(DECLINE_BY_ID_PATH, { method: 'POST' })

    expect(response.status).toBe(401)
  })
})

describe('POST /v1/lists/:id/collaborators/invites/:inviteId/resend', () => {
  const RESEND_PATH = `/v1/lists/${LIST_ID}/collaborators/invites/${BASE_INVITE_ROW.id}/resend`
  const COOLDOWN_MS = COLLAB_INVITE_RESEND_COOLDOWN_SECONDS * 1000

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(sendMail).mockResolvedValue({ isSuccess: true, messageId: 'message-1' })
  })

  async function postResend(): Promise<Response> {
    const token = await generateTestToken(OWNER_USER.id)
    mockOwnerAuth()
    mockListWithOwner()
    return apiRequest(RESEND_PATH, { method: 'POST', token })
  }

  it('returns 200, rotates the token, resets the 7-day expiry and emails the new link', async () => {
    const setSpy = mockInviteUpdate([{ ...BASE_INVITE_ROW, updatedAt: new Date() }])

    const before = Date.now()
    const response = await postResend()

    const json = (await response.json()) as { inviteToken: string }
    const body = collaboratorsResendInviteResponseSchema.parse(json)
    const rotation = setSpy.mock.calls[0]?.[0] as {
      inviteTokenHash: string
      inviteTokenExpiresAt: Date
    }
    const mail = await waitForSentMail()
    expect(response.status).toBe(200)
    expect(body.invite.id).toBe(BASE_INVITE_ROW.id)
    expect(body.invite.inviteStatus).toBe('pending')
    expect(json.inviteToken).not.toBe(RAW_TOKEN)
    expect(rotation.inviteTokenHash).toBe(sha256Hex(json.inviteToken))
    expect(rotation.inviteTokenExpiresAt.getTime() - before).toBeGreaterThanOrEqual(SEVEN_DAYS_MS)
    expect(rotation.inviteTokenExpiresAt.getTime() - before).toBeLessThan(
      SEVEN_DAYS_MS + ONE_MINUTE_MS,
    )
    expect(mail.to).toBe('invitee@example.com')
    expect(mail.html).toContain(`href="${WEB_APP_URL}/invites/accept#token=${json.inviteToken}"`)
    expect(logger.info).toHaveBeenCalledWith(
      { ownerId: OWNER_USER.id, listId: LIST_ID, inviteId: BASE_INVITE_ROW.id },
      'Collaborator invite resent',
    )
  })

  it('returns 429 COLLAB_INVITE_RESEND_TOO_SOON with the remaining delay inside the cooldown', async () => {
    mockInviteUpdate([])
    const lastSentAt = new Date(Date.now() - 60_000)
    vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce({
      ...BASE_INVITE_ROW,
      updatedAt: lastSentAt,
    })

    const response = await postResend()

    const body = (await response.json()) as {
      code: string
      metadata: { retryAfterSeconds: number }
    }
    expect(response.status).toBe(429)
    expect(body.code).toBe('COLLAB_INVITE_RESEND_TOO_SOON')
    expect(body.metadata.retryAfterSeconds).toBeGreaterThan(0)
    expect(body.metadata.retryAfterSeconds).toBeLessThanOrEqual((COOLDOWN_MS - 60_000) / 1000)
    expect(sendMail).not.toHaveBeenCalled()
  })

  it('returns 404 COLLAB_INVITE_NOT_FOUND when the invite does not exist on this list', async () => {
    mockInviteUpdate([])
    vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce(undefined)

    const response = await postResend()

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(404)
    expect(body.code).toBe('COLLAB_INVITE_NOT_FOUND')
  })

  it.each(['accepted', 'declined', 'revoked'] as const)(
    'returns 409 COLLAB_INVITE_ALREADY_RESOLVED when the invite is %s',
    async (inviteStatus) => {
      mockInviteUpdate([])
      vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce({
        ...BASE_INVITE_ROW,
        inviteStatus,
      })

      const response = await postResend()

      const body = (await response.json()) as { code: string }
      expect(response.status).toBe(409)
      expect(body.code).toBe('COLLAB_INVITE_ALREADY_RESOLVED')
      expect(sendMail).not.toHaveBeenCalled()
    },
  )

  it('returns 200 for an expired invite: only the token and the 7-day expiry are rotated', async () => {
    const setSpy = mockInviteUpdate([{ ...EXPIRED_INVITE_ROW, updatedAt: new Date() }])

    const before = Date.now()
    const response = await postResend()

    const json = (await response.json()) as { inviteToken: string }
    const body = collaboratorsResendInviteResponseSchema.parse(json)
    const rotation = setSpy.mock.calls[0]?.[0] as {
      inviteTokenHash: string
      inviteTokenExpiresAt: Date
    }
    expect(response.status).toBe(200)
    expect(body.invite.inviteStatus).toBe('pending')
    expect(Object.keys(rotation).sort()).toEqual(['inviteTokenExpiresAt', 'inviteTokenHash'])
    expect(rotation.inviteTokenHash).toBe(sha256Hex(json.inviteToken))
    expect(rotation.inviteTokenExpiresAt.getTime() - before).toBeGreaterThanOrEqual(SEVEN_DAYS_MS)
    expect((await waitForSentMail()).html).toContain(`#token=${json.inviteToken}`)
  })

  it('lets an expired invite skip the cooldown and keeps the cooldown for a live pending one', async () => {
    mockInviteUpdate([{ ...BASE_INVITE_ROW, updatedAt: new Date() }])

    await postResend()

    const { sql } = dialect.sqlToQuery(firstUpdateWhere())
    expect(sql).toContain('"invite_status" = $')
    expect(sql).toMatch(
      /\("list_invites"\."invite_token_expires_at" <= \$\d+ or "list_invites"\."updated_at" <= \$\d+\)/,
    )
  })

  it('returns 409 COLLAB_ALREADY_MEMBER when the list has an editor, without rotating the token', async () => {
    vi.mocked(db.query.listUsers.findFirst).mockResolvedValueOnce(EDITOR_MEMBERSHIP)

    const response = await postResend()

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(409)
    expect(body.code).toBe('COLLAB_ALREADY_MEMBER')
    expect(vi.mocked(db.update)).not.toHaveBeenCalled()
    expect(sendMail).not.toHaveBeenCalled()
  })

  it('returns 409 COLLAB_ALREADY_MEMBER and rolls the rotation back when another invitation is active on the list', async () => {
    mockInviteUpdate([{ ...EXPIRED_INVITE_ROW, updatedAt: new Date() }])
    vi.mocked(db.query.listInvites.findFirst).mockResolvedValueOnce(OTHER_ACTIVE_INVITE as never)

    const response = await postResend()

    const body = (await response.json()) as { code: string }
    const [lockSpy] = listLockSpies()
    expect(response.status).toBe(409)
    expect(body.code).toBe('COLLAB_ALREADY_MEMBER')
    expect(lockSpy?.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(db.update).mock.invocationCallOrder[0] ?? -Infinity,
    )
    expect(listInviteFindFirstWhere(0).params).toContain(BASE_INVITE_ROW.id)
    await expect(vi.mocked(db.transaction).mock.results[0]?.value).rejects.toThrow(
      'List already has an active invitation',
    )
    expect(sendMail).not.toHaveBeenCalled()
  })

  it('returns 403 when the editor calls resend', async () => {
    const token = await generateTestToken(INVITEE_USER.id)
    mockInviteeAuth()
    mockListWithOwnerAndEditor()

    const response = await apiRequest(RESEND_PATH, { method: 'POST', token })

    expect(response.status).toBe(403)
    expect(vi.mocked(db.update)).not.toHaveBeenCalled()
  })

  it('returns 404 when a non-member calls resend', async () => {
    const token = await generateTestToken(INVITEE_USER.id)
    mockInviteeAuth()
    mockListWithOwner()

    const response = await apiRequest(RESEND_PATH, { method: 'POST', token })

    expect(response.status).toBe(404)
    expect(vi.mocked(db.update)).not.toHaveBeenCalled()
  })

  it('returns 422 when the inviteId is not a uuid', async () => {
    const token = await generateTestToken(OWNER_USER.id)
    mockOwnerAuth()

    const response = await apiRequest(
      `/v1/lists/${LIST_ID}/collaborators/invites/not-a-uuid/resend`,
      {
        method: 'POST',
        token,
      },
    )

    expect(response.status).toBe(422)
  })

  it('returns 401 without auth', async () => {
    const response = await apiRequest(RESEND_PATH, { method: 'POST' })

    expect(response.status).toBe(401)
  })
})

describe('resolveInviteStatus', () => {
  const NOW = new Date('2026-06-01T12:00:00.000Z')

  it.each([
    ['pending', new Date(NOW.getTime() + 1), 'pending'],
    ['pending', NOW, 'expired'],
    ['pending', new Date(NOW.getTime() - 1), 'expired'],
    ['accepted', new Date(NOW.getTime() - 1), 'accepted'],
    ['declined', new Date(NOW.getTime() - 1), 'declined'],
    ['revoked', new Date(NOW.getTime() - 1), 'revoked'],
  ] as const)(
    'resolves a stored %s invite expiring at %s to %s',
    (inviteStatus, inviteTokenExpiresAt, expected) => {
      expect(resolveInviteStatus({ inviteStatus, inviteTokenExpiresAt }, NOW)).toBe(expected)
    },
  )
})
