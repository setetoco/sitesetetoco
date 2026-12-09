import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, test } from 'vitest'

import { StoreImage } from '@/components/store/StoreImage'
import { IMAGE_USAGES } from '@/lib/imageUsages'

afterEach(cleanup)

beforeAll(() => {
  // Nome de nuvem fictício: o teste só confere o formato da URL.
  process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME = 'nuvem-teste'
})

const local = { src: '/api/media/file/vela.webp', alt: 'Vela branca acesa' }
const box = (img: HTMLElement) => img.closest('[data-slot="store-image"]')!

describe('StoreImage: proporção fixa por uso', () => {
  test.each([
    ['productCard', 'aspect-produto'],
    ['catalogCard', 'aspect-produto'],
    ['productMain', 'aspect-produto'],
    ['category', 'aspect-categoria'],
    ['blog', 'aspect-blog'],
    ['cartThumb', 'aspect-produto'],
    ['productThumb', 'aspect-produto'],
    ['productZoom', 'aspect-produto'],
  ] as const)('%s → %s', (usage, aspect) => {
    render(<StoreImage usage={usage} image={local} fallbackLabel="x" />)
    expect(box(screen.getByRole('img')).className).toContain(aspect)
  })

  test('espaço reservado: a caixa tem a proporção e a foto preenche por cima (nada pula)', () => {
    render(<StoreImage usage="productCard" image={local} fallbackLabel="x" />)
    const img = screen.getByRole('img', { name: 'Vela branca acesa' })
    expect(img.style.position).toBe('absolute')
    expect(box(img).className).toContain('relative')
  })

  // Valores escritos à mão de propósito: a conta da largura real (1176 px de conteúdo,
  // vão de 20 px) fica conferida aqui, não copiada da constante.
  test.each([
    // vitrine da home (.bs-grid de home.html): 2 colunas até lg, 4 a partir de lg → 280
    ['productCard', '(min-width: 1280px) 280px, (min-width: 1024px) 25vw, 50vw'],
    // grade do catálogo (.plp de categoria.html): 2 colunas até md, 3 a partir de md; a
    // partir de lg ao lado da coluna de filtros (250 px + vão 28) → (1176 − 278 − 2 × 20) / 3 ≈ 286
    [
      'catalogCard',
      '(min-width: 1280px) 286px, (min-width: 1024px) 21vw, (min-width: 768px) 30vw, 50vw',
    ],
    // página de produto: a partir de lg, metade (600); no celular, a tela menos o respiro da
    // página (px-5: 2 × 20), e em tela acima de 2× a caixa declarada encolhe para a foto vir
    // em 2× (r ≤ 3: × 2/3; r ≤ 4: × 2/4)
    [
      'productMain',
      '(min-width: 1280px) 600px, (min-width: 1024px) 50vw, (resolution > 3dppx) calc((100vw - 40px) * 2 / 4), (resolution > 2dppx) calc((100vw - 40px) * 2 / 3), calc(100vw - 40px)',
    ],
    ['category', '(min-width: 1280px) 280px, (min-width: 1024px) 25vw, 50vw'],
    ['blog', '(min-width: 1280px) 380px, (min-width: 1024px) 33vw, 100vw'],
    // miniatura do carrinho: a maior caixa em cada faixa é a da página (.cart-item .thumb de
    // carrinho.html: 68 px, 84 px a partir de md); a do mini-carrinho (52 px) cabe nela
    ['cartThumb', '(min-width: 768px) 84px, 68px'],
    // miniatura da galeria (.g-thumb de produto.html): 72 px em toda tela
    ['productThumb', '72px'],
    // zoom da galeria: modal de 768 px (sm:max-w-3xl) menos o respiro (2 × 24) = 720; no celular, a tela toda
    ['productZoom', '(min-width: 640px) 720px, 100vw'],
    // slide do hero (.hero 1fr 1.15fr de home.html): 1176 × 1,15 / 2,15 ≈ 630
    ['heroSlide', '(min-width: 1280px) 630px, (min-width: 1024px) 54vw, 100vw'],
    // foto do editorial (.story 1.05fr 1fr de home.html): 1176 × 1 / 2,05 ≈ 575
    ['editorial', '(min-width: 1280px) 575px, (min-width: 1024px) 49vw, 100vw'],
  ] as const)('sizes de %s = largura mostrada em cada faixa', (usage, sizes) => {
    render(<StoreImage usage={usage} image={local} fallbackLabel="x" />)
    expect(screen.getByRole('img').getAttribute('sizes')).toBe(sizes)
  })

  test('todo uso tem o sizes conferido acima', () => {
    expect(Object.keys(IMAGE_USAGES).sort()).toEqual([
      'blog',
      'cartThumb',
      'catalogCard',
      'category',
      'editorial',
      'heroSlide',
      'productCard',
      'productMain',
      'productThumb',
      'productZoom',
    ])
  })

  test('produto: inteiro na caixa, nunca cortado; categoria e blog: preenchem', () => {
    render(<StoreImage usage="productCard" image={local} fallbackLabel="x" />)
    expect(screen.getByRole('img').className).toContain('object-contain')
    cleanup()
    render(<StoreImage usage="category" image={local} fallbackLabel="x" />)
    expect(screen.getByRole('img').className).toContain('object-cover')
  })
})

