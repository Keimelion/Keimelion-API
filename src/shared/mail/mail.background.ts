import { readErrorName } from '../utils/error.js'
import { logger } from '../utils/logger.js'
import { sendMail } from './mail.sender.js'
import type { SendMailInput } from './mail.sender.js'

// Resolves null when there is nothing left to send, e.g. the data the email describes is gone
export type ComposeMail = () => SendMailInput | Promise<SendMailInput | null>

// The request never waits for the provider and a provider failure never fails it.
// Compliance: the failure log carries neither the recipient nor the link of the email.
export function sendMailInBackground(failureEvent: string, composeMail: ComposeMail): void {
  void deliverMail(failureEvent, composeMail)
}

async function deliverMail(failureEvent: string, composeMail: ComposeMail): Promise<void> {
  try {
    const mail = await composeMail()
    if (mail === null) return

    const result = await sendMail(mail)
    if (result.isSuccess) return

    logger.warn({ event: failureEvent, reason: result.reason })
  } catch (error) {
    logger.error({ event: failureEvent, errorName: readErrorName(error) })
  }
}
