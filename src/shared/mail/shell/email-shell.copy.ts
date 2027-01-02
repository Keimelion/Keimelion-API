import type { Locale } from '@keimelion/sdk/enums'
import { EMAIL_CONTACT_ADDRESS } from '../mail.constants.js'

// Lowercase wordmark, identical in every locale
export const EMAIL_BRAND_NAME = 'keimêlion'

export interface EmailShellCopy {
  greeting: (recipientName: string | null) => string
  labelSeparator: string
  fallbackLabel: string
  signoff: string
  signature: string
  tagline: string
  publisher: string
  contact: string
}

// Compliance: the publisher identity must match the legal notice of the web app.
export const EMAIL_SHELL_COPY: Record<Locale, EmailShellCopy> = {
  fr: {
    greeting: (recipientName) =>
      recipientName === null ? 'Bonjour,' : `Bonjour ${recipientName},`,
    labelSeparator: ' :',
    fallbackLabel: 'Le bouton ne fonctionne pas ? Copiez ce lien dans votre navigateur :',
    signoff: 'À très vite,',
    signature: "L'équipe Keimêlion",
    tagline: "le trésor que l'on garde",
    publisher: 'Keimêlion est édité par un particulier, à titre non professionnel.',
    contact: `Une question ? ${EMAIL_CONTACT_ADDRESS}`,
  },
  en: {
    greeting: (recipientName) => (recipientName === null ? 'Hello,' : `Hello ${recipientName},`),
    labelSeparator: ':',
    fallbackLabel: 'Button not working? Copy this link into your browser:',
    signoff: 'See you soon,',
    signature: 'The Keimêlion team',
    tagline: 'the treasure you keep',
    publisher: 'Keimêlion is published by a private individual, on a non-professional basis.',
    contact: `Questions? ${EMAIL_CONTACT_ADDRESS}`,
  },
}
