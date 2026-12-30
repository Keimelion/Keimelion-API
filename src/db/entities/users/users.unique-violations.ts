import { ErrorCode } from '@keimelion/sdk/enums'
import { findPgConstraintName, isPgUniqueViolation } from '../../../shared/db/pg-errors.js'

// Names of the unique constraints of users.schema.ts and email-change-requests.schema.ts, as PostgreSQL reports them.
const USERNAME_UNIQUE_CONSTRAINT = 'users_username_unique'
const EMAIL_UNIQUE_CONSTRAINT = 'users_email_lower_unique'
const GOOGLE_ID_UNIQUE_CONSTRAINT = 'users_google_id_unique'
const REQUESTED_EMAIL_UNIQUE_CONSTRAINT = 'email_change_requests_new_email_unique'

// The error code for a user write refused because another account holds the email, the Google account or
// the username; null for any other error, which the caller rethrows.
export function findUserUniqueErrorCode(error: unknown): ErrorCode | null {
  if (!isPgUniqueViolation(error)) return null
  switch (findPgConstraintName(error)) {
    case USERNAME_UNIQUE_CONSTRAINT:
      return ErrorCode.USERNAME_TAKEN
    case EMAIL_UNIQUE_CONSTRAINT:
    case GOOGLE_ID_UNIQUE_CONSTRAINT:
    case REQUESTED_EMAIL_UNIQUE_CONSTRAINT:
      return ErrorCode.CONFLICT
    default:
      return null
  }
}
