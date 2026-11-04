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
      // só a lógica do detector; a varredura (pnpm check:launch) fica fora
      'scripts/launch/**/*.test.ts',
    ],
    // Um arquivo por vez: em paralelo, os arquivos disputam o ajuste de schema do Payload no mesmo banco.
    fileParallelism: false,
  },
})
