import { saoPauloDayKey } from '@/lib/locale'
import type { QuotedService } from '@/lib/shipping/melhorEnvio'

const DAY_MS = 24 * 60 * 60 * 1000

/** Domingo de Páscoa (calendário gregoriano, algoritmo de Meeus/Jones/Butcher), em UTC. */
function easterSunday(year: number): Date {
  const a = year % 19
  const b = Math.floor(year / 100)
  const c = year % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  const day = ((h + l - 7 * m + 114) % 31) + 1
  return new Date(Date.UTC(year, month - 1, day))
}

const isoDay = (date: Date) => date.toISOString().slice(0, 10)

/**
 * Feriados nacionais do ano (`YYYY-MM-DD`, em ordem). O Carnaval não é feriado
 * nacional por lei, mas entra por ser conservador: a data prometida fica mais
 * tarde, nunca mais cedo.
 */
export function brazilNationalHolidays(year: number): string[] {
  const easter = easterSunday(year).getTime()
  const fromEaster = (days: number) => isoDay(new Date(easter + days * DAY_MS))
  const fixed = ['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25']
  return [
    ...fixed.map((monthDay) => `${year}-${monthDay}`),
    fromEaster(-48), // Carnaval (segunda)
    fromEaster(-47), // Carnaval (terça)
    fromEaster(-2), // Sexta-feira Santa
    fromEaster(60), // Corpus Christi
  ].sort()
}

/**
 * Feriados de onde os pacotes saem (`YYYY-MM-DD`, em ordem), para a data
 * prometida nunca cair antes do real: 08/04, aniversário de Santo André (Lei
 * Municipal 2.634/1967), e 09/07, Revolução Constitucionalista, feriado do
 * estado de São Paulo (Lei Estadual 9.497/1997).
 */
export function originHolidays(year: number): string[] {
  return [`${year}-04-08`, `${year}-07-09`]
}

/**
 * Soma dias úteis contando no fuso de São Paulo: pula sábado, domingo,
 * feriados nacionais e os da origem; o dia de `from` não conta. Devolve o
 * meio-dia UTC do dia de chegada, que cai no mesmo dia do calendário em São
 * Paulo (formatar com `TIME_ZONE` ou ler com `saoPauloDayKey`).
 */
export function addBusinessDays(from: Date, days: number): Date {
  if (!Number.isInteger(days) || days < 0) {
    throw new RangeError(`dias úteis inválidos: ${days}`)
  }
  const date = new Date(`${saoPauloDayKey(from)}T12:00:00Z`)
  const holidays = new Map<number, Set<string>>()
  let counted = 0
  while (counted < days) {
    date.setUTCDate(date.getUTCDate() + 1)
    const weekday = date.getUTCDay()
    if (weekday === 0 || weekday === 6) continue
    const y = date.getUTCFullYear()
    if (!holidays.has(y)) {
      holidays.set(y, new Set([...brazilNationalHolidays(y), ...originHolidays(y)]))
    }
    if (holidays.get(y)?.has(isoDay(date))) continue
    counted++
  }
  return date
}

/** Prazo que o cliente vê ("N a M dias úteis"): o do serviço mais os dias para postar. */
export function deliveryWindow(
  service: QuotedService,
  handlingDays: number,
): { minDays: number; maxDays: number } {
  return { minDays: service.minDays + handlingDays, maxDays: service.maxDays + handlingDays }
}
