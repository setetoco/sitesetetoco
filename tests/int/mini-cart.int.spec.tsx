import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest'

import { CartPage } from '@/components/Cart/CartPage.client'
import { addButtonProps, showItemAdded } from '@/components/Cart/itemAdded'
import { ADDED_CLOSE_MS, MiniCart } from '@/components/Cart/MiniCart'
import { PurchasedCartWatch } from '@/components/Cart/PurchasedCartWatch'
import { useCartActions } from '@/components/Cart/useCartActions'
import { formatBRL } from '@/lib/locale'
import type { Cart } from '@/payload-types'

import {
  FakeEcommerceProvider,
  cartWith,
  product,
  server,
  type CartItem as Item,
} from '../helpers/fakeEcommerce'
import { memoryStorage } from '../helpers/memoryStorage'

/**
 * Etapa 9, tarefa 10: o mini-carrinho do cabeçalho com as peças e as regras da
 * página `/carrinho` (spec "Mini-carrinho do cabeçalho"; Ruling 24 do remover)
 * e o botão do carrinho (spec "A página `/carrinho`" 2 e 7; "Decisões do dono"
 * 1: sem JavaScript, um link para `/carrinho`). O carrinho vem do provider
 * falso do plugin; as ações são as de verdade (`useCartActions`).
 */
vi.mock('@payloadcms/plugin-ecommerce/client/react', async () => ({
  useCart: (await import('../helpers/fakeEcommerce')).useFakeCart,
}))

const nav = vi.hoisted(() => ({ pathname: '/' }))
vi.mock('next/navigation', () => ({ usePathname: () => nav.pathname }))

vi.mock('@/providers/Auth', () => ({ useAuth: () => ({ user: null }) }))

type SuccessOptions = {
  action?: { label: string; onClick: () => void }
  duration?: number
  onExpire?: () => void
}
const toasts = vi.hoisted(() => ({
  success: vi.fn<(message: string, options?: SuccessOptions) => void>(),
  error: vi.fn<(message: string) => void>(),
}))
vi.mock('@/components/ui/sonner', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/ui/sonner')>()),
  toast: { success: toasts.success, error: toasts.error },
}))

const vela = (quantity = 1, id = 'linha-vela'): Item =>
  ({ id, product: product(3, 'Vela de sete dias'), quantity }) as unknown as Item
const guia = (quantity = 1, id = 'linha-guia'): Item =>
  ({ id, product: product(4, 'Guia de Oxalá'), quantity }) as unknown as Item
const firma = (quantity = 1, id = 'linha-firma'): Item =>
  ({ id, product: product(5, 'Firma de Exu'), quantity }) as unknown as Item
/** Sem estoque: "Indisponível", fora do subtotal. */
const esgotada = (): Item =>
  ({
    id: 'linha-esgotada',
    product: { ...product(6, 'Pemba branca'), inventory: 0 },
    quantity: 1,
  }) as unknown as Item
/** Produto que o navegador não lê (despublicado ou na lixeira): só o id. */
const ilegivel = (quantity = 1): Item =>
  ({ id: 'linha-ilegivel', product: 99, quantity }) as unknown as Item

function renderMiniCart(initial?: Cart) {
  return render(
    <FakeEcommerceProvider initial={initial}>
      <MiniCart />
    </FakeEcommerceProvider>,
  )
}

const cartButton = () => screen.getByRole('button', { name: /^Carrinho\b/ })
const panel = () => screen.getByRole('dialog', { name: 'Seu carrinho' })
const openPanel = () => {
  fireEvent.click(cartButton())
  return panel()
}
const lineNames = () =>
  within(panel())
    .getAllByRole('listitem')
    .map((item) => item.querySelector('[data-cart-line-name]')?.textContent)

/** Remove a linha pelo "Remover" do painel e espera o aviso "Item removido do carrinho.". */
async function removeLine(name: string, after: Cart) {
  server.mockImplementation(async (action) => {
    if (action === 'remove') return after
    throw new Error(`pedido inesperado: ${action}`)
  })
  fireEvent.click(within(panel()).getByRole('button', { name: `Remover ${name}` }))
  await waitFor(() =>
    expect(toasts.success).toHaveBeenCalledWith('Item removido do carrinho.', expect.anything()),
  )
}

beforeEach(() => {
  nav.pathname = '/'
  vi.stubGlobal('localStorage', memoryStorage())
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  server.mockReset()
  toasts.success.mockReset()
  toasts.error.mockReset()
})

