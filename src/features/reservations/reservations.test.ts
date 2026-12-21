import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { env } from '../../config/env.js'
import { db } from '../../db/client.js'
import { apiRequest } from '../../shared/test/api-request.js'
import { generateTestToken, makeAccessTokenEntry } from '../../shared/test/auth.js'
import { ErrorCode, ItemStatuses, ListVisibilities } from '@keimelion/sdk/enums'
import type { ListVisibility, UserRole } from '@keimelion/sdk/enums'
import { hashSha256Hex } from '../../shared/utils/hash.js'
import { logger } from '../../shared/utils/logger.js'
import { sendMail } from '../../shared/mail/mail.sender.js'
import { makeAdminUser } from '../../shared/test/fixtures/users.js'
import { toReservationDetail } from '../../shared/types/reservation.js'
import { toReservationSummary } from './reservations.types.js'
import {
  extractReservationToken,
  generateReservationToken,
  isReservationTokenMatch,
} from './reservations.token.js'
import { RESERVER_NAME_MAX_LENGTH } from '../../db/entities/reservations/reservations.schema.js'
import { ANONYMIZED_RESERVER_NAME } from '../../db/entities/reservations/reservations.repository.js'
import type { ListItem } from '../../db/entities/list-items/list-items.schema.js'
import type { Reservation } from '../../db/entities/reservations/reservations.schema.js'
import {
  reservationsCreateResponseSchema,
  reservationsGetResponseSchema,
} from '@keimelion/sdk/schemas'

vi.mock('../../shared/mail/mail.sender.js', () => ({ sendMail: vi.fn() }))

vi.mock('../../shared/utils/logger.js', () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}))

const AUTH_USER = {
  id: '00000000-0000-0000-0000-000000000001',
  email: 'reserver@example.com',
  username: 'reserver',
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
  emailVerifiedAt: new Date('2024-01-02'),
  passwordResetTokenHash: null,
  passwordResetTokenExpiresAt: null,
  lastActiveAt: null,
  activatedAt: new Date('2024-01-01'),
  userStatus: 'active' as const,
  deletedAt: null,
  bannedAt: null,
  banReason: null,
  createdAt: new Date('2024-01-01'),
  updatedAt: new Date('2024-01-01'),
}

const OWNER_USER_ID = '00000000-0000-0000-0000-000000000002'
const LIST_ID = '00000000-0000-0000-0000-000000000010'
const ITEM_ID = '00000000-0000-0000-0000-000000000020'
const LIST_ITEM_ID = '00000000-0000-0000-0000-000000000030'
const RESERVATION_ID = '00000000-0000-0000-0000-000000000040'
const OTHER_USER_ID = '00000000-0000-0000-0000-00000000aaaa'
const SOURCE_URL = 'https://shop-b.example.com/catalog-item'
const AFFILIATE_URL = 'https://shop-b.example.com/catalog-item?tag=keimelion-21'
const CUSTOM_URL = 'https://shop-a.example.com/my-pick'
const WEB_APP_URL = 'https://app.keimelion.test'
const MAIL_SENT = { isSuccess: true as const, messageId: 'message-1' }
const RESERVATION_TOKEN_REGEX = /^rsv_[A-Za-z0-9_-]{43}$/
const ANONYMOUS_TOKEN = 'rsv_testAnonymousReservationToken00000000000000'
const ANONYMOUS_TOKEN_HASH = hashSha256Hex(ANONYMOUS_TOKEN)

const OWNER_USER = makeAdminUser({
  id: OWNER_USER_ID,
  email: 'owner@example.com',
  username: 'owner',
  role: 'user',
})

const SELF_RESERVATION: Reservation = {
  id: RESERVATION_ID,
  listItemId: LIST_ITEM_ID,
  userId: AUTH_USER.id,
  reserverName: null,
  reserverEmail: null,
  anonymousTokenHash: null,
  reserverLocale: null,
  quantityBooked: 1,
  createdAt: new Date('2024-02-01'),
  updatedAt: new Date('2024-02-01'),
}

const ANONYMOUS_RESERVATION: Reservation = {
  ...SELF_RESERVATION,
  userId: null,
  reserverName: 'Aunt Marie',
  reserverEmail: 'aunt.marie@example.com',
  anonymousTokenHash: ANONYMOUS_TOKEN_HASH,
}

const PURGED_ANONYMOUS_RESERVATION: Reservation = {
  ...ANONYMOUS_RESERVATION,
  reserverName: ANONYMIZED_RESERVER_NAME,
  reserverEmail: null,
  anonymousTokenHash: null,
  reserverLocale: null,
}

const PROXY_RESERVATION: Reservation = {
  ...SELF_RESERVATION,
  userId: null,
  reserverName: 'Grandpa Joe',
  reserverEmail: 'grandpa@example.com',
}

const MOCK_LIST = {
  id: LIST_ID,
  occasionTypeId: null,
  eventDate: null,
  title: 'My Wishlist',
  slug: 'my-wishlist',
  description: null,
  visibility: ListVisibilities.PUBLIC as ListVisibility,
  isInspiration: false,
  personalNote: null,
  createdAt: new Date('2024-01-01'),
  updatedAt: new Date('2024-01-01'),
}

const OWNER_COLLABORATOR = {
  id: '00000000-0000-0000-0000-000000000050',
  listId: LIST_ID,
  userId: OWNER_USER_ID,
  role: 'owner' as const,
  createdAt: new Date('2024-01-01'),
  updatedAt: new Date('2024-01-01'),
}

const MOCK_LIST_ITEM: ListItem = {
  id: LIST_ITEM_ID,
  listId: LIST_ID,
  itemId: ITEM_ID,
  quantityDesired: 3,
  sortOrder: null,
  creatorNote: null,
  customName: null,
  customUrl: null,
  addedByUserId: null,
  createdAt: new Date('2024-01-01'),
  updatedAt: new Date('2024-01-01'),
}

const ACCESS_TOKEN_ENTRY = makeAccessTokenEntry(AUTH_USER.id)

function mockAuth(): void {
  vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(ACCESS_TOKEN_ENTRY)
  vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(AUTH_USER)
}

function mockListItemLookup(listItem: typeof MOCK_LIST_ITEM = MOCK_LIST_ITEM): void {
  vi.mocked(db.query.listItems.findFirst).mockResolvedValueOnce(listItem)
}

function mockListWithOwnerLookup(
  options: {
    ownerUserId?: string
    editorUserId?: string
    visibility?: ListVisibility
    ownerBannedAt?: Date
    ownerRole?: UserRole
    isInspiration?: boolean
  } = {},
): void {
  const ownerUserId = options.ownerUserId ?? OWNER_USER_ID
  const ownerUser = {
    ...OWNER_USER,
    id: ownerUserId,
    role: options.ownerRole ?? OWNER_USER.role,
    bannedAt: options.ownerBannedAt ?? null,
    avatarImage: null,
  }
  const owner = { ...OWNER_COLLABORATOR, userId: ownerUserId, user: ownerUser }
  const editor =
    options.editorUserId === undefined
      ? []
      : [{ ...OWNER_COLLABORATOR, role: 'editor' as const, userId: options.editorUserId }]
  const list = {
    ...MOCK_LIST,
    visibility: options.visibility ?? MOCK_LIST.visibility,
    isInspiration: options.isInspiration ?? MOCK_LIST.isInspiration,
    listUsers: [owner, ...editor],
    listTags: [],
  }
  vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce(list)
}

