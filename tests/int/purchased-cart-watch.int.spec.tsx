import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useEffect, type ReactNode } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import {
  PurchasedCartWatch,
  usePurchasedCartExit,
  usePurchasedCartLeaving,
} from '@/components/Cart/PurchasedCartWatch'
import { useCartActions } from '@/components/Cart/useCartActions'
import { hasSavedCart } from '@/components/Cart/useCartState'
import type { Cart } from '@/payload-types'

import {
  FakeEcommerceProvider,
  cartWith,
  product,
  server,
  useFakeCart,
  type CartItem as Item,
} from '../helpers/fakeEcommerce'
import { memoryStorage } from '../helpers/memoryStorage'

/**
 * Rodada 11D, correção 2a: o vigia único do carrinho já comprado (`PurchasedCartWatch`,
 * montado uma vez para a loja, com o provider do plugin). Decisão do dono (03/12/2026): o
 * carrinho de convidado comprado sai em qualquer página, não só no checkout e no
 * `/carrinho`; fora do checkout o cliente fica onde está. O carrinho vem do provider falso
 * do plugin; o estado do carrinho é o de verdade (`useCartActions`, `useCartState`).
 */
vi.mock('@payloadcms/plugin-ecommerce/client/react', async () => ({
  useCart: (await import('../helpers/fakeEcommerce')).useFakeCart,
}))
vi.mock('@/providers/Auth', () => ({ useAuth: () => ({ user: null }) }))

const nav = vi.hoisted(() => ({ pathname: '/' }))
vi.mock('next/navigation', () => ({ usePathname: () => nav.pathname }))

const toasts = vi.hoisted(() => ({
  success: vi.fn<(message: string) => void>(),
  error: vi.fn<(message: string) => void>(),
}))
vi.mock('@/components/ui/sonner', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/ui/sonner')>()),
  toast: { success: toasts.success, error: toasts.error },
}))

const NOTICE = 'Este carrinho já foi comprado.'
const REF = '0b9d4c4e-3f43-4d6e-9d55-1f0c3f9b7a10'
const PRODUCT = '/produto/vela-de-sete-dias'
const ENTREGA = '/checkout/entrega'
const PAGAMENTO = '/checkout/pagamento'
const CONFIRMACAO = `/checkout/confirmacao/${REF}`

const vela = { id: 'linha-vela', product: product(3, 'Vela de sete dias'), quantity: 2 }
const CART = cartWith(vela as unknown as Item)
/** O mesmo carrinho depois de pago: o webhook marcou a compra (`settle.ts`). */
const BOUGHT: Cart = { ...CART, purchasedAt: '2026-12-01T14:59:00.000Z' }

let replace: ReturnType<typeof vi.fn<(url: string) => void>>

/** A página aberta neste endereço (o roteador do Next e o `location` do navegador). */
function openAt(url: string) {
  const { pathname, search, hash } = new URL(url, 'http://localhost:3000')
  nav.pathname = pathname
  vi.stubGlobal('location', { pathname, search, hash, replace })
}

/** O carrinho de convidado do plugin no `localStorage` (id e segredo fictícios). */
const saveGuestCart = (id = '1', secret = 'segredo-do-convidado') => {
  localStorage.setItem('cart', id)
  localStorage.setItem('cart_secret', secret)
}
const savedKeys = () => [localStorage.getItem('cart'), localStorage.getItem('cart_secret')]
/** O aviso marcado para a carga nova (sem o apagar). */
const noticeMarked = () => sessionStorage.getItem('cart_purchased_notice') !== null

/**
 * Uma tela da loja: o que ela lê do vigia e do carrinho, e um "Adicionar". `hold`: a tela
 * segura a saída (o Pagamento acompanhando um pagamento).
 */
