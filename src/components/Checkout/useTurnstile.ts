'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

import { loadScript, SCRIPT_TIMEOUT_MS } from './loadScript'
import type { TurnstileAction } from '@/lib/turnstilePublic'

/** O script oficial da Cloudflare, com o widget desenhado só quando pedido (`render`). */
const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'

/** O prazo de uma tentativa (o script e o desafio), fora da interação: pendurada, ela acaba sem token. */
const TOKEN_TIMEOUT_MS = SCRIPT_TIMEOUT_MS

/** O teto de um desafio com interação: a validade de um token da Cloudflare (5 min). */
const INTERACTIVE_TIMEOUT_MS = 300_000

/** A largura do desafio normal da Cloudflare; o compacto tem 150 px (e é mais alto). */
const NORMAL_WIDGET_WIDTH = 300

/**
 * O tamanho do desafio que cabe no lugar do widget: o compacto onde o normal estouraria para o
 * lado (o cartão do formulário num celular de 320 px). Mede quem contém o lugar, sem as margens
 * de dentro; sem medida (ainda sem desenho), o normal.
 */
function widgetSize(place: HTMLElement): 'normal' | 'compact' {
  const around = place.parentElement
  if (!around) return 'normal'
  const style = getComputedStyle(around)
  const padding = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0)
  const room = around.clientWidth - padding
  return room > 0 && room < NORMAL_WIDGET_WIDTH ? 'compact' : 'normal'
}

/** A parte da API `window.turnstile` que a loja usa. */
type TurnstileApi = {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string
      action: TurnstileAction
      size: 'normal' | 'compact'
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

/**
 * Devolve o foco a quem pediu a verificação, se ainda serve: um controle da página, na tela, que
 * aceita o foco. Nunca o `body` nem um iframe (o campo seguro de um formulário de fora).
 */
function returnTo(asker: Element | null): boolean {
  if (!(asker instanceof HTMLElement) || asker === document.body) return false
  if (asker instanceof HTMLIFrameElement || !asker.isConnected) return false
  asker.focus()
  return document.activeElement === asker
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
 * (`left`), com ou sem interação. O widget que sai com o foco dentro (quem resolveu o desafio)
 * devolve o foco a quem pediu a tentativa, ou, se ele não serve mais, ao painel em volta. Sem token, a tentativa diz o motivo (`TurnstileResult`):
 * a tela diz ao cliente o que fazer quando a verificação nem carregou. Recebe só a
 * chave pública.
 *
 * `container`: o lugar do widget na tela (perto do botão de pagar), onde a Cloudflare
 * mostra o desafio quando precisa de interação, no tamanho que cabe nele (`widgetSize`).
 * `interactive`: a Cloudflare está pedindo a interação agora (a tela avisa a cliente,
 * `TurnstileSlot`).
 */
export function useTurnstile(siteKey: string, action: TurnstileAction) {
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
        // Quem tinha o foco ao pedir (o botão de enviar, ou o campo em que ela deu Enter).
        const asker = document.activeElement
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
            if (widget === undefined) return
            // Quem resolveu o desafio está com o foco dentro dele: o widget que sai o deixaria
            // no `body`. Volta a quem pediu (se já saiu da tela, o foco é de quem a trocou); com o
            // foco em outro lugar, nada se move.
            const place = container.current
            const focusInside = place?.contains(document.activeElement) ?? false
            turnstile?.remove(widget)
            if (!focusInside) return
            if (returnTo(asker)) return
            // Quem pediu não serve (P-2467): ninguém, o `body`, o campo seguro de um formulário de
            // fora (o número do cartão, que reabriria o teclado do celular), ou o botão que saiu ou
            // travou. O foco vai ao painel em volta do desafio, que espera por ele (`tabIndex` -1).
            place?.closest<HTMLElement>('[tabindex="-1"]')?.focus()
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
                // O servidor confere que o passe é deste formulário (P-1721).
                action,
                size: widgetSize(element),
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
    [siteKey, action],
  )

  return { getToken, container, interactive }
}