/**
 * Mocks the SELECT ... FOR UPDATE chain used by the service inside the transaction.
 */
function mockSelectForUpdateListItem(): void {
  const forMock = vi.fn().mockResolvedValueOnce([MOCK_LIST_ITEM])
  const whereMock = vi.fn().mockReturnValueOnce({ for: forMock })
  const fromMock = vi.fn().mockReturnValueOnce({ where: whereMock })
  vi.mocked(db.select).mockReturnValueOnce({ from: fromMock } as never)
}

function mockLockedListItem(reservedTotal = 0): void {
  mockSelectForUpdateListItem()
  const whereMock = vi.fn().mockResolvedValueOnce([{ total: reservedTotal }])
  const fromMock = vi.fn().mockReturnValueOnce({ where: whereMock })
  vi.mocked(db.select).mockReturnValueOnce({ from: fromMock } as never)
}

function mockSelectForUpdateReservation(reservation: unknown): void {
  const forMock = vi.fn().mockResolvedValueOnce([reservation])
  const whereMock = vi.fn().mockReturnValueOnce({ for: forMock })
  const fromMock = vi.fn().mockReturnValueOnce({ where: whereMock })
  vi.mocked(db.select).mockReturnValueOnce({ from: fromMock } as never)
}

function mockFindExistingReservation(reservation: unknown): void {
  vi.mocked(db.query.reservations.findFirst).mockResolvedValueOnce(reservation as never)
}

function mockUpsertReservation(reservation: unknown): void {
  vi.mocked(db.insert).mockReturnValueOnce({
    values: vi.fn().mockReturnValueOnce({
      onConflictDoUpdate: vi.fn().mockReturnValueOnce({
        returning: vi.fn().mockResolvedValueOnce([reservation]),
      }),
    }),
  } as never)
}

function mockDeleteReservation(reservation: unknown): void {
  vi.mocked(db.delete).mockReturnValueOnce({
    where: vi.fn().mockReturnValueOnce({
      returning: vi.fn().mockResolvedValueOnce([reservation]),
    }),
  } as never)
}

function mockInsertNamedReservation(reservation: unknown): ReturnType<typeof vi.fn> {
  const valuesMock = vi.fn().mockReturnValueOnce({
    returning: vi.fn().mockResolvedValueOnce([reservation]),
  })
  vi.mocked(db.insert).mockReturnValueOnce({ values: valuesMock } as never)
  return valuesMock
}

function mockOwnerLookup(ownerUserId: string = OWNER_USER_ID): void {
  vi.mocked(db.query.listItems.findFirst).mockResolvedValueOnce({
    id: LIST_ITEM_ID,
    list: { id: LIST_ID, listUsers: [{ userId: ownerUserId }] },
  } as never)
}

function mockHydratedReservation(
  reservation: Reservation,
  visibility: ListVisibility = MOCK_LIST.visibility,
  ownerBannedAt: Date | null = null,
): void {
  vi.mocked(db.query.reservations.findFirst).mockResolvedValueOnce({
    ...reservation,
    listItem: {
      ...MOCK_LIST_ITEM,
      item: {
        id: ITEM_ID,
        name: 'Catalog Item',
        description: null,
        imageId: null,
        image: null,
        createdByUserId: null,
        createdAt: new Date('2024-01-01'),
        updatedAt: new Date('2024-01-01'),
      },
      list: {
        ...MOCK_LIST,
        visibility,
        listUsers: [
          {
            ...OWNER_COLLABORATOR,
            user: { ...OWNER_USER, bannedAt: ownerBannedAt, avatarImage: null },
          },
        ],
      },
    },
  } as never)
}

function mockCancelTransaction(
  reservation: Reservation,
  ownerUserId: string = OWNER_USER_ID,
): void {
  mockSelectForUpdateReservation(reservation)
  mockOwnerLookup(ownerUserId)
  mockSelectForUpdateListItem()
  mockDeleteReservation(reservation)
}

function expectLoggedEvent(event: string): void {
  expect(vi.mocked(logger.info)).toHaveBeenCalledWith(expect.objectContaining({ event }))
}

function expectNotLoggedEvent(event: string): void {
  expect(vi.mocked(logger.info)).not.toHaveBeenCalledWith(expect.objectContaining({ event }))
}

interface ReservationActionBody {
  reservation: {
    id: string
    userId: string | null
    reserverName: string | null
    reserverEmail: string | null
    quantityBooked: number
  }
  listItem: { quantityReservedTotal: number; itemStatus: string }
  token?: string
}

interface ApiErrorBody {
  code: string
  metadata: { issues?: { path: string }[] }
}

interface EmailShopLinks {
  customUrl?: string | null
  sources?: { sourceUrl: string | null; affiliateUrl: string | null }[]
}

function mockEmailListItemLookup(links: EmailShopLinks = {}): void {
  vi.mocked(db.query.listItems.findFirst).mockResolvedValueOnce({
    customName: null,
    customUrl: links.customUrl ?? null,
    item: {
      name: 'Catalog Item',
      sources: links.sources ?? [{ sourceUrl: SOURCE_URL, affiliateUrl: null }],
    },
    list: { title: MOCK_LIST.title, slug: MOCK_LIST.slug },
  } as never)
}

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

function mockAnonymousCreate(): ReturnType<typeof vi.fn> {
  mockListItemLookup()
  mockListWithOwnerLookup()
  mockLockedListItem()
  mockFindExistingReservation(undefined)
  const valuesMock = mockInsertNamedReservation(ANONYMOUS_RESERVATION)
  return valuesMock
}

async function postReservation(body: Record<string, unknown>, token?: string): Promise<Response> {
  if (token === undefined) return apiRequest('/v1/reservations', { method: 'POST', body })
  return apiRequest('/v1/reservations', { method: 'POST', token, body })
}

