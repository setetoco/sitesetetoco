import { cleanup, render, screen } from '@testing-library/react'
import { v2 as cloudinary } from 'cloudinary'
import sharp, { type Sharp } from 'sharp'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { StoreImage } from '@/components/store/StoreImage'

/**
 * Prova no Cloudinary de verdade (pasta de teste) que a foto de produto não
 * quadrada chega 1:1, completada com a cor da borda dela (c_pad + b_auto),
 * sem cortar o produto. Sobe uma foto 2:1 de fundo liso e apaga no fim.
 */
const BORDER = { r: 240, g: 234, b: 223 } // fundo liso da foto (creme)
const PRODUCT = { r: 74, g: 53, b: 39 } // "produto" no centro (marrom)

let publicId = ''

async function pixel(img: Sharp, x: number, y: number) {
  const { data } = await img
    .clone()
    .extract({ left: x, top: y, width: 1, height: 1 })
    .raw()
    .toBuffer({ resolveWithObject: true })
  return { r: data[0]!, g: data[1]!, b: data[2]! }
}

const near = (a: { r: number; g: number; b: number }, b: typeof a) =>
  Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b))

describe('StoreImage no Cloudinary (rede)', () => {
  beforeAll(async () => {
    cloudinary.config({
      api_key: process.env.CLOUDINARY_API_KEY,
      api_secret: process.env.CLOUDINARY_API_SECRET,
      cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    })
    process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME = process.env.CLOUDINARY_CLOUD_NAME
    // 800 × 400: fundo liso com um bloco central (o produto)
    const photo = await sharp({
      create: { width: 800, height: 400, channels: 3, background: BORDER },
    })
      .composite([
        {
          input: await sharp({
            create: { width: 200, height: 300, channels: 3, background: PRODUCT },
          })
            .png()
            .toBuffer(),
          left: 300,
          top: 50,
        },
      ])
      .png()
      .toBuffer()
    const uploaded = await new Promise<{ public_id: string }>((resolve, reject) =>
      cloudinary.uploader
        .upload_stream({ folder: process.env.CLOUDINARY_FOLDER }, (error, result) =>
          error || !result ? reject(error) : resolve(result),
        )
        .end(photo),
    )
    publicId = uploaded.public_id
  }, 60_000)

  afterAll(async () => {
    cleanup()
    if (publicId) await cloudinary.uploader.destroy(publicId, { invalidate: true })
  })

  test('foto 2:1 chega quadrada, completada com a cor da borda, sem cortar o produto', async () => {
    expect(process.env.CLOUDINARY_FOLDER).toBe('test')
    render(<StoreImage usage="productCard" image={{ publicId, alt: 'Teste' }} fallbackLabel="x" />)
    const src = screen.getByRole('img').getAttribute('src')!
    const response = await fetch(src)
    expect(response.status, src).toBe(200)
    const img = sharp(Buffer.from(await response.arrayBuffer()))
    const { width = 0, height = 0 } = await img.metadata()
    expect(width).toBe(height)
    // cantos: a faixa completada tem a cor da borda da foto (nada de faixa branca)
    for (const [x, y] of [
      [2, 2],
      [width - 3, 2],
      [2, height - 3],
      [width - 3, height - 3],
    ] as const) {
      expect(near(await pixel(img, x, y), BORDER), `canto ${x},${y}`).toBeLessThanOrEqual(6)
    }
    // centro: o produto continua lá (nada cortado)
    const center = await pixel(img, Math.round(width / 2), Math.round(height / 2))
    expect(near(center, PRODUCT)).toBeLessThanOrEqual(6)
  }, 60_000)
})
