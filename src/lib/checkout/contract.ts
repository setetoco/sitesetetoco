import { z } from 'zod'

import type { IconName } from '@/components/ui/icon'
import { cepSchema, mobilePhoneSchema } from '@/lib/brFields'
import { BR_STATES, type UfCode } from '@/lib/brStates'
import type { RefusalKind } from '@/lib/checkout/cardMessages'
import type { StoreImageData } from '@/lib/imageUsages'
import { fullNameSchema, hasEmoji, NAME_EMOJI } from '@/lib/nameRule'
import type { ShippingServiceKey } from '@/lib/shipping/services'

/**
 * Formato do checkout que a tela e o servidor conferem igual: endereço de
 * entrega, contato e frete escolhido. Só tipos e Zod, sem nada de servidor
 * (também roda no navegador). Mensagens: as da tela de Entrega (spec, "Textos").
 */

const TEXT_MAX = 80
const NUMBER_MAX = 10
const tooLong = (max: number) => `Use no máximo ${max} caracteres.`

/**
 * O que não se vê sai do texto do endereço, em silêncio (colar do WhatsApp ou de uma planilha
 * traz): a quebra de linha e a tabulação viram espaço; os caracteres de controle e os de
 * formato (largura zero, direção do texto, hífen invisível) saem. A cliente não teria o que
 * corrigir, e eles iriam ao pedido e à etiqueta.
 */
const visible = (value: string) =>
  value.replace(/\r\n|[\n\r\t\u000B\u000C\u0085\u2028\u2029]/g, ' ').replace(/[\p{Cc}\p{Cf}]/gu, '')

const text = (empty: string, max = TEXT_MAX) =>
  z.string().overwrite(visible).trim().min(1, empty).max(max, tooLong(max))
const optionalText = z
  .string()
  .overwrite(visible)
  .trim()
  .max(TEXT_MAX, tooLong(TEXT_MAX))
  .optional()

/** Quem recebe vai à etiqueta como o nome da cliente: sem emoji, solto ou colado (D-0114). */
const recipientText = z
  .string()
  .overwrite(visible)
  .trim()
  .max(TEXT_MAX, tooLong(TEXT_MAX))
  .refine((value) => !hasEmoji(value), NAME_EMOJI)
  .optional()

const UFS: readonly UfCode[] = BR_STATES.map((s) => s.uf)

export const deliverySchema = z.object({
  postalCode: cepSchema,
  street: text('Digite a rua.'),
  // "S/N" quando não há número (botão "Sem número" da tela).
  number: text('Obrigatório.', NUMBER_MAX),
  complement: optionalText,
  district: text('Digite o bairro.'),
  city: text('Digite a cidade.'),
  state: z.enum(UFS, { error: 'Selecione.' }),
  recipient: recipientText,
  reference: optionalText,
})

export const contactSchema = z.object({
  name: fullNameSchema,
  phone: mobilePhoneSchema,
})

export type CheckoutDelivery = z.infer<typeof deliverySchema>
export type CheckoutContact = z.infer<typeof contactSchema>

/**
 * Só os campos que o schema conhece (as chaves saem dele, sem lista à parte): o
 * que vier a mais no objeto, como um CPF de carona, fica fora. É o filtro de tudo
 * que sai da memória da tela: o que é gravado no navegador e o que vai ao servidor.
 */
export function knownFields<S extends z.ZodObject, T extends object>(
  schema: S,
  value: T,
): Known<S, T>
export function knownFields<S extends z.ZodObject, T extends object>(
  schema: S,
  value: T | null,
): Known<S, T> | null
export function knownFields(schema: z.ZodObject, value: object | null) {
  return (
    value &&
    Object.fromEntries(Object.entries(value).filter(([key]) => Object.hasOwn(schema.shape, key)))
  )
}

/** O objeto só com as chaves que o schema conhece, com os tipos que ele já tinha. */
type Known<S extends z.ZodObject, T> = Pick<T, Extract<keyof T, keyof S['shape']>>

