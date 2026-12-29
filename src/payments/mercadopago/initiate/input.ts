import { z } from 'zod'

import { cpfSchema } from '@/lib/brFields'
import { clickSchema, contactSchema, deliverySchema } from '@/lib/checkout/contract'
import { SHIPPING_SERVICES } from '@/lib/shipping/services'
import { ROBOT } from '@/lib/turnstileMessages'

import { INSTALLMENTS_UNAVAILABLE } from '../amount'

export const INVALID_INPUT = 'Dados de pagamento inválidos.'
const CARD_DATA = 'Não foi possível ler os dados do cartão. Confira e tente de novo.'
export { ROBOT }
/** Teto dos textos técnicos (token, bandeira, aparelho): acima disso é corpo forjado. */
const ID_MAX = 200
/**
 * A identificação do aparelho, que vira cabeçalho HTTP: de 1 a `ID_MAX` caracteres visíveis de
 * ASCII (sem espaço, quebra de linha, controle nem acento). O formato exato do MP não é
 * documentado: a regra é a do cabeçalho, não a do id.
 */
const DEVICE_ID = new RegExp(`^[\\x21-\\x7E]{1,${ID_MAX}}$`)
/** Token do Turnstile: a Cloudflare garante até 2048 caracteres. */
const TURNSTILE_TOKEN_MAX = 2048
const cardField = z
  .string({ error: CARD_DATA })
  .min(1, { error: CARD_DATA })
  .max(ID_MAX, { error: INVALID_INPUT })
// Sem o campo vira '' (prefault passa pela validação): mensagem do cpfSchema.
const cpfField = cpfSchema.prefault('')
const SHIPPING_KEYS = SHIPPING_SERVICES.map((s) => s.key)

/**
 * O que a tela do checkout manda além do carrinho. Todo erro tem mensagem em PT-BR:
 * as do campo aqui e no contrato do checkout (`contactSchema`, `deliverySchema`), o
 * resto (campo técnico, chave ausente, texto acima do teto) cai em INVALID_INPUT no
 * safeParse.
 */
export const inputSchema = z.object({
  payment: z.discriminatedUnion(
    'method',
    [
      z.object({ method: z.literal('pix') }),
      z.object({
        method: z.literal('card'),
        token: cardField,
        // Nunca 'pix' (corpo forjado): a tentativa de cartão ficaria gravada como Pix e
        // deixaria de contar como cartão em curso (`isCard`).
        paymentMethodID: cardField.refine((id) => id !== 'pix', { error: INVALID_INPUT }),
        installments: z.number({ error: INSTALLMENTS_UNAVAILABLE }),
        // CPF de quem é dono do cartão (pode não ser o comprador).
        holderCpf: cpfField,
      }),
    ],
    { error: 'Forma de pagamento indisponível. Escolha Pix ou cartão.' },
  ),
  // CPF do comprador (contato e nota fiscal). Sem pagador vira {}: mensagem do cpfSchema.
  payer: z.object({ cpf: cpfField }).prefault({}),
  contact: contactSchema,
  delivery: deliverySchema,
  // Frete que a pessoa viu na tela; o servidor recota (`shippingForCharge`) e cobra o dele.
  shipping: z.object({
    service: z.enum(SHIPPING_KEYS, { error: 'Escolha uma opção de entrega.' }),
    seenCents: z.number().int().nonnegative(),
    // Prazo máximo que a tela mostrou: só para avisar se cresceu; nunca cobrado nem gravado.
    seenMaxDays: z.number().int().nonnegative().optional(),
    // O "chega até" que a tela mostrou (`YYYY-MM-DD`): só para avisar se a data andou; nunca
    // cobrado nem gravado. A aba aberta antes deste campo não o manda, e segue só pelos dias.
    seenChegaAte: z.iso.date().optional(),
  }),
  // Total dos produtos que a pessoa viu na tela, sem o desconto do Pix (o `totalCents` do
  // `cartCharge`): diferente do banco, o servidor avisa em vez de cobrar outro valor.
  seenProductsCents: z.number().int().nonnegative(),
  // Sem token = o Turnstile não carregou na tela: a mesma mensagem da conferência.
  turnstileToken: z
    .string({ error: ROBOT })
    .min(1, { error: ROBOT })
    .max(TURNSTILE_TOKEN_MAX, { error: INVALID_INPUT }),
  // Identificação do aparelho (script de segurança do MP): nunca bloqueia. Vai ao cabeçalho
  // `X-Meli-Session-Id` (client.ts): só caracteres visíveis de ASCII, sem espaço nem quebra de
  // linha (P-1709). Inválida ou acima do teto é descartada e o pagamento segue sem ela.
  deviceId: z.string().regex(DEVICE_ID).optional().catch(undefined),
  // O código do clique (UUID da tela): gravado na tentativa, o "Conferir" a acha por ele (G10a-2).
  click: clickSchema,
})

/** O que o `inputSchema` aceita: o cliente do navegador (`Checkout/api.ts`) prova no teste que cabe. */
export type InitiatePaymentInput = z.input<typeof inputSchema>