function Screen({ hold = false }: { hold?: boolean }) {
  const exit = usePurchasedCartExit(hold)
  const leaving = usePurchasedCartLeaving()
  const actions = useCartActions({ holdsPurchased: hold })
  drawn.push(actions.state)
  const plugin = useFakeCart() as { refreshCart: () => Promise<void> }
  return (
    <>
      <output data-testid="screen">{JSON.stringify({ exit, leaving, cart: actions.state })}</output>
      <button type="button" onClick={() => void actions.add({ product: 3 })}>
        Adicionar
      </button>
      <button type="button" onClick={() => void plugin.refreshCart()}>
        Ler de novo
      </button>
    </>
  )
}

/** O estado do carrinho em cada desenho da tela, na ordem. */
let drawn: string[] = []

/** O que a tela vê agora. */
const seen = (): { exit: boolean; leaving: boolean; cart: string } =>
  JSON.parse(screen.getByTestId('screen').textContent!)

/** A loja como em `src/providers`: o provider do plugin, o vigia e a tela. */
const shop = (cart: Cart | undefined, children: ReactNode = <Screen />) => (
  <FakeEcommerceProvider initial={cart}>
    <PurchasedCartWatch>{children}</PurchasedCartWatch>
  </FakeEcommerceProvider>
)

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage())
  vi.stubGlobal('sessionStorage', memoryStorage())
  replace = vi.fn<(url: string) => void>()
  openAt(PRODUCT)
  drawn = []
  saveGuestCart()
})

afterEach(() => {
  // A página "saiu": a guarda da saída (uma vez) de um teste não sobra para o próximo.
  window.dispatchEvent(new Event('pagehide'))
  cleanup()
  vi.unstubAllGlobals()
  server.mockReset()
  toasts.success.mockReset()
  toasts.error.mockReset()
})

describe('PurchasedCartWatch — onde o cliente fica', () => {
  // Como as grandes lojas: ninguém é tirado da home ou do produto por causa do carrinho.
  test.each([
    ['a home', '/', '/'],
    [
      'o produto, com a variação e a âncora',
      `${PRODUCT}?variacao=grande#fotos`,
      `${PRODUCT}?variacao=grande`,
    ],
    ['a busca', '/busca?q=vela', '/busca?q=vela'],
    ['o /carrinho', '/carrinho', '/carrinho'],
  ])(
    'fora do checkout (%s): as chaves saem e a mesma página abre numa carga nova, sem a âncora, com o aviso marcado',
    (_page, url, reloaded) => {
      openAt(url)
      render(shop(BOUGHT))
      expect(savedKeys()).toEqual([null, null])
      expect(replace).toHaveBeenCalledExactlyOnceWith(reloaded)
      expect(noticeMarked()).toBe(true)
      // Quem avisa é a carga nova, não a página que sai.
      expect(toasts.error).not.toHaveBeenCalled()
    },
  )

  test.each([ENTREGA, PAGAMENTO])(
    'na tela %s: as chaves saem e o /carrinho abre numa carga nova, com o aviso marcado',
    (url) => {
      openAt(url)
      render(shop(BOUGHT))
      expect(savedKeys()).toEqual([null, null])
      expect(replace).toHaveBeenCalledExactlyOnceWith('/carrinho')
      expect(noticeMarked()).toBe(true)
    },
  )

  // A Confirmação mostra o pedido e tira o carrinho por conta própria (`forgetPurchasedCart`):
  // o vigia mandaria o cliente embora antes de ele ver o número do pedido.
  test('na Confirmação o vigia não age: as chaves, a tela e o aviso ficam como estão, também ao sair', () => {
    openAt(CONFIRMACAO)
    render(shop(BOUGHT))
    expect(seen()).toEqual({ exit: false, leaving: false, cart: 'ready' })
    expect(replace).not.toHaveBeenCalled()
    expect(noticeMarked()).toBe(false)
    window.dispatchEvent(new Event('pagehide'))
    expect(savedKeys()).toEqual(['1', 'segredo-do-convidado'])
  })

  // Decisão 6 do dono (07/12/2026): recarregar apagaria o que o cliente digitou. Nas páginas
  // com formulário o vigia espera; a saída acontece na próxima página.
  test.each([
    '/login',
    '/create-account',
    '/forgot-password',
    // Recarregar perderia o link: a página tira o token do endereço ao abrir.
    '/reset-password',
    '/account',
    '/account/addresses',
  ])('na página com formulário %s: nada sai nem recarrega; na próxima página, sai', (url) => {
    openAt(url)
    const { rerender } = render(shop(BOUGHT))
    expect(replace).not.toHaveBeenCalled()
    expect(savedKeys()).toEqual(['1', 'segredo-do-convidado'])
    expect(noticeMarked()).toBe(false)
    expect(seen()).toMatchObject({ exit: false, leaving: false })
    window.dispatchEvent(new Event('pagehide'))
    expect(savedKeys()).toEqual(['1', 'segredo-do-convidado'])

    openAt('/shop')
    rerender(shop(BOUGHT))
    expect(savedKeys()).toEqual([null, null])
    expect(replace).toHaveBeenCalledExactlyOnceWith('/shop')
    expect(noticeMarked()).toBe(true)
  })

  test('um endereço que só começa igual a uma página com formulário (/loginx, /accountx) → sai como o resto da loja', () => {
    for (const url of ['/loginx', '/accountx']) {
      window.dispatchEvent(new Event('pagehide'))
      cleanup()
      replace.mockReset()
      saveGuestCart()
      openAt(url)
      render(shop(BOUGHT))
      expect(replace).toHaveBeenCalledExactlyOnceWith(url)
    }
  })

  test('da Confirmação para a loja com o carrinho comprado ainda na memória (a leitura dele falhou lá) → sai na página nova', () => {
    openAt(CONFIRMACAO)
    const { rerender } = render(shop(BOUGHT))
    expect(replace).not.toHaveBeenCalled()
    openAt('/')
    rerender(shop(BOUGHT))
    expect(savedKeys()).toEqual([null, null])
    expect(replace).toHaveBeenCalledExactlyOnceWith('/')
  })
})

