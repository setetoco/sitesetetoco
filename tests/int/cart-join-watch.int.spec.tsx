import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { CartJoinWatch, JOIN_NOTICES } from '@/components/Cart/CartJoinWatch'
import {
  PENDING_JOIN_KEY,
  rememberJoinNotice,
  retryPendingJoins,
  takeJoinNotice,
} from '@/components/Cart/useJoinGuestCart'
import { memoryStorage } from '../helpers/memoryStorage'

/**
 * Passo 3.6.1: o aviso da junção do carrinho na página que abre depois do login, e a junção que
 * falhou tentada de novo ao abrir a loja já com a conta (P-1163).
 */
const shell = vi.hoisted(() => ({
  user: undefined as { id: number } | null | undefined,
  reload: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}))
vi.mock('next/navigation', () => ({ usePathname: () => window.location.pathname }))
vi.mock('@/providers/Auth', () => ({ useAuth: () => ({ user: shell.user }) }))
vi.mock('@payloadcms/plugin-ecommerce/client/react', () => ({
  useEcommerce: () => ({ clearSession: () => {} }),
}))
vi.mock('@/components/Cart/useJoinGuestCart', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/Cart/useJoinGuestCart')>()),
  reloadTo: (url: string) => shell.reload(url),
}))
vi.mock('@/components/ui/sonner', () => ({
  toast: { success: shell.success, error: shell.error },
}))

let fetchMock: ReturnType<typeof vi.fn>
const answer = (status: number, body: unknown = {}) =>
  fetchMock.mockImplementation(async () => new Response(JSON.stringify(body), { status }))
const pending = (entries: object[]) =>
  localStorage.setItem(PENDING_JOIN_KEY, JSON.stringify(entries))
const saved = (cartID: string, userID = '9') => ({
  cartID,
  secret: `segredo-${cartID}`,
  userID,
  savedAt: Date.now(),
})

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage())
  vi.stubGlobal('sessionStorage', memoryStorage())
  shell.user = undefined
  shell.reload.mockReset()
  window.history.replaceState(null, '', '/busca?q=vela')
  shell.success.mockReset()
  shell.error.mockReset()
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const mount = async () => {
  const view = render(<CartJoinWatch />)
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
  return view
}

describe('o aviso da junção, para a página seguinte', () => {
  test.each([
    [{ status: 'joined', adjusted: false } as const, 'joined'],
    [{ status: 'joined', adjusted: true } as const, 'adjusted'],
    [{ status: 'refused' } as const, 'refused'],
    [{ status: 'failed' } as const, 'failed'],
  ])('%o → %s, lido uma vez só', (result, notice) => {
    rememberJoinNotice(result)
    expect(takeJoinNotice()).toBe(notice)
    expect(takeJoinNotice()).toBeNull()
  })

  test('nada a juntar: nenhum aviso (e o de antes sai)', () => {
    rememberJoinNotice({ status: 'failed' })
    rememberJoinNotice({ status: 'none' })
    expect(takeJoinNotice()).toBeNull()
  })

  test('a página mostra o aviso guardado, uma vez: sucesso some sozinho; o resto pede atenção', async () => {
    rememberJoinNotice({ status: 'joined', adjusted: true })
    await mount()
    expect(shell.error).toHaveBeenCalledWith(JOIN_NOTICES.adjusted)
    cleanup()
    await mount()
    expect(shell.error).toHaveBeenCalledTimes(1)
    rememberJoinNotice({ status: 'joined', adjusted: false })
    cleanup()
    await mount()
    expect(shell.success).toHaveBeenCalledWith(JOIN_NOTICES.joined)
  })
})

