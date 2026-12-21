// @vitest-environment node
import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import config from '@/payload.config'
import type { Cart, User } from '@/payload-types'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'

/**
 * Dono e data da compra do carrinho só o servidor grava. Pela API, o cliente só põe a própria
 * conta como dona (o provider faz isso ao criar e ao passar o carrinho de convidado para a
 * conta no login); nunca a conta de outra pessoa, e nunca o `purchasedAt`.
 */
let payload: Payload
const startedAt = new Date()
let admin: User
let alice: User
let bob: User
let productId: number

const ownerOf = async (id: number) =>
  (await payload.db.findOne<Cart>({ collection: 'carts', where: { id: { equals: id } } }))!

const customerId = (cart: Cart) =>
  typeof cart.customer === 'object' ? (cart.customer?.id ?? null) : (cart.customer ?? null)

beforeAll(async () => {
  payload = await getPayload({ config })
  const image = await fakeMedia(payload)
  productId = (
    await payload.create({
      collection: 'products',
      data: {
        gallery: [{ image }],
        title: 'Vela de dono',
        slug: `dono-${Date.now()}`,
        _status: 'published',
        ...shippingData(),
        inventory: 50,
        priceInBRLEnabled: true,
        priceInBRL: 1000,
      },
    })
  ).id
  const user = (roles: User['roles']) =>
    payload.create({
      collection: 'users',
      data: {
        email: `dono-${Date.now()}-${Math.random()}@exemplo.com.br`,
        password: 'senha-de-teste',
        roles,
      },
    })
  admin = await user(['admin'])
  alice = await user(['customer'])
  bob = await user(['customer'])
})
afterAll(() => deleteDocsCreatedSince(startedAt))

const item = () => [{ product: productId, quantity: 1 }]

describe('carrinho: dono e data da compra só pelo servidor', () => {
  test('convidado não cria carrinho em nome de outra conta', async () => {
    const cart = await payload.create({
      collection: 'carts',
      overrideAccess: false,
      user: null,
      data: { customer: alice.id, items: item(), currency: 'BRL' },
    })
    expect(customerId(await ownerOf(cart.id))).toBeNull()
  })

  test('conta logada cria só em nome dela', async () => {
    const other = await payload.create({
      collection: 'carts',
      overrideAccess: false,
      user: bob,
      data: { customer: alice.id, items: item(), currency: 'BRL' },
    })
    expect(customerId(await ownerOf(other.id))).toBeNull()
    const own = await payload.create({
      collection: 'carts',
      overrideAccess: false,
      user: bob,
      data: { customer: bob.id, items: item(), currency: 'BRL' },
    })
    expect(customerId(await ownerOf(own.id))).toBe(bob.id)
  })

  // O provider do plugin cria o carrinho sem dono quando a leitura da conta dele ainda não
  // voltou (a do `useAuth` já liberou o "Adicionar"): logada como cliente, o carrinho é da conta
  // dela, sem segredo de convidado (e2e "leitura da conta pelo plugin atrasada").
  test('cliente logada cria sem dono → o carrinho nasce da conta dela, sem segredo', async () => {
    const cart = await payload.create({
      collection: 'carts',
      overrideAccess: false,
      user: bob,
      data: { items: item(), currency: 'BRL' },
    })
    const saved = await ownerOf(cart.id)
    expect(customerId(saved)).toBe(bob.id)
    expect(saved.secret ?? null).toBeNull()
  })

  // A mesma regra de quem paga (`buyerOf`): a conta com os dois papéis compra como cliente. No
  // banco de teste vazio, a 1ª conta vira admin também (`ensureFirstUserIsAdmin`), e o e2e a usa.
  test('conta cliente e admin cria sem dono → o carrinho nasce da conta dela', async () => {
    const both = await payload.create({
      collection: 'users',
      data: {
        email: `dono-${Date.now()}-${Math.random()}@exemplo.com.br`,
        password: 'senha-de-teste',
        roles: ['customer', 'admin'],
      },
    })
    const cart = await payload.create({
      collection: 'carts',
      overrideAccess: false,
      user: both,
      data: { items: item(), currency: 'BRL' },
    })
    expect(customerId(await ownerOf(cart.id))).toBe(both.id)
  })

  test('sem login, ou o admin pelo painel, sem dono → segue sem dono (o convidado com segredo)', async () => {
    const guest = await payload.create({
      collection: 'carts',
      overrideAccess: false,
      user: null,
      data: { items: item(), currency: 'BRL' },
    })
    expect(customerId(await ownerOf(guest.id))).toBeNull()
    expect((await ownerOf(guest.id)).secret).toMatch(/^[0-9a-f]{40}$/)
    const byAdmin = await payload.create({
      collection: 'carts',
      overrideAccess: false,
      user: admin,
      data: { items: item(), currency: 'BRL' },
    })
    expect(customerId(await ownerOf(byAdmin.id))).toBeNull()
  })

  // A conta logada também não o pega para si pela API: a junção é só a da loja, com as regras
  // dela (`POST /conta/carrinho`, tests/int/account-cart.int.spec.ts).
  test('ninguém passa o carrinho de convidado para uma conta pela API, nem a conta logada para si', async () => {
    const guest = await payload.create({
      collection: 'carts',
      data: { items: item(), currency: 'BRL' },
    })
    const { secret } = (await payload.db.findOne<Cart>({
      collection: 'carts',
      where: { id: { equals: guest.id } },
    }))!
    await payload.update({
      collection: 'carts',
      id: guest.id,
      overrideAccess: false,
      user: null,
      context: { cartSecret: secret },
      data: { customer: alice.id },
    })
    expect(customerId(await ownerOf(guest.id))).toBeNull()
    await payload.update({
      collection: 'carts',
      id: guest.id,
      overrideAccess: false,
      user: bob,
      context: { cartSecret: secret },
      data: { customer: alice.id },
    })
    expect(customerId(await ownerOf(guest.id))).toBeNull()
    await payload.update({
      collection: 'carts',
      id: guest.id,
      overrideAccess: false,
      user: bob,
      context: { cartSecret: secret },
      data: { customer: bob.id },
    })
    expect(customerId(await ownerOf(guest.id))).toBeNull()
  })

  test('o dono não troca a conta do carrinho dele por outra', async () => {
    const cart = await payload.create({
      collection: 'carts',
      data: { customer: bob.id, items: item(), currency: 'BRL' },
    })
    await payload.update({
      collection: 'carts',
      id: cart.id,
      overrideAccess: false,
      user: bob,
      data: { customer: alice.id },
    })
    expect(customerId(await ownerOf(cart.id))).toBe(bob.id)
  })

  test('cliente não grava purchasedAt, nem ao criar nem ao editar', async () => {
    const created = await payload.create({
      collection: 'carts',
      overrideAccess: false,
      user: bob,
      data: {
        customer: bob.id,
        items: item(),
        currency: 'BRL',
        purchasedAt: new Date().toISOString(),
      },
    })
    expect((await ownerOf(created.id)).purchasedAt ?? null).toBeNull()
    await payload.update({
      collection: 'carts',
      id: created.id,
      overrideAccess: false,
      user: bob,
      data: { purchasedAt: new Date().toISOString() },
    })
    expect((await ownerOf(created.id)).purchasedAt ?? null).toBeNull()
  })
})
