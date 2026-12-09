'use client'

import Link from 'next/link'
import * as React from 'react'

import { Logo } from '@/components/brand/Logo'
import { MiniCart } from '@/components/Cart'
import { ExampleSeal } from '@/components/store/ExampleSeal'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { toast } from '@/components/ui/sonner'
import { brand, buildWhatsappUrl, whatsappUrl } from '@/lib/brand'
import { EXAMPLE_ITEM_TOAST, envOf, isExampleOnlyVisible } from '@/lib/example'
import type { Header } from '@/payload-types'
import { NEW_TAB_NOTICE } from '@/lib/newTab'
import { cn } from '@/utilities/cn'
import type { NavCategory } from '@/lib/catalog/getCategories'

import { AccountLink } from './AccountLink'
import { AnnouncementBar } from './AnnouncementBar'
import { CategoryNav } from './CategoryNav'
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

/** A plataforma não muda depois de carregar: nada a assinar. */
const subscribeNothing = () => () => {}
/** Mac, iPhone e iPad usam ⌘; o resto, Ctrl. */
const isMacPlatform = () => /Mac|iP(?:hone|ad|od)/.test(navigator.platform)

/** Botão com cara de campo que abre a paleta (`.search-trigger` e `.mobile-search`). */
const searchField =
  'w-full justify-start gap-3 rounded-pill border-[1.5px] border-transparent bg-superficie-cartao text-left text-sm font-regular text-texto-secundario no-underline hover:border-destaque-marca hover:text-texto-secundario hover:shadow-halo'

