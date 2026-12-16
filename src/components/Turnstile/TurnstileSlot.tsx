import type { RefObject } from 'react'

/** Quando a Cloudflare pede um clique. Texto do dono (lote da parte 6, D-0058; P-1723). */
export const TURNSTILE_INTERACTIVE = 'Para continuar, confirme que você não é um robô.'

/**
 * O lugar do anti-robô perto do botão de enviar: o widget da Cloudflare (`container`), que só
 * aparece quando ela pede interação, e acima dele a frase que diz o que fazer. A frase fica numa
 * região viva que já existe na tela (escondida fora da interação, fora do fluxo), para o leitor de
 * tela anunciá-la quando o desafio aparece; sem interação, nada ocupa espaço. O widget invisível
 * já põe a moldura dele no lugar antes de qualquer desafio: fora do fluxo (`absolute`) até a
 * Cloudflare pedir interação, ele não ganha o espaço entre os campos do formulário e o botão não
 * pula (visto no cadastro e no "esqueci a senha", parte 6).
 */
export function TurnstileSlot({
  container,
  interactive,
}: {
  container: RefObject<HTMLDivElement | null>
  interactive: boolean
}) {
  return (
    <>
      <p role="status" className={interactive ? 'text-sm text-texto-secundario' : 'sr-only'}>
        {interactive ? TURNSTILE_INTERACTIVE : ''}
      </p>
      <div ref={container} className={interactive ? 'empty:hidden' : 'absolute empty:hidden'} />
    </>
  )
}
