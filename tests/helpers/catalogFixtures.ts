import type { Payload, RequiredDataFromCollectionSlug } from 'payload'

import { paragraph } from '../../src/endpoints/seed/richText'
import type { Product } from '../../src/payload-types'
import { fakeMedia } from './media'

/**
 * Catálogo do e2e (tests/e2e/catalog.e2e.spec.ts) no banco de TESTE: uma
 * categoria com 14 produtos publicados (12 por página: 2 páginas) e 1 rascunho,
 * Orixás do seed da home, finalidades e materiais próprios e preços conhecidos
 * nas faixas padrão (até R$ 50, R$ 50 a R$ 100, R$ 100 a R$ 200, acima de
 * R$ 200), 1 esgotado e 1 com variações. Foto sem arquivo (`fakeMedia`): o
 * card mostra o desenho de "sem foto". Só o com variações (13) tem os campos da
 * página de produto (descrição, ficha, aviso, uso e cuidados) e fotos próprias,
 * 1 por tamanho; os outros (o 01 é o da página sem essas seções) não têm nenhum.
 *
 * O catálogo é cacheado (tag `catalog`): gravar depois que o servidor subiu
 * não aparece na loja. Por isso o `webServer` do e2e grava antes do
 * `pnpm dev` (`seedHomeCli.ts --catalog-fixtures`). Acha ou cria pelo slug:
 * rodar de novo não duplica, e só mexe nas linhas daqui. Fora do Next, sem
 * revalidar (`disableRevalidate`).
 */

const context = { disableRevalidate: true }

/** Nome comprido: em 320 px o caminho "Início / …" quebra em duas linhas. */
export const FIXTURE_CATEGORY = {
  slug: 'e2e-artigos-de-teste',
  title: 'Artigos de teste do catálogo completo',
}

const PURPOSES = [
  { slug: 'e2e-protecao', title: 'Proteção de teste' },
  { slug: 'e2e-limpeza', title: 'Limpeza de teste' },
]
const MATERIALS = [
  { slug: 'e2e-cera', title: 'Cera de teste' },
  { slug: 'e2e-cristal', title: 'Cristal de teste' },
]

const MEDIA_FILENAME = 'e2e-catalogo-sem-arquivo.webp'
/** Começo do id falso do Cloudinary que o `showFixturePhotos` dá às fotos do produto 13. */
const FAKE_PUBLIC_ID_PREFIX = 'e2e-sem-arquivo/'
const VARIANT_TYPE = { name: 'e2e-catalogo-tamanho', label: 'Tamanho' }
const VARIANT_OPTIONS = [
  { value: 'e2e-pequena', label: 'Pequena' },
  { value: 'e2e-grande', label: 'Grande' },
]

type FixtureVariant = { option: string; sku: string; cents: number; inventory: number }

/**
 * Peso e medidas do pacote, que publicar exige no produto sem variações e em cada variação
 * (src/fields/shippingData.ts): os da vela de 7 dias nos simples e os da guia nas variações
 * do 13, como no seed. O e2e não confere esses números.
 */
const SIMPLE_SHIPPING = { weight: 350, height: 15, width: 6, length: 6 }
const VARIANT_SHIPPING = { weight: 40, height: 3, width: 10, length: 15 }

/** Foto própria do produto (mídia sem arquivo, pelo `filename`); `option` = `value` da opção. */
type FixturePhoto = { alt: string; filename: string; option?: string }

type FixtureDetails = Pick<
  RequiredDataFromCollectionSlug<'products'>,
  'description' | 'safetyNotice' | 'origin' | 'usageCare' | 'weight' | 'height' | 'width' | 'length'
>

export type FixtureProduct = {
  slug: string
  title: string
  /** `E2E-CAT-<n>`, como o das variações. */
  sku: string
  cents: number
  /** Slugs dos Orixás gravados pelo `seedHome`. */
  orixa: string
  purpose: string
  material: string
  inventory: number
  draft?: boolean
  variants?: FixtureVariant[]
  /** Campos da página de produto, gravados como estão. */
  details?: FixtureDetails
  /** Galeria na ordem; sem isto, a foto única compartilhada. */
  photos?: FixturePhoto[]
}