describe('POST /v1/reservations', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('authenticated self reservation', () => {
    it('returns 201 when a new reservation is created and marks item reserved when full', async () => {
      const token = await generateTestToken(AUTH_USER.id)
      mockAuth()
      mockListItemLookup()
      mockListWithOwnerLookup()
      mockLockedListItem()
      mockFindExistingReservation(undefined)
      mockUpsertReservation({ ...SELF_RESERVATION, quantityBooked: 3 })

      const response = await postReservation({ listItemId: LIST_ITEM_ID, quantityBooked: 3 }, token)

      const body = (await response.json()) as ReservationActionBody
      reservationsCreateResponseSchema.parse(body)
      expect(response.status).toBe(201)
      expect(body.reservation.id).toBe(RESERVATION_ID)
      expect(body.reservation.userId).toBe(AUTH_USER.id)
      expect(body.reservation.quantityBooked).toBe(3)
      expect(body.listItem.quantityReservedTotal).toBe(3)
      expect(body.listItem.itemStatus).toBe(ItemStatuses.RESERVED)
      expect(vi.mocked(db.update)).not.toHaveBeenCalled()
      expect(body).not.toHaveProperty('token')
    })

    it('returns 200 and leaves status available when the upsert updates an existing reservation', async () => {
      const token = await generateTestToken(AUTH_USER.id)
      mockAuth()
      mockListItemLookup()
      mockListWithOwnerLookup()
      mockLockedListItem(2)
      mockFindExistingReservation({ ...SELF_RESERVATION, quantityBooked: 2 })
      mockUpsertReservation({ ...SELF_RESERVATION, quantityBooked: 1 })

      const response = await postReservation({ listItemId: LIST_ITEM_ID, quantityBooked: 1 }, token)

      const body = (await response.json()) as ReservationActionBody
      expect(response.status).toBe(200)
      expect(body.reservation.quantityBooked).toBe(1)
      expect(body.listItem.quantityReservedTotal).toBe(1)
      expect(body.listItem.itemStatus).toBe(ItemStatuses.AVAILABLE)
    })

    it('returns 201 when the caller is the list owner (owner self-reserve is allowed)', async () => {
      const token = await generateTestToken(AUTH_USER.id)
      mockAuth()
      mockListItemLookup()
      mockListWithOwnerLookup({ ownerUserId: AUTH_USER.id })
      mockLockedListItem()
      mockFindExistingReservation(undefined)
      mockUpsertReservation(SELF_RESERVATION)

      const response = await postReservation({ listItemId: LIST_ITEM_ID, quantityBooked: 1 }, token)

      const body = (await response.json()) as ReservationActionBody
      expect(response.status).toBe(201)
      expect(body.reservation.userId).toBe(AUTH_USER.id)
      expect(body).not.toHaveProperty('token')
    })

    it('returns 201 when the caller is an editor of the list', async () => {
      const token = await generateTestToken(AUTH_USER.id)
      mockAuth()
      mockListItemLookup()
      mockListWithOwnerLookup({ editorUserId: AUTH_USER.id })
      mockLockedListItem()
      mockFindExistingReservation(undefined)
      mockUpsertReservation(SELF_RESERVATION)

      const response = await postReservation({ listItemId: LIST_ITEM_ID, quantityBooked: 1 }, token)

      expect(response.status).toBe(201)
    })

    it('returns 409 when adding this reservation would exceed the remaining capacity', async () => {
      const token = await generateTestToken(AUTH_USER.id)
      mockAuth()
      mockListItemLookup()
      mockListWithOwnerLookup()
      mockLockedListItem(2)
      mockFindExistingReservation(undefined)

      const response = await postReservation({ listItemId: LIST_ITEM_ID, quantityBooked: 2 }, token)

      const body = (await response.json()) as ApiErrorBody
      expect(response.status).toBe(409)
      expect(body.code).toBe(ErrorCode.CONFLICT)
    })

    it('returns 422 RESERVATION_INCONSISTENT_INTENT when a non-owner passes reserverName', async () => {
      const token = await generateTestToken(AUTH_USER.id)
      mockAuth()
      mockListItemLookup()
      mockListWithOwnerLookup()

      const response = await postReservation(
        { listItemId: LIST_ITEM_ID, quantityBooked: 1, reserverName: 'Someone' },
        token,
      )

      const body = (await response.json()) as ApiErrorBody
      expect(response.status).toBe(422)
      expect(body.code).toBe(ErrorCode.RESERVATION_INCONSISTENT_INTENT)
    })

    it('returns 422 RESERVATION_INCONSISTENT_INTENT when an editor passes reserverName', async () => {
      const token = await generateTestToken(AUTH_USER.id)
      mockAuth()
      mockListItemLookup()
      mockListWithOwnerLookup({ editorUserId: AUTH_USER.id })

      const response = await postReservation(
        { listItemId: LIST_ITEM_ID, quantityBooked: 1, reserverName: 'Someone' },
        token,
      )

      const body = (await response.json()) as ApiErrorBody
      expect(response.status).toBe(422)
      expect(body.code).toBe(ErrorCode.RESERVATION_INCONSISTENT_INTENT)
    })
  })

  describe('owner proxy reservation', () => {
    it('returns 201 without a token, stores reserver identity and emits an audit log', async () => {
      const token = await generateTestToken(AUTH_USER.id)
      mockAuth()
      mockListItemLookup()
      mockListWithOwnerLookup({ ownerUserId: AUTH_USER.id })
      mockLockedListItem()
      mockFindExistingReservation(undefined)
      const valuesMock = mockInsertNamedReservation(PROXY_RESERVATION)

      const response = await postReservation(
        {
          listItemId: LIST_ITEM_ID,
          quantityBooked: 1,
          reserverName: '  Grandpa Joe  ',
          reserverEmail: 'Grandpa@Example.com',
        },
        token,
      )

      const body = (await response.json()) as ReservationActionBody
      reservationsCreateResponseSchema.parse(body)
      expect(response.status).toBe(201)
      expect(body).not.toHaveProperty('token')
      expect(body.reservation.userId).toBeNull()
      expect(body.reservation.reserverName).toBe('Grandpa Joe')
      expect(valuesMock).toHaveBeenCalledWith({
        listItemId: LIST_ITEM_ID,
        quantityBooked: 1,
        reserverName: 'Grandpa Joe',
        reserverEmail: 'grandpa@example.com',
        anonymousTokenHash: null,
        reserverLocale: null,
      })
      expectLoggedEvent('owner_proxy_create_reservation')
      expect(sendMail).not.toHaveBeenCalled()
    })

    it('returns 409 when a reservation with the same normalised name or email already exists', async () => {
      const token = await generateTestToken(AUTH_USER.id)
      mockAuth()
      mockListItemLookup()
      mockListWithOwnerLookup({ ownerUserId: AUTH_USER.id })
      mockLockedListItem()
      mockFindExistingReservation(ANONYMOUS_RESERVATION)

      const response = await postReservation(
        { listItemId: LIST_ITEM_ID, quantityBooked: 1, reserverName: 'aunt marie' },
        token,
      )

      const body = (await response.json()) as ApiErrorBody
      expect(response.status).toBe(409)
      expect(body.code).toBe(ErrorCode.CONFLICT)
      expect(vi.mocked(db.insert)).not.toHaveBeenCalled()
    })
  })

  describe('anonymous reservation', () => {
    it('returns 201 with a one-time rsv_ token whose sha256 is the stored hash', async () => {
      mockListItemLookup()
      mockListWithOwnerLookup()
      mockLockedListItem()
      mockFindExistingReservation(undefined)
      const valuesMock = mockInsertNamedReservation(ANONYMOUS_RESERVATION)

      const response = await postReservation({
        listItemId: LIST_ITEM_ID,
        quantityBooked: 1,
        reserverName: 'Aunt Marie',
        reserverEmail: 'AUNT.MARIE@example.com',
      })

      const body = (await response.json()) as ReservationActionBody
      reservationsCreateResponseSchema.parse(body)
      expect(response.status).toBe(201)
      expect(body.token).toMatch(RESERVATION_TOKEN_REGEX)
      expect(body.reservation.userId).toBeNull()
      expect(body.reservation).not.toHaveProperty('anonymousTokenHash')
      const insertedValues = valuesMock.mock.calls[0]?.[0] as Record<string, unknown>
      expect(insertedValues.anonymousTokenHash).toBe(hashSha256Hex(body.token ?? ''))
      expect(insertedValues.reserverEmail).toBe('aunt.marie@example.com')
      expect(insertedValues.reserverName).toBe('Aunt Marie')
    })

    it('emails the guest a confirmation in the reservation language, with manage, shop and signup links', async () => {
      vi.mocked(sendMail).mockResolvedValue(MAIL_SENT)
      const valuesMock = mockAnonymousCreate()
      mockEmailListItemLookup()

      const response = await apiRequest('/v1/reservations', {
        method: 'POST',
        headers: { 'Accept-Language': 'en-GB,en;q=0.9' },
        body: {
          listItemId: LIST_ITEM_ID,
          quantityBooked: 1,
          reserverName: 'Aunt Marie',
          reserverEmail: 'aunt.marie@example.com',
        },
      })

      const body = (await response.json()) as ReservationActionBody
      const mail = await waitForSentMail()
      const manageUrl = `${WEB_APP_URL}/r/${RESERVATION_ID}#token=${body.token ?? ''}`
      expect(response.status).toBe(201)
      expect(mail.to).toBe('aunt.marie@example.com')
      expect(mail.subject).toBe("It's reserved: Catalog Item")
      expect(mail.html).toContain(`href="${manageUrl}"`)
      expect(mail.html).toContain('banner-reservation.png')
      expect(mail.text).toContain('“My Wishlist”')
      expect(mail.text).toContain(SOURCE_URL)
      expect(mail.text).toContain(`${WEB_APP_URL}/auth/signup`)
      expect(mail.text).not.toContain('?token=')
      expect(valuesMock.mock.calls[0]?.[0]).toMatchObject({ reserverLocale: 'en' })
    })

    it('never persists the plaintext token it emails', async () => {
      vi.mocked(sendMail).mockResolvedValue(MAIL_SENT)
      const valuesMock = mockAnonymousCreate()
      mockEmailListItemLookup()

      const response = await postReservation({
        listItemId: LIST_ITEM_ID,
        quantityBooked: 1,
        reserverName: 'Aunt Marie',
        reserverEmail: 'aunt.marie@example.com',
      })

      const body = (await response.json()) as ReservationActionBody
      const mail = await waitForSentMail()
      expect(mail.text).toContain(`#token=${body.token ?? ''}`)
      expect(JSON.stringify(valuesMock.mock.calls)).not.toContain(body.token)
    })

    it('emails the guest in French without an Accept-Language header', async () => {
      vi.mocked(sendMail).mockResolvedValue(MAIL_SENT)
      const valuesMock = mockAnonymousCreate()
      mockEmailListItemLookup({ sources: [] })

      await postReservation({
        listItemId: LIST_ITEM_ID,
        quantityBooked: 1,
        reserverName: 'Aunt Marie',
        reserverEmail: 'aunt.marie@example.com',
      })

      const mail = await waitForSentMail()
      expect(mail.subject).toBe("C'est réservé : Catalog Item")
      expect(mail.text).not.toContain('boutique')
      expect(valuesMock.mock.calls[0]?.[0]).toMatchObject({ reserverLocale: 'fr' })
    })

    it('links the list item customUrl over the catalog source', async () => {
      vi.mocked(sendMail).mockResolvedValue(MAIL_SENT)
      mockAnonymousCreate()
      mockEmailListItemLookup({ customUrl: CUSTOM_URL })

      await postReservation({
        listItemId: LIST_ITEM_ID,
        quantityBooked: 1,
        reserverName: 'Aunt Marie',
        reserverEmail: 'aunt.marie@example.com',
      })

      const mail = await waitForSentMail()
      expect(mail.text).toContain(CUSTOM_URL)
      expect(mail.text).not.toContain(SOURCE_URL)
    })

    it('links the source affiliate URL over its raw URL', async () => {
      vi.mocked(sendMail).mockResolvedValue(MAIL_SENT)
      mockAnonymousCreate()
      mockEmailListItemLookup({ sources: [{ sourceUrl: SOURCE_URL, affiliateUrl: AFFILIATE_URL }] })

      await postReservation({
        listItemId: LIST_ITEM_ID,
        quantityBooked: 1,
        reserverName: 'Aunt Marie',
        reserverEmail: 'aunt.marie@example.com',
      })

      const mail = await waitForSentMail()
      expect(mail.text).toContain(AFFILIATE_URL)
    })

    it('sends no email when the guest leaves no email address', async () => {
      mockAnonymousCreate()

      const response = await postReservation({
        listItemId: LIST_ITEM_ID,
        quantityBooked: 1,
        reserverName: 'Aunt Marie',
      })

      expect(response.status).toBe(201)
      expect(sendMail).not.toHaveBeenCalled()
      expect(vi.mocked(db.query.listItems.findFirst)).toHaveBeenCalledOnce()
    })

    it('still returns 201 with the token when the confirmation email fails', async () => {
      vi.mocked(sendMail).mockResolvedValueOnce({ isSuccess: false, reason: 'provider_error' })
      mockAnonymousCreate()
      mockEmailListItemLookup()

      const response = await postReservation({
        listItemId: LIST_ITEM_ID,
        quantityBooked: 1,
        reserverName: 'Aunt Marie',
        reserverEmail: 'aunt.marie@example.com',
      })

      const body = (await response.json()) as ReservationActionBody
      expect(response.status).toBe(201)
      expect(body.token).toMatch(RESERVATION_TOKEN_REGEX)
      await vi.waitFor(() => {
        expect(vi.mocked(logger.warn)).toHaveBeenCalledWith({
          event: 'reservation_confirmation_email_failed',
          reason: 'provider_error',
        })
      })
    })

    it('returns 422 RESERVATION_REQUIRES_RESERVER_NAME when reserverName is missing', async () => {
      mockListItemLookup()
      mockListWithOwnerLookup()

      const response = await postReservation({ listItemId: LIST_ITEM_ID, quantityBooked: 1 })

      const body = (await response.json()) as ApiErrorBody
      expect(response.status).toBe(422)
      expect(body.code).toBe(ErrorCode.RESERVATION_REQUIRES_RESERVER_NAME)
    })

    it('treats an explicit null reserverName as absent', async () => {
      mockListItemLookup()
      mockListWithOwnerLookup()

      const response = await postReservation({
        listItemId: LIST_ITEM_ID,
        quantityBooked: 1,
        reserverName: null,
        reserverEmail: null,
      })

      const body = (await response.json()) as ApiErrorBody
      expect(response.status).toBe(422)
      expect(body.code).toBe(ErrorCode.RESERVATION_REQUIRES_RESERVER_NAME)
    })

    it('returns 409 when a reservation with the same normalised name or email already exists', async () => {
      mockListItemLookup()
      mockListWithOwnerLookup()
      mockLockedListItem()
      mockFindExistingReservation(ANONYMOUS_RESERVATION)

      const response = await postReservation({
        listItemId: LIST_ITEM_ID,
        quantityBooked: 1,
        reserverName: 'aunt marie',
      })

      const body = (await response.json()) as ApiErrorBody
      expect(response.status).toBe(409)
      expect(body.code).toBe(ErrorCode.CONFLICT)
      expect(vi.mocked(db.insert)).not.toHaveBeenCalled()
    })

    it('returns 409 when the anonymous reservation would overbook the item', async () => {
      mockListItemLookup()
      mockListWithOwnerLookup()
      mockLockedListItem(3)
      mockFindExistingReservation(undefined)

      const response = await postReservation({
        listItemId: LIST_ITEM_ID,
        quantityBooked: 1,
        reserverName: 'Aunt Marie',
      })

      const body = (await response.json()) as ApiErrorBody
      expect(response.status).toBe(409)
      expect(body.code).toBe(ErrorCode.CONFLICT)
    })

    it('returns 404 when the list no longer exists', async () => {
      mockListItemLookup()
      vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce(undefined)

      const response = await postReservation({
        listItemId: LIST_ITEM_ID,
        quantityBooked: 1,
        reserverName: 'Aunt Marie',
      })

      expect(response.status).toBe(404)
    })

    it('returns 404 when the list item does not exist', async () => {
      vi.mocked(db.query.listItems.findFirst).mockResolvedValueOnce(undefined)

      const response = await postReservation({
        listItemId: LIST_ITEM_ID,
        quantityBooked: 1,
        reserverName: 'Aunt Marie',
      })

      expect(response.status).toBe(404)
    })
  })

  describe('on a private list', () => {
    const ANONYMOUS_BODY = {
      listItemId: LIST_ITEM_ID,
      quantityBooked: 1,
      reserverName: 'Aunt Marie',
    }

    it('returns 404 to a guest, the exact response of an unknown list item, and writes nothing', async () => {
      mockListItemLookup()
      mockListWithOwnerLookup({ visibility: ListVisibilities.PRIVATE })
      const privateResponse = await postReservation(ANONYMOUS_BODY)

      vi.mocked(db.query.listItems.findFirst).mockResolvedValueOnce(undefined)
      const unknownResponse = await postReservation(ANONYMOUS_BODY)

      expect(privateResponse.status).toBe(404)
      expect(await privateResponse.json()).toEqual(await unknownResponse.json())
      expect(vi.mocked(db.transaction)).not.toHaveBeenCalled()
      expect(vi.mocked(db.insert)).not.toHaveBeenCalled()
      expect(sendMail).not.toHaveBeenCalled()
    })

    it('returns 404 to a signed-in user who is not a member of the list', async () => {
      const token = await generateTestToken(AUTH_USER.id)
      mockAuth()
      mockListItemLookup()
      mockListWithOwnerLookup({ visibility: ListVisibilities.PRIVATE })

      const response = await postReservation({ listItemId: LIST_ITEM_ID, quantityBooked: 1 }, token)

      expect(response.status).toBe(404)
      expect(vi.mocked(db.transaction)).not.toHaveBeenCalled()
    })

    it('returns 201 to an editor reserving for themselves', async () => {
      const token = await generateTestToken(AUTH_USER.id)
      mockAuth()
      mockListItemLookup()
      mockListWithOwnerLookup({ editorUserId: AUTH_USER.id, visibility: ListVisibilities.PRIVATE })
      mockLockedListItem()
      mockFindExistingReservation(undefined)
      mockUpsertReservation(SELF_RESERVATION)

      const response = await postReservation({ listItemId: LIST_ITEM_ID, quantityBooked: 1 }, token)

      expect(response.status).toBe(201)
    })

    it('returns 201 to the owner recording a reservation on behalf of someone', async () => {
      const token = await generateTestToken(AUTH_USER.id)
      mockAuth()
      mockListItemLookup()
      mockListWithOwnerLookup({ ownerUserId: AUTH_USER.id, visibility: ListVisibilities.PRIVATE })
      mockLockedListItem()
      mockFindExistingReservation(undefined)
      mockInsertNamedReservation(PROXY_RESERVATION)

      const response = await postReservation(
        { ...ANONYMOUS_BODY, reserverName: 'Grandpa Joe' },
        token,
      )

      reservationsCreateResponseSchema.parse(await response.json())
      expect(response.status).toBe(201)
    })
  })

  describe('on a creator list', () => {
    const ANONYMOUS_BODY = {
      listItemId: LIST_ITEM_ID,
      quantityBooked: 1,
      reserverName: 'Aunt Marie',
    }

    it('returns 409 INSPIRATION_LIST_NOT_RESERVABLE when an admin published it', async () => {
      mockListItemLookup()
      mockListWithOwnerLookup({ ownerRole: 'creator', isInspiration: true })

      const response = await postReservation(ANONYMOUS_BODY)

      const body = (await response.json()) as { code: string }
      expect(response.status).toBe(409)
      expect(body.code).toBe(ErrorCode.INSPIRATION_LIST_NOT_RESERVABLE)
      expect(vi.mocked(db.transaction)).not.toHaveBeenCalled()
    })

    it('lets guests reserve on a creator list that is not published', async () => {
      mockListItemLookup()
      mockListWithOwnerLookup({ ownerRole: 'creator', isInspiration: false })
      mockLockedListItem()
      mockFindExistingReservation(undefined)
      mockInsertNamedReservation(ANONYMOUS_RESERVATION)

      const response = await postReservation(ANONYMOUS_BODY)

      expect(response.status).toBe(201)
    })

    it('lets guests reserve again once the owner is no longer a creator', async () => {
      mockListItemLookup()
      mockListWithOwnerLookup({ ownerRole: 'user', isInspiration: true })
      mockLockedListItem()
      mockFindExistingReservation(undefined)
      mockInsertNamedReservation(ANONYMOUS_RESERVATION)

      const response = await postReservation(ANONYMOUS_BODY)

      expect(response.status).toBe(201)
    })
  })

  describe('on an inspiration list', () => {
    const ANONYMOUS_BODY = {
      listItemId: LIST_ITEM_ID,
      quantityBooked: 1,
      reserverName: 'Aunt Marie',
    }

    beforeEach(() => {
      env.INSPIRATION_OWNER_USER_ID = OWNER_USER_ID
    })

    afterEach(() => {
      env.INSPIRATION_OWNER_USER_ID = null
    })

    it('returns 409 INSPIRATION_LIST_NOT_RESERVABLE to a guest and writes nothing', async () => {
      mockListItemLookup()
      mockListWithOwnerLookup()

      const response = await postReservation(ANONYMOUS_BODY)

      const body = (await response.json()) as { code: string }
      expect(response.status).toBe(409)
      expect(body.code).toBe(ErrorCode.INSPIRATION_LIST_NOT_RESERVABLE)
      expect(vi.mocked(db.transaction)).not.toHaveBeenCalled()
      expect(vi.mocked(db.insert)).not.toHaveBeenCalled()
      expect(sendMail).not.toHaveBeenCalled()
    })

    it('returns 409 INSPIRATION_LIST_NOT_RESERVABLE to a signed-in user reserving for themselves', async () => {
      const token = await generateTestToken(AUTH_USER.id)
      mockAuth()
      mockListItemLookup()
      mockListWithOwnerLookup()

      const response = await postReservation({ listItemId: LIST_ITEM_ID, quantityBooked: 1 }, token)

      const body = (await response.json()) as { code: string }
      expect(response.status).toBe(409)
      expect(body.code).toBe(ErrorCode.INSPIRATION_LIST_NOT_RESERVABLE)
      expect(vi.mocked(db.transaction)).not.toHaveBeenCalled()
    })

    it('returns 409 INSPIRATION_LIST_NOT_RESERVABLE to the inspiration account itself', async () => {
      const token = await generateTestToken(AUTH_USER.id)
      env.INSPIRATION_OWNER_USER_ID = AUTH_USER.id
      mockAuth()
      mockListItemLookup()
      mockListWithOwnerLookup({ ownerUserId: AUTH_USER.id })

      const response = await postReservation(
        { ...ANONYMOUS_BODY, reserverName: 'Grandpa Joe' },
        token,
      )

      expect(response.status).toBe(409)
      expect(vi.mocked(db.transaction)).not.toHaveBeenCalled()
    })

    it('keeps the 404 of a private list for a guest: drafts of the inspiration account stay hidden', async () => {
      mockListItemLookup()
      mockListWithOwnerLookup({ visibility: ListVisibilities.PRIVATE })

      const response = await postReservation(ANONYMOUS_BODY)

      expect(response.status).toBe(404)
    })

    it('still lets guests reserve on the lists of any other account', async () => {
      env.INSPIRATION_OWNER_USER_ID = OTHER_USER_ID
      mockListItemLookup()
      mockListWithOwnerLookup()
      mockLockedListItem()
      mockFindExistingReservation(undefined)
      mockInsertNamedReservation(ANONYMOUS_RESERVATION)

      const response = await postReservation(ANONYMOUS_BODY)

      expect(response.status).toBe(201)
    })
  })

  describe('shadow ban', () => {
    it('returns 404 to a guest when the list owner is banned, like an unknown list, and writes nothing', async () => {
      mockListItemLookup()
      mockListWithOwnerLookup({ ownerBannedAt: new Date('2026-12-01') })

      const response = await postReservation({
        listItemId: LIST_ITEM_ID,
        quantityBooked: 1,
        reserverName: 'Aunt Marie',
      })

      const body = (await response.json()) as ApiErrorBody
      expect(response.status).toBe(404)
      expect(body.code).toBe(ErrorCode.NOT_FOUND)
      expect(vi.mocked(db.insert)).not.toHaveBeenCalled()
      expect(sendMail).not.toHaveBeenCalled()
    })

    it('returns 404 to a signed-in visitor when the list owner is banned', async () => {
      const token = await generateTestToken(AUTH_USER.id)
      mockAuth()
      mockListItemLookup()
      mockListWithOwnerLookup({ ownerBannedAt: new Date('2026-12-01') })

      const response = await postReservation({ listItemId: LIST_ITEM_ID, quantityBooked: 1 }, token)

      expect(response.status).toBe(404)
      expect(vi.mocked(db.insert)).not.toHaveBeenCalled()
    })
  })

  describe('validation', () => {
    it('returns 422 when quantityBooked exceeds quantityDesired', async () => {
      const token = await generateTestToken(AUTH_USER.id)
      mockAuth()
      mockListItemLookup()
      mockListWithOwnerLookup()

      const response = await postReservation(
        { listItemId: LIST_ITEM_ID, quantityBooked: 10 },
        token,
      )

      const body = (await response.json()) as ApiErrorBody
      expect(response.status).toBe(422)
      expect(body.code).toBe(ErrorCode.UNPROCESSABLE_ENTITY)
      expect(body.metadata.issues?.[0]?.path).toBe('quantityBooked')
    })

    it.each([
      [
        'quantityBooked below 1',
        { listItemId: LIST_ITEM_ID, quantityBooked: 0, reserverName: 'A' },
      ],
      ['listItemId not a UUID', { listItemId: 'not-a-uuid', quantityBooked: 1, reserverName: 'A' }],
      ['blank reserverName', { listItemId: LIST_ITEM_ID, quantityBooked: 1, reserverName: '   ' }],
      [
        'reserverName too long',
        {
          listItemId: LIST_ITEM_ID,
          quantityBooked: 1,
          reserverName: 'a'.repeat(RESERVER_NAME_MAX_LENGTH + 1),
        },
      ],
      [
        'invalid reserverEmail',
        { listItemId: LIST_ITEM_ID, quantityBooked: 1, reserverName: 'A', reserverEmail: 'nope' },
      ],
      [
        'reserverEmail without reserverName',
        { listItemId: LIST_ITEM_ID, quantityBooked: 1, reserverEmail: 'a@b.co' },
      ],
      [
        'unknown field',
        { listItemId: LIST_ITEM_ID, quantityBooked: 1, reserverName: 'A', extra: true },
      ],
    ])('returns 422 when %s', async (_label, body) => {
      const response = await postReservation(body)

      const errorBody = (await response.json()) as ApiErrorBody
      expect(response.status).toBe(422)
      expect(errorBody.code).toBe(ErrorCode.UNPROCESSABLE_ENTITY)
    })

    it('no longer exposes the legacy POST /v1/list-items/:id/reserve route', async () => {
      const token = await generateTestToken(AUTH_USER.id)
      mockAuth()

      const response = await apiRequest(`/v1/list-items/${LIST_ITEM_ID}/reserve`, {
        method: 'POST',
        token,
        body: { quantityBooked: 1 },
      })

      expect(response.status).toBe(404)
    })
  })
})