describe('botão do carrinho', () => {
  test('a contagem soma todas as linhas, também a que o navegador não lê', () => {
    renderMiniCart(cartWith(vela(2), ilegivel(3)))
    expect(cartButton().getAttribute('aria-label')).toBe('Carrinho, 5 itens')
  })

  /**
   * Decisão do dono (03/12/2026): o carrinho de convidado já comprado sai em qualquer página
   * (`PurchasedCartWatch`). Antes, fora do checkout e do `/carrinho`, o mini-carrinho seguia
   * mostrando os itens já comprados. Enquanto a página recarrega, nada dele aparece.
   */
  describe('o carrinho de convidado já comprado, saindo do navegador', () => {
    const bought: Cart = { ...cartWith(vela(2)), purchasedAt: '2026-12-01T14:59:00.000Z' }
    /** O cabeçalho com o vigia acima, como na loja, e o carrinho de convidado no navegador. */
    const withWatch = (cart: Cart, onCartPage = false) => {
      nav.pathname = onCartPage ? '/carrinho' : '/'
      vi.stubGlobal('location', { replace: vi.fn(), pathname: nav.pathname, search: '' })
      localStorage.setItem('cart', '1')
      localStorage.setItem('cart_secret', 'segredo-do-convidado')
      // A página "saiu": a guarda da saída (uma vez) não sobra para o próximo teste.
      onTestFinished(() => void window.dispatchEvent(new Event('pagehide')))
      return render(
        <FakeEcommerceProvider initial={cart}>
          <PurchasedCartWatch>
            <MiniCart />
          </PurchasedCartWatch>
        </FakeEcommerceProvider>,
      )
    }

    test('o botão não mostra a contagem dele, nem no nome; aberto, o painel é o esqueleto, sem as linhas', () => {
      const { container } = withWatch(bought)
      expect(cartButton().getAttribute('aria-label')).toBe('Carrinho')
      expect(cartButton().textContent).toBe('')
      const opened = openPanel()
      expect(container.querySelector('[data-slot="mini-cart-skeleton"]')).not.toBeNull()
      expect(within(opened).queryByRole('list', { name: 'Itens do carrinho' })).toBeNull()
      expect(within(opened).queryByText('Seu carrinho está vazio')).toBeNull()
    })

    test('no /carrinho (o link): sem a contagem dele', () => {
      withWatch(bought, true)
      const link = screen.getByRole('link', { name: /^Carrinho/ })
      expect(link.getAttribute('aria-label')).toBe('Carrinho, você está nesta página')
      expect(link.textContent).toBe('')
    })

    test('sem compra, o mesmo carrinho aparece inteiro (a contagem e as linhas)', () => {
      withWatch({ ...bought, purchasedAt: null })
      expect(cartButton().getAttribute('aria-label')).toBe('Carrinho, 2 itens')
      expect(cartButton().textContent).toBe('2')
      openPanel()
      expect(lineNames()).toEqual(['Vela de sete dias'])
    })
  })

  test('sem JavaScript (HTML do servidor): um link para /carrinho, sem botão', () => {
    const html = renderToString(
      <FakeEcommerceProvider>
        <MiniCart />
      </FakeEcommerceProvider>,
    )
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const link = doc.querySelector('a[href="/carrinho"]')
    expect(link?.getAttribute('aria-label')).toBe('Carrinho')
    expect(link?.hasAttribute('aria-current')).toBe(false)
    expect(doc.querySelector('button')).toBeNull()
  })

  test('com JavaScript: um botão que abre o painel (não navega)', () => {
    renderMiniCart(cartWith(vela()))
    expect(screen.queryByRole('link', { name: /^Carrinho/ })).toBeNull()
    expect(cartButton().getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(cartButton())
    expect(cartButton().getAttribute('aria-expanded')).toBe('true')
    expect(panel()).toBeTruthy()
  })

  test('item adicionado: o painel abre sem tirar o foco e o leitor ouve "Item adicionado ao carrinho.", sem toast', async () => {
    // antes: só um toast no canto de baixo, longe do botão e do carrinho
    renderMiniCart(cartWith(vela()))
    const focused = document.activeElement
    act(() => showItemAdded())
    expect(cartButton().getAttribute('aria-expanded')).toBe('true')
    expect(panel()).toBeTruthy()
    expect(document.activeElement).toBe(focused)
    await waitFor(() =>
      expect(document.querySelector('[data-slot="item-added"]')?.textContent).toBe(
        'Item adicionado ao carrinho.',
      ),
    )
    expect(toasts.success).not.toHaveBeenCalled()
  })

  test('item adicionado: o painel fecha sozinho em 5 s (não fica cobrindo a página)', () => {
    vi.useFakeTimers()
    renderMiniCart(cartWith(vela()))
    act(() => showItemAdded())
    expect(cartButton().getAttribute('aria-expanded')).toBe('true')
    act(() => vi.advanceTimersByTime(ADDED_CLOSE_MS - 1))
    expect(cartButton().getAttribute('aria-expanded')).toBe('true')
    act(() => vi.advanceTimersByTime(1))
    expect(cartButton().getAttribute('aria-expanded')).toBe('false')
  })

  test('item adicionado e o cliente clica no carrinho: o painel fica (fixo, como pelo clique)', () => {
    vi.useFakeTimers()
    renderMiniCart(cartWith(vela()))
    act(() => showItemAdded())
    fireEvent.click(cartButton())
    act(() => vi.advanceTimersByTime(ADDED_CLOSE_MS))
    expect(cartButton().getAttribute('aria-expanded')).toBe('true')
  })

  test('item adicionado e o foco vai a outro lugar da página (Tab): o painel fecha na hora (não cobre o novo foco)', () => {
    const outside = document.createElement('button')
    document.body.append(outside)
    renderMiniCart(cartWith(vela()))
    act(() => showItemAdded())
    expect(cartButton().getAttribute('aria-expanded')).toBe('true')
    act(() => outside.focus())
    expect(cartButton().getAttribute('aria-expanded')).toBe('false')
    outside.remove()
  })

  test('item adicionado com o foco dentro do carrinho aos 5 s: o painel fica', () => {
    vi.useFakeTimers()
    renderMiniCart(cartWith(vela()))
    act(() => showItemAdded())
    act(() => cartButton().focus())
    act(() => vi.advanceTimersByTime(ADDED_CLOSE_MS))
    expect(cartButton().getAttribute('aria-expanded')).toBe('true')
  })

  test('item adicionado e o mouse entra no carrinho: o aviso sai em 5 s mesmo assim (não fica velho na região)', () => {
    vi.useFakeTimers()
    renderMiniCart(cartWith(vela()))
    act(() => showItemAdded())
    act(() => vi.advanceTimersByTime(50))
    const region = document.querySelector('[data-slot="item-added"]')
    expect(region?.textContent).toBe('Item adicionado ao carrinho.')
    fireEvent.pointerEnter(region!.parentElement!, { pointerType: 'mouse' })
    act(() => vi.advanceTimersByTime(ADDED_CLOSE_MS))
    expect(region?.textContent).toBe('')
    expect(cartButton().getAttribute('aria-expanded')).toBe('true')
  })

  test('item adicionado sem o mini-carrinho na tela (em /carrinho é link): vale o toast', () => {
    nav.pathname = '/carrinho'
    renderMiniCart(cartWith(vela()))
    act(() => showItemAdded())
    expect(toasts.success).toHaveBeenCalledWith('Item adicionado ao carrinho.')
  })

  test('contagem de milhar: o ponto de todas as contagens da loja, no nome e à vista', () => {
    renderMiniCart(cartWith(vela(1234)))
    expect(cartButton().getAttribute('aria-label')).toBe('Carrinho, 1.234 itens')
    expect(cartButton().textContent).toBe('1.234')
  })

  test('em /carrinho: link para a própria página, com aria-current, e sem painel', () => {
    nav.pathname = '/carrinho'
    renderMiniCart(cartWith(vela(2)))
    const link = screen.getByRole('link', { name: 'Carrinho, 2 itens, você está nesta página' })
    expect(link.getAttribute('href')).toBe('/carrinho')
    expect(link.getAttribute('aria-current')).toBe('page')
    expect(link.hasAttribute('aria-expanded')).toBe(false)
    fireEvent.click(link)
    expect(screen.queryByRole('button', { name: /^Carrinho/ })).toBeNull()
    expect(screen.queryByRole('dialog', { hidden: true })).toBeNull()
  })

  // WCAG 2.5.3 (o axe `label-content-name-mismatch`): a contagem à vista no
  // link faz parte do nome dele; sem contagem à vista, o nome não cita itens.
  test.each([
    [cartWith(vela(2), ilegivel(1)), '3', 'Carrinho, 3 itens, você está nesta página'],
    [cartWith(vela(1)), '1', 'Carrinho, 1 item, você está nesta página'],
  ])('em /carrinho com itens: o nome do link traz a contagem à vista', (cart, count, name) => {
    nav.pathname = '/carrinho'
    renderMiniCart(cart)
    const link = screen.getByRole('link', { name })
    expect(link.textContent).toBe(count)
  })

  test('em /carrinho vazio: sem contagem à vista nem no nome do link', () => {
    nav.pathname = '/carrinho'
    renderMiniCart(cartWith())
    const link = screen.getByRole('link', { name: 'Carrinho, você está nesta página' })
    expect(link.textContent).toBe('')
  })

  test('em /carrinho sem JavaScript: o mesmo link, com aria-current', () => {
    nav.pathname = '/carrinho'
    const html = renderToString(
      <FakeEcommerceProvider>
        <MiniCart />
      </FakeEcommerceProvider>,
    )
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const link = doc.querySelector('a[href="/carrinho"]')
    expect(link?.getAttribute('aria-label')).toBe('Carrinho, você está nesta página')
    expect(link?.getAttribute('aria-current')).toBe('page')
  })
})

/**
 * Fix round 1: o HTML do servidor hidratado de verdade (os outros testes
 * desenham direto no navegador, sem passar pelo link).
 */
describe('botão do carrinho: hidratação do HTML do servidor', () => {
  const ui = () => (
    <FakeEcommerceProvider>
      <MiniCart />
    </FakeEcommerceProvider>
  )

  /** O HTML como o servidor o manda (desenhado sem `window` nem `document`), já na página. */
  function serverRendered() {
    const browser = { window: globalThis.window, document: globalThis.document }
    vi.stubGlobal('window', undefined)
    vi.stubGlobal('document', undefined)
    let html: string
    try {
      html = renderToString(ui())
    } finally {
      vi.stubGlobal('window', browser.window)
      vi.stubGlobal('document', browser.document)
    }
    const container = document.body.appendChild(document.createElement('div'))
    container.innerHTML = html
    return container
  }

  test('o link do servidor vira o botão do painel, sem erro de hidratação', async () => {
    const consoleError = vi.spyOn(console, 'error')
    onTestFinished(() => consoleError.mockRestore())
    const onRecoverableError = vi.fn()
    const container = serverRendered()
    expect(container.querySelector('a[href="/carrinho"]')).not.toBeNull()
    expect(container.querySelector('button')).toBeNull()

    render(ui(), { container, hydrate: true, onRecoverableError })

    expect(await screen.findByRole('button', { name: 'Carrinho, 0 itens' })).toBeTruthy()
    expect(screen.queryByRole('link', { name: /^Carrinho/ })).toBeNull()
    expect(onRecoverableError).not.toHaveBeenCalled()
    expect(consoleError).not.toHaveBeenCalled()
  })

  test('link com o foco antes de hidratar (celular lento): o foco passa para o botão, sem abrir o painel', async () => {
    const container = serverRendered()
    const link = container.querySelector<HTMLElement>('a[href="/carrinho"]')!
    link.focus()
    expect(document.activeElement).toBe(link)

    render(ui(), { container, hydrate: true })

    const button = await screen.findByRole('button', { name: 'Carrinho, 0 itens' })
    expect(document.activeElement).toBe(button)
    expect(button.getAttribute('aria-expanded')).toBe('false')
  })

  test('sem o foco no link, hidratar não mexe no foco', async () => {
    const container = serverRendered()
    const elsewhere = document.body.appendChild(document.createElement('button'))
    onTestFinished(() => elsewhere.remove())
    elsewhere.focus()

    render(ui(), { container, hydrate: true })

    await screen.findByRole('button', { name: 'Carrinho, 0 itens' })
    expect(document.activeElement).toBe(elsewhere)
  })

  test('o link de /carrinho com o foco, o cliente vai a outra página: o foco passa para o botão', () => {
    nav.pathname = '/carrinho'
    const { rerender } = render(ui())
    const link = screen.getByRole('link', { name: 'Carrinho, você está nesta página' })
    link.focus()
    // em /carrinho o link continua lá quando o carrinho muda: o foco fica nele
    rerender(ui())
    expect(document.activeElement).toBe(link)

    nav.pathname = '/'
    rerender(ui())
    expect(document.activeElement).toBe(cartButton())
  })

  test('o botão com o foco, o cliente chega a /carrinho: o foco passa para o link, nunca ao <body>', () => {
    const { rerender } = render(ui())
    act(() => cartButton().focus())

    nav.pathname = '/carrinho'
    rerender(ui())
    expect(document.activeElement).toBe(
      screen.getByRole('link', { name: 'Carrinho, você está nesta página' }),
    )
  })

  test('sem o foco no botão, chegar a /carrinho não mexe no foco', () => {
    const { rerender } = render(ui())
    const elsewhere = document.body.appendChild(document.createElement('button'))
    onTestFinished(() => elsewhere.remove())
    elsewhere.focus()

    nav.pathname = '/carrinho'
    rerender(ui())
    expect(document.activeElement).toBe(elsewhere)
  })
})

describe('painel: as linhas da página', () => {
  test('cada linha é a CartLine do mini-carrinho: nome com link, preço e − n +', () => {
    renderMiniCart(cartWith(vela(2)))
    const dialog = openPanel()
    const item = within(dialog).getByRole('listitem')
    expect(within(item).getByRole('link', { name: 'Vela de sete dias' }).getAttribute('href')).toBe(
      '/produto/vela-de-sete-dias',
    )
    expect(
      within(item).getByRole('group', { name: 'Quantidade de Vela de sete dias' }),
    ).toBeTruthy()
    expect(item.textContent).toContain(formatBRL(4980))
    // compacta: sem a categoria
    expect(within(item).queryByText('Velas')).toBeNull()
  })

  test('"+" muda a quantidade pelo plugin', async () => {
    renderMiniCart(cartWith(vela(1)))
    const dialog = openPanel()
    server.mockImplementation(async (action) => {
      if (action === 'increment') return cartWith(vela(2))
      throw new Error(`pedido inesperado: ${action}`)
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Aumentar quantidade' }))
    await waitFor(() => expect(cartButton().getAttribute('aria-label')).toBe('Carrinho, 2 itens'))
    expect(server).toHaveBeenCalledWith('increment', 'linha-vela')
  })

  test('linha que o navegador não lê: "Produto indisponível" com "Remover", nunca some', () => {
    renderMiniCart(cartWith(vela(), ilegivel()))
    const dialog = openPanel()
    expect(lineNames()).toEqual(['Vela de sete dias', 'Produto indisponível'])
    expect(
      within(dialog).getByRole('button', { name: 'Remover Produto indisponível' }),
    ).toBeTruthy()
  })

  test('subtotal pela regra da página: a linha indisponível fica fora', () => {
    renderMiniCart(cartWith(vela(2), esgotada()))
    const dialog = openPanel()
    expect(within(dialog).getByText('Indisponível')).toBeTruthy()
    expect(within(dialog).getByText('Subtotal').parentElement?.textContent).toBe(
      `Subtotal${formatBRL(4980)}`,
    )
  })
})

/**
 * Fix round 1, Ruling 26: o painel segue o estado do carrinho (`useCartState`,
 * pelo `useCartActions`): aberto enquanto o salvo chega, nunca diz "vazio".
 */
describe('painel: carregando e erro (spec "Carregando")', () => {
  /** Há um carrinho salvo e a busca dele não responde. */
  function savedCartPending() {
    localStorage.setItem('cart', '1')
    server.mockImplementation(() => new Promise<Cart>(() => {}))
  }

  test('carregando: "Carregando…" anunciado ao abrir, nunca "vazio"', async () => {
    savedCartPending()
    renderMiniCart()
    // fechado, a região ainda não existe (nasce quando o cliente abre: é aí que anuncia);
    // a do "Item adicionado" é outra e fica sempre na página
    expect(
      screen
        .queryAllByRole('status', { hidden: true })
        .filter((el) => el.getAttribute('data-slot') !== 'item-added'),
    ).toEqual([])
    const dialog = openPanel()
    // a região nasce vazia e o texto entra depois de montar (o leitor anuncia a mudança)
    const status = within(dialog).getByRole('status')
    expect(status.textContent).toBe('')
    await waitFor(() => expect(status.textContent).toBe('Carregando…'))
    expect(within(dialog).queryByText('Seu carrinho está vazio')).toBeNull()
    expect(within(dialog).queryByRole('link', { name: 'Ver produtos' })).toBeNull()
    expect(within(dialog).queryByRole('list', { name: 'Itens do carrinho' })).toBeNull()
  })

  test('carregando: o botão se chama só "Carrinho" (nunca "0 itens"); com o carrinho, a contagem', async () => {
    localStorage.setItem('cart', '1')
    let answer: (cart: Cart) => void = () => undefined
    server.mockImplementation(() => new Promise<Cart>((resolve) => (answer = resolve)))
    renderMiniCart()
    expect(cartButton().getAttribute('aria-label')).toBe('Carrinho')
    await act(async () => answer(cartWith(vela(2))))
    expect(cartButton().getAttribute('aria-label')).toBe('Carrinho, 2 itens')
  })

  test('o carrinho salvo chega com o painel aberto: as linhas tomam o lugar do "Carregando…"', async () => {
    localStorage.setItem('cart', '1')
    let answer: (cart: Cart) => void = () => undefined
    server.mockImplementation(() => new Promise<Cart>((resolve) => (answer = resolve)))
    renderMiniCart()
    const dialog = openPanel()
    await within(dialog).findByText('Carregando…')
    await act(async () => answer(cartWith(vela(2))))
    expect(lineNames()).toEqual(['Vela de sete dias'])
    expect(within(dialog).queryByText('Carregando…')).toBeNull()
  })

  test('erro (o carrinho salvo não chegou no prazo): aviso e "Tentar de novo" recarrega, nunca "vazio"', async () => {
    vi.useFakeTimers()
    savedCartPending()
    const reload = vi.fn()
    vi.stubGlobal('location', { reload })
    renderMiniCart()
    const title = 'Não foi possível carregar o seu carrinho.'
    // O erro chega com o painel fechado, e o tempo passa: nada entra em região viva escondida
    // (o leitor de tela não diz a região que aparece já com o texto).
    await act(async () => {
      vi.advanceTimersByTime(10_000)
    })
    await act(async () => {
      vi.advanceTimersByTime(1_000)
    })
    expect(screen.queryByText(title)).toBeNull()
    const dialog = openPanel()
    expect(within(dialog).getByRole('heading', { name: title })).toBeTruthy()
    expect(within(dialog).queryByText('Seu carrinho está vazio')).toBeNull()
    // A única região viva é a do aviso (nem "Carregando…", nem o Subtotal): nasce vazia quando
    // o painel abre e o texto entra depois, uma vez a cada abertura.
    expect(
      within(dialog)
        .getAllByRole('status')
        .map((region) => region.textContent),
    ).toEqual([''])
    await act(async () => {
      vi.advanceTimersByTime(0)
    })
    expect(
      within(dialog)
        .getAllByRole('status')
        .map((region) => region.textContent),
    ).toEqual(['Não foi possível carregar o seu carrinho.'])

    // fechar e abrir de novo: o aviso sai com o painel e é dito outra vez na abertura
    fireEvent.click(cartButton())
    expect(screen.queryByText(title)).toBeNull()
    const reopened = openPanel()
    expect(
      within(reopened)
        .getAllByRole('status')
        .map((region) => region.textContent),
    ).toEqual([''])
    await act(async () => {
      vi.advanceTimersByTime(0)
    })
    expect(
      within(reopened)
        .getAllByRole('status')
        .map((region) => region.textContent),
    ).toEqual([title])

    fireEvent.click(within(reopened).getByRole('button', { name: 'Tentar de novo' }))
    expect(reload).toHaveBeenCalledOnce()
  })

  test('erro: o botão se chama só "Carrinho" (a contagem não é conhecida, nunca "0 itens")', async () => {
    vi.useFakeTimers()
    savedCartPending()
    renderMiniCart()
    await act(async () => {
      vi.advanceTimersByTime(10_000)
    })
    expect(
      within(openPanel()).getByRole('heading', {
        name: 'Não foi possível carregar o seu carrinho.',
      }),
    ).toBeTruthy()
    expect(cartButton().getAttribute('aria-label')).toBe('Carrinho')
  })

  test('sem carrinho salvo: "vazio" na hora, como antes', () => {
    renderMiniCart()
    const dialog = openPanel()
    expect(within(dialog).getByRole('heading', { name: 'Seu carrinho está vazio' })).toBeTruthy()
    expect(within(dialog).queryByRole('status')).toBeNull()
  })
})

describe('painel: "Finalizar compra" e "Ver carrinho completo"', () => {
  const reason = 'Remova os itens indisponíveis ou ajuste a quantidade para continuar.'

  test('tudo à venda: "Finalizar compra" leva a /checkout/entrega, sem motivo', () => {
    renderMiniCart(cartWith(vela()))
    const dialog = openPanel()
    expect(
      within(dialog).getByRole('link', { name: 'Finalizar compra' }).getAttribute('href'),
    ).toBe('/checkout/entrega')
    expect(within(dialog).queryByText(reason)).toBeNull()
  })

  test('linha indisponível: "Finalizar compra" travado (aria-disabled), ligado ao motivo', () => {
    renderMiniCart(cartWith(vela(), esgotada()))
    const dialog = openPanel()
    expect(within(dialog).queryByRole('link', { name: 'Finalizar compra' })).toBeNull()
    const locked = within(dialog).getByRole('button', { name: 'Finalizar compra' })
    expect(locked.getAttribute('aria-disabled')).toBe('true')
    expect(locked.hasAttribute('disabled')).toBe(false)
    const described = document.getElementById(locked.getAttribute('aria-describedby') ?? '')
    expect(described?.textContent).toBe(reason)
    expect(dialog.contains(described)).toBe(true)
  })

  // O carrinho da conta já comprado volta pelo login e segue à vista (o vigia só tira o de
  // convidado): o painel trava como o resumo do `/carrinho`.
  test.each([
    ['com as linhas à venda', () => cartWith(vela())],
    ['com linha indisponível', () => cartWith(vela(), esgotada())],
  ])(
    'carrinho já comprado, %s: "Finalizar compra" travado e ligado ao aviso de comprado',
    (_case, cart) => {
      renderMiniCart({ ...cart(), purchasedAt: '2026-12-01T14:59:00.000Z' })
      const dialog = openPanel()
      expect(within(dialog).queryByRole('link', { name: 'Finalizar compra' })).toBeNull()
      const locked = within(dialog).getByRole('button', { name: 'Finalizar compra' })
      expect(locked.getAttribute('aria-disabled')).toBe('true')
      const described = document.getElementById(locked.getAttribute('aria-describedby') ?? '')
      expect(described?.textContent).toBe('Este carrinho já foi comprado.')
      expect(within(dialog).queryByText(reason)).toBeNull()
    },
  )

  test('ação em andamento: "Finalizar compra" fica aria-disabled até ela terminar', async () => {
    renderMiniCart(cartWith(vela()))
    const dialog = openPanel()
    let answer = () => {}
    server.mockImplementation(
      () => new Promise<Cart>((resolve) => (answer = () => resolve(cartWith(vela(2))))),
    )
    fireEvent.click(within(dialog).getByRole('button', { name: 'Aumentar quantidade' }))
    const checkout = within(dialog).getByRole('link', { name: 'Finalizar compra' })
    try {
      await waitFor(() => expect(checkout.getAttribute('aria-disabled')).toBe('true'))
    } finally {
      // a fila de ações é uma só no módulo: a resposta sai sempre, para não travar os testes seguintes
      await waitFor(() => expect(server).toHaveBeenCalledWith('increment', 'linha-vela'))
      await act(async () => answer())
    }
    await waitFor(() => expect(checkout.hasAttribute('aria-disabled')).toBe(false))
  })

  test('ação em andamento: clicar no "Finalizar compra" travado não fecha o painel; o foco fica nele', async () => {
    renderMiniCart(cartWith(vela()))
    const dialog = openPanel()
    let answer = () => {}
    server.mockImplementation(
      () => new Promise<Cart>((resolve) => (answer = () => resolve(cartWith(vela(2))))),
    )
    fireEvent.click(within(dialog).getByRole('button', { name: 'Aumentar quantidade' }))
    const checkout = within(dialog).getByRole('link', { name: 'Finalizar compra' })
    try {
      await waitFor(() => expect(checkout.getAttribute('aria-disabled')).toBe('true'))
      act(() => checkout.focus())
      // o Enter num link também vira `click`
      fireEvent.click(checkout)
      expect(dialog.hidden).toBe(false)
      expect(cartButton().getAttribute('aria-expanded')).toBe('true')
      expect(document.activeElement).toBe(checkout)
    } finally {
      // a fila de ações é uma só no módulo: a resposta sai sempre, para não travar os testes seguintes
      await waitFor(() => expect(server).toHaveBeenCalledWith('increment', 'linha-vela'))
      await act(async () => answer())
    }
  })

  test('"Ver carrinho completo" é um link para /carrinho, sem selo', () => {
    renderMiniCart(cartWith(vela()))
    const dialog = openPanel()
    const full = within(dialog).getByRole('link', { name: 'Ver carrinho completo' })
    expect(full.getAttribute('href')).toBe('/carrinho')
    expect(within(dialog).queryByText('EXEMPLO')).toBeNull()
  })

  test('um link do painel fecha o painel ao navegar', () => {
    renderMiniCart(cartWith(vela()))
    const dialog = openPanel()
    fireEvent.click(within(dialog).getByRole('link', { name: 'Ver carrinho completo' }))
    expect(screen.queryByRole('dialog', { name: 'Seu carrinho' })).toBeNull()
    expect(cartButton().getAttribute('aria-expanded')).toBe('false')
  })
})

/**
 * Codex 9B, item 2: com muitos itens ou numa tela baixa o painel passava da
 * tela, e as últimas linhas e os dois links ficavam fora de alcance. Ele nunca
 * passa do espaço abaixo do cabeçalho e rola por dentro (o navegador de verdade
 * mede isso em tests/e2e/cart.e2e.spec.ts).
 */
describe('painel: nunca passa da tela', () => {
  test('carrinho longo: altura máxima = a tela menos a barra de avisos e a linha do cabeçalho; rola por dentro, com folga para o anel de foco', () => {
    renderMiniCart(cartWith(vela(), guia(), firma(), esgotada(), ilegivel()))
    const dialog = openPanel()
    const classes = dialog.className.split(' ')
    expect(classes).toEqual(
      expect.arrayContaining([
        'max-h-[calc(100dvh_-_var(--spacing-altura-avisos)_-_var(--spacing-altura-cabecalho-movel)_-_--spacing(4))]',
        'lg:max-h-[calc(100dvh_-_var(--spacing-altura-avisos)_-_var(--spacing-altura-cabecalho)_-_--spacing(4))]',
        'overflow-y-auto',
        // o foco que entra num controle meio escondido vem para a tela com o anel inteiro (WCAG 2.4.11)
        'scroll-py-2',
      ]),
    )
  })

  test('tudo o que o painel tem rola junto: o título, as linhas, o subtotal, "Finalizar compra" e "Ver carrinho completo" ficam dentro da mesma rolagem', () => {
    renderMiniCart(cartWith(vela(), guia(), firma(), esgotada(), ilegivel()))
    const dialog = openPanel()
    const scroller = (element: HTMLElement) => element.closest('.overflow-y-auto')
    expect(lineNames()).toHaveLength(5)
    for (const inside of [
      within(dialog).getByRole('heading', { name: 'Seu carrinho' }),
      ...within(dialog).getAllByRole('listitem'),
      within(dialog).getByText('Subtotal'),
      within(dialog).getByRole('button', { name: 'Finalizar compra' }),
      within(dialog).getByRole('link', { name: 'Ver carrinho completo' }),
    ]) {
      expect(scroller(inside)).toBe(dialog)
    }
  })
})

describe('painel: remover e "Desfazer" (como na página)', () => {
  test('remover mostra "Item removido do carrinho." com "Desfazer" por 8 s', async () => {
    renderMiniCart(cartWith(vela(), guia()))
    openPanel()
    await removeLine('Guia de Oxalá', cartWith(vela()))
    expect(toasts.success).toHaveBeenCalledExactlyOnceWith('Item removido do carrinho.', {
      action: { label: 'Desfazer', onClick: expect.any(Function) },
      duration: 8_000,
      onExpire: expect.any(Function),
    })
  })

  test('linha fora de venda: o aviso sai sem "Desfazer"', async () => {
    renderMiniCart(cartWith(vela(), esgotada()))
    openPanel()
    await removeLine('Pemba branca', cartWith(vela()))
    expect(toasts.success).toHaveBeenCalledExactlyOnceWith('Item removido do carrinho.', {})
  })

  test('"Desfazer" devolve o item com a mesma quantidade, no mesmo lugar', async () => {
    renderMiniCart(cartWith(vela(), guia(2), firma()))
    openPanel()
    await removeLine('Guia de Oxalá', cartWith(vela(), firma()))
    server.mockImplementation(async () => cartWith(vela(), firma(), guia(2, 'linha-guia-nova')))
    await act(async () => {
      toasts.success.mock.calls.at(-1)?.[1]?.action?.onClick()
    })
    await waitFor(() =>
      expect(lineNames()).toEqual(['Vela de sete dias', 'Guia de Oxalá', 'Firma de Exu']),
    )
    expect(server).toHaveBeenCalledWith('add', { product: 4, variant: undefined }, 2)
  })

  test('a janela do "Desfazer" passou: o item adicionado de novo vai para o fim (a ordem do plugin, a mesma da página)', async () => {
    function AddGuiaAgain() {
      const actions = useCartActions()
      return (
        <button type="button" onClick={() => void actions.add({ product: 4 })}>
          Adicionar de novo
        </button>
      )
    }
    render(
      <FakeEcommerceProvider initial={cartWith(vela(), guia(), firma())}>
        <MiniCart />
        <AddGuiaAgain />
      </FakeEcommerceProvider>,
    )
    openPanel()
    await removeLine('Guia de Oxalá', cartWith(vela(), firma()))
    act(() => toasts.success.mock.calls.at(-1)?.[1]?.onExpire?.())

    server.mockImplementation(async () => cartWith(vela(), firma(), guia(1, 'linha-guia-nova')))
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Adicionar de novo' }))
    })
    await waitFor(() =>
      expect(lineNames()).toEqual(['Vela de sete dias', 'Firma de Exu', 'Guia de Oxalá']),
    )
  })

  test('o foco vai para o nome da próxima linha', async () => {
    renderMiniCart(cartWith(vela(), guia(), firma()))
    openPanel()
    await removeLine('Guia de Oxalá', cartWith(vela(), firma()))
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Firma de Exu' })),
    )
  })

  test('sem próxima, para o nome da anterior', async () => {
    renderMiniCart(cartWith(vela(), guia()))
    openPanel()
    await removeLine('Guia de Oxalá', cartWith(vela()))
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Vela de sete dias' })),
    )
  })

  test('sem linhas, para o título do painel; o painel continua aberto', async () => {
    renderMiniCart(cartWith(vela()))
    openPanel()
    await removeLine('Vela de sete dias', cartWith())
    const title = within(panel()).getByRole('heading', { name: 'Seu carrinho' })
    await waitFor(() => expect(document.activeElement).toBe(title))
    expect(title.getAttribute('tabindex')).toBe('-1')
    expect(within(panel()).getByText('Seu carrinho está vazio')).toBeTruthy()
  })
})

