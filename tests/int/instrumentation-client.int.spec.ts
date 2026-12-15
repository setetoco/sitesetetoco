import { describe, expect, test } from 'vitest'
import { config } from 'zod/v4/core'

/**
 * A CSP proíbe o `eval` (passo 4.7). O Zod testa o `new Function` e, com ele liberado (só
 * relatando), monta cada objeto com ele: um aviso por schema (medido no PC). Sem o teste (`jitless`),
 * o Zod valida pelo caminho comum. Vale antes dos componentes: o `instrumentation-client` roda
 * antes da hidratação, e o Zod lê a opção ao criar cada schema.
 */
describe('instrumentation-client', () => {
  test('liga o jitless do Zod', async () => {
    config({ jitless: false })
    await import('@/instrumentation-client')
    expect(config().jitless).toBe(true)
  })
})
