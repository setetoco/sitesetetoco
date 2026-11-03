import { EcommerceProvider } from '@payloadcms/plugin-ecommerce/client/react'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { Price } from '@/components/Price'
import { currenciesConfig } from '@/lib/locale'
import { formatDateTime } from '@/utilities/formatDateTime'

// Intl uses a non-breaking space after "R$"; normalize it for readable assertions.
const normalize = (text: string) => text.replace(/ /g, ' ')

const renderPrice = (props: React.ComponentProps<typeof Price>) =>
  normalize(
    renderToStaticMarkup(
      React.createElement(
        EcommerceProvider,
        { currenciesConfig, syncLocalStorage: false },
        React.createElement(Price, props),
      ),
    ),
  )

describe('locale pt-BR', () => {
  it('formats prices (in cents) as BRL', () => {
    expect(renderPrice({ amount: 123456 })).toContain('R$ 1.234,56')
  })

  it('formats price ranges as BRL', () => {
    expect(renderPrice({ lowestAmount: 2500, highestAmount: 4999 })).toContain(
      'R$ 25,00 - R$ 49,99',
    )
  })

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
