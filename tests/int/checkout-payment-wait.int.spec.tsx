import { act, cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { PurchasedCartWatch } from '@/components/Cart/PurchasedCartWatch'
import { CheckoutStateProvider } from '@/components/Checkout/CheckoutState'
import { PaymentStep } from '@/components/Checkout/PaymentStep'
import type { CheckoutContact, CheckoutDelivery } from '@/lib/checkout/contract'
import { TURNSTILE_TEST_SITE_KEY } from '@/lib/turnstile'
import type { Cart } from '@/payload-types'

import {
  FakeEcommerceProvider,
  cartWith,
  product,
  server,
  type CartItem,
} from '../helpers/fakeEcommerce'
import { memoryStorage } from '../helpers/memoryStorage'

/**
 * Arrumação da etapa 11, correção 1 do item (a): a tela do Pagamento enquanto acompanha um
 * pagamento (`paying`) e o carrinho relido chega comprado (spec "Telas" 12, 14 e 15). A
 * guarda, o estado e as ações do carrinho, o vigia do carrinho comprado e o estado do
 * checkout são os de verdade; o carrinho é o do provider falso do plugin (o `server` de cada
 * teste diz o que a releitura traz), e o `fetch` falso responde pela rota do Pix aberto e
 * pela do estado da compra. O painel do Pix e o do Cartão têm os arquivos deles
 * (`checkout-pix-{generate,errors,wait}` e `checkout-card-*`, com a guarda falsa).
 */
vi.mock('@payloadcms/plugin-ecommerce/client/react', async () => ({
  useCart: (await import('../helpers/fakeEcommerce')).useFakeCart,
  // A guarda de verdade lê também o carrinho de antes do login (`useGuestCartResume`).
  useEcommerce: (await import('../helpers/fakeEcommerce')).useFakeCart,
}))
// Só compra quem tem conta (D-0036): a conta já entrou.
vi.mock('@/providers/Auth', () => ({
  useAuth: () => ({ user: { id: 9, email: 'cliente@exemplo.com.br' } }),
}))

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }))
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/checkout/pagamento',
}))
vi.mock('@/components/Checkout/useTurnstile', () => ({
  useTurnstile: () => ({
    getToken: async () => ({ token: null, reason: 'failed' }),
    container: { current: null },
  }),
}))

const CONTACT: CheckoutContact = { name: 'Maria da Silva', phone: '11987654321' }
const DELIVERY: CheckoutDelivery = {
  postalCode: '20040020',
  street: 'Avenida Rio Branco',
  number: '156',
  district: 'Centro',
  city: 'Rio de Janeiro',
  state: 'RJ',
}
/** O PAC de R$ 24,90 que a Entrega gravou. */
const PAC = { service: 'pac', seenCents: 2490, minDays: 5, maxDays: 7, chegaAte: '2026-11-26' }

/** O "agora" dos testes: 2 minutos antes de o Pix de teste vencer (relógio falso). */
const NOW = new Date('2026-12-01T18:28:00.000Z')
/** O Pix pendente que a rota do Pix aberto devolve: a tela abre já acompanhando o pagamento. */
const OPEN_PIX = {
  reference: 'ref-pix-1',
  pix: {
    qrCode: '00020126580014BR.GOV.BCB.PIX0136codigo-de-teste',
    qrCodeBase64: 'iVBORw0KGgoAAAANSUhEUg==',
    expiresAt: '2026-12-01T18:30:00.000Z',
    /** O valor que este Pix cobra (2 velas no Pix + PAC), o do nome do QR. */
    totalCents: 7221,
  },
}

/** `quantity` velas (R$ 24,90 cada) numa linha, com `inventory` no estoque. */
const velas = (quantity: number, inventory: number) =>
  cartWith({
    id: 'linha-vela',
    product: { ...product(3, 'Vela de sete dias'), inventory },
    quantity,
  } as unknown as CartItem)

