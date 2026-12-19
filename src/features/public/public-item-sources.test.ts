import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ErrorCode } from '@keimelion/sdk/enums'
import { apiErrorBodySchema } from '@keimelion/sdk/schemas'
import { db } from '../../db/client.js'
import { apiRequest } from '../../shared/test/api-request.js'
import { logger } from '../../shared/utils/logger.js'
import type { Shop } from '../../db/entities/shops/shops.schema.js'
import type { ItemSourceWithShop } from '../../shared/types/item.js'

vi.mock('../../shared/utils/logger.js', () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}))

const SOURCE_ID = '00000000-0000-0000-0000-000000000050'
const SHOP_ID = '00000000-0000-0000-0000-000000000060'
const SOURCE_URL = 'https://shop.example.com/product/42'
const AFFILIATE_URL = 'https://shop.example.com/product/42?tag=keimelion-21'
const CLICK_PATH = `/v1/public/item-sources/${SOURCE_ID}/click`
const CLICK_RECORDING_FAILED_EVENT = 'affiliate_click_recording_failed'

const SHOP: Shop = {
  id: SHOP_ID,
  slug: 'shop',
  name: 'Shop',
  domain: 'shop.example.com',
  logoUrl: null,
  isAffiliated: false,
  sortOrder: 0,
  createdAt: new Date('2024-01-01'),
  updatedAt: new Date('2024-01-01'),
}

const AFFILIATED_SHOP: Shop = { ...SHOP, isAffiliated: true }

const ITEM_SOURCE: ItemSourceWithShop = {
  id: SOURCE_ID,
  itemId: '00000000-0000-0000-0000-000000000020',
  shopId: SHOP_ID,
  sourceUrl: SOURCE_URL,
  originalUrl: SOURCE_URL,
  affiliateUrl: null,
  createdByUserId: null,
  price: '19.99',
  currency: 'EUR',
  createdAt: new Date('2024-01-01'),
  updatedAt: new Date('2024-01-01'),
  shop: SHOP,
}

function mockItemSource(source: ItemSourceWithShop | undefined): void {
  vi.mocked(db.query.itemSources.findFirst).mockResolvedValueOnce(source)
}

function mockClickInsert(error: Error | null = null): ReturnType<typeof vi.fn> {
  const valuesSpy = vi.fn(() => (error === null ? Promise.resolve() : Promise.reject(error)))
  vi.mocked(db.insert).mockReturnValueOnce({ values: valuesSpy } as never)
  return valuesSpy
}

async function expectNotFound(response: Response): Promise<void> {
  expect(response.status).toBe(404)
  expect(apiErrorBodySchema.parse(await response.json()).code).toBe(ErrorCode.NOT_FOUND)
}

