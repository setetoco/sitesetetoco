import { cleanup, render, screen, within } from '@testing-library/react'
import { revalidateTag } from 'next/cache'
import type {
  ArrayField,
  Field,
  GlobalAfterChangeHook,
  GroupField,
  Payload,
  SelectField,
} from 'payload'
import { getPayload } from 'payload'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

import { FooterContent } from '@/components/Footer/FooterContent'
import { ICON_NAMES } from '@/components/ui/icon'
import { isExampleField } from '@/fields/isExample'
import { Footer as FooterGlobal } from '@/globals/Footer'
import type { Footer, Page } from '@/payload-types'
import config from '@/payload.config'
import type { NavCategory } from '@/lib/catalog/getCategories'

import { findLeftovers } from '../../scripts/launch/leftovers'
import { axeViolations } from '../helpers/axe'

/**
 * Etapa 6, tarefa 8: rodapé do protótipo (faixa de confiança, marca e formas
 * de pagamento, colunas, texto de SEO e linha legal), conteúdo no global
 * `footer`. Exemplo (faixa, "Boleto", CNPJ, SEO, links sem página) só em dev.
 */

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const named = (fields: Field[], name: string): Field => {
  const found = fields.find((f) => 'name' in f && f.name === name)
  if (!found) throw new Error(`campo "${name}" não existe`)
  return found
}
const array = (fields: Field[], name: string) => {
  const f = named(fields, name)
  expect(f.type, name).toBe('array')
  return f as ArrayField
}
const group = (fields: Field[], name: string) => {
  const f = named(fields, name)
  expect(f.type, name).toBe('group')
  return f as GroupField
}
const expectExample = (fields: Field[]) =>
  expect(named(fields, 'isExample')).toMatchObject(isExampleField())

describe('global footer: campos do conteúdo', () => {
  test('sem o navItems do exemplo do Payload', () => {
    expect(FooterGlobal.fields.some((f) => 'name' in f && f.name === 'navItems')).toBe(false)
  })

  test('trust: ícone do catálogo, texto obrigatório e exemplo', () => {
    const trust = array(FooterGlobal.fields, 'trust')
    const icon = named(trust.fields, 'icon') as SelectField
    expect(icon.type).toBe('select')
    const values = icon.options.map((o) => (typeof o === 'string' ? o : o.value))
    expect(values).toEqual(expect.arrayContaining(['truck', 'refresh', 'shieldCheck', 'message']))
    for (const value of values) expect(ICON_NAMES).toContain(value)
    expect(named(trust.fields, 'text')).toMatchObject({ type: 'text', required: true })
    expectExample(trust.fields)
  })

  test('about (texto da marca) e paymentMethods (formas em texto, cada uma com exemplo)', () => {
    expect(named(FooterGlobal.fields, 'about').type).toBe('textarea')
    const payments = array(FooterGlobal.fields, 'paymentMethods')
    expect(named(payments.fields, 'label')).toMatchObject({ type: 'text', required: true })
    expectExample(payments.fields)
  })

  test('columns: até 2 colunas com título e links (cada link com exemplo)', () => {
    const columns = array(FooterGlobal.fields, 'columns')
    expect(columns.maxRows).toBe(2)
    expect(named(columns.fields, 'title')).toMatchObject({ type: 'text', required: true })
    const links = array(columns.fields, 'links')
    expect(named(links.fields, 'link').type).toBe('group')
    expectExample(links.fields)
  })

  test('seo: título, texto e exemplo', () => {
    const seo = group(FooterGlobal.fields, 'seo')
    expect(named(seo.fields, 'title').type).toBe('text')
    expect(named(seo.fields, 'text').type).toBe('textarea')
    expectExample(seo.fields)
  })

  // Decreto 7.962/2013, art. 2º (P-1146): razão social, CNPJ, endereço e contato à vista.
  test('legal: razão social, CNPJ, endereço e contato (com exemplo), links das políticas e "Feito com axé no Brasil" de padrão', () => {
    const legal = group(FooterGlobal.fields, 'legal')
    expect(named(legal.fields, 'companyName').type).toBe('text')
    expect(named(legal.fields, 'cnpj').type).toBe('text')
    expect(named(legal.fields, 'address').type).toBe('textarea')
    expect(named(legal.fields, 'email').type).toBe('email')
    expect(named(legal.fields, 'phone').type).toBe('text')
    expectExample(legal.fields)
    const policies = array(legal.fields, 'policies')
    expect(policies.maxRows).toBe(4)
    expect(named(policies.fields, 'link').type).toBe('group')
    expect(named(legal.fields, 'madeWith')).toMatchObject({
      type: 'text',
      defaultValue: 'Feito com axé no Brasil',
    })
  })

  test('salvar limpa a tag global_footer (a de getCachedGlobal)', () => {
    const hooks = FooterGlobal.hooks?.afterChange ?? []
    expect(hooks).toHaveLength(1)
    vi.mocked(revalidateTag).mockClear()
    hooks[0]!({
      doc: { id: 1 },
      previousDoc: {},
      req: { context: {} },
    } as unknown as Parameters<GlobalAfterChangeHook>[0])
    expect(revalidateTag).toHaveBeenCalledExactlyOnceWith('global_footer', 'max')
  })
})

