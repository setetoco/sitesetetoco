import type { PayloadRequest } from 'payload'

import { cepMismatch } from '@/lib/checkout/address'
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
const UNCONFIRMED =
  'Não conseguimos confirmar esta forma de envio agora. Confira as opções e escolha de novo.'
const ITEMS = 'Algum item do carrinho mudou. Volte ao carrinho para conferir.'

/** O `details` do `endereco_cep`: o campo da Entrega a corrigir. */
type AddressDetails = { campo: 'city' | 'state' }

/** O `details` do `frete_mudou`: o preço e o prazo da cotação nova. */
type ShippingDetails = { cents: number; prazoMin: number; prazoMax: number; chegaAte: string }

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
 * do ViaCEP ou, sem a cidade dele, UF que não é a da faixa do CEP (`cepMismatch`) → 400
 * `endereco_cep` com `details: { campo }`, o campo da Entrega a corrigir; serviço que sumiu (ou CEP que ninguém atende)
 * → 409 `frete_indisponivel`; serviço escolhido que o Melhor Envio devolveu com aviso de erro ou
 * fora do formato, numa resposta com alguma opção válida ou só com avisos → 409
 * `frete_nao_confirmado` (a loja não sabe o motivo, e não culpa o CEP: a Entrega cota de novo e
 * mostra o que existe; sem nada válido e com linha fora do formato é o `frete_fora`); valor diferente do visto, prazo máximo maior que o
 * visto (decisão do dono, 07/12/2026) ou "chega até" depois do visto (D-0103: os mesmos dias
 * úteis contados de outro dia dão outra data) → 409 `frete_mudou` com
 * `details: { cents, prazoMin, prazoMax, chegaAte }` (o preço e o prazo da cotação nova,
 * para a tela mostrar os dois antes do "Confirmar"). O prazo e a data vistos só servem para essa
 * comparação, a favor do cliente: o cobrado e o devolvido são sempre os desta cotação.
 * Toda recusa deixa o código no log. Nenhum dado do cliente em log; a frase do `endereco_cep`
 * leva a cidade ou o estado do CEP (do ViaCEP ou da faixa), nunca o que a cliente digitou.
 */
export async function shippingForCharge(
  req: PayloadRequest,
  input: {
    delivery: Pick<CheckoutDelivery, 'postalCode' | 'city' | 'state'>
    shipping: {
      service: ShippingServiceKey
      seenCents: number
      seenMaxDays?: number
      /** O "chega até" que a tela mostrou, `YYYY-MM-DD`. */
      seenChegaAte?: string
    }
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
  /** A recusa, com o código no log: sem ele, a cliente parada no Pagamento não deixa rastro. */
  const refuse = (
    message: string,
    status: number,
    code: string,
    details?: ShippingDetails | AddressDetails,
  ) => {
    req.payload.logger.info({ msg: 'Pagamento: frete recusado', code })
    return new PaymentError(message, status, { code, ...(details ? { details } : {}) })
  }
  /** O serviço escolhido não está entre as opções: sumiu, ou veio sem confirmação. */
  const missing = (unconfirmed: ShippingServiceKey[]) =>
    unconfirmed.includes(input.shipping.service)
      ? refuse(UNCONFIRMED, 409, 'frete_nao_confirmado')
      : refuse(GONE, 409, 'frete_indisponivel')

  if (!quote.ok) {
    if (quote.erro === 'itens') throw refuse(ITEMS, 409, 'itens')
    if (quote.erro === 'indisponivel') throw refuse(UNAVAILABLE, 503, 'frete_fora')
    // `naoEncontrado`: o ViaCEP não conhece o CEP e o Melhor Envio não devolveu opção nenhuma.
    throw missing(quote.unconfirmed)
  }
  const mismatch = cepMismatch(quote.body.local, input.delivery)
  if (mismatch) throw refuse(mismatch.message, 400, 'endereco_cep', { campo: mismatch.field })
  const option = quote.body.opcoes.find(({ servico }) => servico === input.shipping.service)
  if (!option) throw missing(quote.unconfirmed)

  const cents = option.precoCentavos
  // Centavos inteiros, acima de zero (a loja não tem frete grátis, D-0066), antes de somar ao
  // total (um número enorme da cotação viraria valor quebrado no Mercado Pago).
  if (!Number.isSafeInteger(cents) || cents <= 0) {
    req.payload.logger.error({
      msg: 'Frete: valor cotado fora do formato',
      service: option.servico,
    })
    throw refuse(UNAVAILABLE, 503, 'frete_fora')
  }
  // A regra da validade do pagamento pendente (P-1113): o frete que a tela mostra diante da
  // recotação de agora (o serviço já é o mesmo).
  const seen = {
    service: option.servico,
    cents: input.shipping.seenCents,
    maxDays: input.shipping.seenMaxDays,
  }
  const quoted = { service: option.servico, cents, maxDays: option.prazoMax }
  // A data vista é conferida só aqui, nunca no Pix reaberto (`shippingHolds`): lá, um Pix gerado
  // às 23h50 cairia à meia-noite (D-0042, D-0069). Dias `YYYY-MM-DD` comparam como texto.
  const seenDay = input.shipping.seenChegaAte
  const laterDay = seenDay !== undefined && option.chegaAte > seenDay
  if (!shippingHolds(seen, quoted) || laterDay) {
    const change = shippingChange(seen, quoted)
    const priceChanged = change.price
    const arrivesLater = change.later || laterDay
    // Textos do dono (07/12/2026). O mês abreviado já termina em ponto ("dez."): ele mesmo
    // fecha a frase, sem um segundo ponto.
    const day = arrival(option.chegaAte).replace(/\.$/, '')
    const message = !priceChanged
      ? `O prazo de entrega mudou: chega até ${day}. Confira e confirme.`
      : arrivesLater
        ? `O frete mudou para ${formatBRL(cents)} e agora chega até ${day}. Confira o novo total e confirme.`
        : `O frete mudou para ${formatBRL(cents)}. Confira o novo total e confirme.`
    throw refuse(message, 409, 'frete_mudou', {
      cents,
      prazoMin: option.prazoMin,
      prazoMax: option.prazoMax,
      chegaAte: option.chegaAte,
    })
  }
  return { service: option.servico, cents, minDays: option.prazoMin, maxDays: option.prazoMax }
}
