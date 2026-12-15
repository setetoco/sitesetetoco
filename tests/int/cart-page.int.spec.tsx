import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest'

import CartRoute, { metadata } from '@/app/(app)/carrinho/page'
import { CartPage } from '@/components/Cart/CartPage.client'
import { PURCHASED_CART } from '@/components/Cart/purchasedCart'
import { PurchasedCartWatch } from '@/components/Cart/PurchasedCartWatch'
import { useCartActions } from '@/components/Cart/useCartActions'
import { NOINDEX } from '@/lib/catalog/pageSetup'
import { formatBRL } from '@/lib/locale'
import type { Cart } from '@/payload-types'

import { browserDropsFocusStolenOnBlur } from '../helpers/browserFocus'
import {
  FakeEcommerceProvider,
  cartWith,
  product,
  server,
  type CartItem as Item,
} from '../helpers/fakeEcommerce'
import { memoryStorage } from '../helpers/memoryStorage'

/**
 * Etapa 9, tarefa 8: a página `/carrinho` (spec "A página `/carrinho`" 1–4 e
 * "Carregando"). O carrinho vem do provider falso do plugin
 * (`tests/helpers/fakeEcommerce.tsx`); as ações e o estado são os de verdade
 * (`useCartActions`, `useCartState`).
 */
vi.mock('@payloadcms/plugin-ecommerce/client/react', async () => ({
  useCart: (await import('../helpers/fakeEcommerce')).useFakeCart,
}))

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

vi.mock('@/providers/Auth', () => ({ useAuth: () => ({ user: null }) }))
// O endereço da página, para o vigia do carrinho comprado (`PurchasedCartWatch`).
vi.mock('next/navigation', () => ({ usePathname: () => '/carrinho' }))

const categories = vi.hoisted(() => [
  { id: 1, title: 'Velas', slug: 'velas', icon: 'flame', href: '/categoria/velas' },
  { id: 2, title: 'Guias', slug: 'guias', icon: 'circle', href: '/categoria/guias' },
])
vi.mock('@/lib/catalog/getCategories', () => ({ getCategories: async () => categories }))

const vela = (quantity = 1, id = 'linha-vela'): Item =>
  ({ id, product: product(3, 'Vela de sete dias'), quantity }) as unknown as Item
const guia = (quantity = 1, id = 'linha-guia'): Item =>
  ({ id, product: product(4, 'Guia de Oxalá'), quantity }) as unknown as Item
const firma = (quantity = 1, id = 'linha-firma'): Item =>
  ({ id, product: product(5, 'Firma de Exu'), quantity }) as unknown as Item

const CATEGORY_LINKS = categories.map(({ title, href }) => ({ title, href }))

/** A página com o vigia do carrinho comprado acima dela, como na loja (`src/providers`). */
function renderPage(initial?: Cart) {
  return render(
    <FakeEcommerceProvider initial={initial}>
      <PurchasedCartWatch>
        <CartPage categories={CATEGORY_LINKS} />
      </PurchasedCartWatch>
    </FakeEcommerceProvider>,
  )
}

/** Nomes das linhas na ordem da tela. */
const lineNames = () =>
  within(screen.getByRole('list', { name: 'Itens do carrinho' }))
    .getAllByRole('listitem')
    .map((item) => item.querySelector('[data-cart-line-name]')?.textContent)

/** O "Remover" da 1ª linha com este nome (linhas repetidas do mesmo item têm o mesmo nome). */
const removeButton = (name: string) =>
  screen.getAllByRole('button', { name: `Remover ${name}` })[0]!

/**
 * Remove a linha pelo botão e espera o aviso "Item removido do carrinho." desta
 * remoção (não o de uma anterior). Clica só com o carrinho livre: durante uma
 * ação o "Remover" fica `aria-disabled` e não faz nada.
 */
async function removeLine(name: string, after: Cart) {
  server.mockImplementation(async (action) => {
    if (action === 'remove') return after
    throw new Error(`pedido inesperado: ${action}`)
  })
  const toastsBefore = toasts.success.mock.calls.length
  await waitFor(() => expect(removeButton(name).hasAttribute('aria-disabled')).toBe(false))
  fireEvent.click(removeButton(name))
  await waitFor(() => expect(toasts.success).toHaveBeenCalledTimes(toastsBefore + 1))
  expect(toasts.success).toHaveBeenLastCalledWith('Item removido do carrinho.', expect.anything())
}

/** A página e um botão que adiciona o produto `productId` de novo (como o "Adicionar ao carrinho" do produto). */
function renderPageWithAdd(initial: Cart, productId: number) {
  function AddAgain() {
    const actions = useCartActions()
    return (
      <button type="button" onClick={() => void actions.add({ product: productId })}>
        Adicionar de novo
      </button>
    )
  }
  return render(
    <FakeEcommerceProvider initial={initial}>
      <CartPage categories={CATEGORY_LINKS} />
      <AddAgain />
    </FakeEcommerceProvider>,
  )
}

/** Adiciona de novo pelo botão de `renderPageWithAdd`; o servidor responde `after`. */
async function addAgain(after: Cart) {
  server.mockImplementation(async () => after)
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar de novo' }))
  })
}

/** Clica no "Desfazer" do último aviso de remoção. */
async function undoLast() {
  const options = toasts.success.mock.calls.at(-1)?.[1]
  await act(async () => {
    options?.action?.onClick()
  })
}

class FakeResizeObserver {
  observe() {}
  disconnect() {}
}

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage())
  vi.stubGlobal('sessionStorage', memoryStorage())
  // a barra do celular mede a própria altura e lê a preferência de movimento
  // (tests/int/cart-summary.int.spec.tsx); o jsdom não tem nenhum dos dois
  vi.stubGlobal('ResizeObserver', FakeResizeObserver)
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  server.mockReset()
  toasts.success.mockReset()
  toasts.error.mockReset()
})

