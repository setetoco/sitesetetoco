import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import CheckoutLayout, { metadata as checkoutMetadata } from '@/app/(app)/checkout/layout'
import CheckoutPage from '@/app/(app)/checkout/page'
import { CheckoutFooter } from '@/components/Checkout/CheckoutFooter'
import { CheckoutHeader } from '@/components/Checkout/CheckoutHeader'
import { CheckoutSteps } from '@/components/Checkout/CheckoutSteps'
import { FooterContent } from '@/components/Footer/FooterContent'
import { StoreChrome } from '@/components/StoreChrome'
import { WITHDRAWAL_NOTICE } from '@/components/Checkout/CheckoutFooter'
import type { Footer, Page } from '@/payload-types'

import { axeViolations } from '../helpers/axe'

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
vi.mock('@/lib/globals', () => ({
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

  // O mesmo vale para o logo: pelo roteador, a loja mostraria as linhas pagas da memória.
  test('na Confirmação, o logo abre a página inicial numa carga nova; nas outras, sem carga nova', () => {
    const assign = vi.fn<(url: string) => void>()
    vi.stubGlobal('location', { ...window.location, assign })
    try {
      nav.pathname = '/checkout/confirmacao/0b9d4c4e-3f43-4d6e-9d55-1f0c3f9b7a10'
      render(<CheckoutHeader />)
      const logo = () => screen.getByRole('link', { name: 'Loja 7 Toco' })
      expect(logo().getAttribute('href')).toBe('/')
      fireEvent.click(logo())
      expect(assign).toHaveBeenCalledExactlyOnceWith('/')

      cleanup()
      assign.mockClear()
      nav.pathname = '/checkout/pagamento'
      render(<CheckoutHeader />)
      fireEvent.click(logo())
      expect(assign).not.toHaveBeenCalled()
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

  // Decreto 7.962/2013 e CDC art. 49 (P-1146): as políticas à vista em todas as telas do checkout.
  describe('links das políticas e o arrependimento', () => {
    const page = (slug: string | null) =>
      ({
        type: 'reference' as const,
        label: `Página ${slug}`,
        newTab: false as boolean,
        reference: { relationTo: 'pages' as const, value: { id: 1, slug } as Page },
      }) satisfies NonNullable<NonNullable<Footer['legal']>['policies']>[number]['link']
    const withPolicies = (links: ReturnType<typeof page>[]): Footer => ({
      ...FOOTER,
      legal: { ...FOOTER.legal, policies: links.map((link) => ({ link })) },
    })
    const policies = () => screen.queryByRole('navigation', { name: 'Políticas da loja' })

    test('os links do painel, na ordem, com o destino de cada página', async () => {
      globals.footer = withPolicies([
        { ...page('trocas-e-devolucoes'), label: 'Trocas e devoluções' },
        { ...page('arrependimento'), label: 'Direito de arrependimento' },
        { ...page('privacidade'), label: 'Privacidade' },
      ])
      render(await CheckoutFooter())
      expect(
        within(policies()!)
          .getAllByRole('link')
          .map((a) => [a.textContent, a.getAttribute('href')]),
      ).toEqual([
        ['Trocas e devoluções', '/trocas-e-devolucoes'],
        ['Direito de arrependimento', '/arrependimento'],
        ['Privacidade', '/privacidade'],
      ])
    })

    test('página sem slug (despublicada) não vira link vazio; sem nenhum, a lista some', async () => {
      globals.footer = withPolicies([page(null), { ...page('privacidade'), label: 'Privacidade' }])
      render(await CheckoutFooter())
      expect(within(policies()!).getAllByRole('listitem')).toHaveLength(1)
      cleanup()
      globals.footer = withPolicies([page(null)])
      render(await CheckoutFooter())
      expect(policies()).toBeNull()
    })

    // Como o logo e o "Continuar comprando": na Confirmação, o carrinho pago pode ainda estar na
    // memória, e pelo roteador a loja o mostraria. Aba nova e tecla de atalho ficam com o navegador.
    test('na Confirmação, as políticas abrem numa carga nova; nas outras telas, não', async () => {
      const own = `${window.location.origin}/trocas?x=1#prazo`
      globals.footer = withPolicies([
        { ...page('privacidade'), label: 'Privacidade' },
        { ...page('arrependimento'), label: 'Arrependimento', newTab: true },
        // O painel aceita o endereço inteiro da própria loja; o `Link` o trata como interno.
        { type: 'custom', url: own, label: 'Trocas', newTab: false, reference: null },
        {
          type: 'custom',
          url: 'https://exemplo.com.br/x',
          label: 'Fora',
          newTab: false,
          reference: null,
        },
        // A âncora na mesma página (o `#` vazio também) fica com o navegador.
        { type: 'custom', url: '#topo', label: 'Topo', newTab: false, reference: null },
        { type: 'custom', url: '#', label: 'Início', newTab: false, reference: null },
      ] as ReturnType<typeof page>[])
      const assign = vi.fn<(url: string) => void>()
      vi.stubGlobal('location', { ...window.location, assign })
      try {
        nav.pathname = '/checkout/confirmacao/0b9d4c4e-3f43-4d6e-9d55-1f0c3f9b7a10'
        render(await CheckoutFooter())
        const link = (name: RegExp) => within(policies()!).getByRole('link', { name })
        // O `fireEvent` devolve `false` quando o clique foi cancelado (o `Link` não navega). O
        // clique que fica com o navegador chega ao documento sem cancelar; ali ele é cancelado
        // depois da leitura, porque o jsdom não navega.
        const click = (name: RegExp, init: MouseEventInit = {}) => {
          const target = link(name)
          let canceled: boolean | undefined
          const stop = (event: Event) => {
            canceled = event.defaultPrevented
            event.preventDefault()
          }
          target.ownerDocument.addEventListener('click', stop)
          try {
            target.dispatchEvent(
              new MouseEvent('click', { bubbles: true, cancelable: true, ...init }),
            )
          } finally {
            target.ownerDocument.removeEventListener('click', stop)
          }
          return canceled
        }
        for (const [name, init] of [
          [/^Privacidade$/, { ctrlKey: true }],
          [/^Privacidade$/, { button: 1 }],
          [/^Arrependimento/, {}],
          [/^Fora/, {}],
          [/^Topo/, {}],
          [/^Início/, {}],
        ] as const) {
          expect(click(name, init), String(name)).toBe(false)
          expect(assign, String(name)).not.toHaveBeenCalled()
        }
        expect(fireEvent.click(link(/^Privacidade$/))).toBe(false)
        expect(assign).toHaveBeenLastCalledWith('/privacidade')
        expect(fireEvent.click(link(/^Trocas$/))).toBe(false)
        expect(assign).toHaveBeenLastCalledWith('/trocas?x=1#prazo')

        cleanup()
        assign.mockClear()
        nav.pathname = '/checkout/pagamento'
        render(await CheckoutFooter())
        expect(click(/^Privacidade$/)).toBe(false)
        expect(assign).not.toHaveBeenCalled()
      } finally {
        vi.unstubAllGlobals()
      }
    })

    test('como desistir e como volta o dinheiro, sempre à vista', async () => {
      globals.footer = FOOTER
      render(await CheckoutFooter())
      expect(within(screen.getByRole('contentinfo')).getByText(WITHDRAWAL_NOTICE)).toBeTruthy()
      // Pela própria loja (P-1185) ou pelo contato.
      expect(WITHDRAWAL_NOTICE).toMatch(/“Desistir da compra” do pedido, em Meus pedidos/)
      expect(WITHDRAWAL_NOTICE).toMatch(/e-mail ou telefone abaixo/)
    })

    test('sem violações de acessibilidade', async () => {
      globals.footer = withPolicies([{ ...page('privacidade'), label: 'Privacidade' }])
      render(await CheckoutFooter())
      expect(await axeViolations(screen.getByRole('contentinfo'))).toEqual([])
    })

    test('completo (dados da empresa, as 3 políticas e o aviso de arrependimento), sem violações (passo 4.8)', async () => {
      const full = withPolicies([
        { ...page('trocas-e-devolucoes'), label: 'Trocas e devoluções' },
        { ...page('arrependimento'), label: 'Direito de arrependimento' },
        { ...page('privacidade'), label: 'Privacidade' },
      ])
      globals.footer = {
        ...full,
        legal: {
          ...full.legal,
          companyName: 'Sete Toco Artigos Religiosos Ltda.',
          address: 'Rua das Flores, 77, Centro, São Paulo/SP, 01000-000',
          email: 'atendimento@exemplo.com.br',
          phone: '(11) 3000-0000',
          isExample: false,
        },
      }
      render(await CheckoutFooter())
      const footer = screen.getByRole('contentinfo')
      expect(await axeViolations(footer)).toEqual([])
      expect(within(footer).getByRole('link', { name: 'atendimento@exemplo.com.br' })).toBeTruthy()
    })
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
