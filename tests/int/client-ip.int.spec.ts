import { describe, expect, test } from 'vitest'

import { checkTrustedIpHeaderAtStartup, clientAddress, clientIp } from '@/lib/rateLimit/clientIp'

/**
 * O IP do limite de pedidos e do Turnstile: só de cabeçalho que o cliente não forja.
 */
const h = (init: Record<string, string>) => new Headers(init)

describe('clientIp', () => {
  test('sem TRUSTED_IP_HEADER: o último item do x-forwarded-for (o do proxy), não o 1º', () => {
    expect(clientIp(h({ 'x-forwarded-for': '6.6.6.6, 203.0.113.7' }), {})).toBe('203.0.113.7')
    expect(clientIp(h({ 'x-forwarded-for': ' 203.0.113.7 ' }), {})).toBe('203.0.113.7')
  })

  test('sem TRUSTED_IP_HEADER, o cf-connecting-ip forjado não conta', () => {
    expect(clientIp(h({ 'cf-connecting-ip': '6.6.6.6' }), {})).toBeNull()
  })

  test('com TRUSTED_IP_HEADER: só ele, o 1º item, sem diferença de maiúscula', () => {
    const env = { TRUSTED_IP_HEADER: ' CF-Connecting-IP ' }
    const headers = h({ 'cf-connecting-ip': '198.51.100.4', 'x-forwarded-for': '6.6.6.6' })
    expect(clientIp(headers, env)).toBe('198.51.100.4')
    expect(clientIp(h({ 'x-forwarded-for': '6.6.6.6' }), env)).toBeNull()
  })

  test('fora do formato de IP: null', () => {
    for (const value of ['', 'abc', '999.1.1.1', '1.2.3.4:80', 'unknown']) {
      expect(clientIp(h({ 'x-forwarded-for': value }), {})).toBeNull()
    }
    expect(clientIp(h({}), {})).toBeNull()
  })

  test('IPv6 vira o bloco /64, por extenso e em minúsculas', () => {
    const block = '2001:0db8:0000:0001::/64'
    for (const ip of ['2001:db8:0:1::5', '2001:DB8:0:1:ffff:ffff:ffff:ffff', '2001:db8:0:1:a::']) {
      expect(clientIp(h({ 'x-forwarded-for': ip }), {})).toBe(block)
    }
    expect(clientIp(h({ 'x-forwarded-for': '::1' }), {})).toBe('0000:0000:0000:0000::/64')
    expect(clientIp(h({ 'x-forwarded-for': '2001:db8::' }), {})).toBe('2001:0db8:0000:0000::/64')
  })

  test('IPv4 escrito como IPv6 (::ffff:1.2.3.4, o socket do `next start`) volta a ser IPv4', () => {
    // Senão todo cliente IPv4 cairia no mesmo bloco /64 e dividiria um contador só.
    expect(clientIp(h({ 'x-forwarded-for': '::ffff:1.2.3.4' }), {})).toBe('1.2.3.4')
    expect(clientIp(h({ 'x-forwarded-for': '::FFFF:5.6.7.8' }), {})).toBe('5.6.7.8')
    expect(clientAddress(h({ 'x-forwarded-for': '::ffff:1.2.3.4' }), {})).toBe('1.2.3.4')
  })

  test('clientAddress: o IP inteiro (o Turnstile o quer assim), pela mesma regra do cabeçalho', () => {
    expect(clientAddress(h({ 'x-forwarded-for': '6.6.6.6, 2001:db8:0:1::5' }), {})).toBe(
      '2001:db8:0:1::5',
    )
    expect(clientAddress(h({ 'cf-connecting-ip': '6.6.6.6' }), {})).toBeNull()
    expect(
      clientAddress(h({ 'cf-connecting-ip': '198.51.100.4' }), {
        TRUSTED_IP_HEADER: 'cf-connecting-ip',
      }),
    ).toBe('198.51.100.4')
    expect(clientAddress(h({ 'x-forwarded-for': 'nao-e-ip' }), {})).toBeNull()
  })
})

describe('checkTrustedIpHeaderAtStartup', () => {
  // Sem proxy que reescreva o x-forwarded-for, o último item é o que o cliente mandou: o Next só
  // põe o IP do socket quando o cabeçalho falta. Em produção, a variável é obrigatória.
  test('produção sem TRUSTED_IP_HEADER: o app nem sobe', () => {
    for (const value of [undefined, '', '   ']) {
      expect(() =>
        checkTrustedIpHeaderAtStartup({ NODE_ENV: 'production', TRUSTED_IP_HEADER: value }),
      ).toThrow(/TRUSTED_IP_HEADER/)
    }
  })

  test('nome que não é de cabeçalho: o app nem sobe', () => {
    expect(() =>
      checkTrustedIpHeaderAtStartup({ NODE_ENV: 'production', TRUSTED_IP_HEADER: 'cf ip: x' }),
    ).toThrow(/TRUSTED_IP_HEADER/)
  })

  test('produção com o cabeçalho, o build e fora de produção: segue', () => {
    expect(() =>
      checkTrustedIpHeaderAtStartup({
        NODE_ENV: 'production',
        TRUSTED_IP_HEADER: 'CF-Connecting-IP',
      }),
    ).not.toThrow()
    expect(() =>
      checkTrustedIpHeaderAtStartup({
        NODE_ENV: 'production',
        NEXT_PHASE: 'phase-production-build',
      }),
    ).not.toThrow()
    expect(() => checkTrustedIpHeaderAtStartup({ NODE_ENV: 'development' })).not.toThrow()
    expect(() => checkTrustedIpHeaderAtStartup({ NODE_ENV: 'test' })).not.toThrow()
  })
})
