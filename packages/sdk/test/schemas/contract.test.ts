import { describe, expect, expectTypeOf, it } from 'vitest'
import type { z } from 'zod'
import { ITEM_CONTRIBUTION_ACTION_VALUES } from '../../src/enums/item-contribution-action.js'
import { ITEM_STATUS_VALUES } from '../../src/enums/item-status.js'
import { LIST_VISIBILITY_VALUES } from '../../src/enums/list-visibility.js'
import * as schemas from '../../src/schemas/index.js'
import {
  CREATED_AT_ISO,
  ID,
  PAGINATION_WIRE,
  SOURCE_ID,
  buildItemSourceDetailWire,
  buildInspirationListSummaryWire,
  buildItemWithSourcesWire,
  buildListDetailWire,
  buildReceivedInviteSummaryWire,
  buildTagSummaryWire,
  buildUserDetailWire,
} from '../fixtures.js'

const OTHER_ID = '33333333-3333-4333-8333-333333333333'

const FILTERS_BY_ENDPOINT: Record<string, schemas.AdminFilterConfig> = {
  'GET /v1/admin/users': schemas.ADMIN_USERS_FILTERS,
  'GET /v1/admin/lists': schemas.ADMIN_LISTS_FILTERS,
  'GET /v1/admin/items': schemas.ADMIN_ITEMS_FILTERS,
  'GET /v1/admin/shops': schemas.ADMIN_SHOPS_FILTERS,
  'GET /v1/admin/tags': schemas.ADMIN_TAGS_FILTERS,
  'GET /v1/admin/feedback': schemas.ADMIN_FEEDBACK_FILTERS,
  'GET /v1/admin/reports': schemas.ADMIN_REPORTS_FILTERS,
}

describe('response conventions', () => {
  it('decodes *_at timestamps into Dates and keeps nullable ones null', () => {
    const parsed = schemas.adminUserDetailSchema.parse({
      ...buildUserDetailWire(),
      bannedAt: CREATED_AT_ISO,
      banReason: 'spam',
      deletedAt: null,
      activatedAt: CREATED_AT_ISO,
      status: 'banned',
      reservationsCount: 0,
    })

    expect(parsed.bannedAt).toBeInstanceOf(Date)
    expect(parsed.activatedAt).toBeInstanceOf(Date)
    expect(parsed.deletedAt).toBeNull()
  })

  it('rejects a non-ISO timestamp', () => {
    expect(
      schemas.feedbackDetailSchema.safeParse({
        id: ID,
        userId: null,
        title: 'a',
        description: 'b',
        context: null,
        status: 'open',
        createdAt: 'yesterday',
        updatedAt: CREATED_AT_ISO,
      }).success,
    ).toBe(false)
  })

  it('keeps Postgres numerics as strings', () => {
    const source = schemas.itemSourceDetailSchema.parse(buildItemSourceDetailWire())
    expect(source.price).toBe('19.99')
    expect(
      schemas.itemSourceDetailSchema.safeParse({ ...buildItemSourceDetailWire(), price: 19.99 })
        .success,
    ).toBe(false)
  })

  it('types numerics as strings and timestamps as Dates', () => {
    expectTypeOf<schemas.ItemSourceDetailParsed['price']>().toEqualTypeOf<string | null>()
    expectTypeOf<schemas.AdminListDetailParsed['totalEstimatedPrice']>().toEqualTypeOf<
      string | null
    >()
    expectTypeOf<schemas.ListDetailParsed['createdAt']>().toEqualTypeOf<Date>()
    expectTypeOf<schemas.ListDetailInput['createdAt']>().toEqualTypeOf<string>()
  })

  it('strips unknown keys on nested objects', () => {
    const wire = buildListDetailWire()
    const parsed = schemas.listDetailSchema.parse({
      ...wire,
      tags: [{ id: ID, name: 'a', slug: 'a', internal: true }],
    })

    expect(parsed.tags[0]).toEqual({ id: ID, name: 'a', slug: 'a' })
  })

  it('parses a recursive category tree', () => {
    const node = { id: ID, parentId: null, name: 'a', slug: 'a', depth: 0 }
    const parsed = schemas.categoriesListResponseSchema.parse({
      categories: [
        {
          ...node,
          children: [
            {
              ...node,
              depth: 1,
              children: [{ ...node, depth: 2, children: [] }],
            },
          ],
        },
      ],
    })

    expect(parsed.categories[0]?.children[0]?.children[0]?.depth).toBe(2)
  })

  it('returns the anonymous reservation token only when present', () => {
    const base = {
      reservation: {
        id: ID,
        listItemId: ID,
        userId: null,
        reserverName: 'Bob',
        reserverEmail: null,
        quantityBooked: 1,
        createdAt: CREATED_AT_ISO,
      },
      listItem: { id: ID, quantityReservedTotal: 1, itemStatus: 'reserved' },
    }

    expect(schemas.reservationsCreateResponseSchema.parse(base).token).toBeUndefined()
    expect(schemas.reservationsCreateResponseSchema.parse({ ...base, token: 'rsv_x' }).token).toBe(
      'rsv_x',
    )
  })

  it('never declares a hash or an internal token on user and invite shapes', () => {
    const declared = [
      ...Object.keys(schemas.adminUserDetailSchema.shape),
      ...Object.keys(schemas.collaboratorDetailSchema.shape),
      ...Object.keys(schemas.receivedInviteSummarySchema.shape),
    ]

    expect(declared.filter((key) => /hash|token/i.test(key))).toEqual([])
  })

  it('parses a paginated response', () => {
    const parsed = schemas.tagsListResponseSchema.parse({
      items: [{ id: ID, name: 'a', slug: 'a' }],
      pagination: PAGINATION_WIRE,
    })

    expect(parsed.pagination.totalPages).toBe(1)
  })
})

describe('query schemas', () => {
  it('coerces pagination and applies its defaults', () => {
    expect(schemas.listsListQuerySchema.parse({ page: '3' })).toEqual({ page: 3, limit: 20 })
  })

  it('rejects a limit above the maximum', () => {
    expect(schemas.paginationQuerySchema.safeParse({ limit: 101 }).success).toBe(false)
  })

  it('accepts a declared sort field and rejects an unknown one', () => {
    expect(schemas.adminUsersListQuerySchema.parse({ sort: 'email:desc' }).sort).toEqual({
      field: 'email',
      direction: 'desc',
    })
    expect(schemas.adminUsersListQuerySchema.safeParse({ sort: 'passwordHash:asc' }).success).toBe(
      false,
    )
  })

  it('types the admin bracket filters from the declared operators', () => {
    expectTypeOf<{ 'email[ilike]': string }>().toExtend<schemas.AdminUsersListFilters>()
    expectTypeOf<{ 'role[in][]': string[] }>().toExtend<schemas.AdminUsersListFilters>()
    expectTypeOf<{ 'status[in][]': string[] }>().toExtend<schemas.AdminUsersListFilters>()
    expectTypeOf<schemas.AdminUsersListFilters>().not.toHaveProperty('email[between][]')
    expectTypeOf<schemas.AdminUsersListFilters>().not.toHaveProperty('role[in]')
  })

  it('types the admin reports filters from the declared operators', () => {
    expectTypeOf<{ 'targetType[in][]': string[] }>().toExtend<schemas.AdminReportsListFilters>()
    expectTypeOf<{ 'targetId[eq]': string }>().toExtend<schemas.AdminReportsListFilters>()
    expectTypeOf<schemas.AdminReportsListFilters>().not.toHaveProperty('targetId[in][]')
    expectTypeOf<schemas.AdminReportsListFilters>().not.toHaveProperty('reason[ilike]')
  })

  it('defaults the export format to json and rejects an unknown one', () => {
    expect(schemas.usersExportQuerySchema.parse({}).format).toBe('json')
    expect(schemas.usersExportQuerySchema.safeParse({ format: 'xml' }).success).toBe(false)
  })
})

