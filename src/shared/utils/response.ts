import type { Context } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { HttpStatus } from '@keimelion/sdk/enums'
import type { ErrorCode } from '@keimelion/sdk/enums'
import type { ApiErrorBodyParsed } from '@keimelion/sdk/schemas'
import {
  DUPLICATE_SHOP_IN_SOURCES_MESSAGE,
  USERNAME_TAKEN_MESSAGE,
  LIST_ITEM_ALREADY_EXISTS_MESSAGE,
  LIST_ITEMS_ORDER_MISMATCH_MESSAGE,
  SLUG_GENERATION_EXHAUSTED_MESSAGE,
  CATEGORY_NOT_FOUND_MESSAGE,
  CATEGORY_MAX_DEPTH_EXCEEDED_MESSAGE,
  CATEGORY_CYCLE_DETECTED_MESSAGE,
  CATEGORIES_ORDER_MISMATCH_MESSAGE,
  TAG_NOT_FOUND_MESSAGE,
  TAG_INVALID_NAME_MESSAGE,
  FEEDBACK_NOT_FOUND_MESSAGE,
  COLLAB_SELF_INVITE_MESSAGE,
  COLLAB_ALREADY_MEMBER_MESSAGE,
  COLLAB_INVITE_NOT_FOUND_MESSAGE,
  COLLAB_INVITE_EXPIRED_MESSAGE,
  COLLAB_INVITE_ALREADY_RESOLVED_MESSAGE,
  COLLAB_EMAIL_MISMATCH_MESSAGE,
  COLLAB_MEMBER_NOT_FOUND_MESSAGE,
  COLLAB_OWNER_CANNOT_LEAVE_MESSAGE,
  COLLAB_INVITE_RESEND_TOO_SOON_MESSAGE,
  RESERVATION_TOKEN_INVALID_MESSAGE,
  RESERVATION_REQUIRES_RESERVER_NAME_MESSAGE,
  RESERVATION_INCONSISTENT_INTENT_MESSAGE,
  INSPIRATION_LIST_NOT_RESERVABLE_MESSAGE,
  INSPIRATION_CREATOR_ONLY_MESSAGE,
  INSPIRATION_LIST_HAS_RESERVATIONS_MESSAGE,
  REPORT_TARGET_NOT_FOUND_MESSAGE,
  REPORT_NOT_FOUND_MESSAGE,
  STAFF_INVITATION_NOT_PENDING_MESSAGE,
} from '@keimelion/sdk/schemas'
import type { ServiceResult } from '../types/service.js'