describe('PurchasedCartWatch — enquanto a página sai', () => {
  test('as telas ficam no esqueleto (o carrinho `loading`), nunca com as linhas do comprado', () => {
    render(shop(BOUGHT))
    expect(seen()).toEqual({ exit: true, leaving: true, cart: 'loading' })
  })

  // Sem isso o item novo iria para o carrinho que já virou pedido, e sumiria com ele.
  test('o "Adicionar" espera: nada é pedido ao plugin para o carrinho comprado', async () => {
    render(shop(BOUGHT))
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Adicionar' })))
    expect(server).not.toHaveBeenCalled()
    expect(toasts.success).not.toHaveBeenCalled()
  })

  // A recarga pode não acontecer (o cliente a cancelou com Esc, ou o navegador não deixou
  // apagar as chaves): a tela não fica no esqueleto para sempre.
  // 30 s, não os 10 s da espera do carrinho: com a internet lenta a recarga ainda está a caminho.
  test('a página não saiu em 30 s → o carrinho dá erro (a tela mostra "recarregar"), não o esqueleto para sempre', () => {
    vi.useFakeTimers()
    try {
      render(shop(BOUGHT))
      expect(seen().cart).toBe('loading')
      act(() => void vi.advanceTimersByTime(29_999))
      expect(seen().cart).toBe('loading')
      act(() => void vi.advanceTimersByTime(1))
      expect(seen()).toEqual({ exit: true, leaving: true, cart: 'error' })
    } finally {
      vi.useRealTimers()
    }
  })

  // O link do Next troca o endereço antes de a recarga acontecer: a saída (chaves, aviso) é
  // uma só, mas a recarga segue o endereço novo; senão o cliente voltaria à página antiga.
  test('navegar pela loja com a saída já pedida: a recarga segue o endereço novo, sem sair de novo', () => {
    const { rerender } = render(shop(BOUGHT))
    expect(replace).toHaveBeenCalledExactlyOnceWith(PRODUCT)
    // O plugin regravou as chaves (a leitura do carrinho voltou): a saída não se repete,
    // elas saem ao sair da página.
    saveGuestCart()
    openAt('/busca?q=vela')
    rerender(shop(BOUGHT))
    expect(replace).toHaveBeenCalledTimes(2)
    expect(replace).toHaveBeenLastCalledWith('/busca?q=vela')
    expect(savedKeys()).toEqual(['1', 'segredo-do-convidado'])
    expect(seen()).toMatchObject({ leaving: true, cart: 'loading' })
    // O mesmo endereço de novo (outro desenho): nada mais é pedido.
    rerender(shop(BOUGHT))
    expect(replace).toHaveBeenCalledTimes(2)
    window.dispatchEvent(new Event('pagehide'))
    expect(savedKeys()).toEqual([null, null])
  })

  // A saída já pedida segue o endereço novo também numa página com formulário: a carga nova
  // ainda não chegou, e nada foi digitado nela.
  test('da loja para o login com a saída já pedida: a recarga vai ao /login, não volta à página de antes', () => {
    const { rerender } = render(shop(BOUGHT))
    expect(replace).toHaveBeenCalledExactlyOnceWith(PRODUCT)
    openAt('/login')
    rerender(shop(BOUGHT))
    expect(replace).toHaveBeenCalledTimes(2)
    expect(replace).toHaveBeenLastCalledWith('/login')
  })

  test('da loja para o checkout com a saída já pedida: a recarga vai ao /carrinho', () => {
    const { rerender } = render(shop(BOUGHT))
    openAt(ENTREGA)
    rerender(shop(BOUGHT))
    expect(replace).toHaveBeenLastCalledWith('/carrinho')
  })

  // Recarregar com as chaves ainda lá traria o mesmo carrinho comprado de volta, sem fim.
  test('o navegador não deixa apagar as chaves → não recarrega (sem laço), e as telas seguem sem as linhas', () => {
    const storage = memoryStorage()
    vi.stubGlobal('localStorage', {
      ...storage,
      removeItem: () => {
        throw new Error('bloqueado')
      },
    })
    saveGuestCart()
    render(shop(BOUGHT))
    expect(replace).not.toHaveBeenCalled()
    expect(savedKeys()).toEqual(['1', 'segredo-do-convidado'])
    expect(seen()).toMatchObject({ leaving: true, cart: 'loading' })
    // Sem carga nova, nenhum aviso fica marcado para aparecer depois, fora de hora.
    expect(noticeMarked()).toBe(false)
  })

  test('o carrinho lido de novo chega comprado (a aba voltou à vista) → sai do mesmo jeito', async () => {
    server.mockImplementation(async (action) => {
      if (action === 'refresh') return BOUGHT
      throw new Error(`pedido inesperado: ${action}`)
    })
    render(shop(CART))
    expect(seen()).toEqual({ exit: false, leaving: false, cart: 'ready' })
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Ler de novo' })))
    expect(seen()).toEqual({ exit: true, leaving: true, cart: 'loading' })
    expect(savedKeys()).toEqual([null, null])
    expect(replace).toHaveBeenCalledExactlyOnceWith(PRODUCT)
  })
})

