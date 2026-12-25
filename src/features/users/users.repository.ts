import { and, count, eq, gt, isNull, lt, ne, or, sql } from 'drizzle-orm'
import { db } from '../../db/client.js'
import type { DbTransaction } from '../../db/client.js'
import { users } from '../../db/entities/users/users.schema.js'
import { reservations } from '../../db/entities/reservations/reservations.schema.js'
import { listUsers } from '../../db/entities/list-users/list-users.schema.js'
import {
  userReservationsEntity,
  type UserReservationsSortField,
} from '../../db/entities/reservations/reservations.repository.js'
import { getOffset } from '../../shared/utils/pagination.js'
import { ListUserRoles, UserStatuses } from '@keimelion/sdk/enums'
import type { Locale } from '@keimelion/sdk/enums'
import type { PaginationQueryParsed, SortInput } from '@keimelion/sdk/schemas'
import { env } from '../../config/env.js'
import { hashPassword, hashSha256Hex } from '../../shared/utils/hash.js'
import { CLEARED_EMAIL_CHANGE } from '../../db/entities/users/users.email-change.js'
import { CLEARED_EMAIL_VERIFY_TOKEN } from '../../db/entities/users/users.email-verification.js'
import type { User } from '../../db/entities/users/users.schema.js'
import type { UserRowWithAvatar } from '../../shared/types/user.js'
import { ONE_HOUR_MS } from '../../shared/utils/time.js'
import type { RegisterRequestParsed } from '@keimelion/sdk/schemas'
import type { ReservationProfileRow } from '../reservations/reservations.types.js'
import { buildStatusOnAction } from '../../db/entities/users/users.status.js'

type SetPasswordResetTokenFields = Partial<
  Pick<typeof users.$inferInsert, 'passwordResetTokenHash' | 'passwordResetTokenExpiresAt'>
>
type ResetPasswordFields = Pick<
  typeof users.$inferInsert,
  'passwordHash' | 'passwordResetTokenHash' | 'passwordResetTokenExpiresAt'
>

export type UpdateUserProfileFields = Partial<
  Pick<
    typeof users.$inferInsert,
    | 'username'
    | 'firstName'
    | 'lastName'
    | 'avatarImageId'
    | 'isMarketingOptedIn'
    | 'isGiftReservedEmailOptedIn'
    | 'locale'
    | 'defaultCurrencyCode'
  >
>

export function findUserByEmail(email: string): Promise<UserRowWithAvatar | undefined> {
  return db.query.users.findFirst({ where: eq(users.email, email), with: { avatarImage: true } })
}

export function findUserByEmailVerifyToken(token: string): Promise<User | undefined> {
  return db.query.users.findFirst({ where: eq(users.emailVerifyTokenHash, hashSha256Hex(token)) })
}

export interface NewUserInput extends RegisterRequestParsed {
  locale: Locale
}

export async function insertUser(
  input: NewUserInput,
  emailVerifyToken: string,
  tx?: DbTransaction,
): Promise<User | undefined> {
  const passwordHash = await hashPassword(input.password)
  const now = new Date()

  const [user] = await (tx ?? db)
    .insert(users)
    .values({
      email: input.email,
      username: input.username,
      passwordHash,
      authProvider: 'email',
      cgvAcceptedAt: new Date(),
      isMarketingOptedIn: input.isMarketingOptedIn,
      locale: input.locale,
      ...(input.defaultCurrency !== undefined && { defaultCurrencyCode: input.defaultCurrency }),
      emailVerifyTokenHash: hashSha256Hex(emailVerifyToken),
      emailVerifyTokenExpiresAt: computeEmailVerifyTokenExpiresAt(now),
      activatedAt: now,
      userStatus: UserStatuses.UNVERIFIED,
    })
    .returning()

  return user
}

// One atomic statement: only an active, unverified account whose current token was issued before
// `lastIssuedBefore` gets the new token, which invalidates the previous link. The issue date is
// derived from the expiry (expiresAt - TTL), so no extra column tracks it.
export async function renewEmailVerifyToken(
  email: string,
  emailVerifyToken: string,
  lastIssuedBefore: Date,
): Promise<boolean> {
  const now = new Date()
  const renewedRows = await db
    .update(users)
    .set({
      emailVerifyTokenHash: hashSha256Hex(emailVerifyToken),
      emailVerifyTokenExpiresAt: computeEmailVerifyTokenExpiresAt(now),
    })
    .where(
      and(
        eq(users.email, email),
        isNull(users.emailVerifiedAt),
        isNull(users.deletedAt),
        isNull(users.bannedAt),
        or(
          isNull(users.emailVerifyTokenExpiresAt),
          lt(users.emailVerifyTokenExpiresAt, computeEmailVerifyTokenExpiresAt(lastIssuedBefore)),
        ),
      ),
    )
    .returning({ id: users.id })
  return renewedRows.length > 0
}

// The token is kept until it expires so a used link keeps answering (idempotent verify-email): any
// write that clears emailVerifiedAt must spread CLEARED_EMAIL_VERIFY_TOKEN, or the kept link re-verifies.
// Guarded on an unverified account: a concurrent use of the same link changes nothing.
// Resolves whether this call verified the email.
export async function markEmailAsVerified(userId: string): Promise<boolean> {
  const now = new Date()
  const verifiedRows = await db
    .update(users)
    .set({
      emailVerifiedAt: now,
      lastActiveAt: now,
      userStatus: buildStatusOnAction({ verifiesEmail: true }),
    })
    .where(and(eq(users.id, userId), isNull(users.emailVerifiedAt)))
    .returning({ id: users.id })
  return verifiedRows.length > 0
}

