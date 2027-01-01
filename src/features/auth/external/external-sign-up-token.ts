import { jwtVerify, SignJWT } from 'jose'
import { z } from 'zod'
import type { ExternalProvider } from '@keimelion/sdk/enums'
import { encodeSecret, JWT_ALGORITHM } from '../jwt.service.js'
import type { ExternalIdentity } from './external.types.js'

const SIGN_UP_TOKEN_EXPIRES_IN = '10m'

const claimsSchema = z.object({
  providerAccountId: z.string().min(1),
  email: z.string().min(1),
  firstName: z.string().nullable(),
  pictureUrl: z.string().nullable(),
})

export type RegistrableIdentity = Pick<
  ExternalIdentity,
  'provider' | 'providerAccountId' | 'firstName' | 'pictureUrl'
> & { email: string }

// The provider's code is single-use: the token keeps what it proved while the visitor decides whether
// to create an account. Its audience and its missing role keep it from ever passing for a session.
export async function signSignUpToken({
  provider,
  providerAccountId,
  email,
  firstName,
  pictureUrl,
}: RegistrableIdentity): Promise<string> {
  return new SignJWT({ providerAccountId, email, firstName, pictureUrl })
    .setProtectedHeader({ alg: JWT_ALGORITHM })
    .setAudience(buildAudience(provider))
    .setIssuedAt()
    .setExpirationTime(SIGN_UP_TOKEN_EXPIRES_IN)
    .sign(encodeSecret())
}

export async function verifySignUpToken(
  provider: ExternalProvider,
  token: string,
): Promise<RegistrableIdentity | null> {
  try {
    const { payload } = await jwtVerify(token, encodeSecret(), {
      algorithms: [JWT_ALGORITHM],
      audience: buildAudience(provider),
    })
    return { provider, ...claimsSchema.parse(payload) }
  } catch {
    return null
  }
}

function buildAudience(provider: ExternalProvider): string {
  return `external-sign-up:${provider}`
}
