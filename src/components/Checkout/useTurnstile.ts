'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

import { loadScript, SCRIPT_TIMEOUT_MS } from './loadScript'

/** O script oficial da Cloudflare, com o widget desenhado só quando pedido (`render`). */
const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'

/** O prazo de uma tentativa (o script e o desafio), fora da interação: pendurada, ela acaba sem token. */
const TOKEN_TIMEOUT_MS = SCRIPT_TIMEOUT_MS

/** O teto de um desafio com interação: a validade de um token da Cloudflare (5 min). */
const INTERACTIVE_TIMEOUT_MS = 300_000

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
 * `failed`: carregou, mas o desafio deu erro, esgotou o tempo ou não respondeu; `left`: o
 * painel saiu da tela no meio da tentativa (nada a dizer ao cliente: não é uma recusa).
 */
type TurnstileResult = { token: string } | { token: null; reason: 'blocked' | 'failed' | 'left' }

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
 * a tela nunca ficar esperando. Se a Cloudflare pedir interação, o prazo passa a 5 min
 * enquanto o cliente resolve (antes disso, quem esgota o tempo é ela, pelo
 * `timeout-callback`) e volta aos 30 s, inteiros, quando a interação acaba. O painel que
 * sai da tela leva o lugar do widget junto: toda tentativa em curso acaba ali, sem token
 * (`left`), com ou sem interação. Sem token, a tentativa diz o motivo (`TurnstileResult`):
 * a tela diz ao cliente o que fazer quando a verificação nem carregou. Recebe só a
 * chave pública.
 *
 * `container`: o lugar do widget na tela (perto do botão de pagar), onde a Cloudflare
 * mostra o desafio quando precisa de interação. `interactive`: a Cloudflare está pedindo a
 * interação agora (a tela avisa a cliente, `TurnstileSlot`).
 */
export function useTurnstile(siteKey: string) {
  const container = useRef<HTMLDivElement>(null)
  /** O que cada tentativa em curso faz quando o painel sai da tela. */
  const leaving = useRef(new Set<() => void>())
  /** O painel já saiu da tela (a tentativa pedida depois também acaba como `left`). */
  const gone = useRef(false)
  const [interactive, setInteractive] = useState(false)

  useEffect(() => {
    const attempts = leaving.current
    gone.current = false
    return () => {
      gone.current = true
      for (const leave of Array.from(attempts)) leave()
    }
  }, [])

  // Adianta o script; se falhar, a tentativa de pagar carrega de novo e diz o motivo.
  useEffect(() => {
    loadTurnstile().catch(() => undefined)
  }, [])

  const getToken = useCallback(
    () =>
      new Promise<TurnstileResult>((resolve) => {
        // Pedida com o painel já fora da tela (o "Pagar" que esperou o "Gerar código Pix"):
        // nada foi enviado e não há a quem mostrar nada.
        if (gone.current) return resolve({ token: null, reason: 'left' })
        let turnstile: TurnstileApi | undefined
        let widget: string | undefined
        let settled = false
        let deadline: ReturnType<typeof setTimeout> | undefined
        // Sem o lugar do widget na tela, ninguém mais responde a esta tentativa.
        const leave = () => finish(null, 'left')
        const finish = (token: string | null, why?: 'left') => {
          if (settled) return
          settled = true
          clearTimeout(deadline)
          setInteractive(false)
          leaving.current.delete(leave)
          // Sem a API até aqui, a verificação não carregou.
          resolve(
            token ? { token } : { token: null, reason: why ?? (turnstile ? 'failed' : 'blocked') },
          )
          // Depois de o `render` devolver o id (o retorno pode chegar dentro dele).
          queueMicrotask(() => {
            if (widget !== undefined) turnstile?.remove(widget)
          })
        }
        const startDeadline = (interactive: boolean) => {
          clearTimeout(deadline)
          if (settled) return
          deadline = setTimeout(
            () => finish(null),
            interactive ? INTERACTIVE_TIMEOUT_MS : TOKEN_TIMEOUT_MS,
          )
        }
        leaving.current.add(leave)
        startDeadline(false)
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
                'before-interactive-callback': () => {
                  if (settled) return
                  setInteractive(true)
                  startDeadline(true)
                },
                'after-interactive-callback': () => {
                  // Um widget que já acabou não desliga o desafio da tentativa seguinte.
                  if (settled) return
                  setInteractive(false)
                  startDeadline(false)
                },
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

  return { getToken, container, interactive }
}
