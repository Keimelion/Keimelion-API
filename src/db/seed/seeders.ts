import type { db as Db } from '../client.js'
import { seedOccasionTypes } from '../entities/occasion-types/occasion-types.fixture.js'
import { seedUsers } from '../entities/users/users.fixture.js'
import { seedUserTokens } from '../entities/user-tokens/user-tokens.fixture.js'
import { seedExternalAccounts } from '../entities/external-accounts/external-accounts.fixture.js'
import { seedCategories } from '../entities/categories/categories.fixture.js'
import { seedShops } from '../entities/shops/shops.fixture.js'
import { seedTags } from '../entities/tags/tags.fixture.js'
import { seedLists } from '../entities/lists/lists.fixture.js'
import { seedListUsers } from '../entities/list-users/list-users.fixture.js'
import { seedListInvites } from '../entities/list-invites/list-invites.fixture.js'
import { seedListTags } from '../entities/list-tags/list-tags.fixture.js'
import { seedItems } from '../entities/items/items.fixture.js'
import { seedItemSources } from '../entities/item-sources/item-sources.fixture.js'
import { seedListItems } from '../entities/list-items/list-items.fixture.js'
import { seedItemTags } from '../entities/item-tags/item-tags.fixture.js'
import { seedItemCategories } from '../entities/item-categories/item-categories.fixture.js'
import { seedFeedback } from '../entities/feedback/feedback.fixture.js'
import { seedReservations } from '../entities/reservations/reservations.fixture.js'
import { seedImages } from './seed-images.js'

// Every seeder is idempotent: inserts use an untargeted onConflictDoNothing(), so a row the app
// already created or changed (e.g. a reservation cancelled then made again under a new id) skips the
// fixture on any unique constraint instead of failing the whole seed.
export type Seeder = (db: typeof Db) => Promise<void>

export const SEEDERS: readonly Seeder[] = [
  seedOccasionTypes,
  seedUsers,
  seedUserTokens,
  seedExternalAccounts,
  seedCategories,
  seedShops,
  seedTags,
  seedLists,
  seedListUsers,
  seedListInvites,
  seedListTags,
  seedItems,
  seedItemSources,
  seedListItems,
  seedItemTags,
  seedItemCategories,
  seedFeedback,
  seedReservations,
  seedImages,
]
