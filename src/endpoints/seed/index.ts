import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import type { CollectionSlug, Payload, PayloadRequest, File } from 'payload'

import {
  byTitle,
  catalogProductData,
  catalogProducts,
  catalogVariantsData,
  materials,
  purposes,
} from './catalogProducts'
import { contactFormData } from './contact-form'
import { contactPageData } from './contact-page'
import { productGuiaData, productGuiaVariant } from './product-guia'
import { productVelaData } from './product-vela'
import { imageHatData } from './image-hat'
import { imageTshirtBlackData } from './image-tshirt-black'
import { imageTshirtWhiteData } from './image-tshirt-white'
import { DEFAULT_PRICE_LIMITS } from '@/lib/catalog/settings'
import { Address, Catalog, Shipping, Transaction, VariantOption } from '@/payload-types'
import { seedHome } from './seedHome'

// Quem aponta sai antes de quem é apontado: a home (hero → Orixás, relação
// obrigatória) antes das categorias e dos Orixás, senão o banco recusa apagar; as fotos
// por último, porque foto em uso num produto não pode ser apagada (`Media.ts`). O índice
// da busca também sai: os produtos saem direto do banco, sem o hook do plugin que tiraria
// a linha deles do índice.
export const SEED_CLEARS: CollectionSlug[] = [
  'search',
  'pages',
  'categories',
  'orixas',
  'purposes',
  'materials',
  'products',
  'forms',
  'form-submissions',
  'variants',
  'variantOptions',
  'variantTypes',
  'carts',
  'transactions',
  'addresses',
  'orders',
  'media',
]

/** Grupos de sinônimos da busca: cada linha é um grupo de termos que a busca trata como iguais. */
const SYNONYM_GROUPS = [
  // Orixás: o nome cadastrado primeiro, depois outras grafias e nomes (sem acento já é igual: "Oxossi" = "Oxóssi")
  ['Iemanjá', 'Yemanjá', 'Janaína'],
  ['Oxóssi', 'Odé'],
  ['Ogum', 'Ogun'],
  ['Xangô', 'Shango'],
  ['Iansã', 'Oyá'],
  ['Oxum', 'Oshun'],
  ['Obaluaiê', 'Omulu', 'Omolu'],
  ['Nanã', 'Nanã Buruquê'],
  // produtos
  ['guia', 'fio de contas', 'colar'],
]

/**
 * Global "Catálogo": as faixas de preço do protótipo e a lista inicial de
 * sinônimos (o dono revisa e edita no painel).
 */
export const catalogSettingsData = {
  priceLimits: DEFAULT_PRICE_LIMITS.map((value) => ({ value })),
  synonyms: SYNONYM_GROUPS.map((terms) => ({ terms: terms.map((term) => ({ term })) })),
} satisfies Omit<Catalog, 'id'>

/**
 * Global "Frete": CEP do centro de Santo André como placeholder (o dono troca
 * no painel pelo CEP real de onde os pacotes saem), 1 dia útil para postar,
 * PAC e SEDEX ligados.
 */
export const shippingSettingsData = {
  originCep: '09010000',
  handlingDays: 1,
  services: ['pac', 'sedex'],
} satisfies Omit<Shipping, 'id'>

const colorVariantOptions = [
  { label: 'Preta', value: 'preta' },
  { label: 'Branca', value: 'branca' },
]

const baseAddressBRData: Transaction['billingAddress'] = {
  title: 'Sr.',
  firstName: 'João',
  lastName: 'Silva',
  phone: '11987654321',
  company: 'Empresa Exemplo',
  addressLine1: 'Avenida Paulista, 1000',
  addressLine2: 'Sala 100',
  city: 'São Paulo',
  state: 'SP',
  postalCode: '01310-100',
  country: 'BR',
}

