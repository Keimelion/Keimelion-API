import { createHash } from 'crypto'
import { access, mkdir } from 'fs/promises'
import { dirname } from 'path'
import type { Readable } from 'stream'
import sharp from 'sharp'
import { fileTypeFromBuffer } from 'file-type'
import { env } from '../../config/env.js'
import { ErrorCode } from '@keimelion/sdk/enums'
import { logger } from '../../shared/utils/logger.js'
import { db } from '../../db/client.js'
import { insertImage, lockImageHash } from '../../db/entities/images/images.repository.js'
import { buildFileKey, buildVariantPath } from './image.storage.js'
import { IMAGE_VARIANT_WIDTHS } from './images.mapper.js'
import type { Image } from '../../db/entities/images/images.schema.js'

const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const
type AllowedMimeType = (typeof ALLOWED_MIME_TYPES)[number]

const WEBP_QUALITY = 80
const UPRIGHT_EXIF_ORIENTATION = 1
const REORIENTED_HASH_SUFFIX = 'auto-orient'

export interface ImagePipelineError {
  errorCode: ErrorCode
}

export interface ImagePipelineSuccess {
  image: Image
}

export type ImagePipelineResult = ImagePipelineError | ImagePipelineSuccess

export async function processImage(
  input: Buffer | Readable,
  uploadedBy: string,
): Promise<ImagePipelineResult> {
  const bufferResult = await collectWithSizeCap(input, env.UPLOADS_MAX_SIZE_BYTES)
  if ('errorCode' in bufferResult) return bufferResult

  const buffer = bufferResult.buffer
  if (buffer.length === 0) return { errorCode: ErrorCode.INVALID_IMAGE }

  const mime = await detectAllowedMime(buffer)
  if (!mime) return { errorCode: ErrorCode.INVALID_IMAGE_TYPE }

  const metadata = await readMetadata(buffer)
  if (!metadata) return { errorCode: ErrorCode.INVALID_IMAGE }

  const hash = hashImage(buffer, metadata.isReoriented)
  const fileKey = buildFileKey(hash)
  const image = await db.transaction(async (tx) => {
    await lockImageHash(hash, tx)
    await writeAllVariants(buffer, fileKey)
    return insertImage(
      {
        hash,
        fileKey,
        mime,
        sizeBytes: buffer.length,
        width: metadata.width,
        height: metadata.height,
        uploadedBy,
      },
      tx,
    )
  })
  if (!image) return { errorCode: ErrorCode.INTERNAL_ERROR }

  return { image }
}

// Same acceptance rules as processImage, without storing anything: lets a caller drop an image it did
// not receive from the user (e.g. a scraped og:image) instead of failing the whole request. The full
// decode matters: a body whose header is valid but whose pixels are corrupt passes readMetadata and
// would only fail later, while processImage writes the variants.
export async function isSupportedImage(buffer: Buffer): Promise<boolean> {
  if (buffer.length === 0 || buffer.length > env.UPLOADS_MAX_SIZE_BYTES) return false
  if ((await detectAllowedMime(buffer)) === null) return false
  if ((await readMetadata(buffer)) === null) return false
  return decodesFully(buffer)
}

async function collectWithSizeCap(
  input: Buffer | Readable,
  maxSizeBytes: number,
): Promise<{ buffer: Buffer } | ImagePipelineError> {
  if (Buffer.isBuffer(input)) {
    if (input.length > maxSizeBytes) return { errorCode: ErrorCode.PAYLOAD_TOO_LARGE }
    return { buffer: input }
  }
  return collectStreamWithCap(input, maxSizeBytes)
}

async function collectStreamWithCap(
  stream: Readable,
  maxSizeBytes: number,
): Promise<{ buffer: Buffer } | ImagePipelineError> {
  const chunks: Buffer[] = []
  let total = 0
  try {
    for await (const raw of stream) {
      const chunk = Buffer.isBuffer(raw) ? raw : Buffer.from(raw as Uint8Array)
      total += chunk.length
      if (total > maxSizeBytes) {
        stream.destroy()
        return { errorCode: ErrorCode.PAYLOAD_TOO_LARGE }
      }
      chunks.push(chunk)
    }
  } catch (error: unknown) {
    logger.error({ error }, 'Failed to read image stream')
    return { errorCode: ErrorCode.INVALID_IMAGE }
  }
  return { buffer: Buffer.concat(chunks) }
}

async function detectAllowedMime(buffer: Buffer): Promise<AllowedMimeType | null> {
  const detected = await fileTypeFromBuffer(buffer)
  if (!detected) return null
  if (!isAllowedMime(detected.mime)) return null
  return detected.mime
}

function isAllowedMime(mime: string): mime is AllowedMimeType {
  return ALLOWED_MIME_TYPES.includes(mime as AllowedMimeType)
}

interface UprightMetadata {
  width: number
  height: number
  isReoriented: boolean
}

async function readMetadata(buffer: Buffer): Promise<UprightMetadata | null> {
  try {
    const { width, height, autoOrient, orientation } = await sharp(buffer).metadata()
    if (!width || !height) return null
    return {
      width: autoOrient.width,
      height: autoOrient.height,
      isReoriented: (orientation ?? UPRIGHT_EXIF_ORIENTATION) !== UPRIGHT_EXIF_ORIENTATION,
    }
  } catch (error: unknown) {
    logger.warn({ error }, 'sharp metadata read failed')
    return null
  }
}

async function decodesFully(buffer: Buffer): Promise<boolean> {
  try {
    await sharp(buffer).stats()
    return true
  } catch (error: unknown) {
    logger.warn({ error }, 'sharp full decode failed')
    return false
  }
}

// Variants already on disk are never rewritten, and those of photos uploaded before the EXIF
// orientation was applied are sideways: a reoriented photo gets its own hash so it never reuses them.
function hashImage(buffer: Buffer, isReoriented: boolean): string {
  const hash = createHash('sha256').update(buffer)
  if (isReoriented) hash.update(REORIENTED_HASH_SUFFIX)
  return hash.digest('hex')
}

async function writeAllVariants(buffer: Buffer, fileKey: string): Promise<void> {
  await Promise.all(
    Object.values(IMAGE_VARIANT_WIDTHS).map((width) => writeVariant(buffer, fileKey, width)),
  )
}

async function writeVariant(buffer: Buffer, fileKey: string, width: number): Promise<void> {
  const outputPath = buildVariantPath(fileKey, width)
  if (await fileExists(outputPath)) return
  await mkdir(dirname(outputPath), { recursive: true })
  await sharp(buffer, { autoOrient: true })
    .resize({ width, withoutEnlargement: true })
    .webp({ quality: WEBP_QUALITY })
    .toFile(outputPath)
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}
