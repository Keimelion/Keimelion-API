import type { DbTransaction } from '../../db/client.js'
import { db } from '../../db/client.js'
import { ErrorCode, HttpStatus, ItemStatuses } from '@keimelion/sdk/enums'
import type { ItemStatus, Locale } from '@keimelion/sdk/enums'
import { findOwnerUser, isInspirationList, isListOwner, isListVisibleTo } from '../../shared/types/list.js'
import { toReservationDetail } from '../../shared/types/reservation.js'
import { serviceError } from '../../shared/utils/response.js'
import { logger } from '../../shared/utils/logger.js'
import { findListWithOwner } from '../../db/entities/lists/lists.repository.js'
import {
  findListItemById,
  findListItemByIdForUpdate,
  findListItemOwnerUserId,
  updateListItemReservationState,
} from '../../db/entities/list-items/list-items.repository.js'
import {
  deleteReservation,
  findNamedReservationDuplicate,
  findReservationByIdForUpdate,
  findReservationByIdWithListItem,
  findReservationByListItemAndUser,
  findReservationsByUserId,
  insertNamedReservation,
  upsertReservationQuantity,
} from '../../db/entities/reservations/reservations.repository.js'
import { toReservationSummary } from './reservations.types.js'
import { generateReservationToken, isReservationTokenMatch } from './reservations.token.js'
import {
  sendReservationCancellationEmail,
  sendReservationConfirmationEmail,
} from './reservation-emails.service.js'
import type { ListItem } from '../../db/entities/list-items/list-items.schema.js'
import type { Reservation } from '../../db/entities/reservations/reservations.schema.js'
import type { ListUserWithUser } from '../../shared/types/list.js'
import type { ReservationDetail } from '../../shared/types/reservation.js'
import type { ServiceResult } from '../../shared/types/service.js'
import type {
  AnonymousReservationActionResponse,
  ListItemReservationSummary,
  ReservationActionResponse,
} from './reservations.types.js'


const ReservationModes = {
  SELF: 'self',
  PROXY: 'proxy',
  ANONYMOUS: 'anonymous',
} as const

type ReservationIntent =
  | { mode: typeof ReservationModes.SELF; userId: string }
  | { mode: typeof ReservationModes.PROXY; ownerUserId: string; reserverName: string }
  | { mode: typeof ReservationModes.ANONYMOUS; reserverName: string }

const ReservationAccessLevels = {
  HOLDER: 'holder',
  LIST_OWNER: 'list_owner',
} as const

type ReservationAccessLevel = (typeof ReservationAccessLevels)[keyof typeof ReservationAccessLevels]

type ReservationPermission = { accessLevel: ReservationAccessLevel } | { errorCode: ErrorCode }

type NamedReservationOutcome = ReservationActionResponse | ErrorCode

export interface CreateReservationInput {
  listItemId: string
  authUserId: string | null
  reserverName: string | null
  reserverEmail: string | null
  reserverLocale: Locale
  quantityBooked: number
}

export interface ReservationCaller {
  authUserId: string | null
  rawReservationToken: string | null
}

interface NamedReservationValues {
  listItemId: string
  quantityBooked: number
  reserverName: string
  reserverEmail: string | null
  anonymousTokenHash: string | null
  reserverLocale: Locale | null
}

type AnonymousReservationFields = Pick<NamedReservationValues, 'anonymousTokenHash' | 'reserverLocale'>

const PROXY_RESERVATION_FIELDS: AnonymousReservationFields = {
  anonymousTokenHash: null,
  reserverLocale: null,
}

interface ReservationTotals {
  listItemId: string
  newTotal: number
  quantityDesired: number
}

interface ReservationPermissionTarget {
  reservation: Reservation
  ownerUserId: string | null
}

interface CancelledReservation {
  reservation: Reservation
  accessLevel: ReservationAccessLevel
}

interface CancelOutcome {
  result: ServiceResult<null>
  cancelled: CancelledReservation | null
}

