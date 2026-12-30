'use client'

import { useCallback } from 'react'

import { useTurnstile } from '@/components/Checkout/useTurnstile'
import { TURNSTILE_TEST_SITE_KEY, type TurnstileAction } from '@/lib/turnstilePublic'
import { BLOCKED, ROBOT } from '@/lib/turnstileMessages'

/**
 * A chave pública do Turnstile, posta no código do navegador no build (`NEXT_PUBLIC_*`; as telas
 * de conta e o contato podem ser estáticas, sem servidor para passar a da subida). Fora de
 * produção, sem ela, a de teste da Cloudflare; na loja no ar, a subida exige a real e recusa build
 * feito com outro valor (`builtPublicValues`, src/lib/startup/readyToServe.ts).
 */
const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || TURNSTILE_TEST_SITE_KEY

/** O token para mandar, ou o texto para a cliente (`null`: a tela saiu, nada a dizer). */
type HumanToken = { token: string } | { token: null; message: string | null }

/**
 * O anti-robô dos formulários que mandam e-mail (decisão 7 da parte 6): um token novo do
 * Turnstile a cada envio (`useTurnstile`, o mesmo do pagamento), invisível salvo se a Cloudflare
 * pedir interação. Sem token, o texto do que houve: a verificação nem carregou (`BLOCKED`) ou
 * não passou (`ROBOT`). `container`: o lugar do widget, perto do botão de enviar, onde a
 * Cloudflare mostra o desafio quando precisa (`TurnstileSlot`, com `interactive`). `action`: o
 * formulário, que o servidor confere no passe (P-1721).
 */
export function useHumanToken(action: TurnstileAction) {
  const { getToken, container, interactive } = useTurnstile(SITE_KEY, action)
  const humanToken = useCallback(async (): Promise<HumanToken> => {
    const result = await getToken()
    if (result.token !== null) return { token: result.token }
    if (result.reason === 'left') return { token: null, message: null }
    return { token: null, message: result.reason === 'blocked' ? BLOCKED : ROBOT }
  }, [getToken])
  return { humanToken, container, interactive }
}
