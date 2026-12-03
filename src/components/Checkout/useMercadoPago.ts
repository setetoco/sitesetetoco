'use client'

import { useEffect, useState } from 'react'

import { loadScript } from './loadScript'

/** O SDK JS v2 oficial do Mercado Pago (sem pacote npm: o script, como o Turnstile). */
const SDK_URL = 'https://sdk.mercadopago.com/js/v2'

/** Um Brick montado: `unmount` o tira da tela (ao sair, trocar de forma ou mudar o valor). */
export type BrickController = { unmount: () => void }

/** O erro que o Brick passa ao `onError`: `critical` = ele não funciona. */
type BrickError = { type: string; cause: string; message: string }

/**
 * O que o "Pagar" do Brick entrega ao `onSubmit` (doc "Card Payment Brick", `cardFormData`):
 * o token do cartão, nunca o número, a validade nem o CVV. O `transaction_amount` dele fica
 * de fora de propósito: o valor cobrado é sempre o do servidor.
 */
export type CardFormData = {
  token: string
  issuer_id?: string
  payment_method_id: string
  installments: number
  payer?: { email?: string; identification?: { type?: string; number?: string } }
}

/** As opções do Card Payment Brick que a loja usa (doc oficial "Card Payment Brick"). */
export type CardPaymentSettings = {
  initialization: {
    amount: number
    payer?: { email?: string; identification?: { type: 'CPF'; number: string } }
  }
  customization: {
    paymentMethods: {
      maxInstallments: number
      types: { excluded: ('debit_card' | 'prepaid_card' | 'credit_card')[] }
    }
    visual: { hideFormTitle: boolean; style: { customVariables: Record<string, string> } }
  }
  callbacks: {
    onReady: () => void
    onError: (error: BrickError) => void
    /** Os primeiros dígitos do cartão mudaram (doc "Callbacks adicionais"); nunca guardados. */
    onBinChange?: (bin: string) => void
    /** Resolvida: pago (a tela segue); rejeitada: o Brick volta ao formulário. */
    onSubmit: (formData: CardFormData) => Promise<void>
  }
}

/** A parte do SDK que a loja usa: os Bricks e o do cartão. */
type MercadoPagoInstance = {
  bricks: () => {
    create: (
      brick: 'cardPayment',
      containerId: string,
      settings: CardPaymentSettings,
    ) => Promise<BrickController>
  }
}

type MercadoPagoConstructor = new (
  publicKey: string,
  options: { locale: 'pt-BR' },
) => MercadoPagoInstance

declare global {
  interface Window {
    MercadoPago?: MercadoPagoConstructor
  }
}

/** O SDK e a instância que a tela usa; `failed`: sem chave, sem script ou chave recusada. */
type SdkState = { mp: MercadoPagoInstance | null; failed: boolean }

/** A instância de agora: voltar ao Cartão reaproveita a mesma (o mesmo SDK e a mesma chave). */
let cached: {
  MercadoPago: MercadoPagoConstructor
  publicKey: string
  mp: MercadoPagoInstance
} | null = null

/** A instância do SDK com a chave, em pt-BR; o SDK que recusa a chave é a falha. */
function connect(MercadoPago: MercadoPagoConstructor, publicKey: string): SdkState {
  try {
    if (cached?.MercadoPago !== MercadoPago || cached.publicKey !== publicKey) {
      cached = { MercadoPago, publicKey, mp: new MercadoPago(publicKey, { locale: 'pt-BR' }) }
    }
    return { mp: cached.mp, failed: false }
  } catch {
    return { mp: null, failed: true }
  }
}

/**
 * O SDK JS v2 do Mercado Pago no navegador (spec do checkout, "Telas" 15): o script
 * oficial (`loadScript`), baixado só no cliente e só por quem o usa (o painel do Cartão, ao
 * ser marcado), com a chave pública e os textos em pt-BR. Com o SDK já na página, a
 * instância vem no 1º desenho. `failed`: sem chave, o script não carregou (rede,
 * bloqueador) ou o SDK recusou a chave; quem usa mostra a mensagem e o Pix segue. Para
 * tentar de novo, quem usa remonta (o script que falhou já saiu).
 */
export function useMercadoPago(publicKey: string): SdkState {
  const [state, setState] = useState<SdkState>(() => {
    if (!publicKey) return { mp: null, failed: true }
    return window.MercadoPago ? connect(window.MercadoPago, publicKey) : { mp: null, failed: false }
  })
  const waiting = Boolean(publicKey) && !state.mp && !state.failed

  useEffect(() => {
    if (!waiting) return
    let active = true
    loadScript(SDK_URL, () => window.MercadoPago).then(
      (MercadoPago) => active && setState(connect(MercadoPago, publicKey)),
      () => active && setState({ mp: null, failed: true }),
    )
    return () => {
      active = false
    }
  }, [waiting, publicKey])

  return state
}
