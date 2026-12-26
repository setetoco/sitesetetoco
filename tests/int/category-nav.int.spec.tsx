import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { CategoryNav } from '@/components/Header/CategoryNav'
import { HeaderClient } from '@/components/Header/index.client'
import { MobileMenu } from '@/components/Header/MobileMenu'
import { ACCOUNT_NAV_COPY } from '@/components/AccountNav'
import { forgetSignOut, signOutRequest } from '@/components/Account/signOutRequest'
import { toast } from '@/components/ui/sonner'
import type { Header } from '@/payload-types'
import type { NavCategory } from '@/lib/catalog/getCategories'

/**
 * Etapa 6, tarefa 7: menu de categorias com submenus (a partir de `lg`),
 * "Institucional" e a gaveta do celular.
 */

/**
 * O `Link` do Next marcado (`data-next-link`): o passo 4.7 confere que a entrada na conta é um
 * link comum (carga nova, com a CSP rígida), não do roteador.
 */
vi.mock('next/link', async (importOriginal) => {
  const { default: Link } = await importOriginal<typeof import('next/link')>()
  return {
    default: (props: Parameters<typeof Link>[0]) => <Link {...props} data-next-link="" />,
  }
})
const nav = vi.hoisted(() => ({
  params: new URLSearchParams(),
  pathname: '/',
  push: vi.fn<(url: string) => void>(),
}))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: nav.push }),
  usePathname: () => nav.pathname,
  useSearchParams: () => nav.params,
}))

const auth = vi.hoisted(() => ({ user: null as null | { id: number; name?: string } }))
vi.mock('@/providers/Auth', () => ({ useAuth: () => ({ user: auth.user }) }))

vi.mock('@payloadcms/plugin-ecommerce/client/react', () => ({
  useCart: () => ({ cart: undefined, removeItem: vi.fn(), isLoading: false }),
}))

type MegaMenus = NonNullable<Header['megaMenus']>
type Institutional = NonNullable<Header['institutional']>
type Column = NonNullable<MegaMenus[number]['columns']>[number]

const CATEGORIES: NavCategory[] = [
  { id: 7, title: 'Firmas', slug: 'firmas', icon: 'goblet', href: '/categoria/firmas' },
  { id: 3, title: 'Pingentes', slug: 'pingentes', icon: 'pendant', href: '/categoria/pingentes' },
  { id: 5, title: 'Velas', slug: 'velas', icon: 'candle', href: '/categoria/velas' },
]

const column = (title: string, labels: string[]): Column => ({
  title,
  links: labels.map((label) => ({ link: { type: 'custom', url: `/shop?q=${label}`, label } })),
})

const firmasMenu = (isExample = true): MegaMenus[number] => ({
  category: 7,
  columns: [
    column('Por linha', ['Firmas de Oxalá', 'Firmas de Ogum']),
    column('Por material', ['Cristal', 'Ver todas →']),
  ],
  feature: {
    kicker: 'Destaque da semana',
    text: 'Kit firmas dos Orixás em cristal lapidado',
    link: { type: 'custom', url: '/shop?q=kit', label: 'Conhecer o kit →' },
  },
  isExample,
})

const pingentesMenu: MegaMenus[number] = {
  category: { id: 3 } as MegaMenus[number]['category'],
  columns: [column('Por Orixá', ['Oxalá', 'Ogum'])],
  isExample: true,
}

const INSTITUTIONAL: Institutional = {
  label: 'Institucional',
  columns: [
    column('A loja', ['Sobre a 7 Toco', 'Nossos contatos']),
    column('Ajuda', ['Dúvidas frequentes']),
  ],
  isExample: true,
}

function renderNav(
  props: Partial<React.ComponentProps<typeof CategoryNav>> = {},
  isProduction = false,
) {
  return render(
    <CategoryNav
      categories={CATEGORIES}
      megaMenus={[firmasMenu(), pingentesMenu]}
      institutional={INSTITUTIONAL}
      isProduction={isProduction}
      {...props}
    />,
  )
}

