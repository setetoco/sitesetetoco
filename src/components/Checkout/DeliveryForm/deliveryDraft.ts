import { z } from 'zod'

import { readSaved } from '@/components/Cart/useShippingQuote'

/**
 * O rascunho da Entrega (auditoria do checkout, item 2.8): o que a cliente digitou no formulário
 * e ainda não enviou, guardado nesta aba (`sessionStorage`, some ao fechar a aba) a cada mudança,
 * para voltar do carrinho ou do F5 sem perder nada. Nunca o CPF (fica só em memória, como no
 * estado do checkout) nem o e-mail (é o da conta). O frete marcado não entra: continua vindo do
 * estado do checkout, senão do carrinho. Sai com o estado do checkout (`clear` na compra paga,
 * `forgetStoredCheckout` na saída da conta). Guarda junto o CEP do carrinho de quando foi gravado:
 * se o carrinho cotou outro CEP depois (ela voltou e trocou lá), vale o CEP novo do carrinho, como
 * o frete escolhido lá, e o endereço do CEP antigo sai do rascunho; o resto fica. O mesmo CEP que
 * ela digitou aqui, cotado depois no carrinho, não muda nada (o endereço fica).
 *
 * É da conta que o digitou (`account`): sem conta não há rascunho, e o de outra conta sai.
 */
const KEY = 'checkout_entrega'

/** Versão do formato gravado: mudou o formato, sobe o número, e o gravado antes é descartado. */
const VERSION = 3

/** Os campos do rascunho; o "Sem número" vai junto, como o `S/N` no Número. */
const DRAFT_FIELDS = [
  'name',
  'phone',
  'postalCode',
  'street',
  'number',
  'complement',
  'district',
  'city',
  'state',
  'recipient',
  'reference',
] as const

type DraftField = (typeof DRAFT_FIELDS)[number]
type DeliveryDraft = Partial<Record<DraftField, string>>

/** O CEP e os campos que vêm dele: saem juntos quando o CEP do carrinho mudou. */
const CEP_FIELDS = ['postalCode', 'street', 'district', 'city', 'state'] as const

/** Um campo do rascunho: texto, com teto (o do contrato o formulário confere no envio). */
const text = z.string().max(300).optional()
const draftSchema = z.object({
  version: z.literal(VERSION),
  account: z.number(),
  /** O CEP do carrinho (`localStorage['frete']`) quando o rascunho foi gravado; sem ele, `null`. */
  cartCep: z.string().max(8).nullable(),
  values: z.object(
    Object.fromEntries(DRAFT_FIELDS.map((name) => [name, text])) as Record<DraftField, typeof text>,
  ),
})

/**
 * O rascunho guardado da conta `account`. De outra conta, formato velho ou quebrado: apaga e não há
 * rascunho. Sem conta (a sessão venceu) ou bloqueado: nenhum, sem apagar.
 */
export function readDeliveryDraft(account: number | null): DeliveryDraft | null {
  if (account === null) return null
  try {
    const raw = sessionStorage.getItem(KEY)
    if (raw === null) return null
    const parsed = draftSchema.safeParse(JSON.parse(raw))
    if (parsed.success && parsed.data.account === account) {
      const { cartCep, values } = parsed.data
      const now = cartCepNow(account)
      // O carrinho não cotou outro (também sem CEP guardado: a entrada de outra conta, noutra aba,
      // o tira), ou cotou o mesmo CEP que ela digitou aqui: o endereço é dele.
      if (now === null || cartCep === now || values.postalCode?.replace(/\D/g, '') === now) {
        return values
      }
      const rest = { ...values }
      for (const name of CEP_FIELDS) delete rest[name]
      return rest
    }
  } catch {
    // JSON quebrado ou armazenamento bloqueado: cai no descarte abaixo
  }
  forgetDeliveryDraft()
  return null
}

/** Grava os campos do rascunho, um a um (nunca o objeto do formulário inteiro, que tem o CPF). */
export function writeDeliveryDraft(
  account: number | null,
  values: Partial<Record<string, unknown>>,
): void {
  if (account === null) return
  const draft: DeliveryDraft = {}
  for (const name of DRAFT_FIELDS) {
    const value = values[name]
    if (typeof value === 'string') draft[name] = value
  }
  try {
    sessionStorage.setItem(
      KEY,
      JSON.stringify({ version: VERSION, account, cartCep: cartCepNow(account), values: draft }),
    )
  } catch {
    // bloqueado ou cheio: sem rascunho, o formulário segue
  }
}

/** O CEP que o carrinho guardou agora para a conta (só números), ou `null`. */
const cartCepNow = (account: number) => readSaved(account)?.cep ?? null

export function forgetDeliveryDraft(): void {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    // bloqueado: não há o que apagar
  }
}
