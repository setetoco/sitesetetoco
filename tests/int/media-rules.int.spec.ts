// @vitest-environment node
// A detecção de tipo do arquivo (file-type) não roda no jsdom; upload é coisa do servidor.
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { revalidateTag } from 'next/cache'
import {
  type CollectionAfterChangeHook,
  type CollectionAfterDeleteHook,
  getPayload,
  type Payload,
} from 'payload'
import sharp from 'sharp'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

import { Media } from '@/collections/Media'
import { cloudinaryEnv } from '@/lib/cloudinaryEnv'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'

/**
 * Regras de mídia (etapa 3), sem rede: tudo aqui é recusado ANTES do envio ao
 * Cloudinary, ou é checagem de configuração. O envio que dá certo fica em
 * tests/net/media-cloudinary.net.spec.ts.
 */
let payload: Payload
const startedAt = new Date()
const ts = startedAt.getTime()
const fixture = (name: string) => path.resolve(process.cwd(), 'tests/fixtures', name)

async function failure(promise: Promise<unknown>): Promise<string> {
  try {
    await promise
  } catch (error) {
    const err = error as { message?: string; data?: { errors?: { message: string }[] } }
    return [err.message, ...(err.data?.errors ?? []).map((e) => e.message)].join(' | ')
  }
  return 'não falhou'
}

const upload = (file: { name: string; data: Buffer; mimetype: string }, alt = 'Foto de teste') =>
  payload.create({
    collection: 'media',
    data: { alt },
    file: { ...file, size: file.data.byteLength },
  })

const pngPhoto = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: { r: 240, g: 234, b: 223 } } })
    .png()
    .toBuffer()

beforeAll(async () => {
  payload = await getPayload({ config })
})

afterAll(() => deleteDocsCreatedSince(startedAt))

describe('variáveis do Cloudinary', () => {
  const ok = {
    CLOUDINARY_CLOUD_NAME: 'nuvem',
    CLOUDINARY_API_KEY: '1',
    CLOUDINARY_API_SECRET: 's',
    CLOUDINARY_FOLDER: 'prod',
  }

  test('completas e pasta conhecida: passa', () => {
    expect(cloudinaryEnv(ok)).toEqual({
      cloudName: 'nuvem',
      apiKey: '1',
      apiSecret: 's',
      folder: 'prod',
    })
  })

  test.each([
    ['sem CLOUDINARY_CLOUD_NAME', { ...ok, CLOUDINARY_CLOUD_NAME: '' }],
    ['sem CLOUDINARY_API_SECRET', { ...ok, CLOUDINARY_API_SECRET: undefined }],
    ['pasta vazia (escreveria na raiz da nuvem)', { ...ok, CLOUDINARY_FOLDER: '' }],
    ['pasta com espaço', { ...ok, CLOUDINARY_FOLDER: 'prod ' }],
    ['pasta desconhecida', { ...ok, CLOUDINARY_FOLDER: 'producao' }],
  ])('%s: para na subida', (_, env) => {
    expect(() => cloudinaryEnv(env)).toThrow(/CLOUDINARY_/)
  })
})

describe('upload: só foto de produto', () => {
  test('arquivo que não é imagem é recusado', async () => {
    // Texto puro não tem assinatura de tipo: o Payload recusa na detecção (mensagem do próprio Payload).
    const message = await failure(
      upload({ name: `nota-${ts}.txt`, data: Buffer.from('não é foto'), mimetype: 'text/plain' }),
    )
    expect(message).toMatch(/not allowed|Invalid MIME type|type detection/)
  })

  test('PDF é recusado (não é foto de produto)', async () => {
    const message = await failure(
      upload({
        name: `catalogo-${ts}.pdf`,
        data: Buffer.from('%PDF-1.4\n'),
        mimetype: 'application/pdf',
      }),
    )
    expect(message).toMatch(/Invalid MIME type|not allowed/)
  })

  test('foto menor que 1200 × 900 é recusada (docs/guia-fotos.md)', async () => {
    const message = await failure(
      upload({
        name: `pequena-${ts}.webp`,
        data: readFileSync(fixture('test-image.webp')),
        mimetype: 'image/webp',
      }),
    )
    expect(message).toMatch(/1200/)
  })

  test('mesmo nome com outra extensão é recusado: no Cloudinary seria o mesmo arquivo', async () => {
    await fakeMedia(payload, 'Vela', `vela-${ts}.jpg`)
    const message = await failure(
      upload({ name: `vela-${ts}.png`, data: await pngPhoto(1200, 900), mimetype: 'image/png' }),
    )
    expect(message).toMatch(/mesmo nome/)
  })

  test('trocar o arquivo de uma foto por outro com o mesmo nome e outra extensão também é recusado', async () => {
    const id = await fakeMedia(payload, 'Guia', `guia-${ts}.jpg`)
    const data = await pngPhoto(1200, 900)
    const message = await failure(
      payload.update({
        collection: 'media',
        id,
        data: {},
        file: { name: `guia-${ts}.png`, data, mimetype: 'image/png', size: data.byteLength },
      }),
    )
    expect(message).toMatch(/mesmo nome/)
  })
})

