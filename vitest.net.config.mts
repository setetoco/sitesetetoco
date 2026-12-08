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
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
})