describe('GET /v1/reservations/:id', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 200 to the authenticated reserver', async () => {
    const token = await generateTestToken(AUTH_USER.id)
    mockAuth()
    mockHydratedReservation(SELF_RESERVATION)

    const response = await apiRequest(`/v1/reservations/${RESERVATION_ID}`, { token })

    const body = (await response.json()) as {
      reservation: { id: string; list: { owner: { id: string } } }
    }
    reservationsGetResponseSchema.parse(body)
    expect(response.status).toBe(200)
    expect(body.reservation.id).toBe(RESERVATION_ID)
    expect(body.reservation.list.owner.id).toBe(OWNER_USER_ID)
  })

  it('returns 200 with reserverEmail to the list owner on a proxy reservation', async () => {
    const token = await generateTestToken(OWNER_USER_ID)
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(
      makeAccessTokenEntry(OWNER_USER_ID),
    )
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(OWNER_USER)
    mockHydratedReservation(PROXY_RESERVATION)

    const response = await apiRequest(`/v1/reservations/${RESERVATION_ID}`, { token })

    const body = (await response.json()) as {
      reservation: { reserverName: string; reserverEmail: string }
    }
    expect(response.status).toBe(200)
    expect(body.reservation.reserverName).toBe('Grandpa Joe')
    expect(body.reservation.reserverEmail).toBe('grandpa@example.com')
  })

  it('returns 200 to the anonymous holder of a valid bearer token and never echoes the token or hash', async () => {
    mockHydratedReservation(ANONYMOUS_RESERVATION)

    const response = await apiRequest(`/v1/reservations/${RESERVATION_ID}`, {
      token: ANONYMOUS_TOKEN,
    })

    const rawBody = await response.text()
    expect(response.status).toBe(200)
    expect(rawBody).toContain('aunt.marie@example.com')
    expect(rawBody).not.toContain(ANONYMOUS_TOKEN)
    expect(rawBody).not.toContain(ANONYMOUS_TOKEN_HASH)
    expect(rawBody).not.toContain('anonymousTokenHash')
    expect(rawBody).not.toContain('"token"')
  })

  it('returns 200 to the anonymous holder when the list owner is banned, so the guest can still manage it', async () => {
    mockHydratedReservation(ANONYMOUS_RESERVATION, MOCK_LIST.visibility, new Date('2026-12-01'))

    const response = await apiRequest(`/v1/reservations/${RESERVATION_ID}`, {
      token: ANONYMOUS_TOKEN,
    })

    const body = reservationsGetResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(body.reservation.id).toBe(RESERVATION_ID)
  })

  it('returns 200 to the anonymous holder after the list went private', async () => {
    mockHydratedReservation(ANONYMOUS_RESERVATION, ListVisibilities.PRIVATE)

    const response = await apiRequest(`/v1/reservations/${RESERVATION_ID}`, {
      token: ANONYMOUS_TOKEN,
    })

    const body = reservationsGetResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(body.reservation.id).toBe(RESERVATION_ID)
  })

  it('returns 403 RESERVATION_TOKEN_INVALID on bearer mismatch', async () => {
    mockHydratedReservation(ANONYMOUS_RESERVATION)

    const response = await apiRequest(`/v1/reservations/${RESERVATION_ID}`, {
      token: 'rsv_wrongTokenWrongTokenWrongTokenWrongToken0',
    })

    const body = (await response.json()) as ApiErrorBody
    expect(response.status).toBe(403)
    expect(body.code).toBe(ErrorCode.RESERVATION_TOKEN_INVALID)
  })

  it('returns 403 RESERVATION_TOKEN_INVALID when a bearer token targets a non-anonymous reservation', async () => {
    mockHydratedReservation(SELF_RESERVATION)

    const response = await apiRequest(`/v1/reservations/${RESERVATION_ID}`, {
      token: ANONYMOUS_TOKEN,
    })

    const body = (await response.json()) as ApiErrorBody
    expect(response.status).toBe(403)
    expect(body.code).toBe(ErrorCode.RESERVATION_TOKEN_INVALID)
  })

  it('returns 403 RESERVATION_TOKEN_INVALID for the former token of a purged guest reservation', async () => {
    mockHydratedReservation(PURGED_ANONYMOUS_RESERVATION)

    const response = await apiRequest(`/v1/reservations/${RESERVATION_ID}`, {
      token: ANONYMOUS_TOKEN,
    })

    const body = (await response.json()) as ApiErrorBody
    expect(response.status).toBe(403)
    expect(body.code).toBe(ErrorCode.RESERVATION_TOKEN_INVALID)
  })

  it('shows the placeholder name and no email to the list owner on a purged guest reservation', async () => {
    const token = await generateTestToken(OWNER_USER_ID)
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(
      makeAccessTokenEntry(OWNER_USER_ID),
    )
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(OWNER_USER)
    mockHydratedReservation(PURGED_ANONYMOUS_RESERVATION)

    const response = await apiRequest(`/v1/reservations/${RESERVATION_ID}`, { token })

    const body = reservationsGetResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(body.reservation.reserverName).toBe(ANONYMIZED_RESERVER_NAME)
    expect(body.reservation.reserverEmail).toBeNull()
    expect(body.reservation.quantityBooked).toBe(PURGED_ANONYMOUS_RESERVATION.quantityBooked)
  })

  it('returns 403 FORBIDDEN to an authenticated stranger', async () => {
    const token = await generateTestToken(AUTH_USER.id)
    mockAuth()
    mockHydratedReservation({ ...SELF_RESERVATION, userId: OTHER_USER_ID })

    const response = await apiRequest(`/v1/reservations/${RESERVATION_ID}`, { token })

    const body = (await response.json()) as ApiErrorBody
    expect(response.status).toBe(403)
    expect(body.code).toBe(ErrorCode.FORBIDDEN)
  })

  it('returns 403 FORBIDDEN to an anonymous caller without a token', async () => {
    mockHydratedReservation(ANONYMOUS_RESERVATION)

    const response = await apiRequest(`/v1/reservations/${RESERVATION_ID}`)

    const body = (await response.json()) as ApiErrorBody
    expect(response.status).toBe(403)
    expect(body.code).toBe(ErrorCode.FORBIDDEN)
  })

  it('returns 404 when the reservation does not exist', async () => {
    vi.mocked(db.query.reservations.findFirst).mockResolvedValueOnce(undefined)

    const response = await apiRequest(`/v1/reservations/${RESERVATION_ID}`, {
      token: ANONYMOUS_TOKEN,
    })

    expect(response.status).toBe(404)
  })

  it('returns 422 when the id param is not a UUID', async () => {
    const response = await apiRequest('/v1/reservations/not-a-uuid')

    expect(response.status).toBe(422)
  })
})

