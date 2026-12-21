export const ListsPaths = {
  LIST: '/v1/lists',
  CREATE: '/v1/lists',
  GET: '/v1/lists/:id',
  UPDATE: '/v1/lists/:id',
  DELETE: '/v1/lists/:id',
  ADD_ITEM: '/v1/lists/:id/items',
  GET_ITEMS: '/v1/lists/:id/items',
  REORDER_ITEMS: '/v1/lists/:id/items/order',
  SET_VISIBILITY: '/v1/lists/:id/visibility',
  DUPLICATE: '/v1/lists/:id/duplicate',
} as const
