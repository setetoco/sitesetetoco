import type { Form as PluginForm } from '@payloadcms/plugin-form-builder/types'

import type { FormBlock as FormBlockData } from '@/payload-types'

import { FormBlock, type FormBlockType } from './Component'
import { publicForm } from './publicForm'

/**
 * O bloco de formulário com o formulário lido no servidor (`publicForm`): o
 * visitante recebe a relação só com o id. Formulário apagado: o bloco some.
 */
export async function FormBlockServer({
  form,
  enableIntro,
  introContent,
  blockName,
}: FormBlockData) {
  const loaded = await publicForm(form)
  if (!loaded) return null
  return (
    <FormBlock
      blockName={blockName ?? undefined}
      enableIntro={Boolean(enableIntro)}
      introContent={(introContent ?? undefined) as FormBlockType['introContent']}
      // o tipo do plugin difere do gerado (id em texto, e-mails obrigatórios); a tela não usa os e-mails
      form={loaded as unknown as PluginForm}
    />
  )
}
