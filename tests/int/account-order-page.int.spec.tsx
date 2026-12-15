import { cleanup, render, screen, within } from '@testing-library/react'
import type { ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import type { MyOrder } from '@/lib/order/read'

import { axeViolations } from '../helpers/axe'

/**
 * A tela do pedido (parte 5 do checkout, passo 8): só o que `getMyOrder` devolve (a leitura e o
 * filtro pela conta estão provados em `order-read.int.spec.ts`). O endereço é o código; pedido
 * que não é da conta = 404; falha do banco = tela de erro (P-1315). Sem acesso por chave
 * (P-1178, P-1313, P-1314). Limpa ao imprimir (a marca `data-imprimir-pedido`; a regra é do
 * globals.css, conferida no e2e).
 */
const state = vi.hoisted(() => ({
  back: [] as string[],
  get: vi.fn<(payload: unknown, userId: number, ref: string) => Promise<unknown>>(),
}))

vi.mock('@/components/Account/pageSetup', () => ({
  signedInOrLogin: async (back: string) => {
    state.back.push(back)
    return { payload: { fake: true }, user: { id: 42 } }
  },
}))
vi.mock('@/lib/order/read', () => ({ getMyOrder: state.get }))
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
  useRouter: () => ({ refresh: vi.fn() }),
}))
// O contato lê o global do rodapé (cache do Next): aqui, só a marca de que apareceu.
vi.mock('@/components/Orders/OrderContact', () => ({
  OrderContact: () => <p>contato da loja</p>,
}))

const { default: OrderPage, generateMetadata } =
  await import('@/app/(app)/(account)/orders/[id]/page')

const ORDER: MyOrder = {
  ref: 'K7P-2Q9M',
  createdAt: '2026-12-01T12:00:00.000Z',
  situation: { key: 'paid', label: 'Pagamento aprovado', canWithdraw: true, showContact: false },
  desistencia: null,
  itens: [
    {
      title: 'Vela de sete dias',
      variante: 'Cor: Branca',
      quantity: 2,
      unitCents: 5000,
      lineCents: 10000,
      href: '/produto/vela?variacao=branca',
      photo: null,
      categoryIcon: null,
    },
    {
      title: 'Produto que saiu da loja',
      variante: null,
      quantity: 1,
      unitCents: 2000,
      lineCents: 2000,
      href: null,
      photo: null,
      categoryIcon: null,
    },
  ],
  valores: { itensCents: 12000, freteCents: 2350, descontoCents: 500, totalCents: 13850 },
  totalCents: 13850,
  entrega: {
    postalCode: '01310100',
    street: 'Avenida Paulista',
    number: '1000',
    complement: 'Apto 12',
    district: 'Bela Vista',
    city: 'São Paulo',
    state: 'SP',
    recipient: 'Ana Souza',
    reference: 'Perto do metrô',
  },
  frete: { servico: 'sedex', prazo: { prazoMin: 2, prazoMax: 4, chegaAte: '2026-12-07' } },
  pagamento: { forma: 'pix', parcelas: null, pagoCents: 13850 },
}

const open = (id: string) => OrderPage({ params: Promise.resolve({ id }) })
const text = () => document.body.textContent ?? ''
/** O texto do item sem a foto (decorativa: aria-hidden; o substituto repete o nome). */
const itemText = (li: HTMLElement) => {
  const copy = li.cloneNode(true) as HTMLElement
  copy.querySelectorAll('[data-slot="store-image"]').forEach((node) => node.remove())
  return copy.textContent?.replace(/\s+/g, ' ')
}
const region = (name: string) => screen.getByRole('region', { name })
const rows = (name: string) =>
  within(region(name))
    .getAllByRole('term')
    .map((dt) => `${dt.textContent} ${dt.nextElementSibling?.textContent}`.replace(/\s+/g, ' '))

beforeEach(() => {
  state.back.length = 0
  state.get.mockReset()
})
afterEach(cleanup)

