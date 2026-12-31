import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { CONFIRMING_WAIT_MS } from '@/components/Checkout/paymentRefusal'
import { CARD_PAUSED, refusalMessage } from '@/lib/checkout/cardMessages'
import { pageBusy, watchedPurchase } from '@/providers/Auth/pageBusy'

import { axeViolations } from '../helpers/axe'
import {
  brickPlace,
  cardPanel,
  charged,
  choose,
  focusedText,
  FORM,
  lastBrick,
  pay,
  radio,
  refused,
  renderStep,
  sdk,
  sent,
  settle,
  setupCardPanel,
  tree,
} from '../helpers/cardPanel'
import { api, guard, router } from '../helpers/cardPanelFakes'
import { checkout, CPF } from '../helpers/paymentStep'

/**
 * O "Pagar" do Cartão que espera: a tentativa em curso (`confirmando`, `em_andamento`,
 * `pix_gerando`) e o desafio do 3DS. O preparo comum (o SDK falso do Mercado Pago, os falsos da
 * tela e o `beforeEach`) está em `tests/helpers/cardPanel.tsx`.
 */

vi.mock('@/components/Checkout/useCheckoutGuard', async () => ({
  useCheckoutGuard: (await import('../helpers/cardPanelFakes')).useFakeCheckoutGuard,
}))
vi.mock('@/providers/Auth', () => ({
  useAuth: () => ({ user: { id: 9, email: 'cliente@exemplo.com.br' }, setUser: vi.fn() }),
}))
vi.mock('@payloadcms/plugin-ecommerce/client/react', async () => ({
  useCart: (await import('../helpers/cardPanelFakes')).useFakeCart,
}))
vi.mock('next/navigation', async () => ({
  useRouter: (await import('../helpers/cardPanelFakes')).useFakeRouter,
}))
vi.mock('@/components/Checkout/useTurnstile', async () => ({
  useTurnstile: (await import('../helpers/cardPanelFakes')).useFakeTurnstile,
}))
vi.mock('@/components/Checkout/useDeviceId', async () => ({
  useDeviceId: (await import('../helpers/cardPanelFakes')).useFakeDeviceId,
}))
vi.mock('@/components/Checkout/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/Checkout/api')>()),
  ...(await import('../helpers/cardPanelFakes')).fakeApiFunctions,
}))

/** O Pix desta compra sendo gerado, no Cartão (texto A do plano v3 do P-1106, D-0063). */
const CARD_PIX_GENERATING =
  'Seu código Pix ainda está sendo gerado. Aguarde um instante para pagar com cartão.'

setupCardPanel()

