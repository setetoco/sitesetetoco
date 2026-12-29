import type { Payload } from 'payload'

import { alarmOwner } from '@/lib/rateLimit'
import { isStoreLive } from '@/lib/startup/readyToServe'

/**
 * O frete parou por uma causa que pede o dono, e a cliente só lê "tente de novo": o token
 * do Melhor Envio recusado, o CEP de origem vazio no painel, o limite de chamadas da conta
 * atingido, ou um item publicado sem peso ou medidas (este trava só o carrinho de quem o tem).
 * Queda passageira do Melhor Envio não entra aqui.
 */
type ShippingAlarm =
  { cause: 'token' | 'origem' | 'limite' } | { cause: 'medidas'; product: number; variant?: number }

const KIND = {
  token: 'frete-token',
  origem: 'frete-sem-origem',
  limite: 'frete-limite',
} as const

const MESSAGE = {
  token: 'ALERTA: o Melhor Envio recusou o token: o frete da loja está parado',
  origem: 'ALERTA: CEP de origem vazio no painel: o frete da loja está parado',
  limite: 'ALERTA: o Melhor Envio recusou cotações por excesso de chamadas da conta',
  medidas: 'ALERTA: item publicado sem peso ou medidas: quem o tem no carrinho não cota o frete',
} as const

/**
 * Avisa o dono por e-mail, pela fila, no máximo 1 vez por dia por causa (no item sem medidas,
 * por produto ou variação), para todos os servidores. Só na loja no ar: em desenvolvimento e nos
 * testes, o log de quem chamou basta. Nunca derruba a cotação (`alarmOwner` não lança).
 */
export async function alarmShipping(payload: Payload, alarm: ShippingAlarm): Promise<void> {
  if (!isStoreLive(process.env)) return
  if (alarm.cause !== 'medidas') {
    const kind = KIND[alarm.cause]
    await alarmOwner(payload, kind, MESSAGE[alarm.cause], { limit: 'shippingAlarm', key: kind })
    return
  }
  const { product, variant } = alarm
  const kind = variant === undefined ? 'produto-sem-medidas' : 'variacao-sem-medidas'
  await alarmOwner(
    payload,
    kind,
    MESSAGE.medidas,
    { limit: 'shippingAlarm', key: `${kind}:${variant ?? product}` },
    { product, ...(variant === undefined ? {} : { variant }) },
  )
}
