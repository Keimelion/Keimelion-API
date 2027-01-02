import type { DbTransaction } from '../../../db/client.js'
import { db } from '../../../db/client.js'
import { ErrorCode, HttpStatus } from '@keimelion/sdk/enums'
import { MAX_CATEGORY_DEPTH } from '@keimelion/sdk/schemas'
import { serviceError } from '../../../shared/utils/response.js'
import { logger } from '../../../shared/utils/logger.js'
import { pickDefined } from '../../../shared/utils/partial-update.js'
import { runWrite } from '../../../shared/utils/admin-write.js'
import { isSameIdSet } from '../../../shared/utils/id-set.js'
import {
  findAllCategoriesForAdmin,
  lockSiblingCategoryIds,
  updateCategorySortOrders,
} from './admin-categories.repository.js'
import {
  deleteCategory,
  findCategoriesByParentIds,
  findCategoryById,
  findCategoryByIdWithTranslations,
  insertCategory,
  updateCategoryDepth,
  updateCategoryRow,
  upsertCategoryTranslation,
} from '../../../db/entities/categories/categories.repository.js'
import { AdminAction } from '../admin.enums.js'
import { toAdminCategoryDetail } from '../../../shared/types/category.js'
import type { AdminCategoryDetail } from '../../../shared/types/category.js'
import type { Category } from '../../../db/entities/categories/categories.schema.js'
import type { ServiceResult } from '../../../shared/types/service.js'
import type {
  AdminCategoriesCreateRequestParsed,
  AdminCategoriesReorderRequestParsed,
  AdminCategoriesUpdateRequestParsed,
} from '@keimelion/sdk/schemas'

const MAX_ALLOWED_DEPTH = MAX_CATEGORY_DEPTH - 1

interface NameTranslationsPatch {
  fr?: string | undefined
  en?: string | undefined
}

export async function createCategory(
  adminId: string,
  input: AdminCategoriesCreateRequestParsed,
): Promise<ServiceResult<{ category: AdminCategoryDetail }>> {
  const depthResolution = await resolveDepthForNewParent(input.parentId)
  if ('errorCode' in depthResolution) return serviceError(depthResolution.errorCode)

  const outcome = await runWrite(() =>
    db.transaction(async (tx) => {
      const row = await insertCategory(
        {
          parentId: input.parentId,
          slug: input.slug,
          depth: depthResolution.depth,
        },
        tx,
      )
      if (!row) return undefined
      await upsertCategoryTranslation(row.id, 'fr', input.name.fr, tx)
      await upsertCategoryTranslation(row.id, 'en', input.name.en, tx)
      return row
    }),
  )
  if ('errorCode' in outcome) return serviceError(outcome.errorCode)

  const hydrated = await findCategoryByIdWithTranslations(outcome.row.id)
  if (!hydrated) return serviceError(ErrorCode.INTERNAL_ERROR)

  const category = toAdminCategoryDetail(hydrated)
  logger.info({
    adminId,
    action: AdminAction.CREATE_CATEGORY,
    categoryId: category.id,
    slug: category.slug,
  })
  return { data: { category }, httpStatus: HttpStatus.CREATED }
}

export async function listCategories(): Promise<ServiceResult<{ items: AdminCategoryDetail[] }>> {
  const rows = await findAllCategoriesForAdmin()
  return {
    data: { items: rows.map(toAdminCategoryDetail) },
    httpStatus: HttpStatus.OK,
  }
}

export async function getCategoryById(
  id: string,
): Promise<ServiceResult<{ category: AdminCategoryDetail }>> {
  const row = await findCategoryByIdWithTranslations(id)
  if (!row) return serviceError(ErrorCode.CATEGORY_NOT_FOUND)
  return { data: { category: toAdminCategoryDetail(row) }, httpStatus: HttpStatus.OK }
}

