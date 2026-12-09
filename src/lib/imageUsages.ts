import type { IconName } from '@/components/ui/icon'

/**
 * Usos da foto da loja (`StoreImage`, docs/04-frontend/imagens.md, Fotos). O uso define tudo:
 * - proporção fixa (token `aspect-*`): a caixa reserva o espaço antes da foto
 *   chegar, e a foto preenche por cima (`fill`). Nada pula (CLS 0).
 * - `sizes`: a largura real mostrada em cada faixa de tela, para o navegador
 *   baixar só o necessário. Conta com `max-w-loja` (1240) menos o respiro
 *   lateral (2 × 32 px) = 1176 px de conteúdo, e o vão das grades (20 px).
 * - produto (card, página, miniaturas, zoom): foto inteira (`contain`) sobre fundo claro, nunca cortada.
 *   Categoria e blog: preenchem a caixa; o Cloudinary corta no ponto de
 *   interesse (`g_auto`), então só a área mostrada trafega.
 * - slide do hero e editorial: sem proporção fixa (`ratio: null`). A caixa tem a
 *   altura do bloco (hero: `altura-hero`, `altura-hero-movel`) e a foto a preenche (`h-full`).
 */
export const IMAGE_USAGES = {
  // vitrine da home (.bs-grid de home.html): 2 colunas até lg, 4 a partir de lg → (1176 − 3 × 20) / 4 ≈ 280
  productCard: {
    aspect: 'aspect-produto',
    ratio: '1:1',
    fit: 'contain',
    icon: 'package',
    sizes: '(min-width: 1280px) 280px, (min-width: 1024px) 25vw, 50vw',
  },
  // grade do catálogo (.plp de categoria.html): 2 colunas até md, 3 a partir de md; a partir
  // de lg ao lado da coluna de filtros (250 px + vão 28) → (1176 − 278 − 2 × 20) / 3 ≈ 286
  catalogCard: {
    aspect: 'aspect-produto',
    ratio: '1:1',
    fit: 'contain',
    icon: 'package',
    sizes: '(min-width: 1280px) 286px, (min-width: 1024px) 21vw, (min-width: 768px) 30vw, 50vw',
  },
  // página de produto: metade a partir de lg → 1176 / 2 ≈ 600; no celular, a tela menos o
  // respiro da página (px-5: 2 × 20)
  productMain: {
    aspect: 'aspect-produto',
    ratio: '1:1',
    fit: 'contain',
    icon: 'package',
    sizes: '(min-width: 1280px) 600px, (min-width: 1024px) 50vw, calc(100vw - 40px)',
    // É o LCP da página: em 3× ela pesa ~3× a de 2× e estoura a meta no celular lento;
    // 2× já é nítido numa tela de celular.
    phoneMaxDensity: 2,
  },
  // miniatura da galeria (.g-thumb de produto.html): 72 px em toda tela
  productThumb: {
    aspect: 'aspect-produto',
    ratio: '1:1',
    fit: 'contain',
    icon: 'package',
    sizes: '72px',
  },
  // zoom da galeria: o modal tem 768 px (sm:max-w-3xl) menos o respiro (2 × 24) = 720;
  // no celular, a tela toda. Maior que a principal (≈ 600): senão o zoom não amplia nada.
  productZoom: {
    aspect: 'aspect-produto',
    ratio: '1:1',
    fit: 'contain',
    icon: 'package',
    sizes: '(min-width: 640px) 720px, 100vw',
  },
  // miniatura do carrinho: a maior caixa em cada faixa é a da linha na página (.cart-item .thumb
  // de carrinho.html: 68 px, 84 px a partir de md, como o `CartLine`). As menores (mini-carrinho,
  // 52 px; busca, 44 px) usam o mesmo `sizes`: declarar 52 px deixava a foto da página borrada.
  cartThumb: {
    aspect: 'aspect-produto',
    ratio: '1:1',
    fit: 'contain',
    icon: 'package',
    sizes: '(min-width: 768px) 84px, 68px',
  },
  // categoria (.fin-grid de home.html): 2 colunas, 4 a partir de lg → 280
  category: {
    aspect: 'aspect-categoria',
    ratio: '4:3',
    fit: 'cover',
    icon: 'heptagram',
    sizes: '(min-width: 1280px) 280px, (min-width: 1024px) 25vw, 50vw',
  },
  // blog (.blog-grid de home.html): 1 coluna, 3 a partir de lg → (1176 − 2 × 20) / 3 ≈ 380
  blog: {
    aspect: 'aspect-blog',
    ratio: '16:9',
    fit: 'cover',
    icon: 'heptagram',
    sizes: '(min-width: 1280px) 380px, (min-width: 1024px) 33vw, 100vw',
  },
  // editorial (.story de home.html, 1.05fr 1fr): sem proporção fixa, preenche a coluna
  // (no celular, a caixa de 220 px no topo); a partir de lg, 1 / 2,05 ≈ 49% → 1176 / 2,05 ≈ 575
  editorial: {
    aspect: 'h-full',
    ratio: null,
    fit: 'cover',
    icon: 'heptagram',
    sizes: '(min-width: 1280px) 575px, (min-width: 1024px) 49vw, 100vw',
  },
  // slide do hero (.hero-visual de home.html, 1fr 1.15fr): largura toda no celular;
  // a partir de lg, 1.15 / 2.15 ≈ 54% → 1176 × 0,535 ≈ 630
  heroSlide: {
    aspect: 'h-full',
    ratio: null,
    fit: 'cover',
    icon: 'heptagram',
    sizes: '(min-width: 1280px) 630px, (min-width: 1024px) 54vw, 100vw',
  },
} as const satisfies Record<string, ImageUsageSpec>

