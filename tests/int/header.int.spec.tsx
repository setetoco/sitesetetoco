import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

import { LOGO_GEOMETRY } from '@/components/brand/logoGeometry.generated'
import { HeaderClient } from '@/components/Header/index.client'
import { toast } from '@/components/ui/sonner'
import { formatBRL } from '@/lib/locale'
import type { SearchSuggestions } from '@/lib/search/suggestions'
import { MAX_QUERY_CHARS } from '@/lib/search/terms'
import type { Header } from '@/payload-types'

/**
 * Etapa 6, tarefa 6: linha principal do cabeçalho (logo, busca, conta,
 * WhatsApp, Favoritos, carrinho), paleta de busca e mini-carrinho.
 */

const nav = vi.hoisted(() => ({ push: vi.fn(), params: new URLSearchParams() }))
/**
 * O `Link` do Next marcado (`data-next-link`): o passo 4.7 confere que as entradas no checkout e
 * na conta são links comuns (carga nova, com a CSP rígida), não do roteador.
 */
vi.mock('next/link', async (importOriginal) => {
  const { default: Link } = await importOriginal<typeof import('next/link')>()
  return {
    default: (props: Parameters<typeof Link>[0]) => <Link {...props} data-next-link="" />,
  }
})
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: nav.push }),
  usePathname: () => '/',
  // Mesma instância a cada render (o menu do celular compara a anterior).
  useSearchParams: () => nav.params,
}))

type CartMedia = { cloudinaryPublicId: string; alt: string }
/** À venda (publicado, com preço ligado e estoque), como o carrinho popula. */
type ForSale = {
  _status: 'published'
  deletedAt: null
  priceInBRLEnabled: true
  priceInBRL: number
  inventory: number
}
type CartProduct = ForSale & {
  id: number
  title: string
  slug: string
  gallery: { image: CartMedia; variantOption?: number | { id: number } }[]
}
type CartVariant = ForSale & { id: number; options: (number | { id: number })[] }
const forSale = (priceInBRL: number): ForSale => ({
  _status: 'published',
  deletedAt: null,
  priceInBRLEnabled: true,
  priceInBRL,
  inventory: 10,
})
type CartLine = {
  id: string
  quantity: number
  product: CartProduct
  variant?: CartVariant
}
const shop = vi.hoisted(() => ({
  cart: undefined as undefined | { items: CartLine[]; subtotal: number },
  /** `true` enquanto o plugin faz uma operação (adicionar, remover…); carregar o carrinho salvo não conta. */
  isLoading: false,
}))
vi.mock('@payloadcms/plugin-ecommerce/client/react', () => ({
  useCart: () => ({ cart: shop.cart, isLoading: shop.isLoading }),
}))

const auth = vi.hoisted(() => ({ user: null as null | { id: number; name?: string } }))
vi.mock('@/providers/Auth', () => ({ useAuth: () => ({ user: auth.user }) }))

// `whatsappUrl()` real: hoje `brand.whatsapp` é null; o teste liga um número.
const brandMock = vi.hoisted(() => ({ url: null as string | null }))
vi.mock('@/lib/brand', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/brand')>()),
  whatsappUrl: () => brandMock.url,
}))

const line = (id: string, title: string, quantity: number, priceInBRL: number): CartLine => ({
  id,
  quantity,
  product: { id: Number(id.length), title, slug: id, ...forSale(priceInBRL), gallery: [] },
})

function renderHeader(header: Partial<Header> = {}, isProduction = false) {
  return render(
    <HeaderClient header={{ id: 1, ...header }} categories={[]} isProduction={isProduction} />,
  )
}

const cartButton = () => screen.getByRole('button', { name: /^Carrinho,/ })
const desktopSearch = () =>
  screen.getByRole('button', { name: /Busque por firmas, pingentes, pedras/ })
const mobileSearch = () => screen.getByRole('button', { name: 'Busque por firmas, pingentes…' })
const palette = () => screen.queryByRole('dialog', { name: 'Busca de produtos' })

beforeAll(() => {
  // Nome de nuvem fictício: a miniatura do mini-carrinho só precisa montar a URL.
  process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME = 'nuvem-teste'
})

