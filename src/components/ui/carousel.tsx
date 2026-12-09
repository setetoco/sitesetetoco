'use client'

import * as React from 'react'
import Autoplay, { type AutoplayOptionsType } from 'embla-carousel-autoplay'
import useEmblaCarousel, { type UseEmblaCarouselType } from 'embla-carousel-react'

import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { cn } from '@/utilities/cn'
import { usePrefersReducedMotion } from '@/utilities/usePrefersReducedMotion'

type CarouselApi = UseEmblaCarouselType[1]
type UseCarouselParameters = Parameters<typeof useEmblaCarousel>
type CarouselOptions = UseCarouselParameters[0]
type CarouselPlugin = UseCarouselParameters[1]

type CarouselProps = {
  opts?: CarouselOptions
  plugins?: CarouselPlugin
  orientation?: 'horizontal' | 'vertical'
  setApi?: (api: CarouselApi) => void
}

type CarouselContextProps = {
  carouselRef: ReturnType<typeof useEmblaCarousel>[0]
  api: ReturnType<typeof useEmblaCarousel>[1]
  scrollPrev: () => void
  scrollNext: () => void
  canScrollPrev: boolean
  canScrollNext: boolean
  autoplay: CarouselAutoplay
} & CarouselProps

type CarouselAutoplay = {
  /** O carrossel tem o plugin de autoplay. */
  available: boolean
  /** O que a pessoa escolheu (ou o padrão): o hover e o foco pausam sem mudar isto. */
  playing: boolean
  toggle: () => void
}

const CarouselContext = React.createContext<CarouselContextProps | null>(null)

/**
 * Com movimento reduzido, o carrossel não anda sozinho (WCAG 2.2.2): o auto-scroll
 * sai, e o autoplay fica parado (`playOnInit: false`) até a pessoa apertar "Reproduzir".
 * O autoplay é recriado porque o plugin lê as opções só da criação.
 */
export function withoutAutoMotion(plugins: CarouselPlugin, reduceMotion: boolean): CarouselPlugin {
  if (!reduceMotion) return plugins
  return plugins?.flatMap((plugin) => {
    if (plugin.name === 'autoScroll') return []
    if (plugin.name === 'autoplay') {
      return [Autoplay({ ...(plugin.options as AutoplayOptionsType), playOnInit: false })]
    }
    return [plugin]
  })
}

function useCarousel() {
  const context = React.useContext(CarouselContext)

  if (!context) {
    throw new Error('useCarousel must be used within a <Carousel />') // check-launch-ok: erro de programação, nunca chega ao cliente
  }

  return context
}

