// Preparação dos testes de integração.

// Carrega as variáveis de ambiente.
import 'dotenv/config'

import { TURNSTILE_TEST_SECRET_KEY } from './src/lib/turnstile'
import { installFakeSiteverify } from './tests/helpers/fakeSiteverify'
import { loadTestEnv } from './tests/helpers/testEnv'

// Banco de teste dedicado (nunca o banco de desenvolvimento).
loadTestEnv()

// Muitos pedidos do mesmo IP: os limites ficam desligados (src/lib/rateLimit/); os testes do
// limite os ligam de novo.
process.env.RATE_LIMITS_OFF = '1'

// No `test:int`, o anti-robô (Turnstile) conferido num `siteverify` falso: só o token de teste
// passa (tests/helpers/fakeSiteverify.ts); nada sai para a Cloudflare. O `test:net` usa a
// Cloudflare de verdade (`REAL_SITEVERIFY`, vitest.net.config.mts). Com o falso, vale o segredo de
// teste da Cloudflare, que o arquivo de ambiente de teste do PC pode trocar: com outro, o servidor
// conferiria o lugar do passe (P-1721), que o falso não tem como saber.
if (process.env.REAL_SITEVERIFY !== '1') {
  process.env.TURNSTILE_SECRET_KEY = TURNSTILE_TEST_SECRET_KEY
  installFakeSiteverify()
}

// O jsdom 31 passou a ter `animation` e `WebkitAnimation` no estilo, mas ainda não tem o
// `AnimationEvent`. Sem ele o React escuta `webkitAnimationEnd` em vez de `animationend` (o
// navegador de verdade tem o `AnimationEvent` e usa o nome sem prefixo), e o `onAnimationEnd`
// nunca dispara no teste. Precisa vir antes de o React carregar. O `TransitionEvent` já existe.
if (typeof window !== 'undefined' && !('AnimationEvent' in window)) {
  class AnimationEvent extends Event {
    readonly animationName: string
    readonly elapsedTime: number
    readonly pseudoElement: string
    constructor(type: string, init: AnimationEventInit = {}) {
      super(type, init)
      this.animationName = init.animationName ?? ''
      this.elapsedTime = init.elapsedTime ?? 0
      this.pseudoElement = init.pseudoElement ?? ''
    }
  }
  Object.defineProperty(window, 'AnimationEvent', {
    value: AnimationEvent,
    configurable: true,
    writable: true,
  })
}

// Fora de uma requisição do Next, revalidateTag/revalidatePath lançam erro (nos testes não há
// cache a limpar) e o unstable_cache real exige o cache incremental do servidor: vira passagem
// direta. O resto do módulo segue original. Coberto por tests/int/next-cache-mock.int.spec.ts.
import { vi } from 'vitest'

vi.mock('next/cache', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/cache')>()),
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  unstable_cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}))
