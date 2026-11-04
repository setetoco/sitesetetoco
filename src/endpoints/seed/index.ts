import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import type { CollectionSlug, GlobalSlug, Payload, PayloadRequest, File } from 'payload'

import { contactFormData } from './contact-form'
import { contactPageData } from './contact-page'
import { productGuiaData, productGuiaVariant } from './product-guia'
import { productVelaData } from './product-vela'
import { homePageData } from './home'
import { imageHatData } from './image-hat'
import { imageTshirtBlackData } from './image-tshirt-black'
import { imageTshirtWhiteData } from './image-tshirt-white'
import { imageHero1Data } from './image-hero-1'
import { Address, Category, Transaction, VariantOption } from '@/payload-types'
import { slugifyPt } from '@/fields/slug'
import { CATEGORIES } from '@/lib/categories'
import { CATEGORY_ICONS } from '@/lib/categoryIcons'

const collections: CollectionSlug[] = [
  'categories',
  'orixas',
  'purposes',
  'materials',
  'media',
  'pages',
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
]

const categories = CATEGORIES

const orixas = [
  { title: 'Oxalá', sense: 'Fé' },
  { title: 'Logunan', sense: 'Religião' },
  { title: 'Ogum', sense: 'Lei' },
  { title: 'Oxóssi', sense: 'Conhecimento' },
  { title: 'Xangô', sense: 'Justiça' },
  { title: 'Iansã', sense: 'Lei e Tempo' },
  { title: 'Oxum', sense: 'Amor' },
  { title: 'Oxumaré', sense: 'Renovação' },
  { title: 'Obá', sense: 'Conhecimento' },
  { title: 'Obaluaiê', sense: 'Evolução' },
  { title: 'Nanã', sense: 'Decantação' },
  { title: 'Iemanjá', sense: 'Geração' },
]

const purposes = ['Proteção', 'Congá', 'Iniciantes']

const materials = ['Parafina', 'Miçanga', 'Pedra natural']

const colorVariantOptions = [
  { label: 'Preta', value: 'preta' },
  { label: 'Branca', value: 'branca' },
]

const globals: GlobalSlug[] = ['header', 'footer']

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

