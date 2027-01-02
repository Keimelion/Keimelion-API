import { describe, expect, it } from 'vitest'
import { renderEmail } from './email-shell.js'
import type { EmailLinkText, EmailShellContent } from './email-shell.js'
import { EMAIL_BANNER_COLORS, EmailBannerThemes } from './email-shell.theme.js'

const ACTION_URL = 'https://keimelion.test/confirm#token=abc'

const content: EmailShellContent = {
  locale: 'fr',
  subject: 'Sujet',
  preheader: 'Aperçu dans la boîte',
  bannerTheme: EmailBannerThemes.ACCOUNT,
  kicker: 'presque emballé !',
  title: "Il ne reste qu'un clic.",
  recipientName: null,
  paragraphs: ['Premier paragraphe.'],
  action: { label: 'Confirmer', url: ACTION_URL },
  infoBox: { highlight: 'Valable 7 jours.', text: 'Ensuite, un seul e-mail.' },
  closingNote: 'Ignorez cet e-mail.',
  footerReason: null,
  footerLinks: [
    { label: 'Politique de confidentialité', url: 'https://keimelion.test/privacy' },
    { label: 'Supprimer mon inscription', url: 'https://keimelion.test/delete#token=def' },
  ],
}

function indexesOf(html: string, fragments: string[]): number[] {
  return fragments.map((fragment) => html.indexOf(fragment))
}

