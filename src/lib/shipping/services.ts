/**
 * Serviços de entrega que a loja sabe cotar. A chave vai no banco (opção do
 * global "Frete"); o id do Melhor Envio fica só aqui. Uma transportadora nova
 * começa por uma linha aqui e pela marca no painel, e pede mais: o ícone
 * (`SERVICE_ICON`, que o `tsc` cobra) e a opção nova no banco.
 */
export const SHIPPING_SERVICES = [
  { key: 'pac', melhorEnvioId: 1, carrier: 'Correios', name: 'PAC' },
  { key: 'sedex', melhorEnvioId: 2, carrier: 'Correios', name: 'SEDEX' },
] as const

export type ShippingServiceKey = (typeof SHIPPING_SERVICES)[number]['key']

/** Dado de fora (o que o aparelho guardou) só vira serviço da loja se estiver na lista. */
export const isShippingService = (value: unknown): value is ShippingServiceKey =>
  SHIPPING_SERVICES.some(({ key }) => key === value)

/**
 * "Correios PAC": o nome do serviço como as opções de frete, o resumo do pedido e a tela do pedido
 * o mostram.
 */
export function shippingName(service: ShippingServiceKey): string {
  // A chave vem do banco ou do estado, que só aceitam as desta lista: a linha sempre existe.
  const known = SHIPPING_SERVICES.find(({ key }) => key === service)!
  return `${known.carrier} ${known.name}`
}

/** Dias úteis para postar quando o painel não diz outro. */
export const DEFAULT_HANDLING_DAYS = 1

/**
 * Teto dos dias úteis para postar (campo do global "Frete"). O "chega até" conta
 * dia a dia (`addBusinessDays`): sem teto, um número absurdo travaria o servidor.
 */
export const MAX_HANDLING_DAYS = 30
