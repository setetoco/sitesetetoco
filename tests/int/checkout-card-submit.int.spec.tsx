import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { refusalKindOf, refusalMessage } from '@/lib/checkout/cardMessages'
import { CHECK_WINDOW_MS, PAYMENT_DEADLINE_MS } from '@/lib/checkout/deadline'
import { NOT_CHARGING } from '@/lib/checkout/notCharging'
import { UNFOCUSED_SAY_MS } from '@/components/Checkout/paymentRefusal'
import { pageBusy } from '@/providers/Auth/pageBusy'

import { axeViolations } from '../helpers/axe'
import {
  brickPlace,
  cardPanel,
  charged,
  choose,
  DELIVERY,
  focusedText,
  FORM,
  HOLDER_CPF,
  lastBrick,
  PAC,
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
import { api, device, guard, router, turnstile } from '../helpers/cardPanelFakes'
import { memoryStorage } from '../helpers/memoryStorage'
import { checkout, CONTACT, CPF, EMAIL, ROBOT } from '../helpers/paymentStep'

/**
 * O "Pagar" do Cartão: o que vai ao servidor, o envio como pagamento acompanhado (`paying` da
 * guarda), a resposta perdida com o "Conferir", a recusa e o que nunca fica guardado. O preparo
 * comum (o SDK falso do Mercado Pago, os falsos da tela e o `beforeEach`) está em
 * `tests/helpers/cardPanel.tsx`.
 */

vi.mock('@/components/Checkout/useCheckoutGuard', async () => ({
  useCheckoutGuard: (await import('../helpers/cardPanelFakes')).useFakeCheckoutGuard,
}))
const auth = vi.hoisted(() => ({ setUser: vi.fn() }))
vi.mock('@/providers/Auth', () => ({
  useAuth: () => ({ user: { id: 9, email: 'cliente@exemplo.com.br' }, setUser: auth.setUser }),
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

/** O texto da tela para um `status_detail` (pela categoria que o servidor manda). */
const cardRejectionMessage = (statusDetail: string) => refusalMessage(refusalKindOf(statusDetail))

setupCardPanel()

describe('CardPanel — envio', () => {
  test('o CPF não vai ao sessionStorage nem ao localStorage', async () => {
    const written: string[] = []
    for (const name of ['sessionStorage', 'localStorage']) {
      const storage = memoryStorage()
      const setItem = storage.setItem
      storage.setItem = (key, value) => {
        written.push(`${key}=${value}`)
        setItem(key, value)
      }
      if (name === 'sessionStorage')
        storage.setItem('checkout', sessionStorage.getItem('checkout')!)
      vi.stubGlobal(name, storage)
    }
    await renderStep()
    await choose('Cartão de crédito')
    expect(lastBrick().settings.initialization.payer?.identification?.number).toBe(CPF)
    expect(written.join(' ')).not.toContain(CPF)
  })

  const CPF_ONLY = 'Use o CPF do titular do cartão.'
  const SENDING = 'Seu pagamento com cartão está sendo enviado. Aguarde a resposta.'
  const BLOCKED =
    'Não conseguimos carregar a verificação de segurança. Confira a internet, desative o bloqueador de anúncios para este site e tente de novo.'

  test('onSubmit leva token, bandeira, parcelas e CPF do titular ao initiate, com a Entrega da tela (nunca o valor do Brick nem o emissor, que a API de Orders não usa)', async () => {
    api.initiate.mockResolvedValue(charged('approved', 'accredited'))
    await renderStep()
    await choose('Cartão de crédito')
    expect(await pay()).toBe('resolveu')
    expect(api.initiate).toHaveBeenCalledTimes(1)
    expect(sent()).toEqual({
      cartID: 42,
      secret: null,
      currency: 'BRL',
      payment: {
        method: 'card',
        token: 'token-do-cartao',
        paymentMethodID: 'master',
        installments: 3,
        holderCpf: HOLDER_CPF,
      },
      payer: { cpf: CPF },
      contact: CONTACT,
      delivery: DELIVERY,
      shipping: { service: 'pac', seenCents: 2490, seenMaxDays: 7, seenChegaAte: '2026-11-26' },
      seenProductsCents: 6000,
      turnstileToken: 'token-1',
      // o código do clique (G10a-2): um UUID novo por "Pagar"
      click: expect.stringMatching(/^[0-9a-f-]{36}$/),
    })
  })

  test('a identificação do aparelho (script de segurança) vai no deviceId, lida na hora de pagar', async () => {
    api.initiate.mockResolvedValue(charged('approved', 'accredited'))
    await renderStep()
    await choose('Cartão de crédito')
    device.id = 'armor.aparelho-cartao'
    expect(await pay()).toBe('resolveu')
    expect(api.initiate).toHaveBeenCalledTimes(1)
    expect(sent().deviceId).toBe('armor.aparelho-cartao')
  })

  test('sem a identificação do aparelho (o script falhou ou travou): o pagamento segue, sem deviceId', async () => {
    api.initiate.mockResolvedValue(charged('approved', 'accredited'))
    await renderStep()
    await choose('Cartão de crédito')
    expect(await pay()).toBe('resolveu')
    expect(api.initiate).toHaveBeenCalledTimes(1)
    expect(sent().deviceId).toBeUndefined()
    expect(router.replace).toHaveBeenCalledTimes(1)
  })

  test('o CPF do titular vai só com os números', async () => {
    api.initiate.mockResolvedValue(charged('approved'))
    await renderStep()
    await choose('Cartão de crédito')
    await pay({
      ...FORM,
      payer: { identification: { type: 'CPF', number: '111.444.777-35' } },
    })
    expect(sent().payment).toEqual({
      method: 'card',
      token: 'token-do-cartao',
      paymentMethodID: 'master',
      installments: 3,
      holderCpf: HOLDER_CPF,
    })
  })

  // B1 do item 5 da revisão da etapa 11: com a internet lenta, o formulário voltava pronto até a
  // Confirmação abrir, e parecia que nada tinha acontecido. Aprovado: o texto 1 do dono, com o
  // foco; em análise ou pendente, nenhuma mensagem (a Confirmação diz). Nunca o formulário.
  const APPROVED = 'Pagamento aprovado. Abrindo o seu pedido…'
  test.each([
    ['approved', APPROVED],
    ['in_process', null],
    ['pending', null],
  ])(
    '%s → a Confirmação da tentativa, e o Brick fica sabendo que deu certo; o formulário sai',
    async (status, text) => {
      api.initiate.mockResolvedValue({ ...charged(status), reference: 'ref 1/a' })
      await renderStep()
      await choose('Cartão de crédito')
      // o "Pagar" do Brick com o foco, como no clique de verdade
      const submit = document.createElement('button')
      lastBrick().container!.append(submit)
      act(() => submit.focus())
      expect(await pay()).toBe('resolveu')
      expect(router.replace).toHaveBeenCalledExactlyOnceWith('/checkout/confirmacao/ref%201%2Fa')
      await settle()
      expect(cardPanel()!.querySelector('p[tabindex="-1"]')?.textContent ?? null).toBe(text)
      expect(brickPlace()).toBeNull()
      expect(within(cardPanel()!).queryAllByRole('button')).toEqual([])
      // o foco não fica no formulário que saiu: a mensagem, ou o painel
      expect(document.activeElement).toBe(
        text ? cardPanel()!.querySelector('p[tabindex="-1"]') : cardPanel(),
      )
      // dito uma vez só: pelo foco, nunca também pelo aviso
      expect(cardPanel()!.querySelector('[data-slot="card-notice"]')!.textContent).toBe('')
      expect(await axeViolations(cardPanel()!)).toEqual([])
    },
  )

  // `authorized` e `in_mediation` podem ter o valor reservado; o inventado é um status que
  // o Mercado Pago ainda não tem. Para o servidor, os 3 contam como cobrança.
  test.each(['authorized', 'in_mediation', 'status_que_nao_existe'])(
    '%s (o servidor não o tem como recusa) → a Confirmação, nunca a mensagem de recusa',
    async (status) => {
      api.initiate.mockResolvedValue(charged(status))
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('resolveu')
      expect(router.replace).toHaveBeenCalledExactlyOnceWith('/checkout/confirmacao/ref-1')
      expect(cardPanel()!.querySelector('p[tabindex="-1"]')).toBeNull()
    },
  )

  // Cobrado, a tela nunca diz "tente de novo": o cliente pagaria outra vez.
  test('cobrado e o roteador falha ao abrir a Confirmação → a Confirmação numa carga nova, sem mensagem de erro', async () => {
    api.initiate.mockResolvedValueOnce(charged('approved'))
    router.replace.mockImplementationOnce(() => {
      throw new Error('roteador')
    })
    const replace = vi.fn()
    vi.stubGlobal('location', { ...window.location, replace })
    await renderStep()
    await choose('Cartão de crédito')
    expect(await pay()).toBe('resolveu')
    expect(replace).toHaveBeenCalledExactlyOnceWith('/checkout/confirmacao/ref-1')
    // só o aviso de que foi aprovado, nunca uma mensagem de erro
    expect(cardPanel()!.querySelector('p[tabindex="-1"]')?.textContent).toBe(
      'Pagamento aprovado. Abrindo o seu pedido…',
    )
    expect(guard.paying.at(-1)).toBe(true)
  })

  test('os status que não cobram são uma lista só, a do servidor e da tela', () => {
    expect([...NOT_CHARGING].sort()).toEqual(['cancelled', 'charged_back', 'refunded', 'rejected'])
  })

  test.each([...NOT_CHARGING])(
    '%s (não cobra) → a mensagem de recusa, sem ir à Confirmação',
    async (status) => {
      api.initiate.mockResolvedValueOnce(charged(status))
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      expect(focusedText()).toBe(cardRejectionMessage(''))
      expect(router.replace).not.toHaveBeenCalled()
    },
  )

  test.each([
    ['CNPJ', { type: 'CNPJ', number: '11222333000181' }],
    ['sem documento', undefined],
  ])(
    '%s → "Use o CPF do titular do cartão." com o foco, sem chamar o servidor',
    async (_, identification) => {
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay({ ...FORM, payer: { email: EMAIL, identification } })).toBe('rejeitou')
      expect(focusedText()).toBe(CPF_ONLY)
      expect(turnstile.getToken).not.toHaveBeenCalled()
      expect(api.initiate).not.toHaveBeenCalled()
      expect(lastBrick().unmount).not.toHaveBeenCalled()
    },
  )

  // Sem o CPF da compradora em memória (o Pix reaberto depois do F5, P-2495), o documento do
  // titular se corrige no mesmo Brick: ele não troca pelo "Tentar de novo" que leva à Entrega.
  test('CNPJ sem o CPF da compradora em memória → "Use o CPF do titular do cartão." e o mesmo Brick', async () => {
    render(tree())
    await settle()
    await choose('Cartão de crédito')
    const payer = { email: EMAIL, identification: { type: 'CNPJ', number: '11222333000181' } }
    expect(await pay({ ...FORM, payer })).toBe('rejeitou')
    expect(focusedText()).toBe(CPF_ONLY)
    expect(lastBrick().unmount).not.toHaveBeenCalled()
    expect(within(cardPanel()!).queryByRole('button', { name: 'Tentar de novo' })).toBeNull()
    expect(router.push).not.toHaveBeenCalled()
  })

  test.each([
    ['failed', ROBOT],
    ['blocked', BLOCKED],
  ] as const)(
    'Turnstile sem token (%s) → a mensagem do Pix, nada enviado',
    async (reason, text) => {
      turnstile.getToken.mockResolvedValueOnce({ token: null, reason })
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      expect(focusedText()).toBe(text)
      expect(api.initiate).not.toHaveBeenCalled()
    },
  )

  test('sem o CPF da compradora em memória: volta à Entrega, sem pedir token nem cobrar', async () => {
    render(tree())
    await settle()
    await choose('Cartão de crédito')
    // nada foi pago: o Brick não pode ouvir "deu certo"
    expect(await pay()).toBe('rejeitou')
    expect(router.push).toHaveBeenCalledExactlyOnceWith('/checkout/entrega')
    // G11b: a Entrega abre com o foco no CPF.
    expect(checkout.takeFocusRequest()).toBe('cpf')
    expect(turnstile.getToken).not.toHaveBeenCalled()
    expect(api.initiate).not.toHaveBeenCalled()
    expect(cardPanel()!.querySelector('p[tabindex="-1"]')).toBeNull()
    expect(guard.paying.at(-1)).toBe(false)
  })

  test('envio duplo → uma chamada só; as duas Promises acabam com ela', async () => {
    let answer!: () => void
    api.initiate.mockImplementationOnce(
      () => new Promise((resolve) => (answer = () => resolve(charged('approved')))),
    )
    await renderStep()
    await choose('Cartão de crédito')
    const { onSubmit } = lastBrick().settings.callbacks
    const results: string[] = []
    const track = (promise: Promise<void>) =>
      promise.then(
        () => results.push('resolveu'),
        () => results.push('rejeitou'),
      )
    let both!: Promise<unknown>
    act(() => {
      both = Promise.all([track(onSubmit(FORM as never)), track(onSubmit(FORM as never))])
    })
    await settle()
    expect(turnstile.getToken).toHaveBeenCalledTimes(1)
    expect(api.initiate).toHaveBeenCalledTimes(1)
    // G11b: nenhuma das duas acaba antes da resposta do servidor (a 2ª espera a 1ª).
    expect(results).toEqual([])
    await act(async () => {
      answer()
      await both
    })
    expect(results).toEqual(['resolveu', 'resolveu'])
    expect(router.replace).toHaveBeenCalledTimes(1)
  })

  // O carrinho que chega comprado no meio do envio não pode tirar o cliente do Pagamento
  // (o vigia da loja, `PurchasedCartWatch`): ele perderia a Confirmação com o nº do pedido.
  describe('o envio do cartão conta como pagamento acompanhado (`paying` da guarda)', () => {
    /** Um envio em voo: `answer` responde o `initiate`. */
    async function sending() {
      let answer!: (outcome: unknown) => void
      api.initiate.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
      await renderStep()
      await choose('Cartão de crédito')
      expect(guard.paying.at(-1)).toBe(false)
      let done!: Promise<unknown>
      act(() => {
        done = lastBrick()
          .settings.callbacks.onSubmit(FORM as never)
          .catch(() => undefined)
      })
      await settle()
      return async (outcome: unknown) => {
        await act(async () => {
          answer(outcome)
          await done
        })
        await settle()
      }
    }

    test('em voo → `paying`; aprovado → segue `paying` até a tela sair para a Confirmação', async () => {
      const answer = await sending()
      expect(guard.paying.at(-1)).toBe(true)
      await answer(charged('approved'))
      expect(router.replace).toHaveBeenCalledTimes(1)
      expect(guard.paying.at(-1)).toBe(true)
    })

    test.each([
      ['recusado pelo banco', () => charged('rejected', 'cc_rejected_other_reason')],
      ['recusado pelo servidor', () => refused(400, 'Dados de pagamento inválidos.')],
    ])('%s → o Brick volta e `paying` acaba', async (_case, outcome) => {
      const answer = await sending()
      expect(guard.paying.at(-1)).toBe(true)
      await answer(outcome())
      expect(guard.paying.at(-1)).toBe(false)
    })

    // Trocar de forma e voltar monta um painel novo: o envio em voo é guardado por quem
    // monta a tela, e o painel novo não cobra de novo.
    test('trocar de forma no meio do envio e voltar: só o aviso do envio, sem Brick para outro cartão; recusado, a mensagem com o foco e o Brick', async () => {
      const answer = await sending()
      await choose('Pix')
      expect(guard.paying.at(-1)).toBe(true)
      await choose('Cartão de crédito')
      // o resultado que vem é do cartão já enviado: nada a digitar nem a pagar agora
      expect(within(cardPanel()!).getByText(SENDING)).toBeTruthy()
      expect(brickPlace()).toBeNull()
      expect(within(cardPanel()!).queryByRole('button')).toBeNull()
      expect(sdk.bricks).toHaveLength(1)
      expect(guard.paying.at(-1)).toBe(true)

      await answer(charged('rejected', 'cc_rejected_other_reason'))
      expect(api.initiate).toHaveBeenCalledTimes(1)
      expect(guard.paying.at(-1)).toBe(false)
      expect(within(cardPanel()!).queryByText(SENDING)).toBeNull()
      expect(focusedText()).toBe(cardRejectionMessage('cc_rejected_other_reason'))
      expect(brickPlace()).not.toBeNull()
    })

    // A volta pelas setas deixa o foco na escolha da forma: ele fica, e o aprovado é dito pelo
    // aviso do painel (a mensagem não é região viva).
    test('cobrado com o painel de volta: o aviso de aprovado fica até a tela sair, dito pelo aviso sem mover o foco, sem montar outro Brick', async () => {
      const answer = await sending()
      await choose('Pix')
      await choose('Cartão de crédito')
      const radioFocused = radio('Cartão de crédito')
      act(() => radioFocused.focus())
      await answer(charged('approved'))
      expect(router.replace).toHaveBeenCalledExactlyOnceWith('/checkout/confirmacao/ref-1')
      expect(cardPanel()!.querySelector('p[tabindex="-1"]')?.textContent).toBe(
        'Pagamento aprovado. Abrindo o seu pedido…',
      )
      expect(document.activeElement).toBe(radioFocused)
      // a região viva recebe a frase depois do desenho em que ela aparece (`UNFOCUSED_SAY_MS`)
      await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 150))))
      expect(cardPanel()!.querySelector('[data-slot="card-notice"]')!.textContent).toBe(
        'Pagamento aprovado. Abrindo o seu pedido…',
      )
      expect(within(cardPanel()!).queryByText(SENDING)).toBeNull()
      expect(brickPlace()).toBeNull()
      expect(sdk.bricks).toHaveLength(1)
    })

    test('o painel que enviou segue com o Brick dele durante o envio (o aviso é só do painel que voltou)', async () => {
      const answer = await sending()
      expect(within(cardPanel()!).queryByText(SENDING)).toBeNull()
      expect(brickPlace()).not.toBeNull()
      await answer(charged('approved'))
    })

    // Um pagamento por vez na tela (decisão do dono, 03/12/2026): com o cartão em envio, o
    // Pix não gera outro código nem mostra um que já esteja na tela.
    const pixPanel = () => document.querySelector<HTMLElement>('[data-slot="pix-panel"]')!
    const generatePix = () =>
      act(() => fireEvent.click(screen.getByRole('button', { name: 'Gerar código Pix' })))

    test('cartão em envio, o Pix marcado: o aviso do envio no lugar do "Gerar código Pix"; recusado o cartão, o botão volta', async () => {
      const answer = await sending()
      await choose('Pix')
      expect(within(pixPanel()).getByText(SENDING)).toBeTruthy()
      expect(within(pixPanel()).queryByRole('button', { name: 'Gerar código Pix' })).toBeNull()

      await answer(charged('rejected', 'cc_rejected_other_reason'))
      expect(within(pixPanel()).queryByText(SENDING)).toBeNull()
      expect(within(pixPanel()).getByRole('button', { name: 'Gerar código Pix' })).toBeTruthy()
    })

    // B5 do item 5 da revisão da etapa 11: o Pix gerado cancela o desafio no servidor; o desafio
    // que chegou com o Pix à vista (ainda não visto) sobrevivia, e a volta ao Cartão mostrava a
    // página do banco pedindo uma confirmação que já não vale.
    test('o desafio chega com o Pix à vista e o Pix é gerado: a volta ao Cartão não mostra a página do banco', async () => {
      const answer = await sending()
      await choose('Pix')
      await answer({
        ...charged('pending'),
        challengeUrl: 'https://www.mercadopago.com.br/3ds/desafio?id=abc',
      })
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
      await generatePix()
      await settle()
      expect(sent(1).payment.method).toBe('pix')
      await choose('Cartão de crédito')
      expect(cardPanel()!.querySelector('iframe')).toBeNull()
      expect(cardPanel()!.textContent).not.toContain('Seu banco pediu uma confirmação')
      expect(brickPlace()).not.toBeNull()
    })

    test('cartão em envio com um código Pix já gerado: o Pix mostra o aviso, sem o QR', async () => {
      api.initiate.mockResolvedValueOnce({
        ok: true,
        reference: 'ref-pix',
        status: 'pending',
        pix: {
          qrCode: 'codigo-pix',
          qrCodeBase64: 'iVBORw0KGgo=',
          expiresAt: '2099-01-01T00:00:00.000Z',
          // o valor que este Pix cobra: R$ 60,00 − 5% + R$ 24,90 (o total da tela)
          totalCents: 8190,
        },
      })
      let answer!: (outcome: unknown) => void
      api.initiate.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
      await renderStep()
      await choose('Pix')
      await generatePix()
      await settle()
      expect(within(pixPanel()).getByRole('img', { name: /QR Code do Pix/ })).toBeTruthy()

      await choose('Cartão de crédito')
      let done!: Promise<unknown>
      act(() => {
        done = lastBrick()
          .settings.callbacks.onSubmit(FORM as never)
          .catch(() => undefined)
      })
      await settle()
      await choose('Pix')
      expect(within(pixPanel()).getByText(SENDING)).toBeTruthy()
      expect(within(pixPanel()).queryByRole('img', { name: /QR Code do Pix/ })).toBeNull()
      expect(within(pixPanel()).queryByRole('textbox')).toBeNull()

      await act(async () => {
        answer(charged('rejected', 'cc_rejected_other_reason'))
        await done
      })
      await settle()
    })

    test('Pix sendo gerado, o Cartão marcado e "Pagar": o cartão espera o Pix responder antes de ir ao servidor', async () => {
      let answerPix!: (outcome: unknown) => void
      api.initiate.mockImplementationOnce(() => new Promise((resolve) => (answerPix = resolve)))
      api.initiate.mockResolvedValueOnce(charged('approved'))
      await renderStep()
      await choose('Pix')
      await generatePix()
      await settle()
      expect(api.initiate).toHaveBeenCalledTimes(1)

      await choose('Cartão de crédito')
      let result: string | undefined
      let done!: Promise<void>
      act(() => {
        done = lastBrick()
          .settings.callbacks.onSubmit(FORM as never)
          .then(
            () => void (result = 'resolveu'),
            () => void (result = 'rejeitou'),
          )
      })
      await settle()
      expect(api.initiate).toHaveBeenCalledTimes(1)
      expect(result).toBeUndefined()
      // O token do cartão é pedido antes da espera, com o painel na tela: o "Pagar" segue
      // mesmo se o cliente voltar ao Pix enquanto espera (o painel sai, o envio fica).
      expect(turnstile.getToken).toHaveBeenCalledTimes(2)
      await choose('Pix')

      await act(async () => {
        answerPix(refused(403, ROBOT, { code: 'turnstile' }))
        await done
      })
      await settle()
      expect(api.initiate).toHaveBeenCalledTimes(2)
      expect(sent(1).payment.method).toBe('card')
      expect(result).toBe('resolveu')
    })

    // B3 do item 5 da revisão da etapa 11: o "sendo enviado" do cartão só depois que o pedido sai.
    // Esperando a vez (o Pix em envio), o painel do Pix diz o envio dele, nunca o do cartão.
    test('o Cartão espera o Pix em envio: o painel do Pix não diz "cartão sendo enviado"; enviado o cartão, diz', async () => {
      let answerPix!: (outcome: unknown) => void
      let answerCard!: (outcome: unknown) => void
      api.initiate.mockImplementationOnce(() => new Promise((resolve) => (answerPix = resolve)))
      api.initiate.mockImplementationOnce(() => new Promise((resolve) => (answerCard = resolve)))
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
      await choose('Pix')
      expect(api.initiate).toHaveBeenCalledTimes(1)
      expect(within(pixPanel()).queryByText(SENDING)).toBeNull()
      // o botão do Pix segue ocupado com o envio dele
      expect(pixPanel().querySelector('button[aria-busy="true"]')).not.toBeNull()

      await act(async () => answerPix(refused(403, ROBOT, { code: 'turnstile' })))
      await settle()
      expect(api.initiate).toHaveBeenCalledTimes(2)
      expect(within(pixPanel()).getByText(SENDING)).toBeTruthy()
      await act(async () => {
        answerCard(charged('rejected', 'cc_rejected_other_reason'))
        await done
      })
    })

    // Decisão do dono (07/12/2026): o frete recotado e ainda não confirmado fica marcado no
    // estado do checkout (`shipping.confirmMessage`); com a marca, nem o "Pagar" nem o "Gerar
    // código Pix" vão ao servidor: a mensagem e "Confirmar". Nunca cobra sem "Confirmar".
    const FRETE_MUDOU = 'O frete mudou para R$ 31,90. Confira o novo total e confirme.'
    const freteMudou = (details: Record<string, unknown> = { cents: 3190 }) =>
      refused(409, FRETE_MUDOU, { code: 'frete_mudou', details })
    const confirmCard = async () => {
      act(() => fireEvent.click(within(cardPanel()!).getByRole('button', { name: 'Confirmar' })))
      await settle()
    }

    test('Pix muda o frete enquanto o Cartão espera a vez: o cartão não vai ao servidor, mostra a mensagem e "Confirmar"; confirmado, vai com o frete novo', async () => {
      let answerPix!: (outcome: unknown) => void
      api.initiate.mockImplementationOnce(() => new Promise((resolve) => (answerPix = resolve)))
      api.initiate.mockResolvedValueOnce(charged('approved'))
      await renderStep()
      await choose('Pix')
      await generatePix()
      await settle()

      await choose('Cartão de crédito')
      let result: string | undefined
      let done!: Promise<void>
      act(() => {
        done = lastBrick()
          .settings.callbacks.onSubmit(FORM as never)
          .then(
            () => void (result = 'resolveu'),
            () => void (result = 'rejeitou'),
          )
      })
      await settle()
      await act(async () => {
        // A recotação A do Pix (a do cartão, se fosse ao servidor, poderia ser outra: outro
        // preço, ou o "chega até" depois da meia-noite).
        answerPix(freteMudou({ cents: 3190, prazoMin: 8, prazoMax: 11, chegaAte: '2026-12-16' }))
        await done
      })
      await settle()
      expect(api.initiate).toHaveBeenCalledTimes(1)
      expect(result).toBe('rejeitou')
      expect(within(cardPanel()!).getByText(FRETE_MUDOU)).toBeTruthy()

      await confirmCard()
      expect(await pay()).toBe('resolveu')
      expect(api.initiate).toHaveBeenCalledTimes(2)
      // o "Confirmar" aceitou a recotação: o próximo "Pagar" leva o valor, os dias e a data dela
      expect(sent(1).shipping).toEqual({
        service: 'pac',
        seenCents: 3190,
        seenMaxDays: 11,
        seenChegaAte: '2026-12-16',
      })
    })

    // /code-review (07/12/2026): o Pix que o cartão esperou gravou o prazo dele; o frete segue o do
    // clique (mesmo serviço e valor), e a recusa do cartão pede "Confirmar", nunca some calada.
    test('o Cartão esperou o Pix, que gravou o prazo dele; o frete_mudou do cartão pede "Confirmar", nunca acaba calado', async () => {
      let answerPix!: (outcome: unknown) => void
      api.initiate.mockImplementationOnce(() => new Promise((resolve) => (answerPix = resolve)))
      api.initiate.mockResolvedValueOnce(freteMudou())
      await renderStep()
      await choose('Pix')
      await generatePix()
      await settle()

      await choose('Cartão de crédito')
      let result: string | undefined
      let done!: Promise<void>
      act(() => {
        done = lastBrick()
          .settings.callbacks.onSubmit(FORM as never)
          .then(
            () => void (result = 'resolveu'),
            () => void (result = 'rejeitou'),
          )
      })
      await settle()
      await act(async () => {
        answerPix({
          ok: true,
          reference: 'ref-pix',
          status: 'pending',
          pix: {
            qrCode: 'codigo-pix',
            qrCodeBase64: 'iVBORw0KGgo=',
            expiresAt: '2099-01-01T00:00:00.000Z',
            totalCents: 8190,
          },
          days: { minDays: 3, maxDays: 5, chegaAte: '2026-12-08' },
        })
        await done
      })
      await settle()

      expect(api.initiate).toHaveBeenCalledTimes(2)
      expect(result).toBe('rejeitou')
      expect(within(cardPanel()!).getByText(FRETE_MUDOU)).toBeTruthy()
      expect(within(cardPanel()!).getByRole('button', { name: 'Confirmar' })).toBeTruthy()
    })

    test('o Pix pediu "Confirmar" e a cliente trocou para o Cartão: o "Pagar" mostra a mesma mensagem e "Confirmar", sem ir ao servidor', async () => {
      api.initiate.mockResolvedValueOnce(freteMudou())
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
      expect(within(cardPanel()!).getByText(FRETE_MUDOU)).toBeTruthy()

      await confirmCard()
      expect(await pay()).toBe('resolveu')
      expect(sent(1).shipping).toMatchObject({ seenCents: 3190 })
      // confirmado: a marca sai do estado
      expect(checkout.shipping?.confirmMessage).toBeUndefined()
    })

    // Revisão (07/12/2026): o QR que não bate mais tem o cancelamento pedido mesmo com o painel
    // do Pix fechado (a cliente pode fechar a aba sem voltar ao Pix).
    test('QR na tela, o Cartão recebe o frete novo: o cancelamento do Pix antigo é pedido na hora, sem a cliente voltar ao Pix', async () => {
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
      api.initiate.mockResolvedValueOnce(freteMudou())
      await renderStep()
      await choose('Pix')
      await generatePix()
      await settle()
      api.openPix.mockClear()

      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      expect(api.openPix).toHaveBeenCalledTimes(1)
      expect(api.openPix.mock.calls[0]![0]).toMatchObject({
        shipping: { service: 'pac', seenCents: 3190 },
      })
    })

    test('F5 com o frete novo não confirmado: a marca sobrevive, e nem o Cartão nem o Pix vão ao servidor antes do "Confirmar"', async () => {
      api.initiate.mockResolvedValueOnce(freteMudou())
      await renderStep()
      await choose('Pix')
      await generatePix()
      await settle()
      cleanup()

      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      expect(within(cardPanel()!).getByText(FRETE_MUDOU)).toBeTruthy()
      await choose('Pix')
      await generatePix()
      await settle()
      expect(screen.getByText(FRETE_MUDOU)).toBeTruthy()
      expect(api.initiate).toHaveBeenCalledTimes(1)
    })

    test('o "Confirmar" de uma mensagem velha não tira a marca nova: o "Pagar" seguinte mostra a mensagem de agora, sem ir ao servidor', async () => {
      const newer = 'O frete mudou para R$ 35,00. Confira o novo total e confirme.'
      api.initiate.mockResolvedValueOnce(freteMudou())
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      expect(within(cardPanel()!).getByText(FRETE_MUDOU)).toBeTruthy()
      // Outra recotação (a do Pix, por exemplo) gravou uma marca nova enquanto a velha estava na tela.
      act(() =>
        checkout.save({
          shipping: { ...checkout.shipping!, seenCents: 3500, confirmMessage: newer },
        }),
      )

      await confirmCard()
      expect(checkout.shipping?.confirmMessage).toBe(newer)
      expect(await pay()).toBe('rejeitou')
      expect(api.initiate).toHaveBeenCalledTimes(1)
      expect(within(cardPanel()!).getByText(newer)).toBeTruthy()
    })

    test('depois do F5, a Entrega que grava o mesmo frete (mesmo serviço, valor e prazo) mantém a marca; outro frete nasce sem ela', async () => {
      api.initiate.mockResolvedValueOnce(freteMudou())
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      const { confirmMessage: _mark, ...same } = checkout.shipping!
      act(() => checkout.save({ shipping: { ...same } }))
      expect(checkout.shipping?.confirmMessage).toBe(FRETE_MUDOU)
      act(() => checkout.save({ shipping: { ...same, service: 'sedex', seenCents: 3990 } }))
      expect(checkout.shipping?.confirmMessage).toBeUndefined()
    })

    test('frete_mudou atrasado cuja recotação a cliente já escolheu (sem marca) na Entrega: nada a confirmar, silêncio', async () => {
      let answer!: (outcome: unknown) => void
      api.initiate.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
      await renderStep()
      await choose('Cartão de crédito')
      let result: string | undefined
      let done!: Promise<void>
      act(() => {
        done = lastBrick()
          .settings.callbacks.onSubmit(FORM as never)
          .then(
            () => void (result = 'resolveu'),
            () => void (result = 'rejeitou'),
          )
      })
      await settle()
      // Enquanto o pedido ia, a Entrega gravou exatamente a recotação (sem marca: ela a viu lá).
      const chosen = { ...PAC, service: 'pac' as const, seenCents: 3190 }
      act(() => checkout.save({ shipping: chosen }))
      await act(async () => {
        answer(freteMudou())
        await done
      })
      await settle()
      expect(result).toBe('rejeitou')
      expect(within(cardPanel()!).queryByText(FRETE_MUDOU)).toBeNull()
      expect(within(cardPanel()!).queryByRole('button', { name: 'Confirmar' })).toBeNull()
      expect(checkout.shipping?.confirmMessage).toBeUndefined()
    })

    // Falha fechada: sem a marca legível, o frete recotado nunca vai ao servidor como visto;
    // a cliente escolhe o frete de novo na Entrega (vendo o preço), com o resto preenchido.
    test('a marca gravada fora do formato derruba o frete gravado (escolher de novo na Entrega), nunca o resto', async () => {
      sessionStorage.setItem(
        'checkout',
        JSON.stringify({
          ...JSON.parse(sessionStorage.getItem('checkout')!),
          shipping: { ...PAC, seenCents: 3190, confirmMessage: 'x'.repeat(301) },
        }),
      )
      await renderStep()
      expect(checkout.delivery).not.toBeNull()
      expect(checkout.contact).not.toBeNull()
      expect(checkout.email).not.toBeNull()
      expect(checkout.shipping).toBeNull()
    })

    test('a marca no navegador guarda só a mensagem do frete (valor e data), nada da cliente', async () => {
      api.initiate.mockResolvedValueOnce(freteMudou())
      await renderStep()
      await choose('Pix')
      await generatePix()
      await settle()

      const stored = JSON.parse(sessionStorage.getItem('checkout')!) as {
        shipping: { confirmMessage?: string }
      }
      expect(stored.shipping.confirmMessage).toBe(FRETE_MUDOU)
      for (const personal of [
        checkout.email!,
        checkout.contact!.name,
        checkout.contact!.phone,
        checkout.delivery!.postalCode,
        CPF,
      ]) {
        expect(stored.shipping.confirmMessage).not.toContain(personal)
      }
      expect(sessionStorage.getItem('checkout')).not.toContain(CPF)
    })

    // A recusa do Pix que chega com o cartão em envio (o anti-robô dele ainda sem resposta)
    // fica para depois dele: o foco não pula para o aviso do envio. O cartão que para antes
    // do servidor deixa a recusa do Pix à vista, e ela leva o foco aí.
    // Pergunta 3 do dono: o foco só vai à recusa se estava no painel do Pix ou em lugar nenhum;
    // na escolha da forma, ele fica, e a mensagem é lida uma vez.
    test('Pix recusado com o cartão em envio e o Pix na tela: a recusa só aparece depois do cartão, lida sem tirar o foco da escolha', async () => {
      const UNAVAILABLE =
        'Pagamento indisponível no momento. Nada foi cobrado. Tente de novo em alguns minutos.'
      let answerPix!: (outcome: unknown) => void
      api.initiate.mockImplementationOnce(() => new Promise((resolve) => (answerPix = resolve)))
      await renderStep()
      await choose('Pix')
      await generatePix()
      await settle()

      let cardToken!: (result: { token: null; reason: 'failed' }) => void
      turnstile.getToken.mockImplementationOnce(
        () => new Promise((resolve) => (cardToken = resolve)),
      )
      await choose('Cartão de crédito')
      let done!: Promise<unknown>
      act(() => {
        done = lastBrick()
          .settings.callbacks.onSubmit(FORM as never)
          .catch(() => undefined)
      })
      await settle()
      await choose('Pix')
      // a cliente está na escolha da forma (o clique leva o foco ao rádio)
      act(() => radio('Pix').focus())

      const before = document.activeElement
      await act(async () => answerPix(refused(503, UNAVAILABLE)))
      await settle()
      // o cartão ainda no anti-robô, nada enviado (B3): nada de "sendo enviado"; a recusa do Pix
      // à vista, sem gerar outro até o cartão acabar, e sem tirar o foco da cliente
      expect(within(pixPanel()).queryByText(SENDING)).toBeNull()
      expect(within(pixPanel()).getByText(UNAVAILABLE)).toBeTruthy()
      expect(
        within(pixPanel())
          .getByRole('button', { name: 'Tentar de novo' })
          .getAttribute('aria-disabled'),
      ).toBe('true')
      expect(document.activeElement).toBe(before)

      await act(async () => {
        cardToken({ token: null, reason: 'failed' })
        await done
      })
      await settle()
      await act(async () => new Promise((resolve) => setTimeout(resolve, UNFOCUSED_SAY_MS)))
      expect(api.initiate).toHaveBeenCalledTimes(1)
      expect(document.activeElement).toBe(before)
      expect(within(pixPanel()).getAllByText(UNAVAILABLE)).toHaveLength(2)
      expect(pixPanel().querySelector('[data-slot="pix-notice"]')!.textContent).toBe(UNAVAILABLE)
    })

    // G10a-2 (decisões do dono de 03, 06 e 07/12/2026): sem a resposta do "Pagar" não se
    // sabe se cobrou. Nunca "tente de novo" no cartão: a mensagem e "Conferir", que pergunta
    // pela tentativa daquele clique (`fetchCheckoutAttempt`).
    describe('resposta perdida e "Conferir" (relógio falso)', () => {
      const LOST = 'Não conseguimos confirmar se o pagamento passou. Não pague de novo.'
      const NOT_FOUND = 'Não encontramos pagamento nesta compra. Você pode tentar de novo.'
      const STILL = 'Ainda processando. Não feche esta página.'
      const CONFIRMING = 'Seu pagamento está sendo confirmado. Não pague de novo.'
      const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
      const lostOutcome = {
        ok: false,
        status: 0,
        message: 'Sem conexão. Confira a internet e tente de novo.',
        lost: true,
      }
      const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
      const chooseNow = async (name: string) => {
        act(() => fireEvent.click(radio(name)))
        await advance(0)
      }
      const conferir = () => screen.getByRole('button', { name: 'Conferir' })
      const clickConferir = async () => {
        act(() => fireEvent.click(conferir()))
        await advance(0)
      }
      afterEach(() => {
        vi.useRealTimers()
      })

      /** O "Pagar" sem resposta: a tela na mensagem da resposta perdida; relógio falso daqui em diante. */
      async function lost() {
        api.initiate.mockResolvedValueOnce(lostOutcome)
        const view = await renderStep()
        await choose('Cartão de crédito')
        expect(await pay()).toBe('rejeitou')
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
        return view
      }

      // Revisão do G10a-2: o painel que volta à tela depois da resposta perdida.
      test('resposta perdida, ida ao Pix e volta ao Cartão: a mesma mensagem e "Conferir" (nunca o aviso do envio)', async () => {
        await lost()
        await chooseNow('Pix')
        await chooseNow('Cartão de crédito')
        expect(cardPanel()!.textContent).toContain(LOST)
        expect(cardPanel()!.textContent).not.toContain(SENDING)
        expect(conferir()).toBeTruthy()
        expect(brickPlace()).toBeNull()
      })

      test('"Conferir" para de perguntar quando a tela de Pagamento sai', async () => {
        const view = await lost()
        await clickConferir()
        await advance(4_000)
        const asked = api.attempt.mock.calls.length
        view.unmount()
        await advance(20_000)
        expect(api.attempt.mock.calls.length).toBe(asked)
      })

      test('sem resposta: a mensagem com o foco e "Conferir", sem o Brick e sem "Tentar de novo"; o Pix mostra a mesma mensagem, sem gerar', async () => {
        await lost()
        expect(focusedText()).toBe(LOST)
        expect(conferir()).toBeTruthy()
        expect(brickPlace()).toBeNull()
        expect(screen.queryByRole('button', { name: 'Tentar de novo' })).toBeNull()
        expect(guard.paying.at(-1)).toBe(true)
        await chooseNow('Pix')
        expect(within(pixPanel()).getByText(LOST)).toBeTruthy()
        expect(within(pixPanel()).queryByRole('button', { name: 'Gerar código Pix' })).toBeNull()
      })

      test('cada "Pagar" leva um código de clique novo (UUID), e o "Conferir" pergunta pelo do último', async () => {
        await lost()
        const click = sent().click as string
        expect(click).toMatch(UUID)
        await clickConferir()
        expect(api.attempt).toHaveBeenCalledWith({ cartID: 42, click })
      })

      test('"Conferir" acha a tentativa do clique → a tela a acompanha ("sendo confirmado"); paga → a Confirmação', async () => {
        await lost()
        api.attempt.mockResolvedValueOnce({ estado: 'encontrada', reference: 'ref-perdida' })
        api.status.mockResolvedValue({ ok: true, status: { estado: 'aguardando' } })
        await clickConferir()
        await advance(0)
        expect(api.status.mock.calls.map(([reference]) => reference)).toContain('ref-perdida')
        expect(cardPanel()!.textContent).toContain(CONFIRMING)
        expect(cardPanel()!.textContent).not.toContain(NOT_FOUND)
        expect(brickPlace()).toBeNull()
        api.status.mockResolvedValue({ ok: true, status: { estado: 'pago', pedido: 7 } })
        await advance(5_000)
        expect(router.replace).toHaveBeenCalledWith('/checkout/confirmacao/ref-perdida')
      })

      // A tentativa do próprio clique recusada é recusa deste cartão (não o texto da anterior).
      test('"Conferir" acha a tentativa do clique e ela é recusada → a recusa do cartão (não o texto da tentativa anterior)', async () => {
        await lost()
        api.attempt.mockResolvedValueOnce({ estado: 'encontrada', reference: 'ref-perdida' })
        api.status.mockResolvedValue({ ok: true, status: { estado: 'recusado' } })
        await clickConferir()
        await advance(0)
        expect(cardPanel()!.textContent).toContain(
          'Não foi possível aprovar o pagamento. Use outro cartão ou pague com Pix.',
        )
        expect(cardPanel()!.textContent).not.toContain('O pagamento anterior não foi concluído')
      })

      // Decisão do dono (07/12/2026): o carrinho já pago leva à Confirmação do pedido pago.
      test('"Conferir" com o carrinho já pago (ex.: o Pix aprovado) → a Confirmação do pedido pago, nunca "Não encontramos pagamento"', async () => {
        await lost()
        api.attempt.mockResolvedValueOnce({ estado: 'comprado', reference: 'ref-pix-pago' })
        api.status.mockResolvedValue({ ok: true, status: { estado: 'pago', pedido: 9 } })
        await clickConferir()
        await advance(0)
        expect(cardPanel()?.textContent ?? '').not.toContain(NOT_FOUND)
        expect(router.replace).toHaveBeenCalledWith('/checkout/confirmacao/ref-pix-pago')
      })

      // A resposta perdida no prazo da tela (100 s): o servidor já passou do corte dele
      // (`ATTEMPT_CUTOFF_MS`), e 10 s de perguntas bastam.
      test('"Conferir" sem tentativa, com a resposta perdida no prazo da tela: repete por 10 s antes de concluir; depois, "Não encontramos pagamento" e o Brick de volta', async () => {
        await lost()
        await advance(PAYMENT_DEADLINE_MS)
        await clickConferir()
        await advance(9_999)
        expect(cardPanel()!.textContent).not.toContain(NOT_FOUND)
        expect(brickPlace()).toBeNull()
        await advance(1)
        await advance(0)
        expect(focusedText()).toBe(NOT_FOUND)
        expect(brickPlace()).not.toBeNull()
        expect(api.attempt.mock.calls.length).toBeGreaterThanOrEqual(5)
        expect(guard.paying.at(-1)).toBe(false)
      })

      // Revisão do passo 1.2: a resposta perdida cedo (rede caída aos 3 s) com o pedido ainda no
      // servidor, que pode criar a tentativa até `ATTEMPT_CUTOFF_MS` depois da chegada. O
      // "Conferir" não conclui "não encontramos" antes de o servidor não poder mais criá-la.
      test('"Conferir" logo depois da resposta perdida: segue perguntando até o prazo da tela mais 10 s do envio; só então "Não encontramos pagamento"', async () => {
        await lost()
        await clickConferir()
        await advance(CHECK_WINDOW_MS)
        expect(cardPanel()!.textContent).not.toContain(NOT_FOUND)
        await advance(PAYMENT_DEADLINE_MS - 2 * CHECK_WINDOW_MS)
        expect(cardPanel()!.textContent).not.toContain(NOT_FOUND)
        expect(brickPlace()).toBeNull()
        expect(cardPanel()!.querySelector('button[aria-busy="true"]')).not.toBeNull()
        // A tentativa do clique aparece no fim: a tela a acompanha, nunca "não encontramos".
        api.attempt.mockResolvedValue({ estado: 'encontrada', reference: 'ref-tardia' })
        await advance(2_000)
        expect(cardPanel()!.textContent).toContain(CONFIRMING)
        expect(cardPanel()!.textContent).not.toContain(NOT_FOUND)
      })

      test('"Conferir" logo depois da resposta perdida e nada no servidor: "Não encontramos pagamento" só depois do prazo da tela mais 10 s do envio', async () => {
        await lost()
        await clickConferir()
        await advance(PAYMENT_DEADLINE_MS + CHECK_WINDOW_MS - 2_500)
        expect(cardPanel()!.textContent).not.toContain(NOT_FOUND)
        await advance(2_500)
        await advance(0)
        expect(focusedText()).toBe(NOT_FOUND)
        expect(brickPlace()).not.toBeNull()
      })

      test('"Conferir" que não alcança o servidor: a mesma mensagem e o "Conferir" de novo (nunca conclui nada)', async () => {
        await lost()
        api.attempt.mockResolvedValue(null)
        await clickConferir()
        await advance(0)
        expect(cardPanel()!.textContent).toContain(LOST)
        expect(cardPanel()!.textContent).not.toContain(NOT_FOUND)
        expect(conferir().getAttribute('aria-disabled')).not.toBe('true')
        expect(brickPlace()).toBeNull()
      })

      test('"Conferir" com a conta fora (401): sai da memória e a Entrega pede o login, sem perguntar de novo', async () => {
        await lost()
        auth.setUser.mockClear()
        router.push.mockClear()
        api.attempt.mockResolvedValue('signedOut')
        await clickConferir()
        await advance(30_000)
        expect(auth.setUser).toHaveBeenCalledExactlyOnceWith(null)
        expect(router.push).toHaveBeenCalledExactlyOnceWith('/checkout/entrega')
        expect(api.attempt).toHaveBeenCalledTimes(1)
      })

      // T3/B3: o desafio do anti-robô à vista no cartão; nada foi ao servidor ainda.
      test('o anti-robô ainda sem resposta: nenhum "Ainda processando"; os 10 s contam do pedido ao servidor', async () => {
        let pass!: (result: { token: string }) => void
        let answer!: (outcome: unknown) => void
        api.initiate.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
        await renderStep()
        await choose('Cartão de crédito')
        turnstile.getToken.mockReturnValueOnce(new Promise((resolve) => (pass = resolve)))
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
        let done!: Promise<unknown>
        act(() => {
          done = lastBrick()
            .settings.callbacks.onSubmit(FORM as never)
            .catch(() => undefined)
        })
        await advance(60_000)
        expect(api.initiate).not.toHaveBeenCalled()
        expect(cardPanel()!.textContent).not.toContain(STILL)
        await act(async () => pass({ token: 'token-desafio' }))
        await advance(9_999)
        expect(api.initiate).toHaveBeenCalledTimes(1)
        expect(cardPanel()!.textContent).not.toContain(STILL)
        await advance(1)
        expect(cardPanel()!.textContent).toContain(STILL)
        await act(async () => {
          answer(charged('rejected', 'cc_rejected_other_reason'))
          await done
        })
      })

      test('envio que passa de 10 s: "Ainda processando. Não feche esta página." sob o Brick, até a resposta', async () => {
        let answer!: (outcome: unknown) => void
        api.initiate.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
        await renderStep()
        await choose('Cartão de crédito')
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
        let done!: Promise<unknown>
        act(() => {
          done = lastBrick()
            .settings.callbacks.onSubmit(FORM as never)
            .catch(() => undefined)
        })
        // a região do anúncio existe desde o envio, vazia (o texto entra nela e é lido)
        const region = cardPanel()!.querySelector('[data-slot="card-slow"][role="status"]')
        expect(region?.textContent).toBe('')
        // A conta que sai em outra aba espera este envio acabar.
        expect(pageBusy()).toBe(true)
        await advance(9_999)
        expect(cardPanel()!.textContent).not.toContain(STILL)
        await advance(1)
        expect(cardPanel()!.querySelector('[data-slot="card-slow"]')).toBe(region)
        expect(region!.textContent).toBe(STILL)
        await act(async () => {
          answer(charged('rejected', 'cc_rejected_other_reason'))
          await done
        })
        expect(pageBusy()).toBe(false)
        await advance(0)
        expect(cardPanel()!.textContent).not.toContain(STILL)
      })
    })

    test('cobrado: outro "Pagar" antes de a tela sair não chama o servidor de novo', async () => {
      api.initiate.mockResolvedValue(charged('approved'))
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('resolveu')
      expect(await pay()).toBe('resolveu')
      expect(api.initiate).toHaveBeenCalledTimes(1)
      expect(router.replace).toHaveBeenCalledTimes(1)
      expect(guard.paying.at(-1)).toBe(true)
    })

    test('a recusa que chega com o Pix marcado aparece na volta ao Cartão, com o foco, uma vez só', async () => {
      const answer = await sending()
      await choose('Pix')
      await answer(charged('rejected', 'cc_rejected_other_reason'))
      expect(guard.paying.at(-1)).toBe(false)
      expect(cardPanel()).toBeNull()

      await choose('Cartão de crédito')
      const text = cardRejectionMessage('cc_rejected_other_reason')
      expect(focusedText()).toBe(text)
      expect(brickPlace()).not.toBeNull()

      // já vista: segue na tela na outra volta, sem levar o foco de novo
      await choose('Pix')
      await choose('Cartão de crédito')
      expect(within(cardPanel()!).getByText(text)).toBeTruthy()
      expect(focusedText()).not.toBe(text)
    })

    // A recusa guardada do Cartão é de antes: o Pix que vai ao servidor muda o estado da
    // compra (o "sendo confirmado" ou o "frete mudou" velhos não falam mais por agora).
    test('um "Gerar código Pix" que vai ao servidor apaga a recusa guardada do Cartão', async () => {
      api.initiate.mockResolvedValueOnce(charged('rejected', 'cc_rejected_other_reason'))
      api.initiate.mockResolvedValueOnce(refused(403, ROBOT, { code: 'turnstile' }))
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      await choose('Pix')
      await choose('Cartão de crédito')
      // só trocar de forma não apaga
      expect(cardPanel()!.querySelector('p[tabindex="-1"]')).not.toBeNull()

      await choose('Pix')
      act(() => fireEvent.click(screen.getByRole('button', { name: 'Gerar código Pix' })))
      await settle()
      expect(api.initiate).toHaveBeenCalledTimes(2)
      await choose('Cartão de crédito')
      expect(cardPanel()!.querySelector('p[tabindex="-1"]')).toBeNull()
      expect(brickPlace()).not.toBeNull()
    })

    test('o "Gerar código Pix" que para antes do servidor (anti-robô sem token) não apaga a recusa do Cartão', async () => {
      api.initiate.mockResolvedValueOnce(charged('rejected', 'cc_rejected_other_reason'))
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      await choose('Pix')
      turnstile.getToken.mockResolvedValueOnce({ token: null, reason: 'failed' })
      act(() => fireEvent.click(screen.getByRole('button', { name: 'Gerar código Pix' })))
      await settle()
      expect(api.initiate).toHaveBeenCalledTimes(1)
      await choose('Cartão de crédito')
      expect(
        within(cardPanel()!).getByText(cardRejectionMessage('cc_rejected_other_reason')),
      ).toBeTruthy()
    })

    test('a recusa do Cartão que o cliente ainda não viu não é apagada pelo Pix: aparece na volta, com o foco', async () => {
      const answer = await sending()
      await choose('Pix')
      await answer(charged('rejected', 'cc_rejected_other_reason'))
      api.initiate.mockResolvedValueOnce(refused(403, ROBOT, { code: 'turnstile' }))
      act(() => fireEvent.click(screen.getByRole('button', { name: 'Gerar código Pix' })))
      await settle()
      expect(api.initiate).toHaveBeenCalledTimes(2)
      await choose('Cartão de crédito')
      expect(focusedText()).toBe(cardRejectionMessage('cc_rejected_other_reason'))
    })

    test('aprovado com o Pix marcado → a Confirmação do mesmo jeito', async () => {
      const answer = await sending()
      await choose('Pix')
      await answer(charged('approved'))
      expect(router.replace).toHaveBeenCalledExactlyOnceWith('/checkout/confirmacao/ref-1')
      expect(guard.paying.at(-1)).toBe(true)
    })

    test('o painel sai da tela durante a verificação anti-robô → nada enviado, nenhuma mensagem na volta', async () => {
      let token!: (result: { token: null; reason: 'left' }) => void
      turnstile.getToken.mockImplementationOnce(() => new Promise((resolve) => (token = resolve)))
      await renderStep()
      await choose('Cartão de crédito')
      let done!: Promise<unknown>
      act(() => {
        done = lastBrick()
          .settings.callbacks.onSubmit(FORM as never)
          .catch(() => 'rejeitou')
      })
      await settle()
      await choose('Pix')
      await act(async () => {
        token({ token: null, reason: 'left' })
        expect(await done).toBe('rejeitou')
      })
      await settle()
      expect(api.initiate).not.toHaveBeenCalled()
      expect(guard.paying.at(-1)).toBe(false)
      await choose('Cartão de crédito')
      expect(cardPanel()!.querySelector('p[tabindex="-1"]')).toBeNull()
    })

    // B7 do item 5 da revisão da etapa 11: o erro que ninguém esperava depois de o pedido sair
    // pode ter cobrado. Nunca "tente de novo": a resposta perdida e "Conferir", que pergunta pelo
    // código daquele clique; segue acompanhado até ele concluir.
    test('o `initiate` lança depois de o pedido sair → a resposta perdida e "Conferir", sem o formulário; `paying` segue', async () => {
      api.initiate.mockRejectedValueOnce(new TypeError('fetch failed'))
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      expect(focusedText()).toBe(
        'Não conseguimos confirmar se o pagamento passou. Não pague de novo.',
      )
      expect(within(cardPanel()!).getByRole('button', { name: 'Conferir' })).toBeTruthy()
      expect(within(cardPanel()!).queryByRole('button', { name: 'Tentar de novo' })).toBeNull()
      expect(brickPlace()).toBeNull()
      expect(guard.paying.at(-1)).toBe(true)
    })

    test('o erro que ninguém esperava antes de o pedido sair (o anti-robô lança) → "tente de novo" e o formulário; `paying` acaba', async () => {
      turnstile.getToken.mockRejectedValueOnce(new Error('turnstile'))
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      expect(api.initiate).not.toHaveBeenCalled()
      expect(focusedText()).toBe('Não foi possível iniciar o pagamento. Tente de novo.')
      expect(brickPlace()).not.toBeNull()
      expect(guard.paying.at(-1)).toBe(false)
    })
  })

  test('recusado → a mensagem do status_detail com o foco e o Brick pronto para outra tentativa', async () => {
    api.initiate.mockResolvedValueOnce(charged('rejected', 'insufficient_amount'))
    api.initiate.mockResolvedValueOnce(charged('approved'))
    await renderStep()
    await choose('Cartão de crédito')
    const brick = lastBrick()
    expect(await pay()).toBe('rejeitou')
    expect(focusedText()).toBe(
      'O cartão não tem limite disponível para esta compra. Use outro cartão ou pague com Pix.',
    )
    expect(router.replace).not.toHaveBeenCalled()
    // o mesmo Brick, montado: o cliente corrige ou troca o cartão
    expect(brick.unmount).not.toHaveBeenCalled()
    expect(sdk.bricks).toHaveLength(1)
    expect(cardPanel()!.contains(brick.container)).toBe(true)
    expect(await axeViolations(cardPanel()!)).toEqual([])

    // outra tentativa: outra chamada, com token novo do Turnstile
    expect(await pay()).toBe('resolveu')
    expect(api.initiate).toHaveBeenCalledTimes(2)
    expect(sent(1).turnstileToken).toBe('token-2')
    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/checkout/confirmacao/ref-1')
  })

  test('recusado sem status_detail → a mensagem genérica do cartão', async () => {
    api.initiate.mockResolvedValueOnce(charged('cancelled'))
    await renderStep()
    await choose('Cartão de crédito')
    expect(await pay()).toBe('rejeitou')
    expect(focusedText()).toBe(cardRejectionMessage(''))
  })

  test('outro "Pagar" depois de uma recusa: a recusa antiga sai da tela enquanto o envio novo corre', async () => {
    api.initiate.mockResolvedValueOnce(charged('rejected', 'insufficient_amount'))
    let answer!: (outcome: unknown) => void
    api.initiate.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    await renderStep()
    await choose('Cartão de crédito')
    expect(await pay()).toBe('rejeitou')
    const message = () => cardPanel()!.querySelector('p[tabindex="-1"]')
    expect(message()).not.toBeNull()

    let done!: Promise<unknown>
    act(() => {
      done = lastBrick()
        .settings.callbacks.onSubmit(FORM as never)
        .catch(() => undefined)
    })
    await settle()
    expect(api.initiate).toHaveBeenCalledTimes(2)
    expect(message()).toBeNull()
    // o mesmo Brick segue montado, com o envio dele
    expect(sdk.bricks).toHaveLength(1)
    await act(async () => {
      answer(charged('approved'))
      await done
    })
  })

  test('nenhum dado do cartão nem CPF do titular no armazenamento nem em log', async () => {
    const written: string[] = []
    for (const name of ['sessionStorage', 'localStorage']) {
      const storage = memoryStorage()
      const setItem = storage.setItem
      storage.setItem = (key, value) => {
        written.push(`${key}=${value}`)
        setItem(key, value)
      }
      if (name === 'sessionStorage')
        storage.setItem('checkout', sessionStorage.getItem('checkout')!)
      vi.stubGlobal(name, storage)
    }
    const logged = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => undefined),
    )
    api.initiate.mockResolvedValueOnce(charged('rejected', 'cc_rejected_other_reason'))
    api.initiate.mockResolvedValueOnce(charged('approved'))
    await renderStep()
    await choose('Cartão de crédito')
    await pay()
    await pay()
    expect(api.initiate).toHaveBeenCalledTimes(2)
    const everything = [
      ...written,
      ...logged.flatMap((spy) => spy.mock.calls.map((call) => JSON.stringify(call))),
    ].join(' ')
    for (const secret of ['token-do-cartao', HOLDER_CPF, 'master', CPF]) {
      expect(everything).not.toContain(secret)
    }
    for (const spy of logged) spy.mockRestore()
  })
})
