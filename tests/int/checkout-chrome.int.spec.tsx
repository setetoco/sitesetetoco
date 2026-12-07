import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import CheckoutLayout, { metadata as checkoutMetadata } from '@/app/(app)/checkout/layout'
import CheckoutPage from '@/app/(app)/checkout/page'
import { CheckoutFooter } from '@/components/Checkout/CheckoutFooter'
import { CheckoutHeader } from '@/components/Checkout/CheckoutHeader'
import { CheckoutSteps } from '@/components/Checkout/CheckoutSteps'
import { FooterContent } from '@/components/Footer/FooterContent'
import { StoreChrome } from '@/components/StoreChrome'
import type { Footer } from '@/payload-types'

/**
 * Etapa 11, tarefa 9: moldura do checkout. Em `/checkout*` o cabeçalho, as
 * etapas e o rodapé são os do checkout (sem menu, busca nem mini-carrinho);
 * no resto, os da loja. O link "Ir para o conteúdo" aponta sempre para o
 * mesmo `<main id="conteudo">`.
 */

const nav = vi.hoisted(() => ({
  pathname: '/',
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`)
  }),
}))
vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  redirect: nav.redirect,
}))

const FOOTER: Footer = {
  id: 1,
  trust: [],
  paymentMethods: [{ label: 'Boleto', isExample: true }],
  columns: [],
  legal: { cnpj: '12.345.678/0001-90', isExample: true, madeWith: 'Feito com axé no Brasil' },
}
const globals = vi.hoisted(() => ({ footer: undefined as unknown }))
vi.mock('@/utilities/getGlobals', () => ({
  getCachedGlobal: (slug: string) => async () => (slug === 'footer' ? globals.footer : null),
}))

afterEach(() => {
  cleanup()
  nav.pathname = '/'
  nav.redirect.mockClear()
})

function renderChrome(pathname: string) {
  nav.pathname = pathname
  return render(
    <StoreChrome
      header={<header>Cabeçalho da loja</header>}
      footer={<footer>Rodapé da loja</footer>}
      checkoutHeader={<CheckoutHeader />}
      checkoutFooter={<footer>Rodapé do checkout</footer>}
    >
      <h1>Página</h1>
    </StoreChrome>,
  )
}

describe('StoreChrome: moldura por caminho', () => {
  test('em /checkout/entrega não há menu, busca nem mini-carrinho', () => {
    renderChrome('/checkout/entrega')
    expect(screen.queryByText('Cabeçalho da loja')).toBeNull()
    expect(screen.queryByText('Rodapé da loja')).toBeNull()
    expect(screen.getByText('Rodapé do checkout')).toBeTruthy()
    const banner = screen.getByRole('banner')
    expect(within(banner).getByRole('link', { name: 'Voltar ao carrinho' })).toBeTruthy()
    // o conteúdo continua no mesmo <main> do link "Ir para o conteúdo"
    const main = screen.getByRole('main')
    expect(main.id).toBe('conteudo')
    expect(main.getAttribute('tabindex')).toBe('-1')
    expect(within(main).getByRole('heading', { name: 'Página' })).toBeTruthy()

    // fora do checkout (inclusive um caminho que só começa igual), a moldura da loja
    for (const path of ['/carrinho', '/checkoutx']) {
      cleanup()
      renderChrome(path)
      expect(screen.getByText('Cabeçalho da loja')).toBeTruthy()
      expect(screen.getByText('Rodapé da loja')).toBeTruthy()
      expect(screen.queryByText('Rodapé do checkout')).toBeNull()
      expect(screen.getByRole('main').id).toBe('conteudo')
    }
  })
})

describe('CheckoutHeader', () => {
  test('logo para a página inicial, "Voltar ao carrinho" e "Pagamento seguro pelo Mercado Pago"', () => {
    render(<CheckoutHeader />)
    const banner = screen.getByRole('banner')
    expect(within(banner).getByRole('link', { name: 'Loja 7 Toco' }).getAttribute('href')).toBe('/')
    expect(
      within(banner).getByRole('link', { name: 'Voltar ao carrinho' }).getAttribute('href'),
    ).toBe('/carrinho')
    expect(within(banner).getByText('Pagamento seguro pelo Mercado Pago')).toBeTruthy()
    expect(within(banner).queryByText(/100%/)).toBeNull()
  })

  // Decisão 3 do dono (07/12/2026): na Confirmação o pedido já foi pago e o carrinho está
  // vazio: o topo leva à loja. Nas outras telas do checkout, segue "Voltar ao carrinho".
  test('na Confirmação: "Continuar comprando" → /shop, sem "Voltar ao carrinho"', () => {
    nav.pathname = '/checkout/confirmacao/0b9d4c4e-3f43-4d6e-9d55-1f0c3f9b7a10'
    render(<CheckoutHeader />)
    const banner = screen.getByRole('banner')
    expect(
      within(banner).getByRole('link', { name: 'Continuar comprando' }).getAttribute('href'),
    ).toBe('/shop')
    expect(within(banner).queryByRole('link', { name: 'Voltar ao carrinho' })).toBeNull()
  })

  // O carrinho pago pode ainda estar na memória (a Confirmação não conseguiu lê-lo de novo):
  // a loja abre numa carga nova, que o lê do servidor (como o "Voltar à loja").
  test('na Confirmação, "Continuar comprando" abre a loja numa carga nova', () => {
    nav.pathname = '/checkout/confirmacao/0b9d4c4e-3f43-4d6e-9d55-1f0c3f9b7a10'
    const assign = vi.fn<(url: string) => void>()
    vi.stubGlobal('location', { ...window.location, assign })
    try {
      render(<CheckoutHeader />)
      fireEvent.click(screen.getByRole('link', { name: 'Continuar comprando' }))
      expect(assign).toHaveBeenCalledExactlyOnceWith('/shop')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  test.each(['/checkout/entrega', '/checkout/pagamento'])(
    'em %s: "Voltar ao carrinho", sem "Continuar comprando"',
    (path) => {
      nav.pathname = path
      render(<CheckoutHeader />)
      const banner = screen.getByRole('banner')
      expect(
        within(banner).getByRole('link', { name: 'Voltar ao carrinho' }).getAttribute('href'),
      ).toBe('/carrinho')
      expect(within(banner).queryByRole('link', { name: 'Continuar comprando' })).toBeNull()
    },
  )
})

describe('CheckoutSteps', () => {
  test('a etapa atual tem aria-current', () => {
    const { rerender } = render(<CheckoutSteps current="entrega" />)
    const steps = () => screen.getByRole('navigation', { name: 'Etapas da compra' })
    const current = () => steps().querySelectorAll('[aria-current]')

    expect(current()).toHaveLength(1)
    expect(current()[0]!.getAttribute('aria-current')).toBe('step')
    expect(current()[0]!.textContent).toContain('Entrega')
    // Carrinho é etapa concluída e volta ao carrinho; Pagamento ainda não é link
    expect(
      within(steps())
        .getByRole('link', { name: /Carrinho/ })
        .getAttribute('href'),
    ).toBe('/carrinho')
    expect(within(steps()).getAllByRole('link')).toHaveLength(1)

    rerender(<CheckoutSteps current="pagamento" />)
    expect(current()).toHaveLength(1)
    expect(current()[0]!.textContent).toContain('Pagamento')
    // no Pagamento, a Entrega também é concluída e volta a ela
    expect(
      within(steps())
        .getByRole('link', { name: /Entrega/ })
        .getAttribute('href'),
    ).toBe('/checkout/entrega')
  })
})

describe('rotas do checkout', () => {
  test('/checkout redireciona', () => {
    expect(() => CheckoutPage()).toThrow('NEXT_REDIRECT /checkout/entrega')
    expect(nav.redirect).toHaveBeenCalledExactlyOnceWith('/checkout/entrega')
  })

  test('noindex', () => {
    expect(checkoutMetadata.robots).toEqual({ index: false, follow: false })
    // o layout repassa as páginas (dentro do estado do checkout)
    render(<CheckoutLayout>{<p>Tela</p>}</CheckoutLayout>)
    expect(screen.getByText('Tela')).toBeTruthy()
  })
})

describe('CheckoutFooter', () => {
  test('rodapé da loja e do checkout usam a mesma linha legal', async () => {
    globals.footer = FOOTER
    render(<FooterContent footer={FOOTER} categories={[]} isProduction={false} />)
    const store = screen.getByRole('contentinfo', { name: 'Rodapé' })
    const storeLine = store.querySelector('[data-slot="legal-line"]')
    expect(storeLine?.textContent).toMatch(/^© \d{4} Loja 7 Toco · CNPJ 12\.345\.678\/0001-90/)
    expect(storeLine?.textContent).toContain('Feito com axé no Brasil')
    cleanup()

    render(await CheckoutFooter())
    const checkout = screen.getByRole('contentinfo')
    const checkoutLine = checkout.querySelector('[data-slot="legal-line"]')
    expect(checkoutLine?.textContent).toBe(storeLine?.textContent)
  })

  test('selos Pix, Visa, Master e Elo, sem Boleto', async () => {
    globals.footer = FOOTER
    render(await CheckoutFooter())
    const seals = screen.getByRole('list', { name: 'Formas de pagamento aceitas' })
    expect(
      within(seals)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Pix', 'Visa', 'Master', 'Elo'])
    expect(screen.queryByText('Boleto')).toBeNull()
  })
})