describe('PurchasedCartWatch — o que nunca sai', () => {
  test('carrinho não comprado: as chaves, a tela e o aviso ficam como estão, também ao sair', () => {
    render(shop({ ...CART, purchasedAt: null }))
    expect(seen()).toEqual({ exit: false, leaving: false, cart: 'ready' })
    expect(replace).not.toHaveBeenCalled()
    expect(noticeMarked()).toBe(false)
    window.dispatchEvent(new Event('pagehide'))
    expect(savedKeys()).toEqual(['1', 'segredo-do-convidado'])
  })

  test.each(['/', '/login'])(
    'carrinho não comprado em %s (sem saída pedida): nada sai nem recarrega',
    (url) => {
      openAt(url)
      render(shop(CART))
      expect(replace).not.toHaveBeenCalled()
      expect(savedKeys()).toEqual(['1', 'segredo-do-convidado'])
      expect(noticeMarked()).toBe(false)
    },
  )
})

/**
 * P-1149: o carrinho da conta comprado sai como o de convidado. O cart da conta lista só os
 * carrinhos abertos (D-0049, join `cart` em `src/collections/Users`): na carga nova o plugin
 * abre o carrinho aberto mais novo da conta (o da sobra) ou nenhum, e o comprado não volta.
 */
describe('PurchasedCartWatch — o carrinho da conta (sem o segredo do convidado)', () => {
  beforeEach(() => {
    localStorage.removeItem('cart_secret')
  })

  test.each([
    ['a home', '/', '/'],
    ['o /carrinho', '/carrinho', '/carrinho'],
  ])(
    'fora do checkout (%s): no esqueleto, a chave sai e a mesma página abre numa carga nova, com o aviso marcado',
    (_page, url, reloaded) => {
      openAt(url)
      render(shop(BOUGHT))
      expect(seen()).toEqual({ exit: true, leaving: true, cart: 'loading' })
      expect(savedKeys()).toEqual([null, null])
      expect(replace).toHaveBeenCalledExactlyOnceWith(reloaded)
      expect(noticeMarked()).toBe(true)
    },
  )

  test.each([ENTREGA, PAGAMENTO])('na tela %s: a chave sai e o /carrinho abre', (url) => {
    openAt(url)
    render(shop(BOUGHT))
    expect(savedKeys()).toEqual([null, null])
    expect(replace).toHaveBeenCalledExactlyOnceWith('/carrinho')
  })

  test('aberto: fica, sem recarga', () => {
    render(shop(CART))
    expect(seen()).toEqual({ exit: false, leaving: false, cart: 'ready' })
    expect(localStorage.getItem('cart')).toBe('1')
    expect(replace).not.toHaveBeenCalled()
  })

  test('outra aba edita o carrinho que esta comprou: a leitura de novo chega comprada → sai', async () => {
    server.mockImplementation(async (action) => {
      if (action === 'refresh') return BOUGHT
      throw new Error(`pedido inesperado: ${action}`)
    })
    render(shop(CART))
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Ler de novo' })))
    expect(savedKeys()).toEqual([null, null])
    expect(replace).toHaveBeenCalledExactlyOnceWith(PRODUCT)
  })
})

