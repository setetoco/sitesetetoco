import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, test } from 'vitest'

import { SummarySkeleton } from '@/components/Checkout/CheckoutStepLayout'
import { CheckoutSummary } from '@/components/Checkout/CheckoutSummary'
import { Price } from '@/components/store/Price'
import type { CartLineData } from '@/lib/cart/lines'

/**
 * Etapa 11, tarefa 11: o resumo do pedido das telas de Entrega e Pagamento
 * (spec "Telas" 12). Linhas só leitura; totais pela regra do carrinho
 * (`orderTotals`, `installmentPlan`, `Price`), por forma de pagamento; abaixo
 * de `lg`, recolhível por um botão.
 */

afterEach(cleanup)

const line = (overrides: Partial<CartLineData>): CartLineData => ({
  id: 'linha-1',
  status: 'ok',
  productId: 7,
  variantId: 21,
  title: 'Vela de 7 dias',
  category: 'Velas',
  categoryIcon: null,
  variantLabel: 'Cor: Branca',
  href: '/produto/vela-de-7-dias?variacao=branca',
  photo: null,
  unitCents: 3000,
  quantity: 2,
  max: 5,
  itemStock: 5,
  lineCents: 6000,
  ...overrides,
})

/** Subtotal 10000 (6000 + 4000), 3 itens. */
const LINES: CartLineData[] = [
  line({}),
  line({
    id: 'linha-2',
    productId: 8,
    variantId: undefined,
    title: 'Guia de Oxóssi',
    category: 'Guias',
    variantLabel: null,
    href: '/produto/guia-de-oxossi',
    unitCents: 4000,
    quantity: 1,
    lineCents: 4000,
  }),
]
const PAC = { name: 'Correios PAC', cents: 2000 }
const SEDEX = { name: 'Correios SEDEX', cents: 3500 }

const summary = () => screen.getByRole('complementary', { name: 'Resumo do pedido' })
const toggle = () => screen.getByRole('button', { name: /^Resumo do pedido/ })
/** Texto com os espaços como o leitor de tela e o `getByText` comparam. */
const flat = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim()
/** O texto que o `Price` escreve para este valor. */
const priceText = (props: Parameters<typeof Price>[0]) =>
  flat(renderToStaticMarkup(<Price {...props} />).replace(/<[^>]+>/g, ''))
/** Texto fora do que é escondido do leitor (a miniatura). */
const OUTSIDE_THUMB = { ignore: '[aria-hidden="true"] *, script, style' }
/** "Rótulo valor" de uma linha de valores (rótulo e valor são irmãos no `p`). */
const row = (label: string) =>
  Array.from(within(summary()).getByText(label).parentElement!.children)
    .map((child) => flat(child.textContent))
    .join(' ')

describe('CheckoutSummary — linhas', () => {
  test('h2 "Resumo do pedido" dá nome ao bloco', () => {
    render(<CheckoutSummary lines={LINES} shipping={null} method={null} ready />)
    expect(
      within(summary()).getByRole('heading', { level: 2, name: 'Resumo do pedido' }),
    ).toBeTruthy()
  })

  test('cada linha só leitura: miniatura decorativa, nome, variação, quantidade e preço da linha', () => {
    render(<CheckoutSummary lines={LINES} shipping={null} method={null} ready />)
    const items = within(summary()).getAllByRole('listitem')
    expect(items).toHaveLength(2)
    const [vela, guia] = items.map((item) => within(item))
    // fora da miniatura (a foto substituta repete o nome, escondida do leitor)
    expect(vela.getByText('Vela de 7 dias', OUTSIDE_THUMB)).toBeTruthy()
    expect(vela.getByText('Cor: Branca')).toBeTruthy()
    expect(vela.getByText('Quantidade: 2')).toBeTruthy()
    expect(vela.getByText(priceText({ cents: 6000 }))).toBeTruthy()
    expect(guia.getByText('Guia de Oxóssi', OUTSIDE_THUMB)).toBeTruthy()
    expect(guia.getByText('Quantidade: 1')).toBeTruthy()
    expect(guia.getByText(priceText({ cents: 4000 }))).toBeTruthy()
    for (const item of items) {
      // só leitura: nenhum link, botão nem campo na linha
      expect(item.querySelector('a, button, input')).toBeNull()
      // a miniatura (com o número da quantidade em cima) é decorativa: o texto está ao lado
      expect(
        item.querySelector('[data-slot="checkout-summary-thumb"]')?.getAttribute('aria-hidden'),
      ).toBe('true')
    }
  })

  test('linha sem foto: a miniatura mostra o desenho da categoria', () => {
    render(
      <CheckoutSummary
        lines={[line({ categoryIcon: 'candle' })]}
        shipping={null}
        method={null}
        ready
      />,
    )
    const thumb = summary().querySelector('[data-slot="store-image"]')
    expect(thumb?.querySelector('svg')?.classList.contains('lucide-candle')).toBe(true)
  })

  test('"Editar carrinho" é um link para /carrinho', () => {
    render(<CheckoutSummary lines={LINES} shipping={null} method={null} ready />)
    expect(
      within(summary()).getByRole('link', { name: 'Editar carrinho' }).getAttribute('href'),
    ).toBe('/carrinho')
  })
})

