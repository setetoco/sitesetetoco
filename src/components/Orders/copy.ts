import { formatCount } from '@/lib/locale'
import type { SituationKey } from '@/lib/order/situation'

// Textos de Meus pedidos e do resumo da Minha conta. Aprovados pelo dono (D-0056).

/** O pedido sem estoque ou pago em dobro: a tela do pedido e a Confirmação (texto do dono). */
export const IN_REVIEW_NOTE = 'Estamos conferindo seu pedido e vamos falar com você.'

/** O pedido devolvido inteiro: a tela do pedido e a Confirmação (texto do dono). */
export const REFUNDED_NOTE =
  'O valor inteiro foi devolvido. No cartão, pode demorar para aparecer na fatura.'

/** O pedido cancelado: a tela do pedido e a Confirmação (texto do dono). */
export const CANCELLED_NOTE =
  'Este pedido foi cancelado. Se o valor ainda não voltou para você, fale com a gente.'

/** Abaixo do selo, na tela do pedido, só onde ele sozinho não explica (texto do dono). */
const SITUATION_NOTES: Partial<Record<SituationKey, string>> = {
  inReview: IN_REVIEW_NOTE,
  refunded: REFUNDED_NOTE,
  cancelled: CANCELLED_NOTE,
}

export const ORDERS_COPY = {
  title: 'Meus pedidos',
  /** O nome do pedido para a cliente: o código curto (decisão 7). */
  orderName: (ref: string) => `Pedido ${ref}`,
  items: (count: number) => (count === 1 ? '1 item' : `${formatCount(count)} itens`),
  /** O que foi comprado, no cartão da lista: o 1º produto e quantos outros (texto do dono). */
  products: (first: string, others: number) =>
    others === 0
      ? first
      : `${first} e mais ${formatCount(others)} ${others === 1 ? 'produto' : 'produtos'}`,
  view: 'Ver pedido',
  /** Item de pedido antigo sem o nome gravado. */
  unnamedItem: 'Item do pedido',
  empty: {
    title: 'Você ainda não fez nenhum pedido',
    text: 'Quando você comprar, seus pedidos aparecem aqui.',
    action: 'Ver produtos',
  },
  pageOf: (page: number, total: number) => `Página ${page} de ${total}`,
  recent: {
    title: 'Últimos pedidos',
    all: 'Ver todos os pedidos',
  },
  /** A tela do pedido (passo 8). */
  detail: {
    back: 'Meus pedidos',
    /** O 404 do pedido: o mesmo título da Confirmação para o pedido que não se acha. */
    notFound: 'Pedido não encontrado',
    /** "Feito em 31 de dezembro de 2026 às 17:24" (texto do dono). */
    placedOn: 'Feito em',
    situationNotes: SITUATION_NOTES,
    print: 'Imprimir pedido',
    itemsTitle: 'Itens',
    quantity: (n: number) => `Quantidade: ${n}`,
    /** Depois do valor da linha, só para o leitor de tela (texto do dono). */
    lineTotal: 'no total',
    summaryTitle: 'Resumo',
    subtotal: 'Subtotal',
    shipping: 'Entrega',
    pixDiscount: 'Desconto Pix',
    discount: 'Desconto',
    interest: 'Juros do parcelamento',
    total: 'Total pago',
    paymentMethod: 'Forma de pagamento',
    pix: 'Pix',
    card: 'Cartão de crédito',
    cardInstallments: (n: number) => `Cartão de crédito em ${n}x`,
    deliveryTitle: 'Entrega',
    recipient: (name: string) => `Para ${name}`,
    cep: (cep: string) => `CEP ${cep}`,
    reference: (text: string) => `Referência: ${text}`,
    range: (text: string) => `${text} após a confirmação`,
    arrival: 'chega até',
  },
  /** A desistência pela loja (passo 9, P-1185). */
  withdraw: {
    title: 'Desistir da compra',
    /** O título depois da desistência (texto do dono). */
    receivedTitle: 'Desistência da compra',
    intro:
      'Você pode desistir da compra em até 7 dias depois de receber o pedido, sem custo de devolução. Devolvemos todo o valor pago, com o frete.',
    open: 'Desistir da compra',
    confirmTitle: 'Quer mesmo desistir deste pedido?',
    confirmText:
      'A desistência vale para o pedido inteiro. Depois de confirmar, respondemos por e-mail para combinar a devolução. Dentro dos 7 dias do recebimento, devolvemos todo o valor pago, com o frete.',
    reasonLegend: 'Motivo (opcional)',
    noReason: 'Prefiro não dizer',
    confirm: 'Confirmar desistência',
    back: 'Voltar',
    /** "Desistência recebida em 15 de dezembro de 2026 às 14:32." (texto do dono). */
    receivedOn: 'Desistência recebida em',
    receivedEmail: 'Vamos enviar a confirmação para o seu e-mail.',
    contact: 'Para desistir ou tirar dúvidas sobre este pedido, fale com a gente:',
    contactFooter:
      'Para desistir ou tirar dúvidas sobre este pedido, fale com a gente pelos contatos no fim da página.',
  },
} as const

/** A forma de pagamento, a mesma na tela do pedido e na Confirmação: o "em 1x" não se escreve. */
export function paymentName(forma: 'pix' | 'card', parcelas: number | null | undefined): string {
  const { pix, card, cardInstallments } = ORDERS_COPY.detail
  return forma === 'pix' ? pix : parcelas && parcelas > 1 ? cardInstallments(parcelas) : card
}

/** O rótulo do desconto, o mesmo nas duas telas: no cartão, sem o "Pix". */
export const discountName = (forma: 'pix' | 'card' | null): string =>
  forma === 'card' ? ORDERS_COPY.detail.discount : ORDERS_COPY.detail.pixDiscount
