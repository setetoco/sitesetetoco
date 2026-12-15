import type { Payload } from 'payload'

import { alarmOwner } from '@/lib/rateLimit'
import { safeErrorFields } from '@/lib/safeErrorFields'
import { isStoreLive } from '@/lib/startup/readyToServe'

import type { MercadoPagoGateway } from './client'
import { paymentUnavailable } from './unavailable'

/**
 * O que impede a loja no ar de cobrar com esta conta do Mercado Pago (decisão 2 da parte 6):
 * - `conta-de-teste`: a marca `test_user` (medida na conta de teste em 05/12/2026). Com ela,
 *   cartões de teste públicos aprovariam, e o pedido nasceria sem dinheiro;
 * - `resposta-estranha`: sem o id da conta, de fora do Brasil (`site_id` diferente de `MLB`) ou
 *   sem a lista de marcas. Na dúvida, não cobra.
 */
type AccountProblem = 'conta-de-teste' | 'resposta-estranha'

function accountProblem(account: unknown): AccountProblem | null {
  if (!account || typeof account !== 'object') return 'resposta-estranha'
  const { id, site_id, tags } = account as Record<string, unknown>
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) return 'resposta-estranha'
  if (site_id !== 'MLB') return 'resposta-estranha'
  if (!Array.isArray(tags) || !tags.every((tag) => typeof tag === 'string')) {
    return 'resposta-estranha'
  }
  return tags.includes('test_user') ? 'conta-de-teste' : null
}

/** Depois de uma conferência que falhou, quanto esperar até ler a conta de novo. */
export const ACCOUNT_RETRY_MS = 60_000

/** A conta conferida neste servidor: o Access Token não muda com a loja de pé. */
let verified = false
/** Até quando a falha da última conferência vale (sem ler o MP a cada pagamento). */
let failedUntil = 0
/** A conferência em curso: pagamentos ao mesmo tempo esperam a mesma leitura. */
let running: Promise<boolean> | undefined

/** Para os testes: esquece o que este servidor já conferiu. */
export function resetMercadoPagoAccountCheck(): void {
  verified = false
  failedUntil = 0
  running = undefined
}

const ALARM = 'ALERTA: conta do Mercado Pago não conferida: pagamento indisponível'

/**
 * Na loja no ar, confere uma vez por servidor que a conta do Access Token é a conta real
 * (`GET /users/me`) antes do 1º pagamento. Conta de teste, resposta estranha ou o MP sem
 * responder: só o pagamento fica indisponível (`paymentUnavailable`, 503), com o erro no log e
 * o aviso ao dono (`mp-conta`, no máximo 1 por hora); a vitrine e o resto da loja seguem. A
 * falha vale por `ACCOUNT_RETRY_MS`; depois, o pagamento seguinte lê de novo. Fora da loja no ar
 * (dev, testes, perf), a conta é a de teste e nada é conferido. Nunca lança outro erro.
 */
export async function assertMercadoPagoAccount(
  payload: Payload,
  client: MercadoPagoGateway,
): Promise<void> {
  if (verified || !isStoreLive(process.env)) return
  if (Date.now() < failedUntil) throw paymentUnavailable()
  running ??= check(payload, client).finally(() => {
    running = undefined
  })
  if (!(await running)) throw paymentUnavailable()
}

async function check(payload: Payload, client: MercadoPagoGateway): Promise<boolean> {
  let problem: AccountProblem | 'sem-resposta' | null
  try {
    problem = accountProblem(await client.getAccount())
  } catch (error) {
    problem = 'sem-resposta'
    // Só o nome e o código do erro: a resposta traz dados da conta.
    payload.logger.error({ msg: 'Conta do Mercado Pago: falha ao ler', ...safeErrorFields(error) })
  }
  if (!problem) {
    verified = true
    return true
  }
  failedUntil = Date.now() + ACCOUNT_RETRY_MS
  // Cada falha vai ao log com o motivo; o aviso ao dono (e a linha dele), no máximo 1 vez por hora.
  payload.logger.error({ msg: ALARM, problema: problem })
  await alarmOwner(payload, 'mp-conta', ALARM)
  return false
}