// Only fills a locale the user never chose: a concurrent explicit choice always wins
export async function setUserLocaleIfUnset(userId: string, locale: Locale): Promise<void> {
  await db
    .update(users)
    .set({ locale })
    .where(and(eq(users.id, userId), isNull(users.locale)))
}

export async function updateUserProfile(
  userId: string,
  input: UpdateUserProfileFields,
): Promise<User | undefined> {
  const [user] = await db.update(users).set(input).where(eq(users.id, userId)).returning()

  return user
}

export function findUserByPasswordResetToken(tokenHash: string): Promise<User | undefined> {
  return db.query.users.findFirst({ where: eq(users.passwordResetTokenHash, tokenHash) })
}

export async function setPasswordResetToken(
  userId: string,
  input: SetPasswordResetTokenFields,
): Promise<void> {
  await db.update(users).set(input).where(eq(users.id, userId))
}

interface PendingEmailChange {
  pendingEmail: string
  emailChangeTokenHash: string
  emailChangeTokenExpiresAt: Date
}

// Taken: the email of another account, or the address another account is confirming right now.
export async function isEmailTakenByAnotherUser(
  email: string,
  userId: string,
  now: Date,
): Promise<boolean> {
  const holder = await db.query.users.findFirst({
    where: and(
      ne(users.id, userId),
      or(
        eq(sql`lower(${users.email})`, email),
        and(eq(sql`lower(${users.pendingEmail})`, email), gt(users.emailChangeTokenExpiresAt, now)),
      ),
    ),
  })
  return holder !== undefined
}

// The unique index on the pending address ignores expiry: an expired request of another account is
// cleared first, so it never blocks the address.
export async function storePendingEmailChange(
  userId: string,
  input: PendingEmailChange,
  now: Date,
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set(CLEARED_EMAIL_CHANGE)
      .where(
        and(
          ne(users.id, userId),
          eq(sql`lower(${users.pendingEmail})`, input.pendingEmail),
          lt(users.emailChangeTokenExpiresAt, now),
        ),
      )
    await tx.update(users).set(input).where(eq(users.id, userId))
  })
}

// One atomic statement decides whether the link is usable: a second use, a newer request, a new
// password, a ban or a deletion all leave no matching row. The reset link sent to the previous address
// dies with it. Resolves the id of the account, null when the link is not usable.
export async function applyEmailChange(
  tokenHash: string,
  now: Date,
  tx: DbTransaction,
): Promise<string | null> {
  const [user] = await tx
    .update(users)
    .set({
      email: sql`${users.pendingEmail}`,
      emailVerifiedAt: now,
      lastActiveAt: now,
      userStatus: buildStatusOnAction({ verifiesEmail: true }),
      passwordResetTokenHash: null,
      passwordResetTokenExpiresAt: null,
      ...CLEARED_EMAIL_VERIFY_TOKEN,
      ...CLEARED_EMAIL_CHANGE,
    })
    .where(
      and(
        eq(users.emailChangeTokenHash, tokenHash),
        gt(users.emailChangeTokenExpiresAt, now),
        isNull(users.deletedAt),
        isNull(users.bannedAt),
      ),
    )
    .returning({ id: users.id })
  return user?.id ?? null
}

// Setting a password through a reset link activates a pending staff account; an activated account
// keeps its first activation date. Like any new password, it cancels a pending email change.
export async function resetUserPassword(
  userId: string,
  input: ResetPasswordFields,
  tx: DbTransaction,
): Promise<void> {
  const now = new Date()
  await tx
    .update(users)
    .set({
      ...input,
      ...CLEARED_EMAIL_CHANGE,
      activatedAt: sql`COALESCE(${users.activatedAt}, ${now.toISOString()}::timestamptz)`,
      lastActiveAt: now,
      userStatus: buildStatusOnAction({ activatesAccount: true }),
    })
    .where(eq(users.id, userId))
}

const MY_RESERVATIONS_HYDRATION = {
  listItem: {
    with: {
      item: {
        with: {
          image: true,
          sources: { with: { shop: true } },
          itemCategories: { with: { category: { with: { translations: true } } } },
        },
      },
      list: {
        with: {
          listUsers: {
            where: eq(listUsers.role, ListUserRoles.OWNER),
            limit: 1,
            with: { user: { with: { avatarImage: true } } },
          },
        },
      },
    },
  },
} as const

export async function findMyReservationsPaged(
  userId: string,
  pagination: PaginationQueryParsed,
  sort: SortInput<UserReservationsSortField> | undefined,
): Promise<ReservationProfileRow[]> {
  const offset = getOffset(pagination)
  const rows = await db.query.reservations.findMany({
    where: eq(reservations.userId, userId),
    orderBy: userReservationsEntity.buildOrderBy(sort),
    limit: pagination.limit,
    offset,
    with: MY_RESERVATIONS_HYDRATION,
  })
  return rows
}

export async function countMyReservations(userId: string): Promise<number> {
  const [row] = await db
    .select({ count: count() })
    .from(reservations)
    .where(eq(reservations.userId, userId))
  return row?.count ?? 0
}

function computeEmailVerifyTokenExpiresAt(issuedAt: Date): Date {
  return new Date(issuedAt.getTime() + env.EMAIL_VERIFY_TOKEN_TTL_HOURS * ONE_HOUR_MS)
}