// Mirrors the `sortable` / `filterable` of each API entity: a change on either side must be
// deliberate. Filters are `null` on routes that never call `validateFilters`.
describe.each<[string, z.ZodType, readonly string[], Record<string, readonly string[]> | null]>([
  [
    'GET /v1/lists',
    schemas.listsListQuerySchema,
    ['createdAt', 'updatedAt', 'title', 'eventDate'],
    null,
  ],
  [
    'GET /v1/users/me/reservations',
    schemas.usersListReservationsQuerySchema,
    ['createdAt', 'quantityBooked'],
    null,
  ],
  [
    'GET /v1/admin/reservations',
    schemas.adminReservationsListQuerySchema,
    ['createdAt', 'quantityBooked'],
    null,
  ],
  [
    'GET /v1/admin/users',
    schemas.adminUsersListQuerySchema,
    ['createdAt', 'email', 'username', 'lastActiveAt'],
    {
      id: ['eq', 'in'],
      email: ['eq', 'ilike'],
      username: ['eq', 'ilike'],
      createdAt: ['gte', 'lte', 'between'],
      bannedAt: ['isNull'],
      deletedAt: ['isNull'],
      role: ['eq', 'in'],
      status: ['eq', 'in'],
    },
  ],
  [
    'GET /v1/admin/lists',
    schemas.adminListsListQuerySchema,
    ['createdAt', 'updatedAt', 'title', 'eventDate'],
    {
      id: ['eq', 'in'],
      title: ['eq', 'ilike'],
      occasionTypeId: ['eq', 'isNull'],
      isInspiration: ['eq'],
      language: ['eq'],
      createdAt: ['gte', 'lte', 'between'],
      updatedAt: ['gte', 'lte', 'between'],
    },
  ],
  [
    'GET /v1/admin/items',
    schemas.adminItemsListQuerySchema,
    ['name', 'createdAt', 'updatedAt'],
    {
      id: ['eq', 'in'],
      name: ['eq', 'ilike'],
      createdByUserId: ['eq', 'isNull'],
      createdAt: ['gte', 'lte', 'between'],
    },
  ],
  [
    'GET /v1/admin/shops',
    schemas.adminShopsListQuerySchema,
    ['name', 'slug', 'sortOrder', 'createdAt', 'updatedAt'],
    {
      name: ['eq', 'ilike'],
      slug: ['eq', 'ilike'],
      domain: ['eq', 'ilike', 'isNull'],
      isAffiliated: ['eq'],
    },
  ],
  [
    'GET /v1/admin/tags',
    schemas.adminTagsListQuerySchema,
    ['name', 'slug', 'createdAt', 'updatedAt'],
    {
      name: ['eq', 'ilike'],
      slug: ['eq', 'ilike'],
      createdByUserId: ['eq', 'isNull'],
    },
  ],
  [
    'GET /v1/admin/feedback',
    schemas.adminFeedbackListQuerySchema,
    ['createdAt', 'updatedAt', 'status'],
    {
      status: ['eq', 'in'],
      userId: ['eq', 'isNull'],
      title: ['ilike'],
      createdAt: ['gte', 'lte', 'between'],
    },
  ],
  [
    'GET /v1/admin/reports',
    schemas.adminReportsListQuerySchema,
    ['createdAt', 'updatedAt', 'status'],
    {
      status: ['eq', 'in'],
      targetType: ['eq', 'in'],
      targetId: ['eq'],
      reason: ['eq', 'in'],
      userId: ['eq', 'isNull'],
      createdAt: ['gte', 'lte', 'between'],
    },
  ],
  ['GET /v1/items', schemas.itemsListQuerySchema, ['trending'], null],
])('%s sort and filters', (id, querySchema, sortFields, filters) => {
  it.each(sortFields)('accepts sort on %s', (field) => {
    expect(querySchema.safeParse({ sort: `${field}:desc` }).success).toBe(true)
  })

  it('rejects a sort field the API does not declare', () => {
    expect(querySchema.safeParse({ sort: 'notSortable:asc' }).success).toBe(false)
  })

  it('exposes exactly the operators the API declares', () => {
    expect(FILTERS_BY_ENDPOINT[id] ?? null).toEqual(filters)
  })
})

describe('list requests', () => {
  it('requires a title, turns an empty description into null and rejects unknown keys', () => {
    expect(schemas.listsCreateRequestSchema.safeParse({}).success).toBe(false)
    expect(schemas.listsCreateRequestSchema.parse({ title: ' Trip ', description: ' ' })).toEqual({
      title: 'Trip',
      description: null,
    })
    expect(schemas.listsCreateRequestSchema.safeParse({ title: 'a', extra: 1 }).success).toBe(false)
  })

  it('trims the personal note and turns a blank one into null, on owner and admin update', () => {
    expect(schemas.listsUpdateRequestSchema.parse({ personalNote: '  My picks ' })).toEqual({
      personalNote: 'My picks',
    })
    expect(schemas.adminListsUpdateRequestSchema.parse({ personalNote: '   ' })).toEqual({
      personalNote: null,
    })
    expect(schemas.listsUpdateRequestSchema.parse({ personalNote: null }).personalNote).toBeNull()
  })

  it('caps the personal note and names the bound in the error message', () => {
    const maxLength = schemas.MAX_LIST_PERSONAL_NOTE_LENGTH
    const result = schemas.listsUpdateRequestSchema.safeParse({
      personalNote: 'a'.repeat(maxLength + 1),
    })

    expect(maxLength).toBe(240)
    expect(
      schemas.listsUpdateRequestSchema.safeParse({ personalNote: 'a'.repeat(maxLength) }).success,
    ).toBe(true)
    expect(result.error?.issues[0]?.message).toBe(
      `personalNote must contain at most ${String(maxLength)} characters`,
    )
  })

  it('caps the trimmed list description on every write', () => {
    const maxLength = schemas.MAX_LIST_DESCRIPTION_LENGTH
    const atMax = `  ${'a'.repeat(maxLength)}  `
    const tooLong = 'a'.repeat(maxLength + 1)

    expect(maxLength).toBe(5000)
    for (const schema of [
      schemas.listsCreateRequestSchema,
      schemas.listsUpdateRequestSchema,
      schemas.adminListsUpdateRequestSchema,
    ]) {
      expect(schema.safeParse({ title: 'My list', description: atMax }).success).toBe(true)
      const result = schema.safeParse({ title: 'My list', description: tooLong })
      expect(result.error?.issues[0]?.message).toBe(
        `description must contain at most ${String(maxLength)} characters`,
      )
    }
  })

  it('exports the catalog field limits its schemas enforce', () => {
    expect(schemas).toMatchObject({
      MIN_CATALOG_SLUG_LENGTH: 2,
      MAX_CATALOG_SLUG_LENGTH: 60,
      MIN_SHOP_NAME_LENGTH: 1,
      MAX_SHOP_NAME_LENGTH: 120,
      MAX_SHOP_HOSTNAME_LENGTH: 253,
      MAX_SHOP_LOGO_URL_LENGTH: 2048,
      MAX_SOURCE_URL_LENGTH: 2048,
      MIN_OCCASION_TYPE_SLUG_LENGTH: 2,
      MAX_OCCASION_TYPE_SLUG_LENGTH: 60,
      MAX_OCCASION_TYPE_EMOJI_LENGTH: 10,
    })
  })

  it('accepts isInspiration on the admin update only', () => {
    expect(schemas.adminListsUpdateRequestSchema.parse({ isInspiration: true })).toEqual({
      isInspiration: true,
    })
    expect(schemas.adminListsUpdateRequestSchema.safeParse({ isInspiration: 'yes' }).success).toBe(
      false,
    )
    expect(schemas.listsUpdateRequestSchema.safeParse({ isInspiration: true }).success).toBe(false)
  })

  it('accepts a fr or en language on the admin update only, never null', () => {
    expect(schemas.adminListsUpdateRequestSchema.parse({ language: 'en' })).toEqual({
      language: 'en',
    })
    expect(schemas.adminListsUpdateRequestSchema.safeParse({ language: 'de' }).success).toBe(false)
    expect(schemas.adminListsUpdateRequestSchema.safeParse({ language: null }).success).toBe(false)
    expect(schemas.listsUpdateRequestSchema.safeParse({ language: 'fr' }).success).toBe(false)
  })

  it('has no list status: a deleted list is gone, so neither update schema accepts one', () => {
    expect(schemas.listsUpdateRequestSchema.safeParse({ listStatus: 'active' }).success).toBe(false)
    expect(schemas.adminListsUpdateRequestSchema.safeParse({ listStatus: 'deleted' }).success).toBe(
      false,
    )
  })

  it('drops the purchased item status', () => {
    expect(ITEM_STATUS_VALUES).toEqual(['available', 'reserved'])
  })

  it('accepts a date-only eventDate within bounds, past dates included, and null', () => {
    expect(schemas.listsCreateRequestSchema.parse({ title: 'a', eventDate: '2026-12-25' })).toEqual(
      { title: 'a', eventDate: '2026-12-25' },
    )
    expect(
      schemas.listsUpdateRequestSchema.parse({ eventDate: schemas.MIN_LIST_EVENT_DATE }).eventDate,
    ).toBe(schemas.MIN_LIST_EVENT_DATE)
    expect(
      schemas.adminListsUpdateRequestSchema.parse({ eventDate: schemas.MAX_LIST_EVENT_DATE })
        .eventDate,
    ).toBe(schemas.MAX_LIST_EVENT_DATE)
    expect(schemas.listsUpdateRequestSchema.parse({ eventDate: null }).eventDate).toBeNull()
    expect(schemas.listsUpdateRequestSchema.parse({})).not.toHaveProperty('eventDate')
  })

  it.each([
    'abc',
    '2026-13-40',
    '2026-02-30',
    '2026-12-25T00:00:00Z',
    '1999-12-31',
    '2101-01-01',
    20261225,
  ])('rejects the eventDate %s on create, update and admin update', (eventDate) => {
    expect(schemas.listsCreateRequestSchema.safeParse({ title: 'a', eventDate }).success).toBe(
      false,
    )
    expect(schemas.listsUpdateRequestSchema.safeParse({ eventDate }).success).toBe(false)
    expect(schemas.adminListsUpdateRequestSchema.safeParse({ eventDate }).success).toBe(false)
  })

  it('names the violated bound in the eventDate error message', () => {
    const result = schemas.listEventDateSchema.safeParse('1999-12-31')

    expect(result.error?.issues[0]?.message).toContain(schemas.MIN_LIST_EVENT_DATE)
  })

  it('reports only the format issue for a malformed eventDate, not a misleading bound', () => {
    const result = schemas.listEventDateSchema.safeParse('abc')

    expect(result.error?.issues.map((issue) => issue.code)).toEqual(['invalid_format'])
  })

  it('returns eventDate as a plain date string on list responses', () => {
    const parsed = schemas.listDetailSchema.parse({
      ...buildListDetailWire(),
      eventDate: '2026-12-25',
    })

    expect(parsed.eventDate).toBe('2026-12-25')
    expectTypeOf<schemas.ListDetailParsed['eventDate']>().toEqualTypeOf<string | null>()
    expect(
      schemas.listDetailSchema.safeParse({ ...buildListDetailWire(), eventDate: undefined })
        .success,
    ).toBe(false)
  })

  it('gives each list of GET /lists its item count', () => {
    const entry = { ...buildListDetailWire(), itemCount: 18 }

    expect(schemas.listsListEntrySchema.parse(entry).itemCount).toBe(18)
    expect(schemas.listsListEntrySchema.safeParse(buildListDetailWire()).success).toBe(false)
    expect(schemas.listsListEntrySchema.safeParse({ ...entry, itemCount: -1 }).success).toBe(false)
    expect(schemas.listsListEntrySchema.safeParse({ ...entry, itemCount: 1.5 }).success).toBe(false)
  })

  it('rejects more tags than allowed', () => {
    const tags = Array.from(
      { length: schemas.MAX_TAGS_PER_RESOURCE + 1 },
      (_, index) => `t${String(index)}`,
    )

    expect(schemas.listsCreateRequestSchema.safeParse({ title: 'a', tags }).success).toBe(false)
  })

  it('bounds the desired quantity', () => {
    const body = { itemId: ID, quantityDesired: schemas.MAX_QUANTITY_DESIRED + 1 }

    expect(schemas.listsAddItemRequestSchema.safeParse(body).success).toBe(false)
  })
})

