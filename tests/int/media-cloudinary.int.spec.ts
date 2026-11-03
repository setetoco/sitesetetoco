import fs from 'fs'
import path from 'path'
import { v2 as cloudinary } from 'cloudinary'
import { getPayload, Payload } from 'payload'
import config from '@/payload.config'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

let payload: Payload
const createdIDs: (number | string)[] = []

const cloudinaryAssetExists = async (publicId: string) => {
  try {
    await cloudinary.api.resource(publicId)
    return true
  } catch (error) {
    if ((error as { error?: { http_code?: number } }).error?.http_code === 404) return false
    throw error
  }
}

const uploadTestImage = () =>
  payload.create({
    collection: 'media',
    data: { alt: 'Imagem de teste' },
    filePath: path.resolve(process.cwd(), 'tests/fixtures/test-image.webp'),
  })

describe('media on Cloudinary', () => {
  beforeAll(async () => {
    payload = await getPayload({ config: await config })
    cloudinary.config({
      api_key: process.env.CLOUDINARY_API_KEY,
      api_secret: process.env.CLOUDINARY_API_SECRET,
      cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    })
  })

  afterAll(async () => {
    for (const id of createdIDs) {
      await payload.delete({ collection: 'media', id }).catch(() => undefined)
    }
  })

  it('uses the test folder', () => {
    expect(process.env.CLOUDINARY_FOLDER).toBe('test')
  })

  it('stores uploads in the Cloudinary test folder', async () => {
    const media = await uploadTestImage()
    createdIDs.push(media.id)

    expect(media.cloudinaryPublicId).toMatch(/^test\//)
    expect(media.url).toMatch(
      new RegExp(`^https://res\\.cloudinary\\.com/${process.env.CLOUDINARY_CLOUD_NAME}/image/upload/`),
    )
    expect(await cloudinaryAssetExists(media.cloudinaryPublicId!)).toBe(true)
    expect(fs.existsSync(path.resolve(process.cwd(), 'public/media', media.filename!))).toBe(false)
  })

  it('removes the file from Cloudinary when the media is deleted', async () => {
    const media = await uploadTestImage()
    createdIDs.push(media.id)
    expect(await cloudinaryAssetExists(media.cloudinaryPublicId!)).toBe(true)

    await payload.delete({ collection: 'media', id: media.id })

    expect(await cloudinaryAssetExists(media.cloudinaryPublicId!)).toBe(false)
  })
})