const categoryNav = () => screen.getByRole('navigation', { name: 'Categorias' })
const trigger = (name: string) => within(categoryNav()).getByRole('button', { name })
/** Painel pelo `aria-controls` do botão (fechado, `hidden` tira o nome da árvore acessível). */
const panel = (name: string) => {
  const element = document.getElementById(trigger(name).getAttribute('aria-controls')!)!
  expect(element.getAttribute('role')).toBe('group')
  expect(element.getAttribute('aria-label')).toBe(`Subcategorias de ${name}`)
  return element
}

type MediaListener = (event: { matches: boolean }) => void
/** Ouvintes de `matchMedia` por consulta, para simular a tela mudando de faixa. */
const media = new Map<string, Set<MediaListener>>()
const DESKTOP = '(min-width: 64rem)'

beforeEach(() => {
  media.clear()
  window.matchMedia = vi.fn((query: string) => ({
    matches: false,
    media: query,
    addEventListener: (_type: string, listener: MediaListener) => {
      if (!media.has(query)) media.set(query, new Set())
      media.get(query)!.add(listener)
    },
    removeEventListener: (_type: string, listener: MediaListener) => {
      media.get(query)?.delete(listener)
    },
  })) as unknown as typeof window.matchMedia
  auth.user = null
  nav.pathname = '/'
  nav.params = new URLSearchParams()
})

afterEach(cleanup)