describe('CheckoutSummary — totais por forma de pagamento', () => {
  test('Pix: 10000 + 2000 → "Desconto Pix − R$ 5,00", Total R$ 115,00, sem parcelas', () => {
    render(<CheckoutSummary lines={LINES} shipping={PAC} method="pix" ready />)
    expect(row('Subtotal')).toBe(`Subtotal ${priceText({ cents: 10000 })}`)
    expect(row('Entrega')).toBe(`Entrega Correios PAC ${priceText({ cents: 2000 })}`)
    expect(row('Total')).toBe(`Total ${priceText({ cents: 11500 })}`)
    const discount = within(summary()).getByText('Desconto Pix').parentElement!
    expect(flat(discount.textContent)).toContain(priceText({ cents: 500 }))
    expect(within(summary()).queryByText(/sem juros/)).toBeNull()
    expect(within(summary()).queryByText(/no Pix/)).toBeNull()
  })

  test('Pix: o sinal de menos do desconto chega ao leitor de tela como "menos"', () => {
    render(<CheckoutSummary lines={LINES} shipping={PAC} method="pix" ready />)
    const discount = within(summary()).getByText('Desconto Pix').parentElement!
    const minus = within(discount).getByText('−')
    expect(minus.getAttribute('aria-hidden')).toBe('true')
    const spoken = within(discount).getByText('menos')
    expect(spoken.className.split(' ')).toContain('sr-only')
  })

  test('cartão: Total R$ 120,00 e "ou 3x de R$ 40,00 sem juros", sem desconto nem linha do Pix', () => {
    render(<CheckoutSummary lines={LINES} shipping={PAC} method="card" ready />)
    expect(row('Total')).toBe(`Total ${priceText({ cents: 12000 })}`)
    expect(
      within(summary()).getByText(priceText({ cents: 12000, variant: 'installments' })),
    ).toBeTruthy()
    expect(priceText({ cents: 12000, variant: 'installments' })).toBe(
      'ou 3x de R$ 40,00 sem juros no cartão (total R$ 120,00)',
    )
    expect(within(summary()).queryByText('Desconto Pix')).toBeNull()
    expect(within(summary()).queryByText(/no Pix/)).toBeNull()
  })

  test('sem forma (Entrega), com frete: Total, a linha do Pix com frete (pixTotal) e as parcelas', () => {
    render(<CheckoutSummary lines={LINES} shipping={PAC} method={null} ready />)
    expect(row('Total')).toBe(`Total ${priceText({ cents: 12000 })}`)
    expect(
      within(summary()).getByText(priceText({ cents: 11500, variant: 'pixTotal' })),
    ).toBeTruthy()
    expect(
      within(summary()).getByText(priceText({ cents: 12000, variant: 'installments' })),
    ).toBeTruthy()
    expect(within(summary()).queryByText('Desconto Pix')).toBeNull()
  })

  test('sem forma e sem frete: Entrega "A escolher", Total = subtotal e o Pix sobre o subtotal', () => {
    render(<CheckoutSummary lines={LINES} shipping={null} method={null} ready />)
    expect(row('Entrega')).toBe('Entrega A escolher')
    expect(row('Total')).toBe(`Total ${priceText({ cents: 10000 })}`)
    expect(within(summary()).getByText(priceText({ cents: 10000, variant: 'pix' }))).toBeTruthy()
    expect(
      within(summary()).getByText(priceText({ cents: 10000, variant: 'installments' })),
    ).toBeTruthy()
  })
})