/** As consultas ao estado da compra (`GET /checkout/estado?ref=`), sempre "aguardando". */
const estado = vi.fn<(ref: string) => void>()
/** Os pedidos à rota do Pix aberto: reabrir ao montar e cancelar o QR que não bate mais. */
const openPix = vi.fn<(body: unknown) => void>()
async function fakeFetch(url: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const path = String(url)
  let body: unknown
  if (path === '/checkout/pix-aberto' && init?.method === 'POST') {
    openPix(JSON.parse(String(init.body)))
    body = OPEN_PIX
  } else if (path.startsWith('/checkout/estado?ref=')) {
    estado(decodeURIComponent(path.slice('/checkout/estado?ref='.length)))
    body = { estado: 'aguardando' }
  } else {
    throw new Error(`pedido inesperado: ${path}`)
  }
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

/** Deixa as promessas pendentes (o `fetch`, a releitura do carrinho) terminarem. */
const settle = () => act(async () => void (await vi.advanceTimersByTimeAsync(0)))

/** O `location.replace` do vigia do carrinho comprado (a carga nova do `/carrinho`). */
let leave: ReturnType<typeof vi.fn<(url: string) => void>>

/** A tela com o carrinho de convidado `cart`, já com o Pix reaberto (o código à vista). */
async function renderWaiting(cart: Cart) {
  render(
    <FakeEcommerceProvider initial={cart}>
      <PurchasedCartWatch>
        <CheckoutStateProvider>
          <PaymentStep turnstileSiteKey={TURNSTILE_TEST_SITE_KEY} mercadoPagoPublicKey="" />
        </CheckoutStateProvider>
      </PurchasedCartWatch>
    </FakeEcommerceProvider>,
  )
  await settle()
  expect(screen.getByRole('textbox', { name: 'Código Pix copia e cola' })).toBeTruthy()
}

/** A aba volta a ficar à vista: o carrinho é lido de novo (`useCartActions`) e chega `cart`. */
async function backToTab(cart: Cart) {
  server.mockImplementation(async (action) => {
    if (action === 'refresh') return cart
    throw new Error(`pedido inesperado: ${action}`)
  })
  estado.mockClear()
  await act(async () => void document.dispatchEvent(new Event('visibilitychange')))
  await settle()
  expect(server).toHaveBeenCalledExactlyOnceWith('refresh')
  // A espera do pagamento confere o estado na mesma hora (e segue "aguardando").
  expect(estado).toHaveBeenCalledWith(OPEN_PIX.reference)
}

const text = (element: Element | null | undefined) =>
  (element?.textContent ?? '').replace(/\s+/g, ' ').trim()
const summary = () => screen.getByRole('complementary', { name: 'Resumo do pedido' })
/** "Rótulo valor" de cada linha de valores do resumo do pedido (Subtotal, Entrega, …). */
const summaryValues = () =>
  within(summary())
    .getAllByText(/^(Subtotal|Entrega|Desconto Pix|Total)$/)
    .map((label) =>
      Array.from(label.parentElement!.children)
        .map((child) => text(child))
        .join(' '),
    )
/**
 * Tudo o que a tela mostra e diz de dinheiro: os valores e o texto inteiro do resumo (as
 * linhas, a contagem, o botão do celular), o QR do Pix, as parcelas do Cartão e os anúncios.
 */
const money = () => ({
  values: summaryValues(),
  summary: text(summary()),
  qr: screen.queryByRole('img', { name: /^QR Code do Pix de / })?.getAttribute('alt') ?? null,
  card: text(screen.getByRole('radio', { name: 'Cartão de crédito' }).closest('label')),
  totalAnnounced: text(document.querySelector('[data-slot="checkout-total-announcer"]')),
  pixNotice: text(document.querySelector('[data-slot="pix-notice"]')),
})

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  vi.stubGlobal('sessionStorage', memoryStorage())
  vi.stubGlobal('localStorage', memoryStorage())
  vi.stubGlobal('fetch', fakeFetch)
  leave = vi.fn<(url: string) => void>()
  vi.stubGlobal('location', { replace: leave, pathname: '/checkout/pagamento', search: '' })
  // O carrinho de convidado do navegador (as chaves do plugin) e o que a Entrega gravou.
  localStorage.setItem('cart', '1')
  localStorage.setItem('cart_secret', 'segredo-do-convidado')
  sessionStorage.setItem(
    'checkout',
    JSON.stringify({
      version: 3,
      account: 9,
      email: 'maria@exemplo.com',
      contact: CONTACT,
      delivery: DELIVERY,
      shipping: PAC,
    }),
  )
})