describe('list editor contract', () => {
  const OTHER_ITEM_ID = '44444444-4444-4444-8444-444444444444'

  it('exposes a public or private visibility on list responses', () => {
    expect(LIST_VISIBILITY_VALUES).toEqual(['public', 'private'])
    expect(schemas.listDetailSchema.parse(buildListDetailWire()).visibility).toBe('private')
    expect(
      schemas.listDetailSchema.safeParse({ ...buildListDetailWire(), visibility: 'unlisted' })
        .success,
    ).toBe(false)
  })

  it('keeps visibility out of the list update body: the visibility switch owns it', () => {
    expect(schemas.listsUpdateRequestSchema.safeParse({ visibility: 'public' }).success).toBe(false)
  })

  it.each(LIST_VISIBILITY_VALUES)('accepts the %s visibility switch', (visibility) => {
    expect(schemas.listsSetVisibilityRequestSchema.parse({ visibility })).toEqual({ visibility })
  })

  it.each([
    {},
    { visibility: 'unlisted' },
    { visibility: 'PUBLIC' },
    { visibility: null },
    { visibility: 'public', title: 'Birthday' },
  ])('rejects the visibility switch body %j', (body) => {
    expect(schemas.listsSetVisibilityRequestSchema.safeParse(body).success).toBe(false)
  })

  it('answers the visibility switch with the list detail', () => {
    const wire = { list: { ...buildListDetailWire(), visibility: 'public' } }

    expect(schemas.listsSetVisibilityResponseSchema.parse(wire).list.visibility).toBe('public')
  })

  it.each([{}, { title: 'Birthday 2027' }])('accepts the list duplicate body %j', (body) => {
    expect(schemas.listsDuplicateRequestSchema.parse(body)).toEqual(body)
  })

  it('trims the title of a list duplicate', () => {
    expect(schemas.listsDuplicateRequestSchema.parse({ title: '  Birthday 2027  ' })).toEqual({
      title: 'Birthday 2027',
    })
  })

  it.each([
    { title: '' },
    { title: '   ' },
    { title: 'a'.repeat(201) },
    { title: null },
    { title: 'Birthday', eventDate: '2027-01-01' },
  ])('rejects the list duplicate body %j', (body) => {
    expect(schemas.listsDuplicateRequestSchema.safeParse(body).success).toBe(false)
  })

  it('answers a list duplicate with the new list detail', () => {
    const wire = { list: { ...buildListDetailWire(), visibility: 'private' } }

    expect(schemas.listsDuplicateResponseSchema.parse(wire).list.visibility).toBe('private')
  })

  it('accepts a null addedBy on contributor list items', () => {
    const addedBy = schemas.contributorListItemDetailSchema.shape.addedBy

    expect(addedBy.parse(null)).toBeNull()
    expect(addedBy.parse({ id: ID, username: null, avatar: null })).toEqual({
      id: ID,
      username: null,
      avatar: null,
    })
  })

  it('accepts an ordered set of list item ids', () => {
    expect(
      schemas.listsReorderItemsRequestSchema.parse({ listItemIds: [ID, OTHER_ITEM_ID] }),
    ).toEqual({ listItemIds: [ID, OTHER_ITEM_ID] })
  })

  it('lowercases the ids so they compare with the stored ones', () => {
    expect(
      schemas.listsReorderItemsRequestSchema.parse({ listItemIds: [OTHER_ITEM_ID.toUpperCase()] }),
    ).toEqual({ listItemIds: [OTHER_ITEM_ID] })
  })

  it('rejects duplicate ids with a dedicated message, whatever their case', () => {
    const result = schemas.listsReorderItemsRequestSchema.safeParse({
      listItemIds: [OTHER_ITEM_ID, OTHER_ITEM_ID.toUpperCase()],
    })

    expect(result.error?.issues[0]?.message).toBe(schemas.LIST_ITEM_IDS_DUPLICATE_MESSAGE)
  })

  it.each([
    { listItemIds: [] },
    { listItemIds: ['not-a-uuid'] },
    { listItemIds: [ID], extra: true },
    {},
  ])('rejects the reorder body %j', (body) => {
    expect(schemas.listsReorderItemsRequestSchema.safeParse(body).success).toBe(false)
  })

  it('bounds the number of reordered ids', () => {
    const listItemIds = Array.from(
      { length: schemas.MAX_REORDER_LIST_ITEMS + 1 },
      (_, index) => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    )

    const result = schemas.listsReorderItemsRequestSchema.safeParse({ listItemIds })

    expect(result.error?.issues[0]?.message).toContain(String(schemas.MAX_REORDER_LIST_ITEMS))
  })
})