describe('apagar mídia em uso', () => {
  test('foto na galeria de um produto não pode ser apagada', async () => {
    const photo = await fakeMedia(payload)
    const product = await payload.create({
      collection: 'products',
      data: {
        title: 'Vela com foto',
        slug: `vela-com-foto-${ts}`,
        _status: 'published',
        ...shippingData(),
        inventory: 1,
        priceInBRLEnabled: true,
        priceInBRL: 1000,
        gallery: [{ image: photo }],
      },
    })
    const message = await failure(payload.delete({ collection: 'media', id: photo }))
    expect(message).toMatch(/em uso/)
    expect(message).toContain(product.title)
    expect((await payload.findByID({ collection: 'media', id: photo })).id).toBe(photo)
  })
})

/**
 * A página de produto e o catálogo (tag `catalog`) e a vitrine da home (tag
 * `home-showcase`) guardam o texto alternativo e o arquivo da foto: trocar ou
 * apagar a foto limpa as duas. `revalidateTag` é o `vi.fn()` do `vitest.setup.ts`.
 */
describe('mudar ou apagar uma foto revalida a loja', () => {
  const STORE_TAGS = [
    ['catalog', { expire: 0 }],
    ['home-showcase', { expire: 0 }],
  ]
  const calls = () => vi.mocked(revalidateTag).mock.calls
  const byTag = (a: unknown[], b: unknown[]) => String(a[0]).localeCompare(String(b[0]))

  /** Apagar pelo `payload.delete` iria ao Cloudinary (sem rede aqui): o hook da coleção, direto. */
  const runAfterDelete = (context: Record<string, unknown>) => {
    const hooks = Media.hooks?.afterDelete ?? []
    expect(hooks).toHaveLength(1)
    return hooks[0]!({
      doc: { id: 1 },
      id: 1,
      req: { context },
    } as unknown as Parameters<CollectionAfterDeleteHook>[0])
  }

  const runAfterChange = (operation: 'create' | 'update') => {
    const hooks = Media.hooks?.afterChange ?? []
    expect(hooks).toHaveLength(1)
    return hooks[0]!({
      doc: { id: 1 },
      operation,
      req: { context: {} },
    } as unknown as Parameters<CollectionAfterChangeHook>[0])
  }

  afterEach(() => vi.mocked(revalidateTag).mockClear())

  test('trocar o texto alternativo limpa as tags catalog e home-showcase', async () => {
    const id = await fakeMedia(payload)
    vi.mocked(revalidateTag).mockClear()
    await payload.update({ collection: 'media', id, data: { alt: 'Vela branca de 7 dias' } })
    expect(calls().toSorted(byTag)).toEqual(STORE_TAGS)
  })

  test('trocar com context.disableRevalidate não limpa nada', async () => {
    const id = await fakeMedia(payload)
    vi.mocked(revalidateTag).mockClear()
    await payload.update({
      collection: 'media',
      id,
      data: { alt: 'Vela branca de 7 dias' },
      context: { disableRevalidate: true },
    })
    expect(calls()).toEqual([])
  })

  test('foto nova não limpa nada: ainda não está em nenhum produto', async () => {
    await runAfterChange('create')
    expect(calls()).toEqual([])
    await runAfterChange('update')
    expect(calls().toSorted(byTag)).toEqual(STORE_TAGS)
  })

  test('apagar limpa as tags catalog e home-showcase', async () => {
    await runAfterDelete({})
    expect(calls().toSorted(byTag)).toEqual(STORE_TAGS)
  })

  test('apagar com context.disableRevalidate não limpa nada', async () => {
    await runAfterDelete({ disableRevalidate: true })
    expect(calls()).toEqual([])
  })
})
