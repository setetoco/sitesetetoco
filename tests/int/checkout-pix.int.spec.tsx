import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useEffect } from 'react'
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { CheckoutStateProvider, useCheckoutState } from '@/components/Checkout/CheckoutState'
import { PaymentStep } from '@/components/Checkout/PaymentStep'
import type { CardPaymentSettings } from '@/components/Checkout/useMercadoPago'
import type { CartLineData } from '@/lib/cart/lines'
import type { CheckoutContact, CheckoutDelivery } from '@/lib/checkout/contract'
import { TURNSTILE_TEST_SITE_KEY } from '@/lib/turnstile'

import { axeViolations } from '../helpers/axe'
import { memoryStorage } from '../helpers/memoryStorage'

/**
 * Etapa 11, tarefa 14B: o painel do Pix gera o código (14B1) e espera o pagamento,
 * com o código reaberto ao abrir a tela (14B2) (spec "Telas" 14, 15 e 16, Servidor 2,
 * 3, 7 e 8). A guarda, o carrinho do plugin, o roteador e o Turnstile são falsos; o
 * estado do checkout e o cliente do pagamento (`api.ts`) são os de verdade, com o
 * `fetch` falso respondendo como o `initiate` do plugin, a rota do Pix aberto e a do
 * estado da compra.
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

/** A guarda falsa: sempre pronta; `paying` é o que a tela lhe disse no último desenho. */
const guard = vi.hoisted(() => ({
  lines: [] as CartLineData[],
  paying: undefined as boolean | undefined,
}))
vi.mock('@/components/Checkout/useCheckoutGuard', () => ({
  useCheckoutGuard: (_step: string, options: { paying?: boolean }) => {
    guard.paying = options.paying
    return { status: 'ready', lines: guard.lines }
  },
}))

const plugin = vi.hoisted(() => ({
  cart: { id: 42 } as { id: number } | undefined,
  refreshCart: vi.fn(async () => undefined),
}))
vi.mock('@payloadcms/plugin-ecommerce/client/react', () => ({ useCart: () => plugin }))

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))
const auth = vi.hoisted(() => ({ setUser: vi.fn() }))
vi.mock('@/providers/Auth', () => ({ useAuth: () => auth }))

/** O que uma tentativa do Turnstile dá: o token, ou por que não há um. */
type TurnstileResult = { token: string } | { token: null; reason: 'blocked' | 'failed' | 'left' }
/** O Turnstile falso: um token novo a cada pedido (`token-1`, `token-2`…), ou o que o teste disser. */
const turnstile = vi.hoisted(() => ({
  siteKeys: [] as string[],
  getToken: vi.fn<() => Promise<TurnstileResult>>(),
}))
vi.mock('@/components/Checkout/useTurnstile', () => ({
  useTurnstile: (siteKey: string) => {
    turnstile.siteKeys.push(siteKey)
    return { getToken: turnstile.getToken, container: { current: null } }
  },
}))
/**
 * A identificação do aparelho falsa (o hook de verdade é provado em
 * checkout-device-id.int.spec.tsx): `id` é o que o script de segurança criou; nenhum, por padrão.
 */
const device = vi.hoisted(() => ({ id: undefined as string | undefined }))
vi.mock('@/components/Checkout/useDeviceId', () => ({ useDeviceId: () => () => device.id }))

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

/**
 * O "agora" de todos os testes: 2 minutos antes de o Pix de teste vencer. O relógio é
 * falso no arquivo inteiro: com o de verdade, depois das 18:30 UTC de 01/12/2026 o código
 * já nasceria vencido e sairia da tela.
 */
const NOW = new Date('2026-12-01T18:28:00.000Z')
/** O Pix pendente que o `initiate` devolve: vence às 15:30 de São Paulo (18:30 UTC). */
const PIX = {
  qrCode: '00020126580014BR.GOV.BCB.PIX0136codigo-de-teste',
  qrCodeBase64: 'iVBORw0KGgoAAAANSUhEUg==',
  expiresAt: '2026-12-01T18:30:00.000Z',
  /** O valor que o servidor cobra neste Pix: R$ 60,00 − 5% + R$ 24,90 de frete. */
  totalCents: 8190,
}
const CREATED = { reference: 'ref-pix-1', status: 'pending', pix: PIX }
/** O Pix criado com outro valor (o servidor cobra o que ele recalculou). */
const createdFor = (totalCents: number) => ({ ...CREATED, pix: { ...PIX, totalCents } })
/**
 * O aviso do total dos produtos mudado sem o servidor dizer (texto do dono, 07/12/2026), com o
 * total da forma à vista.
 */
const productsChanged = (total: string) =>
  new RegExp(
    `^O valor dos produtos mudou\\. O novo total é R\\$\\s${total}\\. Confira e confirme\\.$`,
  )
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
/** A rota do Pix aberto (`POST /checkout/pix-aberto`); por padrão, nenhum. */
const openPix = vi.fn<(body: Record<string, unknown>) => Reply>()
/** O estado da compra (`GET /checkout/estado?ref=`) pela referência; por padrão, aguardando. */
const estado = vi.fn<(ref: string) => Reply | Promise<Reply>>()
/** O pagamento anterior (`POST /checkout/anterior`, P-1112); por padrão, conferindo. */
const anterior = vi.fn<(body: Record<string, unknown>) => Reply>()
async function fakeFetch(url: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const path = String(url)
  let reply: Reply
  if (path === '/api/payments/mercadopago/initiate' && init?.method === 'POST') {
    reply = await initiate(JSON.parse(String(init.body)))
  } else if (path === '/checkout/pix-aberto' && init?.method === 'POST') {
    reply = openPix(JSON.parse(String(init.body)))
  } else if (path.startsWith('/checkout/estado?ref=')) {
    reply = await estado(decodeURIComponent(path.slice('/checkout/estado?ref='.length)))
  } else if (path === '/checkout/anterior' && init?.method === 'POST') {
    reply = anterior(JSON.parse(String(init.body)))
  } else {
    throw new Error(`pedido inesperado: ${path}`)
  }
  return new Response(JSON.stringify(reply.body), {
    status: reply.status,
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

/** Deixa as promessas pendentes (o token, o `fetch`, o corpo) terminarem. */
const settle = () => act(async () => void (await vi.advanceTimersByTimeAsync(0)))

/**
 * A tela pronta com a Entrega gravada e o CPF em memória (como depois de "Continuar"),
 * já com a resposta da rota do Pix aberto; `{ cpf: false }`: depois de um F5;
 * `mercadoPagoPublicKey`: com ela o Cartão monta o Brick (sem, ele fica na falha de carga).
 */
async function renderStep({ cpf = true, mercadoPagoPublicKey = '' } = {}) {
  const view = render(
    <CheckoutStateProvider>
      <Probe />
      <PaymentStep
        turnstileSiteKey={TURNSTILE_TEST_SITE_KEY}
        mercadoPagoPublicKey={mercadoPagoPublicKey}
      />
    </CheckoutStateProvider>,
  )
  if (cpf) act(() => checkout.save({ cpf: CPF }))
  await settle()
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
const panel = () => document.querySelector<HTMLElement>('[data-slot="payment-panel"]')!
/** A mensagem do painel: o elemento em foco tem de ser ela. */
const focusedText = () => (document.activeElement?.textContent ?? '').replace(/\s+/g, ' ').trim()
const summaryShipping = () =>
  within(screen.getByRole('complementary', { name: 'Resumo do pedido' }))
    .getByText('Entrega')
    .parentElement!.textContent!.replace(/\s+/g, ' ')

let clipboardWrite: ReturnType<typeof vi.fn<(text: string) => Promise<void>>>

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['setTimeout', 'clearTimeout', 'Date'] })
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
  openPix.mockReturnValue({ status: 200, body: { reference: null } })
  estado.mockReturnValue({ status: 200, body: { estado: 'aguardando' } })
  anterior.mockReturnValue({ status: 200, body: { estado: 'conferindo' } })
  let issued = 0
  turnstile.getToken.mockImplementation(async () => ({ token: `token-${++issued}` }))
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
  vi.useRealTimers()
  vi.unstubAllGlobals()
  initiate.mockReset()
  openPix.mockReset()
  estado.mockReset()
  anterior.mockReset()
  turnstile.getToken.mockReset()
  device.id = undefined
  plugin.refreshCart.mockClear()
  router.push.mockReset()
  router.replace.mockReset()
  Reflect.deleteProperty(navigator, 'clipboard')
})

describe('PixPanel — gerar', () => {
  // Revisão (07/12/2026): o servidor recotou com prazo menor (aceito sem aviso) e gravou o dele
  // no Pix; a tela grava o mesmo, senão o F5 mandaria o prazo maior e o Pix seria cancelado.
  test('o frete trocado enquanto o código era gerado: o prazo do Pix não é gravado sobre o frete novo', async () => {
    let answer!: (reply: Reply) => void
    initiate.mockImplementationOnce(() => new Promise<Reply>((resolve) => (answer = resolve)))
    await renderStep()
    await choosePix()
    await generate()
    const chosen = { ...checkout.shipping!, service: 'sedex' as const, seenCents: 3990 }
    act(() => checkout.save({ shipping: chosen }))
    await act(async () => {
      answer({
        status: 200,
        body: { ...CREATED, days: { prazoMin: 3, prazoMax: 5, chegaAte: '2026-12-08' } },
      })
    })
    await settle()

    expect(checkout.shipping).toEqual(chosen)
  })

  test('o código gerado traz o prazo gravado no Pix: o estado passa a ter esse prazo', async () => {
    initiate.mockResolvedValue({
      status: 200,
      body: { ...CREATED, days: { prazoMin: 3, prazoMax: 5, chegaAte: '2026-12-08' } },
    })
    await renderStep()
    await choosePix()
    await generate()
    await settle()

    expect(checkout.shipping).toMatchObject({ minDays: 3, maxDays: 5, chegaAte: '2026-12-08' })
    expect(within(panel()).getByRole('textbox', { name: 'Código Pix copia e cola' })).toBeTruthy()
  })

  test('o servidor cobra outro valor que o total do resumo: o QR nem aparece, a mensagem e "Confirmar" (decisão do dono, 07/12/2026)', async () => {
    initiate.mockResolvedValue({ status: 200, body: createdFor(7777) })
    await renderStep()
    await choosePix()
    await generate()
    await settle()

    expect(within(panel()).queryByRole('img')).toBeNull()
    expect(within(panel()).getByText(productsChanged('81,90'))).toBeTruthy()
    expect(button('Confirmar')).toBeTruthy()
  })

  // Item 1.9 da auditoria: o aviso do Mercado Pago liquidou o Pix antes de a criação voltar.
  test('o Pix pago durante a própria criação (`approved`, sem QR) → a Confirmação da referência, como o cartão aprovado', async () => {
    initiate.mockResolvedValue({
      status: 200,
      body: { reference: 'ref-pix-1', status: 'approved' },
    })
    await renderStep()
    await choosePix()
    await generate()
    await settle()

    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/checkout/confirmacao/ref-pix-1')
    expect(panel().textContent).not.toContain('Não foi possível iniciar o pagamento')
    expect(within(panel()).queryByRole('img')).toBeNull()
    // a caminho da Confirmação: nada a gerar, e a guarda segura o carrinho (já comprado)
    expect(within(panel()).queryByRole('button')).toBeNull()
    expect(guard.paying).toBe(true)
  })

  // P-1190: o painel a caminho da Confirmação fica vazio; o roteador que falha o deixaria assim.
  test('o Pix pago na criação e o roteador falha → a Confirmação numa carga nova', async () => {
    initiate.mockResolvedValue({
      status: 200,
      body: { reference: 'ref/pix-1', status: 'approved' },
    })
    router.replace.mockImplementationOnce(() => {
      throw new Error('roteador')
    })
    const replace = vi.fn()
    vi.stubGlobal('location', { ...window.location, replace })
    await renderStep()
    await choosePix()
    await generate()
    await settle()

    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/checkout/confirmacao/ref%2Fpix-1')
    expect(replace).toHaveBeenCalledExactlyOnceWith('/checkout/confirmacao/ref%2Fpix-1')
  })

  test('Pix sem o valor → nenhum QR (nunca um QR sem dizer quanto cobra): o erro e "Tentar de novo"', async () => {
    const { totalCents: _, ...withoutAmount } = PIX
    initiate.mockResolvedValue({ status: 200, body: { ...CREATED, pix: withoutAmount } })
    await renderStep()
    await choosePix()
    await generate()
    await settle()

    expect(within(panel()).queryByRole('img')).toBeNull()
    expect(within(panel()).getByRole('button', { name: 'Tentar de novo' })).toBeTruthy()
  })

  test('gerar → QR com alt, copiar com anúncio, validade 60 min e "vale até"', async () => {
    initiate.mockResolvedValue({ status: 200, body: CREATED })
    await renderStep()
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
    // a hora de Brasília, dita (item 2.7: o processo está em UTC)
    expect(panel().textContent).toContain('Vale até 15:30 (horário de Brasília)')
    // Gerado: o botão de gerar sai (outro código cancelaria este) e o foco vai ao "Copiar".
    expect(within(panel()).queryByRole('button', { name: 'Gerar código Pix' })).toBeNull()
    expect(document.activeElement).toBe(button('Copiar código'))

    const announcer = panel().querySelector('[aria-live="polite"]')!
    expect(announcer.textContent).toBe('')
    await click(button('Copiar código'))
    expect(clipboardWrite).toHaveBeenCalledWith(PIX.qrCode)
    expect(announcer.textContent).toBe('Código copiado.')
  })

  // G10a-2 (texto do dono, 07/12/2026): o envio que passa de 10 s.
  // Decisão D do dono (17/12/2026): como pagar, sob o QR.
  test('sob o QR, os 3 passos do dono numa lista ordenada', async () => {
    initiate.mockResolvedValue({ status: 200, body: CREATED })
    await renderStep()
    await choosePix()
    await generate()
    await settle()

    const steps = within(panel()).getByRole('list')
    expect(steps.tagName).toBe('OL')
    expect(
      within(steps)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      'Abra o app do seu banco.',
      'Escolha pagar com Pix e use o QR Code ou o código copia e cola.',
      'Confirme. A confirmação aqui é automática, sem enviar comprovante.',
    ])
  })

  test('"Gerar" que passa de 10 s: "Ainda processando. Não feche esta página." até a resposta; o código leva um código de clique (UUID)', async () => {
    const STILL = 'Ainda processando. Não feche esta página.'
    let answer!: (reply: Reply) => void
    initiate.mockReturnValue(new Promise<Reply>((resolve) => (answer = resolve)))
    await renderStep()
    await choosePix()
    // a região do anúncio existe desde o 1º desenho, vazia (o texto entra nela e é lido)
    const region = panel().querySelector('[data-slot="pix-slow"][role="status"]')
    expect(region?.textContent).toBe('')
    await generate()
    await act(async () => void (await vi.advanceTimersByTimeAsync(9_999)))
    expect(panel().textContent).not.toContain(STILL)
    await act(async () => void (await vi.advanceTimersByTimeAsync(1)))
    expect(region!.textContent).toBe(STILL)
    expect(String(bodies()[0]!.click)).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    )
    answer({ status: 200, body: CREATED })
    await settle()
    expect(panel().textContent).not.toContain(STILL)
  })

  test('no celular o "Copiar código" vem antes do QR no DOM', async () => {
    initiate.mockResolvedValue({ status: 200, body: CREATED })
    await renderStep()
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
    await renderStep()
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

  test('o campo do código tem a borda de campo (`borda-enfase`, Tokens 12); o quadro do QR fica na `borda-padrao`', async () => {
    initiate.mockResolvedValue({ status: 200, body: CREATED })
    await renderStep()
    await choosePix()
    await generate()
    await settle()
    const code = within(panel()).getByRole('textbox', { name: 'Código Pix copia e cola' })
    const classes = code.className.split(' ')
    expect(classes).toContain('border-borda-enfase')
    expect(classes).not.toContain('border-borda-padrao')
    expect(within(panel()).getByRole('img').className.split(' ')).toContain('border-borda-padrao')
  })

  test('clique duplo → uma chamada (o botão fica aria-disabled durante o envio)', async () => {
    let answer!: (reply: Reply) => void
    initiate.mockReturnValue(new Promise<Reply>((resolve) => (answer = resolve)))
    await renderStep()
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

  // O painel do Pix sai da tela com o Cartão marcado: o envio em voo é de quem guarda o Pix.
  test('trocar para Cartão e voltar durante o envio: o botão segue ocupado, o 2º clique não envia de novo e o código chega', async () => {
    let answer!: (reply: Reply) => void
    initiate.mockReturnValue(new Promise<Reply>((resolve) => (answer = resolve)))
    const radio = (name: string) =>
      within(screen.getByRole('radiogroup', { name: 'Forma de pagamento' })).getByRole('radio', {
        name,
      })
    await renderStep()
    await choosePix()
    await generate()
    await settle()
    expect(initiate).toHaveBeenCalledTimes(1)

    await click(radio('Cartão de crédito'))
    await choosePix()
    // ocupado, o botão troca o nome pelo "carregando": é o único do painel
    const busy = within(panel()).getByRole('button')
    expect(busy.getAttribute('aria-disabled')).toBe('true')
    await click(busy)
    await settle()
    expect(turnstile.getToken).toHaveBeenCalledTimes(1)
    expect(initiate).toHaveBeenCalledTimes(1)

    await act(async () => answer({ status: 200, body: CREATED }))
    await settle()
    expect(within(panel()).getByRole('img', { name: /^QR Code do Pix de/ })).toBeTruthy()
  })

  test('corpo do initiate: pix, CPF da memória, seenCents e seenProductsCents certos, secret do localStorage, nenhum campo a mais', async () => {
    initiate.mockResolvedValue({ status: 200, body: CREATED })
    await renderStep()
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
        // o prazo máximo visto vai só para o servidor comparar (`frete_mudou` se cresceu)
        shipping: { service: 'pac', seenCents: 2490, seenMaxDays: 7 },
        // os produtos sem o desconto do Pix (o resumo mostra R$ 57,00 + frete)
        seenProductsCents: 6000,
        turnstileToken: 'token-1',
        // o código do clique (G10a-2): um UUID novo por "Gerar"
        click: expect.stringMatching(/^[0-9a-f-]{36}$/),
      },
    ])
  })

  test('a identificação do aparelho (script de segurança) vai no deviceId, lida na hora de gerar', async () => {
    initiate.mockResolvedValue({ status: 200, body: CREATED })
    await renderStep()
    await choosePix()
    device.id = 'armor.aparelho-pix'
    await generate()
    await settle()
    expect(bodies()).toHaveLength(1)
    expect(bodies()[0]!.deviceId).toBe('armor.aparelho-pix')
  })

  test('sem a identificação do aparelho (o script falhou ou travou): o código sai, sem deviceId', async () => {
    initiate.mockResolvedValue({ status: 200, body: CREATED })
    await renderStep()
    await choosePix()
    await generate()
    await settle()
    expect(bodies()).toHaveLength(1)
    expect(bodies()[0]).not.toHaveProperty('deviceId')
    expect(button('Copiar código')).toBeTruthy()
  })

  test('carrinho de conta (sem segredo no localStorage) → secret null', async () => {
    initiate.mockResolvedValue({ status: 200, body: CREATED })
    localStorage.removeItem('cart_secret')
    await renderStep()
    await choosePix()
    await generate()
    await settle()
    expect(bodies()[0]!.secret).toBeNull()
  })
})

