import { brand } from '@/lib/brand'
import type { CATEGORIES } from '@/lib/categories'
import type {
  BlogTeaserBlock,
  EditorialStoryBlock,
  FeatureCardsBlock,
  Footer,
  Header,
  NewsletterBlock,
  ProductShowcaseBlock,
  SocialProofBlock,
  WeeklyOffersBlock,
} from '@/payload-types'

/**
 * Todo o conteúdo fictício de docs/prototypes/home.html num arquivo só: é só
 * exemplo visual (preços, notas, depoimentos, números, cupom, CNPJ, WhatsApp).
 * O seed grava tudo daqui com "Conteúdo de exemplo" marcado: aparece só no
 * desenvolvimento, com o selo EXEMPLO, e nunca no site no ar.
 *
 * Tem o cupom, o CNPJ e o WhatsApp de mentira: o `pnpm check:launch` reprova
 * enquanto este arquivo existir (sai antes do lançamento, etapa 24).
 *
 * Textos de link sem "→" onde o componente desenha a seta; os submenus do
 * cabeçalho não desenham, então lá a seta faz parte do texto (como no protótipo).
 */

/** Link do painel (`link()`) para um endereço, com o texto. */
export type ExampleLink = { label: string; url: string; newTab?: boolean }

export const EXAMPLE_WHATSAPP = '5511999999999'
const whatsappLink = (label: string): ExampleLink => ({
  label,
  url: `https://wa.me/${EXAMPLE_WHATSAPP}`,
  newTab: true,
})

// ── Cabeçalho ────────────────────────────────────────────────────────────

/** Barra de avisos (home.html L2713–2717). O trecho em destaque é o `<strong>`. */
export const EXAMPLE_ANNOUNCEMENTS: NonNullable<Header['announcements']> = [
  {
    text: 'Envio pelos Correios para todo o Brasil',
    highlight: 'todo o Brasil',
    isExample: true,
  },
  {
    text: '10% off na primeira compra com o cupom BEMVINDO',
    highlight: '10% off',
    isExample: true,
  },
  {
    text: 'Parcele em até 6x sem juros no cartão',
    highlight: '6x sem juros',
    isExample: true,
  },
]

/** Sugestões da busca (paleta de comando, home.html L1781–1795). */
export const EXAMPLE_SEARCH = {
  recent: ['firma iemanjá', 'ametista', 'óleo de alecrim'],
  popular: ['Firmas', 'Pingentes', 'Pedras naturais', 'Kits'],
}

type ExampleMenu = {
  columns: { title: string; links: string[] }[]
  feature: { kicker: string; text: string; label: string }
}

/**
 * Submenus das categorias (`.mega` de home.html L1440–1745), pelo nome da
 * categoria: uma entrada por categoria de `CATEGORIES` (categoria nova sem
 * submenu é erro de tipo, não de execução). As listas por Orixá seguem os 12
 * do catálogo, na ordem do hero.
 */
