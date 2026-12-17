import { z } from 'zod'

/**
 * O rascunho da Entrega (auditoria do checkout, item 2.8): o que a cliente digitou no formulário
 * e ainda não enviou, guardado nesta aba (`sessionStorage`, some ao fechar a aba) a cada mudança,
 * para voltar do carrinho ou do F5 sem perder nada. Nunca o CPF (fica só em memória, como no
 * estado do checkout) nem o e-mail (é o da conta). O frete marcado não entra: continua vindo do
 * estado do checkout, senão do carrinho. Sai com o estado do checkout (`clear` na compra paga,
 * `forgetStoredCheckout` na saída da conta).
 */
const KEY = 'checkout_entrega'

/** Versão do formato gravado: mudou o formato, sobe o número, e o gravado antes é descartado. */
const VERSION = 1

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

/** Um campo do rascunho: texto, com teto (o do contrato o formulário confere no envio). */
const text = z.string().max(300).optional()
const draftSchema = z.object({
  version: z.literal(VERSION),
  values: z.object(
    Object.fromEntries(DRAFT_FIELDS.map((name) => [name, text])) as Record<DraftField, typeof text>,
  ),
})

/** O rascunho guardado. Formato velho ou quebrado: apaga e não há rascunho. Bloqueado: nenhum. */
export function readDeliveryDraft(): DeliveryDraft | null {
  try {
    const raw = sessionStorage.getItem(KEY)
    if (raw === null) return null
    const parsed = draftSchema.safeParse(JSON.parse(raw))
    if (parsed.success) return parsed.data.values
  } catch {
    // JSON quebrado ou armazenamento bloqueado: cai no descarte abaixo
  }
  forgetDeliveryDraft()
  return null
}

/** Grava os campos do rascunho, um a um (nunca o objeto do formulário inteiro, que tem o CPF). */
export function writeDeliveryDraft(values: Partial<Record<string, unknown>>): void {
  const draft: DeliveryDraft = {}
  for (const name of DRAFT_FIELDS) {
    const value = values[name]
    if (typeof value === 'string') draft[name] = value
  }
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ version: VERSION, values: draft }))
  } catch {
    // bloqueado ou cheio: sem rascunho, o formulário segue
  }
}

export function forgetDeliveryDraft(): void {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    // bloqueado: não há o que apagar
  }
}