export async function createOrUpdateReservation(
  input: CreateReservationInput,
): Promise<ServiceResult<ReservationActionResponse | AnonymousReservationActionResponse>> {
  const listItem = await findListItemById(input.listItemId)
  if (!listItem) return serviceError(ErrorCode.NOT_FOUND)

  const list = await findListWithOwner(listItem.listId, { excludeDeleted: true })
  if (!list || !isListVisibleTo(list, input.authUserId)) return serviceError(ErrorCode.NOT_FOUND)
  if (isInspirationList(list.listUsers)) return serviceError(ErrorCode.INSPIRATION_LIST_NOT_RESERVABLE)

  const intent = resolveReservationIntent(input, list.listUsers)
  if (typeof intent === 'string') return serviceError(intent)

  if (input.quantityBooked > listItem.quantityDesired) {
    return quantityExceedsDesiredError(listItem.quantityDesired)
  }

  switch (intent.mode) {
    case ReservationModes.SELF:
      return reserveForSelf(input, intent.userId)
    case ReservationModes.PROXY:
      return reserveAsProxy(input, intent.ownerUserId, intent.reserverName)
    case ReservationModes.ANONYMOUS:
      return reserveAnonymously(input, intent.reserverName)
  }
}

export async function getReservation(
  reservationId: string,
  caller: ReservationCaller,
): Promise<ServiceResult<{ reservation: ReservationDetail }>> {
  const row = await findReservationByIdWithListItem(reservationId)
  if (!row) return serviceError(ErrorCode.NOT_FOUND)

  const ownerUserId = findOwnerUser(row.listItem.list.listUsers)?.id ?? null
  const permission = resolveReservationPermission({ reservation: row, ownerUserId }, caller)
  if ('errorCode' in permission) return serviceError(permission.errorCode)

  return { data: { reservation: toReservationDetail(row) }, httpStatus: HttpStatus.OK }
}

export async function cancelReservation(
  reservationId: string,
  caller: ReservationCaller,
): Promise<ServiceResult<null>> {
  const { result, cancelled } = await db.transaction<CancelOutcome>(async (tx) => {
    const reservation = await findReservationByIdForUpdate(reservationId, tx)
    if (!reservation) return { result: serviceError(ErrorCode.NOT_FOUND), cancelled: null }

    const ownerUserId = await findListItemOwnerUserId(reservation.listItemId, tx)
    const permission = resolveReservationPermission({ reservation, ownerUserId }, caller)
    if ('errorCode' in permission) {
      return { result: serviceError(permission.errorCode), cancelled: null }
    }

    const outcome = await cancelReservationAtomic(tx, reservation)
    return { result: outcome, cancelled: { reservation, accessLevel: permission.accessLevel } }
  })

  if (cancelled && result.httpStatus === HttpStatus.NO_CONTENT) {
    notifyCancellation(caller, cancelled)
  }
  return result
}

/**
 * Shared cancel primitive — assumes the caller has already SELECT ... FOR UPDATE'd
 * the reservation and performed any ownership check. Locks the parent list_item,
 * deletes the reservation and reconciles quantity_reserved_total + item_status.
 */
export async function cancelReservationAtomic(
  tx: DbTransaction,
  reservation: Reservation,
): Promise<ServiceResult<null>> {
  const listItem = await findListItemByIdForUpdate(reservation.listItemId, tx)
  if (!listItem) return serviceError(ErrorCode.NOT_FOUND)

  const removed = await deleteReservation(reservation.id, tx)
  if (!removed) return serviceError(ErrorCode.INTERNAL_ERROR)

  const newTotal = Math.max(0, listItem.quantityReservedTotal - reservation.quantityBooked)
  await applyReservationTotal(
    { listItemId: reservation.listItemId, newTotal, quantityDesired: listItem.quantityDesired },
    tx,
  )

  return { data: null, httpStatus: HttpStatus.NO_CONTENT }
}

export async function reconcileListItemsForUserHardDelete(
  userId: string,
  tx: DbTransaction,
): Promise<void> {
  const userReservations = await findReservationsByUserId(userId, tx)
  if (userReservations.length === 0) return

  const totalsByListItem = new Map<string, number>()
  for (const row of userReservations) {
    const previous = totalsByListItem.get(row.listItemId) ?? 0
    totalsByListItem.set(row.listItemId, previous + row.quantityBooked)
  }

  for (const [listItemId, quantityToRelease] of totalsByListItem) {
    const current = await findListItemByIdForUpdate(listItemId, tx)
    if (!current) continue
    const newTotal = Math.max(0, current.quantityReservedTotal - quantityToRelease)
    if (newTotal === current.quantityReservedTotal) continue
    await applyReservationTotal({ listItemId, newTotal, quantityDesired: current.quantityDesired }, tx)
  }
}

