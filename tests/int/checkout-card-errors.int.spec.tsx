import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { CARD_PAUSED, CARD_PAUSED_CHECK, refusalMessage } from '@/lib/checkout/cardMessages'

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
import { api, guard, plugin, router, turnstile } from '../helpers/cardPanelFakes'
import { checkout, CPF, ROBOT, VELA } from '../helpers/paymentStep'

/**
 * O "Pagar" do Cartão e as recusas do servidor: o cartão pausado pelo teto de recusas, o 503 do
 * pagamento anterior, o total e o frete que mudaram, o 409, o 502 e o 5xx. O preparo comum (o
 * SDK falso do Mercado Pago, os falsos da tela e o `beforeEach`) está em
 * `tests/helpers/cardPanel.tsx`.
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

setupCardPanel()

describe('CardPanel — envio', () => {
  const GENERIC = 'Não foi possível iniciar o pagamento. Tente de novo.'
  const CHANGED = 'O total dos produtos mudou para R$ 90,00. Confira o novo total e confirme.'
  const summaryTotal = () =>
    within(screen.getByRole('complementary', { name: 'Resumo do pedido' }))
      .getByText('Total')
      .parentElement!.textContent!.replace(/\s+/g, ' ')

  // Teto de recusas (decisão 4 da parte 6): 3 na conta ou 10 no IP numa hora pausam o cartão; o Pix segue.
  describe('o cartão pausado pelo teto de recusas', () => {
    const tryAgain = () => screen.queryByRole('button', { name: 'Tentar de novo' })

    test('429 `cartao_pausado` → a mensagem do servidor com o foco, sem o formulário do cartão nem "Tentar de novo"', async () => {
      api.initiate.mockResolvedValueOnce(refused(429, CARD_PAUSED, { code: 'cartao_pausado' }))
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      expect(focusedText()).toBe(CARD_PAUSED)
      expect(brickPlace()).toBeNull()
      expect(tryAgain()).toBeNull()
      expect(router.replace).not.toHaveBeenCalled()
      expect(guard.paying.at(-1)).toBe(false)
      expect(await axeViolations(cardPanel()!)).toEqual([])
    })

    test('a recusa que pausou o cartão → a mensagem da pausa no lugar da recusa, sem o formulário', async () => {
      api.initiate.mockResolvedValueOnce({
        ...charged('rejected', 'cc_rejected_other_reason'),
        cardPaused: true,
      })
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      expect(focusedText()).toBe(CARD_PAUSED)
      expect(brickPlace()).toBeNull()
      expect(tryAgain()).toBeNull()
    })

    // O pagamento pode ter sido aprovado (erro técnico, pagamento igual): antes do Pix, conferir.
    test.each(['processing_error', 'cc_rejected_duplicated_payment'])(
      'a recusa que pausou pede para conferir (%s) → conferir no app antes de pagar de novo',
      async (statusDetail) => {
        api.initiate.mockResolvedValueOnce({
          ...charged('rejected', statusDetail),
          cardPaused: true,
        })
        await renderStep()
        await choose('Cartão de crédito')
        expect(await pay()).toBe('rejeitou')
        expect(focusedText()).toBe(CARD_PAUSED_CHECK)
        expect(brickPlace()).toBeNull()
      },
    )

    test('a recusa sem a pausa segue com o formulário (a 1ª e a 2ª recusa)', async () => {
      api.initiate.mockResolvedValueOnce(charged('rejected', 'cc_rejected_other_reason'))
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      expect(focusedText()).toBe(refusalMessage('banco'))
      expect(brickPlace()).not.toBeNull()
    })

    test('pausado, o Pix segue: trocar para Pix mostra "Gerar código Pix"', async () => {
      api.initiate.mockResolvedValueOnce(refused(429, CARD_PAUSED, { code: 'cartao_pausado' }))
      await renderStep()
      await choose('Cartão de crédito')
      await pay()
      await choose('Pix')
      expect(screen.getByRole('button', { name: 'Gerar código Pix' })).toBeTruthy()
    })

    // P-1190: acabada a pausa com a aba aberta, o cartão só voltava recarregando a página.
    describe('o fim da pausa (temporizador falso)', () => {
      const AGAIN = 'Tentar o cartão de novo'
      const again = () => screen.queryByRole('button', { name: AGAIN })
      const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
      beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
      })
      afterEach(() => {
        vi.useRealTimers()
      })
      /** O Cartão marcado e o "Pagar" com a resposta dada, no relógio falso. */
      async function pausedOnFakeClock(reply: unknown) {
        api.initiate.mockResolvedValueOnce(reply)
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
      }

      test.each([
        ['429 `cartao_pausado`', refused(429, CARD_PAUSED, { code: 'cartao_pausado' })],
        [
          'a recusa que pausou',
          { ...charged('rejected', 'cc_rejected_other_reason'), cardPaused: true },
        ],
      ])(
        '%s: só depois da hora inteira da pausa, "Tentar o cartão de novo", que traz o Brick de volta',
        async (_, reply) => {
          await pausedOnFakeClock(reply)
          expect(focusedText()).toBe(CARD_PAUSED)
          await advance(60 * 60_000 - 1)
          expect(again()).toBeNull()
          expect(brickPlace()).toBeNull()
          await advance(1)
          expect(again()).not.toBeNull()
          // o botão aparece sem tirar o foco da mensagem
          expect(focusedText()).toBe(CARD_PAUSED)

          const bricks = sdk.bricks.length
          act(() => fireEvent.click(again()!))
          await advance(0)
          expect(again()).toBeNull()
          expect(cardPanel()!.textContent).not.toContain(CARD_PAUSED)
          expect(brickPlace()).not.toBeNull()
          expect(sdk.bricks.length).toBe(bricks + 1)
          expect(document.activeElement).toBe(cardPanel())
        },
      )

      test('a aba volta à vista depois da hora (o relógio andou com o aparelho dormindo): o botão na hora', async () => {
        await pausedOnFakeClock(refused(429, CARD_PAUSED, { code: 'cartao_pausado' }))
        // o relógio anda sem os temporizadores (aparelho dormindo)
        vi.setSystemTime(Date.now() + 61 * 60_000)
        expect(again()).toBeNull()
        act(() => void document.dispatchEvent(new Event('visibilitychange')))
        expect(again()).not.toBeNull()
        // o axe não roda no relógio falso
        vi.useRealTimers()
        expect(await axeViolations(cardPanel()!)).toEqual([])
      })
    })
  })

  // P-1112 (opção 1 do dono): o 503 da tentativa anterior não confirmada tem código próprio; a
  // tela, sem o Brick nem botão, pergunta à rota do pagamento anterior.
  describe('503 `conferindo_anterior` (o pagamento anterior)', () => {
    const PREVIOUS =
      'Estamos conferindo seu pagamento anterior. Não pague de novo. Se precisar, fale com a gente pelos contatos no fim da página.'
    const FREE = 'O pagamento anterior não foi concluído. Você pode pagar com o cartão ou com Pix.'
    const LOST = 'Não conseguimos confirmar se o pagamento passou. Não pague de novo.'
    const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
    const buttons = () =>
      within(cardPanel()!)
        .queryAllByRole('button')
        .map((b) => b.textContent)
    const notice = () => cardPanel()!.querySelector('[data-slot="card-notice"]')!.textContent
    let visibility: DocumentVisibilityState
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
      visibility = 'visible'
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => visibility,
      })
    })
    afterEach(() => {
      vi.useRealTimers()
      Reflect.deleteProperty(document, 'visibilityState')
    })

    /** O Cartão marcado e o "Pagar" recusado com o 503 do pagamento anterior, no relógio falso. */
    async function refusedPrevious() {
      api.initiate.mockResolvedValueOnce(refused(503, PREVIOUS, { code: 'conferindo_anterior' }))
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
    }

    test('a mensagem do servidor com o foco, sem o Brick nem botão; pergunta pelo carrinho na hora e a cada 5 s, sem pagar de novo', async () => {
      await refusedPrevious()
      expect(focusedText()).toBe(PREVIOUS)
      expect(brickPlace()).toBeNull()
      expect(buttons()).toEqual([])
      expect(api.previous).toHaveBeenCalledTimes(1)
      expect(api.previous.mock.calls[0]![0]).toBe(42)
      await advance(5_000)
      expect(api.previous).toHaveBeenCalledTimes(2)
      await advance(60_000)
      expect(api.previous).toHaveBeenCalledTimes(14)
      expect(api.initiate).toHaveBeenCalledTimes(1)
      expect(buttons()).toEqual([])
      // O Pix também não gera enquanto a tela pergunta: a mesma mensagem.
      act(() => fireEvent.click(radio('Pix')))
      await advance(0)
      expect(screen.queryByRole('button', { name: 'Gerar código Pix' })).toBeNull()
      expect(document.querySelector('[data-slot="pix-panel"]')!.textContent).toContain(PREVIOUS)
    })

    test('aba escondida: para de perguntar; ao voltar, pergunta na hora', async () => {
      await refusedPrevious()
      visibility = 'hidden'
      act(() => void document.dispatchEvent(new Event('visibilitychange')))
      await advance(20_000)
      expect(api.previous).toHaveBeenCalledTimes(1)
      visibility = 'visible'
      act(() => void document.dispatchEvent(new Event('visibilitychange')))
      await advance(0)
      expect(api.previous).toHaveBeenCalledTimes(2)
    })

    test('`livre` → o texto do dono, anunciado sem mexer no foco, e "Tentar de novo" traz o Brick; a pergunta para', async () => {
      await refusedPrevious()
      api.previous.mockResolvedValue({ estado: 'livre' })
      await advance(5_000)
      expect(cardPanel()!.textContent).toContain(FREE)
      expect(focusedText()).toBe(FREE)
      expect(notice()).toBe(FREE)
      expect(buttons()).toEqual(['Tentar de novo'])
      const asked = api.previous.mock.calls.length
      await advance(30_000)
      expect(api.previous).toHaveBeenCalledTimes(asked)
      const bricks = sdk.bricks.length
      act(() => fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' })))
      await advance(0)
      expect(brickPlace()).not.toBeNull()
      expect(sdk.bricks.length).toBe(bricks + 1)
      expect(cardPanel()!.textContent).not.toContain(FREE)
      expect(document.activeElement).toBe(cardPanel())
    })

    test('`comprado` → a Confirmação da tentativa que comprou o carrinho', async () => {
      await refusedPrevious()
      api.previous.mockResolvedValue({ estado: 'comprado', reference: 'ref-paga' })
      await advance(5_000)
      expect(router.replace).toHaveBeenCalledWith('/checkout/confirmacao/ref-paga')
    })

    test('2 min 30 s em `conferindo` → a resposta perdida e "Conferir" (nunca o Brick); "Conferir" pergunta de novo, com o foco na mensagem', async () => {
      await refusedPrevious()
      await advance(149_999)
      expect(buttons()).toEqual([])
      await advance(1)
      await advance(0)
      expect(cardPanel()!.textContent).toContain(LOST)
      expect(notice()).toBe(LOST)
      expect(brickPlace()).toBeNull()
      expect(buttons()).toEqual(['Conferir'])
      const asked = api.previous.mock.calls.length
      await advance(30_000)
      expect(api.previous).toHaveBeenCalledTimes(asked)

      // O clique leva o foco ao botão, que sai da tela: o foco vai à mensagem.
      const confer = screen.getByRole('button', { name: 'Conferir' })
      act(() => confer.focus())
      act(() => fireEvent.click(confer))
      await advance(0)
      expect(api.previous).toHaveBeenCalledTimes(asked + 1)
      expect(focusedText()).toBe(PREVIOUS)
      expect(buttons()).toEqual([])
      api.previous.mockResolvedValue({ estado: 'livre' })
      await advance(5_000)
      expect(buttons()).toEqual(['Tentar de novo'])
    })

    test('sem violações do axe enquanto pergunta', async () => {
      await refusedPrevious()
      // o axe não roda no relógio falso
      vi.useRealTimers()
      expect(await axeViolations(cardPanel()!)).toEqual([])
    })

    test('sem violações do axe com o "Conferir"', async () => {
      await refusedPrevious()
      await advance(150_000)
      await advance(0)
      expect(buttons()).toEqual(['Conferir'])
      vi.useRealTimers()
      expect(await axeViolations(cardPanel()!)).toEqual([])
    })
  })

  describe('total_mudou', () => {
    /** As 3 velas, R$ 90,00: o carrinho lido de novo. */
    const MORE = [{ ...VELA, quantity: 3, lineCents: 9000 }]
    const totalChanged = () =>
      api.initiate.mockResolvedValueOnce(
        refused(409, CHANGED, { code: 'total_mudou', details: { cents: 9000 } }),
      )

    test('total novo no resumo e "Confirmar", sem cobrar; confirmar monta o Brick com o valor novo e paga com ele', async () => {
      totalChanged()
      api.initiate.mockResolvedValueOnce(charged('approved'))
      plugin.refreshCart.mockImplementationOnce(async () => {
        guard.lines = MORE
        checkout.save({})
      })
      await renderStep()
      await choose('Cartão de crédito')
      const first = lastBrick()
      expect(await pay()).toBe('rejeitou')

      expect(focusedText()).toBe(CHANGED)
      expect(plugin.refreshCart).toHaveBeenCalledTimes(1)
      expect(summaryTotal()).toMatch(/R\$\s114,90/)
      // nada a pagar antes de confirmar: o Brick saiu
      expect(first.unmount).toHaveBeenCalledTimes(1)
      expect(brickPlace()).toBeNull()
      expect(api.initiate).toHaveBeenCalledTimes(1)
      // nenhum Brick montado com o valor novo antes do "Confirmar"
      expect(sdk.bricks).toHaveLength(1)

      act(() => fireEvent.click(within(cardPanel()!).getByRole('button', { name: 'Confirmar' })))
      await settle()
      expect(document.activeElement).toBe(cardPanel())
      expect(lastBrick()).not.toBe(first)
      expect(lastBrick().settings.initialization.amount).toBe(114.9)
      expect(within(cardPanel()!).queryByRole('button', { name: 'Confirmar' })).toBeNull()

      expect(await pay()).toBe('resolveu')
      expect(api.initiate).toHaveBeenCalledTimes(2)
      expect(sent(1)).toMatchObject({ seenProductsCents: 9000, turnstileToken: 'token-2' })
    })

    // Decisão do dono (07/12/2026): o total novo dos produtos também fica marcado até o
    // "Confirmar" dele (`productsConfirm`), como o frete: nunca cobra sem "Confirmar".
    const generatePix = () =>
      act(() => fireEvent.click(screen.getByRole('button', { name: 'Gerar código Pix' })))
    const confirmCard = async () => {
      act(() => fireEvent.click(within(cardPanel()!).getByRole('button', { name: 'Confirmar' })))
      await settle()
    }
    const refreshesToMore = () =>
      plugin.refreshCart.mockImplementationOnce(async () => {
        guard.lines = MORE
        checkout.save({})
      })

    test('o Pix pediu "Confirmar" do total e a cliente trocou para o Cartão: o "Pagar" mostra a mesma mensagem e "Confirmar", sem ir ao servidor', async () => {
      totalChanged()
      refreshesToMore()
      api.initiate.mockResolvedValueOnce(charged('approved'))
      await renderStep()
      await choose('Pix')
      await generatePix()
      await settle()

      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      expect(api.initiate).toHaveBeenCalledTimes(1)
      // nem o anti-robô: nenhum desafio antes de a cliente saber que precisa confirmar
      expect(turnstile.getToken).toHaveBeenCalledTimes(1)
      expect(within(cardPanel()!).getByText(CHANGED)).toBeTruthy()

      await confirmCard()
      expect(await pay()).toBe('resolveu')
      expect(sent(1)).toMatchObject({ seenProductsCents: 9000 })
      // confirmado: a marca sai do estado
      expect(checkout.productsConfirm).toBeNull()
    })

    // /code-review (07/12/2026): a marca do servidor é gravada antes de o carrinho ser relido; o
    // código Pix na tela não a troca pela da tela com o total de antes.
    test('código Pix na tela e o Cartão recebe total_mudou: a marca do servidor fica, e o Pix mostra a mensagem dele', async () => {
      api.initiate.mockResolvedValueOnce({
        ok: true,
        reference: 'ref-pix',
        status: 'pending',
        pix: {
          qrCode: 'codigo-pix',
          qrCodeBase64: 'iVBORw0KGgo=',
          expiresAt: '2099-01-01T00:00:00.000Z',
          totalCents: 8190,
        },
      })
      totalChanged()
      // A releitura do carrinho demora (a rede): a marca do servidor já está gravada, e a tela
      // se desenha com as linhas de antes no meio-tempo.
      let finishRefresh!: () => void
      plugin.refreshCart.mockImplementationOnce(
        () =>
          new Promise<undefined>((resolve) => {
            finishRefresh = () => {
              guard.lines = MORE
              checkout.save({})
              resolve(undefined)
            }
          }),
      )
      await renderStep()
      await choose('Pix')
      await generatePix()
      await settle()

      await choose('Cartão de crédito')
      let done!: Promise<unknown>
      act(() => {
        done = lastBrick()
          .settings.callbacks.onSubmit(FORM as never)
          .catch(() => undefined)
      })
      await settle()
      await act(async () => {
        finishRefresh()
        await done
      })
      await settle()
      expect(checkout.productsConfirm).toEqual({ cents: 9000, message: CHANGED })
      await choose('Pix')
      expect(screen.getByText(CHANGED)).toBeTruthy()
      expect(screen.queryByText(/O valor dos produtos mudou/)).toBeNull()
    })

    // Texto do dono (07/12/2026), com o total da forma à vista: no Cartão, o total do cartão.
    test('o carrinho mudou com o QR na tela (marca da tela): o "Pagar" do Cartão diz o total do cartão e pede "Confirmar", sem ir ao servidor', async () => {
      api.initiate.mockResolvedValueOnce({
        ok: true,
        reference: 'ref-pix',
        status: 'pending',
        pix: {
          qrCode: 'codigo-pix',
          qrCodeBase64: 'iVBORw0KGgo=',
          expiresAt: '2099-01-01T00:00:00.000Z',
          totalCents: 8190,
        },
      })
      api.initiate.mockResolvedValueOnce(charged('approved'))
      await renderStep()
      await choose('Pix')
      await generatePix()
      await settle()
      act(() => {
        guard.lines = MORE
        checkout.save({})
      })
      await settle()
      expect(checkout.productsConfirm).toEqual({ cents: 9000 })

      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      expect(api.initiate).toHaveBeenCalledTimes(1)
      // R$ 90,00 + R$ 24,90 do PAC: o total do cartão, o mesmo do resumo
      expect(focusedText()).toMatch(
        /^O valor dos produtos mudou\. O novo total é R\$\s114,90\. Confira e confirme\.$/,
      )

      await confirmCard()
      expect(checkout.productsConfirm).toBeNull()
      expect(await pay()).toBe('resolveu')
      expect(sent(1)).toMatchObject({ seenProductsCents: 9000 })
    })

    test('F5 com o total novo não confirmado: a marca sobrevive, e nem o Cartão nem o Pix vão ao servidor antes do "Confirmar"', async () => {
      totalChanged()
      refreshesToMore()
      await renderStep()
      await choose('Pix')
      await generatePix()
      await settle()
      cleanup()

      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      expect(within(cardPanel()!).getByText(CHANGED)).toBeTruthy()
      await choose('Pix')
      await generatePix()
      await settle()
      expect(screen.getByText(CHANGED)).toBeTruthy()
      expect(api.initiate).toHaveBeenCalledTimes(1)
    })

    test('o carrinho mudou de novo depois da marca (o resumo já tem outro total): a marca velha sai e o "Pagar" vai ao servidor, que confere o total do resumo', async () => {
      totalChanged()
      refreshesToMore()
      api.initiate.mockResolvedValueOnce(charged('approved'))
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      expect(checkout.productsConfirm).toEqual({ cents: 9000, message: CHANGED })
      // Outra aba mudou o carrinho de novo: o resumo mostra o total de agora (4 velas).
      act(() => {
        guard.lines = [{ ...VELA, quantity: 4, lineCents: 12000 }]
        checkout.save({})
      })
      await settle()

      expect(await pay()).toBe('resolveu')
      expect(api.initiate).toHaveBeenCalledTimes(2)
      expect(sent(1)).toMatchObject({ seenProductsCents: 12000 })
      expect(checkout.productsConfirm).toBeNull()
    })

    test('a marca do total no navegador guarda só o total e a mensagem, nada da cliente', async () => {
      totalChanged()
      refreshesToMore()
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')

      const stored = JSON.parse(sessionStorage.getItem('checkout')!) as {
        productsConfirm?: unknown
      }
      expect(stored.productsConfirm).toEqual({ cents: 9000, message: CHANGED })
    })

    test('a marca do total gravada fora do formato apaga o estado gravado (a Entrega de novo), nunca cobra sem ela', async () => {
      sessionStorage.setItem(
        'checkout',
        JSON.stringify({
          ...JSON.parse(sessionStorage.getItem('checkout')!),
          productsConfirm: { cents: 9000, message: 'x'.repeat(301) },
        }),
      )
      await renderStep()
      expect(checkout.delivery).toBeNull()
      expect(checkout.productsConfirm).toBeNull()
    })

    test('o carrinho relido não soma o total do servidor → sem "Confirmar": o erro e o Brick para tentar de novo', async () => {
      totalChanged()
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      expect(focusedText()).toBe(GENERIC)
      expect(within(cardPanel()!).queryByRole('button', { name: 'Confirmar' })).toBeNull()
      expect(lastBrick().unmount).not.toHaveBeenCalled()
      expect(brickPlace()).toBeTruthy()
    })
  })

  test('frete_mudou → o frete novo gravado e "Confirmar"; confirmar monta o Brick com o Total novo', async () => {
    const message = 'O frete mudou para R$ 31,90. Confira o novo total e confirme.'
    api.initiate.mockResolvedValueOnce(
      refused(409, message, { code: 'frete_mudou', details: { cents: 3190 } }),
    )
    await renderStep()
    await choose('Cartão de crédito')
    expect(await pay()).toBe('rejeitou')
    expect(focusedText()).toBe(message)
    expect(checkout.shipping?.seenCents).toBe(3190)
    expect(brickPlace()).toBeNull()
    expect(sdk.bricks).toHaveLength(1)
    act(() => fireEvent.click(within(cardPanel()!).getByRole('button', { name: 'Confirmar' })))
    await settle()
    expect(lastBrick().settings.initialization.amount).toBe(91.9)
  })

  test('frete_mudou com o prazo da cotação nova: o prazo novo fica gravado com o frete novo', async () => {
    api.initiate.mockResolvedValueOnce(
      refused(409, 'O frete mudou para R$ 31,90. Confira o novo total e confirme.', {
        code: 'frete_mudou',
        details: { cents: 3190, prazoMin: 8, prazoMax: 11, chegaAte: '2026-12-16' },
      }),
    )
    await renderStep()
    await choose('Cartão de crédito')
    expect(await pay()).toBe('rejeitou')
    expect(checkout.shipping).toMatchObject({
      seenCents: 3190,
      minDays: 8,
      maxDays: 11,
      chegaAte: '2026-12-16',
    })
  })

  test('409 sem código (carrinho já comprado) → o carrinho é lido de novo (comprado, a guarda o tira do navegador) e "Voltar ao carrinho", sem o Brick', async () => {
    const message = 'Este carrinho já foi comprado.'
    api.initiate.mockResolvedValueOnce(refused(409, message))
    await renderStep()
    await choose('Cartão de crédito')
    expect(await pay()).toBe('rejeitou')
    expect(plugin.refreshCart).toHaveBeenCalledTimes(1)
    expect(focusedText()).toBe(message)
    expect(
      within(cardPanel()!).getByRole('link', { name: 'Voltar ao carrinho' }).getAttribute('href'),
    ).toBe('/carrinho')
    expect(brickPlace()).toBeNull()
  })

  // A5: a compra que pagou o carrinho é da própria conta: a Confirmação dela.
  test('409 sem código com a referência da compra → a Confirmação dela, sem a mensagem nem o Brick', async () => {
    api.initiate.mockResolvedValueOnce(
      refused(409, 'Este carrinho já foi comprado.', { details: { reference: 'ref-compra' } }),
    )
    await renderStep()
    await choose('Cartão de crédito')
    await pay()
    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/checkout/confirmacao/ref-compra')
    expect(within(cardPanel()!).queryByText('Este carrinho já foi comprado.')).toBeNull()
    expect(within(cardPanel()!).queryByRole('link', { name: 'Voltar ao carrinho' })).toBeNull()
  })

  test('409 sem código e o carrinho não pôde ser lido de novo → a mensagem e "Voltar ao carrinho" do mesmo jeito', async () => {
    const message = 'Este carrinho já foi comprado.'
    api.initiate.mockResolvedValueOnce(refused(409, message))
    plugin.refreshCart.mockRejectedValueOnce(new Error('Failed to fetch cart'))
    await renderStep()
    await choose('Cartão de crédito')
    expect(await pay()).toBe('rejeitou')
    expect(plugin.refreshCart).toHaveBeenCalledTimes(1)
    expect(focusedText()).toBe(message)
    const back = within(cardPanel()!).getByRole('link', { name: 'Voltar ao carrinho' })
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

  test('frete_indisponivel → volta à Entrega', async () => {
    const message = 'Esta forma de envio não está mais disponível para o seu CEP. Escolha outra.'
    api.initiate.mockResolvedValueOnce(refused(409, message, { code: 'frete_indisponivel' }))
    await renderStep()
    await choose('Cartão de crédito')
    // nada foi pago: o Brick não pode ouvir "deu certo"
    expect(await pay()).toBe('rejeitou')
    expect(router.push).toHaveBeenCalledExactlyOnceWith('/checkout/entrega')
    // G11b: a Entrega abre com a mensagem e o foco no cartão "Forma de envio".
    expect(checkout.takeFocusRequest()).toEqual({ field: 'shipping', message })
    expect(cardPanel()!.querySelector('p[tabindex="-1"]')).toBeNull()
    expect(guard.paying.at(-1)).toBe(false)
  })

  // G11b (B5): o 502 do servidor sem código (a recusa do MP na criação ou o erro antes dele:
  // nada cobrado) deixa tentar de novo; o 5xx sem resposta legível não se sabe: "Conferir".
  test('502 sem código (nada cobrado) → a mensagem do servidor com o foco e o Brick pronto', async () => {
    const message = 'Não foi possível iniciar o pagamento. Tente de novo.'
    api.initiate.mockResolvedValueOnce(refused(502, message))
    await renderStep()
    await choose('Cartão de crédito')
    expect(await pay()).toBe('rejeitou')
    expect(focusedText()).toBe(message)
    expect(brickPlace()).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Conferir' })).toBeNull()
    expect(guard.paying.at(-1)).toBe(false)
  })

  test('5xx sem resposta legível (`lost`) → "Não pague de novo" e "Conferir", sem o Brick', async () => {
    api.initiate.mockResolvedValueOnce({
      ok: false,
      status: 503,
      message: 'Não foi possível iniciar o pagamento. Tente de novo.',
      lost: true,
    })
    await renderStep()
    await choose('Cartão de crédito')
    expect(await pay()).toBe('rejeitou')
    expect(focusedText()).toBe(
      'Não conseguimos confirmar se o pagamento passou. Não pague de novo.',
    )
    expect(screen.getByRole('button', { name: 'Conferir' })).toBeTruthy()
    expect(brickPlace()).toBeNull()
  })

  test('outra recusa do servidor (Turnstile recusado) → a mensagem dele, o Brick pronto', async () => {
    api.initiate.mockResolvedValueOnce(refused(403, ROBOT, { code: 'turnstile' }))
    await renderStep()
    await choose('Cartão de crédito')
    expect(await pay()).toBe('rejeitou')
    expect(focusedText()).toBe(ROBOT)
    expect(brickPlace()).toBeTruthy()
  })
})
