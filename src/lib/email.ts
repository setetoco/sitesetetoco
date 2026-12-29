import { resendAdapter } from '@payloadcms/email-resend'
import type { EmailAdapter } from 'payload'

import { brand } from './brand'
import { isStoreFromAddress } from './emailFrom'
import { noteEmailFailure, noteEmailSent } from './emailHealth'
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
    // cliente ficar sem o código da conta (a cortada no fim, só o envio acusa: `INVALID_KEY`).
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

/**
 * O adaptador oficial do Resend com a falha limpa. O dele sobe um `APIError` com a mensagem
 * do Resend (pode citar endereço) e o status dele: um 4xx viraria erro público, e a resposta
 * do "esqueci a senha" mostraria a mensagem. Sobe `cleanError`: sem `status` (o Payload
 * responde 500 sem a mensagem), com o status do Resend no código (`http_403`).
 *
 * O envio tem prazo (`sem_resposta`): o oficial não tem, e quem espera o e-mail ficaria preso.
 * Cada envio conta no dia do Resend, e a falha que para os e-mails da loja fica marcada para o
 * painel (`emailHealth`); nem a contagem nem a marca mudam o resultado do envio.
 */
function resend(apiKey: string, from: string): EmailAdapter {
  const official = resendAdapter({ apiKey, defaultFromAddress: from, defaultFromName: brand.name })
  return (args) => {
    const adapter = official(args)
    return {
      ...adapter,
      sendEmail: async (message) => {
        let sent: unknown
        try {
          sent = await withDeadline(adapter.sendEmail(message))
        } catch (error) {
          const clean = cleanError('E-mail: o envio pelo Resend falhou', failure(error))
          await quietly(() => noteEmailFailure(args.payload, (clean as { code?: string }).code))
          throw clean
        }
        await quietly(() => noteEmailSent(args.payload, recipientCount(message)))
        return sent
      },
    }
  }
}

const quiet = () => undefined
// A contagem e a marca já não lançam (`emailHealth`); aqui, a garantia de que nunca mudam o envio.
const quietly = async (work: () => Promise<void>): Promise<void> => {
  try {
    await work()
  } catch {
    // Quem falhou já registrou.
  }
}

/**
 * O envio, ou a falha `sem_resposta` passado o prazo. O pedido ao Resend segue sozinho (o
 * adaptador oficial não aceita cancelar) e pode ainda entregar: quem chama trata como falha.
 */
function withDeadline<T>(send: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(Object.assign(new Error(), { name: 'TimeoutError', code: 'sem_resposta' })),
      EMAIL_SEND_TIMEOUT_MS,
    )
  })
  // A resposta que chega depois do prazo não tem mais quem a espere.
  send.catch(quiet)
  return Promise.race([send, late]).finally(() => clearTimeout(timer))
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

/**
 * A mensagem que o adaptador oficial monta quando o Resend diz que a chave não é uma chave válida
 * (colada errada ou cortada). Ele responde 400, o status de um pedido torto, ou 401: só a frase
 * separa. Inteira e exata: outra frase que só a contenha não casa. Se o Resend mudar a frase, o
 * caso volta a ser um `http_400` (não marca): o teste do adaptador fixa a de hoje.
 */
const INVALID_KEY = /^Error sending email: \d{3} validation_error - API key is invalid$/

/** O código da falha quando a chave do Resend não vale (`marksEmailFailure` marca). */
const INVALID_KEY_CODE = 'chave_invalida'

/**
 * O erro do Resend como `cleanError` lê: o status dele vira o código, e a chave inválida tem o
 * dela. A mensagem do Resend só é lida aqui, para decidir: nunca é guardada nem vai ao log.
 */
function failure(error: unknown): unknown {
  const { name, status, message } = (error ?? {}) as {
    name?: unknown
    status?: unknown
    message?: unknown
  }
  if (typeof status !== 'number') return error
  const invalidKey = typeof message === 'string' && INVALID_KEY.test(message)
  return { name, code: invalidKey ? INVALID_KEY_CODE : `http_${status}` }
}
