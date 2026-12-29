import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { CheckoutStateProvider } from '@/components/Checkout/CheckoutState'
import { DeliveryStep } from '@/components/Checkout/DeliveryStep'
import { DELIVERY_COPY } from '@/components/Checkout/deliveryCopy'
import type { CartLineData } from '@/lib/cart/lines'

/**
 * Etapa 11, tarefa 13D1: a montagem da tela da Entrega (spec "Telas" 11–14). A
 * guarda é falsa (cada teste diz o estado) e o formulário também: aqui se prova
 * o que a tela monta em cada estado e o caminho do frete até o resumo; o
 * formulário de verdade na página fica no e2e.
 */

type Shipping = { name: string; cents: number } | null
type Guard = {
  status: 'checking' | 'ready' | 'error' | 'joinFailed' | 'sessionEnded'
  lines: CartLineData[]
  signingIn?: boolean
  reread?: () => Promise<void>
  retryJoin?: () => void
  joinRetrying?: boolean
}

const guard = vi.hoisted(() => ({
  current: { status: 'checking', lines: [] } as Guard,
  steps: [] as string[],
}))
vi.mock('@/components/Checkout/useCheckoutGuard', () => ({
  useCheckoutGuard: (step: string) => {
    guard.steps.push(step)
    return guard.current
  },
}))

/** A sessão (D-0036): logada por padrão; `null` = sem login, `undefined` = ainda conferindo. */
const auth = vi.hoisted(() => ({
  user: { id: 9, email: 'cliente@exemplo.com.br' } as
    { id: number; email: string } | null | undefined,
}))
vi.mock('@/providers/Auth', () => ({ useAuth: () => auth }))

/** O bloco da conta falso: diz para onde a página volta depois de entrar. */
vi.mock('@/components/Account/AccountGate', () => ({
  AccountGate: ({ redirect, intro }: { redirect: string; intro?: string }) => (
    <section aria-label="Bloco da conta" data-redirect={redirect} data-intro={intro} />
  ),
}))

/**
 * O que o formulário falso recebeu: as linhas de cada montagem, cada
 * `onShippingChange` e o `onQuotingChange` (a cotação de um CEP novo roda ou não).
 * Ele avisa que restaurou os dados salvos (`onRestored`) ao montar, como o de
 * verdade sem CEP salvo; com `holdRestore`, só quando o teste chamar `restore`
 * (a 1ª cotação do CEP salvo respondeu).
 */
const form = vi.hoisted(() => ({
  mounts: [] as CartLineData[][],
  callbacks: [] as unknown[],
  emit: null as ((shipping: Shipping) => void) | null,
  quoting: null as ((quoting: boolean) => void) | null,
  holdRestore: false,
  restore: null as (() => void) | null,
  stale: undefined as (() => Promise<void>) | undefined,
}))
vi.mock('@/components/Checkout/DeliveryForm', async () => {
  const { useEffect, useState } = await import('react')
  function FakeDeliveryForm({
    lines,
    onStaleItems,
    onShippingChange,
    onQuotingChange,
    onRestored,
  }: {
    lines: CartLineData[]
    onStaleItems?: () => Promise<void>
    onShippingChange?: (shipping: Shipping) => void
    onQuotingChange?: (quoting: boolean) => void
    onRestored?: () => void
  }) {
    // as linhas que o formulário recebeu ao nascer, uma vez por montagem
    const [initial] = useState(lines)
    useEffect(() => {
      form.mounts.push(initial)
    }, [initial])
    form.callbacks.push(onShippingChange)
    form.emit = onShippingChange ?? null
    form.quoting = onQuotingChange ?? null
    form.restore = onRestored ?? null
    form.stale = onStaleItems
    useEffect(() => {
      if (!form.holdRestore) onRestored?.()
    }, [onRestored])
    return <form aria-label="Formulário da Entrega" />
  }
  return { DeliveryForm: FakeDeliveryForm }
})

const VELA: CartLineData = {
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
}
const LINES = [VELA]
const PAC = { name: 'Correios PAC', cents: 2490 }
const SEDEX = { name: 'Correios SEDEX', cents: 3450 }

