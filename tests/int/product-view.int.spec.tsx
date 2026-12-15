import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ComponentProps, ReactElement, ReactNode } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { addButtonOf } from '@/components/Cart/itemAdded'
import { ProductView } from '@/components/product/ProductView.client'
import type { PageVariant, VariantGroup } from '@/lib/product/types'
import type { Cart } from '@/payload-types'

import { FakeEcommerceProvider, cartWith, server, type CartItem } from '../helpers/fakeEcommerce'
import { memoryStorage } from '../helpers/memoryStorage'

/**
 * Etapa 8, tarefa 9: a área de compra da página do produto (linha da
 * categoria, `h1`, selo, preço com Pix e parcelas, unidade e peso, seletor de
 * variação, aviso de segurança, botão de compra e a linha de confiança) e o
 * `AddToCart` da loja; a ficha com o SKU da variação escolhida (tarefa 11).
 */

/**
 * O Next sincroniza `useSearchParams` depois de `window.history.pushState`;
 * aqui o mock lê o endereço do jsdom, e o teste re-renderiza no lugar do Next.
 * `useRouter` fica só para provar que nenhuma navegação pelo servidor acontece.
 */
const nav = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }))
vi.mock('next/navigation', () => ({
  useRouter: () => nav,
  useSearchParams: () => new URLSearchParams(window.location.search),
}))

// O carrinho é o do provider falso do plugin (`tests/helpers/fakeEcommerce.tsx`);
// as ações e o estado do carrinho são os de verdade (`useCartActions`, `useCartState`).
vi.mock('@payloadcms/plugin-ecommerce/client/react', async () => ({
  useCart: (await import('../helpers/fakeEcommerce')).useFakeCart,
}))
vi.mock('@/providers/Auth', () => ({ useAuth: () => ({ user: null }) }))

const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock('@/components/ui/sonner', () => ({
  toast: { success: toasts.success, error: toasts.error },
}))

type ViewData = ComponentProps<typeof ProductView>['data']

const COR: VariantGroup = {
  typeId: 1,
  label: 'Cor',
  options: [
    { id: 10, label: 'Verde', slug: 'verde' },
    { id: 11, label: 'Azul', slug: 'azul' },
  ],
}

const variant = (id: number, overrides: Partial<PageVariant> = {}): PageVariant => ({
  id,
  optionIds: [10],
  cents: 2490,
  inventory: 3,
  sku: null,
  weightGrams: null,
  dimensionsCm: null,
  ...overrides,
})

const verde = variant(7, { optionIds: [10], cents: 2490, sku: 'VEL-VERDE' })
const azul = variant(8, { optionIds: [11], cents: 3190, sku: 'VEL-AZUL' })

const product = (overrides: Partial<ViewData> = {}): ViewData => ({
  id: 1,
  slug: 'vela-7-dias',
  title: 'Vela de 7 dias',
  isDraft: false,
  cents: 2490,
  hasVariants: true,
  inventory: 0,
  sku: null,
  groups: [COR],
  variants: [verde, azul],
  gallery: [],
  category: { title: 'Velas', slug: 'velas', icon: 'candle' },
  materials: [],
  weightGrams: null,
  dimensionsCm: null,
  origin: null,
  safetyNotice: null,
  ...overrides,
})

/** Tamanho Pequena × Grande, cada uma com peso e medidas; o produto com os seus (que não valem). */
const bySize = () => {
  const pequena = variant(20, {
    optionIds: [30],
    weightGrams: 40,
    dimensionsCm: { height: 3, width: 10, length: 15 },
  })
  const grande = variant(21, {
    optionIds: [31],
    cents: 3490,
    weightGrams: 120,
    dimensionsCm: { height: 6, width: 12, length: 18 },
  })
  const tamanho: VariantGroup = {
    typeId: 2,
    label: 'Tamanho',
    options: [
      { id: 30, label: 'Pequena', slug: 'pequena' },
      { id: 31, label: 'Grande', slug: 'grande' },
    ],
  }
  const data = product({
    groups: [tamanho],
    variants: [pequena, grande],
    weightGrams: 700,
    dimensionsCm: { height: 8, width: 8, length: 14 },
  })
  return { data, pequena, grande }
}