const product = (
  n: number,
  title: string,
  cents: number,
  orixa: string,
  rest: Partial<FixtureProduct> = {},
): FixtureProduct => ({
  slug: `e2e-catalogo-${String(n).padStart(2, '0')}`,
  title,
  sku: `E2E-CAT-${String(n).padStart(2, '0')}`,
  cents,
  orixa,
  purpose: 'e2e-protecao',
  material: 'e2e-cera',
  inventory: 10,
  ...rest,
})

/** Na ordem de criação (a "Relevância" sem busca mostra os mais novos primeiro). */
export const FIXTURE_PRODUCTS: FixtureProduct[] = [
  product(1, 'Vela de teste vermelha', 1990, 'ogum'),
  product(2, 'Vela de teste amarela', 2190, 'oxum', { purpose: 'e2e-limpeza' }),
  product(3, 'Vela de teste azul', 2290, 'iemanja', { purpose: 'e2e-limpeza' }),
  product(4, 'Guia de teste de Ogum', 3490, 'ogum', { material: 'e2e-cristal' }),
  product(5, 'Guia de teste de Xangô', 3890, 'xango', { material: 'e2e-cristal' }),
  product(6, 'Guia de teste de Oxum', 4490, 'oxum', { material: 'e2e-cristal' }),
  product(7, 'Firma de teste de Ogum', 5490, 'ogum'),
  product(8, 'Firma de teste de Iemanjá', 6990, 'iemanja', { purpose: 'e2e-limpeza' }),
  product(9, 'Imagem de teste de Xangô', 8990, 'xango', { material: 'e2e-cristal' }),
  product(10, 'Imagem de teste de Ogum', 12900, 'ogum', { material: 'e2e-cristal' }),
  product(11, 'Imagem de teste de Oxum', 15900, 'oxum', { material: 'e2e-cristal' }),
  product(12, 'Kit de teste de Iemanjá', 24900, 'iemanja', { purpose: 'e2e-limpeza' }),
  // "a partir de R$ 32,90": a variação mais barata (a grande está esgotada). Nome comprido:
  // a linha da paleta de busca em 320 px (tests/e2e/search.e2e.spec.ts) quebra o nome.
  product(
    13,
    'Guia de teste com tamanhos pequena e grande de miçangas cristalinas',
    3290,
    'xango',
    {
      inventory: 0,
      variants: [
        { option: 'e2e-pequena', sku: 'E2E-CAT-13-P', cents: 3290, inventory: 5 },
        { option: 'e2e-grande', sku: 'E2E-CAT-13-G', cents: 3990, inventory: 0 },
      ],
      details: {
        description: paragraph('Guia de teste em miçangas, nos tamanhos Pequena e Grande.'),
        safetyNotice: 'Contém peças pequenas: mantenha longe de crianças.',
        origin: 'Brasil',
        usageCare: paragraph(
          'Guarde em local seco, longe do sol. Para limpar, use um pano macio e seco.',
        ),
        weight: 40,
        height: 2,
        width: 30,
        length: 30,
      },
      photos: [
        { alt: 'Guia de teste — foto 1', filename: 'e2e-catalogo-13-foto-1.webp' },
        { alt: 'Guia de teste — foto 2', filename: 'e2e-catalogo-13-foto-2.webp' },
        {
          alt: 'Guia de teste — foto 3, tamanho Pequena',
          filename: 'e2e-catalogo-13-foto-3.webp',
          option: 'e2e-pequena',
        },
        {
          alt: 'Guia de teste — foto 4, tamanho Grande',
          filename: 'e2e-catalogo-13-foto-4.webp',
          option: 'e2e-grande',
        },
      ],
    },
  ),
  // O mais barato de todos, mas esgotado: vai para o fim em qualquer ordem.
  product(14, 'Vela de teste esgotada', 1590, 'ogum', { inventory: 0 }),
  // Rascunho, ainda mais barato e de Ogum: nunca aparece nem conta.
  product(15, 'Vela de teste em rascunho', 1290, 'ogum', { draft: true }),
]

