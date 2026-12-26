import type { z } from 'zod'
import { paginatedResponseSchema, paginationQuerySchema } from '../_shared/pagination.js'
import { publicListDetailSchema } from '../public/get-public-list.js'

// The order is fixed: the last opened list first.
export const usersListViewedListsQuerySchema = paginationQuerySchema

export type UsersListViewedListsQueryInput = z.input<typeof usersListViewedListsQuerySchema>
export type UsersListViewedListsQueryParsed = z.output<typeof usersListViewedListsQuerySchema>

// A viewer reads exactly what any visitor of the public list reads.
export const usersListViewedListsResponseSchema = paginatedResponseSchema(publicListDetailSchema)

export type UsersListViewedListsResponseInput = z.input<typeof usersListViewedListsResponseSchema>
export type UsersListViewedListsResponseParsed = z.output<typeof usersListViewedListsResponseSchema>
