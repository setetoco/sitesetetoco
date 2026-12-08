import type {
  CollectionAfterChangeHook,
  CollectionAfterDeleteHook,
  CollectionConfig,
  PayloadRequest,
} from 'payload'

import {
  FixedToolbarFeature,
  InlineToolbarFeature,
  lexicalEditor,
} from '@payloadcms/richtext-lexical'
import { APIError, ValidationError } from 'payload'

import { isAdmin } from '@/access/isAdmin'
import { publicAccess } from '@/access/publicAccess'
import { revalidateStoreTag } from '@/lib/cacheTags'

/** Piso do docs/guia-fotos.md: produto 1200 × 1200, categoria 1200 × 900. A coleção não sabe o uso, então vale o menor. */
const MIN_WIDTH = 1200
const MIN_HEIGHT = 900

/**
 * Id público no Cloudinary = nome do arquivo sem extensão (plugin). `vela.jpg` e
 * `vela.png` seriam o MESMO arquivo lá: um sobrescreve o outro e apagar um apaga
 * os dois. Mesma normalização do plugin (`generatePublicId`).
 */
const baseName = (filename: string) =>
  filename.replace(/\.[^/.]+$/, '').replace(/[?&#\\%<>+]/g, '_')

const rejectFile = (message: string, req: PayloadRequest) =>
  new ValidationError({ collection: 'media', errors: [{ message, path: 'file' }], req }, req.t)

/**
 * A página de produto e o catálogo (tag `catalog`) e a vitrine da home (tag
 * `home-showcase`) guardam o texto alternativo e o arquivo da foto.
 */
function revalidateStorePhotos() {
  revalidateStoreTag('catalog')
  revalidateStoreTag('home-showcase')
}

/**
 * Só a troca (texto alternativo ou arquivo): foto nova ainda não está em nenhum
 * produto. O plugin de armazenamento grava a URL com um update logo após criar,
 * então criar também revalida uma vez (sem efeito: nenhum produto usa a foto).
 */
const revalidateOnChange: CollectionAfterChangeHook = ({ doc, operation, req: { context } }) => {
  if (!context.disableRevalidate && operation === 'update') revalidateStorePhotos()
  return doc
}

const revalidateOnDelete: CollectionAfterDeleteHook = ({ doc, req: { context } }) => {
  if (!context.disableRevalidate) revalidateStorePhotos()
  return doc
}

/** Mídia da loja: só foto de produto, servida direto pelo CDN do Cloudinary (plugin em src/plugins). */
export const Media: CollectionConfig = {
  admin: {
    group: 'Conteúdo',
  },
  slug: 'media',
  labels: { singular: 'Mídia', plural: 'Mídias' },
  access: {
    create: isAdmin,
    delete: isAdmin,
    read: publicAccess,
    update: isAdmin,
  },
  fields: [
    {
      name: 'alt',
      type: 'text',
      label: 'Texto alternativo',
      required: true,
    },
    {
      name: 'caption',
      type: 'richText',
      label: 'Legenda',
      editor: lexicalEditor({
        features: ({ rootFeatures }) => {
          return [...rootFeatures, FixedToolbarFeature(), InlineToolbarFeature()]
        },
      }),
    },
  ],
  hooks: {
    afterChange: [revalidateOnChange],
    afterDelete: [revalidateOnDelete],
    beforeValidate: [
      // Só com arquivo novo (criar ou trocar): tamanho mínimo e nome sem colisão.
      async ({ data, req }) => {
        if (!req.file || !data) return data
        const { width, height, filename } = data as {
          width?: number
          height?: number
          filename?: string
        }
        if (
          typeof width === 'number' &&
          typeof height === 'number' &&
          (width < MIN_WIDTH || height < MIN_HEIGHT)
        ) {
          throw rejectFile(
            `Foto pequena demais (${width} × ${height}). O mínimo é ${MIN_WIDTH} × ${MIN_HEIGHT} px (docs/guia-fotos.md).`,
            req,
          )
        }
        if (filename) {
          const base = baseName(filename)
          const { docs } = await req.payload.find({
            collection: 'media',
            depth: 0,
            pagination: false,
            where: { filename: { like: base } },
            req,
          })
          // Inclui o próprio doc: trocar `vela.jpg` por `vela.png` subiria em cima do mesmo id e o plugin
          // apagaria o arquivo antigo (= o novo) em seguida.
          const clash = docs.find((doc) => doc.filename && baseName(doc.filename) === base)
          if (clash) {
            throw rejectFile(
              `Já existe uma foto com o mesmo nome (${clash.filename}): no Cloudinary seria o mesmo arquivo. Renomeie o arquivo antes de enviar.`,
              req,
            )
          }
        }
        return data
      },
    ],
    beforeDelete: [
      // Foto em uso num produto não pode sumir: a loja mostraria o substituto sem aviso.
      // Só produto (galeria e SEO): fotos usadas em `pages` (blocos da home e do exemplo) ficam sem
      // guarda; a etapa 13 só tira do schema de `pages` o que a loja não usa.
      async ({ id, req }) => {
        const { docs } = await req.payload.find({
          collection: 'products',
          depth: 0,
          limit: 3,
          where: { or: [{ 'gallery.image': { equals: id } }, { 'meta.image': { equals: id } }] },
          req,
        })
        if (docs.length > 0) {
          const titles = docs.map((doc) => `"${doc.title}"`).join(', ')
          const where = docs.length > 1 ? `nos produtos ${titles}` : `no produto ${titles}`
          throw new APIError(
            `Esta foto está em uso ${where}. Troque a foto no produto antes de apagar.`,
            400,
          )
        }
      },
    ],
  },
  upload: {
    // Só foto; validado pelos bytes do arquivo, não pela extensão. HEIC do iPhone: exportar JPEG (guia).
    mimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
    // O recorte é do Cloudinary (`g_auto`); o ponto focal do Payload exigiria sharp e re-upload.
    focalPoint: false,
  },
}
