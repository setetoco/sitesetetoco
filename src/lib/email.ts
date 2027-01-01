import { createHash } from 'node:crypto'

import type { EmailAdapter, SendEmailOptions } from 'payload'

import { brand } from './brand'
import { isStoreFromAddress } from './emailFrom'
import { noteEmailFailure, noteEmailSent } from './emailHealth'
import { IDEMPOTENCY_HEADER } from './emailOnce'
import { requiredEnv, type Env } from './envKey'
import { cleanError } from './safeErrorFields'

const RESEND_KEY_PREFIX = 're_'

/** Remetente de teste do Resend: sem domínio verificado, só entrega no e-mail da própria conta. */
export const RESEND_TEST_FROM = 'onboarding@resend.dev'

/**
 * O adaptador de e-mail da loja (P-1201), lido na subida:
 * - produção: Resend, com `RESEND_API_KEY` e `EMAIL_FROM` obrigatórios (o remetente de teste
 *   do Resend não serve: só entregaria no e-mail da conta, e a cliente nunca receberia);
 * - testes (`NODE_ENV=test`) e fora de produção sem a chave (o e2e sobe com ela vazia): nunca
 *   envia (`QUIET_EMAIL_ADAPTER`);
 * - fora de produção com a chave (o PC do dono): Resend, de `EMAIL_FROM` ou do remetente de
 *   teste dele.
 * Sem adaptador, o Payload usaria o do console, que loga o destinatário.
 */
export function emailAdapter(env: Env = process.env): EmailAdapter {
  if (env.NODE_ENV === 'production') {
    const apiKey = requiredEnv(env, 'RESEND_API_KEY')
    // Toda chave do Resend começa com `re_`: a colada errada para a subida, antes de a primeira
    // cliente ficar sem o código da conta (a cortada no fim, só o envio acusa: `INVALID_KEY_CODE`).
    if (!apiKey.startsWith(RESEND_KEY_PREFIX)) {
      throw new Error(
        `RESEND_API_KEY não parece uma chave do Resend (elas começam com "${RESEND_KEY_PREFIX}"). Confira se foi colada inteira.`,
      )
    }
    const from = requiredEnv(env, 'EMAIL_FROM')
    if (!isStoreFromAddress(from)) {
      throw new Error(
        'EMAIL_FROM precisa ser só o endereço do remetente (sem nome), num domínio próprio verificado no Resend (nunca @resend.dev).',
      )
    }
    return resend(apiKey, from)
  }
  if (env.NODE_ENV === 'test' || !env.RESEND_API_KEY) return QUIET_EMAIL_ADAPTER
  return resend(requiredEnv(env, 'RESEND_API_KEY'), env.EMAIL_FROM || RESEND_TEST_FROM)
}

/** Nunca envia. O log diz só que não enviou: sem destinatário, assunto nem corpo. */
export const QUIET_EMAIL_ADAPTER: EmailAdapter = ({ payload }) => ({
  name: 'sem-envio',
  defaultFromAddress: RESEND_TEST_FROM,
  defaultFromName: brand.name,
  sendEmail: async () => {
    payload.logger.info({ msg: 'E-mail não enviado: este ambiente não envia e-mail' })
  },
})

/** Quanto a loja espera a resposta do Resend a um envio. */
export const EMAIL_SEND_TIMEOUT_MS = 10_000

const RESEND_URL = 'https://api.resend.com/emails'

/**
 * O envio pela API do Resend, só com `fetch`. A falha sobe limpa (`cleanError`): a mensagem do
 * Resend pode citar o endereço, e nem ela nem o status viram resposta a quem pediu o e-mail (o
 * Payload responde 500 sem a mensagem); o status vai no código (`http_403`).
 *
 * O envio tem prazo (`sem_resposta`), e a chave anti-repetição de quem chama (`sendOnceHeaders`)
 * vai no cabeçalho do pedido. Cada envio conta no dia do Resend, e a falha que para os e-mails da
 * loja fica marcada para o painel (`emailHealth`); nem a contagem nem a marca mudam o resultado do
 * envio.
 */
function resend(apiKey: string, from: string): EmailAdapter {
  return ({ payload }) => ({
    name: 'resend',
    defaultFromAddress: from,
    defaultFromName: brand.name,
    sendEmail: async (message) => {
      // Mensagem que a loja não sabe mandar: erro de programação, antes da rede e da marca.
      const request = resendRequest(message, `${brand.name} <${from}>`)
      let sent: unknown
      try {
        sent = await postToResend(apiKey, request)
      } catch (error) {
        const clean = cleanError('E-mail: o envio pelo Resend falhou', error)
        await quietly(() => noteEmailFailure(payload, (clean as { code?: string }).code))
        throw clean
      }
      await quietly(() => noteEmailSent(payload, recipientCount(message)))
      return sent
    },
  })
}

