'use client'

import { useRouter } from 'next/navigation'
import * as React from 'react'

import { ExampleSeal } from '@/components/store/ExampleSeal'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Icon } from '@/components/ui/icon'
import { envOf, isVisible } from '@/lib/example'
import type { Header } from '@/payload-types'

import { kbd } from './styles'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  suggestions: Header['searchSuggestions']
  isProduction: boolean
}

/** Onde a pessoa está digitando: ali o "/" é texto, não atalho. */
function isTyping(el: Element | null) {
  return (
    el instanceof HTMLElement &&
    (/^(?:INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable)
  )
}

/** Chip de sugestão (`.palette .chip`): 34 px na tela, alvo de 44 px pelo `::after`. */
const chip =
  'relative rounded-pill bg-superficie-elevada px-3.5 py-1.75 text-sm font-regular text-texto-primario no-underline hover:bg-borda-padrao hover:text-texto-primario after:absolute after:inset-x-0 after:-inset-y-1.25'

/**
 * Paleta de busca (`.palette` de home.html) sobre `ui/dialog`: foco preso, fundo
 * inerte, Esc fecha e o foco volta a quem abriu (botão do cabeçalho, campo do
 * celular ou o atalho "/"). Enter leva a /shop?q=…; a busca completa (com
 * resultados enquanto digita) é da etapa 7. No celular ocupa a tela inteira,
 * com "Fechar busca" (falha da auditoria). Sugestões só com `isVisible`.
 */
export function SearchPalette({ open, onOpenChange, suggestions, isProduction }: Props) {
  const router = useRouter()
  const inputId = React.useId()
  const returnFocus = React.useRef<HTMLElement | null>(null)

  React.useEffect(() => {
    if (open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return
      if (isTyping(document.activeElement) || isTyping(event.target as Element | null)) return
      // Uma camada por vez: com gaveta ou painel aberto (foco dentro), o "/" não abre a paleta.
      if (document.activeElement?.closest('[role="dialog"]')) return
      event.preventDefault()
      onOpenChange(true)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, onOpenChange])

  const search = (term: string) => {
    const query = term.trim()
    if (!query) return
    router.push(`/shop?q=${encodeURIComponent(query)}`)
    onOpenChange(false)
  }

  const env = envOf(isProduction)
  const showSuggestions = isVisible(suggestions?.isExample, env)
  const groups = showSuggestions
    ? [
        { id: 'recentes', label: 'Buscas recentes', terms: suggestions?.recent ?? [] },
        { id: 'populares', label: 'Mais buscados', terms: suggestions?.popular ?? [] },
      ].filter((group) => group.terms.length > 0)
    : []

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        // O foco ainda está em quem abriu: guarda para devolver ao fechar.
        onOpenAutoFocus={() => {
          returnFocus.current = document.activeElement as HTMLElement | null
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          returnFocus.current?.focus()
        }}
        className="top-0 left-0 flex h-dvh max-h-dvh w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-0 bg-superficie-cartao p-0 text-texto-primario sm:max-w-none lg:top-[9vh] lg:left-1/2 lg:h-auto lg:max-h-[76vh] lg:w-160 lg:-translate-x-1/2 lg:rounded-cartao lg:border lg:border-borda-padrao"
      >
        <DialogTitle className="sr-only">Busca de produtos</DialogTitle>
        <form
          role="search"
          onSubmit={(event) => {
            event.preventDefault()
            search(String(new FormData(event.currentTarget).get('q') ?? ''))
          }}
          className="flex items-center gap-1 border-b border-borda-padrao py-2 pr-2 pl-4.5"
        >
          <Icon name="search" size="md" className="text-texto-secundario" />
          <label htmlFor={inputId} className="sr-only">
            Buscar produtos
          </label>
          <input
            id={inputId}
            name="q"
            type="search"
            autoComplete="off"
            enterKeyHint="search"
            placeholder="O que você procura hoje?"
            className="min-h-11 min-w-0 flex-1 rounded-controle bg-transparent px-2 text-base text-texto-primario placeholder:text-texto-secundario"
          />
          <Button
            variant="link"
            size="clear"
            aria-label="Fechar busca"
            onClick={() => onOpenChange(false)}
            className="size-11 shrink-0 rounded-controle text-texto-secundario no-underline hover:bg-superficie-elevada hover:text-texto-primario"
          >
            <Icon name="close" size="md" />
          </Button>
        </form>

        {groups.length > 0 ? (
          <div className="relative overflow-y-auto overscroll-contain p-2.5">
            {groups.map(({ id, label, terms }) => {
              const labelId = `${inputId}-${id}`
              return (
                <React.Fragment key={id}>
                  <p
                    id={labelId}
                    className="px-2.5 pt-2.5 pb-1.5 text-xs font-semiforte tracking-marcador text-texto-secundario uppercase"
                  >
                    {label}
                  </p>
                  <ul
                    aria-labelledby={labelId}
                    className="flex flex-wrap gap-x-2 gap-y-2.5 px-2.5 pt-1 pb-2.5"
                  >
                    {terms.map(({ term }, index) => (
                      <li key={`${term}-${index}`}>
                        <Button
                          variant="link"
                          size="clear"
                          className={chip}
                          onClick={() => search(term)}
                        >
                          {term}
                        </Button>
                      </li>
                    ))}
                  </ul>
                </React.Fragment>
              )
            })}
            <ExampleSeal show={suggestions?.isExample === true} />
          </div>
        ) : null}

        <div
          aria-hidden
          className="mt-auto hidden gap-4 border-t border-borda-padrao px-4.5 py-2.5 text-xs text-texto-secundario lg:flex"
        >
          <span className="flex items-center gap-1.5">
            <kbd className={kbd}>↵</kbd> buscar
          </span>
          <span className="flex items-center gap-1.5">
            <kbd className={kbd}>esc</kbd> fechar
          </span>
        </div>
      </DialogContent>
    </Dialog>
  )
}
