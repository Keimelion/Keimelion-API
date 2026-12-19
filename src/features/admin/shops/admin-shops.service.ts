import { db } from '../../../db/client.js'
import { buildPaginatedResponse } from '../../../shared/utils/pagination.js'
import { ErrorCode, HttpStatus } from '@keimelion/sdk/enums'
import type {
  AdminShopsGetResponseParsed,
  PaginatedResponse,
  PaginationQueryParsed,
} from '@keimelion/sdk/schemas'
import { serviceError } from '../../../shared/utils/response.js'
import { logger } from '../../../shared/utils/logger.js'
import { pickDefined } from '../../../shared/utils/partial-update.js'
import { runWrite, buildChanges } from '../../../shared/utils/admin-write.js'
import {
  findShopById,
  insertShop,
  lockShop,
  updateShop,
  deleteShop,
} from '../../../db/entities/shops/shops.repository.js'
import { clearAffiliateUrlsByShopId } from '../../../db/entities/item-sources/item-sources.repository.js'
import {
  findAllShops,
  countShops,
  findItemSourcesByShopId,
  countItemSourcesByShopId,
} from './admin-shops.repository.js'
import { toShopDetail } from '../../../shared/types/shop.js'
import { toAdminShopItemSource } from './admin-shops.mapper.js'
import { AdminAction } from '../admin.enums.js'
import type { ShopDetail, ShopWrite } from '../../../shared/types/shop.js'
import type { Shop } from '../../../db/entities/shops/shops.schema.js'
import type { ServiceResult } from '../../../shared/types/service.js'
import type { PartialWrite } from '../../../shared/types/api.js'
import type { ListShopsInput } from './endpoints/list.js'

type ShopFieldPatch = Partial<ShopWrite>

export async function createShop(
  adminId: string,
  input: ShopWrite,
): Promise<ServiceResult<{ shop: ShopDetail }>> {
  const outcome = await runWrite(() =>
    insertShop({
      slug: input.slug,
      name: input.name,
      domain: input.domain ?? null,
      logoUrl: input.logoUrl ?? null,
      isAffiliated: input.isAffiliated,
      sortOrder: input.sortOrder,
    }),
  )

  if ('errorCode' in outcome) return serviceError(outcome.errorCode)

  const shop = toShopDetail(outcome.row)
  logger.info({ adminId, action: AdminAction.CREATE_SHOP, shopId: shop.id, slug: shop.slug })
  return { data: { shop }, httpStatus: HttpStatus.CREATED }
}

export async function listShops(
  input: ListShopsInput,
): Promise<ServiceResult<PaginatedResponse<ShopDetail>>> {
  const [rows, total] = await Promise.all([findAllShops(input, input), countShops(input)])

  return {
    data: buildPaginatedResponse(rows.map(toShopDetail), input, total),
    httpStatus: HttpStatus.OK,
  }
}

export async function getShopById(
  id: string,
  pagination: PaginationQueryParsed,
): Promise<ServiceResult<AdminShopsGetResponseParsed>> {
  const shopRow = await findShopById(id)
  if (!shopRow) return serviceError(ErrorCode.NOT_FOUND)

  const [sourceRows, itemsCount] = await Promise.all([
    findItemSourcesByShopId(id, pagination),
    countItemSourcesByShopId(id),
  ])

  return {
    data: {
      shop: toShopDetail(shopRow),
      items: sourceRows.map(toAdminShopItemSource),
      itemsCount,
    },
    httpStatus: HttpStatus.OK,
  }
}

export async function updateShopById(
  adminId: string,
  id: string,
  input: PartialWrite<ShopWrite>,
): Promise<ServiceResult<{ shop: ShopDetail }>> {
  const existingRow = await findShopById(id)
  if (!existingRow) return serviceError(ErrorCode.NOT_FOUND)

  const fieldPatch: ShopFieldPatch = pickDefined({
    slug: input.slug,
    name: input.name,
    domain: input.domain,
    logoUrl: input.logoUrl,
    isAffiliated: input.isAffiliated,
    sortOrder: input.sortOrder,
  })

  const logBase = { adminId, action: AdminAction.UPDATE_SHOP, shopId: id, slug: existingRow.slug }

  if (Object.keys(fieldPatch).length === 0) {
    logger.info({ ...logBase, changes: {} })
    return { data: { shop: toShopDetail(existingRow) }, httpStatus: HttpStatus.OK }
  }

  const outcome = await runWrite(() => updateShopAndAffiliateUrls(existingRow, fieldPatch))
  if ('errorCode' in outcome) return serviceError(outcome.errorCode)

  logger.info({ ...logBase, changes: buildChanges(existingRow, fieldPatch) })
  return { data: { shop: toShopDetail(outcome.row) }, httpStatus: HttpStatus.OK }
}

export async function deleteShopById(adminId: string, id: string): Promise<ServiceResult<null>> {
  // Locked before the clear so the affiliate URL job cannot write a link before the row is deleted.
  const deletedRow = await db.transaction(async (tx) => {
    const lockedRow = await lockShop(id, tx)
    if (!lockedRow) return undefined

    await clearAffiliateUrlsByShopId(id, tx)
    return deleteShop(id, tx)
  })
  if (!deletedRow) return serviceError(ErrorCode.NOT_FOUND)

  logger.warn({
    adminId,
    action: AdminAction.DELETE_SHOP,
    shopId: id,
    slug: deletedRow.slug,
  })

  return { data: null, httpStatus: HttpStatus.NO_CONTENT }
}

// The shop row is updated first so its lock keeps the affiliate URL job from writing a link in between.
// Links are cleared when the shop stops being affiliated, or when its slug (which selects the URL
// strategy) changes: links built by the previous strategy must not survive.
function updateShopAndAffiliateUrls(
  existingRow: Shop,
  fieldPatch: ShopFieldPatch,
): Promise<Shop | undefined> {
  return db.transaction(async (tx) => {
    const updatedRow = await updateShop(existingRow.id, fieldPatch, tx)
    if (updatedRow && invalidatesAffiliateUrls(existingRow, fieldPatch)) {
      await clearAffiliateUrlsByShopId(existingRow.id, tx)
    }
    return updatedRow
  })
}

function invalidatesAffiliateUrls(existingRow: Shop, fieldPatch: ShopFieldPatch): boolean {
  if (fieldPatch.isAffiliated === false) return true
  return fieldPatch.slug !== undefined && fieldPatch.slug !== existingRow.slug
}
