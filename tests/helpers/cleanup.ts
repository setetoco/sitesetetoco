import type { CollectionSlug } from 'payload'
import { getPayload } from 'payload'

import config from '../../src/payload.config.js'

// Dependents first, so relationships are removed before the documents they point to.
const collections: CollectionSlug[] = [
  // A fila do pagamento (tarefas que a liquidação enfileirou).
  'payload-jobs',
  // O histórico antes das tentativas: tentativa com histórico não pode ser apagada.
  'paymentEvents',
  'transactions',
  'orders',
  'carts',
  'addresses',
  // O histórico do estoque antes dos itens e de quem ajustou (a conta com histórico não sai).
  'stockMovements',
  'variants',
  'products',
  'variantOptions',
  'variantTypes',
  'pages',
  'form-submissions',
  'forms',
  'categories',
  'orixas',
  'purposes',
  'materials',
  'media',
  'users',
]

/**
 * Deletes every document the test run created in the test database (created at or after `since`).
 * Pelo `payload.delete` (com os hooks). Apagar uma categoria deixa null a categoria dos submenus
 * dela no cabeçalho (ON DELETE SET NULL): esses submenus saem do cabeçalho no fim.
 */
export async function deleteDocsCreatedSince(since: Date): Promise<void> {
  const payload = await getPayload({ config })
  const context = { disableRevalidate: true }

  for (const collection of collections) {
    if (collection === 'media') {
      // Linha de mídia de teste sem arquivo (tests/helpers/media.ts): não existe no
      // Cloudinary, então sai direto do banco, sem o hook que apaga o arquivo.
      await payload.db.deleteMany({
        collection,
        where: {
          and: [
            { createdAt: { greater_than_equal: since.toISOString() } },
            { cloudinaryPublicId: { exists: false } },
          ],
        },
      })
    }
    await payload.delete({
      collection,
      where: { createdAt: { greater_than_equal: since.toISOString() } },
      // Também o que o teste mandou para a lixeira (sem isto, fica e prende o que ele aponta).
      trash: true,
      // roda fora do Next (Playwright, Vitest): revalidar a home lançaria erro
      context,
    })
  }

  // O submenu de uma categoria apagada fica com a categoria null, e o cabeçalho
  // não salva mais assim ("Escolha a categoria deste menu."): sai, como no seed.
  const header = await payload.findGlobal({ slug: 'header', depth: 0 })
  const megaMenus = header.megaMenus ?? []
  if (megaMenus.some((menu) => menu.category == null)) {
    await payload.updateGlobal({
      slug: 'header',
      data: { megaMenus: megaMenus.filter((menu) => menu.category != null) },
      context,
    })
  }
}
