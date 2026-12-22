import { createHash } from 'crypto'
import { mkdtemp, rm } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { env } from '../../config/env.js'
import type { Image } from '../../db/entities/images/images.schema.js'
import { processImage } from './image.pipeline.js'
import { buildVariantPath } from './image.storage.js'
import { IMAGE_VARIANT_WIDTHS } from './images.mapper.js'

type StoredImage = Pick<Image, 'hash' | 'fileKey' | 'width' | 'height'>

const insertImage = vi.hoisted(() => vi.fn((image: StoredImage) => Promise.resolve(image)))

vi.mock('../../db/entities/images/images.repository.js', () => ({
  insertImage,
  lockImageHash: vi.fn(),
}))

const USER_ID = '00000000-0000-0000-0000-000000000001'
const SENSOR_SIZE = { width: 400, height: 200 }
const ROTATE_90_CLOCKWISE = 6
const RED = { r: 255, g: 0, b: 0 }
const BLUE = { r: 0, g: 0, b: 255 }

async function takePhoto(orientation: number | null): Promise<Buffer> {
  const leftHalf = { create: { width: 200, height: 200, channels: 3 as const, background: RED } }
  const photo = sharp({ create: { ...SENSOR_SIZE, channels: 3, background: BLUE } })
    .composite([{ input: leftHalf, left: 0, top: 0 }])
    .jpeg()
  if (orientation === null) return photo.toBuffer()
  return photo.withMetadata({ orientation }).toBuffer()
}

function getInsertedImage(): StoredImage {
  const image = insertImage.mock.calls[0]?.[0]
  if (image === undefined) throw new Error('No image inserted')
  return image
}

function sha256Hex(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex')
}

describe('processImage orientation', () => {
  const originalUploadsDir = env.UPLOADS_DIR

  beforeEach(async () => {
    vi.clearAllMocks()
    env.UPLOADS_DIR = await mkdtemp(join(tmpdir(), 'keimelion-orientation-'))
  })

  afterEach(async () => {
    await rm(env.UPLOADS_DIR, { recursive: true, force: true })
    env.UPLOADS_DIR = originalUploadsDir
  })

  it('turns a phone photo upright in every variant and stores its upright size', async () => {
    const photo = await takePhoto(ROTATE_90_CLOCKWISE)
    await processImage(photo, USER_ID)

    const image = getInsertedImage()
    expect(image).toMatchObject({ width: 200, height: 400 })
    for (const width of Object.values(IMAGE_VARIANT_WIDTHS)) {
      const variant = sharp(buildVariantPath(image.fileKey, width))
      expect(await variant.metadata()).toMatchObject({ width: 200, height: 400 })
      const { dominant } = await sharp(
        await variant.extract({ left: 0, top: 0, width: 200, height: 150 }).toBuffer(),
      ).stats()
      expect(dominant.r).toBeGreaterThan(dominant.b)
    }
  })

  it('never reuses the sideways files stored for the same photo', async () => {
    const photo = await takePhoto(ROTATE_90_CLOCKWISE)
    await processImage(photo, USER_ID)

    expect(getInsertedImage().hash).toMatch(/^[0-9a-f]{64}$/)
    expect(getInsertedImage().hash).not.toBe(sha256Hex(photo))
  })

  it('keeps the size and the hash of a photo that is already upright', async () => {
    const photo = await takePhoto(null)
    await processImage(photo, USER_ID)

    expect(getInsertedImage()).toMatchObject({ ...SENSOR_SIZE, hash: sha256Hex(photo) })
  })
})