describe('CardPanel — envio', () => {
  describe('a tentativa em curso (`confirmando`, `em_andamento`): a tela espera por ela', () => {
    /** A tentativa que o servidor diz estar em curso (`details.reference`). */
    const ONGOING = 'ref-em-curso'
    const CONFIRMING = 'Seu pagamento está sendo confirmado. Não pague de novo.'
    const IN_PROGRESS =
      'Seu pagamento anterior ainda está em andamento. Aguarde um instante antes de tentar de novo.'
    const RECEIVED =
      'Seu pagamento foi recebido pelo Mercado Pago, mas houve uma falha ao registrá-lo aqui. Não pague de novo: o pedido será confirmado em instantes.'
    const details = { details: { reference: ONGOING } }
    /** O 409 `confirmando` e o 502 do cartão cobrado e não registrado (agora `confirmando`). */
    const CONFIRMING_OUTCOMES = {
      '409 `confirmando`': refused(409, CONFIRMING, { code: 'confirmando', ...details }),
      '502 "pagamento recebido"': refused(502, RECEIVED, { code: 'confirmando', ...details }),
    }
    const confirmingCases = Object.entries(CONFIRMING_OUTCOMES)
    const actions = () =>
      [
        ...within(cardPanel()!).queryAllByRole('button'),
        ...within(cardPanel()!).queryAllByRole('link'),
      ].map((element) => element.textContent)
    const checked = () => api.status.mock.calls.map(([reference]) => reference)
    const attemptState = (estado: string) =>
      api.status.mockResolvedValue({ ok: true, status: { estado } })
    /** A espera acabou sem confirmação: a recusa genérica do cartão, ou o "não conferido". */
    const REJECTED = 'Não foi possível aprovar o pagamento. Use outro cartão ou pague com Pix.'
    /**
     * A espera de uma tentativa ANTERIOR (a do 409) acabou sem cobrar: este cartão nunca foi
     * recusado (texto do dono, 07/12/2026).
     */
    const EARLIER =
      'O pagamento anterior não foi concluído. Você pode pagar com o cartão ou com Pix.'
    /**
     * A espera do cartão que acaba sem notícia (decisão do dono, 07/12/2026): nunca "tente de
     * novo" no cartão sem saber se cobrou; a mensagem da resposta perdida e "Conferir".
     */
    const LOST = 'Não conseguimos confirmar se o pagamento passou. Não pague de novo.'
    /** A mensagem à vista no painel (o parágrafo que recebe o foco). */
    const message = () => cardPanel()!.querySelector('p[tabindex="-1"]')?.textContent
    /** O que o leitor de tela ouve sem o foco mudar. */
    const notice = () => cardPanel()!.querySelector('[data-slot="card-notice"]')
    const tryAgain = () =>
      act(() =>
        fireEvent.click(within(cardPanel()!).getByRole('button', { name: 'Tentar de novo' })),
      )
    /** O estado da tentativa em curso só chega quando o teste mandar: a espera fica à vista. */
    function pendingState() {
      let answer!: (reply: unknown) => void
      api.status.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
      return (reply: unknown) => act(async () => answer(reply))
    }

    test.each(confirmingCases)(
      '%s → o Brick sai: a mensagem com o foco, sem "Pagar" nem outro botão; a espera confere aquela referência',
      async (_, outcome) => {
        api.initiate.mockResolvedValueOnce(outcome)
        await renderStep()
        await choose('Cartão de crédito')
        const first = lastBrick()
        expect(await pay()).toBe('rejeitou')
        expect(focusedText()).toBe(outcome.message)
        expect(first.unmount).toHaveBeenCalledTimes(1)
        expect(brickPlace()).toBeNull()
        expect(sdk.bricks).toHaveLength(1)
        expect(screen.queryByRole('button', { name: 'Pagar' })).toBeNull()
        expect(actions()).toEqual([])
        expect(checked()).toEqual([ONGOING])
        expect(router.replace).not.toHaveBeenCalled()
        expect(await axeViolations(cardPanel()!)).toEqual([])
      },
    )

    test.each(
      confirmingCases.flatMap(([name, outcome]) =>
        ['pago', 'em_analise', 'conferindo', 'devolvido'].map(
          (estado) => [name, estado, outcome] as const,
        ),
      ),
    )('%s, a tentativa em curso %s → a Confirmação dela', async (_, estado, outcome) => {
      attemptState(estado)
      api.initiate.mockResolvedValueOnce(outcome)
      await renderStep()
      await choose('Cartão de crédito')
      await pay()
      expect(router.replace).toHaveBeenCalledExactlyOnceWith(`/checkout/confirmacao/${ONGOING}`)
      expect(api.initiate).toHaveBeenCalledTimes(1)
    })

    test.each(['recusado', 'cancelado', 'expirado'])(
      'a tentativa anterior (409) %s → o texto da tentativa anterior (nunca a recusa do cartão) e "Tentar de novo", que traz o Brick de volta',
      async (estado) => {
        attemptState(estado)
        api.initiate.mockResolvedValueOnce(CONFIRMING_OUTCOMES['409 `confirmando`'])
        api.initiate.mockResolvedValueOnce(charged('approved'))
        await renderStep()
        await choose('Cartão de crédito')
        expect(await pay()).toBe('rejeitou')
        expect(message()).toBe(EARLIER)
        expect(actions()).toEqual(['Tentar de novo'])
        expect(brickPlace()).toBeNull()
        expect(router.replace).not.toHaveBeenCalled()

        tryAgain()
        await settle()
        expect(document.activeElement).toBe(cardPanel())
        expect(sdk.bricks).toHaveLength(2)
        expect(brickPlace()).toBeTruthy()
        expect(cardPanel()!.textContent).not.toContain(CONFIRMING)
        expect(cardPanel()!.textContent).not.toContain(EARLIER)
        expect(actions()).toEqual([])

        // outra tentativa: outra chamada, com token novo do Turnstile
        expect(await pay()).toBe('resolveu')
        expect(sent(1).turnstileToken).toBe('token-2')
        expect(router.replace).toHaveBeenCalledExactlyOnceWith('/checkout/confirmacao/ref-1')
      },
    )

    // 409: a tentativa é anterior (este cartão nunca foi recusado); 502: é a deste clique.
    const endedText = { '409 `confirmando`': EARLIER, '502 "pagamento recebido"': REJECTED }
    test.each(
      confirmingCases.flatMap(([name, outcome]) =>
        ['recusado', 'cancelado', 'expirado'].map(
          (estado) => [name, estado, outcome, endedText[name as keyof typeof endedText]] as const,
        ),
      ),
    )(
      '%s, a tentativa em curso %s → a mensagem dela sai e entra o que houve, anunciado sem mexer no foco, com "Tentar de novo"',
      async (_, estado, outcome, ended) => {
        const answer = pendingState()
        api.initiate.mockResolvedValueOnce(outcome)
        await renderStep()
        await choose('Cartão de crédito')
        expect(await pay()).toBe('rejeitou')
        expect(message()).toBe(outcome.message)
        expect(notice()!.textContent).toBe('')
        expect(actions()).toEqual([])
        // o cliente saiu da mensagem: o fim da espera não traz o foco de volta
        act(() => radio('Pix').focus())

        await answer({ ok: true, status: { estado } })
        expect(message()).toBe(ended)
        expect(cardPanel()!.textContent).not.toContain(outcome.message)
        expect(notice()!.textContent).toBe(ended)
        expect(document.activeElement).toBe(radio('Pix'))
        expect(actions()).toEqual(['Tentar de novo'])
        expect(brickPlace()).toBeNull()
        expect(router.replace).not.toHaveBeenCalled()
        expect(await axeViolations(cardPanel()!)).toEqual([])
      },
    )

    // B2 do item 5 da revisão da etapa 11: a recusa tardia que pausou o cartão. Antes, "use outro
    // cartão" e o formulário: ela digitava outro e só então lia que o cartão estava pausado.
    test.each(confirmingCases)(
      '%s, a tentativa em curso recusada com o cartão pausado → a frase da pausa, anunciada sem mexer no foco, sem o formulário nem "Tentar de novo"',
      async (_, outcome) => {
        const answer = pendingState()
        api.initiate.mockResolvedValueOnce(outcome)
        await renderStep()
        await choose('Cartão de crédito')
        expect(await pay()).toBe('rejeitou')
        act(() => radio('Pix').focus())
        await answer({
          ok: true,
          status: { estado: 'recusado', recusa: 'limite', forma: 'card', cartaoPausado: true },
        })
        expect(message()).toBe(CARD_PAUSED)
        expect(notice()!.textContent).toBe(CARD_PAUSED)
        expect(document.activeElement).toBe(radio('Pix'))
        expect(actions()).toEqual([])
        expect(brickPlace()).toBeNull()
        expect(await axeViolations(cardPanel()!)).toEqual([])
      },
    )

    test('a referência que o servidor não conhece (404) → a mensagem da resposta perdida no lugar, anunciada, com "Conferir" (nunca "Tentar de novo")', async () => {
      const answer = pendingState()
      api.initiate.mockResolvedValueOnce(CONFIRMING_OUTCOMES['502 "pagamento recebido"'])
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      expect(message()).toBe(RECEIVED)

      await answer({ ok: false, httpStatus: 404 })
      expect(message()).toBe(LOST)
      expect(cardPanel()!.textContent).not.toContain(RECEIVED)
      expect(notice()!.textContent).toBe(LOST)
      expect(actions()).toEqual(['Conferir'])
      expect(brickPlace()).toBeNull()
      expect(checked()).toEqual([ONGOING])
    })

    // O `em_andamento` sem referência não tem o que esperar: a mensagem com o Brick pronto.
    test.each([
      // "sendo confirmado" sem a tentativa indicada: não há o que esperar e pode ter cobrado
      // (decisão do dono, 07/12/2026): a resposta perdida e "Conferir", nunca "Tentar de novo".
      [
        '`confirmando` sem referência',
        refused(409, CONFIRMING, { code: 'confirmando' }),
        ['Conferir'],
        LOST,
      ],
      [
        '`em_andamento` sem referência',
        refused(409, IN_PROGRESS, { code: 'em_andamento' }),
        [],
        IN_PROGRESS,
      ],
    ])(
      'depois de uma espera que acabou em recusa, outra tentativa recusada (%s) mostra a mensagem dela, não o fim da espera anterior',
      async (_, second, buttons, shown) => {
        attemptState('recusado')
        api.initiate.mockResolvedValueOnce(CONFIRMING_OUTCOMES['502 "pagamento recebido"'])
        api.initiate.mockResolvedValueOnce(second)
        await renderStep()
        await choose('Cartão de crédito')
        expect(await pay()).toBe('rejeitou')
        expect(message()).toBe(REJECTED)

        tryAgain()
        await settle()
        expect(await pay()).toBe('rejeitou')
        expect(focusedText()).toBe(shown)
        expect(cardPanel()!.textContent).not.toContain(REJECTED)
        expect(notice()!.textContent).toBe('')
        expect(actions()).toEqual(buttons)
        expect(checked()).toEqual([ONGOING])
      },
    )

    describe('o minuto do `confirmando` (temporizador falso)', () => {
      beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
      })
      afterEach(() => {
        vi.useRealTimers()
      })
      const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
      /** O Cartão marcado e o "Pagar" recusado com o 409 `confirmando`, no relógio falso. */
      async function refusedOnFakeClock() {
        api.initiate.mockResolvedValueOnce(CONFIRMING_OUTCOMES['409 `confirmando`'])
        render(tree())
        act(() => checkout.save({ cpf: CPF }))
        await advance(0)
        act(() => fireEvent.click(radio('Cartão de crédito')))
        await advance(0)
        await act(
          async () =>
            void lastBrick()
              .settings.callbacks.onSubmit(FORM)
              .catch(() => {}),
        )
        await advance(0)
        expect(focusedText()).toBe(CONFIRMING)
        expect(actions()).toEqual([])
      }

      test.each([
        ['`aguardando`', { ok: true, status: { estado: 'aguardando' } }],
        ['rede caída', { ok: false, httpStatus: 0 }],
      ])(
        '2 min 30 s sem confirmação (%s): confere uma última vez e mostra a mensagem da resposta perdida com "Conferir" (nunca "Tentar de novo")',
        async (_, reply) => {
          api.status.mockResolvedValue(reply)
          await refusedOnFakeClock()

          await advance(149_999)
          expect(message()).toBe(CONFIRMING)
          expect(notice()!.textContent).toBe('')
          expect(actions()).toEqual([])
          expect(brickPlace()).toBeNull()
          await advance(1)
          expect(message()).toBe(LOST)
          expect(cardPanel()!.textContent).not.toContain(CONFIRMING)
          expect(notice()!.textContent).toBe(LOST)
          expect(actions()).toEqual(['Conferir'])
          expect(brickPlace()).toBeNull()
          // 1 na hora + 29 a cada 5 s + a última, todas da tentativa em curso
          expect(checked()).toEqual(Array.from({ length: 31 }, () => ONGOING))
          expect(router.replace).not.toHaveBeenCalled()
          await advance(60_000)
          expect(checked()).toHaveLength(31)

          // o Pix também não gera nada: a tentativa pode ter cobrado
          expect(guard.paying.at(-1)).toBe(true)
          act(() => fireEvent.click(radio('Pix')))
          await advance(0)
          const pix = document.querySelector<HTMLElement>('[data-slot="pix-panel"]')!
          expect(within(pix).getByText(LOST)).toBeTruthy()
          expect(within(pix).queryByRole('button', { name: 'Gerar código Pix' })).toBeNull()
          act(() => fireEvent.click(radio('Cartão de crédito')))
          await advance(0)

          // "Conferir" volta a acompanhar a tentativa que o servidor indicou (de outro clique:
          // a deste clique nem existe), sem perguntar pelo clique
          act(() => fireEvent.click(within(cardPanel()!).getByRole('button', { name: 'Conferir' })))
          await advance(0)
          expect(api.attempt).not.toHaveBeenCalled()
          expect(message()).toBe(CONFIRMING)
          await advance(5_000)
          expect(checked().length).toBeGreaterThan(31)
          expect(checked().every((reference) => reference === ONGOING)).toBe(true)

          // a tentativa anterior vence: o texto dela, nunca a recusa deste cartão
          attemptState('expirado')
          await advance(5_000)
          expect(message()).toBe(EARLIER)
          expect(cardPanel()!.textContent).not.toContain(REJECTED)
        },
      )

      test.each(['recusado', 'cancelado', 'expirado'])(
        'a última consulta da espera diz %s → o texto da tentativa anterior (nada cobrado) e "Tentar de novo"',
        async (estado) => {
          await refusedOnFakeClock()
          await advance(149_999)
          expect(message()).toBe(CONFIRMING)
          attemptState(estado)
          await advance(1)
          expect(message()).toBe(EARLIER)
          expect(notice()!.textContent).toBe(EARLIER)
          expect(actions()).toEqual(['Tentar de novo'])
          expect(checked()).toHaveLength(31)
        },
      )

      // Decisão do dono (07/12/2026): fechada sem nada no Mercado Pago não é recusa do cartão.
      test('a tentativa esperada fechada sem nada no Mercado Pago (`sem_cobranca`) → o texto do dono (nunca a recusa do cartão) e "Tentar de novo"', async () => {
        await refusedOnFakeClock()
        attemptState('sem_cobranca')
        await advance(5_000)
        const NOT_CHARGED =
          'Não encontramos cobrança deste pagamento. Você pode tentar de novo com o cartão ou pagar com Pix.'
        expect(message()).toBe(NOT_CHARGED)
        // nunca com cara de recusa: cor de aviso (dono, 07/12/2026)
        expect(cardPanel()!.querySelector('p[tabindex="-1"]')!.className).toContain(
          'text-feedback-aviso-texto',
        )
        expect(cardPanel()!.textContent).not.toContain(REJECTED)
        expect(notice()!.textContent).toBe(NOT_CHARGED)
        expect(actions()).toEqual(['Tentar de novo'])
      })
    })

    test('durante a espera, trocar para o Pix: a mesma mensagem, sem "Gerar código Pix"; de volta ao Cartão, sem o Brick', async () => {
      api.initiate.mockResolvedValueOnce(CONFIRMING_OUTCOMES['409 `confirmando`'])
      await renderStep()
      await choose('Cartão de crédito')
      await pay()
      await choose('Pix')
      const pixPanel = document.querySelector<HTMLElement>('[data-slot="pix-panel"]')!
      expect(pixPanel.textContent).toContain(CONFIRMING)
      expect(within(pixPanel).queryAllByRole('button')).toEqual([])
      await choose('Cartão de crédito')
      expect(cardPanel()!.textContent).toContain(CONFIRMING)
      expect(brickPlace()).toBeNull()
      expect(sdk.bricks).toHaveLength(1)
      expect(actions()).toEqual([])
    })

    test('com um código Pix na tela, o Cartão em `confirmando`: a espera confere a tentativa do servidor, e o Pix mostra a mensagem no lugar do código', async () => {
      api.initiate.mockResolvedValueOnce({
        ok: true,
        reference: 'ref-pix',
        status: 'pending',
        pix: {
          qrCode: 'codigo-pix',
          qrCodeBase64: 'iVBORw0KGgo=',
          expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
          // o valor que este Pix cobra: R$ 60,00 − 5% + R$ 24,90 (o total da tela)
          totalCents: 8190,
        },
      })
      api.initiate.mockResolvedValueOnce(CONFIRMING_OUTCOMES['409 `confirmando`'])
      await renderStep()
      await choose('Pix')
      act(() => fireEvent.click(screen.getByRole('button', { name: 'Gerar código Pix' })))
      await settle()
      expect(screen.getByRole('img', { name: /^QR Code do Pix/ })).toBeTruthy()

      await choose('Cartão de crédito')
      await pay()
      expect(checked()).toEqual([ONGOING])
      await choose('Pix')
      const pixPanel = document.querySelector<HTMLElement>('[data-slot="pix-panel"]')!
      expect(within(pixPanel).queryByRole('img')).toBeNull()
      expect(within(pixPanel).queryByRole('textbox')).toBeNull()
      expect(pixPanel.textContent).toContain(CONFIRMING)
      expect(within(pixPanel).queryAllByRole('button')).toEqual([])
    })

    test('`em_andamento` com a referência → a mensagem com o foco, sem o Brick e sem "Tentar de novo" enquanto a espera confere ela; recusada → "Tentar de novo"', async () => {
      const answer = pendingState()
      api.initiate.mockResolvedValueOnce(
        refused(409, IN_PROGRESS, { code: 'em_andamento', ...details }),
      )
      await renderStep()
      await choose('Cartão de crédito')
      const first = lastBrick()
      expect(await pay()).toBe('rejeitou')
      expect(focusedText()).toBe(IN_PROGRESS)
      expect(first.unmount).toHaveBeenCalledTimes(1)
      expect(brickPlace()).toBeNull()
      // a tentativa anterior ainda pode cobrar: nada de pagar de novo enquanto a tela a confere
      expect(actions()).toEqual([])
      expect(checked()).toEqual([ONGOING])
      expect(await axeViolations(cardPanel()!)).toEqual([])

      // a tentativa anterior foi recusada (nada cobrado): aí sim, outro cartão
      await answer({ ok: true, status: { estado: 'recusado' } })
      await settle()
      expect(actions()).toEqual(['Tentar de novo'])
      act(() =>
        fireEvent.click(within(cardPanel()!).getByRole('button', { name: 'Tentar de novo' })),
      )
      await settle()
      expect(document.activeElement).toBe(cardPanel())
      expect(brickPlace()).toBeTruthy()
    })

    test('`em_andamento`, a tentativa em curso pago → a Confirmação dela', async () => {
      attemptState('pago')
      api.initiate.mockResolvedValueOnce(
        refused(409, IN_PROGRESS, { code: 'em_andamento', ...details }),
      )
      await renderStep()
      await choose('Cartão de crédito')
      await pay()
      expect(router.replace).toHaveBeenCalledExactlyOnceWith(`/checkout/confirmacao/${ONGOING}`)
    })

    // Sem a referência não há o que esperar: esconder o Brick só custaria um clique a mais.
    test('`em_andamento` sem referência → a mensagem com o foco e o mesmo Brick pronto, nada a conferir', async () => {
      api.initiate.mockResolvedValueOnce(refused(409, IN_PROGRESS, { code: 'em_andamento' }))
      await renderStep()
      await choose('Cartão de crédito')
      const first = lastBrick()
      expect(await pay()).toBe('rejeitou')
      expect(focusedText()).toBe(IN_PROGRESS)
      expect(first.unmount).not.toHaveBeenCalled()
      expect(brickPlace()).not.toBeNull()
      expect(actions()).toEqual([])
      expect(checked()).toEqual([])
    })

    // P-1106, item 1.2: o Pix desta compra sendo gerado não cobra nada até o código chegar.
    test('`pix_gerando` → o texto do Cartão aprovado (cor de aviso, com o foco) e o mesmo Brick pronto; nunca "sendo confirmado" nem "Conferir"', async () => {
      attemptState('gerando')
      api.initiate.mockResolvedValueOnce(
        refused(
          409,
          'Um código Pix desta compra ainda está sendo gerado. Aguarde um instante e tente de novo.',
          { code: 'pix_gerando', ...details },
        ),
      )
      await renderStep()
      await choose('Cartão de crédito')
      const first = lastBrick()
      expect(await pay()).toBe('rejeitou')
      // texto A do plano v3 do P-1106 (aprovado pelo dono, 17/12/2026; D-0063)
      expect(focusedText()).toBe(CARD_PIX_GENERATING)
      expect(cardPanel()!.querySelector('p[tabindex="-1"]')!.className).toContain(
        'text-feedback-aviso-texto',
      )
      expect(cardPanel()!.textContent).not.toContain(CONFIRMING)
      expect(first.unmount).not.toHaveBeenCalled()
      expect(brickPlace()).not.toBeNull()
      expect(actions()).toEqual([])
      expect(checked()).toEqual([ONGOING])
      expect(await axeViolations(cardPanel()!)).toEqual([])
      expect(router.replace).not.toHaveBeenCalled()
    })

    test('`pix_gerando`, o Pix dela já pago → a Confirmação dela', async () => {
      attemptState('pago')
      api.initiate.mockResolvedValueOnce(
        refused(409, 'Um código Pix desta compra ainda está sendo gerado.', {
          code: 'pix_gerando',
          ...details,
        }),
      )
      await renderStep()
      await choose('Cartão de crédito')
      await pay()
      expect(router.replace).toHaveBeenCalledExactlyOnceWith(`/checkout/confirmacao/${ONGOING}`)
    })

    test.each(['recusado', 'cancelado', 'expirado'])(
      '`em_andamento`, a tentativa em curso %s → o que houve no lugar da mensagem, anunciado, com "Tentar de novo"',
      async (estado) => {
        attemptState(estado)
        api.initiate.mockResolvedValueOnce(
          refused(409, IN_PROGRESS, { code: 'em_andamento', ...details }),
        )
        await renderStep()
        await choose('Cartão de crédito')
        expect(await pay()).toBe('rejeitou')
        expect(message()).toBe(EARLIER)
        expect(notice()!.textContent).toBe(EARLIER)
        expect(cardPanel()!.textContent).not.toContain(IN_PROGRESS)
        expect(actions()).toEqual(['Tentar de novo'])
      },
    )

    test('`em_andamento`, a referência que o servidor não conhece (404) → a mensagem da resposta perdida com "Conferir"', async () => {
      api.status.mockResolvedValue({ ok: false, httpStatus: 404 })
      api.initiate.mockResolvedValueOnce(
        refused(409, IN_PROGRESS, { code: 'em_andamento', ...details }),
      )
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      expect(message()).toBe(LOST)
      expect(notice()!.textContent).toBe(LOST)
      expect(actions()).toEqual(['Conferir'])
    })

    test('a espera sai em cor de aviso; a recusa desta tentativa (502) que entra no lugar dela, em cor de erro', async () => {
      const answer = pendingState()
      api.initiate.mockResolvedValueOnce(CONFIRMING_OUTCOMES['502 "pagamento recebido"'])
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      const shown = () => cardPanel()!.querySelector('p[tabindex="-1"]')!
      expect(shown().textContent).toBe(RECEIVED)
      expect(shown().className).toContain('text-feedback-aviso-texto')

      await answer({ ok: true, status: { estado: 'recusado' } })
      await settle()
      expect(shown().textContent).toBe(REJECTED)
      expect(shown().className).toContain('text-feedback-erro-texto')
      expect(shown().className).not.toContain('text-feedback-aviso-texto')
    })

    test('o texto da tentativa anterior (409) que entra no lugar da espera: cor de aviso, nunca com cara de recusa', async () => {
      const answer = pendingState()
      api.initiate.mockResolvedValueOnce(CONFIRMING_OUTCOMES['409 `confirmando`'])
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      await answer({ ok: true, status: { estado: 'expirado' } })
      await settle()
      const shown = cardPanel()!.querySelector('p[tabindex="-1"]')!
      expect(shown.textContent).toBe(EARLIER)
      expect(shown.className).toContain('text-feedback-aviso-texto')
      expect(shown.className).not.toContain('text-feedback-erro-texto')
    })
  })

  describe('o desafio do 3DS (D-0039)', () => {
    const CHALLENGE_URL = 'https://www.mercadopago.com.br/3ds/desafio?id=abc'
    const BANK_ORIGIN = 'https://www.mercadopago.com.br'
    const CHALLENGE =
      'Seu banco pediu uma confirmação desta compra. Siga os passos abaixo para concluir o pagamento.'
    const TITLE = 'Confirmação da compra no seu banco'
    const OTHER_CARD = 'Usar outro cartão'
    const CONFIRMING = 'Seu pagamento está sendo confirmado. Não pague de novo.'
    const LOST = 'Não conseguimos confirmar se o pagamento passou. Não pague de novo.'
    const NOT_CHARGED =
      'Não encontramos cobrança deste pagamento. Você pode tentar de novo com o cartão ou pagar com Pix.'
    const AUTH_FAILED =
      'A confirmação no seu banco não foi concluída. Tente de novo, use outro cartão ou pague com Pix.'
    const NO_LIMIT =
      'O cartão não tem limite disponível para esta compra. Use outro cartão ou pague com Pix.'
    const GENERIC_CARD = 'Não foi possível aprovar o pagamento. Use outro cartão ou pague com Pix.'
    /** O `initiate` do cartão com o desafio: a order à espera da cliente, com a página do banco. */
    const challenged = () => ({ ...charged('pending'), challengeUrl: CHALLENGE_URL })
    const frame = () => cardPanel()?.querySelector<HTMLIFrameElement>('iframe') ?? null
    const actions = () =>
      within(cardPanel()!)
        .queryAllByRole('button')
        .map((element) => element.textContent)
    const message = () => cardPanel()!.querySelector('p[tabindex="-1"]')?.textContent
    const checked = () => api.status.mock.calls.map(([reference]) => reference)
    /** A mensagem que a página do banco manda à loja (doc "3DS 2.0" da API de Orders). */
    const post = (
      data: unknown = { status: 'COMPLETE' },
      origin = BANK_ORIGIN,
      source: Window | null = frame()!.contentWindow,
    ) => act(() => void window.dispatchEvent(new MessageEvent('message', { data, origin, source })))

    test('o banco pede a confirmação → a página dele no painel, sem o formulário, com a mensagem em foco e "Usar outro cartão"', async () => {
      api.initiate.mockResolvedValueOnce(challenged())
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      expect(focusedText()).toBe(CHALLENGE)
      expect(frame()?.getAttribute('src')).toBe(CHALLENGE_URL)
      expect(frame()?.title).toBe(TITLE)
      expect(brickPlace()).toBeNull()
      expect(actions()).toEqual([OTHER_CARD])
      expect(router.replace).not.toHaveBeenCalled()
      // a página do banco pode concluir a compra: o carrinho comprado não tira a cliente dali
      expect(guard.paying.at(-1)).toBe(true)
      const shown = cardPanel()!.querySelector('p[tabindex="-1"]')!
      expect(shown.className).toContain('text-feedback-aviso-texto')
      expect(await axeViolations(cardPanel()!)).toEqual([])
    })

    // P-1190: sem a página do banco, a cliente esperava a order vencer (até 40 min) em
    // "Confirmando seu pagamento…". O próximo pagamento cancela o desafio antes de cobrar.
    test('o desafio sem a página do banco → nada a esperar: o texto do 3DS não concluído e o formulário, sem ir à Confirmação', async () => {
      api.initiate.mockResolvedValueOnce({ ...charged('pending'), challengeMissing: true })
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      expect(focusedText()).toBe(AUTH_FAILED)
      expect(frame()).toBeNull()
      expect(brickPlace()).not.toBeNull()
      expect(router.replace).not.toHaveBeenCalled()
      expect(guard.paying.at(-1)).toBe(false)
    })

    test('"Usar outro cartão" → o formulário volta, sem a página do banco; a guarda solta o carrinho', async () => {
      api.initiate.mockResolvedValueOnce(challenged())
      await renderStep()
      await choose('Cartão de crédito')
      await pay()
      act(() => fireEvent.click(within(cardPanel()!).getByRole('button', { name: OTHER_CARD })))
      await settle()
      expect(frame()).toBeNull()
      expect(brickPlace()).not.toBeNull()
      expect(cardPanel()!.textContent).not.toContain(CHALLENGE)
      expect(guard.paying.at(-1)).toBe(false)
    })

    test('com o desafio na tela, a página não recarrega se a conta sair em outra aba', async () => {
      api.initiate.mockResolvedValueOnce(challenged())
      await renderStep()
      await choose('Cartão de crédito')
      expect(pageBusy()).toBe(false)
      await pay()
      expect(pageBusy()).toBe(true)
      expect(watchedPurchase()).toBeTruthy()
      // Com a página do banco fora da tela, nada a perder.
      await choose('Pix')
      expect(pageBusy()).toBe(false)
    })

    test('com o desafio na tela, o Pix segue: trocar para Pix mostra "Gerar código Pix" (o servidor cancela o desafio)', async () => {
      api.initiate.mockResolvedValueOnce(challenged())
      await renderStep()
      await choose('Cartão de crédito')
      await pay()
      await choose('Pix')
      expect(screen.getByRole('button', { name: 'Gerar código Pix' })).toBeTruthy()
    })

    test('a página do banco conclui (COMPLETE) → ela sai e a tela confere a tentativa, sem botão; paga → a Confirmação', async () => {
      api.initiate.mockResolvedValueOnce(challenged())
      await renderStep()
      await choose('Cartão de crédito')
      await pay()
      let answer!: (reply: unknown) => void
      api.status.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
      post()
      await settle()
      expect(frame()).toBeNull()
      expect(message()).toBe(CONFIRMING)
      expect(focusedText()).toBe(CONFIRMING)
      expect(actions()).toEqual([])
      expect(brickPlace()).toBeNull()
      expect(checked()).toEqual(['ref-1'])
      await act(async () => answer({ ok: true, status: { estado: 'pago' } }))
      await settle()
      expect(router.replace).toHaveBeenCalledWith('/checkout/confirmacao/ref-1')
    })

    test.each([
      ['recusa', { estado: 'recusado', recusa: 'autenticacao' }, AUTH_FAILED],
      ['tempo esgotado', { estado: 'recusado', recusa: 'autenticacao' }, AUTH_FAILED],
      ['outra recusa', { estado: 'recusado', recusa: 'limite' }, NO_LIMIT],
      ['recusa sem categoria', { estado: 'recusado' }, GENERIC_CARD],
    ])(
      'a página do banco conclui (COMPLETE) e o banco não aprova (%s) → o texto da recusa',
      async (_case, status, text) => {
        api.initiate.mockResolvedValueOnce(challenged())
        await renderStep()
        await choose('Cartão de crédito')
        await pay()
        api.status.mockResolvedValueOnce({ ok: true, status })
        post()
        await settle()
        expect(frame()).toBeNull()
        expect(message()).toBe(text)
        expect(router.replace).not.toHaveBeenCalled()
      },
    )

    // B4 do item 5 da revisão da etapa 11: o desafio cancelado ou vencido depois do COMPLETE
    // dizia "não foi possível aprovar" (erro); sem o COMPLETE, "não encontramos cobrança". Os
    // dois caminhos, o mesmo texto, sem cara de recusa.
    test.each(['cancelado', 'expirado', 'sem_cobranca'])(
      'a página do banco conclui (COMPLETE) e o desafio acaba %s → "não encontramos cobrança", em cor de aviso',
      async (estado) => {
        api.initiate.mockResolvedValueOnce(challenged())
        await renderStep()
        await choose('Cartão de crédito')
        await pay()
        api.status.mockResolvedValueOnce({ ok: true, status: { estado } })
        post()
        await settle()
        expect(frame()).toBeNull()
        expect(message()).toBe(NOT_CHARGED)
        expect(cardPanel()!.querySelector('p[tabindex="-1"]')!.className).toContain(
          'text-feedback-aviso-texto',
        )
        expect(router.replace).not.toHaveBeenCalled()
      },
    )

    test.each([
      ['de outra origem', () => post({ status: 'COMPLETE' }, 'https://golpe.example')],
      ['de http', () => post({ status: 'COMPLETE' }, 'http://www.mercadopago.com.br')],
      ['de outra janela', () => post({ status: 'COMPLETE' }, BANK_ORIGIN, window)],
      ['sem o COMPLETE', () => post({ status: 'PENDING' })],
      ['em texto', () => post('COMPLETE')],
      ['vazia', () => post(null)],
    ])('a mensagem %s não muda nada: a página do banco segue', async (_, send) => {
      api.initiate.mockResolvedValueOnce(challenged())
      await renderStep()
      await choose('Cartão de crédito')
      await pay()
      await send()
      await settle()
      expect(frame()).not.toBeNull()
      expect(message()).toBe(CHALLENGE)
      expect(api.status).not.toHaveBeenCalled()
    })

    describe('a espera do desafio (temporizador falso)', () => {
      beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
      })
      afterEach(() => {
        vi.useRealTimers()
      })
      const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
      async function challengedOnFakeClock() {
        api.initiate.mockResolvedValueOnce(challenged())
        render(tree())
        act(() => checkout.save({ cpf: CPF }))
        await advance(0)
        act(() => fireEvent.click(radio('Cartão de crédito')))
        await advance(0)
        await act(
          async () =>
            void lastBrick()
              .settings.callbacks.onSubmit(FORM)
              .catch(() => {}),
        )
        await advance(0)
        expect(focusedText()).toBe(CHALLENGE)
      }
      const attemptState = (status: Record<string, unknown>) =>
        api.status.mockResolvedValue({ ok: true, status })

      test('sem a mensagem da página, a tela confere a cada 5 s: paga → a Confirmação', async () => {
        await challengedOnFakeClock()
        await advance(4_999)
        expect(checked()).toEqual([])
        await advance(1)
        expect(checked()).toEqual(['ref-1'])
        expect(frame()).not.toBeNull()
        attemptState({ estado: 'em_analise' })
        await advance(5_000)
        expect(router.replace).toHaveBeenCalledWith('/checkout/confirmacao/ref-1')
      })

      // D-0093: a conta saiu no meio. Tirar a página do banco perderia a confirmação da compra.
      test('sem login na consulta (401) → a página do banco fica; concluída (COMPLETE), a Confirmação pede o login', async () => {
        const replace = vi.fn<(url: string) => void>()
        vi.stubGlobal('location', { ...window.location, replace })
        api.status.mockResolvedValue({ ok: false, httpStatus: 401 })
        await challengedOnFakeClock()
        await advance(15_000)
        expect(checked()).toHaveLength(3)
        expect(frame()?.getAttribute('src')).toBe(CHALLENGE_URL)
        expect(replace).not.toHaveBeenCalled()
        await post()
        await advance(0)
        expect(replace).toHaveBeenCalledExactlyOnceWith('/checkout/confirmacao/ref-1')
      })

      // Paga mas em conferência (carrinho comprado, pagamento com problema): a Confirmação diz.
      test('em conferência → a Confirmação, nunca "tente de novo"', async () => {
        await challengedOnFakeClock()
        attemptState({ estado: 'conferindo' })
        await advance(5_000)
        expect(router.replace).toHaveBeenCalledWith('/checkout/confirmacao/ref-1')
      })

      // O pedido pago e depois cancelado (ou devolvido) pelo dono: cobrou, então a Confirmação,
      // nunca "não encontramos cobrança".
      test.each(['cancelado', 'devolvido'])(
        '%s com o código do pedido → a Confirmação, nunca "não encontramos cobrança"',
        async (estado) => {
          await challengedOnFakeClock()
          attemptState({ estado, pedido: 'K7P-2Q9M' })
          await advance(5_000)
          expect(router.replace).toHaveBeenCalledWith('/checkout/confirmacao/ref-1')
          expect(message()).not.toBe(NOT_CHARGED)
        },
      )

      test('recusada no banco → a recusa da autenticação com o foco, e o formulário de volta', async () => {
        await challengedOnFakeClock()
        attemptState({ estado: 'recusado', recusa: 'autenticacao', forma: 'card' })
        await advance(5_000)
        expect(frame()).toBeNull()
        expect(focusedText()).toBe(refusalMessage('autenticacao'))
        expect(brickPlace()).not.toBeNull()
        expect(guard.paying.at(-1)).toBe(false)
      })

      // B2: a recusa do desafio que pausou o cartão. Antes, "tente de novo" e o formulário.
      test('recusada no banco com o cartão pausado → a frase da pausa com o foco, sem o formulário', async () => {
        await challengedOnFakeClock()
        attemptState({
          estado: 'recusado',
          recusa: 'autenticacao',
          forma: 'card',
          cartaoPausado: true,
        })
        await advance(5_000)
        expect(frame()).toBeNull()
        expect(focusedText()).toBe(CARD_PAUSED)
        expect(brickPlace()).toBeNull()
        expect(actions()).toEqual([])
        // passada a pausa, o cartão de novo (como a pausa da resposta do "Pagar")
        await advance(60 * 60_000)
        expect(actions()).toEqual(['Tentar o cartão de novo'])
      })

      test('COMPLETE com a aba escondida: a última consulta, no fim da espera, traz a recusa → o texto dela', async () => {
        await challengedOnFakeClock()
        attemptState({ estado: 'aguardando' })
        await post()
        await advance(0)
        expect(message()).toBe(CONFIRMING)
        // escondida, a tela não pergunta mais a cada 5 s: só a última consulta, no prazo
        const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
        try {
          // a consulta já marcada ainda sai (sem resposta) e não marca outra
          api.status.mockResolvedValueOnce({ ok: false, httpStatus: 503 })
          await advance(5_000)
          attemptState({ estado: 'recusado', recusa: 'autenticacao', forma: 'card' })
          await advance(CONFIRMING_WAIT_MS)
          expect(message()).toBe(refusalMessage('autenticacao'))
        } finally {
          hidden.mockRestore()
        }
      })

      test.each(['cancelado', 'expirado', 'sem_cobranca'])(
        '%s → "não encontramos cobrança", e o formulário de volta',
        async (estado) => {
          await challengedOnFakeClock()
          attemptState({ estado })
          await advance(5_000)
          expect(frame()).toBeNull()
          expect(focusedText()).toBe(NOT_CHARGED)
          expect(brickPlace()).not.toBeNull()
        },
      )

      test('41 min sem notícia → a resposta perdida e "Conferir" (pode ter cobrado), sem o formulário', async () => {
        await challengedOnFakeClock()
        await advance(41 * 60_000 - 1)
        expect(frame()).not.toBeNull()
        expect(message()).toBe(CHALLENGE)
        await advance(1)
        expect(frame()).toBeNull()
        expect(focusedText()).toBe(LOST)
        expect(actions()).toEqual(['Conferir'])
        expect(brickPlace()).toBeNull()
        expect(new Set(checked())).toEqual(new Set(['ref-1']))
        expect(guard.paying.at(-1)).toBe(true)
      })

      test('41 min e a última consulta diz paga → a Confirmação', async () => {
        await challengedOnFakeClock()
        await advance(41 * 60_000 - 1)
        attemptState({ estado: 'pago' })
        await advance(1)
        expect(router.replace).toHaveBeenCalledWith('/checkout/confirmacao/ref-1')
      })

      test('referência que o servidor não conhece (404) → a resposta perdida e "Conferir"', async () => {
        await challengedOnFakeClock()
        api.status.mockResolvedValue({ ok: false, httpStatus: 404 })
        await advance(5_000)
        expect(frame()).toBeNull()
        expect(focusedText()).toBe(LOST)
        expect(actions()).toEqual(['Conferir'])
      })
    })

    /**
     * A volta ao Pagamento (F5, ou a aba que o navegador recarregou na ida ao app do banco) com o
     * desafio ainda aberto (A2 do item 5 da revisão da etapa 11): a rota diz `challenge`, e a tela
     * espera por ele como antes da recarga, sem a página do banco (mostrá-la de novo depende da
     * P-2425).
     */
    describe('a volta ao Pagamento com o desafio ainda aberto', () => {
      const BACK = 'ref-da-volta'
      const until = (ms: number) => new Date(Date.now() + ms).toISOString()
      const announced = () =>
        Array.from(document.querySelectorAll('[role="status"]')).map((node) => node.textContent)

      test('o Cartão marcado, "sendo confirmado" e "Usar outro cartão", sem a página do banco nem o formulário; o foco não sai do lugar', async () => {
        api.openPix.mockResolvedValue({ kind: 'challenge', reference: BACK, until: until(60_000) })
        render(tree())
        await settle()
        expect((radio('Cartão de crédito') as HTMLInputElement).checked).toBe(true)
        expect(message()).toBe(CONFIRMING)
        expect(frame()).toBeNull()
        expect(brickPlace()).toBeNull()
        expect(actions()).toEqual([OTHER_CARD])
        // o foco fica onde a tela o pôs ao abrir (o título da etapa), nunca na mensagem
        expect(cardPanel()!.contains(document.activeElement)).toBe(false)
        // o aviso entra no lugar do esqueleto sem ação da cliente: a região viva o diz
        await settle()
        expect(announced()).toContain(CONFIRMING)
        // o banco pode concluir a compra: o carrinho comprado não a tira dali
        expect(guard.paying.at(-1)).toBe(true)
        expect(pageBusy()).toBe(true)
        expect(watchedPurchase()).toBeTruthy()
        expect(router.replace).not.toHaveBeenCalled()
        expect(await axeViolations(cardPanel()!)).toEqual([])
      })

      test('"Usar outro cartão" → o formulário volta; a guarda solta o carrinho', async () => {
        api.openPix.mockResolvedValue({ kind: 'challenge', reference: BACK, until: until(60_000) })
        await renderStep()
        act(() => fireEvent.click(within(cardPanel()!).getByRole('button', { name: OTHER_CARD })))
        await settle()
        expect(brickPlace()).not.toBeNull()
        expect(cardPanel()!.textContent).not.toContain(CONFIRMING)
        expect(guard.paying.at(-1)).toBe(false)
      })

      // Depois do F5 o CPF da compradora sumiu: o formulário que abrisse sem ele perderia o cartão
      // digitado no "Pagar" (que leva à Entrega). "Usar outro cartão" vai à Entrega antes, com o foco
      // no CPF; de volta com ele, o desafio ainda aberto aparece de novo e o formulário abre.
      test('"Usar outro cartão" sem o CPF em memória → a Entrega com o foco no CPF, sem abrir o formulário', async () => {
        api.openPix.mockResolvedValue({ kind: 'challenge', reference: BACK, until: until(60_000) })
        render(tree())
        await settle()
        act(() => fireEvent.click(within(cardPanel()!).getByRole('button', { name: OTHER_CARD })))
        await settle()
        expect(router.push).toHaveBeenCalledExactlyOnceWith('/checkout/entrega')
        expect(checkout.takeFocusRequest()).toBe('cpf')
        expect(sdk.bricks).toHaveLength(0)
        cleanup()

        router.push.mockClear()
        await renderStep()
        act(() => fireEvent.click(within(cardPanel()!).getByRole('button', { name: OTHER_CARD })))
        await settle()
        expect(router.push).not.toHaveBeenCalled()
        expect(sdk.bricks).toHaveLength(1)
      })

      // O anúncio é só do desafio da volta: o desafio novo de outro "Pagar" pede o contrário
      // ("Siga os passos"), e o leitor não pode ouvir "Não pague de novo" junto.
      test('"Usar outro cartão", outro "Pagar" e o banco pede de novo → nada de "sendo confirmado" anunciado, só o desafio novo', async () => {
        api.openPix.mockResolvedValue({ kind: 'challenge', reference: BACK, until: until(60_000) })
        await renderStep()
        act(() => fireEvent.click(within(cardPanel()!).getByRole('button', { name: OTHER_CARD })))
        await settle()
        api.initiate.mockResolvedValueOnce(challenged())
        expect(await pay()).toBe('rejeitou')
        await settle()
        expect(focusedText()).toBe(CHALLENGE)
        expect(announced()).not.toContain(CONFIRMING)
      })

      describe('a espera (temporizador falso)', () => {
        beforeEach(() => {
          vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
        })
        afterEach(() => {
          vi.useRealTimers()
        })
        const advance = (ms: number) =>
          act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
        async function back(ms = 10 * 60_000, withCpf = false) {
          api.openPix.mockResolvedValue({ kind: 'challenge', reference: BACK, until: until(ms) })
          render(tree())
          if (withCpf) act(() => checkout.save({ cpf: CPF }))
          await advance(0)
          expect(message()).toBe(CONFIRMING)
        }

        test('aprovado no app do banco → a Confirmação dele', async () => {
          await back()
          api.status.mockResolvedValue({ ok: true, status: { estado: 'pago' } })
          await advance(5_000)
          expect(checked()).toEqual([BACK])
          expect(router.replace).toHaveBeenCalledWith('/checkout/confirmacao/ref-da-volta')
        })

        // Depois do F5 o CPF não está em memória: o formulário que abrisse ali perderia o cartão
        // digitado no "Pagar" (que leva à Entrega). No lugar dele, "Tentar de novo", que vai à
        // Entrega com o foco no CPF.
        test('recusado no banco, sem o CPF em memória → a recusa e "Tentar de novo", que leva à Entrega; nada de formulário', async () => {
          await back()
          api.status.mockResolvedValue({
            ok: true,
            status: { estado: 'recusado', recusa: 'autenticacao', forma: 'card' },
          })
          await advance(5_000)
          expect(focusedText()).toBe(refusalMessage('autenticacao'))
          expect(brickPlace()).toBeNull()
          expect(sdk.bricks).toHaveLength(0)
          expect(actions()).toEqual(['Tentar de novo'])
          act(() =>
            fireEvent.click(within(cardPanel()!).getByRole('button', { name: 'Tentar de novo' })),
          )
          await advance(0)
          expect(router.push).toHaveBeenCalledExactlyOnceWith('/checkout/entrega')
          expect(checkout.takeFocusRequest()).toBe('cpf')
          expect(sdk.bricks).toHaveLength(0)
        })

        test('recusado no banco, com o CPF em memória → a recusa da autenticação e o formulário', async () => {
          await back(10 * 60_000, true)
          api.status.mockResolvedValue({
            ok: true,
            status: { estado: 'recusado', recusa: 'autenticacao', forma: 'card' },
          })
          await advance(5_000)
          expect(focusedText()).toBe(refusalMessage('autenticacao'))
          expect(brickPlace()).not.toBeNull()
          expect(actions()).toEqual([])
        })

        test('o fim da espera que a rota deu sem notícia → a resposta perdida e "Conferir" (pode ter cobrado)', async () => {
          await back(60_000)
          await advance(59_999)
          expect(message()).toBe(CONFIRMING)
          await advance(1)
          expect(focusedText()).toBe(LOST)
          expect(actions()).toEqual(['Conferir'])
          expect(brickPlace()).toBeNull()
        })
      })
    })
  })
})