/**
 * Fix round 1, Ruling 27: o "Desfazer" fica no aviso, fora do carrinho; clicar
 * ou focar nele fecha o painel. O nome da linha devolvida fica no painel
 * fechado (`hidden`) e não recebe foco: o foco vai ao botão do carrinho, sem
 * reabrir o painel. O jsdom não desenha (foca até o que está escondido): cada
 * teste liga a resposta do navegador que ele cobre.
 */
describe('painel: o foco depois do "Desfazer"', () => {
  const isDrawn = (element: Element) => element.closest('[hidden]') === null

  /** Navegador atual: `checkVisibility()` diz se o elemento é desenhado. */
  function browserWithCheckVisibility() {
    const proto = HTMLElement.prototype as { checkVisibility?: () => boolean }
    proto.checkVisibility = function (this: HTMLElement) {
      return isDrawn(this)
    }
    onTestFinished(() => void delete proto.checkVisibility)
  }

  /** Navegador sem `checkVisibility`: o `focus()` no que não é desenhado não faz nada. */
  function browserWithoutCheckVisibility() {
    const focus = HTMLElement.prototype.focus
    const spy = vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (
      this: HTMLElement,
      options,
    ) {
      if (isDrawn(this)) focus.call(this, options)
    })
    onTestFinished(() => spy.mockRestore())
  }

  /** O foco no botão de um aviso (falso: um item como o do sonner), o que fecha o painel. */
  function focusToastButton() {
    const toastItem = document.body.appendChild(document.createElement('li'))
    toastItem.setAttribute('data-sonner-toast', '')
    const toastButton = toastItem.appendChild(document.createElement('button'))
    onTestFinished(() => toastItem.remove())
    act(() => toastButton.focus())
    expect(screen.queryByRole('dialog', { name: 'Seu carrinho' })).toBeNull()
  }

  /** Clica no "Desfazer" do aviso da remoção; a guia volta numa linha nova, no fim (como no plugin). */
  async function undoGuia() {
    server.mockImplementation(async () => cartWith(vela(), firma(), guia(1, 'linha-guia-nova')))
    await act(async () => {
      toasts.success.mock.calls.at(-1)?.[1]?.action?.onClick()
    })
    await waitFor(() => expect(cartButton().getAttribute('aria-label')).toBe('Carrinho, 3 itens'))
  }

  async function removeGuia() {
    renderMiniCart(cartWith(vela(), guia(), firma()))
    openPanel()
    await removeLine('Guia de Oxalá', cartWith(vela(), firma()))
  }

  test('painel fechado (`checkVisibility` diz que o nome não é desenhado): o foco vai ao botão do carrinho, sem reabrir', async () => {
    browserWithCheckVisibility()
    await removeGuia()
    focusToastButton()
    await undoGuia()
    await waitFor(() => expect(document.activeElement).toBe(cartButton()))
    expect(cartButton().getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('dialog', { name: 'Seu carrinho' })).toBeNull()
  })

  test('painel fechado, navegador sem `checkVisibility` (o foco no nome não pega): também vai ao botão', async () => {
    browserWithoutCheckVisibility()
    await removeGuia()
    focusToastButton()
    await undoGuia()
    await waitFor(() => expect(document.activeElement).toBe(cartButton()))
    expect(screen.queryByRole('dialog', { name: 'Seu carrinho' })).toBeNull()
  })

  test('painel fechado e o servidor recusa o "Desfazer": o foco perdido vai ao botão do carrinho, sem reabrir', async () => {
    browserWithCheckVisibility()
    await removeGuia()
    focusToastButton()
    server.mockImplementation(async () => {
      throw new Error('Produto indisponível')
    })
    await act(async () => {
      toasts.success.mock.calls.at(-1)?.[1]?.action?.onClick()
    })
    await waitFor(() =>
      expect(toasts.error).toHaveBeenCalledWith(
        'Não foi possível adicionar ao carrinho. Tente de novo.',
      ),
    )
    await waitFor(() => expect(document.activeElement).toBe(cartButton()))
    expect(screen.queryByRole('dialog', { name: 'Seu carrinho' })).toBeNull()
  })

  test('painel aberto e foco perdido: vai para o nome do item devolvido, como na página', async () => {
    browserWithCheckVisibility()
    await removeGuia()
    act(() => {
      ;(document.activeElement as HTMLElement | null)?.blur()
    })
    await undoGuia()
    await waitFor(() =>
      expect(document.activeElement).toBe(
        within(panel()).getByRole('link', { name: 'Guia de Oxalá' }),
      ),
    )
  })

  test('painel fechado e foco em outro ponto da página: o "Desfazer" não tira o foco de lá', async () => {
    browserWithCheckVisibility()
    await removeGuia()
    const elsewhere = document.body.appendChild(document.createElement('button'))
    onTestFinished(() => elsewhere.remove())
    act(() => elsewhere.focus())
    expect(screen.queryByRole('dialog', { name: 'Seu carrinho' })).toBeNull()
    await undoGuia()
    expect(document.activeElement).toBe(elsewhere)
  })
})

