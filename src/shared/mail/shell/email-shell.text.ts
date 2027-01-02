import { EMAIL_SHELL_COPY } from './email-shell.copy.js'
import type { EmailShellCopy } from './email-shell.copy.js'
import type {
  EmailInfoBox,
  EmailParagraph,
  EmailShellContent,
  EmailTextRun,
} from './email-shell.js'

const PARAGRAPH_SEPARATOR = '\n\n'
const FOOTER_SEPARATOR = '—'

export function renderEmailText(content: EmailShellContent): string {
  const copy = EMAIL_SHELL_COPY[content.locale]
  const blocks = [
    `${capitalize(content.kicker)}\n${content.title}`,
    copy.greeting(content.recipientName),
    ...content.paragraphs.map(renderParagraphText),
    `${content.action.label}${copy.labelSeparator}\n${content.action.url}`,
    ...renderInfoBoxBlocks(content.infoBox),
    ...(content.closingNote === null ? [] : [renderParagraphText(content.closingNote)]),
    `${copy.signoff}\n${copy.signature}`,
    renderFooterBlock(content, copy),
  ]
  return `${blocks.join(PARAGRAPH_SEPARATOR)}\n`
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1)
}

function renderParagraphText(paragraph: EmailParagraph): string {
  return [paragraph].flat().map(renderTextRunText).join('')
}

// Plain text has no anchors: a link shows its label followed by its URL
function renderTextRunText(run: EmailTextRun): string {
  if (typeof run === 'string') return run
  if ('link' in run) return `${run.link.label} (${run.link.url})`
  return run.strong
}

// One block, as in the HTML box: the highlight can be the start of the sentence the text ends
function renderInfoBoxBlocks(infoBox: EmailInfoBox | null): string[] {
  if (infoBox === null) return []
  return [`${infoBox.highlight} ${infoBox.text}`]
}

function renderFooterBlock(content: EmailShellContent, copy: EmailShellCopy): string {
  const links = content.footerLinks.map((link) => `${link.label}${copy.labelSeparator} ${link.url}`)
  const reason = content.footerReason === null ? [] : [content.footerReason]
  return [FOOTER_SEPARATOR, ...reason, copy.publisher, copy.contact, ...links].join('\n')
}
