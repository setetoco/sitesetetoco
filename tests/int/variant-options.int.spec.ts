import { revalidateTag } from 'next/cache'
import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'

/**
 * Opção de variação vira parte do endereço da página de produto
 * (`?variacao=verde-musgo`, slug pt-BR do `value`): duas opções do mesmo tipo
 * com o mesmo slug seriam o mesmo endereço. Mudar ou apagar opção ou tipo
 * revalida a tag `catalog` (a página de produto fica em cache por ela;
 * `revalidateTag` é um `vi.fn()` do `vitest.setup.ts`). Provado pela API local
 * no banco de teste, sem rede.
 */
let payload: Payload
const startedAt = new Date()
const ts = startedAt.getTime()

/** Erro de validação do Payload: campo reprovado e mensagem mostrada no painel. */
async function invalidFields(
  promise: Promise<unknown>,
): Promise<{ path: string; message: string }[]> {
  try {
    await promise
  } catch (error) {
    const data = (error as { data?: { errors?: { path: string; message: string }[] } }).data
    return (data?.errors ?? []).map(({ path, message }) => ({ path, message }))
  }
  return []
}

let cor: number
let acabamento: number
let verdeMusgo: number

beforeAll(async () => {
  payload = await getPayload({ config })
  cor = (
    await payload.create({ collection: 'variantTypes', data: { name: `cor-${ts}`, label: 'Cor' } })
  ).id
  acabamento = (
    await payload.create({
      collection: 'variantTypes',
      data: { name: `acabamento-${ts}`, label: 'Acabamento' },
    })
  ).id
  verdeMusgo = (
    await payload.create({
      collection: 'variantOptions',
      data: { variantType: cor, label: 'Verde Musgo', value: 'Verde Musgo' },
    })
  ).id
})

afterAll(() => deleteDocsCreatedSince(startedAt))

describe('valor da opção é único por tipo, como slug do endereço', () => {
  test('mesmo slug no mesmo tipo é recusado no campo valor, com mensagem em pt-BR', async () => {
    // "Verde-Músgo" ≠ "Verde Musgo" como texto; igual como slug (verde-musgo).
    const duplicate = payload.create({
      collection: 'variantOptions',
      data: { variantType: cor, label: 'Verde-Músgo', value: 'Verde-Músgo' },
    })
    expect(await invalidFields(duplicate)).toEqual([
      { path: 'value', message: 'Já existe uma opção com esse valor neste tipo de variação.' },
    ])
  })

  test('valor sem letra nem número (slug vazio) é recusado, antes de conferir repetição', async () => {
    const empty = payload.create({
      collection: 'variantOptions',
      data: { variantType: cor, label: 'Traços', value: '---' },
    })
    expect(await invalidFields(empty)).toEqual([
      { path: 'value', message: 'Use ao menos uma letra ou número.' },
    ])
  })

  test('valor com letra é aceito', async () => {
    const verde = await payload.create({
      collection: 'variantOptions',
      data: { variantType: cor, label: 'Verde', value: 'Verde' },
    })
    expect(verde.value).toBe('Verde')
  })

  test('mesmo valor em outro tipo é aceito', async () => {
    const other = await payload.create({
      collection: 'variantOptions',
      data: { variantType: acabamento, label: 'Verde Musgo', value: 'Verde Musgo' },
    })
    expect(other.value).toBe('Verde Musgo')
  })

  test('editar a própria opção sem mudar o valor é aceito', async () => {
    const updated = await payload.update({
      collection: 'variantOptions',
      id: verdeMusgo,
      data: { label: 'Verde musgo escuro' },
    })
    expect(updated.label).toBe('Verde musgo escuro')
  })
})

describe('mudar ou apagar opção ou tipo de variação revalida a tag catalog', () => {
  beforeEach(() => {
    vi.mocked(revalidateTag).mockClear()
  })

  test('mudar o valor de uma opção', async () => {
    await payload.update({
      collection: 'variantOptions',
      id: verdeMusgo,
      data: { value: 'Verde Musgo Escuro' },
    })
    expect(vi.mocked(revalidateTag).mock.calls).toContainEqual(['catalog', { expire: 0 }])
  })

  test('mudar o rótulo de um tipo', async () => {
    await payload.update({ collection: 'variantTypes', id: cor, data: { label: 'Cor da peça' } })
    expect(vi.mocked(revalidateTag).mock.calls).toContainEqual(['catalog', { expire: 0 }])
  })

  test('apagar uma opção', async () => {
    const azul = await payload.create({
      collection: 'variantOptions',
      data: { variantType: cor, label: 'Azul', value: 'Azul' },
      context: { disableRevalidate: true },
    })
    vi.mocked(revalidateTag).mockClear()
    await payload.delete({ collection: 'variantOptions', id: azul.id })
    expect(vi.mocked(revalidateTag).mock.calls).toContainEqual(['catalog', { expire: 0 }])
  })

  test('apagar um tipo', async () => {
    const tamanho = await payload.create({
      collection: 'variantTypes',
      data: { name: `tamanho-${ts}`, label: 'Tamanho' },
      context: { disableRevalidate: true },
    })
    vi.mocked(revalidateTag).mockClear()
    await payload.delete({ collection: 'variantTypes', id: tamanho.id })
    expect(vi.mocked(revalidateTag).mock.calls).toContainEqual(['catalog', { expire: 0 }])
  })

  test('com disableRevalidate, nada é revalidado', async () => {
    const context = { disableRevalidate: true }
    await payload.update({
      collection: 'variantOptions',
      id: verdeMusgo,
      data: { value: 'Verde Musgo' },
      context,
    })
    await payload.update({ collection: 'variantTypes', id: cor, data: { label: 'Cor' }, context })
    const azul = await payload.create({
      collection: 'variantOptions',
      data: { variantType: cor, label: 'Azul', value: 'Azul' },
      context,
    })
    await payload.delete({ collection: 'variantOptions', id: azul.id, context })
    const tamanho = await payload.create({
      collection: 'variantTypes',
      data: { name: `tamanho-${ts}`, label: 'Tamanho' },
      context,
    })
    await payload.delete({ collection: 'variantTypes', id: tamanho.id, context })
    // nenhum perfil: nem 'max' nem { expire: 0 }
    expect(vi.mocked(revalidateTag).mock.calls.filter(([tag]) => tag === 'catalog')).toEqual([])
  })
})
