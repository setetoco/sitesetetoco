'use client'

import * as React from 'react'

import { ExampleSeal } from '@/components/store/ExampleSeal'
import { Button } from '@/components/ui/button'
import { Icon, type IconName } from '@/components/ui/icon'
import { envOf, isVisible } from '@/lib/example'
import { cn } from '@/utilities/cn'

export type Announcement = {
  text: string
  /** Trecho do texto em destaque (o `<strong>` do protótipo). */
  highlight?: string | null
  isExample?: boolean | null
}

type Props = {
  items: Announcement[]
  isProduction: boolean
}

/** Giro dos avisos, como o protótipo (docs/prototypes/home.html). */
const ROTATION_MS = 5000

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)'

/** Mesmo padrão de `ui/carousel.tsx`; importar de lá traria o Embla para o cabeçalho. */
function usePrefersReducedMotion() {
  return React.useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia(REDUCED_MOTION)
      query.addEventListener('change', onChange)
      return () => query.removeEventListener('change', onChange)
    },
    () => window.matchMedia(REDUCED_MOTION).matches,
    () => false,
  )
}

function Message({ text, highlight }: Announcement) {
  const at = highlight ? text.indexOf(highlight) : -1
  if (!highlight || at < 0) return text
  return (
    <>
      {text.slice(0, at)}
      <strong className="font-semiforte text-destaque-texto-inverso">{highlight}</strong>
      {text.slice(at + highlight.length)}
    </>
  )
}

/**
 * Botão de ícone da barra: círculo de 26 px como o `.close` do protótipo,
 * alvo de toque de 44 × 44 px (docs/design.md, Acessibilidade 3). A barra tem
 * 38 px: a área invisível (`::after`) parte do topo dela e passa 6 px para baixo.
 */
function BarButton({
  icon,
  label,
  onClick,
}: {
  icon: IconName
  label: string
  onClick: () => void
}) {
  return (
    <Button
      variant="link"
      size="clear"
      aria-label={label}
      onClick={onClick}
      className="group relative h-full w-11 text-texto-inverso no-underline hover:text-texto-inverso after:absolute after:inset-x-0 after:top-0 after:h-11"
    >
      <span className="grid size-6.5 place-items-center rounded-pill opacity-70 transicao-suave group-hover:bg-borda-sobre-inverso group-hover:opacity-100 group-focus-visible:opacity-100">
        <Icon name={icon} />
      </span>
    </Button>
  )
}

/**
 * Faixa de avisos do topo (`.announce` do protótipo). Altura fixa pelo token
 * `altura-avisos`. Sem `aria-live`: o giro não interrompe o leitor de tela.
 * Gira a cada 5 s com pausa visível (WCAG 2.2.2); com movimento reduzido nasce
 * parada e só gira se a pessoa pedir. Com 1 aviso, nada se move e não há pausa.
 */
export function AnnouncementBar({ items, isProduction }: Props) {
  const env = envOf(isProduction)
  const shown = items.filter((item) => isVisible(item.isExample, env))
  const reduceMotion = usePrefersReducedMotion()
  // null = a pessoa ainda não escolheu: gira, salvo com movimento reduzido.
  const [playChoice, setPlayChoice] = React.useState<boolean | null>(null)
  const [turn, setTurn] = React.useState(0)
  const [closed, setClosed] = React.useState(false)

  const rotates = shown.length > 1
  const playing = rotates && (playChoice ?? !reduceMotion)

  React.useEffect(() => {
    if (!playing) return
    const timer = setInterval(() => setTurn((value) => value + 1), ROTATION_MS)
    return () => clearInterval(timer)
  }, [playing])

  if (closed || shown.length === 0) return null
  const current = shown[turn % shown.length]!

  return (
    <section
      aria-label="Avisos da loja"
      className="superficie-escura relative flex h-altura-avisos items-center bg-superficie-inversa text-xs text-texto-inverso"
    >
      <div
        className={cn(
          'relative flex h-full min-w-0 flex-1 items-center justify-center pr-2 pl-4',
          // Margem igual à dos botões: a frase fica no centro da tela no computador.
          rotates ? 'md:pl-22.5' : 'md:pl-11.5',
        )}
      >
        <p
          key={turn}
          data-slot="announcement"
          className={cn(
            'line-clamp-2 text-center leading-compacta',
            turn > 0 && 'animate-in fade-in duration-(--duracao-media)',
          )}
        >
          <Message {...current} />
        </p>
        <ExampleSeal show={current.isExample === true} />
      </div>
      <div className="flex h-full shrink-0 pr-0.5">
        {rotates ? (
          <BarButton
            icon={playing ? 'pause' : 'play'}
            label={playing ? 'Pausar avisos' : 'Reproduzir avisos'}
            onClick={() => setPlayChoice(!playing)}
          />
        ) : null}
        <BarButton icon="close" label="Fechar aviso" onClick={() => setClosed(true)} />
      </div>
    </section>
  )
}
