import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { CartSummary, CartSummarySkeleton } from '@/components/Cart/CartSummary'
import { Price } from '@/components/store/Price'
import { formatBRL } from '@/lib/locale'

/**
 * O `Link` do Next marcado (`data-next-link`): o passo 4.7 confere que as entradas no checkout e
 * na conta são links comuns (carga nova, com a CSP rígida), não do roteador.
 */
vi.mock('next/link', async (importOriginal) => {
  const { default: Link } = await importOriginal<typeof import('next/link')>()
  return {
    default: (props: Parameters<typeof Link>[0]) => <Link {...props} data-next-link="" />,
  }
})

/**
 * Etapa 9, tarefa 9: o resumo do pedido e a barra presa do celular (spec "A
 * página `/carrinho`" 5–6). Total = subtotal até o frete (etapa 10).
 */

/** ResizeObserver falso: o teste diz a altura que a barra mediu. */
const observers = vi.hoisted(() => [] as FakeResizeObserver[])
class FakeResizeObserver {
  disconnected = false
  constructor(private readonly callback: ResizeObserverCallback) {
    observers.push(this)
  }
  observe() {}
  unobserve() {}
  disconnect() {
    this.disconnected = true
  }
  resize(blockSize: number) {
    const entry = {
      borderBoxSize: [{ blockSize, inlineSize: 320 }],
    } as unknown as ResizeObserverEntry
    this.callback([entry], this as unknown as ResizeObserver)
  }
}

/** O jsdom não rola a página: o teste guarda quem foi rolado até a tela (`this`) e como. */
const scrolled = vi.fn<(this: Element, options?: ScrollIntoViewOptions) => void>()

