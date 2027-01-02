// @vitest-environment node
import {
  createLocalReq,
  getPayload,
  handleEndpoints,
  type Field,
  type FieldAccess,
  type Payload,
} from 'payload'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { hidePluginField } from '@/fields/hidePluginField'
import { BR_STATES } from '@/lib/brStates'
import { contactSchema, deliverySchema } from '@/lib/checkout/contract'
import type { User } from '@/payload-types'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { BUYER_CPF, checkoutData, storedCheckoutData } from '../helpers/checkoutData'
import { sessionToken } from '../helpers/session'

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

  // Texto colado (WhatsApp, planilha) traz o que não se vê: sai em silêncio, e a quebra de linha
  // vira espaço. A cliente não teria o que corrigir.
  test('caracteres invisíveis saem do endereço e a quebra de linha vira espaço', () => {
    const { delivery } = checkoutData()
    const parsed = deliverySchema.parse({
      ...delivery,
      street: '\u200BRua das\nFlores\u0000',
      number: '\u202E12\u202C',
      complement: 'Apto\r\n34\u200F',
      district: 'Vila\tNova\uFEFF',
      city: 'São\u00AD Paulo',
      recipient: '\u2066Maria\u2069',
      reference: 'Portão\u2028azul\u0007',
    })
    expect(parsed).toMatchObject({
      street: 'Rua das Flores',
      number: '12',
      complement: 'Apto 34',
      district: 'Vila Nova',
      city: 'São Paulo',
      recipient: 'Maria',
      reference: 'Portão azul',
    })
  })

  test('campo só com invisíveis conta como vazio, e o limite vale depois da limpeza', () => {
    const { delivery } = checkoutData()
    expect(issues(deliverySchema.safeParse({ ...delivery, street: '\u200B\n\u200B' }))).toEqual({
      street: 'Digite a rua.',
    })
    const eighty = 'a'.repeat(80)
    expect(deliverySchema.safeParse({ ...delivery, street: `\u200B${eighty}\u200B` }).success).toBe(
      true,
    )
  })

  test('acento, cedilha, emoji e o "º" do número ficam', () => {
    const { delivery } = checkoutData()
    const street = 'Praça da Sé, nº 3 – fundos (ação) 😀'
    expect(deliverySchema.parse({ ...delivery, street }).street).toBe(street)
  })

  // O destinatário vai à etiqueta como o nome da cliente: sem emoji, solto ou colado (D-0114).
  test.each(['Maria🌿', 'Maria 🌿', '🇧🇷 Maria'])('destinatário "%s": recusado', (recipient) => {
    const { delivery } = checkoutData()
    expect(issues(deliverySchema.safeParse({ ...delivery, recipient }))).toEqual({
      recipient: 'Digite o nome sem emoji.',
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
      phone: 'Informe um celular com DDD e o 9 na frente, sem o +55. Exemplo: (11) 98765-4321.',
    })
  })

  // O nome vai ao pedido e à nota fiscal: cada parte dele tem ao menos uma letra.
  test.each(['. .', '1 2', 'Ana 2', 'Ana .', '--- ---'])(
    'nome "%s": recusado (parte sem letra)',
    (name) => {
      const { contact } = checkoutData()
      expect(issues(contactSchema.safeParse({ ...contact, name }))).toEqual({
        name: 'Digite seu nome e sobrenome.',
      })
    },
  )
  // Emoji, solto ou colado, não vai à etiqueta nem à nota: a frase diz o que tirar.
  test.each([
    ['solto', 'Ana Silva 🌿'],
    ['colado', 'Ana Silva🌿'],
    ['no começo', '🌿Ana Silva'],
    ['dentro da palavra', 'An🌿a Silva'],
    ['só emoji', '😀 😀'],
    ['sem sobrenome', 'Ana 😀'],
    ['com tom de pele e junção', 'Ana Silva 👩🏽‍🦱'],
    ['só o tom de pele', 'Ana Silva🏽'],
    ['bandeira', 'Ana Silva🇧🇷'],
    ['de tecla', 'Ana Silva1️⃣'],
    ['com seletor de variação', 'Ana Silva ❤️'],
  ])('nome com emoji %s: recusado', (_case, name) => {
    const { contact } = checkoutData()
    expect(issues(contactSchema.safeParse({ ...contact, name }))).toEqual({
      name: 'Digite o nome sem emoji.',
    })
  })
  test.each([
    "Maria D'Ávila",
    'José da Silva',
    'Ana P.',
    'Zoë Ødegård',
    'João Paulo 2º',
    ' Ana  Souza ',
    // A junção invisível (U+200D) dentro da palavra, como outras escritas a usam, não é emoji.
    'Ana क्\u200Dष',
  ])('nome "%s": aceito', (name) => {
    const { contact } = checkoutData()
    expect(contactSchema.safeParse({ ...contact, name }).success).toBe(true)
  })
})

