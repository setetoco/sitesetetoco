import type { RequiredDataFromCollectionSlug } from 'payload'

import { slugifyPt } from '@/fields/slug'
import { brand } from '@/lib/brand'
import { CATEGORIES } from '@/lib/categories'
import type { Footer, Header } from '@/payload-types'

import {
  EXAMPLE_ANNOUNCEMENTS,
  EXAMPLE_BLOG,
  EXAMPLE_CNPJ,
  EXAMPLE_FEATURE_CARDS,
  EXAMPLE_FOOTER_LINKS,
  EXAMPLE_FOOTER_SEO,
  EXAMPLE_INSTITUTIONAL,
  EXAMPLE_NEWSLETTER,
  EXAMPLE_OFFERS,
  EXAMPLE_PAYMENT_METHOD,
  EXAMPLE_SEARCH,
  EXAMPLE_SHOWCASE_CARDS,
  EXAMPLE_SOCIAL,
  EXAMPLE_STORY,
  EXAMPLE_TRUST,
  EXAMPLE_WHATSAPP,
  type ExampleLink,
  exampleMegaMenus,
} from './homeExamples'

/**
 * Conteúdo de docs/prototypes/home.html para a home, o cabeçalho e o rodapé.
 * Aqui fica o que é real (hero, categorias, "Compre por finalidade", formas de
 * pagamento, "Acompanhar pedido"); o fictício vem de `homeExamples.ts`, sempre
 * com "Conteúdo de exemplo" marcado.
 */

/** Os 12 Orixás do hero de docs/prototypes/home.html (L1940–2030), com o Trono escrito como lá. */
export const orixas = [
  { title: 'Oxalá', sense: 'Fé', throne: 'Trono da Fé' },
  { title: 'Logunan', sense: 'Religião', throne: 'Trono da Religião' },
  { title: 'Ogum', sense: 'Lei', throne: 'Trono da Lei' },
  { title: 'Oxóssi', sense: 'Conhecimento', throne: 'Trono do Conhecimento' },
  { title: 'Xangô', sense: 'Justiça', throne: 'Trono da Justiça' },
  { title: 'Iansã', sense: 'Lei e Tempo', throne: 'Trono da Lei e do Tempo' },
  { title: 'Oxum', sense: 'Amor', throne: 'Trono do Amor' },
  { title: 'Oxumaré', sense: 'Renovação', throne: 'Trono da Renovação' },
  { title: 'Obá', sense: 'Conhecimento', throne: 'Trono do Conhecimento' },
  { title: 'Obaluaiê', sense: 'Evolução', throne: 'Trono da Evolução' },
  { title: 'Nanã', sense: 'Decantação', throne: 'Trono da Decantação' },
  { title: 'Iemanjá', sense: 'Geração', throne: 'Trono da Geração' },
]

type CategoryTitle = (typeof CATEGORIES)[number]

const link = ({ label, url, newTab = false }: ExampleLink) => ({
  type: 'custom' as const,
  url,
  label,
  newTab,
})

/** Página `home`: os blocos na ordem do protótipo, sem o hero do template. */
export function homePageData({
  orixaIds,
}: {
  /** Os 12 Orixás do carrossel, na ordem de `orixas`. */
  orixaIds: number[]
}): RequiredDataFromCollectionSlug<'pages'> {
  return {
    title: 'Página inicial',
    slug: 'home',
    _status: 'published',
    hero: { type: 'none' },
    layout: [
      { blockType: 'categoryIcons', title: 'Categorias populares', viewAllLabel: 'Ver todas' },
      {
        blockType: 'heroOrixas',
        kicker: `${brand.shortName} · Artigos de Umbanda`,
        title: 'Tudo para o seu axé, em um só lugar',
        text: 'Firmas, guias, ervas, velas e pedras selecionadas com cuidado — para todas as linhas.',
        secondaryLink: link({ label: 'Monte seu congá', url: '/shop' }),
        slides: orixaIds.map((orixa) => ({ orixa })),
      },
      { blockType: 'featureCards', cards: EXAMPLE_FEATURE_CARDS },
      {
        blockType: 'productShowcase',
        title: 'Mais vendidos',
        tabs: true,
        viewAllLabel: 'Ver todos',
        exampleCards: EXAMPLE_SHOWCASE_CARDS,
        isExample: true,
      },
      {
        blockType: 'purposeCards',
        title: 'Compre por finalidade',
        subtitle: 'Do jeito que você precisa — não pelo nome do produto.',
        // até os filtros da etapa 7, todos levam à loja
        cards: [
          {
            title: 'Por Orixá',
            text: 'Tudo da linha do seu Orixá em um só lugar: firmas, guias, pingentes e velas dos 12 Tronos.',
            linkLabel: 'Escolher o Orixá',
            link: { type: 'custom', url: '/shop' },
          },
          {
            // ⚠️ decisão 7 do spec: rever antes do lançamento (promessa de resultado espiritual)
            title: 'Proteção',
            text: 'Firmas, chaveiros, ervas e banhos para proteger a casa, o corpo e os caminhos.',
            linkLabel: 'Ver proteção',
            link: { type: 'custom', url: '/shop' },
          },
          {
            title: 'Monte seu congá',
            text: 'Monte ou renove seu altar passo a passo, com tudo que ele precisa.',
            linkLabel: 'Começar a montar',
            link: { type: 'custom', url: '/shop' },
          },
          {
            title: 'Para iniciantes',
            text: 'Chegando agora na Umbanda? Kits e guias pensados para os primeiros passos.',
            linkLabel: 'Dar o primeiro passo',
            link: { type: 'custom', url: '/shop' },
          },
        ],
      },
      { blockType: 'editorialStory', ...EXAMPLE_STORY },
      { blockType: 'weeklyOffers', ...EXAMPLE_OFFERS },
      { blockType: 'socialProof', ...EXAMPLE_SOCIAL },
      { blockType: 'blogTeaser', ...EXAMPLE_BLOG },
      { blockType: 'newsletter', ...EXAMPLE_NEWSLETTER },
    ],
    meta: {
      // o modelo "… | nome da loja" do layout não vale para a página do mesmo segmento (a home)
      title: `${brand.name} — artigos de Umbanda online`,
      description:
        'Firmas, guias, ervas, velas e pedras selecionadas com cuidado — para todas as linhas.',
    },
  }
}

