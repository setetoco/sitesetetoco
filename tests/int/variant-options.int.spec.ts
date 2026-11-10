import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'

/**
 * Opção de variação vira parte do endereço da página de produto
 * (`?variacao=verde-musgo`, slug pt-BR do `value`): duas opções do mesmo tipo
 * com o mesmo slug seriam o mesmo endereço. Provado pela API local no banco de
 * teste, sem rede.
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
    const duplicate = payload.create({
      collection: 'variantOptions',
      data: { variantType: cor, label: 'verde musgo', value: 'verde musgo' },
    })
    expect(await invalidFields(duplicate)).toEqual([
      { path: 'value', message: 'Já existe uma opção com esse valor neste tipo de variação.' },
    ])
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