// Next.js revalidation errors are normal when seeding the database without a server running
// i.e. running `yarn seed` locally instead of using the admin UI within an active app
// The app is not running to revalidate the pages and so the API routes are not available
// These error messages can be ignored: `Error hitting revalidate route for...`
export const seed = async ({
  payload,
  req,
}: {
  payload: Payload
  req: PayloadRequest
}): Promise<void> => {
  payload.logger.info('Seeding database...')

  // we need to clear the media directory before seeding
  // as well as the collections and globals
  // this is because while `yarn seed` drops the database
  // the custom `/api/seed` endpoint does not
  payload.logger.info(`— Clearing collections and globals...`)

  // clear the database
  await Promise.all(
    globals.map((global) =>
      payload.updateGlobal({
        slug: global,
        data: {
          navItems: [],
        },
        depth: 0,
        context: {
          disableRevalidate: true,
        },
      }),
    ),
  )

  for (const collection of collections) {
    if (collection === 'media') {
      // Linha sem arquivo (tests/helpers/media.ts) sai direto; o resto pelo `payload.delete`,
      // que roda o hook que apaga o arquivo no Cloudinary (sem órfãos).
      await payload.db.deleteMany({ collection, req, where: { cloudinaryPublicId: { exists: false } } })
      await payload.delete({ collection, req, where: {}, depth: 0 })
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
  const [imageHatBuffer, imageTshirtBlackBuffer, imageTshirtWhiteBuffer, heroBuffer] =
    await Promise.all([
      localFile('hat-logo.png'),
      localFile('tshirt-black.png'),
      localFile('tshirt-white.png'),
      localFile('tshirt-white.png', 'destaque-exemplo.png'),
    ])

  const [
    customer,
    imageHat,
    imageTshirtBlack,
    imageTshirtWhite,
    imageHero,
  ] = await Promise.all([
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
    payload.create({
      collection: 'media',
      data: imageHero1Data,
      file: heroBuffer,
    }),
  ])

  payload.logger.info(`— Seeding categories, orixás, purposes and materials...`)

  // Uma a uma, na ordem de CATEGORIES: o `createdAt` é a ordem do menu, da home e do rodapé.
  const categoryDocs: Category[] = []
  for (const title of categories) {
    categoryDocs.push(
      await payload.create({
        collection: 'categories',
        data: { title, slug: slugifyPt(title), icon: CATEGORY_ICONS[title] },
      }),
    )
  }

  const [orixaDocs, purposeDocs, materialDocs] = await Promise.all([
    Promise.all(orixas.map((data) => payload.create({ collection: 'orixas', data }))),
    Promise.all(purposes.map((title) => payload.create({ collection: 'purposes', data: { title } }))),
    Promise.all(materials.map((title) => payload.create({ collection: 'materials', data: { title } }))),
  ])

  const byTitle = <T extends { title: string }>(docs: T[], title: string): T => {
    const doc = docs.find((item) => item.title === title)
    if (!doc) throw new Error(`Seed: missing ${title}`)
    return doc
  }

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
      relatedProducts: [productVela],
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

  payload.logger.info(`— Seeding contact form...`)

  const contactForm = await payload.create({
    collection: 'forms',
    depth: 0,
    data: contactFormData(),
  })

  payload.logger.info(`— Seeding pages...`)

  const [_, contactPage] = await Promise.all([
    payload.create({
      collection: 'pages',
      depth: 0,
      data: homePageData({
        contentImage: imageHero,
        metaImage: imageHat,
      }),
    }),
    payload.create({
      collection: 'pages',
      depth: 0,
      data: contactPageData({
        contactForm: contactForm,
      }),
    }),
  ])

  payload.logger.info(`— Seeding addresses...`)

  const customerBRAddress = await payload.create({
    collection: 'addresses',
    depth: 0,
    data: {
      customer: customer.id,
      ...(baseAddressBRData as Address),
    },
  })

  const customerSecondAddress = await payload.create({
    collection: 'addresses',
    depth: 0,
    data: {
      customer: customer.id,
      ...(secondAddressBRData as Address),
    },
  })

  payload.logger.info(`— Seeding transactions...`)

  const pendingTransaction = await payload.create({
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

  let succeededTransactionID: number | string = succeededTransaction.id

  if (payload.db.defaultIDType === 'text') {
    succeededTransactionID = `"${succeededTransactionID}"`
  }

  payload.logger.info(`— Seeding carts...`)

  // This cart is open as it's created now
  const openCart = await payload.create({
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
  const abandonedCart = await payload.create({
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
  const completedCart = await payload.create({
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

  let completedCartID: number | string = completedCart.id

  if (payload.db.defaultIDType === 'text') {
    completedCartID = `"${completedCartID}"`
  }

  payload.logger.info(`— Seeding orders...`)

  const orderInCompleted = await payload.create({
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

  const orderInProcessing = await payload.create({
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

  payload.logger.info(`— Seeding globals...`)

  await Promise.all([
    payload.updateGlobal({
      slug: 'header',
      data: {
        navItems: [
          {
            link: {
              type: 'custom',
              label: 'Home',
              url: '/',
            },
          },
          {
            link: {
              type: 'custom',
              label: 'Shop',
              url: '/shop',
            },
          },
          {
            link: {
              type: 'custom',
              label: 'Account',
              url: '/account',
            },
          },
        ],
      },
    }),
    payload.updateGlobal({
      slug: 'footer',
      data: {
        navItems: [
          {
            link: {
              type: 'custom',
              label: 'Admin',
              url: '/admin',
            },
          },
          {
            link: {
              type: 'custom',
              label: 'Find my order',
              url: '/find-order',
            },
          },
          {
            link: {
              type: 'custom',
              label: 'Source Code',
              newTab: true,
              url: 'https://github.com/payloadcms/payload/tree/3.x/templates/website',
            },
          },
          {
            link: {
              type: 'custom',
              label: 'Payload',
              newTab: true,
              url: 'https://payloadcms.com/',
            },
          },
        ],
      },
    }),
  ])

  payload.logger.info('Seeded database successfully!')
}

const seedDir = path.dirname(fileURLToPath(import.meta.url))

/** Arquivo de imagem desta pasta no formato que o `payload.create` espera. */
async function localFile(name: string, saveAs = name): Promise<File> {
  const data = await readFile(path.join(seedDir, name))
  return { name: saveAs, data, mimetype: 'image/png', size: data.byteLength }
}
