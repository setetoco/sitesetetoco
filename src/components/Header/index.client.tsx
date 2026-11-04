'use client'

import Link from 'next/link'
import * as React from 'react'

import { Logo } from '@/components/brand/Logo'
import { MiniCart } from '@/components/Cart'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { buildWhatsappUrl, whatsappUrl } from '@/lib/brand'
import { envOf, isExampleOnlyVisible } from '@/lib/example'
import type { Header } from '@/payload-types'
import { cn } from '@/utilities/cn'
import type { NavCategory } from '@/utilities/getCategories'

import { AccountLink } from './AccountLink'
import { AnnouncementBar } from './AnnouncementBar'
import { MobileMenu } from './MobileMenu'
import { SearchPalette } from './SearchPalette'
import { actionButton, kbd } from './styles'

type Props = {
  header: Header
  categories: NavCategory[]
  isProduction: boolean
}

/** Rolagem a partir da qual o cabeçalho "condensa" (o mesmo limite do protótipo). */
const CONDENSE_AT = 90

const subscribeScroll = (onChange: () => void) => {
  window.addEventListener('scroll', onChange, { passive: true })
  return () => window.removeEventListener('scroll', onChange)
}

/** Botão com cara de campo que abre a paleta (`.search-trigger` e `.mobile-search`). */
const searchField =
  'w-full justify-start gap-3 rounded-pill border-[1.5px] border-transparent bg-superficie-cartao text-left text-sm font-regular text-texto-secundario no-underline hover:border-destaque-marca hover:text-texto-secundario hover:shadow-halo'

/**
 * Cabeçalho da loja (`.header-wrap` de home.html). A barra de avisos e a busca
 * do celular rolam com a página; só a linha principal fica presa (e, a partir
 * de `lg`, o menu de categorias da Task 7). Condensar ao rolar = sombra e o
 * slogan do logo some por opacidade; nenhuma altura muda (sem salto de layout).
 * O `scroll-padding` de tokens.css soma as alturas presas.
 */
export function HeaderClient({ header, categories, isProduction }: Props) {
  const [searchOpen, setSearchOpen] = React.useState(false)
  const condensed = React.useSyncExternalStore(
    subscribeScroll,
    () => window.scrollY > CONDENSE_AT,
    () => false,
  )
  const openSearch = () => setSearchOpen(true)

  // Exemplo (Favoritos, WhatsApp de exemplo) nunca vai para produção, nem com
  // "Conteúdo de exemplo" desmarcado. O número real (src/lib/brand.ts) vale sempre.
  const exampleVisible = isExampleOnlyVisible(envOf(isProduction))
  const extras = header.extras
  const whatsapp =
    whatsappUrl() ??
    (exampleVisible && extras?.exampleWhatsapp ? buildWhatsappUrl(extras.exampleWhatsapp) : null)
  const showFavorites = exampleVisible && extras?.showFavorites === true

  return (
    <>
      <AnnouncementBar items={header.announcements ?? []} isProduction={isProduction} />

      <header
        className={cn(
          'superficie-escura sticky top-0 z-fixo border-b border-borda-sobre-inverso bg-superficie-inversa-elevada text-texto-inverso transition-shadow duration-(--duracao-media) ease-(--ease-padrao)',
          condensed && 'shadow-sobreposto',
        )}
      >
        <div className="mx-auto grid h-altura-cabecalho-movel max-w-loja grid-cols-[auto_1fr_auto] items-center gap-2 px-3 lg:h-altura-cabecalho lg:gap-7 lg:px-5">
          <div className="lg:hidden">
            <React.Suspense fallback={null}>
              <MobileMenu categories={categories} />
            </React.Suspense>
          </div>

          <Link
            href="/"
            className="flex min-h-11 items-center justify-self-center rounded-controle lg:justify-self-start"
          >
            <Logo
              tone="inverse"
              className="w-32 lg:w-auto"
              taglineClassName={cn(
                'transition-opacity duration-(--duracao-media) ease-(--ease-padrao) max-lg:opacity-0',
                condensed && 'opacity-0',
              )}
            />
          </Link>

          <Button
            variant="link"
            size="clear"
            aria-haspopup="dialog"
            aria-keyshortcuts="/"
            onClick={openSearch}
            className={cn(
              searchField,
              'hidden h-11 max-w-140 justify-self-center pr-2 pl-4.5 lg:flex',
            )}
          >
            <Icon name="search" />
            <span className="flex-1 truncate">Busque por firmas, pingentes, pedras…</span>
            <kbd aria-hidden className={kbd}>
              /
            </kbd>
            <span
              aria-hidden
              className="grid size-8 place-items-center rounded-pill bg-acao-primaria text-texto-sobre-acao"
            >
              <Icon name="arrowRight" />
            </span>
          </Button>

          <div className="flex items-center gap-1.5">
            {whatsapp ? (
              <a
                href={whatsapp}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Atendimento pelo WhatsApp"
                className={cn(actionButton, 'hidden lg:flex')}
              >
                <Icon name="message" size="md" />
              </a>
            ) : null}
            {showFavorites ? (
              <Link href="#" aria-label="Favoritos" className={cn(actionButton, 'hidden lg:flex')}>
                <Icon name="heart" size="md" />
              </Link>
            ) : null}
            <AccountLink />
            <MiniCart isProduction={isProduction} />
          </div>
        </div>
      </header>

      <div role="search" className="superficie-escura bg-superficie-inversa-elevada px-3 pb-3 lg:hidden">
        <Button
          variant="link"
          size="clear"
          aria-haspopup="dialog"
          onClick={openSearch}
          className={cn(searchField, 'h-11 px-4')}
        >
          <Icon name="search" />
          Busque por firmas, pingentes…
        </Button>
      </div>

      <SearchPalette
        open={searchOpen}
        onOpenChange={setSearchOpen}
        suggestions={header.searchSuggestions}
        isProduction={isProduction}
      />
    </>
  )
}