/**
 * O Important da revisão da correção 1: as abas dividem o `localStorage`. A aba que ainda
 * tem o carrinho comprado na memória não pode apagar as chaves de um carrinho novo, montado
 * noutra aba depois de o comprado sair de lá.
 */
describe('PurchasedCartWatch — a chave do navegador já é de outro carrinho', () => {
  const saveNewCart = () => saveGuestCart('2', 'segredo-novo')

  test.each([
    ['o produto', `${PRODUCT}?variacao=grande`, `${PRODUCT}?variacao=grande`],
    // Nem o /carrinho no lugar da Entrega: a carga nova decide com o carrinho atual.
    ['a Entrega', ENTREGA, ENTREGA],
  ])(
    '%s: nada sai, nem ao sair; a página recarrega no lugar para mostrar o carrinho atual, sem o aviso',
    async (_page, url, reloaded) => {
      openAt(url)
      saveNewCart()
      render(shop(BOUGHT))
      expect(seen().cart).toBe('loading')
      // A chave é conferida de novo depois dos efeitos deste desenho (o plugin pode ainda
      // não ter gravado a do carrinho que chegou): continua a do outro carrinho.
      expect(replace).not.toHaveBeenCalled()
      await act(async () => {})
      expect(savedKeys()).toEqual(['2', 'segredo-novo'])
      // Nunca fica no esqueleto: a carga nova vem.
      expect(replace).toHaveBeenCalledExactlyOnceWith(reloaded)
      expect(noticeMarked()).toBe(false)
      window.dispatchEvent(new Event('pagehide'))
      expect(savedKeys()).toEqual(['2', 'segredo-novo'])
    },
  )

  /**
   * O plugin grava a chave do carrinho que chegou num efeito dele, e o efeito do vigia (abaixo
   * do provider) roda antes. Com uma chave antiga no navegador (o carrinho de convidado de
   * antes do login), o vigia a via como "outro carrinho" e só recarregava a página: uma
   * recarga a mais, sem tirar nada. Aqui, um efeito acima do vigia faz o papel do plugin.
   */
  test('chave antiga no navegador e o plugin grava a do carrinho comprado logo depois → sai de verdade, com o aviso, numa recarga só', async () => {
    saveGuestCart('9', 'segredo-antigo')
    function PluginSavesKey({ children }: { children: ReactNode }) {
      useEffect(() => localStorage.setItem('cart', '1'), [])
      return children
    }
    render(<PluginSavesKey>{shop(BOUGHT)}</PluginSavesKey>)
    await act(async () => {})
    expect(savedKeys()).toEqual([null, null])
    expect(noticeMarked()).toBe(true)
    expect(replace).toHaveBeenCalledExactlyOnceWith(PRODUCT)
  })

  test('a tela sai do lugar antes de a chave ser conferida de novo → nada é pedido', async () => {
    saveNewCart()
    const { unmount } = render(shop(BOUGHT))
    unmount()
    await act(async () => {})
    expect(replace).not.toHaveBeenCalled()
    expect(savedKeys()).toEqual(['2', 'segredo-novo'])
  })

  test('outra aba monta o carrinho novo entre a saída das chaves e a saída da página → o novo fica', () => {
    render(shop(BOUGHT))
    expect(savedKeys()).toEqual([null, null])
    saveNewCart()
    window.dispatchEvent(new Event('pagehide'))
    expect(savedKeys()).toEqual(['2', 'segredo-novo'])
  })

  test('o plugin regrava as chaves do comprado antes de a página sair → elas saem de novo ao sair', () => {
    render(shop(BOUGHT))
    saveGuestCart()
    window.dispatchEvent(new Event('pagehide'))
    expect(savedKeys()).toEqual([null, null])
  })
})

