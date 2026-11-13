/**
 * Serviços de entrega que a loja sabe cotar. A chave vai no banco (opção do
 * global "Frete"); o id do Melhor Envio fica só aqui. Ligar uma transportadora
 * nova = acrescentar uma linha aqui e marcar no painel.
 */
export const SHIPPING_SERVICES = [
  { key: 'pac', melhorEnvioId: 1, carrier: 'Correios', name: 'PAC' },
  { key: 'sedex', melhorEnvioId: 2, carrier: 'Correios', name: 'SEDEX' },
] as const

export type ShippingServiceKey = (typeof SHIPPING_SERVICES)[number]['key']

/** Dias úteis para postar quando o painel não diz outro. */
export const DEFAULT_HANDLING_DAYS = 1
