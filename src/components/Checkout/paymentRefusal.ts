import { z } from 'zod'

import { formatBRL } from '@/lib/locale'

import type { InitiateOutcome } from './api'
import type { DeliveryRefusalTarget } from './CheckoutState'

/** Os textos do anti-robô (o recusado e o que nem carregou), os mesmos dos formulários. */
export { BLOCKED, ROBOT } from '@/lib/turnstileMessages'
/**
 * O total dos produtos mudou sem o servidor dizer (o carrinho mudado em outra aba com o código
 * Pix na tela): texto do dono (07/12/2026), com o total da forma à vista (`totalCents`), como a
 * frase do frete.
 */
export const productsChangedMessage = (totalCents: number) =>
  `O valor dos produtos mudou. O novo total é ${formatBRL(totalCents)}. Confira e confirme.`
/** O texto genérico do cliente do pagamento (`api.ts`). */
export const GENERIC = 'Não foi possível iniciar o pagamento. Tente de novo.'
/** O cartão em envio: no painel dele que voltou à tela e no do Pix (um pagamento por vez). */
export const CARD_SENDING = 'Seu pagamento com cartão está sendo enviado. Aguarde a resposta.'
/** A mesma do servidor (`previousAttempts.ts`): uma tentativa sendo confirmada. */
export const CONFIRMING = 'Seu pagamento está sendo confirmado. Não pague de novo.'
/**
 * O cartão desta compra em análise há mais de 48 h, que não barra mais um pagamento novo (D-0107):
 * a volta ao Pagamento o diz acima das formas. Texto 2a do dono (item 5 da revisão da etapa 11).
 */
export const CARD_RELEASED =
  'Seu pagamento com cartão ainda está em análise no Mercado Pago. Se pagar de outro jeito e os dois forem aprovados, devolvemos um deles.'
/**
 * O cartão aprovado, enquanto a Confirmação abre (B1): o formulário não volta. Texto 1 do dono
 * (item 5 da revisão da etapa 11).
 */
export const CARD_APPROVED = 'Pagamento aprovado. Abrindo o seu pedido…'
/** Textos do G10a-2, aprovados pelo dono (03 e 07/12/2026). */
/** O "Pagar" do cartão sem resposta: não se sabe se cobrou (com "Conferir", nunca o Brick). */
export const LOST = 'Não conseguimos confirmar se o pagamento passou. Não pague de novo.'
/** O "Conferir" não achou a tentativa do clique até o servidor não poder mais criá-la (`attemptCheck.ts`). */
export const NOT_FOUND = 'Não encontramos pagamento nesta compra. Você pode tentar de novo.'
/**
 * A tentativa fechada sem nada no Mercado Pago (`sem_cobranca`): não é recusa (texto do dono,
 * 07/12/2026).
 */
export const NOT_CHARGED =
  'Não encontramos cobrança deste pagamento. Você pode tentar de novo com o cartão ou pagar com Pix.'
/**
 * O Cartão esperava uma tentativa anterior (a do 409: outro clique, o Pix ou outra aba) e ela
 * acabou sem cobrar: este cartão nunca foi recusado (texto do dono, 07/12/2026).
 */
export const EARLIER_NOT_DONE =
  'O pagamento anterior não foi concluído. Você pode pagar com o cartão ou com Pix.'
/**
 * O mesmo no Pix: a tentativa anterior que o servidor indicou acabou sem cobrar, e nenhum código
 * Pix desta tela foi recusado (texto do dono, 07/12/2026).
 */
export const EARLIER_NOT_DONE_PIX =
  'O pagamento anterior não foi concluído. Você pode gerar um código Pix ou pagar com o cartão.'
/**
 * O banco pediu a confirmação da compra (o desafio do 3DS, D-0039): a página dele vem logo
 * abaixo. Texto do dono (lote da parte 4, D-0054).
 */
