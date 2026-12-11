import { findOpenInvitesForLists } from '../../db/entities/list-invites/list-invites.repository.js'
import { toInviteSummary, toMemberSummary } from '../../shared/types/collaborator.js'
import { InviteStatuses, ListUserRoles } from '@keimelion/sdk/enums'
import type { CollaboratorSummary } from '../../shared/types/collaborator.js'
import type { ListRowWithOwner, ListUserWithUser } from '../../shared/types/list.js'
import { isActiveAccount } from '../../shared/types/user.js'

interface CollaboratorSortable {
  summary: CollaboratorSummary
  createdAt: Date
}

// Members come from the already-hydrated `row.listUsers`; only open (pending or expired) invites need a query.
export async function buildCollaboratorsByListId(
  rows: ListRowWithOwner[],
  now: Date = new Date(),
): Promise<Map<string, CollaboratorSummary[]>> {
  const openInvites = await findOpenInvitesForLists(rows.map((row) => row.id))

  const buckets = new Map<string, CollaboratorSortable[]>()
  for (const row of rows) {
    buckets.set(
      row.id,
      row.listUsers
        .filter(isVisibleMember)
        .map((member) => ({ summary: toMemberSummary(member), createdAt: member.createdAt })),
    )
  }
  for (const invite of openInvites) {
    buckets.get(invite.listId)?.push({
      summary: toInviteSummary(invite, now),
      createdAt: invite.createdAt,
    })
  }

  const result = new Map<string, CollaboratorSummary[]>()
  for (const [listId, bucket] of buckets) {
    bucket.sort(compareSortable)
    result.set(
      listId,
      bucket.map((entry) => entry.summary),
    )
  }
  return result
}

export async function buildCollaboratorsForList(
  row: ListRowWithOwner,
  now: Date = new Date(),
): Promise<CollaboratorSummary[]> {
  const byListId = await buildCollaboratorsByListId([row], now)
  return byListId.get(row.id) ?? []
}

function compareSortable(left: CollaboratorSortable, right: CollaboratorSortable): number {
  const priorityDiff = rolePriority(left.summary) - rolePriority(right.summary)
  if (priorityDiff !== 0) return priorityDiff
  return left.createdAt.getTime() - right.createdAt.getTime()
}

function rolePriority(summary: CollaboratorSummary): number {
  if (summary.role === ListUserRoles.OWNER) return 0
  if (summary.status === InviteStatuses.ACCEPTED) return 1
  return 2
}

// A banned editor disappears from the members of the list (shadow ban); the owner always stays.
// Viewers are never shown.
function isVisibleMember(member: ListUserWithUser): boolean {
  if (member.role === ListUserRoles.VIEWER) return false
  return member.role === ListUserRoles.OWNER || isActiveAccount(member.user)
}
