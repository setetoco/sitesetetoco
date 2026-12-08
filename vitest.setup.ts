// Preparação dos testes de integração.

// Carrega as variáveis de ambiente.
import 'dotenv/config'

import { loadTestEnv } from './tests/helpers/testEnv'

// Banco de teste dedicado (nunca o banco de desenvolvimento).
loadTestEnv()

// Muitos pedidos do mesmo IP: os limites ficam desligados (src/lib/rateLimit/); os testes do
// limite os ligam de novo.
process.env.RATE_LIMITS_OFF = '1'

// Fora de uma requisição do Next, revalidateTag/revalidatePath lançam erro (nos testes não há
// cache a limpar) e o unstable_cache real exige o cache incremental do servidor: vira passagem
// direta. O resto do módulo segue original. Coberto por tests/int/next-cache-mock.int.spec.ts.
import { vi } from 'vitest'

vi.mock('next/cache', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/cache')>()),
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  unstable_cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}))