beforeEach(() => {
  window.matchMedia = vi.fn((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia
  nav.push.mockClear()
  shop.cart = undefined
  shop.isLoading = false
  auth.user = null
  brandMock.url = null
})

afterEach(cleanup)

describe('cabeçalho: logo e conta', () => {
  test('logo com o nome da loja leva à página inicial', () => {
    renderHeader()
    expect(screen.getByRole('link', { name: 'Loja 7 Toco' }).getAttribute('href')).toBe('/')
  })

  test('deslogado: "Entrar ou cadastrar" leva a /login, com o nome lido também no celular', () => {
    renderHeader()
    const link = screen.getByRole('link', { name: 'Entrar ou cadastrar' })
    expect(link.getAttribute('href')).toBe('/login')
    // No celular o rótulo some da tela, mas não do leitor (sr-only, nunca display: none).
    const label = within(link).getByText('Entrar', { exact: false })
    expect(label.className).toContain('sr-only')
    expect(label.className).not.toMatch(/(?:^|\s)hidden(?:\s|$)/)
  })

  test('no celular o logo sai sem o slogan (fora do fluxo, não só invisível); a partir de lg, completo', () => {
    renderHeader()
    const link = screen.getByRole('link', { name: 'Loja 7 Toco' })
    const [compact, full] = [...link.querySelectorAll('svg')]
    expect(compact!.getAttribute('class')).toContain('lg:hidden')
    expect(compact!.getAttribute('viewBox')).toBe(LOGO_GEOMETRY.compact.viewBox)
    // símbolo, destaque e nome: nenhum caminho de slogan
    expect(compact!.querySelectorAll('path')).toHaveLength(3)
    expect(full!.getAttribute('class')).toMatch(/(?:^|\s)hidden(?:\s|$)/)
    expect(full!.getAttribute('class')).toContain('lg:block')
    expect(full!.querySelectorAll('path')).toHaveLength(4)
  })

  test('logado: "Olá" com o primeiro nome leva a /account', () => {
    auth.user = { id: 1, name: 'Maria Silva' }
    renderHeader()
    expect(screen.getByRole('link', { name: 'Olá, Maria' }).getAttribute('href')).toBe('/account')
    expect(screen.queryByRole('link', { name: 'Entrar ou cadastrar' })).toBeNull()
  })

  // Passo 4.7: a conta abre numa carga nova, com a CSP rígida dela (src/lib/csp.ts).
  test('"Entrar" e "Olá" são links comuns, não do roteador: a conta abre numa carga nova', () => {
    const viaRouter = (name: string) =>
      screen.getByRole('link', { name }).hasAttribute('data-next-link')
    renderHeader()
    expect(viaRouter('Entrar ou cadastrar')).toBe(false)
    // o resto do cabeçalho segue com o roteador
    expect(viaRouter('Loja 7 Toco')).toBe(true)
    cleanup()
    auth.user = { id: 1, name: 'Maria Silva' }
    renderHeader()
    expect(viaRouter('Olá, Maria')).toBe(false)
  })
})

describe('cabeçalho: WhatsApp e Favoritos', () => {
  const whatsapp = () =>
    screen.queryByRole('link', { name: 'Atendimento pelo WhatsApp (abre em nova aba)' })

  test('sem número real nem de exemplo: sem WhatsApp', () => {
    renderHeader()
    expect(whatsapp()).toBeNull()
  })

  test('número real (whatsappUrl) aparece em qualquer ambiente', () => {
    brandMock.url = 'https://wa.me/5521987654321'
    renderHeader({}, true)
    expect(whatsapp()?.getAttribute('href')).toBe('https://wa.me/5521987654321')
  })

  test('número de exemplo só no desenvolvimento', () => {
    const header = { extras: { exampleWhatsapp: '(21) 98765-4321', isExample: true } }
    renderHeader(header)
    expect(whatsapp()?.getAttribute('href')).toBe('https://wa.me/5521987654321')
    cleanup()
    renderHeader(header, true)
    expect(whatsapp()).toBeNull()
  })

  test('número de exemplo nunca vai para produção, nem com "exemplo" desmarcado', () => {
    renderHeader({ extras: { exampleWhatsapp: '(21) 98765-4321', isExample: false } }, true)
    expect(whatsapp()).toBeNull()
  })

  // Exemplo sem destino: botão que avisa (nunca link para "#", docs/04-frontend/componentes.md Componentes 15).
  const favorites = () => screen.queryByRole('button', { name: 'Favoritos' })
  const sealInHeader = () => within(screen.getByRole('banner')).queryByText('EXEMPLO')

  test('WhatsApp de exemplo e Favoritos levam o selo EXEMPLO fora dos botões (alvo de 44 px intacto)', () => {
    renderHeader({
      extras: { exampleWhatsapp: '(21) 98765-4321', showFavorites: true, isExample: true },
    })
    expect(sealInHeader()).not.toBeNull()
    expect(whatsapp()!.textContent).not.toContain('EXEMPLO')
    expect(favorites()!.textContent).not.toContain('EXEMPLO')
    cleanup()
    renderHeader({ extras: { showFavorites: true } })
    expect(sealInHeader()).not.toBeNull()
  })

  test('número real sem Favoritos: sem selo no cabeçalho', () => {
    brandMock.url = 'https://wa.me/5521987654321'
    renderHeader({ extras: { exampleWhatsapp: '(21) 98765-4321', showFavorites: true } }, true)
    expect(whatsapp()).not.toBeNull()
    expect(sealInHeader()).toBeNull()
    cleanup()
    renderHeader()
    expect(sealInHeader()).toBeNull()
  })

  test('Favoritos de exemplo não navega: avisa que é exemplo, alvo de 44 px', () => {
    const success = vi.spyOn(toast, 'success').mockImplementation(() => 1)
    renderHeader({ extras: { showFavorites: true } })
    expect(document.querySelector('a[href="#"]')).toBeNull()
    expect(favorites()!.className).toContain('min-h-11')
    fireEvent.click(favorites()!)
    expect(success).toHaveBeenCalledExactlyOnceWith('Este é um item de exemplo.')
    success.mockRestore()
  })

  test('Favoritos só no desenvolvimento e com "Mostrar Favoritos"', () => {
    renderHeader({ extras: { showFavorites: true } })
    expect(favorites()).not.toBeNull()
    cleanup()
    renderHeader({ extras: { showFavorites: false } })
    expect(favorites()).toBeNull()
    cleanup()
    renderHeader({ extras: { showFavorites: true } }, true)
    expect(favorites()).toBeNull()
  })
})

describe('busca (paleta)', () => {
  // Atalho Ctrl+K / ⌘+K (WCAG 2.1.4: tecla única "/" saiu em 09/11/2026).
  test('Ctrl+K abre a paleta com o foco no campo e segura o Ctrl+K do navegador', () => {
    renderHeader()
    expect(palette()).toBeNull()
    let prevented = false
    act(() => {
      prevented = !fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true })
    })
    expect(prevented).toBe(true)
    expect(palette()).not.toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'Buscar produtos' }))
  })

  test('⌘+K abre a paleta (Mac)', () => {
    renderHeader()
    act(() => {
      fireEvent.keyDown(document.body, { key: 'K', metaKey: true })
    })
    expect(palette()).not.toBeNull()
  })

  test('"/" sozinho não abre mais a paleta (e não é cancelado)', () => {
    renderHeader()
    const notPrevented = fireEvent.keyDown(document.body, { key: '/' })
    expect(notPrevented).toBe(true)
    expect(palette()).toBeNull()
  })

  test('Alt+Ctrl+K e Shift+Ctrl+K não abrem a paleta', () => {
    renderHeader()
    fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true, altKey: true })
    expect(palette()).toBeNull()
    fireEvent.keyDown(document.body, { key: 'K', ctrlKey: true, shiftKey: true })
    expect(palette()).toBeNull()
  })

  test('keydown sem `key` (autopreenchimento do Chrome) não quebra nem abre a paleta', () => {
    renderHeader()
    // O jsdom troca `key: undefined` por '': força a ausência, como o Chrome manda.
    const dispatchKeyless = (init: KeyboardEventInit) => {
      const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
      Object.defineProperty(event, 'key', { value: undefined })
      document.body.dispatchEvent(event)
    }
    // Erro dentro de um ouvinte não sobe pelo dispatchEvent: o jsdom o manda ao `error` da janela.
    const onError = vi.fn((event: ErrorEvent) => event.preventDefault())
    window.addEventListener('error', onError)
    try {
      dispatchKeyless({})
      dispatchKeyless({ ctrlKey: true })
    } finally {
      window.removeEventListener('error', onError)
    }
    expect(onError).not.toHaveBeenCalled()
    expect(palette()).toBeNull()
  })

  test('Ctrl+K com o foco num campo não abre a paleta (como o protótipo)', () => {
    renderHeader()
    const input = document.createElement('input')
    document.body.appendChild(input)
    input.focus()
    fireEvent.keyDown(input, { key: 'k', ctrlKey: true })
    expect(palette()).toBeNull()
    input.remove()
  })

  test('Ctrl+K com o foco dentro de um painel aberto não abre outra camada', () => {
    renderHeader()
    fireEvent.click(cartButton())
    const link = screen.getByRole('link', { name: 'Ver produtos' })
    link.focus()
    fireEvent.keyDown(link, { key: 'k', ctrlKey: true })
    expect(palette()).toBeNull()
  })

  test('o gatilho anuncia o atalho e mostra a tecla da plataforma', () => {
    try {
      Object.defineProperty(navigator, 'platform', { value: 'Linux x86_64', configurable: true })
      renderHeader()
      expect(desktopSearch().getAttribute('aria-keyshortcuts')).toBe('Control+K Meta+K')
      const hint = desktopSearch().querySelector('kbd')!
      expect(hint.getAttribute('aria-hidden')).toBe('true')
      expect(hint.textContent).toBe('Ctrl K')
      cleanup()
      Object.defineProperty(navigator, 'platform', { value: 'MacIntel', configurable: true })
      renderHeader()
      expect(desktopSearch().querySelector('kbd')!.textContent).toBe('⌘ K')
    } finally {
      Reflect.deleteProperty(navigator, 'platform')
    }
  })

  test('Enter busca o termo em /shop?q=…', () => {
    renderHeader()
    fireEvent.click(desktopSearch())
    const input = screen.getByRole('combobox', { name: 'Buscar produtos' })
    fireEvent.change(input, { target: { value: ' vela & cia ' } })
    fireEvent.submit(input)
    expect(nav.push).toHaveBeenCalledExactlyOnceWith('/shop?q=vela%20%26%20cia')
    expect(palette()).toBeNull()
  })

  test('termo vazio não navega', () => {
    renderHeader()
    fireEvent.click(desktopSearch())
    fireEvent.submit(screen.getByRole('combobox', { name: 'Buscar produtos' }))
    expect(nav.push).not.toHaveBeenCalled()
  })

  test('Esc fecha e devolve o foco a quem abriu', async () => {
    renderHeader()
    const trigger = desktopSearch()
    trigger.focus()
    fireEvent.click(trigger)
    expect(palette()).not.toBeNull()
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(palette()).toBeNull()
    // O Radix devolve o foco no tick seguinte ao fechar.
    await waitFor(() => expect(document.activeElement).toBe(trigger))
  })

  test('o campo do celular abre; "Fechar busca" fecha e devolve o foco', async () => {
    renderHeader()
    const trigger = mobileSearch()
    trigger.focus()
    fireEvent.click(trigger)
    fireEvent.click(screen.getByRole('button', { name: 'Fechar busca' }))
    expect(palette()).toBeNull()
    // O Radix devolve o foco no tick seguinte ao fechar.
    await waitFor(() => expect(document.activeElement).toBe(trigger))
  })

  test('a busca do celular é só um botão: o único marco "search" é o formulário da paleta', () => {
    renderHeader()
    expect(screen.queryByRole('search')).toBeNull()
    fireEvent.click(mobileSearch())
    expect(screen.getAllByRole('search')).toHaveLength(1)
  })

  test('sugestões: um toque busca o termo', () => {
    renderHeader({
      searchSuggestions: { terms: [{ term: 'ametista' }, { term: 'Firmas' }] },
    })
    fireEvent.click(desktopSearch())
    // um grupo só, "Sugestões": o painel não sabe o que foi buscado (nada de "recentes" inventado)
    const list = screen.getByRole('list', { name: 'Sugestões' })
    expect(
      within(list)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['ametista', 'Firmas'])
    expect(screen.queryByText('Buscas recentes')).toBeNull()
    expect(screen.queryByText('Mais buscados')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Firmas' }))
    expect(nav.push).toHaveBeenCalledExactlyOnceWith('/shop?q=Firmas')
  })

  test('sugestões de exemplo: no desenvolvimento com selo; em produção não aparecem', () => {
    const header = {
      searchSuggestions: { terms: [{ term: 'ametista' }], isExample: true },
    }
    renderHeader(header)
    fireEvent.click(desktopSearch())
    expect(screen.getByRole('button', { name: 'ametista' })).not.toBeNull()
    expect(within(palette()!).getByText('EXEMPLO')).not.toBeNull()
    cleanup()
    renderHeader(header, true)
    fireEvent.click(desktopSearch())
    expect(screen.queryByRole('button', { name: 'ametista' })).toBeNull()
    expect(screen.queryByText('Sugestões')).toBeNull()
  })
})