async function findBySlug(
  payload: Payload,
  collection: 'categories' | 'orixas' | 'purposes' | 'materials',
  slug: string,
) {
  const { docs } = await payload.find({
    collection,
    where: { slug: { equals: slug } },
    depth: 0,
    limit: 1,
    pagination: false,
  })
  return docs[0]?.id as number | undefined
}

/**
 * O produto do e2e já gravado, com o nome que está no banco. O rascunho também
 * conta: senão rodar de novo criaria outro.
 */
async function findProduct(payload: Payload, slug: string) {
  const { docs } = await payload.find({
    collection: 'products',
    where: { slug: { equals: slug } },
    depth: 0,
    limit: 1,
    pagination: false,
    draft: true,
  })
  const found = docs[0]
  return found ? { id: found.id as number, title: found.title } : undefined
}

async function ensureList(
  payload: Payload,
  collection: 'categories' | 'purposes' | 'materials',
  { slug, title }: { slug: string; title: string },
): Promise<number> {
  const found = await findBySlug(payload, collection, slug)
  if (found !== undefined) return found
  return (await payload.create({ collection, data: { title, slug }, context })).id
}

/** Mídia sem arquivo do e2e, achada ou criada pelo `filename`. */
async function ensureMedia(payload: Payload, alt: string, filename: string): Promise<number> {
  const { docs } = await payload.find({
    collection: 'media',
    where: { filename: { equals: filename } },
    depth: 0,
    limit: 1,
    pagination: false,
  })
  return (docs[0]?.id as number | undefined) ?? fakeMedia(payload, alt, filename)
}

/** Tipo de variação e as opções dele (pelo `value`). */
async function ensureVariantOptions(
  payload: Payload,
): Promise<{ typeId: number; optionIds: Record<string, number> }> {
  const { docs: types } = await payload.find({
    collection: 'variantTypes',
    where: { name: { equals: VARIANT_TYPE.name } },
    depth: 0,
    limit: 1,
    pagination: false,
  })
  const typeId =
    types[0]?.id ??
    (await payload.create({ collection: 'variantTypes', data: VARIANT_TYPE, context })).id
  const ids: Record<string, number> = {}
  for (const option of VARIANT_OPTIONS) {
    const { docs } = await payload.find({
      collection: 'variantOptions',
      where: { and: [{ variantType: { equals: typeId } }, { value: { equals: option.value } }] },
      depth: 0,
      limit: 1,
      pagination: false,
    })
    ids[option.value] =
      docs[0]?.id ??
      (
        await payload.create({
          collection: 'variantOptions',
          data: { ...option, variantType: typeId },
          context,
        })
      ).id
  }
  return { typeId, optionIds: ids }
}

/** Os campos da página de produto que o e2e confere no produto já gravado. */
export type FixtureProductFields = Pick<
  Product,
  'description' | 'safetyNotice' | 'origin' | 'usageCare' | 'gallery'
>

type LexicalNode = { text?: string; children?: LexicalNode[] }

/** O texto inteiro de um rich text do Lexical, um bloco por linha (P-2011: não só o 1º parágrafo). */
function richTextPlain(doc: Product['usageCare']): string | undefined {
  if (!doc) return undefined
  const textOf = (node: LexicalNode): string =>
    node.text ?? (node.children ?? []).map(textOf).join('')
  return (doc.root.children as LexicalNode[]).map(textOf).join('\n')
}

/**
 * O produto gravado ficou de antes de uma mudança nesta lista (descrição, aviso,
 * origem, uso e cuidados ou o número de fotos)? O seed não atualiza produto já gravado:
 * se ficou velho, quem chama apaga as fixtures e grava de novo.
 */
