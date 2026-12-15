import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { CartJoinWatch, JOIN_NOTICES } from '@/components/Cart/CartJoinWatch'
import {
  PENDING_JOIN_KEY,
  rememberJoinNotice,
  retryPendingJoins,
  takeJoinNotice,
} from '@/components/Cart/useJoinGuestCart'

/**
 * Passo 3.6.1: o aviso da junção do carrinho na página que abre depois do login, e a junção que
 * falhou tentada de novo ao abrir a loja já com a conta (P-1163).
 */
const shell = vi.hoisted(() => ({
  user: undefined as { id: number } | null | undefined,
  refreshCart: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}))
vi.mock('@/providers/Auth', () => ({ useAuth: () => ({ user: shell.user }) }))
vi.mock('@payloadcms/plugin-ecommerce/client/react', () => ({
  useCart: () => ({ refreshCart: shell.refreshCart }),
  useEcommerce: () => ({ clearSession: () => {} }),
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
  localStorage.clear()
  sessionStorage.clear()
  shell.user = undefined
  shell.refreshCart.mockReset().mockResolvedValue(undefined)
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

  test('entrou: relê o carrinho da conta e avisa', async () => {
    shell.user = { id: 9 }
    pending([saved('41')])
    answer(200, { ok: true, cartID: 7, adjusted: false })
    await mount()
    expect(shell.refreshCart).toHaveBeenCalledTimes(1)
    expect(shell.success).toHaveBeenCalledWith(JOIN_NOTICES.joined)
    expect(localStorage.getItem(PENDING_JOIN_KEY)).toBeNull()
  })

  test('falhou de novo: fica quieta e segue guardada', async () => {
    shell.user = { id: 9 }
    pending([saved('41')])
    answer(503)
    await mount()
    expect(shell.refreshCart).not.toHaveBeenCalled()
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
