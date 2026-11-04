import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { type Announcement, AnnouncementBar } from '@/components/Header/AnnouncementBar'

/** `matchMedia` do jsdom: só responde à consulta de movimento reduzido. */
function mockReducedMotion(matches: boolean) {
  window.matchMedia = vi.fn((query: string) => ({
    matches: query === '(prefers-reduced-motion: reduce)' && matches,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia
}

const ITEMS: Announcement[] = [
  { text: 'Entrega para todo o Brasil', highlight: 'todo o Brasil' },
  { text: 'Atendimento de segunda a sábado' },
  { text: 'Aviso de demonstração', isExample: true },
]

const region = () => screen.queryByRole('region', { name: 'Avisos da loja' })
const message = () => region()!.querySelector('[data-slot="announcement"]')!.textContent

beforeEach(() => {
  vi.useFakeTimers()
  mockReducedMotion(false)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('barra de avisos', () => {
  test('troca o aviso a cada 5 s e volta ao primeiro', () => {
    render(<AnnouncementBar items={ITEMS} isProduction={false} />)
    expect(message()).toBe('Entrega para todo o Brasil')
    act(() => vi.advanceTimersByTime(4999))
    expect(message()).toBe('Entrega para todo o Brasil')
    act(() => vi.advanceTimersByTime(1))
    expect(message()).toBe('Atendimento de segunda a sábado')
    act(() => vi.advanceTimersByTime(5000))
    expect(message()).toBe('Aviso de demonstração')
    act(() => vi.advanceTimersByTime(5000))
    expect(message()).toBe('Entrega para todo o Brasil')
  })

  test('destaca o trecho pedido', () => {
    render(<AnnouncementBar items={ITEMS} isProduction={false} />)
    expect(screen.getByText('todo o Brasil').tagName).toBe('STRONG')
  })

  test('em produção, os avisos de exemplo somem', () => {
    render(<AnnouncementBar items={ITEMS} isProduction />)
    const seen = new Set<string | null>()
    for (let tick = 0; tick < 4; tick++) {
      seen.add(message())
      act(() => vi.advanceTimersByTime(5000))
    }
    expect([...seen]).toEqual(['Entrega para todo o Brasil', 'Atendimento de segunda a sábado'])
    expect(screen.queryByText('EXEMPLO')).toBeNull()
  })

  test('aviso de exemplo leva o selo EXEMPLO no desenvolvimento', () => {
    render(<AnnouncementBar items={[ITEMS[2]!]} isProduction={false} />)
    expect(screen.getByText('EXEMPLO')).toBeTruthy()
  })

  test('só exemplos em produção: a barra não aparece', () => {
    const { container } = render(<AnnouncementBar items={[ITEMS[2]!]} isProduction />)
    expect(container.innerHTML).toBe('')
  })

  test('"Pausar avisos" para o giro; "Reproduzir avisos" volta', () => {
    render(<AnnouncementBar items={ITEMS} isProduction={false} />)
    fireEvent.click(screen.getByRole('button', { name: 'Pausar avisos' }))
    act(() => vi.advanceTimersByTime(20000))
    expect(message()).toBe('Entrega para todo o Brasil')
    fireEvent.click(screen.getByRole('button', { name: 'Reproduzir avisos' }))
    act(() => vi.advanceTimersByTime(5000))
    expect(message()).toBe('Atendimento de segunda a sábado')
  })

  test('"Fechar aviso" remove a barra', () => {
    render(<AnnouncementBar items={ITEMS} isProduction={false} />)
    fireEvent.click(screen.getByRole('button', { name: 'Fechar aviso' }))
    expect(region()).toBeNull()
  })

  test('com movimento reduzido nasce pausada e só gira se pedir', () => {
    mockReducedMotion(true)
    render(<AnnouncementBar items={ITEMS} isProduction={false} />)
    act(() => vi.advanceTimersByTime(20000))
    expect(message()).toBe('Entrega para todo o Brasil')
    fireEvent.click(screen.getByRole('button', { name: 'Reproduzir avisos' }))
    act(() => vi.advanceTimersByTime(5000))
    expect(message()).toBe('Atendimento de segunda a sábado')
  })

  test('sem avisos, não renderiza nada', () => {
    const { container } = render(<AnnouncementBar items={[]} isProduction={false} />)
    expect(container.innerHTML).toBe('')
  })

  test('com 1 aviso, sem botão de pausa (nada se move); fechar continua', () => {
    render(<AnnouncementBar items={[ITEMS[0]!]} isProduction={false} />)
    expect(screen.queryByRole('button', { name: /avisos/ })).toBeNull()
    expect(screen.getByRole('button', { name: 'Fechar aviso' })).toBeTruthy()
  })

  test('sem aria-live: o giro não interrompe o leitor de tela', () => {
    render(<AnnouncementBar items={ITEMS} isProduction={false} />)
    expect(region()!.closest('[aria-live]')).toBeNull()
    expect(region()!.querySelector('[aria-live], [role="status"], [role="alert"]')).toBeNull()
  })

  test('altura fixa pelo token altura-avisos (38 px): nada pula', () => {
    render(<AnnouncementBar items={ITEMS} isProduction={false} />)
    expect(region()!.className).toContain('h-altura-avisos')
    const tokens = readFileSync('src/app/(app)/tokens.css', 'utf8')
    expect(tokens).toMatch(/--spacing-altura-avisos:\s*2\.375rem;/)
  })
})
