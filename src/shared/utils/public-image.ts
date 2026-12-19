import { env } from '../../config/env.js'
import { fetchPublicResource } from './public-fetch.js'

const IMAGE_DOWNLOAD_TIMEOUT_MS = 8000
const IMAGE_CONTENT_TYPE_PREFIX = 'image/'

// Downloads a remote image through the guarded fetcher (SSRF guard, redirects, upload size cap). Never
// throws: anything that is not an image within the cap yields null.
export async function downloadPublicImage(url: URL): Promise<Buffer | null> {
  const image = await fetchPublicResource(url, env.UPLOADS_MAX_SIZE_BYTES, {
    signal: AbortSignal.timeout(IMAGE_DOWNLOAD_TIMEOUT_MS),
  })
  if (image === null || image.isTruncated) return null
  if (!image.contentType?.toLowerCase().startsWith(IMAGE_CONTENT_TYPE_PREFIX)) return null
  return image.body
}
