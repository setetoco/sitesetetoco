import { cleanup, render, screen } from '@testing-library/react'
import type { ReactElement } from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { OrderContact } from '@/components/Orders/OrderContact'
import { ORDERS_COPY } from '@/components/Orders/copy'

import { axeViolations } from '../helpers/axe'

/**
 * Parte 5, passo 9: o contato da loja no pedido que não se desiste pela loja (estorno parcial,
 * contestação). E-mail e telefone da linha legal do rodapé, com a regra do exemplo.
 */

const legal = vi.hoisted(() => ({
  value: {} as { email?: string | null; phone?: string | null; isExample?: boolean | null },
}))
vi.mock('@/lib/globals', () => ({
  getCachedGlobal: () => async () => ({ legal: legal.value }),
}))

afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
})

const show = async () => render((await OrderContact()) as ReactElement)

describe('contato da loja no pedido', () => {
  test('e-mail (link mailto) e telefone da linha legal', async () => {
    legal.value = { email: 'loja@exemplo.com.br', phone: '(11) 4000-0000', isExample: false }
    const { container } = await show()
    expect(screen.getByText(ORDERS_COPY.withdraw.contact)).toBeTruthy()
    const mail = screen.getByRole('link', { name: 'loja@exemplo.com.br' })
    expect(mail.getAttribute('href')).toBe('mailto:loja@exemplo.com.br')
    expect(mail.className).toContain('min-h-11')
    expect(screen.getByText('(11) 4000-0000')).toBeTruthy()
    expect(await axeViolations(container)).toEqual([])
  })

  test('só o telefone: sem link de e-mail', async () => {
    legal.value = { email: '  ', phone: '(11) 4000-0000', isExample: false }
    await show()
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.getByText('(11) 4000-0000')).toBeTruthy()
  })

  test('exemplo em produção some: aponta o rodapé', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    legal.value = { email: 'loja@exemplo.com.br', phone: '(11) 4000-0000', isExample: true }
    const { container } = await show()
    expect(container.textContent).toBe(ORDERS_COPY.withdraw.contactFooter)
    expect(screen.queryByRole('link')).toBeNull()
  })

  test('exemplo fora de produção aparece', async () => {
    legal.value = { email: 'loja@exemplo.com.br', phone: null, isExample: true }
    await show()
    expect(screen.getByRole('link', { name: 'loja@exemplo.com.br' })).toBeTruthy()
  })

  test('sem e-mail nem telefone: aponta o rodapé', async () => {
    legal.value = {}
    const { container } = await show()
    expect(container.textContent).toBe(ORDERS_COPY.withdraw.contactFooter)
  })
})
