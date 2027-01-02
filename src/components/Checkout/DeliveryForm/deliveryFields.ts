import { zodResolver } from '@hookform/resolvers/zod'
import type { RefObject } from 'react'
import type { Resolver, UseFormReturn } from 'react-hook-form'
import { z } from 'zod'

import { readSaved } from '@/components/Cart/useShippingQuote'
import { cepSchema, cpfSchema } from '@/lib/brFields'
import { cepMismatch } from '@/lib/checkout/address'
import { contactSchema, deliverySchema } from '@/lib/checkout/contract'
import { emailSchema } from '@/lib/emailRule'
import { NAME_EMOJI } from '@/lib/nameRule'

import type { CheckoutData } from '../CheckoutState'
import { DELIVERY_COPY } from '../deliveryCopy'

// Os campos do formulário da Entrega: textos, esquema, rótulos, ordem e valores iniciais.

/** O número de quem marca "Sem número" (o contrato aceita; a etiqueta sai com ele). */
const NO_NUMBER = 'S/N'

const ACCOUNT_HINT = DELIVERY_COPY.accountHint

const CEP_SEARCH_URL = 'https://buscacepinter.correios.com.br/app/endereco/index.php'

const CHOOSE_SHIPPING = 'Escolha uma forma de envio.'

/** Um CEP inteiro como as pessoas o escrevem e colam: 01310100, 01310-100 ou 01.310-100. */
const CEP_SHAPE = /^\d{2}\.?\d{3}-?\d{3}$/

/** O envio válido com o endereço escondido só mostra o endereço: o aviso diz por quê. */
const CONFIRM_ADDRESS = 'Confira o endereço antes de continuar.'

/** O CEP respondeu sem o endereço (o ViaCEP não o conhece ou não respondeu): ela preenche à mão. */
const NO_ADDRESS =
  'Não conseguimos buscar o endereço deste CEP. Confira os números e preencha os campos abaixo.'

/**
 * O e-mail vazio tem mensagem própria; a regra é a da loja (`emailSchema`, de `emailRule`).
 * Os outros campos: os esquemas do contrato e o do CPF. A UF nasce vazia no
 * `select` (texto) e só passa se for uma das 27.
 */
const schema = z.object({
  email: z.string().trim().min(1, 'Digite seu e-mail.').pipe(emailSchema),
  ...contactSchema.shape,
  cpf: cpfSchema,
  ...deliverySchema.shape,
  state: z.string().pipe(deliverySchema.shape.state),
  // A caixa "Sem número": fica no formulário (o `knownFields` a deixa fora do estado).
  noNumber: z.boolean(),
})

type Values = z.input<typeof schema>
/** Os campos com texto (com rótulo, id e erro). */
type Name = Exclude<keyof Values, 'noNumber'>

/**
 * O rótulo de cada campo: na tela (os opcionais com "(opcional)") e, no resumo de erros, na
 * frente do erro que sozinho não diz qual campo corrigir. O CEP grande tem rótulo próprio.
 */
const LABEL: Record<Exclude<Name, 'postalCode'>, string> = {
  email: 'E-mail',
  name: 'Nome completo',
  phone: 'Celular / WhatsApp',
  cpf: 'CPF',
  street: 'Rua / Avenida',
  number: 'Número',
  complement: 'Complemento',
  district: 'Bairro',
  city: 'Cidade',
  state: 'UF',
  recipient: 'Quem vai receber',
  reference: 'Ponto de referência',
}
const optional = (label: string) => `${label} (opcional)`

/** Valores vazios, na ordem dos campos na tela: a ordem do resumo de erros. */
const EMPTY: Record<Name, string> = {
  email: '',
  name: '',
  phone: '',
  cpf: '',
  postalCode: '',
  street: '',
  number: '',
  complement: '',
  district: '',
  city: '',
  state: '',
  recipient: '',
  reference: '',
}
const FIELD_ORDER = Object.keys(EMPTY) as Name[]

/** Os campos do cartão Endereço abaixo do CEP: escondidos até haver endereço. */
const ADDRESS_FIELDS: Name[] = [
  'street',
  'number',
  'complement',
  'district',
  'city',
  'state',
  'recipient',
  'reference',
]

