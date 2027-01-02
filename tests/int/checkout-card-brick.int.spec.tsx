import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { installmentPlan } from '@/lib/payment'

import { axeViolations } from '../helpers/axe'
import { brickMarkup } from '../helpers/brickMarkup'
import {
  cardPanel,
  charged,
  choose,
  FORM,
  DELIVERY,
  fakeSdk,
  lastBrick,
  PAC,
  PUBLIC_KEY,
  radio,
  renderStep,
  sdk,
  sdkScripts,
  settle,
  setupCardPanel,
  tree,
} from '../helpers/cardPanel'
import { api, guard, router } from '../helpers/cardPanelFakes'
import { checkout, CONTACT, CPF, EMAIL, VELA } from '../helpers/paymentStep'

/**
 * O painel do Cartão: o Card Payment Brick montado, o esqueleto, a troca de forma, a
 * desmontagem e as falhas de carga (o Pix segue). O preparo comum (o SDK falso do Mercado Pago,
 * os falsos da tela e o `beforeEach`) está em `tests/helpers/cardPanel.tsx`.
 */

vi.mock('@/components/Checkout/useCheckoutGuard', async () => ({
  useCheckoutGuard: (await import('../helpers/cardPanelFakes')).useFakeCheckoutGuard,
}))
const ACCOUNT_EMAIL = 'cliente@exemplo.com.br'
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

const FAILED = 'Não foi possível carregar o pagamento com cartão. Use o Pix ou tente de novo.'
const skeleton = () => document.querySelector('[data-slot="card-skeleton"]')

setupCardPanel()

