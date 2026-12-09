import { sql } from 'drizzle-orm'
import { check, index, pgEnum, pgTable, timestamp, uuid, varchar } from 'drizzle-orm/pg-core'
import { emailVarchar, timestamps, uuidPrimaryKey } from '../../../shared/db/columns.js'
import { INVITE_STATUS_VALUES, InviteStatuses, ListUserRoles } from '@keimelion/sdk/enums'
import { SHA256_HEX_LENGTH } from '../../../shared/utils/hash.js'
import { listUserRoleEnum } from '../list-users/list-users.schema.js'
import { lists } from '../lists/lists.schema.js'
import { users } from '../users/users.schema.js'

export const inviteStatusEnum = pgEnum('invite_status', INVITE_STATUS_VALUES)

// Interpolated via sql.raw so renaming InviteStatuses.EXPIRED breaks the build.
const EXPIRED_STATUS_LITERAL = sql.raw(`'${InviteStatuses.EXPIRED}'`)

export const listInvites = pgTable(
  'list_invites',
  {
    id: uuidPrimaryKey(),
    listId: uuid('list_id')
      .notNull()
      .references(() => lists.id, { onDelete: 'cascade' }),
    invitedByUserId: uuid('invited_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    invitedEmail: emailVarchar('invited_email').notNull(),
    role: listUserRoleEnum('role').notNull().default(ListUserRoles.EDITOR),
    inviteTokenHash: varchar('invite_token_hash', { length: SHA256_HEX_LENGTH }).notNull().unique(),
    inviteTokenExpiresAt: timestamp('invite_token_expires_at', { withTimezone: true }).notNull(),
    inviteStatus: inviteStatusEnum('invite_status').notNull().default(InviteStatuses.PENDING),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    acceptedByUserId: uuid('accepted_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    ...timestamps(),
  },
  (table) => [
    index('idx_list_invites_list_status').on(table.listId, table.inviteStatus),
    index('idx_list_invites_invited_email').on(table.invitedEmail),
    index('list_invites_invited_by_user_id_idx').on(table.invitedByUserId),
    index('list_invites_accepted_by_user_id_idx').on(table.acceptedByUserId),
    // `expired` is only a response value, derived from a pending invite's expiry (resolveInviteStatus).
    // One active invitation per list is enforced under the list row lock (claimInviteSlot), as no
    // partial unique index can compare against now().
    check(
      'list_invites_invite_status_not_expired_check',
      sql`${table.inviteStatus} <> ${EXPIRED_STATUS_LITERAL}`,
    ),
  ],
)

export type ListInvite = typeof listInvites.$inferSelect