/**
 * O que o navegador faz com `sizes` + `srcset` (spec do HTML, escolha mais cara possível):
 * a 1ª condição que casa dá a caixa em px; ele precisa de caixa × densidade de pixels e
 * pega a menor largura do srcset que cobre isso. O jsdom não escolhe; o perf do produto
 * confere a escolha real do Chrome.
 */
function browserChoice(img: HTMLElement, viewport: number, density: number) {
  const length = (value: string) => {
    const calc = value.match(/^calc\(\(?(\d+)vw - (\d+)px\)?(?: \* (\d+) \/ (\d+))?\)$/)
    if (calc) {
      const [, vw, px, times, by] = calc.map(Number)
      return ((vw! * viewport) / 100 - px!) * (times ? times / by! : 1)
    }
    const plain = value.match(/^(\d+)(px|vw)$/)
    if (plain) return plain[2] === 'px' ? Number(plain[1]) : (Number(plain[1]) * viewport) / 100
    throw new Error(`sizes fora do formato conhecido: ${value}`)
  }
  const matches = (condition: string) => {
    const minWidth = condition.match(/^\(min-width: (\d+)px\)$/)
    if (minWidth) return viewport >= Number(minWidth[1])
    const resolution = condition.match(/^\(resolution > ([\d.]+)dppx\)$/)
    if (resolution) return density > Number(resolution[1])
    throw new Error(`condição fora do formato conhecido: ${condition}`)
  }
  const slot = img
    .getAttribute('sizes')!
    .split(', ')
    .map((entry) => entry.match(/^(\(.+?\)) (.+)$/) ?? [entry, null, entry])
    .find(([, condition]) => condition === null || matches(condition!))!
  const pixels = length(slot[2]!) * density
  const widths = [...img.getAttribute('srcset')!.matchAll(/ (\d+)w/g)].map(([, w]) => Number(w))
  return { pixels, width: widths.find((w) => w >= pixels) ?? Math.max(...widths) }
}

