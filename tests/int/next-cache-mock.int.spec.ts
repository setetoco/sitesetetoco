import { revalidatePath, revalidateTag, unstable_cache } from 'next/cache'
import { describe, expect, it, vi } from 'vitest'

/**
 * O `vitest.setup.ts` simula o `next/cache` para todos os testes: fora de uma
 * requisição do Next, revalidateTag/revalidatePath lançam erro e o
 * `unstable_cache` real exige o cache incremental do servidor. Este teste
 * garante que o mock cobre os três usos da loja (revalidatePage.ts e src/lib/globals.ts).
 */
describe('mock global do next/cache', () => {
  it('unstable_cache vira passagem direta: devolve a função que lê do banco', async () => {
    const read = vi.fn(async () => 'valor')
    const cached = unstable_cache(read, ['chave'], { tags: ['global_header'] })
    expect(await cached()).toBe('valor')
    expect(read).toHaveBeenCalledTimes(1)
  })

  it('revalidateTag e revalidatePath não lançam fora do Next', () => {
    expect(() => revalidateTag('global_header', 'max')).not.toThrow()
    expect(() => revalidatePath('/')).not.toThrow()
    expect(vi.isMockFunction(revalidateTag)).toBe(true)
    expect(vi.isMockFunction(revalidatePath)).toBe(true)
  })
})
