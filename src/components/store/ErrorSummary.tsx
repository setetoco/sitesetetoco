'use client'

import React, { useEffect, useId, useLayoutEffect, useRef } from 'react'

import { Icon } from '@/components/ui/icon'
import { cn } from '@/utilities/cn'

type Props = {
  /** Um item por campo com erro, na ordem dos campos na tela. */
  errors: { fieldId: string; message: string }[]
  title?: string
  /**
   * Muda a cada envio (ex.: o `submitCount` do react-hook-form). O resumo
   * recebe o foco uma vez por chave: mudar só os erros, ou o resumo sumir e
   * voltar com a mesma chave (erro no blur), não move o foco. Sem a prop, só
   * a 1ª vez que aparece.
   */
  focusKey?: unknown
  /**
   * O resumo saiu da tela (os erros acabaram) com o foco nele: quem usa diz aonde o foco
   * vai. Sem a prop, o navegador o deixa no `body`.
   */
  onLeave?: () => void
  className?: string
}

/**
 * Leva o foco ao campo (o `focus()` também rola até ele). Sem o campo, ou com um que não
 * aceita o foco (desligado), o link segue o `#`: o navegador rola até ele.
 */
function focusField(event: React.MouseEvent<HTMLAnchorElement>, fieldId: string) {
  const field = document.getElementById(fieldId)
  field?.focus()
  if (field && document.activeElement === field) event.preventDefault()
}

/**
 * Resumo de erros no topo do formulário (docs/design.md, Formulários 4).
 * Sem erros, não renderiza nada. O próprio resumo recebe o foco uma vez por
 * `focusKey`, quando está na tela com uma chave ainda não focada (montar já
 * com erros, 1º envio, cada novo envio); nunca ao sumir e voltar com a mesma
 * chave, que seria mover o foco sem envio (WCAG 3.2.2). O leitor de tela diz
 * o título (o nome da região) e a lista; sem `role="alert"`, que repetiria o
 * anúncio do foco.
 */
export function ErrorSummary({
  errors,
  title = 'Corrija os campos marcados:',
  focusKey,
  onLeave,
  className,
}: Props) {
  const ref = useRef<HTMLElement>(null)
  // Última chave que recebeu o foco; o `Symbol()` nunca é igual a uma chave de quem usa.
  const focusedKey = useRef<unknown>(Symbol())
  const titleId = useId()
  const visible = errors.length > 0

  useEffect(() => {
    // Sem erros a chave não é gravada: o erro que chegar depois ainda recebe o foco.
    if (!visible || focusedKey.current === focusKey) return
    focusedKey.current = focusKey
    ref.current?.focus()
  }, [visible, focusKey])

  // O foco está no resumo (nele ou num link): o React não avisa do `blur` de quem sai da tela.
  const focusInside = useRef(false)
  const leave = useRef(onLeave)
  // Antes do efeito abaixo, na mesma rodada: ele chama o `onLeave` deste desenho.
  useLayoutEffect(() => {
    leave.current = onLeave
  })
  // Antes da pintura: o foco não chega a ser visto no `body`.
  useLayoutEffect(() => {
    if (visible || !focusInside.current) return
    focusInside.current = false
    leave.current?.()
  }, [visible])

  if (!visible) return null
  return (
    <section
      ref={ref}
      tabIndex={-1}
      aria-labelledby={titleId}
      onFocus={() => {
        focusInside.current = true
      }}
      onBlur={() => {
        focusInside.current = false
      }}
      className={cn(
        'rounded-controle border border-feedback-erro-texto bg-feedback-erro-fundo px-4 py-3 text-feedback-erro-texto',
        className,
      )}
    >
      <h2 id={titleId} className="flex items-start gap-1.5 font-texto text-sm font-semiforte">
        <Icon name="alert" className="mt-0.5 shrink-0" />
        <span>{title}</span>
      </h2>
      <ul className="mt-1 flex flex-col">
        {errors.map(({ fieldId, message }) => (
          <li key={fieldId}>
            <a
              href={`#${fieldId}`}
              onClick={(event) => focusField(event, fieldId)}
              className="inline-flex min-h-11 items-center text-sm underline underline-offset-4"
            >
              {message}
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}