/** O que a consulta do CEP preenche (`local` da cotação). */
type FilledName = 'street' | 'district' | 'city' | 'state'

/** A UF só se for uma das 27: a regra do contrato. */
const isUf = (uf: string) => deliverySchema.shape.state.safeParse(uf).success

/** O que o `resolver` lê a cada validação (o `context` do useForm). */
type Validation = {
  /** O CEP que a rota recusou e a mensagem dela, enquanto essa for a resposta na tela. */
  rejected: RefObject<{ cep: string; message: string } | null>
  /**
   * A Cidade ou a UF que o Pagamento recusou, com o CEP e o valor de então: a mensagem do
   * servidor fica no campo enquanto os dois forem os mesmos.
   */
  refused: RefObject<{
    field: 'city' | 'state'
    cep: string
    value: string
    message: string
  } | null>
  /**
   * O CEP que a cotação respondeu sem a cidade (ViaCEP fora, ou CEP que ele não conhece), com a
   * UF aberta: só nele a UF é conferida pela faixa do CEP.
   */
  unplaced: RefObject<string | null>
}

/** O `type` dos erros que não vêm do Zod: a recusa do Pagamento e a UF fora da faixa do CEP. */
const PAYMENT_REFUSED = 'payment'
const STATE_OFF_CEP = 'cepState'
/** O erro da UF que não cabe na coluna dela: uma frase inteira, que já diz o campo. */
const isWideStateError = (type: string | number | undefined): boolean =>
  type === PAYMENT_REFUSED || type === STATE_OFF_CEP

const validate = zodResolver(schema)

/**
 * Além do esquema, os erros que têm dono fora dele, mantidos no blur e no envio enquanto valem
 * (sem isto, a validação os apagava e o envio passaria):
 * - o da rota ("CEP não encontrado…"), enquanto o campo tiver o CEP recusado;
 * - o do Pagamento, na Cidade ou na UF, enquanto o CEP e o valor recusado forem os mesmos;
 * - a UF que não é a da faixa do CEP, só no CEP que veio sem a cidade (`cepMismatch`: a mesma
 *   conferência do servidor, para a Entrega não deixar passar o que o Pagamento recusa).
 */
const resolver: Resolver<Values, Validation, z.output<typeof schema>> = async (
  values,
  validation,
  options,
) => {
  const result = await validate(values, validation, options)
  const extra: Partial<Record<Name, { type: string; message: string }>> = {}
  const rejected = validation?.rejected.current
  if (rejected && values.postalCode === rejected.cep) {
    extra.postalCode = { type: 'server', message: rejected.message }
  }
  const typedCep = cepSchema.safeParse(values.postalCode)
  const cep = typedCep.success ? typedCep.data : null
  const refused = validation?.refused.current
  if (refused && cep === refused.cep && values[refused.field] === refused.value) {
    extra[refused.field] = { type: PAYMENT_REFUSED, message: refused.message }
  }
  const state = deliverySchema.shape.state.safeParse(values.state)
  if (!extra.state && state.success && cep !== null && cep === validation?.unplaced.current) {
    const mismatch = cepMismatch(null, { postalCode: cep, city: values.city, state: state.data })
    if (mismatch) extra.state = { type: STATE_OFF_CEP, message: mismatch.message }
  }
  if (Object.keys(extra).length === 0) return result
  return { values: {}, errors: { ...result.errors, ...extra } }
}

/** O código do erro do Zod (o `type` do erro no react-hook-form). */
type IssueCode = z.core.$ZodIssue['code']

/** O erro com o rótulo do campo na frente, para o resumo ("Número: use no máximo 10 caracteres."). */
const withLabel = (name: Exclude<Name, 'postalCode'>, message: string): string =>
  `${LABEL[name]}: ${message.charAt(0).toLowerCase()}${message.slice(1)}`

/**
 * Textos só do resumo de erros: longe do campo, "Obrigatório." e "Selecione."
 * não dizem qual campo corrigir (WCAG 2.4.4). Ao lado do campo fica o texto do
 * contrato (o rótulo já diz qual é). Cada um vale só para o erro do `type` escrito
 * (o código do Zod).
 */
