'use client'

import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import * as React from 'react'

import { requestSignOut } from '@/components/Account/useSignOut'
import { ACCOUNT_NAV_COPY } from '@/components/AccountNav'
import { ExampleSeal } from '@/components/store/ExampleSeal'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { toast } from '@/components/ui/sonner'
import { brand } from '@/lib/brand'
import { EXAMPLE_ITEM_TOAST, envOf, isExampleOnlyVisible } from '@/lib/example'
import type { Header } from '@/payload-types'
import { useAuth } from '@/providers/Auth'
import { NEW_TAB_NOTICE } from '@/lib/newTab'
import { cn } from '@/utilities/cn'
import type { NavCategory } from '@/lib/catalog/getCategories'

import { institutionalOf, type Submenu, SubmenuColumn, submenuOf } from './MegaMenu'

/** WhatsApp da seção Ajuda: o número real ou o de exemplo (com selo). */
type DrawerWhatsapp = { href: string; isExample: boolean }

type Props = {
  categories: NavCategory[]
  megaMenus: Header['megaMenus']
  institutional: Header['institutional']
  isProduction: boolean
  whatsapp: DrawerWhatsapp | null
  showFavorites: boolean
}

/** A partir de `lg` a gaveta não existe (o menu de categorias assume): fecha se a tela crescer. */
const DESKTOP = '(min-width: 64rem)'

/**
 * Linha da gaveta (`.d-item`): divisória embaixo, alvo de 44 px. O anel de
 * foco fica por dentro (a gaveta rola e cortaria o de fora nas bordas). A
 * categoria aberta (`aria-current`) fica sublinhada e mais forte, não só por cor.
 */
const row =
  'flex min-h-11 w-full items-center justify-start gap-3 rounded-none border-b border-borda-padrao px-4 py-3.25 text-left text-sm font-regular text-texto-primario no-underline hover:text-texto-primario focus-visible:-outline-offset-2 active:bg-superficie-elevada aria-[current=page]:font-semiforte aria-[current=page]:underline aria-[current=page]:decoration-acao-destaque-forte aria-[current=page]:decoration-2 aria-[current=page]:underline-offset-4'

/** Conta e Favoritos (`.drawer-account`): faixa branca com o ícone num disco. */
const accountRow =
  'flex min-h-11 items-center gap-3 border-b border-borda-padrao bg-superficie-cartao p-4 text-sm font-medio text-texto-primario no-underline focus-visible:-outline-offset-2'

const avatar =
  'grid size-9.5 shrink-0 place-items-center rounded-pill bg-superficie-elevada text-acao-primaria'

/** Rótulo de seção (`.sect`): caixa alta pequena. */
const sectionLabel =
  'px-4 pt-3.5 pb-1.5 text-xs font-semiforte tracking-marcador text-texto-secundario uppercase'

type Expandable = { key: string; label: string; submenu: Submenu; current?: boolean }

/**
 * Gaveta do celular (`.drawer` de home.html) sobre `ui/sheet`: foco preso,
 * fundo inerte, Esc e "Fechar menu" fecham e o foco volta ao botão do menu.
 * Categoria com submenu visível abre as subcategorias ali mesmo (uma por
 * vez), com o nome da coluna rotulando a lista; sem submenu, link. Favoritos,
 * WhatsApp de exemplo e as redes do rodapé são exemplo: só no desenvolvimento,
 * com selo. Escolher um link fecha a gaveta; a rota mudando por fora (voltar e
 * avançar do navegador) também. A categoria aberta leva `aria-current="page"`
 * (no link ou no botão do submenu, como no menu do computador). Quem monta
 * precisa de um `Suspense` em volta: `useSearchParams` manda a árvore até ele
 * para o cliente numa rota pré-renderizada.
 */
