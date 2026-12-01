import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useEffect } from 'react'
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { CheckoutStateProvider, useCheckoutState } from '@/components/Checkout/CheckoutState'
import { PaymentStep } from '@/components/Checkout/PaymentStep'
import type { CartLineData } from '@/lib/cart/lines'
import type { CheckoutContact, CheckoutDelivery } from '@/lib/checkout/contract'
import { TURNSTILE_TEST_SITE_KEY } from '@/lib/turnstile'

import { memoryStorage } from '../helpers/memoryStorage'

/**
 * Etapa 11, tarefa 14B1: o painel do Pix gera o código (spec "Telas" 15 e 16, Servidor
 * 2, 3 e 7). A guarda, o carrinho do plugin, o roteador e o Turnstile são falsos; o
 * estado do checkout e o cliente do pagamento (`api.ts`) são os de verdade, com o
 * `fetch` falso respondendo como o `initiate` do plugin.
 */

/**
 * O relógio do processo fora de São Paulo: o "Vale até" tem de sair no fuso da loja
 * qualquer que seja o do aparelho (antes dos imports, que criam os formatadores).
 */
const machineTz = vi.hoisted(() => {
  const before = process.env.TZ
  process.env.TZ = 'UTC'
  return before
})
afterAll(() => {
  if (machineTz === undefined) delete process.env.TZ
  else process.env.TZ = machineTz
})

const guard = vi.hoisted(() => ({ lines: [] as CartLineData[] }))
vi.mock('@/components/Checkout/useCheckoutGuard', () => ({
  useCheckoutGuard: () => ({ status: 'ready', lines: guard.lines }),
}))

const plugin = vi.hoisted(() => ({
  cart: { id: 42 } as { id: number } | undefined,
  refreshCart: vi.fn(async () => undefined),
}))
vi.mock('@payloadcms/plugin-ecommerce/client/react', () => ({ useCart: () => plugin }))

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))

/** O Turnstile falso: um token novo a cada pedido (`token-1`, `token-2`…), ou o que o teste disser. */
const turnstile = vi.hoisted(() => ({
  siteKeys: [] as string[],
  getToken: vi.fn<() => Promise<string | null>>(),
}))
vi.mock('@/components/Checkout/useTurnstile', () => ({
  useTurnstile: (siteKey: string) => {
    turnstile.siteKeys.push(siteKey)
    return { getToken: turnstile.getToken, failed: false, container: { current: null } }
  },
}))

const VELA: CartLineData = {
  id: 'linha-1',
  status: 'ok',
  productId: 7,
  variantId: 21,
  title: 'Vela de 7 dias',
  category: 'Velas',
  variantLabel: 'Cor: Branca',
  href: '/produto/vela-de-7-dias?variacao=branca',
  photo: null,
  unitCents: 3000,
  quantity: 2,
  max: 5,
  itemStock: 5,
  lineCents: 6000,
}

const EMAIL = 'maria@exemplo.com'
const CPF = '52998224725'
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
const PAC = {
  service: 'pac',
  seenCents: 2490,
  minDays: 5,
  maxDays: 7,
  chegaAte: '2026-11-26',
} as const

/** O Pix pendente que o `initiate` devolve: vence às 15:30 de São Paulo (18:30 UTC). */
const PIX = {
  qrCode: '00020126580014BR.GOV.BCB.PIX0136codigo-de-teste',
  qrCodeBase64: 'iVBORw0KGgoAAAANSUhEUg==',
  expiresAt: '2026-12-01T18:30:00.000Z',
}
const CREATED = { reference: 'ref-pix-1', status: 'pending', pix: PIX }
/** Erro esperado do servidor: o plugin responde 200 com o erro no corpo. */
const refused = (status: number, message: string, extra: object = {}) => ({
  error: true,
  status,
  message,
  ...extra,
})
const ROBOT = 'Não conseguimos confirmar que você não é um robô. Tente de novo.'

type Reply = { status: number; body: unknown }
/** O `initiate` falso: recebe o corpo enviado; cada teste diz o que ele responde. */
const initiate = vi.fn<(body: Record<string, unknown>) => Promise<Reply> | Reply>()
async function fakeFetch(url: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if (String(url) !== '/api/payments/mercadopago/initiate' || init?.method !== 'POST') {
    throw new Error(`pedido inesperado: ${String(url)}`)
  }
  const { status, body } = await initiate(JSON.parse(String(init.body)))
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}
const bodies = () => initiate.mock.calls.map(([body]) => body)