describe('a junção guardada, de novo ao abrir a loja já com a conta (P-1163)', () => {
  test('sem nada guardado: nem vai à rede', async () => {
    expect(await retryPendingJoins(9)).toEqual({ status: 'none' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('só as da conta; as de outra conta ficam guardadas', async () => {
    pending([saved('41'), saved('52', '10')])
    answer(200, { ok: true, cartID: 7, adjusted: false })
    expect(await retryPendingJoins(9)).toEqual({ status: 'joined', adjusted: false })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1].body))).toEqual({
      cartID: '41',
      secret: 'segredo-41',
    })
    expect(JSON.parse(localStorage.getItem(PENDING_JOIN_KEY)!)).toMatchObject([{ cartID: '52' }])
  })

  // O provider do carrinho não troca de carrinho sozinho (a conta pode nem ter um aberto antes):
  // a página abre de novo, inteira, e mostra o aviso.
  test.each([
    [false, 'joined'],
    [true, 'adjusted'],
  ] as const)(
    'entrou (adjusted %s): a mesma página abre de novo e avisa (%s)',
    async (adjusted, notice) => {
      shell.user = { id: 9 }
      pending([saved('41')])
      answer(200, { ok: true, cartID: 7, adjusted })
      await mount()
      expect(shell.reload).toHaveBeenCalledExactlyOnceWith('/busca?q=vela')
      expect(takeJoinNotice()).toBe(notice)
      expect(shell.success).not.toHaveBeenCalled()
      expect(localStorage.getItem(PENDING_JOIN_KEY)).toBeNull()
    },
  )

  test('recusada (pagamento registrado): avisa, sem abrir a página de novo', async () => {
    shell.user = { id: 9 }
    pending([saved('41')])
    answer(409, { error: 'x' })
    await mount()
    expect(shell.error).toHaveBeenCalledWith(JOIN_NOTICES.refused)
    expect(shell.reload).not.toHaveBeenCalled()
  })

  test('abriu numa página com formulário: a próxima página da mesma carga tenta', async () => {
    window.history.replaceState(null, '', '/account')
    shell.user = { id: 9 }
    pending([saved('41')])
    answer(503)
    const view = await mount()
    expect(fetchMock).not.toHaveBeenCalled()
    window.history.replaceState(null, '', '/busca')
    view.rerender(<CartJoinWatch />)
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    window.history.replaceState(null, '', '/produto/vela')
    view.rerender(<CartJoinWatch />)
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  // No checkout, juntar mudaria o que está sendo comprado; nas páginas com formulário, recarregar
  // apagaria o que foi digitado. A próxima página tenta.
  test.each(['/checkout/entrega', '/checkout/pagamento', '/account', '/account/addresses'])(
    'em %s: não tenta',
    async (path) => {
      window.history.replaceState(null, '', path)
      shell.user = { id: 9 }
      pending([saved('41')])
      await mount()
      expect(fetchMock).not.toHaveBeenCalled()
    },
  )

  test('falhou de novo: fica quieta e segue guardada', async () => {
    shell.user = { id: 9 }
    pending([saved('41')])
    answer(503)
    await mount()
    expect(shell.reload).not.toHaveBeenCalled()
    expect(shell.error).not.toHaveBeenCalled()
    expect(localStorage.getItem(PENDING_JOIN_KEY)).not.toBeNull()
  })

  test('a página logo depois da entrada mostra o aviso dela e não tenta de novo (nada de dois avisos)', async () => {
    shell.user = { id: 9 }
    rememberJoinNotice({ status: 'failed' })
    pending([saved('41')])
    answer(200, { ok: true, cartID: 7, adjusted: false })
    await mount()
    expect(shell.error).toHaveBeenCalledWith(JOIN_NOTICES.failed)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(shell.success).not.toHaveBeenCalled()
  })

  test('depois do aviso de falha da entrada: a próxima página da mesma carga tenta, uma vez', async () => {
    window.history.replaceState(null, '', '/produto/vela')
    shell.user = { id: 9 }
    rememberJoinNotice({ status: 'failed' })
    pending([saved('41')])
    answer(200, { ok: true, cartID: 7, adjusted: false })
    const view = await mount()
    expect(fetchMock).not.toHaveBeenCalled()
    // a mesma página de novo (o provider não monta de novo): ainda não
    view.rerender(<CartJoinWatch />)
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
    expect(fetchMock).not.toHaveBeenCalled()
    // o checkout levou ao /carrinho, sem recarregar
    window.history.replaceState(null, '', '/carrinho')
    view.rerender(<CartJoinWatch />)
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(shell.reload).toHaveBeenCalledExactlyOnceWith('/carrinho')
    window.history.replaceState(null, '', '/busca')
    view.rerender(<CartJoinWatch />)
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  test('depois do aviso de sucesso da entrada: nenhuma página da carga tenta', async () => {
    shell.user = { id: 9 }
    rememberJoinNotice({ status: 'joined', adjusted: false })
    pending([saved('41')])
    const view = await mount()
    window.history.replaceState(null, '', '/carrinho')
    view.rerender(<CartJoinWatch />)
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('a loja abriu sem conta e a cliente entrou depois: não tenta (a entrada já junta)', async () => {
    shell.user = null
    pending([saved('41')])
    const view = await mount()
    shell.user = { id: 9 }
    view.rerender(<CartJoinWatch />)
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('visitante: não tenta nada', async () => {
    shell.user = null
    pending([saved('41')])
    await mount()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
