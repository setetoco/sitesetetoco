import type { CurrenciesConfig, Currency } from '@payloadcms/plugin-ecommerce/types'

export const LOCALE = 'pt-BR'
export const TIME_ZONE = 'America/Sao_Paulo'

/** Dia do calendário de São Paulo (`yyyy-MM-dd`) de um instante: a virada é à meia-noite de São Paulo. */
export function saoPauloDayKey(now: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)
  const part = (type: string) => parts.find((p) => p.type === type)?.value
  return `${part('year')}-${part('month')}-${part('day')}`
}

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

const brlWholeFormatter = new Intl.NumberFormat(LOCALE, {
  style: 'currency',
  currency: 'BRL',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
})

/** Reais inteiros → "R$ 1.000" (sem centavos; rótulos das faixas de preço). */
export function formatBRLWhole(reais: number): string {
  return brlWholeFormatter.format(reais)
}

const countFormatter = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 0 })

/**
 * Contagem que o cliente vê → "1.234" (ponto de milhar). O único formatador de
 * contagens da loja: "N produtos" dos filtros, da barra e da gaveta, "N
 * resultados" do `h1` da busca e da paleta.
 */
export function formatCount(count: number): string {
  return countFormatter.format(count)
}

const measureFormatter = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 2 })

/** Medida do produto que o cliente vê (peso, medidas) → "1.200", "8,5": o número, sem a unidade. */
export function formatMeasure(value: number): string {
  return measureFormatter.format(value)
}