describe('global footer no banco de teste', () => {
  let payload: Payload
  let before: Footer
  beforeAll(async () => {
    payload = await getPayload({ config: await config })
    before = await payload.findGlobal({ slug: 'footer', depth: 0 })
  })
  // o global é um só no banco de teste (seed da home, e2e): devolve o que estava lá
  afterAll(async () => {
    const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, ...data } = before
    await payload.updateGlobal({ slug: 'footer', data, context: { disableRevalidate: true } })
  })

  test('aceita o rodapé todo vazio (nada obrigatório fora dos itens) e mantém o padrão do painel', async () => {
    // estado explícito: `data: {}` mesclaria o que outro teste ou o seed gravou antes
    const saved = await payload.updateGlobal({
      slug: 'footer',
      data: {
        trust: [],
        about: null,
        paymentMethods: [],
        columns: [],
        seo: { title: null, text: null, isExample: false },
        legal: { cnpj: null, isExample: false },
      },
      context: { disableRevalidate: true },
    })
    expect(saved.trust ?? []).toEqual([])
    expect(saved.paymentMethods ?? []).toEqual([])
    expect(saved.columns ?? []).toEqual([])
    expect(saved.legal?.madeWith).toBe('Feito com axé no Brasil')
  })
})

const CATEGORIES: NavCategory[] = [
  { id: 3, title: 'Firmas', slug: 'firmas', icon: 'goblet', href: '/categoria/firmas' },
  { id: 1, title: 'Guias', slug: 'guias', icon: 'beads', href: '/categoria/guias' },
  { id: 2, title: 'Velas', slug: 'velas', icon: 'candle', href: '/categoria/velas' },
]

const custom = (label: string, url: string, newTab = false) => ({
  type: 'custom' as const,
  label,
  url,
  newTab,
})

/** Conteúdo do protótipo (CNPJ e WhatsApp trocados: o check:launch varre os testes). */
const PROTOTYPE: Footer = {
  id: 1,
  trust: [
    { icon: 'truck', text: 'Envio pelos Correios para todo o Brasil', isExample: true },
    { icon: 'refresh', text: 'Troca garantida em 30 dias', isExample: true },
    { icon: 'shieldCheck', text: 'Pagamento 100% seguro', isExample: true },
    { icon: 'message', text: 'Atendimento pelo WhatsApp', isExample: true },
  ],
  about:
    'Artigos de Umbanda com o cuidado que o axé pede — para todas as linhas, dos 12 Tronos, enviados para todo o Brasil.',
  paymentMethods: [
    { label: 'Pix', isExample: false },
    { label: 'Visa', isExample: false },
    { label: 'Master', isExample: false },
    { label: 'Elo', isExample: false },
    { label: 'Boleto', isExample: true },
  ],
  columns: [
    {
      title: 'Institucional',
      links: [
        { link: custom('Sobre a 7 Toco', '/sobre'), isExample: true },
        { link: custom('Termos de uso', '/termos'), isExample: true },
      ],
    },
    {
      title: 'Ajuda',
      links: [
        { link: custom('Dúvidas frequentes', '/duvidas'), isExample: true },
        { link: custom('Trocas e devoluções', '/trocas'), isExample: false },
        { link: custom('Fale no WhatsApp', 'https://wa.me/5511900000000', true), isExample: true },
      ],
    },
  ],
  seo: {
    title: '7 Toco — artigos de Umbanda online',
    text: 'Na 7 Toco você encontra firmas, guias, pingentes, velas, pedras, ervas e tudo para o seu congá.',
    isExample: true,
  },
  legal: { cnpj: '12.345.678/0001-90', isExample: true, madeWith: 'Feito com axé no Brasil' },
}

