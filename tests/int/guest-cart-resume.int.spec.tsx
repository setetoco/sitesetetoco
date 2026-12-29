import { StrictMode } from 'react'
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { resetGuestCartResume, useGuestCartResume } from '@/components/Cart/useGuestCartResume'
import { CartJoinWatch, JOIN_NOTICES, resetJoinFailedSaid } from '@/components/Cart/CartJoinWatch'
import {
  JOIN_STARTED_KEY,
  PENDING_JOIN_KEY,
  retryPendingJoins,
} from '@/components/Cart/useJoinGuestCart'
import { memoryStorage } from '../helpers/memoryStorage'

/**
 * A página recarregou (ou fechou) entre o login e a junção do carrinho: a conta abre o checkout
 * já logada, com o carrinho de convidado anotado e ainda por juntar. O checkout espera, junta e
 * só então abre de novo, já com o carrinho da conta; se não consegue, diz e deixa tentar de novo.
 */
const shop = vi.hoisted(() => ({
  clearSession: vi.fn(),
  reload: vi.fn(),
  toastError: vi.fn(),
  /** O carrinho que o provider do plugin mostra. */
  cart: undefined as { id: number; items: unknown[] } | undefined,
}))
vi.mock('@/components/ui/sonner', () => ({ toast: { error: shop.toastError } }))
vi.mock('next/navigation', () => ({ usePathname: () => window.location.pathname }))
vi.mock('@/providers/Auth', () => ({ useAuth: () => ({ user: undefined }) }))
vi.mock('@payloadcms/plugin-ecommerce/client/react', () => ({
  useEcommerce: () => ({ clearSession: shop.clearSession, cart: shop.cart }),
}))
vi.mock('@/components/Cart/useJoinGuestCart', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/Cart/useJoinGuestCart')>()),
  reloadTo: shop.reload,
}))

type Account = { id: number; roles?: ('admin' | 'customer')[] | null } | null | undefined
const ANA: Account = { id: 9, roles: ['customer'] }
let fetchMock: ReturnType<typeof vi.fn>
const answer = (status: number, body: unknown = {}) =>
  fetchMock.mockImplementation(async () => new Response(JSON.stringify(body), { status }))
const note = (cartID = '41', secret = 's41') =>
  localStorage.setItem(JOIN_STARTED_KEY, JSON.stringify({ cartID, secret, savedAt: Date.now() }))
const sent = () => fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body))

type Props = { account: Account; signedInHere: boolean }
type Resume = ReturnType<typeof useGuestCartResume>
/**
 * O hook numa tela, no StrictMode (o `next dev`): os efeitos rodam duas vezes ao montar. Pelo
 * `render`: o `renderHook` com o StrictMode por fora não repete os efeitos.
 */
function open(account: Account, signedInHere = false) {
  const result: { current: Resume } = {
    current: { state: 'none', retrying: false, retry: () => {} },
  }
  function Screen(props: Props) {
    const resume = useGuestCartResume(props.account, props.signedInHere)
    result.current = resume
    return null
  }
  const page = (props: Props) => (
    <StrictMode>
      <Screen {...props} />
    </StrictMode>
  )
  const view = render(page({ account, signedInHere }))
  return {
    result,
    rerender: (props: Props) => view.rerender(page(props)),
    unmount: () => view.unmount(),
  }
}

