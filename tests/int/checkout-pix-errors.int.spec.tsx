import { act, fireEvent, screen, within } from '@testing-library/react'
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { UNFOCUSED_SAY_MS } from '@/components/Checkout/paymentRefusal'
import type { CartLineData } from '@/lib/cart/lines'

import { axeViolations } from '../helpers/axe'
import { checkout, ROBOT, VELA } from '../helpers/paymentStep'
import {
  anterior,
  bodies,
  button,
  choosePix,
  click,
  CREATED,
  createdFor,
  DELIVERY,
  estado,
  focusedText,
  generate,
  initiate,
  openPix,
  PAC,
  panel,
  productsChanged,
  refused,
  renderStep,
  type Reply,
  settle,
  setupPixPanel,
  summaryShipping,
} from '../helpers/pixPanel'
import {
  auth,
  guard,
  plugin,
  router,
  turnstile,
  type TurnstileResult,
} from '../helpers/pixPanelFakes'

/**
 * O painel do Pix e as recusas: o QR que não bate mais com o total, as respostas de erro do
 * servidor e o 503 do pagamento anterior. O preparo comum (o relógio falso, o `fetch` falso, os
 * falsos da tela e o `beforeEach`) está em `tests/helpers/pixPanel.tsx`.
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

    // Pergunta 3 do dono: de volta ao Pix pela escolha da forma, o foco fica nela (WCAG 3.2.2), e
    // a mensagem é lida uma vez.
    test('a recusa chega com o Cartão marcado (ninguém a viu): de volta ao Pix, a mensagem lida sem mover o foco e o "Confirmar", nunca um "Gerar" direto', async () => {
      let answer!: (reply: Reply) => void
      initiate.mockReturnValueOnce(new Promise<Reply>((resolve) => (answer = resolve)))
      await renderStep()
      await choosePix()
      await generate()
      await settle()
      await click(radio('Cartão de crédito'))
      await act(async () => answer(changed))
      await settle()
      await click(radio('Pix'))

      expect(document.activeElement).toBe(radio('Pix'))
      expect(panel().textContent).toContain(message)
      // o painel monta com a região viva vazia (o leitor de tela só lê o que muda nela); a frase
      // entra depois do 1º desenho
      const notice = panel().querySelector('[data-slot="pix-notice"]')!
      expect(notice.textContent).toBe('')
      await act(async () => void (await vi.advanceTimersByTimeAsync(UNFOCUSED_SAY_MS)))
      expect(notice.textContent).toBe(message)
      expect(document.activeElement).toBe(radio('Pix'))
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
    [
      'frete_nao_confirmado',
      'Não conseguimos confirmar esta forma de envio agora. Confira as opções e escolha de novo.',
      409,
    ],
  ])(
    '%s → volta à Entrega com a mensagem no cartão "Forma de envio"',
    async (code, message, status) => {
      initiate.mockResolvedValue({ status: 200, body: refused(status, message, { code }) })
      await renderStep()
      await choosePix()
      await generate()
      await settle()
      expect(router.push).toHaveBeenCalledWith('/checkout/entrega')
      expect(checkout.takeFocusRequest()).toEqual({ field: 'shipping', message })
    },
  )

  test.each([
    ['a Cidade', { campo: 'city' }, 'city'],
    ['a UF', { campo: 'state' }, 'state'],
    ['a Cidade, sem o campo na resposta', undefined, 'city'],
    ['a Cidade, com um campo que a tela não conhece', { campo: 'postalCode' }, 'city'],
  ])('endereco_cep → volta à Entrega com a mensagem em %s', async (_, details, field) => {
    const message = 'Este CEP é de São Paulo — SP. Corrija a cidade e o estado, ou troque o CEP.'
    initiate.mockResolvedValue({
      status: 200,
      body: refused(400, message, { code: 'endereco_cep', ...(details ? { details } : {}) }),
    })
    await renderStep()
    await choosePix()
    await generate()
    await settle()
    expect(router.push).toHaveBeenCalledWith('/checkout/entrega')
    expect(checkout.takeFocusRequest()).toEqual({ field, message })
  })

  // A resposta fala do endereço e do frete do clique: trocados na Entrega enquanto o pedido ia,
  // a recusa atrasada não vale mais (a resposta velha não vence a escolha nova, P-1113).
  test.each([
    [
      'o frete trocado',
      'frete_indisponivel',
      undefined,
      () =>
        checkout.save({
          shipping: {
            service: 'sedex',
            seenCents: 3990,
            minDays: 3,
            maxDays: 3,
            chegaAte: '2026-11-20',
          },
        }),
    ],
    [
      'a cidade corrigida',
      'endereco_cep',
      { campo: 'city' },
      () => checkout.save({ delivery: { ...checkout.delivery!, city: 'Outra Cidade' } }),
    ],
    [
      'a UF corrigida',
      'endereco_cep',
      { campo: 'state' },
      () => checkout.save({ delivery: { ...checkout.delivery!, state: 'AM' } }),
    ],
  ])(
    '%s enquanto o pedido ia: o %s atrasado não leva à Entrega nem deixa pedido de foco',
    async (_, code, details, change) => {
      let answer!: (reply: Reply) => void
      initiate.mockReturnValueOnce(new Promise<Reply>((resolve) => (answer = resolve)))
      await renderStep()
      await choosePix()
      await generate()
      await settle()
      act(change)
      await act(async () =>
        answer({
          status: 200,
          body: refused(409, 'mensagem do servidor', { code, ...(details ? { details } : {}) }),
        }),
      )
      await settle()
      expect(router.push).not.toHaveBeenCalledWith('/checkout/entrega')
      expect(checkout.peekFocusRequest()).toBeNull()
      expect(screen.queryByText('mensagem do servidor')).toBeNull()
    },
  )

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

  // A5: a compra que pagou o carrinho é da própria conta (o cartão noutra aba, o Pix pago com o
  // aviso atrasado): a Confirmação dela, nunca o carrinho vazio.
  test('409 sem code com a referência da compra → a Confirmação dela, sem a mensagem nem o carrinho', async () => {
    initiate.mockResolvedValue({
      status: 200,
      body: refused(409, 'Este carrinho já foi comprado.', {
        details: { reference: 'ref-compra' },
      }),
    })
    await renderStep()
    await choosePix()
    await generate()
    await settle()
    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/checkout/confirmacao/ref-compra')
    expect(within(panel()).queryByText('Este carrinho já foi comprado.')).toBeNull()
    expect(within(panel()).queryByRole('link', { name: 'Voltar ao carrinho' })).toBeNull()
    expect(within(panel()).queryByRole('button', { name: 'Tentar de novo' })).toBeNull()
  })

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

  // B12: um erro inesperado antes do pedido (aqui, o anti-robô que lança) nunca deixa o botão
  // voltar mudo: a frase geral e "Tentar de novo", com o foco nela.
  test('erro inesperado ao montar o "Gerar código Pix" → a frase geral e "Tentar de novo"', async () => {
    turnstile.getToken.mockRejectedValueOnce(new Error('inesperado'))
    await renderStep()
    await choosePix()
    await generate()
    await settle()
    expect(focusedText()).toBe('Não foi possível iniciar o pagamento. Tente de novo.')
    expect(button('Tentar de novo')).toBeTruthy()
    expect(initiate).not.toHaveBeenCalled()
  })

  // Pergunta 3 do dono (B6): a recusa só leva o foco se ele estava no painel do Pix ou em lugar
  // nenhum; senão a mensagem é lida uma vez, e o foco fica onde a cliente está.
  describe('o foco da recusa (pergunta 3)', () => {
    const MESSAGE = 'Não foi possível calcular o frete agora. Tente de novo em instantes.'
    const pixRadio = () =>
      within(screen.getByRole('radiogroup', { name: 'Forma de pagamento' })).getByRole('radio', {
        name: 'Pix',
      })
    const notice = () => panel().querySelector('[data-slot="pix-notice"]')!

    test('com o foco fora do painel (o resumo, a escolha da forma): o foco fica, e a mensagem é lida', async () => {
      let answer!: (reply: { status: number; body: unknown }) => void
      initiate.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
      await renderStep()
      await choosePix()
      await generate()
      const outside = pixRadio()
      outside.focus()
      await act(async () =>
        answer({ status: 200, body: refused(503, MESSAGE, { code: 'frete_fora' }) }),
      )
      await settle()
      await act(async () => void (await vi.advanceTimersByTimeAsync(UNFOCUSED_SAY_MS)))
      expect(document.activeElement).toBe(outside)
      expect(panel().textContent).toContain(MESSAGE)
      expect(notice().textContent).toBe(MESSAGE)
    })

    test('com o foco no painel ou em lugar nenhum: o foco vai à mensagem, sem lê-la de novo', async () => {
      initiate.mockResolvedValueOnce({
        status: 200,
        body: refused(503, MESSAGE, { code: 'frete_fora' }),
      })
      await renderStep()
      await choosePix()
      await generate()
      await settle()
      expect(focusedText()).toBe(MESSAGE)
      expect(notice().textContent).toBe('')
    })

    test.each([
      ['no corpo da página', () => (document.activeElement as HTMLElement | null)?.blur()],
      [
        'no título da tela (o foco da chegada, fora do Tab)',
        () => screen.getByRole('heading', { level: 1, name: 'Pagamento' }).focus(),
      ],
    ])('com o foco %s: o foco vai à mensagem', async (_case, place) => {
      let answer!: (reply: { status: number; body: unknown }) => void
      initiate.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
      await renderStep()
      await choosePix()
      await generate()
      act(() => place())
      await act(async () =>
        answer({ status: 200, body: refused(503, MESSAGE, { code: 'frete_fora' }) }),
      )
      await settle()
      expect(focusedText()).toBe(MESSAGE)
      expect(notice().textContent).toBe('')
    })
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
        // A frase do Pix para Pix (previousAttempts.ts); a tela mostra a do servidor.
        'Não foi possível gerar um novo código agora. Tente de novo em instantes.',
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
    // A conexão cai depois da pergunta pelo Pix aberto (sem conexão nela, as formas nem aparecem).
    await renderStep()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))),
    )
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

// P-1112 (opção 1 do dono): o 503 da tentativa anterior não confirmada tem código próprio; a tela,
// sem botão de gerar, pergunta à rota do pagamento anterior.
describe('PixPanel — 503 `conferindo_anterior` (o pagamento anterior)', () => {
  const PREVIOUS =
    'Estamos conferindo seu pagamento anterior. Não pague de novo. Se precisar, fale com a gente pelos contatos no fim da página.'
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

  test('a conta saiu (401) → sai da memória e a Entrega pede o login; a pergunta para', async () => {
    auth.setUser.mockReset()
    router.push.mockClear()
    await refusedPrevious()
    anterior.mockReturnValue({ status: 401, body: null })
    await advance(5_000)
    expect(auth.setUser).toHaveBeenCalledExactlyOnceWith(null)
    expect(router.push).toHaveBeenCalledExactlyOnceWith('/checkout/entrega')
    const asked = anterior.mock.calls.length
    await advance(30_000)
    expect(anterior).toHaveBeenCalledTimes(asked)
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