describe('GET /v1/public/item-sources/:id/click', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('redirects to the source URL and records a non-affiliated click when the shop is not affiliated', async () => {
    mockItemSource(ITEM_SOURCE)
    const valuesSpy = mockClickInsert()

    const response = await apiRequest(CLICK_PATH)

    expect(response.status).toBe(302)
    expect(response.headers.get('Location')).toBe(SOURCE_URL)
    expect(valuesSpy).toHaveBeenCalledTimes(1)
    expect(valuesSpy).toHaveBeenCalledWith({
      itemSourceId: SOURCE_ID,
      shopId: SHOP_ID,
      isAffiliated: false,
    })
  })

  it('ignores a stored affiliate URL when the shop is no longer affiliated', async () => {
    mockItemSource({ ...ITEM_SOURCE, affiliateUrl: AFFILIATE_URL })
    const valuesSpy = mockClickInsert()

    const response = await apiRequest(CLICK_PATH)

    expect(response.headers.get('Location')).toBe(SOURCE_URL)
    expect(valuesSpy).toHaveBeenCalledWith(expect.objectContaining({ isAffiliated: false }))
  })

  it('redirects to the source URL and records a click without shop when the source has no shop', async () => {
    mockItemSource({ ...ITEM_SOURCE, shopId: null, shop: null })
    const valuesSpy = mockClickInsert()

    const response = await apiRequest(CLICK_PATH)

    expect(response.status).toBe(302)
    expect(response.headers.get('Location')).toBe(SOURCE_URL)
    expect(valuesSpy).toHaveBeenCalledWith({
      itemSourceId: SOURCE_ID,
      shopId: null,
      isAffiliated: false,
    })
  })

  it('redirects to the affiliate URL and records an affiliated click when the shop is affiliated', async () => {
    mockItemSource({ ...ITEM_SOURCE, affiliateUrl: AFFILIATE_URL, shop: AFFILIATED_SHOP })
    const valuesSpy = mockClickInsert()

    const response = await apiRequest(CLICK_PATH)

    expect(response.status).toBe(302)
    expect(response.headers.get('Location')).toBe(AFFILIATE_URL)
    expect(valuesSpy).toHaveBeenCalledWith({
      itemSourceId: SOURCE_ID,
      shopId: SHOP_ID,
      isAffiliated: true,
    })
  })

  it('falls back to the source URL when the affiliated shop has no affiliate URL for the source', async () => {
    mockItemSource({ ...ITEM_SOURCE, shop: AFFILIATED_SHOP })
    const valuesSpy = mockClickInsert()

    const response = await apiRequest(CLICK_PATH)

    expect(response.status).toBe(302)
    expect(response.headers.get('Location')).toBe(SOURCE_URL)
    expect(valuesSpy).toHaveBeenCalledWith(expect.objectContaining({ isAffiliated: false }))
  })

  it('works without an authentication token', async () => {
    mockItemSource(ITEM_SOURCE)
    mockClickInsert()

    const response = await apiRequest(CLICK_PATH)

    expect(response.status).toBe(302)
    expect(vi.mocked(db.query.users.findFirst)).not.toHaveBeenCalled()
  })

  it('returns 404 and records nothing when the source does not exist', async () => {
    mockItemSource(undefined)

    await expectNotFound(await apiRequest(CLICK_PATH))
    expect(vi.mocked(db.insert)).not.toHaveBeenCalled()
  })

  it('returns 404 and records nothing when the source has no URL', async () => {
    mockItemSource({ ...ITEM_SOURCE, sourceUrl: null, originalUrl: null })

    await expectNotFound(await apiRequest(CLICK_PATH))
    expect(vi.mocked(db.insert)).not.toHaveBeenCalled()
  })

  it('returns 404 and records nothing when the stored source URL is not http or https', async () => {
    mockItemSource({ ...ITEM_SOURCE, sourceUrl: 'javascript:alert(1)' })

    await expectNotFound(await apiRequest(CLICK_PATH))
    expect(vi.mocked(db.insert)).not.toHaveBeenCalled()
  })

  it('falls back to the source URL when the stored affiliate URL is not http or https', async () => {
    mockItemSource({ ...ITEM_SOURCE, affiliateUrl: 'data:text/html,hello', shop: AFFILIATED_SHOP })
    const valuesSpy = mockClickInsert()

    const response = await apiRequest(CLICK_PATH)

    expect(response.headers.get('Location')).toBe(SOURCE_URL)
    expect(valuesSpy).toHaveBeenCalledWith(expect.objectContaining({ isAffiliated: false }))
  })

  it('returns 422 without any lookup when the id is not a uuid', async () => {
    const response = await apiRequest('/v1/public/item-sources/not-a-uuid/click')

    expect(response.status).toBe(422)
    expect(apiErrorBodySchema.parse(await response.json()).code).toBe(
      ErrorCode.UNPROCESSABLE_ENTITY,
    )
    expect(vi.mocked(db.query.itemSources.findFirst)).not.toHaveBeenCalled()
  })

  it('still redirects and logs the error name only when recording the click fails', async () => {
    mockItemSource(ITEM_SOURCE)
    mockClickInsert(new Error('connection to 10.0.0.1 refused'))

    const response = await apiRequest(CLICK_PATH)

    expect(response.status).toBe(302)
    expect(response.headers.get('Location')).toBe(SOURCE_URL)
    await vi.waitFor(() => {
      expect(vi.mocked(logger.error)).toHaveBeenCalledWith({
        event: CLICK_RECORDING_FAILED_EVENT,
        itemSourceId: SOURCE_ID,
        errorName: 'Error',
      })
    })
  })

  it('returns 500 when the source lookup fails', async () => {
    vi.mocked(db.query.itemSources.findFirst).mockRejectedValueOnce(new Error('db down'))

    const response = await apiRequest(CLICK_PATH)

    expect(response.status).toBe(500)
    expect(vi.mocked(db.insert)).not.toHaveBeenCalled()
  })
})