describe('transação e pedido: endereço, frete e contato', () => {
  test('transação aceita delivery/shipping/contact (com o CPF do comprador) e os devolve', async () => {
    const data = storedCheckoutData()
    const tx = await transaction({ ...data, checkoutFingerprint: 'a'.repeat(64) })
    const read = await payload.findByID({ collection: 'transactions', id: tx.id, depth: 0 })
    expect(read).toMatchObject({ ...data, checkoutFingerprint: 'a'.repeat(64) })
  })

  test('pedido aceita delivery/shipping/contact (com o CPF do comprador) e os devolve', async () => {
    const data = storedCheckoutData()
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

  test('admin vê os grupos só leitura (menos o endereço do pedido, D-0100), com rótulos em pt-BR; a impressão do checkout fica oculta', async () => {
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
        const open = slug === 'orders' && name === 'delivery'
        expect(group?.admin?.readOnly ?? false, `${slug}.${name} só leitura`).toBe(!open)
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

describe('endereço do plugin, que o checkout não usa (grava o grupo `delivery`)', () => {
  /** O campo com esse nome, também dentro das abas. */
  const deep = (fields: Field[], name: string): Field | undefined => {
    for (const field of fields) {
      if ('name' in field && field.name === name) return field
      if (field.type === 'tabs') {
        for (const tab of field.tabs) {
          const found = deep(tab.fields, name)
          if (found) return found
        }
      }
    }
    return undefined
  }

  test.each([
    ['orders', 'shippingAddress'],
    ['transactions', 'billingAddress'],
  ])('%s.%s fica fora do painel, sem sair do schema', async (slug, name) => {
    const { collections } = await config
    const field = deep(collections.find((c) => c.slug === slug)!.fields, name)
    expect(field, `${slug}.${name} existe`).toBeDefined()
    expect((field!.admin as { hidden?: boolean } | undefined)?.hidden).toBe(true)
  })

  test.each([
    ['orders', 'shippingAddress'],
    ['transactions', 'billingAddress'],
  ])('%s: a aba que só tinha o %s some do painel; as outras ficam', async (slug, name) => {
    const { collections } = await config
    const tabs = collections
      .find((c) => c.slug === slug)!
      .fields.flatMap((f) => (f.type === 'tabs' ? f.tabs : []))
    const shown = (tab: (typeof tabs)[number]) =>
      (tab.admin as { condition?: (...args: never[]) => boolean } | undefined)?.condition?.() ??
      true
    const emptied = tabs.filter((tab) => deep(tab.fields, name))
    expect(emptied).toHaveLength(1)
    expect(shown(emptied[0]!)).toBe(false)
    const others = tabs.filter((tab) => !deep(tab.fields, name))
    expect(others.length).toBeGreaterThan(0)
    for (const tab of others) expect(shown(tab)).toBe(true)
  })

  test('aba com outro campo à vista continua no painel', () => {
    const [tabs] = hidePluginField(
      [
        {
          type: 'tabs',
          tabs: [
            {
              label: 'Mista',
              fields: [
                { name: 'shippingAddress', type: 'text' },
                { name: 'outro', type: 'text' },
              ],
            },
          ],
        },
      ],
      'shippingAddress',
    )
    expect(tabs).toMatchObject({ type: 'tabs' })
    expect((tabs as { tabs: { admin?: unknown }[] }).tabs[0]!.admin).toBeUndefined()
  })

  test('campo que o plugin deixou de ter → erro na subida, não um painel com o campo de volta', () => {
    expect(() => hidePluginField([{ name: 'outro', type: 'text' }], 'shippingAddress')).toThrow(
      /shippingAddress/,
    )
  })
})

describe('CPF do comprador (contact.cpf): só o admin lê', () => {
  const PASSWORD = 'senha-de-teste'
  const user = (role: 'admin' | 'customer') =>
    payload.create({
      collection: 'users',
      data: {
        email: `${role}-${Date.now()}-${Math.random()}@exemplo.com.br`,
        password: PASSWORD,
        roles: [role],
      },
    })
  let admin: User
  let customer: User
  beforeAll(async () => {
    // O admin nasce antes da cliente.
    admin = await user('admin')
    customer = await user('customer')
  })
  /** Pedido do cliente, com o CPF gravado como o webhook grava (sem conferir acesso). */
  const orderOf = (customer?: number) =>
    payload.create({
      collection: 'orders',
      data: {
        ...(customer ? { customer } : { customerEmail: 'cliente@exemplo.com.br' }),
        amount: 5000,
        currency: 'BRL',
        ...storedCheckoutData(),
      },
    })
  /** GET na API REST (`/api/...`) com o login de `email`, ou sem login. */
  async function rest(path: string, email?: string) {
    const headers = new Headers()
    if (email) {
      const token = await sessionToken(payload, { email, password: PASSWORD })
      headers.set('Authorization', `JWT ${token}`)
    }
    const response = await handleEndpoints({
      config,
      request: new Request(`http://localhost:3000/api${path}`, { headers }),
    })
    return { status: response.status, text: await response.text() }
  }
  const { contact } = checkoutData()

  test('Local API com overrideAccess: false → o admin lê o CPF; o cliente dono do pedido recebe o contato sem ele', async () => {
    const order = await orderOf(customer.id)
    const read = (as: User) =>
      payload.findByID({
        collection: 'orders',
        id: order.id,
        depth: 0,
        overrideAccess: false,
        user: as,
      })
    expect((await read(admin)).contact).toEqual({ ...contact, cpf: BUYER_CPF })
    const mine = await read(customer)
    expect(mine.contact).toEqual(contact)
    expect(JSON.stringify(mine)).not.toContain(BUYER_CPF)
  })

  test('API REST → o cliente dono (logado) recebe o pedido sem o CPF, por id e na lista; o admin recebe', async () => {
    const order = await orderOf(customer.id)
    const asAdmin = await rest(`/orders/${order.id}?depth=0`, admin.email)
    expect(asAdmin.status).toBe(200)
    expect(JSON.parse(asAdmin.text).contact).toEqual({ ...contact, cpf: BUYER_CPF })
    for (const path of [`/orders/${order.id}?depth=0`, '/orders?depth=0']) {
      const mine = await rest(path, customer.email)
      expect(mine.status).toBe(200)
      // O pedido veio (com o nome do contato), só o CPF ficou de fora.
      expect(mine.text).toContain(contact.name)
      expect(mine.text).not.toContain(BUYER_CPF)
    }
  })

  test('sem login → nenhum pedido, nem pela REST nem pela Local API', async () => {
    const order = await orderOf()
    const where = { id: { equals: order.id } }
    const guest = await rest(`/orders?depth=0&where[id][equals]=${order.id}`)
    expect(guest.status).toBe(403)
    expect(guest.text).not.toContain(BUYER_CPF)
    await expect(
      payload.find({ collection: 'orders', depth: 0, overrideAccess: false, where }),
    ).rejects.toThrow()
  })

  test('transação: o cliente dono não a lê (403), então o CPF dela também não sai', async () => {
    const tx = await transaction({
      customer: customer.id,
      customerEmail: undefined,
      ...storedCheckoutData(),
    })
    const mine = await rest(`/transactions/${tx.id}?depth=0`, customer.email)
    expect(mine.status).toBe(403)
    expect(mine.text).not.toContain(BUYER_CPF)
  })

  test('acesso do campo nas duas coleções: só o admin lê; ninguém muda (D-0100)', async () => {
    const { collections } = await config
    for (const slug of ['transactions', 'orders']) {
      const group = collections
        .find((c) => c.slug === slug)!
        .fields.find((f) => 'name' in f && f.name === 'contact') as { fields: Field[] }
      const cpf = group.fields.find((f) => 'name' in f && f.name === 'cpf') as Field & {
        access?: { read?: FieldAccess; update?: FieldAccess }
      }
      for (const operation of ['read', 'update'] as const) {
        const allowed = async (as?: User) =>
          cpf.access?.[operation]?.({ req: await createLocalReq({ user: as }, payload) } as never)
        expect(await allowed(admin), `${slug} ${operation} admin`).toBe(operation === 'read')
        expect(await allowed(customer), `${slug} ${operation} cliente`).toBe(false)
        expect(await allowed(), `${slug} ${operation} convidado`).toBe(false)
      }
    }
  })
})