/**
 * Fix round 1: o painel fechado é `hidden`; o foco que ficasse nele cairia no
 * `<body>`. Fechar devolve o foco ao botão do carrinho, mas só o foco que
 * estava no painel (o de outro ponto da página fica onde o cliente o pôs).
 */
describe('painel: fechar não perde o foco', () => {
  const HOVER_CLOSE_MS = 220
  const wrap = () => cartButton().parentElement!
  /** Um controle da página, fora do carrinho. */
  function outsideButton() {
    const outside = document.body.appendChild(document.createElement('button'))
    onTestFinished(() => outside.remove())
    return outside
  }

  test('aberto pelo mouse, "Remover" e o mouse sai: o foco (no nome da linha) volta ao botão', async () => {
    renderMiniCart(cartWith(vela(), guia()))
    fireEvent.pointerEnter(wrap(), { pointerType: 'mouse' })
    await removeLine('Guia de Oxalá', cartWith(vela()))
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Vela de sete dias' })),
    )
    vi.useFakeTimers()
    fireEvent.pointerLeave(wrap(), { pointerType: 'mouse' })
    act(() => vi.advanceTimersByTime(HOVER_CLOSE_MS))
    expect(screen.queryByRole('dialog', { name: 'Seu carrinho' })).toBeNull()
    expect(document.activeElement).toBe(cartButton())
  })

  test('Esc com o foco dentro do painel: volta ao botão', () => {
    renderMiniCart(cartWith(vela()))
    const link = within(openPanel()).getByRole('link', { name: 'Vela de sete dias' })
    link.focus()
    fireEvent.keyDown(link, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'Seu carrinho' })).toBeNull()
    expect(document.activeElement).toBe(cartButton())
  })

  test('o mouse sai com o foco em outro ponto da página: o foco fica lá', () => {
    vi.useFakeTimers()
    renderMiniCart(cartWith(vela()))
    const outside = outsideButton()
    outside.focus()
    fireEvent.pointerEnter(wrap(), { pointerType: 'mouse' })
    fireEvent.pointerLeave(wrap(), { pointerType: 'mouse' })
    act(() => vi.advanceTimersByTime(HOVER_CLOSE_MS))
    expect(screen.queryByRole('dialog', { name: 'Seu carrinho' })).toBeNull()
    expect(document.activeElement).toBe(outside)
  })

  test('o foco sai do painel para a página (Tab adiante): fecha e o foco segue adiante', () => {
    renderMiniCart(cartWith(vela()))
    const outside = outsideButton()
    within(openPanel()).getByRole('link', { name: 'Vela de sete dias' }).focus()
    // no jsdom o foco pedido por último vence; no navegador, puxá-lo no meio da troca pode vencer
    const pulledBack = vi.spyOn(cartButton(), 'focus')
    act(() => outside.focus())
    expect(screen.queryByRole('dialog', { name: 'Seu carrinho' })).toBeNull()
    expect(document.activeElement).toBe(outside)
    expect(pulledBack).not.toHaveBeenCalled()
  })
})

