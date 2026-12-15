// @vitest-environment node
import { describe, expect, test } from 'vitest'

import { destinationFor } from '@/components/Account/destination'
import { redirectOf, withRedirect } from '@/components/Account/pageSetup'

/**
 * Passo 3.6.1: o `?redirect=` das páginas da conta. Só caminho da própria loja, e sem o `#`: um
 * link com o destino `/reset-password#token=…` de outra pessoa não leva a tela de nova senha
 * dela, já preenchida, a quem entra.
 */
const of = (redirect?: string | string[]) => redirectOf(Promise.resolve({ redirect }))

describe('redirectOf', () => {
  test.each([
    ['/checkout/entrega', '/checkout/entrega'],
    ['/busca?q=vela', '/busca?q=vela'],
    ['/reset-password#token=abc', '/reset-password'],
    ['/carrinho?x=1#topo', '/carrinho?x=1'],
    // Segmentos com ponto ficam como vieram: o navegador os resolve dentro da loja. Normalizados
    // aqui, virariam `//outro.site`, outro site.
    ['/.//outro.site', '/.//outro.site'],
    ['/a/..//outro.site', '/a/..//outro.site'],
    ['/%2e//outro.site', '/%2e//outro.site'],
    ['/./\\outro.site', '/./\\outro.site'],
  ])('caminho da loja %s → %s', async (redirect, expected) => {
    expect(await of(redirect)).toBe(expected)
  })

  test.each(['/.//outro.site', '/a/..//outro.site', '/%2e//outro.site', '/./\\outro.site'])(
    'o navegador resolve o destino %s dentro da loja',
    async (redirect) => {
      expect(new URL(await of(redirect), 'https://loja.test').origin).toBe('https://loja.test')
    },
  )

  test.each([
    undefined,
    '',
    'https://outro.site/',
    '//outro.site',
    '/\\outro.site',
    '/%2F%2Foutro.site',
    '/javascript:alert(1)',
    ['/a', '/b'],
  ])('fora da loja ou inválido (%o) → a conta', async (redirect) => {
    expect(await of(redirect)).toBe('/account')
  })

  // D-0052 (D4): o `/admin/logout` do Payload tira a conta ao abrir. Depois do login, a ida ao
  // destino sai da própria loja (`same-origin`) e o `src/proxy.ts` deixa passar: um link de fora
  // com `?redirect=/admin/logout` tiraria a cliente da conta logo depois de ela entrar. O painel
  // e a saída nunca são destino de quem entra pela loja (o admin vai ao painel por `destinationFor`).
  test.each([
    '/admin/logout',
    '/admin/logout-inactivity',
    '/admin',
    '/admin/collections/orders',
    '/./admin/logout',
    '/a/../admin/logout',
    '/%61dmin/logout',
    '/ADMIN/logout',
    '/logout',
    '/logout?x=1',
  ])('o painel ou a saída (%s) → a conta', async (redirect) => {
    expect(await of(redirect)).toBe('/account')
  })
})

test('withRedirect leva o destino, codificado; a conta é o padrão e não vai', () => {
  expect(withRedirect('/create-account', '/account')).toBe('/create-account')
  expect(withRedirect('/create-account', '/busca?q=vela')).toBe(
    '/create-account?redirect=%2Fbusca%3Fq%3Dvela',
  )
})

test('destinationFor: o admin sem destino pedido vai ao painel; o resto, ao destino', () => {
  expect(destinationFor({ roles: ['admin'] }, '/account')).toBe('/admin')
  expect(destinationFor({ roles: ['admin'] }, '/busca?q=vela')).toBe('/busca?q=vela')
  expect(destinationFor({ roles: ['customer'] }, '/account')).toBe('/account')
  expect(destinationFor({}, '/account')).toBe('/account')
})
