import { defineConfig, devices } from '@playwright/test'
import 'dotenv/config'

import { TURNSTILE_TEST_SECRET_KEY, TURNSTILE_TEST_SITE_KEY } from './src/lib/turnstile'
import { loadTestEnv } from './tests/helpers/testEnv'
import { STORE_URL } from './tests/helpers/storeUrl'

// Banco e pasta do Cloudinary de teste (.env.test), nunca os do dev.
const testEnv = loadTestEnv()

/**
 * Metas de velocidade da home, da categoria e do produto no build de produção (`pnpm test:perf`): o
 * mesmo banco de teste do e2e, mas `next build` + `next start`, que é o que
 * vai ao ar (no dev não há otimização nem cache, e os exemplos aparecem). Os `*.prod.spec.ts`
 * conferem o que só a produção faz (cabeçalhos, 404, cache do checkout, o carrinho comprado e o
 * F5 sem o StrictMode do dev), sem medir tempo e sem mudar o catálogo gravado na subida.
 */
export default defineConfig({
  testDir: './tests/perf',
  forbidOnly: !!process.env.CI,
  // 1 retry só para o relatório separar "instável" de "quebrado": instável também reprova.
  retries: 1,
  failOnFlakyTests: true,
  // Uma medida por vez: duas abas juntas dividem a CPU e a rede e mudam os números.
  workers: 1,
  reporter: 'list',
  // Pasta própria: o test:e2e grava em outra (P-2015).
  outputDir: 'test-results/perf',
  use: {
    // Endereço da loja: `page.goto('/caminho')` e `request.get('/caminho')` partem dele.
    baseURL: STORE_URL,
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'moto-g4',
      // Celular do perfil do Lighthouse; CPU e rede lentas por CDP no próprio teste.
      use: { ...devices['Moto G4'], channel: 'chromium' },
    },
    {
      // O que cada navegador guarda depois de a cliente sair: o Firefox decide de outro jeito.
      name: 'firefox',
      testMatch: 'sign-out-cache.prod.spec.ts',
      use: { ...devices['Desktop Firefox'] },
    },
  ],
  // No fim da rodada, as linhas do catálogo do e2e saem do banco de teste, mesmo com
  // `--grep`, rodada abortada ou depois dos retries (tests/helpers/globalTeardown.ts).
  globalTeardown: './tests/helpers/globalTeardown.ts',
  webServer: {
    // Antes do build: limpa só o cache de dados do Next (cabeçalho e categorias
    // de outro banco ou de outra rodada ficariam lá, sem prazo) e grava no banco
    // de teste a home do protótipo, mais um aviso real
    // (tests/helpers/realAnnouncement.ts) e a categoria do e2e
    // (tests/helpers/catalogFixtures.ts), para a meta da categoria: o catálogo
    // fica no cache do servidor (tag `catalog`, 1 h). Efeito na home: a 1ª visita
    // (a checagem do `url` abaixo, ao subir) grava a vitrine "Destaques" com
    // produtos do catálogo do e2e (sem foto) no cache de 1 h, então a home é
    // medida com vitrine, como a loja com produtos. O build e o start recebem o
    // `env` abaixo.
    command:
      'rm -rf .next/cache/fetch-cache && pnpm exec tsx tests/helpers/seedHomeCli.ts --real-announcement --catalog-fixtures && pnpm build && pnpm start',
    // seed no banco de teste + build de produção: bem mais que o minuto padrão
    timeout: 600_000,
    // Nunca reaproveitar um servidor já de pé: pode ser o dev, ligado ao banco de dev.
    reuseExistingServer: false,
    // O `tsx/esm` do `test:perf` é só para o globalTeardown e as specs que importam o Payload
    // (produto, carrinho comprado, F5 no /carrinho): o build e o servidor de produção rodam sem
    // ele, como antes.
    // O build de produção exige as chaves do Turnstile (src/lib/turnstile.ts): aqui, as de
    // teste da Cloudflare, a menos que o .env.test traga outras.
    env: {
      NEXT_PUBLIC_TURNSTILE_SITE_KEY: TURNSTILE_TEST_SITE_KEY,
      TURNSTILE_SECRET_KEY: TURNSTILE_TEST_SECRET_KEY,
      // E a chave pública do Mercado Pago (src/lib/mercadoPagoPublicKey.ts): uma fictícia
      // (nenhuma medida paga), a menos que o .env.test traga a de teste.
      NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY: 'TEST-chave-publica-de-teste',
      ...testEnv,
      // Produção exige o cabeçalho do IP do cliente (src/lib/rateLimit/clientIp.ts). Aqui não há
      // proxy: o navegador do teste não manda x-forwarded-for e o Next põe o do socket.
      TRUSTED_IP_HEADER: testEnv.TRUSTED_IP_HEADER || 'x-forwarded-for',
      // Produção exige a chave do Resend e o remetente (src/lib/email.ts). Aqui, uma chave falsa,
      // por cima da do arquivo de ambiente local: nenhuma medida envia e-mail de verdade.
      RESEND_API_KEY: 're_falsa_do_perf',
      // Banco de teste: a fila do pagamento não roda sozinha (src/payments/jobs/index.ts).
      PAYMENT_QUEUE_AUTORUN_OFF: '1',
      EMAIL_FROM: 'perf@example.com',
      NODE_OPTIONS: '--no-deprecation',
      // A trava da loja no ar (src/instrumentation.ts) recusaria as chaves de teste daqui: este é o
      // teste local de produção, e só ele a dispensa, com os 2 sinais juntos (esta variável e o
      // endereço em http://localhost; src/lib/startup/readyToServe.ts).
      LOCAL_PRODUCTION_TEST: '1',
      NEXT_PUBLIC_SERVER_URL: STORE_URL,
    },
    url: STORE_URL,
  },
})
