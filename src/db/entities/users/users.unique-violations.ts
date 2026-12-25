import { ErrorCode } from '@keimelion/sdk/enums'
import { findPgConstraintName, isPgUniqueViolation } from '../../../shared/db/pg-errors.js'

// Names of the unique constraints of users.schema.ts, as PostgreSQL reports them.
const USERNAME_UNIQUE_CONSTRAINT = 'users_username_unique'
const EMAIL_UNIQUE_CONSTRAINT = 'users_email_lower_unique'
const PENDING_EMAIL_UNIQUE_CONSTRAINT = 'users_pending_email_lower_unique'

// The error code for a user write refused because another account holds the email or the username;
// null for any other error, which the caller rethrows.
export function findUserUniqueErrorCode(error: unknown): ErrorCode | null {
  if (!isPgUniqueViolation(error)) return null
  switch (findPgConstraintName(error)) {
    case USERNAME_UNIQUE_CONSTRAINT:
      return ErrorCode.USERNAME_TAKEN
    case EMAIL_UNIQUE_CONSTRAINT:
    case PENDING_EMAIL_UNIQUE_CONSTRAINT:
      return ErrorCode.CONFLICT
    default:
      return null
  }
}
