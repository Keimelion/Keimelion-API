import { z } from 'zod'
import { shopHostnameSchema } from '../../_shared/shop-hostname.js'
import { httpsUrlSchema } from '../../_shared/url.js'

export const MIN_SHOP_NAME_LENGTH = 1
export const MAX_SHOP_NAME_LENGTH = 120
export const MAX_SHOP_LOGO_URL_LENGTH = 2048

export const shopNameSchema = z.string().trim().min(MIN_SHOP_NAME_LENGTH).max(MAX_SHOP_NAME_LENGTH)

export type ShopNameInput = z.input<typeof shopNameSchema>
export type ShopNameParsed = z.output<typeof shopNameSchema>

export const shopDomainSchema = shopHostnameSchema.nullable()

export type ShopDomainInput = z.input<typeof shopDomainSchema>
export type ShopDomainParsed = z.output<typeof shopDomainSchema>

export const shopLogoUrlSchema = httpsUrlSchema('logoUrl', MAX_SHOP_LOGO_URL_LENGTH).nullable()

export type ShopLogoUrlInput = z.input<typeof shopLogoUrlSchema>
export type ShopLogoUrlParsed = z.output<typeof shopLogoUrlSchema>
