'use client'

import { useEffect, useRef } from 'react'

/**
 * Quanto depois de sair do campo o erro ainda é "o erro do blur". A conferência do blur é do
 * navegador e chega em milissegundos; a resposta de um servidor (o CEP recusado, a recotação)
 * chega depois disso, e quem a anuncia é a tela dela.
 */
const BLUR_WINDOW_MS = 300

/**
 * Diz ao leitor de tela o erro que entrou quando a cliente saiu do campo: "Rótulo: erro", numa
 * região educada que existe desde o 1º desenho (Formulários 6). Sem isto, ela só o descobre ao
 * voltar ao campo. O erro que entra de outro jeito (o envio, que tem o resumo com o foco; uma
 * resposta do servidor) não é dito aqui, e a região esvazia: o texto antigo nunca fica nela.
 *
 * Fica dentro do bloco do campo (`FieldShell`): ouve o foco sair dele e lê o rótulo dele. O
 * texto entra pelo DOM, num efeito: é só para o leitor, e a tela não redesenha por ele.
 */
export function FieldErrorAnnouncer({ error }: { error?: string }) {
  const regionRef = useRef<HTMLSpanElement>(null)
  const leftAt = useRef(Number.NEGATIVE_INFINITY)
  useEffect(() => {
    const block = regionRef.current?.parentElement
    if (!block) return
    const left = () => {
      leftAt.current = performance.now()
    }
    block.addEventListener('focusout', left)
    return () => block.removeEventListener('focusout', left)
  }, [])
  useEffect(() => {
    const region = regionRef.current
    if (!region) return
    const fromBlur = performance.now() - leftAt.current < BLUR_WINDOW_MS
    const label = region.parentElement?.querySelector('label')?.textContent?.trim()
    region.textContent = error && fromBlur ? (label ? `${label}: ${error}` : error) : ''
  }, [error])
  return (
    <span
      ref={regionRef}
      data-slot="field-error-announcer"
      aria-live="polite"
      className="sr-only"
    />
  )
}