describe('rota /carrinho', () => {
  test('título "Carrinho" e fora do Google (noindex)', () => {
    expect(metadata.title).toBe('Carrinho')
    expect(metadata.robots).toEqual(NOINDEX)
  })

  test('caminho "Início / Carrinho"', async () => {
    render(<FakeEcommerceProvider>{await CartRoute()}</FakeEcommerceProvider>)
    const crumb = screen.getByRole('navigation', { name: 'Você está aqui' })
    expect(within(crumb).getByRole('link', { name: 'Início' }).getAttribute('href')).toBe('/')
    expect(within(crumb).getByText('Carrinho').getAttribute('aria-current')).toBe('page')
  })

  test('o carrinho vazio mostra as categorias da coleção (getCategories)', async () => {
    render(<FakeEcommerceProvider>{await CartRoute()}</FakeEcommerceProvider>)
    await screen.findByText('Seu carrinho está vazio')
    expect(screen.getByRole('link', { name: 'Velas' }).getAttribute('href')).toBe(
      '/categoria/velas',
    )
    expect(screen.getByRole('link', { name: 'Guias' }).getAttribute('href')).toBe(
      '/categoria/guias',
    )
  })
})

describe('CartPage — título e contagem', () => {
  test('h1 "Seu carrinho" e "N itens": soma das quantidades', async () => {
    renderPage(cartWith(vela(2), guia(1)))
    expect(screen.getByRole('heading', { level: 1, name: 'Seu carrinho' })).toBeTruthy()
    expect((await screen.findByText('3 itens')).getAttribute('aria-live')).toBe('polite')
  })

  test('"1 item" no singular', async () => {
    renderPage(cartWith(vela(1)))
    expect(await screen.findByText('1 item')).toBeTruthy()
  })

  test('contagem de milhar: o ponto de todas as contagens da loja', async () => {
    renderPage(cartWith(vela(1234)))
    expect(await screen.findByText('1.234 itens')).toBeTruthy()
  })

  test('a contagem é anunciada quando muda (a mesma região viva)', async () => {
    renderPage(cartWith(vela(2), guia(1)))
    const count = await screen.findByText('3 itens')
    await removeLine('Guia de Oxalá', cartWith(vela(2)))
    await waitFor(() => expect(count.textContent).toBe('2 itens'))
  })
})

describe('CartPage — estados', () => {
  test('vazio: título, texto e links das categorias; sem contagem', async () => {
    renderPage()
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Seu carrinho está vazio' }),
    ).toBeTruthy()
    expect(
      screen.getByText(
        'Comece pelo que o seu congá pede — firmas, guias, velas e tudo para as suas oferendas.',
      ),
    ).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Velas' }).getAttribute('href')).toBe(
      '/categoria/velas',
    )
    expect(screen.queryByText(/\d+ ite(m|ns)/)).toBeNull()
  })

  test('carregando: esqueleto anunciado, nunca "vazio"', async () => {
    localStorage.setItem('cart', '1')
    server.mockImplementation(() => new Promise<Cart>(() => {}))
    renderPage()
    // a região nasce vazia e o texto entra depois de montar
    const status = await screen.findByRole('status')
    await waitFor(() => expect(status.textContent).toBe('Carregando…'))
    expect(screen.queryByText('Seu carrinho está vazio')).toBeNull()
    expect(screen.queryByRole('list', { name: 'Itens do carrinho' })).toBeNull()
  })

  test('carregando: o esqueleto fica na mesma grade e na mesma caixa das linhas', async () => {
    localStorage.setItem('cart', '1')
    server.mockImplementation(() => new Promise<Cart>(() => {}))
    const loading = renderPage()
    await screen.findByRole('status')
    const skeleton = document.querySelector('[data-slot="cart-skeleton"] ul')
    const skeletonGrid = skeleton?.parentElement?.className
    const skeletonBox = skeleton?.className
    loading.unmount()

    renderPage(cartWith(vela()))
    const list = await screen.findByRole('list', { name: 'Itens do carrinho' })
    // a coluna do resumo (a partir de `lg`) já está reservada: nada muda de lugar ao carregar.
    // A largura é a do token `coluna-resumo` (340 px), a mesma do checkout.
    expect(list.parentElement?.className.split(' ')).toContain('lg:grid-cols-tarefa-resumo')
    expect(skeletonGrid).toBe(list.parentElement?.className)
    expect(skeletonBox).toBe(list.className)
  })

  test('erro (o carrinho salvo não chegou no prazo): aviso e "Tentar de novo" recarrega', async () => {
    vi.useFakeTimers()
    localStorage.setItem('cart', '1')
    server.mockImplementation(() => new Promise<Cart>(() => {}))
    const reload = vi.fn()
    vi.stubGlobal('location', { reload })
    renderPage()
    await act(async () => {
      vi.advanceTimersByTime(10_000)
    })
    // pelo título: o mesmo texto também entra na região viva (só para o leitor de tela)
    expect(
      screen.getByRole('heading', { name: 'Não foi possível carregar o seu carrinho.' }),
    ).toBeTruthy()
    expect(screen.queryByText('Seu carrinho está vazio')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(reload).toHaveBeenCalledOnce()
  })

  test('sem JavaScript: "Ative o JavaScript para ver o seu carrinho." e o esqueleto some', () => {
    localStorage.setItem('cart', '1')
    const html = renderToString(
      <FakeEcommerceProvider>
        <CartPage categories={CATEGORY_LINKS} />
      </FakeEcommerceProvider>,
    )
    // o DOMParser não executa script: o conteúdo do <noscript> vira DOM de verdade
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const noscript = doc.querySelector('noscript')
    expect(noscript?.textContent).toBe('Ative o JavaScript para ver o seu carrinho.')
    // o esqueleto (o servidor não lê o carrinho do navegador) fica escondido sem JS
    const skeleton = doc.querySelector('[data-slot="cart-skeleton"]')
    expect(skeleton?.closest('[class~="noscript:hidden"]')).toBeTruthy()
  })
})