/** A tela sob o estado do checkout (o do layout; o foco no `h1` ao trocar de tela o lê). */
const renderStep = () => render(<DeliveryStep />, { wrapper: CheckoutStateProvider })

const summary = () => screen.queryByRole('complementary', { name: 'Resumo do pedido' })
const deliveryForm = () => screen.queryByRole('form', { name: 'Formulário da Entrega' })
const skeleton = () => document.querySelector('[data-slot="delivery-skeleton"]')
const gate = () => screen.queryByRole('region', { name: 'Bloco da conta' })
/** "Entrega …" da linha de valores do resumo (rótulo e valor são irmãos no `p`). */
const shippingRow = () =>
  Array.from(within(summary()!).getByText('Entrega').parentElement!.children)
    .map((child) => (child.textContent ?? '').replace(/\s+/g, ' ').trim())
    .join(' ')

beforeEach(() => {
  auth.user = { id: 9, email: 'cliente@exemplo.com.br' }
  guard.current = { status: 'checking', lines: [] }
  guard.steps = []
  form.mounts = []
  form.callbacks = []
  form.emit = null
  form.quoting = null
  form.holdRestore = false
  form.restore = null
})

afterEach(cleanup)

describe('DeliveryStep — moldura', () => {
  test('pede a guarda da Entrega; etapas com a Entrega atual e o h1 em todos os estados', () => {
    for (const status of ['checking', 'error', 'ready'] as const) {
      guard.current = { status, lines: status === 'ready' ? LINES : [] }
      renderStep()
      const steps = screen.getByRole('navigation', { name: 'Etapas da compra' })
      expect(steps.querySelector('[aria-current="step"]')?.textContent).toMatch(/Entrega/)
      expect(screen.getByRole('heading', { level: 1, name: 'Entrega' })).toBeTruthy()
      cleanup()
    }
    expect(new Set(guard.steps)).toEqual(new Set(['entrega']))
  })
})

