import { cleanup, render } from '@testing-library/react'
import { afterAll, afterEach, describe, expect, test, vi } from 'vitest'

import { PixResult } from '@/components/Checkout/PixResult'

/**
 * O bloco do código Pix (`PixResult`, no Pagamento e na Confirmação): a validade sai no fuso da
 * loja (America/Sao_Paulo) e diz qual é (item 2.7 da auditoria de 17/12/2026: em Manaus ou no
 * Acre, a cliente lia a hora errada). O relógio do processo fica em Manaus (UTC−4), uma hora
 * atrás de Brasília (antes dos imports, que criam o formatador).
 */
const machineTz = vi.hoisted(() => {
  const before = process.env.TZ
  process.env.TZ = 'America/Manaus'
  return before
})
afterAll(() => {
  if (machineTz === undefined) delete process.env.TZ
  else process.env.TZ = machineTz
})

afterEach(cleanup)

/** Vence às 18:30 UTC: 15:30 em Brasília, 14:30 em Manaus. */
const PIX = {
  qrCode: '00020126580014BR.GOV.BCB.PIX0136codigo-de-teste',
  qrCodeBase64: 'iVBORw0KGgoAAAANSUhEUg==',
  expiresAt: '2026-12-01T18:30:00.000Z',
}

const text = (container: HTMLElement) => container.textContent!.replace(/\s+/g, ' ')

describe('PixResult — "Vale até" no horário de Brasília (item 2.7)', () => {
  test('o relógio do aparelho em Manaus: a hora é a de Brasília, e o texto diz o fuso (texto do dono)', () => {
    // o processo está mesmo fora de Brasília: a hora local seria outra
    expect(new Date(PIX.expiresAt).getHours()).toBe(14)
    const { container } = render(<PixResult pix={PIX} focusOnShow={false} />)
    expect(text(container)).toContain(
      'Este código vale por 60 minutos. Vale até 15:30 (horário de Brasília)',
    )
  })

  test('só o "Vale até" (Confirmação, Pix reaberto): o mesmo fuso, dito', () => {
    const { container } = render(<PixResult pix={PIX} focusOnShow={false} fullDuration={false} />)
    expect(text(container)).toContain('Vale até 15:30 (horário de Brasília)')
    expect(text(container)).not.toContain('vale por')
  })

  test('validade ilegível: nenhuma linha de "Vale até"', () => {
    const { container } = render(
      <PixResult pix={{ ...PIX, expiresAt: 'x' }} focusOnShow={false} fullDuration={false} />,
    )
    expect(text(container)).not.toContain('Vale até')
  })
})
