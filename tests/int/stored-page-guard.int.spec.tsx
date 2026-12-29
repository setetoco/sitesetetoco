import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import {
  forgetSignOut,
  lastSignOut,
  markSignOut,
  noteAccountChange,
  signOutRequest,
} from '@/components/Account/signOutRequest'
import { PENDING_SIGN_UP_KEY } from '@/components/Account/pendingSignUp'
import { requestSignOut } from '@/components/Account/useSignOut'
import { readSaved } from '@/components/Cart/useShippingQuote'
import {
  readDeliveryDraft,
  writeDeliveryDraft,
} from '@/components/Checkout/DeliveryForm/deliveryDraft'
import { AuthProvider, useAuth } from '@/providers/Auth'
import { PageOwner } from '@/providers/Auth/PageOwner'
import { usePageBusy, useWatchedPurchase } from '@/providers/Auth/pageBusy'
import { memoryStorage } from '../helpers/memoryStorage'

/**
 * O "Voltar" depois de sair da conta: o navegador guarda a página inteira na memória e a devolve
 * como estava. A página que mostrou uma conta se esconde antes de ser guardada; na volta, só
 * reaparece se o servidor confirma a mesma conta. Senão, recarrega, ainda escondida.
 */
const ANA = { id: 1, email: 'ana@exemplo.com' }
const BIA = { id: 2, email: 'bia@exemplo.com' }

const place = {
  pathname: '/carrinho',
  reload: vi.fn(),
  replace: vi.fn<(url: string) => void>(),
  assign: vi.fn(),
}
let me: () => Promise<Response>
const answer = (user: unknown, status = 200) => new Response(JSON.stringify({ user }), { status })

beforeEach(() => {
  place.pathname = '/carrinho'
  place.reload.mockReset()
  place.replace.mockReset()
  forgetSignOut()
  vi.stubGlobal('location', place)
  vi.stubGlobal('sessionStorage', memoryStorage())
  vi.stubGlobal('localStorage', memoryStorage())
  vi.stubGlobal(
    'fetch',
    vi.fn(() => me()),
  )
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.documentElement.removeAttribute('style')
})

const hidden = () => document.documentElement.style.visibility === 'hidden'
/** O que esconde a página, no `<html>`. */
const style = () => document.documentElement.getAttribute('style') ?? ''
const event = (type: string, persisted: boolean) =>
  Object.assign(new Event(type), { persisted }) as PageTransitionEvent
/** "Voltar" para outra tela da mesma página: o Next guarda a tela no `state`. */
const traverse = () => new PopStateEvent('popstate', { state: { __NA: true } })
const store = () => act(async () => void window.dispatchEvent(event('pagehide', true)))
const back = () => act(async () => void window.dispatchEvent(event('pageshow', true)))

/** Uma conta entrou, saiu (`left`) ou perdeu a sessão em outra aba: a marca muda, e o navegador avisa esta. */
const change = ({ left = false } = {}) =>
  act(async () => {
    noteAccountChange({ left })
    window.dispatchEvent(new StorageEvent('storage', { key: 'conta_trocas' }))
  })

function Who() {
  const { user, login, logout } = useAuth()
  return (
    <>
      <button type="button" onClick={() => void logout()}>
        {user === undefined ? 'conferindo' : (user?.email ?? 'ninguém')}
      </button>
      <button type="button" onClick={() => void login({ email: ANA.email, password: 'x' })}>
        Entrar
      </button>
    </>
  )
}
async function open(user: unknown) {
  me = async () => answer(user)
  render(
    <AuthProvider>
      <Who />
    </AuthProvider>,
  )
  await screen.findByText((user as typeof ANA | null)?.email ?? 'ninguém')
  // Os efeitos do React depois do desenho: é neles que a proteção fica sabendo da conta.
  await act(async () => {})
}

describe('a página que mostrou uma conta', () => {
  test('some antes de ser guardada; a mesma conta na volta: reaparece, sem recarregar', async () => {
    await open(ANA)
    expect(hidden()).toBe(false)
    await store()
    expect(hidden()).toBe(true)
    await back()
    expect(style()).toBe('')
    expect(place.reload).not.toHaveBeenCalled()
  })

  // Com menos movimento no aparelho, o CSS põe `transition-duration` em tudo, e a `visibility` herdada
  // passa por ela, um nível por vez: medido no Firefox em 25/12/2026, 2 quadros à vista na volta.
  test('some de uma vez, sem transição', async () => {
    await open(ANA)
    await store()
    const { style: root } = document.documentElement
    expect([root.opacity, root.getPropertyValue('transition')]).toEqual(['0', 'none'])
    expect(root.getPropertyPriority('transition')).toBe('important')
  })

  // Escondido, o navegador tira o foco: quem usa o teclado recomeçaria do topo.
  test('a mesma conta na volta: o foco fica onde estava, sem rolar a página', async () => {
    await open(ANA)
    const button = screen.getByRole('button', { name: ANA.email })
    button.focus()
    await store()
    button.blur()
    const focus = vi.spyOn(button, 'focus')
    await back()
    expect(document.activeElement).toBe(button)
    expect(focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true })
  })

  test.each([
    ['saiu', async () => answer(null)],
    ['outra conta', async () => answer(BIA)],
    ['limite (429)', async () => answer(ANA, 429)],
    ['servidor fora (503)', async () => answer(null, 503)],
    ['rede fora', async () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('na volta, %s: recarrega, e nunca reaparece', async (_, reply) => {
    await open(ANA)
    await store()
    me = reply
    await back()
    expect(place.reload).toHaveBeenCalledTimes(1)
    expect(hidden()).toBe(true)
  })

  test('enquanto o servidor não responde, segue escondida; sem resposta, recarrega', async () => {
    await open(ANA)
    await store()
    vi.useFakeTimers()
    try {
      vi.mocked(fetch).mockImplementation(
        (_, init) =>
          new Promise((_, reject) =>
            init!.signal!.addEventListener('abort', () => reject(new Error('abort'))),
          ),
      )
      await back()
      await act(async () => vi.advanceTimersByTimeAsync(7_000))
      expect(hidden()).toBe(true)
      expect(place.reload).not.toHaveBeenCalled()
      await act(async () => vi.advanceTimersByTimeAsync(1_000))
      expect(place.reload).toHaveBeenCalledTimes(1)
      expect(hidden()).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  // O React não mostra mais a conta, mas o Next ainda guarda as telas dela nesta página.
  test('saiu nesta mesma página: também some e recarrega, sem perguntar', async () => {
    await open(ANA)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ status: 'signedOut' }))),
    )
    await act(async () => screen.getByRole('button', { name: ANA.email }).click())
    expect(screen.getByText('ninguém')).toBeTruthy()
    vi.mocked(fetch).mockClear()
    await store()
    expect(hidden()).toBe(true)
    await back()
    expect(place.reload).toHaveBeenCalledTimes(1)
    expect(fetch).not.toHaveBeenCalled()
  })

  // A resposta da 1ª volta chega quando a página já foi guardada de novo: não vale para a 2ª.
  test('a resposta velha não mostra a página guardada outra vez', async () => {
    await open(ANA)
    await store()
    let first = (_: Response) => {}
    me = () => new Promise((resolve) => (first = resolve))
    await back()
    await store()
    await act(async () => first(answer(ANA)))
    expect(hidden()).toBe(true)
    me = async () => answer(null)
    await back()
    expect(hidden()).toBe(true)
    expect(place.reload).toHaveBeenCalledTimes(1)
  })
})

