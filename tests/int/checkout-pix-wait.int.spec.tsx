import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import type { CardPaymentSettings } from '@/components/Checkout/useMercadoPago'
import { UNANSWERED_RECHECK_MS } from '@/lib/checkout/deadline'

import { axeViolations } from '../helpers/axe'
import { checkout, CPF, ROBOT } from '../helpers/paymentStep'
import {
  anterior,
  bodies,
  button,
  choosePix,
  click,
  CREATED,
  estado,
  fakeFetch,
  focusedText,
  generate,
  initiate,
  me,
  openPix,
  panel,
  PIX,
  refused,
  renderStep,
  type Reply,
  settle,
  setupPixPanel,
} from '../helpers/pixPanel'
import { guard, router, turnstile } from '../helpers/pixPanelFakes'

/**
 * O painel do Pix esperando o pagamento: a consulta do estado, o Pix vencido, o `paying` da
 * guarda, o 409 `confirmando` e o código na tela com a tentativa em curso. O preparo comum (o
 * relógio falso, o `fetch` falso, os falsos da tela e o `beforeEach`) está em
 * `tests/helpers/pixPanel.tsx`.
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

vi.mock('@/components/Checkout/useCheckoutGuard', async () => ({
  useCheckoutGuard: (await import('../helpers/pixPanelFakes')).useFakeCheckoutGuard,
}))
vi.mock('@payloadcms/plugin-ecommerce/client/react', async () => ({
  useCart: (await import('../helpers/pixPanelFakes')).useFakeCart,
}))
vi.mock('next/navigation', async () => ({
  useRouter: (await import('../helpers/pixPanelFakes')).useFakeRouter,
}))
vi.mock('@/providers/Auth', async () => ({
  useAuth: (await import('../helpers/pixPanelFakes')).useFakeAuth,
}))
vi.mock('@/components/Checkout/useTurnstile', async () => ({
  useTurnstile: (await import('../helpers/pixPanelFakes')).useFakeTurnstile,
}))
vi.mock('@/components/Checkout/useDeviceId', async () => ({
  useDeviceId: (await import('../helpers/pixPanelFakes')).useFakeDeviceId,
}))

setupPixPanel()

describe('PixPanel — esperar o pagamento (temporizador falso)', () => {
  const REF = CREATED.reference
  const PAID_URL = `/checkout/confirmacao/${REF}`
  const ENDED = {
    expirado: 'Este código Pix venceu. Gere um novo para pagar.',
    cancelado: 'Este código Pix foi cancelado. Gere um novo para pagar.',
    recusado: 'O pagamento deste código Pix não foi aprovado. Gere um novo para pagar.',
  }
  const UNCHECKED = 'Não foi possível conferir o pagamento. Tente de novo.'
  /** B10 (texto 4 do dono): a conferência que parou ao lado de um código que ainda vale. */
  const NOT_CHECKED_NOW =
    'Não conseguimos conferir o pagamento agora. Se você já pagou, não pague de novo.'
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

  // D-0093: a conta saiu noutra aba ou aparelho. O Pix pode já estar pago: nunca "venceu".
  test('sem login na consulta (401) → abre a Confirmação numa carga nova, que pede o login e volta à compra', async () => {
    const replace = vi.fn<(url: string) => void>()
    vi.stubGlobal('location', { ...window.location, replace })
    await generated()
    estado.mockReturnValue({ status: 401, body: null })
    await advance(5_000)
    expect(replace).toHaveBeenCalledExactlyOnceWith(PAID_URL)
    await advance(ENDS_MS)
    expect(checks()).toBe(1)
    expect(replace).toHaveBeenCalledTimes(1)
    expect(message()).not.toContain('venceu')
  })

  // B2 (P-2076): a troca de página que não acontece (a cliente a cancela) não deixa a tela parada,
  // sem botão: o "Atualizar", como na Confirmação, abre a Confirmação de novo.
  test('sem login (401) e a Confirmação não abriu → "Atualizar", que a abre de novo', async () => {
    const replace = vi.fn<(url: string) => void>()
    vi.stubGlobal('location', { ...window.location, replace })
    await generated()
    estado.mockReturnValue({ status: 401, body: null })
    await advance(5_000)
    expect(replace).toHaveBeenCalledTimes(1)
    const refresh = button('Atualizar')
    await click(refresh)
    expect(replace).toHaveBeenCalledTimes(2)
    expect(replace).toHaveBeenLastCalledWith(PAID_URL)
  })

  // P-2073: a rota não conhece a compra para quem entrou no lugar da dona. Sem a conta deste
  // navegador à vista (a leitura dela falhou), a tela não sabe da troca; o servidor recusa outro
  // código (tests/int/checkout-paid-pix-other-account.int.spec.ts), e a tela não mostra nenhum.
  test('outra conta entrou em outra aba (404) e a conta do navegador não foi lida → pedir outro código é recusado, e nenhum aparece', async () => {
    me.mockReturnValue({ status: 503, body: null })
    await generated()
    estado.mockReturnValue({ status: 404, body: null })
    await advance(ENDS_MS)
    expect(qr()).toBeNull()
    initiate.mockResolvedValueOnce({ status: 404, body: { message: 'Cart not found.' } })
    await click(button('Gerar novo código'))
    await settle()
    expect(initiate).toHaveBeenCalledTimes(2)
    expect(qr()).toBeNull()
    expect(router.replace).not.toHaveBeenCalled()
  })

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

  test.each(['pago', 'em_analise', 'conferindo', 'devolvido'])(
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
      // o código novo, gerado agora: só o "Código Pix pronto." (B9), nunca o motivo do antigo
      expect(notice().textContent).toBe('Código Pix pronto.')
    },
  )

  // A5: o Pix cancelado ou vencido num carrinho que outra compra da conta pagou (o cartão noutra
  // aba): a Confirmação dela, nunca "gere um novo".
  test.each(['cancelado', 'expirado'] as const)(
    '%s com a compra da conta → a Confirmação dela, sem o motivo nem "Gerar novo código"',
    async (state) => {
      estado.mockReturnValue({ status: 200, body: { estado: state, compra: 'ref-compra' } })
      await generated()
      await advance(5_000)
      expect(router.replace).toHaveBeenCalledExactlyOnceWith('/checkout/confirmacao/ref-compra')
      expect(panel().textContent).not.toContain(ENDED[state])
      expect(within(panel()).queryByRole('button', { name: 'Gerar novo código' })).toBeNull()
    },
  )

  // O pedido pago e depois cancelado pelo dono: cobrou, então a Confirmação, nunca "gere um novo".
  test('cancelado com o código do pedido → a Confirmação, sem o motivo nem "Gerar novo código"', async () => {
    estado.mockReturnValue({ status: 200, body: { estado: 'cancelado', pedido: 'K7P-2Q9M' } })
    await generated()
    await advance(5_000)
    expect(router.replace).toHaveBeenCalledExactlyOnceWith(PAID_URL)
    expect(panel().textContent).not.toContain(ENDED.cancelado)
    expect(within(panel()).queryByRole('button', { name: 'Gerar novo código' })).toBeNull()
  })

  test('no fim da folga, cancelado com o código do pedido → a Confirmação', async () => {
    await generated()
    await setVisibility('hidden')
    estado.mockReturnValue({ status: 200, body: { estado: 'cancelado', pedido: 'K7P-2Q9M' } })
    await advance(ENDS_MS)
    expect(router.replace).toHaveBeenCalledExactlyOnceWith(PAID_URL)
    expect(panel().textContent).not.toContain(ENDED.cancelado)
  })

  test('no fim da folga, cancelado com a compra da conta → a Confirmação dela', async () => {
    await generated()
    await setVisibility('hidden')
    estado.mockReturnValue({ status: 200, body: { estado: 'cancelado', compra: 'ref-compra' } })
    await advance(ENDS_MS)
    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/checkout/confirmacao/ref-compra')
    expect(panel().textContent).not.toContain(ENDED.cancelado)
  })

  test.each(['pago', 'em_analise', 'conferindo', 'devolvido'])(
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

  // B15: no fim da folga, "não sei" não é "venceu". Sem resposta (erro, limite, internet), a tela
  // segue conferindo, com o "venceu, se já pagou aparece aqui"; o Pix pago no último segundo
  // ainda chega à Confirmação.
  test.each([
    ['503', () => estado.mockReturnValue({ status: 503, body: null })],
    ['429', () => estado.mockReturnValue({ status: 429, body: null })],
    [
      'sem conexão',
      () =>
        vi.stubGlobal('fetch', async (url: RequestInfo | URL, init?: RequestInit) => {
          if (!String(url).startsWith('/checkout/estado')) return fakeFetch(url, init)
          throw new TypeError('Failed to fetch')
        }),
    ],
  ])(
    'no fim da folga, a última consulta em %s → segue conferindo, nunca "venceu"; pago depois → a Confirmação',
    async (_name, failing) => {
      await generated()
      await setVisibility('hidden')
      failing()
      await advance(ENDS_MS)
      expect(qr()).toBeNull()
      expect(message()).toBe(OVERDUE)
      expect(panel().textContent).not.toContain(ENDED.expirado)
      // a próxima conferência responde: pago no último segundo
      vi.stubGlobal('fetch', fakeFetch)
      estado.mockReturnValue({ status: 200, body: { estado: 'pago' } })
      await advance(UNANSWERED_RECHECK_MS)
      expect(router.replace).toHaveBeenCalledExactlyOnceWith(PAID_URL)
    },
  )

  test('no fim da folga sem resposta e, na conferência seguinte, ainda "aguardando" → venceu', async () => {
    await generated()
    await setVisibility('hidden')
    estado.mockReturnValue({ status: 503, body: null })
    await advance(ENDS_MS)
    expect(message()).toBe(OVERDUE)
    estado.mockReturnValue({ status: 200, body: { estado: 'aguardando' } })
    await advance(UNANSWERED_RECHECK_MS)
    expect(notice().textContent).toBe(ENDED.expirado)
    expect(button('Gerar novo código')).toBeTruthy()
    // nada mais a conferir
    const before = checks()
    await advance(10 * 60_000)
    expect(checks()).toBe(before)
  })

  test('no fim da folga, a última consulta sem resposta em 10 s: segue conferindo (e a resposta atrasada não muda nada)', async () => {
    await generated()
    await setVisibility('hidden')
    let answer!: (reply: Reply) => void
    estado.mockReturnValueOnce(new Promise<Reply>((resolve) => (answer = resolve)))
    await advance(ENDS_MS + 10_000)
    expect(checks()).toBe(1)
    expect(message()).toBe(OVERDUE)
    expect(panel().textContent).not.toContain(ENDED.expirado)
    await act(async () => answer({ status: 200, body: { estado: 'pago' } }))
    await settle()
    expect(router.replace).not.toHaveBeenCalled()
    estado.mockReturnValue({ status: 200, body: { estado: 'expirado' } })
    await advance(UNANSWERED_RECHECK_MS)
    expect(checks()).toBe(2)
    expect(notice().textContent).toBe(ENDED.expirado)
    expect(vi.getTimerCount()).toBe(0)
  })

  // B15: um estado que a tela não conhece (versão nova do servidor) conta como "conferindo": a
  // Confirmação, que segue conferindo; nunca "venceu".
  test.each([
    ['no fim da folga', ENDS_MS],
    ['na espera', 5_000],
  ])('estado desconhecido %s → a Confirmação, sem "venceu"', async (_name, wait) => {
    await generated()
    if (wait === ENDS_MS) await setVisibility('hidden')
    estado.mockReturnValue({ status: 200, body: { estado: 'estado_novo' } })
    await advance(wait)
    expect(router.replace).toHaveBeenCalledExactlyOnceWith(PAID_URL)
    expect(panel().textContent).not.toContain(ENDED.expirado)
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
    // o "Código Pix pronto." do código gerado agora já foi lido (B9)
    await advance(5_000)
    expect(notice().textContent).toBe('')
    // com o foco no painel, o "venceu" chega pelo foco (teste da folga, abaixo)
    act(() => (document.activeElement as HTMLElement).blur())
    const said: string[] = []
    new MutationObserver(() => said.push(notice().textContent ?? '')).observe(notice(), {
      childList: true,
      characterData: true,
      subtree: true,
    })
    await advance(55_000)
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
      expect(panel().textContent).toContain(NOT_CHECKED_NOW)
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

  // T6 (B1): o aparelho 1 h adiantado. A validade vem no relógio do servidor; sem passar para o do
  // aparelho, o código nasceria vencido, e cada "Gerar novo código" cancelaria o anterior.
  test.each([
    ['adiantado 1 h', 60],
    ['atrasado 1 h', -60],
  ])(
    'relógio do aparelho %s: o código fica à vista a validade inteira, e só ela',
    async (_case, minutes) => {
      const server = Date.now() - minutes * 60_000
      const validFor = 30 * 60_000
      initiate.mockResolvedValueOnce({
        status: 200,
        date: new Date(server).toUTCString(),
        body: { ...CREATED, pix: { ...PIX, expiresAt: new Date(server + validFor).toISOString() } },
      })
      await renderStep()
      await choosePix()
      await generate()
      await settle()
      expect(qr()).toBeTruthy()
      expect(panel().textContent).not.toContain(OVERDUE)
      await advance(validFor - 5_000)
      expect(qr()).toBeTruthy()
      await advance(10_000)
      expect(qr()).toBeNull()
      expect(panel().textContent).toContain(OVERDUE)
    },
  )

  // P-2073 (A5): outra conta entrou noutra aba. O servidor responde a ela como ao que não existe
  // (D-0093); quem sabe da troca é o navegador. Nunca "gere um novo" a quem pode ter pago.
  describe('a conta mudou neste navegador (P-2073)', () => {
    const ACCOUNT_CHANGED =
      'A conta mudou neste navegador. Se você já pagou, não pague de novo: entre na sua conta para ver o pedido.'

    test('404 e outra conta no navegador → a frase, "Atualizar" (carga nova), sem o código nem "Gerar novo código"', async () => {
      estado.mockReturnValue({ status: 404, body: null })
      me.mockReturnValue({ status: 200, body: { user: { id: 77 } } })
      await generated()
      await advance(5_000)
      await settle()
      expect(qr()).toBeNull()
      expect(panel().textContent).toContain(ACCOUNT_CHANGED)
      expect(panel().textContent).not.toContain(NOT_CHECKED_NOW)
      expect(notice().textContent).toBe(ACCOUNT_CHANGED)
      expect(within(panel()).queryByRole('button', { name: /Gerar|Tentar de novo/ })).toBeNull()
      // o foco estava no código que saiu: vai ao botão
      const refresh = button('Atualizar')
      expect(document.activeElement).toBe(refresh)
      const reload = vi.fn()
      vi.stubGlobal('location', { ...window.location, reload })
      await click(refresh)
      expect(reload).toHaveBeenCalledTimes(1)
      await advance(ENDS_MS)
      expect(panel().textContent).not.toContain(ENDED.expirado)
      vi.useRealTimers()
      expect(await axeViolations(panel())).toEqual([])
    })

    test('no fim da folga, a última consulta diz 404 e outra conta está no navegador → a frase, nunca "venceu"', async () => {
      await generated()
      await setVisibility('hidden')
      estado.mockReturnValue({ status: 404, body: null })
      me.mockReturnValue({ status: 200, body: { user: { id: 77 } } })
      await advance(ENDS_MS)
      await settle()
      expect(panel().textContent).toContain(ACCOUNT_CHANGED)
      expect(panel().textContent).not.toContain(ENDED.expirado)
      expect(within(panel()).queryByRole('button', { name: 'Gerar novo código' })).toBeNull()
    })

    // A conta lida responde depois da validade: a decisão é a de agora (venceu), nunca a do
    // instante do 404 (a espera parada, com "Tentar de novo" sob um código que já saiu).
    test('404 pouco antes da validade e a conta lida depois dela → venceu, com "Gerar novo código"', async () => {
      let answer!: (reply: Reply) => void
      me.mockReturnValueOnce(new Promise<Reply>((resolve) => (answer = resolve)))
      await generated(undefined, 10_000)
      estado.mockReturnValue({ status: 404, body: null })
      await advance(5_000)
      await advance(5_000)
      expect(qr()).toBeNull()
      await act(async () => answer({ status: 200, body: { user: { id: 9 } } }))
      await settle()
      expect(notice().textContent).toBe(ENDED.expirado)
      expect(button('Gerar novo código')).toBeTruthy()
      expect(panel().textContent).not.toContain(NOT_CHECKED_NOW)
    })

    test.each([
      ['a mesma conta', { status: 200, body: { user: { id: 9 } } }],
      ['sem resposta da conta', { status: 503, body: null }],
    ])(
      '404 com %s → como sempre: "Não conseguimos conferir" e "Tentar de novo"',
      async (_case, reply) => {
        estado.mockReturnValueOnce({ status: 404, body: null })
        me.mockReturnValue(reply)
        await generated()
        await advance(5_000)
        await settle()
        expect(qr()).toBeTruthy()
        expect(panel().textContent).toContain(NOT_CHECKED_NOW)
        expect(panel().textContent).not.toContain(ACCOUNT_CHANGED)
        expect(button('Tentar de novo')).toBeTruthy()
      },
    )
  })

  // B5 e T3: o "Tentar de novo" sai da tela com o foco nele: o foco vai ao "Copiar código", nunca ao
  // topo da página; a falha de novo é dita de novo, uma vez.
  test('"Tentar de novo" da conferência que parou: o foco vai ao "Copiar código"; falhou de novo, a frase de novo', async () => {
    estado.mockReturnValue({ status: 404, body: null })
    await generated()
    await advance(5_000)
    await settle()
    expect(notice().textContent).toBe(NOT_CHECKED_NOW)
    const retry = button('Tentar de novo')
    retry.focus()
    await click(retry)
    await settle()
    expect(document.activeElement).toBe(button('Copiar código'))
    expect(checks()).toBe(2)
    expect(notice().textContent).toBe(NOT_CHECKED_NOW)
    expect(panel().querySelectorAll('p').length).toBeGreaterThan(0)
    expect(
      [...panel().querySelectorAll('p')].filter((p) => p.textContent === NOT_CHECKED_NOW),
    ).toHaveLength(2) // a mensagem à vista e o aviso (só para o leitor)
  })

  test('404 (referência desconhecida): a espera para, com "Tentar de novo", que confere na hora', async () => {
    estado.mockReturnValueOnce({ status: 404, body: null })
    await generated()
    await advance(5_000)
    await advance(30_000)
    expect(checks()).toBe(1)
    // o código segue na tela (o Pix ainda pode ser pago): B10, nunca cara de falha do pagamento
    expect(qr()).toBeTruthy()
    expect(panel().textContent).toContain(NOT_CHECKED_NOW)
    expect(panel().textContent).not.toContain(UNCHECKED)
    expect(notice().textContent).toBe(NOT_CHECKED_NOW)
    const alert = [...panel().querySelectorAll('p')].find(
      (p) => p.textContent === NOT_CHECKED_NOW && p !== notice(),
    )!
    expect(alert.className).toContain('text-feedback-aviso-texto')
    expect(alert.className).not.toContain('text-feedback-erro-texto')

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
    expect(notice().textContent).toBe('Código Pix pronto.')
  })

  const CONFIRMING = 'Seu pagamento está sendo confirmado. Não pague de novo.'
  /** A resposta perdida (como no Cartão): o pagamento pode ter passado. */
  const LOST = 'Não conseguimos confirmar se o pagamento passou. Não pague de novo.'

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

    // B3 (P-2095; texto 7 do dono): sem a tentativa indicada nem código nesta tela, nada a
    // esperar, e o pagamento pode ter passado: como no Cartão, a resposta perdida, em cor de
    // aviso, com "Conferir", que pergunta pelo pagamento anterior do carrinho.
    test('sem código nesta tela (nada a conferir): "Não conseguimos confirmar…", cor de aviso, e "Conferir", que pergunta pelo pagamento anterior', async () => {
      confirming()
      await renderStep()
      await choosePix()
      await generate()
      await settle()
      expect(focusedText()).toBe(LOST)
      expect(panel().querySelector('p[tabindex="-1"]')!.className).toContain(
        'text-feedback-aviso-texto',
      )
      expect(actions()).toEqual(['Conferir'])
      await advance(30_000)
      expect(checks()).toBe(0)
      expect(anterior).not.toHaveBeenCalled()

      anterior.mockReturnValue({ status: 200, body: { estado: 'comprado', reference: 'ref-paga' } })
      await click(button('Conferir'))
      await settle()
      expect(anterior).toHaveBeenCalledTimes(1)
      expect(router.replace).toHaveBeenCalledExactlyOnceWith('/checkout/confirmacao/ref-paga')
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

      test('sem login na consulta (401) → a Confirmação dela numa carga nova, que pede o login', async () => {
        const replace = vi.fn<(url: string) => void>()
        vi.stubGlobal('location', { ...window.location, replace })
        estado.mockReturnValue({ status: 401, body: null })
        await refusedFirst()
        expect(replace).toHaveBeenCalledExactlyOnceWith(ONGOING_URL)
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

      // B3 (P-2095; texto 6 do dono): a mensagem do servidor em cor de aviso, como no Cartão; o
      // "Tentar de novo" fica (no Pix ele é seguro: o servidor confere antes).
      test('`em_andamento`: a mensagem do servidor em cor de aviso, com "Tentar de novo"', async () => {
        await refusedFirst('em_andamento', IN_PROGRESS)
        expect(focusedText()).toBe(IN_PROGRESS)
        expect(panel().querySelector('p[tabindex="-1"]')!.className).toContain(
          'text-feedback-aviso-texto',
        )
        expect(actions()).toEqual(['Tentar de novo'])
      })

      // O que houve entra no lugar da mensagem com a cor dele: o "não conferido" é erro.
      test('`em_andamento` e a espera acaba sem conferir: o "não conferido" em cor de erro', async () => {
        await refusedFirst('em_andamento', IN_PROGRESS)
        await advance(150_000)
        expect(message()).toBe(UNCHECKED)
        expect(panel().querySelector('p[tabindex="-1"]')!.className).toContain(
          'text-feedback-erro-texto',
        )
      })

      // O "Tentar de novo" some com a conta que saiu: o foco que estava nele vai ao "Atualizar",
      // nunca ao <body>.
      test('`em_andamento`, o foco no "Tentar de novo" e a conta sai (401) → o foco no "Atualizar"', async () => {
        vi.stubGlobal('location', { ...window.location, replace: vi.fn<(url: string) => void>() })
        await refusedFirst('em_andamento', IN_PROGRESS)
        act(() => button('Tentar de novo').focus())
        estado.mockReturnValue({ status: 401, body: null })
        await advance(5_000)
        expect(within(panel()).queryByRole('button', { name: 'Tentar de novo' })).toBeNull()
        expect(document.activeElement).toBe(button('Atualizar'))
      })

      // Sem nada a esperar, o `confirmando` é a resposta perdida, com "Conferir" (texto 7 do dono).
      test.each([
        ['`confirmando` sem referência', 'confirmando', CONFIRMING, LOST, 'Conferir'],
        [
          '`em_andamento` sem referência',
          'em_andamento',
          IN_PROGRESS,
          IN_PROGRESS,
          'Tentar de novo',
        ],
      ])(
        'depois de uma espera que acabou em recusa, outra tentativa recusada (%s) mostra a mensagem dela, não o fim da espera anterior',
        async (_name, code, refusal, shown, action) => {
          await refusedFirst()
          estado.mockReturnValue({ status: 200, body: { estado: 'recusado' } })
          await advance(5_000)
          expect(message()).toBe(EARLIER)

          initiate.mockResolvedValueOnce({ status: 200, body: refused(409, refusal, { code }) })
          await click(button('Tentar de novo'))
          await settle()
          expect(focusedText()).toBe(shown)
          expect(panel().textContent).not.toContain(EARLIER)
          expect(notice().textContent).toBe('')
          expect(actions()).toEqual([action])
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
    test('sem login (401) nas 2 esperas → uma carga nova só: a da 1ª que soube', async () => {
      const replace = vi.fn<(url: string) => void>()
      vi.stubGlobal('location', { ...window.location, replace })
      await generated(CARD, LONG)
      await cardRefused('em_andamento', IN_PROGRESS)
      estado.mockReturnValue({ status: 401, body: null })
      await advance(5_000)
      await advance(5_000)
      expect(new Set(estado.mock.calls.map(([ref]) => ref))).toEqual(new Set([REF, ONGOING]))
      expect(replace).toHaveBeenCalledTimes(1)
    })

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
      expect(panel().textContent).toContain(NOT_CHECKED_NOW)

      serverSays({ [ONGOING]: saying('recusado') })
      await cardRefused('em_andamento', IN_PROGRESS, ONGOING, CARD_EARLIER)
      await choosePix()
      await advance(30_000)
      expect(estado.mock.calls).toEqual([[REF], [ONGOING]])
      expect(panel().textContent).toContain(NOT_CHECKED_NOW)

      await click(button('Tentar de novo'))
      await settle()
      expect(checksOf(REF)).toBe(2)
      expect(panel().textContent).not.toContain(NOT_CHECKED_NOW)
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
