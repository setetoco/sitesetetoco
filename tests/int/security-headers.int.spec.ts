import { describe, expect, test } from 'vitest'

import nextConfig from '../../next.config'
import { securityHeaders } from '../../securityHeaders'

// Cabeçalhos de segurança em toda resposta da loja e do painel (camada testes e segurança, B1).
// A CSP fica para a camada do checkout: com nonce, o Next 16 renderiza toda página na hora.
const asRecord = (headers: { key: string; value: string }[]) =>
  Object.fromEntries(headers.map(({ key, value }) => [key, value]))

describe('securityHeaders', () => {
  test('sempre: tipo fixo, referência curta, sem moldura de outro site e sem câmera, microfone e localização', () => {
    for (const production of [false, true]) {
      const headers = asRecord(securityHeaders(production))
      expect(headers['X-Content-Type-Options']).toBe('nosniff')
      expect(headers['Referrer-Policy']).toBe('strict-origin-when-cross-origin')
      // SAMEORIGIN: a prévia ao vivo do painel abre a loja num iframe do mesmo endereço.
      expect(headers['X-Frame-Options']).toBe('SAMEORIGIN')
      expect(headers['Permissions-Policy']).toBe(
        'camera=(), microphone=(), geolocation=(), browsing-topics=()',
      )
    }
  })

  test('HSTS só no build de produção: no dev a loja roda em http', () => {
    expect(asRecord(securityHeaders(false))).not.toHaveProperty('Strict-Transport-Security')
    expect(asRecord(securityHeaders(true))['Strict-Transport-Security']).toBe('max-age=63072000')
  })
})

describe('next.config: os cabeçalhos valem em todo endereço', () => {
  test('a regra de `/:path*` leva os cabeçalhos, e nada diz que a loja é Next ou Payload', async () => {
    const rules = (await nextConfig.headers?.()) ?? []
    const all = rules.filter((rule) => rule.source === '/:path*').flatMap((rule) => rule.headers)
    expect(asRecord(all)).toMatchObject(asRecord(securityHeaders(false)))
    // Vitest roda com NODE_ENV=test: nada de HSTS fora da produção.
    expect(asRecord(all)).not.toHaveProperty('Strict-Transport-Security')
    // O withPayload acrescenta a regra dele em `/:path*`, com o X-Powered-By se a loja não o
    // desligar (`poweredByHeader`, que ele mesmo põe em false de qualquer jeito).
    expect(all.map(({ key }) => key.toLowerCase())).not.toContain('x-powered-by')
  })
})
