import { categoriesListResponseSchema } from '../../../src/schemas/categories/list-categories.js'
import { collaboratorsAcceptInviteResponseSchema } from '../../../src/schemas/collaborators/accept-invite.js'
import { collaboratorsCreateInviteResponseSchema } from '../../../src/schemas/collaborators/create-invite.js'
import { collaboratorsListInvitesResponseSchema } from '../../../src/schemas/collaborators/list-invites.js'
import { collaboratorsPreviewInviteResponseSchema } from '../../../src/schemas/collaborators/preview-invite.js'
import { collaboratorsResendInviteResponseSchema } from '../../../src/schemas/collaborators/resend-invite.js'
import { feedbackCreateResponseSchema } from '../../../src/schemas/feedback/create-feedback.js'
import { healthGetResponseSchema } from '../../../src/schemas/health/get-health.js'
import { itemsGetResponseSchema } from '../../../src/schemas/items/get-item.js'
import { itemsListTagsResponseSchema } from '../../../src/schemas/items/list-item-tags.js'
import { itemsListResponseSchema } from '../../../src/schemas/items/list-items.js'
import { itemsPreviewFromUrlResponseSchema } from '../../../src/schemas/items/preview-from-url.js'
import { listItemsUpdateResponseSchema } from '../../../src/schemas/list-items/update-list-item.js'
import { listsAddItemResponseSchema } from '../../../src/schemas/lists/add-item.js'
import { listsCreateResponseSchema } from '../../../src/schemas/lists/create-list.js'
import { listsDuplicateResponseSchema } from '../../../src/schemas/lists/duplicate-list.js'
import { listsGetItemsResponseSchema } from '../../../src/schemas/lists/get-items.js'
import { listsGetResponseSchema } from '../../../src/schemas/lists/get-list.js'
import { listsListResponseSchema } from '../../../src/schemas/lists/list-lists.js'
import { listsSetVisibilityResponseSchema } from '../../../src/schemas/lists/set-visibility.js'
import { listsUpdateResponseSchema } from '../../../src/schemas/lists/update-list.js'
import { occasionTypesListResponseSchema } from '../../../src/schemas/occasion-types/list-occasion-types.js'
import { publicListsGetResponseSchema } from '../../../src/schemas/public/get-public-list.js'
import { inspirationListsListResponseSchema } from '../../../src/schemas/public/list-inspiration-lists.js'
import { reservationsCreateResponseSchema } from '../../../src/schemas/reservations/create-reservation.js'
import { reportsCreateResponseSchema } from '../../../src/schemas/reports/create-report.js'
import { reservationsGetResponseSchema } from '../../../src/schemas/reservations/get-reservation.js'
import { tagsListResponseSchema } from '../../../src/schemas/tags/list-tags.js'
import { usersGetProfileResponseSchema } from '../../../src/schemas/users/get-profile.js'
import { usersListReservationsResponseSchema } from '../../../src/schemas/users/list-reservations.js'
import { usersListViewedListsResponseSchema } from '../../../src/schemas/users/list-viewed-lists.js'
import { usersSignInMethodsResponseSchema } from '../../../src/schemas/users/sign-in-methods.js'
import { usersUpdateProfileResponseSchema } from '../../../src/schemas/users/update-profile.js'
import { messageResponseSchema } from '../../../src/schemas/_shared/message-response.js'
import { noContentResponseSchema } from '../../../src/schemas/_shared/no-content.js'
import {
  buildCategorySummaryWire,
  buildCollaboratorDetailWire,
  buildFeedbackDetailWire,
  buildInspirationListSummaryWire,
  buildItemDetailWire,
  buildItemSourceDetailWire,
  buildItemWithSourcesWire,
  buildListDetailWire,
  buildListItemDetailWire,
  buildReceivedInviteSummaryWire,
  buildReportDetailWire,
  buildReservationDetailWire,
  buildTagSummaryWire,
  buildCurrentUserDetailWire,
  CREATED_AT_ISO,
  ID,
  PAGINATION_WIRE,
  UPDATED_AT_ISO,
} from '../../fixtures.js'
import { paginated } from './endpoint-case.js'
import type { EndpointCase } from './endpoint-case.js'

