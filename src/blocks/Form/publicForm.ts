import configPromise from '@payload-config'
import { getPayload } from 'payload'

import type { Form } from '@/payload-types'

/** O que a tela do formulário usa; os e-mails de aviso (endereços do dono) ficam de fora. */
const PUBLIC_FIELDS = {
  title: true,
  fields: true,
  submitButtonLabel: true,
  confirmationType: true,
  confirmationMessage: true,
  redirect: true,
} as const

/**
 * O formulário do bloco, lido no servidor. A coleção só é lida pelo admin (os
 * e-mails moram nela): na página do visitante a relação chega só com o id, e o
 * bloco ficava sem campos. Lê com `overrideAccess` só os campos acima (o mesmo
 * para o admin na pré-visualização). `null` se o formulário não existe mais.
 */
export async function publicForm(form: number | Form) {
  const payload = await getPayload({ config: configPromise })
  return payload.findByID({
    collection: 'forms',
    id: typeof form === 'object' ? form.id : form,
    depth: 0,
    overrideAccess: true,
    select: PUBLIC_FIELDS,
    disableErrors: true,
  })
}