describe('menu de categorias', () => {
  test('categorias na ordem do cadastro, com o link de NavCategory', () => {
    renderNav({ megaMenus: [], institutional: undefined })
    const links = within(categoryNav()).getAllByRole('link')
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['Firmas', '/categoria/firmas'],
      ['Pingentes', '/categoria/pingentes'],
      ['Velas', '/categoria/velas'],
    ])
  })

  test('categoria aberta: o link dela leva aria-current="page" (só ela)', () => {
    nav.pathname = '/categoria/velas'
    renderNav()
    const current = within(categoryNav()).getByRole('link', { name: 'Velas' })
    expect(current.getAttribute('aria-current')).toBe('page')
    expect(categoryNav().querySelectorAll('[aria-current]')).toHaveLength(1)
  })

  test('categoria aberta com submenu: o botão leva aria-current e segue abrindo o painel', () => {
    // a query string (filtros) não conta: usePathname não a inclui
    nav.pathname = '/categoria/firmas'
    nav.params = new URLSearchParams('linha=ogum')
    renderNav()
    const button = trigger('Firmas')
    expect(button.getAttribute('aria-current')).toBe('page')
    expect(categoryNav().querySelectorAll('[aria-current]')).toHaveLength(1)
    fireEvent.click(button)
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(panel('Firmas').hidden).toBe(false)
  })

  test('fora de uma categoria (home, /shop, outra loja): nenhum item marcado', () => {
    for (const pathname of ['/', '/shop', '/categoria/velas-extra', '/categoria']) {
      nav.pathname = pathname
      renderNav()
      expect(categoryNav().querySelectorAll('[aria-current]'), pathname).toHaveLength(0)
      cleanup()
    }
  })

  test('sem categorias nem Institucional: nenhuma faixa vazia', () => {
    renderNav({ categories: [], institutional: undefined })
    expect(screen.queryByRole('navigation', { name: 'Categorias' })).toBeNull()
  })

  test('com submenu visível: botão aria-expanded que abre o painel', () => {
    renderNav()
    const button = trigger('Firmas')
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(panel('Firmas').hidden).toBe(true)

    fireEvent.click(button)
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(button.getAttribute('aria-controls')).toBe(panel('Firmas').id)
    expect(panel('Firmas').hidden).toBe(false)
    const list = within(panel('Firmas')).getByRole('list', { name: 'Por linha' })
    expect(within(list).getByRole('link', { name: 'Firmas de Oxalá' }).getAttribute('href')).toBe(
      '/shop?q=Firmas de Oxalá',
    )
    // Velas não tem submenu: segue link simples.
    expect(within(categoryNav()).getByRole('link', { name: 'Velas' })).toBeTruthy()
  })

  test('o painel alinha com o conteúdo do cabeçalho (logo e carrinho): 20 px para dentro de cada lado da faixa', () => {
    renderNav()
    // a faixa tem px-5 (o mesmo respiro do cabeçalho); inset-x-0 passava 20 px de cada lado
    const classes = panel('Firmas').className.split(' ')
    expect(classes).toContain('inset-x-5')
    expect(classes).not.toContain('inset-x-0')
  })

  test('destaque do submenu: chamada, texto e link; selo EXEMPLO no desenvolvimento', () => {
    renderNav()
    fireEvent.click(trigger('Firmas'))
    const group = panel('Firmas')
    expect(within(group).getByText('Destaque da semana')).toBeTruthy()
    expect(within(group).getByText('Kit firmas dos Orixás em cristal lapidado')).toBeTruthy()
    expect(within(group).getByRole('link', { name: 'Conhecer o kit →' })).toBeTruthy()
    expect(group.querySelector('[data-slot="example-seal"]')).not.toBeNull()
  })

  test('destaque sem texto: nem chamada nem link', () => {
    const menu = firmasMenu()
    menu.feature = { kicker: 'Destaque', link: { type: 'custom', url: '/x', label: 'Ver →' } }
    renderNav({ megaMenus: [menu] })
    fireEvent.click(trigger('Firmas'))
    expect(within(panel('Firmas')).queryByRole('link', { name: 'Ver →' })).toBeNull()
    expect(within(panel('Firmas')).queryByText('Destaque')).toBeNull()
  })

  test('sem submenu visível (produção + exemplo): link simples, sem selo', () => {
    renderNav({}, true)
    expect(within(categoryNav()).queryByRole('button')).toBeNull()
    expect(within(categoryNav()).getByRole('link', { name: 'Firmas' }).getAttribute('href')).toBe(
      '/categoria/firmas',
    )
    expect(categoryNav().querySelector('[data-slot="example-seal"]')).toBeNull()
  })

  test('submenu sem nenhuma coluna com link: link simples', () => {
    renderNav({ megaMenus: [{ category: 7, columns: [{ title: 'Vazia', links: [] }] }] })
    expect(within(categoryNav()).getByRole('link', { name: 'Firmas' })).toBeTruthy()
  })

  test('link sem destino (página despublicada) não vira item vazio; coluna só com eles some', () => {
    const unpublished = (label: string) => ({
      link: {
        type: 'reference' as const,
        reference: { relationTo: 'pages' as const, value: 4 },
        label,
      },
    })
    const menu = firmasMenu()
    menu.columns = [
      {
        title: 'Por linha',
        links: [...column('Por linha', ['Oxalá']).links!, unpublished('Rascunho')],
      },
      { title: 'Rascunhos', links: [unpublished('Rascunho 2')] },
    ]
    renderNav({ megaMenus: [menu] })
    fireEvent.click(trigger('Firmas'))
    const list = within(panel('Firmas')).getByRole('list', { name: 'Por linha' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(1)
    expect(within(panel('Firmas')).queryByRole('list', { name: 'Rascunhos' })).toBeNull()
    expect(within(panel('Firmas')).queryByText('Rascunhos')).toBeNull()
  })

  test('submenu só com links sem destino: link simples', () => {
    const menu = firmasMenu()
    menu.columns = [
      {
        title: 'Rascunhos',
        links: [{ link: { type: 'custom', url: '', label: 'Sem endereço' } }],
      },
    ]
    renderNav({ megaMenus: [menu] })
    expect(within(categoryNav()).getByRole('link', { name: 'Firmas' })).toBeTruthy()
  })

  test('submenu cuja categoria foi apagada (categoria null): ignorado, sem erro', () => {
    const orphan: MegaMenus[number] = {
      category: null,
      columns: [column('Órfã', ['Sem categoria'])],
      isExample: false,
    }
    renderNav({ megaMenus: [orphan, firmasMenu()] })
    expect(trigger('Firmas')).toBeTruthy()
    expect(within(categoryNav()).getByRole('link', { name: 'Pingentes' })).toBeTruthy()
    expect(screen.queryByText('Órfã')).toBeNull()
  })

  test('vários submenus da mesma categoria: vale o primeiro visível', () => {
    const real = firmasMenu(false)
    real.columns = [column('Linha real', ['Firmas reais'])]
    renderNav({ megaMenus: [firmasMenu(true), real] }, true)
    fireEvent.click(trigger('Firmas'))
    expect(within(panel('Firmas')).getByRole('list', { name: 'Linha real' })).toBeTruthy()
    expect(panel('Firmas').querySelector('[data-slot="example-seal"]')).toBeNull()
  })

  test('Esc fecha e devolve o foco ao botão', () => {
    renderNav()
    const button = trigger('Firmas')
    fireEvent.click(button)
    within(panel('Firmas')).getByRole('link', { name: 'Cristal' }).focus()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(panel('Firmas').hidden).toBe(true)
    expect(document.activeElement).toBe(button)
  })

  test('um submenu por vez', () => {
    renderNav()
    fireEvent.click(trigger('Firmas'))
    fireEvent.click(trigger('Pingentes'))
    expect(trigger('Firmas').getAttribute('aria-expanded')).toBe('false')
    expect(trigger('Pingentes').getAttribute('aria-expanded')).toBe('true')
    expect(panel('Firmas').hidden).toBe(true)
  })

  test('mouse por cima abre; ao sair, fecha só depois de 180 ms (para atravessar o vão)', () => {
    vi.useFakeTimers()
    try {
      renderNav()
      const item = trigger('Firmas').closest('li')!
      fireEvent.pointerEnter(item, { pointerType: 'mouse' })
      expect(trigger('Firmas').getAttribute('aria-expanded')).toBe('true')
      expect(panel('Firmas').hidden).toBe(false)

      fireEvent.pointerLeave(item, { pointerType: 'mouse' })
      act(() => vi.advanceTimersByTime(179))
      expect(trigger('Firmas').getAttribute('aria-expanded')).toBe('true')
      act(() => vi.advanceTimersByTime(1))
      expect(trigger('Firmas').getAttribute('aria-expanded')).toBe('false')
      expect(panel('Firmas').hidden).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  test('voltar com o mouse antes dos 180 ms cancela o fechamento', () => {
    vi.useFakeTimers()
    try {
      renderNav()
      const item = trigger('Firmas').closest('li')!
      fireEvent.pointerEnter(item, { pointerType: 'mouse' })
      fireEvent.pointerLeave(item, { pointerType: 'mouse' })
      act(() => vi.advanceTimersByTime(100))
      fireEvent.pointerEnter(item, { pointerType: 'mouse' })
      act(() => vi.advanceTimersByTime(500))
      expect(trigger('Firmas').getAttribute('aria-expanded')).toBe('true')
    } finally {
      vi.useRealTimers()
    }
  })

  test('toque por cima não abre (só o mouse abre sem clique)', () => {
    renderNav()
    const item = trigger('Firmas').closest('li')!
    fireEvent.pointerEnter(item, { pointerType: 'touch' })
    expect(trigger('Firmas').getAttribute('aria-expanded')).toBe('false')
    fireEvent.pointerEnter(item, { pointerType: 'pen' })
    expect(trigger('Firmas').getAttribute('aria-expanded')).toBe('false')
  })

  test('aberto pelo mouse, o clique fixa o painel (sair não fecha); o segundo clique fecha', () => {
    vi.useFakeTimers()
    try {
      renderNav()
      const item = trigger('Firmas').closest('li')!
      fireEvent.pointerEnter(item, { pointerType: 'mouse' })
      fireEvent.click(trigger('Firmas'))
      expect(trigger('Firmas').getAttribute('aria-expanded')).toBe('true')

      fireEvent.pointerLeave(item, { pointerType: 'mouse' })
      act(() => vi.advanceTimersByTime(1000))
      expect(trigger('Firmas').getAttribute('aria-expanded')).toBe('true')

      fireEvent.click(trigger('Firmas'))
      expect(trigger('Firmas').getAttribute('aria-expanded')).toBe('false')
      expect(panel('Firmas').hidden).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  test('aberto pelo clique: o mouse entrar e sair não fecha', () => {
    vi.useFakeTimers()
    try {
      renderNav()
      const item = trigger('Firmas').closest('li')!
      fireEvent.click(trigger('Firmas'))
      fireEvent.pointerEnter(item, { pointerType: 'mouse' })
      fireEvent.pointerLeave(item, { pointerType: 'mouse' })
      act(() => vi.advanceTimersByTime(1000))
      expect(trigger('Firmas').getAttribute('aria-expanded')).toBe('true')
    } finally {
      vi.useRealTimers()
    }
  })

  test('o foco sai do item: o painel fecha', () => {
    renderNav()
    fireEvent.click(trigger('Firmas'))
    fireEvent.blur(trigger('Firmas'), { relatedTarget: trigger('Pingentes') })
    expect(trigger('Firmas').getAttribute('aria-expanded')).toBe('false')
  })

  test('clique fora fecha', () => {
    renderNav()
    fireEvent.click(trigger('Firmas'))
    fireEvent.pointerDown(document.body)
    expect(trigger('Firmas').getAttribute('aria-expanded')).toBe('false')
  })

  test('nenhum título (h1–h6) dentro do submenu: o nome da coluna rotula a lista', () => {
    renderNav()
    for (const name of ['Firmas', 'Pingentes', 'Institucional']) {
      expect(panel(name).querySelectorAll('h1, h2, h3, h4, h5, h6')).toHaveLength(0)
    }
    fireEvent.click(trigger('Firmas'))
    const label = within(panel('Firmas')).getByText('Por linha')
    expect(label.tagName).toBe('P')
    expect(
      within(panel('Firmas'))
        .getByRole('list', { name: 'Por linha' })
        .getAttribute('aria-labelledby'),
    ).toBe(label.id)
  })

  test('Institucional: com o nome do painel; abre como os outros', () => {
    renderNav({ institutional: { ...INSTITUTIONAL, label: 'A loja' } })
    fireEvent.click(trigger('A loja'))
    expect(within(panel('A loja')).getByRole('link', { name: 'Nossos contatos' })).toBeTruthy()
  })

  test('Institucional some sem coluna visível', () => {
    const { unmount } = renderNav({ institutional: { ...INSTITUTIONAL, columns: [] } })
    expect(within(categoryNav()).queryByRole('button', { name: 'Institucional' })).toBeNull()
    expect(within(categoryNav()).queryByText('Institucional')).toBeNull()
    unmount()

    const { unmount: unmountEmpty } = renderNav({
      institutional: { ...INSTITUTIONAL, columns: [{ title: 'A loja', links: [] }] },
    })
    expect(within(categoryNav()).queryByText('Institucional')).toBeNull()
    unmountEmpty()

    renderNav({}, true)
    expect(within(categoryNav()).queryByText('Institucional')).toBeNull()
  })

  test('o cabeçalho monta o menu de categorias a partir de lg, preso com a linha principal', () => {
    render(
      <HeaderClient
        header={{ id: 1, megaMenus: [firmasMenu()], institutional: INSTITUTIONAL }}
        categories={CATEGORIES}
        isProduction={false}
      />,
    )
    const element = categoryNav()
    expect(element.className).toMatch(/(?:^|\s)hidden(?:\s|$)/)
    expect(element.className).toContain('lg:block')
    expect(element.className).toContain('h-altura-menu-categorias')
    // Dentro da linha presa (<header sticky>): os dois ficam presos juntos.
    expect(element.closest('header')?.className).toContain('sticky')
    expect(trigger('Firmas')).toBeTruthy()
  })

  test('a divisória da linha principal fica dentro da altura do token (o scroll-padding soma só tokens)', () => {
    render(
      <HeaderClient
        header={{ id: 1, megaMenus: [firmasMenu()], institutional: INSTITUTIONAL }}
        categories={CATEGORIES}
        isProduction={false}
      />,
    )
    // Altura presa real = altura-cabecalho(-movel) + altura-menu-categorias, como
    // o `scroll-padding-top` de tokens.css: a borda de 1 px mora dentro da caixa com a altura.
    const row = document.querySelector('.h-altura-cabecalho-movel')!
    expect(row.className).toContain('lg:h-altura-cabecalho')
    expect(row.className).toMatch(/(?:^|\s)border-b(?:\s|$)/)
    expect(row.closest('header')?.className).toContain('sticky')
    expect(categoryNav().className).toMatch(/(?:^|\s)border-b(?:\s|$)/)
    expect(categoryNav().className).toContain('h-altura-menu-categorias')
  })
})

describe('gaveta do celular', () => {
  type MenuProps = React.ComponentProps<typeof MobileMenu>
  function renderDrawer(props: Partial<MenuProps> = {}) {
    // Elemento novo a cada render: o mesmo objeto faria o React pular o re-render.
    const element = () => (
      <MobileMenu
        categories={CATEGORIES}
        megaMenus={[firmasMenu()]}
        institutional={INSTITUTIONAL}
        isProduction={false}
        whatsapp={null}
        showFavorites={false}
        {...props}
      />
    )
    const { rerender } = render(element())
    const opener = screen.getByRole('button', { name: 'Abrir menu' })
    fireEvent.click(opener)
    return {
      opener,
      drawer: screen.getByRole('dialog', { name: 'Menu de navegação' }),
      rerender: () => rerender(element()),
    }
  }
  const drawerClosed = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

  test('lista as categorias e fecha com "Fechar menu", devolvendo o foco', async () => {
    const { opener, drawer } = renderDrawer({ megaMenus: [] })
    const links = within(drawer).getAllByRole('link', { name: /^(Firmas|Pingentes|Velas)$/ })
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['Firmas', '/categoria/firmas'],
      ['Pingentes', '/categoria/pingentes'],
      ['Velas', '/categoria/velas'],
    ])
    fireEvent.click(within(drawer).getByRole('button', { name: 'Fechar menu' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(document.activeElement).toBe(opener)
  })

  test('categoria aberta: o link dela na gaveta leva aria-current="page"', () => {
    nav.pathname = '/categoria/velas'
    const { drawer } = renderDrawer({ megaMenus: [] })
    const categories = within(drawer).getByRole('navigation', { name: 'Categorias' })
    expect(within(drawer).getByRole('link', { name: 'Velas' }).getAttribute('aria-current')).toBe(
      'page',
    )
    expect(categories.querySelectorAll('[aria-current]')).toHaveLength(1)
  })

  test('categoria aberta com submenu: o botão da gaveta leva aria-current e segue abrindo', () => {
    nav.pathname = '/categoria/firmas'
    const { drawer } = renderDrawer()
    const toggle = within(drawer).getByRole('button', { name: 'Firmas' })
    expect(toggle.getAttribute('aria-current')).toBe('page')
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
  })

  test('fora de uma categoria: nada marcado na gaveta', () => {
    const { drawer } = renderDrawer()
    expect(drawer.querySelectorAll('[aria-current]')).toHaveLength(0)
  })

  test('escolher um link da gaveta fecha', async () => {
    const { drawer } = renderDrawer({ megaMenus: [] })
    fireEvent.click(within(drawer).getByRole('link', { name: 'Velas' }))
    await drawerClosed()
  })

  test('a rota mudando (voltar/avançar do navegador) fecha', async () => {
    const { drawer, rerender } = renderDrawer()
    nav.pathname = '/shop'
    rerender()
    await drawerClosed()
    expect(drawer.isConnected).toBe(false)
  })

  test('a tela crescendo até lg fecha; encolhendo, não', async () => {
    renderDrawer()
    const listeners = [...(media.get(DESKTOP) ?? [])]
    expect(listeners.length).toBeGreaterThan(0)
    act(() => listeners.forEach((listener) => listener({ matches: false })))
    expect(screen.getByRole('dialog', { name: 'Menu de navegação' })).toBeTruthy()
    act(() => listeners.forEach((listener) => listener({ matches: true })))
    await drawerClosed()
  })

  test('a navegação da gaveta tem nome acessível', () => {
    const { drawer } = renderDrawer()
    expect(within(drawer).getByRole('navigation', { name: 'Categorias' })).toBeTruthy()
  })

  test('sem categorias: nem o rótulo "Categorias" nem lista vazia; a Ajuda continua', () => {
    const { drawer } = renderDrawer({
      categories: [],
      megaMenus: [],
      whatsapp: { href: 'https://wa.me/5521987654321', isExample: false },
    })
    expect(within(drawer).queryByText('Categorias')).toBeNull()
    expect(within(drawer).queryByRole('list', { name: 'Categorias' })).toBeNull()
    expect(within(drawer).getByRole('list', { name: 'Ajuda' })).toBeTruthy()
    expect(
      within(drawer).getByRole('link', { name: 'WhatsApp — atendimento (abre em nova aba)' }),
    ).toBeTruthy()
  })

  test('sem categorias nem Ajuda: nenhuma navegação vazia', () => {
    const { drawer } = renderDrawer({ categories: [], megaMenus: [], institutional: undefined })
    expect(within(drawer).queryByRole('navigation')).toBeNull()
    expect(within(drawer).queryByRole('list')).toBeNull()
  })

  test('categoria com submenu: botão que abre as subcategorias, com o nome da coluna', () => {
    const { drawer } = renderDrawer()
    const toggle = within(drawer).getByRole('button', { name: 'Firmas' })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(within(drawer).queryByRole('link', { name: 'Firmas de Oxalá' })).toBeNull()
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    const list = within(drawer).getByRole('list', { name: 'Por linha' })
    expect(within(list).getByRole('link', { name: 'Firmas de Oxalá' })).toBeTruthy()
    const sub = document.getElementById(toggle.getAttribute('aria-controls')!)!
    expect(sub.contains(list)).toBe(true)
    expect(sub.querySelectorAll('h1, h2, h3, h4, h5, h6')).toHaveLength(0)
  })

  test('em produção o submenu de exemplo some: a categoria é link', () => {
    const { drawer } = renderDrawer({ isProduction: true })
    expect(within(drawer).getByRole('link', { name: 'Firmas' }).getAttribute('href')).toBe(
      '/categoria/firmas',
    )
    expect(within(drawer).queryByRole('button', { name: 'Institucional' })).toBeNull()
  })

  test('Institucional na seção Ajuda, com as colunas dele', () => {
    const { drawer } = renderDrawer()
    fireEvent.click(within(drawer).getByRole('button', { name: 'Institucional' }))
    expect(within(drawer).getByRole('link', { name: 'Nossos contatos' })).toBeTruthy()
  })

  test('deslogado: "Entrar ou cadastrar" leva a /login; logado: "Olá" leva a /account', () => {
    const { drawer } = renderDrawer()
    expect(
      within(drawer)
        .getByRole('link', { name: /Entrar ou cadastrar/ })
        .getAttribute('href'),
    ).toBe('/login')
    cleanup()
    auth.user = { id: 1, name: 'Maria Silva' }
    const { drawer: logged } = renderDrawer()
    expect(
      within(logged)
        .getByRole('link', { name: /Olá, Maria/ })
        .getAttribute('href'),
    ).toBe('/account')
  })

  // Passo 4.7: a conta abre numa carga nova, com a CSP rígida dela (src/lib/csp.ts).
  test('"Entrar" e "Olá" da gaveta são links comuns, não do roteador: a conta abre numa carga nova', () => {
    const { drawer } = renderDrawer()
    const viaRouter = (scope: HTMLElement, name: RegExp) =>
      within(scope).getByRole('link', { name }).hasAttribute('data-next-link')
    expect(viaRouter(drawer, /Entrar ou cadastrar/)).toBe(false)
    expect(viaRouter(drawer, /Nossos contatos|Velas/)).toBe(true)
    cleanup()
    auth.user = { id: 1, name: 'Maria Silva' }
    const { drawer: logged } = renderDrawer()
    expect(viaRouter(logged, /Olá, Maria/)).toBe(false)
  })

  // D-0052 (D4) no celular: o "Sair" do menu da conta só aparece a partir de `md`; na gaveta,
  // o mesmo botão pede a saída e abre /logout numa carga nova.
  test('logada: "Sair" pede a saída e abre /logout, fechando a gaveta; deslogada: sem "Sair"', async () => {
    const { drawer } = renderDrawer()
    expect(within(drawer).queryByRole('button', { name: ACCOUNT_NAV_COPY.signOut })).toBeNull()
    cleanup()
    auth.user = { id: 1, name: 'Maria Silva' }
    const assign = vi.fn<(href: string) => void>()
    vi.stubGlobal('location', { ...window.location, assign })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}')),
    )
    forgetSignOut()
    const { drawer: logged } = renderDrawer()
    const signOut = within(logged).getByRole('button', { name: ACCOUNT_NAV_COPY.signOut })
    expect(signOut.className).toContain('min-h-11')
    fireEvent.click(signOut)
    expect(assign).toHaveBeenCalledExactlyOnceWith('/logout')
    expect(signOutRequest()).toBe('conta')
    await drawerClosed()
    forgetSignOut()
    vi.unstubAllGlobals()
  })

  test('Favoritos e WhatsApp de exemplo com o selo EXEMPLO fora do link', () => {
    const { drawer } = renderDrawer({
      showFavorites: true,
      whatsapp: { href: 'https://wa.me/5521912345678', isExample: true },
    })
    // Exemplo sem destino: botão que avisa (nunca link para "#").
    const favorites = within(drawer).getByRole('button', { name: 'Favoritos' })
    expect(drawer.querySelector('a[href="#"]')).toBeNull()
    expect(favorites.className).toContain('min-h-11')
    const success = vi.spyOn(toast, 'success').mockImplementation(() => 1)
    fireEvent.click(favorites)
    expect(success).toHaveBeenCalledExactlyOnceWith('Este é um item de exemplo.')
    success.mockRestore()
    const whatsapp = within(drawer).getByRole('link', {
      name: 'WhatsApp — atendimento (abre em nova aba)',
    })
    expect(whatsapp.getAttribute('href')).toBe('https://wa.me/5521912345678')
    for (const link of [favorites, whatsapp]) {
      expect(link.querySelector('[data-slot="example-seal"]')).toBeNull()
      expect(link.parentElement!.querySelector('[data-slot="example-seal"]')).not.toBeNull()
    }
  })

  test('WhatsApp real sem selo; sem número, sem item', () => {
    const { drawer } = renderDrawer({
      whatsapp: { href: 'https://wa.me/5521987654321', isExample: false },
    })
    const whatsapp = within(drawer).getByRole('link', {
      name: 'WhatsApp — atendimento (abre em nova aba)',
    })
    expect(whatsapp.parentElement!.querySelector('[data-slot="example-seal"]')).toBeNull()
    cleanup()
    const { drawer: none } = renderDrawer()
    expect(within(none).queryByRole('link', { name: /WhatsApp/ })).toBeNull()
  })

  test('produção: sem Favoritos, sem redes de exemplo e sem selo', () => {
    const { drawer } = renderDrawer({ isProduction: true })
    expect(within(drawer).queryByText('Favoritos')).toBeNull()
    expect(within(drawer).queryByText('Instagram')).toBeNull()
    expect(drawer.querySelector('[data-slot="example-seal"]')).toBeNull()
  })

  test('alvos de 44 px: fechar, itens e subitens', () => {
    const { drawer } = renderDrawer()
    fireEvent.click(within(drawer).getByRole('button', { name: 'Firmas' }))
    expect(within(drawer).getByRole('button', { name: 'Fechar menu' }).className).toContain(
      'size-11',
    )
    for (const name of ['Firmas', 'Pingentes', 'Firmas de Oxalá']) {
      const element = within(drawer).getByRole(name === 'Firmas' ? 'button' : 'link', { name })
      expect(element.className).toContain('min-h-11')
    }
  })
})
