import { HttpStatus } from '@keimelion/sdk/enums'
import type { Locale } from '@keimelion/sdk/enums'
import { findAllCategoriesOrdered } from '../../../db/entities/categories/categories.repository.js'
import { getLocale } from '../../../shared/middlewares/resolve-locale.js'
import { jsonResult } from '../../../shared/utils/response.js'
import { toCategoryPublic } from '../../../shared/types/category.js'
import type {
  CategoryRowWithResolvedName,
  CategoryTreeNode,
  SortableCategoryRow,
} from '../../../shared/types/category.js'
import type { FeatureRouter } from '../../../shared/types/app.js'
import type { ServiceResult } from '../../../shared/types/service.js'

const UNORDERED_POSITION = Number.MAX_SAFE_INTEGER

export function mountListCategories(router: FeatureRouter): void {
  router.get('/', async (context) => {
    const locale = getLocale(context)
    return jsonResult(context, await listCategoryTree(locale))
  })
}

async function listCategoryTree(
  locale: Locale,
): Promise<ServiceResult<{ categories: CategoryTreeNode[] }>> {
  const rows = await findAllCategoriesOrdered(locale)
  return { data: { categories: buildCategoryTree(sortSiblings(rows)) }, httpStatus: HttpStatus.OK }
}

function buildCategoryTree(rows: CategoryRowWithResolvedName[]): CategoryTreeNode[] {
  const nodesById = new Map<string, CategoryTreeNode>()
  for (const row of rows) {
    nodesById.set(row.id, { ...toCategoryPublic(row), children: [] })
  }

  const roots: CategoryTreeNode[] = []
  for (const row of rows) {
    const node = nodesById.get(row.id)
    if (!node) continue
    if (row.parentId === null) {
      roots.push(node)
      continue
    }
    const parent = nodesById.get(row.parentId)
    if (parent) {
      parent.children.push(node)
      continue
    }
    roots.push(node)
  }

  return roots
}

function sortSiblings(rows: SortableCategoryRow[]): SortableCategoryRow[] {
  return [...rows].sort(comparePositionThenName)
}

function comparePositionThenName(left: SortableCategoryRow, right: SortableCategoryRow): number {
  const positionDifference =
    (left.sortOrder ?? UNORDERED_POSITION) - (right.sortOrder ?? UNORDERED_POSITION)
  if (positionDifference !== 0) return positionDifference
  return left.name.localeCompare(right.name)
}
