import { getPayload, type Field, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { BR_STATES } from '@/lib/brStates'
import { contactSchema, deliverySchema } from '@/lib/checkout/contract'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { checkoutData } from '../helpers/checkoutData'

/**
 * Endereço, frete e contato do checkout (etapa 11): o formato que a tela e o
 * servidor conferem (`src/lib/checkout/contract.ts`) e os grupos gravados na
 * transação e no pedido (`src/fields/checkoutData.ts`). A cópia para o pedido
 * pelo webhook está em `mercadopago-webhook.int.spec.ts`.
 */
let payload: Payload
const startedAt = new Date()

beforeAll(async () => {
  payload = await getPayload({ config })
})
afterAll(() => deleteDocsCreatedSince(startedAt))

const transaction = (extra: Record<string, unknown>) =>
  payload.create({
    collection: 'transactions',
    data: {
      customerEmail: 'cliente@exemplo.com.br',
      amount: 5000,
      currency: 'BRL',
      paymentMethod: 'mercadopago',
      status: 'pending',
      ...extra,
    } as never,
  })

describe('BR_STATES', () => {
  test('BR_STATES tem 27 UFs únicas, em ordem alfabética do nome', () => {
    expect(BR_STATES).toHaveLength(27)
    expect(new Set(BR_STATES.map((s) => s.uf)).size).toBe(27)
    expect(BR_STATES.every((s) => /^[A-Z]{2}$/.test(s.uf))).toBe(true)
    const names = BR_STATES.map((s) => s.name)
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'pt-BR')))
    expect(BR_STATES).toContainEqual({ uf: 'DF', name: 'Distrito Federal' })
  })
})

describe('deliverySchema e contactSchema', () => {
  /** 1ª mensagem de cada campo, como a tela mostra (o resolver do formulário pega a 1ª). */
  const issues = (result: {
    success: boolean
    error?: { issues: { path: PropertyKey[]; message: string }[] }
  }) => {
    const first: Record<string, string> = {}
    for (const i of result.error?.issues ?? []) first[i.path.join('.')] ??= i.message
    return first
  }

  test('endereço completo passa; opcionais ausentes também; "S/N" aceito', () => {
    const { delivery } = checkoutData()
    expect(deliverySchema.parse(delivery)).toEqual(delivery)
    const { complement: _c, recipient: _r, reference: _f, ...required } = delivery
    expect(deliverySchema.safeParse({ ...required, number: 'S/N' }).success).toBe(true)
  })

  test('campos vazios → mensagens da tela', () => {
    const empty = { postalCode: '', street: '', number: '', district: '', city: '', state: '' }
    expect(issues(deliverySchema.safeParse(empty))).toEqual({
      postalCode: 'Informe o CEP.',
      street: 'Digite a rua.',
      number: 'Obrigatório.',
      district: 'Digite o bairro.',
      city: 'Digite a cidade.',
      state: 'Selecione.',
    })
  })

  test('UF minúscula ou fora da lista → "Selecione."', () => {
    const { delivery } = checkoutData()
    for (const state of ['sp', 'XX']) {
      expect(issues(deliverySchema.safeParse({ ...delivery, state }))).toEqual({
        state: 'Selecione.',
      })
    }
  })

  test('limites de tamanho: textos até 80, número até 10', () => {
    const { delivery } = checkoutData()
    const long = 'a'.repeat(81)
    const result = issues(
      deliverySchema.safeParse({
        ...delivery,
        street: long,
        district: long,
        city: long,
        complement: long,
        recipient: long,
        reference: long,
        number: '12345678901',
      }),
    )
    expect(Object.keys(result).sort()).toEqual(
      ['city', 'complement', 'district', 'number', 'recipient', 'reference', 'street'].sort(),
    )
    expect(result.street).toBe('Use no máximo 80 caracteres.')
    expect(result.number).toBe('Use no máximo 10 caracteres.')
    expect(deliverySchema.safeParse({ ...delivery, street: 'a'.repeat(80) }).success).toBe(true)
  })

  test('contato: nome e sobrenome, celular com DDD', () => {
    const { contact } = checkoutData()
    expect(contactSchema.parse(contact)).toEqual(contact)
    for (const name of ['Maria', 'Al', '   ']) {
      expect(issues(contactSchema.safeParse({ ...contact, name }))).toEqual({
        name: 'Digite seu nome e sobrenome.',
      })
    }
    expect(
      issues(contactSchema.safeParse({ ...contact, name: `Maria ${'a'.repeat(80)}` })),
    ).toEqual({
      name: 'Use no máximo 80 caracteres.',
    })
    expect(issues(contactSchema.safeParse({ ...contact, phone: '1133334444' }))).toEqual({
      phone: 'Informe um celular com DDD (11 números).',
    })
  })
})

describe('transação e pedido: endereço, frete e contato', () => {
  test('transação aceita delivery/shipping/contact e os devolve', async () => {
    const data = checkoutData()
    const tx = await transaction({ ...data, checkoutFingerprint: 'a'.repeat(64) })
    const read = await payload.findByID({ collection: 'transactions', id: tx.id, depth: 0 })
    expect(read).toMatchObject({ ...data, checkoutFingerprint: 'a'.repeat(64) })
  })

  test('pedido aceita delivery/shipping/contact e os devolve', async () => {
    const data = checkoutData()
    const order = await payload.create({
      collection: 'orders',
      data: { customerEmail: 'cliente@exemplo.com.br', amount: 5000, currency: 'BRL', ...data },
    })
    const read = await payload.findByID({ collection: 'orders', id: order.id, depth: 0 })
    expect(read).toMatchObject(data)
  })

  test('UF fora da lista é recusada', async () => {
    const { delivery } = checkoutData()
    await expect(transaction({ delivery: { ...delivery, state: 'XX' } })).rejects.toThrow(
      /delivery\.state|Estado/,
    )
  })

  test('admin vê os grupos só leitura, com rótulos em pt-BR; a impressão do checkout fica oculta', async () => {
    const { collections } = await config
    const named = (fields: Field[], name: string) =>
      fields.find((f) => 'name' in f && f.name === name) as
        | (Field & {
            label?: unknown
            admin?: { readOnly?: boolean; hidden?: boolean }
            index?: boolean
          })
        | undefined
    for (const slug of ['transactions', 'orders']) {
      const { fields } = collections.find((c) => c.slug === slug)!
      for (const [name, label] of [
        ['delivery', 'Entrega'],
        ['shipping', 'Frete'],
        ['contact', 'Contato'],
      ]) {
        const group = named(fields, name!)
        expect(group, `${slug}.${name}`).toMatchObject({ type: 'group', label })
        expect(group?.admin?.readOnly, `${slug}.${name} só leitura`).toBe(true)
      }
    }
    const transactions = collections.find((c) => c.slug === 'transactions')!.fields
    const fingerprint = named(transactions, 'checkoutFingerprint')
    expect(fingerprint).toMatchObject({ type: 'text', index: true })
    expect(fingerprint?.admin?.hidden).toBe(true)
    expect(
      named(collections.find((c) => c.slug === 'orders')!.fields, 'checkoutFingerprint'),
    ).toBeUndefined()
  })
})
