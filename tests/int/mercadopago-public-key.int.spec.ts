import { afterEach, describe, expect, test, vi } from 'vitest'

import Pagamento from '@/app/(app)/checkout/pagamento/page'
import { mercadoPagoPublicKey } from '@/lib/mercadoPagoPublicKey'

/**
 * A chave pública do Mercado Pago (o SDK do cartão no navegador), lida na subida como as
 * do Turnstile: em produção, sem ela o app nem sobe (o erro traz o nome, nunca o valor);
 * fora de produção, vazia, o Cartão mostra a falha de carga e o Pix segue.
 */
const NAME = 'NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY'
const KEY = 'TEST-chave-publica-da-loja'

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('mercadoPagoPublicKey', () => {
  test('em produção, ausente, vazia ou com espaço: para com o nome, nunca o valor', () => {
    for (const value of [undefined, '', ' chave-com-espaco ']) {
      const run = () => mercadoPagoPublicKey({ NODE_ENV: 'production', [NAME]: value })
      expect(run).toThrow(NAME)
      if (value) expect(run).not.toThrow(value.trim())
    }
  })

  test('em produção, presente → é a usada', () => {
    expect(mercadoPagoPublicKey({ NODE_ENV: 'production', [NAME]: KEY })).toBe(KEY)
  })

  test('fora de produção, ausente ou vazia → vazia (o Cartão mostra a falha); presente → é a usada', () => {
    expect(mercadoPagoPublicKey({ NODE_ENV: 'development' })).toBe('')
    expect(mercadoPagoPublicKey({ NODE_ENV: 'test', [NAME]: '' })).toBe('')
    expect(mercadoPagoPublicKey({ NODE_ENV: 'development', [NAME]: KEY })).toBe(KEY)
  })
})

describe('subida do app', () => {
  afterEach(() => {
    vi.resetModules()
  })

  /** Produção com as chaves do Turnstile no lugar: só a do Mercado Pago muda. */
  function production(key: string) {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', '0x4AAAAAAAChaveDaLoja')
    vi.stubEnv('TURNSTILE_SECRET_KEY', '0x4AAAAAAASegredoDaLoja')
    vi.stubEnv('TRUSTED_IP_HEADER', 'cf-connecting-ip')
    vi.stubEnv(NAME, key)
    vi.resetModules()
  }

  test('em produção sem a chave, carregar os plugins do Payload para com o nome da variável', async () => {
    production('')
    await expect(import('@/plugins')).rejects.toThrow(NAME)
  })

  test('em produção com a chave, os plugins carregam', async () => {
    production(KEY)
    await expect(import('@/plugins')).resolves.toBeDefined()
  })

  test('em produção sem TRUSTED_IP_HEADER, carregar os plugins para com o nome da variável', async () => {
    production(KEY)
    vi.stubEnv('TRUSTED_IP_HEADER', '')
    await expect(import('@/plugins')).rejects.toThrow('TRUSTED_IP_HEADER')
  })
})

describe('a página do Pagamento', () => {
  test('passa ao navegador a chave pública conferida', () => {
    vi.stubEnv(NAME, KEY)
    expect(Pagamento().props.mercadoPagoPublicKey).toBe(KEY)
  })

  test('em produção sem a chave, não desenha (para com o nome)', () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv(NAME, '')
    expect(() => Pagamento()).toThrow(NAME)
  })
})
