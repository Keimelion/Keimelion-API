import { findLinkedProviders } from '../../db/entities/external-accounts/external-accounts.repository.js'
import { toCurrentUserDetail } from '../../shared/types/user.js'
import type { CurrentUserDetail, UserRowWithAvatar } from '../../shared/types/user.js'

export async function loadCurrentUserDetail(user: UserRowWithAvatar): Promise<CurrentUserDetail> {
  return toCurrentUserDetail(user, await findLinkedProviders(user.id))
}