/** Atendimento pelo WhatsApp (`.util-btn`, só a partir de `lg`): número real ou de exemplo. */
function WhatsappLink({ href }: { href: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Atendimento pelo WhatsApp ${NEW_TAB_NOTICE}`}
      className={cn(actionButton, 'hidden lg:flex')}
    >
      <Icon name="message" size="md" />
    </a>
  )
}

/**
 * Cabeçalho da loja (`.header-wrap` de home.html). A barra de avisos e a busca
 * do celular rolam com a página; só a linha principal fica presa e, a partir
 * de `lg`, o menu de categorias logo abaixo dela (dentro do mesmo `<header>`,
 * presos juntos; os painéis abertos ficam por cima da página). Condensar ao rolar = sombra e o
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
  // Tecla do atalho da busca: "Ctrl K" no servidor e na hidratação, "⌘ K" só depois de
  // montar num Mac (sem diferença entre servidor e cliente).
  const isMac = React.useSyncExternalStore(subscribeNothing, isMacPlatform, () => false)

  // Exemplo (Favoritos, WhatsApp de exemplo) nunca vai para produção, nem com
  // "Conteúdo de exemplo" desmarcado. O número real (src/lib/brand.ts) vale sempre.
  const exampleVisible = isExampleOnlyVisible(envOf(isProduction))
  const extras = header.extras
  const realWhatsapp = whatsappUrl()
  const exampleWhatsapp =
    !realWhatsapp && exampleVisible && extras?.exampleWhatsapp
      ? buildWhatsappUrl(extras.exampleWhatsapp)
      : null
  const showFavorites = exampleVisible && extras?.showFavorites === true

  return (
    <>
      <AnnouncementBar items={header.announcements ?? []} isProduction={isProduction} />

      <header
        className={cn(
          'superficie-escura sticky top-0 z-fixo bg-superficie-inversa-elevada text-texto-inverso transition-shadow duration-(--duracao-media) ease-(--ease-padrao)',
          condensed && 'shadow-sobreposto',
        )}
      >
        {/* A divisória é da linha principal (`.header-main`), na largura toda e
            dentro da altura do token: a faixa presa mede exatamente o que o
            `scroll-padding` de tokens.css reserva. */}
        <div className="h-altura-cabecalho-movel border-b border-borda-sobre-inverso lg:h-altura-cabecalho">
          <div className="mx-auto grid h-full max-w-loja grid-cols-[auto_1fr_auto] items-center gap-2 px-3 lg:gap-7 lg:px-5">
            <div className="lg:hidden">
              {/* `useSearchParams` da gaveta: Suspense com um espaço do tamanho do
                  botão, para a pré-renderização não deslocar o logo (CLS). */}
              <React.Suspense fallback={<span aria-hidden className="block size-11" />}>
                <MobileMenu
                  categories={categories}
                  megaMenus={header.megaMenus}
                  institutional={header.institutional}
                  isProduction={isProduction}
                  whatsapp={
                    realWhatsapp
                      ? { href: realWhatsapp, isExample: false }
                      : exampleWhatsapp
                        ? { href: exampleWhatsapp, isExample: true }
                        : null
                  }
                  showFavorites={showFavorites}
                />
              </React.Suspense>
            </div>

            {/* Dois desenhos do logo (um por faixa): no celular o slogan sai do
              desenho, como `.logo .word small { display: none }` do protótipo.
              O nome do link fica no `aria-label` (um só, qualquer que seja o visível). */}
            <Link
              href="/"
              aria-label={brand.name}
              className="flex min-h-11 items-center justify-self-center rounded-controle lg:justify-self-start"
            >
              <Logo tone="inverse" tagline={false} className="w-27 lg:hidden" />
              <Logo
                tone="inverse"
                className="hidden lg:block"
                taglineClassName={cn(
                  'transition-opacity duration-(--duracao-media) ease-(--ease-padrao)',
                  condensed && 'opacity-0',
                )}
              />
            </Link>

            <Button
              variant="link"
              size="clear"
              aria-haspopup="dialog"
              aria-keyshortcuts="Control+K Meta+K"
              onClick={openSearch}
              className={cn(
                searchField,
                'hidden h-11 max-w-140 justify-self-center pr-2 pl-4.5 lg:flex',
              )}
            >
              <Icon name="search" />
              <span className="flex-1 truncate">Busque por firmas, pingentes, pedras…</span>
              <kbd aria-hidden className={cn(kbd, 'whitespace-nowrap')}>
                {isMac ? '⌘ K' : 'Ctrl K'}
              </kbd>
              <span
                aria-hidden
                className="grid size-8 place-items-center rounded-pill bg-acao-primaria text-texto-sobre-acao"
              >
                <Icon name="arrowRight" />
              </span>
            </Button>

            <div className="flex items-center gap-1.5">
              {realWhatsapp ? <WhatsappLink href={realWhatsapp} /> : null}
              {exampleWhatsapp || showFavorites ? (
                // Só exemplo (nunca em produção): um selo compacto acima do grupo,
                // irmão dos botões, para não encolher nem cobrir o alvo de 44 px.
                <div className="relative hidden items-center gap-1.5 lg:flex">
                  {exampleWhatsapp ? <WhatsappLink href={exampleWhatsapp} /> : null}
                  {showFavorites ? (
                    // exemplo sem página: botão que avisa, nunca link para "#"
                    <Button
                      variant="link"
                      size="clear"
                      aria-label="Favoritos"
                      onClick={() => toast.success(EXAMPLE_ITEM_TOAST)}
                      className={actionButton}
                    >
                      <Icon name="heart" size="md" />
                    </Button>
                  ) : null}
                  <ExampleSeal
                    show
                    className="pointer-events-none -top-3 right-auto left-1/2 -translate-x-1/2 px-1.5 py-0 leading-compacta"
                  />
                </div>
              ) : null}
              <AccountLink />
              <MiniCart />
            </div>
          </div>
        </div>

        <CategoryNav
          categories={categories}
          megaMenus={header.megaMenus}
          institutional={header.institutional}
          isProduction={isProduction}
        />
      </header>

      {/* Só um botão que abre a paleta: o marco `search` é o formulário dela. */}
      <div className="superficie-escura bg-superficie-inversa-elevada px-3 pb-3 lg:hidden">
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