beforeEach(() => {
  shop.clearSession.mockReset()
  shop.reload.mockReset()
  shop.toastError.mockReset()
  shop.cart = undefined
  resetGuestCartResume()
  resetJoinFailedSaid()
  vi.stubGlobal('localStorage', memoryStorage())
  vi.stubGlobal('sessionStorage', memoryStorage())
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  window.history.replaceState(null, '', '/checkout/entrega?origem=carrinho')
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

describe('checkout aberto com a conta e um carrinho de convidado ainda por juntar', () => {
  test('espera, junta o anotado e abre a mesma página de novo, com o aviso da junção', async () => {
    note()
    answer(200, { ok: true, cartID: 7, adjusted: false })
    const { result, rerender } = open(ANA)
    expect(result.current.state).toBe('joining')
    await waitFor(() => expect(shop.reload).toHaveBeenCalledTimes(1))
    expect(shop.reload).toHaveBeenCalledWith('/checkout/entrega?origem=carrinho')
    // Um pedido só, mesmo com a tela montada duas vezes (StrictMode).
    expect(sent()).toEqual([{ cartID: '41', secret: 's41' }])
    // O provider esquece o carrinho do aparelho antes da carga nova, que lê o da conta.
    expect(shop.clearSession).toHaveBeenCalledTimes(1)
    expect(shop.clearSession.mock.invocationCallOrder[0]).toBeLessThan(
      shop.reload.mock.invocationCallOrder[0]!,
    )
    expect(sessionStorage.getItem('cart_join_notice')).toBe('joined')
    expect(localStorage.getItem(JOIN_STARTED_KEY)).toBeNull()
    // Até a página sair, a etapa não abre, mesmo desenhada de novo já sem a anotação.
    rerender({ account: ANA, signedInHere: false })
    expect(result.current.state).toBe('joining')
  })

  test.each([
    [200, { ok: true, cartID: 7, adjusted: true }, 'adjusted'],
    [409, { error: 'x' }, 'refused'],
    // A junção já tinha chegado ao servidor antes da recarga: nada a dizer.
    [404, { error: 'x' }, null],
  ])(
    'a rota responde %s: a página abre de novo com o aviso certo',
    async (status, body, notice) => {
      note()
      answer(status, body)
      open(ANA)
      await waitFor(() => expect(shop.reload).toHaveBeenCalledTimes(1))
      expect(shop.clearSession).toHaveBeenCalledTimes(1)
      expect(sessionStorage.getItem('cart_join_notice')).toBe(notice)
    },
  )

  test('a sessão ainda conferida: espera, sem ir ao servidor; com a conta, junta', async () => {
    note()
    answer(200, { ok: true, cartID: 7, adjusted: false })
    const { result, rerender } = open(undefined)
    expect(result.current.state).toBe('joining')
    expect(fetchMock).not.toHaveBeenCalled()
    rerender({ account: ANA, signedInHere: false })
    await waitFor(() => expect(shop.reload).toHaveBeenCalledTimes(1))
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  // A conta não tem itens seus no aparelho: ele segue no carrinho de convidado (que o pagamento
  // recusaria, "Este carrinho não é o da sua conta"), ou ficou sem carrinho (a entrada que falhou
  // o tirou). A etapa não abre, e nada manda ao carrinho vazio.
  test.each([
    ['ainda está no carrinho de convidado', { id: 41, items: [{}] }],
    ['está sem carrinho', undefined],
    ['mostra o carrinho da conta, vazio', { id: 7, items: [] }],
  ])(
    'não conseguiu juntar, e o aparelho %s: diz que falhou, sem esquecer o carrinho nem sair da página; "Tentar de novo" junta',
    async (_name, cart) => {
      note()
      shop.cart = cart
      answer(503)
      const { result } = open(ANA)
      await waitFor(() => expect(result.current.state).toBe('failed'))
      expect(result.current.retrying).toBe(false)
      expect(shop.clearSession).not.toHaveBeenCalled()
      expect(shop.reload).not.toHaveBeenCalled()
      expect(shop.toastError).not.toHaveBeenCalled()
      expect(localStorage.getItem(JOIN_STARTED_KEY)).not.toBeNull()
      answer(200, { ok: true, cartID: 7, adjusted: false })
      act(() => result.current.retry())
      // A tela da falha fica no lugar enquanto tenta (o foco não sai do botão).
      expect(result.current).toMatchObject({ state: 'failed', retrying: true })
      await waitFor(() => expect(shop.reload).toHaveBeenCalledTimes(1))
      expect(result.current).toMatchObject({ state: 'joining', retrying: false })
      expect(fetchMock).toHaveBeenCalledTimes(2)
      expect(localStorage.getItem(PENDING_JOIN_KEY)).toBeNull()
    },
  )

  test('"Tentar de novo" que falha de novo: continua na falha, já sem tentar', async () => {
    note()
    answer(503)
    const { result } = open(ANA)
    await waitFor(() => expect(result.current.state).toBe('failed'))
    act(() => result.current.retry())
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(result.current).toMatchObject({ state: 'failed', retrying: false }))
    expect(shop.reload).not.toHaveBeenCalled()
    // Sozinha, a tela não pergunta de novo.
    await retryPendingJoins(1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  // O aparelho já mostra o carrinho da conta, com itens: a compra dele não depende da junção, e
  // a rota fora do ar não pode travar o checkout.
  test('não conseguiu juntar, e o aparelho mostra o carrinho da conta, com itens: avisa uma vez, a etapa abre e a anotação fica para a próxima carga', async () => {
    note()
    shop.cart = { id: 7, items: [{}] }
    answer(503)
    const { result, rerender } = open(ANA)
    expect(result.current.state).toBe('joining')
    await waitFor(() => expect(result.current.state).toBe('none'))
    expect(shop.toastError).toHaveBeenCalledExactlyOnceWith(JOIN_NOTICES.failed)
    expect(shop.clearSession).not.toHaveBeenCalled()
    expect(shop.reload).not.toHaveBeenCalled()
    expect(localStorage.getItem(JOIN_STARTED_KEY)).not.toBeNull()
    rerender({ account: ANA, signedInHere: false })
    await retryPendingJoins(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(result.current.state).toBe('none')
    expect(shop.toastError).toHaveBeenCalledTimes(1)
  })

  test('a falha chega antes de o provider trocar o carrinho do aparelho pelo da conta: a tela da falha dá lugar à etapa quando ele chega', async () => {
    note()
    shop.cart = { id: 41, items: [{}] }
    answer(503)
    const { result, rerender } = open(ANA)
    await waitFor(() => expect(result.current.state).toBe('failed'))
    shop.cart = { id: 7, items: [{}] }
    rerender({ account: ANA, signedInHere: false })
    expect(result.current.state).toBe('none')
    await waitFor(() =>
      expect(shop.toastError).toHaveBeenCalledExactlyOnceWith(JOIN_NOTICES.failed),
    )
  })

  // A junção em andamento pode concluir e pedir a página nova: a etapa não abre no meio dela.
  test('o provider troca o carrinho pelo da conta com o "Tentar de novo" ainda correndo: a tela da falha fica até a resposta', async () => {
    note()
    shop.cart = { id: 41, items: [{}] }
    answer(503)
    const { result, rerender } = open(ANA)
    await waitFor(() => expect(result.current.state).toBe('failed'))
    let respond: (response: Response) => void = () => {}
    fetchMock.mockImplementation(() => new Promise<Response>((resolve) => (respond = resolve)))
    act(() => result.current.retry())
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    shop.cart = { id: 7, items: [{}] }
    rerender({ account: ANA, signedInHere: false })
    expect(result.current).toMatchObject({ state: 'failed', retrying: true })
    expect(shop.toastError).not.toHaveBeenCalled()
    // Falhou de novo: aí sim a etapa abre com o carrinho da conta, com o aviso.
    await act(async () => respond(new Response('{}', { status: 503 })))
    await waitFor(() => expect(result.current).toMatchObject({ state: 'none', retrying: false }))
    await waitFor(() =>
      expect(shop.toastError).toHaveBeenCalledExactlyOnceWith(JOIN_NOTICES.failed),
    )
  })

  test('a página logo depois da entrada já disse que a junção falhou: a etapa que abre sem juntar não repete o aviso', async () => {
    note()
    shop.cart = { id: 7, items: [{}] }
    sessionStorage.setItem('cart_join_notice', 'failed')
    render(<CartJoinWatch />)
    await waitFor(() => expect(shop.toastError).toHaveBeenCalledTimes(1))
    answer(503)
    const { result } = open(ANA)
    await waitFor(() => expect(result.current.state).toBe('none'))
    await retryPendingJoins(1)
    expect(shop.toastError).toHaveBeenCalledTimes(1)
  })

  // Outra junção guardada da conta falhou, mas a do carrinho anotado entrou: o carrinho da conta
  // mudou no servidor, e a etapa não pode abrir com o que o aparelho leu antes.
  test('uma junção guardada falha e a anotada entra: a página abre de novo, com o aviso do que entrou', async () => {
    note()
    localStorage.setItem(
      PENDING_JOIN_KEY,
      JSON.stringify([{ cartID: '12', secret: 's12', userID: '9', savedAt: Date.now() }]),
    )
    fetchMock.mockImplementation(async (_url, init) =>
      JSON.parse(init.body).cartID === '12'
        ? new Response('{}', { status: 503 })
        : new Response(JSON.stringify({ ok: true, cartID: 7, adjusted: false })),
    )
    open(ANA)
    await waitFor(() => expect(shop.reload).toHaveBeenCalledTimes(1))
    expect(shop.clearSession).toHaveBeenCalledTimes(1)
    expect(sessionStorage.getItem('cart_join_notice')).toBe('joined')
  })
})

/**
 * Juntar com a etapa aberta mudaria o que está sendo comprado (o frete já escolhido, o CPF que
 * só vive na memória): depois de a 1ª etapa da carga abrir, nenhuma outra retoma.
 */
describe('só antes de a 1ª etapa da carga abrir', () => {
  test('a Entrega abriu sem conseguir juntar: o Pagamento, montado depois na mesma carga, não espera nem pergunta', async () => {
    note()
    shop.cart = { id: 7, items: [{}] }
    answer(503)
    const delivery = open(ANA)
    await waitFor(() => expect(delivery.result.current.state).toBe('none'))
    delivery.unmount()
    answer(200, { ok: true, cartID: 7, adjusted: false })
    const payment = open(ANA)
    expect(payment.result.current.state).toBe('none')
    await retryPendingJoins(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(shop.reload).not.toHaveBeenCalled()
  })

  test('a anotação que nasce com a etapa já aberta (outra aba pediu a entrada): a etapa segue aberta', async () => {
    const { result, rerender } = open(ANA)
    expect(result.current.state).toBe('none')
    await waitFor(() => undefined)
    note()
    rerender({ account: ANA, signedInHere: false })
    expect(result.current.state).toBe('none')
    await retryPendingJoins(1)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('quem entrou pelo bloco da conta, saiu da Entrega e voltou na mesma carga: a 2ª guarda não junta por cima da entrada', async () => {
    note()
    const first = open(null)
    await waitFor(() => undefined)
    first.rerender({ account: ANA, signedInHere: true })
    first.unmount()
    const second = open(ANA)
    expect(second.result.current.state).toBe('none')
    await retryPendingJoins(1)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('com a sessão ainda conferida, a etapa não abriu: a conta que chega depois ainda retoma', async () => {
    const { result, rerender } = open(undefined)
    expect(result.current.state).toBe('none')
    await waitFor(() => undefined)
    note()
    answer(200, { ok: true, cartID: 7, adjusted: false })
    rerender({ account: ANA, signedInHere: false })
    expect(result.current.state).toBe('joining')
    await waitFor(() => expect(shop.reload).toHaveBeenCalledTimes(1))
  })
})

describe('quando o checkout não retoma nada', () => {
  test('sem anotação: abre direto', () => {
    const { result } = open(ANA)
    expect(result.current.state).toBe('none')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('sem conta: a anotação espera a entrada, que é quem junta', () => {
    note()
    const { result } = open(null)
    expect(result.current.state).toBe('none')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('a conta entrou nesta carga (o bloco da conta): quem junta é a entrada, nunca os dois', () => {
    note()
    const { result, rerender } = open(null)
    rerender({ account: ANA, signedInHere: true })
    expect(result.current.state).toBe('none')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('o admin não compra: nada é juntado, e a anotação sai', async () => {
    note()
    const { result } = open({ id: 1, roles: ['admin'] })
    expect(result.current.state).toBe('none')
    await waitFor(() => expect(localStorage.getItem(JOIN_STARTED_KEY)).toBeNull())
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
