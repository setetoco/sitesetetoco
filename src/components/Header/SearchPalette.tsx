'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import * as React from 'react'

import { ExampleSeal } from '@/components/store/ExampleSeal'
import { Price } from '@/components/store/Price'
import { StoreImage } from '@/components/store/StoreImage'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Icon } from '@/components/ui/icon'
import { envOf, isVisible } from '@/lib/example'
import { formatCount } from '@/lib/locale'
import { productHref } from '@/lib/product/href'
import type { SearchSuggestions } from '@/lib/search/suggestions'
import { isSearch, MAX_QUERY_CHARS } from '@/lib/search/terms'
import type { Header } from '@/payload-types'

import { kbd } from './styles'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  suggestions: Header['searchSuggestions']
  isProduction: boolean
}

/** Onde a pessoa está digitando: ali o Ctrl/⌘+K fica com o campo (como o protótipo). */
function isTyping(el: Element | null) {
  return (
    el instanceof HTMLElement &&
    (/^(?:INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable)
  )
}

/**
 * 200 ms sem digitar, e só quando a /shop buscaria (`isSearch`: alguma palavra
 * que conta): "de", "para" ou uma letra solta não pedem nada nem dizem "Nada
 * encontrado", e o Enter nelas lista todos os produtos, como a página.
 */
const DEBOUNCE_MS = 200

const shopHref = (query: string) => `/shop?q=${encodeURIComponent(query)}`

/**
 * "Ver 1 resultado" · "Ver todos os 12 resultados". Sem número enquanto a lista
 * ainda é do termo anterior: o link já leva ao termo novo, não promete o N velho.
 */
const seeAll = (total: number | null) =>
  total === null
    ? 'Ver todos os resultados'
    : total === 1
      ? 'Ver 1 resultado'
      : `Ver todos os ${formatCount(total)} resultados`

/** Com o termo: a mesma contagem para outro termo ainda muda o texto (a região viva só fala se mudar). */
const announce = (total: number, term: string) =>
  `${total === 1 ? '1 produto encontrado' : `${formatCount(total)} produtos encontrados`} para '${term}'`

/** `.palette .empty` do protótipo (mesma frase da página de resultados). */
const notFoundTitle = (term: string) => `Nada encontrado para '${term}'.`
const NOT_FOUND_HINT = 'Tente outra palavra ou navegue pelas categorias.'

/** A resposta guarda o termo que a pediu: "Nada encontrado" só vale para o termo atual. */
type Answer = SearchSuggestions & { term: string }

/** Chip de sugestão (`.palette .chip`): 34 px na tela, alvo de 44 px pelo `::after`. */
const chip =
  'relative rounded-pill bg-superficie-elevada px-3.5 py-1.75 text-sm font-regular text-texto-primario no-underline hover:bg-borda-padrao hover:text-texto-primario after:absolute after:inset-x-0 after:-inset-y-1.25'

/**
 * Paleta de busca (`.palette` de home.html) sobre `ui/dialog`: foco preso, fundo
 * inerte, Esc fecha e o foco volta a quem abriu (botão do cabeçalho, campo do
 * celular ou o atalho Ctrl/⌘+K). No celular ocupa a tela inteira, com "Fechar busca"
 * (falha da auditoria). Campo vazio: sugestões do painel (só com `isVisible`).
 *
 * Resultados ao vivo (combobox com listbox do WAI-ARIA): com termo que é busca
 * (`isSearch`), 200 ms sem digitar, pede `/busca/sugestoes` e cancela o pedido anterior (uma
 * resposta velha nunca cobre a nova). Setas mudam a opção ativa e dão a volta
 * (como o protótipo); Enter abre o produto ativo, ou, sem ativo, leva a
 * /shop?q=…. `total: 0` para o termo atual: "Nada encontrado para '…'" (como o
 * protótipo). Erro de rede: a lista some e o Enter continua indo à /shop.
 */
export function SearchPalette({ open, onOpenChange, suggestions, isProduction }: Props) {
  const router = useRouter()
  const inputId = React.useId()
  const listId = `${inputId}-resultados`
  const listLabelId = `${inputId}-produtos`
  const optionId = (index: number) => `${inputId}-opcao-${index}`
  const returnFocus = React.useRef<HTMLElement | null>(null)
  const [query, setQuery] = React.useState('')
  const [answer, setAnswer] = React.useState<Answer | null>(null)
  const [active, setActive] = React.useState(-1)

  const term = query.trim()
  const searching = isSearch(term)
  // Enquanto o próximo pedido não volta, a lista anterior fica (sem piscar a cada letra).
  const results = searching && answer !== null && answer.items.length > 0 ? answer : null
  const expanded = results !== null
  // Só quando a resposta do termo que está no campo diz zero (nunca esperando, nunca por erro).
  const notFound = searching && answer?.term === term && answer.total === 0

  React.useEffect(() => {
    if (!searching) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/busca/sugestoes?q=${encodeURIComponent(term)}`, {
          signal: controller.signal,
        })
        if (!response.ok) throw new Error(`sugestões: ${response.status}`)
        const body = (await response.json()) as SearchSuggestions
        // Cancelado enquanto o corpo era lido: já há um pedido mais novo.
        if (controller.signal.aborted) return
        setAnswer({ ...body, term })
        setActive(-1)
      } catch {
        // Cancelado: já há um pedido mais novo. Falha: a lista some e o Enter vai à /shop.
        if (controller.signal.aborted) return
        setAnswer(null)
        setActive(-1)
      }
    }, DEBOUNCE_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [term, searching])

  /** Fechar zera a busca: reabrir começa do campo vazio, e o pedido pendente é cancelado. */
  const setOpen = (next: boolean) => {
    if (!next) {
      setQuery('')
      setAnswer(null)
      setActive(-1)
    }
    onOpenChange(next)
  }

  React.useEffect(() => {
    if (open) return
    // Ctrl+K (Windows/Linux) ou ⌘+K (Mac), como o protótipo; a tecla única "/" saiu
    // (WCAG 2.1.4). Com Alt ou Shift junto é outro atalho, não este. Modificador
    // primeiro e `key?.`: o autopreenchimento do Chrome dispara keydown sem `key`.
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key?.toLowerCase() !== 'k') return
      if (event.altKey || event.shiftKey || (event.ctrlKey && event.metaKey)) return
      if (isTyping(document.activeElement) || isTyping(event.target as Element | null)) return
      // Uma camada por vez: com gaveta ou painel aberto (foco dentro), o atalho não abre a paleta.
      if (document.activeElement?.closest('[role="dialog"]')) return
      // Segura o Ctrl/⌘+K do próprio navegador (barra de endereço).
      event.preventDefault()
      onOpenChange(true)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, onOpenChange])

  const search = (value: string) => {
    const trimmed = value.trim()
    if (!trimmed) return
    router.push(shopHref(trimmed))
    setOpen(false)
  }

  const openProduct = (slug: string) => {
    router.push(productHref(slug))
    setOpen(false)
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (!results || event.nativeEvent.isComposing) return
    const count = results.items.length
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      // ↑ sem opção ativa vai à última (padrão combobox do WAI-ARIA); nas pontas, dão a volta.
      const next =
        event.key === 'ArrowDown' ? (active + 1) % count : active <= 0 ? count - 1 : active - 1
      setActive(next)
      document.getElementById(optionId(next))?.scrollIntoView?.({ block: 'nearest' })
    } else if (event.key === 'Enter' && active >= 0) {
      // Sem opção ativa, o Enter segue para o formulário (/shop?q=…).
      event.preventDefault()
      openProduct(results.items[active]!.slug)
    }
  }

  const env = envOf(isProduction)
  const showSuggestions = isVisible(suggestions?.isExample, env)
  const groups =
    showSuggestions && term === ''
      ? [
          // Um grupo só: o painel não sabe o que cada cliente buscou (decisão do dono, 09/12/2026).
          { id: 'sugestoes', label: 'Sugestões', terms: suggestions?.terms ?? [] },
        ].filter((group) => group.terms.length > 0)
      : []

  return (
    <Dialog open={open} onOpenChange={setOpen}>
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
        className="top-0 left-0 flex h-dvh max-h-dvh w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-0 bg-superficie-cartao p-0 text-texto-primario sm:max-w-none lg:top-[9dvh] lg:left-1/2 lg:h-auto lg:max-h-[76dvh] lg:w-160 lg:-translate-x-1/2 lg:rounded-cartao lg:border lg:border-borda-padrao"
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
            role="combobox"
            aria-expanded={expanded}
            aria-controls={expanded ? listId : undefined}
            aria-activedescendant={expanded && active >= 0 ? optionId(active) : undefined}
            aria-autocomplete="list"
            autoComplete="off"
            enterKeyHint="search"
            maxLength={MAX_QUERY_CHARS}
            value={query}
            onChange={(event) => {
              const next = event.target.value
              setQuery(next)
              setActive(-1)
              // Sem busca não há pedido: a resposta antiga não pode voltar com a próxima letra.
              if (!isSearch(next)) setAnswer(null)
            }}
            onKeyDown={onKeyDown}
            placeholder="O que você procura hoje?"
            // `sem-limpar-nativo`: sem o "×" do navegador colado no "Fechar busca" (um ícone, uma ação).
            className="sem-limpar-nativo min-h-11 min-w-0 flex-1 rounded-controle bg-transparent px-2 text-base text-texto-primario placeholder:text-texto-secundario"
          />
          <Button
            variant="link"
            size="clear"
            aria-label="Fechar busca"
            onClick={() => setOpen(false)}
            className="size-11 shrink-0 rounded-controle text-texto-secundario no-underline hover:bg-superficie-elevada hover:text-texto-primario"
          >
            <Icon name="close" size="md" />
          </Button>
        </form>

        {results ? (
          <div className="overflow-y-auto overscroll-contain p-2.5">
            <p
              id={listLabelId}
              className="px-2.5 pt-2.5 pb-1.5 text-xs font-semiforte tracking-marcador text-texto-secundario uppercase"
            >
              Produtos
            </p>
            <ul id={listId} role="listbox" aria-labelledby={listLabelId}>
              {results.items.map((item, index) => (
                // Opção do listbox: o foco fica no campo (`aria-activedescendant`); o toque abre.
                <li
                  key={item.slug}
                  id={optionId(index)}
                  role="option"
                  aria-selected={index === active}
                  onClick={() => openProduct(item.slug)}
                  // Ativa = fundo do protótipo + anel `foco` (o foco real fica no campo, WCAG 2.4.7).
                  className="flex min-h-11 cursor-pointer items-center gap-3 rounded-controle p-2.5 hover:bg-superficie-elevada aria-selected:bg-superficie-elevada aria-selected:outline-2 aria-selected:-outline-offset-2 aria-selected:outline-foco"
                >
                  <div aria-hidden className="w-11 shrink-0 overflow-hidden rounded-miudo">
                    <StoreImage
                      usage="cartThumb"
                      image={item.image}
                      fallbackLabel={item.title}
                      fallbackIcon={item.categoryIcon}
                    />
                  </div>
                  {/* `.info` do protótipo: coluna abaixo de `sm` (o nome tem a largura toda e o
                      preço fica embaixo); a partir de `sm`, preço à direita. `break-words`: nome
                      com palavra comprida quebra em vez de dar rolagem lateral. */}
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:items-center sm:gap-3">
                    <span className="min-w-0 text-sm font-medio break-words sm:flex-1">
                      {item.title}
                    </span>
                    <span className="text-sm font-semiforte whitespace-nowrap">
                      {item.priceFrom ? (
                        <span className="text-xs font-regular text-texto-secundario">
                          a partir de{' '}
                        </span>
                      ) : null}
                      <Price cents={item.cents} />
                    </span>
                  </span>
                </li>
              ))}
            </ul>
            <Button
              asChild
              variant="link"
              size="clear"
              className="mt-1 flex min-h-11 items-center rounded-controle px-2.5 text-sm font-semiforte"
            >
              <Link href={shopHref(term)} onClick={() => setOpen(false)}>
                {seeAll(results.term === term ? results.total : null)}
              </Link>
            </Button>
          </div>
        ) : notFound ? (
          <p className="wrap-anywhere p-7 text-center text-sm text-texto-secundario">
            {notFoundTitle(term)}
            <br />
            {NOT_FOUND_HINT}
          </p>
        ) : groups.length > 0 ? (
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

        {/* Só o que chegou depois da pausa (nunca a cada letra): a contagem ou o "Nada encontrado". */}
        <p role="status" className="sr-only">
          {results
            ? announce(results.total, results.term)
            : notFound
              ? `${notFoundTitle(term)} ${NOT_FOUND_HINT}`
              : ''}
        </p>

        <div
          aria-hidden
          className="mt-auto hidden gap-4 border-t border-borda-padrao px-4.5 py-2.5 text-xs text-texto-secundario lg:flex"
        >
          <span className="flex items-center gap-1.5">
            <kbd className={kbd}>↑</kbd>
            <kbd className={kbd}>↓</kbd> navegar
          </span>
          <span className="flex items-center gap-1.5">
            <kbd className={kbd}>↵</kbd> abrir
          </span>
          <span className="flex items-center gap-1.5">
            <kbd className={kbd}>esc</kbd> fechar
          </span>
        </div>
      </DialogContent>
    </Dialog>
  )
}
