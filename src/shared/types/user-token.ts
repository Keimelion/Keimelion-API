import type { UserToken } from '../../db/entities/user-tokens/user-tokens.schema.js'
import type { User } from '../../db/entities/users/users.schema.js'

export interface UserTokenRowWithUser extends UserToken {
  user: User
}