/** `matchMedia` do jsdom: só responde à consulta de movimento reduzido. */
function mockReducedMotion(matches: boolean) {
  window.matchMedia = vi.fn((query: string) => ({
    matches: query === '(prefers-reduced-motion: reduce)' && matches,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', FakeResizeObserver)
  Element.prototype.scrollIntoView = scrolled
  mockReducedMotion(false)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  observers.length = 0
  scrolled.mockClear()
})

const REASON = 'Remova os itens indisponíveis ou ajuste a quantidade para continuar.'

const summary = () => screen.getByRole('complementary', { name: 'Resumo do pedido' })
const bar = () => document.querySelector<HTMLElement>('[data-slot="cart-mobile-bar"]')!
/** O texto que o `Price` escreve para este valor (com espaço comum, como o `getByText` compara). */
const priceText = (props: Parameters<typeof Price>[0]) =>
  renderToStaticMarkup(<Price {...props} />)
    .replace(/<[^>]+>/g, '')
    .replace(/\u00a0/g, ' ')

describe('CartSummary — resumo do pedido', () => {
  test('h2 "Resumo do pedido" dá nome ao bloco', () => {
    render(<CartSummary subtotalCents={7470} canCheckout />)
    expect(
      within(summary()).getByRole('heading', { level: 2, name: 'Resumo do pedido' }),
    ).toBeTruthy()
  })

  test('Subtotal, Entrega "Calcule pelo CEP" e Total = subtotal, pelo Price', () => {
    render(<CartSummary subtotalCents={7470} canCheckout />)
    const box = within(summary())
    expect(box.getByText('Subtotal').parentElement?.textContent).toBe(`Subtotal${formatBRL(7470)}`)
    expect(box.getByText('Entrega').parentElement?.textContent).toBe('EntregaCalcule pelo CEP')
    expect(box.queryByText(/calculada na próxima etapa/)).toBeNull()
    const total = box.getByText('Total').parentElement!
    expect(total.textContent).toBe(`Total${formatBRL(7470)}`)
    expect(total.querySelector('.tnum')).toBeTruthy()
    // Pix e parcelas só pelo Price (src/lib/payment.ts)
    expect(box.getByText(priceText({ cents: 7470, variant: 'pix' }))).toBeTruthy()
    expect(box.getByText(priceText({ cents: 7470, variant: 'installments' }))).toBeTruthy()
  })

  test('as parcelas reservam 2 linhas, e o esqueleto também (sem salto quando o resumo chega)', () => {
    // Com o total ao lado (D-0054), o texto quebra em 2 na largura do resumo.
    render(<CartSummary subtotalCents={7470} canCheckout />)
    const installments = within(summary()).getByText(
      priceText({ cents: 7470, variant: 'installments' }),
    )
    expect(installments.className.split(' ')).toContain('min-h-[2lh]')
    const { container } = render(<CartSummarySkeleton />)
    // Os valores do esqueleto: Subtotal, Entrega, Total, Pix e as parcelas (2 linhas)
    const values = container.firstElementChild!.children[2]!
    expect(values.lastElementChild!.children).toHaveLength(2)
  })

  // Decisão 7 do dono (07/12/2026): só linhas acima do estoque (fora do subtotal) → nada
  // a pagar no Pix; "R$ 0,00 no Pix" sai. O Subtotal e o Total continuam em R$ 0,00.
  test('subtotal R$ 0,00 → sem a linha do Pix; Subtotal e Total continuam', () => {
    render(<CartSummary subtotalCents={0} canCheckout={false} />)
    const box = within(summary())
    expect(box.queryByText(/no Pix/)).toBeNull()
    expect(box.getByText('Subtotal').parentElement?.textContent).toBe(`Subtotal${formatBRL(0)}`)
    expect(box.getByText('Total').parentElement?.textContent).toBe(`Total${formatBRL(0)}`)
  })

  test('dourado "Finalizar compra" → /checkout/entrega e "Continuar comprando" → /shop', () => {
    render(<CartSummary subtotalCents={7470} canCheckout />)
    const box = within(summary())
    const checkout = box.getByRole('link', { name: 'Finalizar compra' })
    expect(checkout.getAttribute('href')).toBe('/checkout/entrega')
    expect(checkout.className).toContain('bg-acao-destaque-forte')
    expect(box.getByRole('link', { name: 'Continuar comprando' }).getAttribute('href')).toBe(
      '/shop',
    )
    expect(box.queryByText(REASON)).toBeNull()
  })

  // Passo 4.7: o checkout abre numa carga nova, com a CSP rígida dele (a navegação do Next
  // mantém a política da página de antes). O clique não é tomado pelo roteador.
  test('"Finalizar compra" é um link comum, não do roteador: o checkout abre numa carga nova', () => {
    render(<CartSummary subtotalCents={7470} canCheckout />)
    const box = within(summary())
    expect(box.getByRole('link', { name: 'Finalizar compra' }).hasAttribute('data-next-link')).toBe(
      false,
    )
    // o resto segue com o roteador
    expect(
      box.getByRole('link', { name: 'Continuar comprando' }).hasAttribute('data-next-link'),
    ).toBe(true)
  })

  test('"Finalizar compra" do resumo com a seta de carrinho.html, decorativa (livre e travado); a barra sem seta', () => {
    for (const canCheckout of [true, false]) {
      const { unmount } = render(<CartSummary subtotalCents={7470} canCheckout={canCheckout} />)
      const role = canCheckout ? 'link' : 'button'
      const inSummary = within(summary()).getByRole(role, { name: 'Finalizar compra' })
      const arrow = inSummary.querySelector('svg')!
      expect(arrow.getAttribute('aria-hidden')).toBe('true')
      expect(arrow.classList.contains('lucide-arrow-right')).toBe(true)
      expect(
        within(bar()).getByRole(role, { name: 'Finalizar compra' }).querySelector('svg'),
      ).toBeNull()
      unmount()
    }
  })

  test('"Continuar comprando" discreto, como o `.keep` de carrinho.html (cinza, sublinha no hover)', () => {
    render(<CartSummary subtotalCents={7470} canCheckout />)
    const keep = within(summary()).getByRole('link', { name: 'Continuar comprando' })
    expect(keep.className.split(' ')).toEqual(
      expect.arrayContaining(['text-texto-secundario', 'no-underline', 'hover:underline']),
    )
  })

  test('a partir de lg o resumo fica preso ao rolar, abaixo do cabeçalho, e nunca passa da tela', () => {
    render(<CartSummary subtotalCents={7470} canCheckout />)
    const classes = summary().className.split(' ')
    expect(classes).toEqual(
      expect.arrayContaining([
        'lg:sticky',
        'lg:top-[calc(var(--spacing-altura-cabecalho)+var(--spacing-altura-menu-categorias)+--spacing(4))]',
        // mais alto que a tela (zoom, espaçamento de texto, tela baixa): rola por dentro, e o
        // foco que entra nele vem para a tela com o anel inteiro (WCAG 2.4.11): a margem de
        // rolagem de cada controle vale para a rolagem do resumo e para a da página
        'lg:max-h-[calc(100dvh_-_var(--spacing-altura-cabecalho)_-_var(--spacing-altura-menu-categorias)_-_--spacing(8))]',
        'lg:overflow-y-auto',
        'lg:**:scroll-my-2',
      ]),
    )
    expect(classes).not.toContain('sticky')
  })

  test('o esqueleto fica preso igual, mas corta em vez de rolar (decorativo: nada para o teclado)', () => {
    const { container } = render(<CartSummarySkeleton />)
    const classes = (container.firstElementChild as HTMLElement).className.split(' ')
    expect(classes).toEqual(expect.arrayContaining(['lg:sticky', 'lg:overflow-hidden']))
    expect(classes).not.toContain('lg:overflow-y-auto')
  })

  test('linha de confiança em texto, sem logos', () => {
    render(<CartSummary subtotalCents={7470} canCheckout />)
    expect(within(summary()).getByText('Pagamento seguro · Pix ou cartão')).toBeTruthy()
    expect(summary().querySelector('img')).toBeNull()
  })
})

describe('CartSummary — trava (linha indisponível ou acima do estoque)', () => {
  test('o resumo e a barra: botão focável com aria-disabled e o motivo ligado; não navega', () => {
    render(<CartSummary subtotalCents={7470} canCheckout={false} />)
    const reason = screen.getByText(REASON)
    expect(screen.queryByRole('link', { name: 'Finalizar compra' })).toBeNull()
    const buttons = screen.getAllByRole('button', { name: 'Finalizar compra' })
    expect(buttons).toHaveLength(2)
    for (const button of buttons) {
      expect(button.getAttribute('aria-disabled')).toBe('true')
      expect(button.hasAttribute('disabled')).toBe(false)
      expect(button.getAttribute('aria-describedby')).toBe(reason.id)
      button.focus()
      expect(document.activeElement).toBe(button)
      // clique e Enter (o Enter do botão vira clique) não fazem nada
      const click = new MouseEvent('click', { bubbles: true, cancelable: true })
      button.dispatchEvent(click)
      expect(click.defaultPrevented).toBe(true)
    }
    expect(within(summary()).getByText(REASON)).toBe(reason)
  })
})

/**
 * Ruling 97 (rodada 11D, correção 2a): o carrinho da conta já comprado segue à vista no
 * `/carrinho` (volta pelo login: etapa 13). O "Finalizar compra" dele fica travado como as
 * outras travas, e o motivo é o aviso do servidor.
 */
describe('CartSummary — trava do carrinho já comprado (`purchased`)', () => {
  const PURCHASED = 'Este carrinho já foi comprado.'

  test.each([
    ['com as linhas à venda', true],
    // Tirar os itens indisponíveis não destrava: o aviso vale mais que o outro motivo.
    ['com linha indisponível', false],
  ])(
    '%s: o resumo e a barra travados (botão focável com aria-disabled) e ligados ao aviso; não navega',
    (_case, canCheckout) => {
      render(<CartSummary subtotalCents={7470} canCheckout={canCheckout} purchased />)
      const reason = within(summary()).getByText(PURCHASED)
      expect(screen.queryByText(REASON)).toBeNull()
      expect(screen.queryAllByRole('link', { name: 'Finalizar compra' })).toEqual([])
      const buttons = screen.getAllByRole('button', { name: 'Finalizar compra' })
      expect(buttons).toHaveLength(2)
      for (const button of buttons) {
        expect(button.getAttribute('aria-disabled')).toBe('true')
        expect(button.hasAttribute('disabled')).toBe(false)
        expect(button.getAttribute('aria-describedby')).toBe(reason.id)
        const click = new MouseEvent('click', { bubbles: true, cancelable: true })
        button.dispatchEvent(click)
        expect(click.defaultPrevented).toBe(true)
      }
    },
  )

  test('comprado e com linha indisponível: a calculadora recebe o motivo das linhas, não o aviso de comprado', () => {
    let given = ''
    render(
      <CartSummary
        subtotalCents={7470}
        canCheckout={false}
        purchased
        calculator={(lockedReasonId) => {
          given = lockedReasonId
          return null
        }}
      />,
    )
    const described = document.getElementById(given)
    expect(described?.textContent).toBe(REASON)
    // Escondido de todos: só o "Calcular" travado o lê, pela ligação (`aria-describedby`).
    // À vista (e na leitura normal) fica o aviso de comprado.
    expect(described?.hidden).toBe(true)
    expect(within(summary()).getByText(PURCHASED).id).not.toBe(given)
  })

  test('comprado com as linhas à venda: a calculadora recebe o id do aviso à vista (não é usado: ela cota)', () => {
    let given = ''
    render(
      <CartSummary
        subtotalCents={7470}
        canCheckout
        purchased
        calculator={(lockedReasonId) => {
          given = lockedReasonId
          return null
        }}
      />,
    )
    expect(screen.queryByText(REASON)).toBeNull()
    expect(given).toBe(within(summary()).getByText(PURCHASED).id)
  })

  test('o aviso fica logo acima do "Finalizar compra" do resumo, como o outro motivo', () => {
    render(<CartSummary subtotalCents={7470} canCheckout purchased />)
    const reason = within(summary()).getByText(PURCHASED)
    expect(reason.nextElementSibling).toBe(
      within(summary()).getByRole('button', { name: 'Finalizar compra' }),
    )
  })

  test('sem `purchased`: livre e sem o aviso', () => {
    render(<CartSummary subtotalCents={7470} canCheckout />)
    expect(screen.getAllByRole('link', { name: 'Finalizar compra' })).toHaveLength(2)
    expect(screen.queryByText(PURCHASED)).toBeNull()
  })
})

describe('CartSummary — ação do carrinho em andamento (`pending`)', () => {
  test('o resumo e a barra: o mesmo link, focável, com aria-disabled, cursor de espera e sem o visual de indisponível; não navega', () => {
    const { rerender } = render(<CartSummary subtotalCents={7470} canCheckout pending />)
    const links = screen.getAllByRole('link', { name: 'Finalizar compra' })
    expect(links).toHaveLength(2)
    for (const link of links) {
      expect(link.getAttribute('aria-disabled')).toBe('true')
      expect(link.getAttribute('href')).toBe('/checkout/entrega')
      expect(link.className).toContain('aria-disabled:cursor-progress')
      expect(link.className).not.toContain('border-dashed')
      link.focus()
      expect(document.activeElement).toBe(link)
      const click = new MouseEvent('click', { bubbles: true, cancelable: true })
      link.dispatchEvent(click)
      expect(click.defaultPrevented).toBe(true)
    }
    // A ação terminou: o mesmo elemento volta a navegar (o foco não se perde na troca).
    rerender(<CartSummary subtotalCents={7470} canCheckout pending={false} />)
    expect(screen.getAllByRole('link', { name: 'Finalizar compra' })).toEqual(links)
    for (const link of links) expect(link.hasAttribute('aria-disabled')).toBe(false)
  })
})

describe('CartSummary — a barra travada mostra o motivo (ele fica no resumo, fora da tela)', () => {
  const locked = (box: HTMLElement) => within(box).getByRole('button', { name: 'Finalizar compra' })

  test('ativar o "Finalizar compra" travado da barra rola a página até o motivo; o foco fica no botão', () => {
    render(<CartSummary subtotalCents={7470} canCheckout={false} />)
    const button = locked(bar())
    button.focus()
    fireEvent.click(button)
    expect(scrolled).toHaveBeenCalledOnce()
    expect(scrolled.mock.contexts[0]).toBe(screen.getByText(REASON))
    expect(scrolled).toHaveBeenCalledWith({ block: 'center', behavior: 'smooth' })
    expect(document.activeElement).toBe(button)
  })

  test('com movimento reduzido a página vai ao motivo sem animação', () => {
    mockReducedMotion(true)
    render(<CartSummary subtotalCents={7470} canCheckout={false} />)
    fireEvent.click(locked(bar()))
    expect(scrolled).toHaveBeenCalledOnce()
    expect(scrolled.mock.contexts[0]).toBe(screen.getByText(REASON))
    expect(scrolled).toHaveBeenCalledWith({ block: 'center', behavior: 'auto' })
  })

  test('o botão travado do resumo, logo abaixo do motivo, não rola a página', () => {
    render(<CartSummary subtotalCents={7470} canCheckout={false} />)
    fireEvent.click(locked(summary()))
    expect(scrolled).not.toHaveBeenCalled()
  })
})

describe('CartSummary — barra do celular', () => {
  test('presa embaixo abaixo de lg, na camada fixo, com Total e "Finalizar compra"', () => {
    render(<CartSummary subtotalCents={7470} canCheckout />)
    const mobileBar = bar()
    expect(mobileBar.className.split(' ')).toEqual(
      expect.arrayContaining(['fixed', 'inset-x-0', 'bottom-0', 'z-fixo', 'lg:hidden']),
    )
    const inBar = within(mobileBar)
    expect(inBar.getByText('Total').parentElement?.textContent).toBe(`Total${formatBRL(7470)}`)
    expect(inBar.getByRole('link', { name: 'Finalizar compra' }).getAttribute('href')).toBe(
      '/checkout/entrega',
    )
  })

  test('um dourado visível por vez: abaixo de lg só o da barra; a partir de lg só o do resumo', () => {
    render(<CartSummary subtotalCents={7470} canCheckout />)
    const golds = [...document.querySelectorAll('.bg-acao-destaque-forte')]
    expect(golds).toHaveLength(2)
    const [inSummary, inBar] = [
      golds.find((gold) => !bar().contains(gold))!,
      golds.find((gold) => bar().contains(gold))!,
    ]
    // a barra inteira some a partir de lg; o dourado do resumo some abaixo de lg
    expect(inBar.closest('.lg\\:hidden')).toBe(bar())
    expect(inSummary.className.split(' ')).toContain('max-lg:hidden')
  })

  test('espaço embaixo do conteúdo: a altura medida da barra vira a variável da página', () => {
    const { unmount } = render(<CartSummary subtotalCents={7470} canCheckout />)
    act(() => observers.at(-1)!.resize(76))
    expect(document.documentElement.style.getPropertyValue('--altura-barra-fixa')).toBe('76px')
    // a partir de lg a barra some (display: none) e mede 0
    act(() => observers.at(-1)!.resize(0))
    expect(document.documentElement.style.getPropertyValue('--altura-barra-fixa')).toBe('0px')
    unmount()
    expect(document.documentElement.style.getPropertyValue('--altura-barra-fixa')).toBe('')
    expect(observers.at(-1)!.disconnected).toBe(true)
  })

  test('a variável empurra o fim da página e o alvo de rolagem do foco para cima da barra', () => {
    const css = readFileSync('src/app/(app)/tokens.css', 'utf8')
    expect(css).toMatch(/body\s*{[^}]*padding-bottom:\s*var\(--altura-barra-fixa,\s*0px\)/)
    expect(css).toMatch(/html\s*{[^}]*scroll-padding-bottom:\s*var\(--altura-barra-fixa,\s*0px\)/)
  })
})

/**
 * Tarefa 14D (spec "A página `/carrinho`" 4): o novo subtotal é anunciado
 * (`aria-live` educado), uma região só (a barra do celular não é outra).
 */
describe('CartSummary — o novo subtotal é anunciado', () => {
  const announcers = () => document.querySelectorAll('[data-slot="cart-subtotal-announcer"]')

  test('uma região educada, só para o leitor, fora do resumo e da barra; nada ao abrir', () => {
    render(<CartSummary subtotalCents={2490} canCheckout />)
    expect(announcers()).toHaveLength(1)
    const region = announcers()[0]!
    expect(region.getAttribute('aria-live')).toBe('polite')
    expect(region.className.split(' ')).toContain('sr-only')
    expect(region.textContent).toBe('')
    expect(summary().contains(region)).toBe(false)
    expect(bar().contains(region)).toBe(false)
    expect(bar().querySelector('[aria-live]')).toBeNull()
  })

  test('o subtotal muda: "Subtotal: R$ 49,80"; o mesmo valor de novo não muda o texto', () => {
    const { rerender } = render(<CartSummary subtotalCents={2490} canCheckout />)
    rerender(<CartSummary subtotalCents={4980} canCheckout />)
    expect(announcers()[0]!.textContent).toBe(`Subtotal: ${formatBRL(4980)}`)
    rerender(<CartSummary subtotalCents={4980} canCheckout={false} />)
    expect(announcers()[0]!.textContent).toBe(`Subtotal: ${formatBRL(4980)}`)
    // volta ao valor de antes: é uma mudança, anuncia
    rerender(<CartSummary subtotalCents={2490} canCheckout />)
    expect(announcers()[0]!.textContent).toBe(`Subtotal: ${formatBRL(2490)}`)
  })

  test('outra mudança (a trava) sem mudar o subtotal: nada anunciado', () => {
    const { rerender } = render(<CartSummary subtotalCents={2490} canCheckout />)
    rerender(<CartSummary subtotalCents={2490} canCheckout={false} />)
    expect(announcers()[0]!.textContent).toBe('')
  })
})

/**
 * Etapa 10, tarefa 10 (spec do frete, "Textos" e "Total, Pix e parcelas"): a
 * linha "Entrega" passa por "Calcule pelo CEP" → "Escolha uma opção" → a opção
 * escolhida com o preço; o Total só soma o frete no 3º estado; o desconto do
 * Pix vale só nos produtos (`orderTotals`); as parcelas são `installmentPlan`
 * sobre o total com frete. A barra do celular mostra o mesmo total.
 */
describe('CartSummary — entrega, total, Pix e parcelas com frete', () => {
  const SEDEX = { name: 'Correios SEDEX', cents: 994 }

  test('com opções e nenhuma escolhida: "Escolha uma opção"; o Total segue = subtotal', () => {
    render(<CartSummary subtotalCents={7470} canCheckout shipping="choose" />)
    const box = within(summary())
    expect(box.getByText('Entrega').parentElement?.textContent).toBe('EntregaEscolha uma opção')
    expect(box.getByText('Total').parentElement?.textContent).toBe(`Total${formatBRL(7470)}`)
    expect(box.getByText(priceText({ cents: 7470, variant: 'pix' }))).toBeTruthy()
  })

  test('escolhida: "Correios SEDEX" + preço; Total = subtotal + frete, na página e na barra', () => {
    render(<CartSummary subtotalCents={7470} canCheckout shipping={SEDEX} />)
    const box = within(summary())
    expect(box.getByText('Entrega').parentElement?.textContent).toBe(
      `EntregaCorreios SEDEX ${formatBRL(994)}`,
    )
    expect(box.getByText('Total').parentElement?.textContent).toBe(`Total${formatBRL(8464)}`)
    expect(within(bar()).getByText('Total').parentElement?.textContent).toBe(
      `Total${formatBRL(8464)}`,
    )
  })

  test('escolhida: Pix = produtos com desconto + frete cheio; parcelas sobre o total com frete', () => {
    render(<CartSummary subtotalCents={10000} canCheckout shipping={{ ...SEDEX, cents: 2000 }} />)
    const box = within(summary())
    // produtos R$ 100 + frete R$ 20 → no Pix R$ 115 (spec "Total, Pix e parcelas")
    expect(box.getByText(priceText({ cents: 11500, variant: 'pixTotal' }))).toBeTruthy()
    expect(box.getByText(priceText({ cents: 12000, variant: 'installments' }))).toBeTruthy()
    expect(box.queryByText(priceText({ cents: 12000, variant: 'pix' }))).toBeNull()
  })

  test('o módulo de entrega fica dentro do resumo, acima dos valores, ligado ao motivo da trava', () => {
    render(
      <CartSummary
        subtotalCents={7470}
        canCheckout={false}
        calculator={(lockedReasonId) => <p data-testid="modulo">{lockedReasonId}</p>}
      />,
    )
    const modulo = screen.getByTestId('modulo')
    expect(summary().contains(modulo)).toBe(true)
    const subtotal = within(summary()).getByText('Subtotal')
    expect(modulo.compareDocumentPosition(subtotal) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(modulo.textContent).toBe(screen.getByText(REASON).id)
  })
})

describe('CartSummary — a troca do total pelo frete é anunciada', () => {
  const region = () => document.querySelector('[data-slot="cart-total-announcer"]')!
  const SEDEX = { name: 'Correios SEDEX', cents: 994 }
  const PAC = { name: 'Correios PAC', cents: 700 }

  test('uma região educada, só para o leitor, fora do resumo e da barra; nada ao abrir', () => {
    render(<CartSummary subtotalCents={7470} canCheckout shipping={SEDEX} />)
    expect(region().getAttribute('aria-live')).toBe('polite')
    expect(region().className.split(' ')).toContain('sr-only')
    expect(region().textContent).toBe('')
    expect(summary().contains(region())).toBe(false)
    expect(bar().contains(region())).toBe(false)
  })

  test('escolher ou trocar a opção anuncia o novo total', () => {
    const { rerender } = render(<CartSummary subtotalCents={7470} canCheckout shipping="choose" />)
    rerender(<CartSummary subtotalCents={7470} canCheckout shipping={SEDEX} />)
    expect(region().textContent).toBe(`Total: ${formatBRL(8464)}`)
    rerender(<CartSummary subtotalCents={7470} canCheckout shipping={PAC} />)
    expect(region().textContent).toBe(`Total: ${formatBRL(8170)}`)
  })

  test('a escolha some na recotação: anuncia "Escolha uma opção de entrega." e o total sem frete', () => {
    const { rerender } = render(<CartSummary subtotalCents={7470} canCheckout shipping={SEDEX} />)
    rerender(<CartSummary subtotalCents={7470} canCheckout shipping="choose" />)
    expect(region().textContent).toBe(`Escolha uma opção de entrega. Total: ${formatBRL(7470)}`)
  })

  test('a escolha some e não sobra opção (nenhuma ou erro): só o total sem frete, "Calcule pelo CEP"', () => {
    const { rerender } = render(<CartSummary subtotalCents={7470} canCheckout shipping={SEDEX} />)
    rerender(<CartSummary subtotalCents={7470} canCheckout shipping="none" />)
    expect(region().textContent).toBe(`Total: ${formatBRL(7470)}`)
    expect(within(summary()).getByText('Entrega').parentElement?.textContent).toBe(
      'EntregaCalcule pelo CEP',
    )
  })

  test('as opções chegam sem escolha (o total não muda): nada anunciado aqui', () => {
    const { rerender } = render(<CartSummary subtotalCents={7470} canCheckout />)
    rerender(<CartSummary subtotalCents={7470} canCheckout shipping="choose" />)
    expect(region().textContent).toBe('')
  })

  // /code-review CR4: na volta ao carrinho, a escolha guardada no aparelho chega com a 1ª
  // cotação sem o cliente fazer nada; só o que vem depois é troca.
  test('a escolha guardada volta com a 1ª cotação: nada anunciado; trocar a opção depois anuncia', () => {
    const { rerender } = render(
      <CartSummary subtotalCents={7470} canCheckout shipping="restoring" />,
    )
    expect(within(summary()).getByText('Entrega').parentElement?.textContent).toBe(
      'EntregaCalcule pelo CEP',
    )
    rerender(<CartSummary subtotalCents={7470} canCheckout shipping={SEDEX} />)
    expect(within(summary()).getByText('Total').parentElement?.textContent).toBe(
      `Total${formatBRL(8464)}`,
    )
    expect(region().textContent).toBe('')
    rerender(<CartSummary subtotalCents={7470} canCheckout shipping={PAC} />)
    expect(region().textContent).toBe(`Total: ${formatBRL(8170)}`)
  })

  test('depois da volta, a recotação que muda o preço da escolha anuncia o novo total', () => {
    const { rerender } = render(
      <CartSummary subtotalCents={7470} canCheckout shipping="restoring" />,
    )
    rerender(<CartSummary subtotalCents={7470} canCheckout shipping={SEDEX} />)
    rerender(<CartSummary subtotalCents={7470} canCheckout shipping={{ ...SEDEX, cents: 1200 }} />)
    expect(region().textContent).toBe(`Total: ${formatBRL(8670)}`)
  })

  test('a 1ª cotação do CEP guardado volta sem a escolha (ou com erro): nada anunciado', () => {
    for (const next of ['choose', 'none'] as const) {
      const { rerender, unmount } = render(
        <CartSummary subtotalCents={7470} canCheckout shipping="restoring" />,
      )
      rerender(<CartSummary subtotalCents={7470} canCheckout shipping={next} />)
      expect(region().textContent).toBe('')
      unmount()
    }
  })
})