/** Sem variação, com estoque. */
const simple = (overrides: Partial<ViewData> = {}) =>
  product({ hasVariants: false, groups: [], variants: [], cents: 4500, inventory: 2, ...overrides })

const badge = () => document.querySelector<HTMLElement>('[data-slot="badge"]')!
const buyButton = () => screen.getByRole('button', { name: /Adicionar ao carrinho|Esgotado/ })

/** Promessa que o teste resolve quando quer: o pedido de adicionar "na rede". */
function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

type Added = { product: number; variant?: number }

/** O carrinho no servidor falso: começa com o do `renderView`. */
let saved: Cart | undefined
let lines = 0

/** Servidor que aceita o pedido de adicionar: o item entra como linha nova. */
async function acceptAdd(action: string, ...args: unknown[]): Promise<Cart> {
  if (action !== 'add' && action !== 'create') throw new Error(`pedido inesperado: ${action}`)
  const [item, quantity] = args as [Added, number]
  const line = { id: `linha-${++lines}`, product: item.product, variant: item.variant, quantity }
  saved = cartWith(...(saved?.items ?? []), line as CartItem)
  return saved
}

/** Os itens que foram pedidos ao carrinho (criar ou adicionar), na ordem. */
const added = () =>
  server.mock.calls.flatMap(([action, item]) =>
    action === 'add' || action === 'create' ? [item] : [],
  )

/** Linha do carrinho como o plugin guarda (ids ou relações populadas). */
const inCart = (product: unknown, variant: unknown, quantity: number) =>
  ({ id: `salva-${++lines}`, product, variant, quantity }) as CartItem

function Shop({ cart, children }: { cart?: Cart; children: ReactNode }) {
  return <FakeEcommerceProvider initial={cart}>{children}</FakeEcommerceProvider>
}

/** A página com o carrinho do plugin (sem `cart`: nenhum carrinho salvo). */
function renderView(ui: ReactElement, cart?: Cart) {
  saved = cart
  return render(ui, { wrapper: ({ children }) => <Shop cart={cart}>{children}</Shop> })
}

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage())
  // o estoque buscado depois de uma falha: sem rede no teste
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(null, { status: 503 })),
  )
  server.mockImplementation(acceptAdd)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
  server.mockReset()
  window.history.replaceState(null, '', '/')
})

describe('layout', () => {
  /**
   * Coluna implícita da grade = `auto`: sem `min-w-0` o invólucro toma a
   * largura mínima das miniaturas (4 × 72 px + vãos > 288 px) e a página rola
   * de lado em 320 px. O jsdom não mede layout; a medida real é e2e.
   */
  test('os invólucros da galeria e da compra podem encolher (min-w-0) para a lista de miniaturas rolar', () => {
    renderView(<ProductView data={product()} initialVariantId={7} />)
    const galleryWrapper = screen.getByRole('region', { name: 'Fotos do produto' }).parentElement!
    const buy = screen.getByRole('region', { name: 'Informações de compra' })
    expect(galleryWrapper.classList.contains('min-w-0')).toBe(true)
    expect(buy.classList.contains('min-w-0')).toBe(true)
  })
})

