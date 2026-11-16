import type { SHIPPING_SERVICES, ShippingServiceKey } from '@/lib/shipping/services'

/**
 * Contrato da rota `POST /carrinho/frete` (src/app/(app)/carrinho/frete/route.ts):
 * só tipos, sem código. O carrinho (navegador) lê daqui; `quote.ts`, que lê o
 * banco e chama o Melhor Envio e o ViaCEP, fica só no servidor
 * (tests/int/shipping-secrets.int.spec.ts segue os imports, de tipo inclusive).
 */

type KnownService = (typeof SHIPPING_SERVICES)[number]

/** Uma linha do carrinho na cotação: só ids e quantidade (preço e peso vêm do banco). */
export type QuoteItem = { produto: number; variacao?: number; quantidade: number }

/** Uma opção de entrega para o cliente, com o prazo já somado aos dias para postar. */
export type ShippingOption = {
  servico: ShippingServiceKey
  transportadora: KnownService['carrier']
  nome: KnownService['name']
  precoCentavos: number
  prazoMin: number
  prazoMax: number
  /** Dia de chegada no calendário de São Paulo, `YYYY-MM-DD`. */
  chegaAte: string
}

/**
 * Resposta 200: a cidade (ViaCEP; `null` se ele não respondeu), os dias para postar e as opções
 * por preço. Rua e bairro só quando o ViaCEP os tem: a Entrega os preenche, o carrinho ignora.
 */
export type QuoteBody = {
  local: { cidade: string; uf: string; rua?: string; bairro?: string } | null
  diasPostagem: number
  opcoes: ShippingOption[]
}
