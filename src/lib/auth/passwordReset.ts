import {
  addDataAndFileToRequest,
  APIError,
  headersWithCors,
  type Payload,
  type PayloadHandler,
} from 'payload'

import { brand } from '@/lib/brand'
import { isHuman } from '@/lib/humanCheck'
import { limitPayloadRequest } from '@/lib/rateLimit'
import { safeErrorFields } from '@/lib/safeErrorFields'
import { ROBOT } from '@/lib/turnstileMessages'

import {
  type Account,
  accountByEmail,
  afterResponse,
  normalizeEmail,
  withReservedEmail,
} from './account'

/** O link do "esqueci a senha" vale 1 hora (o padrão do Payload, aqui à vista). */
export const RESET_TTL_MS = 60 * 60 * 1000
/** Pedido sem e-mail (a tela não deixa sair vazio). */
export const MISSING_EMAIL = 'Informe o seu e-mail.'

/**
 * O link da tela de nova senha da loja. O token vai depois do `#`: o navegador não o manda ao
 * servidor, então ele não chega a log nenhum (como a D-0016). O endereço é o da loja
 * (`serverURL` da configuração), nunca o `Host` do pedido: quem pede o e-mail não escolhe para
 * onde o link leva.
 */
const resetLink = (serverURL: string, token: string) =>
  `${serverURL}/reset-password#token=${encodeURIComponent(token)}`

const escapeHtml = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!,
  )

/**
 * O e-mail do "esqueci a senha", em HTML: nada da conta, nem o nome, só o link. Quem manda é
 * `requestPasswordReset`; o `auth.forgotPassword` da coleção `users` usa o mesmo texto, para um
 * envio do próprio Payload nunca sair com o link do painel.
 */
export const RESET_EMAIL = {
  subject: () => `${brand.name}: crie uma nova senha`,
  html: (serverURL: string, token: string) => {
    const link = escapeHtml(resetLink(serverURL, token))
    const name = escapeHtml(brand.name)
    return [
      '<p>Olá.</p>',
      `<p>Recebemos um pedido para criar uma nova senha na sua conta da ${name}.</p>`,
      `<p><a href="${link}">Criar nova senha</a></p>`,
      `<p>Se o link não abrir, copie este endereço no navegador:<br>${link}</p>`,
      `<p>O link é válido por ${RESET_TTL_MS / 3_600_000} hora. Não compartilhe este link com ninguém.</p>`,
      '<p>Se não foi você que pediu, ignore este e-mail: a sua senha continua a mesma.</p>',
    ].join('\n')
  },
} as const

/**
 * O trabalho do "esqueci a senha", depois da resposta: o `forgotPassword` do Payload grava o token
 * e a validade, sem mandar nada, e o e-mail sai depois, com a transação dele já fechada: um envio
 * lento não segura conexão do banco. Tudo dentro da cota do endereço (`withReservedEmail`, grupo
 * `passwordReset`: sem teto no dia, a espera dobra até uma hora). E-mail sem conta: nada. A conta por confirmar usa a
 * mesma cota, não a do código do cadastro: quem cadastra o e-mail de outra pessoa e gasta os
 * códigos do dia não tira dela esta saída (a senha nova pelo link confirma o e-mail).
 * Erro (banco, envio) só vai ao log, sem o e-mail: a cliente pede de novo.
 */
async function requestPasswordReset(
  payload: Payload,
  rawEmail: string,
  now = Date.now(),
): Promise<void> {
  let userID: Account['id'] | undefined
  try {
    const account = await accountByEmail(payload, rawEmail)
    if (!account) return
    userID = account.id
    await withReservedEmail(
      payload,
      account,
      now,
      async () => {
        // No tipo do Payload o token é sempre texto; sem achar a conta (apagada no meio), vem `null`.
        const token: string | null = await payload.forgotPassword({
          collection: 'users',
          data: { email: account.email },
          disableEmail: true,
        })
        if (token === null) return
        await payload.sendEmail({
          to: account.email,
          subject: RESET_EMAIL.subject(),
          html: RESET_EMAIL.html(payload.config.serverURL, token),
        })
      },
      'passwordReset',
    )
  } catch (error) {
    payload.logger.error({
      msg: 'Conta: falha no "esqueci a senha"',
      userID,
      ...safeErrorFields(error),
    })
  }
}

/**
 * `POST /api/users/forgot-password` (no lugar do endpoint do Payload; a loja e o painel usam o
 * mesmo). O do Payload grava o token e espera o envio só quando o e-mail tem conta: o tempo da
 * resposta contava se a conta existe (P-1320). Aqui o limite por IP vem antes, e o trabalho
 * roda depois da resposta (`afterResponse`): a resposta é a mesma, no mesmo tempo, tenha o e-mail
 * conta ou não. Sem e-mail: o 400 do Payload. Depois do limite, o anti-robô (decisão 7 da parte
 * 6, `isHuman`): sem o token aceito, 403 com o texto dele, no formato das rotas da loja. Por isso
 * o "esqueci a senha" do painel leva à tela da loja (`ForgotPasswordView`).
 */
export const forgotPasswordHandler: PayloadHandler = async (req) => {
  await addDataAndFileToRequest(req)
  const email = typeof req.data?.email === 'string' ? req.data.email : ''
  if (!normalizeEmail(email)) throw new APIError(MISSING_EMAIL, 400)
  await limitPayloadRequest(req, 'forgotPassword')
  if (!(await isHuman(req.data?.turnstileToken, req.headers))) {
    return Response.json(
      { error: ROBOT },
      {
        headers: headersWithCors({ headers: new Headers({ 'Cache-Control': 'no-store' }), req }),
        status: 403,
      },
    )
  }
  const payload = req.payload
  await afterResponse(() => requestPasswordReset(payload, email))
  return Response.json(
    { message: req.t('general:success') },
    { headers: headersWithCors({ headers: new Headers(), req }), status: 200 },
  )
}