let checkout: ReturnType<typeof useCheckoutState>
function Probe() {
  const state = useCheckoutState()
  useEffect(() => {
    checkout = state
  })
  return null
}

/** A tela pronta com a Entrega gravada e o CPF em memória (como depois de "Continuar"). */
function renderStep() {
  const view = render(
    <CheckoutStateProvider>
      <Probe />
      <PaymentStep turnstileSiteKey={TURNSTILE_TEST_SITE_KEY} />
    </CheckoutStateProvider>,
  )
  act(() => checkout.save({ cpf: CPF }))
  return view
}

const choosePix = () =>
  act(() =>
    fireEvent.click(
      within(screen.getByRole('radiogroup', { name: 'Forma de pagamento' })).getByRole('radio', {
        name: 'Pix',
      }),
    ),
  )
const button = (name: string) => screen.getByRole('button', { name })
const click = (element: HTMLElement) => act(async () => void fireEvent.click(element))
const generate = () => click(button('Gerar código Pix'))
/** Deixa as promessas pendentes (o token, o `fetch`, o corpo) terminarem. */
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
const panel = () => document.querySelector<HTMLElement>('[data-slot="payment-panel"]')!
/** A mensagem do painel: o elemento em foco tem de ser ela. */
const focusedText = () => (document.activeElement?.textContent ?? '').replace(/\s+/g, ' ').trim()
const summaryShipping = () =>
  within(screen.getByRole('complementary', { name: 'Resumo do pedido' }))
    .getByText('Entrega')
    .parentElement!.textContent!.replace(/\s+/g, ' ')

let clipboardWrite: ReturnType<typeof vi.fn<(text: string) => Promise<void>>>

beforeEach(() => {
  vi.stubGlobal('sessionStorage', memoryStorage())
  vi.stubGlobal('localStorage', memoryStorage())
  vi.stubGlobal('fetch', fakeFetch)
  clipboardWrite = vi.fn(async () => undefined)
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: clipboardWrite },
    configurable: true,
  })
  guard.lines = [VELA]
  plugin.cart = { id: 42 }
  let issued = 0
  turnstile.getToken.mockImplementation(async () => `token-${++issued}`)
  turnstile.siteKeys = []
  localStorage.setItem('cart_secret', 'segredo-do-convidado')
  sessionStorage.setItem(
    'checkout',
    JSON.stringify({
      version: 2,
      email: EMAIL,
      contact: CONTACT,
      delivery: DELIVERY,
      shipping: PAC,
    }),
  )
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  initiate.mockReset()
  turnstile.getToken.mockReset()
  plugin.refreshCart.mockClear()
  router.push.mockReset()
  Reflect.deleteProperty(navigator, 'clipboard')
})

