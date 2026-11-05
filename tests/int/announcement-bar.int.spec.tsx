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

/** Giro de 5 s + fade de saída de 250 ms (`--duracao-media`) antes da troca. */
const ROTATION_MS = 5000
const FADE_MS = 250
const CYCLE_MS = ROTATION_MS + FADE_MS

const region = () => screen.queryByRole('region', { name: 'Avisos da loja' })
const paragraph = () => region()!.querySelector('[data-slot="announcement"]')!
const message = () => paragraph().textContent
const fading = () => paragraph().className.includes('opacity-0')

beforeEach(() => {
  vi.useFakeTimers()
  mockReducedMotion(false)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('barra de avisos', () => {
  test('a cada 5 s some em 250 ms, troca o aviso e volta ao primeiro', () => {
    render(<AnnouncementBar items={ITEMS} isProduction={false} />)
    expect(message()).toBe('Entrega para todo o Brasil')
    expect(fading()).toBe(false)
    act(() => vi.advanceTimersByTime(ROTATION_MS - 1))
    expect(message()).toBe('Entrega para todo o Brasil')
    expect(fading()).toBe(false)
    act(() => vi.advanceTimersByTime(1))
    // Saindo: o texto ainda é o primeiro, invisível, até o fade acabar.
    expect(message()).toBe('Entrega para todo o Brasil')
    expect(fading()).toBe(true)
    act(() => vi.advanceTimersByTime(FADE_MS - 1))
    expect(message()).toBe('Entrega para todo o Brasil')
    act(() => vi.advanceTimersByTime(1))
    expect(message()).toBe('Atendimento de segunda a sábado')
    expect(fading()).toBe(false)
    act(() => vi.advanceTimersByTime(CYCLE_MS))
    expect(message()).toBe('Aviso de demonstração')
    act(() => vi.advanceTimersByTime(CYCLE_MS))
    expect(message()).toBe('Entrega para todo o Brasil')
  })

  test('o fade usa a transição por token (transicao-suave), nunca duração solta', () => {
    render(<AnnouncementBar items={ITEMS} isProduction={false} />)
    expect(paragraph().className).toContain('transicao-suave')
    expect(paragraph().className).not.toMatch(/duration-\[/)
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
      act(() => vi.advanceTimersByTime(CYCLE_MS))
    }
    expect([...seen]).toEqual(['Entrega para todo o Brasil', 'Atendimento de segunda a sábado'])
    expect(screen.queryByText('EXEMPLO')).toBeNull()
  })

  test('aviso de exemplo leva o selo EXEMPLO no desenvolvimento', () => {
    render(<AnnouncementBar items={[ITEMS[2]!]} isProduction={false} />)
    expect(screen.getByText('EXEMPLO')).toBeTruthy()
  })

  test('o selo fica ao lado do texto, nunca por cima dele (320 px)', () => {
    render(<AnnouncementBar items={[ITEMS[2]!]} isProduction={false} />)
    const seal = screen.getByText('EXEMPLO')
    const classes = seal.className.split(' ')
    // no fluxo, depois do texto: o texto encolhe (min-w-0) e o selo nunca sobrepõe
    expect(classes).toContain('static')
    expect(classes).not.toContain('absolute')
    expect(classes).toContain('shrink-0')
    expect(seal.previousElementSibling).toBe(paragraph())
    expect(paragraph().className.split(' ')).toContain('min-w-0')
    // visível sobre a barra escura (a cor padrão do selo é a mesma da barra)
    expect(classes).toContain('bg-superficie-inversa-realce')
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
    expect(fading()).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Reproduzir avisos' }))
    act(() => vi.advanceTimersByTime(CYCLE_MS))
    expect(message()).toBe('Atendimento de segunda a sábado')
  })

  test('pausar no meio do fade devolve o texto à vista', () => {
    render(<AnnouncementBar items={ITEMS} isProduction={false} />)
    act(() => vi.advanceTimersByTime(ROTATION_MS))
    expect(fading()).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Pausar avisos' }))
    expect(fading()).toBe(false)
    act(() => vi.advanceTimersByTime(20000))
    expect(message()).toBe('Entrega para todo o Brasil')
  })

  test('mouse em cima pausa só enquanto dura e não muda o botão de pausa', () => {
    render(<AnnouncementBar items={ITEMS} isProduction={false} />)
    fireEvent.pointerEnter(region()!, { pointerType: 'mouse' })
    act(() => vi.advanceTimersByTime(20000))
    expect(message()).toBe('Entrega para todo o Brasil')
    expect(screen.getByRole('button', { name: 'Pausar avisos' })).toBeTruthy()
    fireEvent.pointerLeave(region()!, { pointerType: 'mouse' })
    act(() => vi.advanceTimersByTime(CYCLE_MS))
    expect(message()).toBe('Atendimento de segunda a sábado')
  })

  test('toque não pausa: no celular o "mouseenter" de compatibilidade não tem saída', () => {
    render(<AnnouncementBar items={ITEMS} isProduction={false} />)
    fireEvent.pointerEnter(region()!, { pointerType: 'touch' })
    fireEvent.mouseEnter(region()!)
    act(() => vi.advanceTimersByTime(CYCLE_MS))
    expect(message()).toBe('Atendimento de segunda a sábado')
  })

  test('foco dentro da barra pausa só enquanto dura e não muda o botão de pausa', () => {
    render(<AnnouncementBar items={ITEMS} isProduction={false} />)
    const close = screen.getByRole('button', { name: 'Fechar aviso' })
    fireEvent.focus(close)
    act(() => vi.advanceTimersByTime(20000))
    expect(message()).toBe('Entrega para todo o Brasil')
    expect(screen.getByRole('button', { name: 'Pausar avisos' })).toBeTruthy()
    fireEvent.blur(close)
    act(() => vi.advanceTimersByTime(CYCLE_MS))
    expect(message()).toBe('Atendimento de segunda a sábado')
  })

  test('mouse em cima não desfaz a pausa pedida: ao sair, continua parada', () => {
    render(<AnnouncementBar items={ITEMS} isProduction={false} />)
    fireEvent.click(screen.getByRole('button', { name: 'Pausar avisos' }))
    fireEvent.mouseEnter(region()!)
    fireEvent.mouseLeave(region()!)
    act(() => vi.advanceTimersByTime(20000))
    expect(message()).toBe('Entrega para todo o Brasil')
    expect(screen.getByRole('button', { name: 'Reproduzir avisos' })).toBeTruthy()
  })

  test('"Fechar aviso" recolhe a altura e, no fim da transição, tira a barra', () => {
    render(<AnnouncementBar items={ITEMS} isProduction={false} />)
    const bar = region()!
    expect(bar.className).toContain('h-altura-avisos')
    expect(bar.className).toContain('transition-[height]')
    // Aberta, sem recorte: a área de toque de 44 px dos botões passa da barra.
    expect(bar.className).not.toContain('overflow-hidden')
    fireEvent.click(screen.getByRole('button', { name: 'Fechar aviso' }))
    // Recolhendo: ainda no DOM, altura 0 recortada, nada dentro recebe foco.
    expect(bar.isConnected).toBe(true)
    expect(bar.className).toContain('h-0')
    expect(bar.className).toContain('overflow-hidden')
    expect(bar.className).not.toContain('h-altura-avisos')
    expect(bar.hasAttribute('inert')).toBe(true)
    // A transição de um filho (ícone do botão) não conta.
    fireEvent.transitionEnd(screen.getByRole('button', { name: 'Fechar aviso' }))
    expect(region()).not.toBeNull()
    fireEvent.transitionEnd(bar)
    expect(region()).toBeNull()
  })

  test('fechar pelo teclado leva o foco ao próximo elemento focável depois da barra', () => {
    render(
      <>
        <a href="#antes">Antes</a>
        <AnnouncementBar items={ITEMS} isProduction={false} />
        <span>texto solto</span>
        <a href="#depois">Depois da barra</a>
      </>,
    )
    const close = screen.getByRole('button', { name: 'Fechar aviso' })
    close.focus()
    expect(document.activeElement).toBe(close)
    fireEvent.click(close)
    expect(document.activeElement).not.toBe(document.body)
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Depois da barra' }))
  })

  test('fechar pula o focável escondido (menu do celular no computador) e foca o próximo visível', () => {
    render(
      <>
        <AnnouncementBar items={ITEMS} isProduction={false} />
        <button type="button">Menu escondido</button>
        <a href="#logo">Logo</a>
      </>,
    )
    const hidden = screen.getByRole('button', { name: 'Menu escondido' })
    // `display: none` no computador: o jsdom não tem `checkVisibility`; simula a resposta do navegador.
    ;(hidden as HTMLElement & { checkVisibility: () => boolean }).checkVisibility = () => false
    const close = screen.getByRole('button', { name: 'Fechar aviso' })
    close.focus()
    fireEvent.click(close)
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Logo' }))
  })

  test('sem checkVisibility, segue tentando até o foco pousar de verdade', () => {
    render(
      <>
        <AnnouncementBar items={ITEMS} isProduction={false} />
        <button type="button">Menu escondido</button>
        <a href="#logo">Logo</a>
      </>,
    )
    // Navegador antigo: `focus()` num elemento sem caixa não faz nada e o foco fica onde está.
    screen.getByRole('button', { name: 'Menu escondido' }).focus = () => {}
    const close = screen.getByRole('button', { name: 'Fechar aviso' })
    close.focus()
    fireEvent.click(close)
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Logo' }))
  })

  test('com movimento reduzido nasce pausada e, se pedir, troca sem fade', () => {
    mockReducedMotion(true)
    render(<AnnouncementBar items={ITEMS} isProduction={false} />)
    act(() => vi.advanceTimersByTime(20000))
    expect(message()).toBe('Entrega para todo o Brasil')
    fireEvent.click(screen.getByRole('button', { name: 'Reproduzir avisos' }))
    act(() => vi.advanceTimersByTime(ROTATION_MS))
    expect(message()).toBe('Atendimento de segunda a sábado')
    expect(fading()).toBe(false)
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

  test('anel de foco dos botões fica dentro da barra (offset negativo, nunca outline-none)', () => {
    render(<AnnouncementBar items={ITEMS} isProduction={false} />)
    const buttons = screen.getAllByRole('button')
    expect(buttons).toHaveLength(2)
    for (const button of buttons) {
      expect(button.className).toContain('focus-visible:outline-offset-[-2px]')
      expect(button.className).not.toMatch(/outline-none|outline-hidden/)
    }
  })

  test('altura fixa pelo token altura-avisos (38 px): nada pula', () => {
    render(<AnnouncementBar items={ITEMS} isProduction={false} />)
    expect(region()!.className).toContain('h-altura-avisos')
    const tokens = readFileSync('src/app/(app)/tokens.css', 'utf8')
    expect(tokens).toMatch(/--spacing-altura-avisos:\s*2\.375rem;/)
  })
})