describe('busca (paleta): resultados ao vivo', () => {
  /** Pedido simulado: só termina quando o teste responde; cancelado, rejeita como o `fetch`. */
  type Call = {
    url: string
    signal?: AbortSignal
    respond: (body: unknown, ok?: boolean) => void
    /** Sem rede: o `fetch` rejeita com `TypeError` (não é `AbortError`). */
    fail: () => void
  }
  let calls: Call[] = []
  const fetchMock = vi.fn(
    (url: string, init?: RequestInit) =>
      new Promise<Response>((resolve, reject) => {
        init?.signal?.addEventListener('abort', () =>
          reject(new DOMException('cancelado', 'AbortError')),
        )
        calls.push({
          url,
          signal: init?.signal ?? undefined,
          respond: (body, ok = true) =>
            resolve({ ok, status: ok ? 200 : 500, json: async () => body } as Response),
          fail: () => reject(new TypeError('sem rede')),
        })
      }),
  )

  const three: SearchSuggestions = {
    total: 3,
    items: [
      { slug: 'vela-de-ogum', title: 'Vela de Ogum', cents: 1590, priceFrom: false },
      { slug: 'guia-de-ogum', title: 'Guia de Ogum', cents: 4500, priceFrom: true },
      { slug: 'espada-de-ogum', title: 'Espada de Ogum', cents: 8990, priceFrom: false },
    ],
  }

  const field = () => screen.getByRole('combobox', { name: 'Buscar produtos' })
  const results = () => screen.queryByRole('listbox', { name: 'Produtos' })
  const status = () => within(palette()!).getByRole('status')
  /** A mensagem visível do protótipo ("Nada encontrado para '…'."), fora da região `status`. */
  const notFound = (term: string) =>
    within(palette()!)
      .queryAllByText(`Nada encontrado para '${term}'.`, { exact: false })
      .filter((el) => el.getAttribute('role') !== 'status')
  /** Deixa as promessas (resposta e `json()`) terminarem dentro do `act`. */
  const settle = () =>
    act(async () => {
      for (let i = 0; i < 5; i++) await Promise.resolve()
    })
  const wait = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms)
    })
  async function type(value: string) {
    fireEvent.change(field(), { target: { value } })
    await settle()
  }
  async function answer(index: number, body: unknown, ok = true) {
    calls[index]!.respond(body, ok)
    await settle()
  }
  /** Abre a paleta, digita e recebe a resposta. */
  async function searchFor(value: string, body: SearchSuggestions = three) {
    renderHeader()
    fireEvent.click(desktopSearch())
    await type(value)
    await wait(200)
    await answer(calls.length - 1, body)
  }

  beforeEach(() => {
    calls = []
    fetchMock.mockClear()
    vi.stubGlobal('fetch', fetchMock)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  test('a partir de 2 letras, 200 ms sem digitar → 1 pedido; a lista mostra até 5 produtos', async () => {
    renderHeader()
    fireEvent.click(desktopSearch())
    await type('o')
    await wait(500)
    expect(fetchMock).not.toHaveBeenCalled()
    await type('og')
    await wait(199)
    expect(fetchMock).not.toHaveBeenCalled()
    await wait(1)
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(calls[0]!.url).toBe('/busca/sugestoes?q=og')
    expect(field().getAttribute('aria-expanded')).toBe('false')
    await answer(0, three)
    const list = results()!
    expect(field().getAttribute('aria-expanded')).toBe('true')
    expect(field().getAttribute('aria-controls')).toBe(list.id)
    const options = within(list).getAllByRole('option')
    expect(options).toHaveLength(3)
    expect(options[0]!.textContent).toContain('Vela de Ogum')
    expect(options[0]!.textContent).toContain(formatBRL(1590))
    expect(options[1]!.textContent).toContain(`a partir de ${formatBRL(4500)}`)
    // a foto é decorativa: o nome da opção é o do produto, não repetido pelo alt
    expect(
      options[0]!.querySelector('[data-slot="store-image"]')!.closest('[aria-hidden]'),
    ).not.toBeNull()
  })

  test('produto sem foto: a miniatura mostra o desenho da categoria', async () => {
    await searchFor('og', {
      total: 1,
      items: [
        {
          slug: 'vela-de-ogum',
          title: 'Vela de Ogum',
          cents: 1590,
          priceFrom: false,
          categoryIcon: 'candle',
        },
      ],
    })
    const [option] = within(results()!).getAllByRole('option')
    const thumb = option!.querySelector('[data-slot="store-image"]')
    expect(thumb?.querySelector('svg')?.classList.contains('lucide-candle')).toBe(true)
  })

  test('digitando rápido, só o último termo vai ao servidor', async () => {
    renderHeader()
    fireEvent.click(desktopSearch())
    await type('og')
    await wait(150)
    await type('ogu')
    await wait(150)
    await type('ogum & cia')
    await wait(200)
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(calls[0]!.url).toBe('/busca/sugestoes?q=ogum%20%26%20cia')
  })

  test('setas mudam a opção ativa (dão a volta); Enter abre o produto ativo', async () => {
    await searchFor('og')
    expect(field().getAttribute('aria-activedescendant')).toBeNull()
    fireEvent.keyDown(field(), { key: 'ArrowDown' })
    const options = within(results()!).getAllByRole('option')
    expect(field().getAttribute('aria-activedescendant')).toBe(options[0]!.id)
    expect(options[0]!.getAttribute('aria-selected')).toBe('true')
    expect(options[1]!.getAttribute('aria-selected')).toBe('false')
    fireEvent.keyDown(field(), { key: 'ArrowUp' })
    expect(field().getAttribute('aria-activedescendant')).toBe(options[2]!.id)
    fireEvent.keyDown(field(), { key: 'ArrowDown' })
    fireEvent.keyDown(field(), { key: 'ArrowDown' })
    expect(field().getAttribute('aria-activedescendant')).toBe(options[1]!.id)
    fireEvent.keyDown(field(), { key: 'Enter' })
    expect(nav.push).toHaveBeenCalledExactlyOnceWith('/produto/guia-de-ogum')
    expect(palette()).toBeNull()
  })

  test('seta ↑ sem opção ativa vai à última (WAI-ARIA), e dali sobe', async () => {
    await searchFor('og')
    const options = within(results()!).getAllByRole('option')
    fireEvent.keyDown(field(), { key: 'ArrowUp' })
    expect(field().getAttribute('aria-activedescendant')).toBe(options[2]!.id)
    fireEvent.keyDown(field(), { key: 'ArrowUp' })
    expect(field().getAttribute('aria-activedescendant')).toBe(options[1]!.id)
  })

  test('o campo esconde o "×" nativo do type="search": só o "Fechar busca" ao lado', async () => {
    renderHeader()
    fireEvent.click(desktopSearch())
    expect(field().getAttribute('type')).toBe('search')
    expect(field().className).toContain('sem-limpar-nativo')
  })

  test('um toque na opção abre o produto', async () => {
    await searchFor('og')
    fireEvent.click(within(results()!).getByRole('option', { name: /Espada de Ogum/ }))
    expect(nav.push).toHaveBeenCalledExactlyOnceWith('/produto/espada-de-ogum')
  })

  test('sem opção ativa, Enter leva a /shop?q=…; digitar de novo tira a opção ativa', async () => {
    await searchFor('og')
    fireEvent.keyDown(field(), { key: 'ArrowDown' })
    await type('ogu')
    expect(field().getAttribute('aria-activedescendant')).toBeNull()
    fireEvent.keyDown(field(), { key: 'Enter' })
    expect(nav.push).not.toHaveBeenCalled()
    fireEvent.submit(field())
    expect(nav.push).toHaveBeenCalledExactlyOnceWith('/shop?q=ogu')
  })

  test('última linha: "Ver todos os N resultados" (1: "Ver 1 resultado") leva a /shop?q=…', async () => {
    await searchFor('og')
    const all = screen.getByRole('link', { name: 'Ver todos os 3 resultados' })
    expect(all.getAttribute('href')).toBe('/shop?q=og')
    expect(all.className).toContain('min-h-11')
    cleanup()
    await searchFor('vela & cia', { total: 1, items: three.items.slice(0, 1) })
    expect(screen.getByRole('link', { name: 'Ver 1 resultado' }).getAttribute('href')).toBe(
      '/shop?q=vela%20%26%20cia',
    )
    cleanup()
    // milhar em pt-BR, o mesmo formatador da página (`formatCount`)
    await searchFor('vela', { total: 1234, items: three.items })
    expect(screen.getByRole('link', { name: 'Ver todos os 1.234 resultados' })).toBeTruthy()
    expect(status().textContent).toBe("1.234 produtos encontrados para 'vela'")
  })

  test('o leitor de tela ouve quantos produtos achou, só quando a resposta chega', async () => {
    renderHeader()
    fireEvent.click(desktopSearch())
    const status = within(palette()!).getByRole('status')
    await type('og')
    await wait(200)
    expect(status.textContent).toBe('')
    await answer(0, three)
    // com o termo: a mesma contagem para outro termo ainda é anunciada (a região só fala se o texto muda)
    expect(status.textContent).toBe("3 produtos encontrados para 'og'")
    await type('o')
    expect(status.textContent).toBe('')
    await type('ogu')
    await wait(200)
    await answer(1, { total: 1, items: three.items.slice(0, 1) })
    expect(status.textContent).toBe("1 produto encontrado para 'ogu'")
  })

  test('resposta antiga e lenta não sobrescreve a nova (o pedido anterior é cancelado)', async () => {
    renderHeader()
    fireEvent.click(desktopSearch())
    await type('og')
    await wait(200)
    await type('ogum')
    await wait(200)
    expect(calls).toHaveLength(2)
    expect(calls[0]!.signal?.aborted).toBe(true)
    await answer(1, { total: 1, items: three.items.slice(2) })
    await answer(0, three)
    const options = within(results()!).getAllByRole('option')
    expect(options).toHaveLength(1)
    expect(options[0]!.textContent).toContain('Espada de Ogum')
  })

  test('até a nova resposta chegar, a lista anterior fica; a nova zera a opção ativa', async () => {
    await searchFor('og')
    await type('ogum')
    expect(within(results()!).getAllByRole('option')).toHaveLength(3)
    // o link já leva ao termo novo, então não promete a contagem do termo velho
    const pending = screen.getByRole('link', { name: 'Ver todos os resultados' })
    expect(pending.getAttribute('href')).toBe('/shop?q=ogum')
    fireEvent.keyDown(field(), { key: 'ArrowUp' })
    expect(field().getAttribute('aria-activedescendant')).not.toBeNull()
    await wait(200)
    await answer(1, { total: 1, items: three.items.slice(0, 1) })
    expect(within(results()!).getAllByRole('option')).toHaveLength(1)
    expect(screen.getByRole('link', { name: 'Ver 1 resultado' }).getAttribute('href')).toBe(
      '/shop?q=ogum',
    )
    expect(field().getAttribute('aria-activedescendant')).toBeNull()
    fireEvent.keyDown(field(), { key: 'Enter' })
    expect(nav.push).not.toHaveBeenCalled()
  })

  test('erro HTTP (500): a lista some e Enter continua levando a /shop?q=…', async () => {
    await searchFor('og')
    await type('ogum')
    await wait(200)
    await answer(1, { error: 'Não foi possível buscar agora.' }, false)
    expect(results()).toBeNull()
    expect(field().getAttribute('aria-expanded')).toBe('false')
    expect(notFound('ogum')).toHaveLength(0)
    fireEvent.keyDown(field(), { key: 'ArrowDown' })
    fireEvent.keyDown(field(), { key: 'Enter' })
    expect(nav.push).not.toHaveBeenCalled()
    fireEvent.submit(field())
    expect(nav.push).toHaveBeenCalledExactlyOnceWith('/shop?q=ogum')
  })

  test('sem rede (fetch rejeita com TypeError): a lista some, sem "Nada encontrado"; Enter → /shop', async () => {
    await searchFor('og')
    await type('ogum')
    await wait(200)
    calls[1]!.fail()
    await settle()
    expect(results()).toBeNull()
    expect(notFound('ogum')).toHaveLength(0)
    expect(status().textContent).toBe('')
    fireEvent.submit(field())
    expect(nav.push).toHaveBeenCalledExactlyOnceWith('/shop?q=ogum')
  })

  test('nada achado: a mensagem do protótipo, lida pela região status; sem lista nem "Ver"', async () => {
    await searchFor('xq', { total: 0, items: [] })
    expect(results()).toBeNull()
    expect(field().getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('link', { name: /^Ver / })).toBeNull()
    const [message] = notFound('xq')
    expect(message).toBeDefined()
    expect(message!.textContent).toBe(
      "Nada encontrado para 'xq'.Tente outra palavra ou navegue pelas categorias.",
    )
    expect(message!.querySelector('br')).not.toBeNull()
    expect(status().textContent).toBe(
      "Nada encontrado para 'xq'. Tente outra palavra ou navegue pelas categorias.",
    )
  })

  test.each([['de'], ['para'], ['de para'], ['- /']])(
    'só palavra vazia (%j): a /shop não buscaria, então a paleta não pede nem diz "Nada encontrado"',
    async (value) => {
      renderHeader()
      fireEvent.click(desktopSearch())
      await type(value)
      await wait(500)
      expect(fetchMock).not.toHaveBeenCalled()
      expect(notFound(value.trim())).toHaveLength(0)
      expect(status().textContent).toBe('')
      expect(field().getAttribute('aria-expanded')).toBe('false')
    },
  )

  test('"defumador" passa por "de" sem pedir nem piscar; "def" já pede', async () => {
    renderHeader()
    fireEvent.click(desktopSearch())
    await type('de')
    await wait(500)
    expect(fetchMock).not.toHaveBeenCalled()
    await type('def')
    await wait(200)
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(calls[0]!.url).toBe('/busca/sugestoes?q=def')
  })

  test('a mesma regra da /shop: "a 7" é busca (número solto conta) e pede', async () => {
    renderHeader()
    fireEvent.click(desktopSearch())
    await type('a 7')
    await wait(200)
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(calls[0]!.url).toBe('/busca/sugestoes?q=a%207')
  })

  test('"Nada encontrado" só para o termo atual: não enquanto espera, não para um termo antigo', async () => {
    await searchFor('og')
    await type('ogum')
    await wait(200)
    // esperando a resposta do "ogum": a lista do "og" fica, sem mensagem
    expect(results()).not.toBeNull()
    expect(notFound('ogum')).toHaveLength(0)
    await answer(1, { total: 0, items: [] })
    expect(results()).toBeNull()
    expect(notFound('ogum')).toHaveLength(1)
    // continua digitando: a mensagem do "ogum" some na hora e nada aparece até a nova resposta
    await type('ogum ')
    expect(notFound('ogum')).toHaveLength(1)
    await type('ogum x')
    expect(notFound('ogum')).toHaveLength(0)
    expect(status().textContent).toBe('')
    await wait(200)
    await answer(2, three)
    expect(results()).not.toBeNull()
  })

  test('resposta cancelada no meio da leitura do corpo não entra', async () => {
    renderHeader()
    fireEvent.click(desktopSearch())
    await type('og')
    await wait(200)
    // o servidor responde, mas a pessoa digita antes de o corpo ser lido: o pedido já foi cancelado
    calls[0]!.respond(three)
    await type('ogum')
    expect(calls[0]!.signal?.aborted).toBe(true)
    expect(results()).toBeNull()
    expect(status().textContent).toBe('')
  })

  test('sugestões do painel só com o campo vazio (ou só espaços); abaixo de 2 letras a lista some', async () => {
    renderHeader({ searchSuggestions: { terms: [{ term: 'ametista' }] } })
    fireEvent.click(desktopSearch())
    expect(screen.queryByRole('list', { name: 'Sugestões' })).not.toBeNull()
    await type('og')
    expect(screen.queryByRole('list', { name: 'Sugestões' })).toBeNull()
    await wait(200)
    await answer(0, three)
    expect(results()).not.toBeNull()
    await type('o')
    expect(results()).toBeNull()
    await type('')
    expect(screen.queryByRole('list', { name: 'Sugestões' })).not.toBeNull()
    await type('   ')
    expect(screen.queryByRole('list', { name: 'Sugestões' })).not.toBeNull()
  })

  test('abaixo de 2 letras a resposta antiga é descartada: "og" → "o" → "ox" não ressuscita a lista do "og"', async () => {
    await searchFor('og')
    await type('o')
    expect(results()).toBeNull()
    await type('ox')
    expect(results()).toBeNull()
    expect(field().getAttribute('aria-expanded')).toBe('false')
    expect(status().textContent).toBe('')
    await wait(200)
    await answer(1, three)
    expect(results()).not.toBeNull()
  })

  test('o campo aceita até 64 caracteres; fechar cancela e reabrir começa vazio', async () => {
    renderHeader()
    fireEvent.click(desktopSearch())
    expect(field().getAttribute('maxlength')).toBe(String(MAX_QUERY_CHARS))
    await type('vela')
    await wait(200)
    await answer(0, three)
    await type('velas')
    await wait(200)
    fireEvent.click(screen.getByRole('button', { name: 'Fechar busca' }))
    expect(calls[1]!.signal?.aborted).toBe(true)
    fireEvent.click(desktopSearch())
    expect((field() as HTMLInputElement).value).toBe('')
    // a lista da busca anterior não volta enquanto o novo termo não tem resposta
    await type('og')
    expect(results()).toBeNull()
  })
})