describe('CheckoutSummary — sem salto de layout', () => {
  /** A área abaixo do Total (linha do Pix e parcelas) reserva a altura. */
  const notes = () => summary().querySelector<HTMLElement>('[data-slot="checkout-summary-notes"]')!

  test('a área abaixo do Total existe em toda forma, mesmo vazia (Pix) ou sem parcelas', () => {
    for (const method of [null, 'card', 'pix'] as const) {
      const { unmount } = render(
        <CheckoutSummary lines={LINES} shipping={PAC} method={method} ready />,
      )
      expect(notes().className).toMatch(/min-h-/)
      unmount()
    }
    // R$ 8,00: sem 2 parcelas de R$ 5,00, a linha some, mas a reserva fica
    render(
      <CheckoutSummary
        lines={[line({ lineCents: 800, unitCents: 400 })]}
        shipping={null}
        method="card"
        ready
      />,
    )
    expect(within(summary()).queryByText(/sem juros/)).toBeNull()
    expect(notes().className).toMatch(/min-h-/)
  })

  test('Pix e cartão têm a mesma altura: a reserva do Pix desconta a linha do desconto (acima do Total)', () => {
    // sem forma e cartão: 2 linhas para o Pix (pixTotal quebra em 2) + o vão + 2 para as
    // parcelas (com o total ao lado, D-0054, quebram em 2 na largura do resumo)
    for (const method of [null, 'card'] as const) {
      const { unmount } = render(
        <CheckoutSummary lines={LINES} shipping={PAC} method={method} ready />,
      )
      expect(notes().className.split(' ')).toContain('min-h-[calc(4lh+--spacing(2))]')
      unmount()
    }
    // Pix: a linha do desconto (1 linha + o vão da grade) entra acima do Total
    render(<CheckoutSummary lines={LINES} shipping={PAC} method="pix" ready />)
    expect(notes().className.split(' ')).toContain('min-h-[3lh]')
  })

  test('o esqueleto do resumo reserva a mesma área abaixo do Total (sem salto ao carregar)', () => {
    render(<CheckoutSummary lines={LINES} shipping={null} method={null} ready />)
    const reserve = notes()
      .className.split(' ')
      .find((name) => name.startsWith('min-h-'))
    cleanup()
    const { container } = render(<SummarySkeleton />)
    const skeleton = container.querySelector('[data-slot="summary-skeleton-notes"]')!
    expect(skeleton.className.split(' ')).toContain(reserve)
  })
})

describe('CheckoutSummary — celular', () => {
  test('botão "Resumo do pedido (N itens) · R$ total", só abaixo de lg, fechado ao chegar', () => {
    render(<CheckoutSummary lines={LINES} shipping={PAC} method="pix" ready />)
    const button = toggle()
    expect(flat(button.textContent)).toBe(
      `Resumo do pedido (3 itens) · ${priceText({ cents: 11500 })}`,
    )
    expect(button.className.split(' ')).toContain('lg:hidden')
    expect(button.getAttribute('aria-expanded')).toBe('false')
  })

  test('o botão controla o painel (aria-controls), escondido abaixo de lg até abrir', () => {
    render(<CheckoutSummary lines={LINES} shipping={PAC} method="card" ready />)
    const button = toggle()
    const panel = document.getElementById(button.getAttribute('aria-controls') ?? '')!
    expect(panel).toBeTruthy()
    expect(summary().contains(panel)).toBe(true)
    // o painel tem as linhas e os totais
    expect(within(panel).getAllByRole('listitem')).toHaveLength(2)
    expect(within(panel).getByText('Total')).toBeTruthy()
    expect(panel.className.split(' ')).toContain('max-lg:hidden')

    fireEvent.click(button)
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(panel.className.split(' ')).not.toContain('max-lg:hidden')

    fireEvent.click(button)
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(panel.className.split(' ')).toContain('max-lg:hidden')
  })

  test('o botão tem alvo de 44 px', () => {
    render(<CheckoutSummary lines={LINES} shipping={null} method={null} ready />)
    expect(toggle().className.split(' ')).toContain('min-h-11')
  })
})

