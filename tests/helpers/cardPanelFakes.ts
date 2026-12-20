import { vi } from 'vitest'

import type { CartLineData } from '@/lib/cart/lines'

/**
 * Os falsos do painel do Cartão (`tests/int/checkout-card-*.int.spec.tsx`): a guarda, o
 * carrinho do plugin, o roteador, o Turnstile, a identificação do aparelho e o cliente do
 * pagamento. Cada arquivo de teste liga os módulos falsos no `vi.mock`, assim:
 * `vi.mock('next/navigation', async () => ({ useRouter: (await import('../helpers/cardPanelFakes')).useFakeRouter }))`.
 * Este arquivo não importa nada da loja: o `vi.mock` o importa enquanto ela carrega.
 */

export const guard = {
  lines: [] as CartLineData[],
  /** O `paying` de cada desenho: a tela acompanha um pagamento deste carrinho? */
  paying: [] as boolean[],
}
export const useFakeCheckoutGuard = (_step: string, options: { paying?: boolean } = {}) => {
  guard.paying.push(options.paying === true)
  return { status: 'ready', lines: guard.lines }
}
export const plugin = {
  cart: { id: 42 },
  refreshCart: vi.fn(async () => undefined),
}
export const useFakeCart = () => plugin
export const router = { push: vi.fn(), replace: vi.fn() }
export const useFakeRouter = () => router
/** O Turnstile falso: um token novo a cada pedido (`token-1`, `token-2`…), ou o que o teste disser. */
export const turnstile = {
  getToken:
    vi.fn<
      () => Promise<{ token: string } | { token: null; reason: 'blocked' | 'failed' | 'left' }>
    >(),
}
export const useFakeTurnstile = () => ({
  getToken: turnstile.getToken,
  container: { current: null },
})
/**
 * A identificação do aparelho falsa (o hook de verdade é provado em
 * checkout-device-id.int.spec.tsx): `id` é o que o script de segurança criou; nenhum, por padrão.
 */
export const device = { id: undefined as string | undefined }
export const useFakeDeviceId = () => () => device.id
/** O cliente do pagamento: sem Pix aberto; o `initiate` e o estado da compra vigiados. */
export const api = {
  initiate: vi.fn(),
  openPix: vi.fn(),
  status: vi.fn(),
  attempt: vi.fn(),
  previous: vi.fn(),
}
/** As funções do `@/components/Checkout/api` trocadas pelas vigiadas (o resto é o de verdade). */
export const fakeApiFunctions = {
  initiateCheckoutPayment: api.initiate,
  fetchOpenPix: api.openPix,
  fetchCheckoutStatus: api.status,
  fetchCheckoutAttempt: api.attempt,
  fetchPreviousAttempt: api.previous,
}