describe('PixPanel — gerar', () => {
  test('gerar → QR com alt, copiar com anúncio, validade 60 min e "vale até"', async () => {
    initiate.mockResolvedValue({ status: 200, body: CREATED })
    renderStep()
    await choosePix()
    expect(turnstile.siteKeys.at(-1)).toBe(TURNSTILE_TEST_SITE_KEY)
    await generate()
    await settle()

    // Total do Pix: R$ 60,00 − 5% = R$ 57,00 + R$ 24,90 de frete.
    const qr = within(panel()).getByRole('img', { name: /^QR Code do Pix de R\$\s81,90$/ })
    expect(qr.getAttribute('src')).toBe(`data:image/png;base64,${PIX.qrCodeBase64}`)
    const code = within(panel()).getByRole('textbox', { name: 'Código Pix copia e cola' })
    expect((code as HTMLInputElement).value).toBe(PIX.qrCode)
    expect((code as HTMLInputElement).readOnly).toBe(true)
    expect(panel().textContent).toContain('Este código vale por 60 minutos.')
    expect(panel().textContent).toContain('Vale até 15:30')
    // Gerado: o botão de gerar sai (outro código cancelaria este) e o foco vai ao "Copiar".
    expect(within(panel()).queryByRole('button', { name: 'Gerar código Pix' })).toBeNull()
    expect(document.activeElement).toBe(button('Copiar código'))

    const announcer = panel().querySelector('[aria-live="polite"]')!
    expect(announcer.textContent).toBe('')
    await click(button('Copiar código'))
    expect(clipboardWrite).toHaveBeenCalledWith(PIX.qrCode)
    expect(announcer.textContent).toBe('Código copiado.')
  })

  test('no celular o "Copiar código" vem antes do QR no DOM', async () => {
    initiate.mockResolvedValue({ status: 200, body: CREATED })
    renderStep()
    await choosePix()
    await generate()
    await settle()
    const copy = button('Copiar código')
    const qr = within(panel()).getByRole('img')
    expect(copy.compareDocumentPosition(qr) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  test('área de transferência bloqueada → o campo do código, só leitura, em foco e selecionado', async () => {
    initiate.mockResolvedValue({ status: 200, body: CREATED })
    clipboardWrite.mockRejectedValue(new Error('NotAllowedError'))
    renderStep()
    await choosePix()
    await generate()
    await settle()
    await click(button('Copiar código'))
    const code = within(panel()).getByRole('textbox', {
      name: 'Código Pix copia e cola',
    }) as HTMLInputElement
    expect(document.activeElement).toBe(code)
    expect([code.selectionStart, code.selectionEnd]).toEqual([0, PIX.qrCode.length])
    expect(panel().querySelector('[aria-live="polite"]')!.textContent).toBe('')
  })

  test('clique duplo → uma chamada (o botão fica aria-disabled durante o envio)', async () => {
    let answer!: (reply: Reply) => void
    initiate.mockReturnValue(new Promise<Reply>((resolve) => (answer = resolve)))
    renderStep()
    await choosePix()
    const generateButton = button('Gerar código Pix')
    // os dois cliques antes de a tela redesenhar (o 2º ainda vê o botão livre)
    await act(async () => {
      fireEvent.click(generateButton)
      fireEvent.click(generateButton)
    })
    await settle()
    expect(generateButton.getAttribute('aria-disabled')).toBe('true')
    await click(generateButton)
    expect(turnstile.getToken).toHaveBeenCalledTimes(1)
    expect(initiate).toHaveBeenCalledTimes(1)
    await act(async () => answer({ status: 200, body: CREATED }))
    await settle()
    expect(initiate).toHaveBeenCalledTimes(1)
  })

  test('corpo do initiate: pix, CPF da memória, seenCents e seenProductsCents certos, secret do localStorage, nenhum campo a mais', async () => {
    initiate.mockResolvedValue({ status: 200, body: CREATED })
    renderStep()
    await choosePix()
    await generate()
    await settle()
    expect(bodies()).toEqual([
      {
        cartID: 42,
        secret: 'segredo-do-convidado',
        currency: 'BRL',
        customerEmail: EMAIL,
        payment: { method: 'pix' },
        payer: { cpf: CPF },
        contact: CONTACT,
        delivery: DELIVERY,
        shipping: { service: 'pac', seenCents: 2490 },
        // os produtos sem o desconto do Pix (o resumo mostra R$ 57,00 + frete)
        seenProductsCents: 6000,
        turnstileToken: 'token-1',
      },
    ])
  })

  test('carrinho de conta (sem segredo no localStorage) → secret null', async () => {
    initiate.mockResolvedValue({ status: 200, body: CREATED })
    localStorage.removeItem('cart_secret')
    renderStep()
    await choosePix()
    await generate()
    await settle()
    expect(bodies()[0]!.secret).toBeNull()
  })
})

describe('PixPanel — respostas de erro', () => {
  test('frete_mudou → valor novo e confirmar, sem chamar antes; confirmar gera com o frete novo e token novo', async () => {
    const message = 'O frete mudou para R$ 31,90. Confira o novo total e confirme.'
    initiate.mockResolvedValueOnce({
      status: 200,
      body: refused(409, message, { code: 'frete_mudou', details: { cents: 3190 } }),
    })
    initiate.mockResolvedValueOnce({ status: 200, body: CREATED })
    renderStep()
    await choosePix()
    await generate()
    await settle()

    expect(focusedText()).toBe(message)
    // o resumo já mostra o frete novo, para o cliente conferir antes de confirmar
    expect(summaryShipping()).toMatch(/R\$\s31,90/)
    expect(initiate).toHaveBeenCalledTimes(1)
    expect(within(panel()).queryByRole('img')).toBeNull()

    await click(button('Confirmar'))
    await settle()
    expect(initiate).toHaveBeenCalledTimes(2)
    expect(bodies()[1]).toMatchObject({
      shipping: { service: 'pac', seenCents: 3190 },
      seenProductsCents: 6000,
      turnstileToken: 'token-2',
    })
    expect(checkout.shipping?.seenCents).toBe(3190)
    expect(
      within(panel()).getByRole('img', { name: /^QR Code do Pix de R\$\s88,90$/ }),
    ).toBeTruthy()
  })

  test('total_mudou → idem: total novo, carrinho lido de novo, confirmar gera com o total novo', async () => {
    const message = 'O total dos produtos mudou para R$ 70,00. Confira o novo total e confirme.'
    initiate.mockResolvedValueOnce({
      status: 200,
      body: refused(409, message, { code: 'total_mudou', details: { cents: 7000 } }),
    })
    initiate.mockResolvedValueOnce({ status: 200, body: CREATED })
    renderStep()
    await choosePix()
    await generate()
    await settle()

    expect(focusedText()).toBe(message)
    expect(plugin.refreshCart).toHaveBeenCalledTimes(1)
    expect(initiate).toHaveBeenCalledTimes(1)

    await click(button('Confirmar'))
    await settle()
    expect(initiate).toHaveBeenCalledTimes(2)
    expect(bodies()[1]).toMatchObject({
      shipping: { service: 'pac', seenCents: 2490 },
      seenProductsCents: 7000,
      turnstileToken: 'token-2',
    })
  })

  test.each([
    [
      'frete_indisponivel',
      'Esta forma de envio não está mais disponível para o seu CEP. Escolha outra.',
      409,
    ],
    ['endereco_cep', 'A cidade e o estado não batem com o CEP. Confira.', 400],
  ])('%s → volta à Entrega com o erro no CEP', async (code, message, status) => {
    initiate.mockResolvedValue({ status: 200, body: refused(status, message, { code }) })
    renderStep()
    await choosePix()
    await generate()
    await settle()
    expect(router.push).toHaveBeenCalledWith('/checkout/entrega')
    expect(checkout.takeFocusRequest()).toEqual({ field: 'postalCode', message })
  })

  test.each([
    ['409 sem code', refused(409, 'Este carrinho já foi comprado.')],
    [
      'itens',
      refused(409, 'Algum item do carrinho mudou. Volte ao carrinho para conferir.', {
        code: 'itens',
      }),
    ],
  ])('%s → a mensagem do servidor e "Voltar ao carrinho"', async (_name, body) => {
    initiate.mockResolvedValue({ status: 200, body })
    renderStep()
    await choosePix()
    await generate()
    await settle()
    expect(focusedText()).toBe(body.message)
    const back = within(panel()).getByRole('link', { name: 'Voltar ao carrinho' })
    expect(back.getAttribute('href')).toBe('/carrinho')
    expect(
      within(panel()).queryByRole('button', { name: /Gerar código Pix|Tentar de novo/ }),
    ).toBeNull()
  })

  test.each([
    [
      'frete_fora',
      200,
      refused(503, 'Não foi possível calcular o frete agora. Tente de novo em instantes.', {
        code: 'frete_fora',
      }),
    ],
    [
      'pix_cancelamento',
      200,
      refused(
        503,
        'Não foi possível trocar a forma de pagamento agora. Tente de novo em instantes.',
        { code: 'pix_cancelamento' },
      ),
    ],
    ['503 sem corpo', 503, 'fora do ar'],
  ])('%s → a mensagem e "Tentar de novo" (com token novo)', async (_name, status, body) => {
    initiate.mockResolvedValueOnce({ status, body })
    initiate.mockResolvedValueOnce({ status: 200, body: CREATED })
    renderStep()
    await choosePix()
    await generate()
    await settle()
    const shown =
      typeof body === 'string'
        ? 'Não foi possível iniciar o pagamento. Tente de novo.'
        : body.message
    expect(focusedText()).toBe(shown)
    await click(button('Tentar de novo'))
    await settle()
    expect(initiate).toHaveBeenCalledTimes(2)
    expect(bodies()[1]!.turnstileToken).toBe('token-2')
    expect(within(panel()).getByRole('img')).toBeTruthy()
  })

  test('sem conexão → a mensagem e "Tentar de novo"', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))),
    )
    renderStep()
    await choosePix()
    await generate()
    await settle()
    expect(focusedText()).toBe('Sem conexão. Confira a internet e tente de novo.')
    expect(button('Tentar de novo')).toBeTruthy()
  })

  test('Turnstile falhou → mensagem e nenhuma chamada; a recusa 403 do servidor mostra o mesmo texto', async () => {
    turnstile.getToken.mockResolvedValueOnce(null)
    initiate.mockResolvedValue({ status: 200, body: refused(403, ROBOT, { code: 'turnstile' }) })
    renderStep()
    await choosePix()
    await generate()
    await settle()
    expect(focusedText()).toBe(ROBOT)
    expect(initiate).not.toHaveBeenCalled()

    await click(button('Tentar de novo'))
    await settle()
    expect(initiate).toHaveBeenCalledTimes(1)
    expect(focusedText()).toBe(ROBOT)
    expect(button('Tentar de novo')).toBeTruthy()
  })
})