describe('CheckoutSummary — anúncio do Total', () => {
  const region = () =>
    document.querySelector<HTMLElement>('[data-slot="checkout-total-announcer"]')!
  /**
   * Conta as vezes que o conteúdo da região mudou desde aqui: é a mudança no
   * DOM que faz o leitor de tela falar.
   */
  const watch = (node: HTMLElement) => {
    let changes = 0
    const observer = new MutationObserver(() => {})
    observer.observe(node, { childList: true, characterData: true, subtree: true })
    return () => {
      changes += observer.takeRecords().length
      return changes
    }
  }

  test('calado ao chegar e no mesmo Total; fala "Total: …" uma vez quando ele muda', () => {
    const { rerender } = render(
      <CheckoutSummary lines={LINES} shipping={PAC} method={null} ready />,
    )
    expect(region().getAttribute('aria-live')).toBe('polite')
    expect(summary().contains(region())).toBe(false)
    expect(region().textContent).toBe('')

    rerender(<CheckoutSummary lines={LINES} shipping={PAC} method="card" ready />)
    expect(region().textContent).toBe('')

    rerender(<CheckoutSummary lines={LINES} shipping={PAC} method="pix" ready />)
    expect(flat(region().textContent)).toBe(`Total: ${priceText({ cents: 11500 })}`)
    const node = region().firstChild

    // mesmo Total de novo: o texto não muda (nada a repetir)
    rerender(<CheckoutSummary lines={LINES} shipping={PAC} method="pix" ready />)
    expect(region().firstChild).toBe(node)
    expect(flat(region().textContent)).toBe(`Total: ${priceText({ cents: 11500 })}`)

    rerender(<CheckoutSummary lines={LINES} shipping={PAC} method="card" ready />)
    expect(flat(region().textContent)).toBe(`Total: ${priceText({ cents: 12000 })}`)
  })

  test('antes de `ready`, o Total que muda sozinho (frete guardado no aparelho) não é anunciado, nem ao ficar pronta', () => {
    const { rerender } = render(
      <CheckoutSummary lines={LINES} shipping={null} method={null} ready={false} />,
    )
    // o estado do checkout lê o `sessionStorage` depois de montar: o frete chega sem ação do cliente
    rerender(<CheckoutSummary lines={LINES} shipping={PAC} method={null} ready={false} />)
    expect(row('Total')).toBe(`Total ${priceText({ cents: 12000 })}`)
    expect(region().textContent).toBe('')

    rerender(<CheckoutSummary lines={LINES} shipping={PAC} method={null} ready />)
    expect(region().textContent).toBe('')
  })

  test('com `ready`, trocar o frete anuncia o novo Total uma vez', () => {
    const { rerender } = render(
      <CheckoutSummary lines={LINES} shipping={PAC} method={null} ready />,
    )
    expect(region().textContent).toBe('')
    const spoken = watch(region())

    rerender(<CheckoutSummary lines={LINES} shipping={SEDEX} method={null} ready />)
    expect(flat(region().textContent)).toBe(`Total: ${priceText({ cents: 13500 })}`)
    expect(spoken()).toBe(1)
  })

  test('com `ready`, o mesmo Total redesenhado não é anunciado de novo', () => {
    const { rerender } = render(
      <CheckoutSummary lines={LINES} shipping={PAC} method={null} ready />,
    )
    rerender(<CheckoutSummary lines={LINES} shipping={SEDEX} method={null} ready />)
    const spoken = watch(region())

    // outro desenho, com objetos novos e os mesmos valores
    rerender(<CheckoutSummary lines={[...LINES]} shipping={{ ...SEDEX }} method={null} ready />)
    expect(spoken()).toBe(0)
    expect(flat(region().textContent)).toBe(`Total: ${priceText({ cents: 13500 })}`)
  })

  // Rodada 11B: SEDEX marcado, o cliente troca o CEP. Enquanto a cotação do CEP novo roda
  // (`quoting`), o frete sai da tela e o Total do meio (sem frete) não é o Total do pedido.
  test('com `quoting`, o Total sem frete do meio da cotação fica à vista e não é anunciado; o final é, uma vez', () => {
    const { rerender } = render(
      <CheckoutSummary lines={LINES} shipping={SEDEX} method={null} ready />,
    )
    const spoken = watch(region())

    rerender(<CheckoutSummary lines={LINES} shipping={null} method={null} ready quoting />)
    expect(row('Entrega')).toBe('Entrega A escolher')
    expect(row('Total')).toBe(`Total ${priceText({ cents: 10000 })}`)
    expect(spoken()).toBe(0)
    expect(region().textContent).toBe('')

    // a cotação respondeu: o SEDEX segue marcado, com o preço do CEP novo
    rerender(
      <CheckoutSummary lines={LINES} shipping={{ ...SEDEX, cents: 3990 }} method={null} ready />,
    )
    expect(flat(region().textContent)).toBe(`Total: ${priceText({ cents: 13990 })}`)
    expect(spoken()).toBe(1)
  })

  test('com `quoting`, o Total final igual ao de antes da cotação não é anunciado', () => {
    const { rerender } = render(
      <CheckoutSummary lines={LINES} shipping={PAC} method={null} ready />,
    )
    // o cliente escolhe o SEDEX: o último Total anunciado
    rerender(<CheckoutSummary lines={LINES} shipping={SEDEX} method={null} ready />)
    const spoken = watch(region())

    rerender(<CheckoutSummary lines={LINES} shipping={null} method={null} ready quoting />)
    rerender(<CheckoutSummary lines={LINES} shipping={SEDEX} method={null} ready quoting={false} />)
    expect(spoken()).toBe(0)
    expect(flat(region().textContent)).toBe(`Total: ${priceText({ cents: 13500 })}`)
  })

  test('com `quoting`, a cotação que acaba sem frete marcado anuncia o Total sem ele, uma vez', () => {
    const { rerender } = render(
      <CheckoutSummary lines={LINES} shipping={SEDEX} method={null} ready />,
    )
    const spoken = watch(region())

    rerender(<CheckoutSummary lines={LINES} shipping={null} method={null} ready quoting />)
    expect(spoken()).toBe(0)
    // o CEP novo não tem SEDEX: a escolha caiu
    rerender(<CheckoutSummary lines={LINES} shipping={null} method={null} ready quoting={false} />)
    expect(flat(region().textContent)).toBe(`Total: ${priceText({ cents: 10000 })}`)
    expect(spoken()).toBe(1)
  })

  test('sem `quoting` (o padrão, o Pagamento), o frete que sai da tela é anunciado na hora', () => {
    const { rerender } = render(
      <CheckoutSummary lines={LINES} shipping={SEDEX} method={null} ready />,
    )
    const spoken = watch(region())

    rerender(<CheckoutSummary lines={LINES} shipping={null} method={null} ready />)
    expect(flat(region().textContent)).toBe(`Total: ${priceText({ cents: 10000 })}`)
    expect(spoken()).toBe(1)
  })

  // G10b: a regra completa da peça (hoje nenhuma tela volta o `ready` a false: o carrinho
  // relido desmonta o resumo). Com o texto velho na região, o mesmo valor dito de novo não
  // mudaria o DOM: o leitor ficaria calado.
  test('a página deixa de estar pronta: a região esvazia, e o Total de antes, de volta por ação do cliente, é dito de novo', () => {
    const { rerender } = render(
      <CheckoutSummary lines={LINES} shipping={PAC} method={null} ready />,
    )
    rerender(<CheckoutSummary lines={LINES} shipping={SEDEX} method={null} ready />)
    expect(flat(region().textContent)).toBe(`Total: ${priceText({ cents: 13500 })}`)

    rerender(<CheckoutSummary lines={LINES} shipping={SEDEX} method={null} ready={false} />)
    expect(region().textContent).toBe('')

    // pronta de novo, com outro frete: é a base nova, nada é dito
    rerender(<CheckoutSummary lines={LINES} shipping={PAC} method={null} ready />)
    expect(region().textContent).toBe('')
    const spoken = watch(region())

    rerender(<CheckoutSummary lines={LINES} shipping={SEDEX} method={null} ready />)
    expect(flat(region().textContent)).toBe(`Total: ${priceText({ cents: 13500 })}`)
    expect(spoken()).toBe(1)
  })
})
