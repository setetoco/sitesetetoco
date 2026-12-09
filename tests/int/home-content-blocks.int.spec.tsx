import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { ArrayField, BlocksField, Field, GroupField, Tab, UploadField } from 'payload'
import { getPayload, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

import { BlogTeaserBlock } from '@/blocks/home/BlogTeaser/Component'
import { EditorialStoryBlock } from '@/blocks/home/EditorialStory/Component'
import { EditorialStory } from '@/blocks/home/EditorialStory/config'
import { NewsletterBlock } from '@/blocks/home/Newsletter/Component'
import { PurposeCardsBlock } from '@/blocks/home/PurposeCards/Component'
import { PurposeCards } from '@/blocks/home/PurposeCards/config'
import { SocialProofBlock } from '@/blocks/home/SocialProof/Component'
import { WeeklyOffersBlock } from '@/blocks/home/WeeklyOffers/Component'
import { RenderBlocks } from '@/blocks/RenderBlocks'
import { Pages } from '@/collections/Pages'
import { formatBRL } from '@/lib/locale'
import type {
  BlogTeaserBlock as BlogTeaserData,
  EditorialStoryBlock as EditorialStoryData,
  Media,
  NewsletterBlock as NewsletterData,
  Page,
  PurposeCardsBlock as PurposeCardsData,
  SocialProofBlock as SocialProofData,
  WeeklyOffersBlock as WeeklyOffersData,
} from '@/payload-types'
import config from '@/payload.config'

/**
 * Etapa 6, tarefa 11: os blocos do meio e do fim da home (docs/prototypes/home.html
 * L2234–2522). "Compre por finalidade" e "A história por trás" são editáveis; os
 * quatro de exemplo (ofertas, prova social, blog e newsletter) só existem no
 * desenvolvimento, com o selo, e nunca em produção. Bloco sem dados não aparece.
 */

vi.mock('@payloadcms/plugin-ecommerce/client/react', () => ({ useCart: () => ({}) }))

beforeAll(() => {
  // Nome de nuvem fictício: o teste só confere a URL.
  process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME = 'nuvem-teste'
})

afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

const photo = (publicId: string, alt: string) =>
  ({ id: 91, alt, cloudinaryPublicId: publicId }) as unknown as Media

const purpose = (over: Partial<PurposeCardsData> = {}): PurposeCardsData => ({
  blockType: 'purposeCards',
  title: 'Compre por finalidade',
  subtitle: 'Do jeito que você precisa — não pelo nome do produto.',
  cards: [
    {
      title: 'Por Orixá',
      text: 'Tudo da linha do seu Orixá em um só lugar.',
      linkLabel: 'Escolher o Orixá',
      link: { type: 'custom', url: '/shop?orixa=oxala' },
      image: photo('loja/por-orixa', 'Guias e firmas de Oxalá'),
    },
    {
      title: 'Monte seu congá',
      text: 'Monte ou renove seu altar passo a passo.',
      linkLabel: 'Começar a montar',
      // página despublicada ou apagada: sem destino, vale o padrão (a loja)
      link: { type: 'reference', reference: { relationTo: 'pages', value: 7 } },
    },
  ],
  ...over,
})

describe('purposeCards: compre por finalidade', () => {
  test('sem cartões, o bloco não aparece', () => {
    expect(PurposeCardsBlock(purpose({ cards: [] }))).toBeNull()
    expect(PurposeCardsBlock(purpose({ cards: null }))).toBeNull()
  })

  test('título, subtítulo e um link por cartão (sem destino, a loja)', () => {
    render(PurposeCardsBlock(purpose())!)
    const section = screen.getByRole('region', { name: 'Compre por finalidade' })
    expect(within(section).getByText(/Do jeito que você precisa/)).toBeTruthy()
    const titles = within(section).getAllByRole('heading', { level: 3 })
    expect(titles.map((h) => h.textContent)).toEqual(['Por Orixá', 'Monte seu congá'])
    // o título é o link (esticado sobre o cartão inteiro, sem link dentro de link)
    expect(titles.map((h) => within(h).getByRole('link').getAttribute('href'))).toEqual([
      '/shop?orixa=oxala',
      '/shop',
    ])
    expect(within(section).getByText('Escolher o Orixá')).toBeTruthy()
  })

  test('foto pelo uso "category" (4:3, preenche); sem foto, o desenho provisório decorativo', () => {
    const { container } = render(PurposeCardsBlock(purpose())!)
    const img = screen.getByRole('img', { name: 'Guias e firmas de Oxalá' })
    expect(img.getAttribute('sizes')).toBe(
      '(min-width: 1280px) 280px, (min-width: 1024px) 25vw, 50vw',
    )
    expect(img.closest('[data-slot="store-image"]')!.className).toContain('aspect-categoria')
    // o 2º cartão não tem foto: caixa 4:3 com o desenho do protótipo, fora do leitor de tela
    expect(screen.getAllByRole('img')).toHaveLength(1)
    const art = container.querySelectorAll('[data-slot="provisional-art"]')
    expect(art).toHaveLength(1)
    expect(art[0]!.getAttribute('aria-hidden')).toBe('true')
    expect(art[0]!.className).toContain('aspect-categoria')
  })

  test('desenho provisório: o gradiente radial do protótipo (2ª posição) e a ilustração de 56 px', () => {
    const { container } = render(PurposeCardsBlock(purpose())!)
    const art = container.querySelector('[data-slot="provisional-art"]')!
    // .fin-card:nth-child(2) .fin-media: radial-gradient(80% 90% at 40% 60%, brown-700, brown-900)
    expect(art.className.split(' ')).toEqual(
      expect.arrayContaining([
        'bg-radial-[80%_90%_at_40%_60%]',
        'from-superficie-inversa-elevada',
        'to-superficie-inversa',
      ]),
    )
    const glyph = art.querySelector('svg[data-slot="illustration"]')!
    expect(glyph.getAttribute('width')).toBe('56')
    expect(glyph.getAttribute('aria-hidden')).toBe('true')
  })

  test('espaço do protótipo (.fin { margin: 8px 0 48px }) e o cartão sobe 3 px no hover', () => {
    render(PurposeCardsBlock(purpose())!)
    expect(screen.getByRole('region').className.split(' ')).toEqual(
      expect.arrayContaining(['mt-2', 'mb-12']),
    )
    // .fin-card:hover { transform: translateY(-3px) }
    expect(screen.getAllByRole('article')[0]!.className.split(' ')).toContain(
      'hover:-translate-y-0.75',
    )
  })

  test('link em nova aba: avisa o leitor de tela, como o CMSLink', () => {
    const [first, second] = purpose().cards!
    render(
      PurposeCardsBlock(
        purpose({ cards: [{ ...first!, link: { ...first!.link, newTab: true } }, second!] }),
      )!,
    )
    const link = screen.getByRole('link', { name: 'Por Orixá (abre em nova aba)' })
    expect(link.getAttribute('target')).toBe('_blank')
  })
})

const story = (over: Partial<EditorialStoryData> = {}): EditorialStoryData => ({
  blockType: 'editorialStory',
  kicker: 'A história por trás',
  title: 'A guia que nasce conta a conta',
  text: 'Cada guia é montada à mão, no fio e na conta certa da linha do seu Orixá.',
  priceFromCents: 5990,
  primaryLink: { type: 'custom', url: '/shop?categoria=guias', label: 'Conhecer as guias' },
  secondaryLink: { type: 'custom', url: '/shop', label: 'Ver como é feita' },
  ...over,
})

describe('editorialStory: a história por trás', () => {
  test('sem título, o bloco não aparece', () => {
    expect(EditorialStoryBlock({ ...story({ title: '' }), isProduction: false })).toBeNull()
  })

  test('sobretítulo, título, texto, "a partir de" e os dois links', () => {
    render(EditorialStoryBlock({ ...story(), isProduction: false })!)
    const section = screen.getByRole('region', { name: 'A guia que nasce conta a conta' })
    expect(within(section).getByText('A história por trás')).toBeTruthy()
    expect(section.textContent).toContain(`a partir de ${formatBRL(5990)}`)
    expect(
      within(section).getByRole('link', { name: 'Conhecer as guias' }).getAttribute('href'),
    ).toBe('/shop?categoria=guias')
    expect(
      within(section).getByRole('link', { name: 'Ver como é feita' }).getAttribute('href'),
    ).toBe('/shop')
    // real: sem selo
    expect(section.querySelector('[data-slot="example-seal"]')).toBeNull()
  })

  test('exemplo: aparece no desenvolvimento com o selo e some em produção', () => {
    render(EditorialStoryBlock({ ...story({ isExample: true }), isProduction: false })!)
    expect(screen.getByText('EXEMPLO')).toBeTruthy()
    expect(EditorialStoryBlock({ ...story({ isExample: true }), isProduction: true })).toBeNull()
  })

  test('foto pelo uso "editorial": preenche a coluna, com a largura dela no sizes', () => {
    render(
      EditorialStoryBlock({
        ...story({ image: photo('loja/guia', 'Guia de contas sendo montada') }),
        isProduction: false,
      })!,
    )
    const img = screen.getByRole('img', { name: 'Guia de contas sendo montada' })
    expect(img.getAttribute('sizes')).toBe(
      '(min-width: 1280px) 575px, (min-width: 1024px) 49vw, 100vw',
    )
    expect(img.className).toContain('object-cover')
  })

  test('sem foto: o gradiente radial do protótipo (.story-media) e as contas em 110 px', () => {
    const { container } = render(EditorialStoryBlock({ ...story(), isProduction: false })!)
    const art = container.querySelector('[data-slot="provisional-art"]')!
    // radial-gradient(85% 85% at 45% 45%, terra-500, brown-800)
    expect(art.className.split(' ')).toEqual(
      expect.arrayContaining([
        'bg-radial-[85%_85%_at_45%_45%]',
        'from-arte-provisoria-quente',
        'to-arte-provisoria-escura',
      ]),
    )
    const glyph = art.querySelector('svg[data-slot="illustration"]')!
    expect(glyph.getAttribute('width')).toBe('110')
    expect(glyph.getAttribute('aria-hidden')).toBe('true')
  })

  test('os dois links são opcionais: sem eles, o bloco aparece sem nenhum link', () => {
    render(
      EditorialStoryBlock({
        ...story({ primaryLink: undefined, secondaryLink: undefined }),
        isProduction: false,
      })!,
    )
    const section = screen.getByRole('region', { name: 'A guia que nasce conta a conta' })
    expect(within(section).queryAllByRole('link')).toHaveLength(0)
    expect(section.textContent).toContain(`a partir de ${formatBRL(5990)}`)
  })

  test('espaço do protótipo (.story { margin: 8px 0 48px })', () => {
    render(EditorialStoryBlock({ ...story(), isProduction: false })!)
    expect(screen.getByRole('region').className.split(' ')).toEqual(
      expect.arrayContaining(['mt-2', 'mb-12']),
    )
  })
})

const offers = (over: Partial<WeeklyOffersData> = {}): WeeklyOffersData => ({
  blockType: 'weeklyOffers',
  title: 'Ofertas da semana',
  viewAllLabel: 'Ver todas',
  cards: [
    {
      name: 'Oferta fictícia A',
      category: 'Firmas',
      cents: 6190,
      oldCents: 7490,
      // o protótipo arredonda para -18% (a conta daria 17%): vale o do painel
      discountLabel: '-18%',
      rating: 4.9,
      reviews: 87,
      sold: 18,
      total: 30,
    },
  ],
  ...over,
})

const social = (over: Partial<SocialProofData> = {}): SocialProofData => ({
  blockType: 'socialProof',
  title: 'Quem compra, recomenda',
  stats: [
    { value: '4,9 de 5', label: 'avaliação média' },
    { value: 'Brasil todo', label: 'enviamos para qualquer estado' },
  ],
  testimonials: [
    { quote: 'Chegou bem embalado e antes do prazo.', name: 'Cliente A.', place: 'Salvador · BA' },
  ],
  ...over,
})

const blog = (over: Partial<BlogTeaserData> = {}): BlogTeaserData => ({
  blockType: 'blogTeaser',
  title: 'Saberes do axé',
  subtitle: 'Guias e fundamentos para caminhar com segurança.',
  viewAllLabel: 'Ver todos os artigos',
  posts: [
    {
      tag: 'Guia prático',
      title: 'Artigo fictício sobre o congá',
      excerpt: 'Um resumo curto do artigo.',
      meta: '8 min de leitura · 12 jul 2026',
    },
  ],
  ...over,
})

const news = (over: Partial<NewsletterData> = {}): NewsletterData => ({
  blockType: 'newsletter',
  kicker: 'Assine e ganhe',
  title: 'Novidades da loja no seu e-mail',
  text: 'Um e-mail por semana. Cancele quando quiser.',
  buttonLabel: 'Quero receber',
  note: 'Ao assinar, você concorda com a Política de Privacidade.',
  successMessage: 'Pronto! Confira seu e-mail.',
  ...over,
})

const EXAMPLE_ONLY = [
  {
    id: 'ofertas',
    // .of { margin: 8px 0 48px }
    bottom: 'mb-12',
    full: () => WeeklyOffersBlock({ ...offers(), isProduction: false }),
    prod: () => WeeklyOffersBlock({ ...offers(), isProduction: true }),
    empty: () => WeeklyOffersBlock({ ...offers({ cards: [] }), isProduction: false }),
  },
  {
    id: 'prova-social',
    bottom: 'mb-12',
    full: () => SocialProofBlock({ ...social(), isProduction: false }),
    prod: () => SocialProofBlock({ ...social(), isProduction: true }),
    empty: () =>
      SocialProofBlock({ ...social({ stats: [], testimonials: null }), isProduction: false }),
  },
  {
    id: 'blog',
    bottom: 'mb-12',
    full: () => BlogTeaserBlock({ ...blog(), isProduction: false }),
    prod: () => BlogTeaserBlock({ ...blog(), isProduction: true }),
    empty: () => BlogTeaserBlock({ ...blog({ posts: [] }), isProduction: false }),
  },
  {
    id: 'newsletter',
    // .news { margin: 8px 0 56px }
    bottom: 'mb-14',
    full: () => NewsletterBlock({ ...news(), isProduction: false }),
    prod: () => NewsletterBlock({ ...news(), isProduction: true }),
    empty: () => NewsletterBlock({ ...news({ title: '' }), isProduction: false }),
  },
]

describe('blocos só de exemplo: nunca em produção', () => {
  for (const block of EXAMPLE_ONLY) {
    test(`#${block.id}: some em produção, mesmo com conteúdo`, () => {
      expect(block.prod()).toBeNull()
    })

    test(`#${block.id}: sem conteúdo, não aparece`, () => {
      expect(block.empty()).toBeNull()
    })

    test(`#${block.id}: no desenvolvimento, com id fixo, selo e o espaço do protótipo`, () => {
      render(block.full()!)
      const section = document.getElementById(block.id)!
      expect(section.tagName).toBe('SECTION')
      expect(within(section).getAllByText('EXEMPLO').length).toBeGreaterThan(0)
      expect(section.className.split(' ')).toEqual(expect.arrayContaining(['mt-2', block.bottom]))
    })
  }
})

describe('weeklyOffers: ofertas da semana', () => {
  test('título com "da semana" em destaque e "Ver todas" para a loja', () => {
    render(WeeklyOffersBlock({ ...offers(), isProduction: false })!)
    const heading = screen.getByRole('heading', { level: 2, name: 'Ofertas da semana' })
    expect(within(heading).getByText('da semana').className).toContain('text-destaque-texto')
    expect(screen.getByRole('link', { name: 'Ver todas' }).getAttribute('href')).toBe('/shop')
  })

  test('cartão do protótipo: desconto do painel, preço antigo e a barra de vendidos', () => {
    const { container } = render(WeeklyOffersBlock({ ...offers(), isProduction: false })!)
    const card = screen.getByRole('article')
    expect(within(card).getByText('-18%')).toBeTruthy()
    expect(card.textContent).toContain(formatBRL(6190))
    expect(card.textContent).toContain(formatBRL(7490))
    expect(within(card).getByText('18 de 30 vendidos')).toBeTruthy()
    const fill = container.querySelector<HTMLElement>('[data-slot="sold-fill"]')!
    expect(fill.style.width).toBe('60%')
    // a barra é desenho: o número vai no texto
    const track = fill.closest<HTMLElement>('[aria-hidden="true"]')!
    expect(track).toBeTruthy()
    // .sold .fill: linear-gradient(90deg, gold-500, gold-300); trilho de 5 px; bloco a 7 px
    expect(fill.className.split(' ')).toEqual(
      expect.arrayContaining(['bg-linear-to-r', 'from-acao-destaque-forte', 'to-borda-destaque']),
    )
    expect(track.className.split(' ')).toContain('h-1.25')
    expect(track.parentElement!.className.split(' ')).toContain('mt-1.75')
  })

  test('vendidos acima do total: a barra e o texto param no total (nunca "35 de 30")', () => {
    const card = { ...offers().cards![0]!, sold: 35, total: 30 }
    const { container } = render(
      WeeklyOffersBlock({ ...offers({ cards: [card] }), isProduction: false })!,
    )
    expect(screen.getByText('30 de 30 vendidos')).toBeTruthy()
    expect(screen.queryByText(/35 de/)).toBeNull()
    expect(container.querySelector<HTMLElement>('[data-slot="sold-fill"]')!.style.width).toBe(
      '100%',
    )
  })

  test('sem total, não há barra (nem "0 de 0")', () => {
    const card = { ...offers().cards![0]!, sold: null, total: null }
    const { container } = render(
      WeeklyOffersBlock({ ...offers({ cards: [card] }), isProduction: false })!,
    )
    expect(container.querySelector('[data-slot="sold-fill"]')).toBeNull()
    expect(screen.queryByText(/vendidos/)).toBeNull()
  })
})

describe('socialProof: quem compra, recomenda', () => {
  test('título só para o leitor de tela; números e depoimentos', () => {
    render(SocialProofBlock({ ...social(), isProduction: false })!)
    const section = screen.getByRole('region', { name: 'Quem compra, recomenda' })
    expect(within(section).getByRole('heading', { level: 2 }).className).toContain('sr-only')
    expect(within(section).getByText('4,9 de 5')).toBeTruthy()
    expect(within(section).getByText('avaliação média')).toBeTruthy()
    const quote = section.querySelector('blockquote')!
    expect(quote.textContent).toBe('“Chegou bem embalado e antes do prazo.”')
    expect(within(section).getByRole('img', { name: '5 de 5 estrelas' })).toBeTruthy()
    expect(within(section).getByText('Cliente A.')).toBeTruthy()
    expect(within(section).getByText('Salvador · BA')).toBeTruthy()
  })

  test('o selo fica na faixa escura dos números; sem números, numa linha própria, nunca sobre um depoimento', () => {
    render(SocialProofBlock({ ...social(), isProduction: false })!)
    const seal = screen.getByText('EXEMPLO')
    const band = seal.parentElement!
    expect(band.className.split(' ')).toEqual(
      expect.arrayContaining(['relative', 'bg-superficie-inversa']),
    )
    expect(band.contains(screen.getByText('4,9 de 5'))).toBe(true)
    cleanup()

    render(SocialProofBlock({ ...social({ stats: [] }), isProduction: false })!)
    const alone = screen.getByText('EXEMPLO')
    expect(alone.closest('figure')).toBeNull()
    expect(alone.closest('ul')).toBeNull()
    expect(alone.className.split(' ')).toContain('static')
    expect(alone.className).not.toContain('bg-superficie-inversa-realce')
  })
})

describe('blogTeaser: saberes do axé', () => {
  test('título, subtítulo e os artigos, sem link para lugar nenhum (o blog não existe ainda)', () => {
    render(BlogTeaserBlock({ ...blog(), isProduction: false })!)
    const section = screen.getByRole('region', { name: 'Saberes do axé' })
    expect(within(section).getByText(blog().subtitle!)).toBeTruthy()
    expect(within(section).getByRole('heading', { level: 3 }).textContent).toBe(
      'Artigo fictício sobre o congá',
    )
    expect(within(section).getByText('Guia prático')).toBeTruthy()
    expect(within(section).getByText('8 min de leitura · 12 jul 2026')).toBeTruthy()
    expect(within(section).queryAllByRole('link')).toHaveLength(0)
  })

  test('"Ver todos os artigos" é texto parado: sem link, sem foco e sem alvo de toque', () => {
    render(BlogTeaserBlock({ ...blog(), isProduction: false })!)
    const text = screen.getByText('Ver todos os artigos')
    expect(text.closest('a, button')).toBeNull()
    expect(text.hasAttribute('tabindex')).toBe(false)
    expect(text.className).not.toContain('min-h-11')
    expect(text.className).not.toContain('hover:')
  })

  test('desenho provisório: o gradiente radial do protótipo (1ª posição) e a ilustração de 56 px', () => {
    const { container } = render(BlogTeaserBlock({ ...blog(), isProduction: false })!)
    const art = container.querySelector('[data-slot="provisional-art"]')!
    // .b-card:nth-child(1) .b-media: radial-gradient(80% 90% at 55% 40%, brown-600, brown-800)
    expect(art.className.split(' ')).toEqual(
      expect.arrayContaining([
        'bg-radial-[80%_90%_at_55%_40%]',
        'from-superficie-inversa-realce',
        'to-arte-provisoria-escura',
      ]),
    )
    expect(art.querySelector('svg[data-slot="illustration"]')!.getAttribute('width')).toBe('56')
  })
})

describe('newsletter: assine e ganhe (não envia nada)', () => {
  const renderNews = () => render(NewsletterBlock({ ...news(), isProduction: false })!)
  const field = () => screen.getByLabelText('Seu e-mail') as HTMLInputElement
  const submit = () =>
    act(async () => fireEvent.click(screen.getByRole('button', { name: 'Quero receber' })))

  test('rótulo visível; a região de aviso existe desde o 1º render, vazia', () => {
    renderNews()
    expect(field().placeholder).toBe('Seu melhor e-mail')
    const label = screen.getByText('Seu e-mail')
    expect(label.tagName).toBe('LABEL')
    expect(label.className).not.toContain('sr-only')
    expect(screen.getByRole('status').textContent).toBe('')
  })

  test('a pílula do protótipo: campo e botão lado a lado numa pílula clara, na faixa escura com a marca-d’água', () => {
    const { container } = renderNews()
    const input = field()
    const pill = input.parentElement!
    // lado a lado na pílula quando o formulário tem 18rem ou mais; na tela de 320 px
    // empilha numa caixa de cartão (senão o campo ficaria com ~40 px)
    expect(pill.closest('form')!.className.split(' ')).toContain('@container')
    expect(pill.className.split(' ')).toEqual(
      expect.arrayContaining([
        'flex',
        'flex-col',
        'rounded-cartao',
        '@2xs:flex-row',
        '@2xs:rounded-pill',
        'bg-superficie-cartao',
      ]),
    )
    expect(within(pill).getByRole('button', { name: 'Quero receber' })).toBeTruthy()
    // o rótulo fica acima da pílula, não dentro dela
    expect(within(pill).queryByText('Seu e-mail')).toBeNull()
    const band = document.getElementById('newsletter')!.firstElementChild!
    expect(band.className.split(' ')).toContain('bg-superficie-inversa')
    // heptagrama de 220 px no canto, decorativo (.marca-dagua)
    const watermark = container.querySelector('svg[data-slot="illustration"]')!
    expect(watermark.getAttribute('width')).toBe('220')
    expect(watermark.getAttribute('aria-hidden')).toBe('true')
    expect(watermark.getAttribute('class')).toContain('pointer-events-none')
  })

  test('e-mail inválido: erro abaixo do campo, ligado a ele; o valor e o placeholder ficam', async () => {
    renderNews()
    fireEvent.change(field(), { target: { value: 'abc' } })
    await submit()
    const input = field()
    expect(input.value).toBe('abc')
    expect(input.placeholder).toBe('Seu melhor e-mail')
    expect(input.getAttribute('aria-invalid')).toBe('true')
    const errorId = input.getAttribute('aria-describedby')!.split(' ').at(-1)!
    const error = document.getElementById(errorId)!
    expect(error.textContent).toMatch(/e-mail válido/)
    // na faixa escura, o erro vai no par tintado (erro sobre fundo tintado) para ler
    expect(error.className.split(' ')).toEqual(
      expect.arrayContaining(['bg-feedback-erro-fundo', 'text-feedback-erro-texto']),
    )
    expect(document.activeElement).toBe(input)
    expect(screen.getByRole('status').textContent).toBe('')
  })

  test('e-mail válido: mostra a mensagem de sucesso e não chama a rede', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    renderNews()
    fireEvent.change(field(), { target: { value: '  cliente@exemplo.com.br ' } })
    await submit()
    expect(screen.getByRole('status').textContent).toBe('Pronto! Confira seu e-mail.')
    expect(screen.queryByLabelText('Seu e-mail')).toBeNull()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  test('depois do erro, corrigir e sair do campo tira o erro', async () => {
    renderNews()
    fireEvent.change(field(), { target: { value: 'abc' } })
    await submit()
    fireEvent.change(field(), { target: { value: 'cliente@exemplo.com' } })
    fireEvent.blur(field())
    expect(field().hasAttribute('aria-invalid')).toBe(false)
  })
})

describe('RenderBlocks: blocos do meio e do fim', () => {
  const ALL: NonNullable<Page['layout']> = [purpose(), story(), offers(), social(), blog(), news()]

  test('no desenvolvimento, os seis aparecem; os de exemplo com o id fixo', async () => {
    render(await RenderBlocks({ blocks: ALL }))
    expect(screen.getByRole('region', { name: 'Compre por finalidade' })).toBeTruthy()
    expect(screen.getByRole('region', { name: 'A guia que nasce conta a conta' })).toBeTruthy()
    for (const id of ['ofertas', 'prova-social', 'blog', 'newsletter']) {
      expect(document.getElementById(id)).toBeTruthy()
    }
  })

  test('em produção, os quatro de exemplo somem e os reais ficam', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    render(await RenderBlocks({ blocks: ALL }))
    expect(screen.getByRole('region', { name: 'Compre por finalidade' })).toBeTruthy()
    expect(screen.getByRole('region', { name: 'A guia que nasce conta a conta' })).toBeTruthy()
    for (const id of ['ofertas', 'prova-social', 'blog', 'newsletter']) {
      expect(document.getElementById(id)).toBeNull()
    }
    expect(screen.queryByText('EXEMPLO')).toBeNull()
  })
})

const named = (fields: Field[], name: string): Field => {
  const found = fields.find((f) => 'name' in f && f.name === name)
  if (!found) throw new Error(`campo "${name}" não existe`)
  return found
}

/** Campos de um grupo, entrando nas linhas (row) do painel. */
const flat = (fields: Field[]): Field[] =>
  fields.flatMap((f) => (f.type === 'row' ? flat(f.fields) : [f]))

describe('painel', () => {
  test('a página registra os seis blocos', () => {
    const tabs = Pages.fields.find((f) => f.type === 'tabs') as { tabs: Tab[] }
    const layout = tabs.tabs
      .flatMap((t) => t.fields)
      .find((f) => 'name' in f && f.name === 'layout') as BlocksField
    expect(layout.blocks.map((b) => b.slug)).toEqual(
      expect.arrayContaining([
        'purposeCards',
        'editorialStory',
        'weeklyOffers',
        'socialProof',
        'blogTeaser',
        'newsletter',
      ]),
    )
  })

  test('compre por finalidade: até 4 cartões, link padrão para a loja e foto da mídia', () => {
    const cards = named(PurposeCards.fields, 'cards') as ArrayField
    expect(cards.maxRows).toBe(4)
    const link = flat((named(cards.fields, 'link') as GroupField).fields)
    expect(named(link, 'type')).toMatchObject({ defaultValue: 'custom' })
    expect(named(link, 'url')).toMatchObject({ defaultValue: '/shop' })
    expect(named(cards.fields, 'image') as UploadField).toMatchObject({
      type: 'upload',
      relationTo: 'media',
    })
  })

  test('história de produto: botão e link secundário opcionais (nada obrigatório dentro deles)', () => {
    for (const name of ['primaryLink', 'secondaryLink']) {
      const fields = flat((named(EditorialStory.fields, name) as GroupField).fields)
      for (const inner of ['reference', 'url', 'label']) {
        expect(named(fields, inner), `${name}.${inner}`).not.toMatchObject({ required: true })
      }
    }
  })
})

describe('blocos do meio e do fim no banco de teste', () => {
  let payload: Payload
  let pageId: number | undefined
  const stamp = Date.now()
  const context = { disableRevalidate: true }

  beforeAll(async () => {
    payload = await getPayload({ config: await config })
  })

  // registro próprio (título e slug únicos): apaga só o que criou
  afterAll(async () => {
    if (pageId) await payload.delete({ collection: 'pages', id: pageId, context })
  })

  test('grava a página com os seis blocos; o cartão sem link vai para a loja', async () => {
    const page = await payload.create({
      collection: 'pages',
      data: {
        title: `Home de teste ${stamp}`,
        slug: `home-conteudo-teste-${stamp}`,
        hero: { type: 'none' },
        layout: [
          // sem título nem link: valem os padrões do painel
          { blockType: 'purposeCards', cards: [{ title: 'Para iniciantes' }] } as PurposeCardsData,
          // só o botão: o link secundário é opcional
          { ...story({ secondaryLink: undefined }), isExample: true },
          offers(),
          social(),
          blog(),
          news(),
        ],
      },
      draft: false,
      context,
    })
    pageId = page.id
    const read = await payload.findByID({ collection: 'pages', id: page.id, depth: 1 })
    expect(read.layout?.map((b) => b.blockType)).toEqual([
      'purposeCards',
      'editorialStory',
      'weeklyOffers',
      'socialProof',
      'blogTeaser',
      'newsletter',
    ])
    const purposeRow = read.layout?.[0] as PurposeCardsData
    expect(purposeRow.title).toBe('Compre por finalidade')
    expect(purposeRow.cards?.[0]?.link).toMatchObject({ type: 'custom', url: '/shop' })
    const storyRow = read.layout?.[1] as EditorialStoryData
    expect(storyRow.primaryLink).toMatchObject({ label: 'Conhecer as guias' })
    expect(storyRow.secondaryLink?.label ?? null).toBeNull()
    expect((read.layout?.[2] as WeeklyOffersData).cards?.[0]).toMatchObject({
      discountLabel: '-18%',
      sold: 18,
      total: 30,
    })
  })
})
