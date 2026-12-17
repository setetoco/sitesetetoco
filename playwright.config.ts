import { defineConfig, devices } from '@playwright/test'

/**
 * Read environment variables from file.
 * https://github.com/motdotla/dotenv
 */
import 'dotenv/config'

import { loadTestEnv } from './tests/helpers/testEnv'
import { E2E_DIST_DIR } from './distDir'
import { STORE_URL } from './tests/helpers/storeUrl'

// Use the test environment from .env.test (never the dev database or Cloudinary folder in .env).
const testEnv = loadTestEnv()

/**
 * See https://playwright.dev/docs/test-configuration.
 */
export default defineConfig({
  testDir: './tests/e2e',
  /* Fail the build on CI if you accidentally left test.only in the source code. */
  forbidOnly: !!process.env.CI,
  // 1 retry só para o relatório separar "instável" de "quebrado": instável também reprova.
  retries: 1,
  failOnFlakyTests: true,
  /* Opt out of parallel tests on CI. */
  // One worker: parallel workers race on Payload's dev schema push against the same database.
  workers: 1,
  // Relatório em HTML sem abrir o navegador sozinho na falha (travaria o terminal).
  reporter: [['html', { open: 'never' }]],
  // Pasta própria: o test:perf grava em outra (P-2015).
  outputDir: 'test-results/e2e',
  // Foto de referência (design-system-visual.e2e.spec.ts) própria da máquina do GitHub, com
  // `-ci` no nome: o Ubuntu da CI desenha as letras diferente do Arch do PC (medido na nuvem,
  // Ubuntu 24.04, 17/12/2026: 1% dos pixels, só na borda das letras). Cada máquina compara com
  // a sua; uma mudança visual de propósito regera as duas.
  ...(process.env.GITHUB_ACTIONS && {
    expect: {
      toHaveScreenshot: {
        pathTemplate:
          '{snapshotDir}/{testFileDir}/{testFileName}-snapshots/{arg}{-projectName}{-snapshotSuffix}-ci{ext}',
      },
    },
  }),
  /* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */
  use: {
    // Endereço da loja: `page.goto('/caminho')` e `request.get('/caminho')` partem dele.
    baseURL: STORE_URL,

    /* Collect trace when retrying the failed test. See https://playwright.dev/docs/trace-viewer */
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], channel: 'chromium' },
    },
  ],
  // Com o servidor já de pé e antes de qualquer teste: abre uma vez cada rota da lista de
  // tests/helpers/globalSetup.ts, para nenhum teste pagar a compilação do dev.
  globalSetup: './tests/helpers/globalSetup.ts',
  // No fim da rodada, as linhas do catálogo do e2e saem do banco de teste, mesmo com
  // `--grep`, rodada abortada ou depois dos retries (tests/helpers/globalTeardown.ts).
  globalTeardown: './tests/helpers/globalTeardown.ts',
  webServer: [
    {
      // O Melhor Envio e o ViaCEP falsos do e2e do frete (tests/helpers/fakeShipping.ts).
      command: 'pnpm exec tsx tests/helpers/fakeShipping.ts',
      port: 3999,
      reuseExistingServer: false,
    },
    {
      // Pasta de build própria (`E2E_DIST_DIR`, P-2005): o cache do teste nunca se mistura com
      // o do `pnpm dev` do dono. Antes de subir: limpa só o cache de dados dela (o de outra
      // rodada ficaria lá) e grava no banco de teste a home do protótipo, o global "Frete" e o
      // catálogo do e2e (o catálogo é cacheado: gravado depois, não apareceria).
      command: `rm -rf ${E2E_DIST_DIR}/dev/cache/fetch-cache && pnpm exec tsx tests/helpers/seedHomeCli.ts --catalog-fixtures && pnpm dev`,
      // o seed fala com o banco antes do servidor subir: mais que o minuto padrão
      timeout: 180_000,
      // Never reuse a running dev server: it would be connected to the dev database.
      reuseExistingServer: false,
      // A cotação do carrinho fala com o servidor falso, nunca com a rede.
      env: {
        ...testEnv,
        E2E_DIST_DIR,
        MELHOR_ENVIO_BASE_URL: 'http://localhost:3999',
        VIACEP_BASE_URL: 'http://localhost:3999/viacep',
        // Muitos pedidos do mesmo IP: sem o limite de pedidos (vale só fora de produção).
        RATE_LIMITS_OFF: '1',
        // Sem a chave do Resend do arquivo de ambiente local: o e2e nunca envia e-mail (src/lib/email.ts).
        RESEND_API_KEY: '',
        // Banco de teste: a fila do pagamento não roda sozinha (src/payments/jobs/index.ts).
        PAYMENT_QUEUE_AUTORUN_OFF: '1',
      },
      url: STORE_URL,
    },
  ],
})
