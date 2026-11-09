import { describe, expect, test } from 'vitest'

import { sameDatabase } from '../helpers/testEnv'

/**
 * Guarda do banco de teste: compara a identidade do banco (host + nome), não o texto
 * da URL. URLs fictícias: nunca lê o `.env`/`.env.test`.
 */
const DEV = 'postgresql://dev:senha@ep-dev.sa-east-1.aws.neon.tech/loja'

describe('sameDatabase: mesmo banco apesar de a URL ser outra', () => {
  test.each([
    ['com ?sslmode=require vs sem', `${DEV}?sslmode=require`],
    ['usuário e senha diferentes', 'postgresql://outro:x@ep-dev.sa-east-1.aws.neon.tech/loja'],
    ['host em maiúsculas', 'postgresql://dev:senha@EP-DEV.SA-EAST-1.aws.neon.tech/loja'],
    [
      ':5432 explícito vs omitido',
      'postgresql://dev:senha@ep-dev.sa-east-1.aws.neon.tech:5432/loja',
    ],
    ['parâmetros em outra ordem', `${DEV}?b=2&a=1`],
    // No Neon, o host "-pooler" (PgBouncer) e o direto são o mesmo banco.
    [
      'host do pooler do Neon vs direto',
      'postgresql://dev:senha@ep-dev-pooler.sa-east-1.aws.neon.tech/loja',
    ],
  ])('%s → igual', (_, other) => {
    expect(sameDatabase(DEV, other)).toBe(true)
    expect(sameDatabase(other, DEV)).toBe(true)
  })
})

describe('sameDatabase: bancos diferentes', () => {
  test.each([
    ['host diferente', 'postgresql://dev:senha@ep-test.sa-east-1.aws.neon.tech/loja'],
    ['banco diferente', 'postgresql://dev:senha@ep-dev.sa-east-1.aws.neon.tech/loja_test'],
    ['porta diferente', 'postgresql://dev:senha@ep-dev.sa-east-1.aws.neon.tech:6543/loja'],
  ])('%s → diferente', (_, other) => {
    expect(sameDatabase(DEV, other)).toBe(false)
  })

  test('URL inválida em qualquer um → lança', () => {
    expect(() => sameDatabase('isto não é uma url', DEV)).toThrow()
    expect(() => sameDatabase(DEV, '')).toThrow()
  })
})
