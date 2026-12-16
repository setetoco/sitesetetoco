import { hasLocalMatch } from 'next/dist/shared/lib/match-local-pattern'
import { hasRemoteMatch } from 'next/dist/shared/lib/match-remote-pattern'
import { describe, expect, test } from 'vitest'

import { imagesConfig } from '../../imagesConfig'
import nextConfig from '../../next.config'

/**
 * P-1718: o otimizador de imagem (`/_next/image`) só busca o que a loja usa, com as mesmas
 * funções que o Next usa para conferir a lista (`hasLocalMatch`, `hasRemoteMatch`).
 */
const cloud = 'nuvem-da-loja'
const prod = imagesConfig({ NODE_ENV: 'production', CLOUDINARY_CLOUD_NAME: cloud })
const dev = imagesConfig({ NODE_ENV: 'development', CLOUDINARY_CLOUD_NAME: cloud })

const local = (images: typeof prod, path: string) => hasLocalMatch(images.localPatterns, path)
const remote = (images: typeof prod, raw: string) =>
  hasRemoteMatch([], images.remotePatterns ?? [], new URL(raw))

describe('caminhos da própria loja', () => {
  test('fora de produção, as demos de falha passam, sem parâmetro', () => {
    expect(local(dev, '/api/media/file/vela.webp')).toBe(true)
    expect(local(dev, '/api/media/file/vela.webp?v=2')).toBe(false)
  })

  test('em produção nenhum caminho local passa, e a lista existe (sem ela, tudo passaria)', () => {
    expect(prod.localPatterns).toEqual([])
    expect(local(prod, '/api/media/file/vela.webp')).toBe(false)
  })

  test('nenhuma outra rota da loja vira imagem', () => {
    for (const path of [
      '/api/users/me',
      '/api/media',
      '/api/products?limit=0',
      '/admin',
      '/checkout',
      '/api/media/file/../../users/me',
      '/_next/image?url=/api/media/file/a.webp',
      '/',
    ]) {
      expect(local(prod, path)).toBe(false)
      expect(local(dev, path)).toBe(false)
    }
  })

  test('a foto da vitrine de componentes só fora de produção (lá a página é 404)', () => {
    expect(local(dev, '/design-system/foto-exemplo.webp')).toBe(true)
    expect(local(prod, '/design-system/foto-exemplo.webp')).toBe(false)
  })
})

describe('endereços de fora', () => {
  test('o Cloudinary da loja, só as fotos enviadas', () => {
    expect(remote(prod, `https://res.cloudinary.com/${cloud}/image/upload/v1/prod/vela.jpg`)).toBe(
      true,
    )
  })

  test('nunca a busca de imagem de fora do Cloudinary, outra nuvem, http, porta ou parâmetro', () => {
    for (const raw of [
      `https://res.cloudinary.com/${cloud}/image/fetch/https://exemplo.com/a.jpg`,
      `https://res.cloudinary.com/${cloud}/image/upload/v1/a.jpg?x=1`,
      `https://res.cloudinary.com/outra-nuvem/image/upload/v1/a.jpg`,
      `http://res.cloudinary.com/${cloud}/image/upload/v1/a.jpg`,
      `https://res.cloudinary.com:8443/${cloud}/image/upload/v1/a.jpg`,
      `https://${cloud}.res.cloudinary.com/image/upload/a.jpg`,
    ]) {
      expect(remote(prod, raw)).toBe(false)
    }
  })

  test('o próprio domínio por URL completa não passa (era um caminho para qualquer rota)', () => {
    for (const raw of [
      'https://www.setetoco.com.br/api/users/me',
      'http://localhost:3000/api/media/file/a.webp',
    ]) {
      expect(remote(prod, raw)).toBe(false)
    }
  })

  test('sem nuvem configurada, nada do Cloudinary passa', () => {
    const none = imagesConfig({ NODE_ENV: 'production' })
    expect(none.remotePatterns).toEqual([])
    expect(
      imagesConfig({ NODE_ENV: 'production', CLOUDINARY_CLOUD_NAME: ' ' }).remotePatterns,
    ).toEqual([])
    expect(remote(none, 'https://res.cloudinary.com/sem-nuvem/image/upload/a.jpg')).toBe(false)
    expect(remote(none, 'https://res.cloudinary.com//image/upload/a.jpg')).toBe(false)
    expect(remote(none, 'https://res.cloudinary.com/x/image/upload/a.jpg')).toBe(false)
  })
})

describe('tetos', () => {
  test('sem redirecionamento, foto de até 10 MB, cache em disco com teto, 2 qualidades', () => {
    expect(prod).toMatchObject({
      maximumRedirects: 0,
      maximumResponseBody: 10 * 1_048_576,
      maximumDiskCacheSize: 500_000_000,
      qualities: [90, 100],
    })
    // Os tamanhos seguem os do Next: o srcset das fotos do Cloudinary depende deles.
    expect(prod.deviceSizes).toBeUndefined()
    expect(prod.imageSizes).toBeUndefined()
  })

  test('o next.config usa esta configuração', () => {
    expect(nextConfig.images).toEqual(imagesConfig(process.env))
  })
})
