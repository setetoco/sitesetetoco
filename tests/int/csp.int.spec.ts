// @vitest-environment node
import { describe, expect, test } from 'vitest'

import { CSP_HEADER, contentSecurityPolicy, isStrictPath } from '@/lib/csp'

/**
 * Passo 4.7 (P-1704, decisão do dono, 15/12/2026): CSP rígida (nonce) no checkout e na conta,
 * básica na vitrine; primeiro só relatando (Report-Only), depois bloqueando.
 */
const directives = (policy: string) =>
  Object.fromEntries(
    policy
      .split(';')
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const [name, ...values] = part.split(/\s+/)
        return [name!, values]
      }),
  )

describe('isStrictPath: o checkout e a conta', () => {
  test.each([
    '/checkout',
    '/checkout/entrega',
    '/checkout/pagamento',
    '/checkout/confirmacao/ref',
    '/account',
    '/account/addresses',
    '/orders',
    '/orders/12',
    '/login',
    '/create-account',
    '/forgot-password',
    '/reset-password',
    '/logout',
    '/conta/codigo',
  ])('%s → rígida', (path) => {
    expect(isStrictPath(path)).toBe(true)
  })

  test.each([
    '/',
    '/produto/vela',
    '/carrinho',
    '/shop',
    '/busca',
    '/checkouts',
    '/accounting',
    '/login-x',
  ])('%s → básica', (path) => {
    expect(isStrictPath(path)).toBe(false)
  })
})

describe('a política rígida (com nonce)', () => {
  const strict = directives(contentSecurityPolicy({ nonce: 'abc123', dev: false }))

  test('scripts só com o nonce e os que eles carregam (`strict-dynamic`): nada de inline nem eval', () => {
    expect(strict['script-src']).toContain("'nonce-abc123'")
    expect(strict['script-src']).toContain("'strict-dynamic'")
    expect(strict['script-src']).not.toContain("'unsafe-inline'")
    expect(strict['script-src']).not.toContain("'unsafe-eval'")
  })

  test('sem plugin, sem <base> trocado, formulários só para a loja, moldura só da própria loja', () => {
    expect(strict['object-src']).toEqual(["'none'"])
    expect(strict['base-uri']).toEqual(["'none'"])
    expect(strict['form-action']).toEqual(["'self'"])
    // A prévia ao vivo do painel abre a loja num iframe do mesmo endereço.
    expect(strict['frame-ancestors']).toEqual(["'self'"])
    expect(strict['default-src']).toEqual(["'self'"])
  })

  test('molduras: o Mercado Pago (cartão e desafio do 3DS) e o anti-robô da Cloudflare', () => {
    expect(strict['frame-src']).toEqual(
      expect.arrayContaining([
        'https://*.mercadopago.com',
        'https://*.mercadopago.com.br',
        'https://*.mercadopago.com.ar',
        'https://challenges.cloudflare.com',
      ]),
    )
    expect(strict['connect-src']).toEqual(
      expect.arrayContaining(["'self'", 'https://*.mercadopago.com']),
    )
  })

  test('imagens: a identificação do aparelho do formulário do cartão vem do mercadolivre.com (medido no PC)', () => {
    expect(strict['img-src']).toContain('https://*.mercadolivre.com')
  })

  test('no dev, o eval que o React usa para os erros (guia do Next)', () => {
    const dev = directives(contentSecurityPolicy({ nonce: 'abc123', dev: true }))
    expect(dev['script-src']).toContain("'unsafe-eval'")
  })
})

describe('a política básica (vitrine, sem nonce)', () => {
  const basic = directives(contentSecurityPolicy({ dev: false }))

  test('sem nonce: o inline segue, e o resto fechado como na rígida', () => {
    expect(basic['script-src']).toEqual(["'self'", "'unsafe-inline'"])
    expect(basic['object-src']).toEqual(["'none'"])
    expect(basic['base-uri']).toEqual(["'self'"])
    expect(basic['form-action']).toEqual(["'self'"])
    expect(basic['frame-ancestors']).toEqual(["'self'"])
    expect(basic['img-src']).toContain('https://res.cloudinary.com')
  })
})

test('por enquanto só relata (Report-Only): bloquear é o passo seguinte, depois do teste no PC', () => {
  expect(CSP_HEADER).toBe('Content-Security-Policy-Report-Only')
})

/**
 * As páginas da política rígida que seriam estáticas renderizam a cada pedido: o nonce só entra
 * numa página feita agora. As outras já são (a conta lê o login; entrar e cadastrar, o endereço).
 * O nonce nos scripts do build é conferido no PC (tests/perf/security-headers.prod.spec.ts).
 */
test.each([
  ['checkout (layout)', () => import('@/app/(app)/checkout/layout')],
  ['esqueci a senha', () => import('@/app/(app)/forgot-password/page')],
  ['nova senha', () => import('@/app/(app)/reset-password/page')],
  ['sair', () => import('@/app/(app)/logout/page')],
])('%s: renderiza a cada pedido', async (_, load) => {
  expect((await load()).dynamic).toBe('force-dynamic')
})