/**
 * No dev, o StrictMode roda os efeitos do plugin de novo ao montar a página, e o que grava
 * as chaves `cart` e `cart_secret` as apaga (o id do carrinho ainda não chegou); elas voltam
 * com o carrinho. Aqui, um efeito acima do provider falso as apaga logo depois de ele pedir
 * o carrinho salvo. O e2e roda no dev.
 */
describe('PurchasedCartWatch — as chaves apagadas ao montar (StrictMode do dev)', () => {
  function DropsSavedCartKeysOnMount({ children }: { children: ReactNode }) {
    useEffect(() => {
      localStorage.removeItem('cart')
      localStorage.removeItem('cart_secret')
    }, [])
    return children
  }

  /** A carga nova do documento: o HTML do servidor, hidratado; `arrive` entrega o carrinho salvo. */
  function load() {
    let arrive: (cart: Cart) => void = () => {}
    server.mockImplementation(() => new Promise<Cart>((resolve) => (arrive = resolve)))
    const page = <DropsSavedCartKeysOnMount>{shop(undefined)}</DropsSavedCartKeysOnMount>
    const container = document.body.appendChild(document.createElement('div'))
    container.innerHTML = renderToString(page)
    render(page, { container, hydrate: true })
    return (cart: Cart) => act(async () => arrive(cart))
  }

  test('o carrinho salvo chega comprado com a chave ausente → não é "outro carrinho": sai, com o aviso, e as chaves regravadas saem ao sair', async () => {
    const arrive = load()
    expect(savedKeys()).toEqual([null, null])
    expect(replace).not.toHaveBeenCalled()

    await arrive(BOUGHT)
    expect(seen()).toEqual({ exit: true, leaving: true, cart: 'loading' })
    expect(replace).toHaveBeenCalledExactlyOnceWith(PRODUCT)
    expect(noticeMarked()).toBe(true)
    // O plugin regrava as chaves do comprado logo depois: elas saem quando a página sai.
    saveGuestCart()
    window.dispatchEvent(new Event('pagehide'))
    expect(savedKeys()).toEqual([null, null])
  })

  test('o carrinho salvo chega sem compra → fica', async () => {
    const arrive = load()
    await arrive(CART)
    expect(seen()).toEqual({ exit: false, leaving: false, cart: 'ready' })
    expect(replace).not.toHaveBeenCalled()
  })
})

