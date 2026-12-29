import { after } from 'next/server'
import type { Payload, Where } from 'payload'

import { brand } from '@/lib/brand'
import { safeErrorFields } from '@/lib/safeErrorFields'
import type { User } from '@/payload-types'

import {
  ACCOUNT_EMAIL_WINDOW_MS,
  ACCOUNT_EMAILS_PER_DAY,
  CODE_MAX_ATTEMPTS,
  CODE_RESEND_INTERVAL_MS,
  CODE_TTL_MS,
  codeHash,
  codeMatches,
  newCode,
} from './emailCode'
import { equalWork, hashPassword, passwordMatches } from './password'

/** O e-mail como o Payload o guarda e procura. */
export const normalizeEmail = (email: string) => email.toLowerCase().trim()

/** A conta com os campos internos (lidos direto no banco; a API nunca os mostra). */
export type Account = Pick<
  User,
  'id' | 'email' | 'emailUnconfirmed' | 'emailCode' | 'emailChange' | 'passwordReset' | 'sessions'
> & {
  hash?: string | null
  salt?: string | null
}

export async function accountByEmail(payload: Payload, email: string): Promise<Account | null> {
  return payload.db.findOne<Account>({
    collection: 'users',
    where: { email: { equals: normalizeEmail(email) } },
  })
}

/**
 * Trabalho da conta depois da resposta (o `after` do Next): a resposta sai antes de saber se o
 * e-mail tem conta, e o tempo dela não conta nada. É melhor esforço (o guia do Next): se o
 * processo cair no meio, a cliente pede de novo ("reenviar" ou o cadastro) e nada fica pela
 * metade que a impeça. Fora de um pedido do Next (testes, scripts), roda na hora.
 */
export async function afterResponse(work: () => Promise<void>): Promise<void> {
  try {
    after(work)
  } catch {
    // Em produção a hospedagem tem de dar o `after` (P-1162): sem ele, o tempo volta a contar.
    if (process.env.NODE_ENV === 'production')
      console.error('Conta: sem o `after` do Next; o trabalho roda antes da resposta')
    await work()
  }
}

/** A contagem dos e-mails da conta, guardada no grupo de cada fluxo. */
type EmailQuota = {
  sentAt?: string | null
  windowStartedAt?: string | null
  sentInWindow?: number | null
}

/**
 * O grupo que guarda a contagem: o do código da conta (cadastro, reenviar, "já tem conta"), o da
 * troca de e-mail ou o do "esqueci a senha". Cotas separadas: o cadastro com o
 * e-mail de uma conta confirmada (que qualquer pessoa faz) não gasta os códigos da troca de
 * e-mail nem os links de senha nova da dona.
 */
export type EmailQuotaGroup = 'emailCode' | 'emailChange' | 'passwordReset'

/** A espera máxima entre dois e-mails do "esqueci a senha" do mesmo endereço. */
const RESET_MAX_WAIT_MS = 60 * 60_000

/**
 * Quanto esperar depois do último e-mail, com `sent` e-mails nas 24 horas, e quantos cabem nelas.
 * - Código da conta e troca de e-mail: um por minuto, `ACCOUNT_EMAILS_PER_DAY` por dia.
 * - "Esqueci a senha": sem teto no dia (um teto deixaria qualquer pessoa, com 5 pedidos, tirar da
 *   dona o link de senha nova por 24 horas); a espera dobra a cada e-mail (1, 2, 4... minutos) até
 *   uma hora. Uns 30 por dia, e a dona espera no máximo uma hora.
 */
const QUOTA_RULES: Record<EmailQuotaGroup, { wait: (sent: number) => number; perDay: number }> = {
  emailCode: { wait: () => CODE_RESEND_INTERVAL_MS, perDay: ACCOUNT_EMAILS_PER_DAY },
  emailChange: { wait: () => CODE_RESEND_INTERVAL_MS, perDay: ACCOUNT_EMAILS_PER_DAY },
  passwordReset: {
    wait: (sent) =>
      Math.min(CODE_RESEND_INTERVAL_MS * 2 ** Math.max(sent - 1, 0), RESET_MAX_WAIT_MS),
    perDay: Number.POSITIVE_INFINITY,
  },
}

/**
 * Reserva o envio de um e-mail do fluxo, dentro da regra do grupo (`QUOTA_RULES`). A reserva é
 * uma troca atômica do `sentAt`: dois pedidos ao mesmo tempo (o clique duplo no "reenviar")
 * mandam um e-mail só, e o código que chega é o que vale. Grava só a contagem (o resto do grupo
 * fica). Devolve a contagem gravada, ou `null` (não manda).
 */