describe('admin categories reorder request', () => {
  const PARENT_ID = 'abcdef12-3456-4789-8abc-def123456789'
  const CATEGORY_ID = 'fedcba98-7654-4321-8fed-cba987654321'

  it('accepts the ordered children of a parent, lowercased', () => {
    expect(
      schemas.adminCategoriesReorderRequestSchema.parse({
        parentId: PARENT_ID.toUpperCase(),
        categoryIds: [CATEGORY_ID.toUpperCase(), ID],
      }),
    ).toEqual({ parentId: PARENT_ID, categoryIds: [CATEGORY_ID, ID] })
  })

  it('accepts a null parentId for the root categories', () => {
    expect(
      schemas.adminCategoriesReorderRequestSchema.parse({ parentId: null, categoryIds: [ID] }),
    ).toEqual({ parentId: null, categoryIds: [ID] })
  })

  it('rejects duplicate ids with a dedicated message, whatever their case', () => {
    const result = schemas.adminCategoriesReorderRequestSchema.safeParse({
      parentId: null,
      categoryIds: [CATEGORY_ID, CATEGORY_ID.toUpperCase()],
    })

    expect(result.error?.issues[0]?.message).toBe(schemas.CATEGORY_IDS_DUPLICATE_MESSAGE)
  })

  it.each([
    { parentId: null, categoryIds: [] },
    { parentId: null, categoryIds: ['not-a-uuid'] },
    { parentId: 'not-a-uuid', categoryIds: [ID] },
    { parentId: null, categoryIds: [ID], extra: true },
    { categoryIds: [ID] },
    { parentId: null },
  ])('rejects the reorder body %j', (body) => {
    expect(schemas.adminCategoriesReorderRequestSchema.safeParse(body).success).toBe(false)
  })

  it('bounds the number of reordered ids', () => {
    const categoryIds = Array.from(
      { length: schemas.MAX_REORDER_CATEGORIES + 1 },
      (_, index) => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    )

    const result = schemas.adminCategoriesReorderRequestSchema.safeParse({
      parentId: null,
      categoryIds,
    })

    expect(result.error?.issues[0]?.message).toContain(String(schemas.MAX_REORDER_CATEGORIES))
  })

  it('lowercases the parentId of an update so it compares with the stored one', () => {
    expect(
      schemas.adminCategoriesUpdateRequestSchema.parse({ parentId: PARENT_ID.toUpperCase() }),
    ).toEqual({ parentId: PARENT_ID })
  })
})

describe('items preview from url request', () => {
  const SOURCE_URL = 'https://shop.example.com/p/1'

  it('accepts an https source URL', () => {
    expect(schemas.itemsPreviewFromUrlRequestSchema.parse({ sourceUrl: SOURCE_URL })).toEqual({
      sourceUrl: SOURCE_URL,
    })
  })

  it.each([
    'not a url',
    'http://shop.example.com/p/1',
    'ftp://shop.example.com/p/1',
    'javascript:alert(1)',
    'data:text/html,hi',
  ])('rejects %s', (sourceUrl) => {
    expect(schemas.itemsPreviewFromUrlRequestSchema.safeParse({ sourceUrl }).success).toBe(false)
  })

  it('rejects a missing URL, an overlong URL and unknown keys', () => {
    const overlong = `https://shop.example.com/${'a'.repeat(schemas.MAX_SOURCE_URL_LENGTH)}`

    expect(schemas.itemsPreviewFromUrlRequestSchema.safeParse({}).success).toBe(false)
    expect(
      schemas.itemsPreviewFromUrlRequestSchema.safeParse({ sourceUrl: overlong }).success,
    ).toBe(false)
    expect(
      schemas.itemsPreviewFromUrlRequestSchema.safeParse({ sourceUrl: SOURCE_URL, name: 'x' })
        .success,
    ).toBe(false)
  })
})

describe('items preview from url response', () => {
  const DRAFT = {
    name: 'Linen apron',
    sourceUrl: 'https://shop.example.com/p/1',
    price: '29.90',
    currency: 'EUR',
    imageUrl: 'https://cdn.shop.example.com/apron.jpg',
  }

  it('answers a draft that is a valid add product request as is', () => {
    const { draft } = schemas.itemsPreviewFromUrlResponseSchema.parse({ draft: DRAFT })

    expect(draft).toEqual(DRAFT)
    expect(schemas.listsAddItemRequestSchema.safeParse(draft).success).toBe(true)
  })

  it('accepts a minimal draft named after the shop host', () => {
    const minimal = { name: 'shop.example.com', sourceUrl: DRAFT.sourceUrl, currency: 'EUR' }

    expect(schemas.itemsPreviewFromUrlResponseSchema.parse({ draft: minimal }).draft).toEqual(
      minimal,
    )
  })
})

describe('collaborator requests', () => {
  it('lowercases the invited email', () => {
    expect(
      schemas.collaboratorsCreateInviteRequestSchema.parse({ email: 'Bob@Example.COM' }).email,
    ).toBe('bob@example.com')
  })

  it('only accepts a 64-character hex invite token', () => {
    const valid = 'a'.repeat(schemas.COLLABORATOR_INVITE_TOKEN_HEX_LENGTH)

    expect(schemas.collaboratorsAcceptInviteRequestSchema.safeParse({ token: valid }).success).toBe(
      true,
    )
    expect(
      schemas.collaboratorsAcceptInviteRequestSchema.safeParse({ token: 'z'.repeat(64) }).success,
    ).toBe(false)
    expect(schemas.collaboratorsAcceptInviteRequestSchema.safeParse({ token: 'aa' }).success).toBe(
      false,
    )
  })

  it('declines with the same 64-character hex invite token as accept', () => {
    const valid = 'a'.repeat(schemas.COLLABORATOR_INVITE_TOKEN_HEX_LENGTH)

    expect(
      schemas.collaboratorsDeclineInviteRequestSchema.safeParse({ token: valid }).success,
    ).toBe(true)
    expect(schemas.collaboratorsDeclineInviteRequestSchema.safeParse({ token: '' }).success).toBe(
      false,
    )
    expect(
      schemas.collaboratorsDeclineInviteRequestSchema.safeParse({ token: valid, extra: 1 }).success,
    ).toBe(false)
  })

  it('carries the invite id on a pending collaborator summary and null on a member', () => {
    const member = schemas.collaboratorSummarySchema.parse({
      inviteId: null,
      user: null,
      invitedEmail: null,
      status: 'accepted',
      role: 'owner',
      expiresAt: null,
    })
    const pending = schemas.collaboratorSummarySchema.parse({
      inviteId: ID,
      user: null,
      invitedEmail: 'bob@example.com',
      status: 'pending',
      role: 'editor',
      expiresAt: '2026-12-13T10:00:00.000Z',
    })

    expect(member.inviteId).toBeNull()
    expect(member.expiresAt).toBeNull()
    expect(pending.inviteId).toBe(ID)
    expect(pending.expiresAt).toEqual(new Date('2026-12-13T10:00:00.000Z'))
  })

  it('accepts an expired invite entry', () => {
    const expired = schemas.collaboratorSummarySchema.parse({
      inviteId: ID,
      user: null,
      invitedEmail: 'bob@example.com',
      status: 'expired',
      role: 'editor',
      expiresAt: '2026-11-29T10:00:00.000Z',
    })

    expect(expired.status).toBe('expired')
  })

  it('requires expiresAt on a collaborator summary', () => {
    expect(
      schemas.collaboratorSummarySchema.safeParse({
        inviteId: null,
        user: null,
        invitedEmail: null,
        status: 'accepted',
        role: 'owner',
      }).success,
    ).toBe(false)
  })
})