describe('CartPage — remover e "Desfazer"', () => {
  test('remover mostra "Item removido do carrinho." com "Desfazer" por 8 s', async () => {
    renderPage(cartWith(vela(), guia()))
    await screen.findByText('2 itens')
    await removeLine('Guia de Oxalá', cartWith(vela()))
    expect(toasts.success).toHaveBeenCalledExactlyOnceWith('Item removido do carrinho.', {
      action: { label: 'Desfazer', onClick: expect.any(Function) },
      duration: 8_000,
      onExpire: expect.any(Function),
    })
    expect(lineNames()).toEqual(['Vela de sete dias'])
  })

  test('"Desfazer" devolve o item com a mesma quantidade, no mesmo lugar', async () => {
    renderPage(cartWith(vela(), guia(2), firma()))
    await screen.findByText('4 itens')
    await removeLine('Guia de Oxalá', cartWith(vela(), firma()))
    expect(lineNames()).toEqual(['Vela de sete dias', 'Firma de Exu'])

    // o plugin cria a linha devolvida no fim, com id novo
    server.mockImplementation(async () => cartWith(vela(), firma(), guia(2, 'linha-guia-nova')))
    await undoLast()
    await waitFor(() =>
      expect(lineNames()).toEqual(['Vela de sete dias', 'Guia de Oxalá', 'Firma de Exu']),
    )
    expect(server).toHaveBeenLastCalledWith('add', { product: 4, variant: undefined }, 2)
    // o "Desfazer" não diz "Item adicionado ao carrinho."
    expect(toasts.success).not.toHaveBeenCalledWith('Item adicionado ao carrinho.')
  })

  test('duas remoções desfeitas em qualquer ordem voltam cada uma ao seu lugar', async () => {
    renderPage(cartWith(vela(), guia(), firma()))
    await screen.findByText('3 itens')
    await removeLine('Vela de sete dias', cartWith(guia(), firma()))
    const undoVela = toasts.success.mock.calls.at(-1)?.[1]?.action?.onClick
    await removeLine('Firma de Exu', cartWith(guia()))

    server.mockImplementation(async () => cartWith(guia(), firma(1, 'linha-firma-nova')))
    await undoLast()
    await waitFor(() => expect(lineNames()).toEqual(['Guia de Oxalá', 'Firma de Exu']))

    server.mockImplementation(async () =>
      cartWith(guia(), firma(1, 'linha-firma-nova'), vela(1, 'linha-vela-nova')),
    )
    await act(async () => {
      undoVela?.()
    })
    await waitFor(() =>
      expect(lineNames()).toEqual(['Vela de sete dias', 'Guia de Oxalá', 'Firma de Exu']),
    )
  })

  test('item novo (que não estava na tela) entra no fim', async () => {
    renderPage(cartWith(vela(), guia()))
    await screen.findByText('2 itens')
    await removeLine('Vela de sete dias', cartWith(guia()))
    // outra linha chega antes da vela devolvida: a nova vai para o fim, a vela volta ao 1º lugar
    server.mockImplementation(async () => cartWith(guia(), firma(), vela(1, 'linha-vela-nova')))
    await undoLast()
    await waitFor(() =>
      expect(lineNames()).toEqual(['Vela de sete dias', 'Guia de Oxalá', 'Firma de Exu']),
    )
  })

  // Passado o "Desfazer", o lugar vago sai: o item adicionado de novo é uma
  // linha nova no fim do carrinho do plugin, e a tela segue essa ordem.
  test('a janela do "Desfazer" passou: o item adicionado de novo vai para o fim', async () => {
    renderPageWithAdd(cartWith(vela(), guia(), firma()), 4)
    await screen.findByText('3 itens')
    await removeLine('Guia de Oxalá', cartWith(vela(), firma()))
    act(() => toasts.success.mock.calls.at(-1)?.[1]?.onExpire?.())

    await addAgain(cartWith(vela(), firma(), guia(1, 'linha-guia-nova')))
    await waitFor(() =>
      expect(lineNames()).toEqual(['Vela de sete dias', 'Firma de Exu', 'Guia de Oxalá']),
    )
  })

  test('linha removida sem "Desfazer": o item adicionado de novo vai para o fim', async () => {
    const pemba = {
      id: 'linha-pemba',
      product: { ...product(6, 'Pemba branca'), inventory: 1 },
      quantity: 3,
    } as unknown as Item
    renderPageWithAdd(cartWith(pemba, vela()), 6)
    await screen.findByText('4 itens')
    await removeLine('Pemba branca', cartWith(vela()))

    await addAgain(cartWith(vela(), { ...pemba, id: 'linha-pemba-nova', quantity: 1 } as Item))
    await waitFor(() => expect(lineNames()).toEqual(['Vela de sete dias', 'Pemba branca']))
  })

  test('"Desfazer" recusado: o item adicionado de novo depois vai para o fim', async () => {
    renderPageWithAdd(cartWith(vela(), guia(), firma()), 4)
    await screen.findByText('3 itens')
    await removeLine('Guia de Oxalá', cartWith(vela(), firma()))
    server.mockImplementation(async () => {
      throw new Error('Produto indisponível')
    })
    await undoLast()
    await waitFor(() => expect(toasts.error).toHaveBeenCalled())

    await addAgain(cartWith(vela(), firma(), guia(1, 'linha-guia-nova')))
    await waitFor(() =>
      expect(lineNames()).toEqual(['Vela de sete dias', 'Firma de Exu', 'Guia de Oxalá']),
    )
  })

  test('linhas repetidas do mesmo item mantêm a ordem do plugin entre si', async () => {
    renderPage(cartWith(vela(1, 'vela-a'), guia(), vela(2, 'vela-b')))
    await screen.findByText('4 itens')
    expect(lineNames()).toEqual(['Vela de sete dias', 'Guia de Oxalá', 'Vela de sete dias'])
    await removeLine('Guia de Oxalá', cartWith(vela(1, 'vela-a'), vela(2, 'vela-b')))
    server.mockImplementation(async () =>
      cartWith(vela(1, 'vela-a'), vela(2, 'vela-b'), guia(1, 'linha-guia-nova')),
    )
    await undoLast()
    await waitFor(() =>
      expect(lineNames()).toEqual(['Vela de sete dias', 'Guia de Oxalá', 'Vela de sete dias']),
    )
    const quantities = screen.getAllByRole('group', { name: /^Quantidade de Vela/ })
    expect(quantities.map((group) => group.textContent?.match(/\d+/)?.[0])).toEqual(['1', '2'])
  })

  test('remover uma de duas linhas do mesmo item não troca as outras de lugar', async () => {
    renderPage(cartWith(vela(1, 'vela-a'), guia(), vela(2, 'vela-b')))
    await screen.findByText('4 itens')
    await removeLine('Vela de sete dias', cartWith(guia(), vela(2, 'vela-b')))
    expect(lineNames()).toEqual(['Guia de Oxalá', 'Vela de sete dias'])
  })

  test('produto apagado de vez (sem id): o aviso sai sem "Desfazer"', async () => {
    renderPage(cartWith(vela(), { id: 'linha-apagada', product: null, quantity: 1 } as Item))
    await screen.findByText('2 itens')
    await removeLine('Produto indisponível', cartWith(vela()))
    expect(toasts.success).toHaveBeenCalledExactlyOnceWith('Item removido do carrinho.', {})
  })

  // Só a linha à venda volta pelo "Desfazer" (decisão do dono, 12/11/2026): devolver
  // uma linha que o pagamento recusa só traria o problema de volta.
  test.each([
    ['indisponível', { ...product(6, 'Pemba branca'), inventory: 0 }, 1, 'Pemba branca'],
    ['acima do estoque', { ...product(6, 'Pemba branca'), inventory: 1 }, 3, 'Pemba branca'],
    ['que o navegador não lê', 6, 1, 'Produto indisponível'],
  ])('linha %s: o aviso sai sem "Desfazer"', async (_status, lineProduct, quantity, name) => {
    const line = { id: 'linha-fora', product: lineProduct, quantity } as unknown as Item
    renderPage(cartWith(vela(), line))
    await screen.findByText(`${quantity + 1} itens`)
    await removeLine(name, cartWith(vela()))
    expect(toasts.success).toHaveBeenCalledExactlyOnceWith('Item removido do carrinho.', {})
  })

  test('"Desfazer" de item que deixou de estar à venda: o aviso de erro de adicionar', async () => {
    renderPage(cartWith(vela(), guia()))
    await screen.findByText('2 itens')
    await removeLine('Guia de Oxalá', cartWith(vela()))
    // o servidor recusa o item fora de venda (o plugin engole o erro)
    server.mockImplementation(async () => {
      throw new Error('Produto indisponível')
    })
    await undoLast()
    await waitFor(() =>
      expect(toasts.error).toHaveBeenCalledWith(
        'Não foi possível adicionar ao carrinho. Tente de novo.',
      ),
    )
    expect(lineNames()).toEqual(['Vela de sete dias'])
  })

  test('foco perdido no "Desfazer" (o aviso sumiu): vai para o nome do item devolvido', async () => {
    renderPage(cartWith(vela(), guia(), firma()))
    await screen.findByText('3 itens')
    await removeLine('Guia de Oxalá', cartWith(vela(), firma()))
    act(() => {
      ;(document.activeElement as HTMLElement | null)?.blur()
    })
    server.mockImplementation(async () => cartWith(vela(), firma(), guia(1, 'linha-guia-nova')))
    await undoLast()
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Guia de Oxalá' })),
    )
  })

  test('"Desfazer" recusado com o foco perdido: o foco vai ao h1, nunca fica no <body>', async () => {
    renderPage(cartWith(vela(), guia(), firma()))
    await screen.findByText('3 itens')
    await removeLine('Guia de Oxalá', cartWith(vela(), firma()))
    act(() => {
      ;(document.activeElement as HTMLElement | null)?.blur()
    })
    server.mockImplementation(async () => {
      throw new Error('Produto indisponível')
    })
    await undoLast()
    await waitFor(() =>
      expect(toasts.error).toHaveBeenCalledWith(
        'Não foi possível adicionar ao carrinho. Tente de novo.',
      ),
    )
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('heading', { level: 1, name: 'Seu carrinho' }),
      ),
    )
  })

  test('foco ainda no "Desfazer" (o aviso some logo depois): vai para o nome do item devolvido', async () => {
    renderPage(cartWith(vela(), guia(), firma()))
    await screen.findByText('3 itens')
    await removeLine('Guia de Oxalá', cartWith(vela(), firma()))
    // o aviso aqui é falso: um item como o do sonner, com o foco no botão dele
    const toastItem = document.createElement('li')
    toastItem.setAttribute('data-sonner-toast', '')
    const toastButton = toastItem.appendChild(document.createElement('button'))
    document.body.append(toastItem)
    try {
      act(() => {
        toastButton.focus()
      })
      server.mockImplementation(async () => cartWith(vela(), firma(), guia(1, 'linha-guia-nova')))
      await undoLast()
      await waitFor(() =>
        expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Guia de Oxalá' })),
      )
    } finally {
      toastItem.remove()
    }
  })

  /**
   * A página com o aviso de verdade (o `Toaster` e o `toast` do sonner) e a regra
   * do navegador para o foco; a guia sai do meio e o aviso com "Desfazer" está na
   * tela. Antes do aviso o foco estava no nome da próxima linha: é o que o sonner
   * guarda quando o foco entra no aviso e devolve quando sai.
   */
  async function removeGuiaWithRealToast() {
    const real =
      await vi.importActual<typeof import('@/components/ui/sonner')>('@/components/ui/sonner')
    toasts.success.mockImplementation(real.toast.success)
    onTestFinished(() => act(() => void real.toast.dismiss()))
    browserDropsFocusStolenOnBlur()
    render(
      <FakeEcommerceProvider initial={cartWith(vela(), guia(), firma())}>
        <CartPage categories={CATEGORY_LINKS} />
        <real.Toaster />
      </FakeEcommerceProvider>,
    )
    await screen.findByText('3 itens')
    await removeLine('Guia de Oxalá', cartWith(vela(), firma()))
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Firma de Exu' }))
    return screen.findByRole('button', { name: 'Desfazer' })
  }

  /** O clique no "Desfazer" do aviso (leva o foco ao botão, como no navegador). */
  async function clickUndo(undo: HTMLElement) {
    await act(async () => {
      undo.focus()
      fireEvent.click(undo)
    })
  }

  /** Rede fraca: o servidor só responde ao "Desfazer" quando o teste chama a função devolvida. */
  function slowServer() {
    let answer = () => {}
    server.mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = () => resolve(cartWith(vela(), firma(), guia(1, 'linha-guia-nova')))
        }),
    )
    return () => act(async () => answer())
  }

  const RESTORED_ORDER = ['Vela de sete dias', 'Guia de Oxalá', 'Firma de Exu']

  test('foco no "Desfazer" do aviso de verdade, que ainda está na tela (o sonner devolve o foco a quem o tinha): vai para o nome do item devolvido', async () => {
    const undo = await removeGuiaWithRealToast()
    server.mockImplementation(async () => cartWith(vela(), firma(), guia(1, 'linha-guia-nova')))
    await clickUndo(undo)
    await waitFor(() => expect(lineNames()).toEqual(RESTORED_ORDER))
    // o item voltou com o aviso ainda na tela (saída de 200 ms do sonner)
    expect(screen.getByText('Item removido do carrinho.')).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Guia de Oxalá' }))
  })

  test('foco no "Desfazer" do aviso de verdade, que sai da tela antes de o item voltar (rede fraca): vai para o nome do item devolvido', async () => {
    const undo = await removeGuiaWithRealToast()
    const answer = slowServer()
    await clickUndo(undo)
    // o último aviso sai e o sonner desmonta a lista de avisos (com o foco dentro,
    // devolveria o foco à linha ao lado, e o item devolvido ficaria sem ele)
    await waitFor(() => expect(screen.queryByText('Item removido do carrinho.')).toBeNull())
    await answer()
    await waitFor(() => expect(lineNames()).toEqual(RESTORED_ORDER))
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Guia de Oxalá' }))
  })

  test('foco no "Desfazer" do aviso de verdade e, na espera, o cliente leva o foco a outro ponto: o "Desfazer" não tira o foco de lá', async () => {
    const undo = await removeGuiaWithRealToast()
    const answer = slowServer()
    await clickUndo(undo)
    const elsewhere = removeButton('Vela de sete dias')
    act(() => {
      elsewhere.focus()
    })
    await answer()
    await waitFor(() => expect(lineNames()).toEqual(RESTORED_ORDER))
    expect(document.activeElement).toBe(elsewhere)
  })

  test('foco em outro ponto da página: o "Desfazer" não tira o foco de lá', async () => {
    renderPage(cartWith(vela(), guia(), firma()))
    await screen.findByText('3 itens')
    await removeLine('Guia de Oxalá', cartWith(vela(), firma()))
    const elsewhere = removeButton('Vela de sete dias')
    act(() => {
      elsewhere.focus()
    })
    server.mockImplementation(async () => cartWith(vela(), firma(), guia(1, 'linha-guia-nova')))
    await undoLast()
    await waitFor(() =>
      expect(lineNames()).toEqual(['Vela de sete dias', 'Guia de Oxalá', 'Firma de Exu']),
    )
    expect(document.activeElement).toBe(elsewhere)
  })
})

