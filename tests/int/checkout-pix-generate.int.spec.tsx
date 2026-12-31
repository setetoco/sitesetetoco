import { act, fireEvent, screen, within } from '@testing-library/react'
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import type { CardPaymentSettings } from '@/components/Checkout/useMercadoPago'
import { TURNSTILE_TEST_SITE_KEY } from '@/lib/turnstile'
import { pageBusy, watchedPurchase } from '@/providers/Auth/pageBusy'

import { axeViolations } from '../helpers/axe'
import { checkout, CONTACT, CPF, EMAIL } from '../helpers/paymentStep'
import {
  bodies,
  button,
  choosePix,
  click,
  clipboardWrite,
  CREATED,
  createdFor,
  DELIVERY,
  estado,
  generate,
  initiate,
  openPix,
  PAC,
  panel,
  PIX,
  productsChanged,
  renderStep,
  type Reply,
  settle,
  setupPixPanel,
  summaryShipping,
} from '../helpers/pixPanel'
import { device, guard, router, turnstile } from '../helpers/pixPanelFakes'

/**
 * O painel do Pix: gerar o código, o código sendo gerado (P-1106) e o Pix reaberto ao abrir a
 * tela. O preparo comum (o relógio falso, o `fetch` falso, os falsos da tela e o `beforeEach`)
 * está em `tests/helpers/pixPanel.tsx`.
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
    // B8: a caminho da Confirmação, o botão fica, ocupado ("Enviando…"), com o foco nele (sem
    // ele, o foco caía no topo e o leitor ficava mudo); a guarda segura o carrinho (já comprado)
    const busy = within(panel()).getByRole('button')
    expect(busy.getAttribute('aria-busy')).toBe('true')
    expect(busy.getAttribute('aria-disabled')).toBe('true')
    expect(busy.textContent).toContain('Enviando…')
    expect(document.activeElement).toBe(busy)
    await click(busy)
    expect(initiate).toHaveBeenCalledTimes(1)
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

  // B13: o Pix foi criado; sem o valor, o código fica fora da tela e é buscado no estado da compra.
  test('Pix sem o valor → nenhum QR (nunca um QR sem dizer quanto cobra): "Gerando seu código Pix…", nunca "Tentar de novo"', async () => {
    const { totalCents: _, ...withoutAmount } = PIX
    initiate.mockResolvedValue({ status: 200, body: { ...CREATED, pix: withoutAmount } })
    await renderStep()
    await choosePix()
    await generate()
    await settle()

    expect(within(panel()).queryByRole('img')).toBeNull()
    expect(panel().querySelector('[data-slot="pix-generating"]')).not.toBeNull()
    expect(within(panel()).queryByRole('button', { name: 'Tentar de novo' })).toBeNull()
  })

  // B1: o código vence no relógio do aparelho, mas o "Vale até" diz a hora de Brasília, a mesma
  // do app do banco.
  test('aparelho 1 h adiantado: o "Vale até" segue a hora de Brasília', async () => {
    initiate.mockResolvedValue({
      status: 200,
      body: CREATED,
      date: new Date(Date.now() - 60 * 60_000).toUTCString(),
    })
    await renderStep()
    await choosePix()
    await generate()
    await settle()
    expect(panel().textContent).toContain('Vale até 15:30 (horário de Brasília)')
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

  // B9: o foco no "Copiar código" só lê a validade; o leitor ouve também que o código saiu.
  test('código gerado agora → "Código Pix pronto." no aviso, dito uma vez', async () => {
    initiate.mockResolvedValue({ status: 200, body: CREATED })
    await renderStep()
    await choosePix()
    await generate()
    await settle()
    const notice = panel().querySelector('[data-slot="pix-notice"]')!
    expect(document.activeElement).toBe(button('Copiar código'))
    expect(notice.textContent).toBe('Código Pix pronto.')
    await act(async () => void (await vi.advanceTimersByTimeAsync(5_000)))
    expect(notice.textContent).toBe('')
    // a validade segue no "Copiar código" (a duração cheia, do código gerado agora)
    expect(panel().textContent).toContain('Este código vale por 60 minutos.')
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
    // A conta que sai em outra aba espera este envio acabar.
    expect(pageBusy()).toBe(true)
    expect(String(bodies()[0]!.click)).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    )
    answer({ status: 200, body: CREATED })
    await settle()
    expect(panel().textContent).not.toContain(STILL)
    expect(pageBusy()).toBe(false)
    // O código na tela: se a conta sair em outra aba, é à Confirmação dele que a cliente volta.
    expect(watchedPurchase()).toBe(CREATED.reference)
  })

  // B4: com o desafio do anti-robô à vista, nada foi ao servidor: o "Ainda processando" não compete
  // com "confirme que você não é um robô", e o botão fica bloqueado sem "Enviando…".
  test('desafio do anti-robô à vista: o botão bloqueado sem "Enviando…" e nenhum "Ainda processando"; os 10 s contam do envio', async () => {
    const STILL = 'Ainda processando. Não feche esta página.'
    let pass!: (result: { token: string }) => void
    turnstile.getToken.mockReturnValueOnce(new Promise((resolve) => (pass = resolve)))
    initiate.mockReturnValue(new Promise<Reply>(() => undefined))
    turnstile.interactive = true
    try {
      await renderStep()
      await choosePix()
      await generate()
      const action = button('Gerar código Pix')
      expect(action.getAttribute('aria-disabled')).toBe('true')
      expect(action.getAttribute('aria-busy')).toBeNull()
      expect(action.textContent).not.toContain('Enviando…')
      await act(async () => void (await vi.advanceTimersByTimeAsync(60_000)))
      expect(panel().textContent).not.toContain(STILL)

      // resolvido o desafio, o pedido sai: daí, 10 s
      turnstile.interactive = false
      await act(async () => pass({ token: 'token-desafio' }))
      await act(async () => void (await vi.advanceTimersByTimeAsync(9_999)))
      expect(panel().textContent).not.toContain(STILL)
      await act(async () => void (await vi.advanceTimersByTimeAsync(1)))
      expect(panel().textContent).toContain(STILL)
    } finally {
      turnstile.interactive = false
    }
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

  const COPY_FAILED =
    'Não foi possível copiar. O código está selecionado: copie pelo teclado ou toque e segure.'
  test('área de transferência bloqueada → o campo do código, só leitura, em foco e selecionado, e a falha dita', async () => {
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
    // B7 (texto 3 do dono): dito na mesma região do "Código copiado.", em cor de aviso
    const region = panel().querySelector('[aria-live="polite"]')!
    expect(region.textContent).toBe(COPY_FAILED)
    expect(region.className).toContain('text-feedback-aviso-texto')
    expect(region.className).not.toContain('text-feedback-sucesso-texto')
  })

  test('copiou e depois falhou → a falha no lugar do "Código copiado."; copiou de novo → "Código copiado."', async () => {
    initiate.mockResolvedValue({ status: 200, body: CREATED })
    await renderStep()
    await choosePix()
    await generate()
    await settle()
    const region = panel().querySelector('[aria-live="polite"]')!
    await click(button('Copiar código'))
    expect(region.textContent).toBe('Código copiado.')
    clipboardWrite.mockRejectedValueOnce(new Error('NotAllowedError'))
    await click(button('Copiar código'))
    expect(region.textContent).toBe(COPY_FAILED)
    await click(button('Copiar código'))
    expect(region.textContent).toBe('Código copiado.')
    expect(region.className).toContain('text-feedback-sucesso-texto')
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
        payment: { method: 'pix' },
        payer: { cpf: CPF },
        contact: CONTACT,
        delivery: DELIVERY,
        // o prazo máximo e a data vistos vão só para o servidor comparar (`frete_mudou`)
        shipping: { service: 'pac', seenCents: 2490, seenMaxDays: 7, seenChegaAte: '2026-11-26' },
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

  // B13: o servidor criou o Pix, e o código veio fora do formato. Nunca "Tente de novo" com um Pix
  // pendente no Mercado Pago: a tela busca o código, como no Pix que nasce sem ele.
  test.each([
    ['sem o `pix`', { reference: REF, status: 'pending' }],
    [
      'com o `pix` torto',
      { reference: REF, status: 'pending', pix: { qrCode: '', qrCodeBase64: 7 } },
    ],
  ])('Pix criado %s → "Gerando seu código Pix…" e a busca do código', async (_case, body) => {
    initiate.mockResolvedValueOnce({ status: 200, body })
    estado.mockReturnValue(ARRIVED)
    await renderStep()
    await choosePix()
    await generate()
    await settle()
    expect(generatingBlock()?.textContent).toContain(GENERATING)
    expect(panel().textContent).not.toContain(GENERIC)
    expect(guard.paying).toBe(true)
    await advance(10_000)
    expect(estado).toHaveBeenCalledWith(REF)
    expect(qr()).not.toBeNull()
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

  test('sem login na consulta (401) → a Confirmação numa carga nova, que pede o login', async () => {
    const replace = vi.fn<(url: string) => void>()
    vi.stubGlobal('location', { ...window.location, replace })
    estado.mockReturnValue({ status: 401, body: null })
    await generating()
    await advance(5_000)
    expect(replace).toHaveBeenCalledExactlyOnceWith(PAID_URL)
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

  test.each(['pago', 'em_analise', 'conferindo', 'devolvido'])(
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

  // O pedido pago e depois cancelado pelo dono: cobrou, então a Confirmação, nunca "gere um novo".
  test('cancelado com o código do pedido durante a espera → a Confirmação', async () => {
    estado.mockReturnValue({ status: 200, body: { estado: 'cancelado', pedido: 'K7P-2Q9M' } })
    await generating()
    await advance(5_000)
    expect(router.replace).toHaveBeenCalledExactlyOnceWith(PAID_URL)
    expect(within(panel()).queryByRole('button', { name: 'Gerar novo código' })).toBeNull()
  })

  // A5: encerrado num carrinho que outra compra da conta pagou: a Confirmação dela.
  test('cancelado com a compra da conta durante a espera → a Confirmação dela', async () => {
    estado.mockReturnValue({ status: 200, body: { estado: 'cancelado', compra: 'ref-compra' } })
    await generating()
    await advance(5_000)
    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/checkout/confirmacao/ref-compra')
    expect(within(panel()).queryByRole('button', { name: 'Gerar novo código' })).toBeNull()
  })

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
        version: 3,
        account: 9,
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
