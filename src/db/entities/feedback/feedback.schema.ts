import { index, jsonb, pgEnum, pgTable, text, uuid } from 'drizzle-orm/pg-core'
import { timestamps, uuidPrimaryKey } from '../../../shared/db/columns.js'
import { nonEmptyCheck, nonEmptyVarchar } from '../../../shared/db/checks.js'
import { FEEDBACK_STATUS_VALUES, FeedbackStatuses } from '@keimelion/sdk/enums'
import { users } from '../users/users.schema.js'

export const feedbackStatusEnum = pgEnum('feedback_status', FEEDBACK_STATUS_VALUES)

export const feedback = pgTable(
  'feedback',
  {
    id: uuidPrimaryKey(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    title: nonEmptyVarchar('title', 200).notNull(),
    description: text('description').notNull(),
    context: jsonb('context'),
    status: feedbackStatusEnum('status').notNull().default(FeedbackStatuses.OPEN),
    ...timestamps(),
  },
  (table) => [index('feedback_user_id_idx').on(table.userId), nonEmptyCheck(table.title)],
)

export type Feedback = typeof feedback.$inferSelect