function resolveReservationIntent(
  input: CreateReservationInput,
  listUsers: readonly ListUserWithUser[],
): ReservationIntent | ErrorCode {
  if (input.authUserId === null) {
    if (input.reserverName === null) return ErrorCode.RESERVATION_REQUIRES_RESERVER_NAME
    return { mode: ReservationModes.ANONYMOUS, reserverName: input.reserverName }
  }
  if (input.reserverName === null) return { mode: ReservationModes.SELF, userId: input.authUserId }
  if (!isListOwner(listUsers, input.authUserId)) return ErrorCode.RESERVATION_INCONSISTENT_INTENT
  return {
    mode: ReservationModes.PROXY,
    ownerUserId: input.authUserId,
    reserverName: input.reserverName,
  }
}

function quantityExceedsDesiredError(quantityDesired: number): ServiceResult<never> {
  return serviceError(ErrorCode.UNPROCESSABLE_ENTITY, {
    issues: [
      {
        path: 'quantityBooked',
        code: 'too_big',
        message: `quantityBooked must not exceed quantity_desired (${String(quantityDesired)})`,
      },
    ],
  })
}

async function reserveForSelf(
  input: CreateReservationInput,
  userId: string,
): Promise<ServiceResult<ReservationActionResponse>> {
  return db.transaction(async (tx) => {
    const current = await findListItemByIdForUpdate(input.listItemId, tx)
    if (!current) return serviceError(ErrorCode.NOT_FOUND)

    const existing = await findReservationByListItemAndUser(input.listItemId, userId, tx)
    const previousQuantity = existing?.quantityBooked ?? 0
    const newTotal = current.quantityReservedTotal + input.quantityBooked - previousQuantity
    if (newTotal > current.quantityDesired) return serviceError(ErrorCode.CONFLICT)

    const reservation = await upsertReservationQuantity(
      { listItemId: input.listItemId, userId, quantityBooked: input.quantityBooked },
      tx,
    )
    const totals = { listItemId: input.listItemId, newTotal, quantityDesired: current.quantityDesired }
    const response = await summarizeReservation(tx, reservation, totals)
    if (!response) return serviceError(ErrorCode.INTERNAL_ERROR)

    return { data: response, httpStatus: existing ? HttpStatus.OK : HttpStatus.CREATED }
  })
}

async function reserveAsProxy(
  input: CreateReservationInput,
  ownerUserId: string,
  reserverName: string,
): Promise<ServiceResult<ReservationActionResponse>> {
  const outcome = await reserveNamed(
    toNamedReservationValues(input, reserverName, PROXY_RESERVATION_FIELDS),
  )
  if (typeof outcome === 'string') return serviceError(outcome)

  logger.info({
    event: 'owner_proxy_create_reservation',
    ownerUserId,
    reservationId: outcome.reservation.id,
    listItemId: input.listItemId,
    reserverName,
  })
  return { data: outcome, httpStatus: HttpStatus.CREATED }
}

async function reserveAnonymously(
  input: CreateReservationInput,
  reserverName: string,
): Promise<ServiceResult<AnonymousReservationActionResponse>> {
  const { rawToken, tokenHash } = generateReservationToken()
  const anonymousFields = { anonymousTokenHash: tokenHash, reserverLocale: input.reserverLocale }
  const outcome = await reserveNamed(toNamedReservationValues(input, reserverName, anonymousFields))
  if (typeof outcome === 'string') return serviceError(outcome)

  sendReservationConfirmationEmail({
    reservationId: outcome.reservation.id,
    listItemId: input.listItemId,
    reserverName,
    reserverEmail: input.reserverEmail,
    reservationToken: rawToken,
    locale: input.reserverLocale,
  })
  return { data: { ...outcome, token: rawToken }, httpStatus: HttpStatus.CREATED }
}

function toNamedReservationValues(
  input: CreateReservationInput,
  reserverName: string,
  anonymousFields: AnonymousReservationFields,
): NamedReservationValues {
  return {
    listItemId: input.listItemId,
    quantityBooked: input.quantityBooked,
    reserverName,
    reserverEmail: input.reserverEmail,
    ...anonymousFields,
  }
}

