import { z } from 'zod'

import { cepSchema, mobilePhoneSchema } from '@/lib/brFields'
import { BR_STATES, type UfCode } from '@/lib/brStates'
import type { ShippingServiceKey } from '@/lib/shipping/services'

/**
 * Formato do checkout que a tela e o servidor conferem igual: endereço de
 * entrega, contato e frete escolhido. Só tipos e Zod, sem nada de servidor
 * (também roda no navegador). Mensagens: as da tela de Entrega (spec, "Textos").
 */

const TEXT_MAX = 80
const NUMBER_MAX = 10
const tooLong = (max: number) => `Use no máximo ${max} caracteres.`

const text = (empty: string, max = TEXT_MAX) =>
  z.string().trim().min(1, empty).max(max, tooLong(max))
const optionalText = z.string().trim().max(TEXT_MAX, tooLong(TEXT_MAX)).optional()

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
  recipient: optionalText,
  reference: optionalText,
})

const NAME = 'Digite seu nome e sobrenome.'

export const contactSchema = z.object({
  name: z
    .string()
    .trim()
    .max(TEXT_MAX, tooLong(TEXT_MAX))
    .refine((value) => value.length >= 3 && value.split(/\s+/).length >= 2, NAME),
  phone: mobilePhoneSchema,
})

export type CheckoutDelivery = z.infer<typeof deliverySchema>
export type CheckoutContact = z.infer<typeof contactSchema>

/** Frete cobrado: serviço, valor em centavos e prazo em dias úteis (da cotação do servidor). */
export type CheckoutShipping = {
  service: ShippingServiceKey
  cents: number
  minDays: number
  maxDays: number
}

/**
 * Estado da compra pela referência da tentativa (`GET /checkout/estado?ref=`): só o
 * que a tela precisa. Nada pessoal: do cliente, só o primeiro nome e a cidade/UF.
 * `aguardando` também cobre o pagamento aprovado com o pedido ainda não criado.
 */
export type CheckoutStatus = {
  estado: 'aguardando' | 'pago' | 'em_analise' | 'recusado' | 'expirado' | 'cancelado'
  pedido?: number
  statusDetail?: string
  pix?: { qrCode: string; qrCodeBase64: string; expiresAt: string }
  resumo?: {
    itens: { title: string; quantity: number; unitCents: number }[]
    totalCents: number
    forma: 'pix' | 'card'
    primeiroNome: string
    cidade: string
    uf: string
    prazoMin: number
    prazoMax: number
  }
}