async function reserveEmail(
  payload: Payload,
  account: Account,
  group: EmailQuotaGroup,
  now: number,
): Promise<EmailQuota | null> {
  const rule = QUOTA_RULES[group]
  const current: EmailQuota = account[group] ?? {}
  const newWindow =
    !current.windowStartedAt || now - Date.parse(current.windowStartedAt) >= ACCOUNT_EMAIL_WINDOW_MS
  const sentInWindow = newWindow ? 0 : (current.sentInWindow ?? 0)
  // Na virada das 24 horas, a espera mínima (o minuto) continua valendo.
  if (current.sentAt && now - Date.parse(current.sentAt) < rule.wait(sentInWindow)) return null
  if (sentInWindow >= rule.perDay) return null
  const next: EmailQuota = {
    sentAt: new Date(now).toISOString(),
    windowStartedAt: newWindow ? new Date(now).toISOString() : current.windowStartedAt,
    sentInWindow: sentInWindow + 1,
  }
  const reserved = await payload.db.updateOne({
    collection: 'users',
    where: {
      and: [
        { id: { equals: account.id } },
        current.sentAt
          ? { [`${group}.sentAt`]: { equals: current.sentAt } }
          : { [`${group}.sentAt`]: { exists: false } },
      ],
    },
    data: { [group]: next },
  })
  return reserved ? next : null
}

export const CODE_MINUTES = CODE_TTL_MS / 60_000

/**
 * Textos dos e-mails da conta: texto puro e nada do que a pessoa digitou (nem o nome), para o
 * cadastro não servir de envio de texto de terceiros pela loja.
 */
/** O aviso contra golpe dos e-mails com código (D-0052): quem rouba conta pede o código fingindo ser a loja. */
export const DO_NOT_SHARE = `Não compartilhe este código com ninguém: a ${brand.name} nunca pede código por telefone, WhatsApp ou e-mail.`

const ACCOUNT_EMAILS = {
  code: (code: string) => ({
    subject: `${brand.name}: código para confirmar o seu e-mail`,
    text: [
      'Olá.',
      '',
      `Seu código para confirmar o e-mail na ${brand.name} é:`,
      '',
      code,
      '',
      `Ele é válido por ${CODE_MINUTES} minutos. ${DO_NOT_SHARE}`,
      '',
      'Se não foi você que criou a conta, ignore este e-mail.',
    ].join('\n'),
  }),
  alreadyHasAccount: (serverURL: string) => ({
    subject: `${brand.name}: você já tem conta`,
    text: [
      'Olá.',
      '',
      `Alguém tentou criar uma conta na ${brand.name} com este e-mail, que já tem conta.`,
      '',
      `Se foi você, entre com a sua senha: ${serverURL}/login`,
      `Esqueceu a senha? Crie uma nova: ${serverURL}/forgot-password`,
      '',
      'Se não foi você, ignore este e-mail. A sua conta continua como está.',
    ].join('\n'),
  }),
} as const

/**
 * Manda um e-mail da conta dentro de uma reserva (`reserveEmail`). Falhou no meio (o envio, o
 * banco): devolve só o minuto, para a cliente poder pedir de novo na hora; a cota do dia fica
 * gasta, para quem faz o envio falhar de propósito não ganhar códigos sem fim. O erro sobe.
 * `false`: sem reserva, nada foi feito.
 */
export async function withReservedEmail(
  payload: Payload,
  account: Account,
  now: number,
  send: (reserved: EmailQuota) => Promise<void>,
  group: EmailQuotaGroup = 'emailCode',
): Promise<boolean> {
  const reserved = await reserveEmail(payload, account, group, now)
  if (!reserved) return false
  try {
    await send(reserved)
  } catch (error) {
    await payload.db.updateOne({
      collection: 'users',
      where: {
        and: [{ id: { equals: account.id } }, { [`${group}.sentAt`]: { equals: reserved.sentAt } }],
      },
      data: { [group]: { sentAt: account[group]?.sentAt ?? null } },
    })
    throw error
  }
  return true
}

/** Só enquanto a conta não confirmou: a troca atômica não escreve numa conta que acabou de confirmar. */
const stillUnconfirmed = (id: Account['id']): { and: Where[] } => ({
  and: [{ id: { equals: id } }, { emailUnconfirmed: { equals: true } }],
})

/**
 * Grava um código novo na reserva (só o resumo, validade e tentativas zeradas) e o manda, só se a
 * conta ainda não confirmou. Devolve o resumo gravado, ou `null`.
 */
