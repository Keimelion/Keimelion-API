import {
  boolean,
  char,
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'
import {
  AUTH_PROVIDER_VALUES,
  SupportedCurrencies,
  USER_ROLE_VALUES,
  USER_STATUS_VALUES,
} from '@keimelion/sdk/enums'
import { MAX_FIRST_NAME_LENGTH, MAX_LAST_NAME_LENGTH } from '@keimelion/sdk/schemas'
import { emailVarchar, timestamps, uuidPrimaryKey } from '../../../shared/db/columns.js'
import { localeEnum } from '../../../shared/db/translations.js'
import { currencies } from '../currencies/currencies.schema.js'
import { images } from '../images/images.schema.js'

export const userRoleEnum = pgEnum('user_role', USER_ROLE_VALUES)
export const authProviderEnum = pgEnum('auth_provider', AUTH_PROVIDER_VALUES)
export const userStatusEnum = pgEnum('user_status', USER_STATUS_VALUES)

export const users = pgTable(
  'users',
  {
    id: uuidPrimaryKey(),
    email: emailVarchar('email').notNull(),
    username: varchar('username', { length: 100 }).unique(),
    firstName: varchar('first_name', { length: MAX_FIRST_NAME_LENGTH }),
    lastName: varchar('last_name', { length: MAX_LAST_NAME_LENGTH }),
    passwordHash: text('password_hash'),
    authProvider: authProviderEnum('auth_provider').notNull(),
    role: userRoleEnum('role').notNull().default('user'),
    userStatus: userStatusEnum('user_status').notNull(),
    avatarImageId: uuid('avatar_image_id').references((): AnyPgColumn => images.id, {
      onDelete: 'set null',
    }),
    cgvAcceptedAt: timestamp('cgv_accepted_at', { withTimezone: true }),
    isMarketingOptedIn: boolean('is_marketing_opted_in').notNull().default(false),
    isGiftReservedEmailOptedIn: boolean('is_gift_reserved_email_opted_in').notNull().default(false),
    // null: never chosen (accounts created before KEI-200), set from the browser on the next login
    locale: localeEnum('locale'),
    defaultCurrencyCode: char('default_currency_code', { length: 3 })
      .notNull()
      .default(SupportedCurrencies.EUR)
      .references(() => currencies.code, { onDelete: 'restrict', onUpdate: 'cascade' }),
    emailVerifyTokenHash: text('email_verify_token_hash').unique(),
    emailVerifyTokenExpiresAt: timestamp('email_verify_token_expires_at', { withTimezone: true }),
    emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
    passwordResetTokenHash: text('password_reset_token_hash'),
    passwordResetTokenExpiresAt: timestamp('password_reset_token_expires_at', {
      withTimezone: true,
    }),
    pendingEmail: emailVarchar('pending_email'),
    emailChangeTokenHash: text('email_change_token_hash'),
    emailChangeTokenExpiresAt: timestamp('email_change_token_expires_at', { withTimezone: true }),
    lastActiveAt: timestamp('last_active_at', { withTimezone: true }),
    activatedAt: timestamp('activated_at', { withTimezone: true }),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    bannedAt: timestamp('banned_at', { withTimezone: true }),
    banReason: text('ban_reason'),
    ...timestamps(),
  },
  (table) => [
    uniqueIndex('users_email_lower_unique').on(sql`lower(${table.email})`),
    index('users_email_idx').on(table.email),
    index('users_avatar_image_id_idx').on(table.avatarImageId),
    uniqueIndex('users_password_reset_token_hash_idx').on(table.passwordResetTokenHash),
    uniqueIndex('users_pending_email_lower_unique')
      .on(sql`lower(${table.pendingEmail})`)
      .where(sql`${table.pendingEmail} IS NOT NULL`),
    uniqueIndex('users_email_change_token_hash_idx').on(table.emailChangeTokenHash),
    index('users_user_status_idx').on(table.userStatus),
  ],
)

export type User = typeof users.$inferSelect