export const CHALLENGE =
  'Seu banco pediu uma confirmação desta compra. Siga os passos abaixo para concluir o pagamento.'
/** O envio que passa de `SLOW_SEND_MS`. */
export const STILL_PROCESSING = 'Ainda processando. Não feche esta página.'
/** Quando o envio sem resposta passa a mostrar o `STILL_PROCESSING`. */
export const SLOW_SEND_MS = 10_000
/**
 * Quanto a recusa lida sem mover o foco espera para entrar no aviso: o painel que monta com ela
 * (a volta ao Pix pela escolha da forma) desenha a região viva vazia antes, e o leitor de tela só
 * lê o que muda numa região que ele já conhece (Formulários 6).
 */
export const UNFOCUSED_SAY_MS = 100
/**
 * Por quanto tempo a tela confere uma tentativa "sendo confirmada" ou "em andamento" (decisão
 * do dono, 07/12/2026: 2 min 30 s, no Pix e no Cartão): mais que os 2 min que o servidor espera
 * antes de conferir a tentativa anterior (`PREVIOUS_ATTEMPT_GRACE_MS`), com folga. Sem notícia
 * no fim, no Cartão: `LOST` e "Conferir" (nunca "tente de novo").
 */
export const CONFIRMING_WAIT_MS = 150_000

/**
 * O que a tela faz com a recusa do `initiate` (o Pix e o Cartão leem a mesma; o efeito de
 * cada caso fica no painel):
 * - `confirm`: o frete (`shipping`) ou o total dos produtos (`products`) mudou para `cents`;
 *   a tela mostra o valor novo e pede "Confirmar" antes de cobrar. No frete, `days` é o
 *   prazo da cotação nova, quando o servidor o mandou inteiro (senão a tela segue com o
 *   prazo que tinha);
 * - `delivery`: volta à Entrega, com a mensagem no lugar a corrigir (`target`): a forma de
 *   envio que sumiu ou não foi confirmada, no cartão "Forma de envio"; a cidade ou a UF que
 *   não batem com o CEP, no campo que o servidor apontou (sem ele, a Cidade);
 * - `bought`: o carrinho já comprado por uma compra da própria conta (409 sem código, com a
 *   referência dela em `details`, só a da conta dona: D-0093): a Confirmação dela;
 * - `cart`: os itens (estoque, preço) ou o carrinho já comprado sem a compra à vista (409 sem
 *   código); o painel lê o carrinho de novo, e o comprado sai do navegador (`PurchasedCartWatch`);
 * - `wait`: o pagamento anterior está sendo confirmado (`confirmando`);
 * - `ongoing`: a tentativa anterior ainda sem resposta (`em_andamento`);
 * - `generating`: um Pix desta compra criado sem código, que o Mercado Pago ainda gera
 *   (`pix_gerando`, P-1106): a mensagem do servidor ("…ainda está sendo gerado. Aguarde um
 *   instante e tente de novo."), nunca o "sendo confirmado";
 * - `lost`: a resposta se perdeu (`InitiateOutcome.lost`): não se sabe se o pagamento foi
 *   criado; o Cartão pede "Conferir", o Pix pode tentar de novo (o QR nunca foi visto);
 * - `paused`: o cartão pausado pelo teto de recusas (`cartao_pausado`; D-0044, com os
 *   números da D-0057): o Cartão tira o formulário e a mensagem manda ao Pix;
 * - `login`: sem login no servidor (a sessão caiu: o e-mail trocado ou a saída noutro
 *   aparelho, D-0052): a tela tira a conta da memória e volta à Entrega, que pede o login;
 * - `previous`: a tentativa anterior não confirmada (o 503 `conferindo_anterior`, P-1112): sem
 *   botão de pagar, a tela consulta o pagamento anterior (`/checkout/anterior`) com a mensagem
 *   do servidor;
 * - `retry`: o resto (Turnstile, frete fora, 503; e `conta`, o carrinho que não é o da conta
 *   logada, cuja mensagem pede para atualizar a página).
 * Em `wait`, `ongoing` e `generating`, `reference` é a tentativa em curso que o servidor
 * indicou (a tela espera por ela), quando ele a mandou.
 */