const secondAddressBRData: Transaction['billingAddress'] = {
  title: 'Sra.',
  firstName: 'Maria',
  lastName: 'Souza',
  phone: '21987654321',
  addressLine1: 'Rua das Laranjeiras, 200',
  addressLine2: 'Apto 301',
  city: 'Rio de Janeiro',
  state: 'RJ',
  postalCode: '22240-006',
  country: 'BR',
}

/**
 * Apaga o conteúdo da loja e grava o de exemplo. Roda pela rota `/next/seed` do dev (que
 * recusa em produção) e pelo `test:net` no banco de teste (`tests/net/product-data.net.spec.ts`).
 * Grava com `disableRevalidate` onde o hook revalidaria: quem limpa o cache é a rota.
 */
export const seed = async ({
  payload,
  req,
}: {
  payload: Payload
  req: PayloadRequest
}): Promise<void> => {
  payload.logger.info('Seeding database...')

  payload.logger.info(`— Clearing collections...`)

  // Os submenus do cabeçalho apontam para categorias: saem antes delas, para
  // não ficar submenu sem categoria (o banco deixa a referência null) até o
  // `seedHome` regravar o cabeçalho inteiro.
  await payload.updateGlobal({
    slug: 'header',
    data: { megaMenus: [] },
    context: { disableRevalidate: true },
  })

  for (const collection of SEED_CLEARS) {
    if (collection === 'media') {
      // Linha sem arquivo (tests/helpers/media.ts) sai direto; o resto pelo `payload.delete`,
      // que roda o hook que apaga o arquivo no Cloudinary. Uma falha lá só vai para o log
      // (o plugin a engole) e o arquivo fica; a linha sai do mesmo jeito.
      await payload.db.deleteMany({
        collection,
        req,
        where: { cloudinaryPublicId: { exists: false } },
      })
      const { errors } = await payload.delete({ collection, req, where: {}, depth: 0 })
      // o `delete` com `where` não lança: devolve as falhas, que não podem passar em silêncio
      if (errors.length > 0) {
        throw new Error(`Seed: ${errors.length} foto(s) não apagada(s): ${errors[0]!.message}`)
      }
      continue
    }
    await payload.db.deleteMany({ collection, req, where: {} })
    if (payload.collections[collection].config.versions) {
      await payload.db.deleteVersions({ collection, req, where: {} })
    }
  }

  payload.logger.info(`— Seeding customer and customer data...`)

  await payload.delete({
    collection: 'users',
    depth: 0,
    where: {
      email: {
        equals: 'customer@example.com',
      },
    },
  })

  payload.logger.info(`— Seeding media...`)

  // Imagens provisórias do próprio repositório (sem rede): as fotos reais entram na etapa 22.
  const [imageHatBuffer, imageTshirtBlackBuffer, imageTshirtWhiteBuffer] = await Promise.all([
    localFile('hat-logo.png'),
    localFile('tshirt-black.png'),
    localFile('tshirt-white.png'),
  ])

  const [customer, imageHat, imageTshirtBlack, imageTshirtWhite] = await Promise.all([
    payload.create({
      collection: 'users',
      data: {
        name: 'Customer',
        email: 'customer@example.com',
        password: 'password',
        roles: ['customer'],
      },
    }),
    payload.create({
      collection: 'media',
      data: imageHatData,
      file: imageHatBuffer,
    }),
    payload.create({
      collection: 'media',
      data: imageTshirtBlackData,
      file: imageTshirtBlackBuffer,
    }),
    payload.create({
      collection: 'media',
      data: imageTshirtWhiteData,
      file: imageTshirtWhiteBuffer,
    }),
  ])

  payload.logger.info(`— Seeding catalog settings...`)

  await payload.updateGlobal({
    slug: 'catalog',
    data: catalogSettingsData,
    context: { disableRevalidate: true },
  })

  payload.logger.info(`— Seeding shipping settings...`)

  await payload.updateGlobal({ slug: 'shipping', data: shippingSettingsData })

  // antes do cabeçalho: os links "Por material"/"Por finalidade" dos submenus filtram por eles
  payload.logger.info(`— Seeding purposes and materials...`)

  const [purposeDocs, materialDocs] = await Promise.all([
    Promise.all(
      purposes.map((title) => payload.create({ collection: 'purposes', data: { title } })),
    ),
    Promise.all(
      materials.map((title) => payload.create({ collection: 'materials', data: { title } })),
    ),
  ])

  // categorias (uma a uma, na ordem do menu), Orixás, home, cabeçalho e rodapé do protótipo
  payload.logger.info(`— Seeding home, header, footer, categories and orixás...`)
  await seedHome(payload)

  const [{ docs: categoryDocs }, { docs: orixaDocs }] = await Promise.all([
    payload.find({ collection: 'categories', depth: 0, pagination: false }),
    payload.find({ collection: 'orixas', depth: 0, pagination: false }),
  ])

  payload.logger.info(`— Seeding variant types and options...`)

  const colorVariantType = await payload.create({
    collection: 'variantTypes',
    data: {
      name: 'cor',
      label: 'Cor',
    },
  })

  const [black, white]: VariantOption[] = await Promise.all(
    colorVariantOptions.map((option) => {
      return payload.create({
        collection: 'variantOptions',
        data: {
          ...option,
          variantType: colorVariantType.id,
        },
      })
    }),
  )

  payload.logger.info(`— Seeding products...`)

  const productVela = await payload.create({
    collection: 'products',
    depth: 0,
    data: productVelaData({
      galleryImage: imageHat,
      metaImage: imageHat,
      categories: [byTitle(categoryDocs, 'Velas')],
      orixas: [byTitle(orixaDocs, 'Oxalá')],
      purposes: [byTitle(purposeDocs, 'Congá'), byTitle(purposeDocs, 'Iniciantes')],
      materials: [byTitle(materialDocs, 'Parafina')],
    }),
  })

  const productGuia = await payload.create({
    collection: 'products',
    depth: 0,
    data: productGuiaData({
      galleryImages: [
        { image: imageTshirtBlack, variantOption: black },
        { image: imageTshirtWhite, variantOption: white },
      ],
      metaImage: imageTshirtBlack,
      variantTypes: [colorVariantType],
      categories: [byTitle(categoryDocs, 'Guias')],
      orixas: [byTitle(orixaDocs, 'Oxalá'), byTitle(orixaDocs, 'Ogum')],
      purposes: [byTitle(purposeDocs, 'Proteção')],
      materials: [byTitle(materialDocs, 'Miçanga')],
    }),
  })

  const [guiaBrancaVariant, guiaPretaVariant] = await Promise.all([
    payload.create({
      collection: 'variants',
      depth: 0,
      data: productGuiaVariant({
        product: productGuia,
        variantOptions: [white],
        sku: 'GUI-MIC-BRA',
      }),
    }),
    payload.create({
      collection: 'variants',
      depth: 0,
      data: productGuiaVariant({
        product: productGuia,
        variantOptions: [black],
        sku: 'GUI-MIC-PRE',
        inventory: 0,
      }),
    }),
  ])

  // Provisórios para encher categorias e filtros (mais de 12 em Guias: paginação), um a um.
  payload.logger.info(`— Seeding provisional catalog products...`)

  const catalogRefs = {
    categories: categoryDocs,
    orixas: orixaDocs,
    purposes: purposeDocs,
    materials: materialDocs,
    images: { vela: imageHat, guiaPreta: imageTshirtBlack, guiaBranca: imageTshirtWhite },
    variantType: colorVariantType,
    variantOptions: [black, white],
  }

  for (const item of catalogProducts) {
    const product = await payload.create({
      collection: 'products',
      depth: 0,
      data: catalogProductData(item, catalogRefs),
    })
    for (const data of catalogVariantsData(item, product, catalogRefs)) {
      await payload.create({ collection: 'variants', depth: 0, data })
    }
  }

  payload.logger.info(`— Seeding contact form...`)

  const contactForm = await payload.create({
    collection: 'forms',
    depth: 0,
    data: contactFormData(),
  })

  payload.logger.info(`— Seeding pages...`)

  await payload.create({
    collection: 'pages',
    depth: 0,
    data: contactPageData({
      contactForm: contactForm,
    }),
  })

  payload.logger.info(`— Seeding addresses...`)

  await payload.create({
    collection: 'addresses',
    depth: 0,
    data: {
      customer: customer.id,
      ...(baseAddressBRData as Address),
    },
  })

  await payload.create({
    collection: 'addresses',
    depth: 0,
    data: {
      customer: customer.id,
      ...(secondAddressBRData as Address),
    },
  })

  payload.logger.info(`— Seeding transactions...`)

  await payload.create({
    collection: 'transactions',
    data: {
      currency: 'BRL',
      customer: customer.id,
      paymentMethod: 'mercadopago',
      mercadopago: { paymentId: 'exemplo-seed-1' },
      status: 'pending',
      billingAddress: baseAddressBRData,
    },
  })

  const succeededTransaction = await payload.create({
    collection: 'transactions',
    data: {
      currency: 'BRL',
      customer: customer.id,
      paymentMethod: 'mercadopago',
      mercadopago: { paymentId: 'exemplo-seed-2' },
      status: 'succeeded',
      billingAddress: baseAddressBRData,
    },
  })

  payload.logger.info(`— Seeding carts...`)

  // This cart is open as it's created now
  await payload.create({
    collection: 'carts',
    data: {
      customer: customer.id,
      currency: 'BRL',
      items: [
        {
          product: productGuia.id,
          variant: guiaPretaVariant.id,
          quantity: 1,
        },
      ],
    },
  })

  const oldTimestamp = new Date('2023-01-01T00:00:00Z').toISOString()

  // Cart is abandoned because it was created long in the past
  await payload.create({
    collection: 'carts',
    data: {
      currency: 'BRL',
      createdAt: oldTimestamp,
      items: [
        {
          product: productVela.id,
          quantity: 1,
        },
      ],
    },
  })

  // Cart is purchased because it has a purchasedAt date
  await payload.create({
    collection: 'carts',
    data: {
      customer: customer.id,
      currency: 'BRL',
      purchasedAt: new Date().toISOString(),
      subtotal: 7499,
      items: [
        {
          product: productGuia.id,
          variant: guiaBrancaVariant.id,
          quantity: 1,
        },
        {
          product: productGuia.id,
          variant: guiaPretaVariant.id,
          quantity: 1,
        },
      ],
    },
  })

  payload.logger.info(`— Seeding orders...`)

  await payload.create({
    collection: 'orders',
    data: {
      amount: 7499,
      currency: 'BRL',
      customer: customer.id,
      shippingAddress: baseAddressBRData,
      items: [
        {
          product: productGuia.id,
          variant: guiaBrancaVariant.id,
          quantity: 1,
        },
        {
          product: productGuia.id,
          variant: guiaPretaVariant.id,
          quantity: 1,
        },
      ],
      status: 'completed',
      transactions: [succeededTransaction.id],
    },
  })

  await payload.create({
    collection: 'orders',
    data: {
      amount: 7499,
      currency: 'BRL',
      customer: customer.id,
      shippingAddress: baseAddressBRData,
      items: [
        {
          product: productGuia.id,
          variant: guiaBrancaVariant.id,
          quantity: 1,
        },
        {
          product: productGuia.id,
          variant: guiaPretaVariant.id,
          quantity: 1,
        },
      ],
      status: 'processing',
      transactions: [succeededTransaction.id],
    },
  })

  payload.logger.info('Seeded database successfully!')
}

const seedDir = path.dirname(fileURLToPath(import.meta.url))

/** Arquivo de imagem desta pasta no formato que o `payload.create` espera. */
async function localFile(name: string, saveAs = name): Promise<File> {
  const data = await readFile(path.join(seedDir, name))
  return { name: saveAs, data, mimetype: 'image/png', size: data.byteLength }
}
