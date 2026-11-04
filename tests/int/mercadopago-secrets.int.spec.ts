import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, test } from 'vitest'

import { filesUnder } from '../helpers/guarded'

/**
 * Segredos do Mercado Pago só no servidor (CLAUDE.md, Project rules; docs/stack.md):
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

/** Caminho em disco de um import local (`@/`, `./`, `../`); pacote do npm → undefined. */
function resolveImport(from: string, spec: string): string | undefined {
  const base = spec.startsWith('@/')
    ? path.join('src', spec.slice(2))
    : spec.startsWith('.')
      ? path.join(path.dirname(from), spec)
      : undefined
  if (!base) return undefined
  const stem = base.replace(/\.[cm]?jsx?$/, '')
  const candidates = [
    base,
    stem,
    ...['.ts', '.tsx', '.js', '.jsx'].flatMap((ext) => [
      stem + ext,
      path.join(stem, `index${ext}`),
    ]),
  ]
  return candidates.find((c) => existsSync(c) && statSync(c).isFile())
}

/** Especificadores de import de um fonte: estáticos (`import … from`, `export … from`, de efeito) e dinâmicos (`import('…')`). */
function importSpecs(source: string): string[] {
  return [
    ...source.matchAll(
      /(?:^|\n)\s*(?:import|export)\b[^'"]*?from\s*['"]([^'"]+)['"]|(?:^|\n)\s*import\s*['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    ),
  ].map((m) => (m[1] ?? m[2] ?? m[3])!)
}

/** Todos os arquivos locais alcançados por imports a partir de `file` (inclusive ele). */
function reachable(file: string, seen = new Set<string>()): Set<string> {
  if (seen.has(file)) return seen
  seen.add(file)
  for (const spec of importSpecs(read(file))) {
    const target = resolveImport(file, spec)
    if (target) reachable(target, seen)
  }
  return seen
}

describe('segredos do Mercado Pago', () => {
  test('nenhum componente de navegador alcança, nem por import indireto, um módulo de pagamento do servidor', () => {
    const clientFiles = code.filter(
      (f) => f.startsWith('src/') && /^\s*['"]use client['"]/m.test(read(f)),
    )
    const offenders = clientFiles.flatMap((f) =>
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
