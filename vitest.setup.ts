// Preparação dos testes de integração.

// Carrega as variáveis de ambiente.
import 'dotenv/config'

import { loadTestEnv } from './tests/helpers/testEnv'

// Banco de teste dedicado (nunca o banco de desenvolvimento).
loadTestEnv()

// Fora de uma requisição do Next, revalidateTag/revalidatePath lançam erro: nos testes não há cache a limpar.
import { vi } from 'vitest'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }))