describe('StoreImage: foto principal do produto no máximo em 2× no celular (LCP no celular lento)', () => {
  const mainPhoto = () => {
    render(<StoreImage usage="productMain" image={local} fallbackLabel="x" />)
    return screen.getByRole('img')
  }
  // a caixa no celular: a tela menos o respiro da página (px-5: 2 × 20)
  const box = (viewport: number) => viewport - 40

  test('celular de 360 px com tela 3× (Moto G4 do perf): pede 2× a caixa e recebe a de 640', () => {
    expect(browserChoice(mainPhoto(), 360, 3)).toEqual({ pixels: 2 * box(360), width: 640 })
  })

  test.each([2.625, 2.75, 3, 3.5, 4])('tela %s×: nunca mais que 2× a caixa', (density) => {
    expect(browserChoice(mainPhoto(), 412, density).pixels).toBeLessThanOrEqual(2 * box(412))
  })

  test.each([1, 2])('tela %s×: a densidade da tela, sem corte', (density) => {
    expect(browserChoice(mainPhoto(), 412, density).pixels).toBe(density * box(412))
  })

  // a partir de lg nada muda: 50vw até 1280, 600 px depois (largura que o navegador recebe)
  test.each([
    [1100, 1, 640],
    [1100, 2, 1200],
    [1440, 1, 640],
    [1440, 2, 1200],
    [1440, 3, 1920],
  ])('desktop de %s px, tela %s×: a de %s, como antes', (viewport, density, width) => {
    expect(browserChoice(mainPhoto(), viewport, density).width).toBe(width)
  })

  test('zoom sem teto: no celular de 360 px com tela 3×, a de 1080 (a tela toda em 3×)', () => {
    render(<StoreImage usage="productZoom" image={local} fallbackLabel="x" />)
    expect(browserChoice(screen.getByRole('img'), 360, 3).width).toBe(1080)
  })
})