const EXTERNAL_GRANT = { code: '4/0Ab_code', codeVerifier: 'v'.repeat(43) }
const MESSAGE_WIRE = { message: 'Done' }
const INVITE_TOKEN = 'a'.repeat(64)
const RESERVATION_TOKEN = 'rsv_token'

const publicItem = {
  id: ID,
  name: 'Headphones',
  description: null,
  gtin: null,
  imageId: null,
  image: null,
  sources: [buildItemSourceDetailWire()],
  categories: [buildCategorySummaryWire()],
  tags: [buildTagSummaryWire()],
  createdAt: CREATED_AT_ISO,
  updatedAt: UPDATED_AT_ISO,
}

const publicListItem = { ...buildListItemDetailWire(), name: 'Headphones', item: publicItem }

const publicList = {
  id: ID,
  title: 'Birthday',
  slug: 'birthday-abc',
  description: null,
  occasionTypeId: null,
  eventDate: '2026-12-25',
  personalNote: null,
  isInspiration: false,
  language: null,
  owner: { id: ID, username: 'jane', avatar: null },
  creator: null,
  tags: [buildTagSummaryWire()],
  items: [publicListItem],
  createdAt: CREATED_AT_ISO,
  updatedAt: UPDATED_AT_ISO,
}

export const USER_FACING_CASES: EndpointCase[] = [
  {
    id: 'GET /health',
    call: (client) => client.health.get(),
    wire: { status: 'ok', database: 'ok', timestamp: CREATED_AT_ISO, version: '1.2.3' },
    schema: healthGetResponseSchema,
    auth: 'none',
  },
  {
    id: 'GET /v1/lists',
    call: (client) => client.lists.list({ page: 2, sort: 'title:asc' }),
    wire: paginated({ ...buildListDetailWire(), itemCount: 18 }),
    schema: listsListResponseSchema,
    query: { page: '2', sort: 'title:asc' },
  },
  {
    id: 'POST /v1/lists',
    call: (client) => client.lists.create({ title: 'Birthday', tags: ['fun'] }),
    wire: { list: buildListDetailWire() },
    schema: listsCreateResponseSchema,
    status: 201,
    body: { title: 'Birthday', tags: ['fun'] },
  },
  {
    id: 'GET /v1/lists/:id',
    call: (client) => client.lists.get(ID),
    wire: { list: buildListDetailWire() },
    schema: listsGetResponseSchema,
  },
  {
    id: 'PATCH /v1/lists/:id',
    call: (client) => client.lists.update(ID, { title: 'Birthday' }),
    wire: { list: buildListDetailWire() },
    schema: listsUpdateResponseSchema,
    body: { title: 'Birthday' },
  },
  {
    id: 'PUT /v1/lists/:id/visibility',
    call: (client) => client.lists.setVisibility(ID, { visibility: 'public' }),
    wire: { list: { ...buildListDetailWire(), visibility: 'public' } },
    schema: listsSetVisibilityResponseSchema,
    body: { visibility: 'public' },
  },
  {
    id: 'POST /v1/lists/:id/duplicate',
    call: (client) => client.lists.duplicate(ID, { title: 'Birthday 2027' }),
    wire: { list: { ...buildListDetailWire(), title: 'Birthday 2027' } },
    schema: listsDuplicateResponseSchema,
    status: 201,
    body: { title: 'Birthday 2027' },
  },
  {
    id: 'DELETE /v1/lists/:id',
    call: (client) => client.lists.delete(ID),
    wire: undefined,
    schema: noContentResponseSchema,
    status: 204,
  },
  {
    id: 'POST /v1/lists/:id/items',
    call: (client) => client.lists.addItem(ID, { itemId: ID }),
    wire: {
      listItem: { ...buildListItemDetailWire(), item: buildItemDetailWire(), source: null },
    },
    schema: listsAddItemResponseSchema,
    status: 201,
    body: { itemId: ID },
  },
  {
    id: 'GET /v1/lists/:id/items',
    call: (client) => client.lists.getItems(ID),
    wire: {
      items: [{ ...publicListItem, addedBy: { id: ID, username: 'jane', avatar: null } }],
    },
    schema: listsGetItemsResponseSchema,
  },
  {
    id: 'PUT /v1/lists/:id/items/order',
    call: (client) => client.lists.reorderItems(ID, { listItemIds: [ID] }),
    wire: undefined,
    schema: noContentResponseSchema,
    status: 204,
    body: { listItemIds: [ID] },
  },
  {
    id: 'POST /v1/lists/:id/collaborators/invites',
    call: (client) => client.collaborators.createInvite(ID, { email: 'bob@example.com' }),
    wire: { invite: buildCollaboratorDetailWire() },
    schema: collaboratorsCreateInviteResponseSchema,
    status: 201,
    body: { email: 'bob@example.com' },
  },
  {
    id: 'POST /v1/lists/:id/collaborators/invites/:inviteId/resend',
    call: (client) => client.collaborators.resendInvite(ID, ID),
    wire: { invite: buildCollaboratorDetailWire() },
    schema: collaboratorsResendInviteResponseSchema,
  },
  {
    id: 'POST /v1/collaborators/invites/preview',
    call: (client) => client.collaborators.previewInvite({ token: INVITE_TOKEN }),
    wire: { invite: buildReceivedInviteSummaryWire() },
    schema: collaboratorsPreviewInviteResponseSchema,
    auth: 'none',
    body: { token: INVITE_TOKEN },
  },
  {
    id: 'GET /v1/collaborators/invites',
    call: (client) => client.collaborators.listMyInvites({ page: 2, limit: 10 }),
    wire: paginated(buildReceivedInviteSummaryWire()),
    schema: collaboratorsListInvitesResponseSchema,
    query: { page: '2', limit: '10' },
  },
  {
    id: 'POST /v1/collaborators/invites/:inviteId/accept',
    call: (client) => client.collaborators.acceptInviteById(ID),
    wire: { invite: buildCollaboratorDetailWire() },
    schema: collaboratorsAcceptInviteResponseSchema,
  },
  {
    id: 'POST /v1/collaborators/invites/:inviteId/decline',
    call: (client) => client.collaborators.declineInviteById(ID),
    wire: undefined,
    schema: noContentResponseSchema,
    status: 204,
  },
  {
    id: 'POST /v1/collaborators/invites/accept',
    call: (client) => client.collaborators.acceptInvite({ token: INVITE_TOKEN }),
    wire: { invite: buildCollaboratorDetailWire() },
    schema: collaboratorsAcceptInviteResponseSchema,
    body: { token: INVITE_TOKEN },
  },
  {
    id: 'POST /v1/collaborators/invites/decline',
    call: (client) => client.collaborators.declineInvite({ token: INVITE_TOKEN }),
    wire: undefined,
    schema: noContentResponseSchema,
    status: 204,
    auth: 'none',
    body: { token: INVITE_TOKEN },
  },
  {
    id: 'DELETE /v1/lists/:id/collaborators/invites/:inviteId',
    call: (client) => client.collaborators.revokeInvite(ID, ID),
    wire: undefined,
    schema: noContentResponseSchema,
    status: 204,
  },
  {
    id: 'DELETE /v1/lists/:id/collaborators/:userId',
    call: (client) => client.collaborators.remove(ID, ID),
    wire: undefined,
    schema: noContentResponseSchema,
    status: 204,
  },
  {
    id: 'DELETE /v1/lists/:id/collaborators/me',
    call: (client) => client.collaborators.leave(ID),
    wire: undefined,
    schema: noContentResponseSchema,
    status: 204,
  },
  {
    id: 'PATCH /v1/list-items/:id',
    call: (client) => client.listItems.update(ID, { sortOrder: 3 }),
    wire: { listItem: buildListItemDetailWire() },
    schema: listItemsUpdateResponseSchema,
    body: { sortOrder: 3 },
  },
  {
    id: 'DELETE /v1/list-items/:id',
    call: (client) => client.listItems.delete(ID),
    wire: MESSAGE_WIRE,
    schema: messageResponseSchema,
  },
  {
    id: 'GET /v1/items',
    call: (client) =>
      client.items.list({
        limit: 5,
        query: 'headphones',
        category: 'audio',
        tag: 'gaming',
        shop: 'fnac.com',
        minPrice: '10',
        maxPrice: '49.99',
        currency: 'EUR',
        sort: 'trending:desc',
      }),
    wire: paginated({ ...buildItemWithSourcesWire(), inMyListIds: [ID], trendingScore: 7 }),
    schema: itemsListResponseSchema,
    query: {
      limit: '5',
      query: 'headphones',
      category: 'audio',
      tag: 'gaming',
      shop: 'fnac.com',
      minPrice: '10',
      maxPrice: '49.99',
      currency: 'EUR',
      sort: 'trending:desc',
    },
  },
  {
    id: 'GET /v1/items/tags',
    call: (client) => client.items.listTags(),
    wire: { tags: [buildTagSummaryWire()] },
    schema: itemsListTagsResponseSchema,
    auth: 'none',
  },
  {
    id: 'GET /v1/items/:id',
    call: (client) => client.items.get(ID),
    wire: { item: { ...buildItemWithSourcesWire(), inMyListIds: [], trendingScore: 0 } },
    schema: itemsGetResponseSchema,
  },
  {
    id: 'POST /v1/items/from-url',
    call: (client) => client.items.previewFromUrl({ sourceUrl: 'https://shop.example.com/p/1' }),
    wire: {
      draft: {
        name: 'Linen apron',
        sourceUrl: 'https://shop.example.com/p/1',
        price: '29.90',
        currency: 'EUR',
        imageUrl: 'https://cdn.shop.example.com/apron.jpg',
      },
    },
    schema: itemsPreviewFromUrlResponseSchema,
    status: 200,
    body: { sourceUrl: 'https://shop.example.com/p/1' },
  },
  {
    id: 'GET /v1/categories',
    call: (client) => client.categories.list(),
    wire: {
      categories: [
        {
          ...buildCategorySummaryWire(),
          children: [{ ...buildCategorySummaryWire(), parentId: ID, depth: 1, children: [] }],
        },
      ],
    },
    schema: categoriesListResponseSchema,
    auth: 'none',
  },
  {
    id: 'GET /v1/occasion-types',
    call: (client) => client.occasionTypes.list(),
    wire: [{ id: ID, slug: 'birthday', label: 'Birthday', emoji: null }],
    schema: occasionTypesListResponseSchema,
    auth: 'none',
  },
  {
    id: 'GET /v1/tags',
    call: (client) => client.tags.list({ name: 'gam' }),
    wire: paginated(buildTagSummaryWire()),
    schema: tagsListResponseSchema,
    query: { name: 'gam' },
  },
  {
    id: 'GET /v1/users/me',
    call: (client) => client.users.getProfile(),
    wire: { user: buildCurrentUserDetailWire() },
    schema: usersGetProfileResponseSchema,
  },
  {
    id: 'PATCH /v1/users/me',
    call: (client) => client.users.updateProfile({ username: null }),
    wire: { user: buildCurrentUserDetailWire() },
    schema: usersUpdateProfileResponseSchema,
    body: { username: null },
  },
  {
    id: 'DELETE /v1/users/me',
    call: (client) => client.users.deleteAccount(),
    wire: MESSAGE_WIRE,
    schema: messageResponseSchema,
  },
  {
    id: 'POST /v1/users/me/change-password',
    call: (client) =>
      client.users.changePassword({ currentPassword: 'old-password', newPassword: 'new-password' }),
    wire: MESSAGE_WIRE,
    schema: messageResponseSchema,
    body: { currentPassword: 'old-password', newPassword: 'new-password' },
  },
  {
    id: 'POST /v1/users/me/set-password',
    call: (client) => client.users.setPassword({ newPassword: 'new-password' }),
    wire: { user: buildCurrentUserDetailWire() },
    schema: usersSignInMethodsResponseSchema,
    body: { newPassword: 'new-password' },
  },
  {
    id: 'POST /v1/users/me/linked-providers/:provider',
    call: (client) => client.users.linkProvider('google', EXTERNAL_GRANT),
    pathOverrides: { provider: 'google' },
    wire: { user: buildCurrentUserDetailWire() },
    schema: usersSignInMethodsResponseSchema,
    body: EXTERNAL_GRANT,
  },
  {
    id: 'POST /v1/users/me/linked-providers/:provider/unlink',
    call: (client) => client.users.unlinkProvider('google', { currentPassword: 'old-password' }),
    pathOverrides: { provider: 'google' },
    wire: { user: buildCurrentUserDetailWire() },
    schema: usersSignInMethodsResponseSchema,
    body: { currentPassword: 'old-password' },
  },
  {
    id: 'POST /v1/users/me/request-email-change',
    call: (client) =>
      client.users.requestEmailChange({
        newEmail: 'new@example.com',
        currentPassword: 'old-password',
      }),
    wire: MESSAGE_WIRE,
    schema: messageResponseSchema,
    body: { newEmail: 'new@example.com', currentPassword: 'old-password' },
  },
  {
    id: 'POST /v1/users/me/confirm-email-change',
    call: (client) => client.users.confirmEmailChange({ token: 'a'.repeat(64) }),
    wire: MESSAGE_WIRE,
    schema: messageResponseSchema,
    body: { token: 'a'.repeat(64) },
  },
  {
    id: 'GET /v1/users/me/reservations',
    call: (client) => client.users.listReservations({ sort: 'createdAt:desc' }),
    wire: {
      items: [
        {
          reservation: { id: ID, quantityBooked: 1, createdAt: CREATED_AT_ISO },
          listItem: {
            id: ID,
            name: 'Headphones',
            quantityDesired: 2,
            imageId: null,
            image: null,
            sources: [buildItemSourceDetailWire()],
            categories: [buildCategorySummaryWire()],
          },
          list: {
            id: ID,
            slug: 'birthday-abc',
            title: 'Birthday',
            occasionTypeId: ID,
            eventDate: '2026-12-25',
            ownerDisplayName: 'jane',
          },
        },
      ],
      pagination: PAGINATION_WIRE,
    },
    schema: usersListReservationsResponseSchema,
    query: { sort: 'createdAt:desc' },
  },
  {
    id: 'POST /v1/reservations',
    call: (client) => client.reservations.create({ listItemId: ID, quantityBooked: 1 }),
    wire: {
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
      token: RESERVATION_TOKEN,
    },
    schema: reservationsCreateResponseSchema,
    status: 201,
    body: { listItemId: ID, quantityBooked: 1 },
  },
  {
    id: 'GET /v1/reservations/:id',
    call: (client) => client.reservations.get(ID, { reservationToken: RESERVATION_TOKEN }),
    wire: { reservation: buildReservationDetailWire() },
    schema: reservationsGetResponseSchema,
    auth: RESERVATION_TOKEN,
  },
  {
    id: 'DELETE /v1/reservations/:id',
    call: (client) => client.reservations.delete(ID),
    wire: undefined,
    schema: noContentResponseSchema,
    status: 204,
  },
  {
    id: 'POST /v1/feedback',
    call: (client) => client.feedback.create({ title: 'Bug', description: 'It broke' }),
    wire: { feedback: buildFeedbackDetailWire() },
    schema: feedbackCreateResponseSchema,
    status: 201,
    body: { title: 'Bug', description: 'It broke' },
  },
  {
    id: 'POST /v1/reports',
    call: (client) => client.reports.create({ targetType: 'list', targetId: ID, reason: 'spam' }),
    wire: { report: buildReportDetailWire() },
    schema: reportsCreateResponseSchema,
    status: 201,
    body: { targetType: 'list', targetId: ID, reason: 'spam' },
  },
  {
    id: 'GET /v1/users/me/viewed-lists',
    call: (client) => client.users.listViewedLists({ page: 2, limit: 10 }),
    wire: paginated(publicList),
    schema: usersListViewedListsResponseSchema,
    query: { page: '2', limit: '10' },
  },
  {
    id: 'PUT /v1/users/me/viewed-lists/:slug',
    call: (client) => client.users.recordViewedList('birthday-abc'),
    wire: undefined,
    schema: noContentResponseSchema,
    status: 204,
    pathOverrides: { slug: 'birthday-abc' },
  },
  {
    id: 'DELETE /v1/users/me/viewed-lists/:slug',
    call: (client) => client.users.removeViewedList('birthday-abc'),
    wire: undefined,
    schema: noContentResponseSchema,
    status: 204,
    pathOverrides: { slug: 'birthday-abc' },
  },
  {
    id: 'GET /v1/public/lists/:slug',
    call: (client) => client.public.getList('birthday-abc'),
    wire: { list: publicList },
    schema: publicListsGetResponseSchema,
    auth: 'none',
    pathOverrides: { slug: 'birthday-abc' },
  },
  {
    id: 'GET /v1/public/inspiration-lists',
    call: (client) => client.public.listInspirationLists(),
    wire: { lists: [buildInspirationListSummaryWire()] },
    schema: inspirationListsListResponseSchema,
    auth: 'none',
  },
]
