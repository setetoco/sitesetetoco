import { ValidationError, type CollectionBeforeValidateHook } from 'payload'

import { EMAIL_INVALID, emailSchema } from '@/lib/emailRule'

/**
 * O e-mail da conta pela regra da loja (`emailSchema`), também quando ele chega pelo painel ou
 * pela API, onde só valeria a regra do Payload, sem tamanho máximo: o endereço que o cadastro
 * recusa não entra por outro caminho. Vale para o e-mail que entra (conta nova) ou muda. O que
 * já está gravado não é conferido de novo: na atualização o Payload completa o pedido com ele, e
 * a senha nova pelo link passa a conta inteira, sem a de antes (`originalDoc`); a conta gravada
 * com um endereço que a regra recusa segue salvando o resto. A regra do Payload segue valendo
 * depois.
 */
export const validateEmail: CollectionBeforeValidateHook = ({
  data,
  operation,
  originalDoc,
  req,
}) => {
  const email = (data as { email?: unknown } | undefined)?.email
  const previous = (originalDoc as { email?: unknown } | undefined)?.email
  const incoming = operation === 'create' || (originalDoc != null && email !== previous)
  if (!incoming || email === undefined || emailSchema.safeParse(email).success) return data
  throw new ValidationError(
    { collection: 'users', errors: [{ message: EMAIL_INVALID, path: 'email' }] },
    req.t,
  )
}
