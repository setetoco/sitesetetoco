// @vitest-environment node
import { describe, expect, test } from 'vitest'

import { BR_STATES } from '@/lib/brStates'
import { stateOfCep } from '@/lib/checkout/cepState'

/**
 * O estado de um CEP pela faixa dele (`stateOfCep`): o que a Entrega e o Pagamento conferem
 * quando o ViaCEP não diz a cidade. As pontas de cada faixa, uma a uma: a faixa errada por 1
 * recusaria o endereço certo de quem mora na divisa da tabela.
 */
const RANGES: [uf: string, from: string, to: string][] = [
  ['SP', '01000000', '19999999'],
  ['RJ', '20000000', '28999999'],
  ['ES', '29000000', '29999999'],
  ['MG', '30000000', '39999999'],
  ['BA', '40000000', '48999999'],
  ['SE', '49000000', '49999999'],
  ['PE', '50000000', '56999999'],
  ['AL', '57000000', '57999999'],
  ['PB', '58000000', '58999999'],
  ['RN', '59000000', '59999999'],
  ['CE', '60000000', '63999999'],
  ['PI', '64000000', '64999999'],
  ['MA', '65000000', '65999999'],
  ['PA', '66000000', '68899999'],
  ['AP', '68900000', '68999999'],
  ['AM', '69000000', '69299999'],
  ['RR', '69300000', '69399999'],
  ['AM', '69400000', '69899999'],
  ['AC', '69900000', '69999999'],
  ['DF', '70000000', '72799999'],
  ['GO', '72800000', '72999999'],
  ['DF', '73000000', '73699999'],
  ['GO', '73700000', '76799999'],
  ['RO', '76800000', '76999999'],
  ['TO', '77000000', '77999999'],
  ['MT', '78000000', '78899999'],
  ['MS', '79000000', '79999999'],
  ['PR', '80000000', '87999999'],
  ['SC', '88000000', '89999999'],
  ['RS', '90000000', '99999999'],
]

describe('stateOfCep', () => {
  test.each(RANGES)('%s: de %s a %s, as duas pontas', (uf, from, to) => {
    expect(stateOfCep(from)).toBe(uf)
    expect(stateOfCep(to)).toBe(uf)
  })

  test('as faixas se encostam sem buraco nem sobra, fora os 2 trechos sem estado', () => {
    const holes: string[] = []
    for (let i = 1; i < RANGES.length; i++) {
      const before = Number(RANGES[i - 1]![2])
      const next = Number(RANGES[i]![1])
      if (next !== before + 1) holes.push(`${before + 1}-${next - 1}`)
    }
    expect(holes).toEqual(['78900000-78999999'])
  })

  test('as 27 UFs têm faixa', () => {
    expect([...new Set(RANGES.map(([uf]) => uf))].sort()).toEqual(
      BR_STATES.map(({ uf }) => uf).sort(),
    )
  })

  // CEP novo, que a tabela ainda não conhece, nunca é recusado por ela.
  test.each(['00000000', '00999999', '78900000', '78999999'])(
    'fora da tabela (%s) → não sabe (null)',
    (cep) => {
      expect(stateOfCep(cep)).toBeNull()
    },
  )

  test.each(['', '0131010', '013101000', '01310-100', 'abcdefgh', ' 1310100'])(
    'CEP fora do formato de 8 números (%j) → não sabe (null)',
    (cep) => {
      expect(stateOfCep(cep)).toBeNull()
    },
  )
})
