import { createFeatureRouter } from '../../shared/types/app.js'
import { mountGetProfile } from './endpoints/get-profile.js'
import { mountUpdateProfile } from './endpoints/update-profile.js'
import { mountDeleteAccount } from './endpoints/delete-account.js'
import { mountChangePassword } from './endpoints/change-password.js'
import { mountSetPassword } from './endpoints/set-password.js'
import { mountLinkProvider } from './endpoints/link-provider.js'
import { mountUnlinkProvider } from './endpoints/unlink-provider.js'
import { mountRequestEmailChange } from './endpoints/request-email-change.js'
import { mountConfirmEmailChange } from './endpoints/confirm-email-change.js'
import { mountExportData } from './endpoints/export-data.js'
import { mountGetMyReservations } from './endpoints/get-my-reservations.js'
import { viewedListsRouter } from './viewed-lists/viewed-lists.routes.js'

export const usersRouter = createFeatureRouter()
mountGetProfile(usersRouter)
mountUpdateProfile(usersRouter)
mountDeleteAccount(usersRouter)
mountChangePassword(usersRouter)
mountSetPassword(usersRouter)
mountLinkProvider(usersRouter)
mountUnlinkProvider(usersRouter)
mountRequestEmailChange(usersRouter)
mountConfirmEmailChange(usersRouter)
mountExportData(usersRouter)
mountGetMyReservations(usersRouter)
usersRouter.route('/me/viewed-lists', viewedListsRouter)
