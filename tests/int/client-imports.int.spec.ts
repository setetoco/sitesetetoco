// @vitest-environment node
import { readFileSync } from 'node:fs'

import { describe, expect, test } from 'vitest'

import { reachable } from '../helpers/imports'

/**
 * Regras que rodam no navegador (seletor de variação, linhas do carrinho) não
 * alcançam o `payload` de servidor por import de valor: só `import type`. O
 * `slugifyPt` morava junto do campo do painel, que importa o `slugField`.
 */
const CLIENT_RULES = ['src/lib/product/selection.ts', 'src/lib/cart/lines.ts']
const VALUE_IMPORT_OF_PAYLOAD = /^\s*import\s+(?!type\b)[^'"]*from\s*['"]payload['"]/m

describe('regras do navegador sem o payload de servidor', () => {
  test.each(CLIENT_RULES)('%s', (file) => {
    const offenders = [...reachable(file)].filter((reached) =>
      VALUE_IMPORT_OF_PAYLOAD.test(readFileSync(reached, 'utf8')),
    )
    expect(offenders).toEqual([])
  })
})
