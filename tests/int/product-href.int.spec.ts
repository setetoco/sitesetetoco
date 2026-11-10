import path from 'node:path'
import { readFileSync } from 'node:fs'
import type { PayloadRequest } from 'payload'
import { describe, expect, test } from 'vitest'

import { redirects } from '../../redirects'
import { generateURL } from '@/plugins'
import { PRODUCT_PATH, productHref } from '@/lib/product/href'
import { generatePreviewPath } from '@/utilities/generatePreviewPath'
import { getServerSideURL } from '@/utilities/getURL'
import { filesUnder } from '../helpers/guarded'

/**
 * Etapa 8, tarefa 1: a página do produto mora em `/produto/<slug>`, todo link
 * passa por `productHref` e o endereço antigo `/products/<slug>` vai com 308.
 */

describe('productHref', () => {
  test('monta /produto/<slug>', () => {
    expect(PRODUCT_PATH).toBe('/produto')
    expect(productHref('vela-7-dias')).toBe('/produto/vela-7-dias')
  })

  test('com variação, acrescenta ?variacao=<valor>', () => {
    expect(productHref('vela', 'verde')).toBe('/produto/vela?variacao=verde')
  })

  test('codifica o slug', () => {
    expect(productHref('vela branca')).toBe('/produto/vela%20branca')
  })
})

describe('redirecionamento do endereço antigo', () => {
  test('/products/:slug vai para /produto/:slug com 308 (permanent)', async () => {
    const list = await redirects!()
    expect(list).toContainEqual({
      source: '/products/:slug',
      destination: '/produto/:slug',
      permanent: true,
    })
  })
})

describe('pré-visualização do painel', () => {
  const req = {} as PayloadRequest

  test('produto abre em /produto/<slug>', () => {
    expect(generatePreviewPath({ collection: 'products', slug: 'vela', req })).toContain(
      'path=%2Fproduto%2Fvela',
    )
  })

  test('página continua em /<slug>', () => {
    expect(generatePreviewPath({ collection: 'pages', slug: 'sobre', req })).toContain(
      'path=%2Fsobre&',
    )
  })
})

describe('URL do SEO', () => {
  const url = getServerSideURL()

  test('produto usa /produto/<slug>', () => {
    const collectionConfig = { slug: 'products' } as Parameters<
      typeof generateURL
    >[0]['collectionConfig']
    expect(generateURL({ collectionConfig, doc: { slug: 'vela' } } as never)).toBe(
      `${url}/produto/vela`,
    )
  })

  test('página continua em /<slug>', () => {
    const collectionConfig = { slug: 'pages' } as Parameters<
      typeof generateURL
    >[0]['collectionConfig']
    expect(generateURL({ collectionConfig, doc: { slug: 'sobre' } } as never)).toBe(`${url}/sobre`)
  })
})

describe('guarda: links de produto só via productHref', () => {
  test('nenhum arquivo de src/ monta /products/ à mão', () => {
    const allowed = new Set([path.join('src', 'lib', 'product', 'href.ts')])
    const offenders = filesUnder('src')
      .filter((file) => /\.(ts|tsx)$/.test(file) && !allowed.has(file))
      .filter((file) => {
        const text = readFileSync(file, 'utf8')
        return text.includes('`/products/') || text.includes("'/products/")
      })
    expect(offenders).toEqual([])
  })
})
