import { describe, expect, it } from 'vitest'

import {
  BRL,
  currenciesConfig,
  formatBRL,
  formatCount,
  formatMeasure,
  LOCALE,
  saoPauloDayKey,
  TIME_ZONE,
} from '@/lib/locale'
import { formatDateTime } from '@/utilities/formatDateTime'

describe('fonte única de localização (src/lib/locale.ts)', () => {
  it('idioma pt-BR e fuso de São Paulo', () => {
    expect(LOCALE).toBe('pt-BR')
    expect(TIME_ZONE).toBe('America/Sao_Paulo')
  })

  it('o real é a única moeda da loja', () => {
    expect(BRL).toEqual({ code: 'BRL', decimals: 2, label: 'Real brasileiro', symbol: 'R$' })
    expect(currenciesConfig).toEqual({ defaultCurrency: 'BRL', supportedCurrencies: [BRL] })
  })

  it('centavos viram "R$ 1.234,56" (ponto de milhar, vírgula decimal, espaço depois do símbolo)', () => {
    expect(formatBRL(123456)).toBe('R$ 1.234,56')
    expect(formatBRL(5)).toBe('R$ 0,05')
    expect(formatBRL(0)).toBe('R$ 0,00')
  })

  it('contagem para o cliente: "1.234" (ponto de milhar), inteiros pequenos sem nada', () => {
    expect(formatCount(1234)).toBe('1.234')
    expect(formatCount(1234567)).toBe('1.234.567')
    expect(formatCount(8)).toBe('8')
    expect(formatCount(0)).toBe('0')
  })

  it('medida para o cliente (peso, medidas): "1.200", "8,5", "0,25" (vírgula decimal, sem zeros sobrando)', () => {
    expect(formatMeasure(1200)).toBe('1.200')
    expect(formatMeasure(700)).toBe('700')
    expect(formatMeasure(8.5)).toBe('8,5')
    expect(formatMeasure(0.25)).toBe('0,25')
  })
})

describe('datas em pt-BR (formatDateTime)', () => {
  it('formata a data em pt-BR no fuso de São Paulo', () => {
    // 02:00 UTC de 3/nov ainda é 2/nov em São Paulo (UTC-3).
    const date = '2026-11-03T02:00:00.000Z'

    expect(formatDateTime({ date })).toBe('02/11/2026')
    expect(formatDateTime({ date, options: { dateStyle: 'long' } })).toBe('2 de novembro de 2026')
  })

  it('sem data, devolve texto vazio', () => {
    expect(formatDateTime({ date: '' })).toBe('')
  })
})

describe('saoPauloDayKey: o dia do calendário de São Paulo', () => {
  it('23h30 em São Paulo ainda é o dia anterior ao do UTC', () => {
    expect(saoPauloDayKey(new Date('2026-11-05T02:30:00Z'))).toBe('2026-11-04')
  })

  it('meia-noite e meia em São Paulo já é o dia seguinte', () => {
    expect(saoPauloDayKey(new Date('2026-11-05T03:30:00Z'))).toBe('2026-11-05')
  })

  it('borda exata: 23:59:59 ainda é o dia anterior, 00:00:00 já é o seguinte', () => {
    expect(saoPauloDayKey(new Date('2026-12-31T02:59:59Z'))).toBe('2026-12-30')
    expect(saoPauloDayKey(new Date('2027-01-01T03:00:00Z'))).toBe('2027-01-01')
  })
})
