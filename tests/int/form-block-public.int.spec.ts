// @vitest-environment node
import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'

import { publicForm } from '@/blocks/Form/publicForm'
import config from '@/payload.config'

// A tela do formulário (cliente) não roda no ambiente node: aqui conta o que ela recebe.
vi.mock('@/blocks/Form/Component', () => ({ FormBlock: () => null }))
vi.mock('@payloadcms/plugin-ecommerce/client/react', () => ({ useCart: () => ({}) }))

/**
 * O formulário do painel (o de contato) é lido só pelo admin (os e-mails de
 * aviso moram nele). Na página do visitante a relação chega só com o id: o
 * bloco lê no servidor só o que a tela precisa, sem os e-mails.
 */
let payload: Payload
let formId: number

beforeAll(async () => {
  payload = await getPayload({ config })
  const form = await payload.create({
    collection: 'forms',
    data: {
      title: 'Contato (teste do bloco)',
      submitButtonLabel: 'Enviar',
      confirmationType: 'message',
      confirmationMessage: {
        root: {
          type: 'root',
          children: [
            {
              type: 'paragraph',
              children: [{ type: 'text', text: 'Recebido.', version: 1 }],
              version: 1,
            },
          ],
          direction: null,
          format: '',
          indent: 0,
          version: 1,
        },
      },
      fields: [{ blockType: 'text', name: 'nome', label: 'Nome', required: true }],
      emails: [{ emailTo: 'dono@example.com', subject: 'Contato' }],
    },
  })
  formId = form.id
})

afterAll(async () => {
  if (formId) await payload.delete({ collection: 'forms', id: formId })
})

describe('publicForm', () => {
  test('premissa: o visitante não lê o formulário (a relação populada volta só o id)', async () => {
    await expect(payload.find({ collection: 'forms', overrideAccess: false })).rejects.toThrow(
      'permissão',
    )
  })

  test('o visitante recebe só o id na página: o bloco lê os campos no servidor, sem os e-mails', async () => {
    const form = await publicForm(formId)

    expect(form).toMatchObject({
      id: formId,
      submitButtonLabel: 'Enviar',
      confirmationType: 'message',
      fields: [expect.objectContaining({ blockType: 'text', name: 'nome' })],
    })
    expect(form).not.toHaveProperty('emails')
  })

  test('o admin (pré-visualização) recebe o formulário inteiro: os e-mails saem também', async () => {
    const full = await payload.findByID({ collection: 'forms', id: formId })
    const form = await publicForm(full)

    expect(form).toMatchObject({ id: formId, submitButtonLabel: 'Enviar' })
    expect(form).not.toHaveProperty('emails')
  })

  test('formulário apagado: nada (o bloco some)', async () => {
    expect(await publicForm(2_000_000_000)).toBeNull()
  })

  test('formulário apagado com a página publicada (a relação vira null no banco): nada, sem erro', async () => {
    expect(await publicForm(null)).toBeNull()
  })
})

describe('campos do formulário no painel', () => {
  test('sem País e Estado: a loja vende só no Brasil (as listas eram do modelo americano)', async () => {
    const forms = (await config).collections.find((collection) => collection.slug === 'forms')
    const fields = forms?.fields.find((field) => 'name' in field && field.name === 'fields')
    const slugs = fields && 'blocks' in fields ? fields.blocks.map((block) => block.slug) : []

    expect(slugs).toContain('text')
    expect(slugs).not.toContain('country')
    expect(slugs).not.toContain('state')
  })
})

describe('FormBlockServer', () => {
  test('a página do visitante (relação só com o id) chega ao formulário da tela com os campos', async () => {
    const { FormBlockServer } = await import('@/blocks/Form/Server')
    const element = await FormBlockServer({ form: formId, blockType: 'formBlock' })

    expect(element?.props.form).toMatchObject({
      id: formId,
      fields: [expect.objectContaining({ name: 'nome' })],
    })
    expect(element?.props.form).not.toHaveProperty('emails')
  })

  test('a página monta o bloco de formulário por ele (não pela tela direto)', async () => {
    const [{ RenderBlocks }, { FormBlockServer }] = await Promise.all([
      import('@/blocks/RenderBlocks'),
      import('@/blocks/Form/Server'),
    ])
    const page = await RenderBlocks({
      blocks: [{ blockType: 'formBlock', form: formId, blockName: 'Contato' }],
    })
    const [boundary] = page?.props.children
    expect(boundary.props.children.props.children.type).toBe(FormBlockServer)
    // a âncora é o nome do bloco no painel
    expect(boundary.props.children.props.id).toBe('contato')
  })
})