export function exampleMegaMenus(
  orixaNames: readonly string[],
): Record<(typeof CATEGORIES)[number], ExampleMenu> {
  return {
    Firmas: {
      columns: [
        { title: 'Por linha', links: orixaNames.map((name) => `Firmas de ${name}`) },
        {
          title: 'Por material',
          links: ['Cristal', 'Porcelana', 'Vidro artesanal', 'Kits completos', 'Ver todas →'],
        },
      ],
      feature: {
        kicker: 'Destaque da semana',
        text: 'Kit firmas dos Orixás em cristal lapidado',
        label: 'Conhecer o kit →',
      },
    },
    Pingentes: {
      columns: [
        { title: 'Por Orixá', links: [...orixaNames] },
        {
          title: 'Por material',
          links: ['Folheado a ouro', 'Prata', 'Aço inox', 'Madeira', 'Ver todos →'],
        },
      ],
      feature: {
        kicker: 'Mais vendido',
        text: 'Pingente estrela de guia folheado',
        label: 'Ver pingente →',
      },
    },
    Aromaterapia: {
      columns: [
        {
          title: 'Óleos essenciais',
          links: ['Alecrim', 'Lavanda', 'Arruda', 'Eucalipto', 'Lemongrass'],
        },
        {
          title: 'Defumação',
          links: ['Incensos', 'Ervas para defumar', 'Defumadores', 'Kits de limpeza', 'Ver tudo →'],
        },
      ],
      feature: {
        kicker: 'Para começar',
        text: 'Kit defumação completo para 7 semanas',
        label: 'Conhecer o kit →',
      },
    },
    Pedrarias: {
      columns: [
        {
          title: 'Pedras',
          links: ['Ametista', 'Quartzo rosa', 'Quartzo transparente', 'Turmalina negra', 'Citrino'],
        },
        {
          title: 'Formatos',
          links: ['Pedra bruta', 'Pedra rolada', 'Pirâmides', 'Colares e pulseiras', 'Ver todas →'],
        },
      ],
      feature: {
        kicker: 'Destaque',
        text: 'Drusa de ametista selecionada à mão',
        label: 'Ver pedra →',
      },
    },
    Naturais: {
      columns: [
        {
          title: 'Ervas',
          links: ['Arruda', 'Guiné', 'Alecrim', 'Espada de São Jorge', 'Comigo-ninguém-pode'],
        },
        {
          title: 'Banhos & sais',
          links: ['Banhos prontos', 'Sais grossos', 'Kits de banho', 'Sabonetes', 'Ver tudo →'],
        },
      ],
      feature: {
        kicker: 'Colheita da semana',
        text: 'Ervas frescas selecionadas para banhos',
        label: 'Ver ervas →',
      },
    },
    Chaveiros: {
      columns: [
        { title: 'Proteção', links: ['Figa', 'Olho grego', 'Ferradura', 'Sete instrumentos'] },
        {
          title: 'Símbolos',
          links: ['Orixás', 'Estrela de guia', 'Heptagrama', 'Personalizados', 'Ver todos →'],
        },
      ],
      feature: {
        kicker: 'Novidade',
        text: 'Chaveiro figa em madeira nobre',
        label: 'Ver chaveiro →',
      },
    },
    Velas: {
      columns: [
        { title: 'Por cor', links: ['Branca', 'Azul', 'Verde', 'Amarela', 'Vermelha e preta'] },
        {
          title: 'Tipos',
          links: [
            'Velas de 7 dias',
            'Velas palito',
            'Velas de gel',
            'Kits de velas',
            'Ver todas →',
          ],
        },
      ],
      feature: {
        kicker: 'Essencial',
        text: 'Kit velas de 7 dias — todas as linhas',
        label: 'Ver kit →',
      },
    },
    Guias: {
      columns: [
        { title: 'Por Orixá', links: [...orixaNames] },
        { title: 'Por material', links: ['Cristal', 'Louça', 'Madeira', 'Miçanga', 'Ver todas →'] },
      ],
      feature: {
        kicker: 'Feita à mão',
        text: 'Guia de cristal montada artesanalmente',
        label: 'Ver guia →',
      },
    },
  }
}

/** Páginas que ainda não existem (institucionais e de ajuda: etapa 21). */
const PAGES = {
  about: { label: `Sobre a ${brand.shortName}`, url: '/sobre' },
  contacts: { label: 'Nossos contatos', url: '/contato' },
  map: { label: 'A loja no mapa', url: '/loja-no-mapa' },
  returns: { label: 'Trocas e devoluções', url: '/trocas-e-devolucoes' },
  privacy: { label: 'Política de privacidade', url: '/politica-de-privacidade' },
  terms: { label: 'Termos de uso', url: '/termos-de-uso' },
  faq: { label: 'Dúvidas frequentes', url: '/duvidas-frequentes' },
  delivery: { label: 'Prazos de entrega', url: '/prazos-de-entrega' },
  payment: { label: 'Formas de pagamento', url: '/formas-de-pagamento' },
} satisfies Record<string, ExampleLink>

/** Menu "Institucional" do cabeçalho (home.html L1712–1743). */
export const EXAMPLE_INSTITUTIONAL = {
  columns: [
    { title: 'A loja', links: [PAGES.about, PAGES.contacts, PAGES.map, PAGES.returns] },
    {
      title: 'Ajuda',
      links: [PAGES.faq, PAGES.delivery, PAGES.payment, whatsappLink('Fale no WhatsApp')],
    },
  ],
  feature: {
    kicker: 'Atendimento',
    text: 'Fale com a gente pelo WhatsApp',
    link: whatsappLink('Chamar no WhatsApp →'),
  },
}

// ── Rodapé ───────────────────────────────────────────────────────────────

/** Faixa de confiança (home.html L2527–2532). */
export const EXAMPLE_TRUST: NonNullable<Footer['trust']> = [
  { icon: 'truck', text: 'Envio pelos Correios para todo o Brasil', isExample: true },
  { icon: 'refresh', text: 'Troca garantida em 30 dias', isExample: true },
  { icon: 'shieldCheck', text: 'Pagamento 100% seguro', isExample: true },
  { icon: 'message', text: 'Atendimento pelo WhatsApp', isExample: true },
]

