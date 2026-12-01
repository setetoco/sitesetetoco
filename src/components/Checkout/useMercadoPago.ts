'use client'

import { useEffect, useState } from 'react'

/** O SDK JS v2 oficial do Mercado Pago (sem pacote npm: o script, como o Turnstile). */
const SDK_URL = 'https://sdk.mercadopago.com/js/v2'

/** Um Brick montado: `unmount` o tira da tela (ao sair, trocar de forma ou mudar o valor). */
export type BrickController = { unmount: () => void }

/** O erro que o Brick passa ao `onError`: `critical` = ele não funciona. */
type BrickError = {
  type: 'critical' | 'non_critical' | string
  cause: string
  message: string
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
    onSubmit: (formData: unknown) => Promise<void>
  }
}

/** A parte do SDK que a loja usa: os Bricks e o do cartão. */
export type MercadoPagoInstance = {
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

/**
 * O construtor do SDK: o que já está na página, ou o do script (o que está carregando,
 * ou um novo). Script que não carrega sai da página: a próxima tentativa baixa de novo.
 */
function loadSdk(): Promise<MercadoPagoConstructor> {
  if (window.MercadoPago) return Promise.resolve(window.MercadoPago)
  return new Promise((resolve, reject) => {
    const script =
      document.querySelector<HTMLScriptElement>(`script[src="${SDK_URL}"]`) ??
      Object.assign(document.createElement('script'), { src: SDK_URL, async: true })
    script.addEventListener('load', () =>
      window.MercadoPago ? resolve(window.MercadoPago) : reject(new Error('mercadopago')),
    )
    script.addEventListener('error', () => {
      script.remove()
      reject(new Error('mercadopago'))
    })
    if (!script.isConnected) document.head.append(script)
  })
}

/** Uma instância por SDK e chave: voltar ao Cartão reaproveita a mesma. */
const instances = new WeakMap<
  MercadoPagoConstructor,
  { publicKey: string; mp: MercadoPagoInstance }
>()

function instanceFor(MercadoPago: MercadoPagoConstructor, publicKey: string) {
  const known = instances.get(MercadoPago)
  if (known?.publicKey === publicKey) return known.mp
  const mp = new MercadoPago(publicKey, { locale: 'pt-BR' })
  instances.set(MercadoPago, { publicKey, mp })
  return mp
}

/**
 * O SDK JS v2 do Mercado Pago no navegador (spec do checkout, "Telas" 15): o script
 * oficial, baixado só no cliente e só por quem o usa (o painel do Cartão, ao ser
 * marcado), com a chave pública e os textos em pt-BR. `failed`: sem chave, o script não
 * carregou (rede, bloqueador) ou o SDK recusou a chave; quem usa mostra a mensagem e o
 * Pix segue. Para tentar de novo, quem usa remonta (o script que falhou já saiu).
 */
export function useMercadoPago(publicKey: string): {
  mp: MercadoPagoInstance | null
  failed: boolean
} {
  const [state, setState] = useState<{ mp: MercadoPagoInstance | null; failed: boolean }>({
    mp: null,
    failed: !publicKey,
  })

  useEffect(() => {
    if (!publicKey) return
    let active = true
    loadSdk()
      .then((MercadoPago) => instanceFor(MercadoPago, publicKey))
      .then(
        (mp) => active && setState({ mp, failed: false }),
        () => active && setState({ mp: null, failed: true }),
      )
    return () => {
      active = false
    }
  }, [publicKey])

  return state
}