describe('tela do pedido', () => {
  test('o pedido pelo código: título, data, situação, itens, resumo e entrega', async () => {
    state.get.mockResolvedValue(ORDER)
    render((await open('K7P-2Q9M')) as ReactElement)
    expect(state.get).toHaveBeenCalledExactlyOnceWith({ fake: true }, 42, 'K7P-2Q9M')
    expect(state.back).toEqual(['/orders/K7P-2Q9M'])
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Pedido K7P-2Q9M')
    expect(text()).toContain('Feito em 1 de dezembro de 2026')
    expect(text()).toContain('Pagamento aprovado')
    expect(screen.getByRole('link', { name: 'Meus pedidos' }).getAttribute('href')).toBe('/orders')

    const items = within(region('Itens')).getAllByRole('listitem')
    expect(items.map(itemText)).toEqual([
      'Vela de sete diasCor: BrancaQuantidade: 2R$ 100,00',
      'Produto que saiu da lojaQuantidade: 1R$ 20,00',
    ])
    // O produto de agora: link com a variação; o que saiu da loja fica só com o nome gravado.
    expect(within(items[0]!).getByRole('link').getAttribute('href')).toBe(
      '/produto/vela?variacao=branca',
    )
    expect(within(items[1]!).queryByRole('link')).toBeNull()

    expect(rows('Resumo')).toEqual([
      'Subtotal R$ 120,00',
      'Entrega R$ 23,50',
      'Desconto Pix −menos R$ 5,00',
      'Total pago R$ 138,50',
      'Forma de pagamento Pix',
    ])

    const delivery = region('Entrega')
    expect(within(delivery).getByText('Para Ana Souza')).toBeTruthy()
    expect(delivery.textContent).toContain('Avenida Paulista, 1000, Apto 12')
    expect(delivery.textContent).toContain('Bela Vista, São Paulo/SP')
    expect(delivery.textContent).toContain('CEP 01310-100')
    expect(delivery.textContent).toContain('Referência: Perto do metrô')
    expect(delivery.textContent).toContain('Correios SEDEX')
    expect(delivery.textContent).toContain('2 a 4 dias úteis após a confirmação')
    expect(delivery.textContent).toMatch(/chega até seg\., 7 de dez\./)

    // A marca da impressão, que tira a moldura da loja.
    expect(document.querySelector('[data-imprimir-pedido]')).not.toBeNull()
  })

  test('cartão em 3x: a forma diz as parcelas; sem desconto, sem a linha dele', async () => {
    state.get.mockResolvedValue({
      ...ORDER,
      valores: { ...ORDER.valores!, descontoCents: 0, totalCents: 14350 },
      pagamento: { forma: 'card', parcelas: 3, pagoCents: 14350 },
    })
    render((await open('K7P-2Q9M')) as ReactElement)
    expect(rows('Resumo')).toEqual([
      'Subtotal R$ 120,00',
      'Entrega R$ 23,50',
      'Total pago R$ 143,50',
      'Forma de pagamento Cartão de crédito em 3x',
    ])
  })

  test('cartão com juros do Mercado Pago: a linha dos juros e o total que ela pagou', async () => {
    state.get.mockResolvedValue({
      ...ORDER,
      valores: { ...ORDER.valores!, descontoCents: 0, totalCents: 14350 },
      totalCents: 14350,
      pagamento: { forma: 'card', parcelas: 6, pagoCents: 15790 },
    })
    render((await open('K7P-2Q9M')) as ReactElement)
    expect(rows('Resumo')).toEqual([
      'Subtotal R$ 120,00',
      'Entrega R$ 23,50',
      'Juros do parcelamento R$ 14,40',
      'Total pago R$ 157,90',
      'Forma de pagamento Cartão de crédito em 6x',
    ])
  })

  test('desconto num pedido de cartão (dado torto): a linha não diz Pix', async () => {
    state.get.mockResolvedValue({
      ...ORDER,
      pagamento: { forma: 'card', parcelas: 1, pagoCents: 13850 },
    })
    render((await open('K7P-2Q9M')) as ReactElement)
    expect(rows('Resumo')).toEqual([
      'Subtotal R$ 120,00',
      'Entrega R$ 23,50',
      'Desconto −menos R$ 5,00',
      'Total pago R$ 138,50',
      'Forma de pagamento Cartão de crédito',
    ])
  })

  test('pedido antigo, sem o retrato completo: o que tem, sem conta nem entrega inventadas', async () => {
    state.get.mockResolvedValue({
      ...ORDER,
      itens: [{ ...ORDER.itens[1]!, title: null, unitCents: null, lineCents: null }],
      valores: null,
      totalCents: 990,
      entrega: null,
      frete: { servico: null, prazo: null },
      pagamento: { forma: null, parcelas: null, pagoCents: null },
    })
    render((await open('K7P-2Q9M')) as ReactElement)
    const item = within(region('Itens')).getByRole('listitem')
    expect(itemText(item)).toBe('Item do pedidoQuantidade: 1')
    expect(rows('Resumo')).toEqual(['Total pago R$ 9,90'])
    expect(screen.queryByRole('region', { name: 'Entrega' })).toBeNull()
  })

  test('desistir: o botão quando a situação deixa; fora da impressão', async () => {
    state.get.mockResolvedValue(ORDER)
    render((await open('K7P-2Q9M')) as ReactElement)
    const section = region('Desistir da compra')
    expect(within(section).getByRole('button', { name: 'Desistir da compra' })).toBeTruthy()
    expect(section.className).toContain('print:hidden')
  })

  test('desistência já pedida: a confirmação com a data e a hora de Brasília, sem o botão; fica na impressão', async () => {
    state.get.mockResolvedValue({
      ...ORDER,
      situation: {
        key: 'withdrawalRequested',
        label: 'Desistência recebida',
        canWithdraw: false,
        showContact: false,
      },
      desistencia: { em: '2026-12-15T14:32:00.000Z' },
    })
    render((await open('K7P-2Q9M')) as ReactElement)
    const section = region('Desistir da compra')
    expect(within(section).getByRole('status').textContent).toBe(
      'Desistência recebida em 15/12/2026 às 11:32.Vamos enviar a confirmação para o seu e-mail.',
    )
    expect(within(section).queryByRole('button')).toBeNull()
    expect(section.className).not.toContain('print:hidden')
  })

  test('estorno parcial ou contestação: o contato da loja no lugar do botão', async () => {
    state.get.mockResolvedValue({
      ...ORDER,
      situation: {
        key: 'chargedBack',
        label: 'Pagamento contestado',
        canWithdraw: false,
        showContact: true,
      },
    })
    render((await open('K7P-2Q9M')) as ReactElement)
    const section = region('Desistir da compra')
    expect(section.textContent).toContain('contato da loja')
    expect(within(section).queryByRole('button')).toBeNull()
  })

  test('devolvido, em análise ou cancelado: nada de desistir', async () => {
    for (const situation of [
      { key: 'refunded', label: 'Pagamento devolvido' },
      { key: 'inReview', label: 'Em análise pela loja' },
      { key: 'cancelled', label: 'Cancelado' },
    ] as const) {
      state.get.mockResolvedValue({
        ...ORDER,
        situation: { ...situation, canWithdraw: false, showContact: false },
      })
      render((await open('K7P-2Q9M')) as ReactElement)
      expect(screen.queryByRole('region', { name: 'Desistir da compra' })).toBeNull()
      cleanup()
    }
  })

  test('desistência pedida antes do estorno (ou da análise): a confirmação continua, sem o botão', async () => {
    for (const situation of [
      { key: 'refunded', label: 'Pagamento devolvido' },
      { key: 'inReview', label: 'Em análise pela loja' },
    ] as const) {
      state.get.mockResolvedValue({
        ...ORDER,
        situation: { ...situation, canWithdraw: false, showContact: false },
        desistencia: { em: '2026-12-15T14:32:00.000Z' },
      })
      render((await open('K7P-2Q9M')) as ReactElement)
      const section = region('Desistir da compra')
      expect(within(section).getByRole('status').textContent).toContain(
        'Desistência recebida em 15/12/2026 às 11:32.',
      )
      expect(within(section).queryByRole('button')).toBeNull()
      cleanup()
    }
  })

  test('pedido que não é da conta (ou não existe): 404', async () => {
    state.get.mockResolvedValue(null)
    await expect(open('ZZZ-ZZZZ')).rejects.toThrow('NEXT_NOT_FOUND')
  })

  test('falha do banco: a tela de erro, nunca 404 (P-1315)', async () => {
    state.get.mockRejectedValue(new Error('banco fora'))
    await expect(open('K7P-2Q9M')).rejects.toThrow('banco fora')
  })

  test('o título da aba é o código; endereço torto, "Meus pedidos"', async () => {
    expect(await generateMetadata({ params: Promise.resolve({ id: 'k7p-2q9m' }) })).toEqual({
      title: 'Pedido K7P-2Q9M',
    })
    expect(await generateMetadata({ params: Promise.resolve({ id: '<script>' }) })).toEqual({
      title: 'Meus pedidos',
    })
  })

  test('acessibilidade (axe)', async () => {
    state.get.mockResolvedValue(ORDER)
    const { container } = render((await open('K7P-2Q9M')) as ReactElement)
    expect(await axeViolations(container)).toEqual([])
  })
})