/** Forma de pagamento que a loja ainda não aceita (só Pix e cartão, etapa 11). */
export const EXAMPLE_PAYMENT_METHOD = 'Boleto'

/** Links das colunas do rodapé sem página (home.html L2567–2590). */
export const EXAMPLE_FOOTER_LINKS = {
  institutional: [
    PAGES.about,
    PAGES.contacts,
    PAGES.map,
    PAGES.returns,
    PAGES.privacy,
    PAGES.terms,
  ],
  helpBefore: [PAGES.faq, PAGES.delivery, PAGES.payment],
  helpAfter: [whatsappLink('Fale no WhatsApp')],
}

/** Texto de SEO do rodapé (home.html L2592–2595; o protótipo pede revisão com palavras reais). */
export const EXAMPLE_FOOTER_SEO = {
  title: `${brand.shortName} — artigos de Umbanda online`,
  text: `Na ${brand.shortName} você encontra firmas, guias, pingentes, velas, pedras, ervas e tudo para o seu congá, com envio para todo o Brasil. Trabalhamos com artigos de todas as linhas e dos 12 Tronos da Umbanda — de Oxalá a Iemanjá — selecionados com cuidado e respeito ao fundamento. Compre online com pagamento seguro, troca garantida em 30 dias e atendimento pelo WhatsApp.`,
}

export const EXAMPLE_CNPJ = '00.000.000/0001-00'

// ── Blocos da home ──────────────────────────────────────────────────────

/** Cartões abaixo do hero (`.hero-products`, L2037–2066), com preço fixo. */
export const EXAMPLE_FEATURE_CARDS: NonNullable<FeatureCardsBlock['cards']> = [
  {
    kicker: 'Kit completo',
    title: 'Kit firmas dos Orixás em cristal',
    priceFromCents: 18990,
    linkLabel: 'Conhecer o kit',
    isExample: true,
  },
  {
    kicker: 'Pedra da semana',
    title: 'Drusa de ametista selecionada',
    priceFromCents: 7990,
    linkLabel: 'Ver pedra',
    isExample: true,
  },
  {
    kicker: 'Essencial',
    title: 'Kit velas de 7 dias — todas as linhas',
    priceFromCents: 4990,
    linkLabel: 'Ver kit',
    isExample: true,
  },
]

/** Os 8 cartões da vitrine "Mais vendidos" (`.bs`, L2068–2232). */
export const EXAMPLE_SHOWCASE_CARDS: NonNullable<ProductShowcaseBlock['exampleCards']> = [
  {
    name: 'Firma de Iemanjá em cristal',
    category: 'Firmas',
    cents: 8990,
    oldCents: 10990,
    rating: 4.9,
    reviews: 214,
    badge: 'Mais vendido',
  },
  { name: 'Guia de Oxalá em louça', category: 'Guias', cents: 5990, rating: 4.8, reviews: 167 },
  { name: 'Drusa de ametista bruta', category: 'Pedrarias', cents: 7990, rating: 5, reviews: 98 },
  {
    name: 'Kit velas de 7 dias — todas as linhas',
    category: 'Velas',
    cents: 4990,
    oldCents: 6490,
    rating: 4.7,
    reviews: 203,
  },
  {
    name: 'Pingente estrela de guia folheado',
    category: 'Pingentes',
    cents: 6790,
    rating: 4.9,
    reviews: 156,
  },
  {
    name: 'Óleo essencial de alecrim 10ml',
    category: 'Aromaterapia',
    cents: 2850,
    rating: 4.8,
    reviews: 89,
  },
  {
    name: 'Kit ervas para banho de descarrego',
    category: 'Naturais',
    cents: 3490,
    rating: 4.9,
    reviews: 121,
    stockNote: 'Restam 4 unidades',
  },
  {
    name: 'Chaveiro figa em madeira nobre',
    category: 'Chaveiros',
    cents: 1990,
    rating: 4.6,
    reviews: 74,
  },
]

/** "A história por trás" (`.story`, L2288–2304): texto e preço do protótipo. */
export const EXAMPLE_STORY: Omit<EditorialStoryBlock, 'blockType'> = {
  kicker: 'A história por trás',
  title: 'A guia que nasce conta a conta',
  text: `Cada guia da ${brand.shortName} é montada à mão, no fio e na conta certa da linha do seu Orixá. Da escolha do cristal ao acabamento, feita com o cuidado que o axé pede.`,
  priceFromCents: 5990,
  primaryLink: { type: 'custom', url: '/shop', label: 'Conhecer as guias' },
  secondaryLink: { type: 'custom', url: '/shop', label: 'Ver como é feita' },
  isExample: true,
}

