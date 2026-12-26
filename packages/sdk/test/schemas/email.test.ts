import { describe, expect, it } from 'vitest'
import { adminUsersCreateRequestSchema } from '../../src/schemas/admin/users/create-user.js'
import { forgotPasswordRequestSchema } from '../../src/schemas/auth/forgot-password.js'
import { loginRequestSchema } from '../../src/schemas/auth/login.js'
import { registerRequestSchema } from '../../src/schemas/auth/register.js'
import { resendVerificationRequestSchema } from '../../src/schemas/auth/resend-verification.js'
import { collaboratorsCreateInviteRequestSchema } from '../../src/schemas/collaborators/create-invite.js'
import { EMAIL_MAX_LENGTH, emailSchema } from '../../src/schemas/_shared/email.js'

const EMAIL_DOMAIN = '@example.com'
const MAX_LENGTH_EMAIL = `${'a'.repeat(EMAIL_MAX_LENGTH - EMAIL_DOMAIN.length)}${EMAIL_DOMAIN}`
const TOO_LONG_EMAIL = `a${MAX_LENGTH_EMAIL}`

describe('emailSchema', () => {
  it('accepts an email of exactly the maximum length', () => {
    expect(emailSchema.parse(MAX_LENGTH_EMAIL)).toBe(MAX_LENGTH_EMAIL)
  })

  it('rejects an email over the maximum length', () => {
    expect(emailSchema.safeParse(TOO_LONG_EMAIL).success).toBe(false)
  })

  it('measures the length after trimming surrounding whitespace', () => {
    expect(emailSchema.parse(`  ${MAX_LENGTH_EMAIL} `)).toBe(MAX_LENGTH_EMAIL)
  })
})

describe.each([
  ['loginRequestSchema', loginRequestSchema],
  ['registerRequestSchema', registerRequestSchema],
  ['forgotPasswordRequestSchema', forgotPasswordRequestSchema],
  ['resendVerificationRequestSchema', resendVerificationRequestSchema],
  ['collaboratorsCreateInviteRequestSchema', collaboratorsCreateInviteRequestSchema],
  ['adminUsersCreateRequestSchema', adminUsersCreateRequestSchema],
])('%s', (_name, schema) => {
  it('reports an email over the maximum length on the email path', () => {
    const result = schema.safeParse({ email: TOO_LONG_EMAIL })

    expect(result.error?.issues.map((issue) => issue.path.join('.'))).toContain('email')
  })
})