describe('mini-carrinho', () => {
  const panel = () => screen.queryByRole('dialog', { name: 'Seu carrinho' })

  test('botão com nome e contagem real: "Carrinho, N itens"', () => {
    renderHeader()
    expect(cartButton().getAttribute('aria-label')).toBe('Carrinho, 0 itens')
    cleanup()
    shop.cart = { items: [line('a', 'Vela branca', 1, 1590)], subtotal: 1590 }
    renderHeader()
    expect(cartButton().getAttribute('aria-label')).toBe('Carrinho, 1 item')
    cleanup()
    shop.cart = {
      items: [line('a', 'Vela branca', 2, 1590), line('bb', 'Guia de contas', 1, 4500)],
      subtotal: 7680,
    }
    renderHeader()
    expect(cartButton().getAttribute('aria-label')).toBe('Carrinho, 3 itens')
  })

  test('miniatura: a foto da variação quando ela tem uma; senão, a primeira da galeria', () => {
    const product: CartProduct = {
      ...line('a', 'Guia', 1, 1000).product,
      gallery: [
        { image: { cloudinaryPublicId: 'loja/guia', alt: 'Guia' } },
        { image: { cloudinaryPublicId: 'loja/guia-azul', alt: 'Guia azul' }, variantOption: 3 },
      ],
    }
    const blue: CartVariant = { id: 7, ...forSale(1000), options: [{ id: 3 }] }
    shop.cart = {
      items: [
        { id: 'a', quantity: 1, product, variant: blue },
        { id: 'b', quantity: 1, product },
      ],
      subtotal: 2000,
    }
    renderHeader({}, true)
    fireEvent.click(cartButton())
    const [withVariant, plain] = within(panel()!).getAllByRole('listitem')
    // A miniatura é decorativa (`aria-hidden`: o nome já está no link); o `alt` só diz qual foto é.
    const photo = (item: HTMLElement) => within(item).getByRole('img', { hidden: true })
    expect(photo(withVariant!).getAttribute('alt')).toBe('Guia azul')
    expect(photo(plain!).getAttribute('alt')).toBe('Guia')
  })

  const badge = () => within(cartButton()).getByText(/^\d+$/)
  /** Uma operação do plugin: `isLoading` liga, o carrinho muda e `isLoading` desliga. */
  function operation(rerender: () => void, items: CartLine[]) {
    shop.isLoading = true
    rerender()
    shop.cart = { items, subtotal: 0 }
    shop.isLoading = false
    rerender()
  }

  test('o contador pulsa uma vez quando a pessoa adiciona (não ao abrir, nem ao tirar)', () => {
    const header = { id: 1 }
    shop.cart = { items: [line('a', 'Vela branca', 1, 1590)], subtotal: 1590 }
    const view = renderHeader()
    const rerender = () =>
      view.rerender(<HeaderClient header={header} categories={[]} isProduction={false} />)
    expect(badge().className).not.toContain('pulso-contador')
    operation(rerender, [line('a', 'Vela branca', 2, 1590)])
    expect(badge().textContent).toBe('2')
    expect(badge().className).toContain('pulso-contador')
    fireEvent.animationEnd(badge())
    expect(badge().className).not.toContain('pulso-contador')
    operation(rerender, [line('a', 'Vela branca', 1, 1590)])
    expect(badge().className).not.toContain('pulso-contador')
  })

  test('carrinho salvo chegando depois da carga da página (0 → N sem operação): não pulsa', () => {
    const header = { id: 1 }
    const view = renderHeader()
    const rerender = () =>
      view.rerender(<HeaderClient header={header} categories={[]} isProduction={false} />)
    // o plugin lê o carrinho guardado sem `isLoading`: a contagem só aparece
    shop.cart = { items: [line('a', 'Vela branca', 3, 1590)], subtotal: 4770 }
    rerender()
    expect(badge().textContent).toBe('3')
    expect(badge().className).not.toContain('pulso-contador')
    // depois disso, adicionar de verdade pulsa (o 1º carrinho criado também)
    operation(rerender, [line('a', 'Vela branca', 4, 1590)])
    expect(badge().className).toContain('pulso-contador')
  })

  test('primeiro item, sem carrinho ainda (o plugin cria o carrinho): pulsa', () => {
    const header = { id: 1 }
    const view = renderHeader()
    const rerender = () =>
      view.rerender(<HeaderClient header={header} categories={[]} isProduction={false} />)
    operation(rerender, [line('a', 'Vela branca', 1, 1590)])
    expect(badge().textContent).toBe('1')
    expect(badge().className).toContain('pulso-contador')
  })

  test('vazio: estado vazio com "Ver produtos"', () => {
    renderHeader()
    fireEvent.click(cartButton())
    expect(cartButton().getAttribute('aria-expanded')).toBe('true')
    const dialog = panel()!
    expect(within(dialog).getByRole('heading', { name: 'Seu carrinho está vazio' })).not.toBeNull()
    expect(within(dialog).getByRole('link', { name: 'Ver produtos' }).getAttribute('href')).toBe(
      '/shop',
    )
  })

  test('mini-carrinho continua só com o subtotal, sem frete, no desenvolvimento e em produção', () => {
    shop.cart = { items: [line('a', 'Vela branca', 1, 15780)], subtotal: 15780 }
    for (const isProduction of [false, true]) {
      renderHeader({}, isProduction)
      fireEvent.click(cartButton())
      const dialog = panel()!
      // Sem a linha de custo de entrega do resumo do /carrinho (rótulo "Entrega" e o valor
      // dela antes da escolha) e sem Total: o frete só é calculado na página do carrinho.
      expect(within(dialog).queryByText('Entrega')).toBeNull()
      expect(within(dialog).queryByText(/^(Calcule pelo CEP|Escolha uma opção)$/)).toBeNull()
      expect(within(dialog).queryByText('Total')).toBeNull()
      expect(within(dialog).queryByText('EXEMPLO')).toBeNull()
      expect(within(dialog).getByText('Subtotal').parentElement?.textContent).toBe(
        `Subtotal${formatBRL(15780)}`,
      )
      cleanup()
    }
  })

  test('"Ver carrinho completo" deixou de ser exemplo: link real para /carrinho', () => {
    shop.cart = { items: [line('a', 'Vela branca', 1, 15780)], subtotal: 15780 }
    renderHeader({}, true)
    fireEvent.click(cartButton())
    const full = within(panel()!).getByRole('link', { name: 'Ver carrinho completo' })
    expect(full.getAttribute('href')).toBe('/carrinho')
  })

  test('Esc fecha e devolve o foco ao botão do carrinho', () => {
    renderHeader()
    const button = cartButton()
    button.focus()
    fireEvent.click(button)
    expect(panel()).not.toBeNull()
    fireEvent.keyDown(button, { key: 'Escape' })
    expect(panel()).toBeNull()
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(button)
  })

  test('clique fora fecha', () => {
    renderHeader()
    fireEvent.click(cartButton())
    fireEvent.pointerDown(document.body)
    expect(panel()).toBeNull()
  })
})
