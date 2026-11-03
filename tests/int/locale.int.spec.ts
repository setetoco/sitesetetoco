import { describe, expect, it } from 'vitest'

import { formatDateTime } from '@/utilities/formatDateTime'

describe('locale pt-BR', () => {
  it('formats dates in pt-BR using the America/Sao_Paulo time zone', () => {
    // 02:00 UTC on Nov 3 is still Nov 2 in São Paulo (UTC-3).
    const date = '2026-11-03T02:00:00.000Z'

    expect(formatDateTime({ date })).toBe('02/11/2026')
    expect(formatDateTime({ date, options: { dateStyle: 'long' } })).toBe('2 de novembro de 2026')
  })

  it('returns an empty string when there is no date', () => {
    expect(formatDateTime({ date: '' })).toBe('')
  })
})
