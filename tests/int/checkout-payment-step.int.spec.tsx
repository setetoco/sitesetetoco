import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { OPEN_PIX_UNKNOWN, type OpenPixInput } from '@/components/Checkout/api'
import { CheckoutStateProvider } from '@/components/Checkout/CheckoutState'
import { PaymentStep } from '@/components/Checkout/PaymentStep'
import type { CartLineData } from '@/lib/cart/lines'
import type { CheckoutContact, CheckoutDelivery } from '@/lib/checkout/contract'
import { OPEN_PIX_CEILING_MS, OPEN_PIX_WAIT_MS } from '@/lib/checkout/deadline'
import { TURNSTILE_TEST_SITE_KEY } from '@/lib/turnstile'

import { axeViolations } from '../helpers/axe'
import { memoryStorage } from '../helpers/memoryStorage'

/**
 * Etapa 11, tarefa 14A: a tela do Pagamento sem cobrança (spec "Telas" 11, 12, 14
 * e 15; checkout-pagamento.html). A guarda é falsa (cada teste diz o estado); o
 * estado do checkout é o de verdade, lido do `sessionStorage` como no F5 (o CPF
 * não importa aqui: quem decide pelo CPF é a guarda). A página de verdade, com a
 * guarda de verdade, fica no e2e.
 */

type Guard = {
  status: 'checking' | 'ready' | 'error' | 'joinFailed'
  lines: CartLineData[]
  retryJoin?: () => void
  joinRetrying?: boolean
}
type PixReopen = 'checking' | 'available' | 'none' | 'limited'

/** A guarda falsa: o estado fixo do teste, ou o que `decide` disser pelo `pixReopen`. */
const guard = vi.hoisted(() => ({
  current: { status: 'checking', lines: [] } as Guard,
  decide: null as ((pixReopen: PixReopen) => Guard) | null,
  calls: [] as unknown[][],
}))
vi.mock('@/components/Checkout/useCheckoutGuard', () => ({
  useCheckoutGuard: (...args: unknown[]) => {
    guard.calls.push(args)
    const { pixReopen } = args[1] as { pixReopen: PixReopen }
    return guard.decide ? guard.decide(pixReopen) : guard.current
  },
}))

/**
 * A rota do Pix aberto (Tarefa 14B2): a tela pergunta ao montar. Por padrão não há
 * Pix aberto (`NONE`); o resto do cliente do pagamento é o de verdade.
 */
const openPix = vi.hoisted(() => vi.fn<(input: OpenPixInput) => Promise<unknown>>())
const NONE = { kind: 'none' } as const
vi.mock('@/components/Checkout/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/Checkout/api')>()),
  fetchOpenPix: openPix,
}))

/**
 * O painel do Pix (14B1) monta com o Pix marcado: o carrinho do plugin, o roteador e o
 * Turnstile são falsos aqui (o painel é testado em `checkout-pix-{generate,errors,wait}.int.spec.tsx`).
 */
vi.mock('@/providers/Auth', () => ({
  useAuth: () => ({ user: { id: 9, email: 'cliente@exemplo.com.br' }, setUser: vi.fn() }),
}))
vi.mock('@payloadcms/plugin-ecommerce/client/react', () => ({
  useCart: () => ({ cart: { id: 42 }, refreshCart: async () => undefined }),
}))
const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))
vi.mock('@/components/Checkout/useTurnstile', () => ({
  useTurnstile: () => ({
    getToken: async () => ({ token: null, reason: 'failed' }),
    container: { current: null },
  }),
}))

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

const CONTACT: CheckoutContact = { name: 'Maria da Silva', phone: '11987654321' }
const DELIVERY: CheckoutDelivery = {
  postalCode: '20040020',
  street: 'Avenida Rio Branco',
  number: '156',
  complement: 'Sala 3',
  district: 'Centro',
  city: 'Rio de Janeiro',
  state: 'RJ',
}
/** O PAC de R$ 24,90, de 5 a 7 dias úteis, chegando numa quinta-feira. */
const PAC = {
  service: 'pac',
  seenCents: 2490,
  minDays: 5,
  maxDays: 7,
  chegaAte: '2026-11-26',
} as const

/** O que a Entrega gravou ao continuar (o formato de `CheckoutState`). */
function deliverySaved(change: { delivery?: CheckoutDelivery; shipping?: object } = {}) {
  sessionStorage.setItem(
    'checkout',
    JSON.stringify({
      version: 3,
      account: 9,
      email: 'maria@exemplo.com',
      contact: CONTACT,
      delivery: DELIVERY,
      shipping: PAC,
      ...change,
    }),
  )
}

/** Deixa as promessas pendentes (a rota do Pix aberto) terminarem. */
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)))

/** A tela montada, já com a resposta da rota do Pix aberto (por padrão, nenhum). */
async function renderStep() {
  const view = render(
    <CheckoutStateProvider>
      <PaymentStep turnstileSiteKey={TURNSTILE_TEST_SITE_KEY} mercadoPagoPublicKey="" />
    </CheckoutStateProvider>,
  )
  await settle()
  return view
}

