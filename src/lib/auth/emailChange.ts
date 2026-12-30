import { type Payload, ValidationError } from 'payload'

import { brand, whatsappUrl } from '@/lib/brand'
import { consumeKeyLimit } from '@/lib/rateLimit'
import { safeErrorFields } from '@/lib/safeErrorFields'

import {
  type Account,
  accountByEmail,
  CODE_MINUTES,
  DO_NOT_SHARE,
  normalizeEmail,
  withReservedEmail,
} from './account'
import { CODE_MAX_ATTEMPTS, CODE_TTL_MS, codeHash, codeMatches, newCode } from './emailCode'

/** O código da troca vale só para esta conta e este endereço novo (e nunca como o do cadastro). */
const changeKey = (id: Account['id'], email: string) => `${id}:troca:${email}`

const NO_CHANGE = { email: null, hash: null, expiresAt: null, attempts: null }

/** A troca de e-mail na unique do e-mail: o endereço ganhou dona no meio. */
const emailTaken = (error: unknown) =>
  error instanceof ValidationError &&
  (error.data as { errors?: { path?: string }[] } | undefined)?.errors?.some(
    (e) => e.path === 'email',
  ) === true

/** Textos dos e-mails da troca (texto puro, nada do que a pessoa digitou além do endereço). */
export const EMAIL_CHANGE_EMAILS = {
  code: (code: string) => ({
    subject: `${brand.name}: código para trocar o e-mail da conta`,
    text: [
      'Olá.',
      '',
      `Seu código para usar este e-mail na sua conta da ${brand.name} é:`,
      '',
      code,
      '',
      `Ele é válido por ${CODE_MINUTES} minutos. ${DO_NOT_SHARE}`,
      '',
      'Se não foi você que pediu, ignore este e-mail.',
    ].join('\n'),
  }),
  /**
   * Onde pedir ajuda (D-0052): o WhatsApp da loja, só quando há número real (`brand.whatsapp`;
   * sem ele, o site não mostra WhatsApp nenhum, e o e-mail não o promete).
   */
  changed: (serverURL: string, whatsapp: string | null = whatsappUrl()) => ({
    subject: `${brand.name}: o e-mail da sua conta foi trocado`,
    text: [
      'Olá.',
      '',
      `O e-mail da sua conta na ${brand.name} foi trocado. Este endereço não recebe mais os e-mails da conta.`,
      '',
      whatsapp
        ? `Se não foi você, fale agora com o atendimento da loja pelo WhatsApp: ${whatsapp}`
        : `Se não foi você, fale agora com o atendimento da loja: ${serverURL}`,
    ].join('\n'),
  }),
} as const

/** O endereço novo já recebeu os códigos do dia: a reserva da conta volta, sem erro no log. */
class TargetFull extends Error {}

const byID = (payload: Payload, id: Account['id']) =>
  payload.db.findOne<Account>({ collection: 'users', where: { id: { equals: id } } })

/**
 * Pede a troca do e-mail da conta (P-1144, D-0047), depois da resposta e com a senha atual já
 * conferida por quem chama: manda um código ao endereço novo. Endereço que já tem conta: o mesmo
 * caminho (gasta a cota, grava a troca pendente com um código que ninguém recebe), só o e-mail não
 * sai; quem pediu não fica sabendo que o endereço tem dona. Cota própria da troca (1 por minuto,
 * 5 por dia), separada da do cadastro.
 */
export async function requestEmailChange(
  payload: Payload,
  userID: Account['id'],
  rawEmail: string,
  now = Date.now(),
): Promise<void> {
  const email = normalizeEmail(rawEmail)
  try {
    const account = await byID(payload, userID)
    if (!account || normalizeEmail(account.email) === email) return
    // Endereço com dona: tudo igual (a reserva, a troca pendente), menos o envio. Quem pediu vê na
    // própria conta a cota e a troca pendente; nada nelas conta se o endereço tem dona. A conta
    // por confirmar não é dona (qualquer pessoa cadastra qualquer endereço): o código sai, e
    // a troca confirmada a apaga (`confirmEmailChange`).
    const holder = await accountByEmail(payload, email)
    const taken = !!holder && !holder.emailUnconfirmed
    try {
      await withReservedEmail(
        payload,
        account,
        now,
        async () => {
          // No máximo 5 códigos por dia para o mesmo endereço, de todas as contas (D-0098): conta
          // só o que vai sair, antes de gravar. Passou: nada gravado (o código que ela já tem segue
          // valendo) e a cota da conta volta; a resposta, já dada, é a mesma.
          if (!taken) {
            const target = await consumeKeyLimit(payload, 'emailChangeTarget', `email:${email}`)
            if (!target.ok) throw new TargetFull()
          }
          const code = newCode()
          await payload.db.updateOne({
            collection: 'users',
            where: { id: { equals: account.id } },
            data: {
              emailChange: {
                email,
                hash: codeHash(payload.secret, changeKey(account.id, email), code),
                expiresAt: new Date(now + CODE_TTL_MS).toISOString(),
                attempts: 0,
              },
            },
          })
          if (!taken) await payload.sendEmail({ to: email, ...EMAIL_CHANGE_EMAILS.code(code) })
        },
        'emailChange',
      )
    } catch (error) {
      if (!(error instanceof TargetFull)) throw error
      payload.logger.warn({
        msg: 'Conta: o endereço novo já recebeu os códigos do dia; este não saiu',
        userID,
      })
    }
  } catch (error) {
    payload.logger.error({
      msg: 'Conta: falha ao pedir a troca do e-mail',
      userID,
      ...safeErrorFields(error),
    })
  }
}

