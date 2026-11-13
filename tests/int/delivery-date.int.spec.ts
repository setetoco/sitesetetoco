import { describe, expect, test } from 'vitest'

import { TIME_ZONE } from '@/lib/locale'
import {
  addBusinessDays,
  brazilNationalHolidays,
  deliveryWindow,
} from '@/lib/shipping/deliveryDate'

/** Dia do calendário de São Paulo de uma data (`YYYY-MM-DD`); datas fixas, nunca o relógio real. */
const spDay = (date: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(date)

/** Meio da tarde em São Paulo, longe da meia-noite. */
const sp = (day: string, time = '15:00') => new Date(`${day}T${time}:00-03:00`)

describe('feriados nacionais', () => {
  test('2026: fixos e os móveis da Páscoa (05/04), em ordem do calendário', () => {
    expect(brazilNationalHolidays(2026)).toEqual([
      '2026-01-01',
      '2026-02-16', // Carnaval (segunda), Páscoa − 48
      '2026-02-17', // Carnaval (terça), Páscoa − 47
      '2026-04-03', // Sexta-feira Santa, Páscoa − 2
      '2026-04-21',
      '2026-05-01',
      '2026-06-04', // Corpus Christi, Páscoa + 60
      '2026-09-07',
      '2026-10-12',
      '2026-11-02',
      '2026-11-15',
      '2026-11-20',
      '2026-12-25',
    ])
  })

  test('a Páscoa muda a cada ano: 2027 (28/03) leva Carnaval, Sexta Santa e Corpus Christi junto', () => {
    const holidays = brazilNationalHolidays(2027)
    expect(holidays).toContain('2027-02-08')
    expect(holidays).toContain('2027-02-09')
    expect(holidays).toContain('2027-03-26')
    expect(holidays).toContain('2027-05-27')
  })
})

describe('addBusinessDays', () => {
  test('sexta 13/11/2026 + 3 = quarta 18/11: pula sábado e domingo (15/11 cai no domingo)', () => {
    expect(spDay(addBusinessDays(sp('2026-11-13'), 3))).toBe('2026-11-18')
  })

  test('sexta 13/11/2026 + 5 = segunda 23/11: pula 20/11 (Consciência Negra) e o fim de semana', () => {
    expect(spDay(addBusinessDays(sp('2026-11-13'), 5))).toBe('2026-11-23')
  })

  test('feriado móvel: quinta 02/04/2026 + 1 = segunda 06/04 (pula a Sexta-feira Santa)', () => {
    expect(spDay(addBusinessDays(sp('2026-04-02'), 1))).toBe('2026-04-06')
  })

  test('virada de ano: 30/12/2026 + 2 = 04/01/2027 (pula 01/01 e o fim de semana)', () => {
    expect(spDay(addBusinessDays(sp('2026-12-30'), 2))).toBe('2027-01-04')
  })

  test('23:30 de São Paulo conta como o mesmo dia, mesmo com o UTC já no dia seguinte', () => {
    // quinta 12/11 23:30 em São Paulo = sexta 13/11 02:30 em UTC; contando em UTC daria segunda 16/11
    const lateThursday = sp('2026-11-12', '23:30')
    expect(lateThursday.toISOString().slice(0, 10)).toBe('2026-11-13')
    expect(spDay(addBusinessDays(lateThursday, 1))).toBe('2026-11-13')
  })

  test('+ 0 devolve o próprio dia de partida', () => {
    expect(spDay(addBusinessDays(sp('2026-11-13'), 0))).toBe('2026-11-13')
  })

  test('dias que não são inteiro ≥ 0 são erro, nunca uma data mais cedo', () => {
    expect(() => addBusinessDays(sp('2026-11-13'), -1)).toThrow(RangeError)
    expect(() => addBusinessDays(sp('2026-11-13'), 1.5)).toThrow(RangeError)
    expect(() => addBusinessDays(sp('2026-11-13'), Number.NaN)).toThrow(RangeError)
  })
})

describe('deliveryWindow', () => {
  test('soma os dias para postar ao prazo do serviço', () => {
    expect(
      deliveryWindow({ service: 'sedex', priceCents: 994, minDays: 2, maxDays: 3 }, 1),
    ).toEqual({ minDays: 3, maxDays: 4 })
  })
})