const summary = () => screen.queryByRole('complementary', { name: 'Resumo do pedido' })
const skeleton = () => document.querySelector('[data-slot="payment-skeleton"]')
const recap = () => document.querySelector<HTMLElement>('[data-slot="delivery-recap"]')
const methods = () => screen.queryByRole('radiogroup', { name: 'Forma de pagamento' })
const radio = (name: string) => within(methods()!).getByRole('radio', { name })
/** O texto de cada linha do resumo da Entrega, sem espaços repetidos. */
const recapLines = () =>
  Array.from(recap()!.querySelectorAll('p')).map((line) =>
    (line.textContent ?? '').replace(/\s+/g, ' ').trim(),
  )
/** "Rótulo valor" de cada linha de valores do resumo do pedido (Subtotal, Entrega, …). */
const summaryValues = () =>
  within(summary()!)
    .getAllByText(/^(Subtotal|Entrega|Desconto Pix|Total)$/)
    .map((label) =>
      Array.from(label.parentElement!.children)
        .map((child) => child.textContent ?? '')
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim(),
    )

beforeEach(() => {
  vi.stubGlobal('sessionStorage', memoryStorage())
  vi.stubGlobal('localStorage', memoryStorage())
  guard.current = { status: 'checking', lines: [] }
  guard.decide = null
  guard.calls = []
  openPix.mockReset()
  openPix.mockResolvedValue(NONE)
  router.push.mockReset()
  router.replace.mockReset()
  deliverySaved()
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('PaymentStep — moldura', () => {
  test('pede a guarda do Pagamento (Pix reabrível pela rota); etapas e h1 em todos os estados', async () => {
    for (const status of ['checking', 'error', 'ready'] as const) {
      guard.current = { status, lines: status === 'ready' ? LINES : [] }
      await renderStep()
      const steps = screen.getByRole('navigation', { name: 'Etapas da compra' })
      expect(steps.querySelector('[aria-current="step"]')?.textContent).toMatch(/Pagamento/)
      expect(screen.getByRole('heading', { level: 1, name: 'Pagamento' })).toBeTruthy()
      cleanup()
    }
    expect(guard.calls.length).toBeGreaterThan(0)
    // `checking` até a rota do Pix aberto responder; sem Pix aberto, `none` (Tarefa 14B2).
    // Sem código Pix nem tentativa sendo conferida: nenhum pagamento acompanhado (`paying`), salvo
    // enquanto a rota responde (ela pode mandar à Confirmação de um carrinho já comprado).
    for (const call of guard.calls) {
      const { pixReopen } = call[1] as { pixReopen: PixReopen }
      expect(call).toEqual([
        'pagamento',
        { pixReopen: expect.stringMatching(/^(checking|none)$/), paying: pixReopen === 'checking' },
      ])
    }
    expect(guard.calls[0]).toEqual(['pagamento', { pixReopen: 'checking', paying: true }])
    expect(guard.calls.at(-1)).toEqual(['pagamento', { pixReopen: 'none', paying: false }])
  })
})

describe('PaymentStep — Pix aberto (reabrir ao montar, spec "Telas" 14)', () => {
  /** O Pix pendente que a rota devolve. */
  const PIX = {
    qrCode: '00020126580014BR.GOV.BCB.PIX0136codigo-aberto',
    qrCodeBase64: 'iVBORw0KGgoAAAANSUhEUg==',
    expiresAt: '2099-12-01T18:30:00.000Z',
    totalCents: 8190,
  }
  const lastReopen = () => (guard.calls.at(-1)![1] as { pixReopen: PixReopen }).pixReopen

  test('a rota é chamada antes de `ready`, sem CPF, sem e-mail e sem o segredo do convidado (P-1152), com o frete visto; a guarda recebe `checking` até a resposta', async () => {
    let answer!: (value: typeof NONE) => void
    openPix.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    localStorage.setItem('cart_secret', 'segredo-do-convidado')
    await renderStep()

    expect(openPix).toHaveBeenCalledTimes(1)
    expect(openPix.mock.calls[0]![0]).toEqual({
      cartID: 42,
      contact: CONTACT,
      delivery: DELIVERY,
      shipping: { service: 'pac', seenCents: 2490, seenMaxDays: PAC.maxDays },
    })
    expect(lastReopen()).toBe('checking')
    expect(skeleton()).toBeTruthy()

    await act(async () => answer(NONE))
    expect(lastReopen()).toBe('none')
    expect(openPix).toHaveBeenCalledTimes(1)
  })

  test('Pix aberto: abre sem CPF, com o Pix marcado, o código e a validade; o foco fica onde estava', async () => {
    // a guarda de verdade sem o CPF: espera com `checking`, abre com `available`
    guard.decide = (pixReopen) =>
      pixReopen === 'available'
        ? { status: 'ready', lines: LINES }
        : { status: 'checking', lines: [] }
    openPix.mockResolvedValue({ kind: 'open', reference: 'ref-aberta', pix: PIX })
    await renderStep()

    expect(lastReopen()).toBe('available')
    expect((radio('Pix') as HTMLInputElement).checked).toBe(true)
    const code = within(methods()!).getByRole('textbox', { name: 'Código Pix copia e cola' })
    expect((code as HTMLInputElement).value).toBe(PIX.qrCode)
    expect(
      within(methods()!).getByRole('img', { name: /^QR Code do Pix de R\$\s81,90$/ }),
    ).toBeTruthy()
    // reaberto, falta menos que a duração cheia: só o "Vale até" (item 2.5 da auditoria)
    expect(methods()!.textContent).not.toContain('vale por')
    expect(methods()!.textContent).toContain('Vale até')
    expect(within(methods()!).queryByRole('button', { name: 'Gerar código Pix' })).toBeNull()
    // não foi o cliente quem gerou: o foco não pula para o "Copiar código"
    expect(document.activeElement).not.toBe(
      within(methods()!).getByRole('button', { name: 'Copiar código' }),
    )
  })

  // P-1213: o F5 nos 2 min da folga (vencido, mas talvez pago no último instante): a rota o
  // devolve, e a tela nunca mostra o código vencido; diz "venceu, se já pagou aparece aqui" e
  // segue conferindo pela folga (item 2.1).
  test.each([
    ['pelo relógio do aparelho', -60_000, false],
    // O servidor diz `vencido` e o aparelho, atrasado, ainda veria 1 min de validade.
    ['pelo servidor, com o relógio do aparelho atrasado', 60_000, true],
  ] as const)(
    'Pix aberto já vencido (F5 na folga) %s: nunca mostra o código; o "venceu, se já pagou" no lugar',
    async (_, offsetMs, overdue) => {
      guard.decide = (pixReopen) =>
        pixReopen === 'available'
          ? { status: 'ready', lines: LINES }
          : { status: 'checking', lines: [] }
      const expiresAt = new Date(Date.now() + offsetMs).toISOString()
      openPix.mockResolvedValue({
        kind: 'open',
        reference: 'ref-vencida',
        pix: { ...PIX, expiresAt },
        ...(overdue ? { overdue: true } : {}),
      })
      // Qualquer instante com o código na tela conta, não só o fim.
      let codeSeen = false
      const observer = new MutationObserver(() => {
        if (document.querySelector('[aria-label="Código Pix copia e cola"], img[alt^="QR Code"]'))
          codeSeen = true
      })
      observer.observe(document.body, { childList: true, subtree: true })
      await renderStep()
      observer.disconnect()

      expect((radio('Pix') as HTMLInputElement).checked).toBe(true)
      expect(codeSeen).toBe(false)
      expect(methods()!.textContent).toContain(
        'Este código Pix venceu. Se você já pagou, a confirmação aparece aqui em instantes.',
      )
    },
  )

  // Re-revisão (07/12/2026): no F5 o Pix reaberto pode chegar antes do carrinho (guarda ainda
  // conferindo, sem linhas): o total vazio não é "outro total", e nada é cancelado.
  test('Pix aberto chega antes do carrinho (guarda conferindo, sem linhas): nada é cancelado', async () => {
    guard.current = { status: 'checking', lines: [] }
    openPix.mockResolvedValue({ kind: 'open', reference: 'ref-aberta', pix: PIX })
    await renderStep()

    expect(openPix).toHaveBeenCalledTimes(1)
  })

  // Decisão do dono (07/12/2026): o QR que cobra outro valor que o total do resumo não fica na
  // tela; o pedido de cancelamento vai à mesma rota, com o checkout de agora.
  test('Pix aberto com outro valor que o total do resumo: nenhum QR, a mensagem e "Confirmar"; o cancelamento pedido', async () => {
    guard.current = { status: 'ready', lines: LINES }
    openPix.mockResolvedValue({
      kind: 'open',
      reference: 'ref-aberta',
      pix: { ...PIX, totalCents: 7777 },
    })
    await renderStep()

    expect(within(methods()!).queryByRole('img')).toBeNull()
    expect(within(methods()!).getByRole('button', { name: 'Confirmar' })).toBeTruthy()
    expect(openPix).toHaveBeenCalledTimes(2)
  })

  // Decisão do dono (07/12/2026): o resumo mostra o prazo do Pix reaberto, não o da Entrega.
  test('Pix aberto com outro prazo: o resumo da Entrega mostra o prazo do Pix, e ele fica gravado', async () => {
    guard.current = { status: 'ready', lines: LINES }
    const days = { minDays: 8, maxDays: 11, chegaAte: '2026-12-16' }
    openPix.mockResolvedValue({ kind: 'open', reference: 'ref-aberta', pix: PIX, days })
    await renderStep()

    expect(recapLines()[2]).toBe('Correios PAC — 8 a 11 dias úteis · chega até qua., 16 de dez.')
    expect(JSON.parse(sessionStorage.getItem('checkout')!).shipping).toEqual({ ...PAC, ...days })
  })

  test('sem Pix aberto: a regra do CPF de hoje (`none`) e nada marcado', async () => {
    guard.current = { status: 'ready', lines: LINES }
    await renderStep()
    expect(lastReopen()).toBe('none')
    const radios = within(methods()!).getAllByRole('radio') as HTMLInputElement[]
    expect(radios.map((r) => r.checked)).toEqual([false, false])
  })

  test('com o CPF em memória (guarda `ready`), a tela espera a resposta no esqueleto', async () => {
    guard.current = { status: 'ready', lines: LINES }
    let answer!: (value: typeof NONE) => void
    openPix.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    await renderStep()
    expect(skeleton()).toBeTruthy()
    expect(methods()).toBeNull()
    await act(async () => answer(NONE))
    expect(skeleton()).toBeNull()
    expect(methods()).toBeTruthy()
  })

  // P-1128: o Pix desta tentativa foi pago (ou está em análise) no MP, talvez no instante em que
  // a rota o cancelava. Sem isto, a tela seguia sem Pix e o carrinho comprado saía: carrinho vazio.
  test('Pix pago ou em análise (`follow`): vai à Confirmação dele, sem mostrar as formas nem voltar à Entrega', async () => {
    guard.decide = (pixReopen) =>
      pixReopen === 'checking'
        ? { status: 'checking', lines: [] }
        : { status: 'ready', lines: LINES }
    openPix.mockResolvedValue({ kind: 'follow', reference: 'ref/paga' })
    await renderStep()

    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/checkout/confirmacao/ref%2Fpaga')
    expect(router.push).not.toHaveBeenCalled()
    // a guarda segue esperando (sem CPF, nada de mandar à Entrega) até a Confirmação abrir
    expect(lastReopen()).toBe('checking')
    expect(skeleton()).toBeTruthy()
    expect(methods()).toBeNull()
    // a rota pode ter acabado de criar o pedido: a guarda segura o carrinho comprado até lá
    expect((guard.calls.at(-1)![1] as { paying: boolean }).paying).toBe(true)
  })

  // A2 do item 5 da revisão da etapa 11: o carrinho comprado no app do banco enquanto a aba
  // recarregava. Sem isto, o vigia o tirava antes da resposta: o carrinho vazio, sem o pedido.
  test('enquanto a rota responde, a guarda segura o carrinho comprado (a resposta pode ser a Confirmação dele)', async () => {
    let answer!: (value: typeof NONE) => void
    openPix.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    await renderStep()
    expect(lastReopen()).toBe('checking')
    expect(guard.calls[0]).toEqual(['pagamento', { pixReopen: 'checking', paying: true }])
    expect((guard.calls.at(-1)![1] as { paying: boolean }).paying).toBe(true)
    await act(async () => answer(NONE))
    expect(guard.calls.at(-1)).toEqual(['pagamento', { pixReopen: 'none', paying: false }])
  })

  // D-0107: o cartão em análise há mais de 48 h não barra mais um pagamento novo (texto 2a do dono).
  test('cartão liberado (`released`): o aviso dele acima das formas, nada marcado, e a regra do CPF de hoje', async () => {
    guard.current = { status: 'ready', lines: LINES }
    openPix.mockResolvedValue({ kind: 'released' })
    await renderStep()
    expect(lastReopen()).toBe('none')
    const notice = document.querySelector('[data-slot="card-released"]')
    expect(notice?.textContent).toBe(
      'Seu pagamento com cartão ainda está em análise no Mercado Pago. Se pagar de outro jeito e os dois forem aprovados, devolvemos um deles.',
    )
    // acima da escolha da forma, dentro do cartão dela
    expect(
      notice!.compareDocumentPosition(methods()!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    const radios = within(methods()!).getAllByRole('radio') as HTMLInputElement[]
    expect(radios.map((r) => r.checked)).toEqual([false, false])
    // entra sem ação da cliente: a região viva o diz
    await settle()
    expect(
      Array.from(document.querySelectorAll('[role="status"]')).map((node) => node.textContent),
    ).toContain(notice!.textContent)
    expect(await axeViolations(methods()!.closest('section')!)).toEqual([])
  })

  test('sem cartão liberado (`none`): nenhum aviso dele', async () => {
    guard.current = { status: 'ready', lines: LINES }
    await renderStep()
    expect(document.querySelector('[data-slot="card-released"]')).toBeNull()
  })

  // P-1190: sem a reserva, o roteador que falha deixava a tela no esqueleto para sempre.
  test('`follow` e o roteador falha ao abrir a Confirmação → a Confirmação numa carga nova', async () => {
    guard.decide = (pixReopen) =>
      pixReopen === 'checking'
        ? { status: 'checking', lines: [] }
        : { status: 'ready', lines: LINES }
    openPix.mockResolvedValue({ kind: 'follow', reference: 'ref/paga' })
    router.replace.mockImplementationOnce(() => {
      throw new Error('roteador')
    })
    const replace = vi.fn()
    vi.stubGlobal('location', { ...window.location, replace })
    await renderStep()

    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/checkout/confirmacao/ref%2Fpaga')
    expect(replace).toHaveBeenCalledExactlyOnceWith('/checkout/confirmacao/ref%2Fpaga')
  })

  // P-1716: o 429 não diz se há Pix aberto. "Nenhum" mandaria à Entrega (sem CPF) ou deixaria
  // gerar um Pix novo, que cancela o QR que a cliente pode ter aberto no banco.
  describe('limite por IP (429)', () => {
    const LIMIT = 'Muitas tentativas seguidas. Aguarde alguns minutos e tente de novo.'
    const LIMITED = { kind: 'limited', message: LIMIT } as const
    const retry = () => screen.queryByRole('button', { name: 'Tentar de novo' })
    const choiceTitle = () =>
      screen.getByRole('heading', { level: 2, name: 'Como você quer pagar?' })

    test('a guarda recebe `limited` (sem CPF, não volta à Entrega); a frase e "Tentar de novo" no lugar das formas', async () => {
      guard.decide = (pixReopen) =>
        pixReopen === 'checking'
          ? { status: 'checking', lines: [] }
          : { status: 'ready', lines: LINES }
      openPix.mockResolvedValue(LIMITED)
      await renderStep()

      expect(lastReopen()).toBe('limited')
      expect(methods()).toBeNull()
      expect(screen.queryByRole('button', { name: 'Gerar código Pix' })).toBeNull()
      expect(choiceTitle()).toBeTruthy()
      expect(choiceTitle().closest('section')!.textContent).toContain(LIMIT)
      expect(retry()).toBeTruthy()
      // a frase entra no lugar do esqueleto sem ação do cliente: a região viva a diz uma vez
      await settle()
      expect(screen.getByRole('status').textContent).toBe(LIMIT)
      // o resto da tela segue: o resumo da Entrega e o do pedido
      expect(recap()).toBeTruthy()
      expect(summary()).toBeTruthy()
      expect(openPix).toHaveBeenCalledTimes(1)
      expect(await axeViolations(choiceTitle().closest('section')!)).toEqual([])
    })

    test('"Tentar de novo" pergunta de novo; sem Pix aberto agora, as formas, com o foco no título da escolha', async () => {
      guard.current = { status: 'ready', lines: LINES }
      openPix.mockResolvedValueOnce(LIMITED)
      await renderStep()
      fireEvent.click(retry()!)
      await settle()

      expect(openPix).toHaveBeenCalledTimes(2)
      expect(lastReopen()).toBe('none')
      expect(methods()).toBeTruthy()
      expect(retry()).toBeNull()
      expect(document.activeElement).toBe(choiceTitle())
    })

    test('"Tentar de novo" e o Pix aberto agora: abre, com o foco no título da escolha', async () => {
      guard.current = { status: 'ready', lines: LINES }
      openPix
        .mockResolvedValueOnce(LIMITED)
        .mockResolvedValueOnce({ kind: 'open', reference: 'ref-aberta', pix: PIX })
      await renderStep()
      fireEvent.click(retry()!)
      await settle()

      expect(lastReopen()).toBe('available')
      expect((radio('Pix') as HTMLInputElement).checked).toBe(true)
      expect(document.activeElement).toBe(choiceTitle())
    })

    test('"Tentar de novo" ainda no limite: a frase de novo, com o foco nela', async () => {
      guard.current = { status: 'ready', lines: LINES }
      openPix.mockResolvedValue(LIMITED)
      await renderStep()
      fireEvent.click(retry()!)
      await settle()

      expect(openPix).toHaveBeenCalledTimes(2)
      expect(lastReopen()).toBe('limited')
      expect(methods()).toBeNull()
      expect(document.activeElement?.textContent).toBe(LIMIT)
    })

    // P-1136: a recusa do pedido sem IP (503) também não diz se há Pix aberto; a frase é a dela.
    test('a frase vem da resposta: a do pedido sem IP no lugar da do limite', async () => {
      const NO_IP = 'Estamos com uma instabilidade. Tente de novo em alguns minutos.'
      guard.current = { status: 'ready', lines: LINES }
      openPix.mockResolvedValue({ kind: 'limited', message: NO_IP })
      await renderStep()
      await settle()

      expect(lastReopen()).toBe('limited')
      expect(methods()).toBeNull()
      expect(choiceTitle().closest('section')!.textContent).toContain(NO_IP)
      expect(choiceTitle().closest('section')!.textContent).not.toContain(LIMIT)
      expect(screen.getByRole('status').textContent).toBe(NO_IP)
    })

    test('sem o clique, o foco não vai à frase nem ao título (a 1ª resposta só é anunciada)', async () => {
      guard.current = { status: 'ready', lines: LINES }
      openPix.mockResolvedValue(LIMITED)
      await renderStep()
      expect(document.activeElement).not.toBe(choiceTitle())
      expect(document.activeElement?.textContent).not.toBe(LIMIT)
    })
  })

  describe('prazo da rota (temporizador falso)', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    })
    afterEach(() => {
      vi.useRealTimers()
    })

    const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
    /** A tela montada com a rota ainda sem resposta; devolve como responder e o sinal do pedido. */
    async function renderWaiting() {
      let answer!: (value: unknown) => void
      openPix.mockReturnValue(new Promise((resolve) => (answer = resolve)))
      render(
        <CheckoutStateProvider>
          <PaymentStep turnstileSiteKey={TURNSTILE_TEST_SITE_KEY} mercadoPagoPublicKey="" />
        </CheckoutStateProvider>,
      )
      await advance(0)
      const signal = (openPix.mock.calls[0] as unknown[])[1] as AbortSignal
      return { answer: (value: unknown) => act(async () => answer(value)), signal }
    }
    const checked = () =>
      (within(methods()!).getAllByRole('radio') as HTMLInputElement[]).map((r) => r.checked)

    test('`follow` e a Confirmação demora a abrir (rede lenta): passados os 10 s, a tela segue no esqueleto, sem as formas nem a Entrega', async () => {
      guard.decide = (pixReopen) =>
        pixReopen === 'checking'
          ? { status: 'checking', lines: [] }
          : { status: 'ready', lines: LINES }
      const { answer } = await renderWaiting()
      await answer({ kind: 'follow', reference: 'ref-paga' })
      await advance(60_000)
      expect(lastReopen()).toBe('checking')
      expect(skeleton()).toBeTruthy()
      expect(methods()).toBeNull()
      expect(router.replace).toHaveBeenCalledExactlyOnceWith('/checkout/confirmacao/ref-paga')
    })

    // A2: sem resposta no prazo, não se sabe se há Pix aberto. "Nenhum" mandaria à Entrega (sem
    // CPF) ou deixaria gerar um Pix novo, que cancela o QR aberto no banco.
    test('sem resposta no prazo (acima do teto da rota): não se sabe, a frase e "Tentar de novo"; o pedido é abortado e a resposta atrasada não muda nada', async () => {
      expect(OPEN_PIX_WAIT_MS).toBeGreaterThan(OPEN_PIX_CEILING_MS)
      guard.decide = (pixReopen) =>
        pixReopen === 'checking'
          ? { status: 'checking', lines: [] }
          : { status: 'ready', lines: LINES }
      const { answer, signal } = await renderWaiting()
      await advance(OPEN_PIX_WAIT_MS - 1)
      expect(skeleton()).toBeTruthy()
      expect(signal.aborted).toBe(false)

      await advance(1)
      expect(skeleton()).toBeNull()
      expect(lastReopen()).toBe('limited')
      expect(methods()).toBeNull()
      expect(screen.getByText(OPEN_PIX_UNKNOWN)).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeTruthy()
      expect(signal.aborted).toBe(true)

      // o Pix aberto que chega depois do prazo não marca o Pix nem troca a tela
      await answer({ kind: 'open', reference: 'ref-aberta', pix: PIX })
      expect(lastReopen()).toBe('limited')
      expect(methods()).toBeNull()
      expect(openPix).toHaveBeenCalledTimes(1)
    })

    test('resposta no prazo: o prazo é desfeito (o Pix reaberto segue na tela depois dos 10 s)', async () => {
      guard.decide = (pixReopen) =>
        pixReopen === 'available'
          ? { status: 'ready', lines: LINES }
          : { status: 'checking', lines: [] }
      const { answer, signal } = await renderWaiting()
      await advance(9_999)
      await answer({ kind: 'open', reference: 'ref-aberta', pix: PIX })
      expect(lastReopen()).toBe('available')
      expect(checked()).toEqual([true, false])

      await advance(60_000)
      expect(lastReopen()).toBe('available')
      expect(checked()).toEqual([true, false])
      expect(
        within(methods()!).getByRole('textbox', { name: 'Código Pix copia e cola' }),
      ).toBeTruthy()
      expect(signal.aborted).toBe(true) // só ao desmontar o pedido (a limpeza do efeito)
    })
  })

  test('Entrega incompleta: nenhuma chamada e `none` (a guarda manda à Entrega)', async () => {
    deliverySaved({ shipping: undefined })
    await renderStep()
    expect(openPix).not.toHaveBeenCalled()
    expect(lastReopen()).toBe('none')
  })
})

describe('PaymentStep — pela guarda', () => {
  test('checking: o esqueleto anuncia "Carregando…" uma vez; nada da tela pronta', async () => {
    await renderStep()
    expect(skeleton()).toBeTruthy()
    // os blocos são decorativos; só o anúncio fala
    expect(skeleton()!.querySelector('[aria-hidden="true"]')).toBeTruthy()
    const status = within(skeleton() as HTMLElement).getByRole('status')
    await waitFor(() => expect(status.textContent).toBe('Carregando…'))
    expect(screen.getAllByRole('status')).toHaveLength(1)
    expect(recap()).toBeNull()
    expect(methods()).toBeNull()
    expect(summary()).toBeNull()
    // nada focável dentro dele
    expect(within(skeleton() as HTMLElement).queryAllByRole('link')).toEqual([])
  })

  test('error: o aviso do carrinho que não chegou, sem a tela nem o esqueleto', async () => {
    guard.current = { status: 'error', lines: [] }
    await renderStep()
    // pelo título: o mesmo texto também entra na região viva (só para o leitor de tela)
    expect(
      screen.getByRole('heading', { name: 'Não foi possível carregar o seu carrinho.' }),
    ).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeTruthy()
    expect(recap()).toBeNull()
    expect(methods()).toBeNull()
    expect(summary()).toBeNull()
    expect(skeleton()).toBeNull()
  })

  test('joinFailed: o aviso do carrinho que não entrou na conta, com o "Tentar de novo", sem a tela nem o esqueleto', async () => {
    const retryJoin = vi.fn()
    guard.current = { status: 'joinFailed', lines: [], retryJoin, joinRetrying: false }
    await renderStep()
    expect(
      screen.getByRole('heading', {
        name: 'Não conseguimos levar agora para o carrinho da sua conta os itens que você escolheu antes de entrar.',
      }),
    ).toBeTruthy()
    expect(recap()).toBeNull()
    expect(methods()).toBeNull()
    expect(summary()).toBeNull()
    expect(skeleton()).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(retryJoin).toHaveBeenCalledTimes(1)
  })

  test('joinFailed que dá lugar à etapa com o foco no "Tentar de novo": o foco vai ao título, nunca ao `<body>`', async () => {
    guard.current = { status: 'joinFailed', lines: [], retryJoin: vi.fn(), joinRetrying: false }
    const view = await renderStep()
    screen.getByRole('button', { name: 'Tentar de novo' }).focus()
    guard.current = { status: 'ready', lines: LINES }
    view.rerender(
      <CheckoutStateProvider>
        <PaymentStep turnstileSiteKey={TURNSTILE_TEST_SITE_KEY} mercadoPagoPublicKey="" />
      </CheckoutStateProvider>,
    )
    await settle()
    expect(document.activeElement).toBe(
      screen.getByRole('heading', { level: 1, name: 'Pagamento' }),
    )
  })

  test('ready: o resumo da Entrega, a escolha da forma e o resumo do pedido (com as linhas da guarda)', async () => {
    guard.current = { status: 'ready', lines: LINES }
    await renderStep()
    expect(skeleton()).toBeNull()
    expect(recap()).toBeTruthy()
    expect(methods()).toBeTruthy()
    expect(screen.getAllByRole('complementary', { name: 'Resumo do pedido' })).toHaveLength(1)
    expect(within(summary()!).getAllByRole('listitem')).toHaveLength(LINES.length)
  })
})

describe('PaymentStep — resumo da Entrega', () => {
  beforeEach(() => {
    guard.current = { status: 'ready', lines: LINES }
  })

  test('nome, endereço, serviço e prazo da Entrega', async () => {
    await renderStep()
    expect(recapLines()).toEqual([
      'Entrega para Maria da Silva',
      'Avenida Rio Branco, 156, Sala 3 — Centro, Rio de Janeiro/RJ · CEP 20040-020',
      'Correios PAC — 5 a 7 dias úteis · chega até qui., 26 de nov.',
    ])
  })

  test('quem vai receber, se informado, é o nome; sem complemento e com o mesmo prazo nos dois dias', async () => {
    const { complement: _complement, ...noComplement } = DELIVERY
    deliverySaved({
      delivery: { ...noComplement, number: 'S/N', recipient: 'Ana Souza' },
      shipping: { ...PAC, service: 'sedex', seenCents: 3990, minDays: 3, maxDays: 3 },
    })
    await renderStep()
    expect(recapLines()).toEqual([
      'Entrega para Ana Souza',
      'Avenida Rio Branco, S/N — Centro, Rio de Janeiro/RJ · CEP 20040-020',
      'Correios SEDEX — 3 dias úteis · chega até qui., 26 de nov.',
    ])
  })

  test('"Alterar" leva à Entrega (que volta preenchida)', async () => {
    await renderStep()
    const change = within(recap()!).getByRole('link', { name: /^Alterar/ })
    expect(change.getAttribute('href')).toBe('/checkout/entrega')
    // o nome diz o que muda, sem perder o texto à vista (WCAG 2.5.3)
    expect(change.textContent?.replace(/\s+/g, ' ').trim()).toBe('Alterar entrega')
  })

  test('o frete visto na Entrega vai ao resumo do pedido', async () => {
    await renderStep()
    expect(summaryValues()).toEqual([
      expect.stringMatching(/^Subtotal R\$\s60,00$/),
      expect.stringMatching(/^Entrega Correios PAC R\$\s24,90$/),
      expect.stringMatching(/^Total R\$\s84,90$/),
    ])
  })
})

describe('PaymentStep — escolha da forma', () => {
  beforeEach(() => {
    guard.current = { status: 'ready', lines: LINES }
  })

  const description = (element: HTMLElement) =>
    (element.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()

  test('Pix e Cartão, nada marcado ao chegar', async () => {
    await renderStep()
    const radios = within(methods()!).getAllByRole('radio') as HTMLInputElement[]
    expect(radios.map((r) => r.checked)).toEqual([false, false])
    expect(radio('Pix')).toBeTruthy()
    expect(radio('Cartão de crédito')).toBeTruthy()
  })

  test('o símbolo do Pix, decorativo, antes do nome; o nome do rádio segue "Pix" e o Cartão não tem símbolo', async () => {
    await renderStep()
    const mark = (option: HTMLElement) =>
      option.closest('[data-slot="payment-method"]')!.querySelector('svg.text-marca-pix')
    const pix = mark(radio('Pix'))
    expect(pix?.getAttribute('aria-hidden')).toBe('true')
    // antes do nome, na mesma linha
    const name = document.getElementById(radio('Pix').getAttribute('aria-labelledby')!)!
    expect(pix!.nextElementSibling).toBe(name)
    expect(radio('Pix').getAttribute('aria-labelledby')).not.toContain(' ')
    expect(mark(radio('Cartão de crédito'))).toBeNull()
  })

  test('Pix diz o desconto nos produtos; Cartão, as parcelas da vitrine sobre o Total com frete', async () => {
    await renderStep()
    expect(description(radio('Pix'))).toBe(
      'Aprovação na hora, direto no app do seu banco 5% de desconto nos produtos',
    )
    // 6000 + 2490 = 8490 → 3 × 2830
    expect(description(radio('Cartão de crédito'))).toMatch(
      /^ou 3x de R\$\s28,30 sem juros no cartão \(total R\$\s84,90\)$/,
    )
  })

  test('Cartão sem parcelamento (Total abaixo de 2 parcelas mínimas): sem texto de parcelas', async () => {
    const cheap = { ...VELA, quantity: 1, unitCents: 400, lineCents: 400 }
    guard.current = { status: 'ready', lines: [cheap] }
    deliverySaved({ shipping: { ...PAC, seenCents: 500 } })
    await renderStep()
    expect(description(radio('Cartão de crédito'))).toBe('')
    expect(within(methods()!).queryByText(/sem juros/)).toBeNull()
  })

  test('marcar Pix: o resumo mostra "Desconto Pix" e o Total do Pix', async () => {
    await renderStep()
    act(() => fireEvent.click(radio('Pix')))
    expect((radio('Pix') as HTMLInputElement).checked).toBe(true)
    // desconto só nos produtos: 5% de 6000 = 300; Total 5700 + 2490
    expect(summaryValues()).toEqual([
      expect.stringMatching(/^Subtotal R\$\s60,00$/),
      expect.stringMatching(/^Entrega Correios PAC R\$\s24,90$/),
      expect.stringMatching(/^Desconto Pix −menos R\$\s3,00$/),
      expect.stringMatching(/^Total R\$\s81,90$/),
    ])
  })

  test('marcar Cartão depois do Pix: o resumo volta ao Total cheio, sem desconto', async () => {
    await renderStep()
    act(() => fireEvent.click(radio('Pix')))
    act(() => fireEvent.click(radio('Cartão de crédito')))
    expect((radio('Pix') as HTMLInputElement).checked).toBe(false)
    expect((radio('Cartão de crédito') as HTMLInputElement).checked).toBe(true)
    expect(summaryValues()).toEqual([
      expect.stringMatching(/^Subtotal R\$\s60,00$/),
      expect.stringMatching(/^Entrega Correios PAC R\$\s24,90$/),
      expect.stringMatching(/^Total R\$\s84,90$/),
    ])
  })

  test('a troca de forma muda o Total e o leitor ouve o novo, uma vez', async () => {
    await renderStep()
    const announcer = document.querySelector('[data-slot="checkout-total-announcer"]')!
    expect(announcer.textContent).toBe('')
    act(() => fireEvent.click(radio('Pix')))
    expect(announcer.textContent).toMatch(/^Total: R\$\s81,90$/)
  })

  // Sem o CPF em memória, o painel do cartão só tem a frase e o "Ir para a Entrega" (P-2495).
  test('com o Pix marcado, o painel do Pix aparece; com o Cartão, só o painel do cartão', async () => {
    await renderStep()
    act(() => fireEvent.click(radio('Pix')))
    const panels = document.querySelectorAll('[data-slot="payment-panel"]')
    expect(panels).toHaveLength(1)
    expect(panels[0]!.querySelector('[data-slot="pix-panel"]')).toBeTruthy()
    expect(within(methods()!).getByRole('button', { name: 'Gerar código Pix' })).toBeTruthy()
    act(() => fireEvent.click(radio('Cartão de crédito')))
    const card = document.querySelectorAll('[data-slot="payment-panel"]')
    expect(card).toHaveLength(1)
    expect(card[0]!.querySelector('[data-slot="card-panel"]')).toBeTruthy()
    expect(document.querySelector('[data-slot="pix-panel"]')).toBeNull()
    expect(
      within(methods()!)
        .queryAllByRole('button')
        .map((button) => button.textContent),
      // sem o CPF em memória, o painel do cartão leva à Entrega antes do formulário (P-2495)
    ).toEqual(['Ir para a Entrega'])
  })
})
