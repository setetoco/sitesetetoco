import { defineConfig, devices } from '@playwright/test'
import 'dotenv/config'

import { loadTestEnv } from './tests/helpers/testEnv'

// Banco e pasta do Cloudinary de teste (.env.test), nunca os do dev.
const testEnv = loadTestEnv()

/**
 * Metas de velocidade da home no build de produção (`pnpm test:perf`): o
 * mesmo banco de teste do e2e, mas `next build` + `next start`, que é o que
 * vai ao ar (no dev não há otimização nem cache, e os exemplos aparecem).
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
  use: {
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'moto-g4',
      // Celular do perfil do Lighthouse; CPU e rede lentas por CDP no próprio teste.
      use: { ...devices['Moto G4'], channel: 'chromium' },
    },
  ],
  webServer: {
    // Antes do build: limpa só o cache de dados do Next (cabeçalho e categorias
    // de outro banco ou de outra rodada ficariam lá, sem prazo) e grava a home do
    // protótipo no banco de teste, mais um aviso real (tests/helpers/realAnnouncement.ts):
    // a home é gerada no build, lendo o banco. O build e o start recebem o `env` abaixo.
    command:
      'rm -rf .next/cache/fetch-cache && pnpm exec tsx tests/helpers/seedHomeCli.ts --real-announcement && pnpm build && pnpm start',
    // seed no Neon + build de produção: bem mais que o minuto padrão
    timeout: 600_000,
    // Nunca reaproveitar um servidor já de pé: pode ser o dev, ligado ao banco de dev.
    reuseExistingServer: false,
    env: testEnv,
    url: 'http://localhost:3000',
  },
})
