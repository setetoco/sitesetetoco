import { vi } from 'vitest'

import type { CartLineData } from '@/lib/cart/lines'

/**
 * Os falsos do painel do Pix (`tests/int/checkout-pix-*.int.spec.tsx`): a guarda, o carrinho
 * do plugin, o roteador, a conta, o Turnstile e a identificação do aparelho. Cada arquivo de
 * teste liga os módulos falsos no `vi.mock`, assim:
 * `vi.mock('next/navigation', async () => ({ useRouter: (await import('../helpers/pixPanelFakes')).useFakeRouter }))`.
 * Este arquivo não importa nada da loja: o `vi.mock` o importa enquanto ela carrega.
 */

/** A guarda falsa: sempre pronta; `paying` é o que a tela lhe disse no último desenho. */
export const guard = {
  lines: [] as CartLineData[],
  paying: undefined as boolean | undefined,
}
export const useFakeCheckoutGuard = (_step: string, options: { paying?: boolean }) => {
  guard.paying = options.paying
  return { status: 'ready', lines: guard.lines }
}

export const plugin = {
  cart: { id: 42 } as { id: number } | undefined,
  refreshCart: vi.fn(async () => undefined),
}
export const useFakeCart = () => plugin

export const router = { push: vi.fn(), replace: vi.fn() }
export const useFakeRouter = () => router
export const auth = {
  user: { id: 9, email: 'cliente@exemplo.com.br' },
  setUser: vi.fn(),
}
export const useFakeAuth = () => auth

/** O que uma tentativa do Turnstile dá: o token, ou por que não há um. */
export type TurnstileResult =
  { token: string } | { token: null; reason: 'blocked' | 'failed' | 'left' }
/** O Turnstile falso: um token novo a cada pedido (`token-1`, `token-2`…), ou o que o teste disser. */
export const turnstile = {
  siteKeys: [] as string[],
  getToken: vi.fn<() => Promise<TurnstileResult>>(),
  /** O desafio à vista (a Cloudflare pediu o clique): lido a cada desenho. */
  interactive: false,
}
export const useFakeTurnstile = (siteKey: string) => {
  turnstile.siteKeys.push(siteKey)
  return {
    getToken: turnstile.getToken,
    container: { current: null },
    interactive: turnstile.interactive,
  }
}
/**
 * A identificação do aparelho falsa (o hook de verdade é provado em
 * checkout-device-id.int.spec.tsx): `id` é o que o script de segurança criou; nenhum, por padrão.
 */
export const device = { id: undefined as string | undefined }
export const useFakeDeviceId = () => () => device.id