/** O Pagamento acompanhando um pagamento segura a saída (`usePurchasedCartExit`). */
describe('PurchasedCartWatch — a tela que segura a saída', () => {
  beforeEach(() => openAt(PAGAMENTO))

  test('segurando: o carrinho comprado fica e a tela segue pronta; soltou → sai', () => {
    const { rerender } = render(shop(BOUGHT, <Screen hold />))
    expect(seen()).toEqual({ exit: false, leaving: false, cart: 'ready' })
    expect(savedKeys()).toEqual(['1', 'segredo-do-convidado'])
    expect(replace).not.toHaveBeenCalled()
    expect(noticeMarked()).toBe(false)

    rerender(shop(BOUGHT, <Screen />))
    // A tela já sabe no desenho em que solta; o vigia age em seguida.
    expect(seen()).toEqual({ exit: true, leaving: true, cart: 'loading' })
    expect(savedKeys()).toEqual([null, null])
    expect(replace).toHaveBeenCalledExactlyOnceWith('/carrinho')
  })

  // O Pix pago no app do banco: a aba volta à vista e o carrinho é lido de novo, já comprado.
  test('o carrinho chega comprado com a tela segurando → fica', async () => {
    server.mockImplementation(async (action) => {
      if (action === 'refresh') return BOUGHT
      throw new Error(`pedido inesperado: ${action}`)
    })
    render(shop(CART, <Screen hold />))
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Ler de novo' })))
    expect(seen()).toEqual({ exit: false, leaving: false, cart: 'ready' })
    expect(replace).not.toHaveBeenCalled()
    expect(savedKeys()).toEqual(['1', 'segredo-do-convidado'])
  })

  // A espera levou à Confirmação: a tela que segurava sai e o endereço muda no mesmo desenho.
  test('a tela que segurava dá lugar à Confirmação → o vigia segue sem agir', () => {
    const { rerender } = render(shop(BOUGHT, <Screen hold />))
    openAt(CONFIRMACAO)
    rerender(shop(BOUGHT, <output>Pedido nº 123 confirmado</output>))
    expect(replace).not.toHaveBeenCalled()
    expect(savedKeys()).toEqual(['1', 'segredo-do-convidado'])
    expect(noticeMarked()).toBe(false)
  })

  test('a tela que segurava sai para outra página da loja → o carrinho comprado sai lá', () => {
    const { rerender } = render(shop(BOUGHT, <Screen hold />))
    openAt('/')
    rerender(shop(BOUGHT, <output>Início</output>))
    expect(savedKeys()).toEqual([null, null])
    expect(replace).toHaveBeenCalledExactlyOnceWith('/')
  })

  // O carrinho comprado e a tela que segura chegam no mesmo desenho: o efeito da tela roda
  // antes do efeito do vigia.
  test('a tela que segura entra junto com o carrinho comprado → o vigia não age nesse desenho', () => {
    const { rerender } = render(shop(CART, <output>Carregando</output>))
    rerender(
      <FakeEcommerceProvider key="comprado" initial={BOUGHT}>
        <PurchasedCartWatch>
          <Screen hold />
        </PurchasedCartWatch>
      </FakeEcommerceProvider>,
    )
    expect(seen()).toEqual({ exit: false, leaving: false, cart: 'ready' })
    expect(replace).not.toHaveBeenCalled()
    expect(savedKeys()).toEqual(['1', 'segredo-do-convidado'])
  })

  // O vigia só sabe que a tela segura depois do efeito dela: sem a tela dizer ao estado do
  // carrinho que segura, um desenho sairia `loading` (o esqueleto), e o Pagamento
  // desmontaria o Brick com o cartão digitado.
  test('a tela que segura entra junto com o carrinho comprado → nenhum desenho dela no esqueleto', () => {
    render(shop(BOUGHT, <Screen hold />))
    expect(seen()).toEqual({ exit: false, leaving: false, cart: 'ready' })
    expect(drawn.length).toBeGreaterThan(0)
    expect(drawn).not.toContain('loading')
  })

  test('sem segurar, o carrinho comprado fica no esqueleto desde o 1º desenho', () => {
    render(shop(BOUGHT))
    expect(drawn.length).toBeGreaterThan(0)
    expect(new Set(drawn)).toEqual(new Set(['loading']))
  })
})