describe('CartPage — foco depois de remover', () => {
  test('vai para o nome da próxima linha', async () => {
    renderPage(cartWith(vela(), guia(), firma()))
    await screen.findByText('3 itens')
    await removeLine('Guia de Oxalá', cartWith(vela(), firma()))
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Firma de Exu' })),
    )
  })

  test('sem próxima, vai para o nome da anterior', async () => {
    renderPage(cartWith(vela(), guia(), firma()))
    await screen.findByText('3 itens')
    await removeLine('Firma de Exu', cartWith(vela(), guia()))
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Guia de Oxalá' })),
    )
  })

  test('sem linhas, vai para o h1', async () => {
    renderPage(cartWith(vela()))
    await screen.findByText('1 item')
    await removeLine('Vela de sete dias', cartWith())
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('heading', { level: 1, name: 'Seu carrinho' }),
      ),
    )
    expect(screen.getByText('Seu carrinho está vazio')).toBeTruthy()
  })

  test('na espera da remoção o cliente foi a outro campo: o foco fica lá', async () => {
    renderPage(cartWith(vela(), guia(), firma()))
    await screen.findByText('3 itens')
    let answer = () => {}
    server.mockImplementation(
      (action) =>
        new Promise((resolve, reject) => {
          if (action !== 'remove') return reject(new Error(`pedido inesperado: ${action}`))
          answer = () => resolve(cartWith(vela(), firma()))
        }),
    )
    await waitFor(() =>
      expect(removeButton('Guia de Oxalá').hasAttribute('aria-disabled')).toBe(false),
    )
    fireEvent.click(removeButton('Guia de Oxalá'))
    const elsewhere = screen.getByRole('link', { name: 'Continuar comprando' })
    act(() => elsewhere.focus())
    await waitFor(() => expect(server).toHaveBeenCalledWith('remove', expect.anything()))
    await act(async () => answer())
    await waitFor(() => expect(lineNames()).toEqual(['Vela de sete dias', 'Firma de Exu']))
    expect(document.activeElement).toBe(elsewhere)
  })

  test('o foco não se move sozinho ao abrir a página', async () => {
    renderPage(cartWith(vela(), guia()))
    await screen.findByText('2 itens')
    expect(document.activeElement).toBe(document.body)
  })
})

