import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { ProductView } from '@/components/product/ProductView.client'
import type { PageVariant, VariantGroup } from '@/lib/product/types'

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

type CartLine = { product: unknown; variant?: unknown; quantity: number }

/** `cart` começa `undefined`, como no plugin antes de o carrinho carregar. */
const shop = vi.hoisted(() => ({
  addItem: vi.fn(),
  cart: undefined as { items: CartLine[] } | undefined,
}))
vi.mock('@payloadcms/plugin-ecommerce/client/react', () => ({
  useCart: () => ({ addItem: shop.addItem, cart: shop.cart }),
}))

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
  category: { title: 'Velas', slug: 'velas' },
  materials: [],
  weightGrams: null,
  dimensionsCm: null,
  origin: null,
  safetyNotice: null,
  ...overrides,
})

/** Sem variação, com estoque. */
const simple = (overrides: Partial<ViewData> = {}) =>
  product({ hasVariants: false, groups: [], variants: [], cents: 4500, inventory: 2, ...overrides })

const badge = () => document.querySelector<HTMLElement>('[data-slot="badge"]')!
const buyButton = () => screen.getByRole('button', { name: /Adicionar ao carrinho|Esgotado/ })

/** Promessa que o teste resolve quando quer: o `addItem` "na rede". */
function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

beforeEach(() => {
  shop.addItem.mockResolvedValue(undefined)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.clearAllMocks()
  shop.cart = undefined
  window.history.replaceState(null, '', '/')
})

describe('layout', () => {
  /**
   * Coluna implícita da grade = `auto`: sem `min-w-0` o invólucro toma a
   * largura mínima das miniaturas (4 × 72 px + vãos > 288 px) e a página rola
   * de lado em 320 px. O jsdom não mede layout; a medida real é e2e.
   */
  test('os invólucros da galeria e da compra podem encolher (min-w-0) para a lista de miniaturas rolar', () => {
    render(<ProductView data={product()} initialVariantId={7} />)
    const galleryWrapper = screen.getByRole('region', { name: 'Fotos do produto' }).parentElement!
    const buy = screen.getByRole('region', { name: 'Informações de compra' })
    expect(galleryWrapper.classList.contains('min-w-0')).toBe(true)
    expect(buy.classList.contains('min-w-0')).toBe(true)
  })
})

