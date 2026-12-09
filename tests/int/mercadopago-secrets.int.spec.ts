import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, test } from 'vitest'

import { filesUnder } from '../helpers/guarded'
import { clientComponents, importSpecs, reachable } from '../helpers/imports'

/**
 * Segredos do Mercado Pago só no servidor (CLAUDE.md, Regras de ouro; docs/03-arquitetura/seguranca.md):
 * nunca em componente de navegador, nunca com prefixo público, nunca em log, nunca no código.
 */
const code = ['src', 'scripts', 'tests']
  .flatMap(filesUnder)
  .filter((f) => /\.[cm]?[jt]sx?$/.test(f) && !f.endsWith('mercadopago-secrets.int.spec.ts'))
const read = (f: string) => readFileSync(f, 'utf8')

// Credencial do MP no formato real: APP_USR-/TEST- seguido de dígitos e hífens longos.
const CREDENTIAL = /\b(?:APP_USR|TEST)-\d{6,}[-\d a-f]{10,}/i

// Módulos do pagamento que só rodam no servidor: tudo em src/payments/mercadopago
// menos o adaptador do navegador (sem segredo, só flags do plugin).
const SERVER_ONLY = filesUnder('src/payments/mercadopago').filter(
  (f) => !f.endsWith('adapterClient.ts'),
)

describe('segredos do Mercado Pago', () => {
  test('nenhum componente de navegador alcança, nem por import indireto, um módulo de pagamento do servidor', () => {
    const offenders = clientComponents(code).flatMap((f) =>
      [...reachable(f)].filter((r) => SERVER_ONLY.includes(r)).map((r) => `${f} → ${r}`),
    )
    expect(offenders).toEqual([])
  })

  test('o parser vê import estático, de efeito, re-export e import() dinâmico', () => {
    const source = [
      "import { a } from '@/x/a'",
      "import './efeito'",
      "export { b } from '../b'",
      "const lazy = () => import('@/payments/mercadopago/adapter')",
      "const pkg = await import('react')",
    ].join('\n')
    expect(importSpecs(source)).toEqual([
      '@/x/a',
      './efeito',
      '../b',
      '@/payments/mercadopago/adapter',
      'react',
    ])
  })

  test('o guarda segue a cadeia de imports até o módulo do servidor', () => {
    expect(SERVER_ONLY).toContain(path.join('src/payments/mercadopago/client.ts'))
    expect([...reachable('src/payments/mercadopago/adapter.ts')]).toContain(
      path.join('src/payments/mercadopago/client.ts'),
    )
    expect([...reachable('src/providers/index.tsx')]).toContain(
      path.join('src/payments/mercadopago/adapterClient.ts'),
    )
  })

  test('token e segredo nunca com prefixo público (NEXT_PUBLIC_)', () => {
    const files = [...code, '.env.example']
    const offenders = files.filter((f) => /NEXT_PUBLIC_\w*(?:TOKEN|SECRET)/.test(read(f)))
    expect(offenders).toEqual([])
  })

  test('nenhum log recebe o token, o segredo ou a configuração do cliente', () => {
    const offenders = code
      .filter((f) => f.startsWith('src/'))
      .flatMap((f) =>
        read(f)
          .split('\n')
          .filter((line) => /(?:console\.\w+|logger\.\w+)\(/.test(line))
          .filter((line) => /MERCADOPAGO_|accessToken|webhookSecret|MercadoPagoConfig/.test(line))
          .map((line) => `${f}: ${line.trim()}`),
      )
    expect(offenders).toEqual([])
  })

  test('nenhuma credencial do MP escrita no código ou nos exemplos', () => {
    const offenders = [...code, '.env.example'].filter((f) => CREDENTIAL.test(read(f)))
    expect(offenders).toEqual([])
  })

  test('o guarda reconhece uma credencial e um prefixo público', () => {
    expect(CREDENTIAL.test('APP_USR-1234567890123456-110312-abcdef0123456789')).toBe(true)
    expect(/NEXT_PUBLIC_\w*(?:TOKEN|SECRET)/.test('NEXT_PUBLIC_MERCADOPAGO_ACCESS_TOKEN')).toBe(
      true,
    )
    expect(CREDENTIAL.test('MERCADOPAGO_ACCESS_TOKEN=')).toBe(false)
  })
})