describe('CardPanel — o Brick montado', () => {
  test('só ao marcar o Cartão: o SDK com a chave pública em pt-BR e o cardPayment num lugar do painel', async () => {
    await renderStep()
    expect(sdk.instances).toEqual([])
    expect(cardPanel()).toBeNull()

    await choose('Cartão de crédito')
    expect(sdk.instances).toEqual([[PUBLIC_KEY, { locale: 'pt-BR' }]])
    expect(sdk.bricks).toHaveLength(1)
    expect(lastBrick().name).toBe('cardPayment')
    expect(cardPanel()!.contains(lastBrick().container)).toBe(true)
  })

  // G10c-cartão: medido no Brick real (tests/net/card-brick.net.spec.ts): apertar o "Pagar"
  // com o cursor num campo recém-mexido tirava o foco, o erro do campo descia o botão 26 px
  // e o clique se perdia. A regra do apertar fica na caixa onde o Brick monta.
  test('apertar um botão do Brick com o ponteiro não tira o foco do campo; apertar um campo de texto dele, sim', async () => {
    await renderStep()
    await choose('Cartão de crédito')
    const place = lastBrick().container!
    const pay = place.appendChild(document.createElement('button'))
    const name = place.appendChild(document.createElement('input'))
    expect(fireEvent.mouseDown(pay)).toBe(false)
    expect(fireEvent.mouseDown(name)).toBe(true)
  })

  // B9 do item 5 da revisão da etapa 11: o e-mail guardado na Entrega pode ser o antigo, depois
  // de uma troca de e-mail na conta; o formulário mostra o da conta, o mesmo da cobrança.
  test('amount = o Total da tela; o e-mail da conta (não o guardado na Entrega) e o CPF da Entrega no initialization', async () => {
    await renderStep()
    await choose('Cartão de crédito')
    const { initialization } = lastBrick().settings
    // 2 × R$ 30,00 + PAC R$ 24,90, o mesmo Total do resumo
    expect(initialization.amount).toBe(84.9)
    expect(
      within(screen.getByRole('complementary', { name: 'Resumo do pedido' })).getAllByText(
        /^R\$\s84,90$/,
      ).length,
    ).toBeGreaterThan(0)
    expect(EMAIL).not.toBe(ACCOUNT_EMAIL)
    expect(initialization.payer).toEqual({
      email: ACCOUNT_EMAIL,
      identification: { type: 'CPF', number: CPF },
    })
  })

  // P-2495: depois do F5 (o Pix reaberto), o CPF da compradora não está em memória. O Brick que
  // abrisse ali perderia o cartão digitado no "Pagar", que leva à Entrega: no lugar dele, a frase
  // e "Ir para a Entrega" (textos do dono, 31/12/2026).
  test('sem o CPF em memória (Pix reaberto depois do F5): no lugar do Brick, a frase e "Ir para a Entrega", que leva à Entrega com o foco no CPF', async () => {
    const { container } = render(tree())
    await settle()
    await choose('Cartão de crédito')
    expect(sdk.bricks).toHaveLength(0)
    expect(cardPanel()!.textContent).toContain(
      'Para pagar com cartão, confirme o seu CPF na Entrega.',
    )
    expect(await axeViolations(container)).toEqual([])
    act(() =>
      fireEvent.click(within(cardPanel()!).getByRole('button', { name: 'Ir para a Entrega' })),
    )
    await settle()
    expect(router.push).toHaveBeenCalledExactlyOnceWith('/checkout/entrega')
    expect(checkout.takeFocusRequest()).toBe('cpf')
    expect(sdk.bricks).toHaveLength(0)
  })

  test('o CPF que chega depois (a Entrega gravou de novo) → o Brick, com o CPF, sem a frase', async () => {
    render(tree())
    await settle()
    await choose('Cartão de crédito')
    expect(sdk.bricks).toHaveLength(0)
    act(() => checkout.save({ cpf: CPF }))
    await settle()
    expect(lastBrick().settings.initialization.payer).toEqual({
      email: ACCOUNT_EMAIL,
      identification: { type: 'CPF', number: CPF },
    })
    expect(cardPanel()!.textContent).not.toContain('confirme o seu CPF')
    expect(within(cardPanel()!).queryByRole('button', { name: 'Ir para a Entrega' })).toBeNull()
  })

  test('maxInstallments = installmentPlan(Total).count; sem parcelamento, 1', async () => {
    await renderStep()
    await choose('Cartão de crédito')
    expect(lastBrick().settings.customization.paymentMethods.maxInstallments).toBe(
      installmentPlan(8490)!.count,
    )
    cleanup()

    // R$ 4,00 + frete de R$ 5,00: abaixo de 2 parcelas mínimas
    guard.lines = [{ ...VELA, quantity: 1, unitCents: 400, lineCents: 400 }]
    sessionStorage.setItem(
      'checkout',
      JSON.stringify({
        version: 3,
        account: 9,
        email: EMAIL,
        contact: CONTACT,
        delivery: DELIVERY,
        shipping: { ...PAC, seenCents: 500 },
      }),
    )
    await renderStep()
    await choose('Cartão de crédito')
    expect(installmentPlan(900)).toBeNull()
    expect(lastBrick().settings.customization.paymentMethods.maxInstallments).toBe(1)
  })

  test('o tema vem dos tokens da página (nenhuma cor, raio ou tamanho escrito no código)', async () => {
    // Cada token com um valor marcador: o que chega ao Brick tem de ser o do token.
    const root = document.documentElement
    const names = [
      '--color-texto-primario',
      '--color-texto-secundario',
      '--color-superficie-cartao',
      '--color-acao-destaque-forte',
      '--color-acao-destaque-forte-hover',
      '--color-texto-sobre-destaque',
      '--color-feedback-erro-texto',
      '--color-feedback-sucesso-texto',
      '--color-borda-enfase',
      '--color-borda-padrao',
      '--radius-miudo',
      '--radius-controle',
      '--radius-cartao',
      '--text-xs',
      '--text-sm',
      '--text-base',
      '--text-lg',
      '--font-weight-regular',
      '--font-weight-semiforte',
    ]
    for (const name of names) root.style.setProperty(name, `marcador${name}`)
    root.style.setProperty('--spacing', '0.25rem')
    await renderStep()
    await choose('Cartão de crédito')
    const { inputVerticalPadding, formPadding, ...fromTokens } =
      lastBrick().settings.customization.visual.style.customVariables
    const values = Object.values(fromTokens)
    expect(values.length).toBe(21)
    for (const value of values) expect(value).toMatch(/^marcador--(color|radius|text|font-weight)-/)
    expect(values.join(' ')).not.toMatch(/#[0-9a-f]{3}/i)
    expect(fromTokens).toMatchObject({
      textPrimaryColor: 'marcador--color-texto-primario',
      baseColor: 'marcador--color-acao-destaque-forte',
      buttonTextColor: 'marcador--color-texto-sobre-destaque',
      errorColor: 'marcador--color-feedback-erro-texto',
      borderRadiusMedium: 'marcador--radius-controle',
      fontSizeLarge: 'marcador--text-base',
    })
    // os campos com 3,5 passos da escala de espaço por dentro (toque ≥ 44 px), em px (os
    // campos seguros não entendem `rem` nem `calc`); sem margem própria, com unidade: o Brick
    // lê a medida pela unidade e avisa no console "value '0' for property 'padding' is not valid"
    expect(inputVerticalPadding).toBe('14px')
    expect(formPadding).toBe('0px')
  })

  test('token que falta na página fica de fora (o Brick usa o dele, nunca um valor vazio)', async () => {
    document.documentElement.style.setProperty('--color-texto-primario', 'marcador')
    await renderStep()
    await choose('Cartão de crédito')
    expect(lastBrick().settings.customization.visual.style.customVariables).toEqual({
      textPrimaryColor: 'marcador',
      formPadding: '0px',
    })
  })

  test('medida em rem vai ao Brick em px, pela fonte da raiz', async () => {
    const root = document.documentElement
    root.style.setProperty('--radius-controle', '0.625rem')
    root.style.setProperty('--text-base', '1rem')
    root.style.setProperty('--spacing', '0.25rem')
    root.style.setProperty('font-size', '20px')
    await renderStep()
    await choose('Cartão de crédito')
    expect(lastBrick().settings.customization.visual.style.customVariables).toMatchObject({
      borderRadiusMedium: '12.5px',
      fontSizeLarge: '20px',
      inputVerticalPadding: '17.5px',
    })
  })

  test('só crédito (débito e pré-pago de fora) e sem o título do Brick (seria um 2º h1)', async () => {
    await renderStep()
    await choose('Cartão de crédito')
    const { customization } = lastBrick().settings
    expect(customization.paymentMethods.types).toEqual({
      excluded: ['debit_card', 'prepaid_card'],
    })
    expect(customization.paymentMethods.types.excluded).not.toContain('credit_card')
    expect(customization.visual.hideFormTitle).toBe(true)
  })

  test('pronto: o remendo de acessibilidade roda no Brick, e a cada redesenho dele', async () => {
    sdk.autoReady = false
    await renderStep()
    await choose('Cartão de crédito')
    const container = lastBrick().container!
    container.innerHTML = brickMarkup()
    act(() => lastBrick().settings.callbacks.onReady())
    expect(container.querySelector('iframe[name="cardNumber"]')!.getAttribute('title')).toBe(
      'Número do cartão',
    )
    expect(await axeViolations(cardPanel()!)).toEqual([])

    container.innerHTML = brickMarkup({ errors: true })
    await settle()
    expect(await axeViolations(cardPanel()!)).toEqual([])
  })
})

describe('CardPanel — esqueleto, troca e desmontagem', () => {
  test('até o onReady, o esqueleto reserva o lugar e o Brick fica escondido; pronto, o esqueleto sai', async () => {
    sdk.autoReady = false
    await renderStep()
    await choose('Cartão de crédito')
    expect(skeleton()).toBeTruthy()
    const container = lastBrick().container!
    expect(container.closest('.invisible')).toBeTruthy()
    // o lugar guarda a altura do Brick pronto (medida com o real), também a partir de `sm`
    expect(container.closest('[data-slot="card-brick"]')!.parentElement!.className).toMatch(
      /\bmin-h-134\b.*\bsm:min-h-104\b/,
    )

    act(() => lastBrick().settings.callbacks.onReady())
    expect(skeleton()).toBeNull()
    expect(container.closest('.invisible')).toBeNull()
  })

  test('trocar para Pix desmonta o Brick (uma vez) e mostra o painel do Pix', async () => {
    await renderStep()
    await choose('Cartão de crédito')
    const brick = lastBrick()
    expect(brick.unmount).not.toHaveBeenCalled()
    await choose('Pix')
    expect(brick.unmount).toHaveBeenCalledTimes(1)
    expect(cardPanel()).toBeNull()
    expect(screen.getByRole('button', { name: 'Gerar código Pix' })).toBeTruthy()

    // de volta ao Cartão: um Brick novo (o SDK é o mesmo)
    await choose('Cartão de crédito')
    expect(sdk.bricks).toHaveLength(2)
    expect(sdk.instances).toHaveLength(1)
    expect(brick.unmount).toHaveBeenCalledTimes(1)
  })

  test('sair da tela desmonta o Brick', async () => {
    const view = await renderStep()
    await choose('Cartão de crédito')
    view.unmount()
    expect(lastBrick().unmount).toHaveBeenCalledTimes(1)
  })

  test('o Total muda: desmonta e remonta com o amount novo', async () => {
    const view = await renderStep()
    await choose('Cartão de crédito')
    const first = lastBrick()
    guard.lines = [{ ...VELA, quantity: 3, lineCents: 9000 }]
    view.rerender(tree())
    await settle()
    expect(first.unmount).toHaveBeenCalledTimes(1)
    expect(sdk.bricks).toHaveLength(2)
    // um lugar novo (o Brick novo não desenha sobre o antigo), com o esqueleto até ficar pronto
    expect(lastBrick().container).not.toBe(first.container)
    expect(lastBrick().settings.initialization.amount).toBe(114.9)
    expect(lastBrick().settings.customization.paymentMethods.maxInstallments).toBe(3)
  })

  test('o CPF da Entrega muda com o Brick na tela: outro Brick, num lugar novo, com o esqueleto até ficar pronto', async () => {
    await renderStep()
    await choose('Cartão de crédito')
    const first = lastBrick()
    expect(skeleton()).toBeNull()
    sdk.autoReady = false
    act(() => checkout.save({ cpf: '11144477735' }))
    await settle()
    expect(first.unmount).toHaveBeenCalledTimes(1)
    expect(sdk.bricks).toHaveLength(2)
    expect(lastBrick().container).not.toBe(first.container)
    expect(lastBrick().settings.initialization.payer?.identification?.number).toBe('11144477735')
    expect(skeleton()).not.toBeNull()
  })

  test('desmontado antes de o create terminar: o Brick que chega é desmontado', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    const Sdk = fakeSdk()
    vi.stubGlobal(
      'MercadoPago',
      class extends Sdk {
        bricks() {
          const builder = super.bricks()
          return {
            create: async (...args: Parameters<typeof builder.create>) => {
              await gate
              return builder.create(...args)
            },
          }
        }
      },
    )
    await renderStep()
    await choose('Cartão de crédito')
    await choose('Pix')
    release()
    await settle()
    expect(sdk.bricks).toHaveLength(1)
    expect(lastBrick().unmount).toHaveBeenCalledTimes(1)
  })

  test('montado de novo com o SDK já carregado e o efeito rodando 2 vezes (StrictMode do dev): o desmonte atrasado do 1º Brick não apaga o 2º', async () => {
    // Como o SDK real: o `create` desenha no lugar e o `unmount` o esvazia.
    const Sdk = fakeSdk()
    vi.stubGlobal(
      'MercadoPago',
      class extends Sdk {
        bricks() {
          const builder = super.bricks()
          return {
            create: async (...args: Parameters<typeof builder.create>) => {
              const place = document.getElementById(args[1])!
              place.innerHTML = brickMarkup()
              const created = await builder.create(...args)
              const { unmount } = created
              unmount.mockImplementation(() => {
                place.innerHTML = ''
              })
              return created
            },
          }
        }
      },
    )
    const view = render(<StrictMode>{tree()}</StrictMode>)
    act(() => checkout.save({ cpf: CPF }))
    await settle()
    await choose('Cartão de crédito')
    // De volta ao Cartão com o SDK já carregado: o Brick monta na hora, e o StrictMode roda o
    // efeito, desfaz e roda de novo.
    await choose('Pix')
    await choose('Cartão de crédito')
    const live = sdk.bricks.filter((brick) => brick.unmount.mock.calls.length === 0)
    expect(live).toHaveLength(1)
    const place = cardPanel()!.querySelector('[data-slot="card-brick"]')!
    expect(place.querySelector('iframe[name="cardNumber"]')).not.toBeNull()
    expect(skeleton()).toBeNull()
    view.unmount()
  })
})