async function issueCode(
  payload: Payload,
  account: Account,
  reserved: EmailQuota,
  now: number,
): Promise<string | null> {
  const code = newCode()
  const hash = codeHash(payload.secret, account.id, code)
  const written = await payload.db.updateOne({
    collection: 'users',
    where: stillUnconfirmed(account.id),
    data: {
      emailCode: {
        ...reserved,
        hash,
        expiresAt: new Date(now + CODE_TTL_MS).toISOString(),
        attempts: 0,
      },
    },
  })
  if (!written) return null
  await payload.sendEmail({ to: account.email, ...ACCOUNT_EMAILS.code(code) })
  return hash
}

/** Um código novo, se o envio couber na reserva. O código anterior deixa de valer. */
const sendCode = (payload: Payload, account: Account, now: number) =>
  withReservedEmail(payload, account, now, async (reserved) => {
    await issueCode(payload, account, reserved, now)
  })

export type SignUpInput = { name: string; email: string; password: string }

/**
 * A conta que ninguém confirmou ganha um código novo e, só depois de ele sair, o nome e a senha
 * de quem pediu (dentro do minuto e da cota do dia, ou se o envio falha, nada muda). É o caminho
 * do cadastro refeito e do "Reenviar código": o código e a senha andam sempre juntos.
 */
const renewPending = (
  payload: Payload,
  existing: Account,
  input: Pick<SignUpInput, 'name' | 'password'>,
  now: number,
) =>
  withReservedEmail(payload, existing, now, async (reserved) => {
    const hash = await issueCode(payload, existing, reserved, now)
    if (!hash) return
    // Depois do envio (um envio que falhou não troca nada) e numa troca atômica: só a conta
    // ainda por confirmar, com o código que acabou de sair; nunca a conta que confirmou no meio.
    const sentCode = { 'emailCode.hash': { equals: hash } }
    try {
      await payload.db.updateOne({
        collection: 'users',
        where: { and: [...stillUnconfirmed(existing.id).and, sentCode] },
        data: { name: input.name, ...(await hashPassword(payload, input.password)) },
      })
    } catch (error) {
      // A senha nova não entrou: o código que saiu não pode valer com a antiga (quem a sabe
      // não o recebeu). Ele deixa de valer, e o erro devolve o minuto para pedir de novo.
      await payload.db.updateOne({
        collection: 'users',
        where: { and: [{ id: { equals: existing.id } }, sentCode] },
        data: { emailCode: { hash: null } },
      })
      throw error
    }
  })

/**
 * Cadastro da cliente (P-1144, P-1208, D-0047), depois da resposta: quem pede não fica sabendo,
 * nem pelo tempo, se o e-mail já tem conta.
 * - E-mail novo: cria a conta, ainda não confirmada (não entra antes do código), e manda o código.
 * - Conta que ninguém confirmou: troca o nome e a senha só depois de um código novo sair (dentro
 *   do minuto e da cota do dia, ou se o envio falha, nada muda). O código confirma só com a senha atual da conta
 *   (`confirmCode`): quem trocou a senha não recebe o código, e quem recebe o código não sabe a
 *   senha nova; o último cadastro, com o último código, é o que vale. Quem entrou depois de um
 *   cadastro alheio no seu e-mail fica com a conta: a senha passa a ser a dela.
 * - Conta confirmada: manda à dona o aviso "você já tem conta", sem mudar nada.
 * A senha já passou pela regra (D-0034) em quem chama.
 */
export async function signUp(payload: Payload, input: SignUpInput, now = Date.now()) {
  const email = normalizeEmail(input.email)
  let userID: Account['id'] | undefined
  try {
    const existing = await accountByEmail(payload, email)
    userID = existing?.id
    if (!existing) {
      // A conta do dono vem antes de qualquer cadastro da loja (P-2407).
      if ((await payload.count({ collection: 'users' })).totalDocs === 0) {
        payload.logger.error({ msg: 'Conta: cadastro recusado, a loja ainda não tem o admin' })
        return
      }
      const created = await payload.create({
        collection: 'users',
        data: { name: input.name, email, password: input.password, emailUnconfirmed: true },
        context: { publicSignup: true },
        disableVerificationEmail: true,
        overrideAccess: true,
      })
      userID = created.id
      await sendCode(payload, { id: created.id, email, emailCode: undefined }, now)
      return
    }
    if (existing.emailUnconfirmed) {
      await renewPending(payload, existing, input, now)
      return
    }
    await withReservedEmail(payload, existing, now, async () => {
      await payload.sendEmail({
        to: email,
        ...ACCOUNT_EMAILS.alreadyHasAccount(payload.config.serverURL),
      })
    })
  } catch (error) {
    // Duas vezes ao mesmo tempo (o e-mail único recusa a 2ª), banco ou e-mail fora: a cliente pede
    // de novo. O log leva só o id, nunca o e-mail.
    payload.logger.error({ msg: 'Conta: falha no cadastro', userID, ...safeErrorFields(error) })
  }
}