// Decisão do dono (07/12/2026): o QR que cobra outro valor que o total de agora não fica na
// tela como pagável; nunca dois totais diferentes à vista. Sai o código, entra a mensagem da
// marca e "Confirmar"; o Pix antigo é cancelado pela rota do Pix aberto (o Pix que não bate
// mais com o checkout da tela), e a espera dele segue (pago no último instante → Confirmação).
describe('PixPanel — o QR que não bate mais com o total', () => {
  const FRETE_MUDOU = 'O frete mudou para R$ 31,90. Confira o novo total e confirme.'
  const code = () => within(panel()).queryByRole('textbox', { name: 'Código Pix copia e cola' })
  const showPix = async () => {
    initiate.mockResolvedValueOnce({ status: 200, body: CREATED })
    await renderStep()
    await choosePix()
    await generate()
    await settle()
    expect(code()).toBeTruthy()
    openPix.mockClear()
  }

  test('o frete recotado (pelo Cartão) muda o total: o QR sai, a mensagem da marca e "Confirmar"; o Pix antigo é cancelado; confirmar gera com o frete novo', async () => {
    await showPix()
    act(() =>
      checkout.save({
        shipping: { ...checkout.shipping!, seenCents: 3190, confirmMessage: FRETE_MUDOU },
      }),
    )
    await settle()

    expect(within(panel()).queryByRole('img')).toBeNull()
    expect(code()).toBeNull()
    expect(within(panel()).getByText(FRETE_MUDOU)).toBeTruthy()
    // o pedido de cancelamento: o checkout de agora, que o Pix antigo não cobra mais
    expect(openPix).toHaveBeenCalledTimes(1)
    expect(openPix.mock.calls[0]![0]).toMatchObject({
      cartID: 42,
      shipping: { service: 'pac', seenCents: 3190, seenMaxDays: PAC.maxDays },
    })

    // o código novo é outra tentativa (outra referência)
    initiate.mockResolvedValueOnce({
      status: 200,
      body: { ...createdFor(8890), reference: 'ref-pix-2' },
    })
    await click(button('Confirmar'))
    await settle()
    expect(bodies()[1]).toMatchObject({ shipping: { service: 'pac', seenCents: 3190 } })
    expect(
      within(panel()).getByRole('img', { name: /^QR Code do Pix de R\$\s88,90$/ }),
    ).toBeTruthy()
    expect(checkout.shipping?.confirmMessage).toBeUndefined()
    // o cancelamento é um só, mesmo com a tela redesenhada
    expect(openPix).toHaveBeenCalledTimes(1)
  })

  test('o total dos produtos muda sem marca (outra aba): o QR sai, a mensagem e "Confirmar", com a marca gravada; o Pix antigo é cancelado', async () => {
    await showPix()
    act(() => {
      guard.lines = [{ ...VELA, quantity: 3, lineCents: 9000 }]
      checkout.save({})
    })
    await settle()

    expect(code()).toBeNull()
    expect(within(panel()).queryByRole('img')).toBeNull()
    // o total do Pix de agora (R$ 90,00 − 5% + R$ 24,90), lido pelo leitor de tela (o foco)
    expect(focusedText()).toMatch(productsChanged('110,40'))
    expect(button('Confirmar')).toBeTruthy()
    // a marca guarda só o total dos produtos: cada forma diz o total dela
    expect(checkout.productsConfirm).toEqual({ cents: 9000 })
    expect(openPix).toHaveBeenCalledTimes(1)
    // nenhum Total do Pix antigo à vista: só o do resumo (R$ 90,00 − 5% + R$ 24,90)
    expect(panel().textContent).not.toMatch(/81,90/)
  })

  // Revisão (07/12/2026): com a marca, nenhum código novo sai; o QR à vista é de antes da
  // recotação, mesmo com o mesmo valor (só o prazo mudou).
  test('o frete recotado só no prazo (mesmo valor): o QR sai também, e o cancelamento leva o prazo novo', async () => {
    const PRAZO = 'O prazo de entrega mudou: chega até sex., 4 de dez. Confira e confirme.'
    await showPix()
    act(() =>
      checkout.save({
        shipping: {
          ...checkout.shipping!,
          maxDays: 9,
          chegaAte: '2026-12-04',
          confirmMessage: PRAZO,
        },
      }),
    )
    await settle()

    expect(code()).toBeNull()
    expect(within(panel()).getByText(PRAZO)).toBeTruthy()
    expect(openPix).toHaveBeenCalledTimes(1)
    expect(openPix.mock.calls[0]![0]).toMatchObject({
      shipping: { service: 'pac', seenCents: 2490, seenMaxDays: 9 },
    })
  })

  // Re-revisão (07/12/2026): o código que saiu não volta, nem depois do "Confirmar" tirar a marca
  // (o valor é o mesmo quando só o prazo mudou): ele já teve o cancelamento pedido.
  test('o código que saiu (só o prazo mudou) não volta à tela depois do "Confirmar", com o código novo ainda a caminho', async () => {
    const PRAZO = 'O prazo de entrega mudou: chega até sex., 4 de dez. Confira e confirme.'
    await showPix()
    act(() =>
      checkout.save({
        shipping: {
          ...checkout.shipping!,
          maxDays: 9,
          chegaAte: '2026-12-04',
          confirmMessage: PRAZO,
        },
      }),
    )
    await settle()
    expect(code()).toBeNull()

    initiate.mockImplementationOnce(() => new Promise<Reply>(() => undefined))
    await click(button('Confirmar'))
    await settle()
    expect(checkout.shipping?.confirmMessage).toBeUndefined()
    expect(code()).toBeNull()
    expect(within(panel()).queryByRole('img')).toBeNull()
  })

  // Re-revisão (07/12/2026): a marca do total com outro total que o do resumo (o carrinho mudou de
  // novo) não fala por agora: nunca dois totais à vista.
  test('marca do total velha (o carrinho mudou de novo): o aviso diz o total de agora, e a marca passa a ser a dele', async () => {
    await showPix()
    act(() => {
      checkout.save({
        productsConfirm: {
          cents: 9000,
          message: 'O total dos produtos mudou para R$ 90,00. Confira o novo total e confirme.',
        },
      })
      guard.lines = [{ ...VELA, quantity: 4, lineCents: 12000 }]
      checkout.save({})
    })
    await settle()

    // R$ 120,00 − 5% + R$ 24,90
    expect(focusedText()).toMatch(productsChanged('138,90'))
    expect(panel().textContent).not.toMatch(/90,00/)
    expect(checkout.productsConfirm).toEqual({ cents: 12000 })
  })

  // Re-revisão (07/12/2026): o aviso do total que saiu fala de um total; o carrinho mudou de novo
  // depois dele → o aviso com o total de antes sai (nunca dois totais à vista).
  test('o carrinho muda de novo depois do aviso do total: o aviso com o total de antes sai da tela', async () => {
    await showPix()
    act(() => {
      guard.lines = [{ ...VELA, quantity: 3, lineCents: 9000 }]
      checkout.save({})
    })
    await settle()
    expect(panel().textContent).toMatch(/110,40/)

    act(() => {
      guard.lines = [{ ...VELA, quantity: 4, lineCents: 12000 }]
      checkout.save({})
    })
    await settle()
    expect(panel().textContent).not.toMatch(/110,40/)
    expect(within(panel()).queryByRole('button', { name: 'Confirmar' })).toBeNull()
  })

  test('o QR fora da tela segue conferido: pago no último instante → a Confirmação dele', async () => {
    await showPix()
    act(() => {
      guard.lines = [{ ...VELA, quantity: 3, lineCents: 9000 }]
      checkout.save({})
    })
    await settle()
    expect(code()).toBeNull()

    estado.mockReturnValue({ status: 200, body: { estado: 'pago', pedido: '7' } })
    await act(async () => void (await vi.advanceTimersByTimeAsync(5_000)))
    expect(router.replace).toHaveBeenCalledWith(`/checkout/confirmacao/${CREATED.reference}`)
  })

  test('o total volta a bater (o Pix gerado com ele): o QR fica, nada é cancelado', async () => {
    await showPix()
    act(() => checkout.save({}))
    await settle()
    expect(code()).toBeTruthy()
    expect(openPix).not.toHaveBeenCalled()
  })
})

