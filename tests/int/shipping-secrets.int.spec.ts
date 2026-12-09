import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, test } from 'vitest'

import { filesUnder } from '../helpers/guarded'
import { clientComponents, reachable } from '../helpers/imports'
import { logCalls } from '../helpers/logCalls'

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

/** Chamada de log (inteira, mesmo quebrada em linhas) que recebe a variável, o token lido ou o cabeçalho com ele. */
const LOGS_SECRET = /(?:MELHOR_ENVIO_|\.token\b|Bearer|Authorization)/
const leaks = (source: string) => logCalls(source).filter((call) => LOGS_SECRET.test(call))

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
      leaks(read(f)).map((call) => `${f}: ${call.replace(/\s+/g, ' ')}`),
    )
    expect(offenders).toEqual([])
  })

  test('a trava de log reconhece o token e deixa passar a mensagem sem ele', () => {
    expect(leaks('console.error(env.token)')).toHaveLength(1)
    expect(leaks("console.log('x', process.env.MELHOR_ENVIO_TOKEN)")).toHaveLength(1)
    expect(leaks('console.error(`Bearer ${t}`)')).toHaveLength(1)
    expect(leaks("console.error('Melhor Envio: token recusado')")).toEqual([])
  })

  // P-1703: antes a trava lia linha a linha e não via o log quebrado pelo Prettier.
  test('a trava pega o log quebrado em várias linhas, e só o de dentro da chamada', () => {
    const multiline = [
      'payload.logger.error({',
      "  msg: 'Melhor Envio recusou',",
      '  token: env.token,',
      '})',
    ].join('\n')
    expect(leaks(multiline)).toHaveLength(1)
    // o token usado fora do log, na linha seguinte, não é vazamento
    expect(
      leaks("console.warn('Melhor Envio: falhou')\nconst auth = `Bearer ${env.token}`"),
    ).toEqual([])
  })

  test('.env.example traz os nomes, sem valores', () => {
    const example = read('.env.example')
    for (const name of ['MELHOR_ENVIO_TOKEN', 'MELHOR_ENVIO_ENV', 'MELHOR_ENVIO_CONTACT_EMAIL']) {
      expect(example).toMatch(new RegExp(`^${name}=$`, 'm'))
    }
  })
})