export function productFixtureIsStale(doc: FixtureProductFields, item: FixtureProduct): boolean {
  const details = item.details
  return (
    richTextPlain(doc.description) !== richTextPlain(details?.description) ||
    (doc.safetyNotice ?? undefined) !== details?.safetyNotice ||
    (doc.origin ?? undefined) !== details?.origin ||
    richTextPlain(doc.usageCare) !== richTextPlain(details?.usageCare) ||
    (doc.gallery?.length ?? 0) !== (item.photos?.length ?? 1)
  )
}

/** Os arquivos das fotos próprias dos produtos do e2e (as que o `showFixturePhotos` mexe). */
const PHOTO_FILENAMES = FIXTURE_PRODUCTS.flatMap(({ photos }) =>
  (photos ?? []).map(({ filename }) => filename),
)

/**
 * Tira qualquer id do Cloudinary das fotos do e2e: o falso do `showFixturePhotos`
 * ou o de verdade do `showRealGuidePhotos` (tests/helpers/productPhoto.ts). Uma
 * rodada morta no meio (sem teardown) o deixa no banco, e o `ensureMedia` reusa
 * a linha pelo arquivo: o seed chama isto antes de gravar, e toda rodada começa
 * com as fotos sem arquivo. Essas linhas nunca são donas de um arquivo (a mídia
 * de verdade é outra linha, pelo `alt`), então limpar não perde nada.
 */
export async function clearFixturePhotoIds(payload: Payload): Promise<void> {
  await payload.db.updateMany({
    collection: 'media',
    where: {
      and: [{ filename: { in: PHOTO_FILENAMES } }, { cloudinaryPublicId: { exists: true } }],
    },
    data: { cloudinaryPublicId: null },
  })
}

/**
 * Grava o que falta do catálogo do e2e. Devolve quantos produtos e variações
 * criou (0 = já estava tudo).
 */
export async function seedCatalogFixtures(payload: Payload): Promise<number> {
  await clearFixturePhotoIds(payload)
  let created = 0
  const orCreate = async (found: number | undefined, make: () => Promise<number>) => {
    if (found !== undefined) return found
    created++
    return make()
  }

  const category = await ensureList(payload, 'categories', FIXTURE_CATEGORY)
  const purposes: Record<string, number> = {}
  for (const item of PURPOSES) purposes[item.slug] = await ensureList(payload, 'purposes', item)
  const materials: Record<string, number> = {}
  for (const item of MATERIALS) materials[item.slug] = await ensureList(payload, 'materials', item)
  const image = await ensureMedia(payload, 'Foto de teste', MEDIA_FILENAME)
  const options = await ensureVariantOptions(payload)

  for (const item of FIXTURE_PRODUCTS) {
    const orixa = await findBySlug(payload, 'orixas', item.orixa)
    if (orixa === undefined) throw new Error(`Fixture do catálogo: falta o Orixá ${item.orixa}`)
    const status = item.draft ? 'draft' : 'published'
    const gallery: { image: number; variantOption?: number }[] = item.photos ? [] : [{ image }]
    for (const photo of item.photos ?? []) {
      gallery.push({
        image: await ensureMedia(payload, photo.alt, photo.filename),
        ...(photo.option ? { variantOption: options.optionIds[photo.option]! } : {}),
      })
    }
    const existing = await findProduct(payload, item.slug)
    // O nome mudou nesta lista desde a última gravação: o produto já gravado acompanha.
    if (existing && existing.title !== item.title) {
      await payload.update({
        collection: 'products',
        id: existing.id,
        data: { title: item.title },
        draft: item.draft ?? false,
        context,
      })
    }
    const id = await orCreate(
      existing?.id,
      async () =>
        (
          await payload.create({
            collection: 'products',
            data: {
              title: item.title,
              slug: item.slug,
              gallery,
              categories: [category],
              orixas: [orixa],
              purposes: [purposes[item.purpose]!],
              materials: [materials[item.material]!],
              inventory: item.inventory,
              priceInBRLEnabled: true,
              priceInBRL: item.cents,
              _status: status,
              sku: item.sku,
              ...(item.variants
                ? { enableVariants: true, variantTypes: [options.typeId] }
                : SIMPLE_SHIPPING),
              ...item.details,
            },
            draft: item.draft ?? false,
            context,
          })
        ).id,
    )
    for (const variant of item.variants ?? []) {
      const { docs } = await payload.find({
        collection: 'variants',
        where: { sku: { equals: variant.sku } },
        depth: 0,
        limit: 1,
        pagination: false,
      })
      await orCreate(
        docs[0]?.id,
        async () =>
          (
            await payload.create({
              collection: 'variants',
              data: {
                product: id,
                options: [options.optionIds[variant.option]!],
                sku: variant.sku,
                ...VARIANT_SHIPPING,
                inventory: variant.inventory,
                priceInBRLEnabled: true,
                priceInBRL: variant.cents,
                _status: 'published',
              },
              context,
            })
          ).id,
      )
    }
  }
  return created
}

