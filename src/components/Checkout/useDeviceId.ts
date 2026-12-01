'use client'

import { useEffect } from 'react'

import { loadScript } from './loadScript'

/**
 * O script de segurança oficial do Mercado Pago (doc "Melhorar a aprovação de pagamentos",
 * Checkout Bricks, conferida em 01/12/2026): cria no navegador a variável global
 * `MP_DEVICE_SESSION_ID`, a identificação do aparelho.
 */
const SECURITY_URL = 'https://www.mercadopago.com/v2/security.js'

declare global {
  interface Window {
    MP_DEVICE_SESSION_ID?: unknown
  }
}

/** A identificação que o script criou, se já existe e é texto. */
function readDeviceId(): string | undefined {
  const id = window.MP_DEVICE_SESSION_ID
  return typeof id === 'string' && id !== '' ? id : undefined
}

/**
 * A identificação do aparelho para o pagamento (spec do checkout, Servidor 5): o script de
 * segurança do Mercado Pago (`loadScript`), baixado só no cliente e só pelos painéis do
 * Pagamento. Devolve quem lê a identificação na hora de pagar, porque o script a cria
 * depois de colher os dados do aparelho (às vezes depois do `load`; então o `loadScript`
 * o dá como sem a API, mas ele segue colhendo e a cria). Falhou, travou ou ainda não
 * existe → `undefined`: o pagamento nunca espera por ela.
 */
export function useDeviceId(): () => string | undefined {
  useEffect(() => {
    loadScript(SECURITY_URL, readDeviceId).catch(() => undefined)
  }, [])
  return readDeviceId
}