describe('DELETE /v1/reservations/:id', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 204 and only deletes the reservation when the caller cancels their own reservation', async () => {
    const token = await generateTestToken(AUTH_USER.id)
    mockAuth()
    mockCancelTransaction({ ...SELF_RESERVATION, quantityBooked: 3 })

    const response = await apiRequest(`/v1/reservations/${RESERVATION_ID}`, {
      method: 'DELETE',
      token,
    })

    expect(response.status).toBe(204)
    expect(vi.mocked(db.delete)).toHaveBeenCalledOnce()
    expect(vi.mocked(db.update)).not.toHaveBeenCalled()
    expectNotLoggedEvent('owner_cancel_reservation')
  })

  it('returns 204 and emits an audit log when the list owner cancels a third-party reservation', async () => {
    const token = await generateTestToken(AUTH_USER.id)
    mockAuth()
    mockCancelTransaction({ ...ANONYMOUS_RESERVATION }, AUTH_USER.id)

    const response = await apiRequest(`/v1/reservations/${RESERVATION_ID}`, {
      method: 'DELETE',
      token,
    })

    expect(response.status).toBe(204)
    expectLoggedEvent('owner_cancel_reservation')
    expect(sendMail).not.toHaveBeenCalled()
  })

  it('emails the guest who cancels, in the language stored at reservation time', async () => {
    vi.mocked(sendMail).mockResolvedValue(MAIL_SENT)
    mockCancelTransaction({ ...ANONYMOUS_RESERVATION, reserverLocale: 'en' })
    mockEmailListItemLookup()

    const response = await apiRequest(`/v1/reservations/${RESERVATION_ID}`, {
      method: 'DELETE',
      token: ANONYMOUS_TOKEN,
      headers: { 'Accept-Language': 'fr' },
    })

    const mail = await waitForSentMail()
    expect(response.status).toBe(204)
    expect(mail.to).toBe(ANONYMOUS_RESERVATION.reserverEmail)
    expect(mail.subject).toBe('Reservation cancelled: Catalog Item')
    expect(mail.text).toContain(`${WEB_APP_URL}/l/${MOCK_LIST.slug}`)
    expect(mail.html).toContain('banner-reservation.png')
  })

  it('emails the cancellation in French for a reservation stored without a language', async () => {
    vi.mocked(sendMail).mockResolvedValue(MAIL_SENT)
    mockCancelTransaction({ ...ANONYMOUS_RESERVATION, reserverLocale: null })
    mockEmailListItemLookup()

    await apiRequest(`/v1/reservations/${RESERVATION_ID}`, {
      method: 'DELETE',
      token: ANONYMOUS_TOKEN,
    })

    expect((await waitForSentMail()).subject).toBe('Réservation annulée : Catalog Item')
  })

  it('sends no cancellation email when the guest left no email address', async () => {
    mockCancelTransaction({ ...ANONYMOUS_RESERVATION, reserverEmail: null })

    const response = await apiRequest(`/v1/reservations/${RESERVATION_ID}`, {
      method: 'DELETE',
      token: ANONYMOUS_TOKEN,
    })

    expect(response.status).toBe(204)
    expect(sendMail).not.toHaveBeenCalled()
  })

  it('does not emit the owner audit log when the owner cancels their own reservation', async () => {
    const token = await generateTestToken(AUTH_USER.id)
    mockAuth()
    mockCancelTransaction(SELF_RESERVATION, AUTH_USER.id)

    const response = await apiRequest(`/v1/reservations/${RESERVATION_ID}`, {
      method: 'DELETE',
      token,
    })

    expect(response.status).toBe(204)
    expectNotLoggedEvent('owner_cancel_reservation')
  })

  it('returns 204 to the anonymous holder of a valid bearer token', async () => {
    mockCancelTransaction(ANONYMOUS_RESERVATION)

    const response = await apiRequest(`/v1/reservations/${RESERVATION_ID}`, {
      method: 'DELETE',
      token: ANONYMOUS_TOKEN,
    })

    expect(response.status).toBe(204)
    expectNotLoggedEvent('owner_cancel_reservation')
  })

  it('returns 403 RESERVATION_TOKEN_INVALID on bearer mismatch and does not delete', async () => {
    mockSelectForUpdateReservation(ANONYMOUS_RESERVATION)
    mockOwnerLookup()

    const response = await apiRequest(`/v1/reservations/${RESERVATION_ID}`, {
      method: 'DELETE',
      token: 'rsv_wrongTokenWrongTokenWrongTokenWrongToken0',
    })

    const body = (await response.json()) as ApiErrorBody
    expect(response.status).toBe(403)
    expect(body.code).toBe(ErrorCode.RESERVATION_TOKEN_INVALID)
    expect(vi.mocked(db.delete)).not.toHaveBeenCalled()
  })

  it('returns 403 RESERVATION_TOKEN_INVALID for the former token of a purged guest reservation', async () => {
    mockSelectForUpdateReservation(PURGED_ANONYMOUS_RESERVATION)
    mockOwnerLookup()

    const response = await apiRequest(`/v1/reservations/${RESERVATION_ID}`, {
      method: 'DELETE',
      token: ANONYMOUS_TOKEN,
    })

    const body = (await response.json()) as ApiErrorBody
    expect(response.status).toBe(403)
    expect(body.code).toBe(ErrorCode.RESERVATION_TOKEN_INVALID)
    expect(vi.mocked(db.delete)).not.toHaveBeenCalled()
    expect(sendMail).not.toHaveBeenCalled()
  })

  it('returns 403 when the reservation belongs to another user', async () => {
    const token = await generateTestToken(AUTH_USER.id)
    mockAuth()
    mockSelectForUpdateReservation({ ...SELF_RESERVATION, userId: OTHER_USER_ID })
    mockOwnerLookup()

    const response = await apiRequest(`/v1/reservations/${RESERVATION_ID}`, {
      method: 'DELETE',
      token,
    })

    const body = (await response.json()) as ApiErrorBody
    expect(response.status).toBe(403)
    expect(body.code).toBe(ErrorCode.FORBIDDEN)
  })

  it('returns 403 to an anonymous caller without a token', async () => {
    mockSelectForUpdateReservation(ANONYMOUS_RESERVATION)
    mockOwnerLookup()

    const response = await apiRequest(`/v1/reservations/${RESERVATION_ID}`, { method: 'DELETE' })

    expect(response.status).toBe(403)
  })

  it('returns 404 when the reservation does not exist or was already cancelled', async () => {
    const token = await generateTestToken(AUTH_USER.id)
    mockAuth()
    mockSelectForUpdateReservation(undefined)

    const response = await apiRequest(`/v1/reservations/${RESERVATION_ID}`, {
      method: 'DELETE',
      token,
    })

    expect(response.status).toBe(404)
  })

  it('returns 422 when the id param is not a UUID', async () => {
    const response = await apiRequest('/v1/reservations/not-a-uuid', { method: 'DELETE' })

    expect(response.status).toBe(422)
  })
})