describe('DeliveryStep — pela guarda', () => {
  test('checking: o esqueleto anuncia "Carregando…" e o formulário nunca monta', async () => {
    renderStep()
    expect(skeleton()).toBeTruthy()
    // os blocos são decorativos; só o anúncio fala
    expect(skeleton()!.querySelector('[aria-hidden="true"]')).toBeTruthy()
    const status = within(skeleton() as HTMLElement).getByRole('status')
    await waitFor(() => expect(status.textContent).toBe('Carregando…'))
    expect(deliveryForm()).toBeNull()
    expect(form.mounts).toEqual([])
    expect(summary()).toBeNull()
  })

  // e2e do PC (P-1174): o formulário só monta com login, e com ele o e-mail traz a dica da conta;
  // sem a dica no esqueleto, a página pulava uma linha ao chegar.
  test('o esqueleto guarda a linha da dica do e-mail da conta', () => {
    renderStep()
    expect(skeleton()!.textContent).toContain(DELIVERY_COPY.accountHint)
  })

  test('error: o aviso do carrinho que não chegou, dito ao leitor de tela, sem formulário nem resumo', async () => {
    guard.current = { status: 'error', lines: [] }
    renderStep()
    const title = 'Não foi possível carregar o seu carrinho.'
    expect(screen.getByRole('heading', { name: title })).toBeTruthy()
    // O aviso entra no lugar do esqueleto sem ação do cliente: a região viva o diz (WCAG 4.1.3).
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe(title))
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeTruthy()
    expect(deliveryForm()).toBeNull()
    expect(summary()).toBeNull()
    expect(skeleton()).toBeNull()
    expect(form.mounts).toEqual([])
  })

  test('joinFailed: o aviso do carrinho que não entrou na conta, dito ao leitor de tela, com o "Tentar de novo"; sem formulário, resumo nem bloco da conta', async () => {
    const retryJoin = vi.fn()
    guard.current = { status: 'joinFailed', lines: [], retryJoin, joinRetrying: false }
    const view = renderStep()
    const title =
      'Não conseguimos levar agora para o carrinho da sua conta os itens que você escolheu antes de entrar.'
    expect(screen.getByRole('heading', { name: title })).toBeTruthy()
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe(title))
    expect(deliveryForm()).toBeNull()
    expect(summary()).toBeNull()
    expect(skeleton()).toBeNull()
    expect(gate()).toBeNull()
    expect(form.mounts).toEqual([])
    const retry = screen.getByRole('button', { name: 'Tentar de novo' })
    retry.focus()
    fireEvent.click(retry)
    expect(retryJoin).toHaveBeenCalledTimes(1)
    // Enquanto tenta: a tela no lugar, o botão ocupado e com o foco (nunca o `<body>`), e o
    // leitor de tela ouve "Carregando…"; a falha que se repete é dita de novo.
    guard.current = { status: 'joinFailed', lines: [], retryJoin, joinRetrying: true }
    view.rerender(<DeliveryStep />)
    expect(screen.getByRole('heading', { name: title })).toBeTruthy()
    expect(retry.getAttribute('aria-busy')).toBe('true')
    expect(document.activeElement).toBe(retry)
    fireEvent.click(retry)
    expect(retryJoin).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Carregando…'))
    guard.current = { status: 'joinFailed', lines: [], retryJoin, joinRetrying: false }
    view.rerender(<DeliveryStep />)
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe(title))
    expect(retry.getAttribute('aria-busy')).toBeNull()
    expect(document.activeElement).toBe(retry)
  })

  test('joinFailed que dá lugar à etapa com o foco no "Tentar de novo": o foco vai ao título, nunca ao `<body>`', () => {
    guard.current = { status: 'joinFailed', lines: [], retryJoin: vi.fn(), joinRetrying: false }
    const view = renderStep()
    screen.getByRole('button', { name: 'Tentar de novo' }).focus()
    guard.current = { status: 'ready', lines: LINES }
    view.rerender(<DeliveryStep />)
    expect(deliveryForm()).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Entrega' }))
  })

  test('joinFailed que dá lugar à etapa com o foco em outro lugar: o foco não se move', () => {
    guard.current = { status: 'joinFailed', lines: [], retryJoin: vi.fn(), joinRetrying: false }
    const view = renderStep()
    const before = document.activeElement
    guard.current = { status: 'ready', lines: LINES }
    view.rerender(<DeliveryStep />)
    expect(deliveryForm()).toBeTruthy()
    expect(document.activeElement).toBe(before)
  })

  test('ready: formulário e resumo (um só), sem esqueleto', () => {
    guard.current = { status: 'ready', lines: LINES }
    renderStep()
    expect(deliveryForm()).toBeTruthy()
    expect(screen.getAllByRole('complementary', { name: 'Resumo do pedido' })).toHaveLength(1)
    // as linhas da guarda, com o produto delas
    expect(within(summary()!).getAllByRole('listitem')).toHaveLength(LINES.length)
    expect(within(summary()!).getAllByRole('listitem')[0]!.textContent).toContain('Vela de 7 dias')
    expect(skeleton()).toBeNull()
  })

  test('de checking a ready: o formulário monta uma vez só, já com as linhas da guarda', () => {
    const { rerender } = renderStep()
    expect(form.mounts).toEqual([])
    guard.current = { status: 'ready', lines: LINES }
    rerender(<DeliveryStep />)
    expect(form.mounts).toEqual([LINES])
  })

  test('no DOM o resumo vem antes do formulário (no celular ele fica acima)', () => {
    guard.current = { status: 'ready', lines: LINES }
    renderStep()
    const position = summary()!.compareDocumentPosition(deliveryForm()!)
    expect(position & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

// Só compra quem tem conta (D-0036, passo 3.6.3): sem login, o bloco da conta no lugar do
// formulário; o formulário nunca monta (ele leria o e-mail e o endereço salvos da aba).
describe('DeliveryStep — a conta', () => {
  test('sem login: o bloco da conta (volta à Entrega) e o resumo; sem formulário', () => {
    auth.user = null
    guard.current = { status: 'ready', lines: LINES }
    renderStep()
    expect(gate()?.getAttribute('data-redirect')).toBe('/checkout/entrega')
    expect(deliveryForm()).toBeNull()
    expect(form.mounts).toEqual([])
    expect(within(summary()!).getAllByRole('listitem')).toHaveLength(LINES.length)
    expect(skeleton()).toBeNull()
    // no DOM o resumo vem antes, como com o formulário
    expect(
      summary()!.compareDocumentPosition(gate()!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  })

  // A sessão acabou e a página recarregou: os itens seguem na conta, e a tela pede para entrar
  // de novo, nunca "Seu carrinho está vazio".
  test('sessionEnded: o bloco da conta com o aviso da sessão, dito ao leitor de tela; sem resumo nem formulário', async () => {
    const notice = 'A sua sessão terminou. Entre de novo para continuar a compra.'
    auth.user = null
    guard.current = { status: 'sessionEnded', lines: [] }
    const view = renderStep()
    expect(gate()?.getAttribute('data-redirect')).toBe('/checkout/entrega')
    expect(gate()?.getAttribute('data-intro')).toBe(notice)
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe(notice))
    expect(summary()).toBeNull()
    expect(deliveryForm()).toBeNull()
    expect(skeleton()).toBeNull()
    expect(form.mounts).toEqual([])
    // Entrou pelo bloco: ele fica no lugar até a página abrir de novo.
    auth.user = { id: 9, email: 'cliente@exemplo.com.br' }
    view.rerender(<DeliveryStep />)
    expect(gate()?.getAttribute('data-intro')).toBe(notice)
    expect(deliveryForm()).toBeNull()
  })

  test('sessão ainda conferida: o esqueleto, sem bloco da conta nem formulário', () => {
    auth.user = undefined
    guard.current = { status: 'ready', lines: LINES }
    renderStep()
    expect(skeleton()).toBeTruthy()
    expect(gate()).toBeNull()
    expect(deliveryForm()).toBeNull()
    expect(summary()).toBeNull()
  })

  // A conta entrou pelo bloco (a guarda diz `signingIn`): até a página abrir de novo, o bloco
  // fica, e o formulário não monta (leria o carrinho que a junção está esvaziando).
  test('entrou pelo bloco: o bloco fica até a recarga, sem formulário', () => {
    guard.current = { status: 'ready', lines: LINES, signingIn: true }
    renderStep()
    expect(gate()).toBeTruthy()
    expect(deliveryForm()).toBeNull()
    expect(form.mounts).toEqual([])
  })

  test('outra conta com a tela aberta: outro formulário, e o frete da anterior sai do resumo', () => {
    guard.current = { status: 'ready', lines: LINES }
    const { rerender } = renderStep()
    act(() => form.emit!({ name: 'Correios PAC', cents: 1890 }))
    expect(shippingRow()).toContain('Correios PAC')
    auth.user = null
    rerender(<DeliveryStep />)
    expect(shippingRow()).toBe('Entrega A escolher')
    auth.user = { id: 9, email: 'cliente@exemplo.com.br' }
    rerender(<DeliveryStep />)
    const mounted = form.mounts.length
    auth.user = { id: 10, email: 'outra@exemplo.com.br' }
    rerender(<DeliveryStep />)
    expect(form.mounts.length).toBe(mounted + 1)
  })

  test('com login: o formulário, sem bloco da conta', () => {
    guard.current = { status: 'ready', lines: LINES }
    renderStep()
    expect(deliveryForm()).toBeTruthy()
    expect(gate()).toBeNull()
  })

  test('sem login, a guarda conferindo ou com erro: o esqueleto ou o aviso, sem bloco da conta', () => {
    auth.user = null
    renderStep()
    expect(skeleton()).toBeTruthy()
    expect(gate()).toBeNull()
    cleanup()
    guard.current = { status: 'error', lines: [] }
    renderStep()
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeTruthy()
    expect(gate()).toBeNull()
  })

  // Sem formulário não há frete a restaurar: o resumo já está pronto, e o Total que muda
  // depois (o carrinho mudou) é dito.
  test('sem login, o resumo está pronto: a mudança do Total é anunciada', () => {
    auth.user = null
    guard.current = { status: 'ready', lines: LINES }
    const { rerender } = renderStep()
    const announcer = document.querySelector('[data-slot="checkout-total-announcer"]')!
    expect(announcer.textContent).toBe('')
    guard.current = { status: 'ready', lines: [{ ...VELA, quantity: 1, lineCents: 3000 }] }
    rerender(<DeliveryStep />)
    expect(announcer.textContent).toMatch(/^Total: R\$\s30,00$/)
  })
})

describe('DeliveryStep — frete no resumo', () => {
  // P-1118: o frete que recusa os itens relê o carrinho pela guarda (o `useCartActions` da tela).
  test('o formulário recebe a releitura do carrinho da guarda (`onStaleItems`)', () => {
    const reread = vi.fn(async () => undefined)
    guard.current = { status: 'ready', lines: LINES, reread }
    renderStep()
    expect(form.stale).toBe(reread)
  })

  test('a escolha do frete chega ao resumo; null volta a "A escolher"', () => {
    guard.current = { status: 'ready', lines: LINES }
    renderStep()
    expect(shippingRow()).toBe('Entrega A escolher')

    act(() => form.emit!(PAC))
    expect(shippingRow()).toMatch(/^Entrega Correios PAC R\$\s24,90$/)

    act(() => form.emit!(null))
    expect(shippingRow()).toBe('Entrega A escolher')
  })

  test('o resumo está pronto (`ready`): a mudança do Total é anunciada', () => {
    guard.current = { status: 'ready', lines: LINES }
    renderStep()
    const announcer = document.querySelector('[data-slot="checkout-total-announcer"]')!
    expect(announcer.textContent).toBe('')
    act(() => form.emit!(PAC))
    // 6000 + 2490
    expect(announcer.textContent).toMatch(/^Total: R\$\s84,90$/)
  })

  // WCAG 4.1.3: o frete salvo (do `/carrinho` ou do "Alterar") volta sozinho depois de a
  // tela montar; só o que o cliente muda depois disso é dito.
  test('o frete restaurado depois de montar não é anunciado; a troca do cliente depois é', () => {
    guard.current = { status: 'ready', lines: LINES }
    form.holdRestore = true
    renderStep()
    const announcer = document.querySelector('[data-slot="checkout-total-announcer"]')!

    // a 1ª cotação do CEP salvo respondeu: o serviço guardado é marcado
    act(() => form.emit!(PAC))
    expect(shippingRow()).toMatch(/^Entrega Correios PAC R\$\s24,90$/)
    expect(announcer.textContent).toBe('')
    act(() => form.restore!())
    expect(announcer.textContent).toBe('')

    // o cliente troca o serviço: 6000 + 3450
    act(() => form.emit!(SEDEX))
    expect(announcer.textContent).toMatch(/^Total: R\$\s94,50$/)
  })

  // Rodada 11B: SEDEX marcado, o cliente troca o CEP. O formulário avisa que a cotação roda
  // e tira o frete na mesma rodada; o Total sem frete desse meio não é dito.
  test('durante a cotação de um CEP novo o Total do meio não é anunciado; o final é, uma vez', () => {
    guard.current = { status: 'ready', lines: LINES }
    renderStep()
    const announcer = document.querySelector('[data-slot="checkout-total-announcer"]')!
    act(() => form.emit!(SEDEX))
    expect(announcer.textContent).toMatch(/^Total: R\$\s94,50$/)

    act(() => {
      form.quoting?.(true)
      form.emit!(null)
    })
    // à vista como sempre; o leitor não ouve o Total sem frete (60,00)
    expect(shippingRow()).toBe('Entrega A escolher')
    expect(announcer.textContent).toMatch(/^Total: R\$\s94,50$/)

    // a cotação respondeu: o SEDEX segue marcado, mais caro (6000 + 3990)
    act(() => {
      form.quoting?.(false)
      form.emit!({ ...SEDEX, cents: 3990 })
    })
    expect(announcer.textContent).toMatch(/^Total: R\$\s99,90$/)
  })

  test('o formulário recebe sempre a mesma função (sem uma nova a cada render)', () => {
    guard.current = { status: 'ready', lines: LINES }
    renderStep()
    act(() => form.emit!(PAC))
    act(() => form.emit!(null))
    expect(form.callbacks.length).toBeGreaterThan(1)
    expect(new Set(form.callbacks).size).toBe(1)
    expect(typeof form.callbacks[0]).toBe('function')
  })
})
