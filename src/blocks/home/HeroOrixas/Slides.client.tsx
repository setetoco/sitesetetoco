'use client'

import Autoplay from 'embla-carousel-autoplay'
import * as React from 'react'

import { LogoMark } from '@/components/brand/LogoMark'
import { StoreImage } from '@/components/store/StoreImage'
import type { StoreImageData } from '@/lib/imageUsages'
import {
  Carousel,
  type CarouselApi,
  CarouselContent,
  CarouselItem,
  CarouselPlayPause,
} from '@/components/ui/carousel'
import { cn } from '@/utilities/cn'

export type HeroSlide = {
  key: string
  name: string
  throne: string | null
  image?: StoreImageData
}

/** Troca a cada 6 s, como o protótipo (docs/04-frontend/acessibilidade.md, Acessibilidade 9: com pausa visível). */
const DELAY_MS = 6000

/** Fundos dos slides sem foto (`.hero-slide:nth-child(5n+…)` de home.html), só com tokens. */
const BACKGROUNDS = [
  'bg-radial-[80%_90%_at_60%_40%] from-superficie-inversa-realce to-superficie-inversa',
  'bg-radial-[80%_90%_at_40%_60%] from-superficie-inversa-elevada to-superficie-inversa',
  'bg-radial-[90%_80%_at_60%_60%] from-superficie-inversa-realce to-superficie-inversa',
  'bg-radial-[80%_90%_at_50%_30%] from-superficie-inversa-realce to-superficie-inversa',
  'bg-radial-[90%_90%_at_45%_55%] from-superficie-inversa-elevada to-superficie-inversa',
]

/** Desenho provisório (até a foto real): heptagrama, nome e Trono. */
function Drawing({ name, throne }: Pick<HeroSlide, 'name' | 'throne'>) {
  return (
    // pb-14 no celular: espaço para o botão de pausa, que fica embaixo
    <div className="flex h-full flex-col items-center justify-center px-4 pb-14 text-center lg:pb-0">
      <LogoMark className="size-22 text-destaque-marca opacity-50" />
      <span className="mt-2.5 block font-display text-2xl font-semiforte">{name}</span>
      {throne ? (
        <span className="mt-1 block text-xs font-semiforte tracking-sobretitulo text-destaque-texto-inverso uppercase">
          {throne}
        </span>
      ) : null}
    </div>
  )
}

/**
 * Carrossel dos Orixás do hero (`.hero-visual` de home.html). Troca com fade,
 * como o protótipo: os slides ficam empilhados no mesmo lugar (cada um volta
 * a própria posição com `translateX`) e a faixa do Embla não anda
 * (`transform-none!`); o Embla segue contando as posições pelo layout e só
 * escolhe o slide ativo, que aparece por opacidade (`duracao-longa`, zero com
 * movimento reduzido). Pausa pelo `CarouselPlayPause`; sem `aria-live`.
 * Foto: a 1ª com prioridade (LCP); cada outra só entra no HTML quando o slide
 * anterior aparece, para não baixar as 12 de uma vez.
 */
export function HeroSlides({ slides, className }: { slides: HeroSlide[]; className?: string }) {
  const [plugins] = React.useState(() => [
    Autoplay({
      delay: DELAY_MS,
      stopOnInteraction: false,
      stopOnMouseEnter: true,
      stopOnFocusIn: true,
    }),
  ])
  const [api, setApi] = React.useState<CarouselApi>()
  const [selected, setSelected] = React.useState(0)
  const [reached, setReached] = React.useState(0)

  React.useEffect(() => {
    if (!api) return
    const onSelect = () => {
      const index = api.selectedScrollSnap()
      setSelected(index)
      setReached((max) => Math.max(max, index))
    }
    api.on('select', onSelect)
    return () => {
      api.off('select', onSelect)
    }
  }, [api])

  return (
    <Carousel
      setApi={setApi}
      // um slide só: nada gira, então não há autoplay nem botão de pausa
      plugins={slides.length > 1 ? plugins : undefined}
      aria-label="Orixás"
      className={cn('*:data-[slot=carousel-content]:h-full', className)}
    >
      <CarouselContent className="ml-0 h-full transform-none!">
        {slides.map((slide, index) => {
          const active = index === selected
          return (
            <CarouselItem
              key={slide.key}
              aria-label={slide.throne ? `${slide.name}, ${slide.throne}` : slide.name}
              aria-hidden={active ? undefined : true}
              style={{ transform: `translateX(-${index * 100}%)` }}
              className={cn(
                'relative h-full pl-0 transition-opacity duration-(--duracao-longa) ease-(--ease-padrao)',
                active ? 'opacity-100' : 'opacity-0',
                BACKGROUNDS[index % BACKGROUNDS.length],
              )}
            >
              {slide.image ? (
                index <= reached + 1 ? (
                  <StoreImage
                    usage="heroSlide"
                    image={slide.image}
                    fallbackLabel={slide.name}
                    preload={index === 0}
                  />
                ) : null
              ) : (
                <Drawing name={slide.name} throne={slide.throne} />
              )}
            </CarouselItem>
          )
        })}
      </CarouselContent>
      <CarouselPlayPause className="absolute right-3 bottom-3" />
    </Carousel>
  )
}
