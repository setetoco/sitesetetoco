import { describe, expect, test } from 'vitest'

import { capPhoneDensity } from '@/lib/imageUsages'

// P-2013: o `sizes` se separa nas vírgulas de fora dos parênteses; a vírgula de dentro de
// `min(…, …)`, `max(…)` ou `clamp(…)` faz parte da largura.
describe('capPhoneDensity: teto de densidade no celular', () => {
  test('sem teto, o sizes volta igual', () => {
    expect(capPhoneDensity('(min-width: 1024px) 50vw, calc(100vw - 40px)', undefined)).toBe(
      '(min-width: 1024px) 50vw, calc(100vw - 40px)',
    )
  })

  test('teto 2×: uma faixa por densidade acima de 2, antes da largura do celular', () => {
    expect(capPhoneDensity('(min-width: 1024px) 50vw, calc(100vw - 40px)', 2)).toBe(
      '(min-width: 1024px) 50vw, ' +
        '(resolution > 3dppx) calc((100vw - 40px) * 2 / 4), ' +
        '(resolution > 2dppx) calc((100vw - 40px) * 2 / 3), ' +
        'calc(100vw - 40px)',
    )
  })

  test('vírgula dentro de min(…) não corta a faixa', () => {
    expect(capPhoneDensity('(min-width: 1280px) min(50vw, 600px), min(100vw, 480px)', 2)).toBe(
      '(min-width: 1280px) min(50vw, 600px), ' +
        '(resolution > 3dppx) calc(min(100vw, 480px) * 2 / 4), ' +
        '(resolution > 2dppx) calc(min(100vw, 480px) * 2 / 3), ' +
        'min(100vw, 480px)',
    )
  })
})