export type PaymentRefusal =
  | {
      action: 'confirm'
      changed: 'shipping' | 'products'
      cents: number
      days?: ShippingDays
      message: string
    }
  | { action: 'delivery'; target: DeliveryRefusalTarget; message: string }
  | {
      action: 'cart' | 'retry' | 'lost' | 'login' | 'paused' | 'previous'
      message: string
    }
  | { action: 'wait' | 'ongoing' | 'generating'; message: string; reference?: string }
  | { action: 'bought'; message: string; reference: string }

/** O prazo de uma cotação, nos nomes do estado do checkout (`CheckoutState`). */
export type ShippingDays = { minDays: number; maxDays: number; chegaAte: string }

const isDays = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

/**
 * O prazo que o servidor mandou (`details` do `frete_mudou`, `days` do Pix reaberto): inteiro
 * (dias de 0 para cima, em ordem, e o dia) ou nada.
 */
export const daysOf = (details: Record<string, unknown> | undefined): { days?: ShippingDays } => {
  const { prazoMin, prazoMax, chegaAte } = details ?? {}
  if (!isDays(prazoMin) || !isDays(prazoMax) || prazoMin > prazoMax) return {}
  // Um dia que existe, como o estado gravado exige (`CheckoutState`): outro apagaria a Entrega no F5.
  if (typeof chegaAte !== 'string' || !z.iso.date().safeParse(chegaAte).success) return {}
  return { days: { minDays: prazoMin, maxDays: prazoMax, chegaAte } }
}

/** Os centavos do `details` do 409: inteiro de 0 para cima, ou `null`. */
const centsOf = (details: Record<string, unknown> | undefined): number | null => {
  const cents = details?.cents
  return typeof cents === 'number' && Number.isSafeInteger(cents) && cents >= 0 ? cents : null
}

/** A referência da tentativa em curso no `details`: texto não vazio, ou nada. */
const referenceOf = (details: Record<string, unknown> | undefined): { reference?: string } => {
  const reference = details?.reference
  return typeof reference === 'string' && reference !== '' ? { reference } : {}
}

export function paymentRefusal({
  status,
  code,
  message,
  details,
  lost,
}: Extract<InitiateOutcome, { ok: false }>): PaymentRefusal {
  if (lost) return { action: 'lost', message }
  const cents = centsOf(details)
  if ((code === 'frete_mudou' || code === 'total_mudou') && cents !== null) {
    if (code === 'total_mudou') return { action: 'confirm', changed: 'products', cents, message }
    return { action: 'confirm', changed: 'shipping', cents, ...daysOf(details), message }
  }
  if (code === 'frete_indisponivel' || code === 'frete_nao_confirmado')
    return { action: 'delivery', target: 'shipping', message }
  if (code === 'endereco_cep')
    return { action: 'delivery', target: details?.campo === 'state' ? 'state' : 'city', message }
  if (status === 409 && !code) {
    const { reference } = referenceOf(details)
    if (reference) return { action: 'bought', message, reference }
  }
  if (code === 'itens' || (status === 409 && !code)) return { action: 'cart', message }
  if (code === 'login') return { action: 'login', message }
  if (code === 'cartao_pausado') return { action: 'paused', message }
  if (code === 'confirmando') return { action: 'wait', message, ...referenceOf(details) }
  if (code === 'em_andamento') return { action: 'ongoing', message, ...referenceOf(details) }
  if (code === 'pix_gerando') return { action: 'generating', message, ...referenceOf(details) }
  if (code === 'conferindo_anterior') return { action: 'previous', message }
  return { action: 'retry', message }
}
