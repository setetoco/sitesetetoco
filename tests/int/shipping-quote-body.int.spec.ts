// @vitest-environment node
import { describe, expect, test } from 'vitest'

import { parseQuoteBody } from '@/lib/shipping/quoteBody'

/**
 * A resposta 200 da rota de cotação lida pela tela (dado de fora): conferida campo a campo. A
 * aba aberta durante uma atualização da loja pode receber um formato que ela não conhece.
 */
const PAC = {
  servico: 'pac',
  transportadora: 'Correios',
  nome: 'PAC',
  precoCentavos: 2490,
  prazoMin: 5,
  prazoMax: 7,
  chegaAte: '2026-12-10',
}
const SEDEX = { ...PAC, servico: 'sedex', nome: 'SEDEX', precoCentavos: 3990 }
const body = (over: Record<string, unknown> = {}) => ({
  local: { cidade: 'São Paulo', uf: 'SP' },
  diasPostagem: 1,
  opcoes: [PAC, SEDEX],
  ...over,
})

describe('parseQuoteBody', () => {
  test('a resposta do contrato passa inteira', () => {
    expect(parseQuoteBody(body())).toEqual(body())
  })

  test('campo a mais não entra (a resposta é montada campo a campo)', () => {
    const parsed = parseQuoteBody(
      body({
        extra: 1,
        local: { cidade: 'São Paulo', uf: 'SP', ibge: '3550308' },
        opcoes: [{ ...PAC, custo: 1 }],
      }),
    )
    expect(parsed).toEqual(body({ opcoes: [PAC] }))
  })

  test('rua e bairro só quando vêm em texto', () => {
    const local = { cidade: 'São Paulo', uf: 'SP', rua: 'Avenida Paulista', bairro: 7 }
    expect(parseQuoteBody(body({ local }))?.local).toEqual({
      cidade: 'São Paulo',
      uf: 'SP',
      rua: 'Avenida Paulista',
    })
  })

  test('a transportadora e o nome são os que a loja conhece para o serviço, não os da resposta', () => {
    const parsed = parseQuoteBody(
      body({ opcoes: [{ ...PAC, transportadora: 'Outra', nome: '<b>x</b>' }] }),
    )
    expect(parsed?.opcoes).toEqual([PAC])
  })

  test.each([
    ['serviço que a tela não conhece', { ...PAC, servico: 'jadlog' }],
    ['opção vazia', {}],
    ['opção que não é objeto', 'pac'],
    ['preço zero', { ...PAC, precoCentavos: 0 }],
    ['preço negativo', { ...PAC, precoCentavos: -1 }],
    ['preço quebrado', { ...PAC, precoCentavos: 24.9 }],
    ['preço em texto', { ...PAC, precoCentavos: '2490' }],
    ['prazo negativo', { ...PAC, prazoMin: -1 }],
    ['prazo invertido', { ...PAC, prazoMin: 8, prazoMax: 7 }],
    ['prazo quebrado', { ...PAC, prazoMax: 7.5 }],
    ['data fora do formato', { ...PAC, chegaAte: '10/12/2026' }],
    ['data que não existe', { ...PAC, chegaAte: '2026-02-31' }],
  ])('%s: a opção sai e a válida fica', (_, broken) => {
    expect(parseQuoteBody(body({ opcoes: [broken, SEDEX] }))?.opcoes).toEqual([SEDEX])
  })

  test('o mesmo serviço duas vezes: fica a 1ª', () => {
    const again = { ...PAC, precoCentavos: 9999 }
    expect(parseQuoteBody(body({ opcoes: [PAC, again] }))?.opcoes).toEqual([PAC])
  })

  test('vieram opções e nenhuma é válida: "não sei" (null), nunca "não entregamos"', () => {
    expect(parseQuoteBody(body({ opcoes: [{}, { ...PAC, servico: 'x' }] }))).toBeNull()
  })

  test('lista vazia de verdade: "não entregamos" (a lista vazia)', () => {
    expect(parseQuoteBody(body({ opcoes: [] }))?.opcoes).toEqual([])
  })

  test.each([
    ['cidade vazia', { cidade: '', uf: 'SP' }],
    ['cidade que não é texto', { cidade: 1, uf: 'SP' }],
    ['sem a UF', { cidade: 'São Paulo' }],
    ['texto no lugar do objeto', 'São Paulo'],
  ])('local torto (%s): segue sem a cidade', (_, local) => {
    const parsed = parseQuoteBody(body({ local }))
    expect(parsed?.local).toBeNull()
    expect(parsed?.opcoes).toHaveLength(2)
  })

  test.each([
    ['null', null],
    ['texto', 'ok'],
    ['lista', []],
    ['sem as opções', { local: null, diasPostagem: 1 }],
    ['opções que não são lista', body({ opcoes: {} })],
    ['dias para postar em texto', body({ diasPostagem: '1' })],
    ['dias para postar negativos', body({ diasPostagem: -1 })],
    ['dias para postar quebrados', body({ diasPostagem: 1.5 })],
  ])('resposta fora do contrato (%s): null', (_, value) => {
    expect(parseQuoteBody(value)).toBeNull()
  })
})
