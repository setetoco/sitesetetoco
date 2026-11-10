import fs from 'fs'
import path from 'path'

import type { Payload } from 'payload'

import { FIXTURE_PRODUCTS } from './catalogFixtures'

/**
 * Foto de verdade para o produto 13 do catálogo do e2e (tests/helpers/catalogFixtures.ts),
 * só na meta de velocidade do produto (tests/perf/product.perf.spec.ts): as fixtures não
 * têm arquivo, e sem foto o LCP seria texto. Uma mídia de verdade (o arquivo de
 * src/endpoints/seed, com peso de foto de produto, na pasta de teste do Cloudinary, com nome
 * próprio) é subida uma vez por
 * rodada e as 4 fotos do 13 apontam para ela. Fora do Next, sem revalidar: quem chama
 * refaz o cache da página.
 */

/** Marca da mídia subida (achada por ela: reaproveitada e apagada no fim da rodada). */
const PHOTO_ALT = 'Foto da meta de velocidade do produto (test:perf)'
/**
 * Nome novo a cada envio: o id do Cloudinary vem do nome, e o endereço da foto (com `v1`
 * fixo) fica no CDN depois de apagada. Com o mesmo nome, a rodada seguinte recebia do CDN a
 * foto (ou o 404) da anterior (medido: 2274 B da foto antiga no lugar da nova).
 */
const photoName = () => `e2e-perf-produto-foto-${Date.now()}.png`
/**
 * Foto de produto de verdade (1920 × 1920, 762 KB, fundo liso como no docs/guia-fotos.md):
 * a provisória do seed, sem binário novo. O Cloudinary a entrega como na loja (`f_auto`,
 * `q_auto`, na largura do `productMain`). Ao trocar as fotos provisórias, troque esta.
 */
const PHOTO_FILE = path.resolve(process.cwd(), 'src/endpoints/seed/tshirt-white.png')
const GUIDE_PHOTO_FILES = FIXTURE_PRODUCTS.find(
  ({ slug }) => slug === 'e2e-catalogo-13',
)!.photos!.map(({ filename }) => filename)
const context = { disableRevalidate: true }

async function findPhoto(payload: Payload) {
  const { docs } = await payload.find({
    collection: 'media',
    where: { alt: { equals: PHOTO_ALT } },
    depth: 0,
    limit: 1,
    pagination: false,
  })
  return docs[0]
}

/** Aponta as fotos do 13 para um arquivo do Cloudinary (`null` = de volta a sem arquivo). */
async function pointGuidePhotos(payload: Payload, publicId: string | null) {
  await payload.db.updateMany({
    collection: 'media',
    where: { filename: { in: GUIDE_PHOTO_FILES } },
    data: { cloudinaryPublicId: publicId },
  })
}

/**
 * As fotos do 13 passam a mostrar a foto de verdade (subida agora ou reaproveitada da
 * rodada). Devolve o id dela no Cloudinary.
 */
export async function showRealGuidePhotos(payload: Payload): Promise<string> {
  const data = fs.readFileSync(PHOTO_FILE)
  const photo =
    (await findPhoto(payload)) ??
    (await payload.create({
      collection: 'media',
      data: { alt: PHOTO_ALT },
      file: { data, mimetype: 'image/png', name: photoName(), size: data.length },
      context,
    }))
  const publicId = photo.cloudinaryPublicId
  if (!publicId) throw new Error('A foto da meta de velocidade não tem id do Cloudinary.')
  await pointGuidePhotos(payload, publicId)
  return publicId
}

/** As fotos do 13 voltam a não ter arquivo (a mídia de verdade fica até o fim da rodada). */
export async function hideRealGuidePhotos(payload: Payload): Promise<void> {
  await pointGuidePhotos(payload, null)
}

/**
 * Fim da rodada (tests/helpers/globalTeardown.ts): as fotos do 13 sem arquivo de novo e a
 * mídia de verdade apagada (do banco e do Cloudinary, pelo hook). Sem ela, não faz nada.
 */
export async function deleteRealGuidePhoto(payload: Payload): Promise<void> {
  await hideRealGuidePhotos(payload)
  await payload.delete({ collection: 'media', where: { alt: { equals: PHOTO_ALT } }, context })
}