describe('CartPage — resumo do pedido e barra do celular', () => {
  const summary = () => screen.queryByRole('complementary', { name: 'Resumo do pedido' })
  const bar = () => document.querySelector('[data-slot="cart-mobile-bar"]')

  test('o resumo fica na 2ª coluna da grade, com o subtotal das linhas', async () => {
    renderPage(cartWith(vela(2), guia(1)))
    const list = await screen.findByRole('list', { name: 'Itens do carrinho' })
    const aside = summary()!
    expect(aside.parentElement).toBe(list.parentElement)
    expect(list.nextElementSibling).toBe(aside)
    // 2 × R$ 24,90 + R$ 24,90
    expect(within(aside).getByText('Subtotal').parentElement?.textContent).toBe(
      'SubtotalR$\u00a074,70',
    )
    expect(within(aside).getByRole('link', { name: 'Finalizar compra' })).toBeTruthy()
  })

  test('linha indisponível: "Finalizar compra" travado com o motivo, no resumo e na barra', async () => {
    const esgotada = {
      id: 'linha-esgotada',
      product: { ...product(6, 'Pemba branca'), inventory: 0 },
      quantity: 1,
    } as unknown as Item
    renderPage(cartWith(vela(), esgotada))
    await screen.findByText('2 itens')
    expect(screen.queryByRole('link', { name: 'Finalizar compra' })).toBeNull()
    const locked = screen.getAllByRole('button', { name: 'Finalizar compra' })
    expect(locked).toHaveLength(2)
    for (const button of locked) expect(button.getAttribute('aria-disabled')).toBe('true')
    expect(
      screen.getByText('Remova os itens indisponíveis ou ajuste a quantidade para continuar.'),
    ).toBeTruthy()
  })

  test('ação em andamento: "Finalizar compra" fica aria-disabled no resumo e na barra, até ela terminar', async () => {
    renderPage(cartWith(vela()))
    await screen.findByText('1 item')
    let answer = () => {}
    server.mockImplementation(
      () => new Promise<Cart>((resolve) => (answer = () => resolve(cartWith(vela(2))))),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Aumentar quantidade' }))
    try {
      await waitFor(() => {
        const links = screen.getAllByRole('link', { name: 'Finalizar compra' })
        expect(links).toHaveLength(2)
        for (const link of links) expect(link.getAttribute('aria-disabled')).toBe('true')
      })
    } finally {
      // a fila de ações é uma só no módulo: a resposta sai sempre, para não travar os testes seguintes
      await waitFor(() => expect(server).toHaveBeenCalledWith('increment', 'linha-vela'))
      await act(async () => answer())
    }
    await screen.findByText('2 itens')
    await waitFor(() => {
      for (const link of screen.getAllByRole('link', { name: 'Finalizar compra' }))
        expect(link.hasAttribute('aria-disabled')).toBe(false)
    })
  })

  test('carrinho vazio: sem resumo e sem barra', async () => {
    renderPage(cartWith(vela()))
    await screen.findByText('1 item')
    expect(bar()).toBeTruthy()
    await removeLine('Vela de sete dias', cartWith())
    await screen.findByText('Seu carrinho está vazio')
    expect(summary()).toBeNull()
    expect(bar()).toBeNull()
  })

  test('carregando: o esqueleto reserva o bloco do resumo na 2ª coluna, sem barra', async () => {
    localStorage.setItem('cart', '1')
    server.mockImplementation(() => new Promise<Cart>(() => {}))
    const loading = renderPage()
    await screen.findByRole('status')
    const grid = document.querySelector('[data-slot="cart-skeleton"] ul')?.parentElement
    const skeletonSummary = grid?.children[1]
    expect(grid?.children).toHaveLength(2)
    expect(skeletonSummary?.getAttribute('aria-hidden')).toBe('true')
    const skeletonBox = skeletonSummary?.className
    expect(bar()).toBeNull()
    loading.unmount()

    renderPage(cartWith(vela()))
    await screen.findByRole('list', { name: 'Itens do carrinho' })
    // A mesma caixa; só o excesso muda: o resumo rola por dentro, o esqueleto (decorativo) corta.
    const without = (box: string | undefined, overflow: string) =>
      box?.split(' ').filter((name) => name !== overflow)
    expect(without(skeletonBox, 'lg:overflow-hidden')).toEqual(
      without(summary()?.className, 'lg:overflow-y-auto'),
    )
  })

  test('carregando: o esqueleto do resumo tem as caixas do resumo, do "Calcular entrega" ao "Continuar comprando"', async () => {
    /** As classes que decidem a altura de um bloco de botão (o `Button` real traz as dele). */
    const buttonBox = (block: Element) =>
      block.className
        .split(' ')
        .filter((name) => /^(mt-|min-h-|max-lg:hidden$)/.test(name))
        .sort()
    /** Tamanho e entrelinha da letra: com `h-[1lh]`, a altura de uma linha de texto. */
    const letter = (box: Element) =>
      box.className
        .split(' ')
        .filter((name) => /^(text-(xs|sm|base|lg|xl|2xl)|leading-.+)$/.test(name))
        .sort()
    const isOneTextLine = (box: Element) => box.className.split(' ').includes('h-[1lh]')

    localStorage.setItem('cart', '1')
    server.mockImplementation(() => new Promise<Cart>(() => {}))
    const loading = renderPage()
    await screen.findByRole('status')
    const fake = document.querySelector('[data-slot="cart-skeleton"] ul')!.nextElementSibling!
    loading.unmount()

    // R$ 74,70: o resumo destravado, com Pix e parcelas
    renderPage(cartWith(vela(2), guia(1)))
    await screen.findByRole('list', { name: 'Itens do carrinho' })
    const real = summary()!
    expect(within(real as HTMLElement).getByText(/^ou \d+x de /)).toBeTruthy()

    // os mesmos 6 blocos: título, "Calcular entrega", valores, "Finalizar compra",
    // "Continuar comprando", confiança
    expect(fake.children).toHaveLength(6)
    expect(real.children).toHaveLength(6)
    const [title, calculator, values, checkout, keepShopping, trust] = [
      ...real.children,
    ] as Element[]
    const [fakeTitle, fakeCalculator, fakeValues, fakeCheckout, fakeKeepShopping, fakeTrust] = [
      ...fake.children,
    ] as Element[]

    // "Calcular entrega": a mesma margem; o rótulo numa linha da letra dele; o campo e o botão de 44 px
    expect(fakeCalculator!.className).toBe(calculator!.className)
    const label = calculator!.querySelector('label')!
    const fakeLabel = fakeCalculator!.querySelector('[data-slot="skeleton-label"]')!
    expect(isOneTextLine(fakeLabel)).toBe(true)
    expect(letter(fakeLabel)).toEqual(['leading-compacta', 'text-sm'])
    expect(label.className).toContain('text-sm')
    expect(label.className).toContain('leading-compacta')
    const fields = fakeCalculator!.querySelectorAll('.esqueleto.rounded-controle')
    expect(fields).toHaveLength(2)
    for (const box of fields) {
      expect(box.className.split(' ')).toContain('min-h-11')
    }
    expect(calculator!.querySelector('input')!.className).toContain('min-h-11')

    // título, valores e confiança: a mesma caixa (margem, respiro, letra), com uma linha de texto
    expect(fakeTitle!.className).toBe(title!.className)
    expect(fakeValues!.className).toBe(values!.className)
    expect(fakeTrust!.className).toBe(trust!.className)
    expect(isOneTextLine(fakeTitle!.firstElementChild!)).toBe(true)
    expect(isOneTextLine(fakeTrust!.firstElementChild!)).toBe(true)

    // Subtotal, entrega, Total, Pix e parcelas
    const rows = [...values!.children]
    const fakeRows = [...fakeValues!.children]
    expect(rows).toHaveLength(5)
    expect(fakeRows).toHaveLength(5)
    const [fakeTotal, total] = [fakeRows[2]!, rows[2]!]
    expect(total.textContent).toMatch(/^Total/)
    expect(fakeTotal.className).toBe(total.className)
    expect([...fakeTotal.children].map(letter)).toEqual([...total.children].map(letter))
    expect([...fakeTotal.children].every(isOneTextLine)).toBe(true)
    for (const index of [0, 1, 3]) {
      expect(isOneTextLine(fakeRows[index]!)).toBe(true)
      expect(letter(fakeRows[index]!)).toEqual(letter(rows[index]!))
    }
    // as parcelas: 2 linhas reservadas (com o total ao lado, D-0054, o texto quebra), 2 no esqueleto
    expect(rows[4]!.className.split(' ')).toContain('min-h-[2lh]')
    expect([...fakeRows[4]!.children].map(isOneTextLine)).toEqual([true, true])
    expect([...fakeRows[4]!.children].map(letter)).toEqual([letter(rows[4]!), letter(rows[4]!)])

    // os botões: a mesma margem e a mesma altura mínima; o dourado só a partir de `lg`
    expect(buttonBox(checkout!)).toEqual(['max-lg:hidden', 'min-h-12', 'mt-4'])
    expect(buttonBox(fakeCheckout!)).toEqual(buttonBox(checkout!))
    expect(buttonBox(keepShopping!)).toEqual(['min-h-11', 'mt-2'])
    expect(buttonBox(fakeKeepShopping!)).toEqual(buttonBox(keepShopping!))
  })
})

/**
 * Tarefa 14D (spec "A página `/carrinho`" 4): "A nova quantidade e o novo
 * subtotal são anunciados (`aria-live` educado)". Uma região na página; só
 * quando o subtotal muda com o carrinho pronto.
 */
describe('CartPage — o novo subtotal é anunciado', () => {
  const announcers = () => document.querySelectorAll('[data-slot="cart-subtotal-announcer"]')
  const announced = () => announcers()[0]?.textContent

  test('"+" muda a quantidade: "Subtotal: R$ 49,80", numa região educada só', async () => {
    renderPage(cartWith(vela(1)))
    await screen.findByText('1 item')
    expect(announcers()).toHaveLength(1)
    expect(announcers()[0]!.getAttribute('aria-live')).toBe('polite')
    // ao abrir a página: nada
    expect(announced()).toBe('')
    server.mockImplementation(async (action) => {
      if (action === 'increment') return cartWith(vela(2))
      throw new Error(`pedido inesperado: ${action}`)
    })
    fireEvent.click(screen.getByRole('button', { name: 'Aumentar quantidade' }))
    await waitFor(() => expect(announced()).toBe(`Subtotal: ${formatBRL(4980)}`))
    expect(announcers()).toHaveLength(1)
  })

  test('remover e "Desfazer" anunciam o subtotal de cada vez', async () => {
    renderPage(cartWith(vela(), guia()))
    await screen.findByText('2 itens')
    await removeLine('Guia de Oxalá', cartWith(vela()))
    await waitFor(() => expect(announced()).toBe(`Subtotal: ${formatBRL(2490)}`))
    server.mockImplementation(async () => cartWith(vela(), guia(1, 'linha-guia-nova')))
    await undoLast()
    await waitFor(() => expect(announced()).toBe(`Subtotal: ${formatBRL(4980)}`))
  })

  test('remover uma linha fora do subtotal (indisponível): nada anunciado', async () => {
    const esgotada = {
      id: 'linha-esgotada',
      product: { ...product(6, 'Pemba branca'), inventory: 0 },
      quantity: 1,
    } as unknown as Item
    renderPage(cartWith(vela(), esgotada))
    await screen.findByText('2 itens')
    await removeLine('Pemba branca', cartWith(vela()))
    await screen.findByText('1 item')
    expect(announced()).toBe('')
  })

  test('a última linha sai: sem subtotal anunciado (o carrinho vazio fala)', async () => {
    renderPage(cartWith(vela()))
    await screen.findByText('1 item')
    await removeLine('Vela de sete dias', cartWith())
    await screen.findByText('Seu carrinho está vazio')
    expect(announcers()).toHaveLength(0)
    expect(screen.queryByText(/^Subtotal:/)).toBeNull()
  })

  test('carregando, nada; o carrinho salvo chega: ainda nada (não é mudança do cliente)', async () => {
    localStorage.setItem('cart', '1')
    let answer: (cart: Cart) => void = () => undefined
    server.mockImplementation(() => new Promise<Cart>((resolve) => (answer = resolve)))
    renderPage()
    await screen.findByRole('status')
    expect(announcers()).toHaveLength(0)
    await act(async () => answer(cartWith(vela(2))))
    await screen.findByText('2 itens')
    expect(announced()).toBe('')
  })
})

/**
 * O GRAVE da revisão da rodada 11D: o carrinho de convidado já comprado (a Confirmação não
 * chegou a ver o `pago`) seguia no `/carrinho` com os mesmos itens. Com `purchasedAt` no
 * carrinho lido, ele sai do navegador (as chaves do plugin) e a página recarrega
 * (`location.replace`: o provider do plugin começa sem carrinho) com o aviso, uma vez.
 */
describe('CartPage — o carrinho de convidado já comprado sai do navegador', () => {
  const bought = (...items: Item[]): Cart => ({
    ...cartWith(...items),
    purchasedAt: '2026-11-20T10:00:00.000Z',
  })
  let replace: ReturnType<typeof vi.fn<(url: string) => void>>
  const saveGuestCart = () => {
    localStorage.setItem('cart', '1')
    localStorage.setItem('cart_secret', 'segredo-do-convidado')
  }
  const savedKeys = () => [localStorage.getItem('cart'), localStorage.getItem('cart_secret')]
  const lines = () => screen.queryByRole('list', { name: 'Itens do carrinho' })
  const skeleton = () => document.querySelector('[data-slot="cart-skeleton"]')

  beforeEach(() => {
    replace = vi.fn<(url: string) => void>()
    vi.stubGlobal('location', { replace, pathname: '/carrinho', search: '' })
    saveGuestCart()
  })

  // A página "saiu": a guarda da saída (uma vez) de um teste não sobra para o próximo.
  afterEach(() => void window.dispatchEvent(new Event('pagehide')))

  test('comprado → o esqueleto no lugar das linhas, as chaves saem e o /carrinho recarrega; depois da recarga, o carrinho vazio com o aviso, uma vez só', async () => {
    const loaded = renderPage(bought(vela(2)))
    expect(savedKeys()).toEqual([null, null])
    expect(replace).toHaveBeenCalledExactlyOnceWith('/carrinho')
    expect(skeleton()).not.toBeNull()
    expect(lines()).toBeNull()
    expect(screen.queryByText('2 itens')).toBeNull()
    expect(toasts.error).not.toHaveBeenCalled()

    // A recarga: a página abre de novo, agora sem carrinho no navegador.
    loaded.unmount()
    const reloaded = renderPage()
    await screen.findByText('Seu carrinho está vazio')
    expect(toasts.error).toHaveBeenCalledExactlyOnceWith('Este carrinho já foi comprado.')
    expect(PURCHASED_CART).toBe('Este carrinho já foi comprado.')

    // Outra carga (F5): o aviso não volta.
    reloaded.unmount()
    renderPage()
    await screen.findByText('Seu carrinho está vazio')
    expect(toasts.error).toHaveBeenCalledTimes(1)
  })

  test('o carrinho lido de novo chega comprado (a aba voltou à vista) → sai do mesmo jeito', async () => {
    renderPage(cartWith(vela()))
    await screen.findByText('1 item')
    expect(replace).not.toHaveBeenCalled()
    server.mockImplementation(async (action) => {
      if (action === 'refresh') return bought(vela())
      throw new Error(`pedido inesperado: ${action}`)
    })
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')))
    await waitFor(() => expect(replace).toHaveBeenCalledExactlyOnceWith('/carrinho'))
    expect(savedKeys()).toEqual([null, null])
    expect(lines()).toBeNull()
  })

  test('carrinho não comprado nunca sai: as linhas e as chaves ficam, sem aviso', async () => {
    renderPage({ ...cartWith(vela(2)), purchasedAt: null })
    await screen.findByText('2 itens')
    expect(lines()).not.toBeNull()
    expect(savedKeys()).toEqual(['1', 'segredo-do-convidado'])
    expect(replace).not.toHaveBeenCalled()
    window.dispatchEvent(new Event('pagehide'))
    expect(savedKeys()).toEqual(['1', 'segredo-do-convidado'])
    expect(toasts.error).not.toHaveBeenCalled()
  })

  // P-1149: o carrinho da conta comprado sai como o de convidado. Na carga nova o plugin abre o
  // carrinho aberto mais novo da conta ou nenhum: o cart da conta lista só os abertos (D-0049).
  test('carrinho da conta comprado (sem o segredo do convidado) → sai como o de convidado: o esqueleto, a chave sai e o /carrinho recarrega', async () => {
    localStorage.removeItem('cart_secret')
    renderPage(bought(vela(2)))
    expect(savedKeys()).toEqual([null, null])
    expect(replace).toHaveBeenCalledExactlyOnceWith('/carrinho')
    expect(skeleton()).not.toBeNull()
    expect(lines()).toBeNull()
  })

  /**
   * Ruling 97: o "Finalizar compra" do carrinho comprado levava à Entrega, que devolvia ao
   * `/carrinho`, a cada clique e sem nenhuma mensagem. Onde o vigia não tira o carrinho
   * comprado (sem o vigia acima, como nas páginas com formulário), ele fica travado, com o
   * aviso no lugar do motivo da trava.
   */
  test('comprado e ainda na tela (o vigia não age): "Finalizar compra" travado com o aviso, no resumo e na barra', async () => {
    render(
      <FakeEcommerceProvider initial={bought(vela(2))}>
        <CartPage categories={CATEGORY_LINKS} />
      </FakeEcommerceProvider>,
    )
    await screen.findByText('2 itens')
    expect(lines()).not.toBeNull()
    expect(replace).not.toHaveBeenCalled()

    expect(screen.queryAllByRole('link', { name: 'Finalizar compra' })).toEqual([])
    const reason = screen.getByText(PURCHASED_CART)
    const locked = screen.getAllByRole('button', { name: 'Finalizar compra' })
    expect(locked).toHaveLength(2)
    for (const button of locked) {
      expect(button.getAttribute('aria-disabled')).toBe('true')
      expect(button.getAttribute('aria-describedby')).toBe(reason.id)
    }
  })

  test('carrinho da conta sem compra: "Finalizar compra" livre, sem o aviso', async () => {
    localStorage.removeItem('cart_secret')
    renderPage({ ...cartWith(vela(2)), purchasedAt: null })
    await screen.findByText('2 itens')
    expect(screen.getAllByRole('link', { name: 'Finalizar compra' })).toHaveLength(2)
    expect(screen.queryByText(PURCHASED_CART)).toBeNull()
  })
})

// P-1118: um item saiu de venda ou do estoque depois que a página leu o carrinho. A cotação do
// CEP guardado volta 400 `itens`: a página relê o carrinho (e o estoque) e cota de novo, sozinha,
// com as linhas de agora; antes, "indisponível" e um "Tentar de novo" que repetia o erro.
describe('CartPage — o frete recusa os itens', () => {
  test('relê o carrinho e recota com as linhas de agora, sem mostrar o erro', async () => {
    localStorage.setItem('frete', JSON.stringify({ cep: '01310100' }))
    const quotes: unknown[] = []
    vi.stubGlobal('fetch', async (url: RequestInfo | URL, init?: RequestInit) => {
      if (String(url).startsWith('/carrinho/estoque')) {
        return Response.json({ produtos: { '3': 1 }, variacoes: {} })
      }
      if (String(url) === '/carrinho/frete') {
        const { itens } = JSON.parse(String(init?.body)) as { itens: unknown[] }
        quotes.push(itens)
        return quotes.length === 1
          ? Response.json({ erro: 'itens' }, { status: 400 })
          : Response.json({
              local: null,
              diasParaPostar: 1,
              opcoes: [
                {
                  servico: 'pac',
                  transportadora: 'Correios',
                  nome: 'PAC',
                  precoCentavos: 2490,
                  prazoMin: 5,
                  prazoMax: 7,
                  chegaAte: '2026-12-24',
                },
              ],
            })
      }
      throw new Error(`pedido inesperado: ${String(url)}`)
    })
    // o carrinho lido de novo já não tem a guia (saiu de venda)
    server.mockImplementation(async (action) => {
      if (action === 'refresh') return cartWith(vela(1))
      throw new Error(`pedido inesperado: ${action}`)
    })
    renderPage(cartWith(vela(1), guia(1)))

    await waitFor(() => expect(quotes).toHaveLength(2), { timeout: 3000 })
    expect(server).toHaveBeenCalledWith('refresh')
    expect(quotes[1]).toEqual([{ produto: 3, quantidade: 1 }])
    await waitFor(() => expect(lineNames()).toEqual(['Vela de sete dias']))
    expect(screen.queryByRole('button', { name: 'Tentar de novo' })).toBeNull()
  })
})
