import configPromise from '@payload-config'
import { unstable_cache } from 'next/cache'
import { getPayload } from 'payload'

import type { IconName } from '@/components/ui/icon'
import { DEFAULT_CATEGORY_ICON } from '@/lib/categoryIcons'
import { categoryHref } from '@/lib/catalog/href'

export type NavCategory = { id: number; title: string; slug: string; icon: IconName; href: string }

/**
 * Categorias na ordem do cadastro (`createdAt`, desempate por `id`): a mesma no
 * menu, na fileira da home e no rodapé. Cacheada com a tag `categories`, que os hooks da coleção
 * revalidam. O link é a página da categoria (`/categoria/<slug>`).
 */
export const getCategories = unstable_cache(
  async (): Promise<NavCategory[]> => {
    const payload = await getPayload({ config: configPromise })
    const { docs } = await payload.find({
      collection: 'categories',
      sort: ['createdAt', 'id'],
      pagination: false,
      depth: 0,
      select: { title: true, slug: true, icon: true },
    })
    return docs.map(({ id, title, slug, icon }) => ({
      id,
      title,
      slug,
      icon: icon ?? DEFAULT_CATEGORY_ICON,
      href: categoryHref(slug),
    }))
  },
  ['categories'],
  { tags: ['categories'] },
)
