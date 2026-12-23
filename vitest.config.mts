import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tsconfigPaths from 'vite-tsconfig-paths'

export default defineConfig({
  plugins: [tsconfigPaths(), react()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./vitest.setup.ts'],
    include: [
      'tests/int/**/*.int.spec.{ts,tsx}',
      'scripts/contrast/**/*.test.ts',
      // o plano do `pnpm check` (scripts/check/run.ts)
      'scripts/check/**/*.test.ts',
      // só a lógica do detector; a varredura (pnpm check:launch) fica fora
      'scripts/launch/**/*.test.ts',
    ],
    // Um arquivo por vez: em paralelo, os arquivos disputam o ajuste de schema do Payload no mesmo banco.
    fileParallelism: false,
    // Cada arquivo de banco sobe o Payload no `beforeAll` (conexão e ajuste do
    // schema no Postgres de teste): normalmente 3–5 s; com a máquina ocupada passa dos 10 s
    // padrão, e o arquivo inteiro falha sem teste falho ("Hook timed out").
    hookTimeout: 60_000,
  },
})