export const errorMap: Record<ErrorCode, { status: ContentfulStatusCode; message: string }> = {
  BAD_REQUEST: { status: HttpStatus.BAD_REQUEST, message: 'Bad request' },
  UNAUTHORIZED: { status: HttpStatus.UNAUTHORIZED, message: 'Unauthorized' },
  FORBIDDEN: { status: HttpStatus.FORBIDDEN, message: 'Forbidden' },
  EMAIL_NOT_VERIFIED: {
    status: HttpStatus.FORBIDDEN,
    message: 'Email address has not been verified',
  },
  ACCOUNT_BANNED: { status: HttpStatus.FORBIDDEN, message: 'This account has been suspended' },
  NOT_FOUND: { status: HttpStatus.NOT_FOUND, message: 'Resource not found' },
  CONFLICT: { status: HttpStatus.CONFLICT, message: 'Resource already exists' },
  USERNAME_TAKEN: { status: HttpStatus.CONFLICT, message: USERNAME_TAKEN_MESSAGE },
  DUPLICATE_SHOP_FOR_ITEM: {
    status: HttpStatus.CONFLICT,
    message: DUPLICATE_SHOP_IN_SOURCES_MESSAGE,
  },
  LIST_ITEM_ALREADY_EXISTS: {
    status: HttpStatus.CONFLICT,
    message: LIST_ITEM_ALREADY_EXISTS_MESSAGE,
  },
  LIST_ITEMS_ORDER_MISMATCH: {
    status: HttpStatus.CONFLICT,
    message: LIST_ITEMS_ORDER_MISMATCH_MESSAGE,
  },
  SLUG_GENERATION_EXHAUSTED: {
    status: HttpStatus.CONFLICT,
    message: SLUG_GENERATION_EXHAUSTED_MESSAGE,
  },
  CATEGORY_NOT_FOUND: { status: HttpStatus.NOT_FOUND, message: CATEGORY_NOT_FOUND_MESSAGE },
  CATEGORY_MAX_DEPTH_EXCEEDED: {
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    message: CATEGORY_MAX_DEPTH_EXCEEDED_MESSAGE,
  },
  CATEGORY_CYCLE_DETECTED: {
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    message: CATEGORY_CYCLE_DETECTED_MESSAGE,
  },
  CATEGORIES_ORDER_MISMATCH: {
    status: HttpStatus.CONFLICT,
    message: CATEGORIES_ORDER_MISMATCH_MESSAGE,
  },
  TAG_NOT_FOUND: { status: HttpStatus.NOT_FOUND, message: TAG_NOT_FOUND_MESSAGE },
  TAG_INVALID_NAME: { status: HttpStatus.UNPROCESSABLE_ENTITY, message: TAG_INVALID_NAME_MESSAGE },
  UNPROCESSABLE_ENTITY: { status: HttpStatus.UNPROCESSABLE_ENTITY, message: 'Validation failed' },
  NO_FIELDS_TO_UPDATE: {
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    message: 'At least one field must be provided',
  },
  RATE_LIMIT_EXCEEDED: { status: HttpStatus.TOO_MANY_REQUESTS, message: 'Too many requests' },
  USER_CREATION_FAILED: {
    status: HttpStatus.INTERNAL_SERVER_ERROR,
    message: 'Account could not be created',
  },
  USER_UPDATE_FAILED: {
    status: HttpStatus.INTERNAL_SERVER_ERROR,
    message: 'Account could not be updated',
  },
  USER_BAN_FAILED: {
    status: HttpStatus.INTERNAL_SERVER_ERROR,
    message: 'Account could not be banned',
  },
  USER_UNBAN_FAILED: {
    status: HttpStatus.INTERNAL_SERVER_ERROR,
    message: 'Account could not be unbanned',
  },
  ACCOUNT_DELETION_FAILED: {
    status: HttpStatus.INTERNAL_SERVER_ERROR,
    message: 'Account could not be deleted',
  },
  LOGOUT_FAILED: {
    status: HttpStatus.INTERNAL_SERVER_ERROR,
    message: 'Logout could not be completed',
  },
  INVALID_RESET_TOKEN: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Invalid or expired password reset token',
  },
  INVALID_EMAIL_CHANGE_TOKEN: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Invalid or expired email change token',
  },
  INVALID_REFRESH_TOKEN: {
    status: HttpStatus.UNAUTHORIZED,
    message: 'Invalid or expired refresh token',
  },
  INVALID_EXTENSION_CODE: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Invalid, used or expired extension code',
  },
  INVALID_OAUTH_CODE: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Invalid, used or expired sign-in code',
  },
  OAUTH_ACCOUNT_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'No account is linked to this sign-in provider yet: accept the terms to create one',
  },
  OAUTH_ACCOUNT_IN_USE: {
    status: HttpStatus.CONFLICT,
    message: 'This sign-in provider account already opens another account',
  },
  OAUTH_EMAIL_NOT_VERIFIED: {
    status: HttpStatus.FORBIDDEN,
    message: 'The sign-in provider has not verified this email address',
  },
  OAUTH_EMAIL_TAKEN: {
    status: HttpStatus.CONFLICT,
    message:
      'An account already uses this email address: sign in the usual way, then link the provider',
  },
  OAUTH_PROVIDER_ALREADY_LINKED: {
    status: HttpStatus.CONFLICT,
    message: 'Another account of this sign-in provider is already linked',
  },
  OAUTH_PROVIDER_UNAVAILABLE: {
    status: HttpStatus.BAD_GATEWAY,
    message: 'The sign-in provider could not be reached',
  },
  LAST_SIGN_IN_METHOD: {
    status: HttpStatus.CONFLICT,
    message: 'Set a password before unlinking a sign-in provider',
  },
  PASSWORD_ALREADY_SET: {
    status: HttpStatus.CONFLICT,
    message: 'This account already has a password: change it with the current one',
  },
  INVALID_CREDENTIALS: { status: HttpStatus.BAD_REQUEST, message: 'Current password is incorrect' },
  INVALID_OPERATION: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Operation not allowed for this account type',
  },
  FEEDBACK_CREATION_FAILED: {
    status: HttpStatus.INTERNAL_SERVER_ERROR,
    message: 'Feedback could not be submitted',
  },
  FEEDBACK_NOT_FOUND: { status: HttpStatus.NOT_FOUND, message: FEEDBACK_NOT_FOUND_MESSAGE },
  INVALID_IMAGE: {
    status: HttpStatus.BAD_REQUEST,
    message: 'The uploaded image is empty or could not be decoded',
  },
  INVALID_IMAGE_TYPE: {
    status: HttpStatus.BAD_REQUEST,
    message: 'The uploaded image must be a JPEG, PNG or WEBP file',
  },
  PAYLOAD_TOO_LARGE: {
    status: HttpStatus.PAYLOAD_TOO_LARGE,
    message: 'The uploaded file exceeds the maximum allowed size',
  },
  IMAGE_AND_CLEAR_CONFLICT: {
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    message: 'An image cannot be uploaded and cleared in the same request',
  },
  COLLAB_SELF_INVITE: {
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    message: COLLAB_SELF_INVITE_MESSAGE,
  },
  COLLAB_ALREADY_MEMBER: { status: HttpStatus.CONFLICT, message: COLLAB_ALREADY_MEMBER_MESSAGE },
  COLLAB_INVITE_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: COLLAB_INVITE_NOT_FOUND_MESSAGE,
  },
  COLLAB_INVITE_EXPIRED: { status: HttpStatus.GONE, message: COLLAB_INVITE_EXPIRED_MESSAGE },
  COLLAB_INVITE_ALREADY_RESOLVED: {
    status: HttpStatus.CONFLICT,
    message: COLLAB_INVITE_ALREADY_RESOLVED_MESSAGE,
  },
  COLLAB_EMAIL_MISMATCH: { status: HttpStatus.FORBIDDEN, message: COLLAB_EMAIL_MISMATCH_MESSAGE },
  COLLAB_MEMBER_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: COLLAB_MEMBER_NOT_FOUND_MESSAGE,
  },
  COLLAB_OWNER_CANNOT_LEAVE: {
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    message: COLLAB_OWNER_CANNOT_LEAVE_MESSAGE,
  },
  COLLAB_INVITE_RESEND_TOO_SOON: {
    status: HttpStatus.TOO_MANY_REQUESTS,
    message: COLLAB_INVITE_RESEND_TOO_SOON_MESSAGE,
  },
  RESERVATION_TOKEN_INVALID: {
    status: HttpStatus.FORBIDDEN,
    message: RESERVATION_TOKEN_INVALID_MESSAGE,
  },
  RESERVATION_REQUIRES_RESERVER_NAME: {
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    message: RESERVATION_REQUIRES_RESERVER_NAME_MESSAGE,
  },
  RESERVATION_INCONSISTENT_INTENT: {
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    message: RESERVATION_INCONSISTENT_INTENT_MESSAGE,
  },
  INSPIRATION_LIST_NOT_RESERVABLE: {
    status: HttpStatus.CONFLICT,
    message: INSPIRATION_LIST_NOT_RESERVABLE_MESSAGE,
  },
  INSPIRATION_CREATOR_ONLY: {
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    message: INSPIRATION_CREATOR_ONLY_MESSAGE,
  },
  INSPIRATION_LIST_HAS_RESERVATIONS: {
    status: HttpStatus.CONFLICT,
    message: INSPIRATION_LIST_HAS_RESERVATIONS_MESSAGE,
  },
  REPORT_TARGET_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: REPORT_TARGET_NOT_FOUND_MESSAGE,
  },
  REPORT_NOT_FOUND: { status: HttpStatus.NOT_FOUND, message: REPORT_NOT_FOUND_MESSAGE },
  STAFF_INVITATION_NOT_PENDING: {
    status: HttpStatus.CONFLICT,
    message: STAFF_INVITATION_NOT_PENDING_MESSAGE,
  },
  INTERNAL_ERROR: {
    status: HttpStatus.INTERNAL_SERVER_ERROR,
    message: 'An unexpected error occurred',
  },
}

export function sendError(code: ErrorCode, metadata: Record<string, unknown> = {}): Response {
  const { status, message } = errorMap[code]
  const body: ApiErrorBodyParsed = { message, code, metadata }
  return Response.json(body, { status })
}

export function serviceError(
  code: ErrorCode,
  metadata: Record<string, unknown> = {},
): { data: ApiErrorBodyParsed; httpStatus: number } {
  const { status, message } = errorMap[code]
  return { data: { message, code, metadata }, httpStatus: status }
}

export function jsonResult<T>(context: Context, result: ServiceResult<T>): Response {
  return context.json(result.data, result.httpStatus as ContentfulStatusCode)
}
