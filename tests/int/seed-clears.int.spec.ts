import type { Payload, PayloadRequest } from 'payload'
import { describe, expect, test, vi } from 'vitest'

import { seed, SEED_CLEARS } from '@/endpoints/seed'

/**
 * O seed completo apaga tudo antes de gravar. Aqui não roda inteiro (o `test:net` é que o roda
 * no banco de teste): a ordem da limpeza é que garante um seed repetido sem sobras.
 */
describe('limpeza do seed', () => {
  test('limpa o índice da busca (os produtos saem sem o hook do plugin)', () => {
    expect(SEED_CLEARS).toContain('search')
  })

  test('as fotos saem depois de quem as usa: foto em uso não pode ser apagada', () => {
    const media = SEED_CLEARS.indexOf('media')
    for (const user of ['products', 'variants', 'pages'] as const) {
      const at = SEED_CLEARS.indexOf(user)
      expect(at, user).toBeGreaterThanOrEqual(0)
      expect(media, user).toBeGreaterThan(at)
    }
  })

  test('o histórico do pagamento sai antes das tentativas: o evento aponta para elas', () => {
    expect(SEED_CLEARS.indexOf('paymentEvents')).toBeGreaterThanOrEqual(0)
    expect(SEED_CLEARS.indexOf('paymentEvents')).toBeLessThan(SEED_CLEARS.indexOf('transactions'))
  })

  test('foto que não sai para o seed com erro, em vez de seguir em silêncio', async () => {
    const payload = {
      logger: { info: vi.fn() },
      updateGlobal: vi.fn(),
      db: { deleteMany: vi.fn(), deleteVersions: vi.fn() },
      collections: new Proxy({}, { get: () => ({ config: {} }) }),
      delete: vi.fn().mockResolvedValue({
        docs: [],
        errors: [{ id: 1, message: 'Esta foto está em uso' }],
      }),
    } as unknown as Payload
    await expect(seed({ payload, req: {} as PayloadRequest })).rejects.toThrow(
      'Seed: 1 foto(s) não apagada(s): Esta foto está em uso',
    )
  })
})