/**
 * Confere o código da troca e troca o e-mail (e apaga a conta por confirmar que ocupava o
 * endereço novo). `false` para código errado, vencido, já gasto, sem
 * tentativas, sem troca pedida ou endereço que ganhou dona no meio: o mesmo para todos. Cada
 * pedido gasta uma tentativa antes de comparar, numa troca atômica. Devolve o e-mail antigo, que
 * recebe o aviso da troca.
 */
export async function confirmEmailChange(
  payload: Payload,
  userID: Account['id'],
  code: string,
  /** A sessão de quem confirma (`_sid`): a única que segue entrada (D-0052, P-1164). */
  keepSession: string | undefined,
  now = Date.now(),
): Promise<{ previousEmail: string } | false> {
  const account = await byID(payload, userID)
  const pending = account?.emailChange
  const attempts = pending?.attempts ?? 0
  if (
    !account ||
    !pending?.email ||
    !pending.hash ||
    !pending.expiresAt ||
    attempts >= CODE_MAX_ATTEMPTS ||
    Date.parse(pending.expiresAt) <= now
  )
    return false
  const spent = await payload.db.updateOne({
    collection: 'users',
    where: {
      and: [
        { id: { equals: account.id } },
        { 'emailChange.hash': { equals: pending.hash } },
        { 'emailChange.attempts': { equals: attempts } },
      ],
    },
    data: { emailChange: { attempts: attempts + 1 } },
  })
  const key = changeKey(account.id, pending.email)
  if (!spent || !codeMatches(payload.secret, key, code, pending.hash)) return false
  // Numa transação: a conta por confirmar só sai junto com a troca.
  const transactionID = (await payload.db.beginTransaction()) ?? undefined
  const req = { transactionID }
  try {
    // O código chegou ao endereço novo: a conta por confirmar que o ocupava (o cadastro de
    // qualquer pessoa, que nunca entrou nem comprou) sai. Um `DELETE` só, com a condição nele: a
    // conta que confirma no mesmo instante fica, e a troca abaixo falha no e-mail único.
    await payload.db.deleteMany({
      collection: 'users',
      where: {
        and: [{ email: { equals: pending.email } }, { emailUnconfirmed: { equals: true } }],
      },
      req,
    })
    const changed = await payload.db.updateOne({
      collection: 'users',
      where: {
        and: [{ id: { equals: account.id } }, { 'emailChange.hash': { equals: pending.hash } }],
      },
      // O link do "esqueci a senha" que foi ao e-mail antigo deixa de valer, e os outros aparelhos
      // saem da conta (D-0052): como na troca da senha, só quem trocou segue entrado.
      data: {
        email: pending.email,
        emailChange: NO_CHANGE,
        resetPasswordToken: null,
        resetPasswordExpiration: null,
        sessions: (account.sessions ?? []).filter((session) => session.id === keepSession),
      },
      req,
    })
    if (!changed) {
      if (transactionID !== undefined) await payload.db.rollbackTransaction(transactionID)
      return false
    }
    if (transactionID !== undefined) await payload.db.commitTransaction(transactionID)
    return { previousEmail: account.email }
  } catch (error) {
    if (transactionID !== undefined) await payload.db.rollbackTransaction(transactionID)
    // O endereço ganhou dona depois do pedido (o e-mail é único): não troca. Outro erro sobe.
    if (emailTaken(error)) return false
    throw error
  }
}

/** Avisa o e-mail antigo da troca (quem perdeu a conta fica sabendo). */
export async function noticeEmailChanged(
  payload: Payload,
  previousEmail: string,
  userID: Account['id'],
) {
  try {
    await payload.sendEmail({
      to: previousEmail,
      ...EMAIL_CHANGE_EMAILS.changed(payload.config.serverURL),
    })
  } catch (error) {
    payload.logger.error({
      msg: 'Conta: falha no aviso da troca do e-mail',
      userID,
      ...safeErrorFields(error),
    })
  }
}