afterEach(() => {
  cleanup()
  // A página "saiu": a guarda da saída (uma vez) de um teste não sobra para o próximo.
  window.dispatchEvent(new Event('pagehide'))
  vi.useRealTimers()
  vi.unstubAllGlobals()
  server.mockReset()
  estado.mockReset()
  openPix.mockReset()
  router.replace.mockReset()
  router.push.mockReset()
})

describe('PaymentStep — a espera do pagamento com o carrinho relido comprado', () => {
  /** 2 velas = R$ 49,80; no Pix, 5% a menos nos produtos (R$ 47,31) + R$ 24,90 do PAC. */
  const PAID = {
    values: [
      'Subtotal R$ 49,80',
      'Entrega Correios PAC R$ 24,90',
      'Desconto Pix −menos R$ 2,49',
      'Total R$ 72,21',
    ],
    qr: expect.stringMatching(/^QR Code do Pix de R\$\s72,21$/),
    // As parcelas da vitrine, sobre o Total com frete (R$ 74,70).
    card: expect.stringMatching(/3x de R\$\s24,90 sem juros/),
    totalAnnounced: '',
    pixNotice: '',
  }

  test.each<[string, number]>([
    // Estoque 3, compra de 2: sobra 1, e a linha de 2 fica acima do estoque.
    ['acima do estoque', 1],
    // A compra levou as últimas 2 unidades.
    ['indisponível', 0],
  ])(
    'a compra baixou o estoque e a linha relida fica %s → o resumo, o Total, o QR e as parcelas seguem os de antes, e nada é anunciado',
    async (_case, left) => {
      await renderWaiting(velas(2, 2 + left))
      const before = money()
      expect(before).toMatchObject(PAID)

      await backToTab({ ...velas(2, left), purchasedAt: '2026-12-01T18:28:30.000Z' })

      expect(money()).toEqual(before)
      // A tela segue pronta, à espera: ninguém sai do lugar.
      expect(document.querySelector('[data-slot="payment-skeleton"]')).toBeNull()
      expect(leave).not.toHaveBeenCalled()
      expect(router.replace).not.toHaveBeenCalled()
    },
  )

  // O controle: só o carrinho comprado fica como estava. Com o código Pix à vista, o
  // carrinho mudado noutra aba (não comprado) segue valendo o de agora, com o anúncio.
  test('o carrinho relido NÃO comprado, com outra quantidade → o resumo e o Total passam a ser os de agora, e o Total novo é anunciado', async () => {
    await renderWaiting(velas(2, 4))
    expect(money()).toMatchObject(PAID)

    await backToTab(velas(3, 4))

    // 3 velas = R$ 74,70; no Pix, R$ 70,97 (o meio centavo sobe) + R$ 24,90 do PAC.
    expect(money()).toMatchObject({
      values: [
        'Subtotal R$ 74,70',
        'Entrega Correios PAC R$ 24,90',
        'Desconto Pix −menos R$ 3,73',
        'Total R$ 95,87',
      ],
      // O QR que cobra o valor de antes sai da tela: nunca dois totais à vista (decisão do
      // dono, 07/12/2026); a mensagem e "Confirmar" no lugar dele.
      qr: null,
      card: expect.stringMatching(/3x de R\$\s33,20 sem juros/),
      totalAnnounced: expect.stringMatching(/^Total: R\$\s95,87$/),
    })
    expect(
      screen.getByText(
        /^O valor dos produtos mudou\. O novo total é R\$\s95,87\. Confira e confirme\.$/,
      ),
    ).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Confirmar' })).toBeTruthy()
    // reabrir ao montar, e o cancelamento do Pix que cobra o total de antes
    expect(openPix).toHaveBeenCalledTimes(2)
    expect(leave).not.toHaveBeenCalled()
    expect(router.replace).not.toHaveBeenCalled()
  })
})
