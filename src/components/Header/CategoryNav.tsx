'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import * as React from 'react'

import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { envOf } from '@/lib/example'
import type { Header } from '@/payload-types'
import { cn } from '@/utilities/cn'
import type { NavCategory } from '@/lib/catalog/getCategories'

import { institutionalOf, MegaMenu, type Submenu, submenuOf } from './MegaMenu'

type Props = {
  categories: NavCategory[]
  megaMenus: Header['megaMenus']
  institutional: Header['institutional']
  isProduction: boolean
}

/** Tempo para o mouse atravessar o vão até o painel sem ele fechar (o do protótipo). */
const HOVER_CLOSE_MS = 180

/**
 * Item do menu (`.cat-link`): sublinhado dourado que cresce no hover, no foco
 * e com o painel aberto; altura inteira da faixa (46 px, alvo folgado). A
 * categoria aberta (`aria-current`) fica com o sublinhado fixo e o peso mais
 * forte: o estado não depende só da cor.
 */
const itemLink =
  'relative flex h-full items-center gap-1.5 px-4 text-sm font-medio text-texto-primario no-underline after:absolute after:inset-x-4 after:bottom-0 after:h-0.5 after:origin-left after:scale-x-0 after:bg-acao-destaque-forte after:transicao-suave hover:text-texto-primario hover:after:scale-x-100 focus-visible:after:scale-x-100 aria-expanded:after:scale-x-100 aria-[current=page]:font-semiforte aria-[current=page]:after:scale-x-100'

type Item = { key: string; label: string; current: boolean } & (
  { href: string; submenu: null } | { href?: undefined; submenu: Submenu }
)

/**
 * Menu de categorias (`.cat-nav` de home.html), só a partir de `lg` (no
 * celular as categorias ficam na gaveta). Mora dentro da linha presa do
 * cabeçalho, então os dois ficam presos juntos. Categoria com submenu visível
 * vira botão que abre o painel (mouse por cima, clique ou teclado); sem
 * submenu, link para a página dela. Um painel por vez; Esc fecha e devolve o
 * foco ao botão; o foco ou o clique fora também fecham. A categoria aberta
 * (`/categoria/<slug>`, com ou sem filtros) leva `aria-current="page"`: no
 * link ou, com submenu, no próprio botão (atributo global do ARIA; o leitor
 * diz "página atual" junto do nome, e o teclado segue igual).
 */
export function CategoryNav({ categories, megaMenus, institutional, isProduction }: Props) {
  const env = envOf(isProduction)
  const baseId = React.useId()
  const navRef = React.useRef<HTMLElement>(null)
  const closeTimer = React.useRef<ReturnType<typeof setTimeout>>(undefined)
  const openedByHover = React.useRef(false)
  const [openKey, setOpenKey] = React.useState<string | null>(null)
  const pathname = usePathname()

  const items: Item[] = categories.map((category) => {
    const key = String(category.id)
    const label = category.title
    const current = pathname === category.href
    const submenu = submenuOf(category.id, megaMenus, env)
    return submenu
      ? { key, label, current, submenu }
      : { key, label, current, href: category.href, submenu: null }
  })
  const extra = institutionalOf(institutional, env)
  if (extra) {
    items.push({ key: 'institucional', label: extra.label, current: false, submenu: extra })
  }

  const close = React.useCallback(() => {
    clearTimeout(closeTimer.current)
    openedByHover.current = false
    setOpenKey(null)
  }, [])

  const open = (key: string, byHover: boolean) => {
    clearTimeout(closeTimer.current)
    openedByHover.current = byHover
    setOpenKey(key)
  }

  React.useEffect(() => {
    if (openKey === null) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      const focusInside = navRef.current?.contains(document.activeElement)
      close()
      if (focusInside) document.getElementById(`${baseId}-botao-${openKey}`)?.focus()
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!navRef.current?.contains(event.target as Node)) close()
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('pointerdown', onPointerDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('pointerdown', onPointerDown)
    }
  }, [openKey, close, baseId])

  React.useEffect(() => () => clearTimeout(closeTimer.current), [])

  // Sem dados, sem faixa vazia (docs/04-frontend/marca.md, Identidade 9: sem dado real, o bloco some).
  if (items.length === 0) return null

  return (
    <nav
      ref={navRef}
      aria-label="Categorias"
      className="hidden h-altura-menu-categorias border-b border-borda-padrao bg-superficie-cartao text-texto-primario foco-claro lg:block"
    >
      {/* Os painéis se ancoram aqui: todos abrem alinhados, na largura da loja. */}
      <ul className="relative mx-auto flex h-full max-w-loja items-stretch justify-between px-5">
        {items.map((item) => {
          const { key, label } = item
          const ariaCurrent = item.current ? ('page' as const) : undefined
          if (!item.submenu) {
            return (
              <li key={key} className="flex">
                <Link href={item.href} aria-current={ariaCurrent} className={itemLink}>
                  {label}
                </Link>
              </li>
            )
          }
          const { submenu } = item
          const isOpen = openKey === key
          const panelId = `${baseId}-painel-${key}`
          return (
            <li
              key={key}
              className="flex"
              onPointerEnter={(event) => {
                if (event.pointerType !== 'mouse') return
                // Voltou antes do prazo: cancela o fechamento. Já aberto (clique ou
                // teclado), passar por cima não vira "aberto pelo mouse".
                clearTimeout(closeTimer.current)
                if (!isOpen) open(key, true)
              }}
              onPointerLeave={(event) => {
                if (event.pointerType !== 'mouse' || !openedByHover.current) return
                clearTimeout(closeTimer.current)
                closeTimer.current = setTimeout(close, HOVER_CLOSE_MS)
              }}
              onBlur={(event) => {
                const next = event.relatedTarget
                if (isOpen && next && !event.currentTarget.contains(next)) close()
              }}
            >
              <Button
                id={`${baseId}-botao-${key}`}
                variant="link"
                size="clear"
                aria-expanded={isOpen}
                aria-controls={panelId}
                aria-current={ariaCurrent}
                className={itemLink}
                onClick={() => {
                  // Aberto pelo mouse, o clique fixa o painel; aberto pelo clique, fecha.
                  if (isOpen && !openedByHover.current) return close()
                  open(key, false)
                }}
              >
                {label}
                <Icon
                  name="chevronDown"
                  className={cn('opacity-50 transicao-suave', isOpen && 'rotate-180')}
                />
              </Button>
              <MegaMenu
                id={panelId}
                label={label}
                submenu={submenu}
                open={isOpen}
                onNavigate={close}
              />
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
