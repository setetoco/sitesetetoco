import { defineConfig, devices } from '@playwright/test'

import e2e from './playwright.config'
import { SANDBOX_WEBHOOK_SECRET } from './tests/helpers/sandboxPurchase'

/**
 * `pnpm test:sandbox`: a compra inteira de verdade, a única com a loja, o navegador e o Mercado
 * Pago juntos (parte 7 do checkout). O mesmo servidor do e2e (`pnpm dev` no banco de teste, o frete
 * falso da porta 3999), mas sem nenhum falso do Mercado Pago: o SDK e o formulário do cartão
 * (Brick) vêm do Mercado Pago, e o servidor cria a order na conta de TESTE do arquivo de
 * ambiente de teste. O aviso do pagamento é o próprio teste que entrega, assinado com o segredo
 * daqui (o túnel não é preciso para repetir a compra a cada `/pronto`). Usa a internet: roda
 * no PC do dono, com as portas 3000 e 3999 livres e nunca junto do `test:e2e`, e na CI
 * (`.github/workflows/internet.yml`).
 */
const servers = e2e.webServer
if (!Array.isArray(servers))
  throw new Error('playwright.config.ts: o webServer do e2e mudou de forma.')
const [shipping, store] = servers

export default defineConfig({
  ...e2e,
  testDir: './tests/sandbox',
  // Pasta própria: o e2e e o perf gravam em outras (P-2015).
  outputDir: 'test-results/sandbox',
  reporter: 'list',
  // A gravação de toda tentativa, guardada só da que falha: a compra de verdade falha rara e
  // às vezes não volta na repetição (frete no Firefox, 1 em 142, 17/12/2026, P-2045).
  use: { ...e2e.use, trace: 'retain-on-failure' },
  // A compra no computador (Chromium e Firefox, escolha do dono em 17/12/2026: o formulário do
  // cartão do Mercado Pago pode mudar de navegador para navegador) e no celular (o perfil do
  // Lighthouse, o mesmo do `test:perf`; o Firefox não emula celular). O Firefox precisa estar
  // instalado no PC: `pnpm exec playwright install firefox`.
  projects: [
    ...(e2e.projects ?? []),
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'celular', use: { ...devices['Moto G4'], channel: 'chromium' } },
  ],
  // Antes de qualquer compra: a conta do Mercado Pago é de teste; depois, as rotas compiladas.
  globalSetup: './tests/helpers/sandboxSetup.ts',
  webServer: [
    shipping!,
    {
      ...store!,
      env: {
        ...store!.env,
        // O segredo com que o teste assina o aviso: o do arquivo de ambiente fica para o túnel.
        MERCADOPAGO_WEBHOOK_SECRET: SANDBOX_WEBHOOK_SECRET,
      },
    },
  ],
})
