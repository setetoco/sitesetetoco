import { cleanup, render } from '@testing-library/react'
import type { ReactElement } from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { OrderPrintLegal } from '@/components/Orders/OrderPrintLegal'

/**
 * O pedido impresso diz quem vendeu: ao imprimir, a moldura da loja sai, e com ela o rodapé. A
 * mesma linha legal do rodapé (nome, CNPJ e contato) entra só no papel (Decreto 7.962, arts. 2º e
 * 4º), com a regra do exemplo (some em produção).
 */
const legal = vi.hoisted(() => ({
  value: {} as Record<string, string | boolean | null>,
}))
vi.mock('@/lib/globals', () => ({
  getCachedGlobal: () => async () => ({ legal: legal.value }),
}))

afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
})

const show = async () => render((await OrderPrintLegal()) as ReactElement)

describe('linha legal no pedido impresso', () => {
  test('nome, CNPJ e contato da linha legal, só no papel', async () => {
    legal.value = {
      isExample: false,
      companyName: 'Empresa Teste Ltda',
      cnpj: '00.000.000/0001-91',
      email: 'loja@exemplo.com.br',
    }
    const { container } = await show()
    const paper = container.querySelector('[data-slot="pedido-papel"]')!
    expect(paper.className.split(/\s+/)).toEqual(expect.arrayContaining(['hidden', 'print:block']))
    const line = paper.querySelector('[data-slot="legal-line"]')
    expect(line?.textContent).toContain('Empresa Teste Ltda · CNPJ 00.000.000/0001-91')
    expect(line?.textContent).toContain('loja@exemplo.com.br')
  })

  test('dados de exemplo em produção: só a marca da loja, como no rodapé', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    legal.value = { isExample: true, companyName: 'Empresa Exemplo', cnpj: '11.111.111/0001-11' }
    const { container } = await show()
    expect(container.textContent).not.toMatch(/Empresa Exemplo|CNPJ/)
  })
})