/**
 * O código de um clique em "Pagar" ou "Gerar código Pix" (`crypto.randomUUID` na tela): vai
 * ao `initiate`, fica na tentativa, e o "Conferir" pergunta por ele (`POST /checkout/tentativa`).
 * Fora do formato de UUID, recusado.
 */
export const clickSchema = z.uuid()

/**
 * O carrinho que não é o da conta logada, ou de convidado, ou a conta sem o papel de cliente
 * (D-0051): atualizar a página abre o carrinho da conta (o de convidado já foi juntado a ele no
 * login). O servidor responde com ela; a tela, também no 404 do plugin, que não acha o carrinho.
 */
export const NOT_YOURS_CART =
  'Este carrinho não é o da sua conta. Atualize a página para continuar.'

/**
 * A resposta do "Conferir" (`POST /checkout/tentativa`): a tentativa daquele clique (a
 * referência, para a tela acompanhar pelo estado da compra), o carrinho já pago por outra
 * tentativa (a tela vai à Confirmação dela) ou nenhum desses. Nada do pagador nem do cartão.
 */
export type CheckoutAttempt =
  | { estado: 'encontrada'; reference: string }
  /** O carrinho já foi pago (ex.: o Pix aprovado): a referência da tentativa paga. */
  | { estado: 'comprado'; reference: string }
  | { estado: 'nenhuma' }

/**
 * A resposta do pagamento anterior (`POST /checkout/anterior`, P-1112), depois do 503
 * `conferindo_anterior` do pagamento: o carrinho já foi pago (a referência da tentativa que o
 * comprou: a tela vai à Confirmação dela), ainda há tentativa que pode cobrar (a tela segue sem
 * botão de pagar) ou pode pagar. Nada do pagador nem do cartão.
 */
export type CheckoutPrevious =
  { estado: 'comprado'; reference: string } | { estado: 'conferindo' } | { estado: 'livre' }

/** Frete cobrado: serviço, valor em centavos e prazo em dias úteis (da cotação do servidor). */
export type CheckoutShipping = {
  service: ShippingServiceKey
  cents: number
  minDays: number
  maxDays: number
}

/** O problema do pedido pago que a Confirmação mostra (`CheckoutStatus['situacao']`). */
const CHECKOUT_SITUATIONS = [
  'em_analise',
  'devolvido_em_parte',
  'contestado',
  'desistencia',
] as const
export type CheckoutSituation = (typeof CHECKOUT_SITUATIONS)[number]

export const isCheckoutSituation = (value: unknown): value is CheckoutSituation =>
  typeof value === 'string' && (CHECKOUT_SITUATIONS as readonly string[]).includes(value)

/**
 * Estado da compra pela referência da tentativa (`GET /checkout/estado?ref=`): só o
 * que a tela precisa. Nada pessoal: do cliente, só o primeiro nome e a cidade/UF.
 * `aguardando` também cobre o pagamento aprovado com o pedido ainda não criado. O Pix pendente
 * com a leitura do Mercado Pago falhando (ou ainda no ar) não tem estado: a rota responde 503 (P-2487).
 */