/**
 * "Reenviar código": um código novo para a conta que ainda não confirmou o e-mail, com o nome e
 * a senha que estão na tela (`renewPending`). Para os outros e-mails (sem conta, já confirmada)
 * não faz nada; quem chama responde igual. A senha já passou pela regra (D-0034) em quem chama.
 */
export async function resendCode(payload: Payload, input: SignUpInput, now = Date.now()) {
  let userID: Account['id'] | undefined
  try {
    const account = await accountByEmail(payload, input.email)
    if (!account?.emailUnconfirmed) return
    userID = account.id
    await renewPending(payload, account, input, now)
  } catch (error) {
    payload.logger.error({
      msg: 'Conta: falha ao reenviar o código',
      userID,
      ...safeErrorFields(error),
    })
  }
}

/**
 * Confere o código com a senha da conta e confirma o e-mail. `false` para código errado, vencido,
 * já gasto, sem tentativas, senha que não é a atual ou e-mail sem conta pendente: quem chama dá a
 * mesma resposta a todos.
 * - A senha vem antes: quem não sabe a senha não gasta as tentativas do código da dona.
 * - Com a senha certa, cada pedido gasta uma tentativa antes de comparar o código, numa troca
 *   atômica (pedidos ao mesmo tempo não ganham palpites a mais).
 * - A conta só confirma com a senha que foi conferida: as duas gravações pedem a mesma senha
 *   guardada, e um cadastro refeito no meio não confirma com a senha de outra pessoa.
 * - Toda recusa sem gravação faz o mesmo trabalho: uma busca, um PBKDF2 e a mesma troca atômica,
 *   que não acha a linha. A recusa com a senha certa grava a tentativa; por isso quem chama
 *   segura toda recusa até o mesmo tempo mínimo (`CODE_REFUSAL_MS`), e o tempo da resposta não
 *   diz se o e-mail tem conta, confirmada ou por confirmar.
 */
export async function confirmCode(
  payload: Payload,
  rawEmail: string,
  code: string,
  password: string,
  now = Date.now(),
): Promise<boolean> {
  const account = await accountByEmail(payload, rawEmail)
  const stored = account?.emailCode
  const attempts = stored?.attempts ?? 0
  const usable =
    account?.emailUnconfirmed &&
    stored?.expiresAt &&
    attempts < CODE_MAX_ATTEMPTS &&
    Date.parse(stored.expiresAt) > now
  /** A mesma troca atômica da tentativa, que nunca acha a linha (nem o id 0 nem -1 tentativas). */
  const missedWrite = () =>
    payload.db.updateOne({
      collection: 'users',
      where: {
        and: [{ id: { equals: account?.id ?? 0 } }, { 'emailCode.attempts': { equals: -1 } }],
      },
      data: { emailCode: { attempts: attempts + 1 } },
    })
  if (!account || !stored?.hash || !usable) {
    await equalWork(payload, password)
    await missedWrite()
    return false
  }
  if (!(await passwordMatches(account, password))) {
    await missedWrite()
    return false
  }
  // A senha conferida acima ainda é a da conta em cada gravação.
  const samePassword: Where[] = [
    { hash: { equals: account.hash } },
    { salt: { equals: account.salt } },
  ]
  const spent = await payload.db.updateOne({
    collection: 'users',
    where: {
      and: [
        { id: { equals: account.id } },
        ...samePassword,
        { 'emailCode.hash': { equals: stored.hash } },
        { 'emailCode.attempts': { equals: attempts } },
      ],
    },
    // Só a tentativa: a contagem dos e-mails (`sentAt`...) pode ter mudado depois da leitura.
    data: { emailCode: { attempts: attempts + 1 } },
  })
  if (!spent || !codeMatches(payload.secret, account.id, code, stored.hash)) return false
  const confirmed = await payload.db.updateOne({
    collection: 'users',
    where: {
      and: [
        { id: { equals: account.id } },
        ...samePassword,
        { 'emailCode.hash': { equals: stored.hash } },
      ],
    },
    data: {
      emailUnconfirmed: false,
      emailCode: { hash: null, expiresAt: null, attempts: null },
    },
  })
  return !!confirmed
}
