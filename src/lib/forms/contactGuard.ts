import type { BeforeEmail } from '@payloadcms/plugin-form-builder/types'
import { APIError, type CollectionBeforeOperationHook } from 'payload'

import { isAdmin } from '@/access/isAdmin'
import { isHuman } from '@/lib/humanCheck'
import { ROBOT } from '@/lib/turnstileMessages'
import { TURNSTILE_ACTIONS } from '@/lib/turnstilePublic'

/**
 * O anti-robô no envio dos formulários do site (decisão 7 da parte 6): o envio pela `/api` só
 * nasce com o token do Turnstile aceito; sem ele, 403 com o texto do anti-robô, antes de gravar
 * e de mandar e-mail. O token sai dos dados (não é gravado). O servidor (Local API, o seed) e o
 * admin no painel não passam por ele. Vem depois do limite por IP (`limitWrites('contact')`).
 */
export const requireHumanSubmission: CollectionBeforeOperationHook = async ({
  args,
  operation,
  req,
}) => {
  if (operation !== 'create') return args
  const data = args.data as Record<string, unknown> | undefined
  const token = data?.turnstileToken
  if (data) delete data.turnstileToken
  if (args.overrideAccess === true || isAdmin({ req })) return args
  if (!(await isHuman(token, req.headers, TURNSTILE_ACTIONS.contact)))
    throw new APIError(ROBOT, 403, null, true)
  return args
}

/** Os campos do e-mail que dizem para quem vai e quem manda: nunca do que o visitante digitou. */
const ADDRESS_FIELDS = ['emailTo', 'cc', 'bcc', 'emailFrom'] as const

type EmailConfig = Partial<Record<(typeof ADDRESS_FIELDS)[number], string | null>>

/**
 * Nenhum e-mail do formulário vai a um endereço digitado pelo visitante (decisão 7): o e-mail
 * cujo destino, cópia, cópia oculta ou remetente tem um campo do formulário (`{{...}}`) não sai;
 * os outros saem. O "responder a" pode vir do formulário (responder não manda nada). Lê a
 * configuração do formulário (o plugin entrega os e-mails já montados, na mesma ordem).
 */
export const dropVisitorAddressedEmails: BeforeEmail = async (emails, { data, req }) => {
  const formID = (data as { form?: unknown } | undefined)?.form
  const id = typeof formID === 'object' && formID !== null ? (formID as { id: unknown }).id : formID
  if (typeof id !== 'number' && typeof id !== 'string') return []
  const form = await req.payload.findByID({ collection: 'forms', id, depth: 0, req })
  const configs = (form.emails ?? []) as EmailConfig[]
  const kept = emails.filter((_email, i) => {
    const config = configs[i]
    return config !== undefined && ADDRESS_FIELDS.every((field) => !config[field]?.includes('{{'))
  })
  if (kept.length < emails.length) {
    req.payload.logger.warn({
      msg: 'Formulário: e-mail com endereço vindo do visitante não enviado',
      formID: id,
    })
  }
  return kept
}
