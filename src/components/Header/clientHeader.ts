import { linkHref } from '@/components/Link'
import { envOf, isExampleOnlyVisible, isVisible } from '@/lib/example'
import type { Header } from '@/payload-types'

type MegaMenuEntry = NonNullable<Header['megaMenus']>[number]
type Columns = MegaMenuEntry['columns']
type PanelLink = NonNullable<NonNullable<Columns>[number]['links']>[number]['link']

/** Link do painel → só endereço e texto (sem o documento da página de referência); `null` sem destino. */
function plainLink(link: PanelLink | undefined): PanelLink | null {
  const href = link ? linkHref(link) : null
  return link && href
    ? { type: 'custom', url: href, label: link.label, newTab: link.newTab === true }
    : null
}

/** Colunas só com os links que têm destino; coluna sem nenhum sai. */
function plainColumns(columns: Columns): NonNullable<Columns> {
  return (columns ?? []).flatMap(({ id, title, links }) => {
    const kept = (links ?? []).flatMap(({ id: linkId, link }) => {
      const plain = plainLink(link)
      return plain ? [{ id: linkId, link: plain }] : []
    })
    return kept.length > 0 ? [{ id, title, links: kept }] : []
  })
}

function plainFeature(feature: MegaMenuEntry['feature']): MegaMenuEntry['feature'] {
  if (!feature?.text) return undefined
  return { kicker: feature.kicker, text: feature.text, link: plainLink(feature.link) ?? undefined }
}

/**
 * O global `header` como o componente de cliente o recebe. Tudo que vai para
 * o cliente entra no RSC payload de toda página, então o filtro é aqui, no
 * servidor: em produção nenhum item ou grupo de exemplo (nem Favoritos e
 * WhatsApp de exemplo, que são só exemplo); e só o que é desenhado, com os
 * links já como endereço e texto e a categoria pelo id (nada dos documentos
 * que o `depth: 1` popula).
 */
export function toClientHeader(header: Header, isProduction: boolean): Header {
  const env = envOf(isProduction)
  const exampleVisible = isExampleOnlyVisible(env)
  const { announcements, megaMenus, institutional, extras, searchSuggestions } = header
  const institutionalColumns =
    institutional && isVisible(institutional.isExample, env)
      ? plainColumns(institutional.columns)
      : []

  return {
    id: header.id,
    announcements: (announcements ?? [])
      .filter((item) => isVisible(item.isExample, env))
      .map(({ id, text, highlight, isExample }) => ({ id, text, highlight, isExample })),
    megaMenus: (megaMenus ?? []).flatMap((entry) => {
      // categoria apagada: o banco deixa a referência null, e o submenu sai
      const category = typeof entry.category === 'object' ? entry.category?.id : entry.category
      if (category == null || !isVisible(entry.isExample, env)) return []
      const columns = plainColumns(entry.columns)
      if (columns.length === 0) return []
      return [
        {
          id: entry.id,
          category,
          columns,
          feature: plainFeature(entry.feature),
          isExample: entry.isExample,
        },
      ]
    }),
    institutional:
      institutional && institutionalColumns.length > 0
        ? {
            label: institutional.label,
            columns: institutionalColumns,
            feature: plainFeature(institutional.feature),
            isExample: institutional.isExample,
          }
        : undefined,
    extras: {
      showFavorites: exampleVisible && extras?.showFavorites === true,
      exampleWhatsapp: exampleVisible ? (extras?.exampleWhatsapp ?? null) : null,
    },
    searchSuggestions:
      searchSuggestions && isVisible(searchSuggestions.isExample, env)
        ? {
            recent: (searchSuggestions.recent ?? []).map(({ id, term }) => ({ id, term })),
            popular: (searchSuggestions.popular ?? []).map(({ id, term }) => ({ id, term })),
            isExample: searchSuggestions.isExample,
          }
        : undefined,
  }
}