describe('useTurnstile (o de verdade, com o script da Cloudflare falso)', () => {
  const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
  type Options = { sitekey: string; execution?: string; callback: (token: string) => void }

  /** A API `window.turnstile` falsa: cada `execute` devolve um token novo. */
  function fakeApi() {
    let issued = 0
    const widgets = new Map<string, Options>()
    const api = {
      render: vi.fn((_container: HTMLElement, options: Options) => {
        const id = `w${widgets.size + 1}`
        widgets.set(id, options)
        return id
      }),
      execute: vi.fn((id: string) => {
        const options = widgets.get(id)!
        queueMicrotask(() => options.callback(`cf-token-${++issued}`))
      }),
      remove: vi.fn((id: string) => void widgets.delete(id)),
    }
    return api
  }

  const scripts = () =>
    Array.from(document.querySelectorAll<HTMLScriptElement>('script')).filter(
      (script) => script.src === SCRIPT,
    )

  async function mountHook() {
    const { useTurnstile } = await vi.importActual<
      typeof import('@/components/Checkout/useTurnstile')
    >('@/components/Checkout/useTurnstile')
    type Seen = Pick<ReturnType<typeof useTurnstile>, 'getToken' | 'failed'>
    const hook = {} as { current: Seen }
    function Host({ onRender }: { onRender: (seen: Seen) => void }) {
      const { getToken, failed, container } = useTurnstile(TURNSTILE_TEST_SITE_KEY)
      useEffect(() => onRender({ getToken, failed }))
      return <div ref={container} />
    }
    render(
      <Host
        onRender={(seen) => {
          hook.current = seen
        }}
      />,
    )
    return hook
  }

  afterEach(() => {
    for (const script of scripts()) script.remove()
    Reflect.deleteProperty(window, 'turnstile')
  })

  test('token novo por tentativa, com a chave pública, no modo de execução sob pedido', async () => {
    const hook = await mountHook()
    expect(scripts()).toHaveLength(1)
    const api = fakeApi()
    Object.assign(window, { turnstile: api })
    await act(async () => void scripts()[0]!.dispatchEvent(new Event('load')))

    let first: string | null = null
    let second: string | null = null
    await act(async () => {
      first = await hook.current.getToken()
      second = await hook.current.getToken()
    })
    expect([first, second]).toEqual(['cf-token-1', 'cf-token-2'])
    expect(api.render).toHaveBeenCalledTimes(2)
    for (const [, options] of api.render.mock.calls) {
      expect(options).toMatchObject({ sitekey: TURNSTILE_TEST_SITE_KEY, execution: 'execute' })
    }
    // cada widget sai depois de dar o token (o da Cloudflare vale uma vez só)
    expect(api.remove).toHaveBeenCalledTimes(2)
    expect(hook.current.failed).toBe(false)
  })

  test('failed sem o script; a próxima tentativa carrega de novo e dá null se falhar outra vez', async () => {
    const hook = await mountHook()
    await act(async () => void scripts()[0]!.dispatchEvent(new Event('error')))
    expect(hook.current.failed).toBe(true)
    expect(scripts()).toHaveLength(0)

    let token: string | null | undefined
    await act(async () => {
      const pending = hook.current.getToken()
      await Promise.resolve()
      scripts()[0]!.dispatchEvent(new Event('error'))
      token = await pending
    })
    expect(token).toBeNull()
    expect(hook.current.failed).toBe(true)
  })
})