describe('cabeçalho da compra', () => {
  test('linha da categoria (só o nome) acima do h1 com o nome', () => {
    render(<ProductView data={product()} initialVariantId={7} />)
    const heading = screen.getByRole('heading', { level: 1, name: 'Vela de 7 dias' })
    const line = screen.getByText('Velas')
    expect(line.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  test('sem categoria: sem a linha', () => {
    render(<ProductView data={product({ category: null })} initialVariantId={7} />)
    expect(screen.queryByText('Velas')).toBeNull()
  })

  test('comprável: selo "Disponível" no tom de sucesso', () => {
    render(<ProductView data={product()} initialVariantId={7} />)
    expect(badge().textContent).toBe('Disponível')
    expect(badge().className).toContain('bg-feedback-sucesso-fundo')
  })

  test('variação sem estoque: selo "Esgotado" no tom de erro', () => {
    const data = product({ variants: [variant(7, { inventory: 0 }), azul] })
    render(<ProductView data={data} initialVariantId={7} />)
    expect(badge().textContent).toBe('Esgotado')
    expect(badge().className).toContain('bg-feedback-erro-fundo')
  })
})

describe('preço', () => {
  test('preço da variação, linha do Pix e parcelas', () => {
    render(<ProductView data={product()} initialVariantId={8} />)
    expect(screen.getByText('R$ 31,90')).toBeTruthy()
    expect(screen.getByText('R$ 30,31 no Pix (5% de desconto)')).toBeTruthy()
    expect(screen.getByText('ou 3x de R$ 10,63 sem juros')).toBeTruthy()
  })

  test('"unidade · 700 g" só com o peso preenchido', () => {
    render(<ProductView data={simple({ weightGrams: 700 })} initialVariantId={null} />)
    // número e unidade nunca se separam na quebra de linha
    expect(screen.getByText(/^unidade/).textContent).toBe('unidade · 700\u00a0g')
    cleanup()
    render(<ProductView data={simple()} initialVariantId={null} />)
    expect(screen.queryByText(/unidade/)).toBeNull()
  })

  test('esgotado: o preço segue visível, em texto-secundario', () => {
    const data = product({ variants: [variant(7, { inventory: 0 }), azul] })
    render(<ProductView data={data} initialVariantId={7} />)
    expect(screen.getByText('R$ 24,90').className).toContain('text-texto-secundario')
  })

  test('variação sem preço (aberta por ?variacao): sem preço, Pix ou parcelas; "Esgotado" e compra travada', () => {
    const data = product({ variants: [variant(7, { cents: null, inventory: 5 }), azul] })
    window.history.replaceState(null, '', '/produto/vela-7-dias?variacao=verde')
    render(<ProductView data={data} initialVariantId={8} />)
    // nem o "a partir de" do produto nem o preço de outra variação
    expect(screen.queryAllByText(/R\$/)).toHaveLength(0)
    expect(screen.queryByText(/Pix/)).toBeNull()
    expect(screen.queryByText(/sem juros/)).toBeNull()
    expect(badge().textContent).toBe('Esgotado')
    const button = screen.getByRole('button', { name: 'Esgotado' })
    expect(button.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(button)
    expect(shop.addItem).not.toHaveBeenCalled()
  })

  test('comprável: o preço em texto-primario', () => {
    render(<ProductView data={product()} initialVariantId={7} />)
    expect(screen.getByText('R$ 24,90').className).toContain('text-texto-primario')
  })
})

describe('aviso de segurança', () => {
  test('só aparece com o texto do painel', () => {
    render(<ProductView data={product()} initialVariantId={7} />)
    expect(screen.queryByRole('note', { name: 'Aviso de segurança' })).toBeNull()
    cleanup()
    render(
      <ProductView
        data={product({ safetyNotice: 'Nunca deixe a vela acesa sem supervisão.' })}
        initialVariantId={7}
      />,
    )
    const note = screen.getByRole('note', { name: 'Aviso de segurança' })
    expect(note.textContent).toContain('Nunca deixe a vela acesa sem supervisão.')
  })
})

describe('botão de compra', () => {
  test('"Compra segura · Mercado Pago" logo abaixo do botão', () => {
    render(<ProductView data={product()} initialVariantId={7} />)
    const trust = screen.getByText('Compra segura · Mercado Pago')
    expect(
      buyButton().compareDocumentPosition(trust) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  })

  test('comprável: "Adicionar ao carrinho" manda produto e variação e avisa no toast', async () => {
    render(<ProductView data={product()} initialVariantId={8} />)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Adicionar ao carrinho' }))
    })
    expect(shop.addItem).toHaveBeenCalledWith({ product: 1, variant: 8 })
    expect(toasts.success).toHaveBeenCalledWith('Item adicionado ao carrinho.')
  })

  test('sem variação: manda só o produto', async () => {
    render(<ProductView data={simple()} initialVariantId={null} />)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Adicionar ao carrinho' }))
    })
    expect(shop.addItem).toHaveBeenCalledTimes(1)
    expect(shop.addItem.mock.calls[0]![0]).toEqual({ product: 1 })
  })

  test('clique duplo enquanto o addItem não volta: um pedido só, e o botão volta ao fim', async () => {
    const request = deferred()
    shop.addItem.mockReturnValue(request.promise)
    render(<ProductView data={product()} initialVariantId={7} />)
    const button = screen.getByRole('button', { name: 'Adicionar ao carrinho' })
    fireEvent.click(button)
    fireEvent.click(button)
    expect(shop.addItem).toHaveBeenCalledTimes(1)
    expect(button.getAttribute('aria-busy')).toBe('true')
    await act(async () => request.resolve())
    expect(button.getAttribute('aria-busy')).toBeNull()
    expect(screen.getByRole('button', { name: 'Adicionar ao carrinho' })).toBe(button)
  })

  test('esgotado: "Esgotado" com aria-disabled, focável, e o clique não manda nada', () => {
    render(<ProductView data={simple({ inventory: 0 })} initialVariantId={null} />)
    const button = screen.getByRole('button', { name: 'Esgotado' })
    expect(button.getAttribute('aria-disabled')).toBe('true')
    expect(button.hasAttribute('disabled')).toBe(false)
    fireEvent.click(button)
    expect(shop.addItem).not.toHaveBeenCalled()
  })
})

/**
 * A validação de estoque do carrinho do plugin está desligada: quem impede pôr
 * no carrinho mais do que há é o botão. O carrinho vem com as relações
 * populadas (`cartsFetchQuery` com `depth: 2`) ou só com os ids.
 */
describe('botão de compra: estoque que já está no carrinho', () => {
  const ALL_IN_CART = 'Todo o estoque já está no carrinho'

  test('abaixo do estoque: o botão segue livre e manda o item', async () => {
    shop.cart = { items: [{ product: 1, variant: 7, quantity: 2 }] }
    render(<ProductView data={product()} initialVariantId={7} />)
    expect(screen.queryByRole('button', { name: ALL_IN_CART })).toBeNull()
    const button = screen.getByRole('button', { name: 'Adicionar ao carrinho' })
    expect(button.getAttribute('aria-disabled')).toBeNull()
    await act(async () => {
      fireEvent.click(button)
    })
    expect(shop.addItem).toHaveBeenCalledWith({ product: 1, variant: 7 })
  })

  test('igual ao estoque: bloqueado (aria-disabled, focável) com o motivo no texto, e o clique não manda nada', () => {
    shop.cart = { items: [{ product: 1, variant: 7, quantity: 3 }] }
    render(<ProductView data={product()} initialVariantId={7} />)
    const button = screen.getByRole('button', { name: ALL_IN_CART })
    expect(button.getAttribute('aria-disabled')).toBe('true')
    expect(button.hasAttribute('disabled')).toBe(false)
    expect(screen.queryByRole('button', { name: 'Adicionar ao carrinho' })).toBeNull()
    fireEvent.click(button)
    expect(shop.addItem).not.toHaveBeenCalled()
    // o produto segue à venda: o selo não vira "Esgotado"
    expect(badge().textContent).toBe('Disponível')
  })

  test('a conta é da variação escolhida: o estoque da Verde no carrinho não trava a Azul', () => {
    shop.cart = { items: [{ product: 1, variant: 7, quantity: 3 }] }
    const { rerender } = render(<ProductView data={product()} initialVariantId={8} />)
    expect(screen.getByRole('button', { name: 'Adicionar ao carrinho' })).toBeTruthy()
    rerender(<ProductView data={product()} initialVariantId={7} />)
    expect(screen.getByRole('button', { name: ALL_IN_CART })).toBeTruthy()
  })

  test('a mesma variação em outro produto não conta', () => {
    shop.cart = { items: [{ product: 2, variant: 7, quantity: 3 }] }
    render(<ProductView data={product()} initialVariantId={7} />)
    expect(screen.getByRole('button', { name: 'Adicionar ao carrinho' })).toBeTruthy()
  })

  test('carrinho com as relações populadas (produto e variação como documento): conta igual', () => {
    shop.cart = { items: [{ product: { id: 1 }, variant: { id: 7 }, quantity: 3 }] }
    render(<ProductView data={product()} initialVariantId={7} />)
    expect(screen.getByRole('button', { name: ALL_IN_CART })).toBeTruthy()
  })

  test('sem variação: vale o estoque do produto', () => {
    shop.cart = { items: [{ product: { id: 1 }, variant: null, quantity: 1 }] }
    const { rerender } = render(<ProductView data={simple()} initialVariantId={null} />)
    expect(screen.getByRole('button', { name: 'Adicionar ao carrinho' })).toBeTruthy()
    shop.cart = { items: [{ product: { id: 1 }, variant: null, quantity: 2 }] }
    rerender(<ProductView data={simple()} initialVariantId={null} />)
    expect(screen.getByRole('button', { name: ALL_IN_CART })).toBeTruthy()
  })

  test('esgotado continua "Esgotado", mesmo com o item no carrinho', () => {
    shop.cart = { items: [{ product: 1, variant: null, quantity: 1 }] }
    render(<ProductView data={simple({ inventory: 0 })} initialVariantId={null} />)
    expect(screen.getByRole('button', { name: 'Esgotado' })).toBeTruthy()
  })
})

describe('botão de compra: falha ao adicionar', () => {
  test('addItem falha: toast de erro, nenhum de sucesso, e o botão volta', async () => {
    shop.addItem.mockRejectedValue(new Error('rede'))
    render(<ProductView data={product()} initialVariantId={7} />)
    const button = screen.getByRole('button', { name: 'Adicionar ao carrinho' })
    await act(async () => {
      fireEvent.click(button)
    })
    expect(toasts.error).toHaveBeenCalledWith(
      'Não foi possível adicionar ao carrinho. Tente de novo.',
    )
    expect(toasts.success).not.toHaveBeenCalled()
    expect(button.getAttribute('aria-busy')).toBeNull()
  })
})

describe('variação', () => {
  test('produto sem variação (mesmo com tipos e variações antigas no cadastro): sem seletor', () => {
    render(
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
    const { rerender } = render(<ProductView data={data} initialVariantId={7} />)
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
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Adicionar ao carrinho' }))
    })
    expect(shop.addItem).toHaveBeenCalledWith({ product: 1, variant: 8 })
  })

  test('voltar e avançar no navegador: a variação é a do endereço; sem ou com valor desconhecido, a da página', async () => {
    const { rerender } = render(<ProductView data={product()} initialVariantId={7} />)
    expect(screen.getByText('R$ 24,90')).toBeTruthy()

    window.history.replaceState(null, '', '/produto/vela-7-dias?variacao=azul')
    rerender(<ProductView data={product()} initialVariantId={7} />)
    expect(screen.getByText('R$ 31,90')).toBeTruthy()
    expect(screen.getByRole('radio', { name: /Azul/ }).getAttribute('aria-checked')).toBe('true')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Adicionar ao carrinho' }))
    })
    expect(shop.addItem).toHaveBeenCalledWith({ product: 1, variant: 8 })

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
    const { rerender } = render(<ProductView data={product()} initialVariantId={7} />)
    expect(screen.getByText('R$ 24,90')).toBeTruthy()
    expect(screen.getByRole('radio', { name: /Verde/ }).getAttribute('aria-checked')).toBe('true')

    // nem o primeiro nem o último: a mesma página, com a ordem trocada
    window.history.replaceState(null, '', '/produto/vela-7-dias?variacao=verde&variacao=azul')
    rerender(<ProductView data={product()} initialVariantId={7} />)
    expect(screen.getByText('R$ 24,90')).toBeTruthy()
    expect(screen.getByRole('radio', { name: /Verde/ }).getAttribute('aria-checked')).toBe('true')
  })

  test('o servidor manda outra variação (link sem parâmetro): a tela segue a página', () => {
    const { rerender } = render(<ProductView data={product()} initialVariantId={7} />)
    rerender(<ProductView data={product()} initialVariantId={8} />)
    expect(screen.getByText('R$ 31,90')).toBeTruthy()
    expect(screen.getByRole('radio', { name: /Azul/ }).getAttribute('aria-checked')).toBe('true')
  })

  test('a ficha mostra o SKU da variação escolhida e troca junto com a escolha', () => {
    const sku = () =>
      within(document.querySelector('dl')!).getByText('SKU').nextElementSibling?.textContent
    const data = product({ sku: 'VEL-7D' })
    const { rerender } = render(<ProductView data={data} initialVariantId={7} />)
    expect(screen.getByRole('heading', { level: 2, name: 'Ficha do produto' })).toBeTruthy()
    expect(sku()).toBe('VEL-VERDE')
    fireEvent.click(screen.getByRole('radio', { name: /Azul/ }))
    rerender(<ProductView data={data} initialVariantId={7} />)
    expect(sku()).toBe('VEL-AZUL')
  })

  test('variação sem SKU: o SKU do produto', () => {
    const data = product({ sku: 'VEL-7D', variants: [variant(7), azul] })
    render(<ProductView data={data} initialVariantId={7} />)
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
    const { rerender } = render(<ProductView data={data} initialVariantId={7} />)
    expect(main().getAttribute('alt')).toBe('Vela verde')
    fireEvent.click(screen.getByRole('radio', { name: /Azul/ }))
    rerender(<ProductView data={data} initialVariantId={7} />)
    expect(main().getAttribute('alt')).toBe('Vela azul')
  })

  test('variações ligadas sem nenhuma à venda: "Esgotado", preço "a partir de" em texto-secundario, sem seletor nem compra', () => {
    render(<ProductView data={product({ variants: [] })} initialVariantId={null} />)
    expect(badge().textContent).toBe('Esgotado')
    expect(screen.getByText('R$ 24,90').className).toContain('text-texto-secundario')
    expect(screen.queryByRole('radiogroup')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Esgotado' }))
    expect(shop.addItem).not.toHaveBeenCalled()
  })
})
