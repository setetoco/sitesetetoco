import { defineConfig } from 'vitest/config'

import base from './vitest.config.mts'

/**
 * `pnpm test:net`: testes que usam a internet (Mercado Pago, Cloudinary, mídia, Melhor Envio e ViaCEP).
 * Ficam fora do `test:int` para ele não depender da rede de terceiros.
 * Cópia explícita da base: `mergeConfig` somaria o `include` do `test:int`.
 */
export default defineConfig({
  ...base,
  test: {
    ...base.test,
    include: ['tests/net/**/*.net.spec.{ts,tsx}'],
    // O `siteverify` de verdade (vitest.setup.ts): o pagamento no sandbox passa pela Cloudflare.
    env: { ...base.test?.env, REAL_SITEVERIFY: '1' },
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
})