test('saiu da página antes de saber quem está logado: some, e na volta recarrega', async () => {
  me = () => new Promise(() => {})
  render(
    <AuthProvider>
      <Who />
    </AuthProvider>,
  )
  await store()
  expect(hidden()).toBe(true)
  await back()
  expect(place.reload).toHaveBeenCalledTimes(1)
})

// 2 abas: a outra pediu para sair, e o servidor trouxe esta à /logout pelo roteador, sem carga nova. O
// pedido já se cumpriu, mas o Next ainda tem as telas da conta na memória.
test('a conta saiu nesta página: o "Voltar" entre as telas dela some e recarrega', async () => {
  await open(ANA)
  await act(async () => void window.dispatchEvent(traverse()))
  expect(place.reload, 'com a conta aberta').not.toHaveBeenCalled()
  me = async () => new Response(JSON.stringify({ status: 'signedOut' }))
  await act(async () => screen.getByRole('button', { name: ANA.email }).click())
  expect(screen.getByText('ninguém')).toBeTruthy()
  await act(async () => void window.dispatchEvent(traverse()))
  expect(hidden()).toBe(true)
  expect(place.reload).toHaveBeenCalledTimes(1)
})

// O link "Ir para o conteúdo" (`#conteudo`) também dispara `popstate`, sem `state`: não é outra tela.
test('a conta saiu nesta página: um link com # não a recarrega', async () => {
  await open(ANA)
  me = async () => new Response(JSON.stringify({ status: 'signedOut' }))
  await act(async () => screen.getByRole('button', { name: ANA.email }).click())
  await act(async () => void window.dispatchEvent(new PopStateEvent('popstate', { state: null })))
  expect(hidden()).toBe(false)
  expect(place.reload).not.toHaveBeenCalled()
})

// O servidor já respondeu, e o React ainda não desenhou: a página é guardada bem aí.
test('guardada entre a resposta e o desenho: some', async () => {
  let body = (_: unknown) => {}
  me = async () => ({ ok: true, json: () => new Promise((resolve) => (body = resolve)) }) as never
  render(
    <AuthProvider>
      <Who />
    </AuthProvider>,
  )
  await act(async () => {})
  body({ user: ANA })
  for (let i = 0; i < 5; i++) await Promise.resolve()
  expect(screen.queryByText('conferindo'), 'ainda sem o desenho').toBeTruthy()
  window.dispatchEvent(event('pagehide', true))
  expect(hidden()).toBe(true)
  await act(async () => {})
})

/** Internet ruim: nenhuma leitura da conta deu certo nesta aba. */
async function openWithoutAnswer(status: number) {
  vi.useFakeTimers()
  try {
    me = async () => answer(null, status)
    render(
      <AuthProvider>
        <Who />
      </AuthProvider>,
    )
    await act(async () => vi.advanceTimersByTimeAsync(10_000))
    expect(screen.getByText('ninguém')).toBeTruthy()
  } finally {
    vi.useRealTimers()
  }
}

// Depois das novas tentativas a tela trata como visitante, mas ninguém confirmou: o carrinho da conta,
// que o plugin lê à parte, pode estar nela.
test('nunca soube quem está logado (o servidor falhou sempre): some, e na volta recarrega', async () => {
  await openWithoutAnswer(503)
  await store()
  expect(hidden()).toBe(true)
  await back()
  expect(place.reload).toHaveBeenCalledTimes(1)
})

