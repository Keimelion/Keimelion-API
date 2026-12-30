import { randomInt } from 'crypto'
import { USERNAME_MAX_LENGTH, usernameSchema } from '@keimelion/sdk/schemas'

const SUFFIX_MIN = 1000
const SUFFIX_MAX = 10_000
const SUFFIX_LENGTH = 4
const FORBIDDEN_CHARACTERS = /[^\p{L}\p{M}\p{N}_-]+/gu
const EDGE_DASHES = /^-+|-+$/g

// Usernames to try in turn for a new account: the first name given by the provider, the first name with
// random digits when it is taken, then none. The username is public on shared lists, so the family name
// never enters it; the user can change it in their profile.
export function buildUsernameCandidates(firstName: string | null): (string | null)[] {
  const username = toUsername(firstName ?? '')
  if (username === null) return [null]
  return [username, `${username}${String(randomInt(SUFFIX_MIN, SUFFIX_MAX))}`, null]
}

function toUsername(firstName: string): string | null {
  const username = firstName
    .normalize('NFC')
    .replace(FORBIDDEN_CHARACTERS, '-')
    .slice(0, USERNAME_MAX_LENGTH - SUFFIX_LENGTH)
    .replace(EDGE_DASHES, '')
  const parsed = usernameSchema.safeParse(username)
  return parsed.success ? parsed.data : null
}