/**
 * Codex 9B, item 1: o estoque da rota (guardado quando uma ação falha) não fica
 * por cima do carrinho lido de novo, em nenhuma lista. A página `/carrinho` e o
 * painel na mesma tela só existem aqui (na loja, em `/carrinho` o mini-carrinho
 * é um link): são as duas listas que desenham o estoque, cada uma com o seu
 * `useCartActions`, e só uma delas ouve a aba voltar.
 */
describe('estoque reposto depois de uma falha: a aba volta e as duas listas destravam', () => {
  const restocked = cartWith({
    id: 'linha-vela',
    product: { ...product(3, 'Vela de sete dias'), inventory: 5 },
    quantity: 1,
  } as unknown as Item)

  /** Sem link "Finalizar compra" = travado; sem botão com esse nome = livre. */
  const checkout = (list: HTMLElement, role: 'link' | 'button') =>
    within(list).queryAllByRole(role, { name: 'Finalizar compra' })

  beforeEach(() => {
    // a barra do celular da página mede a própria altura e lê a preferência de movimento
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    )
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    // a rota de estoque: a vela esgotou
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ produtos: { '3': 0 }, variacoes: {} })),
    )
  })

  test.each(['página', 'painel'] as const)(
    '%s: "+" recusado (a vela esgotou), a vela é reposta e a aba volta → linha à venda e "Finalizar compra" livre nas duas listas',
    async (failedIn) => {
      // Sem rede para o carrinho: a ação falha e a leitura depois dela também.
      server.mockRejectedValue(new Error('engolido pelo plugin'))
      render(
        <FakeEcommerceProvider initial={cartWith(vela())}>
          <MiniCart />
          <main>
            <CartPage categories={[]} />
          </main>
        </FakeEcommerceProvider>,
      )
      const lists = { página: screen.getByRole('main'), painel: openPanel() }

      fireEvent.click(within(lists[failedIn]).getByRole('button', { name: 'Aumentar quantidade' }))
      await waitFor(() => expect(within(lists[failedIn]).getByText('Indisponível')).toBeTruthy())
      expect(checkout(lists[failedIn], 'link')).toEqual([])

      // A vela é reposta (5) e o cliente volta à aba: o carrinho é lido de novo.
      server.mockImplementation(async (action) => {
        if (action === 'refresh') return restocked
        throw new Error(`pedido inesperado: ${action}`)
      })
      const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
      onTestFinished(() => visibility.mockRestore())
      act(() => void document.dispatchEvent(new Event('visibilitychange')))

      await waitFor(() => expect(server).toHaveBeenCalledWith('refresh'))
      await waitFor(() => expect(screen.queryAllByText('Indisponível')).toEqual([]))
      for (const list of Object.values(lists)) {
        expect(within(list).getByRole('button', { name: 'Aumentar quantidade' })).toBeTruthy()
        expect(checkout(list, 'link').length).toBeGreaterThan(0)
        expect(checkout(list, 'button')).toEqual([])
      }
    },
  )
})