/** "Ofertas da semana" (`.of`, L2306–2411): o selo de desconto como no protótipo. */
export const EXAMPLE_OFFERS: Omit<WeeklyOffersBlock, 'blockType'> = {
  title: 'Ofertas da semana',
  viewAllLabel: 'Ver todas',
  cards: [
    {
      name: 'Kit 7 velas coloridas — uma por linha',
      category: 'Velas',
      cents: 3490,
      oldCents: 4990,
      discountLabel: '-30%',
      rating: 4.8,
      reviews: 112,
      sold: 32,
      total: 40,
    },
    {
      name: 'Firma de Oxalá em porcelana',
      category: 'Firmas',
      cents: 6190,
      oldCents: 7490,
      discountLabel: '-18%',
      rating: 4.9,
      reviews: 87,
      sold: 18,
      total: 30,
    },
    {
      name: 'Sabonete de arruda — 3 unidades',
      category: 'Naturais',
      cents: 2240,
      oldCents: 2990,
      discountLabel: '-25%',
      rating: 4.7,
      reviews: 64,
      sold: 45,
      total: 60,
    },
    {
      name: 'Pingente heptagrama folheado',
      category: 'Pingentes',
      cents: 5430,
      oldCents: 6790,
      discountLabel: '-20%',
      rating: 4.9,
      reviews: 141,
      sold: 12,
      total: 25,
    },
  ],
}

/** "Quem compra, recomenda" (`.social`, L2413–2452): depoimentos sem as aspas. */
export const EXAMPLE_SOCIAL: Omit<SocialProofBlock, 'blockType'> = {
  title: 'Quem compra, recomenda',
  stats: [
    { value: '+12 mil', label: 'pedidos entregues' },
    { value: '4,9 de 5', label: 'avaliação média' },
    { value: '12 Tronos', label: 'todas as linhas atendidas' },
    { value: 'Brasil todo', label: 'enviamos para qualquer estado' },
  ],
  testimonials: [
    {
      quote:
        'A guia chegou linda, muito bem embalada e com cheiro de ervas. Deu para sentir o cuidado em cada detalhe.',
      name: 'Maria S.',
      place: 'São Paulo · SP',
    },
    {
      quote:
        'Comprei o kit para montar meu primeiro congá e veio tudo certinho, com instruções. O atendimento pelo WhatsApp foi rápido.',
      name: 'Carlos A.',
      place: 'Salvador · BA',
    },
    {
      quote:
        'Velas de ótima qualidade e o pedido chegou antes do prazo. Virou minha loja de confiança.',
      name: 'Juliana R.',
      place: 'Rio de Janeiro · RJ',
    },
  ],
}

/** "Saberes do axé" (`.blog`, L2454–2502): o blog ainda não existe. */
export const EXAMPLE_BLOG: Omit<BlogTeaserBlock, 'blockType'> = {
  title: 'Saberes do axé',
  subtitle: 'Guias e fundamentos para caminhar com segurança.',
  viewAllLabel: 'Ver todos os artigos',
  posts: [
    {
      tag: 'Guia prático',
      title: 'Como montar seu primeiro congá: o passo a passo completo',
      excerpt:
        'Do que não pode faltar à ordem certa de cada elemento — um guia direto para começar com o pé direito.',
      meta: '8 min de leitura · 12 jul 2026',
    },
    {
      tag: 'Fundamentos',
      title: 'Os 12 Tronos da Umbanda: entenda cada linha',
      excerpt: 'De Oxalá a Iemanjá: o que rege cada Trono e como identificar a linha do seu Orixá.',
      meta: '12 min de leitura · 5 jul 2026',
    },
    {
      tag: 'Ervas & banhos',
      title: 'Ervas de proteção: quais usar e como preparar o banho',
      excerpt:
        'Arruda, guiné, espada de São Jorge — as ervas certas para cada finalidade e o preparo correto.',
      meta: '6 min de leitura · 28 jun 2026',
    },
  ],
}

/** Newsletter "Assine e ganhe" (`.news`, L2504–2520): o envio não guarda nada. */
export const EXAMPLE_NEWSLETTER: Omit<NewsletterBlock, 'blockType'> = {
  kicker: 'Assine e ganhe',
  title: '10% de desconto na sua primeira compra',
  text: 'Um e-mail por semana com novidades, ofertas e saberes do axé. Sem spam — cancele quando quiser.',
  buttonLabel: 'Quero meu cupom',
  note: 'Ao assinar, você concorda com a Política de Privacidade.',
  successMessage: 'Cupom a caminho! Confira seu e-mail',
}