// Shared by proxy and anonymous modes: a named reservation is unique per (item, name or email)
// regardless of who created it, so an owner proxy and a guest cannot book twice for one person.
async function reserveNamed(values: NamedReservationValues): Promise<NamedReservationOutcome> {
  return db.transaction<NamedReservationOutcome>(async (tx) => {
    const current = await findListItemByIdForUpdate(values.listItemId, tx)
    if (!current) return ErrorCode.NOT_FOUND

    const duplicate = await findNamedReservationDuplicate(values, tx)
    if (duplicate) return ErrorCode.CONFLICT

    const newTotal = current.quantityReservedTotal + values.quantityBooked
    if (newTotal > current.quantityDesired) return ErrorCode.CONFLICT

    const reservation = await insertNamedReservation(values, tx)
    const totals = { listItemId: current.id, newTotal, quantityDesired: current.quantityDesired }
    const response = await summarizeReservation(tx, reservation, totals)
    return response ?? ErrorCode.INTERNAL_ERROR
  })
}

async function summarizeReservation(
  tx: DbTransaction,
  reservation: Reservation | undefined,
  totals: ReservationTotals,
): Promise<ReservationActionResponse | null> {
  if (!reservation) return null
  const updatedListItem = await applyReservationTotal(totals, tx)
  if (!updatedListItem) return null
  return {
    reservation: toReservationSummary(reservation),
    listItem: toListItemReservationSummary(updatedListItem),
  }
}

function resolveReservationPermission(
  target: ReservationPermissionTarget,
  caller: ReservationCaller,
): ReservationPermission {
  const { reservation, ownerUserId } = target
  if (caller.authUserId !== null) {
    if (reservation.userId === caller.authUserId) return { accessLevel: ReservationAccessLevels.HOLDER }
    if (ownerUserId === caller.authUserId) return { accessLevel: ReservationAccessLevels.LIST_OWNER }
    return { errorCode: ErrorCode.FORBIDDEN }
  }
  if (caller.rawReservationToken === null) return { errorCode: ErrorCode.FORBIDDEN }
  if (!isAnonymousHolder(reservation, caller.rawReservationToken)) {
    return { errorCode: ErrorCode.RESERVATION_TOKEN_INVALID }
  }
  return { accessLevel: ReservationAccessLevels.HOLDER }
}

function isAnonymousHolder(reservation: Reservation, rawReservationToken: string): boolean {
  if (reservation.anonymousTokenHash === null) return false
  return isReservationTokenMatch(rawReservationToken, reservation.anonymousTokenHash)
}

// Only a guest who left an email hears back: an owner cancel is logged, and a holder without an
// email (logged-in reservations never store one) gets nothing.
function notifyCancellation(caller: ReservationCaller, cancelled: CancelledReservation): void {
  if (cancelled.accessLevel === ReservationAccessLevels.LIST_OWNER) {
    logOwnerCancel(caller.authUserId, cancelled.reservation)
    return
  }
  sendReservationCancellationEmail(cancelled.reservation)
}

function logOwnerCancel(ownerUserId: string | null, reservation: Reservation): void {
  logger.info({
    event: 'owner_cancel_reservation',
    ownerUserId,
    reservationId: reservation.id,
    listItemId: reservation.listItemId,
    reserverName: reservation.reserverName,
  })
}

async function applyReservationTotal(
  totals: ReservationTotals,
  tx: DbTransaction,
): Promise<ListItem | undefined> {
  const nextStatus = computeNextItemStatus(totals.newTotal, totals.quantityDesired)
  return updateListItemReservationState(
    totals.listItemId,
    { quantityReservedTotal: totals.newTotal, itemStatus: nextStatus },
    tx,
  )
}

function computeNextItemStatus(reservedTotal: number, quantityDesired: number): ItemStatus {
  return reservedTotal >= quantityDesired ? ItemStatuses.RESERVED : ItemStatuses.AVAILABLE
}

function toListItemReservationSummary(row: ListItem): ListItemReservationSummary {
  return {
    id: row.id,
    quantityReservedTotal: row.quantityReservedTotal,
    itemStatus: row.itemStatus,
  }
}