export function MobileMenu({
  categories,
  megaMenus,
  institutional,
  isProduction,
  whatsapp,
  showFavorites,
}: Props) {
  const { user } = useAuth()
  const router = useRouter()
  const env = envOf(isProduction)
  const baseId = React.useId()
  const [isOpen, setIsOpen] = React.useState(false)
  const [expanded, setExpanded] = React.useState<string | null>(null)

  // Rota mudou por fora (voltar/avançar): fecha, senão a gaveta fica aberta
  // sobre a página nova. Padrão do React para reagir a prop/rota no render.
  const pathname = usePathname()
  const route = `${pathname}?${useSearchParams()}`
  const [prevRoute, setPrevRoute] = React.useState(route)
  if (prevRoute !== route) {
    setPrevRoute(route)
    setIsOpen(false)
  }

  React.useEffect(() => {
    const query = window.matchMedia(DESKTOP)
    const onChange = (event: MediaQueryListEvent) => {
      if (event.matches) setIsOpen(false)
    }
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])

  const firstName = user?.name?.trim().split(/\s+/)[0]
  const extra = institutionalOf(institutional, env)
  const showExample = isExampleOnlyVisible(env)
  const hasCategories = categories.length > 0
  const hasHelp = Boolean(whatsapp || extra)

  const renderExpandable = ({ key, label, submenu, current = false }: Expandable) => {
    const isExpanded = expanded === key
    const subId = `${baseId}-sub-${key}`
    return (
      <li key={key}>
        <Button
          variant="link"
          size="clear"
          aria-expanded={isExpanded}
          aria-controls={subId}
          aria-current={current ? 'page' : undefined}
          onClick={() => setExpanded(isExpanded ? null : key)}
          className={row}
        >
          {label}
          <Icon
            name="chevronDown"
            className={cn(
              'ml-auto text-texto-secundario transicao-suave',
              isExpanded && 'rotate-180',
            )}
          />
        </Button>
        <div id={subId} hidden={!isExpanded} className="relative bg-superficie-cartao">
          {submenu.columns.map((column, index) => (
            <SubmenuColumn
              key={column.id ?? index}
              id={`${subId}-coluna-${index}`}
              column={column}
              titleClassName="pt-2.5 pr-4 pb-1 pl-11.5 text-xs font-semiforte text-texto-secundario"
              linkClassName="flex min-h-11 items-center border-b border-borda-padrao py-2.75 pr-4 pl-11.5 text-sm text-texto-secundario no-underline focus-visible:-outline-offset-2"
            />
          ))}
          <ExampleSeal show={submenu.isExample} className="pointer-events-none" />
        </div>
      </li>
    )
  }

  return (
    <Sheet onOpenChange={setIsOpen} open={isOpen}>
      <SheetTrigger
        aria-label="Abrir menu"
        className="flex size-11 items-center justify-center rounded-controle text-texto-inverso transicao-suave hover:bg-superficie-inversa-realce"
      >
        <Icon name="menu" size="md" />
      </SheetTrigger>

      <SheetContent
        side="left"
        showCloseButton={false}
        aria-describedby={undefined}
        onClick={(event) => {
          if ((event.target as Element).closest('a[href]')) setIsOpen(false)
        }}
        className="w-[min(86vw,21.25rem)] gap-0 overflow-y-auto overscroll-contain border-0 bg-superficie-base text-texto-primario sm:max-w-none"
      >
        <SheetTitle className="sr-only">Menu de navegação</SheetTitle>

        <div className="superficie-escura flex items-center justify-between bg-superficie-inversa-elevada py-4 pr-2 pl-4 text-texto-inverso">
          <span className="font-display text-base font-semiforte">{brand.shortName}</span>
          <SheetClose asChild>
            <Button
              variant="link"
              size="clear"
              aria-label="Fechar menu"
              className="size-11 text-texto-inverso no-underline hover:bg-superficie-inversa-realce hover:text-texto-inverso"
            >
              <Icon name="close" size="md" />
            </Button>
          </SheetClose>
        </div>

        {/* `<a>`, não `Link`: a conta abre numa carga nova, com a CSP rígida dela (`src/lib/csp.ts`).
            O "Sair" abaixo segue com o roteador: o pedido de saída fica na memória da aba. */}
        <a href={user ? '/account' : '/login'} className={accountRow}>
          <span className={avatar}>
            <Icon name="user" size="md" />
          </span>
          {user ? (
            <span>{firstName ? `Olá, ${firstName}` : 'Minha conta'}</span>
          ) : (
            <span>
              Entrar ou cadastrar
              <small className="block text-xs font-regular text-texto-secundario">
                {showExample && showFavorites
                  ? 'Acompanhe pedidos e favoritos'
                  : 'Acompanhe seus pedidos'}
              </small>
            </span>
          )}
        </a>

        {user ? (
          // O "Sair" do menu da conta (D-0052, D4), que só aparece a partir de `md`: pede a
          // saída na memória da aba e abre /logout, que sai sozinha.
          <Button
            type="button"
            variant="link"
            size="clear"
            onClick={() => {
              setIsOpen(false)
              requestSignOut()
              router.push('/logout')
            }}
            className={cn(row, 'hover:text-texto-primario')}
          >
            {ACCOUNT_NAV_COPY.signOut}
          </Button>
        ) : null}

        {showExample && showFavorites ? (
          <div className="relative">
            {/* exemplo sem página: botão que avisa, nunca link para "#" */}
            <Button
              variant="link"
              size="clear"
              onClick={() => toast.success(EXAMPLE_ITEM_TOAST)}
              className={cn(
                accountRow,
                'w-full justify-start rounded-none text-left leading-texto hover:text-texto-primario',
              )}
            >
              <span className={avatar}>
                <Icon name="heart" size="md" />
              </span>
              <span>Favoritos</span>
            </Button>
            <ExampleSeal show className="pointer-events-none top-1/2 right-4 -translate-y-1/2" />
          </div>
        ) : null}

        {hasCategories || hasHelp ? (
          <nav aria-label="Categorias" className="py-2">
            {hasCategories ? (
              <>
                <p id={`${baseId}-categorias`} className={sectionLabel}>
                  Categorias
                </p>
                <ul aria-labelledby={`${baseId}-categorias`}>
                  {categories.map((category) => {
                    const key = String(category.id)
                    const current = pathname === category.href
                    const submenu = submenuOf(category.id, megaMenus, env)
                    if (submenu) {
                      return renderExpandable({ key, label: category.title, submenu, current })
                    }
                    return (
                      <li key={key}>
                        <Link
                          href={category.href}
                          aria-current={current ? 'page' : undefined}
                          className={row}
                        >
                          {category.title}
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              </>
            ) : null}

            {hasHelp ? (
              <>
                <p id={`${baseId}-ajuda`} className={sectionLabel}>
                  Ajuda
                </p>
                <ul aria-labelledby={`${baseId}-ajuda`}>
                  {whatsapp ? (
                    <li className="relative">
                      <a
                        href={whatsapp.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={row}
                      >
                        <Icon name="message" />
                        WhatsApp — atendimento <span className="sr-only">{NEW_TAB_NOTICE}</span>
                      </a>
                      <ExampleSeal
                        show={whatsapp.isExample}
                        className="pointer-events-none top-1/2 right-4 -translate-y-1/2"
                      />
                    </li>
                  ) : null}
                  {extra
                    ? renderExpandable({ key: 'institucional', label: extra.label, submenu: extra })
                    : null}
                </ul>
              </>
            ) : null}
          </nav>
        ) : null}

        {showExample ? (
          // Redes sociais do protótipo: a loja ainda não tem perfis (só exemplo).
          <div className="relative mt-auto flex gap-4.5 px-4 py-4.5 text-sm text-texto-secundario">
            <span>Instagram</span>
            <span>Facebook</span>
            <span>YouTube</span>
            <ExampleSeal show />
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  )
}