export async function updateCategoryById(
  adminId: string,
  id: string,
  input: AdminCategoriesUpdateRequestParsed,
): Promise<ServiceResult<{ category: AdminCategoryDetail }>> {
  const existing = await findCategoryById(id)
  if (!existing) return serviceError(ErrorCode.CATEGORY_NOT_FOUND)

  const slugPatch = pickDefined({ slug: input.slug })
  const nameTranslations = input.name ?? null
  const hasChanges = Object.keys(slugPatch).length > 0 || nameTranslations !== null

  if (input.parentId === undefined) {
    if (!hasChanges) {
      return hydrateAdminCategoryResponse(id)
    }
    return applySimplePatch(id, slugPatch, nameTranslations)
  }

  return applyParentChange(adminId, existing, input.parentId, slugPatch, nameTranslations)
}

export async function reorderCategories(
  adminId: string,
  input: AdminCategoriesReorderRequestParsed,
): Promise<ServiceResult<null>> {
  const isReordered = await db.transaction(async (tx) => {
    const siblingIds = await lockSiblingCategoryIds(input.parentId, tx)
    if (!isSameIdSet(siblingIds, input.categoryIds)) return false
    await updateCategorySortOrders(input.parentId, input.categoryIds, tx)
    return true
  })
  if (!isReordered) return serviceError(ErrorCode.CATEGORIES_ORDER_MISMATCH)

  logger.info({
    adminId,
    action: AdminAction.REORDER_CATEGORIES,
    parentId: input.parentId,
    categoryIds: input.categoryIds,
  })
  return { data: null, httpStatus: HttpStatus.NO_CONTENT }
}

export async function deleteCategoryById(
  adminId: string,
  id: string,
): Promise<ServiceResult<null>> {
  const existing = await findCategoryById(id)
  if (!existing) return serviceError(ErrorCode.CATEGORY_NOT_FOUND)

  await deleteCategory(id)
  logger.warn({
    adminId,
    action: AdminAction.DELETE_CATEGORY,
    categoryId: id,
    slug: existing.slug,
  })
  return { data: null, httpStatus: HttpStatus.NO_CONTENT }
}

interface DepthResolutionSuccess {
  depth: number
}
interface DepthResolutionFailure {
  errorCode: ErrorCode
}

async function resolveDepthForNewParent(
  parentId: string | null,
): Promise<DepthResolutionSuccess | DepthResolutionFailure> {
  if (parentId === null) return { depth: 0 }
  const parent = await findCategoryById(parentId)
  if (!parent) return { errorCode: ErrorCode.CATEGORY_NOT_FOUND }
  const depth = parent.depth + 1
  if (depth > MAX_ALLOWED_DEPTH) return { errorCode: ErrorCode.CATEGORY_MAX_DEPTH_EXCEEDED }
  return { depth }
}

async function applySimplePatch(
  id: string,
  slugPatch: { slug?: string },
  nameTranslations: NameTranslationsPatch | null,
): Promise<ServiceResult<{ category: AdminCategoryDetail }>> {
  const outcome = await runWrite(() =>
    db.transaction(async (tx) => {
      if (Object.keys(slugPatch).length > 0) {
        const updated = await updateCategoryRow(id, slugPatch, tx)
        if (!updated) return undefined
      }
      if (nameTranslations !== null) {
        await writeNameTranslations(id, nameTranslations, tx)
      }
      return findCategoryById(id, tx)
    }),
  )
  if ('errorCode' in outcome) return serviceError(outcome.errorCode)

  return hydrateAdminCategoryResponse(id)
}

async function applyParentChange(
  adminId: string,
  existing: Category,
  newParentId: string | null,
  slugPatch: { slug?: string },
  nameTranslations: NameTranslationsPatch | null,
): Promise<ServiceResult<{ category: AdminCategoryDetail }>> {
  if (newParentId === existing.id) return serviceError(ErrorCode.CATEGORY_CYCLE_DETECTED)

  const resolution = await resolveParentChange(existing, newParentId)
  if ('errorCode' in resolution) return serviceError(resolution.errorCode)

  const outcome = await runWrite(() =>
    db.transaction(async (tx) =>
      applyParentChangeInTransaction(
        tx,
        existing,
        resolution,
        newParentId,
        slugPatch,
        nameTranslations,
      ),
    ),
  )
  if ('errorCode' in outcome) return serviceError(outcome.errorCode)

  logger.info({
    adminId,
    action: AdminAction.UPDATE_CATEGORY,
    categoryId: existing.id,
    slug: existing.slug,
    changes: { parentId: { from: existing.parentId, to: newParentId } },
  })
  return hydrateAdminCategoryResponse(existing.id)
}