describe('received invitations contract', () => {
  const TOKEN = 'a'.repeat(64)

  it('previews with the same strict 64-character hex token as accept', () => {
    expect(schemas.collaboratorsPreviewInviteRequestSchema.parse({ token: TOKEN })).toEqual({
      token: TOKEN,
    })
    expect(
      schemas.collaboratorsPreviewInviteRequestSchema.safeParse({ token: 'z'.repeat(64) }).success,
    ).toBe(false)
    expect(
      schemas.collaboratorsPreviewInviteRequestSchema.safeParse({ token: TOKEN, extra: 1 }).success,
    ).toBe(false)
  })

  it('decodes the invitation dates and keeps the inviter public summary', () => {
    const { invite } = schemas.collaboratorsPreviewInviteResponseSchema.parse({
      invite: buildReceivedInviteSummaryWire(),
    })

    expect(invite.createdAt).toEqual(new Date(CREATED_AT_ISO))
    expect(invite.expiresAt).toBeInstanceOf(Date)
    expect(invite.inviter).toEqual({ id: ID, username: 'jane', avatar: null })
    expect(invite.list).toEqual({ id: ID, title: 'Birthday', occasionTypeId: null })
  })

  it('never exposes the inviter email', () => {
    const parsed = schemas.receivedInviteSummarySchema.parse({
      ...buildReceivedInviteSummaryWire(),
      inviter: { id: ID, username: 'jane', avatar: null, email: 'jane@example.com' },
    })

    expect(parsed.inviter).not.toHaveProperty('email')
  })

  it('accepts a null inviter once the account is gone', () => {
    const wire = { ...buildReceivedInviteSummaryWire(), inviter: null }

    expect(schemas.receivedInviteSummarySchema.parse(wire).inviter).toBeNull()
  })

  it('paginates my invitations with the shared pagination defaults', () => {
    expect(schemas.collaboratorsListInvitesQuerySchema.parse({})).toEqual({ page: 1, limit: 20 })
    expect(
      schemas.collaboratorsListInvitesResponseSchema.parse({
        items: [buildReceivedInviteSummaryWire()],
        pagination: PAGINATION_WIRE,
      }).items,
    ).toHaveLength(1)
  })

  it('answers a resend with the collaborator detail', () => {
    const wire = {
      invite: {
        id: ID,
        listId: ID,
        user: null,
        invitedEmail: 'bob@example.com',
        inviteStatus: 'pending',
        role: 'editor',
        acceptedAt: null,
        createdAt: CREATED_AT_ISO,
        updatedAt: CREATED_AT_ISO,
      },
    }

    expect(schemas.collaboratorsResendInviteResponseSchema.parse(wire).invite.inviteStatus).toBe(
      'pending',
    )
  })
})

describe('inspiration lists contract', () => {
  it('decodes an inspiration list summary with its occasion and cover', () => {
    const { lists } = schemas.inspirationListsListResponseSchema.parse({
      lists: [buildInspirationListSummaryWire()],
    })

    expect(lists[0]?.createdAt).toEqual(new Date(CREATED_AT_ISO))
    expect(lists[0]?.occasionType?.slug).toBe('birthday')
    expect(lists[0]?.cover?.urls.md).toBe('https://cdn.example.com/abc-800.webp')
  })

  it('accepts a list without occasion or cover, and an empty answer', () => {
    const wire = { ...buildInspirationListSummaryWire(), occasionType: null, cover: null }

    expect(schemas.inspirationListSummarySchema.parse(wire)).toMatchObject({
      occasionType: null,
      cover: null,
    })
    expect(schemas.inspirationListsListResponseSchema.parse({ lists: [] }).lists).toEqual([])
  })

  it('rejects a negative item count', () => {
    const wire = { ...buildInspirationListSummaryWire(), itemCount: -1 }

    expect(schemas.inspirationListSummarySchema.safeParse(wire).success).toBe(false)
  })

  it('never exposes the list visibility or its owner on a summary', () => {
    const declared = Object.keys(schemas.inspirationListSummarySchema.shape)

    expect(declared).not.toContain('visibility')
    expect(declared).not.toContain('owner')
  })

  it('requires the inspiration flag on the public list', () => {
    const { isInspiration } = schemas.publicListDetailSchema.shape

    expect(isInspiration.parse(true)).toBe(true)
    expect(isInspiration.safeParse(undefined).success).toBe(false)
  })

  it('decodes the creator and the personal note of a creator inspiration list', () => {
    const creator = { id: OTHER_ID, username: 'creator', avatar: null }
    const wire = { ...buildInspirationListSummaryWire(), personalNote: 'My picks', creator }

    expect(schemas.inspirationListSummarySchema.parse(wire)).toMatchObject({
      personalNote: 'My picks',
      creator,
    })
    expect(schemas.publicListDetailSchema.shape.creator.parse(null)).toBeNull()
    expect(schemas.publicListDetailSchema.shape.personalNote.parse(null)).toBeNull()
  })

  it('requires the language of an inspiration summary, nullable on the list details', () => {
    const withoutLanguage = { ...buildInspirationListSummaryWire(), language: undefined }

    expect(
      schemas.inspirationListSummarySchema.parse({ ...withoutLanguage, language: 'en' }).language,
    ).toBe('en')
    expect(schemas.inspirationListSummarySchema.safeParse(withoutLanguage).success).toBe(false)
    expect(
      schemas.inspirationListSummarySchema.safeParse({ ...withoutLanguage, language: null })
        .success,
    ).toBe(false)
    expect(schemas.publicListDetailSchema.shape.language.parse(null)).toBeNull()
    expect(schemas.adminListDetailSchema.shape.language.parse(null)).toBeNull()
    expect(schemas.adminListDetailSchema.shape.language.parse('fr')).toBe('fr')
  })
})

describe('items catalog query', () => {
  const CATEGORY_ID = 'abcdef12-3456-4789-8abc-def123456789'

  it('trims the search query and treats a blank one as no filter', () => {
    expect(schemas.itemsListQuerySchema.parse({ query: '  headphones ' }).query).toBe('headphones')
    expect(schemas.itemsListQuerySchema.parse({ query: '   ' })).toEqual({
      page: 1,
      limit: 20,
      currency: 'EUR',
    })
  })

  it('names the maximum length in the overlong query error', () => {
    const result = schemas.itemsListQuerySchema.safeParse({
      query: 'a'.repeat(schemas.MAX_ITEM_SEARCH_QUERY_LENGTH + 1),
    })

    expect(result.error?.issues[0]?.message).toBe(
      `query must contain at most ${String(schemas.MAX_ITEM_SEARCH_QUERY_LENGTH)} characters`,
    )
  })

  it('accepts a category id, lowercased, or a category slug', () => {
    expect(
      schemas.itemsListQuerySchema.parse({ category: CATEGORY_ID.toUpperCase() }).category,
    ).toBe(CATEGORY_ID)
    expect(schemas.itemsListQuerySchema.parse({ category: 'audio-hifi' }).category).toBe(
      'audio-hifi',
    )
  })

  it('rejects a category that is neither an id nor a slug', () => {
    const result = schemas.itemsListQuerySchema.safeParse({ category: 'Not a slug!' })

    expect(result.error?.issues[0]?.message).toBe(
      'category must be a category id or a category slug',
    )
    expect(schemas.itemsListQuerySchema.safeParse({ category: '' }).success).toBe(false)
  })
})

describe('items catalog trending sort', () => {
  it.each(['desc', 'asc'] as const)(
    'parses trending:%s into a field and a direction',
    (direction) => {
      expect(schemas.itemsListQuerySchema.parse({ sort: `trending:${direction}` }).sort).toEqual({
        field: 'trending',
        direction,
      })
    },
  )

  it('leaves the sort unset when absent so the API keeps its default order', () => {
    expect(schemas.itemsListQuerySchema.parse({}).sort).toBeUndefined()
  })

  it.each(['trending', 'trending:down', 'createdAt:desc', 'trending:desc:asc', ''])(
    'rejects the sort %j',
    (sort) => {
      expect(schemas.itemsListQuerySchema.safeParse({ sort }).success).toBe(false)
    },
  )

  it('combines the sort with the search and the filters', () => {
    expect(
      schemas.itemsListQuerySchema.parse({
        query: 'lego',
        category: 'toys',
        tag: 'gaming',
        sort: 'trending:desc',
      }),
    ).toEqual({
      page: 1,
      limit: 20,
      query: 'lego',
      category: 'toys',
      tag: 'gaming',
      currency: 'EUR',
      sort: { field: 'trending', direction: 'desc' },
    })
  })
})

describe('items catalog tag filter', () => {
  const TAG_ID = 'abcdef12-3456-4789-8abc-def123456789'

  it('accepts a tag id, lowercased, or a tag slug', () => {
    expect(schemas.itemsListQuerySchema.parse({ tag: TAG_ID.toUpperCase() }).tag).toBe(TAG_ID)
    expect(schemas.itemsListQuerySchema.parse({ tag: 'board-games' }).tag).toBe('board-games')
    expect(schemas.itemsListQuerySchema.parse({ tag: 'x' }).tag).toBe('x')
  })

  it('combines the tag with the category', () => {
    expect(schemas.itemsListQuerySchema.parse({ category: 'audio', tag: 'gaming' })).toEqual({
      page: 1,
      limit: 20,
      category: 'audio',
      tag: 'gaming',
      currency: 'EUR',
    })
  })

  it.each(['Not a slug!', '', 'a'.repeat(schemas.MAX_TAG_SLUG_LENGTH + 1)])(
    'rejects the tag %j',
    (tag) => {
      const result = schemas.itemsListQuerySchema.safeParse({ tag })

      expect(result.success).toBe(false)
    },
  )

  it('names both accepted forms in the tag error', () => {
    const result = schemas.itemsListQuerySchema.safeParse({ tag: 'Not a slug!' })

    expect(result.error?.issues[0]?.message).toBe('tag must be a tag id or a tag slug')
  })
})

