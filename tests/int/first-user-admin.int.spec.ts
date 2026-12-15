import type { PayloadRequest } from 'payload'
import { describe, expect, test, vi } from 'vitest'

import { ensureFirstUserIsAdmin } from '@/collections/Users/hooks/ensureFirstUserIsAdmin'

/**
 * O primeiro usuário do banco vira admin. A contagem roda na transação do `req` (a mesma do
 * cadastro), para não ver um banco diferente do que o cadastro grava.
 */
const fakeReq = (totalDocs: number, context: Record<string, unknown> = {}) => {
  const count = vi.fn().mockResolvedValue({ totalDocs })
  return { req: { payload: { count }, context } as unknown as PayloadRequest, count }
}

const run = (operation: 'create' | 'update', value: unknown, req: PayloadRequest) =>
  ensureFirstUserIsAdmin({ operation, req, value } as Parameters<typeof ensureFirstUserIsAdmin>[0])

describe('ensureFirstUserIsAdmin', () => {
  test('banco sem usuários: o cadastro ganha o papel admin, na transação do req', async () => {
    const { req, count } = fakeReq(0)
    expect(await run('create', ['customer'], req)).toEqual(['customer', 'admin'])
    expect(count).toHaveBeenCalledWith(expect.objectContaining({ collection: 'users', req }))
  })

  test('sem papel nenhum: vira só admin', async () => {
    expect(await run('create', undefined, fakeReq(0).req)).toEqual(['admin'])
  })

  test('já com usuário: o papel fica como veio', async () => {
    expect(await run('create', ['customer'], fakeReq(1).req)).toEqual(['customer'])
  })

  test('cadastro público da loja: nunca vira admin, nem no banco vazio', async () => {
    const { req, count } = fakeReq(0, { publicSignup: true })
    expect(await run('create', ['customer'], req)).toEqual(['customer'])
    expect(count).not.toHaveBeenCalled()
  })

  test('na edição nada muda e nada é contado', async () => {
    const { req, count } = fakeReq(0)
    expect(await run('update', ['customer'], req)).toEqual(['customer'])
    expect(count).not.toHaveBeenCalled()
  })
})