// A contagem e a marca já não lançam (`emailHealth`); aqui, a garantia de que nunca mudam o envio.
const quietly = async (work: () => Promise<void>): Promise<void> => {
  try {
    await work()
  } catch {
    // Quem falhou já registrou.
  }
}

type ResendRequest = { headers: Record<string, string>; body: string }

/** A mensagem do Payload no formato do Resend. O que a loja não manda (anexo) lança, sem sumir. */
function resendRequest(message: SendEmailOptions, defaultFrom: string): ResendRequest {
  const { from, to, cc, bcc, replyTo, subject, html, text, attachments, headers } = message
  if (attachments?.length) throw new Error('E-mail: a loja não manda anexo')
  const { [IDEMPOTENCY_HEADER]: key, ...others } = (headers ?? {}) as Record<string, unknown>
  if (Object.keys(others).length > 0 || (key !== undefined && typeof key !== 'string')) {
    throw new Error('E-mail: a loja só manda o cabeçalho da chave anti-repetição')
  }
  if (recipientCount({ to }) === 0) throw new Error('E-mail: sem destinatário')
  // O campo que falta não vai (o `JSON.stringify` tira o `undefined`).
  const body = JSON.stringify({
    from: typeof from === 'object' ? `${from.name} <${from.address}>` : from || defaultFrom,
    to: addresses(to),
    cc: addresses(cc),
    bcc: addresses(bcc),
    reply_to: addresses(replyTo),
    subject: subject ?? '',
    html: html?.toString(),
    text: text?.toString(),
  })
  // O Resend recusa a mesma chave com outro corpo (409): o resumo do corpo entra nela.
  return { headers: key ? { [IDEMPOTENCY_HEADER]: `${key}/${digestOf(body)}` } : {}, body }
}

const digestOf = (body: string): string => createHash('sha256').update(body).digest('hex')

/** Só os endereços, sem o nome: o texto como veio, ou a lista. */
function addresses(value: SendEmailOptions['to']): string | string[] | undefined {
  if (!value || typeof value === 'string') return value || undefined
  return [value].flat().map((item) => (typeof item === 'string' ? item : item.address))
}

/**
 * Manda e devolve a resposta do Resend (`{ id }`). Passado o prazo, cancela e falha como
 * `sem_resposta`: o Resend pode ter aceitado e ainda entregar. A nova tentativa com a mesma chave
 * não sai em dobro.
 */
async function postToResend(apiKey: string, { headers, body }: ResendRequest): Promise<unknown> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), EMAIL_SEND_TIMEOUT_MS)
  try {
    const response = await fetch(RESEND_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        ...headers,
      },
      body,
      signal: controller.signal,
    })
    const data = parsed(await response.text())
    if (response.ok && typeof data.id === 'string') return data
    throw Object.assign(new Error(), { name: 'ResendError', code: failureCode(response, data) })
  } catch (error) {
    if (!controller.signal.aborted) throw error
    throw Object.assign(new Error(), { name: 'TimeoutError', code: 'sem_resposta' })
  } finally {
    clearTimeout(timer)
  }
}

/** O corpo da resposta, ou vazio se não é um objeto JSON (página de erro, corpo vazio). */
function parsed(text: string): Record<string, unknown> {
  try {
    const data: unknown = JSON.parse(text)
    return typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

/** Quantos endereços recebem a mensagem (para, cópia e cópia oculta): o Resend conta cada um. */
function recipientCount(message: object): number {
  const count = (value: unknown): number => {
    if (!value) return 0
    if (typeof value === 'string') return value.split(',').filter((part) => part.trim()).length
    return Array.isArray(value) ? value.reduce<number>((sum, item) => sum + count(item), 0) : 1
  }
  const { to, cc, bcc } = message as { to?: unknown; cc?: unknown; bcc?: unknown }
  return count(to) + count(cc) + count(bcc)
}

/** O código da falha quando a chave do Resend não vale (`marksEmailFailure` marca). */
const INVALID_KEY_CODE = 'chave_invalida'

/**
 * O código da falha: o status da resposta, ou o da chave inválida (colada errada ou cortada). Ela
 * responde 400, o status de um pedido torto, ou 401: só o nome e a frase inteira do Resend separam.
 * Se ele mudar a frase, o caso volta a ser um `http_400` (não marca): o teste do adaptador fixa a de
 * hoje. A mensagem do Resend só é lida aqui, para decidir: nunca é guardada nem vai ao log.
 */
function failureCode({ status }: Response, { name, message }: Record<string, unknown>): string {
  const invalidKey =
    (status === 400 || status === 401) &&
    name === 'validation_error' &&
    message === 'API key is invalid'
  return invalidKey ? INVALID_KEY_CODE : `http_${status}`
}
