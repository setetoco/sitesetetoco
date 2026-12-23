// @vitest-environment node
// A detecção de tipo do arquivo (file-type) não roda no jsdom; upload é coisa do servidor.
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
    // Só a mensagem: o erro cru do Cloudinary leva a chave e o segredo (`request_options.auth`).
    const { http_code, message } =
      (error as { error?: { http_code?: number; message?: string } }).error ??
      (error as { http_code?: number; message?: string })
    if (http_code === 404) return false
    throw new Error(`Cloudinary: ${message ?? 'erro sem mensagem'}`)
  }
}

const uploadTestImage = () =>
  payload.create({
    collection: 'media',
    data: { alt: 'Imagem de teste' },
    filePath: path.resolve(process.cwd(), 'tests/fixtures/foto-1200x900.webp'),
  })

describe('mídia no Cloudinary', () => {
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

  it('usa a pasta de teste', () => {
    expect(process.env.CLOUDINARY_FOLDER).toBe('test')
  })

  it('guarda o envio na pasta de teste do Cloudinary, sem cópia local', async () => {
    const media = await uploadTestImage()
    createdIDs.push(media.id)

    expect(media.cloudinaryPublicId).toMatch(/^test\//)
    expect(media.url).toMatch(
      new RegExp(
        `^https://res\\.cloudinary\\.com/${process.env.CLOUDINARY_CLOUD_NAME}/image/upload/`,
      ),
    )
    expect(await cloudinaryAssetExists(media.cloudinaryPublicId!)).toBe(true)
    expect(fs.existsSync(path.resolve(process.cwd(), 'public/media', media.filename!))).toBe(false)
  })

  it('apagar a mídia apaga o arquivo no Cloudinary', async () => {
    const media = await uploadTestImage()
    createdIDs.push(media.id)
    expect(await cloudinaryAssetExists(media.cloudinaryPublicId!)).toBe(true)

    await payload.delete({ collection: 'media', id: media.id })

    expect(await cloudinaryAssetExists(media.cloudinaryPublicId!)).toBe(false)
  })
})
