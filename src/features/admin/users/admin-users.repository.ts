import { lockUser } from '../../../db/entities/users/users.repository.js'
import { saveUserToken } from '../../../db/entities/user-tokens/user-tokens.repository.js'
import { UserTokenTypes } from '../../../shared/enums/user-token-type.js'
import type { DbTransaction } from '../../../db/client.js'
import { db } from '../../../db/client.js'
import { users } from '../../../db/entities/users/users.schema.js'
import { and, count, eq, isNull, type SQL } from 'drizzle-orm'
import type { AnyColumn } from 'drizzle-orm'
import type { ADMIN_USERS_SORT_FIELDS } from '@keimelion/sdk/schemas'
import { z } from 'zod'
import { getOffset } from '../../../shared/utils/pagination.js'
import { USER_ROLE_VALUES, USER_STATUS_VALUES, UserStatuses } from '@keimelion/sdk/enums'
import type { UserRole } from '@keimelion/sdk/enums'
import type { PaginationQueryParsed, SortInput } from '@keimelion/sdk/schemas'
import { defineEntity, buildSoftDeleteDefault } from '../../../shared/db/entity-descriptor.js'
import type { User } from '../../../db/entities/users/users.schema.js'
import type { UserToken } from '../../../db/entities/user-tokens/user-tokens.schema.js'
import {
  buildStatusOnAction,
  computeInactivityThreshold,
} from '../../../db/entities/users/users.status.js'
import type { UserRowWithAvatar } from '../../../shared/types/user.js'

import type { FilterInput } from '../../../shared/db/filter-parser.js'

const roleSchema = z.enum(USER_ROLE_VALUES)
const statusSchema = z.enum(USER_STATUS_VALUES)

export const usersEntity = defineEntity({
  idColumn: users.id,
  sortable: {
    createdAt: users.createdAt,
    email: users.email,
    username: users.username,
    lastActiveAt: users.lastActiveAt,
  } satisfies Record<(typeof ADMIN_USERS_SORT_FIELDS)[number], AnyColumn>,
  defaultSort: [{ field: 'createdAt', direction: 'desc' }],
  filterable: {
    id: { column: users.id, operators: ['eq', 'in'] },
    email: { column: users.email, operators: ['eq', 'ilike'] },
    username: { column: users.username, operators: ['eq', 'ilike'] },
    createdAt: { column: users.createdAt, operators: ['gte', 'lte', 'between'], valueType: 'date' },
    bannedAt: { column: users.bannedAt, operators: ['isNull'] },
    deletedAt: { column: users.deletedAt, operators: ['isNull'] },
    role: { column: users.role, operators: ['eq', 'in'], valueSchema: roleSchema },
    status: { column: users.userStatus, operators: ['eq', 'in'], valueSchema: statusSchema },
  },
})

export type UsersSortField = keyof typeof usersEntity.sortable

export interface ListUsersFilters {
  sort?: SortInput<UsersSortField> | undefined
  genericFilters?: FilterInput[] | undefined
}

type InvitationTokenFields = Pick<UserToken, 'tokenHash' | 'expiresAt'>

interface AdminInsertUserFields {
  email: string
  username: string | null
  passwordHash: string
  role: UserRole
  invitationToken: InvitationTokenFields
}

type AdminUpdateUserFields = Partial<
  Pick<typeof users.$inferInsert, 'avatarImageId' | 'isMarketingOptedIn' | 'role'>
>

function buildUsersWhere(filters: ListUsersFilters): SQL | undefined {
  const generic = filters.genericFilters ?? []
  const genericClause = generic.length > 0 ? usersEntity.buildWhere(generic) : undefined
  const hasStatusFilter = generic.some((filter) => filter.field === 'status')
  if (hasStatusFilter) return genericClause
  return and(buildSoftDeleteDefault(generic, users.deletedAt), genericClause)
}

export async function countUsers(filters: ListUsersFilters): Promise<number> {
  const [row] = await db.select({ count: count() }).from(users).where(buildUsersWhere(filters))
  return row?.count ?? 0
}

export function findAllUsers(
  input: PaginationQueryParsed,
  filters: ListUsersFilters,
): Promise<UserRowWithAvatar[]> {
  const offset = getOffset(input)

  return db.query.users.findMany({
    where: buildUsersWhere(filters),
    orderBy: usersEntity.buildOrderBy(filters.sort),
    limit: input.limit,
    offset,
    with: { avatarImage: true },
  })
}

export async function adminUpdateUser(
  id: string,
  input: AdminUpdateUserFields,
  tx?: DbTransaction,
): Promise<User | undefined> {
  const [user] = await (tx ?? db).update(users).set(input).where(eq(users.id, id)).returning()

  return user
}

// The account and its invitation commit together: the invitation is the only way to sign in.
export async function adminInsertUser(fields: AdminInsertUserFields): Promise<User | undefined> {
  return db.transaction(async (tx) => {
    const [user] = await tx
      .insert(users)
      .values({
        email: fields.email,
        username: fields.username,
        passwordHash: fields.passwordHash,
        role: fields.role,
        authProvider: 'email',
        cgvAcceptedAt: null,
        isMarketingOptedIn: false,
        emailVerifiedAt: new Date(),
        activatedAt: null,
        userStatus: UserStatuses.INVITED,
      })
      .returning()
    if (!user) return undefined

    await saveInvitationToken(user.id, fields.invitationToken, tx)
    return user
  })
}

// Resolves false once the invitation is no longer pending. The account stays locked meanwhile: a link
// used at the same moment never leaves a new one behind.
export async function renewInvitationToken(
  id: string,
  invitationToken: InvitationTokenFields,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const invitedUserId = await lockUser(
      and(eq(users.id, id), eq(users.userStatus, UserStatuses.INVITED)),
      tx,
    )
    if (invitedUserId === null) return false
    await saveInvitationToken(invitedUserId, invitationToken, tx)
    return true
  })
}

// The verify token is kept until it expires, like the self-service verification (idempotent link)
export async function adminMarkEmailAsVerified(id: string): Promise<User | undefined> {
  const now = new Date()
  const [user] = await db
    .update(users)
    .set({
      emailVerifiedAt: now,
      userStatus: buildStatusOnAction({
        verifiesEmail: true,
        inactiveBefore: computeInactivityThreshold(now),
      }),
    })
    .where(and(eq(users.id, id), isNull(users.emailVerifiedAt)))
    .returning()

  return user
}

// An invitation is a password reset link: the invited person sets a first password with it.
function saveInvitationToken(
  userId: string,
  { tokenHash, expiresAt }: InvitationTokenFields,
  tx: DbTransaction,
): Promise<void> {
  return saveUserToken({ userId, type: UserTokenTypes.PASSWORD_RESET, tokenHash, expiresAt }, tx)
}
