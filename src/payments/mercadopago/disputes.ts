import { z } from 'zod'

import type { ChargebackOutcome } from '@/lib/orderIssue'

import { paymentUnavailable } from './unavailable'

/**
 * As leituras do Mercado Pago de fora da API de Orders que os avisos opcionais pedem (lista dos
 * avisos, 02/01/2027): o pagamento no formato antigo, pelo número que o alerta de fraude traz
 * (F2), e o caso de uma contestação (C2). Por `fetch` direto: o SDK 3.7.0 não manda o
 * `X-Caller-Id`, que a API de contestações pede, e os tipos dele não têm os campos do resultado.
 * Só no servidor; o Access Token é lido na hora e nunca vai a mensagem de erro nem a log.
 */

/** Uma leitura: o dado, "não existe" (404), ou "não sei" (rede, prazo, resposta torta). */
export type Lookup<T> = { ok: true; value: T } | { ok: false; reason: 'not-found' | 'unavailable' }

/** O caso de uma contestação, só os campos que a loja usa. */
export type ChargebackCase = {
  /** O prazo das provas (ISO); `null` quando a API não informa. */
  deadline: string | null
  /** Quando o caso foi aberto (ISO), para contar o prazo que a API não deu. */
  openedAt: string | null
  /** `pending`, `review_pending`, `valid`, `invalid`, `not_supplied`, `not_applicable`, ou outro. */
  documentationStatus: string | null
  /** Antes do fim, diz se o dinheiro ficou congelado; no fim, quem ganhou (`outcomeOf`). */
  coverageApplied: boolean | null
}

export type DisputesClient = {
  /** A referência da tentativa (`external_reference`) do pagamento antigo `id`; `null` se não tem. */
  paymentReference(id: string): Promise<Lookup<string | null>>
  /** O caso `caseId` de uma contestação (`GET /v1/chargebacks/{id}`). */
  chargeback(caseId: string): Promise<Lookup<ChargebackCase>>
}

const API = 'https://api.mercadopago.com'
/** Cada leitura: uma chamada, sem repetir (quem repete é a fila), com teto próprio. */
const READ_TIMEOUT_MS = 10_000

/** Data do Mercado Pago que se lê: no máximo 40 caracteres e uma data de verdade. */
const mpDate = z
  .string()
  .max(40)
  .nullish()
  .transform((value) => (value && !Number.isNaN(Date.parse(value)) ? value : null))

const paymentSchema = z.object({ external_reference: z.string().max(200).nullish() })

const chargebackSchema = z.object({
  date_documentation_deadline: mpDate,
  date_created: mpDate,
  documentation_status: z.string().max(40).nullish(),
  coverage_applied: z.boolean().nullish(),
})

const accountSchema = z.object({ id: z.number().int().positive() })

/**
 * O resultado de um caso (P-2434). O fim vem do status do caso na order (`caseStatus`, de
 * `transactions.chargebacks[].status`): `reimbursed` é a favor da loja e `settled`, contra
 * ("Status da transação" e "Gerenciar contestações" do Checkout Pro). Revisar a documentação não é
 * o fim: a bandeira e o banco decidem depois, em até 6 meses. Terminado, `coverage_applied` tem de
 * dizer o mesmo ("Gerenciar contestações"; antes do fim ele diz só se o dinheiro ficou congelado).
 * Em processo, sem status, status que a loja não conhece ou os dois sem bater: aberta (o alerta
 * fica, e quem chama registra o desencontro).
 */
export function outcomeOf(kase: ChargebackCase, caseStatus?: string): ChargebackOutcome {
  if (caseStatus === 'reimbursed' && kase.coverageApplied === true) return 'ganha'
  if (caseStatus === 'settled' && kase.coverageApplied === false) return 'perdida'
  return 'aberta'
}

/**
 * O caso que o dono precisa conferir: o status na order saiu de `in_process` e não dá resultado,
 * porque a API não diz o mesmo ou porque é um status que a loja não conhece.
 */
export const outcomeMismatch = (kase: ChargebackCase, caseStatus?: string): boolean =>
  caseStatus !== undefined &&
  caseStatus !== 'in_process' &&
  outcomeOf(kase, caseStatus) === 'aberta'

/** O cliente de verdade. `fetchImpl`: trocável nos testes. */
export function mercadoPagoDisputes(fetchImpl: typeof fetch = fetch): DisputesClient {
  const accessToken = process.env.MERCADOPAGO_ACCESS_TOKEN?.trim()
  if (!accessToken) throw paymentUnavailable()

  const read = async (path: string, headers: Record<string, string> = {}) => {
    try {
      const response = await fetchImpl(`${API}${path}`, {
        headers: { Authorization: `Bearer ${accessToken}`, ...headers },
        signal: AbortSignal.timeout(READ_TIMEOUT_MS),
      })
      if (response.status === 404) return { status: 404 as const }
      if (response.status !== 200) return { status: 'failed' as const }
      return { status: 200 as const, body: (await response.json()) as unknown }
    } catch {
      return { status: 'failed' as const }
    }
  }

  return {
    async paymentReference(id) {
      if (!/^\d{1,19}$/.test(id)) return { ok: false, reason: 'not-found' }
      const res = await read(`/v1/payments/${id}`)
      if (res.status === 404) return { ok: false, reason: 'not-found' }
      const parsed = res.status === 200 ? paymentSchema.safeParse(res.body) : undefined
      if (!parsed?.success) return { ok: false, reason: 'unavailable' }
      return { ok: true, value: parsed.data.external_reference ?? null }
    },
    async chargeback(caseId) {
      if (!/^\d{1,19}$/.test(caseId)) return { ok: false, reason: 'not-found' }
      const caller = await callerId(read)
      if (caller === null) return { ok: false, reason: 'unavailable' }
      const res = await read(`/v1/chargebacks/${caseId}`, { 'X-Caller-Id': String(caller) })
      if (res.status === 404) return { ok: false, reason: 'not-found' }
      const parsed = res.status === 200 ? chargebackSchema.safeParse(res.body) : undefined
      if (!parsed?.success) return { ok: false, reason: 'unavailable' }
      const { data } = parsed
      return {
        ok: true,
        value: {
          deadline: data.date_documentation_deadline,
          openedAt: data.date_created,
          documentationStatus: data.documentation_status ?? null,
          coverageApplied: data.coverage_applied ?? null,
        },
      }
    },
  }
}

/**
 * O id da conta dona do Access Token (`GET /users/me`), que a API de contestações pede no
 * `X-Caller-Id`. Guardado por servidor depois da 1ª leitura (o token não muda com a loja de pé);
 * a que falha não é guardada, e a próxima lê de novo. A resposta traz dados da conta: só o id fica.
 */
let knownCaller: number | undefined
async function callerId(
  read: (path: string) => Promise<{ status: 200; body: unknown } | { status: 404 | 'failed' }>,
): Promise<number | null> {
  if (knownCaller !== undefined) return knownCaller
  const res = await read('/users/me')
  const parsed = res.status === 200 ? accountSchema.safeParse(res.body) : undefined
  if (!parsed?.success) return null
  knownCaller = parsed.data.id
  return knownCaller
}

/** Para os testes: esquece a conta lida. */
export function resetDisputesCaller(): void {
  knownCaller = undefined
}
