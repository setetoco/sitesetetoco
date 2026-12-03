'use client'

import { useCallback, useEffect, useRef } from 'react'

import { loadScript, SCRIPT_TIMEOUT_MS } from './loadScript'

/** O script oficial da Cloudflare, com o widget desenhado só quando pedido (`render`). */
const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'

/**
 * O prazo de uma tentativa (o script e o desafio): pendurada, ela acaba sem token. Não
 * corre enquanto o cliente resolve um desafio com interação (o tempo desse é da Cloudflare).
 */
const TOKEN_TIMEOUT_MS = SCRIPT_TIMEOUT_MS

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
      'before-interactive-callback': () => void
      'after-interactive-callback': () => void
    },
  ) => string | undefined
  execute: (widget: string) => void
  remove: (widget: string) => void
}

/**
 * O que uma tentativa dá: o token, ou por que não há um. `blocked`: a verificação não
 * carregou (o script falhou ou não chegou no prazo: bloqueador, firewall, sem conexão);
 * `failed`: carregou, mas o desafio deu erro, esgotou o tempo ou não respondeu.
 */
type TurnstileResult = { token: string } | { token: null; reason: 'blocked' | 'failed' }

declare global {
  interface Window {
    turnstile?: TurnstileApi
  }
}

/** A API do Turnstile: a que já está na página, ou a do script oficial (`loadScript`). */
const loadTurnstile = () => loadScript(SCRIPT_URL, () => window.turnstile)

/**
 * Anti-robô da Cloudflare no navegador (spec do checkout, Servidor 2 e "Telas" 15): o
 * script oficial, sem pacote, carregado ao montar. `getToken` pede um token novo a cada
 * tentativa de pagar (o da Cloudflare vale uma vez só e por 5 min): um widget em modo de
 * execução sob pedido, invisível salvo se a Cloudflare exigir interação, que sai da
 * página ao dar o token. Script fora do ar, erro ou tempo esgotado → sem token (nada é
 * enviado); sem resposta em 30 s (script ou desafio pendurado) → sem token também, para
 * a tela nunca ficar esperando. Se a Cloudflare pedir interação, esse prazo para enquanto
 * o cliente resolve (quem esgota o tempo ali é ela, pelo `timeout-callback`) e recomeça,
 * inteiro, quando a interação acaba. Sem token, a tentativa diz o motivo (`TurnstileResult`):
 * a tela diz ao cliente o que fazer quando a verificação nem carregou. Recebe só a
 * chave pública.
 *
 * `container`: o lugar do widget na tela (perto do botão de pagar), onde a Cloudflare
 * mostra o desafio quando precisa de interação.
 */
export function useTurnstile(siteKey: string) {
  const container = useRef<HTMLDivElement>(null)

  // Adianta o script; se falhar, a tentativa de pagar carrega de novo e diz o motivo.
  useEffect(() => {
    loadTurnstile().catch(() => undefined)
  }, [])

  const getToken = useCallback(
    () =>
      new Promise<TurnstileResult>((resolve) => {
        let turnstile: TurnstileApi | undefined
        let widget: string | undefined
        let settled = false
        let deadline: ReturnType<typeof setTimeout> | undefined
        const finish = (token: string | null) => {
          if (settled) return
          settled = true
          clearTimeout(deadline)
          // Sem a API até aqui, a verificação não carregou.
          resolve(token ? { token } : { token: null, reason: turnstile ? 'failed' : 'blocked' })
          // Depois de o `render` devolver o id (o retorno pode chegar dentro dele).
          queueMicrotask(() => {
            if (widget !== undefined) turnstile?.remove(widget)
          })
        }
        const startDeadline = () => {
          clearTimeout(deadline)
          if (!settled) deadline = setTimeout(() => finish(null), TOKEN_TIMEOUT_MS)
        }
        startDeadline()
        loadTurnstile().then(
          (api) => {
            turnstile = api
            const element = container.current
            // Fora do prazo (o script chegou tarde) ou sem lugar na tela: nenhum widget.
            if (settled || !element) return finish(null)
            try {
              widget = api.render(element, {
                sitekey: siteKey,
                execution: 'execute',
                appearance: 'interaction-only',
                retry: 'never',
                callback: (token) => finish(token),
                'error-callback': () => finish(null),
                'timeout-callback': () => finish(null),
                'before-interactive-callback': () => clearTimeout(deadline),
                'after-interactive-callback': startDeadline,
              })
              if (widget === undefined) finish(null)
              else api.execute(widget)
            } catch {
              finish(null)
            }
          },
          () => finish(null),
        )
      }),
    [siteKey],
  )

  return { getToken, container }
}