describe('StoreImage: Cloudinary', () => {
  test('com publicId, vem do Cloudinary em formato e qualidade automáticos', () => {
    render(
      <StoreImage
        usage="productCard"
        image={{ publicId: 'loja/vela', alt: 'Vela' }}
        fallbackLabel="Vela"
      />,
    )
    const src = screen.getByRole('img').getAttribute('src')!
    expect(src).toMatch(/^https:\/\/res\.cloudinary\.com\/nuvem-teste\/image\/upload\//)
    expect(src).toContain('f_auto')
    expect(src).toContain('q_auto')
    expect(src).not.toContain('_a=') // sem parâmetro de analytics
  })

  test('categoria e blog: o Cloudinary corta na proporção, no ponto de interesse', () => {
    render(
      <StoreImage
        usage="blog"
        image={{ publicId: 'loja/post', alt: 'Post' }}
        fallbackLabel="Post"
      />,
    )
    const src = screen.getByRole('img').getAttribute('src')!
    expect(src).toContain('c_fill')
    expect(src).toContain('ar_16:9')
    expect(src).toContain('g_auto')
  })

  test('produto: o Cloudinary não corta (a foto inteira aparece)', () => {
    render(
      <StoreImage
        usage="productMain"
        image={{ publicId: 'loja/vela', alt: 'Vela' }}
        fallbackLabel="Vela"
      />,
    )
    expect(screen.getByRole('img').getAttribute('src')).not.toContain('c_fill')
  })

  test.each(['productCard', 'productMain', 'cartThumb', 'productThumb', 'productZoom'] as const)(
    '%s: foto não quadrada vira 1:1 completada com a cor da borda (c_pad + b_auto)',
    (usage) => {
      render(
        <StoreImage
          usage={usage}
          image={{ publicId: 'loja/vela', alt: 'Vela' }}
          fallbackLabel="Vela"
        />,
      )
      for (const url of [
        screen.getByRole('img').getAttribute('src')!,
        ...screen.getByRole('img').getAttribute('srcset')!.split(', '),
      ]) {
        expect(url).toContain('c_pad')
        expect(url).toContain('ar_1:1')
        expect(url).toContain('b_auto')
      }
    },
  )
})

describe('StoreImage: sem foto ou com falha', () => {
  test('trocar de foto depois de uma falha mostra a foto nova (a falha não gruda)', () => {
    const { rerender } = render(
      <StoreImage usage="productMain" image={local} fallbackLabel="Vela" />,
    )
    fireEvent.error(screen.getByRole('img', { name: 'Vela branca acesa' }))
    expect(document.querySelector('img')).toBeNull()
    rerender(
      <StoreImage
        usage="productMain"
        image={{ src: '/api/media/file/vela-2.webp', alt: 'Vela, outro ângulo' }}
        fallbackLabel="Vela"
      />,
    )
    expect(screen.getByRole('img', { name: 'Vela, outro ângulo' }).tagName).toBe('IMG')
  })

  test('falha vira o substituto com o mesmo nome e a mesma caixa', () => {
    render(<StoreImage usage="productCard" image={local} fallbackLabel="Vela branca 7 dias" />)
    fireEvent.error(screen.getByRole('img', { name: 'Vela branca acesa' }))
    const fallback = screen.getByRole('img', { name: 'Vela branca acesa' })
    expect(fallback.tagName).not.toBe('IMG')
    expect(box(fallback).className).toContain('aspect-produto')
    expect(fallback.textContent).toContain('Vela branca 7 dias')
  })

  test('preload: a foto principal não é lazy (baixa antes do resto); as outras, lazy', () => {
    render(<StoreImage usage="productMain" image={local} fallbackLabel="Vela" preload />)
    const main = screen.getByRole('img', { name: 'Vela branca acesa' })
    expect(main.getAttribute('loading')).not.toBe('lazy')
    cleanup()
    render(<StoreImage usage="productCard" image={local} fallbackLabel="Vela" />)
    expect(screen.getByRole('img', { name: 'Vela branca acesa' }).getAttribute('loading')).toBe(
      'lazy',
    )
  })

  test.each([
    ['local', local],
    ['Cloudinary', { publicId: 'loja/vela', alt: 'Vela branca acesa' }],
  ] as const)(
    'fetchPriority="high" chega ao <img> (%s); sem ele, nenhuma prioridade',
    (_, image) => {
      render(
        <StoreImage
          usage="productMain"
          image={image}
          fallbackLabel="Vela"
          preload
          fetchPriority="high"
        />,
      )
      expect(screen.getByRole('img').getAttribute('fetchpriority')).toBe('high')
      cleanup()
      render(<StoreImage usage="productMain" image={image} fallbackLabel="Vela" preload />)
      expect(screen.getByRole('img').getAttribute('fetchpriority')).toBeNull()
    },
  )

  test('alt vazio no cadastro: a foto recebe o rótulo do produto, nunca fica decorativa', () => {
    render(
      <StoreImage
        usage="productCard"
        image={{ ...local, alt: '' }}
        fallbackLabel="Vela branca 7 dias"
      />,
    )
    expect(screen.getByRole('img', { name: 'Vela branca 7 dias' }).tagName).toBe('IMG')
  })

  test('sem foto, com o ícone da categoria: o substituto mostra o desenho dela, não a caixa neutra', () => {
    render(<StoreImage usage="productCard" fallbackLabel="Guia de Oxalá" fallbackIcon="beads" />)
    const fallback = screen.getByRole('img', { name: 'Guia de Oxalá' })
    expect(fallback.querySelector('svg')?.classList.contains('lucide-beads')).toBe(true)
    expect(fallback.querySelector('.lucide-package')).toBeNull()
  })

  test('sem foto e sem ícone da categoria: a caixa neutra do uso', () => {
    render(<StoreImage usage="productCard" fallbackLabel="Guia de Oxalá" />)
    const fallback = screen.getByRole('img', { name: 'Guia de Oxalá' })
    expect(fallback.querySelector('svg')?.classList.contains('lucide-package')).toBe(true)
  })

  test('sem foto: substituto com o rótulo, nunca ícone quebrado', () => {
    render(<StoreImage usage="category" fallbackLabel="Velas" />)
    const fallback = screen.getByRole('img', { name: 'Velas' })
    expect(document.querySelector('img')).toBeNull()
    expect(box(fallback).className).toContain('aspect-categoria')
  })
})