describe('PurchasedCartWatch — o aviso na carga nova', () => {
  test.each(['/', PRODUCT, '/carrinho'])(
    'em %s: a saída marca, a carga nova avisa uma vez, e a seguinte (F5) não repete',
    (url) => {
      openAt(url)
      const leaving = render(shop(BOUGHT))
      expect(toasts.error).not.toHaveBeenCalled()

      // A recarga: a página abre de novo, agora sem carrinho no navegador.
      leaving.unmount()
      const reloaded = render(shop(undefined))
      expect(toasts.error).toHaveBeenCalledExactlyOnceWith(NOTICE)
      expect(seen()).toEqual({ exit: false, leaving: false, cart: 'empty' })

      reloaded.unmount()
      render(shop(undefined))
      expect(toasts.error).toHaveBeenCalledTimes(1)
    },
  )

  test('sem marca: nenhum aviso', () => {
    localStorage.removeItem('cart')
    localStorage.removeItem('cart_secret')
    render(shop(undefined))
    expect(toasts.error).not.toHaveBeenCalled()
  })

  test('`sessionStorage` bloqueado → o carrinho sai do mesmo jeito, só sem o aviso', () => {
    const denied = () => {
      throw new DOMException('O acesso ao armazenamento foi negado.', 'SecurityError')
    }
    vi.stubGlobal('sessionStorage', { getItem: denied, setItem: denied, removeItem: denied })
    render(shop(BOUGHT))
    expect(savedKeys()).toEqual([null, null])
    expect(replace).toHaveBeenCalledExactlyOnceWith(PRODUCT)
    expect(toasts.error).not.toHaveBeenCalled()
  })
})

describe('no servidor (sem `window`)', () => {
  test('`hasSavedCart` não toca no `localStorage` (o Node avisaria a cada página) e diz "não"', () => {
    const getItem = vi.fn(() => 'segredo')
    vi.stubGlobal('localStorage', { getItem })
    vi.stubGlobal('window', undefined)
    try {
      expect(hasSavedCart()).toBe(false)
      expect(getItem).not.toHaveBeenCalled()
    } finally {
      // O `afterEach` usa o `window`.
      vi.unstubAllGlobals()
    }
  })
})

describe('sem o vigia acima (teste de componente)', () => {
  test('nada sai e a tela desenha o carrinho', () => {
    render(
      <FakeEcommerceProvider initial={BOUGHT}>
        <Screen />
      </FakeEcommerceProvider>,
    )
    expect(seen()).toEqual({ exit: false, leaving: false, cart: 'ready' })
    expect(replace).not.toHaveBeenCalled()
    expect(savedKeys()).toEqual(['1', 'segredo-do-convidado'])
  })
})
