export const DUPLICATE_SHOP_IN_SOURCES_MESSAGE =
  'This shop is already used by another source of this item.'

export const LIST_ITEM_ALREADY_EXISTS_MESSAGE = 'This item is already in the list.'

export const LIST_ITEMS_ORDER_MISMATCH_MESSAGE =
  'listItemIds must contain every item of the list exactly once. Reload the list and retry.'

export const LIST_ITEM_IDS_DUPLICATE_MESSAGE = 'listItemIds must not contain the same id twice'

export const IMAGE_URL_WITH_IMAGE_FILE_MESSAGE =
  'Send either an image file or an imageUrl, not both.'

export const ADD_ITEM_TARGET_MESSAGE =
  'Send either an itemId or a product with a name, with valid field types.'

export const ITEM_PRICE_RANGE_REVERSED_MESSAGE = 'minPrice must be lower than or equal to maxPrice'

export const SLUG_GENERATION_EXHAUSTED_MESSAGE =
  'Could not generate a unique slug, please retry with a different title.'

export const MAX_CATEGORY_DEPTH = 3

export const CATEGORY_NOT_FOUND_MESSAGE = 'Category not found'

export const CATEGORY_MAX_DEPTH_EXCEEDED_MESSAGE = `Category depth cannot exceed ${String(MAX_CATEGORY_DEPTH)} levels`

export const CATEGORY_CYCLE_DETECTED_MESSAGE =
  'Category parent cannot create a cycle in the hierarchy'

export const CATEGORIES_ORDER_MISMATCH_MESSAGE =
  'categoryIds must contain every category of this parent exactly once. Reload the categories and retry.'

export const CATEGORY_IDS_DUPLICATE_MESSAGE = 'categoryIds must not contain the same id twice'

export const TAG_NOT_FOUND_MESSAGE = 'Tag not found'

export const TAG_INVALID_NAME_MESSAGE =
  'Tag name must contain at least one letter or digit after normalization'

export const FEEDBACK_NOT_FOUND_MESSAGE = 'Feedback not found'

export const COLLAB_SELF_INVITE_MESSAGE =
  'You cannot invite yourself to collaborate on your own list'

export const COLLAB_ALREADY_MEMBER_MESSAGE =
  'This list already has an active editor invitation or collaborator'

export const COLLAB_INVITE_NOT_FOUND_MESSAGE = 'Invitation not found'

export const COLLAB_INVITE_EXPIRED_MESSAGE = 'This invitation has expired'

export const COLLAB_INVITE_ALREADY_RESOLVED_MESSAGE =
  'This invitation has already been accepted, declined or revoked'

export const COLLAB_EMAIL_MISMATCH_MESSAGE =
  'This invitation was issued to a different email address'

export const COLLAB_MEMBER_NOT_FOUND_MESSAGE = 'This user is not an editor of the list'

export const COLLAB_OWNER_CANNOT_LEAVE_MESSAGE = 'The list owner cannot leave their own list'

export const COLLAB_INVITE_RESEND_TOO_SOON_MESSAGE =
  'This invitation was sent too recently to be sent again'

export const RESERVATION_TOKEN_INVALID_MESSAGE =
  'The reservation token is invalid for this reservation'

export const RESERVATION_REQUIRES_RESERVER_NAME_MESSAGE =
  'reserverName is required when reserving without an account'

export const RESERVATION_INCONSISTENT_INTENT_MESSAGE =
  'Only the list owner may reserve on behalf of someone else (reserverName)'

export const INSPIRATION_LIST_NOT_RESERVABLE_MESSAGE =
  'Items of an inspiration list are examples and cannot be reserved'

export const INSPIRATION_CREATOR_ONLY_MESSAGE =
  'Only a list owned by a creator account can be published to inspiration'

export const INSPIRATION_LIST_HAS_RESERVATIONS_MESSAGE =
  'This list has reservations: an inspiration list cannot be reserved, remove them first'

export const USERNAME_TAKEN_MESSAGE = 'This username is already taken'

export const REPORT_TARGET_NOT_FOUND_MESSAGE = 'The reported user, list or item does not exist'

export const REPORT_NOT_FOUND_MESSAGE = 'Report not found'

export const STAFF_INVITATION_NOT_PENDING_MESSAGE =
  'This account has no pending invitation: it is already activated, banned or being deleted'
