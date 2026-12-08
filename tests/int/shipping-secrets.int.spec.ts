import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, test } from 'vitest'

import { filesUnder } from '../helpers/guarded'
import { clientComponents, reachable } from '../helpers/imports'

/**
 * Token do Melhor Envio só no servidor (docs/historico/superpowers/specs/2026-11-13-frete-design.md,
 * "Como funciona" 6): nenhum componente de navegador alcança o cliente nem a
 * leitura das variáveis, e nenhum log recebe o token. O cliente do ViaCEP também
 * fica só no servidor: o navegador consulta pela rota de cotação.
 */
const SERVER_ONLY = [
  'src/lib/shipping/env.ts',
  'src/lib/shipping/melhorEnvio.ts',
  'src/lib/shipping/viaCep.ts',
].map((f) => path.join(f))
const src = filesUnder('src').filter((f) => /\.[cm]?[jt]sx?$/.test(f))
const read = (f: string) => readFileSync(f, 'utf8')

/** Linha de log que recebe a variável, o token lido ou o cabeçalho com ele. */
const LOGS_SECRET =
  /(?:console\.\w+|logger\.\w+)\(.*(?:MELHOR_ENVIO_|\.token\b|Bearer|Authorization)/

describe('segredos do Melhor Envio', () => {
  test('os módulos do servidor existem (a trava não vigia caminho errado)', () => {
    for (const f of SERVER_ONLY) expect(src).toContain(f)
  })

  test('nenhum componente de navegador alcança, nem por import indireto, os clientes do Melhor Envio e do ViaCEP', () => {
    const offenders = clientComponents(src).flatMap((f) =>
      [...reachable(f)].filter((r) => SERVER_ONLY.includes(r)).map((r) => `${f} → ${r}`),
    )
    expect(offenders).toEqual([])
  })

  test('nenhum log recebe o token, a variável ou o cabeçalho de autorização', () => {
    const offenders = src.flatMap((f) =>
      read(f)
        .split('\n')
        .filter((line) => LOGS_SECRET.test(line))
        .map((line) => `${f}: ${line.trim()}`),
    )
    expect(offenders).toEqual([])
  })

  test('a trava de log reconhece o token e deixa passar a mensagem sem ele', () => {
    expect(LOGS_SECRET.test('console.error(env.token)')).toBe(true)
    expect(LOGS_SECRET.test("console.log('x', process.env.MELHOR_ENVIO_TOKEN)")).toBe(true)
    expect(LOGS_SECRET.test('console.error(`Bearer ${t}`)')).toBe(true)
    expect(LOGS_SECRET.test("console.error('Melhor Envio: token recusado')")).toBe(false)
  })

  test('.env.example traz os nomes, sem valores', () => {
    const example = read('.env.example')
    for (const name of ['MELHOR_ENVIO_TOKEN', 'MELHOR_ENVIO_ENV', 'MELHOR_ENVIO_CONTACT_EMAIL']) {
      expect(example).toMatch(new RegExp(`^${name}=$`, 'm'))
    }
  })
})
