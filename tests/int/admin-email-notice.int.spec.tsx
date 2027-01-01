import { cleanup, render, screen } from '@testing-library/react'
import type { Payload } from 'payload'
import type React from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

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

const queue = vi.hoisted(() => ({
  failed: vi.fn<(payload: unknown) => Promise<unknown>>(),
}))
vi.mock('@/payments/jobs/failedAlerts', () => ({ failedAlerts: queue.failed }))

vi.mock('@payloadcms/ui', () => ({
  Button: ({ children }: { children: React.ReactNode }) => <button>{children}</button>,
  Banner: ({ children, type }: { children: React.ReactNode; type: string }) => (
    <div data-type={type}>{children}</div>
  ),
}))
vi.mock('@/components/BeforeDashboard/SeedButton', () => ({ SeedButton: () => null }))

const payload = {
  logger: {},
  config: { routes: { api: '/api' } },
} as unknown as Payload
beforeEach(() => queue.failed.mockResolvedValue({ ok: true, alerts: [] }))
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
  // A1 do item 7: a marca apaga no envio seguinte que dá certo; o que não chegou continua à vista.
  test('sem a marca, mas com um aviso que não saiu: a lista aparece, lida da loja deste painel', async () => {
    health.failing.mockResolvedValue(false)
    queue.failed.mockResolvedValue({
      ok: true,
      alerts: [
        {
          id: 5,
          subject: 'Pagamento contestado',
          when: '01/01/2027 às 01:12',
          links: [],
          payment: null,
        },
      ],
    })
    render(await BeforeDashboard({ payload }))
    expect(screen.getByText('Pagamento contestado')).toBeTruthy()
    expect(queue.failed).toHaveBeenCalledWith(payload)
    // O foco, depois do último "Já resolvi", tem onde parar.
    expect(screen.getByText('Bem-vindo ao painel da loja')).toMatchObject({
      id: 'painel-boas-vindas',
      tabIndex: -1,
    })
  })

  // A falha na leitura não pode parecer "nada falhou": a lista é o aviso que não depende de e-mail.
  test('sem conseguir ler os avisos que não saíram: a frase do dono; lidos e sem nenhum: nada', async () => {
    health.failing.mockResolvedValue(false)
    queue.failed.mockResolvedValue({ ok: false })
    const { unmount } = render(await BeforeDashboard({ payload }))
    const notice = screen.getByText(
      'Não foi possível ler os avisos por e-mail que não saíram. Recarregue a página.',
    )
    expect(notice.closest('[data-type]')?.getAttribute('data-type')).toBe('error')
    expect(screen.getByText('Bem-vindo ao painel da loja')).toBeTruthy()
    unmount()
    queue.failed.mockResolvedValue({ ok: true, alerts: [] })
    render(await BeforeDashboard({ payload }))
    expect(screen.queryByText(/Não foi possível ler/)).toBeNull()
  })

  test('o convite para ver a loja fala da cliente', async () => {
    health.failing.mockResolvedValue(false)
    render(await BeforeDashboard({ payload }))
    expect(screen.getByText(/Veja a loja como a cliente vê:/)).toBeTruthy()
  })
})