interface ParentChangeResolution {
  newDepth: number
  offset: number
  descendants: Category[]
}

async function resolveParentChange(
  existing: Category,
  newParentId: string | null,
): Promise<ParentChangeResolution | DepthResolutionFailure> {
  let newDepth = 0
  if (newParentId !== null) {
    const parent = await findCategoryById(newParentId)
    if (!parent) return { errorCode: ErrorCode.CATEGORY_NOT_FOUND }
    const cycleFound = await walkAncestorsHasId(parent, existing.id)
    if (cycleFound) return { errorCode: ErrorCode.CATEGORY_CYCLE_DETECTED }
    newDepth = parent.depth + 1
  }

  if (newDepth > MAX_ALLOWED_DEPTH) {
    return { errorCode: ErrorCode.CATEGORY_MAX_DEPTH_EXCEEDED }
  }

  const descendants = await loadDescendants(existing.id)
  const offset = newDepth - existing.depth
  const subtreeMaxDepth = descendants.reduce(
    (acc, node) => Math.max(acc, node.depth),
    existing.depth,
  )
  if (subtreeMaxDepth + offset > MAX_ALLOWED_DEPTH) {
    return { errorCode: ErrorCode.CATEGORY_MAX_DEPTH_EXCEEDED }
  }

  return { newDepth, offset, descendants }
}

async function applyParentChangeInTransaction(
  tx: DbTransaction,
  existing: Category,
  resolution: ParentChangeResolution,
  newParentId: string | null,
  slugPatch: { slug?: string },
  nameTranslations: NameTranslationsPatch | null,
): Promise<Category | undefined> {
  const sortOrderReset = newParentId === existing.parentId ? {} : { sortOrder: null }
  const row = await updateCategoryRow(
    existing.id,
    { ...slugPatch, ...sortOrderReset, parentId: newParentId, depth: resolution.newDepth },
    tx,
  )
  if (!row) return undefined

  if (nameTranslations !== null) {
    await writeNameTranslations(existing.id, nameTranslations, tx)
  }

  if (resolution.offset !== 0) {
    await Promise.all(
      resolution.descendants.map((descendant) =>
        updateCategoryDepth(descendant.id, descendant.depth + resolution.offset, tx),
      ),
    )
  }

  return row
}

async function walkAncestorsHasId(start: Category, targetId: string): Promise<boolean> {
  let current: Category | undefined = start
  while (current) {
    if (current.id === targetId) return true
    if (current.parentId === null) return false
    current = await findCategoryById(current.parentId)
  }
  return false
}

async function loadDescendants(rootId: string): Promise<Category[]> {
  const children = await findCategoriesByParentIds([rootId])
  if (children.length === 0) return []
  const grandchildren = await findCategoriesByParentIds(children.map((child) => child.id))
  return [...children, ...grandchildren]
}

async function writeNameTranslations(
  categoryId: string,
  translations: NameTranslationsPatch,
  tx: DbTransaction,
): Promise<void> {
  if (translations.fr !== undefined) {
    await upsertCategoryTranslation(categoryId, 'fr', translations.fr, tx)
  }
  if (translations.en !== undefined) {
    await upsertCategoryTranslation(categoryId, 'en', translations.en, tx)
  }
}

async function hydrateAdminCategoryResponse(
  id: string,
): Promise<ServiceResult<{ category: AdminCategoryDetail }>> {
  const row = await findCategoryByIdWithTranslations(id)
  if (!row) return serviceError(ErrorCode.INTERNAL_ERROR)
  return { data: { category: toAdminCategoryDetail(row) }, httpStatus: HttpStatus.OK }
}