describe('CardPanel — falhas de carga (o Pix segue)', () => {
  /** A falha do cartão: a mensagem, "Tentar de novo" e o Pix ainda utilizável. */
  async function expectFailureAndPixWorks() {
    expect(cardPanel()!.textContent).toContain(FAILED)
    expect(within(cardPanel()!).getByRole('button', { name: 'Tentar de novo' })).toBeTruthy()
    expect(skeleton()).toBeNull()
    await choose('Pix')
    expect((radio('Pix') as HTMLInputElement).checked).toBe(true)
    expect(screen.getByRole('button', { name: 'Gerar código Pix' })).toBeTruthy()
  }

  test('o SDK não carregou (bloqueador): a mensagem, e "Tentar de novo" baixa de novo', async () => {
    vi.stubGlobal('MercadoPago', undefined)
    await renderStep()
    await choose('Cartão de crédito')
    expect(sdkScripts()).toHaveLength(1)
    expect(skeleton()).toBeTruthy()
    act(() => void sdkScripts()[0]!.dispatchEvent(new Event('error')))
    await settle()
    // o script que falhou sai da página
    expect(sdkScripts()).toHaveLength(0)
    expect(cardPanel()!.textContent).toContain(FAILED)

    // agora o script chega
    act(() => fireEvent.click(within(cardPanel()!).getByRole('button', { name: 'Tentar de novo' })))
    await settle()
    expect(sdkScripts()).toHaveLength(1)
    expect(document.activeElement).toBe(cardPanel())
    vi.stubGlobal('MercadoPago', fakeSdk())
    act(() => void sdkScripts()[0]!.dispatchEvent(new Event('load')))
    await settle()
    expect(sdk.bricks).toHaveLength(1)
    expect(cardPanel()!.textContent).not.toContain(FAILED)
  })

  test('o SDK não carregou: o Pix segue funcionando', async () => {
    vi.stubGlobal('MercadoPago', undefined)
    await renderStep()
    await choose('Cartão de crédito')
    act(() => void sdkScripts()[0]!.dispatchEvent(new Event('error')))
    await settle()
    await expectFailureAndPixWorks()
  })

  test('chave pública vazia: a mesma mensagem, sem baixar o script', async () => {
    vi.stubGlobal('MercadoPago', undefined)
    await renderStep('')
    await choose('Cartão de crédito')
    expect(sdkScripts()).toHaveLength(0)
    expect(sdk.instances).toEqual([])
    await expectFailureAndPixWorks()
  })

  test('o create do Brick rejeita: a mensagem', async () => {
    sdk.createError = new Error('incorrect_initialization')
    await renderStep()
    await choose('Cartão de crédito')
    await expectFailureAndPixWorks()
  })

  test('erro crítico do Brick: a mensagem e o Brick desmontado; erro não crítico: o Brick mostra o dele', async () => {
    await renderStep()
    await choose('Cartão de crédito')
    act(() =>
      lastBrick().settings.callbacks.onError({
        type: 'non_critical',
        cause: 'card_token_creation_failed',
        message: 'Failed to create card token',
      }),
    )
    expect(cardPanel()!.textContent).not.toContain(FAILED)
    expect(lastBrick().unmount).not.toHaveBeenCalled()

    act(() =>
      lastBrick().settings.callbacks.onError({
        type: 'critical',
        cause: 'fields_setup_failed',
        message: 'The integration with Secure Fields failed',
      }),
    )
    expect(lastBrick().unmount).toHaveBeenCalledTimes(1)
    await expectFailureAndPixWorks()
    // trocar de forma depois da falha não desmonta de novo
    expect(lastBrick().unmount).toHaveBeenCalledTimes(1)
  })

  // B6 do item 5 da revisão da etapa 11: o erro grave do Brick com o "Pagar" em envio dizia "tente
  // de novo" enquanto o cartão podia estar cobrando. Ele espera a resposta: cobrado, nunca aparece;
  // recusado, aparece com a recusa.
  test.each([
    ['cobrado', charged('approved'), false],
    ['recusado', charged('rejected', 'cc_rejected_other_reason'), true],
  ])(
    'erro crítico do Brick com o "Pagar" em envio: nada de "tente de novo" até a resposta (%s)',
    async (_case, outcome, failureAfter) => {
      let answer!: (value: unknown) => void
      api.initiate.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
      await renderStep()
      await choose('Cartão de crédito')
      let done!: Promise<unknown>
      act(() => {
        done = lastBrick()
          .settings.callbacks.onSubmit(FORM as never)
          .catch(() => undefined)
      })
      await settle()
      act(() =>
        lastBrick().settings.callbacks.onError({
          type: 'critical',
          cause: 'fields_setup_failed',
          message: 'The integration with Secure Fields failed',
        }),
      )
      await settle()
      expect(cardPanel()!.textContent).not.toContain(FAILED)
      expect(within(cardPanel()!).queryByRole('button', { name: 'Tentar de novo' })).toBeNull()
      await act(async () => {
        answer(outcome)
        await done
      })
      await settle()
      expect(cardPanel()!.textContent.includes(FAILED)).toBe(failureAfter)
    },
  )

  // O erro do mesmo instante do "Pagar", antes do desenho que mostra o envio: também espera.
  test('erro crítico do Brick no mesmo instante do "Pagar": espera a resposta, nada de "tente de novo"', async () => {
    let answer!: (value: unknown) => void
    api.initiate.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    await renderStep()
    await choose('Cartão de crédito')
    let done!: Promise<unknown>
    act(() => {
      done = lastBrick()
        .settings.callbacks.onSubmit(FORM as never)
        .catch(() => undefined)
      lastBrick().settings.callbacks.onError({
        type: 'critical',
        cause: 'fields_setup_failed',
        message: 'The integration with Secure Fields failed',
      })
    })
    await settle()
    expect(cardPanel()!.textContent).not.toContain(FAILED)
    await act(async () => {
      answer(charged('approved'))
      await done
    })
    await settle()
    expect(cardPanel()!.textContent).not.toContain(FAILED)
  })

  // O Brick só mostra "Ocorreu um erro. Por favor, tente novamente mais tarde." para o cartão
  // de débito ou pré-pago (tipos que a loja exclui): a loja diz o que aceita.
  describe('cartão de um tipo que a loja não aceita (débito, pré-pago)', () => {
    const CREDIT_ONLY = 'Aceitamos só cartão de crédito. Use um cartão de crédito ou pague com Pix.'
    const notAllowed = () =>
      act(() =>
        lastBrick().settings.callbacks.onError({
          type: 'non_critical',
          cause: 'missing_payment_information',
          message: 'payment_method_not_in_allowed_types',
        }),
      )

    test('o Brick avisa o tipo não aceito → "Aceitamos só cartão de crédito…" anunciado, com o Brick na tela', async () => {
      await renderStep()
      await choose('Cartão de crédito')
      const live = cardPanel()!.querySelector('[aria-live="polite"]')!
      expect(live.textContent).toBe('')
      notAllowed()
      expect(live.textContent).toBe(CREDIT_ONLY)
      expect(lastBrick().unmount).not.toHaveBeenCalled()
      expect(cardPanel()!.textContent).not.toContain(FAILED)
      expect(within(cardPanel()!).queryByRole('button', { name: 'Tentar de novo' })).toBeNull()
      expect(await axeViolations(cardPanel()!)).toEqual([])
    })

    test('o cliente digita outro número (o BIN muda): o aviso sai', async () => {
      await renderStep()
      await choose('Cartão de crédito')
      notAllowed()
      act(() => lastBrick().settings.callbacks.onBinChange?.('503143'))
      expect(cardPanel()!.textContent).not.toContain(CREDIT_ONLY)
    })

    // O Brick real tira a mensagem dele quando o cliente apaga o número, sem avisar a
    // mudança (tests/net/card-brick.net.spec.ts): o aviso da loja sai junto.
    test('a mensagem de erro do Brick sai (o cliente apagou o número): o aviso da loja sai junto', async () => {
      await renderStep()
      await choose('Cartão de crédito')
      const place = lastBrick().container!
      // o Brick desenha outra coisa antes da mensagem dele: o aviso fica
      notAllowed()
      act(() => void place.insertAdjacentHTML('beforeend', '<span>parcelas</span>'))
      await settle()
      expect(cardPanel()!.textContent).toContain(CREDIT_ONLY)
      act(
        () =>
          void place.insertAdjacentHTML(
            'beforeend',
            '<div data-testid="erro"><svg role="img"></svg> <p>Ocorreu um erro. Por favor, tente novamente mais tarde.</p></div>',
          ),
      )
      await settle()
      expect(cardPanel()!.textContent).toContain(CREDIT_ONLY)

      act(() => place.querySelector('[data-testid="erro"]')!.remove())
      await settle()
      expect(cardPanel()!.textContent).not.toContain(CREDIT_ONLY)
    })

    test('a mensagem do cartão sai e as de outros campos ficam (o "Pagar" vazio de antes): o aviso da loja sai do mesmo jeito', async () => {
      await renderStep()
      await choose('Cartão de crédito')
      const place = lastBrick().container!
      // as mensagens de um "Pagar" vazio: a de um campo e o resumo, ao lado do botão
      act(
        () =>
          void place.insertAdjacentHTML(
            'beforeend',
            `<div><label for="HOLDER_NAME">Nome</label><div><input name="HOLDER_NAME" /></div><div><svg role="img"></svg> <p>Dado obrigatório</p></div></div>
             <div data-testid="submit-wrapper"><div><svg role="img"></svg> <p>Preencha todos os dados para continuar</p></div><button type="submit">Pagar</button></div>`,
          ),
      )
      await settle()
      notAllowed()
      await settle()
      act(
        () =>
          void place.insertAdjacentHTML(
            'afterbegin',
            '<div data-testid="erro"><div><svg role="img"></svg> <p>Ocorreu um erro. Por favor, tente novamente mais tarde.</p></div></div>',
          ),
      )
      await settle()
      expect(cardPanel()!.textContent).toContain(CREDIT_ONLY)

      act(() => place.querySelector('[data-testid="erro"]')!.remove())
      await settle()
      expect(place.textContent).toContain('Dado obrigatório')
      expect(cardPanel()!.textContent).not.toContain(CREDIT_ONLY)
    })

    test('outro erro não crítico (BIN desconhecido): só a mensagem do Brick, nada da loja', async () => {
      await renderStep()
      await choose('Cartão de crédito')
      act(() =>
        lastBrick().settings.callbacks.onError({
          type: 'non_critical',
          cause: 'missing_payment_information',
          message: 'no_payment_method_for_provided_bin',
        }),
      )
      expect(cardPanel()!.textContent).not.toContain(CREDIT_ONLY)
    })
  })

  describe('erro crítico e o foco', () => {
    const fail = () =>
      act(() =>
        lastBrick().settings.callbacks.onError({
          type: 'critical',
          cause: 'fields_setup_failed',
          message: 'The integration with Secure Fields failed',
        }),
      )

    test('com o foco dentro do Brick: o foco vai à mensagem da falha (não cai no body)', async () => {
      await renderStep()
      await choose('Cartão de crédito')
      const field = document.createElement('input')
      lastBrick().container!.append(field)
      field.focus()
      expect(document.activeElement).toBe(field)
      fail()
      await settle()
      expect(document.activeElement?.textContent).toBe(FAILED)
      expect(document.activeElement).not.toBe(document.body)
    })

    test('com o foco fora do Brick: o foco fica onde estava', async () => {
      await renderStep()
      await choose('Cartão de crédito')
      const card = radio('Cartão de crédito')
      act(() => card.focus())
      fail()
      await settle()
      expect(document.activeElement).toBe(card)
    })
  })

  test('a mensagem de falha é anunciada (região viva desde o 1º desenho do painel)', async () => {
    sdk.autoReady = false
    await renderStep()
    await choose('Cartão de crédito')
    const live = cardPanel()!.querySelector('[aria-live="polite"]')!
    expect(live).toBeTruthy()
    expect(live.textContent).toBe('')
    act(() =>
      lastBrick().settings.callbacks.onError({ type: 'critical', cause: 'x', message: 'x' }),
    )
    expect(live.textContent).toContain(FAILED)
    expect(await axeViolations(cardPanel()!)).toEqual([])
  })

  describe('sem onReady no prazo (temporizador falso)', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    })
    afterEach(() => {
      vi.useRealTimers()
    })
    const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

    test('30 s sem o Brick pronto: a mensagem (a tela nunca fica no esqueleto para sempre)', async () => {
      sdk.autoReady = false
      render(tree())
      act(() => checkout.save({ cpf: CPF }))
      await advance(0)
      act(() => fireEvent.click(radio('Cartão de crédito')))
      await advance(29_999)
      expect(skeleton()).toBeTruthy()
      await advance(1)
      expect(skeleton()).toBeNull()
      expect(cardPanel()!.textContent).toContain(FAILED)
      expect(lastBrick().unmount).toHaveBeenCalledTimes(1)
    })

    test('pronto no prazo: o prazo é desfeito', async () => {
      render(tree())
      act(() => checkout.save({ cpf: CPF }))
      await advance(0)
      act(() => fireEvent.click(radio('Cartão de crédito')))
      await advance(0)
      await advance(60_000)
      expect(skeleton()).toBeNull()
      expect(cardPanel()!.textContent).not.toContain(FAILED)
    })
  })
})
