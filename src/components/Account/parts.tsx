'use client'

import Link from 'next/link'
import React, { forwardRef } from 'react'

import { PENDING_LABEL } from '@/components/ui/button'
import { cn } from '@/utilities/cn'

/** O nível do título do formulário: a página avulsa é o `h1`; no checkout, abaixo do da etapa. */
export type TitleLevel = 'h1' | 'h2' | 'h3'

const TITLE_CLASS = {
  h1: 'font-display text-2xl font-semiforte leading-titulo text-texto-primario md:text-3xl',
  h2: 'font-display text-xl font-semiforte leading-titulo text-texto-primario',
  h3: 'font-display text-lg font-semiforte leading-titulo text-texto-primario',
} as const

/** Título do formulário da conta; recebe o foco quando a tela troca (o leitor o lê). */
export const AccountTitle = forwardRef<
  HTMLHeadingElement,
  { as: TitleLevel; children: React.ReactNode; className?: string; id?: string }
>(function AccountTitle({ as: Tag, children, className, id }, ref) {
  return (
    <Tag ref={ref} id={id} tabIndex={-1} className={cn(TITLE_CLASS[Tag], className)}>
      {children}
    </Tag>
  )
})

/**
 * Para onde leva um link entre as telas da conta: outra página (`href`, a página avulsa) ou outra
 * vista no mesmo lugar (`onClick`, o bloco da conta no checkout).
 */
export type AccountLink = { href: string } | { onClick: () => void }

const LINK_CLASS =
  'inline-flex min-h-11 items-center font-semiforte text-acao-primaria underline underline-offset-4 hover:text-acao-primaria-hover'

export function AccountLinkTo({ to, children }: { to: AccountLink; children: React.ReactNode }) {
  if ('href' in to)
    return (
      <Link href={to.href} className={LINK_CLASS}>
        {children}
      </Link>
    )
  return (
    <button type="button" onClick={to.onClick} className={cn(LINK_CLASS, 'cursor-pointer')}>
      {children}
    </button>
  )
}

/**
 * A resposta do servidor que não é de um campo: região viva desde o 1º render (Formulários 6).
 * `pending`: o envio em andamento, só para o leitor de tela. O botão troca o texto por
 * "Enviando…", mas o leitor não relê o botão que já tem o foco; quem vê já tem o botão.
 */
export function AccountStatus({
  message,
  tone = 'error',
  id,
  pending = false,
}: {
  message: string
  tone?: 'error' | 'info'
  id?: string
  pending?: boolean
}) {
  return (
    <p
      id={id}
      role="status"
      className={cn(
        'wrap-anywhere text-sm',
        tone === 'error' ? 'text-feedback-erro-texto' : 'text-texto-secundario',
      )}
    >
      {message || (pending ? <span className="sr-only">{PENDING_LABEL}</span> : null)}
    </p>
  )
}
