import { sql } from 'drizzle-orm'
import { timestamp, uuid, varchar } from 'drizzle-orm/pg-core'

// RFC 5321 caps an address at 254 characters (256-octet path minus the angle brackets).
const EMAIL_MAX_LENGTH = 254

export const uuidPrimaryKey = () =>
  uuid('id')
    .primaryKey()
    .default(sql`gen_random_uuid()`)

export const emailVarchar = (name: string) => varchar(name, { length: EMAIL_MAX_LENGTH })

export const timestamps = () => ({
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .default(sql`now()`),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .default(sql`now()`)
    .$onUpdateFn(() => new Date()),
})