/**
 * Tarefa 14D (spec "A página `/carrinho`" 4, que o mini-carrinho segue): o novo
 * subtotal é anunciado (`aria-live` educado), uma região no painel.
 */
describe('painel: o novo subtotal é anunciado', () => {
  const announcers = () => document.querySelectorAll('[data-slot="cart-subtotal-announcer"]')
  const announced = () => announcers()[0]?.textContent

  test('"+" muda a quantidade: "Subtotal: R$ 49,80", numa região educada do painel; nada ao abrir', async () => {
    renderMiniCart(cartWith(vela(1)))
    const dialog = openPanel()
    expect(announcers()).toHaveLength(1)
    expect(dialog.contains(announcers()[0]!)).toBe(true)
    expect(announcers()[0]!.getAttribute('aria-live')).toBe('polite')
    expect(announcers()[0]!.className.split(' ')).toContain('sr-only')
    expect(announced()).toBe('')
    server.mockImplementation(async (action) => {
      if (action === 'increment') return cartWith(vela(2))
      throw new Error(`pedido inesperado: ${action}`)
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Aumentar quantidade' }))
    await waitFor(() => expect(announced()).toBe(`Subtotal: ${formatBRL(4980)}`))
    expect(announcers()).toHaveLength(1)
  })

  // G11b: a linha acima do estoque fica fora do subtotal (decisão do dono, 03/12/2026). O "−" que a
  // deixa ainda acima dele não muda o subtotal: nada a anunciar. O que a faz caber, sim.
  test('"−" numa linha ainda acima do estoque: nada anunciado; o "−" que a faz caber anuncia o subtotal novo', async () => {
    const vela3 = (quantity: number) =>
      ({
        id: 'linha-vela',
        product: { ...product(3, 'Vela de sete dias'), inventory: 3 },
        quantity,
      }) as unknown as Item
    renderMiniCart(cartWith(vela3(5), guia()))
    const dialog = openPanel()
    let now = 5
    server.mockImplementation(async (action) => {
      if (action === 'decrement') return cartWith(vela3(--now), guia())
      throw new Error(`pedido inesperado: ${action}`)
    })
    const minus = () => within(dialog).getAllByRole('button', { name: 'Diminuir quantidade' })[0]!
    fireEvent.click(minus())
    await waitFor(() => expect(server).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(within(dialog).getByText('4')).toBeTruthy())
    expect(announced()).toBe('')
    fireEvent.click(minus())
    await waitFor(() => expect(announced()).toBe(`Subtotal: ${formatBRL(3 * 2490 + 2490)}`))
  })

  test('remover anuncia o novo subtotal', async () => {
    renderMiniCart(cartWith(vela(), guia()))
    openPanel()
    await removeLine('Guia de Oxalá', cartWith(vela()))
    await waitFor(() => expect(announced()).toBe(`Subtotal: ${formatBRL(2490)}`))
  })

  test('a última linha sai: sem subtotal anunciado (o carrinho vazio fala)', async () => {
    renderMiniCart(cartWith(vela()))
    openPanel()
    await removeLine('Vela de sete dias', cartWith())
    await within(panel()).findByText('Seu carrinho está vazio')
    expect(announcers()).toHaveLength(0)
  })

  test('o carrinho salvo chega com o painel aberto: nada anunciado', async () => {
    localStorage.setItem('cart', '1')
    let answer: (cart: Cart) => void = () => undefined
    server.mockImplementation(() => new Promise<Cart>((resolve) => (answer = resolve)))
    renderMiniCart()
    const dialog = openPanel()
    await within(dialog).findByText('Carregando…')
    expect(announcers()).toHaveLength(0)
    await act(async () => answer(cartWith(vela(2))))
    expect(announced()).toBe('')
  })
})

/**
 * Revisão visual, lote 2: com o painel aberto por uma adição, clicar em outro
 * "Adicionar" era um clique fora: o painel fechava e reabria quando a adição
 * voltava do servidor (piscava). O "Adicionar" que adiciona de fato
 * (`addButtonProps`) não fecha o painel pelo clique; pelo Tab, sim.
 */
describe('painel aberto e outro "Adicionar"', () => {
  /** Um "Adicionar" da página (card ou produto), fora do carrinho. */
  function addButton(adds = true) {
    const button = document.body.appendChild(document.createElement('button'))
    for (const [name, value] of Object.entries(addButtonProps(adds)))
      button.setAttribute(name, value)
    button.appendChild(document.createElement('span'))
    onTestFinished(() => button.remove())
    return button
  }

  test('clique ou toque nele: o painel não fecha (antes fechava e reabria)', () => {
    renderMiniCart(cartWith(vela()))
    act(() => showItemAdded())
    const other = addButton()
    // o clique cai no texto de dentro do botão; o foco vai para o botão
    fireEvent.pointerDown(other.firstChild!)
    act(() => other.focus())
    expect(cartButton().getAttribute('aria-expanded')).toBe('true')
  })

  test('clique perto do fim dos 5 s: o prazo recomeça no clique (o antigo não fecha no meio da adição)', () => {
    vi.useFakeTimers()
    renderMiniCart(cartWith(vela()))
    act(() => showItemAdded())
    act(() => vi.advanceTimersByTime(ADDED_CLOSE_MS - 100))
    const other = addButton()
    fireEvent.pointerDown(other)
    act(() => other.focus())
    fireEvent.pointerUp(other)
    fireEvent.click(other)
    act(() => vi.advanceTimersByTime(ADDED_CLOSE_MS - 1))
    expect(cartButton().getAttribute('aria-expanded')).toBe('true')
    // a adição falhou (nenhum aviso): fecha no prazo novo
    act(() => vi.advanceTimersByTime(1))
    expect(cartButton().getAttribute('aria-expanded')).toBe('false')
  })

  test('dedo ou mouse parado nele: o prazo antigo não fecha o painel enquanto não solta', () => {
    vi.useFakeTimers()
    renderMiniCart(cartWith(vela()))
    act(() => showItemAdded())
    act(() => vi.advanceTimersByTime(ADDED_CLOSE_MS - 100))
    fireEvent.pointerDown(addButton())
    act(() => vi.advanceTimersByTime(ADDED_CLOSE_MS * 2))
    expect(cartButton().getAttribute('aria-expanded')).toBe('true')
  })

  test('toque que vira rolagem (o navegador cancela o toque): fecha na hora, sem renovar o prazo', () => {
    renderMiniCart(cartWith(vela()))
    act(() => showItemAdded())
    const other = addButton()
    fireEvent.pointerDown(other, { pointerType: 'touch' })
    fireEvent.pointerCancel(other, { pointerType: 'touch' })
    expect(cartButton().getAttribute('aria-expanded')).toBe('false')
  })

  test('aperta nele e solta fora (sem clique): fecha, como um clique fora', () => {
    renderMiniCart(cartWith(vela()))
    act(() => showItemAdded())
    fireEvent.pointerDown(addButton())
    fireEvent.pointerUp(document.body)
    expect(cartButton().getAttribute('aria-expanded')).toBe('false')
  })

  test('botão direito ou do meio nele (sem clique, o prazo nunca recomeçaria): fecha, como um clique fora', () => {
    renderMiniCart(cartWith(vela()))
    act(() => showItemAdded())
    fireEvent.pointerDown(addButton(), { button: 2 })
    expect(cartButton().getAttribute('aria-expanded')).toBe('false')
    act(() => showItemAdded())
    fireEvent.pointerDown(addButton(), { button: 1 })
    expect(cartButton().getAttribute('aria-expanded')).toBe('false')
  })

  test('Ctrl + clique no Mac (abre o menu, sem clique): fecha', () => {
    renderMiniCart(cartWith(vela()))
    act(() => showItemAdded())
    const other = addButton()
    fireEvent.pointerDown(other, { ctrlKey: true })
    fireEvent.contextMenu(other)
    expect(cartButton().getAttribute('aria-expanded')).toBe('false')
  })

  test('clique sem foco (Safari) e, depois, o Tab até ele: fecha', () => {
    renderMiniCart(cartWith(vela()))
    act(() => showItemAdded())
    const other = addButton()
    fireEvent.pointerDown(other)
    fireEvent.click(other)
    expect(cartButton().getAttribute('aria-expanded')).toBe('true')
    act(() => other.focus())
    expect(cartButton().getAttribute('aria-expanded')).toBe('false')
  })

  test('Tab até ele (sem clique): fecha, como em qualquer ponto da página', () => {
    renderMiniCart(cartWith(vela()))
    act(() => showItemAdded())
    act(() => addButton().focus())
    expect(cartButton().getAttribute('aria-expanded')).toBe('false')
  })

  test('botão que não adiciona (esgotado): fecha, como qualquer clique fora', () => {
    renderMiniCart(cartWith(vela()))
    act(() => showItemAdded())
    fireEvent.pointerDown(addButton(false))
    expect(cartButton().getAttribute('aria-expanded')).toBe('false')
  })
})