function Carousel({
  orientation = 'horizontal',
  opts,
  setApi,
  plugins,
  className,
  children,
  ...props
}: React.ComponentProps<'div'> & CarouselProps) {
  const reduceMotion = usePrefersReducedMotion()
  const activePlugins = React.useMemo(
    () => withoutAutoMotion(plugins, reduceMotion),
    [plugins, reduceMotion],
  )
  const [carouselRef, api] = useEmblaCarousel(
    {
      ...opts,
      axis: orientation === 'horizontal' ? 'x' : 'y',
    },
    activePlugins,
  )
  const subscribe = React.useCallback(
    (onChange: () => void) => {
      if (!api) return () => {}
      api.on('reInit', onChange)
      api.on('select', onChange)
      return () => {
        api.off('reInit', onChange)
        api.off('select', onChange)
      }
    },
    [api],
  )
  const canScrollPrev = React.useSyncExternalStore(
    subscribe,
    () => api?.canScrollPrev() ?? false,
    () => false,
  )
  const canScrollNext = React.useSyncExternalStore(
    subscribe,
    () => api?.canScrollNext() ?? false,
    () => false,
  )

  const hasAutoplay = activePlugins?.some((plugin) => plugin.name === 'autoplay') ?? false
  // null = a pessoa ainda não escolheu: toca, salvo com movimento reduzido.
  const [playChoice, setPlayChoice] = React.useState<boolean | null>(null)
  const playing = playChoice ?? !reduceMotion

  React.useEffect(() => {
    if (!api) return
    // O plugin é lido na hora: o reInit (largura muda, plugins trocam) reinicia ou
    // troca a instância e a devolve no estado inicial, não no que a pessoa escolheu.
    const sync = () => {
      const autoplay = api.plugins().autoplay
      // Com uma posição só, o plugin nem inicia, e play() quebraria.
      if (!autoplay || api.scrollSnapList().length <= 1) return
      if (playing) autoplay.play()
      else autoplay.stop()
    }
    sync()
    api.on('reInit', sync)
    if (playing) {
      return () => {
        api.off('reInit', sync)
      }
    }
    // Com stopOnInteraction: false, o plugin volta a tocar sozinho quando o mouse
    // ou o foco saem, ou o arraste acaba. Parado pela pessoa, fica parado.
    // Microtask: o plugin só marca que está tocando depois de avisar.
    const keepStopped = () => queueMicrotask(() => api.plugins().autoplay?.stop())
    api.on('autoplay:play', keepStopped)
    return () => {
      api.off('reInit', sync)
      api.off('autoplay:play', keepStopped)
    }
  }, [api, playing])

  const toggleAutoplay = React.useCallback(() => setPlayChoice(!playing), [playing])

  const scrollPrev = React.useCallback(() => {
    api?.scrollPrev()
  }, [api])

  const scrollNext = React.useCallback(() => {
    api?.scrollNext()
  }, [api])

  const handleKeyDown = React.useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'ArrowLeft') {
        event.preventDefault()
        scrollPrev()
      } else if (event.key === 'ArrowRight') {
        event.preventDefault()
        scrollNext()
      }
    },
    [scrollPrev, scrollNext],
  )

  React.useEffect(() => {
    if (!api || !setApi) return
    setApi(api)
  }, [api, setApi])

  return (
    <CarouselContext.Provider
      value={{
        carouselRef,
        api: api,
        opts,
        orientation: orientation || (opts?.axis === 'y' ? 'vertical' : 'horizontal'),
        scrollPrev,
        scrollNext,
        canScrollPrev,
        canScrollNext,
        autoplay: { available: hasAutoplay, playing, toggle: toggleAutoplay },
      }}
    >
      <div
        onKeyDownCapture={handleKeyDown}
        className={cn('relative', className)}
        role="region"
        aria-roledescription="carrossel"
        data-slot="carousel"
        {...props}
      >
        {children}
      </div>
    </CarouselContext.Provider>
  )
}

function CarouselContent({ className, ...props }: React.ComponentProps<'div'>) {
  const { carouselRef, orientation } = useCarousel()

  return (
    <div ref={carouselRef} className="overflow-hidden" data-slot="carousel-content">
      <div
        className={cn('flex', orientation === 'horizontal' ? '-ml-4' : '-mt-4 flex-col', className)}
        {...props}
      />
    </div>
  )
}

function CarouselItem({ className, ...props }: React.ComponentProps<'div'>) {
  const { orientation } = useCarousel()

  return (
    <div
      role="group"
      aria-roledescription="slide"
      data-slot="carousel-item"
      className={cn(
        'min-w-0 shrink-0 grow-0 basis-full',
        orientation === 'horizontal' ? 'pl-4' : 'pt-4',
        className,
      )}
      {...props}
    />
  )
}

function useCarouselAutoplay(): CarouselAutoplay {
  return useCarousel().autoplay
}

/**
 * Pausa visível do autoplay (WCAG 2.2.2). Sem autoplay, não aparece.
 * Botão de ícone redondo de 44 px, com o fundo escuro do hero (o ícone creme segue
 * visível sobre uma foto clara do painel): não disputa com o conteúdo; o nome
 * ("Pausar"/"Reproduzir") vem do rótulo.
 */
function CarouselPlayPause({ className }: { className?: string }) {
  const { available, playing, toggle } = useCarouselAutoplay()
  if (!available) return null
  const label = playing ? 'Pausar' : 'Reproduzir'

  return (
    <Button
      variant="link"
      size="clear"
      aria-label={label}
      title={label}
      className={cn(
        'size-11 rounded-pill border border-borda-sobre-inverso bg-superficie-inversa text-texto-inverso no-underline hover:bg-superficie-inversa-realce hover:text-texto-inverso',
        className,
      )}
      onClick={toggle}
    >
      <Icon name={playing ? 'pause' : 'play'} />
    </Button>
  )
}

export {
  type CarouselApi,
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselPlayPause,
  useCarouselAutoplay,
}
