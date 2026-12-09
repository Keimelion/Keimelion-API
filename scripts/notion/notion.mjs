#!/usr/bin/env node
// Minimal Notion REST wrapper used by the dev agent instead of the Notion MCP server.
// Reads NOTION_TOKEN from process.env, then falls back to .env.local / .env in the CWD.
// Prints compact JSON on stdout; errors go to stderr with a non-zero exit code.

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const NOTION_API = 'https://api.notion.com/v1'
const DEFAULT_TIMEOUT_MS = 30_000
const NOTION_PAGE_SIZE_LIMIT = 100

function loadEnvFile(fileName) {
  try {
    const content = readFileSync(resolve(process.cwd(), fileName), 'utf-8')
    for (const line of content.split('\n')) {
      const trimmed = line.trim()
      if (trimmed.length === 0 || trimmed.startsWith('#')) continue
      const equalsIndex = trimmed.indexOf('=')
      if (equalsIndex === -1) continue
      const key = trimmed.slice(0, equalsIndex).trim()
      const rawValue = trimmed.slice(equalsIndex + 1).trim()
      const value = rawValue.replace(/^["']|["']$/g, '')
      if (process.env[key] === undefined) process.env[key] = value
    }
  } catch {
    // File does not exist or is unreadable — silently continue.
  }
}

if (process.env.NOTION_TOKEN === undefined) loadEnvFile('.env.local')
if (process.env.NOTION_TOKEN === undefined) loadEnvFile('.env')

const NOTION_VERSION = process.env.NOTION_VERSION ?? '2022-06-28'
const NOTION_TOKEN = process.env.NOTION_TOKEN
const NOTION_TIMEOUT_MS = Number(process.env.NOTION_TIMEOUT_MS ?? DEFAULT_TIMEOUT_MS)

const [, , command, ...args] = process.argv

function normalizeId(id) {
  const clean = id.replace(/[^0-9a-fA-F]/g, '')
  if (clean.length !== 32) return id
  return `${clean.slice(0, 8)}-${clean.slice(8, 12)}-${clean.slice(12, 16)}-${clean.slice(16, 20)}-${clean.slice(20)}`
}

async function notionFetch(path, init = {}) {
  if (!NOTION_TOKEN) {
    console.error('NOTION_TOKEN env var is required')
    process.exit(3)
  }
  let response
  try {
    response = await fetch(`${NOTION_API}${path}`, {
      ...init,
      signal: AbortSignal.timeout(NOTION_TIMEOUT_MS),
      headers: {
        Authorization: `Bearer ${NOTION_TOKEN}`,
        'Notion-Version': NOTION_VERSION,
        'Content-Type': 'application/json',
        ...(init.headers ?? {}),
      },
    })
  } catch (error) {
    if (error.name === 'TimeoutError' || error.cause?.name === 'TimeoutError') {
      console.error(`Notion API timeout after ${NOTION_TIMEOUT_MS}ms on ${path}`)
    } else {
      console.error(`Notion API network error on ${path}: ${error.message}`)
    }
    process.exit(2)
  }
  const body = await response.text()
  if (!response.ok) {
    console.error(`Notion API ${response.status} on ${path}: ${body}`)
    process.exit(2)
  }
  return body ? JSON.parse(body) : {}
}

function richTextToPlain(richText) {
  if (!Array.isArray(richText)) return ''
  return richText.map((node) => node.plain_text ?? '').join('')
}

function extractPropertyValue(property) {
  switch (property.type) {
    case 'title':
      return richTextToPlain(property.title)
    case 'rich_text':
      return richTextToPlain(property.rich_text)
    case 'select':
      return property.select?.name ?? null
    case 'status':
      return property.status?.name ?? null
    case 'multi_select':
      return property.multi_select.map((option) => option.name)
    case 'url':
      return property.url
    case 'email':
      return property.email
    case 'phone_number':
      return property.phone_number
    case 'number':
      return property.number
    case 'checkbox':
      return property.checkbox
    case 'date':
      return property.date
    case 'people':
      return property.people.map((person) => person.name ?? person.id)
    case 'relation':
      return property.relation.map((relation) => relation.id)
    case 'unique_id': {
      const prefix = property.unique_id.prefix
      const number = property.unique_id.number
      return prefix ? `${prefix}-${number}` : String(number)
    }
    case 'formula': {
      const formula = property.formula
      return formula[formula.type] ?? null
    }
    default:
      return null
  }
}

const NOTION_PROPERTY_TYPE_KEYS = new Set([
  'title',
  'rich_text',
  'select',
  'status',
  'multi_select',
  'url',
  'email',
  'phone_number',
  'number',
  'checkbox',
  'date',
  'people',
  'relation',
  'files',
])

function isAlreadyWrappedProperty(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  return Object.keys(value).some((key) => NOTION_PROPERTY_TYPE_KEYS.has(key))
}

function splitCsv(value) {
  return value
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
}

function buildPropertyPatch(type, rawValue) {
  switch (type) {
    case 'status':
      return { status: { name: rawValue } }
    case 'select':
      return { select: { name: rawValue } }
    case 'multi_select': {
      return { multi_select: splitCsv(rawValue).map((name) => ({ name })) }
    }
    case 'relation': {
      return { relation: splitCsv(rawValue).map((id) => ({ id })) }
    }
    case 'url':
      return { url: rawValue }
    case 'email':
      return { email: rawValue }
    case 'phone_number':
      return { phone_number: rawValue }
    case 'number': {
      const numeric = Number(rawValue)
      if (Number.isNaN(numeric)) {
        console.error(`Invalid number value: "${rawValue}"`)
        process.exit(1)
      }
      return { number: numeric }
    }
    case 'checkbox':
      return { checkbox: rawValue === 'true' }
    case 'date':
      return { date: { start: rawValue } }
    case 'title':
      return { title: [{ type: 'text', text: { content: rawValue } }] }
    case 'rich_text':
      return { rich_text: [{ type: 'text', text: { content: rawValue } }] }
    default:
      console.error(`Unsupported property type: ${type}`)
      process.exit(1)
  }
}

/**
 * Build a Notion property value from a loosely-typed JS value, routed by the
 * database-declared `type`. Accepts:
 *   - an already-wrapped Notion object  → pass-through
 *   - null                              → clear
 *   - boolean/number for matching types → wrap directly
 *   - array for multi_select/relation/people → wrap each entry
 *   - string → delegate to buildPropertyPatch (same auto-wrap as set-property)
 */
function buildPropertyValue(type, value, propName) {
  if (isAlreadyWrappedProperty(value)) return value
  if (value === null) return { [type]: null }
  if (Array.isArray(value)) {
    if (type === 'multi_select')
      return { multi_select: value.map((name) => ({ name: String(name) })) }
    if (type === 'relation') return { relation: value.map((id) => ({ id: String(id) })) }
    if (type === 'people') return { people: value.map((id) => ({ id: String(id) })) }
    console.error(`Property "${propName}" (${type}) does not accept an array value`)
    process.exit(1)
  }
  if (typeof value === 'boolean' && type === 'checkbox') return { checkbox: value }
  if (typeof value === 'number' && type === 'number') return { number: value }
  if (typeof value === 'object' && type === 'date') return { date: value }
  return buildPropertyPatch(type, String(value))
}

async function fetchPageBlocks(pageId) {
  const collected = []
  let cursor
  do {
    const query = cursor ? `?start_cursor=${cursor}` : ''
    const page = await notionFetch(`/blocks/${pageId}/children${query}`)
    collected.push(...page.results)
    cursor = page.has_more ? page.next_cursor : null
  } while (cursor)
  return collected
}

function blocksToPlain(blocks) {
  return blocks
    .map((block) => {
      const value = block[block.type]
      if (value?.rich_text) return richTextToPlain(value.rich_text)
      return ''
    })
    .filter((line) => line.length > 0)
    .join('\n')
}

async function fetchPageComments(pageId) {
  const collected = []
  let cursor
  do {
    const query = cursor ? `&start_cursor=${cursor}` : ''
    const page = await notionFetch(`/comments?block_id=${pageId}${query}`)
    collected.push(...page.results)
    cursor = page.has_more ? page.next_cursor : null
  } while (cursor)
  return collected.map((comment) => ({
    id: comment.id,
    created_time: comment.created_time,
    created_by: comment.created_by?.id,
    text: richTextToPlain(comment.rich_text),
    parent_discussion_id: comment.discussion_id,
  }))
}

async function fetchBlockedByTickets(relationIds) {
  const results = []
  for (const relationId of relationIds) {
    const page = await notionFetch(`/pages/${relationId}`)
    const properties = page.properties ?? {}
    const titleProperty = Object.values(properties).find((property) => property.type === 'title')
    const statusProperty = properties.Status
    results.push({
      id: page.id,
      url: page.url,
      title: titleProperty ? richTextToPlain(titleProperty.title) : null,
      status: statusProperty ? extractPropertyValue(statusProperty) : null,
    })
  }
  return results
}

async function getPage(rawId) {
  const pageId = normalizeId(rawId)
  const page = await notionFetch(`/pages/${pageId}`)
  const rawProperties = page.properties ?? {}
  const properties = {}
  let title = null
  for (const [name, property] of Object.entries(rawProperties)) {
    const value = extractPropertyValue(property)
    properties[name] = value
    if (property.type === 'title') title = value
  }
  const [blocks, comments] = await Promise.all([fetchPageBlocks(pageId), fetchPageComments(pageId)])
  const body = blocksToPlain(blocks)
  const blockedByIds = Array.isArray(rawProperties['Blocked By']?.relation)
    ? rawProperties['Blocked By'].relation.map((relation) => relation.id)
    : []
  const blockedBy = blockedByIds.length > 0 ? await fetchBlockedByTickets(blockedByIds) : []
  const output = {
    id: page.id,
    url: page.url,
    title,
    properties,
    body,
    blocked_by: blockedBy,
    comments,
  }
  process.stdout.write(`${JSON.stringify(output, null, 2)}\n`)
}

async function getPropertyType(pageId, propertyName) {
  const page = await notionFetch(`/pages/${pageId}`)
  const property = page.properties?.[propertyName]
  if (!property) {
    console.error(`Property "${propertyName}" not found on page ${pageId}`)
    process.exit(2)
  }
  return property.type
}

async function setProperty(rawId, propertyName, rawValue) {
  const pageId = normalizeId(rawId)
  const type = await getPropertyType(pageId, propertyName)
  const patch = buildPropertyPatch(type, rawValue)
  await notionFetch(`/pages/${pageId}`, {
    method: 'PATCH',
    body: JSON.stringify({ properties: { [propertyName]: patch } }),
  })
  process.stdout.write(`Updated ${propertyName} on ${pageId}\n`)
}

async function setStatus(rawId, status) {
  await setProperty(rawId, 'Status', status)
}

async function addComment(rawId, text) {
  const pageId = normalizeId(rawId)
  await notionFetch('/comments', {
    method: 'POST',
    body: JSON.stringify({
      parent: { page_id: pageId },
      rich_text: [{ type: 'text', text: { content: text } }],
    }),
  })
  process.stdout.write(`Comment added to ${pageId}\n`)
}

async function readJsonArg(arg, source) {
  let raw
  if (arg === '-') {
    const chunks = []
    for await (const chunk of process.stdin) chunks.push(chunk)
    raw = Buffer.concat(chunks).toString('utf-8')
  } else {
    raw = arg
  }
  try {
    return JSON.parse(raw)
  } catch (error) {
    console.error(`Invalid JSON for ${source}: ${error.message}`)
    process.exit(1)
  }
}

function summarizeResult(result) {
  const rawProperties = result.properties ?? {}
  const properties = {}
  let title = null
  for (const [name, property] of Object.entries(rawProperties)) {
    const value = extractPropertyValue(property)
    properties[name] = value
    if (property.type === 'title') title = value
  }
  return { id: result.id, url: result.url, object: result.object, title, properties }
}

async function search(query, objectType) {
  const body = { query, page_size: 25 }
  if (objectType) body.filter = { property: 'object', value: objectType }
  const response = await notionFetch('/search', { method: 'POST', body: JSON.stringify(body) })
  const results = (response.results ?? []).map((result) => {
    if (result.object === 'database') {
      const title = richTextToPlain(result.title ?? [])
      return { id: result.id, url: result.url, object: 'database', title }
    }
    return summarizeResult(result)
  })
  process.stdout.write(`${JSON.stringify(results, null, 2)}\n`)
}

async function queryDatabase(rawId, payloadArg) {
  const databaseId = normalizeId(rawId)
  const payload = payloadArg ? await readJsonArg(payloadArg, 'query-database payload') : {}
  const { limit, page_size, ...notionQuery } = payload
  const perRequest = Math.min(page_size ?? NOTION_PAGE_SIZE_LIMIT, NOTION_PAGE_SIZE_LIMIT)
  const collected = []
  let cursor
  do {
    const remaining = limit ? limit - collected.length : perRequest
    const body = { ...notionQuery, page_size: Math.min(perRequest, remaining) }
    if (cursor) body.start_cursor = cursor
    const page = await notionFetch(`/databases/${databaseId}/query`, {
      method: 'POST',
      body: JSON.stringify(body),
    })
    for (const result of page.results) {
      collected.push(summarizeResult(result))
      if (limit && collected.length >= limit) break
    }
    cursor = page.has_more ? page.next_cursor : null
  } while (cursor && (!limit || collected.length < limit))
  process.stdout.write(`${JSON.stringify(collected, null, 2)}\n`)
}

async function fetchDatabaseSchema(databaseId) {
  const database = await notionFetch(`/databases/${databaseId}`)
  const schema = {}
  for (const [name, property] of Object.entries(database.properties ?? {})) {
    const entry = { type: property.type }
    const options = property[property.type]?.options
    if (Array.isArray(options)) entry.options = options.map((option) => option.name)
    schema[name] = entry
  }
  return { id: database.id, title: richTextToPlain(database.title ?? []), properties: schema }
}

async function describeDatabase(rawId) {
  const databaseId = normalizeId(rawId)
  const schema = await fetchDatabaseSchema(databaseId)
  process.stdout.write(`${JSON.stringify(schema, null, 2)}\n`)
}

async function createPage(rawParentId, propertiesArg) {
  const parentId = normalizeId(rawParentId)
  const input = await readJsonArg(propertiesArg, 'create-page properties')
  const schema = await fetchDatabaseSchema(parentId)
  const properties = {}
  for (const [name, value] of Object.entries(input)) {
    const type = schema.properties[name]?.type
    if (!type) {
      console.error(`Property "${name}" does not exist on database ${parentId}`)
      process.exit(1)
    }
    properties[name] = buildPropertyValue(type, value, name)
  }
  const response = await notionFetch('/pages', {
    method: 'POST',
    body: JSON.stringify({
      parent: { database_id: parentId },
      properties,
    }),
  })
  process.stdout.write(`${JSON.stringify({ id: response.id, url: response.url }, null, 2)}\n`)
}

function printUsage() {
  process.stdout.write(
    [
      'Usage: node scripts/notion/notion.mjs <command> [args...]',
      '',
      'Read:',
      '  get-page <page-id>',
      '  describe-database <db-id>                  # print property names, types and select options',
      '  search <query> [<object-type>]             # object-type: page | database (optional).',
      '                                             # Full-text only — does NOT match unique_id prefixes like KEI-110;',
      '                                             # use query-database with a unique_id filter for ticket-ID lookups.',
      '  query-database <db-id> [<payload-json>]    # payload: {filter, sorts, page_size, limit}; use `-` for stdin',
      '                                             # page_size: rows per request (max 100). limit: total cap (default: all).',
      '',
      'Write:',
      '  set-status <page-id> <status>              # convenience for the Status property',
      '  set-property <page-id> <name> <value>      # any property; type auto-detected (relation/multi_select: comma-separated)',
      '  add-comment <page-id> <text>',
      '  create-page <database-id> <properties>     # properties: JSON object; use `-` for stdin.',
      '                                             # Each value may be a plain string/number/bool/array/null — the wrapper',
      '                                             # fetches the DB schema and auto-wraps per property type. Pass a fully',
      '                                             # Notion-shaped object (e.g. {rich_text:[...]}) to override the auto-wrap.',
      '',
      'Env:',
      '  NOTION_TOKEN       (required) Notion integration secret',
      '  NOTION_VERSION     (optional) Notion API version, default 2022-06-28',
      '  NOTION_TIMEOUT_MS  (optional) Per-request timeout in ms, default 30000',
      '',
    ].join('\n'),
  )
}

async function main() {
  switch (command) {
    case 'get-page': {
      if (!args[0]) {
        printUsage()
        process.exit(1)
      }
      await getPage(args[0])
      return
    }
    case 'set-status': {
      if (!args[0] || !args[1]) {
        printUsage()
        process.exit(1)
      }
      await setStatus(args[0], args[1])
      return
    }
    case 'set-property': {
      if (!args[0] || !args[1] || args[2] === undefined) {
        printUsage()
        process.exit(1)
      }
      await setProperty(args[0], args[1], args[2])
      return
    }
    case 'add-comment': {
      if (!args[0] || !args[1]) {
        printUsage()
        process.exit(1)
      }
      await addComment(args[0], args[1])
      return
    }
    case 'search': {
      if (!args[0]) {
        printUsage()
        process.exit(1)
      }
      await search(args[0], args[1])
      return
    }
    case 'query-database': {
      if (!args[0]) {
        printUsage()
        process.exit(1)
      }
      await queryDatabase(args[0], args[1])
      return
    }
    case 'describe-database': {
      if (!args[0]) {
        printUsage()
        process.exit(1)
      }
      await describeDatabase(args[0])
      return
    }
    case 'create-page': {
      if (!args[0] || !args[1]) {
        printUsage()
        process.exit(1)
      }
      await createPage(args[0], args[1])
      return
    }
    case 'help':
    case '--help':
    case undefined:
      printUsage()
      return
    default:
      console.error(`Unknown command: ${command}`)
      printUsage()
      process.exit(1)
  }
}

try {
  await main()
} catch (error) {
  console.error(`Unexpected error: ${error.message}`)
  process.exit(2)
}
