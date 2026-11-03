import type { CurrenciesConfig, Currency } from '@payloadcms/plugin-ecommerce/types'

export const LOCALE = 'pt-BR'
export const TIME_ZONE = 'America/Sao_Paulo'

export const BRL: Currency = {
  code: 'BRL',
  decimals: 2,
  label: 'Real brasileiro',
  symbol: 'R$',
}

export const currenciesConfig: CurrenciesConfig = {
  defaultCurrency: 'BRL',
  supportedCurrencies: [BRL],
}

const brlFormatter = new Intl.NumberFormat(LOCALE, { style: 'currency', currency: 'BRL' })

/** Centavos → "R$ 1.234,56" (o plugin de e-commerce guarda preço em centavos). */
export function formatBRL(cents: number): string {
  return brlFormatter.format(cents / 100)
}