describe('reservation token', () => {
  it('generates a fresh rsv_ token per call with a matching sha256 hash', () => {
    const first = generateReservationToken()
    const second = generateReservationToken()

    expect(first.rawToken).toMatch(RESERVATION_TOKEN_REGEX)
    expect(second.rawToken).toMatch(RESERVATION_TOKEN_REGEX)
    expect(first.rawToken).not.toBe(second.rawToken)
    expect(first.tokenHash).toBe(hashSha256Hex(first.rawToken))
  })

  it('matches only the token whose hash is stored', () => {
    expect(isReservationTokenMatch(ANONYMOUS_TOKEN, ANONYMOUS_TOKEN_HASH)).toBe(true)
    expect(isReservationTokenMatch(`${ANONYMOUS_TOKEN}x`, ANONYMOUS_TOKEN_HASH)).toBe(false)
  })

  it('rejects a malformed stored hash without throwing', () => {
    expect(isReservationTokenMatch(ANONYMOUS_TOKEN, 'not-hex')).toBe(false)
  })

  it('extracts only rsv_ bearer tokens from the Authorization header', () => {
    expect(extractReservationToken(`Bearer ${ANONYMOUS_TOKEN}`)).toBe(ANONYMOUS_TOKEN)
    expect(extractReservationToken('Bearer eyJhbGciOi.jwt.value')).toBeNull()
    expect(extractReservationToken(undefined)).toBeNull()
  })
})

describe('reservation mappers', () => {
  it('never serialises anonymousTokenHash in the action summary', () => {
    const summary = toReservationSummary(ANONYMOUS_RESERVATION)

    expect(summary).not.toHaveProperty('anonymousTokenHash')
    expect(JSON.stringify(summary)).not.toContain(ANONYMOUS_TOKEN_HASH)
  })

  it('never serialises anonymousTokenHash in the reservation detail', () => {
    const detail = toReservationDetail({
      ...ANONYMOUS_RESERVATION,
      listItem: {
        ...MOCK_LIST_ITEM,
        item: {
          id: ITEM_ID,
          name: 'Catalog Item',
          description: null,
          gtin: null,
          imageId: null,
          image: null,
          createdByUserId: null,
          createdAt: new Date('2024-01-01'),
          updatedAt: new Date('2024-01-01'),
        },
        list: { ...MOCK_LIST, listUsers: [] },
      },
    })

    expect(detail).not.toHaveProperty('anonymousTokenHash')
    expect(JSON.stringify(detail)).not.toContain(ANONYMOUS_TOKEN_HASH)
  })
})
