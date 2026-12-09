import { deleteResolvedListInvitesOlderThan } from '../../db/entities/list-invites/list-invites.repository.js'
import { ONE_DAY_MS } from '../../shared/utils/time.js'
import { createCronJob } from '../create-cron-job.js'

const LIST_INVITE_PURGE_SCHEDULE = '25 * * * *'

// GDPR data minimisation: a declined or revoked invite keeps the invitee's email for 30 days after
// its resolution, then the row is deleted. Accepted rows live as long as the membership (deleted
// on remove / leave); expired ones are kept until resent, revoked or the list is deleted (KEI-240).
const RESOLVED_INVITE_RETENTION_DAYS = 30

function runResolvedListInvitePurge(): Promise<number> {
  return deleteResolvedListInvitesOlderThan(
    new Date(Date.now() - RESOLVED_INVITE_RETENTION_DAYS * ONE_DAY_MS),
  )
}

export const purgeResolvedListInvites = createCronJob({
  name: 'Resolved list invite purge',
  schedule: LIST_INVITE_PURGE_SCHEDULE,
  run: runResolvedListInvitePurge,
})