/**
 * Apaga só as linhas daqui (pelo slug, sku, nome ou arquivo), dependentes
 * primeiro. Não revalida: quem chama refaz o cache do servidor de dev.
 */
export async function deleteCatalogFixtures(payload: Payload): Promise<void> {
  const slugs = FIXTURE_PRODUCTS.map(({ slug }) => slug)
  const mediaFiles = [MEDIA_FILENAME, ...PHOTO_FILENAMES]
  const skus = FIXTURE_PRODUCTS.flatMap(({ variants }) => (variants ?? []).map(({ sku }) => sku))
  await payload.delete({ collection: 'variants', where: { sku: { in: skus } }, context })
  await payload.delete({
    collection: 'products',
    // o rascunho também tem linha na coleção (não só na de versões): sai junto
    where: { slug: { in: slugs } },
    context,
  })
  const { docs: types } = await payload.find({
    collection: 'variantTypes',
    where: { name: { equals: VARIANT_TYPE.name } },
    depth: 0,
    pagination: false,
  })
  for (const type of types) {
    await payload.delete({
      collection: 'variantOptions',
      where: { variantType: { equals: type.id } },
      context,
    })
    await payload.delete({ collection: 'variantTypes', id: type.id, context })
  }
  await payload.delete({
    collection: 'categories',
    where: { slug: { equals: FIXTURE_CATEGORY.slug } },
    context,
  })
  for (const [collection, items] of [
    ['purposes', PURPOSES],
    ['materials', MATERIALS],
  ] as const) {
    await payload.delete({
      collection,
      where: { slug: { in: items.map(({ slug }) => slug) } },
      context,
    })
  }
  // Mídia sem arquivo: sai direto do banco, sem o hook que apagaria no Cloudinary. A do
  // `showFixturePhotos` (id falso) também: uma rodada abortada não a deixa para trás.
  await payload.db.deleteMany({
    collection: 'media',
    where: {
      and: [
        { filename: { in: mediaFiles } },
        {
          or: [
            { cloudinaryPublicId: { exists: false } },
            { cloudinaryPublicId: { contains: FAKE_PUBLIC_ID_PREFIX } },
          ],
        },
      ],
    },
  })
}

/**
 * A página do produto só mostra foto com id do Cloudinary (src/lib/product/load.ts), e as
 * fotos do 13 não têm arquivo. Aqui cada uma ganha um id falso (`e2e-sem-arquivo/<arquivo>`),
 * direto no banco, sem hook: a galeria, as miniaturas e o zoom aparecem, e quem chama responde
 * pelo Cloudinary no navegador (`page.route`). Só para a spec da página do produto: na vitrine,
 * o navegador pediria ao Cloudinary uma foto que não existe. O `deleteCatalogFixtures` apaga
 * essas linhas junto. Não revalida: quem chama refaz o cache da página.
 */
export async function showFixturePhotos(payload: Payload): Promise<void> {
  for (const { photos } of FIXTURE_PRODUCTS) {
    for (const { filename } of photos ?? []) {
      await payload.db.updateMany({
        collection: 'media',
        where: { filename: { equals: filename } },
        data: { cloudinaryPublicId: `${FAKE_PUBLIC_ID_PREFIX}${filename}` },
      })
    }
  }
}
