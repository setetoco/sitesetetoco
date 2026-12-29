import { cleanup, render, screen } from '@testing-library/react'
import type { Payload } from 'payload'
import type React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { BeforeDashboard } from '@/components/BeforeDashboard'
import { EMAIL_FAILURE_NOTICE } from '@/lib/emailHealth'

/**
 * O topo do painel avisa o dono quando um e-mail da loja não saiu (a marca de `emailHealth`,
 * provada com o banco em `email-health`): o aviso não pode depender de e-mail.
 */
const health = vi.hoisted(() => ({ failing: vi.fn<(payload: unknown) => Promise<boolean>>() }))
vi.mock('@/lib/emailHealth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/emailHealth')>()),
  emailFailing: health.failing,
}))

vi.mock('@payloadcms/ui', () => ({
  Banner: ({ children, type }: { children: React.ReactNode; type: string }) => (
    <div data-type={type}>{children}</div>
  ),
}))
vi.mock('@/components/BeforeDashboard/SeedButton', () => ({ SeedButton: () => null }))

const payload = { logger: {} } as unknown as Payload
afterEach(() => {
  cleanup()
  health.failing.mockReset()
})

describe('aviso de e-mail que não saiu, no topo do painel', () => {
  test('com a marca: a frase do dono, lida da loja deste painel', async () => {
    health.failing.mockResolvedValue(true)
    render(await BeforeDashboard({ payload }))
    const notice = screen.getByText(EMAIL_FAILURE_NOTICE)
    expect(notice.closest('[data-type]')?.getAttribute('data-type')).toBe('error')
    expect(health.failing).toHaveBeenCalledWith(payload)
    // As boas-vindas continuam.
    expect(screen.getByText('Bem-vindo ao painel da loja')).toBeTruthy()
  })

  test('sem a marca: só as boas-vindas', async () => {
    health.failing.mockResolvedValue(false)
    render(await BeforeDashboard({ payload }))
    expect(screen.queryByText(EMAIL_FAILURE_NOTICE)).toBeNull()
    expect(screen.getByText('Bem-vindo ao painel da loja')).toBeTruthy()
  })
})