// A página já aberta nesta aba, e a conta que sai ou troca em outra (P-2075): o navegador avisa pela marca
// do `localStorage`.
describe('a conta saiu ou trocou em outra aba', () => {
  const otherTab = () => change({ left: true })
  const CHECKOUT = JSON.stringify({
    version: 3,
    account: ANA.id,
    email: ANA.email,
    contact: null,
    delivery: null,
    shipping: null,
  })
  beforeEach(() => sessionStorage.setItem('checkout', CHECKOUT))

  test('saiu: some na hora, o checkout guardado sai, e recarrega ainda escondida', async () => {
    await open(ANA)
    let reply = (_: Response) => {}
    me = () => new Promise((resolve) => (reply = resolve))
    await otherTab()
    expect(hidden()).toBe(true)
    expect(place.reload).not.toHaveBeenCalled()
    await act(async () => reply(answer(null)))
    expect(place.reload).toHaveBeenCalledTimes(1)
    expect(hidden()).toBe(true)
    expect(sessionStorage.getItem('checkout')).toBeNull()
  })

  test('entrou outra conta: some e recarrega, sem o checkout da primeira', async () => {
    await open(ANA)
    me = async () => answer(BIA)
    await otherTab()
    expect(place.reload).toHaveBeenCalledTimes(1)
    expect(hidden()).toBe(true)
    expect(sessionStorage.getItem('checkout')).toBeNull()
  })

  test('a mesma conta entrou de novo: reaparece como estava, com o foco', async () => {
    await open(ANA)
    const button = screen.getByRole('button', { name: ANA.email })
    button.focus()
    await otherTab()
    expect(style()).toBe('')
    expect(document.activeElement).toBe(button)
    expect(place.reload).not.toHaveBeenCalled()
    expect(sessionStorage.getItem('checkout')).toBe(CHECKOUT)
  })

  test('o servidor não diz (503): recarrega escondida, e o checkout fica', async () => {
    await open(ANA)
    me = async () => answer(null, 503)
    await otherTab()
    expect(place.reload).toHaveBeenCalledTimes(1)
    expect(sessionStorage.getItem('checkout')).toBe(CHECKOUT)
  })

  // A página pode ter vindo do servidor já com os dados da conta, e só o navegador não conseguiu lê-la.
  describe('com a internet ruim nesta aba', () => {
    beforeEach(() => {
      writeDeliveryDraft(ANA.id, { street: 'Rua das Flores' })
    })

    test('a conta saiu: some na hora, o que foi digitado sai, e recarrega ainda escondida', async () => {
      await openWithoutAnswer(429)
      me = async () => answer(null)
      await otherTab()
      expect(hidden()).toBe(true)
      expect(place.reload).toHaveBeenCalledTimes(1)
      expect(sessionStorage.getItem('checkout')).toBeNull()
      expect(readDeliveryDraft(ANA.id)).toBeNull()
    })

    test('ninguém saiu: a página segue à vista, sem recarregar nem perguntar de novo', async () => {
      await openWithoutAnswer(429)
      vi.mocked(fetch).mockClear()
      await act(
        async () => void window.dispatchEvent(new StorageEvent('storage', { key: 'frete' })),
      )
      expect(hidden()).toBe(false)
      expect(place.reload).not.toHaveBeenCalled()
      expect(fetch).not.toHaveBeenCalled()
      expect(readDeliveryDraft(ANA.id)).toEqual({ street: 'Rua das Flores' })
    })

    test('a mesma conta entrou em outra aba: recarrega já com ela, e o que digitou fica', async () => {
      await openWithoutAnswer(429)
      me = async () => answer(ANA)
      await otherTab()
      expect(place.reload).toHaveBeenCalledTimes(1)
      expect(sessionStorage.getItem('checkout')).toBe(CHECKOUT)
      expect(readDeliveryDraft(ANA.id)).toEqual({ street: 'Rua das Flores' })
    })

    test('a 1ª leitura responde só no meio da pergunta: o que a própria conta digitou fica', async () => {
      const replies: ((response: Response) => void)[] = []
      me = () => new Promise((resolve) => replies.push(resolve))
      render(
        <AuthProvider>
          <Who />
        </AuthProvider>,
      )
      await otherTab()
      expect(replies).toHaveLength(2)
      // A leitura da abertura saiu antes de a conta entrar na outra aba.
      await act(async () => replies[0]!(answer(null)))
      await act(async () => replies[1]!(answer(ANA)))
      expect(place.reload).toHaveBeenCalledTimes(1)
      expect(sessionStorage.getItem('checkout')).toBe(CHECKOUT)
      expect(readDeliveryDraft(ANA.id)).toEqual({ street: 'Rua das Flores' })
    })

    test('a pergunta depois da saída também falha: some e recarrega, ainda escondida', async () => {
      await openWithoutAnswer(429)
      await otherTab()
      expect(hidden()).toBe(true)
      expect(place.reload).toHaveBeenCalledTimes(1)
    })

    test('entrou outra conta: recarrega, sem nada da primeira', async () => {
      await openWithoutAnswer(429)
      me = async () => answer(BIA)
      await otherTab()
      expect(hidden()).toBe(true)
      expect(place.reload).toHaveBeenCalledTimes(1)
      expect(sessionStorage.getItem('checkout')).toBeNull()
      expect(readDeliveryDraft(ANA.id)).toBeNull()
    })
  })

  // Recarregar agora levaria esta aba à /logout, e o pedido de sair dela poderia tirar quem já entrou de novo.
  test('com a saída ainda no ar: escondida, só pergunta quando ela termina', async () => {
    await open(ANA)
    vi.mocked(fetch).mockClear()
    markSignOut('conta')
    vi.useFakeTimers()
    try {
      await otherTab()
      await act(async () => vi.advanceTimersByTimeAsync(3_000))
      expect(hidden()).toBe(true)
      expect(fetch).not.toHaveBeenCalled()
      forgetSignOut()
      me = async () => answer(null)
      await act(async () => vi.advanceTimersByTimeAsync(1_000))
      expect(place.reload).toHaveBeenCalledTimes(1)
      expect(place.replace).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  // A outra aba fechou no meio da saída: ninguém mais fecha o pedido, e esta não pode ficar em branco.
  test('a saída da outra aba não termina → esta a conclui na /logout', async () => {
    await open(ANA)
    markSignOut('conta')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    try {
      await otherTab()
      await act(async () => vi.advanceTimersByTimeAsync(10_000))
      expect(place.replace).not.toHaveBeenCalled()
      await act(async () => vi.advanceTimersByTimeAsync(2_000))
      expect(place.replace).toHaveBeenCalledExactlyOnceWith('/logout')
    } finally {
      vi.useRealTimers()
    }
  })

  // A cliente pode já ter pago: o login a leva de volta à compra (D-0093).
  test('com uma tentativa acompanhada na tela: a conta saiu → a Confirmação dela; outra conta → recarrega', async () => {
    const Watching = () => (useWatchedPurchase('ref-1'), null)
    const page = () =>
      render(
        <AuthProvider>
          <Who />
          <Watching />
        </AuthProvider>,
      )
    for (const [reply, calls] of [
      [null, [['/checkout/confirmacao/ref-1']]],
      [BIA, []],
    ] as const) {
      place.replace.mockReset()
      place.reload.mockReset()
      me = async () => answer(ANA)
      page()
      await screen.findByText(ANA.email)
      await act(async () => {})
      me = async () => answer(reply)
      await otherTab()
      expect(place.replace.mock.calls).toEqual(calls)
      expect(place.reload).toHaveBeenCalledTimes(calls.length ? 0 : 1)
      cleanup()
      document.documentElement.removeAttribute('style')
    }
  })

  test('a recarga cancelada (Esc) → tenta de novo, sem mostrar a página', async () => {
    await open(ANA)
    me = async () => answer(null)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    try {
      await otherTab()
      expect(place.reload).toHaveBeenCalledTimes(1)
      await act(async () => vi.advanceTimersByTimeAsync(30_000))
      expect(place.reload).toHaveBeenCalledTimes(2)
      // Cada vez mais espaçado: numa internet muito lenta, pedir de novo recomeça a carga.
      await act(async () => vi.advanceTimersByTimeAsync(59_000))
      expect(place.reload).toHaveBeenCalledTimes(2)
      await act(async () => vi.advanceTimersByTimeAsync(1_000))
      expect(place.reload).toHaveBeenCalledTimes(3)
      expect(hidden()).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  test('outra marca do aparelho: nada muda', async () => {
    await open(ANA)
    vi.mocked(fetch).mockClear()
    await act(async () => void window.dispatchEvent(new StorageEvent('storage', { key: 'frete' })))
    expect(hidden()).toBe(false)
    expect(fetch).not.toHaveBeenCalled()
    expect(place.reload).not.toHaveBeenCalled()
  })

  // Recarregar no meio perderia a resposta do "Pagar" ou a página do banco.
  test('com um pagamento em envio ou a página do banco aberta: espera acabar, e só então some', async () => {
    const Paying = ({ busy }: { busy: boolean }) => (usePageBusy(busy), null)
    me = async () => answer(ANA)
    const page = (busy: boolean) => (
      <AuthProvider>
        <Who />
        <Paying busy={busy} />
      </AuthProvider>
    )
    const { rerender } = render(page(true))
    await screen.findByText(ANA.email)
    await act(async () => {})
    me = async () => answer(null)
    vi.mocked(fetch).mockClear()
    await otherTab()
    expect(hidden()).toBe(false)
    expect(fetch).not.toHaveBeenCalled()
    await act(async () => rerender(page(false)))
    expect(hidden()).toBe(true)
    expect(place.reload).toHaveBeenCalledTimes(1)
  })

  test.each([
    ['esta ainda mostrava a conta', false],
    ['esta também já tinha pedido o login', true],
  ])('a sessão só venceu, e %s: recarrega, e o que foi digitado fica', async (_, asked) => {
    const Expire = () => {
      const { setUser } = useAuth()
      return (
        <button type="button" onClick={() => setUser(null)}>
          Pede o login
        </button>
      )
    }
    me = async () => answer(ANA)
    render(
      <AuthProvider>
        <Who />
        <Expire />
      </AuthProvider>,
    )
    await screen.findByText(ANA.email)
    await act(async () => {})
    writeDeliveryDraft(ANA.id, { street: 'Rua das Flores' })
    if (asked) await act(async () => screen.getByRole('button', { name: 'Pede o login' }).click())
    me = async () => answer(null)
    await change()
    expect(hidden()).toBe(true)
    expect(place.reload).toHaveBeenCalledTimes(1)
    expect(sessionStorage.getItem('checkout')).toBe(CHECKOUT)
    expect(readDeliveryDraft(ANA.id)).toEqual({ street: 'Rua das Flores' })
  })

  // A resposta do pagamento já pede o login (`useAskLogin`) antes de a página ficar livre.
  test('a conta sai com um pagamento em envio, e a resposta pede o login: o checkout guardado sai', async () => {
    const Paying = ({ busy }: { busy: boolean }) => {
      const { setUser } = useAuth()
      usePageBusy(busy)
      return (
        <button type="button" onClick={() => setUser(null)}>
          Pede o login
        </button>
      )
    }
    me = async () => answer(ANA)
    const page = (busy: boolean) => (
      <AuthProvider>
        <Who />
        <Paying busy={busy} />
      </AuthProvider>
    )
    const { rerender } = render(page(true))
    await screen.findByText(ANA.email)
    await act(async () => {})
    me = async () => answer(null)
    await otherTab()
    await act(async () => screen.getByRole('button', { name: 'Pede o login' }).click())
    await act(async () => rerender(page(false)))
    expect(hidden()).toBe(true)
    expect(place.reload).toHaveBeenCalledTimes(1)
    expect(sessionStorage.getItem('checkout')).toBeNull()
  })

  // Do envio à página do banco, uma peça da tela solta e a outra segura no mesmo desenho.
  test('o pagamento passa do envio à página do banco: não recarrega no meio', async () => {
    const Paying = ({ busy }: { busy: boolean }) => (usePageBusy(busy), null)
    me = async () => answer(ANA)
    const page = (bank: boolean) => (
      <AuthProvider>
        <Who />
        <Paying busy={!bank} />
        {bank ? <Paying busy /> : null}
      </AuthProvider>
    )
    const { rerender } = render(page(false))
    await screen.findByText(ANA.email)
    await act(async () => {})
    me = async () => answer(null)
    await otherTab()
    await act(async () => rerender(page(true)))
    expect(hidden()).toBe(false)
    expect(place.reload).not.toHaveBeenCalled()
  })

  test('acabou o pagamento, e nenhuma conta trocou: nada muda', async () => {
    const Paying = ({ busy }: { busy: boolean }) => (usePageBusy(busy), null)
    const { rerender } = render(<Paying busy />)
    await open(ANA)
    vi.mocked(fetch).mockClear()
    await act(async () => rerender(<Paying busy={false} />))
    expect(hidden()).toBe(false)
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('a página de uma visitante', () => {
  test('ninguém entrou nem saiu depois dela: reaparece na hora, sem ir à rede nem recarregar', async () => {
    await open(null)
    vi.mocked(fetch).mockClear()
    await store()
    window.dispatchEvent(event('pageshow', true))
    expect(style()).toBe('')
    expect(place.reload).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  })

  // O carrinho e o CEP dela passam à conta que entrar: depois do "Sair", não podem voltar (nem com a
  // conta ainda aberta, que mostraria um carrinho que já não existe).
  test.each([
    ['entrou', () => noteAccountChange()],
    ['saiu pelo menu, noutra aba', () => (requestSignOut(), forgetSignOut())],
  ])(
    'depois dela, uma conta %s: some antes de ser guardada e recarrega na volta',
    async (_, change) => {
      await open(null)
      await store()
      expect(hidden()).toBe(true)
      change()
      await back()
      expect(hidden()).toBe(true)
      expect(place.reload).toHaveBeenCalledTimes(1)
    },
  )

  // A loja aberta por http no celular, pela rede de casa, não tem `crypto.randomUUID`.
  test('sem `crypto.randomUUID`, a troca de conta também é notada', async () => {
    vi.stubGlobal('crypto', {})
    await open(null)
    await store()
    noteAccountChange()
    await back()
    expect(place.reload).toHaveBeenCalledTimes(1)
  })

  test('mudar o nome ou o e-mail da mesma conta não conta como troca', async () => {
    const Rename = () => {
      const { setUser } = useAuth()
      return (
        <button type="button" onClick={() => setUser({ ...ANA, name: 'Ana Maria' } as never)}>
          Salvar
        </button>
      )
    }
    me = async () => answer(ANA)
    render(
      <AuthProvider>
        <Who />
        <Rename />
      </AuthProvider>,
    )
    await screen.findByText(ANA.email)
    const before = localStorage.getItem('conta_trocas')
    await act(async () => screen.getByRole('button', { name: 'Salvar' }).click())
    expect(localStorage.getItem('conta_trocas')).toBe(before)
  })

  test('entrar e sair pela loja contam como troca de conta', async () => {
    const changes = () => localStorage.getItem('conta_trocas')
    await open(null)
    const before = changes()
    me = async () => new Response(JSON.stringify({ user: ANA }))
    await act(async () => screen.getByRole('button', { name: 'Entrar' }).click())
    const signedIn = changes()
    expect(signedIn).not.toBe(before)
    me = async () => new Response(JSON.stringify({ status: 'signedOut' }))
    await act(async () => screen.getByRole('button', { name: ANA.email }).click())
    expect(changes()).not.toBe(signedIn)
  })
})

// Nenhum navegador conhecido faz isso; se um fizer, a loja não pode ficar em branco.
test('escondida, e mostrada de novo sem dizer que veio da memória: reaparece do mesmo jeito', async () => {
  await open(null)
  await store()
  await act(async () => void window.dispatchEvent(event('pageshow', false)))
  expect(style()).toBe('')
})

test('a página que carregou agora (sem vir da memória) não faz nada', async () => {
  await open(ANA)
  await act(async () => void window.dispatchEvent(event('pageshow', false)))
  expect(hidden()).toBe(false)
  expect(place.reload).not.toHaveBeenCalled()
})

// "Sair" apertado e "Voltar" antes de a saída terminar (internet lenta): a página conclui a saída.
describe('com o pedido de sair ainda aberto', () => {
  // Medido em 25/12/2026: no Firefox, a página que volta da memória lê o `sessionStorage` de antes de
  // ser guardada, e não veria o pedido feito depois. O cookie ela lê como está agora.
  test('o pedido mora num cookie de poucos minutos, não no sessionStorage', () => {
    const set = vi.spyOn(document, 'cookie', 'set')
    markSignOut('conta')
    expect(set).toHaveBeenCalledExactlyOnceWith(
      'sair_pedido=conta; path=/; max-age=120; samesite=lax',
    )
    expect(signOutRequest()).toBe('conta')
    expect(sessionStorage.getItem('sair_pedido')).toBeNull()
    forgetSignOut()
    expect(signOutRequest()).toBeUndefined()
  })

  test('a página que volta da memória vai para /logout, escondida, sem perguntar a conta', async () => {
    await open(ANA)
    await store()
    markSignOut('conta')
    vi.mocked(fetch).mockClear()
    await back()
    expect(place.replace).toHaveBeenCalledExactlyOnceWith('/logout')
    expect(hidden()).toBe(true)
    expect(fetch).not.toHaveBeenCalled()
  })

  test('a página que carrega de novo some e vai para /logout', async () => {
    markSignOut('conta')
    await open(ANA)
    expect(hidden()).toBe(true)
    expect(place.replace).toHaveBeenCalledExactlyOnceWith('/logout')
  })

  test('o "Voltar" entre telas da mesma página também leva a /logout', async () => {
    await open(ANA)
    await act(async () => void window.dispatchEvent(traverse()))
    expect(place.replace).not.toHaveBeenCalled()
    markSignOut('conta')
    await act(async () => void window.dispatchEvent(traverse()))
    expect(hidden()).toBe(true)
    expect(place.replace).toHaveBeenCalledExactlyOnceWith('/logout')
  })

  // A ida a /logout não se completou, e a página foi guardada: não volta em branco.
  test('escondida e guardada sem ter ido a /logout: na volta, com a saída já feita, recarrega', async () => {
    markSignOut('conta')
    await open(null)
    expect(hidden()).toBe(true)
    forgetSignOut()
    await store()
    await back()
    expect(place.reload).toHaveBeenCalledTimes(1)
  })

  test('em https, o cookie só vale para a própria loja, nunca para um subdomínio (`__Host-`)', () => {
    vi.stubGlobal('location', { ...place, protocol: 'https:' })
    const set = vi.spyOn(document, 'cookie', 'set')
    markSignOut('conta')
    expect(set).toHaveBeenCalledExactlyOnceWith(
      '__Host-sair_pedido=conta; path=/; max-age=120; samesite=lax; secure',
    )
    vi.spyOn(document, 'cookie', 'get').mockReturnValue('sair_pedido=conta')
    expect(signOutRequest(), 'o de um subdomínio não conta').toBeUndefined()
    vi.spyOn(document, 'cookie', 'get').mockReturnValue('a=1; __Host-sair_pedido=conta')
    expect(signOutRequest()).toBe('conta')
  })

  test('a própria /logout não sai do lugar; e, com o pedido cumprido, a loja volta ao normal', async () => {
    markSignOut('conta')
    place.pathname = '/logout'
    await open(ANA)
    expect(hidden()).toBe(false)
    cleanup()
    forgetSignOut()
    place.pathname = '/carrinho'
    await open(ANA)
    expect(hidden()).toBe(false)
    expect(place.replace).not.toHaveBeenCalled()
  })
})

// A aba aberta por uma visitante segue aberta quando uma conta entra em outra: o carrinho e o CEP dela
// passaram à conta, e um link leva às telas da conta sem carga nova.
describe('a aba de uma visitante, e uma conta que entra em outra', () => {
  test('entrou: a página segue como estava, com o que foi digitado', async () => {
    await open(null)
    me = async () => answer(ANA)
    await change()
    expect(style()).toBe('')
    expect(place.reload).not.toHaveBeenCalled()
  })

  test('entrou e saiu: some na hora, e recarrega ainda escondida', async () => {
    await open(null)
    me = async () => answer(ANA)
    await change()
    let reply = (_: Response) => {}
    me = () => new Promise((resolve) => (reply = resolve))
    await change()
    expect(hidden()).toBe(true)
    await act(async () => reply(answer(null)))
    expect(place.reload).toHaveBeenCalledTimes(1)
    expect(hidden()).toBe(true)
  })

  test.each([
    ['a internet falhou quando ela entrou', async () => answer(null, 503)],
    ['ela saiu antes de o servidor dizer quem entrou', () => new Promise<Response>(() => {})],
  ])('entrou e saiu, e %s: some do mesmo jeito', async (_, reply) => {
    await open(null)
    me = reply
    await change()
    expect(hidden()).toBe(false)
    me = async () => answer(null)
    await change()
    expect(hidden()).toBe(true)
    expect(place.reload).toHaveBeenCalledTimes(1)
  })

  test('entrou com a internet falhando, que depois volta: o "Voltar" mostra a página como estava', async () => {
    await open(null)
    vi.useFakeTimers()
    try {
      me = async () => answer(null, 429)
      await change()
      me = async () => answer(ANA)
      await act(async () => vi.advanceTimersByTimeAsync(10_000))
    } finally {
      vi.useRealTimers()
    }
    await store()
    await back()
    expect(style()).toBe('')
    expect(place.reload).not.toHaveBeenCalled()
  })

  test('entrou, e um 3º aviso com a mesma conta: a página segue como estava', async () => {
    await open(null)
    me = async () => answer(ANA)
    await change()
    await change()
    expect(style()).toBe('')
    expect(place.reload).not.toHaveBeenCalled()
  })

  test('entrou, e trocou por outra conta: some e recarrega', async () => {
    await open(null)
    me = async () => answer(ANA)
    await change()
    me = async () => answer(BIA)
    await change()
    expect(hidden()).toBe(true)
    expect(place.reload).toHaveBeenCalledTimes(1)
  })

  // A 1ª leitura da conta ainda não chegou: o 1º aviso esconde a página, e ela diz "ninguém" no meio.
  test('2 avisos seguidos com a página ainda abrindo: nunca fica em branco', async () => {
    const replies: ((response: Response) => void)[] = []
    me = () => new Promise((resolve) => replies.push(resolve))
    render(
      <AuthProvider>
        <Who />
      </AuthProvider>,
    )
    await change()
    expect(hidden()).toBe(true)
    await act(async () => replies[0]!(answer(null)))
    await change()
    await act(async () => replies.slice(1).forEach((reply) => reply(answer(null))))
    expect(hidden() && place.reload.mock.calls.length === 0, 'escondida e parada').toBe(false)
  })

  test('entrou em outra aba, e aqui também, antes da resposta: a resposta velha não vale', async () => {
    await open(null)
    let reply = (_: Response) => {}
    me = () => new Promise((resolve) => (reply = resolve))
    await change()
    me = async () => new Response(JSON.stringify({ user: ANA }))
    await act(async () => screen.getByRole('button', { name: 'Entrar' }).click())
    await act(async () => reply(answer(null)))
    me = async () => answer(null)
    await change()
    expect(hidden()).toBe(true)
    expect(place.reload).toHaveBeenCalledTimes(1)
  })

  test('uma saída que ninguém tinha feito nesta aba (o aviso sem conta): segue de visitante', async () => {
    await open(null)
    await change()
    await change()
    expect(style()).toBe('')
    expect(place.reload).not.toHaveBeenCalled()
  })

  test.each([
    ['ninguém', async () => answer(null), 1],
    ['a mesma conta', async () => answer(ANA), 0],
  ])('entrou, e o "Voltar" para esta página com %s na conta', async (_, reply, reloads) => {
    await open(null)
    me = async () => answer(ANA)
    await change()
    await store()
    me = reply
    await back()
    expect(place.reload).toHaveBeenCalledTimes(reloads)
    expect(hidden()).toBe(reloads === 1)
  })

  // Recarregada, a /logout perguntaria "Quer sair?" a quem já saiu.
  test('na tela de quem já saiu: entrou e saiu em outra aba → a home, e não a pergunta de novo', async () => {
    place.pathname = '/logout'
    await open(ANA)
    me = async () => new Response(JSON.stringify({ status: 'signedOut' }))
    await act(async () => screen.getByRole('button', { name: ANA.email }).click())
    me = async () => answer(ANA)
    await change()
    expect(hidden()).toBe(false)
    me = async () => answer(null)
    await change()
    expect(place.reload).not.toHaveBeenCalled()
    expect(place.replace).toHaveBeenCalledExactlyOnceWith('/')
  })
})

// A tela que o servidor montou com os dados de uma conta diz de quem são (`PageOwner`).
describe('a página com os dados de uma conta, montada no servidor', () => {
  const page = (account?: number) => (
    <AuthProvider>
      <Who />
      {account === undefined ? null : <PageOwner account={account} />}
    </AuthProvider>
  )
  const mount = async (user: unknown, account?: number) => {
    me = async () => answer(user)
    const view = render(page(account))
    await screen.findByText((user as typeof ANA | null)?.email ?? 'ninguém')
    await act(async () => {})
    return view
  }

  test('da conta que está logada: nada muda', async () => {
    await mount(ANA, ANA.id)
    expect(style()).toBe('')
    expect(place.reload).not.toHaveBeenCalled()
  })

  // A saída em outra aba terminou antes de esta terminar de abrir: o aviso se perdeu.
  test.each([
    ['ninguém', null],
    ['outra conta', BIA],
  ])('o servidor já diz %s: some e recarrega', async (_, user) => {
    await mount(user, ANA.id)
    expect(hidden()).toBe(true)
    expect(place.reload).toHaveBeenCalledTimes(1)
  })

  test('aberta por um link numa aba que se acha de visitante, sem aviso: some antes de aparecer', async () => {
    const { rerender } = await mount(null)
    rerender(page(ANA.id))
    expect(hidden()).toBe(true)
    expect(place.reload).toHaveBeenCalledTimes(1)
  })

  test('aberta por um link depois de a conta entrar em outra aba: segue; a conta sai: some', async () => {
    const { rerender } = await mount(null)
    me = async () => answer(ANA)
    await change()
    await act(async () => rerender(page(ANA.id)))
    expect(style()).toBe('')
    expect(place.reload).not.toHaveBeenCalled()
    me = async () => answer(null)
    await change()
    expect(hidden()).toBe(true)
    expect(place.reload).toHaveBeenCalledTimes(1)
  })

  test('aberta por um link antes de se saber quem entrou, e já é outra conta: some e recarrega', async () => {
    const { rerender } = await mount(null)
    let reply = (_: Response) => {}
    me = () => new Promise((resolve) => (reply = resolve))
    await change()
    await act(async () => rerender(page(ANA.id)))
    expect(hidden()).toBe(false)
    await act(async () => reply(answer(BIA)))
    expect(hidden()).toBe(true)
    expect(place.reload).toHaveBeenCalledTimes(1)
  })

  test.each([
    ['a conta tinha saído, e o aviso se perdeu: some', null, true],
    ['ninguém saiu: a página segue como estava', ANA, false],
  ])('com a internet ruim, e ela volta: %s', async (_, user, leaves) => {
    vi.useFakeTimers()
    try {
      me = async () => answer(null, 429)
      render(page(ANA.id))
      await act(async () => vi.advanceTimersByTimeAsync(20_000))
      expect(style()).toBe('')
      const asked = vi.mocked(fetch).mock.calls.length
      me = async () => answer(user)
      await act(async () => vi.advanceTimersByTimeAsync(60_000))
      expect(vi.mocked(fetch).mock.calls.length, 'perguntou de novo, e parou').toBe(asked + 1)
      expect(hidden()).toBe(leaves)
      expect(place.reload.mock.calls.length > 0).toBe(leaves)
    } finally {
      vi.useRealTimers()
    }
  })

  test('a 1ª pergunta fica sem resposta: pergunta de novo, e a página de quem já saiu some', async () => {
    vi.useFakeTimers()
    try {
      me = () => new Promise(() => {})
      render(page(ANA.id))
      await act(async () => vi.advanceTimersByTimeAsync(1_000))
      expect(style()).toBe('')
      me = async () => answer(null)
      await act(async () => vi.advanceTimersByTimeAsync(10_000))
      expect(hidden()).toBe(true)
      expect(place.reload).toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  test('com a internet ruim: segue à vista; o aviso com a mesma conta não a tira; a saída, sim', async () => {
    vi.useFakeTimers()
    try {
      me = async () => answer(null, 429)
      render(page(ANA.id))
      await act(async () => vi.advanceTimersByTimeAsync(10_000))
    } finally {
      vi.useRealTimers()
    }
    expect(style()).toBe('')
    me = async () => answer(ANA)
    await change()
    expect(style()).toBe('')
    expect(place.reload).not.toHaveBeenCalled()
    me = async () => answer(null)
    await change()
    expect(hidden()).toBe(true)
    expect(place.reload).toHaveBeenCalledTimes(1)
  })
})

// A tela já pede o login: reaparecer assim, com a conta aberta, a mandaria entrar de novo.
test('a sessão venceu nesta aba, e a mesma conta entrou em outra: recarrega, já com ela', async () => {
  const Expire = () => {
    const { setUser } = useAuth()
    return (
      <button type="button" onClick={() => setUser(null)}>
        Pede o login
      </button>
    )
  }
  me = async () => answer(ANA)
  render(
    <AuthProvider>
      <Who />
      <Expire />
    </AuthProvider>,
  )
  await screen.findByText(ANA.email)
  await act(async () => screen.getByRole('button', { name: 'Pede o login' }).click())
  writeDeliveryDraft(ANA.id, { street: 'Rua das Flores' })
  await change()
  expect(place.reload).toHaveBeenCalledTimes(1)
  expect(readDeliveryDraft(ANA.id)).toEqual({ street: 'Rua das Flores' })
})

test('o "Sair" do menu já conta como saída, antes de a resposta chegar', () => {
  me = async () => answer(null)
  const before = lastSignOut()
  requestSignOut()
  expect(lastSignOut()).not.toBe(before)
})

// O que a cliente digitou fica guardado na aba. A saída pode acontecer com a aba em outro site, ou uma
// resposta atrasada pode gravar de novo: a página seguinte confere.
describe('o que ficou guardado na aba, na carga seguinte', () => {
  const STREET = { street: 'Rua das Flores' }
  const saveShipping = (saved: object) => localStorage.setItem('frete', JSON.stringify(saved))
  const nextLoad = async (user: unknown) => {
    cleanup()
    document.documentElement.removeAttribute('style')
    await open(user)
  }
  beforeEach(async () => {
    await open(ANA)
    saveShipping({ cep: '01310100', account: ANA.id })
    writeDeliveryDraft(ANA.id, STREET)
  })

  test('a conta saiu com a aba em outro site: o endereço dela sai', async () => {
    cleanup()
    noteAccountChange({ left: true })
    await nextLoad(null)
    expect(readDeliveryDraft(ANA.id)).toBeNull()
  })

  // O CEP é do aparelho, e quem saiu já o tirou: uma aba nova não pode ler uma saída antiga como nova.
  test('saiu um dia, entrou de novo, e a sessão venceu: numa aba nova, o CEP dela fica', async () => {
    cleanup()
    noteAccountChange({ left: true })
    noteAccountChange()
    vi.stubGlobal('sessionStorage', memoryStorage())
    await nextLoad(null)
    expect(readSaved(null)?.cep).toBe('01310100')
  })

  test('outra conta usou a aba e saiu, e a página da 1ª volta da memória: o da outra sai', async () => {
    await store()
    writeDeliveryDraft(BIA.id, STREET)
    noteAccountChange({ left: true })
    noteAccountChange()
    await back()
    expect(place.reload).not.toHaveBeenCalled()
    expect(sessionStorage.getItem('checkout_entrega')).toBeNull()
  })

  test('saiu e voltou com esta página na memória do navegador; a sessão vence depois: fica', async () => {
    await store()
    noteAccountChange({ left: true })
    noteAccountChange()
    await back()
    expect(place.reload).not.toHaveBeenCalled()
    await nextLoad(null)
    expect(readDeliveryDraft(ANA.id)).toEqual(STREET)
  })

  test('saiu e voltou em outra aba, com esta aberta; a sessão vence depois: o que é dela fica', async () => {
    await change({ left: true })
    expect(place.reload).not.toHaveBeenCalled()
    await nextLoad(null)
    expect(readDeliveryDraft(ANA.id)).toEqual(STREET)
  })

  test('uma resposta atrasada gravou depois da saída em outra aba: sai do mesmo jeito', async () => {
    noteAccountChange({ left: true })
    me = async () => answer(null)
    await change()
    expect(readDeliveryDraft(ANA.id)).toBeNull()
    writeDeliveryDraft(ANA.id, STREET)
    await nextLoad(null)
    expect(readDeliveryDraft(ANA.id)).toBeNull()
  })

  // O cadastro que esperava o código (o nome e o e-mail de quem o começou) é de uma visitante.
  describe('um cadastro que esperava o código nesta aba', () => {
    const SIGN_UP = JSON.stringify({ name: 'Bia Lima', email: 'bia@exemplo.com.br' })
    const pending = () => sessionStorage.getItem(PENDING_SIGN_UP_KEY)
    beforeEach(() => sessionStorage.setItem(PENDING_SIGN_UP_KEY, SIGN_UP))

    test('uma conta está aberta na carga seguinte: sai', async () => {
      await nextLoad(ANA)
      expect(pending()).toBeNull()
    })

    test('uma conta saiu com a aba em outro site: sai', async () => {
      cleanup()
      noteAccountChange({ left: true })
      await nextLoad(null)
      expect(pending()).toBeNull()
    })

    test('a visitante só recarregou a página, sem saída nova: fica', async () => {
      await nextLoad(null)
      await nextLoad(null)
      expect(pending()).toBe(SIGN_UP)
    })
  })

  test('a sessão venceu, sem "Sair": tudo fica, e a mesma conta que volta o recupera', async () => {
    cleanup()
    // Quem percebe a sessão vencida em outra aba também deixa a marca, mas não é uma saída.
    noteAccountChange()
    await nextLoad(null)
    expect(readDeliveryDraft(ANA.id)).toEqual(STREET)
    expect(readSaved(null)?.cep).toBe('01310100')
    await nextLoad(ANA)
    expect(readDeliveryDraft(ANA.id)).toEqual(STREET)
  })

  test('saiu, e a mesma conta entrou de novo antes de a aba voltar: o que é dela fica', async () => {
    cleanup()
    noteAccountChange({ left: true })
    noteAccountChange()
    await nextLoad(ANA)
    expect(readDeliveryDraft(ANA.id)).toEqual(STREET)
    // A saída já foi vista: a sessão que vence depois não apaga nada.
    await nextLoad(null)
    expect(readDeliveryDraft(ANA.id)).toEqual(STREET)
  })

  test('outra conta entrou no lugar: nada da primeira', async () => {
    cleanup()
    noteAccountChange({ left: true })
    noteAccountChange()
    await nextLoad(BIA)
    expect(readDeliveryDraft(ANA.id)).toBeNull()
  })

  test('a conta sai enquanto a pergunta desta carga está no ar: a carga seguinte ainda confere', async () => {
    cleanup()
    let reply = (_: Response) => {}
    me = () => new Promise((resolve) => (reply = resolve))
    render(
      <AuthProvider>
        <Who />
      </AuthProvider>,
    )
    noteAccountChange({ left: true })
    await act(async () => reply(answer(ANA)))
    await nextLoad(null)
    expect(readDeliveryDraft(ANA.id)).toBeNull()
  })

  test('a internet falha na volta: nada sai no escuro; na carga seguinte, com resposta, sai', async () => {
    cleanup()
    noteAccountChange({ left: true })
    await openWithoutAnswer(503)
    expect(readDeliveryDraft(ANA.id)).toEqual(STREET)
    await nextLoad(null)
    expect(readDeliveryDraft(ANA.id)).toBeNull()
  })
})