describe('items catalog budget filter', () => {
  it('keeps the bounds as decimal strings, in EUR unless a currency is given', () => {
    expect(schemas.itemsListQuerySchema.parse({ minPrice: '0', maxPrice: '49.99' })).toMatchObject({
      minPrice: '0',
      maxPrice: '49.99',
      currency: schemas.DEFAULT_SOURCE_CURRENCY,
    })
    expect(schemas.itemsListQuerySchema.parse({ maxPrice: '50', currency: 'JPY' }).currency).toBe(
      'JPY',
    )
  })

  it.each(['', ' ', '-1', 'abc', '1e3', '10,50', '1.999', '123456789', 'Infinity'])(
    'rejects the bound %j',
    (bound) => {
      expect(schemas.itemsListQuerySchema.safeParse({ minPrice: bound }).success).toBe(false)
      expect(schemas.itemsListQuerySchema.safeParse({ maxPrice: bound }).success).toBe(false)
    },
  )

  it('rejects an unsupported currency', () => {
    expect(schemas.itemsListQuerySchema.safeParse({ currency: 'XYZ' }).success).toBe(false)
    expect(schemas.itemsListQuerySchema.safeParse({ currency: '' }).success).toBe(false)
  })

  it('compares the bounds as numbers and accepts an exact price', () => {
    expect(schemas.itemsListQuerySchema.safeParse({ minPrice: '9', maxPrice: '10' }).success).toBe(
      true,
    )
    expect(
      schemas.itemsListQuerySchema.safeParse({ minPrice: '10', maxPrice: '10.00' }).success,
    ).toBe(true)
  })

  it('rejects a minimum above the maximum', () => {
    const result = schemas.itemsListQuerySchema.safeParse({ minPrice: '10', maxPrice: '9.99' })

    expect(result.error?.issues).toEqual([
      expect.objectContaining({
        path: ['minPrice'],
        message: schemas.ITEM_PRICE_RANGE_REVERSED_MESSAGE,
      }),
    ])
  })
})

describe('items catalog shop filter', () => {
  it.each(['fnac.com', 'FNAC.com', 'www.fnac.com', ' https://www.Fnac.com/p/1 '])(
    'reads %j as the stored shop domain',
    (shop) => {
      expect(schemas.itemsListQuerySchema.parse({ shop }).shop).toBe('fnac.com')
    },
  )

  it.each(['', 'not a domain', 'fnac_.com', `${'a'.repeat(250)}.com`])(
    'rejects the shop %j',
    (shop) => {
      expect(schemas.itemsListQuerySchema.safeParse({ shop }).success).toBe(false)
    },
  )
})

describe('catalog items contract', () => {
  const LIST_ID = 'abcdef12-3456-4789-8abc-def123456789'

  function buildCatalogItemWire(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return { ...buildItemWithSourcesWire(), inMyListIds: [], trendingScore: 0, ...overrides }
  }

  it('exposes the caller lists that already hold a catalog item', () => {
    const wire = { item: buildCatalogItemWire({ inMyListIds: [LIST_ID] }) }

    expect(schemas.itemsGetResponseSchema.parse(wire).item.inMyListIds).toEqual([LIST_ID])
  })

  it('requires inMyListIds on catalog items', () => {
    const item = { ...buildItemWithSourcesWire(), trendingScore: 0 }

    expect(schemas.itemsGetResponseSchema.safeParse({ item }).success).toBe(false)
  })

  it('exposes the trending score of a catalog item, 0 without recent activity', () => {
    expect(schemas.catalogItemDetailSchema.parse(buildCatalogItemWire()).trendingScore).toBe(0)
    expect(
      schemas.itemsListResponseSchema.parse({
        items: [buildCatalogItemWire({ trendingScore: 12 })],
        pagination: PAGINATION_WIRE,
      }).items[0]?.trendingScore,
    ).toBe(12)
  })

  it('requires trendingScore on catalog items', () => {
    const item = { ...buildItemWithSourcesWire(), inMyListIds: [] }

    expect(schemas.catalogItemDetailSchema.safeParse(item).success).toBe(false)
  })

  it.each([-1, 1.5, '3', null])('rejects the trending score %j', (trendingScore) => {
    expect(
      schemas.catalogItemDetailSchema.safeParse(buildCatalogItemWire({ trendingScore })).success,
    ).toBe(false)
  })

  it('caps the browse tag choices', () => {
    const tags = Array.from({ length: schemas.MAX_CATALOG_TAGS + 1 }, () => buildTagSummaryWire())

    expect(schemas.itemsListTagsResponseSchema.safeParse({ tags }).success).toBe(false)
  })
})

describe('item requests', () => {
  it('limits categories to the maximum per item', () => {
    const categories = [ID, OTHER_ID, SOURCE_ID]

    expect(schemas.listsAddProductRequestSchema.safeParse({ name: 'a', categories }).success).toBe(
      false,
    )
  })

  it('accepts an https image URL on the add product request', () => {
    const imageUrl = 'https://cdn.shop.example.com/apron.jpg'

    expect(schemas.listsAddProductRequestSchema.parse({ name: 'a', imageUrl }).imageUrl).toBe(
      imageUrl,
    )
  })

  it.each(['not a url', 'http://cdn.shop.example.com/a.jpg', 'data:image/png;base64,AAAA'])(
    'rejects the image URL %s',
    (imageUrl) => {
      expect(schemas.listsAddProductRequestSchema.safeParse({ name: 'a', imageUrl }).success).toBe(
        false,
      )
    },
  )

  it('accepts clearCoverImage on both list updates, not on the creation', () => {
    const input = { title: 'a', clearCoverImage: true }
    expect(schemas.listsUpdateRequestSchema.safeParse(input).success).toBe(true)
    expect(schemas.adminListsUpdateRequestSchema.safeParse(input).success).toBe(true)
    expect(schemas.listsCreateRequestSchema.safeParse(input).success).toBe(false)
  })

  it('accepts clearImage on the admin update only', () => {
    expect(schemas.adminItemsUpdateRequestSchema.safeParse({ clearImage: true }).success).toBe(true)
    expect(
      schemas.listsAddProductRequestSchema.safeParse({ name: 'a', clearImage: true }).success,
    ).toBe(false)
  })

  it('no longer exposes the user item create, item update and list item create contracts', () => {
    expect('itemsCreateRequestSchema' in schemas).toBe(false)
    expect('itemsUpdateRequestSchema' in schemas).toBe(false)
    expect('itemsUpdateResponseSchema' in schemas).toBe(false)
    expect('listItemsCreateRequestSchema' in schemas).toBe(false)
  })

  it('lets an admin set, correct and clear the gtin', () => {
    expect(
      schemas.adminItemsCreateRequestSchema.parse({ name: 'a', sources: [{}] }).gtin,
    ).toBeNull()
    expect(
      schemas.adminItemsCreateRequestSchema.parse({
        name: 'a',
        gtin: '4006381333931',
        sources: [{}],
      }).gtin,
    ).toBe('04006381333931')
    expect(schemas.adminItemsUpdateRequestSchema.parse({ gtin: '96385074' }).gtin).toBe(
      '00000096385074',
    )
    expect(schemas.adminItemsUpdateRequestSchema.parse({ gtin: null }).gtin).toBeNull()
  })
})

describe('gtin', () => {
  it('left-pads every GTIN length to 14 digits so UPC and EAN of a product match', () => {
    const upc = schemas.itemGtinSchema.parse('036000291452')
    const ean = schemas.itemGtinSchema.parse('0036000291452')

    expect(upc).toBe('00036000291452')
    expect(ean).toBe(upc)
    expect(schemas.itemGtinSchema.parse(' 96385074 ')).toBe('00000096385074')
    expect(schemas.itemGtinSchema.parse('10036000291459')).toHaveLength(schemas.GTIN_LENGTH)
  })

  it('rejects a wrong check digit', () => {
    const result = schemas.itemGtinSchema.safeParse('4006381333932')

    expect(result.success).toBe(false)
    expect(result.error?.issues[0]?.message).toBe('gtin check digit is invalid')
  })

  it('rejects lengths that are not a GTIN and non-digit characters', () => {
    for (const value of ['1234567', '12345678901', '123456789012345', '40063813339a1']) {
      expect(schemas.itemGtinSchema.safeParse(value).success).toBe(false)
    }
  })
})

