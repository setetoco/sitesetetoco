import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { HeaderClient } from '@/components/Header/index.client'
import { formatBRL } from '@/lib/locale'
import type { Header } from '@/payload-types'

/**
 * Etapa 6, tarefa 6: linha principal do cabeçalho (logo, busca, conta,
 * WhatsApp, Favoritos, carrinho), paleta de busca e mini-carrinho.
 */

const nav = vi.hoisted(() => ({ push: vi.fn(), params: new URLSearchParams() }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: nav.push }),
  usePathname: () => '/',
  // Mesma instância a cada render (o menu do celular compara a anterior).
  useSearchParams: () => nav.params,
}))

type CartLine = {
  id: string
  quantity: number
  product: { id: number; title: string; slug: string; priceInBRL: number; gallery: [] }
}
const shop = vi.hoisted(() => ({
  cart: undefined as undefined | { items: CartLine[]; subtotal: number },
  removeItem: vi.fn(),
}))
vi.mock('@payloadcms/plugin-ecommerce/client/react', () => ({
  useCart: () => ({ cart: shop.cart, removeItem: shop.removeItem, isLoading: false }),
}))

const auth = vi.hoisted(() => ({ user: null as null | { id: number; name?: string } }))
vi.mock('@/providers/Auth', () => ({ useAuth: () => ({ user: auth.user }) }))

// `whatsappUrl()` real: hoje `brand.whatsapp` é null; o teste liga um número.
const brandMock = vi.hoisted(() => ({ url: null as string | null }))
vi.mock('@/lib/brand', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/brand')>()),
  whatsappUrl: () => brandMock.url,
}))

const line = (id: string, title: string, quantity: number, priceInBRL: number): CartLine => ({
  id,
  quantity,
  product: { id: Number(id.length), title, slug: id, priceInBRL, gallery: [] },
})

function renderHeader(header: Partial<Header> = {}, isProduction = false) {
  return render(
    <HeaderClient header={{ id: 1, ...header }} categories={[]} isProduction={isProduction} />,
  )
}

const cartButton = () => screen.getByRole('button', { name: /^Carrinho,/ })
const desktopSearch = () =>
  screen.getByRole('button', { name: /Busque por firmas, pingentes, pedras/ })
const mobileSearch = () => screen.getByRole('button', { name: 'Busque por firmas, pingentes…' })
const palette = () => screen.queryByRole('dialog', { name: 'Busca de produtos' })