/** Itens cadastrados de uma lista do catálogo (Orixás, finalidades, materiais), como o banco devolve. */
type ListItem = { title: string; slug?: string | null }
type FilterKey = 'linha' | 'finalidade' | 'material'
export type SeedLists = Record<FilterKey, ListItem[]>

/** Coluna do submenu que vira filtro, pelo título (sem acento nem caixa). */
const FILTER_COLUMNS: Record<string, FilterKey> = {
  'por-orixa': 'linha',
  'por-linha': 'linha',
  'por-material': 'material',
  'por-finalidade': 'finalidade',
  protecao: 'finalidade',
}

/**
 * Link do submenu: a categoria já filtrada quando a coluna é de filtro e o
 * rótulo é um item cadastrado ("Ogum", ou "Firmas de Ogum"; sem ligar para
 * acento); senão, a categoria sem filtro. Mesmo formato do `catalogHref`.
 */
function submenuHref(category: string, column: string, label: string, lists: SeedLists) {
  const path = `/categoria/${encodeURIComponent(category)}`
  const key = FILTER_COLUMNS[slugifyPt(column)]
  if (!key) return path
  const wanted = slugifyPt(label)
  const item = lists[key].find(({ title }) => {
    const name = slugifyPt(title)
    return wanted === name || wanted.endsWith(`-de-${name}`)
  })
  if (!item?.slug) return path
  return `${path}?${new URLSearchParams({ [key]: item.slug })}`
}

/** Global `header`: tudo do protótipo é exemplo (o nome "Institucional" é o padrão do campo). */
export function headerData({
  categoryIds,
  lists,
}: {
  categoryIds: Record<CategoryTitle, number>
  /** Para o filtro dos links do submenu (`?linha=`, `?material=`, `?finalidade=`). */
  lists: SeedLists
}): Omit<Header, 'id'> {
  const menus = exampleMegaMenus(orixas.map((o) => o.title))
  return {
    announcements: EXAMPLE_ANNOUNCEMENTS,
    // submenus de exemplo levam à página da categoria, já filtrada quando dá
    megaMenus: CATEGORIES.map((title) => {
      const id = categoryIds[title]
      const slug = slugifyPt(title)
      const url = `/categoria/${encodeURIComponent(slug)}`
      const { columns, feature } = menus[title]
      return {
        category: id,
        columns: columns.map((column) => ({
          title: column.title,
          links: column.links.map((label) => ({
            link: link({ label, url: submenuHref(slug, column.title, label, lists) }),
          })),
        })),
        feature: {
          kicker: feature.kicker,
          text: feature.text,
          link: link({ label: feature.label, url }),
        },
        isExample: true,
      }
    }),
    institutional: {
      columns: EXAMPLE_INSTITUTIONAL.columns.map((column) => ({
        title: column.title,
        links: column.links.map((item) => ({ link: link(item) })),
      })),
      feature: {
        kicker: EXAMPLE_INSTITUTIONAL.feature.kicker,
        text: EXAMPLE_INSTITUTIONAL.feature.text,
        link: link(EXAMPLE_INSTITUTIONAL.feature.link),
      },
      isExample: true,
    },
    extras: { showFavorites: true, exampleWhatsapp: EXAMPLE_WHATSAPP, isExample: true },
    searchSuggestions: {
      recent: EXAMPLE_SEARCH.recent.map((term) => ({ term })),
      popular: EXAMPLE_SEARCH.popular.map((term) => ({ term })),
      isExample: true,
    },
  }
}

/**
 * Global `footer`: reais o texto da marca, Pix/Visa/Master/Elo e "Acompanhar
 * pedido"; o resto é exemplo. "Feito com axé no Brasil" fica no padrão do campo.
 */
export function footerData(): Omit<Footer, 'id'> {
  const example = (item: ExampleLink) => ({ link: link(item), isExample: true })
  return {
    trust: EXAMPLE_TRUST,
    about:
      'Artigos de Umbanda com o cuidado que o axé pede — para todas as linhas, dos 12 Tronos, enviados para todo o Brasil.',
    paymentMethods: [
      ...['Pix', 'Visa', 'Master', 'Elo'].map((label) => ({ label, isExample: false })),
      { label: EXAMPLE_PAYMENT_METHOD, isExample: true },
    ],
    columns: [
      { title: 'Institucional', links: EXAMPLE_FOOTER_LINKS.institutional.map(example) },
      {
        title: 'Ajuda',
        links: [
          ...EXAMPLE_FOOTER_LINKS.helpBefore.map(example),
          { link: link({ label: 'Acompanhar pedido', url: '/find-order' }), isExample: false },
          ...EXAMPLE_FOOTER_LINKS.helpAfter.map(example),
        ],
      },
    ],
    seo: { ...EXAMPLE_FOOTER_SEO, isExample: true },
    legal: { cnpj: EXAMPLE_CNPJ, isExample: true },
  }
}
