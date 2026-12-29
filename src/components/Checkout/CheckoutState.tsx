'use client'

import { createContext, use, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import { z } from 'zod'

import {
  contactSchema,
  deliverySchema,
  knownFields,
  type CheckoutContact,
  type CheckoutDelivery,
} from '@/lib/checkout/contract'
import { SHIPPING_SERVICES, type ShippingServiceKey } from '@/lib/shipping/services'
import { useAuth } from '@/providers/Auth'

import { forgetDeliveryDraft, readDeliveryDraft } from './DeliveryForm/deliveryDraft'

/** O que o cliente preencheu na Entrega e o Pagamento usa (spec, "Telas" 14). */
export type CheckoutData = {
  email: string | null
  contact: CheckoutContact | null
  /** Só em memória: nunca vai ao `sessionStorage` (nem a nenhum outro armazenamento). */
  cpf: string | null
  delivery: CheckoutDelivery | null
  /**
   * O serviço escolhido, o valor que o cliente viu e o prazo da mesma cotação. O servidor
   * recota e confere o valor, o prazo máximo e o "chega até" (`shippingForCharge`).
   */
  shipping: CheckoutShipping | null
  /**
   * Total dos produtos mudado e ainda não confirmado: o total e, quando foi o servidor que disse
   * (`total_mudou`), a mensagem dele (só o valor, nada da cliente); mudado sem o servidor dizer
   * (o código Pix que não bate mais), sem mensagem: cada forma diz o total dela
   * (`productsChangedMessage`). Como a marca do frete: com ela, nem o "Pagar" nem o "Gerar
   * código Pix" vão ao servidor antes do "Confirmar" (decisão do dono, 07/12/2026).
   */
  productsConfirm: ProductsConfirm | null
}

type ProductsConfirm = { cents: number; message?: string }

type CheckoutShipping = {
  service: ShippingServiceKey
  seenCents: number
  /** Dias úteis, já com os dias para postar (`prazoMin`/`prazoMax` da cotação). */
  minDays: number
  maxDays: number
  /** O "chega até" da cotação, `YYYY-MM-DD` (dia de São Paulo). */
  chegaAte: string
  /**
   * Frete recotado pelo servidor (`frete_mudou`) e ainda não confirmado: a mensagem dele (só
   * o valor e a data, nada da cliente). Com ela, nem o "Pagar" nem o "Gerar código Pix" vão ao
   * servidor antes do "Confirmar" (decisão do dono, 07/12/2026). Um frete diferente escolhido na
   * Entrega nasce sem ela; o mesmo frete gravado de novo a mantém (`save`).
   */
  confirmMessage?: string
}

/**
 * O que a Entrega deve focar ao abrir (pedido do Pagamento, vale uma vez): o CPF (sumiu no
 * F5) ou o lugar da recusa do servidor ao pagar, com a mensagem dele: a Cidade ou a UF que
 * não batem com o CEP, ou o cartão "Forma de envio" (a forma de envio que sumiu ou não foi
 * confirmada).
 */
export type DeliveryRefusalTarget = 'city' | 'state' | 'shipping'
type FocusField = 'cpf' | { field: DeliveryRefusalTarget; message: string }

type CheckoutState = CheckoutData & {
  /**
   * `false` no servidor, na hidratação e enquanto não se sabe a conta: o `sessionStorage` ainda
   * não foi lido.
   */
  hydrated: boolean
  save: (partial: Partial<CheckoutData>) => void
  /**
   * O estado gravado agora, não o do último desenho: para quem espera uma resposta do
   * servidor saber se a cliente mudou algo nesse meio-tempo.
   */
  readLatest: () => CheckoutData
  clear: () => void
  requestFocus: (field: FocusField) => void
  takeFocusRequest: () => FocusField | null
  /** O pedido de foco sem consumi-lo (para a Entrega decidir o que mostrar ao montar). */
  peekFocusRequest: () => FocusField | null
}

const EMPTY: CheckoutData = {
  email: null,
  contact: null,
  cpf: null,
  delivery: null,
  shipping: null,
  productsConfirm: null,
}

const KEY = 'checkout'

/**
 * Versão do formato gravado: mudou o formato, sobe o número, e o que estava
 * gravado com outro é descartado na leitura.
 */
const VERSION = 3

/** O mesmo frete: serviço, valor e prazo vistos (a marca `confirmMessage` não conta). */
export const sameShipping = (a: CheckoutShipping | null, b: CheckoutShipping | null) =>
  a !== null &&
  b !== null &&
  a.service === b.service &&
  a.seenCents === b.seenCents &&
  a.minDays === b.minDays &&
  a.maxDays === b.maxDays &&
  a.chegaAte === b.chegaAte

/** O frete escolhido, como é gravado e como a guarda do checkout o aceita. */
const shippingFields = z.object({
  service: z.enum(SHIPPING_SERVICES.map((s) => s.key)),
  seenCents: z.number().int().nonnegative(),
  minDays: z.number().int().nonnegative(),
  maxDays: z.number().int().nonnegative(),
  chegaAte: z.iso.date(),
  confirmMessage: z.string().max(300).optional(),
})
export const shippingSchema = shippingFields.refine(({ minDays, maxDays }) => minDays <= maxDays)

/**
 * O frete gravado no navegador. A marca de frete não confirmado fora do formato derruba o
 * frete (falha fechada: o recotado nunca vai ao servidor como visto sem a marca; a cliente
 * escolhe o frete de novo na Entrega, vendo o preço), nunca o resto da Entrega.
 */
const storedShipping = z.preprocess((value) => {
  const mark = (value as { confirmMessage?: unknown } | null)?.confirmMessage
  const unreadable = mark !== undefined && (typeof mark !== 'string' || mark.length > 300)
  return unreadable ? null : value
}, shippingSchema.nullable())

/** A marca do total dos produtos, como é gravada. */
const productsConfirmSchema = z.object({
  cents: z.number().int().nonnegative(),
  message: z.string().min(1).max(300).optional(),
})

/**
 * O formato gravado, sem o CPF; o que não passar (velho, corrompido) é descartado. A marca do
 * total fora do formato também (falha fechada: sem ela, o total novo iria ao servidor como
 * visto); gravado antes dela existir, sem a chave, vale sem marca.
 */
const storedSchema = z.object({
  version: z.literal(VERSION),
  account: z.number(),
  email: z.string().nullable(),
  contact: contactSchema.nullable(),
  delivery: deliverySchema.nullable(),
  shipping: storedShipping,
  productsConfirm: productsConfirmSchema.nullable().default(null),
})

/**
 * O que está no `sessionStorage` da conta `account`. De outra conta, formato velho ou corrompido:
 * apaga a chave e começa vazio. `sessionStorage` bloqueado (lança): vazio, o checkout segue só em
 * memória.
 */
function readStored(account: number): Partial<CheckoutData> {
  try {
    const raw = sessionStorage.getItem(KEY)
    if (raw === null) return {}
    const parsed = storedSchema.safeParse(JSON.parse(raw))
    if (parsed.success && parsed.data.account === account) {
      const { version: _version, account: _account, ...data } = parsed.data
      return data
    }
  } catch {
    // JSON quebrado ou armazenamento bloqueado: cai no descarte abaixo
  }
  removeStored()
  return {}
}

/**
 * Grava tudo menos o CPF: os campos um a um, nunca o objeto inteiro, e do
 * contato, do endereço e do frete só os campos do contrato.
 */
function writeStored(
  account: number,
  { email, contact, delivery, shipping, productsConfirm }: CheckoutData,
) {
  try {
    sessionStorage.setItem(
      KEY,
      JSON.stringify({
        version: VERSION,
        account,
        email,
        contact: knownFields(contactSchema, contact),
        delivery: knownFields(deliverySchema, delivery),
        shipping: knownFields(shippingFields, shipping),
        productsConfirm: knownFields(productsConfirmSchema, productsConfirm),
      }),
    )
  } catch {
    // bloqueado ou cheio: fica só em memória
  }
}

/**
 * Quantas vezes a conta saiu nesta página: o estado aberto antes de um "Sair" não grava mais (a
 * resposta atrasada de um pagamento devolveria os dados à aba).
 */
let signOuts = 0

/**
 * Os dados do checkout guardados nesta aba saem, com o rascunho da Entrega (a conta saiu:
 * `useSignOut`). O estado em memória é do layout do checkout, que monta de novo vazio.
 */
export const forgetStoredCheckout = () => {
  signOuts += 1
  removeStored()
  forgetDeliveryDraft()
}

/**
 * A conta `account` entrou neste aparelho (`useFinishSignIn`): o que outra deixou nesta aba, sem
 * passar pelo "Sair", sai. Ler já descarta o que não é dela.
 */
export function forgetCheckoutOfOthers(account: number): void {
  readStored(account)
  readDeliveryDraft(account)
}

function removeStored() {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    // bloqueado: não há o que apagar
  }
}

