'use client'

import * as React from 'react'

import { ExampleSeal } from '@/components/store/ExampleSeal'
import { Button } from '@/components/ui/button'
import { Icon, type IconName } from '@/components/ui/icon'
import { envOf, isVisible } from '@/lib/example'
import { cn } from '@/utilities/cn'
import { usePrefersReducedMotion } from '@/utilities/usePrefersReducedMotion'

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

/**
 * Fade de saída antes da troca. O protótipo usa 380 ms; o token mais próximo é
 * `--duracao-media` (250 ms), o mesmo da classe `transicao-suave` do parágrafo.
 * Com movimento reduzido a troca é imediata (0 ms).
 */
const FADE_MS = 250

/** O que recebe foco pelo teclado (mesma lista de `tests/helpers/touch.ts`). */
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'

/**
 * Foca o primeiro elemento focável depois de `bar` na ordem do documento que
 * esteja de fato na tela. Pula o que não é desenhado (ex.: o menu do celular,
 * `display: none` no computador): por `checkVisibility()` onde existe e, em
 * todo caso, só para quando o foco pousou (`activeElement`). `true` se pousou.
 */
function focusNextAfter(bar: HTMLElement): boolean {
  for (const el of document.querySelectorAll<HTMLElement>(FOCUSABLE)) {
    const after = bar.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING
    if (!after || bar.contains(el)) continue
    if (typeof el.checkVisibility === 'function' && !el.checkVisibility()) continue
    el.focus()
    if (document.activeElement === el) return true
  }
  return false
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
 * alvo de toque de 44 × 44 px (docs/04-frontend/acessibilidade.md, Acessibilidade 3). A barra tem
 * 38 px: a área invisível (`::after`) parte do topo dela e passa 6 px para baixo.
 * O anel de foco fica para dentro (offset −2 px): com o botão na altura toda da
 * barra, o anel padrão sairia da tela no topo da página.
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
      className="group relative h-full w-11 text-texto-inverso no-underline focus-visible:outline-offset-[-2px] hover:text-texto-inverso after:absolute after:inset-x-0 after:top-0 after:h-11"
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
 * Gira a cada 5 s (some, troca e reaparece) com pausa visível (WCAG 2.2.2);
 * mouse em cima (só ponteiro de mouse: no toque não há "sair") e foco dentro
 * pausam só enquanto duram, sem mexer na escolha da pessoa. Com movimento
 * reduzido nasce parada, só gira se a pessoa pedir e troca sem fade. Com 1
 * aviso, nada se move e não há pausa. "Fechar aviso" recolhe a altura
 * (transição) e tira a barra no fim; se o foco estava nela, vai para o
 * próximo elemento focável (o teclado não cai no `<body>`).
 */
export function AnnouncementBar({ items, isProduction }: Props) {
  const env = envOf(isProduction)
  const shown = items.filter((item) => isVisible(item.isExample, env))
  const reduceMotion = usePrefersReducedMotion()
  // null = a pessoa ainda não escolheu: gira, salvo com movimento reduzido.
  const [playChoice, setPlayChoice] = React.useState<boolean | null>(null)
  const [turn, setTurn] = React.useState(0)
  const [fading, setFading] = React.useState(false)
  const [hovered, setHovered] = React.useState(false)
  const [focused, setFocused] = React.useState(false)
  const [closing, setClosing] = React.useState(false)
  const [closed, setClosed] = React.useState(false)
  const barRef = React.useRef<HTMLElement>(null)

  const rotates = shown.length > 1
  // O que o botão mostra: a escolha da pessoa (ou o padrão).
  const playing = rotates && (playChoice ?? !reduceMotion)
  // O que de fato anda: mouse em cima, foco dentro e fechamento seguram o giro.
  const running = playing && !hovered && !focused && !closing
  const fadeMs = reduceMotion ? 0 : FADE_MS

  React.useEffect(() => {
    if (!running) return
    let swap: ReturnType<typeof setTimeout> | undefined
    const next = () => setTurn((value) => value + 1)
    const timer = setInterval(() => {
      if (fadeMs === 0) return next()
      setFading(true)
      swap = setTimeout(() => {
        next()
        setFading(false)
      }, fadeMs)
    }, ROTATION_MS)
    return () => {
      clearInterval(timer)
      clearTimeout(swap)
      // Parou no meio do fade: o texto volta a aparecer.
      setFading(false)
    }
  }, [running, fadeMs])

  if (closed || shown.length === 0) return null
  const current = shown[turn % shown.length]!

  const close = () => {
    const bar = barRef.current
    if (bar?.contains(document.activeElement)) focusNextAfter(bar)
    setClosing(true)
  }

  return (
    <section
      ref={barRef}
      aria-label="Avisos da loja"
      inert={closing || undefined}
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse') setHovered(true)
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === 'mouse') setHovered(false)
      }}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        // Foco pulando entre os botões da barra não conta como saída.
        if (event.currentTarget.contains(event.relatedTarget)) return
        setFocused(false)
      }}
      onTransitionEnd={(event) => {
        // Só a altura da própria barra; a transição do ícone de um botão não conta.
        if (closing && event.target === event.currentTarget) setClosed(true)
      }}
      className={cn(
        // Camada `avisos`: o alvo de 44 px dos botões passa por cima da linha presa do cabeçalho.
        'superficie-escura relative z-avisos flex items-center bg-superficie-inversa text-xs text-texto-inverso transition-[height] duration-(--duracao-media) ease-(--ease-padrao)',
        // Recorte só ao recolher: aberta, a área de toque de 44 px dos botões passa da barra.
        closing ? 'h-0 overflow-hidden' : 'h-altura-avisos',
      )}
    >
      <div
        className={cn(
          'relative flex h-altura-avisos min-w-0 flex-1 items-center justify-center pr-2 pl-4',
          // Margem igual à dos botões: a frase fica no centro da tela no computador.
          rotates ? 'md:pl-22.5' : 'md:pl-11.5',
        )}
      >
        <p
          data-slot="announcement"
          className={cn(
            // `-mx-1.5` + `px-1.5`: folga de meio "…" de cada lado, fora da largura do texto.
            // No corte centralizado, o Chrome centra a 2ª linha sem contar as reticências: elas
            // passariam até meio "…" da caixa e o recorte as morderia. O texto não muda de lugar.
            '-mx-1.5 line-clamp-2 min-w-0 text-center leading-compacta transicao-suave',
            fading && 'opacity-0',
          )}
        >
          <span className="block px-1.5">
            <Message {...current} />
          </span>
        </p>
        {/* No fluxo, depois do texto (nunca por cima dele em 320 px); realce: a cor padrão do selo é a da barra. */}
        <ExampleSeal
          show={current.isExample === true}
          className="static ml-2 shrink-0 bg-superficie-inversa-realce px-1.5 py-0 leading-compacta"
        />
      </div>
      <div className="flex h-altura-avisos shrink-0 pr-0.5">
        {rotates ? (
          <BarButton
            icon={playing ? 'pause' : 'play'}
            label={playing ? 'Pausar avisos' : 'Reproduzir avisos'}
            onClick={() => setPlayChoice(!playing)}
          />
        ) : null}
        <BarButton icon="close" label="Fechar aviso" onClick={close} />
      </div>
    </section>
  )
}
