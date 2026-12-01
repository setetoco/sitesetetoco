'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

/** O script oficial da Cloudflare, com o widget desenhado só quando pedido (`render`). */
const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'

/** A parte da API `window.turnstile` que a loja usa. */
type TurnstileApi = {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string
      execution: 'execute'
      appearance: 'interaction-only'
      retry: 'never'
      callback: (token: string) => void
      'error-callback': () => void
      'timeout-callback': () => void
    },
  ) => string | undefined
  execute: (widget: string) => void
  remove: (widget: string) => void
}

declare global {
  interface Window {
    turnstile?: TurnstileApi
  }
}

/**
 * A API do Turnstile: a que já está na página, ou a do script (o que está carregando,
 * ou um novo). Script que não carrega sai da página: a próxima tentativa carrega de novo.
 */
function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile)
  return new Promise((resolve, reject) => {
    const script =
      document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT_URL}"]`) ??
      Object.assign(document.createElement('script'), { src: SCRIPT_URL, async: true })
    script.addEventListener('load', () =>
      window.turnstile ? resolve(window.turnstile) : reject(new Error('turnstile')),
    )
    script.addEventListener('error', () => {
      script.remove()
      reject(new Error('turnstile'))
    })
    if (!script.isConnected) document.head.append(script)
  })
}

/**
 * Anti-robô da Cloudflare no navegador (spec do checkout, Servidor 2 e "Telas" 15): o
 * script oficial, sem pacote, carregado ao montar. `getToken` pede um token novo a cada
 * tentativa de pagar (o da Cloudflare vale uma vez só e por 5 min): um widget em modo de
 * execução sob pedido, invisível salvo se a Cloudflare exigir interação, que sai da
 * página ao dar o token. Script fora do ar, erro ou tempo esgotado → `null` (nada é
 * enviado); `failed` diz que o script não carregou. Recebe só a chave pública.
 *
 * `container`: o lugar do widget na tela (perto do botão de pagar), onde a Cloudflare
 * mostra o desafio quando precisa de interação.
 */
export function useTurnstile(siteKey: string) {
  const [failed, setFailed] = useState(false)
  const container = useRef<HTMLDivElement>(null)

  useEffect(() => {
    loadTurnstile().then(
      () => setFailed(false),
      () => setFailed(true),
    )
  }, [])

  const getToken = useCallback(async (): Promise<string | null> => {
    let turnstile: TurnstileApi
    try {
      turnstile = await loadTurnstile()
    } catch {
      setFailed(true)
      return null
    }
    setFailed(false)
    const element = container.current
    if (!element) return null
    return new Promise((resolve) => {
      let widget: string | undefined
      let settled = false
      const finish = (token: string | null) => {
        if (settled) return
        settled = true
        resolve(token)
        // Depois de o `render` devolver o id (o retorno pode chegar dentro dele).
        queueMicrotask(() => {
          if (widget !== undefined) turnstile.remove(widget)
        })
      }
      try {
        widget = turnstile.render(element, {
          sitekey: siteKey,
          execution: 'execute',
          appearance: 'interaction-only',
          retry: 'never',
          callback: (token) => finish(token),
          'error-callback': () => finish(null),
          'timeout-callback': () => finish(null),
        })
        if (widget === undefined) finish(null)
        else turnstile.execute(widget)
      } catch {
        finish(null)
      }
    })
  }, [siteKey])

  return { getToken, failed, container }
}