/** A conta de agora: `undefined` enquanto confere, `null` sem conta (`useAuth`). */
type AccountID = number | null | undefined

/**
 * O estado de um provider, de uma conta por vez (`owner`). `read` lê o `sessionStorage` na
 * primeira vez de cada conta (no navegador, depois da hidratação, ou num `save` que vier antes) e
 * devolve sempre o mesmo objeto até a próxima mudança; no servidor não há estado (`null`).
 *
 * Sem conta (a sessão venceu), o estado é vazio e nada se guarda, mas o da última conta fica: a
 * mesma conta que entra de novo o recupera. Outra conta que entra o apaga, com o rascunho e o CPF
 * em memória. O `latest` e o `save` de um pedido da conta anterior, atrasado, não veem nem mudam
 * o da conta de agora.
 */
function createCheckoutStore() {
  let data: CheckoutData | null = null
  let owner: number | null = null
  const openedAt = signOuts
  let focus: FocusField | null = null
  const listeners = new Set<() => void>()
  const open = (account: number) => {
    if (data !== null && owner === account) return data
    owner = account
    forgetCheckoutOfOthers(account)
    data = { ...EMPTY, ...readStored(account) }
    return data
  }
  const isOf = (account: AccountID): account is number =>
    typeof account === 'number' && (owner === null || owner === account)
  const set = (next: CheckoutData) => {
    data = next
    listeners.forEach((listener) => listener())
  }
  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    read: (account: AccountID) =>
      account === undefined ? null : account === null ? EMPTY : open(account),
    readOnServer: () => null,
    latest: (account: AccountID) => (isOf(account) ? open(account) : EMPTY),
    save: (account: AccountID, partial: Partial<CheckoutData>) => {
      if (!isOf(account)) return
      // A chave passada sem valor (`undefined`) vale como vazia: fora do JSON gravado,
      // ela faria o F5 descartar a Entrega inteira.
      const given = Object.fromEntries(
        Object.entries(partial).map(([key, value]) => [key, value ?? null]),
      ) as Partial<CheckoutData>
      const before = open(account)
      const next: CheckoutData = { ...before, ...given }
      // O mesmo frete gravado de novo (a Entrega depois do F5) segue sem confirmação: a marca
      // fica. Só um frete diferente, ou o "Confirmar" (`confirmMessage` posto, vazio), a tira.
      const mark = before.shipping?.confirmMessage
      if (
        mark &&
        next.shipping &&
        !Object.hasOwn(next.shipping, 'confirmMessage') &&
        sameShipping(before.shipping, next.shipping)
      ) {
        next.shipping = { ...next.shipping, confirmMessage: mark }
      }
      set(next)
      if (openedAt === signOuts) writeStored(account, next)
    },
    // A compra paga (`forgetPurchasedCart`): o estado e o rascunho da Entrega saem.
    clear: () => {
      focus = null
      set(EMPTY)
      removeStored()
      forgetDeliveryDraft()
    },
    requestFocus: (field: FocusField) => {
      focus = field
    },
    takeFocusRequest: () => {
      const field = focus
      focus = null
      return field
    },
    peekFocusRequest: () => focus,
  }
}

