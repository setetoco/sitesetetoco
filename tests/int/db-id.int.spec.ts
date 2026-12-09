// @vitest-environment node
import { describe, expect, test } from 'vitest'

import { parseDbId } from '@/lib/dbId'

/** Id do banco vindo de fora (URL, formulário): uma regra só, para a rota e o e-mail do pedido. */
describe('parseDbId', () => {
  test.each([
    ['1', 1],
    ['42', 42],
    ['2147483647', 2_147_483_647],
  ])('%s → %s', (value, id) => expect(parseDbId(value)).toBe(id))

  test.each([
    undefined,
    null,
    7,
    '',
    '0',
    '007',
    '-1',
    '+1',
    '1.5',
    '1e3',
    ' 1',
    '2147483648',
    '99999999999',
  ])('%j → null', (value) => expect(parseDbId(value)).toBeNull())
})