beforeEach(() => {
  window.matchMedia = vi.fn((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia
  nav.push.mockClear()
  shop.removeItem.mockClear()
  shop.cart = undefined
  auth.user = null
  brandMock.url = null
})

afterEach(cleanup)

describe('cabeçalho: logo e conta', () => {
  test('logo com o nome da loja leva à página inicial', () => {
    renderHeader()
    expect(screen.getByRole('link', { name: 'Loja 7 Toco' }).getAttribute('href')).toBe('/')
  })

  test('deslogado: "Entrar ou cadastrar" leva a /login, com o nome lido também no celular', () => {
    renderHeader()
    const link = screen.getByRole('link', { name: 'Entrar ou cadastrar' })
    expect(link.getAttribute('href')).toBe('/login')
    // No celular o rótulo some da tela, mas não do leitor (sr-only, nunca display: none).
    const label = within(link).getByText('Entrar', { exact: false })
    expect(label.className).toContain('sr-only')
    expect(label.className).not.toMatch(/(?:^|\s)hidden(?:\s|$)/)
  })

  test('logado: "Olá" com o primeiro nome leva a /account', () => {
    auth.user = { id: 1, name: 'Maria Silva' }
    renderHeader()
    expect(screen.getByRole('link', { name: 'Olá, Maria' }).getAttribute('href')).toBe('/account')
    expect(screen.queryByRole('link', { name: 'Entrar ou cadastrar' })).toBeNull()
  })
})

describe('cabeçalho: WhatsApp e Favoritos', () => {
  const whatsapp = () => screen.queryByRole('link', { name: 'Atendimento pelo WhatsApp' })

  test('sem número real nem de exemplo: sem WhatsApp', () => {
    renderHeader()
    expect(whatsapp()).toBeNull()
  })

  test('número real (whatsappUrl) aparece em qualquer ambiente', () => {
    brandMock.url = 'https://wa.me/5521987654321'
    renderHeader({}, true)
    expect(whatsapp()?.getAttribute('href')).toBe('https://wa.me/5521987654321')
  })

  test('número de exemplo só no desenvolvimento', () => {
    const header = { extras: { exampleWhatsapp: '(21) 98765-4321', isExample: true } }
    renderHeader(header)
    expect(whatsapp()?.getAttribute('href')).toBe('https://wa.me/5521987654321')
    cleanup()
    renderHeader(header, true)
    expect(whatsapp()).toBeNull()
  })

  test('número de exemplo nunca vai para produção, nem com "exemplo" desmarcado', () => {
    renderHeader({ extras: { exampleWhatsapp: '(21) 98765-4321', isExample: false } }, true)
    expect(whatsapp()).toBeNull()
  })

  test('Favoritos só no desenvolvimento e com "Mostrar Favoritos"', () => {
    const favorites = () => screen.queryByRole('link', { name: 'Favoritos' })
    renderHeader({ extras: { showFavorites: true } })
    expect(favorites()).not.toBeNull()
    cleanup()
    renderHeader({ extras: { showFavorites: false } })
    expect(favorites()).toBeNull()
    cleanup()
    renderHeader({ extras: { showFavorites: true } }, true)
    expect(favorites()).toBeNull()
  })
})

describe('busca (paleta)', () => {
  test('o atalho "/" abre a paleta com o foco no campo', () => {
    renderHeader()
    expect(palette()).toBeNull()
    act(() => {
      fireEvent.keyDown(document.body, { key: '/' })
    })
    expect(palette()).not.toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: 'Buscar produtos' }))
  })

  test('"/" digitado num campo não abre a paleta', () => {
    renderHeader()
    const input = document.createElement('input')
    document.body.appendChild(input)
    input.focus()
    fireEvent.keyDown(input, { key: '/' })
    expect(palette()).toBeNull()
    input.remove()
  })

  test('"/" com o foco dentro de um painel aberto não abre outra camada', () => {
    renderHeader()
    fireEvent.click(cartButton())
    const link = screen.getByRole('link', { name: 'Ver produtos' })
    link.focus()
    fireEvent.keyDown(link, { key: '/' })
    expect(palette()).toBeNull()
  })

  test('Enter busca o termo em /shop?q=…', () => {
    renderHeader()
    fireEvent.click(desktopSearch())
    const input = screen.getByRole('searchbox', { name: 'Buscar produtos' })
    fireEvent.change(input, { target: { value: ' vela & cia ' } })
    fireEvent.submit(input)
    expect(nav.push).toHaveBeenCalledExactlyOnceWith('/shop?q=vela%20%26%20cia')
    expect(palette()).toBeNull()
  })

  test('termo vazio não navega', () => {
    renderHeader()
    fireEvent.click(desktopSearch())
    fireEvent.submit(screen.getByRole('searchbox', { name: 'Buscar produtos' }))
    expect(nav.push).not.toHaveBeenCalled()
  })

  test('Esc fecha e devolve o foco a quem abriu', async () => {
    renderHeader()
    const trigger = desktopSearch()
    trigger.focus()
    fireEvent.click(trigger)
    expect(palette()).not.toBeNull()
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(palette()).toBeNull()
    // O Radix devolve o foco no tick seguinte ao fechar.
    await waitFor(() => expect(document.activeElement).toBe(trigger))
  })

  test('o campo do celular abre; "Fechar busca" fecha e devolve o foco', async () => {
    renderHeader()
    const trigger = mobileSearch()
    trigger.focus()
    fireEvent.click(trigger)
    fireEvent.click(screen.getByRole('button', { name: 'Fechar busca' }))
    expect(palette()).toBeNull()
    // O Radix devolve o foco no tick seguinte ao fechar.
    await waitFor(() => expect(document.activeElement).toBe(trigger))
  })

  test('sugestões: um toque busca o termo', () => {
    renderHeader({
      searchSuggestions: { recent: [{ term: 'ametista' }], popular: [{ term: 'Firmas' }] },
    })
    fireEvent.click(desktopSearch())
    expect(screen.getByRole('list', { name: 'Buscas recentes' })).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Firmas' }))
    expect(nav.push).toHaveBeenCalledExactlyOnceWith('/shop?q=Firmas')
  })

  test('sugestões de exemplo: no desenvolvimento com selo; em produção não aparecem', () => {
    const header = {
      searchSuggestions: { recent: [{ term: 'ametista' }], popular: [], isExample: true },
    }
    renderHeader(header)
    fireEvent.click(desktopSearch())
    expect(screen.getByRole('button', { name: 'ametista' })).not.toBeNull()
    expect(within(palette()!).getByText('EXEMPLO')).not.toBeNull()
    cleanup()
    renderHeader(header, true)
    fireEvent.click(desktopSearch())
    expect(screen.queryByRole('button', { name: 'ametista' })).toBeNull()
    expect(screen.queryByText('Buscas recentes')).toBeNull()
  })
})

