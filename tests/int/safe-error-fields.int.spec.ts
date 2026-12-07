// @vitest-environment node
import { getPayload, type Payload } from 'payload'
import { beforeAll, describe, expect, test } from 'vitest'

import { safeErrorFields, safeOrderID } from '@/lib/safeErrorFields'
import config from '@/payload.config'

/**
 * Etapa 11, tarefa 20E (correção 1): o que um log pode dizer de um erro sem
 * levar dado pessoal. O nome sozinho não basta (o erro do banco se chama
 * `Error`): entra o código (`cause.code` do Postgres, `code` do nodemailer).
 * A `message` nunca: a do banco repete os parâmetros da consulta e a do
 * nodemailer traz o endereço.
 */
const EMAIL = 'cliente@example.com'
const TOKEN = 'token-de-teste'

/** O formato do `DrizzleQueryError`: nome `Error`, parâmetros na mensagem, código em `cause`. */
const databaseError = () =>
  Object.assign(new Error(`Failed query: select …\nparams: 1,${TOKEN},${EMAIL}`), {
    params: ['1', TOKEN, EMAIL],
    cause: Object.assign(new Error('value "1" is out of range for type integer'), {
      code: '22003',
    }),
  })

describe('safeErrorFields', () => {
  test('erro do banco: o nome e o código de `cause`, sem os parâmetros da consulta', () => {
    const fields = safeErrorFields(databaseError())
    expect(fields).toEqual({ errorName: 'Error', code: '22003' })
    expect(JSON.stringify(fields)).not.toMatch(new RegExp(`${EMAIL}|${TOKEN}`))
  })

  test('erro do nodemailer: o `code` do próprio erro, sem o endereço', () => {
    const error = Object.assign(new Error(`No recipients defined: ${EMAIL}`), {
      code: 'EENVELOPE',
      rejected: [EMAIL],
    })
    expect(safeErrorFields(error)).toEqual({ errorName: 'Error', code: 'EENVELOPE' })
  })

  test('o código do próprio erro vale mais que o de `cause`', () => {
    const error = Object.assign(new Error('x'), { code: 'EAUTH', cause: { code: 'ECONNRESET' } })
    expect(safeErrorFields(error).code).toBe('EAUTH')
  })

  test('erro sem código: só o nome', () => {
    expect(safeErrorFields(new TypeError(`sem código ${EMAIL}`))).toEqual({
      errorName: 'TypeError',
    })
  })

  test.each([null, undefined, 'falhou', 42, {}])('valor que não é erro não quebra: %s', (value) => {
    expect(safeErrorFields(value)).toEqual({})
  })

  test.each([`falha de ${EMAIL}`, EMAIL, 'duas palavras', '', 22003, { code: '22003' }])(
    'o que não é rótulo curto de máquina não passa como nome nem como código: %s',
    (value) => {
      const error = Object.assign(new Error('x'), { name: value, code: value })
      expect(safeErrorFields(error)).toEqual({})
      expect(safeErrorFields({ cause: { code: value } })).toEqual({})
    },
  )

  describe('erro de verdade do banco', () => {
    let payload: Payload
    // Subir o Payload pode passar do prazo de um teste (5 s): fica no prazo do gancho (60 s).
    beforeAll(async () => {
      payload = await getPayload({ config: await config })
    })

    test('a consulta do pedido com id fora da faixa traz o código 22003, e só o nome e o código saem (sem os parâmetros)', async () => {
      const error = await payload
        .find({
          collection: 'orders',
          where: {
            and: [
              { id: { equals: '99999999999999999999' } },
              { accessToken: { equals: TOKEN } },
              { customerEmail: { equals: EMAIL } },
            ],
          },
        })
        .then(
          () => null,
          (reason: unknown) => reason,
        )
      // Só o nome e o código: o que a mensagem do erro traga (hoje, os parâmetros da
      // consulta, com o e-mail e o token) nunca chega ao log.
      expect(error).toBeInstanceOf(Error)
      expect(safeErrorFields(error)).toEqual({ errorName: 'Error', code: '22003' })
    })
  })
})

/**
 * Etapa 11, tarefa 20E (correção 2): o número do pedido que vai para o log vem
 * do visitante (campo do "Acompanhar pedido" e URL da tela do pedido). Só
 * número de pedido passa; qualquer outro texto vira `'invalid'`.
 */
describe('safeOrderID', () => {
  test.each(['7', '0042', '99999999999999999999'])('número de pedido passa como veio: %s', (id) => {
    expect(safeOrderID(id)).toBe(id)
  })

  test.each([
    EMAIL,
    TOKEN,
    '',
    ' 7',
    '7 ',
    '7\n',
    `7\n${EMAIL}`,
    '-7',
    '7.5',
    '1e3',
    '٧',
    '999999999999999999999',
    7,
    null,
    undefined,
    [['7']],
    { id: '7' },
  ])('o que não é número de pedido vira `invalid`: %j', (value) => {
    expect(safeOrderID(value)).toBe('invalid')
  })
})
