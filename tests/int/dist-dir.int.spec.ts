import { describe, expect, test } from 'vitest'

import { E2E_DIST_DIR, distDirFor } from '../../distDir'

// P-2005: o e2e sobe o `pnpm dev` com pasta de build própria, sem dividir o cache com o
// `pnpm dev` do dono. Só o valor exato do e2e muda a pasta; qualquer outro é erro.
describe('distDirFor: pasta de build do Next', () => {
  test('sem a variável: a pasta padrão', () => {
    expect(distDirFor(undefined)).toBe('.next')
    expect(distDirFor('')).toBe('.next')
  })

  test('a pasta do e2e', () => {
    expect(E2E_DIST_DIR).toBe('.next-e2e')
    expect(distDirFor('.next-e2e')).toBe('.next-e2e')
  })

  test('qualquer outro valor para a subida', () => {
    expect(() => distDirFor('../fora')).toThrow('E2E_DIST_DIR')
    expect(() => distDirFor('.next')).toThrow('E2E_DIST_DIR')
  })
})
