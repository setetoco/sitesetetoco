import { TIME_ZONE } from '@/lib/locale'

/**
 * O prazo de entrega em texto, igual onde aparecer: as opções de frete (carrinho e
 * Entrega), o resumo da Entrega no Pagamento, a Confirmação, a tela do pedido e a
 * frase de frete que mudou, na cobrança.
 */

export const businessDays = (days: number) => (days === 1 ? '1 dia útil' : `${days} dias úteis`)

/** "2 a 3 dias úteis" (ou "3 dias úteis" quando o mínimo e o máximo batem). */
export const deliveryRange = (minDays: number, maxDays: number) =>
  minDays === maxDays ? businessDays(maxDays) : `${minDays} a ${maxDays} dias úteis`

const arrivalFormatter = new Intl.DateTimeFormat('pt-BR', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: TIME_ZONE,
})

/** `YYYY-MM-DD` (dia de São Paulo) → "qua., 18 de nov.": meio-dia UTC cai no mesmo dia em São Paulo. */
export const arrival = (day: string) => arrivalFormatter.format(new Date(`${day}T12:00:00Z`))