function renderFooter(footer: Footer, isProduction: boolean, categories = CATEGORIES) {
  return render(
    <FooterContent footer={footer} categories={categories} isProduction={isProduction} />,
  )
}

const TRUST = PROTOTYPE.trust!.map((t) => t.text)
const footerEl = () => screen.getByRole('contentinfo', { name: 'Rodapé' })
const linksOf = (title: string) => {
  const heading = within(footerEl()).getByRole('heading', { name: title })
  const list = heading.closest('[data-slot="footer-column"]')!.querySelector('ul')!
  return within(list)
    .getAllByRole('link')
    .map((a) => [a.textContent, a.getAttribute('href')])
}

describe('FooterContent: rodapé do protótipo', () => {
  test('em dev mostra tudo, exemplo com selo', () => {
    renderFooter(PROTOTYPE, false)
    for (const text of TRUST) expect(screen.getByText(text)).toBeTruthy()
    expect(screen.getByText('Boleto')).toBeTruthy()
    expect(screen.getByText(/12\.345\.678\/0001-90/)).toBeTruthy()
    expect(screen.getByRole('heading', { name: PROTOTYPE.seo!.title! })).toBeTruthy()
    expect(screen.getAllByText('EXEMPLO').length).toBeGreaterThan(0)
    expect(linksOf('Institucional').map(([label]) => label)).toEqual([
      'Sobre a 7 Toco',
      'Termos de uso',
    ])
  })

  test('em produção somem a faixa, "Boleto", o CNPJ, o SEO e os links de exemplo', () => {
    renderFooter(PROTOTYPE, true)
    for (const text of TRUST) expect(screen.queryByText(text)).toBeNull()
    // sem item visível, a faixa inteira sai (nada de lista vazia)
    expect(footerEl().querySelector('[data-slot="footer-trust"]')).toBeNull()
    expect(screen.queryByText('Boleto')).toBeNull()
    expect(screen.queryByText(/CNPJ/)).toBeNull()
    expect(screen.queryByRole('heading', { name: PROTOTYPE.seo!.title! })).toBeNull()
    expect(screen.queryByText(PROTOTYPE.seo!.text!)).toBeNull()
    expect(screen.queryByText('EXEMPLO')).toBeNull()
    // coluna só com exemplo some; título sem link nunca fica
    expect(screen.queryByRole('heading', { name: 'Institucional' })).toBeNull()
    // as formas reais ficam, em texto (o símbolo do Pix só no checkout)
    const payments = screen.getByRole('list', { name: 'Formas de pagamento' })
    expect(
      within(payments)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Pix', 'Visa', 'Master', 'Elo'])
  })

  test('link real do painel fica em produção', () => {
    renderFooter(PROTOTYPE, true)
    expect(linksOf('Ajuda')).toEqual([['Trocas e devoluções', '/trocas']])
  })

  test('a coluna da conta é fixa (D-0052, D5): Minha conta e Meus pedidos, em dev e em produção, sem o painel', () => {
    for (const isProduction of [false, true]) {
      renderFooter({ ...PROTOTYPE, columns: [] }, isProduction, [])
      expect(linksOf('Sua conta')).toEqual([
        ['Minha conta', '/account'],
        ['Meus pedidos', '/orders'],
      ])
      cleanup()
    }
  })

  test('no computador, todos os blocos numa linha só: marca, Categorias, Sua conta e as colunas do painel (até o máximo)', () => {
    const columns = array(FooterGlobal.fields, 'columns')
    const blocks = 3 + (columns.maxRows ?? 0)
    renderFooter(PROTOTYPE, false)
    const grid = screen.getByRole('heading', { name: 'Sua conta' }).closest('.grid')!
    expect(grid.children.length).toBe(blocks)
    expect(grid.className).toContain(`lg:grid-cols-[1.4fr_repeat(${blocks - 1},1fr)]`)
  })

  test('coluna Categorias real: as categorias na ordem do cadastro, com o link de cada uma', () => {
    renderFooter(PROTOTYPE, true)
    expect(linksOf('Categorias')).toEqual(CATEGORIES.map((c) => [c.title, c.href]))
  })

  test('sem categorias, a coluna Categorias não aparece', () => {
    renderFooter(PROTOTYPE, true, [])
    expect(screen.queryByRole('heading', { name: 'Categorias' })).toBeNull()
  })

  describe('link de página sem slug (despublicada ou apagada)', () => {
    // relationship com depth 1 devolve o objeto; sem slug o CMSLink não tem href
    const noSlug = {
      type: 'reference' as const,
      label: 'Página sumida',
      newTab: false,
      reference: { relationTo: 'pages' as const, value: { id: 9 } as Page },
    }
    const withBroken: Footer = {
      ...PROTOTYPE,
      columns: [
        { title: 'Só quebrados', links: [{ link: noSlug, isExample: false }] },
        {
          title: 'Misto',
          links: [
            { link: noSlug, isExample: false },
            { link: custom('Trocas e devoluções', '/trocas'), isExample: false },
          ],
        },
      ],
    }

    test('não vira item vazio: a coluna lista só os links com destino', () => {
      renderFooter(withBroken, true)
      const heading = screen.getByRole('heading', { name: 'Misto' })
      const list = heading.closest('[data-slot="footer-column"]')!.querySelector('ul')!
      expect(within(list).getAllByRole('listitem')).toHaveLength(1)
      expect(linksOf('Misto')).toEqual([['Trocas e devoluções', '/trocas']])
    })

    test('coluna só com links sem destino some inteira (título sem lista nunca fica)', () => {
      renderFooter(withBroken, true)
      expect(screen.queryByRole('heading', { name: 'Só quebrados' })).toBeNull()
    })
  })

  test('© com o ano de São Paulo e o nome da loja', () => {
    // 02:30 UTC de 1º/jan/2027 ainda é 31/dez/2026 em São Paulo
    vi.useFakeTimers({ now: new Date('2027-01-01T02:30:00Z'), toFake: ['Date'] })
    renderFooter(PROTOTYPE, true)
    expect(screen.getByText('© 2026 Loja 7 Toco')).toBeTruthy()
    expect(screen.getByText('Feito com axé no Brasil')).toBeTruthy()
  })

  describe('dados da empresa (Decreto 7.962/2013, art. 2º)', () => {
    const COMPANY: Footer['legal'] = {
      companyName: 'Sete Toco Artigos Religiosos Ltda.',
      cnpj: '12.345.678/0001-90',
      address: 'Rua das Flores, 77, Centro, São Paulo/SP, 01000-000',
      email: 'atendimento@exemplo.com.br',
      phone: '(11) 3000-0000',
      isExample: false,
      madeWith: 'Feito com axé no Brasil',
    }
    const line = () => footerEl().querySelector('[data-slot="legal-line"]')!

    test('reais: razão social e CNPJ na linha do ©; endereço, e-mail (link) e telefone abaixo', () => {
      vi.useFakeTimers({ now: new Date('2026-11-04T12:00:00Z'), toFake: ['Date'] })
      renderFooter({ ...PROTOTYPE, legal: COMPANY }, true)
      expect(line().textContent).toContain(
        '© 2026 Loja 7 Toco · Sete Toco Artigos Religiosos Ltda. · CNPJ 12.345.678/0001-90',
      )
      const contact = line().querySelector('[data-slot="legal-contact"]')!
      expect(contact.textContent).toContain(COMPANY.address)
      expect(contact.textContent).toContain(COMPANY.phone)
      const email = within(contact as HTMLElement).getByRole('link', { name: COMPANY.email! })
      expect(email.getAttribute('href')).toBe(`mailto:${COMPANY.email}`)
    })

    test('o e-mail é alvo de toque de 44 px e o telefone não quebra no meio (320 px)', () => {
      renderFooter({ ...PROTOTYPE, legal: COMPANY }, true)
      const contact = line().querySelector('[data-slot="legal-contact"]') as HTMLElement
      const email = within(contact).getByRole('link', { name: COMPANY.email! })
      expect(email.className.split(' ')).toEqual(
        expect.arrayContaining(['inline-flex', 'min-h-11', 'items-center']),
      )
      expect(within(contact).getByText(COMPANY.phone!).className.split(' ')).toContain(
        'whitespace-nowrap',
      )
    })

    test('2 números no telefone: cada um numa linha só, e a quebra entre eles (sem rolagem em 320 px)', () => {
      const phone = '(11) 3000-0000 / (11) 99999-0000'
      renderFooter({ ...PROTOTYPE, legal: { ...COMPANY, phone } }, true)
      const contact = line().querySelector('[data-slot="legal-contact"]') as HTMLElement
      expect(contact.textContent).toContain(phone)
      for (const number of ['(11) 3000-0000', '(11) 99999-0000']) {
        expect(within(contact).getByText(number).className.split(' ')).toContain(
          'whitespace-nowrap',
        )
      }
    })

    test('de exemplo: aparecem em dev e somem em produção', () => {
      const example = { ...PROTOTYPE, legal: { ...COMPANY, isExample: true } }
      renderFooter(example, false)
      expect(line().textContent).toContain(COMPANY.companyName)
      expect(line().textContent).toContain(COMPANY.address)
      cleanup()
      renderFooter(example, true)
      expect(line().textContent).not.toContain(COMPANY.companyName)
      expect(line().textContent).not.toContain(COMPANY.address)
      expect(line().textContent).not.toContain(COMPANY.email)
      expect(line().textContent).not.toContain(COMPANY.phone)
      expect(line().querySelector('[data-slot="legal-contact"]')).toBeNull()
    })

    test('com os dados da empresa e as colunas, sem violações de acessibilidade (passo 4.8)', async () => {
      renderFooter({ ...PROTOTYPE, legal: COMPANY }, true)
      expect(await axeViolations(footerEl())).toEqual([])
      cleanup()
      renderFooter({ ...PROTOTYPE, legal: COMPANY }, false)
      expect(await axeViolations(footerEl())).toEqual([])
    })

    test('sem endereço nem contato, a linha do contato não aparece', () => {
      renderFooter(
        { ...PROTOTYPE, legal: { ...COMPANY, address: null, email: null, phone: '' } },
        true,
      )
      expect(line().querySelector('[data-slot="legal-contact"]')).toBeNull()
    })
  })

  test('em dev o CNPJ vem na mesma linha do ©', () => {
    vi.useFakeTimers({ now: new Date('2026-11-04T12:00:00Z'), toFake: ['Date'] })
    renderFooter(PROTOTYPE, false)
    expect(screen.getByText(/© 2026 Loja 7 Toco · CNPJ 12\.345\.678\/0001-90/)).toBeTruthy()
  })

  test('logo da marca leva à página inicial', () => {
    renderFooter(PROTOTYPE, true)
    const home = within(footerEl()).getByRole('link', { name: 'Loja 7 Toco' })
    expect(home.getAttribute('href')).toBe('/')
    expect(screen.getByText(PROTOTYPE.about!)).toBeTruthy()
  })

  test('link externo abre em nova aba com rel seguro', () => {
    renderFooter(PROTOTYPE, false)
    const whatsapp = screen.getByRole('link', { name: 'Fale no WhatsApp (abre em nova aba)' })
    expect(whatsapp.getAttribute('target')).toBe('_blank')
    expect(whatsapp.getAttribute('rel')).toBe('noopener noreferrer')
  })

  test('títulos do rodapé são h2 (nenhum salto depois do h1 de qualquer página)', () => {
    renderFooter(PROTOTYPE, false)
    const levels = [...footerEl().querySelectorAll('h1, h2, h3, h4, h5, h6')].map((h) => h.tagName)
    expect(levels.length).toBeGreaterThan(0)
    expect(new Set(levels)).toEqual(new Set(['H2']))
  })

  test('global vazio: só logo, Categorias, a coluna da conta e a linha legal, sem erro', () => {
    renderFooter({ id: 1 }, true)
    expect(within(footerEl()).getByRole('link', { name: 'Loja 7 Toco' })).toBeTruthy()
    expect(screen.queryByRole('list', { name: 'Formas de pagamento' })).toBeNull()
    expect(
      within(footerEl())
        .getAllByRole('heading')
        .map((h) => h.textContent),
    ).toEqual(['Categorias', 'Sua conta'])
    expect(screen.getByText(/^© \d{4} Loja 7 Toco$/)).toBeTruthy()
  })

  test('nenhuma sobra do exemplo do Payload no HTML (dev e produção)', () => {
    for (const isProduction of [false, true]) {
      const { container, unmount } = renderFooter(PROTOTYPE, isProduction)
      expect(findLeftovers(container.innerHTML, 'footer')).toEqual([])
      unmount()
    }
  })
})