describe('PixPanel — respostas de erro', () => {
  test('frete_mudou → valor novo e confirmar, sem chamar antes; confirmar gera com o frete novo e token novo', async () => {
    const message = 'O frete mudou para R$ 31,90. Confira o novo total e confirme.'
    initiate.mockResolvedValueOnce({
      status: 200,
      body: refused(409, message, { code: 'frete_mudou', details: { cents: 3190 } }),
    })
    initiate.mockResolvedValueOnce({ status: 200, body: createdFor(8890) })
    await renderStep()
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

  test('frete_mudou com o prazo da cotação nova: o resumo da Entrega mostra o prazo novo, e ele fica gravado', async () => {
    initiate.mockResolvedValueOnce({
      status: 200,
      body: refused(409, 'O frete mudou para R$ 31,90. Confira o novo total e confirme.', {
        code: 'frete_mudou',
        details: { cents: 3190, prazoMin: 8, prazoMax: 11, chegaAte: '2026-12-16' },
      }),
    })
    await renderStep()
    const recap = () =>
      document.querySelector('[data-slot="delivery-recap"]')!.textContent!.replace(/\s+/g, ' ')
    expect(recap()).toContain('5 a 7 dias úteis')
    await choosePix()
    await generate()
    await settle()

    expect(recap()).toContain('8 a 11 dias úteis')
    expect(recap()).not.toContain('5 a 7 dias úteis')
    expect(checkout.shipping).toEqual({
      service: 'pac',
      seenCents: 3190,
      minDays: 8,
      maxDays: 11,
      chegaAte: '2026-12-16',
      // ainda sem "Confirmar" (decisão do dono, 07/12/2026)
      confirmMessage: 'O frete mudou para R$ 31,90. Confira o novo total e confirme.',
    })
  })

  // Decisão do dono (07/12/2026): a recusa grava o frete recotado só se o frete gravado
  // ainda é o do clique; uma escolha feita depois (na Entrega) não é apagada.
  test('frete trocado enquanto o pedido ia: o frete_mudou atrasado não grava o frete antigo por cima, nem pede "Confirmar"', async () => {
    const message = 'O frete mudou para R$ 31,90. Confira o novo total e confirme.'
    let answer!: (reply: Reply) => void
    initiate.mockReturnValueOnce(new Promise<Reply>((resolve) => (answer = resolve)))
    await renderStep()
    await choosePix()
    await generate()
    await settle()
    const chosen = {
      service: 'sedex',
      seenCents: 3990,
      minDays: 3,
      maxDays: 3,
      chegaAte: '2026-11-20',
    } as const
    act(() => checkout.save({ shipping: chosen }))
    await act(async () =>
      answer({
        status: 200,
        body: refused(409, message, {
          code: 'frete_mudou',
          details: { cents: 3190, prazoMin: 8, prazoMax: 11, chegaAte: '2026-12-16' },
        }),
      }),
    )
    await settle()

    expect(checkout.shipping).toEqual(chosen)
    expect(screen.queryByText(message)).toBeNull()
    expect(within(panel()).queryByRole('button', { name: 'Confirmar' })).toBeNull()
    expect(initiate).toHaveBeenCalledTimes(1)
  })

  // P-1113 (item 4.2 da auditoria): o CEP trocado na Entrega enquanto o pedido ia, com o mesmo
  // serviço e valor e outro prazo. A recotação que volta é a do endereço antigo: não grava o prazo
  // dela por cima do frete do CEP novo, nem pede "Confirmar"; o próximo clique cota o de agora.
  test('CEP trocado enquanto o pedido ia (mesmo serviço e valor, outro prazo): o frete_mudou atrasado não grava o prazo do endereço antigo', async () => {
    const message = 'O prazo de entrega mudou: chega até 16 de dez. Confira e confirme.'
    let answer!: (reply: Reply) => void
    initiate.mockReturnValueOnce(new Promise<Reply>((resolve) => (answer = resolve)))
    await renderStep()
    await choosePix()
    await generate()
    await settle()
    const moved = { ...DELIVERY, postalCode: '01310100', city: 'São Paulo', state: 'SP' as const }
    const chosen = { ...PAC, minDays: 2, maxDays: 4, chegaAte: '2026-11-21' } as const
    act(() => checkout.save({ delivery: moved, shipping: chosen }))
    await act(async () =>
      answer({
        status: 200,
        body: refused(409, message, {
          code: 'frete_mudou',
          details: { cents: PAC.seenCents, prazoMin: 8, prazoMax: 11, chegaAte: '2026-12-16' },
        }),
      }),
    )
    await settle()

    expect(checkout.shipping).toEqual(chosen)
    expect(screen.queryByText(message)).toBeNull()
    expect(within(panel()).queryByRole('button', { name: 'Confirmar' })).toBeNull()
  })

  test('CEP trocado enquanto o código era gerado (mesmo frete): o prazo do Pix do endereço antigo não é gravado', async () => {
    let answer!: (reply: Reply) => void
    initiate.mockImplementationOnce(() => new Promise<Reply>((resolve) => (answer = resolve)))
    await renderStep()
    await choosePix()
    await generate()
    const moved = { ...DELIVERY, postalCode: '01310100', city: 'São Paulo', state: 'SP' as const }
    act(() => checkout.save({ delivery: moved }))
    await act(async () => {
      answer({
        status: 200,
        body: { ...CREATED, days: { prazoMin: 3, prazoMax: 5, chegaAte: '2026-12-08' } },
      })
    })
    await settle()

    expect(checkout.shipping).toEqual(PAC)
  })

  describe('a recusa é guardada com o Pix, não com o painel (que sai da tela com o Cartão marcado)', () => {
    const message = 'O frete mudou para R$ 31,90. Confira o novo total e confirme.'
    const changed = {
      status: 200,
      body: refused(409, message, { code: 'frete_mudou', details: { cents: 3190 } }),
    }
    const radio = (name: string) =>
      within(screen.getByRole('radiogroup', { name: 'Forma de pagamento' })).getByRole('radio', {
        name,
      })

    test('a recusa chega com o Cartão marcado (ninguém a viu): de volta ao Pix, a mensagem com o foco e o "Confirmar", nunca um "Gerar" direto', async () => {
      let answer!: (reply: Reply) => void
      initiate.mockReturnValueOnce(new Promise<Reply>((resolve) => (answer = resolve)))
      await renderStep()
      await choosePix()
      await generate()
      await settle()
      await click(radio('Cartão de crédito'))
      await act(async () => answer(changed))
      await settle()
      await choosePix()

      expect(focusedText()).toBe(message)
      expect(button('Confirmar')).toBeTruthy()
      expect(screen.queryByRole('button', { name: 'Gerar código Pix' })).toBeNull()
    })

    test('o painel sai da tela durante a verificação anti-robô: a tentativa acaba sem recusa, e o "Gerar código Pix" volta livre', async () => {
      let release!: (result: TurnstileResult) => void
      turnstile.getToken.mockImplementationOnce(
        () => new Promise<TurnstileResult>((resolve) => (release = resolve)),
      )
      await renderStep()
      await choosePix()
      await generate()
      await click(radio('Cartão de crédito'))
      // o que o `useTurnstile` de verdade responde quando o painel dele sai da tela
      await act(async () => release({ token: null, reason: 'left' }))
      await settle()
      await choosePix()

      expect(initiate).not.toHaveBeenCalled()
      expect(button('Gerar código Pix').getAttribute('aria-disabled')).toBeNull()
      expect(within(panel()).queryByText(ROBOT)).toBeNull()
    })

    test('a recusa já vista, trocar para Cartão e voltar: segue à vista com o "Confirmar", sem pular o foco', async () => {
      initiate.mockResolvedValueOnce(changed)
      await renderStep()
      await choosePix()
      await generate()
      await settle()
      await click(radio('Cartão de crédito'))
      radio('Pix').focus()
      await choosePix()

      expect(within(panel()).getByText(message)).toBeTruthy()
      expect(button('Confirmar')).toBeTruthy()
      expect(document.activeElement).toBe(radio('Pix'))
    })
  })

  describe('total_mudou', () => {
    const CHANGED = 'O total dos produtos mudou para R$ 70,00. Confira o novo total e confirme.'
    const GENERIC = 'Não foi possível iniciar o pagamento. Tente de novo.'
    const totalChanged = () =>
      initiate.mockResolvedValueOnce({
        status: 200,
        body: refused(409, CHANGED, { code: 'total_mudou', details: { cents: 7000 } }),
      })
    /**
     * O carrinho lido de novo traz estas linhas. O provider do plugin redesenha a tela
     * com o carrinho novo; aqui, a guarda falsa passa a devolvê-las e o `save` redesenha.
     */
    const cartRefreshesTo = (lines: CartLineData[]) =>
      plugin.refreshCart.mockImplementationOnce(async () => {
        guard.lines = lines
        checkout.save({})
      })
    /** A vela subiu para R$ 35,00: 2 × = R$ 70,00. */
    const DEARER = [{ ...VELA, unitCents: 3500, lineCents: 7000 }]
    const summaryTotal = () =>
      within(screen.getByRole('complementary', { name: 'Resumo do pedido' }))
        .getByText('Total')
        .parentElement!.textContent!.replace(/\s+/g, ' ')

    test('o carrinho é lido de novo e o resumo mostra o total novo antes do "Confirmar"; confirmar gera com ele e token novo', async () => {
      totalChanged()
      initiate.mockResolvedValueOnce({ status: 200, body: createdFor(9140) })
      cartRefreshesTo(DEARER)
      await renderStep()
      await choosePix()
      expect(summaryTotal()).toMatch(/R\$\s81,90/)
      await generate()
      await settle()

      expect(focusedText()).toBe(CHANGED)
      expect(plugin.refreshCart).toHaveBeenCalledTimes(1)
      expect(initiate).toHaveBeenCalledTimes(1)
      // o que vai ser cobrado, já no resumo: R$ 70,00 − 5% + R$ 24,90 de frete
      expect(summaryTotal()).toMatch(/R\$\s91,40/)

      await click(button('Confirmar'))
      await settle()
      expect(initiate).toHaveBeenCalledTimes(2)
      expect(bodies()[1]).toMatchObject({
        shipping: { service: 'pac', seenCents: 2490 },
        seenProductsCents: 7000,
        turnstileToken: 'token-2',
      })
      expect(
        within(panel()).getByRole('img', { name: /^QR Code do Pix de R\$\s91,40$/ }),
      ).toBeTruthy()
    })

    test('enquanto o carrinho é lido de novo, o botão segue ocupado e nada é pedido ao cliente', async () => {
      totalChanged()
      let arrive!: () => void
      plugin.refreshCart.mockImplementationOnce(
        () =>
          new Promise<undefined>((resolve) => {
            arrive = () => {
              guard.lines = DEARER
              checkout.save({})
              resolve(undefined)
            }
          }),
      )
      await renderStep()
      await choosePix()
      const generateButton = button('Gerar código Pix')
      await click(generateButton)
      await settle()
      expect(generateButton.getAttribute('aria-disabled')).toBe('true')
      expect(panel().textContent).not.toContain(CHANGED)
      expect(panel().textContent).not.toContain(GENERIC)

      await act(async () => arrive())
      await settle()
      expect(focusedText()).toBe(CHANGED)
      expect(button('Confirmar').getAttribute('aria-disabled')).not.toBe('true')
    })

    test('o carrinho não pôde ser lido de novo → erro com "Tentar de novo", sem "Confirmar" e sem cobrar o total que o resumo não mostra', async () => {
      totalChanged()
      plugin.refreshCart.mockRejectedValueOnce(new Error('Failed to fetch cart'))
      await renderStep()
      await choosePix()
      await generate()
      await settle()

      expect(focusedText()).toBe(GENERIC)
      expect(within(panel()).queryByRole('button', { name: 'Confirmar' })).toBeNull()
      expect(summaryTotal()).toMatch(/R\$\s81,90/)
      expect(initiate).toHaveBeenCalledTimes(1)

      // tentar de novo manda o total que o resumo mostra: o servidor confere outra vez
      totalChanged()
      cartRefreshesTo(DEARER)
      await click(button('Tentar de novo'))
      await settle()
      expect(bodies()[1]!.seenProductsCents).toBe(6000)
      expect(focusedText()).toBe(CHANGED)
      expect(summaryTotal()).toMatch(/R\$\s91,40/)
      expect(button('Confirmar')).toBeTruthy()
    })

    // O `refreshCart` do plugin não tem prazo: sem o daqui, o "Gerar" ficaria em envio
    // até recarregar a página.
    test('o carrinho relido não chega no prazo (10 s) → como a falha: erro com "Tentar de novo", sem "Confirmar"', async () => {
      totalChanged()
      plugin.refreshCart.mockImplementationOnce(() => new Promise<undefined>(() => undefined))
      await renderStep()
      await choosePix()
      const generateButton = button('Gerar código Pix')
      await generate()
      await settle()
      await act(async () => void (await vi.advanceTimersByTimeAsync(9_999)))
      expect(focusedText()).not.toBe(GENERIC)
      expect(generateButton.getAttribute('aria-disabled')).toBe('true')

      await act(async () => void (await vi.advanceTimersByTimeAsync(1)))
      expect(focusedText()).toBe(GENERIC)
      expect(within(panel()).queryByRole('button', { name: 'Confirmar' })).toBeNull()
      expect(initiate).toHaveBeenCalledTimes(1)
    })

    test('o carrinho relido não soma o total do servidor → sem "Confirmar": erro com "Tentar de novo", que manda o total do resumo', async () => {
      totalChanged()
      // lido de novo, mas igual: o resumo segue em R$ 60,00
      await renderStep()
      await choosePix()
      await generate()
      await settle()

      expect(plugin.refreshCart).toHaveBeenCalledTimes(1)
      expect(focusedText()).toBe(GENERIC)
      expect(within(panel()).queryByRole('button', { name: 'Confirmar' })).toBeNull()
      expect(initiate).toHaveBeenCalledTimes(1)

      initiate.mockResolvedValueOnce({ status: 200, body: CREATED })
      await click(button('Tentar de novo'))
      await settle()
      expect(bodies()[1]!.seenProductsCents).toBe(6000)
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
    await renderStep()
    await choosePix()
    await generate()
    await settle()
    expect(router.push).toHaveBeenCalledWith('/checkout/entrega')
    expect(checkout.takeFocusRequest()).toEqual({ field: 'postalCode', message })
  })

  // P-1151: a sessão caiu (e-mail trocado ou saiu noutro aparelho). A tela tira a conta da
  // memória e volta à Entrega, que pede o login; "Tentar de novo" só repetiria a recusa.
  test('login (401) → a conta sai da memória e a Entrega abre, para entrar de novo', async () => {
    auth.setUser.mockReset()
    initiate.mockResolvedValue({
      status: 200,
      body: refused(401, 'Entre ou cadastre-se para finalizar a compra.', { code: 'login' }),
    })
    await renderStep()
    await choosePix()
    await generate()
    await settle()
    expect(auth.setUser).toHaveBeenCalledExactlyOnceWith(null)
    expect(router.push).toHaveBeenCalledWith('/checkout/entrega')
    expect(screen.queryByRole('button', { name: 'Tentar de novo' })).toBeNull()
  })

  test.each([
    ['409 sem code', refused(409, 'Este carrinho já foi comprado.')],
    [
      'itens',
      refused(409, 'Algum item do carrinho mudou. Volte ao carrinho para conferir.', {
        code: 'itens',
      }),
    ],
  ])(
    '%s → o carrinho é lido de novo (comprado, a guarda o tira do navegador), a mensagem do servidor e "Voltar ao carrinho"',
    async (_name, body) => {
      initiate.mockResolvedValue({ status: 200, body })
      await renderStep()
      await choosePix()
      await generate()
      await settle()
      expect(plugin.refreshCart).toHaveBeenCalledTimes(1)
      expect(focusedText()).toBe(body.message)
      const back = within(panel()).getByRole('link', { name: 'Voltar ao carrinho' })
      expect(back.getAttribute('href')).toBe('/carrinho')
      expect(
        within(panel()).queryByRole('button', { name: /Gerar código Pix|Tentar de novo/ }),
      ).toBeNull()
    },
  )

  test('409 sem code e o carrinho não pôde ser lido de novo → a mensagem e "Voltar ao carrinho" do mesmo jeito', async () => {
    const message = 'Este carrinho já foi comprado.'
    initiate.mockResolvedValue({ status: 200, body: refused(409, message) })
    plugin.refreshCart.mockRejectedValueOnce(new Error('Failed to fetch cart'))
    await renderStep()
    await choosePix()
    await generate()
    await settle()
    expect(plugin.refreshCart).toHaveBeenCalledTimes(1)
    expect(focusedText()).toBe(message)
    const back = within(panel()).getByRole('link', { name: 'Voltar ao carrinho' })
    // Numa carga nova da página: o carrinho é lido do servidor de novo e, comprado, sai com
    // o aviso; pelo roteador, o `/carrinho` mostraria as linhas compradas que estão na memória.
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    const click = new MouseEvent('click', { bubbles: true, cancelable: true })
    act(() => void back.dispatchEvent(click))
    expect(click.defaultPrevented).toBe(true)
    expect(assign).toHaveBeenCalledExactlyOnceWith('/carrinho')
    // Ctrl/Cmd/Shift/Alt + clique é do navegador (aba ou janela nova): a tela não se mete.
    for (const key of ['ctrlKey', 'metaKey', 'shiftKey', 'altKey']) {
      const modified = new MouseEvent('click', { bubbles: true, cancelable: true, [key]: true })
      act(() => void back.dispatchEvent(modified))
    }
    expect(assign).toHaveBeenCalledTimes(1)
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
    // tentativa anterior ainda sem resposta: 409 com `code`, o cliente fica na tela (com o CPF)
    [
      'em_andamento',
      200,
      refused(
        409,
        'Seu pagamento anterior ainda está em andamento. Aguarde um instante antes de tentar de novo.',
        { code: 'em_andamento' },
      ),
    ],
    ['503 sem corpo', 503, 'fora do ar'],
  ])('%s → a mensagem e "Tentar de novo" (com token novo)', async (_name, status, body) => {
    initiate.mockResolvedValueOnce({ status, body })
    initiate.mockResolvedValueOnce({ status: 200, body: CREATED })
    await renderStep()
    await choosePix()
    await generate()
    await settle()
    const shown =
      typeof body === 'string'
        ? 'Não foi possível iniciar o pagamento. Tente de novo.'
        : body.message
    expect(focusedText()).toBe(shown)
    expect(within(panel()).queryByRole('link', { name: 'Voltar ao carrinho' })).toBeNull()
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
    await renderStep()
    await choosePix()
    await generate()
    await settle()
    expect(focusedText()).toBe('Sem conexão. Confira a internet e tente de novo.')
    expect(button('Tentar de novo')).toBeTruthy()
  })

  test('a verificação de segurança não carregou (bloqueador, firewall) → o texto que diz o que fazer, nenhuma chamada e "Tentar de novo"', async () => {
    const BLOCKED =
      'Não conseguimos carregar a verificação de segurança. Confira a internet, desative o bloqueador de anúncios para este site e tente de novo.'
    turnstile.getToken.mockResolvedValueOnce({ token: null, reason: 'blocked' })
    turnstile.getToken.mockResolvedValueOnce({ token: null, reason: 'blocked' })
    initiate.mockResolvedValue({ status: 200, body: CREATED })
    await renderStep()
    await choosePix()
    await generate()
    await settle()
    expect(focusedText()).toBe(BLOCKED)
    expect(initiate).not.toHaveBeenCalled()

    // de novo bloqueada: o mesmo texto, nunca o do robô
    await click(button('Tentar de novo'))
    await settle()
    expect(focusedText()).toBe(BLOCKED)
    expect(panel().textContent).not.toContain(ROBOT)
    expect(initiate).not.toHaveBeenCalled()

    // liberada: a tentativa seguinte gera o código
    await click(button('Tentar de novo'))
    await settle()
    expect(bodies()[0]!.turnstileToken).toBe('token-1')
    expect(within(panel()).getByRole('img')).toBeTruthy()
  })

  test('Turnstile falhou → mensagem e nenhuma chamada; a recusa 403 do servidor mostra o mesmo texto', async () => {
    turnstile.getToken.mockResolvedValueOnce({ token: null, reason: 'failed' })
    initiate.mockResolvedValue({ status: 200, body: refused(403, ROBOT, { code: 'turnstile' }) })
    await renderStep()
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

    // G11b: depois da recusa 403, a tentativa seguinte leva um token novo (o da Cloudflare vale
    // uma vez só), nunca o recusado.
    await click(button('Tentar de novo'))
    await settle()
    expect(turnstile.getToken).toHaveBeenCalledTimes(3)
    expect(bodies().map((body) => body.turnstileToken)).toEqual(['token-1', 'token-2'])
  })
})

describe('PixPanel — esperar o pagamento (temporizador falso)', () => {
  const REF = CREATED.reference
  const PAID_URL = `/checkout/confirmacao/${REF}`
  const ENDED = {
    expirado: 'Este código Pix venceu. Gere um novo para pagar.',
    cancelado: 'Este código Pix foi cancelado. Gere um novo para pagar.',
    recusado: 'O pagamento deste código Pix não foi aprovado. Gere um novo para pagar.',
  }
  const UNCHECKED = 'Não foi possível conferir o pagamento. Tente de novo.'
  /** O código que venceu na tela, nos 2 min da folga (item 2.1; texto do dono, 17/12/2026). */
  const OVERDUE =
    'Este código Pix venceu. Se você já pagou, a confirmação aparece aqui em instantes.'
  /**
   * O código de teste vence em 2 min, e a tela o confere por mais 2 min de folga (item 2.1 da
   * auditoria, `PIX_EXPIRY_MARGIN_MS`): só aí ele sai de vez, com "venceu".
   */
  const ENDS_MS = 4 * 60_000
  /**
   * A espera de uma tentativa ANTERIOR que o servidor indicou (409 com referência: outro
   * clique, o cartão ou outra aba) acabou sem cobrar: nenhum código Pix desta tela foi
   * recusado (texto do dono, 07/12/2026).
   */
  const EARLIER =
    'O pagamento anterior não foi concluído. Você pode gerar um código Pix ou pagar com o cartão.'

  let visibility: DocumentVisibilityState
  beforeEach(() => {
    visibility = 'visible'
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibility,
    })
  })
  afterEach(() => {
    Reflect.deleteProperty(document, 'visibilityState')
  })

  const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
  const setVisibility = async (next: DocumentVisibilityState) => {
    visibility = next
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')))
    await settle()
  }
  const checks = () => estado.mock.calls.length
  const notice = () => panel().querySelector('[data-slot="pix-notice"]')!
  /** A mensagem à vista no painel (o parágrafo que recebe o foco). */
  const message = () =>
    (panel().querySelector('p[tabindex="-1"]')?.textContent ?? '').replace(/\s+/g, ' ').trim()
  const qr = () => within(panel()).queryByRole('img')

  /**
   * A tela com o código gerado agora (o foco no "Copiar código"); `validFor`: o código vence
   * depois disso (por padrão, o de sempre, que vence em 2 min).
   */
  async function generated(options?: Parameters<typeof renderStep>[0], validFor?: number) {
    const body = validFor
      ? { ...CREATED, pix: { ...PIX, expiresAt: new Date(Date.now() + validFor).toISOString() } }
      : CREATED
    initiate.mockResolvedValueOnce({ status: 200, body })
    await renderStep(options)
    await choosePix()
    await generate()
    await settle()
    expect(qr()).toBeTruthy()
  }

  test('confere o estado a cada 5 s, pela referência, com o código na tela', async () => {
    await generated()
    expect(checks()).toBe(0)
    await advance(4_999)
    expect(checks()).toBe(0)
    await advance(1)
    expect(estado.mock.calls).toEqual([[REF]])
    await advance(5_000)
    expect(checks()).toBe(2)
    expect(router.replace).not.toHaveBeenCalled()
    expect(qr()).toBeTruthy()
  })

  // P-1106: o estado ainda diz "gerando" (a leitura do MP atrasada): segue esperando.
  test('gerando → segue conferindo, sem Confirmação e sem tirar o código', async () => {
    estado.mockReturnValue({ status: 200, body: { estado: 'gerando' } })
    await generated()
    await advance(10_000)
    expect(checks()).toBe(2)
    expect(router.replace).not.toHaveBeenCalled()
    expect(qr()).toBeTruthy()
    expect(notice().textContent).toBe('')
  })

  test('aba escondida: para; ao voltar, confere na hora e segue a cada 5 s', async () => {
    await generated()
    await setVisibility('hidden')
    await advance(30_000)
    expect(checks()).toBe(0)
    await setVisibility('visible')
    expect(checks()).toBe(1)
    await advance(5_000)
    expect(checks()).toBe(2)
  })

  // G11b: esconder a aba aborta a consulta que está no ar; a resposta dela, que chega depois, não
  // decide nada (a tela escondida não navega), e ao voltar a tela confere de novo.
  test('aba escondida com uma consulta no ar: ela é abortada e a resposta atrasada não navega; ao voltar, confere de novo', async () => {
    await generated()
    let answer!: (reply: Reply) => void
    estado.mockImplementationOnce(() => new Promise<Reply>((resolve) => (answer = resolve)))
    await advance(5_000)
    expect(checks()).toBe(1)
    await setVisibility('hidden')
    await act(async () => answer({ status: 200, body: { estado: 'pago' } }))
    await advance(30_000)
    expect(router.replace).not.toHaveBeenCalled()
    expect(checks()).toBe(1)

    estado.mockReturnValue({ status: 200, body: { estado: 'pago' } })
    await setVisibility('visible')
    expect(checks()).toBe(2)
    expect(router.replace).toHaveBeenCalledExactlyOnceWith(PAID_URL)
  })

  test.each(['pago', 'em_analise', 'conferindo'])(
    '%s → a Confirmação da referência, e a espera para',
    async (state) => {
      estado.mockReturnValue({ status: 200, body: { estado: state } })
      await generated()
      await advance(5_000)
      expect(router.replace).toHaveBeenCalledWith(PAID_URL)
      // até depois da validade: nem consulta nova, nem o "venceu" do relógio
      await advance(3 * 60_000)
      expect(checks()).toBe(1)
      expect(router.replace).toHaveBeenCalledTimes(1)
      expect(notice().textContent).toBe('')
      expect(qr()).toBeTruthy()
    },
  )

  test.each(['expirado', 'cancelado', 'recusado'] as const)(
    '%s → o código sai, o motivo em 1 linha e "Gerar novo código" (token novo)',
    async (state) => {
      estado.mockReturnValue({ status: 200, body: { estado: state } })
      await generated()
      expect(document.activeElement).toBe(button('Copiar código'))
      await advance(5_000)

      expect(qr()).toBeNull()
      expect(within(panel()).queryByRole('textbox')).toBeNull()
      expect(panel().textContent).toContain(ENDED[state])
      expect(notice().textContent).toBe(ENDED[state])
      // o foco estava no código que saiu: vai ao botão, não se perde no `body`
      const renew = button('Gerar novo código')
      expect(document.activeElement).toBe(renew)
      await advance(20_000)
      expect(checks()).toBe(1)

      initiate.mockResolvedValueOnce({
        status: 200,
        body: { ...CREATED, reference: 'ref-pix-2', pix: { ...PIX, qrCode: 'codigo-novo' } },
      })
      await click(renew)
      await settle()
      expect(bodies()[1]!.turnstileToken).toBe('token-2')
      const code = within(panel()).getByRole('textbox', { name: 'Código Pix copia e cola' })
      expect((code as HTMLInputElement).value).toBe('codigo-novo')
      expect(notice().textContent).toBe('')
    },
  )

  test.each(['pago', 'em_analise', 'conferindo'])(
    'no fim da folga depois da validade confere o estado uma última vez: %s → a Confirmação, sem "venceu"',
    async (state) => {
      await generated()
      // aba escondida: nenhuma consulta a cada 5 s, só a do fim da folga
      await setVisibility('hidden')
      estado.mockReturnValue({ status: 200, body: { estado: state } })
      await advance(ENDS_MS)
      expect(estado.mock.calls).toEqual([[REF]])
      expect(router.replace).toHaveBeenCalledWith(PAID_URL)
      expect(panel().textContent).not.toContain(ENDED.expirado)
      await advance(60_000)
      expect(checks()).toBe(1)
      expect(router.replace).toHaveBeenCalledTimes(1)
    },
  )

  test.each([
    ['aguardando', { status: 200, body: { estado: 'aguardando' } }, ENDED.expirado],
    ['expirado', { status: 200, body: { estado: 'expirado' } }, ENDED.expirado],
    ['cancelado', { status: 200, body: { estado: 'cancelado' } }, ENDED.cancelado],
    ['recusado', { status: 200, body: { estado: 'recusado' } }, ENDED.recusado],
    ['503', { status: 503, body: null }, ENDED.expirado],
    ['404', { status: 404, body: null }, ENDED.expirado],
  ])(
    'no fim da folga depois da validade, a última consulta em %s → o código sai com o motivo e "Gerar novo código"',
    async (_name, reply, reason) => {
      await generated()
      await setVisibility('hidden')
      estado.mockReturnValue(reply)
      await advance(ENDS_MS - 1)
      expect(checks()).toBe(0)
      expect(message()).toBe(OVERDUE)
      await advance(1)
      expect(checks()).toBe(1)
      expect(qr()).toBeNull()
      expect(notice().textContent).toBe(reason)
      expect(button('Gerar novo código')).toBeTruthy()
      expect(router.replace).not.toHaveBeenCalled()
    },
  )

  test('no fim da folga sem conexão → "Este código Pix venceu" e "Gerar novo código"', async () => {
    await generated()
    vi.stubGlobal('fetch', async (url: RequestInfo | URL, init?: RequestInit) => {
      if (!String(url).startsWith('/checkout/estado')) return fakeFetch(url, init)
      throw new TypeError('Failed to fetch')
    })
    await advance(ENDS_MS)
    expect(qr()).toBeNull()
    expect(notice().textContent).toBe(ENDED.expirado)
    expect(button('Gerar novo código')).toBeTruthy()
  })

  test('no fim da folga, a última consulta sem resposta: em 10 s o código vence (e a resposta atrasada não muda nada)', async () => {
    await generated()
    await setVisibility('hidden')
    let answer!: (reply: Reply) => void
    estado.mockReturnValue(new Promise<Reply>((resolve) => (answer = resolve)))
    await advance(ENDS_MS + 9_999)
    expect(checks()).toBe(1)
    expect(panel().textContent).not.toContain(ENDED.expirado)
    await advance(1)
    expect(qr()).toBeNull()
    expect(notice().textContent).toBe(ENDED.expirado)
    await act(async () => answer({ status: 200, body: { estado: 'pago' } }))
    await settle()
    expect(router.replace).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  test('sair da tela durante a última consulta: nenhum temporizador fica e a resposta atrasada não navega', async () => {
    await generated()
    await setVisibility('hidden')
    let answer!: (reply: Reply) => void
    estado.mockReturnValue(new Promise<Reply>((resolve) => (answer = resolve)))
    await advance(ENDS_MS)
    expect(checks()).toBe(1)
    cleanup()
    expect(vi.getTimerCount()).toBe(0)
    await act(async () => answer({ status: 200, body: { estado: 'pago' } }))
    await settle()
    expect(router.replace).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  test('venceu pelo relógio, com o servidor ainda em "aguardando" e o foco fora do painel → "venceu, se já pagou aparece aqui" e, depois da folga, "venceu, gere um novo", cada um anunciado uma vez', async () => {
    await generated()
    // com o foco no painel, o "venceu" chega pelo foco (teste da folga, abaixo)
    act(() => (document.activeElement as HTMLElement).blur())
    const said: string[] = []
    new MutationObserver(() => said.push(notice().textContent ?? '')).observe(notice(), {
      childList: true,
      characterData: true,
      subtree: true,
    })
    await advance(60_000)
    expect(said).toEqual([])
    expect(qr()).toBeTruthy()

    await advance(60_000)
    expect(qr()).toBeNull()
    expect(said).toEqual([OVERDUE])
    await advance(2 * 60_000)
    expect(button('Gerar novo código')).toBeTruthy()
    expect(panel().textContent).toContain(ENDED.expirado)
    const before = checks()
    // mais 10 minutos com a tela parada: nada é dito de novo, nada é consultado
    await advance(10 * 60_000)
    expect(said).toEqual([OVERDUE, ENDED.expirado])
    expect(checks()).toBe(before)
  })

  /**
   * Item 2.1 da auditoria: o Pix pago nos últimos segundos aparece aprovado um instante depois
   * (o servidor e a Confirmação dão 2 min de folga). Na validade, o código sai (ninguém o paga
   * mais) e a tela segue conferindo por 2 min: "venceu, se já pagou aparece aqui", com "Gerar
   * novo código" (texto do dono, 17/12/2026: a maioria só deixou vencer).
   */
  describe('Pix vencido: mais 2 min conferindo (item 2.1)', () => {
    const CONFIRMING = 'Seu pagamento está sendo confirmado. Não pague de novo.'

    test('na validade, o código sai e fica "venceu, se já pagou aparece aqui" (cor de aviso) com "Gerar novo código", com o foco que estava no código; segue a cada 5 s; pago → a Confirmação', async () => {
      await generated()
      expect(document.activeElement).toBe(button('Copiar código'))
      await advance(2 * 60_000 - 1)
      expect(qr()).toBeTruthy()
      await advance(1)
      expect(qr()).toBeNull()
      expect(within(panel()).queryByRole('textbox')).toBeNull()
      expect(message()).toBe(OVERDUE)
      expect(panel().textContent).not.toContain(CONFIRMING)
      expect(panel().querySelector('p[tabindex="-1"]')!.className).toContain(
        'text-feedback-aviso-texto',
      )
      expect(document.activeElement).toBe(panel().querySelector('p[tabindex="-1"]'))
      // lido pelo foco: o aviso não o repete
      expect(notice().textContent).toBe('')
      expect(button('Gerar novo código')).toBeTruthy()
      expect(panel().textContent).not.toContain(ENDED.expirado)
      expect(guard.paying).toBe(true)
      const before = checks()
      await advance(5_000)
      expect(checks()).toBe(before + 1)

      estado.mockReturnValue({ status: 200, body: { estado: 'pago' } })
      await advance(5_000)
      expect(router.replace).toHaveBeenCalledExactlyOnceWith(PAID_URL)
    })

    test('sem pagamento nos 2 min → "Este código Pix venceu. Gere um novo para pagar.", só então', async () => {
      await generated()
      await advance(2 * 60_000)
      expect(message()).toBe(OVERDUE)
      await advance(2 * 60_000 - 1)
      expect(message()).toBe(OVERDUE)
      expect(button('Gerar novo código')).toBeTruthy()
      expect(guard.paying).toBe(true)
      await advance(1)
      expect(message()).toBe(ENDED.expirado)
      expect(notice().textContent).toBe(ENDED.expirado)
      expect(button('Gerar novo código')).toBeTruthy()
      expect(guard.paying).toBe(false)
    })

    test('"Gerar novo código" na folga: um código novo na tela, conferido pela referência dele (o servidor cancela o vencido antes)', async () => {
      await generated()
      await advance(2 * 60_000)
      expect(message()).toBe(OVERDUE)
      initiate.mockResolvedValueOnce({
        status: 200,
        body: {
          ...CREATED,
          reference: 'ref-pix-2',
          pix: { ...PIX, expiresAt: new Date(Date.now() + 60 * 60_000).toISOString() },
        },
      })
      await click(button('Gerar novo código'))
      await settle()
      expect(qr()).toBeTruthy()
      expect(panel().textContent).not.toContain(OVERDUE)
      estado.mockClear()
      await advance(5_000)
      expect(estado.mock.calls).toEqual([['ref-pix-2']])
    })

    // O clique na folga que não gerou (verificação anti-robô, rede, Pix sendo gerado): a recusa
    // dele no lugar do "venceu", com o foco; senão o clique parece não fazer nada por 2 min.
    test('"Gerar novo código" na folga recusado → a recusa no lugar do "venceu", com o foco', async () => {
      await generated()
      await advance(2 * 60_000)
      expect(message()).toBe(OVERDUE)
      turnstile.getToken.mockResolvedValueOnce({ token: null, reason: 'failed' })
      await click(button('Gerar novo código'))
      await settle()
      expect(message()).toBe(ROBOT)
      expect(focusedText()).toBe(ROBOT)
      expect(qr()).toBeNull()
      expect(initiate).toHaveBeenCalledTimes(1)
      // a folga segue: pago → a Confirmação
      estado.mockReturnValue({ status: 200, body: { estado: 'pago' } })
      await advance(5_000)
      expect(router.replace).toHaveBeenCalledExactlyOnceWith(PAID_URL)
    })

    test('o servidor diz `expirado` antes dos 2 min (a folga dele acabou) → "venceu" na hora', async () => {
      await generated()
      await advance(2 * 60_000)
      estado.mockReturnValue({ status: 200, body: { estado: 'expirado' } })
      await advance(5_000)
      expect(message()).toBe(ENDED.expirado)
      expect(button('Gerar novo código')).toBeTruthy()
    })

    test('a referência some (404) depois de vencer → "venceu, gere um novo" na hora', async () => {
      await generated()
      await advance(2 * 60_000)
      estado.mockReturnValue({ status: 404, body: null })
      await advance(5_000)
      expect(message()).toBe(ENDED.expirado)
      expect(button('Gerar novo código')).toBeTruthy()
    })

    // A referência some ANTES da validade: a espera para de vez ("Tentar de novo"); na validade,
    // o código sai com "venceu" e "Gerar novo código", nunca "sendo confirmado" sem botão.
    test('a referência some (404) antes de vencer → na validade, "venceu" e "Gerar novo código"', async () => {
      await generated()
      estado.mockReturnValue({ status: 404, body: null })
      await advance(5_000)
      expect(button('Tentar de novo')).toBeTruthy()
      await advance(2 * 60_000)
      expect(message()).toBe(ENDED.expirado)
      expect(button('Gerar novo código')).toBeTruthy()
      expect(guard.paying).toBe(false)
    })

    test('o Cartão segue livre nesses 2 min (o servidor cancela o Pix antes de cobrar)', async () => {
      await generated()
      await advance(2 * 60_000)
      await chooseCard()
      expect(panel().textContent).not.toContain(CONFIRMING)
    })

    test('sem violações do axe', async () => {
      await generated()
      await advance(2 * 60_000)
      vi.useRealTimers()
      expect(await axeViolations(panel())).toEqual([])
    })
  })

  test('rede caída ou 503: segue tentando a cada 5 s, sem aviso', async () => {
    await generated()
    let replies = 0
    vi.stubGlobal('fetch', async (url: RequestInfo | URL, init?: RequestInit) => {
      if (!String(url).startsWith('/checkout/estado')) return fakeFetch(url, init)
      replies++
      if (replies === 1) throw new TypeError('Failed to fetch')
      return new Response(null, { status: 503 })
    })
    await advance(5_000)
    await advance(5_000)
    await advance(5_000)
    expect(replies).toBe(3)
    expect(qr()).toBeTruthy()
    expect(notice().textContent).toBe('')
    expect(within(panel()).queryByRole('button', { name: 'Tentar de novo' })).toBeNull()
  })

  /**
   * A tela diz à guarda quando acompanha um pagamento (`paying`): com ele, o carrinho que
   * chega comprado não tira o cliente do Pagamento, porque a espera o leva à Confirmação
   * (o Pix pago no app do banco: ao voltar à aba, o carrinho é lido de novo e o estado é
   * conferido ao mesmo tempo). Sem espera rodando, ninguém o levaria: a guarda age.
   */
  describe('a guarda sabe se a tela acompanha um pagamento (`paying`)', () => {
    test('sem código: não; com o código na tela: sim; o código venceu: não', async () => {
      await renderStep()
      expect(guard.paying).toBe(false)
      initiate.mockResolvedValueOnce({ status: 200, body: CREATED })
      await choosePix()
      await generate()
      await settle()
      expect(guard.paying).toBe(true)
      await advance(ENDS_MS)
      expect(message()).toBe(ENDED.expirado)
      expect(guard.paying).toBe(false)
    })

    test('a espera do código parou (404, "Tentar de novo"): não; conferindo de novo: sim', async () => {
      estado.mockReturnValueOnce({ status: 404, body: null })
      await generated()
      expect(guard.paying).toBe(true)
      await advance(5_000)
      expect(panel().textContent).toContain(UNCHECKED)
      expect(guard.paying).toBe(false)
      await click(button('Tentar de novo'))
      await settle()
      expect(guard.paying).toBe(true)
    })

    test('`confirmando`: sim enquanto a tentativa é conferida; 2 min 30 s sem confirmação: não', async () => {
      await generated()
      await advance(ENDS_MS)
      expect(guard.paying).toBe(false)
      initiate.mockResolvedValueOnce({
        status: 200,
        body: refused(409, CONFIRMING, { code: 'confirmando' }),
      })
      await click(button('Gerar novo código'))
      await settle()
      expect(guard.paying).toBe(true)
      await advance(149_999)
      expect(guard.paying).toBe(true)
      await advance(1)
      expect(message()).toBe(UNCHECKED)
      expect(guard.paying).toBe(false)
    })
  })

  test('404 (referência desconhecida): a espera para, com "Tentar de novo", que confere na hora', async () => {
    estado.mockReturnValueOnce({ status: 404, body: null })
    await generated()
    await advance(5_000)
    await advance(30_000)
    expect(checks()).toBe(1)
    // o código segue na tela (o Pix ainda pode ser pago)
    expect(qr()).toBeTruthy()
    expect(panel().textContent).toContain(UNCHECKED)
    expect(notice().textContent).toBe(UNCHECKED)

    await click(button('Tentar de novo'))
    await settle()
    expect(checks()).toBe(2)
    expect(within(panel()).queryByRole('button', { name: 'Tentar de novo' })).toBeNull()
    await advance(5_000)
    expect(checks()).toBe(3)
  })

  const chooseCard = () =>
    act(
      async () =>
        void fireEvent.click(
          within(screen.getByRole('radiogroup', { name: 'Forma de pagamento' })).getByRole(
            'radio',
            { name: 'Cartão de crédito' },
          ),
        ),
    )

  test('trocar para Cartão e voltar → o mesmo código, sem chamada nova e sem pular o foco; a espera segue no Cartão', async () => {
    await generated()
    await chooseCard()
    // o código saiu da vista, mas ainda pode ser pago: a espera segue a cada 5 s
    expect(document.querySelector('[data-slot="pix-panel"]')).toBeNull()
    await advance(20_000)
    expect(checks()).toBe(4)
    await choosePix()
    const code = within(panel()).getByRole('textbox', { name: 'Código Pix copia e cola' })
    expect((code as HTMLInputElement).value).toBe(PIX.qrCode)
    // o mesmo código gerado nesta tela: a duração cheia segue
    expect(panel().textContent).toContain('Este código vale por 60 minutos.')
    expect(document.activeElement).not.toBe(button('Copiar código'))
    expect(initiate).toHaveBeenCalledTimes(1)
    expect(openPix).toHaveBeenCalledTimes(1)
    expect(turnstile.getToken).toHaveBeenCalledTimes(1)
    // voltar ao Pix não recomeça a espera: o mesmo ritmo, a mesma referência
    await advance(5_000)
    expect(estado.mock.calls).toEqual(Array.from({ length: 5 }, () => [REF]))
  })

  test.each(['pago', 'em_analise'])(
    'com o Cartão marcado, o Pix %s leva à Confirmação',
    async (state) => {
      await generated()
      await chooseCard()
      estado.mockReturnValue({ status: 200, body: { estado: state } })
      await advance(5_000)
      expect(router.replace).toHaveBeenCalledWith(PAID_URL)
    },
  )

  test('com o Cartão marcado, o código vence: ao voltar ao Pix, o motivo e "Gerar novo código", sem pular o foco', async () => {
    await generated()
    await chooseCard()
    estado.mockReturnValue({ status: 200, body: { estado: 'cancelado' } })
    await advance(5_000)
    await advance(20_000)
    expect(checks()).toBe(1)

    await choosePix()
    expect(qr()).toBeNull()
    expect(panel().textContent).toContain(ENDED.cancelado)
    // o cliente não estava no código: o foco fica onde está
    expect(document.activeElement).not.toBe(button('Gerar novo código'))
    initiate.mockResolvedValueOnce({
      status: 200,
      body: { ...CREATED, reference: 'ref-pix-2' },
    })
    await click(button('Gerar novo código'))
    await settle()
    expect(qr()).toBeTruthy()
    expect(notice().textContent).toBe('')
  })

  const CONFIRMING = 'Seu pagamento está sendo confirmado. Não pague de novo.'

  describe('409 `confirmando` (o pagamento anterior está sendo confirmado)', () => {
    const confirming = () =>
      initiate.mockResolvedValueOnce({
        status: 200,
        body: refused(409, CONFIRMING, { code: 'confirmando' }),
      })
    const actions = () =>
      [...within(panel()).queryAllByRole('button'), ...within(panel()).queryAllByRole('link')].map(
        (element) => element.textContent,
      )

    /** O código venceu na tela (o servidor ainda diz "aguardando") e o cliente pede outro. */
    async function refusedAfterTheCodeLeft() {
      await generated()
      await advance(ENDS_MS)
      const before = checks()
      confirming()
      await click(button('Gerar novo código'))
      await settle()
      return before
    }

    test('a mensagem com o foco, sem botão de gerar nem carrinho; confere a referência do código que saiu, na hora e a cada 5 s, até a Confirmação', async () => {
      const before = await refusedAfterTheCodeLeft()
      expect(focusedText()).toBe(CONFIRMING)
      expect(actions()).toEqual([])
      expect(checks()).toBe(before + 1)
      await advance(5_000)
      expect(checks()).toBe(before + 2)
      expect(estado.mock.calls.every(([ref]) => ref === REF)).toBe(true)
      expect(router.replace).not.toHaveBeenCalled()

      estado.mockReturnValue({ status: 200, body: { estado: 'pago' } })
      await advance(5_000)
      expect(router.replace).toHaveBeenCalledWith(PAID_URL)
      expect(initiate).toHaveBeenCalledTimes(2)
    })

    test('trocar para Cartão e voltar: segue conferindo, com a mensagem e sem botão de gerar', async () => {
      const before = await refusedAfterTheCodeLeft()
      await chooseCard()
      await advance(5_000)
      expect(checks()).toBe(before + 2)
      await choosePix()
      expect(panel().textContent).toContain(CONFIRMING)
      expect(actions()).toEqual([])
      estado.mockReturnValue({ status: 200, body: { estado: 'em_analise' } })
      await advance(5_000)
      expect(router.replace).toHaveBeenCalledWith(PAID_URL)
    })

    // Texto 9 do dono (07/12/2026): o motivo que manda gerar um novo ("Gere um novo para
    // pagar.") vem com o botão de gerar código novo, nunca com "Tentar de novo".
    test.each([
      [
        'expirado',
        { status: 200, body: { estado: 'expirado' } },
        ENDED.expirado,
        'Gerar novo código',
      ],
      [
        'cancelado',
        { status: 200, body: { estado: 'cancelado' } },
        ENDED.cancelado,
        'Gerar novo código',
      ],
      // sem referência do servidor, a espera é do código que saiu desta tela: "este código Pix"
      [
        'recusado',
        { status: 200, body: { estado: 'recusado' } },
        ENDED.recusado,
        'Gerar novo código',
      ],
      ['404', { status: 404, body: null }, UNCHECKED, 'Tentar de novo'],
    ])(
      'a referência conferida não é a que está sendo confirmada (%s): para de conferir e deixa gerar de novo',
      async (_name, reply, ended, action) => {
        const before = await refusedAfterTheCodeLeft()
        expect(actions()).toEqual([])
        estado.mockReturnValue(reply)
        await advance(5_000)
        expect(message()).toBe(ended)
        expect(panel().textContent).not.toContain(CONFIRMING)
        expect(actions()).toEqual([action])
        await advance(60_000)
        expect(checks()).toBe(before + 2)
      },
    )

    test('2 min 30 s sem confirmação: confere uma última vez e deixa tentar de novo (token novo)', async () => {
      const before = await refusedAfterTheCodeLeft()
      await advance(149_999)
      expect(actions()).toEqual([])
      await advance(1)
      expect(message()).toBe(UNCHECKED)
      expect(panel().textContent).not.toContain(CONFIRMING)
      expect(actions()).toEqual(['Tentar de novo'])
      // 1 na hora + 29 a cada 5 s + a última
      expect(checks()).toBe(before + 31)
      await advance(60_000)
      expect(checks()).toBe(before + 31)

      // o código novo vence 1 h depois (o relógio do teste já passou do 1º vencimento)
      initiate.mockResolvedValueOnce({
        status: 200,
        body: {
          ...CREATED,
          reference: 'ref-pix-2',
          pix: { ...PIX, expiresAt: '2026-12-01T19:31:00.000Z' },
        },
      })
      await click(button('Tentar de novo'))
      await settle()
      expect(bodies()[2]!.turnstileToken).toBe('token-3')
      expect(qr()).toBeTruthy()
    })

    test('confirmado na última consulta da espera → a Confirmação', async () => {
      await refusedAfterTheCodeLeft()
      await setVisibility('hidden')
      estado.mockReturnValue({ status: 200, body: { estado: 'pago' } })
      await advance(150_000)
      expect(router.replace).toHaveBeenCalledWith(PAID_URL)
    })

    test('sem código nesta tela (nada a conferir): a mensagem e "Tentar de novo", sem ir ao carrinho', async () => {
      confirming()
      await renderStep()
      await choosePix()
      await generate()
      await settle()
      expect(focusedText()).toBe(CONFIRMING)
      expect(actions()).toEqual(['Tentar de novo'])
      await advance(30_000)
      expect(checks()).toBe(0)
    })

    describe('com a referência da tentativa em curso (`details.reference`)', () => {
      /** A tentativa que o servidor diz estar em curso (de outra aba, ou do cartão). */
      const ONGOING = 'ref-em-curso'
      const ONGOING_URL = `/checkout/confirmacao/${ONGOING}`
      const IN_PROGRESS =
        'Seu pagamento anterior ainda está em andamento. Aguarde um instante antes de tentar de novo.'
      /** A mensagem do servidor para o Pix desta compra sendo gerado (texto do dono, 17/12/2026). */
      const PIX_GENERATING =
        'Um código Pix desta compra ainda está sendo gerado. Aguarde um instante e tente de novo.'
      const refusedWith = (code: string, message: string) =>
        initiate.mockResolvedValueOnce({
          status: 200,
          body: refused(409, message, { code, details: { reference: ONGOING } }),
        })
      /** A tela pronta, sem nenhum código antes, e "Gerar código Pix" recusado. */
      async function refusedFirst(code = 'confirmando', message = CONFIRMING) {
        refusedWith(code, message)
        await renderStep()
        await choosePix()
        await generate()
        await settle()
      }

      test('espera ela, mesmo sem código vencido antes: na hora e a cada 5 s, sem botão; confirmada → a Confirmação dela', async () => {
        await refusedFirst()
        expect(focusedText()).toBe(CONFIRMING)
        expect(actions()).toEqual([])
        expect(estado.mock.calls).toEqual([[ONGOING]])
        await advance(5_000)
        expect(estado.mock.calls).toEqual([[ONGOING], [ONGOING]])
        expect(router.replace).not.toHaveBeenCalled()

        estado.mockReturnValue({ status: 200, body: { estado: 'pago' } })
        await advance(5_000)
        expect(router.replace).toHaveBeenCalledExactlyOnceWith(ONGOING_URL)
      })

      test('com um código que venceu antes, espera a do servidor, não a do código', async () => {
        await generated()
        await advance(ENDS_MS)
        const before = checks()
        refusedWith('confirmando', CONFIRMING)
        await click(button('Gerar novo código'))
        await settle()
        await advance(5_000)
        expect(estado.mock.calls.slice(before)).toEqual([[ONGOING], [ONGOING]])
        estado.mockReturnValue({ status: 200, body: { estado: 'em_analise' } })
        await advance(5_000)
        expect(router.replace).toHaveBeenCalledExactlyOnceWith(ONGOING_URL)
      })

      test.each(['recusado', 'cancelado', 'expirado'] as const)(
        'a tentativa em curso %s: para de conferir e deixa tentar de novo',
        async (state) => {
          await refusedFirst()
          estado.mockReturnValue({ status: 200, body: { estado: state } })
          await advance(5_000)
          expect(message()).toBe(EARLIER)
          expect(actions()).toEqual(['Tentar de novo'])
          await advance(60_000)
          expect(checks()).toBe(2)
          expect(router.replace).not.toHaveBeenCalled()
        },
      )

      test.each(['recusado', 'cancelado', 'expirado'] as const)(
        'a tentativa em curso %s: a mensagem dela sai e entra o motivo, anunciado sem mexer no foco',
        async (state) => {
          await refusedFirst()
          expect(message()).toBe(CONFIRMING)
          expect(notice().textContent).toBe('')
          // o cliente saiu da mensagem: o fim da espera não traz o foco de volta
          const radio = screen.getByRole('radio', { name: 'Pix' })
          act(() => radio.focus())

          estado.mockReturnValue({ status: 200, body: { estado: state } })
          await advance(5_000)
          expect(message()).toBe(EARLIER)
          expect(panel().textContent).not.toContain(CONFIRMING)
          expect(notice().textContent).toBe(EARLIER)
          expect(document.activeElement).toBe(radio)
          expect(qr()).toBeNull()
        },
      )

      test('a referência que o servidor não conhece (404) → "Não foi possível conferir o pagamento" no lugar da mensagem, anunciado, com "Tentar de novo"', async () => {
        estado.mockReturnValue({ status: 404, body: null })
        await refusedFirst()
        expect(message()).toBe(UNCHECKED)
        expect(panel().textContent).not.toContain(CONFIRMING)
        expect(notice().textContent).toBe(UNCHECKED)
        expect(actions()).toEqual(['Tentar de novo'])
        await advance(60_000)
        expect(checks()).toBe(1)
      })

      test.each([
        ['`aguardando`', { status: 200, body: { estado: 'aguardando' } }, UNCHECKED],
        ['503', { status: 503, body: null }, UNCHECKED],
        // a tentativa anterior que o servidor indicou: nunca "este código Pix" (dono, 07/12/2026)
        ['`cancelado`', { status: 200, body: { estado: 'cancelado' } }, EARLIER],
        ['`recusado`', { status: 200, body: { estado: 'recusado' } }, EARLIER],
        ['`expirado`', { status: 200, body: { estado: 'expirado' } }, EARLIER],
        // fechada sem nada no Mercado Pago (decisão do dono, 07/12/2026): nunca "não aprovado"
        [
          '`sem_cobranca`',
          { status: 200, body: { estado: 'sem_cobranca' } },
          'Não encontramos cobrança deste pagamento. Você pode tentar de novo com o cartão ou pagar com Pix.',
        ],
      ])(
        'a espera acaba e a última consulta diz %s: a mensagem dela sai e entra o que houve, anunciado, com "Tentar de novo"',
        async (_name, last, ended) => {
          await refusedFirst()
          await advance(149_999)
          expect(message()).toBe(CONFIRMING)
          expect(notice().textContent).toBe('')
          expect(actions()).toEqual([])
          estado.mockReturnValue(last)
          await advance(1)
          expect(message()).toBe(ended)
          expect(panel().textContent).not.toContain(CONFIRMING)
          expect(notice().textContent).toBe(ended)
          expect(actions()).toEqual(['Tentar de novo'])
          // 1 na hora + 29 a cada 5 s + a última
          expect(checks()).toBe(31)
          // o "sem cobrança" e o fim da tentativa anterior nunca têm cara de recusa: cor de
          // aviso (dono, 07/12/2026); o "não conferido", cor de erro
          const tone = panel().querySelector('p[tabindex="-1"]')!.className
          expect(tone).toContain(
            ended === UNCHECKED ? 'text-feedback-erro-texto' : 'text-feedback-aviso-texto',
          )
        },
      )

      test.each([
        ['`confirmando` sem referência', 'confirmando', CONFIRMING],
        ['`em_andamento` sem referência', 'em_andamento', IN_PROGRESS],
      ])(
        'depois de uma espera que acabou em recusa, outra tentativa recusada (%s) mostra a mensagem dela, não o fim da espera anterior',
        async (_name, code, refusal) => {
          await refusedFirst()
          estado.mockReturnValue({ status: 200, body: { estado: 'recusado' } })
          await advance(5_000)
          expect(message()).toBe(EARLIER)

          initiate.mockResolvedValueOnce({ status: 200, body: refused(409, refusal, { code }) })
          await click(button('Tentar de novo'))
          await settle()
          expect(focusedText()).toBe(refusal)
          expect(panel().textContent).not.toContain(EARLIER)
          expect(notice().textContent).toBe('')
          expect(actions()).toEqual(['Tentar de novo'])
          expect(checks()).toBe(2)
        },
      )

      // O QR de outra aba pode cobrar outro frete ou endereço: dela, só o estado.
      test.each(['aguardando', 'recusado'])(
        'o estado dela (%s) traz um Pix: nenhum QR aparece',
        async (state) => {
          estado.mockReturnValue({ status: 200, body: { estado: state, pix: PIX } })
          await refusedFirst()
          expect(checks()).toBe(1)
          expect(qr()).toBeNull()
          await advance(5_000)
          expect(checks()).toBeGreaterThan(0)
          expect(qr()).toBeNull()
          expect(within(panel()).queryByRole('textbox')).toBeNull()
          expect(panel().textContent).not.toContain(PIX.qrCode)
        },
      )

      // P-1106, item 1.2: o Pix desta compra sendo gerado (outra aba, ou o "Tentar de novo").
      test('`pix_gerando`: a mensagem do servidor (cor de aviso, com o foco) e "Tentar de novo", nunca "sendo confirmado"; a tela confere ela: paga → a Confirmação dela', async () => {
        await refusedFirst('pix_gerando', PIX_GENERATING)
        expect(focusedText()).toBe(PIX_GENERATING)
        expect(panel().querySelector('p[tabindex="-1"]')!.className).toContain(
          'text-feedback-aviso-texto',
        )
        expect(panel().textContent).not.toContain(CONFIRMING)
        expect(actions()).toEqual(['Tentar de novo'])
        expect(estado.mock.calls).toEqual([[ONGOING]])
        // o código chegou (na outra aba): nenhum QR daqui, a mensagem fica
        estado.mockReturnValue({ status: 200, body: { estado: 'aguardando', pix: PIX } })
        await advance(5_000)
        expect(qr()).toBeNull()
        expect(message()).toBe(PIX_GENERATING)
        estado.mockReturnValue({ status: 200, body: { estado: 'pago' } })
        await advance(5_000)
        expect(router.replace).toHaveBeenCalledExactlyOnceWith(ONGOING_URL)
      })

      test('`pix_gerando` e a espera dela acaba sem notícia: a mensagem do servidor fica, sem "não conferido"', async () => {
        await refusedFirst('pix_gerando', PIX_GENERATING)
        estado.mockReturnValue({ status: 200, body: { estado: 'gerando' } })
        await advance(150_000)
        expect(message()).toBe(PIX_GENERATING)
        expect(panel().textContent).not.toContain(UNCHECKED)
        expect(actions()).toEqual(['Tentar de novo'])
      })

      test('`em_andamento`: a mensagem e "Tentar de novo", e a tela também espera ela; confirmada → a Confirmação dela', async () => {
        await refusedFirst('em_andamento', IN_PROGRESS)
        expect(focusedText()).toBe(IN_PROGRESS)
        expect(actions()).toEqual(['Tentar de novo'])
        expect(estado.mock.calls).toEqual([[ONGOING]])
        estado.mockReturnValue({ status: 200, body: { estado: 'pago' } })
        await advance(5_000)
        expect(router.replace).toHaveBeenCalledExactlyOnceWith(ONGOING_URL)
      })

      test.each(['recusado', 'cancelado', 'expirado'] as const)(
        '`em_andamento`, a tentativa em curso %s: a mensagem dela sai e entra o motivo, anunciado sem mexer no foco',
        async (state) => {
          await refusedFirst('em_andamento', IN_PROGRESS)
          expect(message()).toBe(IN_PROGRESS)
          const radio = screen.getByRole('radio', { name: 'Pix' })
          act(() => radio.focus())

          estado.mockReturnValue({ status: 200, body: { estado: state } })
          await advance(5_000)
          expect(message()).toBe(EARLIER)
          expect(panel().textContent).not.toContain(IN_PROGRESS)
          expect(notice().textContent).toBe(EARLIER)
          expect(document.activeElement).toBe(radio)
          expect(actions()).toEqual(['Tentar de novo'])
        },
      )
    })
  })

  describe('código na tela e tentativa em curso: uma espera nunca pausa a outra', () => {
    /** A tentativa que o servidor diz estar em curso (a recusa do "Pagar" do Cartão). */
    const ONGOING = 'ref-em-curso'
    const IN_PROGRESS =
      'Seu pagamento anterior ainda está em andamento. Aguarde um instante antes de tentar de novo.'
    const CARD = { mercadoPagoPublicKey: 'TEST-chave-publica-de-teste' }
    /** O que o "Pagar" do Brick entrega: o token e o CPF do titular. */
    const FORM = {
      token: 'token-do-cartao',
      payment_method_id: 'master',
      installments: 1,
      payer: { identification: { type: 'CPF', number: CPF } },
    }

    /** O SDK falso do Mercado Pago: o Brick fica pronto sozinho e guarda o "Pagar" dele. */
    let brickPay: CardPaymentSettings['callbacks']['onSubmit'] | undefined
    beforeEach(() => {
      brickPay = undefined
      vi.stubGlobal(
        'MercadoPago',
        class {
          bricks() {
            return {
              create: async (_name: string, _id: string, settings: CardPaymentSettings) => {
                brickPay = settings.callbacks.onSubmit
                queueMicrotask(settings.callbacks.onReady)
                return { unmount: () => undefined }
              },
            }
          }
        },
      )
    })

    /**
     * O Cartão marcado e o "Pagar" recusado pelo servidor, que indica a tentativa em curso;
     * `shown`: a mensagem em foco (a da recusa, ou o fim da espera que já acabou).
     */
    /**
     * O que entra no Cartão quando a espera da tentativa anterior (409) acaba sem cobrar: este
     * cartão nunca foi recusado (texto do dono, 07/12/2026).
     */
    const CARD_EARLIER =
      'O pagamento anterior não foi concluído. Você pode pagar com o cartão ou com Pix.'
    /** O fim da espera do cartão sem notícia (decisão do dono, 07/12/2026): nunca "tente de novo". */
    const CARD_LOST = 'Não conseguimos confirmar se o pagamento passou. Não pague de novo.'
    /** Um código que vence depois da espera do cartão (2 min 30 s). */
    const LONG = 30 * 60_000
    async function cardRefused(
      code: string,
      message: string,
      reference = ONGOING,
      shown = message,
    ) {
      initiate.mockResolvedValueOnce({
        status: 200,
        body: refused(409, message, { code, details: { reference } }),
      })
      await chooseCard()
      await settle()
      await act(async () => void brickPay!(FORM).catch(() => undefined))
      await settle()
      expect(focusedText()).toBe(shown)
    }
    test('o "Pagar" do Cartão apaga a recusa guardada do Pix: de volta ao Pix, nada do frete antigo, só o "Gerar código Pix"', async () => {
      const first = 'O frete mudou para R$ 31,90. Confira o novo total e confirme.'
      const second = 'O frete mudou para R$ 35,00. Confira o novo total e confirme.'
      initiate.mockResolvedValueOnce({
        status: 200,
        body: refused(409, first, { code: 'frete_mudou', details: { cents: 3190 } }),
      })
      await renderStep(CARD)
      await choosePix()
      await generate()
      await settle()
      expect(focusedText()).toBe(first)

      initiate.mockResolvedValueOnce({
        status: 200,
        body: refused(409, second, { code: 'frete_mudou', details: { cents: 3500 } }),
      })
      await chooseCard()
      await settle()
      // O frete novo ainda sem "Confirmar" (decisão do dono, 07/12/2026): o 1º "Pagar" só pede
      // a confirmação; confirmado, o 2º vai ao servidor.
      await act(async () => void brickPay!(FORM).catch(() => undefined))
      await settle()
      expect(initiate).toHaveBeenCalledTimes(1)
      await click(screen.getByRole('button', { name: 'Confirmar' }))
      await act(async () => void brickPay!(FORM).catch(() => undefined))
      await settle()
      expect(initiate).toHaveBeenCalledTimes(2)
      expect(focusedText()).toBe(second)

      await choosePix()
      expect(within(panel()).queryByText(first)).toBeNull()
      expect(button('Gerar código Pix')).toBeTruthy()
      expect(screen.queryByRole('button', { name: 'Confirmar' })).toBeNull()
    })

    test('o "Pagar" do Cartão que nem vai ao servidor (CNPJ no documento) não apaga a recusa do Pix', async () => {
      const first = 'O frete mudou para R$ 31,90. Confira o novo total e confirme.'
      initiate.mockResolvedValueOnce({
        status: 200,
        body: refused(409, first, { code: 'frete_mudou', details: { cents: 3190 } }),
      })
      await renderStep(CARD)
      await choosePix()
      await generate()
      await settle()
      await chooseCard()
      await settle()
      const company = { identification: { type: 'CNPJ', number: '11222333000181' } }
      await act(async () => void brickPay!({ ...FORM, payer: company }).catch(() => undefined))
      await settle()
      expect(initiate).toHaveBeenCalledTimes(1)

      await choosePix()
      expect(within(panel()).getByText(first)).toBeTruthy()
      expect(button('Confirmar')).toBeTruthy()
    })

    const saying = (state: string): Reply => ({ status: 200, body: { estado: state } })
    const UNKNOWN: Reply = { status: 404, body: null }
    /** O estado de cada tentativa no servidor; a que não está aqui, `aguardando`. */
    const serverSays = (replies: Record<string, Reply>) =>
      estado.mockImplementation((ref) => replies[ref] ?? saying('aguardando'))
    const checksOf = (reference: string) =>
      estado.mock.calls.filter(([ref]) => ref === reference).length
    const actions = () =>
      within(panel())
        .queryAllByRole('button')
        .map((element) => element.textContent)

    test('Cartão `confirmando` com outra referência: o código segue conferido no ritmo dele; pago nesse minuto → a Confirmação dele', async () => {
      await generated(CARD)
      await advance(3_000)
      await cardRefused('confirmando', CONFIRMING)
      expect(actions()).toEqual([])
      expect(estado.mock.calls).toEqual([[ONGOING]])
      await advance(2_000)
      expect(estado.mock.calls).toEqual([[ONGOING], [REF]])
      await advance(3_000)
      expect(estado.mock.calls).toEqual([[ONGOING], [REF], [ONGOING]])
      expect(router.replace).not.toHaveBeenCalled()

      serverSays({ [REF]: saying('pago') })
      await advance(2_000)
      expect(router.replace).toHaveBeenCalledExactlyOnceWith(PAID_URL)
    })

    // O "venceu" chega ao leitor de um jeito: pelo foco que sai do código ou pelo aviso. Com o
    // foco na mensagem da espera do cartão, só o aviso o diz.
    test('o código vence com o foco na mensagem da espera do cartão; a espera acaba recusada → o aviso diz o "venceu"', async () => {
      await generated(CARD)
      await advance(90_000)
      await cardRefused('confirmando', CONFIRMING)
      await choosePix()
      act(() => panel().querySelector<HTMLElement>('p[tabindex="-1"]')!.focus())
      await advance(30_000)
      expect(panel().textContent).toContain(CONFIRMING)
      serverSays({ [ONGOING]: saying('recusado') })
      await advance(5_000)
      expect(message()).toBe(OVERDUE)
      // o foco já estava na mensagem (o texto trocou embaixo dele, e isso não é lido): o aviso diz
      expect(notice().textContent).toBe(OVERDUE)
      // e o foco fica parado (senão o "venceu" seria lido 2 vezes)
      expect(document.activeElement).toBe(panel().querySelector('p[tabindex="-1"]'))
    })

    test('Cartão `confirmando` com outra referência, o código vence nessa espera: segue conferido pela folga, até a última consulta no fim dela; a espera do cartão acaba sem notícia → o Pix mostra a resposta perdida, sem gerar e sem consultar de novo', async () => {
      await generated(CARD)
      await advance(90_000)
      await cardRefused('confirmando', CONFIRMING)
      await choosePix()
      expect(panel().textContent).toContain(CONFIRMING)
      expect(qr()).toBeNull()
      // a cada 5 s até o vencimento (18 antes da recusa + 6)
      await advance(29_999)
      expect(checksOf(REF)).toBe(23)
      await advance(1)
      expect(checksOf(REF)).toBe(24)
      // a mensagem segue no lugar do código: o motivo só é dito quando ela sai
      expect(panel().textContent).toContain(CONFIRMING)
      expect(panel().textContent).not.toContain(ENDED.expirado)
      expect(notice().textContent).toBe('')
      expect(actions()).toEqual([])

      // a folga do código (2 min) e a espera do cartão (2 min 30 s) acabam juntas, aos 4 min
      await advance(115_000)
      expect(panel().textContent).toContain(CONFIRMING)
      expect(checksOf(REF)).toBe(47)
      await advance(5_000)
      expect(panel().textContent).not.toContain(CONFIRMING)
      // o cartão pode ter cobrado: até o "Conferir", o Pix não gera
      expect(panel().textContent).toContain(CARD_LOST)
      expect(actions()).toEqual([])
      expect(checksOf(REF)).toBe(48)
      await advance(60_000)
      expect(checksOf(REF)).toBe(48)
    })

    test('Cartão `em_andamento` com a referência: o QR segue à vista e conferido; o servidor diz `cancelado` → o QR sai com o motivo na consulta seguinte', async () => {
      await generated(CARD)
      await advance(3_000)
      await cardRefused('em_andamento', IN_PROGRESS)
      await choosePix()
      expect(qr()).toBeTruthy()
      await advance(2_000)
      expect(estado.mock.calls).toEqual([[ONGOING], [REF]])
      expect(qr()).toBeTruthy()

      // o servidor cancelou o Pix antes de cobrar o cartão
      serverSays({ [REF]: saying('cancelado') })
      await advance(4_999)
      expect(qr()).toBeTruthy()
      await advance(1)
      expect(qr()).toBeNull()
      expect(panel().textContent).toContain(ENDED.cancelado)
      expect(notice().textContent).toBe(ENDED.cancelado)
      expect(actions()).toEqual(['Gerar novo código'])
    })

    test('Cartão `em_andamento` com a referência: o código vence pelo relógio dele, não pelo da tentativa', async () => {
      await generated(CARD)
      await advance(90_000)
      await cardRefused('em_andamento', IN_PROGRESS)
      await choosePix()
      await advance(29_999)
      expect(qr()).toBeTruthy()
      await advance(1)
      expect(qr()).toBeNull()
      // vencido, conferido pela folga (item 2.1): "venceu, se já pagou aparece aqui", com o botão
      expect(notice().textContent).toBe(OVERDUE)
      expect(actions()).toEqual(['Gerar novo código'])
      await advance(119_999)
      expect(notice().textContent).toBe(OVERDUE)
    })

    // No Cartão, o fim da espera troca a mensagem do `em_andamento` pelo que houve.
    test.each([['recusado', saying('recusado'), CARD_EARLIER]])(
      'a espera da tentativa em curso acaba (%s): nenhum "não conferido" no código, que segue conferido sem atraso',
      async (_name, reply, onCard) => {
        await generated(CARD)
        await advance(3_000)
        serverSays({ [ONGOING]: reply })
        await cardRefused('em_andamento', IN_PROGRESS, ONGOING, onCard)
        await choosePix()
        expect(qr()).toBeTruthy()
        expect(panel().textContent).not.toContain(UNCHECKED)
        expect(notice().textContent).toBe('')
        expect(actions()).toEqual(['Copiar código'])
        await advance(2_000)
        expect(estado.mock.calls).toEqual([[ONGOING], [REF]])
        await advance(5_000)
        expect(estado.mock.calls).toEqual([[ONGOING], [REF], [REF]])
      },
    )

    test('a tentativa em curso que o servidor não conhece (404): o cartão sem notícia → o Pix mostra a resposta perdida, sem o código e sem gerar', async () => {
      await generated(CARD)
      await advance(3_000)
      serverSays({ [ONGOING]: UNKNOWN })
      await cardRefused('em_andamento', IN_PROGRESS, ONGOING, CARD_LOST)
      await choosePix()
      expect(qr()).toBeNull()
      expect(panel().textContent).toContain(CARD_LOST)
      expect(actions()).toEqual([])
    })

    test('a espera do `confirmando` do cartão acaba sem notícia: o código segue conferido a espera inteira, mas fica fora da vista (o cartão pode ter cobrado) até o "Conferir"', async () => {
      await generated(CARD, LONG)
      await advance(3_000)
      await cardRefused('confirmando', CONFIRMING)
      await choosePix()
      await advance(149_999)
      expect(qr()).toBeNull()
      expect(panel().textContent).toContain(CONFIRMING)
      expect(checksOf(REF)).toBe(30)
      await advance(1)
      expect(qr()).toBeNull()
      expect(panel().textContent).toContain(CARD_LOST)
      expect(panel().textContent).not.toContain(UNCHECKED)
      // 1 na hora + 29 a cada 5 s + a última
      expect(checksOf(ONGOING)).toBe(31)
      await advance(2_000)
      expect(checksOf(REF)).toBe(31)
      await advance(30_000)
      expect(checksOf(ONGOING)).toBe(31)
    })

    test('a espera do código parou (404): o fim da espera da tentativa em curso não a religa por baixo do "não conferido"', async () => {
      serverSays({ [REF]: UNKNOWN })
      await generated(CARD)
      await advance(5_000)
      expect(panel().textContent).toContain(UNCHECKED)

      serverSays({ [ONGOING]: saying('recusado') })
      await cardRefused('em_andamento', IN_PROGRESS, ONGOING, CARD_EARLIER)
      await choosePix()
      await advance(30_000)
      expect(estado.mock.calls).toEqual([[REF], [ONGOING]])
      expect(panel().textContent).toContain(UNCHECKED)

      await click(button('Tentar de novo'))
      await settle()
      expect(checksOf(REF)).toBe(2)
      expect(panel().textContent).not.toContain(UNCHECKED)
    })

    describe('a tentativa em curso é a do código na tela (a mesma referência)', () => {
      test('uma consulta só por ciclo, a do código; a espera do cartão acaba → a resposta perdida e "Conferir" no Cartão (nunca "Tentar de novo")', async () => {
        await generated(CARD, LONG)
        await advance(3_000)
        await cardRefused('confirmando', CONFIRMING, REF)
        expect(actions()).toEqual([])
        expect(checks()).toBe(0)
        await advance(2_000)
        expect(checks()).toBe(1)
        await advance(145_000)
        expect(checks()).toBe(30)
        await advance(2_999)
        expect(actions()).toEqual([])
        await advance(1)
        expect(panel().textContent).toContain(CARD_LOST)
        expect(panel().textContent).not.toContain(CONFIRMING)
        expect(actions()).toEqual(['Conferir'])
        expect(checks()).toBe(30)
        expect(estado.mock.calls.every(([ref]) => ref === REF)).toBe(true)
        // o código segue valendo e conferido, fora da vista até o "Conferir"
        await advance(2_000)
        expect(checks()).toBe(31)
        await choosePix()
        expect(qr()).toBeNull()
        expect(panel().textContent).toContain(CARD_LOST)
      })

      test.each(['pago', 'em_analise'])('%s → a Confirmação, uma vez só', async (state) => {
        await generated(CARD)
        await advance(3_000)
        await cardRefused('confirmando', CONFIRMING, REF)
        serverSays({ [REF]: saying(state) })
        await advance(2_000)
        expect(router.replace).toHaveBeenCalledExactlyOnceWith(PAID_URL)
        expect(checks()).toBe(1)
      })

      test('cancelada → o código sai e, conferida de novo na hora, "Tentar de novo" no Cartão; o motivo no Pix', async () => {
        await generated(CARD)
        await advance(3_000)
        await cardRefused('confirmando', CONFIRMING, REF)
        serverSays({ [REF]: saying('cancelado') })
        await advance(2_000)
        expect(actions()).toEqual(['Tentar de novo'])
        expect(checks()).toBe(2)
        await advance(60_000)
        expect(checks()).toBe(2)
        await choosePix()
        expect(panel().textContent).toContain(ENDED.cancelado)
        expect(actions()).toEqual(['Gerar novo código'])
      })

      test('o código vence no minuto, ainda `aguardando`: a mensagem fica e a tentativa segue conferida pela espera dele, na folga (item 2.1)', async () => {
        await generated(CARD)
        await advance(90_000)
        await cardRefused('confirmando', CONFIRMING, REF)
        // 18 antes da recusa + 5 a cada 5 s
        await advance(29_999)
        expect(checks()).toBe(23)
        // na validade, a espera do código segue (uma consulta só, no ritmo dele)
        await advance(1)
        expect(checks()).toBe(24)
        expect(panel().textContent).toContain(CONFIRMING)
        expect(actions()).toEqual([])
        await advance(5_000)
        expect(checks()).toBe(25)
        expect(actions()).toEqual([])

        serverSays({ [REF]: saying('pago') })
        await advance(5_000)
        expect(router.replace).toHaveBeenCalledExactlyOnceWith(PAID_URL)
      })

      test('com a espera do código parada (404), a da tentativa confere na hora', async () => {
        serverSays({ [REF]: UNKNOWN })
        await generated(CARD)
        await advance(5_000)
        expect(checks()).toBe(1)
        await cardRefused('confirmando', CONFIRMING, REF, CARD_LOST)
        expect(checks()).toBe(2)
        expect(panel().textContent).not.toContain(CONFIRMING)
        expect(actions()).toEqual(['Conferir'])
        await advance(60_000)
        expect(checks()).toBe(2)
      })
    })
  })

  test('Pix reaberto sem o CPF (F5) que vence: "Gerar novo código" leva à Entrega com o foco no CPF', async () => {
    openPix.mockReturnValue({ status: 200, body: { reference: REF, pix: PIX } })
    estado.mockReturnValue({ status: 200, body: { estado: 'expirado' } })
    await renderStep({ cpf: false })
    // reaberto: o Pix marcado e o código à vista, sem gerar
    expect(qr()).toBeTruthy()
    expect(openPix.mock.calls[0]![0]).not.toHaveProperty('cpf')
    await advance(5_000)
    await click(button('Gerar novo código'))
    await settle()
    expect(turnstile.getToken).not.toHaveBeenCalled()
    expect(initiate).not.toHaveBeenCalled()
    expect(router.push).toHaveBeenCalledWith('/checkout/entrega')
    expect(checkout.takeFocusRequest()).toBe('cpf')
  })
})

/**
 * O Pix criado sem código (P-1106, item 1.1 da auditoria de 17/12/2026): o `initiate` responde
 * `pixGerando` com a referência e o prazo, sem `pix`. A tela diz que está gerando (texto do dono) e
 * busca o código no estado da compra; sem ele em ~90 s, a Confirmação (decisão B do dono).
 */
describe('PixPanel — o código Pix sendo gerado (P-1106)', () => {
  const REF = CREATED.reference
  const PAID_URL = `/checkout/confirmacao/${REF}`
  const GENERATING = 'Gerando seu código Pix. Isso leva alguns segundos. Não feche esta página.'
  const GENERIC = 'Não foi possível iniciar o pagamento. Tente de novo.'
  const GENERATING_BODY = {
    reference: REF,
    status: 'in_process',
    pixGerando: true,
    days: { prazoMin: 3, prazoMax: 5, chegaAte: '2026-12-08' },
  }
  const ARRIVED = { status: 200, body: { estado: 'aguardando', pix: PIX } }
  const GERANDO = { status: 200, body: { estado: 'gerando' } }

  const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
  const checks = () => estado.mock.calls.length
  const notice = () => panel().querySelector('[data-slot="pix-notice"]')!
  const generatingBlock = () => panel().querySelector<HTMLElement>('[data-slot="pix-generating"]')
  const qr = () => within(panel()).queryByRole('img', { name: /QR Code do Pix/ })

  /** A tela depois do "Gerar código Pix" com o Pix criado sem código. */
  async function generating() {
    initiate.mockResolvedValueOnce({ status: 200, body: GENERATING_BODY })
    await renderStep()
    await choosePix()
    await generate()
    await settle()
  }

  beforeEach(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
  })
  afterEach(() => {
    Reflect.deleteProperty(document, 'visibilityState')
    vi.useRealTimers()
  })

  test('pixGerando → "Gerando seu código Pix…" com o indicador (região viva, com o foco), nunca "Não foi possível iniciar"; o prazo gravado; a guarda segura', async () => {
    estado.mockReturnValue(GERANDO)
    await generating()

    const block = generatingBlock()!
    expect(block.getAttribute('role')).toBe('status')
    expect(block.textContent).toBe(GENERATING)
    // o indicador de carregamento, decorativo: o texto é o que se ouve
    expect(block.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
    expect(document.activeElement).toBe(block)
    expect(panel().textContent).not.toContain(GENERIC)
    expect(within(panel()).queryByRole('button')).toBeNull()
    expect(qr()).toBeNull()
    expect(checkout.shipping).toMatchObject({ minDays: 3, maxDays: 5, chegaAte: '2026-12-08' })
    expect(guard.paying).toBe(true)

    vi.useRealTimers()
    expect(await axeViolations(panel())).toEqual([])
  })

  // Texto A do plano v3 do P-1106 (dono, 17/12/2026; D-0063): o Cartão bloqueado com aviso.
  test('Pix sendo gerado → no Cartão, o aviso no lugar do Brick, sem botão; o código chega → o Brick volta', async () => {
    const CARD_PIX_GENERATING =
      'Seu código Pix ainda está sendo gerado. Aguarde um instante para pagar com cartão.'
    vi.stubGlobal(
      'MercadoPago',
      class {
        bricks() {
          return {
            create: async (_name: string, _id: string, settings: CardPaymentSettings) => {
              queueMicrotask(settings.callbacks.onReady)
              return { unmount: () => undefined }
            },
          }
        }
      },
    )
    estado.mockReturnValueOnce(GERANDO).mockReturnValue(ARRIVED)
    initiate.mockResolvedValueOnce({ status: 200, body: GENERATING_BODY })
    await renderStep({ mercadoPagoPublicKey: 'TEST-chave-publica-de-teste' })
    await choosePix()
    await generate()
    await settle()
    await click(
      within(screen.getByRole('radiogroup', { name: 'Forma de pagamento' })).getByRole('radio', {
        name: 'Cartão de crédito',
      }),
    )
    await settle()
    const card = () => document.querySelector<HTMLElement>('[data-slot="card-panel"]')!
    expect(card().textContent).toBe(CARD_PIX_GENERATING)
    expect(card().querySelector('[data-slot="card-brick"]')).toBeNull()
    expect(within(card()).queryByRole('button')).toBeNull()
    await advance(10_000)
    expect(card().textContent).not.toContain(CARD_PIX_GENERATING)
    expect(card().querySelector('[data-slot="card-brick"]')).not.toBeNull()
  })

  // WCAG 3.2: o código que chega até 90 s depois não puxa o foco de quem já foi a outro lugar.
  test('o código chega com o foco fora do painel (a cliente foi ao resumo) → o foco fica onde está; "Código Pix pronto." anunciado', async () => {
    estado.mockReturnValueOnce(GERANDO).mockReturnValue(ARRIVED)
    await generating()
    const outside = document.body.appendChild(document.createElement('button'))
    act(() => outside.focus())
    await advance(10_000)
    expect(qr()).not.toBeNull()
    expect(document.activeElement).toBe(outside)
    expect(notice().textContent).toBe('Código Pix pronto.')
    // nem depois, quando o "pronto" sai do aviso
    await advance(5_000)
    expect(document.activeElement).toBe(outside)
    outside.remove()
  })

  test('"Código Pix pronto." é dito uma vez: some do aviso depois de lido, e não volta com o "Tentar de novo" da consulta', async () => {
    estado.mockReturnValueOnce(GERANDO).mockReturnValue(ARRIVED)
    await generating()
    await advance(10_000)
    expect(notice().textContent).toBe('Código Pix pronto.')
    const said: string[] = []
    new MutationObserver(() => said.push(notice().textContent ?? '')).observe(notice(), {
      childList: true,
      characterData: true,
      subtree: true,
    })
    estado.mockReturnValue({ status: 404, body: null })
    await advance(5_000)
    expect(button('Tentar de novo')).toBeTruthy()
    estado.mockReturnValue(ARRIVED)
    await click(button('Tentar de novo'))
    await settle()
    await advance(5_000)
    expect(said).not.toContain('Código Pix pronto.')
  })

  test('o código chega no estado da compra (aguardando com o pix) → o QR, o foco no "Copiar código" e "Código Pix pronto." só para o leitor', async () => {
    estado.mockReturnValueOnce(GERANDO).mockReturnValue(ARRIVED)
    await generating()
    expect(checks()).toBe(0)
    await advance(5_000)
    expect(estado.mock.calls).toEqual([[REF]])
    expect(generatingBlock()).not.toBeNull()
    expect(qr()).toBeNull()

    await advance(5_000)
    expect(generatingBlock()).toBeNull()
    expect(qr()).not.toBeNull()
    const code = within(panel()).getByRole('textbox', { name: 'Código Pix copia e cola' })
    expect((code as HTMLInputElement).value).toBe(PIX.qrCode)
    expect(document.activeElement).toBe(button('Copiar código'))
    expect(notice().textContent).toBe('Código Pix pronto.')
    expect(panel().textContent).toContain('Vale até 15:30')
    // a validade conta da criação, antes de o código chegar: só o "Vale até"
    expect(panel().textContent).not.toContain('vale por')
    expect(router.replace).not.toHaveBeenCalled()
    // a espera segue, agora a do código na tela
    await advance(5_000)
    expect(checks()).toBe(3)
    expect(guard.paying).toBe(true)
  })

  test('aguardando sem o pix (a leitura do Mercado Pago falhou) → segue gerando', async () => {
    estado.mockReturnValue({ status: 200, body: { estado: 'aguardando' } })
    await generating()
    await advance(20_000)
    expect(checks()).toBe(4)
    expect(generatingBlock()?.textContent).toBe(GENERATING)
    expect(router.replace).not.toHaveBeenCalled()
  })

  test('sem o código em 90 s → a Confirmação da referência (decisão B do dono)', async () => {
    estado.mockReturnValue(GERANDO)
    await generating()
    await advance(89_999)
    expect(router.replace).not.toHaveBeenCalled()
    await advance(1)
    expect(router.replace).toHaveBeenCalledExactlyOnceWith(PAID_URL)
    expect(panel().textContent).not.toContain(GENERIC)
  })

  test.each(['pago', 'em_analise', 'conferindo'])(
    '%s durante a espera → a Confirmação da referência',
    async (state) => {
      estado.mockReturnValue({ status: 200, body: { estado: state } })
      await generating()
      await advance(5_000)
      expect(router.replace).toHaveBeenCalledExactlyOnceWith(PAID_URL)
      await advance(60_000)
      expect(checks()).toBe(1)
    },
  )

  test.each([
    ['expirado', 'Este código Pix venceu. Gere um novo para pagar.', 'Gerar novo código'],
    ['cancelado', 'Este código Pix foi cancelado. Gere um novo para pagar.', 'Gerar novo código'],
    [
      'sem_cobranca',
      'Não encontramos cobrança deste pagamento. Você pode tentar de novo com o cartão ou pagar com Pix.',
      'Gerar novo código',
    ],
    // o Mercado Pago recusou o Pix que gerava: nenhum código foi visto (o genérico de sempre)
    ['recusado', GENERIC, 'Tentar de novo'],
  ])('%s durante a espera → "%s" e "%s"', async (state, text, action) => {
    estado.mockReturnValue({ status: 200, body: { estado: state } })
    await generating()
    await advance(5_000)
    expect(generatingBlock()).toBeNull()
    expect(panel().textContent).toContain(text)
    expect(button(action)).toBeTruthy()
    // o foco estava no aviso que saiu: vai à mensagem ou ao botão, nunca ao `body`
    expect(document.activeElement).not.toBe(document.body)
    expect(router.replace).not.toHaveBeenCalled()
    expect(guard.paying).toBe(false)
    await advance(30_000)
    expect(checks()).toBe(1)
  })
})

describe('Pix reaberto — só com o frete que o cliente vê', () => {
  const REF = CREATED.reference
  /** A rota de verdade: reabre só com o frete visto igual ao gravado na tentativa. */
  const pixChargedWith = (cents: number) =>
    openPix.mockImplementation((body) => ({
      status: 200,
      body:
        (body.shipping as { seenCents?: number }).seenCents === cents
          ? { reference: REF, pix: PIX }
          : { reference: null },
    }))
  const pixRadio = () =>
    within(screen.getByRole('radiogroup', { name: 'Forma de pagamento' })).getByRole('radio', {
      name: 'Pix',
    }) as HTMLInputElement

  test('frete visto igual ao da tentativa → reabre, e o QR diz o valor deste Pix', async () => {
    pixChargedWith(PAC.seenCents)
    await renderStep({ cpf: false })
    expect(openPix.mock.calls[0]![0].shipping).toEqual({
      service: 'pac',
      seenCents: 2490,
      seenMaxDays: PAC.maxDays,
    })
    expect(pixRadio().checked).toBe(true)
    expect(
      within(panel()).getByRole('img', { name: /^QR Code do Pix de R\$\s81,90$/ }),
    ).toBeTruthy()
    // item 2.5 da auditoria: reaberto, falta menos que a duração cheia; só o "Vale até"
    expect(panel().textContent).not.toContain('vale por')
    expect(panel().textContent).toContain('Vale até 15:30')
  })

  test('mesmo serviço recotado com outro preço → não reabre: "Gerar código Pix", com o frete novo no resumo', async () => {
    // gerou o Pix com R$ 24,90, voltou à Entrega e o PAC foi recotado para R$ 31,90
    sessionStorage.setItem(
      'checkout',
      JSON.stringify({
        version: 2,
        email: EMAIL,
        contact: CONTACT,
        delivery: DELIVERY,
        shipping: { ...PAC, seenCents: 3190 },
      }),
    )
    pixChargedWith(PAC.seenCents)
    await renderStep()
    expect(openPix.mock.calls[0]![0].shipping).toEqual({
      service: 'pac',
      seenCents: 3190,
      seenMaxDays: PAC.maxDays,
    })
    expect(pixRadio().checked).toBe(false)
    expect(summaryShipping()).toMatch(/R\$\s31,90/)
    await choosePix()
    // nenhum código antigo na tela: o próximo "Gerar" passa pela conferência do frete
    expect(within(panel()).queryByRole('img')).toBeNull()
    expect(button('Gerar código Pix')).toBeTruthy()
    expect(initiate).not.toHaveBeenCalled()
  })
})

// G11b: a rota do Pix aberto responde 400 ao pedido que ela não aceita (`{ reference: null }`).
// Não é o limite (429, ou 503 sem o IP): nenhum Pix a reabrir, e a tela segue para um pagamento
// novo, como sem Pix aberto.
describe('Pix reaberto — a rota recusa o pedido (400)', () => {
  test('400 → como sem Pix aberto: o Pix não vem marcado e "Gerar código Pix" gera um código novo', async () => {
    openPix.mockReturnValue({ status: 400, body: { reference: null } })
    initiate.mockResolvedValueOnce({ status: 200, body: CREATED })
    await renderStep()
    expect(openPix).toHaveBeenCalledTimes(1)
    const pix = within(screen.getByRole('radiogroup', { name: 'Forma de pagamento' })).getByRole(
      'radio',
      { name: 'Pix' },
    ) as HTMLInputElement
    expect(pix.checked).toBe(false)
    await choosePix()
    expect(within(panel()).queryByRole('img')).toBeNull()
    await generate()
    await settle()
    expect(initiate).toHaveBeenCalledTimes(1)
    expect(within(panel()).getByRole('img')).toBeTruthy()
  })
})

describe('useTurnstile (o de verdade, com o script da Cloudflare falso)', () => {
  const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
  type Options = {
    sitekey: string
    execution?: string
    callback: (token: string) => void
    'before-interactive-callback'?: () => void
    'after-interactive-callback'?: () => void
    'timeout-callback'?: () => void
  }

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
    type Seen = Pick<ReturnType<typeof useTurnstile>, 'getToken' | 'interactive'>
    const hook = {} as { current: Seen }
    function Host({ onRender }: { onRender: (seen: Seen) => void }) {
      const { getToken, container, interactive } = useTurnstile(TURNSTILE_TEST_SITE_KEY)
      useEffect(() => onRender({ getToken, interactive }))
      return <div ref={container} />
    }
    const view = render(
      <Host
        onRender={(seen) => {
          hook.current = seen
        }}
      />,
    )
    return Object.assign(hook, { unmount: view.unmount })
  }

  afterEach(() => {
    for (const script of scripts()) script.remove()
    Reflect.deleteProperty(window, 'turnstile')
  })

  // O "Pagar" que esperou o "Gerar código Pix" (um pagamento por vez) pede o token depois:
  // com o painel do Cartão já fora da tela, nada foi enviado e não há o que dizer.
  test('pedida depois de o painel sair da tela: acaba na hora, sem token (`left`) e sem widget', async () => {
    const hook = await mountHook()
    const api = fakeApi()
    Object.assign(window, { turnstile: api })
    await act(async () => void scripts()[0]!.dispatchEvent(new Event('load')))
    const { getToken } = hook.current
    act(() => hook.unmount())

    let result: TurnstileResult | undefined
    await act(async () => {
      result = await getToken()
    })
    expect(result).toEqual({ token: null, reason: 'left' })
    expect(api.render).not.toHaveBeenCalled()
  })

  test('token novo por tentativa, com a chave pública, no modo de execução sob pedido', async () => {
    const hook = await mountHook()
    expect(scripts()).toHaveLength(1)
    const api = fakeApi()
    Object.assign(window, { turnstile: api })
    await act(async () => void scripts()[0]!.dispatchEvent(new Event('load')))

    let first: TurnstileResult | undefined
    let second: TurnstileResult | undefined
    await act(async () => {
      first = await hook.current.getToken()
      second = await hook.current.getToken()
    })
    expect([first, second]).toEqual([{ token: 'cf-token-1' }, { token: 'cf-token-2' }])
    expect(api.render).toHaveBeenCalledTimes(2)
    for (const [, options] of api.render.mock.calls) {
      expect(options).toMatchObject({ sitekey: TURNSTILE_TEST_SITE_KEY, execution: 'execute' })
    }
    // cada widget sai depois de dar o token (o da Cloudflare vale uma vez só)
    expect(api.remove).toHaveBeenCalledTimes(2)
    // e o prazo de cada tentativa sai junto: nenhum temporizador fica para trás
    expect(vi.getTimerCount()).toBe(0)
  })

  const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

  test('desafio sem resposta da Cloudflare: em 30 s a tentativa acaba sem token (`failed`) e o widget sai', async () => {
    const hook = await mountHook()
    const api = fakeApi()
    api.execute.mockImplementation(() => undefined)
    Object.assign(window, { turnstile: api })
    await act(async () => void scripts()[0]!.dispatchEvent(new Event('load')))

    let token: TurnstileResult | undefined
    void hook.current.getToken().then((value) => (token = value))
    await advance(29_999)
    expect(api.execute).toHaveBeenCalledTimes(1)
    expect(token).toBeUndefined()
    expect(api.remove).not.toHaveBeenCalled()
    await advance(1)
    expect(token).toEqual({ token: null, reason: 'failed' })
    expect(api.remove.mock.calls).toEqual([['w1']])
  })

  // G11b: a tentativa que acabou no prazo fica acabada (o `settled`). O começo e o fim da
  // interação e o token que a Cloudflare mandar depois não ligam o aviso da interação, não armam
  // prazo nem tiram o widget de novo.
  test('a interação e o token que chegam depois do prazo de 30 s não mudam nada', async () => {
    const hook = await mountHook()
    const api = fakeApi()
    api.execute.mockImplementation(() => undefined)
    Object.assign(window, { turnstile: api })
    await act(async () => void scripts()[0]!.dispatchEvent(new Event('load')))

    let token: TurnstileResult | undefined
    void hook.current.getToken().then((value) => (token = value))
    await advance(30_000)
    expect(token).toEqual({ token: null, reason: 'failed' })
    const options = api.render.mock.calls[0]![1]
    await act(async () => {
      options['before-interactive-callback']!()
      options['after-interactive-callback']!()
      options.callback('cf-token-tardio')
    })
    await advance(0)
    expect(token).toEqual({ token: null, reason: 'failed' })
    expect(hook.current.interactive).toBe(false)
    expect(api.remove.mock.calls).toEqual([['w1']])
    expect(vi.getTimerCount()).toBe(0)
  })

  describe('desafio com interação (a Cloudflare pede um clique ao cliente)', () => {
    /** A tentativa parada no desafio: `options` são as que a loja deu ao widget. */
    async function challenged() {
      const hook = await mountHook()
      const api = fakeApi()
      api.execute.mockImplementation(() => undefined)
      Object.assign(window, { turnstile: api })
      await act(async () => void scripts()[0]!.dispatchEvent(new Event('load')))
      const seen: { token?: TurnstileResult } = {}
      void hook.current.getToken().then((value) => (seen.token = value))
      await advance(10_000)
      const options = api.render.mock.calls[0]![1]
      return { api, seen, options, hook }
    }

    test('enquanto o cliente resolve, o prazo de 30 s não corre; resolvido, o token', async () => {
      const { api, seen, options } = await challenged()
      await act(async () => options['before-interactive-callback']!())
      await advance(120_000)
      expect(seen.token).toBeUndefined()
      expect(api.remove).not.toHaveBeenCalled()
      await act(async () => {
        options['after-interactive-callback']!()
        options.callback('cf-token-resolvido')
      })
      expect(seen.token).toEqual({ token: 'cf-token-resolvido' })
      expect(vi.getTimerCount()).toBe(0)
    })

    // A tela avisa a cliente enquanto a Cloudflare pede o clique (`TurnstileSlot`, D-0058).
    test('`interactive` liga quando a Cloudflare pede o clique e desliga quando ele acaba', async () => {
      const { options, hook } = await challenged()
      expect(hook.current.interactive).toBe(false)
      await act(async () => options['before-interactive-callback']!())
      expect(hook.current.interactive).toBe(true)
      await act(async () => options['after-interactive-callback']!())
      expect(hook.current.interactive).toBe(false)
      await act(async () => options['before-interactive-callback']!())
      await act(async () => options.callback('cf-token-resolvido'))
      expect(hook.current.interactive).toBe(false)
    })

    test('o cliente não resolve e a Cloudflare esgota o tempo dela → sem token, `failed`', async () => {
      const { api, seen, options } = await challenged()
      await act(async () => options['before-interactive-callback']!())
      await advance(120_000)
      await act(async () => options['timeout-callback']!())
      expect(seen.token).toEqual({ token: null, reason: 'failed' })
      expect(api.remove.mock.calls).toEqual([['w1']])
    })

    test('o painel sai da tela no meio da interação (o desafio foi junto): a tentativa acaba na hora, sem token (`left`), e o widget sai', async () => {
      const { api, seen, options } = await challenged()
      await act(async () => options['before-interactive-callback']!())
      cleanup()
      await advance(0)
      expect(seen.token).toEqual({ token: null, reason: 'left' })
      expect(api.remove.mock.calls).toEqual([['w1']])
      expect(vi.getTimerCount()).toBe(0)
    })

    test('o painel sai da tela antes de qualquer interação: a tentativa também acaba na hora (`left`), e a resposta atrasada não muda nada', async () => {
      const { api, seen, options } = await challenged()
      cleanup()
      await advance(0)
      expect(seen.token).toEqual({ token: null, reason: 'left' })
      expect(api.remove.mock.calls).toEqual([['w1']])
      // a interação que a Cloudflare pedir depois não arma prazo nenhum
      await act(async () => {
        options['before-interactive-callback']!()
        options.callback('cf-token-tardio')
      })
      expect(seen.token).toEqual({ token: null, reason: 'left' })
      expect(vi.getTimerCount()).toBe(0)
    })

    test('a interação tem o teto dela: 5 min (a validade de um token) sem nenhuma resposta → sem token, `failed`', async () => {
      const { seen, options } = await challenged()
      await act(async () => options['before-interactive-callback']!())
      await advance(299_999)
      expect(seen.token).toBeUndefined()
      await advance(1)
      expect(seen.token).toEqual({ token: null, reason: 'failed' })
    })

    test('saiu da interação e a Cloudflare não responde: o prazo de 30 s volta a correr, inteiro', async () => {
      const { seen, options } = await challenged()
      await act(async () => options['before-interactive-callback']!())
      await advance(120_000)
      await act(async () => options['after-interactive-callback']!())
      await advance(29_999)
      expect(seen.token).toBeUndefined()
      await advance(1)
      expect(seen.token).toEqual({ token: null, reason: 'failed' })
    })
  })

  test('o desafio deu erro (a Cloudflare recusou) → sem token, `failed`', async () => {
    const hook = await mountHook()
    const api = fakeApi()
    api.execute.mockImplementation(() => {
      const [, options] = api.render.mock.calls.at(-1)!
      queueMicrotask(() =>
        (options as Options & { 'error-callback': () => void })['error-callback'](),
      )
    })
    Object.assign(window, { turnstile: api })
    await act(async () => void scripts()[0]!.dispatchEvent(new Event('load')))

    let token: TurnstileResult | undefined
    await act(async () => {
      token = await hook.current.getToken()
    })
    expect(token).toEqual({ token: null, reason: 'failed' })
    expect(vi.getTimerCount()).toBe(0)
  })

  test('script pendurado (nem carrega nem falha): em 30 s acaba sem token (`blocked`); se chegar depois, nada é desenhado e a tentativa seguinte funciona', async () => {
    const hook = await mountHook()
    const hung = scripts()[0]!
    let token: TurnstileResult | undefined
    void hook.current.getToken().then((value) => (token = value))
    await advance(29_999)
    expect(token).toBeUndefined()
    await advance(1)
    expect(token).toEqual({ token: null, reason: 'blocked' })
    // o prazo é só da tentativa: o script segue na página (`loadScript`), para nunca rodar 2 vezes
    expect(scripts()).toEqual([hung])

    // o script chega atrasado: a tentativa já acabou, nenhum widget órfão
    const api = fakeApi()
    Object.assign(window, { turnstile: api })
    await act(async () => void hung.dispatchEvent(new Event('load')))
    expect(api.render).not.toHaveBeenCalled()

    await act(async () => {
      token = await hook.current.getToken()
    })
    expect(token).toEqual({ token: 'cf-token-1' })
    // a tentativa seguinte usa a API do mesmo script: nada é baixado de novo
    expect(scripts()).toEqual([hung])
    expect(vi.getTimerCount()).toBe(0)
  })

  test('o script não carrega (bloqueado): sai da página; a próxima tentativa carrega de novo e, falhando outra vez, acaba sem token (`blocked`)', async () => {
    const hook = await mountHook()
    await act(async () => void scripts()[0]!.dispatchEvent(new Event('error')))
    expect(scripts()).toHaveLength(0)

    let token: TurnstileResult | undefined
    await act(async () => {
      const pending = hook.current.getToken()
      await Promise.resolve()
      scripts()[0]!.dispatchEvent(new Event('error'))
      token = await pending
    })
    expect(token).toEqual({ token: null, reason: 'blocked' })
    expect(scripts()).toHaveLength(0)
    expect(vi.getTimerCount()).toBe(0)
  })
})

// P-1112 (opção 1 do dono): o 503 da tentativa anterior não confirmada tem código próprio; a tela,
// sem botão de gerar, pergunta à rota só de leitura do pagamento anterior.
describe('PixPanel — 503 `conferindo_anterior` (o pagamento anterior)', () => {
  const PREVIOUS = 'Estamos conferindo seu pagamento anterior. Não pague de novo.'
  // o texto do dono para o Pix (07/12/2026), o mesmo do fim da espera da tentativa anterior
  const FREE =
    'O pagamento anterior não foi concluído. Você pode gerar um código Pix ou pagar com o cartão.'
  const LOST = 'Não conseguimos confirmar se o pagamento passou. Não pague de novo.'
  const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
  const actions = () =>
    [...within(panel()).queryAllByRole('button'), ...within(panel()).queryAllByRole('link')].map(
      (element) => element.textContent,
    )
  const notice = () => panel().querySelector('[data-slot="pix-notice"]')!.textContent
  let visibility: DocumentVisibilityState
  beforeEach(() => {
    visibility = 'visible'
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibility,
    })
  })
  afterEach(() => {
    Reflect.deleteProperty(document, 'visibilityState')
  })

  async function refusedPrevious() {
    initiate.mockResolvedValueOnce({
      status: 200,
      body: refused(503, PREVIOUS, { code: 'conferindo_anterior' }),
    })
    await renderStep()
    await choosePix()
    await generate()
    await settle()
  }

  test('a mensagem do servidor com o foco, sem botão de gerar; pergunta pelo carrinho na hora e a cada 5 s', async () => {
    await refusedPrevious()
    expect(focusedText()).toBe(PREVIOUS)
    expect(actions()).toEqual([])
    expect(anterior.mock.calls.map(([body]) => body)).toEqual([{ cartID: 42 }])
    await advance(5_000)
    expect(anterior).toHaveBeenCalledTimes(2)
    await advance(60_000)
    expect(anterior).toHaveBeenCalledTimes(14)
    expect(initiate).toHaveBeenCalledTimes(1)
    expect(actions()).toEqual([])
  })

  test('aba escondida: para de perguntar; ao voltar, pergunta na hora', async () => {
    await refusedPrevious()
    visibility = 'hidden'
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')))
    await advance(20_000)
    expect(anterior).toHaveBeenCalledTimes(1)
    visibility = 'visible'
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')))
    await settle()
    expect(anterior).toHaveBeenCalledTimes(2)
  })

  test('`livre` → o texto do dono, anunciado sem mexer no foco, e "Tentar de novo" gera de novo; a pergunta para', async () => {
    await refusedPrevious()
    anterior.mockReturnValue({ status: 200, body: { estado: 'livre' } })
    await advance(5_000)
    expect(focusedText()).toBe(FREE)
    expect(notice()).toBe(FREE)
    expect(actions()).toEqual(['Tentar de novo'])
    const asked = anterior.mock.calls.length
    await advance(30_000)
    expect(anterior).toHaveBeenCalledTimes(asked)
    initiate.mockResolvedValueOnce({ status: 200, body: CREATED })
    await click(button('Tentar de novo'))
    await settle()
    expect(initiate).toHaveBeenCalledTimes(2)
    expect(within(panel()).queryByRole('img')).toBeTruthy()
    expect(panel().textContent).not.toContain(FREE)
  })

  test('`livre` → "Tentar de novo" recusado antes de ir ao servidor (verificação anti-robô) → a recusa no lugar do texto, com o foco', async () => {
    await refusedPrevious()
    anterior.mockReturnValue({ status: 200, body: { estado: 'livre' } })
    await advance(5_000)
    expect(focusedText()).toBe(FREE)
    turnstile.getToken.mockResolvedValueOnce({ token: null, reason: 'failed' })
    await click(button('Tentar de novo'))
    await settle()
    expect(focusedText()).toBe(ROBOT)
    expect(panel().textContent).not.toContain(FREE)
    expect(initiate).toHaveBeenCalledTimes(1)
  })

  // O "Confirmar" do frete novo nunca é dado por visto sem a cliente o ver (dono, 07/12/2026).
  test('`livre` e o frete mudou noutra aba → "Tentar de novo" mostra o "Confirmar" (não gera); só o "Confirmar" gera', async () => {
    const PRAZO = 'O prazo de entrega mudou: chega até sex., 4 de dez. Confira e confirme.'
    await refusedPrevious()
    anterior.mockReturnValue({ status: 200, body: { estado: 'livre' } })
    await advance(5_000)
    act(() =>
      checkout.save({
        shipping: {
          ...checkout.shipping!,
          maxDays: 9,
          chegaAte: '2026-12-04',
          confirmMessage: PRAZO,
        },
      }),
    )
    await settle()
    await click(button('Tentar de novo'))
    await settle()
    expect(focusedText()).toBe(PRAZO)
    expect(checkout.shipping?.confirmMessage).toBe(PRAZO)
    expect(initiate).toHaveBeenCalledTimes(1)
    initiate.mockResolvedValueOnce({ status: 200, body: CREATED })
    await click(button('Confirmar'))
    await settle()
    expect(initiate).toHaveBeenCalledTimes(2)
    expect(checkout.shipping?.confirmMessage).toBeUndefined()
  })

  // O "Tentar de novo" do Cartão tira a espera dos dois painéis: o Pix não fica com a mensagem da
  // espera sem botão e sem pergunta nenhuma.
  test('`livre`, e o "Tentar de novo" do Cartão: de volta ao Pix, "Gerar código Pix", sem a mensagem da espera', async () => {
    await refusedPrevious()
    anterior.mockReturnValue({ status: 200, body: { estado: 'livre' } })
    await advance(5_000)
    const pick = (name: string) =>
      act(
        async () =>
          void fireEvent.click(
            within(screen.getByRole('radiogroup', { name: 'Forma de pagamento' })).getByRole(
              'radio',
              { name },
            ),
          ),
      )
    await pick('Cartão de crédito')
    await click(button('Tentar de novo'))
    await settle()
    await pick('Pix')
    await settle()
    expect(panel().textContent).not.toContain(PREVIOUS)
    expect(actions()).toEqual(['Gerar código Pix'])
  })

  test('`comprado` → a Confirmação da tentativa que comprou o carrinho', async () => {
    await refusedPrevious()
    anterior.mockReturnValue({ status: 200, body: { estado: 'comprado', reference: 'ref-paga' } })
    await advance(5_000)
    expect(router.replace).toHaveBeenCalledWith('/checkout/confirmacao/ref-paga')
  })

  test('sem resposta (rede, 503): segue perguntando a cada 5 s, sem aviso', async () => {
    await refusedPrevious()
    anterior.mockReturnValue({ status: 503, body: null })
    await advance(10_000)
    expect(anterior).toHaveBeenCalledTimes(3)
    expect(focusedText()).toBe(PREVIOUS)
    expect(actions()).toEqual([])
  })

  test('2 min 30 s em `conferindo` → a resposta perdida e "Conferir", como no Cartão; "Conferir" pergunta de novo, com o foco na mensagem', async () => {
    await refusedPrevious()
    await advance(149_999)
    expect(actions()).toEqual([])
    await advance(1)
    await settle()
    expect(panel().textContent).toContain(LOST)
    expect(notice()).toBe(LOST)
    expect(actions()).toEqual(['Conferir'])
    const asked = anterior.mock.calls.length
    await advance(30_000)
    expect(anterior).toHaveBeenCalledTimes(asked)

    // O clique leva o foco ao botão, que sai da tela: o foco vai à mensagem.
    act(() => button('Conferir').focus())
    await click(button('Conferir'))
    await settle()
    expect(anterior).toHaveBeenCalledTimes(asked + 1)
    expect(focusedText()).toBe(PREVIOUS)
    expect(actions()).toEqual([])
    anterior.mockReturnValue({ status: 200, body: { estado: 'livre' } })
    await advance(5_000)
    expect(actions()).toEqual(['Tentar de novo'])
  })

  test('a última pergunta no fim da espera diz `livre` → o pagamento volta', async () => {
    await refusedPrevious()
    await advance(149_000)
    anterior.mockReturnValue({ status: 200, body: { estado: 'livre' } })
    await advance(1_000)
    await settle()
    expect(actions()).toEqual(['Tentar de novo'])
  })

  test('sem violações do axe enquanto pergunta', async () => {
    await refusedPrevious()
    vi.useRealTimers()
    expect(await axeViolations(panel())).toEqual([])
  })

  test('sem violações do axe com o "Conferir"', async () => {
    await refusedPrevious()
    await advance(150_000)
    await settle()
    expect(actions()).toEqual(['Conferir'])
    vi.useRealTimers()
    expect(await axeViolations(panel())).toEqual([])
  })
})