describe('mini-carrinho', () => {
  const panel = () => screen.queryByRole('dialog', { name: 'Seu carrinho' })

  test('botão com nome e contagem real: "Carrinho, N itens"', () => {
    renderHeader()
    expect(cartButton().getAttribute('aria-label')).toBe('Carrinho, 0 itens')
    cleanup()
    shop.cart = { items: [line('a', 'Vela branca', 1, 1590)], subtotal: 1590 }
    renderHeader()
    expect(cartButton().getAttribute('aria-label')).toBe('Carrinho, 1 item')
    cleanup()
    shop.cart = {
      items: [line('a', 'Vela branca', 2, 1590), line('bb', 'Guia de contas', 1, 4500)],
      subtotal: 7680,
    }
    renderHeader()
    expect(cartButton().getAttribute('aria-label')).toBe('Carrinho, 3 itens')
  })

  test('vazio: estado vazio com "Ver produtos"', () => {
    renderHeader()
    fireEvent.click(cartButton())
    expect(cartButton().getAttribute('aria-expanded')).toBe('true')
    const dialog = panel()!
    expect(within(dialog).getByRole('heading', { name: 'Seu carrinho está vazio' })).not.toBeNull()
    expect(within(dialog).getByRole('link', { name: 'Ver produtos' }).getAttribute('href')).toBe(
      '/shop',
    )
  })

  test('com itens: nome, quantidade, preço, subtotal, remover e finalizar', () => {
    shop.cart = {
      items: [line('a', 'Vela branca', 2, 1590), line('bb', 'Guia de contas', 1, 4500)],
      subtotal: 7680,
    }
    renderHeader({}, true)
    fireEvent.click(cartButton())
    const dialog = panel()!
    const items = within(dialog).getAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(items[0]!.textContent).toContain('Vela branca')
    expect(items[0]!.textContent).toContain('2 un.')
    expect(items[0]!.textContent).toContain(formatBRL(3180))
    expect(within(dialog).getByText('Subtotal').parentElement!.textContent).toContain(formatBRL(7680))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remover Guia de contas' }))
    expect(shop.removeItem).toHaveBeenCalledExactlyOnceWith('bb')
    expect(
      within(dialog).getByRole('link', { name: 'Finalizar compra' }).getAttribute('href'),
    ).toBe('/checkout')
    // Exemplo (frete grátis, carrinho completo) nunca em produção.
    expect(within(dialog).queryByText(/frete grátis/)).toBeNull()
    expect(within(dialog).queryByRole('link', { name: 'Ver carrinho completo' })).toBeNull()
  })

  test('no desenvolvimento, barra de frete grátis e "Ver carrinho completo" de exemplo, com selo', () => {
    shop.cart = { items: [line('a', 'Vela branca', 1, 15780)], subtotal: 15780 }
    renderHeader()
    fireEvent.click(cartButton())
    const dialog = panel()!
    expect(dialog.textContent).toContain(`Faltam ${formatBRL(4120)} para o frete grátis`)
    expect(within(dialog).getByRole('link', { name: 'Ver carrinho completo' })).not.toBeNull()
    expect(within(dialog).getAllByText('EXEMPLO').length).toBeGreaterThan(0)
  })

  test('Esc fecha e devolve o foco ao botão do carrinho', () => {
    renderHeader()
    const button = cartButton()
    button.focus()
    fireEvent.click(button)
    expect(panel()).not.toBeNull()
    fireEvent.keyDown(button, { key: 'Escape' })
    expect(panel()).toBeNull()
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(button)
  })

  test('clique fora fecha', () => {
    renderHeader()
    fireEvent.click(cartButton())
    fireEvent.pointerDown(document.body)
    expect(panel()).toBeNull()
  })
})
