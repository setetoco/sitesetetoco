import type { PayloadRequest } from 'payload'

import { addressMatchesCep } from '@/lib/checkout/address'
import type { CheckoutDelivery, CheckoutShipping } from '@/lib/checkout/contract'
import { shippingChange, shippingHolds } from '@/lib/checkout/pendingValidity'
import { formatBRL, saoPauloDayKey } from '@/lib/locale'
import { addBusinessDays } from '@/lib/shipping/deliveryDate'
import { arrival } from '@/lib/shipping/deliveryText'
import { UNAVAILABLE } from '@/lib/shipping/messages'
import { type QuoteDeps, type QuoteItem, quoteCart } from '@/lib/shipping/quote'
import type { ShippingServiceKey } from '@/lib/shipping/services'
import { PaymentError } from '@/payments/mercadopago/amount'

const GONE = 'Esta forma de envio não está mais disponível para o seu CEP. Escolha outra.'
const ADDRESS = 'A cidade e o estado não batem com o CEP. Confira.'
const ITEMS = 'Algum item do carrinho mudou. Volte ao carrinho para conferir.'

/**
 * O prazo de um frete gravado numa tentativa, nos nomes da cotação, com o "chega até" contado de
 * hoje (como na cotação): o que o Pix gerado e o reaberto mandam à tela, que o grava (o resumo
 * mostra o prazo que o Pix promete, e o Pix reaberto confere o prazo visto com o dele).
 */
export const shippingDays = ({ minDays, maxDays }: { minDays: number; maxDays: number }) => ({
  prazoMin: minDays,
  prazoMax: maxDays,
  chegaAte: saoPauloDayKey(addBusinessDays(new Date(), maxDays)),
})

/**
 * O frete que o pagamento cobra (spec do checkout, Servidor 3 e 9): recotado
 * aqui com o CEP do endereço e os itens do carrinho lidos do banco, em modo
 * estrito (todo item cobrado precisa ser cotado). Recusa com `PaymentError`
 * (`code` para a tela reagir), sem gravar nada: linha que o servidor não vende
 * → 409 `itens`; Melhor Envio fora (mesmo com o CEP fora do ViaCEP) → 503 `frete_fora`; cidade/UF diferentes das
 * do ViaCEP → 400 `endereco_cep`; serviço que sumiu (ou CEP que ninguém atende)
 * → 409 `frete_indisponivel`; valor diferente do visto, ou prazo máximo maior que o
 * visto (decisão do dono, 07/12/2026) → 409 `frete_mudou` com
 * `details: { cents, prazoMin, prazoMax, chegaAte }` (o preço e o prazo da cotação nova,
 * para a tela mostrar os dois antes do "Confirmar"). O prazo visto só serve para essa
 * comparação, a favor do cliente: o cobrado e o devolvido são sempre os desta cotação.
 * Nenhum dado do cliente em log ou mensagem.
 */
export async function shippingForCharge(
  req: PayloadRequest,
  input: {
    delivery: Pick<CheckoutDelivery, 'postalCode' | 'city' | 'state'>
    shipping: { service: ShippingServiceKey; seenCents: number; seenMaxDays?: number }
    items: QuoteItem[]
  },
  deps: QuoteDeps,
): Promise<CheckoutShipping> {
  const quote = await quoteCart(
    req.payload,
    { cep: input.delivery.postalCode, itens: input.items },
    deps,
    { strict: true },
  )
  if (!quote.ok) {
    if (quote.erro === 'itens') throw new PaymentError(ITEMS, 409, { code: 'itens' })
    if (quote.erro === 'indisponivel') {
      throw new PaymentError(UNAVAILABLE, 503, { code: 'frete_fora' })
    }
    // `naoEncontrado`: o ViaCEP não conhece o CEP e nenhum serviço do Melhor Envio o atende.
    throw new PaymentError(GONE, 409, { code: 'frete_indisponivel' })
  }
  if (!addressMatchesCep(quote.body.local, input.delivery)) {
    throw new PaymentError(ADDRESS, 400, { code: 'endereco_cep' })
  }
  const option = quote.body.opcoes.find(({ servico }) => servico === input.shipping.service)
  if (!option) throw new PaymentError(GONE, 409, { code: 'frete_indisponivel' })

  const cents = option.precoCentavos
  // Centavos inteiros, de 0 para cima, antes de somar ao total (um número enorme
  // da cotação viraria valor quebrado no Mercado Pago).
  if (!Number.isSafeInteger(cents) || cents < 0) {
    req.payload.logger.error({
      msg: 'Frete: valor cotado fora do formato',
      service: option.servico,
    })
    throw new PaymentError(UNAVAILABLE, 503, { code: 'frete_fora' })
  }
  // A regra da validade do pagamento pendente (P-1113): o frete que a tela mostra diante da
  // recotação de agora (o serviço já é o mesmo).
  const seen = {
    service: option.servico,
    cents: input.shipping.seenCents,
    maxDays: input.shipping.seenMaxDays,
  }
  const quoted = { service: option.servico, cents, maxDays: option.prazoMax }
  if (!shippingHolds(seen, quoted)) {
    const { price: priceChanged, later: arrivesLater } = shippingChange(seen, quoted)
    // Textos do dono (07/12/2026). O mês abreviado já termina em ponto ("dez."): ele mesmo
    // fecha a frase, sem um segundo ponto.
    const day = arrival(option.chegaAte).replace(/\.$/, '')
    const message = !priceChanged
      ? `O prazo de entrega mudou: chega até ${day}. Confira e confirme.`
      : arrivesLater
        ? `O frete mudou para ${formatBRL(cents)} e agora chega até ${day}. Confira o novo total e confirme.`
        : `O frete mudou para ${formatBRL(cents)}. Confira o novo total e confirme.`
    throw new PaymentError(message, 409, {
      code: 'frete_mudou',
      details: {
        cents,
        prazoMin: option.prazoMin,
        prazoMax: option.prazoMax,
        chegaAte: option.chegaAte,
      },
    })
  }
  return { service: option.servico, cents, minDays: option.prazoMin, maxDays: option.prazoMax }
}