describe('cabeçalho da compra', () => {
  test('linha da categoria (só o nome) acima do h1 com o nome', () => {
    renderView(<ProductView data={product()} initialVariantId={7} />)
    const heading = screen.getByRole('heading', { level: 1, name: 'Vela de 7 dias' })
    const line = screen.getByText('Velas')
    expect(line.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  test('sem foto: a galeria mostra o desenho da categoria; sem categoria, a caixa neutra', () => {
    const { unmount } = renderView(<ProductView data={product()} initialVariantId={7} />)
    const main = () => screen.getAllByRole('img', { name: 'Vela de 7 dias' })[0]!
    expect(main().querySelector('svg')?.classList.contains('lucide-candle')).toBe(true)
    unmount()
    renderView(<ProductView data={product({ category: null })} initialVariantId={7} />)
    expect(main().querySelector('svg')?.classList.contains('lucide-package')).toBe(true)
  })

  test('sem categoria: sem a linha', () => {
    renderView(<ProductView data={product({ category: null })} initialVariantId={7} />)
    expect(screen.queryByText('Velas')).toBeNull()
  })

  test('comprável: selo "Disponível" no tom de sucesso', () => {
    renderView(<ProductView data={product()} initialVariantId={7} />)
    expect(badge().textContent).toBe('Disponível')
    expect(badge().className).toContain('bg-feedback-sucesso-fundo')
  })

  test('variação sem estoque: selo "Esgotado" no tom de erro', () => {
    const data = product({ variants: [variant(7, { inventory: 0 }), azul] })
    renderView(<ProductView data={data} initialVariantId={7} />)
    expect(badge().textContent).toBe('Esgotado')
    expect(badge().className).toContain('bg-feedback-erro-fundo')
  })
})

describe('preço', () => {
  test('preço da variação, linha do Pix e parcelas', () => {
    renderView(<ProductView data={product()} initialVariantId={8} />)
    expect(screen.getByText('R$ 31,90')).toBeTruthy()
    expect(screen.getByText('R$ 30,31 no Pix (5% de desconto)')).toBeTruthy()
    expect(
      screen.getByText(/^ou 3x de R\$\s10,63 sem juros no cartão \(total R\$\s31,90\)$/),
    ).toBeTruthy()
  })

  test('"unidade · 700 g" só com o peso preenchido', () => {
    renderView(<ProductView data={simple({ weightGrams: 700 })} initialVariantId={null} />)
    // número e unidade nunca se separam na quebra de linha
    expect(screen.getByText(/^unidade/).textContent).toBe('unidade · 700\u00a0g')
    cleanup()
    renderView(<ProductView data={simple()} initialVariantId={null} />)
    expect(screen.queryByText(/unidade/)).toBeNull()
  })

  test('esgotado: o preço segue visível, em texto-secundario', () => {
    const data = product({ variants: [variant(7, { inventory: 0 }), azul] })
    renderView(<ProductView data={data} initialVariantId={7} />)
    expect(screen.getByText('R$ 24,90').className).toContain('text-texto-secundario')
  })

  test('variação sem preço (aberta por ?variacao): sem preço, Pix ou parcelas; "Esgotado" e compra travada', () => {
    const data = product({ variants: [variant(7, { cents: null, inventory: 5 }), azul] })
    window.history.replaceState(null, '', '/produto/vela-7-dias?variacao=verde')
    renderView(<ProductView data={data} initialVariantId={8} />)
    // nem o "a partir de" do produto nem o preço de outra variação
    expect(screen.queryAllByText(/R\$/)).toHaveLength(0)
    expect(screen.queryByText(/Pix/)).toBeNull()
    expect(screen.queryByText(/sem juros/)).toBeNull()
    expect(badge().textContent).toBe('Esgotado')
    const button = screen.getByRole('button', { name: 'Esgotado' })
    expect(button.getAttribute('aria-disabled')).toBe('true')
    expect(addButtonOf(button)).toBeNull()
    fireEvent.click(button)
    expect(added()).toEqual([])
  })

  test('comprável: o preço em texto-primario', () => {
    renderView(<ProductView data={product()} initialVariantId={7} />)
    expect(screen.getByText('R$ 24,90').className).toContain('text-texto-primario')
    // o mini-carrinho aberto não fecha no clique do "Adicionar" (não pisca)
    const add = screen.getByRole('button', { name: 'Adicionar ao carrinho' })
    expect(addButtonOf(add)).toBe(add)
  })
})

describe('aviso de segurança', () => {
  test('só aparece com o texto do painel', () => {
    renderView(<ProductView data={product()} initialVariantId={7} />)
    expect(screen.queryByRole('note', { name: 'Aviso de segurança' })).toBeNull()
    cleanup()
    renderView(
      <ProductView
        data={product({ safetyNotice: 'Nunca deixe a vela acesa sem supervisão.' })}
        initialVariantId={7}
      />,
    )
    const note = screen.getByRole('note', { name: 'Aviso de segurança' })
    expect(note.textContent).toContain('Nunca deixe a vela acesa sem supervisão.')
  })
})

const SUCCESS = 'Item adicionado ao carrinho.'
const FAILURE = 'Não foi possível adicionar ao carrinho. Tente de novo.'

/** Clica em "Adicionar ao carrinho" e espera o carrinho responder (um toast). */
async function addToCart() {
  fireEvent.click(screen.getByRole('button', { name: 'Adicionar ao carrinho' }))
  await waitFor(() =>
    expect(toasts.success.mock.calls.length + toasts.error.mock.calls.length).toBe(1),
  )
}

/**
 * Etapa 9, tarefa 11: o botão passa pelas ações do carrinho (`useCartActions`),
 * que conferem pelo próprio carrinho se o item entrou (o plugin engole os erros).
 */
describe('botão de compra', () => {
  test('"Compra segura · Mercado Pago" logo abaixo do botão', () => {
    renderView(<ProductView data={product()} initialVariantId={7} />)
    const trust = screen.getByText('Compra segura · Mercado Pago')
    expect(
      buyButton().compareDocumentPosition(trust) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  })

  test('comprável: "Adicionar ao carrinho" manda produto e variação e avisa no toast uma vez', async () => {
    renderView(<ProductView data={product()} initialVariantId={8} />)
    await addToCart()
    expect(added()).toEqual([{ product: 1, variant: 8 }])
    expect(toasts.success).toHaveBeenCalledExactlyOnceWith(SUCCESS)
    expect(toasts.error).not.toHaveBeenCalled()
  })

  test('sem variação: manda só o produto', async () => {
    renderView(<ProductView data={simple()} initialVariantId={null} />)
    await addToCart()
    expect(added()).toEqual([{ product: 1 }])
  })

  test('clique duplo enquanto o carrinho não responde: um pedido só, e o botão volta ao fim', async () => {
    const request = deferred()
    server.mockImplementation(async (action, ...args) => {
      await request.promise
      return acceptAdd(action, ...args)
    })
    renderView(<ProductView data={product()} initialVariantId={7} />)
    const button = screen.getByRole('button', { name: 'Adicionar ao carrinho' })
    fireEvent.click(button)
    fireEvent.click(button)
    await waitFor(() => expect(server).toHaveBeenCalledOnce())
    // travado por `aria-disabled` (focável), nunca `disabled`
    expect(button.getAttribute('aria-busy')).toBe('true')
    expect(button.getAttribute('aria-disabled')).toBe('true')
    expect(button.hasAttribute('disabled')).toBe(false)
    await act(async () => request.resolve())
    await waitFor(() => expect(button.getAttribute('aria-busy')).toBeNull())
    expect(added()).toEqual([{ product: 1, variant: 7 }])
    expect(screen.getByRole('button', { name: 'Adicionar ao carrinho' })).toBe(button)
  })

  test('esgotado: "Esgotado" com aria-disabled, focável, e o clique não manda nada', () => {
    renderView(<ProductView data={simple({ inventory: 0 })} initialVariantId={null} />)
    const button = screen.getByRole('button', { name: 'Esgotado' })
    expect(button.getAttribute('aria-disabled')).toBe('true')
    expect(button.hasAttribute('disabled')).toBe(false)
    fireEvent.click(button)
    expect(added()).toEqual([])
  })
})

/**
 * A validação de estoque do carrinho do plugin está desligada: quem impede pôr
 * no carrinho mais do que há é o botão (e o gancho de estoque do servidor). A
 * conta é a da regra do carrinho (`totalsByStockKey`): por item de estoque (a
 * variação, se houver; senão o produto), somando as linhas. O carrinho vem com
 * as relações populadas (`cartsFetchQuery` com `depth: 2`) ou só com os ids.
 */
describe('botão de compra: estoque que já está no carrinho', () => {
  const ALL_IN_CART = 'Todo o estoque já está no carrinho'

  test('abaixo do estoque: o botão segue livre e manda o item', async () => {
    renderView(<ProductView data={product()} initialVariantId={7} />, cartWith(inCart(1, 7, 2)))
    expect(screen.queryByRole('button', { name: ALL_IN_CART })).toBeNull()
    expect(buyButton().getAttribute('aria-disabled')).toBeNull()
    await addToCart()
    expect(added()).toEqual([{ product: 1, variant: 7 }])
  })

  test('igual ao estoque: bloqueado (aria-disabled, focável) com o motivo no texto, e o clique não manda nada', () => {
    renderView(<ProductView data={product()} initialVariantId={7} />, cartWith(inCart(1, 7, 3)))
    const button = screen.getByRole('button', { name: ALL_IN_CART })
    expect(button.getAttribute('aria-disabled')).toBe('true')
    expect(button.hasAttribute('disabled')).toBe(false)
    expect(screen.queryByRole('button', { name: 'Adicionar ao carrinho' })).toBeNull()
    fireEvent.click(button)
    expect(added()).toEqual([])
    // o produto segue à venda: o selo não vira "Esgotado"
    expect(badge().textContent).toBe('Disponível')
  })

  test('linhas do mesmo item somam: 1 + 2 da Verde travam o estoque de 3', () => {
    renderView(
      <ProductView data={product()} initialVariantId={7} />,
      cartWith(inCart(1, 7, 1), inCart(1, 7, 2)),
    )
    expect(screen.getByRole('button', { name: ALL_IN_CART })).toBeTruthy()
  })

  test('o carrinho muda com a página aberta: o botão vira "Todo o estoque já está no carrinho"', async () => {
    renderView(<ProductView data={product()} initialVariantId={7} />, cartWith(inCart(1, 7, 2)))
    await addToCart()
    expect(added()).toEqual([{ product: 1, variant: 7 }])
    const button = await screen.findByRole('button', { name: ALL_IN_CART })
    expect(button.getAttribute('aria-disabled')).toBe('true')
    expect(addButtonOf(button)).toBeNull()
  })

  test('a conta é da variação escolhida: o estoque da Verde no carrinho não trava a Azul', () => {
    const { rerender } = renderView(
      <ProductView data={product()} initialVariantId={8} />,
      cartWith(inCart(1, 7, 3)),
    )
    expect(screen.getByRole('button', { name: 'Adicionar ao carrinho' })).toBeTruthy()
    rerender(<ProductView data={product()} initialVariantId={7} />)
    expect(screen.getByRole('button', { name: ALL_IN_CART })).toBeTruthy()
  })

  test('a variação é o item de estoque: a linha dela conta mesmo com outro produto (a regra do carrinho)', () => {
    renderView(<ProductView data={product()} initialVariantId={7} />, cartWith(inCart(2, 7, 3)))
    expect(screen.getByRole('button', { name: ALL_IN_CART })).toBeTruthy()
  })

  test('carrinho com as relações populadas (produto e variação como documento): conta igual', () => {
    renderView(
      <ProductView data={product()} initialVariantId={7} />,
      cartWith(inCart({ id: 1 }, { id: 7 }, 3)),
    )
    expect(screen.getByRole('button', { name: ALL_IN_CART })).toBeTruthy()
  })

  test('sem variação: vale o estoque do produto', () => {
    renderView(
      <ProductView data={simple()} initialVariantId={null} />,
      cartWith(inCart({ id: 1 }, null, 1)),
    )
    expect(screen.getByRole('button', { name: 'Adicionar ao carrinho' })).toBeTruthy()
    cleanup()
    renderView(
      <ProductView data={simple()} initialVariantId={null} />,
      cartWith(inCart({ id: 1 }, null, 2)),
    )
    expect(screen.getByRole('button', { name: ALL_IN_CART })).toBeTruthy()
  })

  test('esgotado continua "Esgotado", mesmo com o item no carrinho', () => {
    renderView(
      <ProductView data={simple({ inventory: 0 })} initialVariantId={null} />,
      cartWith(inCart(1, null, 1)),
    )
    expect(screen.getByRole('button', { name: 'Esgotado' })).toBeTruthy()
  })
})

describe('botão de compra: falha ao adicionar', () => {
  test('o plugin engole o erro e o item não entra: toast de erro, nenhum de sucesso, e o botão volta', async () => {
    server.mockRejectedValue(new Error('rede'))
    renderView(<ProductView data={product()} initialVariantId={7} />)
    const button = screen.getByRole('button', { name: 'Adicionar ao carrinho' })
    await addToCart()
    expect(toasts.error).toHaveBeenCalledExactlyOnceWith(FAILURE)
    expect(toasts.success).not.toHaveBeenCalled()
    await waitFor(() => expect(button.getAttribute('aria-busy')).toBeNull())
  })
})

/**
 * Sem JavaScript não há carrinho (ele fica no navegador): no lugar do botão de
 * compra, o aviso do `<noscript>`; o botão some (`noscript:hidden`). Esgotado
 * segue "Esgotado": ligar o JavaScript não deixaria comprar.
 */
describe('botão de compra: sem JavaScript', () => {
  const NO_SCRIPT = 'Ative o JavaScript para comprar.'

  /** O HTML do servidor como o navegador sem JavaScript lê (o <noscript> vira DOM). */
  const serverHtml = (ui: ReactElement) =>
    new DOMParser().parseFromString(renderToString(<Shop>{ui}</Shop>), 'text/html')

  test('comprável: "Ative o JavaScript para comprar." e o botão escondido', () => {
    const doc = serverHtml(<ProductView data={product()} initialVariantId={7} />)
    // o outro <noscript> da página é o formulário da variação (etapa 8)
    expect([...doc.querySelectorAll('noscript')].map((n) => n.textContent)).toContain(NO_SCRIPT)
    const button = [...doc.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Adicionar ao carrinho'),
    )
    expect(button?.closest('[class~="noscript:hidden"]')).toBeTruthy()
  })

  test('esgotado: segue "Esgotado", sem o aviso', () => {
    const doc = serverHtml(<ProductView data={simple({ inventory: 0 })} initialVariantId={null} />)
    expect(doc.body.textContent).not.toContain(NO_SCRIPT)
    const button = [...doc.querySelectorAll('button')].find((b) => b.textContent === 'Esgotado')
    expect(button?.closest('[class~="noscript:hidden"]')).toBeNull()
  })
})

describe('variação', () => {
  test('produto sem variação (mesmo com tipos e variações antigas no cadastro): sem seletor', () => {
    renderView(
      <ProductView
        data={simple({ groups: [COR], variants: [verde, azul] })}
        initialVariantId={null}
      />,
    )
    expect(screen.queryByRole('radiogroup')).toBeNull()
  })

  test('trocar a variação empilha o endereço no histórico (sem ir ao servidor) e muda preço, selo e o que vai ao carrinho', async () => {
    const pushState = vi.spyOn(window.history, 'pushState')
    const data = product({ variants: [variant(7, { inventory: 0 }), azul] })
    window.history.replaceState(null, '', '/produto/vela-7-dias')
    const { rerender } = renderView(<ProductView data={data} initialVariantId={7} />)
    expect(badge().textContent).toBe('Esgotado')

    fireEvent.click(screen.getByRole('radio', { name: /Azul/ }))

    expect(pushState).toHaveBeenCalledTimes(1)
    expect(pushState).toHaveBeenCalledWith(null, '', '/produto/vela-7-dias?variacao=azul')
    expect(nav.replace).not.toHaveBeenCalled()
    expect(nav.push).not.toHaveBeenCalled()
    // O Next avisa o `useSearchParams` do novo endereço: a tela segue.
    rerender(<ProductView data={data} initialVariantId={7} />)
    expect(screen.getByText('R$ 31,90')).toBeTruthy()
    expect(badge().textContent).toBe('Disponível')
    await addToCart()
    expect(added()).toEqual([{ product: 1, variant: 8 }])
  })

  test('trocar a variação mantém os outros parâmetros do endereço (origem de campanha, `utm_*`)', () => {
    const pushState = vi.spyOn(window.history, 'pushState')
    window.history.replaceState(null, '', '/produto/vela-7-dias?utm_source=instagram')
    renderView(<ProductView data={product()} initialVariantId={7} />)

    fireEvent.click(screen.getByRole('radio', { name: /Azul/ }))

    expect(pushState).toHaveBeenCalledWith(
      null,
      '',
      '/produto/vela-7-dias?utm_source=instagram&variacao=azul',
    )
  })

  test('as setas trocam a variação sem empilhar uma entrada do histórico por tecla', () => {
    const pushState = vi.spyOn(window.history, 'pushState')
    const replaceState = vi.spyOn(window.history, 'replaceState')
    window.history.replaceState(null, '', '/produto/vela-7-dias')
    replaceState.mockClear()
    renderView(<ProductView data={product()} initialVariantId={7} />)

    fireEvent.keyDown(screen.getByRole('radio', { name: /Verde/ }), { key: 'ArrowRight' })

    expect(pushState).not.toHaveBeenCalled()
    expect(replaceState).toHaveBeenCalledWith(null, '', '/produto/vela-7-dias?variacao=azul')
  })

  test('voltar e avançar no navegador: a variação é a do endereço; sem ou com valor desconhecido, a da página', async () => {
    const { rerender } = renderView(<ProductView data={product()} initialVariantId={7} />)
    expect(screen.getByText('R$ 24,90')).toBeTruthy()

    window.history.replaceState(null, '', '/produto/vela-7-dias?variacao=azul')
    rerender(<ProductView data={product()} initialVariantId={7} />)
    expect(screen.getByText('R$ 31,90')).toBeTruthy()
    expect(screen.getByRole('radio', { name: /Azul/ }).getAttribute('aria-checked')).toBe('true')
    await addToCart()
    expect(added()).toEqual([{ product: 1, variant: 8 }])

    window.history.replaceState(null, '', '/produto/vela-7-dias?variacao=roxo')
    rerender(<ProductView data={product()} initialVariantId={7} />)
    expect(screen.getByText('R$ 24,90')).toBeTruthy()

    window.history.replaceState(null, '', '/produto/vela-7-dias')
    rerender(<ProductView data={product()} initialVariantId={7} />)
    expect(screen.getByText('R$ 24,90')).toBeTruthy()
    expect(screen.getByRole('radio', { name: /Verde/ }).getAttribute('aria-checked')).toBe('true')
  })

  test('?variacao repetido (dois valores válidos): vale a variação da página, como no servidor, nunca um dos valores', () => {
    // o servidor lê o repetido como lista e fica na escolha padrão; o navegador tem de fazer o mesmo
    window.history.replaceState(null, '', '/produto/vela-7-dias?variacao=azul&variacao=verde')
    const { rerender } = renderView(<ProductView data={product()} initialVariantId={7} />)
    expect(screen.getByText('R$ 24,90')).toBeTruthy()
    expect(screen.getByRole('radio', { name: /Verde/ }).getAttribute('aria-checked')).toBe('true')

    // nem o primeiro nem o último: a mesma página, com a ordem trocada
    window.history.replaceState(null, '', '/produto/vela-7-dias?variacao=verde&variacao=azul')
    rerender(<ProductView data={product()} initialVariantId={7} />)
    expect(screen.getByText('R$ 24,90')).toBeTruthy()
    expect(screen.getByRole('radio', { name: /Verde/ }).getAttribute('aria-checked')).toBe('true')
  })

  test('o servidor manda outra variação (link sem parâmetro): a tela segue a página', () => {
    const { rerender } = renderView(<ProductView data={product()} initialVariantId={7} />)
    rerender(<ProductView data={product()} initialVariantId={8} />)
    expect(screen.getByText('R$ 31,90')).toBeTruthy()
    expect(screen.getByRole('radio', { name: /Azul/ }).getAttribute('aria-checked')).toBe('true')
  })

  test('a ficha mostra o SKU da variação escolhida e troca junto com a escolha', () => {
    const sku = () =>
      within(document.querySelector('dl')!).getByText('SKU').nextElementSibling?.textContent
    const data = product({ sku: 'VEL-7D' })
    const { rerender } = renderView(<ProductView data={data} initialVariantId={7} />)
    expect(screen.getByRole('heading', { level: 2, name: 'Ficha do produto' })).toBeTruthy()
    expect(sku()).toBe('VEL-VERDE')
    fireEvent.click(screen.getByRole('radio', { name: /Azul/ }))
    rerender(<ProductView data={data} initialVariantId={7} />)
    expect(sku()).toBe('VEL-AZUL')
  })

  test('trocar de Grande para Pequena troca peso e dimensões da ficha', () => {
    const { data, grande } = bySize()
    const spec = (label: string) =>
      within(document.querySelector('dl')!).getByText(label).nextElementSibling?.textContent
    // antes da escolha, a variação padrão (a que a página abriu), nunca os do produto
    const { rerender } = renderView(<ProductView data={data} initialVariantId={grande.id} />)
    expect(spec('Peso')).toBe('120 g')
    expect(spec('Dimensões')).toBe('6 × 12 × 18 cm')
    fireEvent.click(screen.getByRole('radio', { name: /Pequena/ }))
    rerender(<ProductView data={data} initialVariantId={grande.id} />)
    expect(spec('Peso')).toBe('40 g')
    expect(spec('Dimensões')).toBe('3 × 10 × 15 cm')
  })

  test('"unidade · N g" acompanha a variação', () => {
    const { data, grande } = bySize()
    const unit = () => screen.getByText(/^unidade/).textContent
    const { rerender } = renderView(<ProductView data={data} initialVariantId={grande.id} />)
    expect(unit()).toBe('unidade · 120\u00a0g')
    fireEvent.click(screen.getByRole('radio', { name: /Pequena/ }))
    rerender(<ProductView data={data} initialVariantId={grande.id} />)
    expect(unit()).toBe('unidade · 40\u00a0g')
  })

  test('variação sem SKU: o SKU do produto', () => {
    const data = product({ sku: 'VEL-7D', variants: [variant(7), azul] })
    renderView(<ProductView data={data} initialVariantId={7} />)
    expect(
      within(document.querySelector('dl')!).getByText('SKU').nextElementSibling?.textContent,
    ).toBe('VEL-7D')
  })

  test('a galeria segue a variação: abre na foto dela e troca junto com a escolha', () => {
    const gallery = [
      { image: { src: '/api/media/file/frente.webp', alt: 'Vela de frente' }, optionId: null },
      { image: { src: '/api/media/file/verde.webp', alt: 'Vela verde' }, optionId: 10 },
      { image: { src: '/api/media/file/azul.webp', alt: 'Vela azul' }, optionId: 11 },
    ]
    const data = product({ gallery })
    const main = () =>
      within(screen.getByRole('region', { name: 'Fotos do produto' }))
        .getAllByRole('img')
        .find((img) => !img.closest('button'))!
    const { rerender } = renderView(<ProductView data={data} initialVariantId={7} />)
    expect(main().getAttribute('alt')).toBe('Vela verde')
    fireEvent.click(screen.getByRole('radio', { name: /Azul/ }))
    rerender(<ProductView data={data} initialVariantId={7} />)
    expect(main().getAttribute('alt')).toBe('Vela azul')
  })

  test('variações ligadas sem nenhuma à venda: "Esgotado", preço "a partir de" em texto-secundario, sem seletor nem compra', () => {
    renderView(<ProductView data={product({ variants: [] })} initialVariantId={null} />)
    expect(badge().textContent).toBe('Esgotado')
    expect(screen.getByText('R$ 24,90').className).toContain('text-texto-secundario')
    expect(screen.queryByRole('radiogroup')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Esgotado' }))
    expect(added()).toEqual([])
  })
})
