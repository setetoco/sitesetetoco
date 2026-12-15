import { LOCALE, TIME_ZONE } from '@/lib/locale'

const dateTime = new Intl.DateTimeFormat(LOCALE, {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: TIME_ZONE,
})

/**
 * A data e a hora da desistência, no horário de Brasília: "15/12/2026 às 14:32". A mesma na tela
 * do pedido e no e-mail de confirmação. Sem dependência: a tela (cliente) e a fila usam.
 */
export function withdrawalDateTime(iso: string): string {
  const parts = Object.fromEntries(
    dateTime.formatToParts(new Date(iso)).map((part) => [part.type, part.value]),
  )
  return `${parts.day}/${parts.month}/${parts.year} às ${parts.hour}:${parts.minute}`
}
