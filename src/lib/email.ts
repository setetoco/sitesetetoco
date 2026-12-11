import { resendAdapter } from '@payloadcms/email-resend'
import type { EmailAdapter } from 'payload'

import { brand } from './brand'
import { requiredEnv, type Env } from './envKey'
import { cleanError } from './safeErrorFields'

/** Remetente de teste do Resend: sem domínio verificado, só entrega no e-mail da própria conta. */
export const RESEND_TEST_FROM = 'onboarding@resend.dev'

/**
 * Só o endereço, sem nome nem `<>`: o nome do remetente é o da marca. O `@` vai entre
 * colchetes: escrito antes de `[`, o guarda de breakpoints o lê como container query.
 */
const PLAIN_ADDRESS = /^[^\s@<>"]+[@][^\s@<>"]+\.[^\s@<>"]+$/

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
    const from = requiredEnv(env, 'EMAIL_FROM')
    if (!PLAIN_ADDRESS.test(from) || from.toLowerCase().endsWith('@resend.dev')) {
      throw new Error(
        'EMAIL_FROM precisa ser só o endereço do remetente, num domínio verificado no Resend.',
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

/**
 * O adaptador oficial do Resend com a falha limpa. O dele sobe um `APIError` com a mensagem
 * do Resend (pode citar endereço) e o status dele: um 4xx viraria erro público, e a resposta
 * do "esqueci a senha" mostraria a mensagem. Sobe `cleanError`: sem `status` (o Payload
 * responde 500 sem a mensagem), com o status do Resend no código (`http_403`).
 */
function resend(apiKey: string, from: string): EmailAdapter {
  const official = resendAdapter({ apiKey, defaultFromAddress: from, defaultFromName: brand.name })
  return (args) => {
    const adapter = official(args)
    return {
      ...adapter,
      sendEmail: async (message) => {
        try {
          return await adapter.sendEmail(message)
        } catch (error) {
          throw cleanError('E-mail: o envio pelo Resend falhou', failure(error))
        }
      },
    }
  }
}

/** O erro do Resend como `cleanError` lê: o status dele vira o código. */
function failure(error: unknown): unknown {
  const { name, status } = (error ?? {}) as { name?: unknown; status?: unknown }
  return typeof status === 'number' ? { name, code: `http_${status}` } : error
}