const SUMMARY_TEXT: Partial<Record<Name, { type: IssueCode; message: string }>> = {
  number: { type: 'too_small', message: 'Digite o número ou marque "Sem número".' },
  state: { type: 'invalid_value', message: 'Selecione a UF.' },
  // O único erro próprio do destinatário é o emoji: no resumo, a frase diz de qual nome é (D-0114).
  recipient: {
    type: 'custom',
    message: withLabel('recipient', NAME_EMOJI),
  },
}
/** O limite de caracteres ("Use no máximo N caracteres."): no resumo, com o rótulo na frente. */
const TOO_LONG: IssueCode = 'too_big'

/** O texto do erro de um campo no resumo: o próprio do resumo, o do limite com o rótulo, ou o do campo. */
function summaryText(name: Name, error: { type?: string | number; message?: string }) {
  const own = SUMMARY_TEXT[name]
  if (own && own.type === error.type) return own.message
  const message = error.message ?? ''
  if (error.type !== TOO_LONG || name === 'postalCode') return message
  return withLabel(name, message)
}

/** O rádio marcado do grupo de opções de envio (achado pelo id da 1ª opção); `null` sem escolha. */
const checkedOption = (firstOptionId: string) =>
  document
    .getElementById(firstOptionId)
    ?.closest('[role="radiogroup"]')
    ?.querySelector<HTMLElement>('input:checked') ?? null

/** O nome que a conta dá ao campo "Nome completo"; sem nome na conta, vazio. */
const accountNameOf = (account: { name?: string | null } | null): string =>
  account?.name?.trim() ?? ''

/**
 * O nome que vai ao rascunho. O que a conta pôs no campo não é desta compra e fica fora: na volta
 * vale o da conta de então, e o que ela corrigiu em "Minha conta" aparece. Só enquanto a Entrega
 * não foi enviada (`sentName` ausente): depois, quem abre o campo é o nome enviado, e o rascunho
 * guarda também a volta ao nome da conta e o campo apagado, que são o último que ela deixou.
 */
const draftNameOf = (
  typed: string | undefined,
  sentName: string | undefined,
  accountName: string,
): string | undefined => (sentName === undefined && typed === accountName ? undefined : typed)

/**
 * De onde cada campo nasce ("Alterar" e F5, spec "Telas" 14): o estado do
 * checkout (o CPF só se ainda estiver em memória) e o e-mail da conta, que
 * vence. O nome é o da conta até ela dar o desta compra (o campo segue aberto, e o que ela
 * digitar ou apagar vence). Sem CEP no estado, o que o carrinho guardou para a conta
 * (`localStorage['frete']`, só leitura).
 */
const startValues = (
  data: CheckoutData,
  account: { id: number; email: string; name?: string | null } | null,
): Partial<Values> => ({
  name: accountNameOf(account) || undefined,
  ...data.contact,
  ...data.delivery,
  email: account?.email ?? data.email ?? undefined,
  cpf: data.cpf ?? undefined,
  postalCode: data.delivery?.postalCode ?? readSaved(account?.id ?? null)?.cep,
})

export {
  accountNameOf,
  draftNameOf,
  NO_NUMBER,
  ACCOUNT_HINT,
  CEP_SEARCH_URL,
  CHOOSE_SHIPPING,
  CEP_SHAPE,
  CONFIRM_ADDRESS,
  NO_ADDRESS,
  schema,
  LABEL,
  optional,
  EMPTY,
  FIELD_ORDER,
  ADDRESS_FIELDS,
  isUf,
  PAYMENT_REFUSED,
  isWideStateError,
  resolver,
  summaryText,
  checkedOption,
  startValues,
}
/** O `useForm` do formulário, como os hooks do CEP e do frete o recebem. */
type Form = UseFormReturn<Values, Validation, z.output<typeof schema>>

/** De qual CEP são rua, bairro, cidade e UF, e o que a consulta escreveu neles. */
type FilledBy = { cep: string | null; values: Partial<Record<FilledName, string>> }

export type { Values, Name, FilledName, FilledBy, Form, Validation }