const CheckoutStateContext = createContext<CheckoutState | null>(null)

/**
 * O estado do checkout, um só para as telas de `/checkout/*` (montado no layout:
 * sobrevive à troca entre Entrega e Pagamento). O `sessionStorage['checkout']`
 * (some ao fechar a aba) guarda tudo menos o CPF, para o F5 não perder a
 * Entrega; o CPF some no F5 e o Pagamento manda de volta à Entrega
 * (`useCheckoutGuard`).
 *
 * O HTML do servidor e a hidratação nascem vazios (`hydrated` falso, sem
 * diferença entre servidor e navegador); o `sessionStorage` é lido logo depois.
 *
 * O estado é da conta logada (`useAuth`): o de outra conta nunca aparece (`createCheckoutStore`).
 */
export function CheckoutStateProvider({ children }: { children: ReactNode }) {
  const [store] = useState(createCheckoutStore)
  const user = useAuth().user
  const account = user ? user.id : user
  const data = useSyncExternalStore(store.subscribe, () => store.read(account), store.readOnServer)

  // Os mesmos enquanto a conta é a mesma: são dependência de efeito (o Pix aberto, no Pagamento).
  const ofAccount = useMemo(
    () => ({
      save: (partial: Partial<CheckoutData>) => store.save(account, partial),
      readLatest: () => store.latest(account),
    }),
    [store, account],
  )
  const value = useMemo(
    () => ({
      ...(data ?? EMPTY),
      hydrated: data !== null,
      ...ofAccount,
      clear: store.clear,
      requestFocus: store.requestFocus,
      takeFocusRequest: store.takeFocusRequest,
      peekFocusRequest: store.peekFocusRequest,
    }),
    [data, store, ofAccount],
  )

  return <CheckoutStateContext value={value}>{children}</CheckoutStateContext>
}

export function useCheckoutState(): CheckoutState {
  const state = use(CheckoutStateContext)
  if (!state) {
    throw new Error('useCheckoutState precisa do CheckoutStateProvider (layout do checkout).')
  }
  return state
}