describe('renderEmail', () => {
  it('renders the v2 modules in order', () => {
    const { html } = renderEmail(content)

    const positions = indexesOf(html, [
      'Aperçu dans la boîte',
      'keimêlion',
      EMAIL_BANNER_COLORS.account,
      'presque emballé !',
      'Il ne reste qu&#39;un clic.',
      'Premier paragraphe.',
      '>Confirmer</a>',
      'Valable 7 jours.',
      'Le bouton ne fonctionne pas ?',
      'dashed',
      'Ignorez cet e-mail.',
      'L&#39;équipe Keimêlion',
      'le trésor que l&#39;on garde',
      'Keimêlion est édité par un particulier',
      'contact@keimelion.app',
      'Supprimer mon inscription',
    ])
    expect(positions.every((position) => position >= 0)).toBe(true)
    expect(positions).toEqual([...positions].sort((left, right) => left - right))
  })

  it('stays within what email clients render', () => {
    const { html } = renderEmail(content)

    expect(html).not.toMatch(/<svg|display:\s*flex|transform:|box-shadow|<script|@import|<link/)
    expect(html).toContain('role="presentation"')
    expect(html).not.toContain('border-bottom')
    expect(html).toContain('background: #6E0F2C; padding: 0 0 4px')
    expect(html).toContain('prefers-color-scheme: dark')
  })

  it('escapes every interpolated value', () => {
    const { html } = renderEmail({
      ...content,
      title: '<b>"Hi" & bye</b>',
      action: { label: 'Go', url: 'https://keimelion.test/?a=1&b="2"' },
    })

    expect(html).toContain('&lt;b&gt;&quot;Hi&quot; &amp; bye&lt;/b&gt;')
    expect(html).toContain('href="https://keimelion.test/?a=1&amp;b=&quot;2&quot;"')
    expect(html).not.toContain('<b>"Hi"')
  })

  it.each([
    ['fr', 'Bonjour'],
    ['en', 'Hello'],
  ] as const)('greets the recipient by name in %s, escaped in the HTML', (locale, greeting) => {
    const { html, text } = renderEmail({ ...content, locale, recipientName: 'Léa<3' })

    expect(html).toContain(`>${greeting} Léa&lt;3,</p>`)
    expect(text).toContain(`\n\n${greeting} Léa<3,\n\n`)
  })

  it('repeats the button URL as the fallback link', () => {
    const { html } = renderEmail(content)

    expect(html.split(`href="${ACTION_URL}"`)).toHaveLength(3)
  })

  it('omits the optional info box and closing note', () => {
    const { html, text } = renderEmail({ ...content, infoBox: null, closingNote: null })

    expect(html).not.toContain('Valable 7 jours.')
    expect(html).not.toContain('Ignorez cet e-mail.')
    expect(text).not.toContain('Valable 7 jours.')
  })

  it('colours the banner after the email theme', () => {
    const { html } = renderEmail({ ...content, bannerTheme: EmailBannerThemes.LAUNCH })

    expect(html).toContain(`bgcolor="${EMAIL_BANNER_COLORS.launch}"`)
    expect(html).toContain('src="http://localhost:3000/assets/mail/banner-launch.png"')
  })

  it('scales the banner with its width so the illustration keeps its ratio on phones', () => {
    const { html } = renderEmail(content)
    const bannerImage = /<img src="[^"]*banner-account\.png"[^>]*>/.exec(html)?.[0] ?? ''

    expect(bannerImage).toContain('width: 100%')
    expect(bannerImage).toContain('height: auto')
    expect(html).not.toMatch(/\.k-banner[^{]*\{[^}]*height/)
  })

  it('loads the logo mark and banner from the API email assets, as decorative images', () => {
    const { html } = renderEmail(content)

    expect(html).toContain('src="http://localhost:3000/assets/mail/banner-account.png"')
    expect(html.split('src="http://localhost:3000/assets/mail/mark.png"')).toHaveLength(4)
    expect(html.match(/<img /g)).toHaveLength(4)
    expect(html.match(/<img [^>]*alt=""/g)).toHaveLength(4)
  })

  it('renders a plain-text version with the same content', () => {
    const { text, subject } = renderEmail(content)

    expect(subject).toBe('Sujet')
    expect(text).toBe(`Presque emballé !
Il ne reste qu'un clic.

Bonjour,

Premier paragraphe.

Confirmer :
${ACTION_URL}

Valable 7 jours. Ensuite, un seul e-mail.

Ignorez cet e-mail.

À très vite,
L'équipe Keimêlion

—
Keimêlion est édité par un particulier, à titre non professionnel.
Une question ? contact@keimelion.app
Politique de confidentialité : https://keimelion.test/privacy
Supprimer mon inscription : https://keimelion.test/delete#token=def
`)
  })

  it('sets the bold runs of a paragraph in strong, escaped, and keeps them inline in the text', () => {
    const { html, text } = renderEmail({
      ...content,
      paragraphs: [
        ['Un compte ', { strong: '<modérateur>' }, ' pour ', { strong: 'a&b@x.fr' }, '.'],
      ],
    })

    expect(html).toContain(
      'Un compte <strong>&lt;modérateur&gt;</strong> pour <strong>a&amp;b@x.fr</strong>.</p>',
    )
    expect(text).toContain('\n\nUn compte <modérateur> pour a&b@x.fr.\n\n')
  })

  it('renders a link run as an escaped inline anchor, and as its label and URL in the text', () => {
    const shopRun: EmailLinkText = {
      link: { label: 'Voir <la> boutique', url: 'https://keimelion.test/go?a=1&b=2' },
    }
    const { html, text } = renderEmail({ ...content, paragraphs: [['Envie ? ', shopRun, '.']] })

    expect(html).toContain(
      'Envie ? <a class="k-link" href="https://keimelion.test/go?a=1&amp;b=2" target="_blank"',
    )
    expect(html).toContain('>Voir &lt;la&gt; boutique</a>.</p>')
    expect(text).toContain(
      '\n\nEnvie ? Voir <la> boutique (https://keimelion.test/go?a=1&b=2).\n\n',
    )
  })

  it('renders the runs of a closing note, links included', () => {
    const signupRun: EmailLinkText = {
      link: { label: 'Créer un compte', url: 'https://keimelion.test/signup' },
    }
    const { html, text } = renderEmail({ ...content, closingNote: ['Pas de compte ? ', signupRun] })

    expect(html).toContain('Pas de compte ? <a class="k-link" href="https://keimelion.test/signup"')
    expect(text).toContain(
      '\n\nPas de compte ? Créer un compte (https://keimelion.test/signup)\n\n',
    )
  })

  it('opens the footer with the reason the recipient gets the email', () => {
    const reason = 'Vous recevez cet e-mail car <Léa> vous a invité.'
    const { html, text } = renderEmail({ ...content, footerReason: reason })

    const positions = indexesOf(html, [
      'le trésor que l&#39;on garde',
      'Vous recevez cet e-mail car &lt;Léa&gt; vous a invité.',
      'Keimêlion est édité par un particulier',
    ])
    expect(positions.every((position) => position >= 0)).toBe(true)
    expect(positions).toEqual([...positions].sort((left, right) => left - right))
    expect(text).toContain(`—\n${reason}\nKeimêlion est édité par`)
  })

  it.each(Object.values(EmailBannerThemes))(
    'loads the %s banner from the API email assets',
    (theme) => {
      const { html } = renderEmail({ ...content, bannerTheme: theme })

      expect(html).toContain(`bgcolor="${EMAIL_BANNER_COLORS[theme]}"`)
      expect(html).toContain(`src="http://localhost:3000/assets/mail/banner-${theme}.png"`)
    },
  )

  it('uses the English shell copy for an English email', () => {
    const { html, text } = renderEmail({ ...content, locale: 'en' })

    expect(html).toContain('<html lang="en">')
    expect(html).toContain('Button not working? Copy this link into your browser:')
    expect(text).toContain('See you soon,\nThe Keimêlion team')
    expect(text).toContain('Keimêlion is published by a private individual')
  })
})
