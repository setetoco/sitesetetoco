import { LOCALE, TIME_ZONE } from '@/lib/locale'

const format = (month: '2-digit' | 'long') =>
  new Intl.DateTimeFormat(LOCALE, {
    day: month === 'long' ? 'numeric' : '2-digit',
    month,
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: TIME_ZONE,
  })
const numeric = format('2-digit')
const long = format('long')

/**
 * As partes da data, e não a frase pronta do `Intl`: a ligação ("às", vírgula) muda entre o
 * servidor e cada navegador, e a tela seria refeita ao carregar.
 */
const partsOf = (formatter: Intl.DateTimeFormat, iso: string) =>
  Object.fromEntries(formatter.formatToParts(new Date(iso)).map((part) => [part.type, part.value]))

/** A data e a hora em números, no horário de Brasília, como no painel: "15/12/2026 às 14:32". */
export function numericDateTime(iso: string): string {
  const { day, month, year, hour, minute } = partsOf(numeric, iso)
  return `${day}/${month}/${year} às ${hour}:${minute}`
}

/** A data por extenso, como a cliente a lê: "15 de dezembro de 2026 às 14:32". */
export function longDateTime(iso: string): string {
  const { day, month, year, hour, minute } = partsOf(long, iso)
  return `${day} de ${month} de ${year} às ${hour}:${minute}`
}
