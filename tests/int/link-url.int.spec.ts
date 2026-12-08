import type { Field, GroupField, RowField, TextField } from 'payload'
import { getPayload, ValidationError } from 'payload'
import { afterAll, describe, expect, test } from 'vitest'

import { link, LINK_URL_MESSAGE, validateLinkUrl } from '@/fields/link'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'

/**
 * O endereço de um link do painel vira `href` na loja: só https, http, e-mail, telefone,
 * caminho da loja (`/…`) ou âncora (`#…`). `javascript:` e companhia rodariam código no
 * navegador do cliente.
 */
const args = (required: boolean) =>
  ({
    required,
    req: { t: (key: string) => key, payload: { config: {} } },
  }) as unknown as Parameters<typeof validateLinkUrl>[1]

describe('validateLinkUrl', () => {
  test.each([
    '/shop?categoria=guias',
    '/',
    '#topo',
    'https://wa.me/5511999999999',
    'http://exemplo.com.br',
    'mailto:contato@exemplo.com.br',
    'tel:+5511999999999',
  ])('aceita %s', (url) => {
    expect(validateLinkUrl(url, args(true))).toBe(true)
  })

  test.each([
    'javascript:alert(1)',
    ' JavaScript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:x',
    '//outro-site.com',
    '/\\outro-site.com',
    '/\t/outro-site.com',
    '/\\/outro-site.com',
    'www.exemplo.com',
    'exemplo',
  ])('recusa %s', (url) => {
    expect(validateLinkUrl(url, args(true))).toBe(LINK_URL_MESSAGE)
  })

  test('valor que não é texto (pela API): mensagem, sem erro 500', () => {
    expect(validateLinkUrl(['x'] as never, args(true))).not.toBe(true)
    expect(() => validateLinkUrl(123 as never, args(true))).not.toThrow()
    expect(validateLinkUrl(123 as never, args(true))).not.toBe(true)
  })

  test('vazio: recusa se obrigatório, aceita se opcional', () => {
    expect(validateLinkUrl('', args(true))).not.toBe(true)
    expect(validateLinkUrl(undefined, args(false))).toBe(true)
  })
})

const flat = (fields: Field[]): Field[] =>
  fields.flatMap((f) => ('fields' in f && f.type === 'row' ? flat((f as RowField).fields) : [f]))

describe('link()', () => {
  const urlOf = (field: Field) =>
    flat((field as GroupField).fields).find((f) => 'name' in f && f.name === 'url') as TextField

  test('o campo de endereço valida a URL', () => {
    expect(urlOf(link()).validate).toBe(validateLinkUrl)
    expect(urlOf(link({ disableLabel: true })).validate).toBe(validateLinkUrl)
  })

  test('com rótulo, página, endereço e texto dividem a linha (50% cada)', () => {
    const widths = flat((link() as GroupField).fields)
      .filter((f) => 'name' in f && ['reference', 'url', 'label'].includes(f.name))
      .map((f) => (f.admin as { width?: string } | undefined)?.width)
    expect(widths).toEqual(['50%', '50%', '50%'])
  })
})

describe('link do texto rico (LinkFeature)', () => {
  const startedAt = new Date()
  afterAll(() => deleteDocsCreatedSince(startedAt))

  /** Texto rico com um parágrafo que só tem um link para `url`. */
  const richText = (url: string) => ({
    root: {
      type: 'root',
      version: 1,
      direction: null,
      format: '' as const,
      indent: 0,
      children: [
        {
          type: 'paragraph',
          version: 1,
          direction: null,
          format: '',
          indent: 0,
          children: [
            {
              type: 'link',
              version: 3,
              direction: null,
              format: '',
              indent: 0,
              fields: { linkType: 'custom', newTab: false, url },
              children: [
                {
                  type: 'text',
                  version: 1,
                  text: 'veja',
                  detail: 0,
                  format: 0,
                  mode: 'normal',
                  style: '',
                },
              ],
            },
          ],
        },
      ],
    },
  })

  // `forms` não tem rascunho: o Payload pula a validação de rascunho, e o produto passaria.
  const create = async (url: string) =>
    (await getPayload({ config })).create({
      collection: 'forms',
      data: {
        title: `Link ${Date.now()}`,
        confirmationType: 'message',
        confirmationMessage: richText(url),
      },
    })

  test('recusa javascript: num link do texto', async () => {
    await expect(create('javascript:alert(1)')).rejects.toBeInstanceOf(ValidationError)
  })

  test('aceita caminho da loja', async () => {
    await expect(create('/shop')).resolves.toMatchObject({ confirmationType: 'message' })
  })
})
