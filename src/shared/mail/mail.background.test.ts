import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./mail.sender.js', () => ({ sendMail: vi.fn() }))

vi.mock('../utils/logger.js', () => ({
  logger: {
    warn: vi.fn(),
    error: vi.fn(),
  },
}))

import { logger } from '../utils/logger.js'
import { sendMailInBackground } from './mail.background.js'
import { sendMail } from './mail.sender.js'

const FAILURE_EVENT = 'test_email_failed'
const MAIL = { to: 'guest@example.com', subject: 'Subject', html: '<p>Hi</p>', text: 'Hi' }

describe('sendMailInBackground', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(sendMail).mockResolvedValue({ isSuccess: true, messageId: 'message-1' })
  })

  it('sends a mail composed asynchronously', async () => {
    sendMailInBackground(FAILURE_EVENT, () => Promise.resolve(MAIL))

    await vi.waitFor(() => {
      expect(sendMail).toHaveBeenCalledExactlyOnceWith(MAIL)
    })
  })

  it('sends nothing when the composer resolves null', async () => {
    const composeMail = vi.fn(() => Promise.resolve(null))

    sendMailInBackground(FAILURE_EVENT, composeMail)

    await vi.waitFor(() => {
      expect(composeMail).toHaveBeenCalledOnce()
    })
    expect(sendMail).not.toHaveBeenCalled()
    expect(logger.warn).not.toHaveBeenCalled()
  })

  it('logs the failure event and the error name, never the recipient, when composing throws', async () => {
    sendMailInBackground(FAILURE_EVENT, () =>
      Promise.reject(new TypeError(`no data for ${MAIL.to}`)),
    )

    await vi.waitFor(() => {
      expect(logger.error).toHaveBeenCalledExactlyOnceWith({
        event: FAILURE_EVENT,
        errorName: 'TypeError',
      })
    })
    expect(sendMail).not.toHaveBeenCalled()
  })
})