export type CheckoutStatus = {
  /**
   * `sem_cobranca`: a tentativa sem resposta fechada porque o Mercado Pago não tinha nada dela
   * depois da espera do servidor (não é recusa; decisão do dono, 07/12/2026).
   * `gerando`: o Pix criado sem código, que o Mercado Pago ainda gera (P-1106); nada a pagar
   * ainda, e o código vem no `aguardando` com o `pix`.
   * `conferindo`: o dinheiro pode ter entrado e a loja confere à mão (aprovado sem pedido, valor
   * diferente: D-0045), ou o Pix pendente de um carrinho já comprado por outra tentativa ou com
   * dinheiro de outra ainda sem pedido; nunca a promessa do número do pedido (item 2.2 da
   * auditoria de 17/12/2026).
   * `devolvido`: o valor inteiro do pagamento voltou à cliente: a compra sem pedido, ou o pedido
   * devolvido inteiro (a situação "Pagamento devolvido" de Meus pedidos, `orderSituation`).
   */
  estado:
    | 'aguardando'
    | 'gerando'
    | 'conferindo'
    | 'pago'
    | 'em_analise'
    | 'recusado'
    | 'expirado'
    | 'cancelado'
    | 'devolvido'
    | 'sem_cobranca'
  /**
   * Só no `cancelado` e no `expirado` de um Pix cujo carrinho foi comprado por outra tentativa da
   * mesma conta: a referência dela, e a tela abre a Confirmação da compra que pagou.
   */
  compra?: string
  /**
   * Como a cliente chama o pedido: o código curto (`orderRefOf`); o id em texto só no pedido sem
   * código (dev). No `pago`, e no `devolvido` e no `cancelado` do pedido devolvido inteiro ou
   * cancelado depois de pago (o carrinho foi comprado).
   */
  pedido?: string
  /**
   * Só no `pago` cujo pedido tem um problema que Meus pedidos mostra (`orderSituation`): sem
   * estoque ou pago em dobro (`em_analise`, "Em análise pela loja"), parte devolvida, contestado
   * ou desistência já pedida. A Confirmação não promete a chegada; sem o campo, o pedido segue
   * normal.
   */
  situacao?: CheckoutSituation
  /**
   * Só no `recusado`: a categoria do motivo (P-1132), nunca o `status_detail` cru, e a forma da
   * tentativa, para a Confirmação escolher o texto.
   */
  recusa?: RefusalKind
  forma?: 'pix' | 'card'
  /**
   * Só no `recusado` do cartão: o cartão está pausado agora pelo teto de recusas (D-0044), sem o
   * prazo (D-0054). A recusa tardia que pausou chega à tela por aqui.
   */
  cartaoPausado?: true
  /**
   * Só no `aguardando` de um Pix pendente: o QR, a validade, o valor e, da entrega, só o
   * primeiro nome de quem recebe (ou de quem comprou) e a cidade/UF (a tentativa anterior ao
   * checkout não os tem).
   */
  pix?: {
    qrCode: string
    qrCodeBase64: string
    expiresAt: string
    totalCents: number
    /**
     * Nunca vem do servidor: a tela o põe quando o relógio do aparelho difere (`expiresAt` passa
     * ao do aparelho), com a validade como o servidor a deu, para o "Vale até" (`api.ts`).
     */
    serverExpiresAt?: string
    primeiroNome?: string
    cidade?: string
    uf?: string
  }
  resumo?: {
    /**
     * `variante`: o nome da variação gravado na compra (decisão 4 da parte 5). `foto` e `icone`:
     * a foto da variação no produto de agora e o desenho da categoria, como na tela do pedido
     * (`orderItemsOf`); sem produto à vista, ou sem foto, ausentes.
     */
    itens: {
      title: string
      variante?: string
      quantity: number
      unitCents: number
      foto?: StoreImageData
      icone?: IconName
    }[]
    /** A soma dos itens ao preço de tabela (sem o desconto do Pix): o Subtotal. */
    subtotalCents: number
    /** O frete do pedido, cheio. */
    freteCents: number
    /** Itens + frete − o valor pago (o desconto do Pix; 0 no cartão). */
    descontoCents: number
    /** Juros do parcelamento do Mercado Pago (`paidTotalOf`); 0 sem juros. */
    jurosCents: number
    /** O total pago: itens + frete − desconto + juros. */
    totalCents: number
    forma: 'pix' | 'card'
    /** Só no cartão parcelado (2 ou mais): "Cartão de crédito em Nx", como a tela do pedido. */
    parcelas?: number
    /** O serviço de entrega gravado (PAC ou SEDEX); pedido sem ele, ausente. */
    servico?: ShippingServiceKey
    /** O primeiro nome de quem recebe; sem ele gravado, o de quem comprou. */
    primeiroNome: string
    cidade: string
    uf: string
    prazoMin: number
    prazoMax: number
    /** O "chega até": `YYYY-MM-DD`, dia de São Paulo (data do pedido + `prazoMax` dias úteis). */
    chegaAte: string
  }
}
