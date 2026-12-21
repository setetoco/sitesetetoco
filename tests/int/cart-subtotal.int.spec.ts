import type { PayloadRequest } from 'payload'
import { describe, expect, test, vi } from 'vitest'

import { cartSubtotal, withCartSubtotal } from '@/collections/Carts/cartSubtotal'

/**
 * O `beforeChange` do carrinho que substitui o do plugin: o mesmo segredo e o mesmo subtotal,
 * com cada leitura de preço no `req` (a transação da edição), nunca numa conexão a mais.
 */
const prices: Record<string, number | null | undefined> = {
  'products:1': 1000,
  'variants:7': 2500,
  'products:2': null,
  'products:4': undefined,
}
type Where = { and: [{ id: { in: number[] } }, { _status: { equals: string } }] }
const idsIn = (where: Where) => where.and[0].id.in
const fakeReq = () => {
  const find = vi.fn(async ({ collection, where }: { collection: string; where: Where }) => ({
    docs: idsIn(where).map((id) => ({ id, priceInBRL: prices[`${collection}:${id}`] })),
  }))
  return { req: { payload: { find }, context: {} } as unknown as PayloadRequest, find }
}
const run = (data: Record<string, unknown>, operation: 'create' | 'update', req: PayloadRequest) =>
  cartSubtotal({ data, operation, req } as never)

describe('cartSubtotal', () => {
  test('soma produto e variação, uma leitura por coleção, com o req (P-2016)', async () => {
    const { req, find } = fakeReq()
    const data = {
      customer: 3,
      currency: 'BRL',
      items: [
        { product: 1, quantity: 2 },
        { product: { id: 1 }, variant: { id: 7 }, quantity: 1 },
      ],
    }
    await run(data, 'update', req)
    expect((data as { subtotal?: number }).subtotal).toBe(2 * 1000 + 2500)
    expect(find).toHaveBeenCalledTimes(2)
    // Só o publicado (P-1730): a Local API leria o rascunho também.
    for (const [args] of find.mock.calls) {
      expect(args).toMatchObject({ req, depth: 0 })
      expect(args.where.and[1]).toEqual({ _status: { equals: 'published' } })
    }
    expect(find.mock.calls.map(([args]) => [args.collection, idsIn(args.where)])).toEqual([
      ['variants', [7]],
      ['products', [1]],
    ])
  })

  test('preço vazio conta 0; sem itens, subtotal 0; linha sem produto não lê nada', async () => {
    const { req, find } = fakeReq()
    const empty = {
      currency: 'BRL',
      items: [{ product: 2, quantity: 3 }, { product: 4, quantity: 2 }, { quantity: 1 }],
    }
    await run(empty, 'update', req)
    expect((empty as { subtotal?: number }).subtotal).toBe(0)
    // Só os produtos (sem variação nenhuma): 1 leitura.
    expect(find).toHaveBeenCalledTimes(1)
    expect(idsIn(find.mock.calls[0][0].where)).toEqual([2, 4])
    const none: Record<string, unknown> = { currency: 'BRL', customer: 3 }
    await run(none, 'update', req)
    expect(none.subtotal).toBe(0)
  })

  test('convidado criando: segredo novo no dado e no contexto; conta ou update: nenhum', async () => {
    const { req } = fakeReq()
    const guest: Record<string, unknown> = { currency: 'BRL' }
    await run(guest, 'create', req)
    expect(guest.secret).toMatch(/^[0-9a-f]{40}$/)
    expect(req.context.newCartSecret).toBe(guest.secret)

    const other = fakeReq().req
    const account: Record<string, unknown> = { currency: 'BRL', customer: 3 }
    await run(account, 'create', other)
    const update: Record<string, unknown> = { currency: 'BRL' }
    await run(update, 'update', other)
    expect(account.secret).toBeUndefined()
    expect(update.secret).toBeUndefined()
    expect(other.context.newCartSecret).toBeUndefined()
  })
})

describe('withCartSubtotal', () => {
  test('troca o hook único do plugin pelo cartSubtotal', () => {
    expect(withCartSubtotal([vi.fn()])).toEqual([cartSubtotal])
  })
  test('o plugin com outra lista para a subida', () => {
    expect(() => withCartSubtotal(undefined)).toThrow(/esperado 1/)
    expect(() => withCartSubtotal([vi.fn(), vi.fn()])).toThrow(/esperado 1/)
  })
})