type ImageUsageSpec = {
  /** Classe da caixa: a proporção (`aspect-*`) ou, sem proporção fixa, a altura do pai. */
  aspect: string
  ratio: string | null
  fit: 'contain' | 'cover'
  icon: IconName
  /** Trechos separados por ", "; o último, sem condição, é o celular. */
  sizes: string
  /**
   * Teto de densidade de pixels no celular: a foto vem no máximo neste múltiplo da caixa,
   * mesmo em tela mais densa (`imageSizes`).
   */
  phoneMaxDensity?: number
}

export type ImageUsage = keyof typeof IMAGE_USAGES

/** A tela de celular mais densa que existe (4×): até ela, o teto de densidade vale. */
const DENSEST_PHONE = 4

/**
 * O `sizes` que vai à foto. Com `phoneMaxDensity` (D), o celular ganha uma faixa por
 * densidade de tela acima de D: em tela de densidade r ≤ n, a caixa é declarada como
 * caixa × D / n, e o navegador (que pede caixa × r) recebe no máximo D × a caixa.
 * Não há no HTML um atributo de densidade máxima para foto fluida (srcset com `w`): o
 * `sizes` por densidade é a única forma. É o mesmo teto de 2× que o next/image já usa
 * em foto de largura fixa (srcset 1x, 2x).
 */
export function imageSizes(usage: ImageUsage): string {
  const { sizes, phoneMaxDensity }: ImageUsageSpec = IMAGE_USAGES[usage]
  return capPhoneDensity(sizes, phoneMaxDensity)
}

/** As faixas do `sizes`: só a vírgula de fora dos parênteses separa (a de `min(a, b)` não). */
function sizesEntries(sizes: string): string[] {
  const entries: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < sizes.length; i++) {
    if (sizes[i] === '(') depth++
    else if (sizes[i] === ')') depth--
    else if (sizes[i] === ',' && depth === 0) {
      entries.push(sizes.slice(start, i).trim())
      start = i + 1
    }
  }
  entries.push(sizes.slice(start).trim())
  return entries
}

/** O teto de densidade do `imageSizes`, para um `sizes` qualquer (a última faixa é a do celular). */
export function capPhoneDensity(sizes: string, phoneMaxDensity: number | undefined): string {
  if (!phoneMaxDensity) return sizes
  const entries = sizesEntries(sizes)
  const phone = entries.pop()!
  const box = phone.replace(/^calc(?=\()/, '') // calc(a - b) → (a - b), para multiplicar
  const caps: string[] = []
  for (let n = DENSEST_PHONE; n > phoneMaxDensity; n--) {
    caps.push(`(resolution > ${n - 1}dppx) calc(${box} * ${phoneMaxDensity} / ${n})`)
  }
  return [...entries, ...caps, phone].join(', ')
}

/** Foto cadastrada: `publicId` do Cloudinary (padrão) ou `src` local. Alt do cadastro; se vier vazio, a foto usa o `fallbackLabel`. */
export type StoreImageData = { alt: string } & (
  { publicId: string; src?: never } | { src: string; publicId?: never }
)
