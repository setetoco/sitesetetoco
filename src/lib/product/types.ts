import type { SerializedEditorState } from '@payloadcms/richtext-lexical/lexical'

import type { IconName } from '@/components/ui/icon'
import type { StoreImageData } from '@/lib/imageUsages'

/** Opção de variação que a página oferece (só as usadas por variação oferecida). */
export type VariantChoice = {
  id: number
  label: string
  /** `slugifyPt(value)`: o pedaço do endereço (`?variacao=verde-musgo`). */
  slug: string
}

/** Um tipo de variação do produto (Cor, Tamanho), na ordem do cadastro, com as opções na ordem do cadastro. */
export type VariantGroup = { typeId: number; label: string; options: VariantChoice[] }

/** Altura × largura × comprimento do pacote, em cm. */
export type DimensionsCm = { height: number; width: number; length: number }

/** Variação publicada do produto. */
export type PageVariant = {
  id: number
  /** Ids das opções (uma por tipo). */
  optionIds: number[]
  /** `fromPriceCents(variant)`: preço vendável em centavos, ou null. */
  cents: number | null
  inventory: number
  sku: string | null
  /** Peso do pacote em gramas; sem ele (linha antiga), null. */
  weightGrams: number | null
  /** Só com as três medidas; senão null. */
  dimensionsCm: DimensionsCm | null
}

/** Foto da galeria; `optionId` = a opção de variação a que ela pertence, se houver. */
export type GalleryPhoto = { image: StoreImageData; optionId: number | null }

/** O que a página de produto mostra, lido de uma vez do banco (`src/lib/product/load.ts`). */
export type ProductPageData = {
  id: number
  slug: string
  title: string
  /** Lido no modo rascunho (pré-visualização do painel): página com `noindex`. */
  isDraft: boolean
  /** "A partir de" em centavos (`lowestPriceCents`). */
  cents: number
  hasVariants: boolean
  /** Estoque do produto sem variação. */
  inventory: number
  sku: string | null
  groups: VariantGroup[]
  /** As variações oferecidas (`offeredVariants`), na ordem do cadastro. */
  variants: PageVariant[]
  gallery: GalleryPhoto[]
  /** 1ª categoria do produto. */
  /** 1ª categoria; o desenho (`icon`) é o substituto da foto. */
  category: { title: string; slug: string; icon: IconName } | null
  /** Nomes dos materiais, na ordem do produto. */
  materials: string[]
  weightGrams: number | null
  dimensionsCm: DimensionsCm | null
  origin: string | null
  safetyNotice: string | null
  description: SerializedEditorState | null
  usageCare: SerializedEditorState | null
  meta: {
    title: string | null
    description: string | null
    image: { url: string; width: number; height: number; alt: string } | null
  }
}
