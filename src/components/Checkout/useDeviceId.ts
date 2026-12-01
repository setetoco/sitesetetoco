'use client'

import { useEffect } from 'react'

import { loadScript } from './loadScript'

/**
 * O script de segurança oficial do Mercado Pago (doc "Melhorar a aprovação de pagamentos",
 * Checkout Bricks, conferida em 01/12/2026): cria no navegador a variável global
 * `MP_DEVICE_SESSION_ID`, a identificação do aparelho. Exportado para o teste do script
 * real (`tests/net/card-brick.net.spec.ts`).
 */
export const SECURITY_URL = 'https://www.mercadopago.com/v2/security.js'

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
 * Nada a baixar: a identificação já existe, ou o script de segurança já está na página
 * (baixando ou carregado; o `loadScript` só tira da página o que falha).
 */
function isCollecting(): boolean {
  return (
    readDeviceId() !== undefined || document.querySelector(`script[src="${SECURITY_URL}"]`) !== null
  )
}

/**
 * A identificação do aparelho para o pagamento (spec do checkout, Servidor 5): o script de
 * segurança do Mercado Pago (`loadScript`), baixado só no cliente, só pelos painéis do
 * Pagamento e uma vez por página (outra coleta poderia trocar a identificação). Para o
 * `loadScript`, carregar é o script estar na página, não a identificação existir: ele a
 * cria depois de colher os dados do aparelho, às vezes depois do `load`. Por isso devolve
 * quem a lê na hora de pagar. Falhou, atrasou ou ainda não existe → `undefined`: o
 * pagamento nunca espera por ela. O script que falhou é baixado de novo pelo próximo
 * painel; o atrasado fica na página, e o que ele criar ao chegar é lido.
 */
export function useDeviceId(): () => string | undefined {
  useEffect(() => {
    loadScript(SECURITY_URL, isCollecting).catch(() => undefined)
  }, [])
  return readDeviceId
}