describe('add item to list requests', () => {
  it('accepts an itemId with an optional source URL', () => {
    expect(
      schemas.listsAddItemRequestSchema.parse({
        itemId: ID,
        sourceUrl: 'https://shop.example.com/p/1',
      }),
    ).toEqual({ itemId: ID, sourceUrl: 'https://shop.example.com/p/1' })
  })

  it('accepts a product payload, normalizing the gtin and defaulting the currency', () => {
    expect(
      schemas.listsAddItemRequestSchema.parse({
        name: ' Headphones ',
        gtin: '036000291452',
        price: '19.99',
        quantityDesired: 2,
      }),
    ).toEqual({
      name: 'Headphones',
      gtin: '00036000291452',
      price: '19.99',
      currency: schemas.DEFAULT_SOURCE_CURRENCY,
      quantityDesired: 2,
    })
  })

  it('rejects an itemId together with a product, or neither, with a targeted message', () => {
    for (const body of [{ itemId: ID, name: 'Headphones' }, {}]) {
      const result = schemas.listsAddItemRequestSchema.safeParse(body)

      expect(result.success).toBe(false)
      expect(result.error?.issues[0]?.message).toBe(schemas.ADD_ITEM_TARGET_MESSAGE)
    }
  })

  it('rejects product-only fields sent with an itemId', () => {
    expect(schemas.listsAddItemRequestSchema.safeParse({ itemId: ID, price: '1.00' }).success).toBe(
      false,
    )
  })

  it('reports field errors of a product on their own path', () => {
    const result = schemas.listsAddItemRequestSchema.safeParse({
      name: 'Headphones',
      sourceUrl: 'http://shop.example.com/p/1',
    })

    expect(result.error?.issues[0]?.path).toEqual(['sourceUrl'])
  })

  it('describes the already-in-list conflict metadata', () => {
    expect(
      schemas.listItemAlreadyExistsMetadataSchema.parse({ listItemId: ID, quantityDesired: 3 }),
    ).toEqual({ listItemId: ID, quantityDesired: 3 })
  })
})

describe('list item requests', () => {
  const tooLongCustomName = 'a'.repeat(schemas.MAX_CUSTOM_NAME_LENGTH + 1)

  it('accepts a customName on add-item and update', () => {
    expect(
      schemas.listsAddItemRequestSchema.parse({ itemId: ID, customName: ' Gift ' }).customName,
    ).toBe('Gift')
    expect(
      schemas.listsAddItemRequestSchema.parse({ name: 'Headphones', customName: 'Gift' })
        .customName,
    ).toBe('Gift')
    expect(schemas.listItemsUpdateRequestSchema.parse({ customName: 'Gift' }).customName).toBe(
      'Gift',
    )
  })

  it('turns a blank customName into null so it can be cleared', () => {
    expect(schemas.listItemsUpdateRequestSchema.parse({ customName: '  ' }).customName).toBeNull()
    expect(schemas.listItemsUpdateRequestSchema.parse({ customName: null }).customName).toBeNull()
  })

  it('bounds the customName length with an explicit message', () => {
    const atMax = 'a'.repeat(schemas.MAX_CUSTOM_NAME_LENGTH)
    const result = schemas.listItemsUpdateRequestSchema.safeParse({
      customName: tooLongCustomName,
    })

    expect(schemas.listItemsUpdateRequestSchema.safeParse({ customName: atMax }).success).toBe(true)
    expect(result.success).toBe(false)
    expect(result.error?.issues[0]?.message).toBe(
      `customName must be at most ${String(schemas.MAX_CUSTOM_NAME_LENGTH)} characters`,
    )
    expect(
      schemas.listsAddItemRequestSchema.safeParse({ itemId: ID, customName: tooLongCustomName })
        .success,
    ).toBe(false)
  })

  it('accepts a trimmed HTTPS customUrl on add-item and update', () => {
    const url = 'https://shop.example.com/p/1?ref=abc'

    expect(
      schemas.listsAddItemRequestSchema.parse({ itemId: ID, customUrl: ` ${url} ` }).customUrl,
    ).toBe(url)
    expect(
      schemas.listsAddItemRequestSchema.parse({ name: 'Headphones', customUrl: url }).customUrl,
    ).toBe(url)
    expect(schemas.listItemsUpdateRequestSchema.parse({ customUrl: url }).customUrl).toBe(url)
  })

  it('turns a blank customUrl into null so it can be cleared', () => {
    expect(schemas.listItemsUpdateRequestSchema.parse({ customUrl: '  ' }).customUrl).toBeNull()
    expect(schemas.listItemsUpdateRequestSchema.parse({ customUrl: null }).customUrl).toBeNull()
    expect(
      schemas.listsAddItemRequestSchema.parse({ itemId: ID, customUrl: null }).customUrl,
    ).toBeNull()
  })

  it('rejects a non-HTTPS or over-length customUrl', () => {
    const prefix = 'https://shop.example.com/'
    const atMax = `${prefix}${'a'.repeat(schemas.MAX_SOURCE_URL_LENGTH - prefix.length)}`
    const overLength = `${atMax}a`
    const nonHttps = schemas.listItemsUpdateRequestSchema.safeParse({
      customUrl: 'http://shop.example.com/p/1',
    })

    expect(nonHttps.error?.issues[0]?.message).toBe('customUrl must use HTTPS')
    expect(schemas.listItemsUpdateRequestSchema.safeParse({ customUrl: 'not a url' }).success).toBe(
      false,
    )
    expect(schemas.listItemsUpdateRequestSchema.safeParse({ customUrl: overLength }).success).toBe(
      false,
    )
    expect(schemas.listItemsUpdateRequestSchema.safeParse({ customUrl: atMax }).success).toBe(true)
    expect(
      schemas.listsAddItemRequestSchema.safeParse({ itemId: ID, customUrl: overLength }).success,
    ).toBe(false)
  })
})

describe('reservation requests', () => {
  const base = { listItemId: ID, quantityBooked: 1 }

  it('normalizes omitted identity fields to null and lowercases the email', () => {
    expect(schemas.reservationsCreateRequestSchema.parse(base)).toEqual({
      ...base,
      reserverName: null,
      reserverEmail: null,
    })
    expect(
      schemas.reservationsCreateRequestSchema.parse({
        ...base,
        reserverName: 'Bob',
        reserverEmail: 'BOB@example.com',
      }).reserverEmail,
    ).toBe('bob@example.com')
  })

  it('requires a name when an email is given', () => {
    const result = schemas.reservationsCreateRequestSchema.safeParse({
      ...base,
      reserverEmail: 'bob@example.com',
    })

    expect(result.success).toBe(false)
    expect(result.error?.issues[0]?.path).toEqual(['reserverEmail'])
  })

  it('rejects a zero quantity', () => {
    expect(
      schemas.reservationsCreateRequestSchema.safeParse({ ...base, quantityBooked: 0 }).success,
    ).toBe(false)
  })
})

describe('user reservation summary contract', () => {
  function buildUserReservationSummaryWire(
    listOverrides: Record<string, unknown> = {},
  ): Record<string, unknown> {
    return {
      reservation: { id: ID, quantityBooked: 1, createdAt: CREATED_AT_ISO },
      listItem: {
        id: ID,
        name: 'Headphones',
        quantityDesired: 1,
        imageId: null,
        image: null,
        sources: [],
        categories: [],
      },
      list: {
        id: ID,
        slug: 'birthday-abc',
        title: 'Birthday',
        occasionTypeId: null,
        eventDate: '2026-12-25',
        ownerDisplayName: 'jane',
        ...listOverrides,
      },
    }
  }

  it('returns the list eventDate as a plain date string', () => {
    const parsed = schemas.userReservationSummarySchema.parse(buildUserReservationSummaryWire())

    expect(parsed.list.eventDate).toBe('2026-12-25')
    expectTypeOf<schemas.UserReservationSummaryParsed['list']['eventDate']>().toEqualTypeOf<
      string | null
    >()
  })

  it('accepts a null eventDate when the list has no date', () => {
    expect(
      schemas.userReservationSummarySchema.parse(
        buildUserReservationSummaryWire({ eventDate: null }),
      ).list.eventDate,
    ).toBeNull()
  })

  it.each([undefined, '2026-12-25T10:00:00.000Z', '25/12/2026', 'abc'])(
    'rejects the list eventDate %j',
    (eventDate) => {
      expect(
        schemas.userReservationSummarySchema.safeParse(
          buildUserReservationSummaryWire({ eventDate }),
        ).success,
      ).toBe(false)
    },
  )
})

describe('user requests', () => {
  it('rejects a new password equal to the current one', () => {
    const result = schemas.usersChangePasswordRequestSchema.safeParse({
      currentPassword: 'same-password',
      newPassword: 'same-password',
    })

    expect(result.success).toBe(false)
    expect(result.error?.issues[0]?.path).toEqual(['newPassword'])
  })

  it('accepts a null username to clear it', () => {
    expect(schemas.usersUpdateProfileRequestSchema.parse({ username: null }).username).toBeNull()
  })

  it('strips firstName and lastName, removed from the profile', () => {
    const parsed = schemas.usersUpdateProfileRequestSchema.parse({
      username: 'jane',
      firstName: 'Jane',
      lastName: 'Doe',
    })

    expect(parsed).toEqual({ username: 'jane' })
  })

  it('accepts a partial emailPreferences patch', () => {
    const parsed = schemas.usersUpdateProfileRequestSchema.parse({
      emailPreferences: { giftReserved: true },
    })

    expect(parsed.emailPreferences).toEqual({ giftReserved: true })
  })

  it('rejects a non-boolean email preference', () => {
    const result = schemas.usersUpdateProfileRequestSchema.safeParse({
      emailPreferences: { news: 'yes' },
    })

    expect(result.success).toBe(false)
    expect(result.error?.issues[0]?.path).toEqual(['emailPreferences', 'news'])
  })

  it('rejects an unsupported locale', () => {
    const result = schemas.usersUpdateProfileRequestSchema.safeParse({ locale: 'de' })

    expect(result.success).toBe(false)
    expect(result.error?.issues[0]?.path).toEqual(['locale'])
  })
})

describe('feedback requests', () => {
  it('rejects a context above the serialized byte limit, counted in UTF-8', () => {
    const multibyte = 'é'.repeat(schemas.MAX_FEEDBACK_CONTEXT_BYTES / 2 + 1)

    expect(
      schemas.feedbackCreateRequestSchema.safeParse({
        title: 'a',
        description: 'b',
        context: { note: multibyte },
      }).success,
    ).toBe(false)
  })

  it('accepts a null context', () => {
    expect(
      schemas.feedbackCreateRequestSchema.parse({ title: 'a', description: 'b', context: null })
        .context,
    ).toBeNull()
  })
})

describe('admin requests', () => {
  it('applies the shop write defaults and normalizes the domain', () => {
    expect(
      schemas.adminShopsCreateRequestSchema.parse({
        slug: 'my-shop',
        name: 'My shop',
        domain: 'https://WWW.Example.com/path',
      }),
    ).toEqual({
      slug: 'my-shop',
      name: 'My shop',
      domain: 'example.com',
      logoUrl: null,
      isAffiliated: false,
      sortOrder: 0,
    })
  })

  it('requires an HTTPS shop logo', () => {
    expect(
      schemas.adminShopsUpdateRequestSchema.safeParse({ logoUrl: 'http://example.com/l.png' })
        .success,
    ).toBe(false)
  })

  it('defaults a new source to EUR and validates the price format', () => {
    expect(schemas.adminItemsCreateSourceRequestSchema.parse({ price: '9.99' })).toEqual({
      shopId: null,
      sourceUrl: null,
      price: '9.99',
      currency: 'EUR',
    })
    expect(schemas.adminItemsCreateSourceRequestSchema.safeParse({ price: '9.999' }).success).toBe(
      false,
    )
  })

  it('requires at least one source on an admin item', () => {
    expect(
      schemas.adminItemsCreateRequestSchema.safeParse({ name: 'a', sources: [] }).success,
    ).toBe(false)
  })

  it('reports every source sharing a shop, and ignores null-shop sources', () => {
    const result = schemas.adminItemsCreateRequestSchema.safeParse({
      name: 'a',
      sources: [{ shopId: ID }, { shopId: ID }, { shopId: null }, { shopId: null }],
    })

    expect(result.success).toBe(false)
    expect(result.error?.issues.map((issue) => issue.path.join('.'))).toEqual([
      'sources.0.shopId',
      'sources.1.shopId',
    ])
    expect(result.error?.issues[0]?.message).toBe(schemas.DUPLICATE_SHOP_IN_SOURCES_MESSAGE)
  })

  it('requires both translations on category creation and at least one on update', () => {
    expect(
      schemas.adminCategoriesCreateRequestSchema.safeParse({ name: { fr: 'a' }, slug: 'ab' })
        .success,
    ).toBe(false)
    expect(schemas.adminCategoriesUpdateRequestSchema.safeParse({ name: {} }).success).toBe(false)
    expect(
      schemas.adminCategoriesUpdateRequestSchema.safeParse({ name: { en: 'a' } }).success,
    ).toBe(true)
  })

  it('requires the default locale on an occasion type and refuses duplicates', () => {
    const create = (translations: { locale: string; label: string }[]): boolean =>
      schemas.adminOccasionTypesCreateRequestSchema.safeParse({ slug: 'ab', translations }).success

    expect(create([{ locale: 'fr', label: 'a' }])).toBe(false)
    expect(
      create([
        { locale: 'en', label: 'a' },
        { locale: 'en', label: 'b' },
      ]),
    ).toBe(false)
    expect(create([{ locale: 'en', label: 'a' }])).toBe(true)
  })

  it('refuses to remove the default occasion type translation', () => {
    const update = (locale: string): boolean =>
      schemas.adminOccasionTypesUpdateRequestSchema.safeParse({
        translations: [{ locale, label: null }],
      }).success

    expect(update('en')).toBe(false)
    expect(update('fr')).toBe(true)
  })

  it('does not expose ban fields on the admin user update', () => {
    expect(
      schemas.adminUsersUpdateRequestSchema.parse({ bannedAt: CREATED_AT_ISO, banReason: 'spam' }),
    ).toEqual({})
  })
})

describe('admin item contributions', () => {
  const contribution = {
    id: OTHER_ID,
    action: 'admin_update',
    changes: {
      name: { from: 'Old', to: 'New' },
      imageId: { from: ID, to: null },
    },
    user: { id: ID, username: null },
    createdAt: CREATED_AT_ISO,
  }

  it('embeds the contributions in the admin item GET response only', () => {
    const item = { ...buildItemWithSourcesWire(), reservationCount: 0 }

    const parsed = schemas.adminItemsGetResponseSchema.parse({
      item: { ...item, contributions: [contribution] },
    })

    expect(parsed.item.contributions[0]?.createdAt).toBeInstanceOf(Date)
    expect(parsed.item.contributions[0]?.changes).toEqual(contribution.changes)
    expect(schemas.adminItemsGetResponseSchema.safeParse({ item }).success).toBe(false)
    expect(schemas.adminItemsListResponseSchema.shape.items.element.shape).not.toHaveProperty(
      'contributions',
    )
  })

  it('accepts both actions and a contributor removed after a hard delete', () => {
    expect(ITEM_CONTRIBUTION_ACTION_VALUES).toEqual(['fill', 'admin_update'])
    expect(
      schemas.itemContributionDetailSchema.parse({ ...contribution, action: 'fill', user: null })
        .user,
    ).toBeNull()
    expect(
      schemas.itemContributionDetailSchema.safeParse({ ...contribution, action: 'create' }).success,
    ).toBe(false)
  })

  it('keeps only the known changed fields with a from/to pair of nullable strings', () => {
    const parsed = schemas.itemContributionChangesSchema.parse({
      gtin: { from: null, to: '04006381333931' },
      price: { from: '1.00', to: '2.00' },
    })

    expect(parsed).toEqual({ gtin: { from: null, to: '04006381333931' } })
    expect(
      schemas.itemContributionChangesSchema.safeParse({ description: { from: null } }).success,
    ).toBe(false)
  })
})
